const jsonHeaders = { "Content-Type": "application/json" };

function rowsFrom(payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  for (const key of ["data", "results", "items", "neurons", "subnets"]) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  if (payload._embedded && typeof payload._embedded === "object") {
    for (const value of Object.values(payload._embedded)) {
      if (Array.isArray(value)) return value as any[];
    }
  }
  return [];
}

function deepValue(obj: any, keys: string[], depth = 0): any {
  if (!obj || typeof obj !== "object" || depth > 5) return null;
  for (const key of keys) {
    if (obj[key] !== undefined && obj[key] !== null) return obj[key];
  }
  for (const value of Object.values(obj)) {
    if (value && typeof value === "object") {
      const found = deepValue(value, keys, depth + 1);
      if (found !== null) return found;
    }
  }
  return null;
}

function deepNumber(obj: any, keys: string[]): number | null {
  const value = deepValue(obj, keys);
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function unknownMetric(source: string, detail: string) {
  return { indicator: "", status: "unknown", value: { detail }, source, verified_at: null };
}

async function fetchJson(url: string, timeout = 9000, extraHeaders: Record<string,string> = {}): Promise<{data:any,response:Response}> {
  // Retry transient upstream/network failures; avoid retrying permanent client errors.
  // A 429 may represent a day-wide exhausted budget; retrying it multiplies wasted calls.
  const retryStatuses = new Set([408, 425, 500, 502, 503, 504]);
  let lastError: any = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json", "User-Agent": "TaoZoom-health-collector/1.0", ...extraHeaders },
        signal: AbortSignal.timeout(timeout),
      });
      if (response.ok) return { data: await response.json(), response };
      const retryAfter = response.headers.get("Retry-After");
      const detail = response.status === 429
        ? "HTTP 429 (Retry-After " + (retryAfter || "unknown") + ")"
        : "HTTP " + response.status;
      if (!retryStatuses.has(response.status) || attempt === 2) throw new Error(detail);
      lastError = new Error(detail);
    } catch (e) {
      lastError = e;
      const message = String(e);
      const permanentHttp = /^Error: HTTP (?!408|425|429|500|502|503|504)\d{3}/.test(message);
      if (permanentHttp || attempt === 2) throw e;
    }
    await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)));
  }
  throw lastError || new Error("Fetch failed");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  let runId: number | null = null;
  const errors: string[] = [];
  let recordsSaved = 0;
  let netuid: number | null = null;

  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const secretKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !secretKey || token.length < 32) {
      return Response.json({ error: "Collector authentication unavailable" }, { status: 503 });
    }

    const rpcResponse = await fetch(url + "/rest/v1/rpc/taozoom_validate_collector_token", {
      method: "POST",
      headers: { apikey: secretKey, ...jsonHeaders },
      body: JSON.stringify({ candidate: token }),
      signal: AbortSignal.timeout(8000),
    });
    if (!rpcResponse.ok || (await rpcResponse.json()) !== true) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const db = async (path: string, init: RequestInit = {}) => {
      const response = await fetch(url + "/rest/v1/" + path, {
        ...init,
        headers: {
          apikey: secretKey,
          "Content-Type": "application/json",
          ...(init.headers || {}),
        },
        signal: init.signal || AbortSignal.timeout(10000),
      });
      const text = await response.text();
      if (!response.ok) throw new Error("Database " + response.status + ": " + text.slice(0, 180));
      return text ? JSON.parse(text) : null;
    };

    const bittensorApiKey = await db("rpc/taozoom_get_bittensor_api_key", { method: "POST", body: "{}" });
    if (typeof bittensorApiKey !== "string" || bittensorApiKey.length < 20) throw new Error("Bittensor.ai API key unavailable in Supabase Vault");

    const started = await db("taozoom_collector_runs", {
      method: "POST",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "running" }),
    });
    runId = Array.isArray(started) && started[0]?.id ? Number(started[0].id) : null;

    const stateRows = await db("taozoom_collector_state?key=eq.subnet_cursor&select=value&limit=1");
    let state = stateRows?.[0]?.value && typeof stateRows[0].value === "object" ? stateRows[0].value : {};
    let subnets = Array.isArray(state.subnets) ? state.subnets.filter((row: any) => Number(row?.netuid) >= 1) : [];
    const staleList = !state.subnets_refreshed_at || Date.now() - Date.parse(state.subnets_refreshed_at) > 30 * 60 * 1000;

    if (!subnets.length || staleList) {
      const { data: subnetPayload } = await fetchJson("https://api.tao.com/data/v1/subnets/latest");
      const fresh = rowsFrom(subnetPayload).map((row: any) => ({
        netuid: Number(row.netuid ?? row.subnet_id ?? row.id),
        name: String(row.name ?? row.subnet_name ?? ("Subnet " + (row.netuid ?? row.id))),
        repo: String(row.repo_url ?? row.github_repo ?? row.github_url ?? ""),
      })).filter((row: any) => Number.isInteger(row.netuid) && row.netuid >= 1 && row.netuid <= 999);
      if (fresh.length) {
        subnets = fresh.sort((a: any, b: any) => { const pa = a.netuid === 0 ? 1 : 0; const pb = b.netuid === 0 ? 1 : 0; return pa - pb || a.netuid - b.netuid; });
        state.subnets = subnets;
        state.subnets_refreshed_at = new Date().toISOString();
      }
    }
    if (!subnets.length) throw new Error("Subnet list unavailable");

    const cursor = Number.isInteger(Number(state.cursor)) ? Number(state.cursor) : 0;
    const index = ((cursor % subnets.length) + subnets.length) % subnets.length;
    const subnet = subnets[index];
    netuid = subnet.netuid;
    const now = new Date();
    const nowIso = now.toISOString();
    const metrics: any[] = [];
    let subnetDetail: any = null;
    let metagraphProfile: any = null;
    let taoMarketDetail: any = null;

    // Resolve the official repository from the public subnet detail identity when available.
    try {
      const { data: detail } = await fetchJson("https://api.tao.com/data/v1/bittensor/subnets/" + netuid);
      subnetDetail = detail;
      const candidate = deepValue(detail, ["github_repo", "repo_url", "github_url", "github"]);
      const repoUrl = typeof candidate === "string"
        ? candidate
        : candidate && typeof candidate === "object"
          ? String(candidate.url || candidate.html_url || candidate.href || "")
          : "";
      if (/^https?:\/\/github\.com\/[^/]+\/[^/#?]+/i.test(repoUrl)) {
        subnet.repo = repoUrl;
        if (Array.isArray(state.subnets) && state.subnets[index]) state.subnets[index].repo = repoUrl;
      }
    } catch (_) {}

    // TaoMarketCap public subnet identity includes owner-declared GitHub links.
    try {
      const { data: tmcDetail } = await fetchJson("https://api.taomarketcap.com/public/v1/subnets/" + netuid + "/");
      taoMarketDetail = tmcDetail;
      const tmcRepo = deepValue(tmcDetail, ["githubRepo", "github_repo", "repo_url"]);
      const tmcRepoUrl = typeof tmcRepo === "string" ? tmcRepo : tmcRepo && typeof tmcRepo === "object" ? String(tmcRepo.url || tmcRepo.href || "") : "";
      if (!subnet.repo && tmcRepoUrl.startsWith("https://github.com/") && tmcRepoUrl.split("/").length >= 5) {
        subnet.repo = tmcRepoUrl;
        if (Array.isArray(state.subnets) && state.subnets[index]) state.subnets[index].repo = tmcRepoUrl;
      }
    } catch (e) {
      errors.push("SN " + netuid + " TaoMarketCap identity: " + String(e).slice(0, 90));
    }

    // Metagraphed profile is a second public registry for canonical repo, website, docs and declared socials.
    try {
      const { data: profile } = await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/profile");
      metagraphProfile = profile;
      const repoCandidate = deepValue(profile, ["repository", "source_repo", "repo_url", "github_repo"]);
      const profileRepo = typeof repoCandidate === "string" ? repoCandidate :
        repoCandidate && typeof repoCandidate === "object" ? String(repoCandidate.url || repoCandidate.html_url || repoCandidate.href || "") : "";
      if (!subnet.repo && /^https?:\/\/github\.com\/[^/]+\/[^/#?]+/i.test(profileRepo)) {
        subnet.repo = profileRepo;
        if (Array.isArray(state.subnets) && state.subnets[index]) state.subnets[index].repo = profileRepo;
      }
      const profileOwner = deepValue(profile, ["owner_coldkey", "ownerColdkey"]);
      if (profileOwner && subnetDetail && typeof subnetDetail === "object") {
        subnetDetail.subnet_data = subnetDetail.subnet_data || {};
        subnetDetail.subnet_data.owner_coldkey = subnetDetail.subnet_data.owner_coldkey || String(profileOwner);
      }
    } catch (e) {
      errors.push("SN " + netuid + " Metagraphed profile: " + String(e).slice(0, 100));
    }

    // Verified repositories: only projects whose own README explicitly identifies the subnet.
    const verifiedRepoMap: Record<number, string> = {
      2: "https://github.com/DaniLabsAI/subnet",
      51: "https://github.com/Datura-ai/lium-io",
      100: "https://github.com/CortexLM/cortex"
    };
    if (netuid !== null && !subnet.repo && verifiedRepoMap[netuid]) {
      subnet.repo = verifiedRepoMap[netuid];
      if (Array.isArray(state.subnets) && state.subnets[index]) state.subnets[index].repo = subnet.repo;
    }

    // Public surface health: independently probed by Metagraphed every 15 minutes.
    // This measures reachable subnet APIs/docs, not product quality or social activity.
    try {
      const { data: healthPayload } = await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/health?limit=1000");
      const findSurfaceRows = (node: any, depth = 0): any[] => {
        if (!node || depth > 7) return [];
        if (Array.isArray(node)) {
          if (node.some((row: any) => row && typeof row === "object" && typeof row.status === "string")) return node;
          for (const item of node) { const found = findSurfaceRows(item, depth + 1); if (found.length) return found; }
          return [];
        }
        if (typeof node === "object") {
          for (const key of ["data", "surfaces", "results", "items", "health", "records", "_embedded"]) {
            if (node[key] !== undefined) { const found = findSurfaceRows(node[key], depth + 1); if (found.length) return found; }
          }
          for (const value of Object.values(node)) { const found = findSurfaceRows(value, depth + 1); if (found.length) return found; }
        }
        return [];
      };
      const surfaces = findSurfaceRows(healthPayload);
      const known = surfaces.filter((row: any) => ["ok", "degraded", "failed"].includes(String(row?.status || "").toLowerCase()));
      const okCount = known.filter((row: any) => String(row.status).toLowerCase() === "ok").length;
      const degradedCount = known.filter((row: any) => String(row.status).toLowerCase() === "degraded").length;
      const failedCount = known.filter((row: any) => String(row.status).toLowerCase() === "failed").length;
      const kinds = [...new Set(surfaces.map((row: any) => String(row?.kind || "surface inconnue")))];
      const status = !known.length ? "unknown" : failedCount === known.length ? "red" : (degradedCount || failedCount) ? "yellow" : "green";
      metrics.push({
        indicator: "api",
        status,
        value: {
          detail: !known.length ? "Aucune interface publique vérifiée dans le registre" :
            okCount + " interface(s) OK · " + degradedCount + " dégradée(s) · " + failedCount + " en échec",
          surfaces_total: surfaces.length,
          surfaces_verified: known.length,
          surfaces_ok: okCount,
          surfaces_degraded: degradedCount,
          surfaces_failed: failedCount,
          kinds,
          probe_source: "Metagraphed · sondes publiques toutes les 15 minutes",
          measured_as: "availability_only"
        },
        source: "Metagraphed public health API",
        verified_at: nowIso
      });
    } catch (e) {
      errors.push("SN " + netuid + " public surface health: " + String(e).slice(0, 120));
      metrics.push({ indicator: "api", status: "unknown", value: { detail: "Registre de disponibilité temporairement inaccessible" }, source: "Metagraphed public health API", verified_at: null });
    }

    // Exact GitHub commit counts from the pagination Link header (per_page=1).
    try {
      const match = String(subnet.repo || "").match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)/i);
      if (!match) {
        metrics.push({ indicator: "github", status: "unknown", value: { detail: "Dépôt GitHub officiel non identifié" }, source: "GitHub API", verified_at: null });
      } else {
        const countCommits = async (days: number): Promise<number> => {
          const since = new Date(now.getTime() - days * 86400000).toISOString();
          const url = "https://api.github.com/repos/" + encodeURIComponent(match[1]) + "/" + encodeURIComponent(match[2]) +
            "/commits?since=" + encodeURIComponent(since) + "&until=" + encodeURIComponent(nowIso) + "&per_page=1";
          const response = await fetch(url, {
            headers: { accept: "application/vnd.github+json", "User-Agent": "TaoZoom-health-collector/1.0" },
            signal: AbortSignal.timeout(9000),
          });
          if (!response.ok) throw new Error("GitHub HTTP " + response.status);
          const rows = await response.json();
          if (!Array.isArray(rows)) throw new Error("GitHub response invalid");
          if (!rows.length) return 0;
          const link = response.headers.get("Link") || "";
          const last = link.match(/<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="last"/i);
          if (last) return Number(last[1]);
          const next = link.match(/<[^>]*[?&]page=(\d+)[^>]*>;\s*rel="next"/i);
          if (next) return Number(next[1]) - 1;
          return rows.length;
        };
        const [d7, d30] = await Promise.all([countCommits(7), countCommits(30)]);
        const status = d30 === 0 ? "red" : d30 <= 10 ? "yellow" : "green";
        metrics.push({
          indicator: "github",
          status,
          value: { detail: d7 + " commit(s) sur 7 jours · " + d30 + " sur 30 jours · seuils: rouge 0 / jaune 1–10 / vert >10", commits_7d: d7, commits_30d: d30, exact: true, repository: subnet.repo, thresholds: { red: 0, yellow_min: 1, yellow_max: 10, green_min_exclusive: 10 } },
          source: "GitHub API · " + subnet.repo,
          verified_at: nowIso
        });
      }
    } catch (e) {
      errors.push("SN " + netuid + " GitHub: " + String(e).slice(0, 120));
      metrics.push({ indicator: "github", status: "unknown", value: { detail: "Comptage GitHub temporairement indisponible" }, source: "GitHub API", verified_at: null });
    }

    // Count distinct coldkeys with positive miner incentive; dual-role neurons still count as miners.
    try {
      const taoKey=(typeof body?.tao_app_api_key==="string"?body.tao_app_api_key:"")||Deno.env.get("TAO_APP_API_KEY")||"";
      const sources:any[]=[];
      if(taoKey)sources.push({name:"TAO.app metagraph",url:"https://api.tao.app/api/beta/analytics/subnets/metagraph/"+netuid,headers:{"X-API-Key":taoKey}});
      sources.push({name:"TaoMarketCap metagraph",url:"https://api.taomarketcap.com/public/v1/subnets/neurons/"+netuid+"/"});
      sources.push({name:"Metagraphed metagraph",url:"https://api.metagraph.sh/api/v1/subnets/"+netuid+"/metagraph"});
      const findRows=(n:any,d=0):any[]=>{if(!n||d>8)return[];if(Array.isArray(n))return n;if(typeof n!=="object")return[];for(const k of ["neurons","results","items","data","metagraph","subnet","_embedded"]){if(n[k]!==undefined){const z=findRows(n[k],d+1);if(z.length)return z;}}for(const v of Object.values(n)){if(v&&typeof v==="object"){const z=findRows(v,d+1);if(z.length)return z;}}return[];};
      let neurons:any[]=[];let minerSource="";let payload:any=null;const failures:string[]=[];
      for(const src of sources){try{const {data}=await fetchJson(src.url,12000,src.headers||{});const rows=findRows(data);const hi=rows.some((r:any)=>deepNumber(r,["incentive","incentive_ratio","incentive_alpha_rao","incentive_rao","miner_incentive"])!==null);const hc=rows.some((r:any)=>deepValue(r,["coldkey","cold_key","coldkey_ss58","coldkey_address","coldkey_address_ss58","owner"])!==null);const hasMinerRole=rows.some((r:any)=>deepValue(r,["is_miner","isMiner","validator_permit","validatorPermit"])!==null);if(!rows.length||!hi||!hc||!hasMinerRole)throw new Error("schéma sans incentive/coldkey/rôle mineur");neurons=rows;payload=data;minerSource=src.name;break;}catch(e){failures.push(src.name+": "+String(e).slice(0,80));}}
      if(!neurons.length)throw new Error(failures.join(" | ")||"aucun metagraph exploitable");
      const inc=(r:any)=>deepNumber(r,["incentive","incentive_ratio","incentive_alpha_rao","incentive_rao","miner_incentive"]);
      const rewarded=neurons.filter((r:any)=>{
        if((inc(r)??0)<=0)return false;
        const isMiner=deepValue(r,["is_miner","isMiner"]);
        if(isMiner!==null)return isMiner===true||String(isMiner).toLowerCase()==="true";
        const permit=deepValue(r,["validator_permit","validatorPermit"]);
        return permit!==null&&(permit===false||String(permit).toLowerCase()==="false");
      });
      const keyOf=(r:any)=>{const k=String(deepValue(r,["coldkey","cold_key","coldkey_ss58","coldkey_address","coldkey_address_ss58","owner"])||"").trim();return /^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(k)?k:"";};
      const keys=rewarded.map(keyOf).filter(Boolean);const distinct=[...new Set(keys)];const missing=rewarded.length-keys.length;const complete=missing===0;const count=distinct.length;
      const status=!complete?"unknown":count>100?"green":count>=20?"yellow":"red";
      metrics.push({indicator:"miners",status,value:{detail:complete?count+" coldkey(s) distincte(s) avec incentive mineur positif · rouge <20 / jaune 20–100 / vert >100":count+" coldkey(s) vérifiée(s) sur "+rewarded.length+" neurone(s) rémunéré(s) · couverture incomplète",miners:count,distinct_rewarded_coldkeys:count,rewarded_neurons:rewarded.length,total_neurons:neurons.length,coldkey_coverage:keys.length+"/"+rewarded.length,missing_coldkeys:missing,block_number:deepNumber(payload,["block_number","source_block","at_block"]),complete,thresholds:{red_max_exclusive:20,yellow_min:20,yellow_max:100,green_min_exclusive:100}},source:minerSource+" · coldkeys distinctes / incentive positif",verified_at:complete?nowIso:null});
    }catch(e){errors.push("SN "+netuid+" miners: "+String(e).slice(0,150));metrics.push({indicator:"miners",status:"unknown",value:{detail:"Aucune source n'a fourni un couple coldkey + incentive complet; zéro non supposé"},source:"TAO.app / TaoMarketCap / Metagraphed",verified_at:null});}

    // Owner conviction from the public TAO data API.
    try {
      const { data } = await fetchJson("https://api.tao.com/data/v1/bittensor/subnets/" + netuid + "/conviction");
      const ownerConviction = deepNumber(data, ["owner_conviction_alpha_rao", "owner_conviction_rao", "owner_conviction_alpha", "owner_conviction"]);
      if (ownerConviction === null) {
        metrics.push({ indicator: "lock", status: "unknown", value: { detail: "Conviction owner non publiée" }, source: "TAO Public Data API", verified_at: null });
      } else {
        metrics.push({ indicator: "lock", status: ownerConviction > 0 ? "green" : "red", value: { detail: ownerConviction > 0 ? ownerConviction + " α de conviction owner" : "Aucune conviction owner détectée", owner_conviction_alpha: ownerConviction }, source: "TAO Public Data API", verified_at: nowIso });
      }
    } catch (e) {
      errors.push("SN " + netuid + " conviction: " + String(e).slice(0, 120));
      metrics.push({ indicator: "lock", status: "unknown", value: { detail: "Source conviction indisponible" }, source: "TAO Public Data API", verified_at: null });
    }

    // Owner concentration: top 20 plus an exact coldkey lookup.
    // The full holder distribution is refreshed once per day per subnet to keep within public API quotas.
    try {
      const ownerState = await db("taozoom_health_current?netuid=eq." + netuid + "&indicator=eq.owner&select=value,verified_at&limit=1");
      const previousOwner = ownerState?.[0] || null;
      const ownerIsStale = !previousOwner?.verified_at || Date.now() - Date.parse(previousOwner.verified_at) > 24 * 60 * 60 * 1000;
      if (ownerIsStale && netuid !== 0) {
        let ownerColdkey = String(subnetDetail?.subnet_data?.owner_coldkey || deepValue(metagraphProfile, ["owner_coldkey"]) || "");
        if (!/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerColdkey)) {
          // Current protocol owner fallback from the dedicated on-chain owner-capture endpoint.
          // Do not substitute the persistent cache here: it is historical when the live source fails.
          try {
            const captureResponse = await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/owner-capture", 10000);
            const capturePayload = captureResponse.data?.data ?? captureResponse.data;
            const capturedOwner = capturePayload?.owner_coldkey ?? capturePayload?.owner?.coldkey ?? null;
            if (typeof capturedOwner === "string" && /^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(capturedOwner)) {
              ownerColdkey = capturedOwner;
            }
          } catch (_) {}
        }
        if (!ownerColdkey || !/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerColdkey)) {
          throw new Error("Coldkey owner absente ou invalide dans le détail on-chain");
        }

        const holdersBase = "https://api.taomarketcap.com/public/v1/accounts/subnet-holders/" + netuid + "/";
        const topResponse = await fetchJson(holdersBase + "?limit=100&offset=0&order_by=total_alpha&sort=desc");
        const topPayload = topResponse.data;
        // TaoMarketCap has returned both flat and nested response envelopes.
        // Accept only recognized row arrays; never turn a missing count into zero.
        const topRows = Array.isArray(topPayload?.results) ? topPayload.results
          : Array.isArray(topPayload?.data?.results) ? topPayload.data.results
          : Array.isArray(topPayload?.holders) ? topPayload.holders
          : Array.isArray(topPayload?.data) ? topPayload.data
          : [];
        const rawHoldersCount = topPayload?.count ?? topPayload?.data?.count ??
          topPayload?.pagination?.total ?? topPayload?.total_count ?? null;
        const holdersCount = rawHoldersCount === null ? null : Number(rawHoldersCount);
        if (holdersCount === null || !Number.isInteger(holdersCount) || holdersCount < 0) {
          throw new Error("Nombre de détenteurs absent ou invalide · count=" + String(rawHoldersCount));
        }
        if (holdersCount === 0) {
          metrics.push({
            indicator: "owner",
            status: "unknown",
            value: { detail: "Aucun détenteur Alpha publié par TaoMarketCap pour ce subnet · concentration non calculable", holders_count: 0, coverage: "empty_source" },
            source: "TaoMarketCap · subnet holders",
            verified_at: null
          });
        } else if (topRows.length < Math.min(20, holdersCount)) {
          throw new Error("Réponse holders non exploitable · count=" + String(rawHoldersCount) + " · lignes=" + topRows.length + " · clés=" + Object.keys(topPayload || {}).join(",").slice(0, 100));
        }

        if (holdersCount > 0) {
        const rankedTop = topRows.slice(0, Math.min(20, holdersCount));
        for (let i = 0; i < rankedTop.length; i++) {
          const rank = Number(rankedTop[i]?.rank);
          const pct = Number(rankedTop[i]?.percentage);
          if (rank !== i + 1 || !Number.isFinite(pct) || pct < 0) {
            throw new Error("Classement ou pourcentage holder invalide");
          }
        }
        const uniqueTop = new Set(rankedTop.map((row: any) => String(row?.coldkey || "").toLowerCase()));
        if (uniqueTop.size !== rankedTop.length || uniqueTop.has("")) {
          throw new Error("Doublon ou coldkey absente dans le Top 20");
        }

        const ownerUrl = holdersBase + "?coldkey=" + encodeURIComponent(ownerColdkey) + "&limit=1&offset=0&order_by=total_alpha&sort=desc";
        const ownerResponse = await fetchJson(ownerUrl);
        const ownerRows = Array.isArray(ownerResponse.data?.results) ? ownerResponse.data.results
          : Array.isArray(ownerResponse.data?.data?.results) ? ownerResponse.data.data.results
          : Array.isArray(ownerResponse.data?.data) ? ownerResponse.data.data
          : [];
        if (Number(ownerResponse.data?.count) !== 1 || ownerRows.length !== 1 ||
            String(ownerRows[0]?.coldkey || "").toLowerCase() !== ownerColdkey.toLowerCase()) {
          throw new Error("La position Alpha de l'owner n'est pas confirmée par la source");
        }

        const pctAt = (rank: number) => rankedTop.slice(0, Math.min(rank, holdersCount)).reduce((sum: number, row: any) => sum + Number(row.percentage), 0);
        const ownerPct = Number(ownerRows[0].percentage);
        const ownerRank = Number(ownerRows[0].rank);
        if (!Number.isFinite(ownerPct) || ownerPct < 0 || !Number.isInteger(ownerRank) || ownerRank < 1) {
          throw new Error("Part ou rang owner invalide");
        }
        const top5 = pctAt(5), top10 = pctAt(10), top20 = pctAt(20);
        const ownerStatus = ownerPct > 30 ? "red" : ownerPct > 11 ? "yellow" : "green";
        const detailText = "Owner " + ownerPct.toFixed(2) + "% de la supply · rang " + ownerRank + "/" + holdersCount +
          " · Top 5 " + top5.toFixed(2) + "% · Top 10 " + top10.toFixed(2) + "% · Top 20 " + top20.toFixed(2) + "%";
        metrics.push({
          indicator: "owner",
          status: ownerStatus,
          value: {
            detail: detailText,
            owner_pct: ownerPct,
            owner_rank: ownerRank,
            owner_coldkey: ownerColdkey,
            holders_count: holdersCount,
            top5_pct: top5,
            top10_pct: top10,
            top20_pct: top20,
            percentage_basis: "Pourcentage déclaré par TaoMarketCap sur la distribution des détenteurs",
            thresholds: { green_max_inclusive: 11, yellow_min_exclusive: 11, yellow_max_inclusive: 30, red_min_exclusive: 30 },
            threshold_defined: true
          },
          source: "TaoMarketCap · subnet holders",
          verified_at: nowIso
        });
        }
      }
    } catch (e) {
      errors.push("SN " + netuid + " owner concentration: " + String(e).slice(0, 220));
      // Preserve the last verified owner snapshot; never replace it with a false zero.
    }

    // One authenticated Bittensor.ai page request supplies buyback, revenue and net-emission.
    // This avoids spending three quota units per subnet and keeps all three indicators on one snapshot.
    let subnetAnalyticsPayload: any = null;
    let subnetAnalyticsError: any = null;
    try {
      const analyticsResponse = await fetchJson(
        "https://api.bittensor.ai/api/v2/subnets/" + netuid + "?include=buyback,revenue,net_emission",
        20000,
        { Authorization: "Bearer " + bittensorApiKey, "X-API-Key": bittensorApiKey }
      );
      subnetAnalyticsPayload = analyticsResponse.data;
      const responseNetuid = Number(subnetAnalyticsPayload?.meta?.netuid ?? subnetAnalyticsPayload?.data?.netuid);
      if (Number.isFinite(responseNetuid) && responseNetuid !== netuid) {
        throw new Error("Bittensor.ai subnet analytics netuid mismatch");
      }
    } catch (e) {
      subnetAnalyticsError = e;
    }

    // Owner economics: Bittensor.ai chain-derived daily revenue, separated by economic leg.
    // owner_cut is protocol revenue; owner-validator dividends are reported separately and never added to it.
    try {
      if (!subnetAnalyticsPayload) throw subnetAnalyticsError || new Error("Bittensor.ai subnet analytics unavailable");
      const ownerPayload = subnetAnalyticsPayload;
      const ownerSection = ownerPayload?.meta?.sections?.revenue || {};
      const ownerRows = Array.isArray(ownerPayload?.data?.revenue) ? ownerPayload.data.revenue : [];
      const ownerMeta = ownerSection.meta && typeof ownerSection.meta === "object" ? ownerSection.meta : {};
      if (!Array.isArray(ownerPayload?.data?.revenue)) {
        throw new Error("Bittensor.ai revenue section unavailable: " + String(ownerSection.unavailable_reason || "no data"));
      }
      if (ownerMeta.netuid !== undefined && Number(ownerMeta.netuid) !== netuid) throw new Error("Bittensor.ai revenue netuid mismatch");
      const toAlpha = (raw: any): number | null => raw === null || raw === undefined || raw === "" || !Number.isFinite(Number(raw)) ? null : Number(raw) / 1e9;
      const ownerSeriesRaw = ownerRows.map((row: any) => ({
        day: row?.day ?? null,
        day_end_height: row?.day_end_height ?? null,
        owner_cut_alpha_rao: row?.owner_cut_alpha_rao ?? null,
        owner_cut_alpha: toAlpha(row?.owner_cut_alpha_rao),
        owner_cut_spot_tao_rao: row?.owner_cut_spot_tao_rao ?? null,
        owner_cut_spot_tao: toAlpha(row?.owner_cut_spot_tao_rao),
        owner_validator_dividends_alpha_rao: row?.owner_validator_dividends_alpha_rao ?? null,
        owner_validator_dividends_alpha: toAlpha(row?.owner_validator_dividends_alpha_rao),
        owner_validator_dividends_spot_tao_rao: row?.owner_validator_dividends_spot_tao_rao ?? null,
        owner_validator_dividends_spot_tao: toAlpha(row?.owner_validator_dividends_spot_tao_rao),
        recycled_registration_tao_rao: row?.recycled_registration_tao_rao ?? null,
        recycled_registration_tao: toAlpha(row?.recycled_registration_tao_rao),
        recycled_alpha_rao: row?.recycled_alpha_rao ?? null,
        recycled_alpha: toAlpha(row?.recycled_alpha_rao),
        participant_emission_alpha_rao: row?.participant_emission_alpha_rao ?? null,
        participant_emission_alpha: toAlpha(row?.participant_emission_alpha_rao),
        close_price_tao: row?.close_price_tao ?? null
      }));
      // Normalize daily rows: one observation per calendar day, sorted oldest to newest.
      // This prevents duplicate or reverse-ordered API rows from inflating coverage or mislabeling latest.
      const ownerByDay = new Map<string, any>();
      for (const row of ownerSeriesRaw) {
        if (typeof row.day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(row.day) && Number.isFinite(Date.parse(row.day + "T00:00:00Z")) && new Date(row.day + "T00:00:00Z").toISOString().slice(0, 10) === row.day) ownerByDay.set(row.day, row);
      }
      const ownerSeries = [...ownerByDay.values()].sort((a: any, b: any) => a.day.localeCompare(b.day));
      const ownerRowsWithCoreValues = ownerSeries.filter((row: any) =>
        row.owner_cut_alpha !== null && row.owner_validator_dividends_alpha !== null
      ).length;
      const last30OwnerRows = ownerSeries.slice(-30);
      const last30AreConsecutive = last30OwnerRows.length === 30 && last30OwnerRows.every((row: any, index: number, rows: any[]) =>
        index === 0 || Date.parse(row.day + "T00:00:00Z") - Date.parse(rows[index - 1].day + "T00:00:00Z") === 86400000
      );
      const ownerLatestDay = ownerSeries.length ? ownerSeries[ownerSeries.length - 1].day : null;
      const ownerLatestAgeDays = typeof ownerLatestDay === "string"
        ? (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.parse(ownerLatestDay + "T00:00:00Z")) / 86400000
        : Number.POSITIVE_INFINITY;
      // Do not call an old 30-day history "healthy": the latest daily observation must be recent.
      const ownerLatestFresh = ownerLatestAgeDays >= -1 && ownerLatestAgeDays <= 3;
      const ownerCoverageComplete = last30AreConsecutive && ownerLatestFresh && last30OwnerRows.every((row: any) =>
        row.owner_cut_alpha !== null && row.owner_validator_dividends_alpha !== null
      );
      const ownerStatus = ownerCoverageComplete ? "green" : ownerLatestFresh && ownerSeries.length > 0 && ownerRowsWithCoreValues > 0 ? "yellow" : "unknown";
      metrics.push({
        indicator: "owner_economics",
        status: ownerStatus,
        value: {
          detail: ownerSeries.length
            ? ownerRowsWithCoreValues + "/" + ownerSeries.length + " journées avec owner cut et dividendes owner mesurés · deux revenus conservés séparément"
            : "Aucune journée de revenu owner disponible; aucune valeur assimilée à zéro",
          window: "30d",
          point_count: ownerSeries.length,
          measured_days: ownerRowsWithCoreValues,
          coverage_complete_30d: ownerCoverageComplete,
          from_day: ownerMeta.from_day ?? null,
          to_day: ownerMeta.to_day ?? null,
          history_from_day: ownerMeta.history_from_day ?? null,
          generation: ownerMeta.generation ?? null,
          life_first_day: ownerMeta.life_first_day ?? null,
          life_scoped: ownerMeta.life_scoped ?? null,
          owner_hotkey: ownerMeta.owner_hotkey ?? null,
          series: ownerSeries,
          latest: ownerSeries.length ? ownerSeries[ownerSeries.length - 1] : null,
          interpretation: "owner_cut = revenu protocolaire; owner_validator_dividends = validator_take + nominator_dividend crédités au hotkey owner actuel. Ces montants ne sont jamais additionnés. Les champs recyclés restent distincts."
        },
        source: "Bittensor.ai API v2 · /subnets/{netuid}?include=revenue",
        verified_at: nowIso
      });
    } catch (e) {
      errors.push("SN " + netuid + " owner economics: " + String(e).slice(0, 160));
      metrics.push({
        indicator: "owner_economics", status: "unknown",
        value: { detail: "Bittensor.ai revenue indisponible; dernière mesure conservée si elle existe, aucune valeur assimilée à zéro", window: "30d", stale: true },
        source: "Bittensor.ai API v2 · revenue",
        verified_at: null
      });
    }

    // Emission split: exact chain emission legs from the net-emission windows.
    // Raw RAO strings are retained; converted alpha values are convenience fields only.
    try {
      if (!subnetAnalyticsPayload) throw subnetAnalyticsError || new Error("Bittensor.ai subnet analytics unavailable");
      const splitPayload = subnetAnalyticsPayload;
      const splitSection = splitPayload?.meta?.sections?.net_emission || {};
      const splitRows = Array.isArray(splitPayload?.data?.net_emission) ? splitPayload.data.net_emission : [];
      const splitMeta = splitSection.meta && typeof splitSection.meta === "object" ? splitSection.meta : {};
      if (!Array.isArray(splitPayload?.data?.net_emission)) {
        throw new Error("Bittensor.ai net-emission section unavailable: " + String(splitSection.unavailable_reason || "no data"));
      }
      if (splitMeta.netuid !== undefined && Number(splitMeta.netuid) !== netuid) throw new Error("Bittensor.ai net-emission netuid mismatch");
      const toAlpha = (raw: any): number | null => raw === null || raw === undefined || raw === "" || !Number.isFinite(Number(raw)) ? null : Number(raw) / 1e9;
      const splitWindows = splitRows.map((row: any) => {
        const components = row?.emitted_by_component_alpha_rao && typeof row.emitted_by_component_alpha_rao === "object"
          ? row.emitted_by_component_alpha_rao : {};
        const componentsAlpha: Record<string, number> = {};
        for (const [key, raw] of Object.entries(components)) {
          const value = toAlpha(raw);
          if (value !== null) componentsAlpha[key] = value;
        }
        return {
          window_days: Number(row?.window_days),
          from_day: row?.from_day ?? null,
          to_day: row?.to_day ?? null,
          days_available: row?.days_available ?? row?.days_built ?? null,
          complete: row?.complete === true,
          floored_at_life: row?.floored_at_life ?? null,
          emitted_alpha_rao: row?.emitted_alpha_rao ?? null,
          emitted_alpha: toAlpha(row?.emitted_alpha_rao),
          emitted_participants_alpha_rao: row?.emitted_participants_alpha_rao ?? null,
          emitted_participants_alpha: toAlpha(row?.emitted_participants_alpha_rao),
          injected_alpha_rao: row?.injected_alpha_rao ?? null,
          injected_alpha: toAlpha(row?.injected_alpha_rao),
          burned_alpha_rao: row?.burned_alpha_rao ?? null,
          burned_alpha: toAlpha(row?.burned_alpha_rao),
          recycled_alpha_rao: row?.recycled_alpha_rao ?? null,
          recycled_alpha: toAlpha(row?.recycled_alpha_rao),
          net_alpha_rao: row?.net_alpha_rao ?? null,
          net_alpha: toAlpha(row?.net_alpha_rao),
          emitted_by_component_alpha_rao: components,
          emitted_by_component_alpha: componentsAlpha
        };
      }).sort((a: any, b: any) => a.window_days - b.window_days);
      const requiredEmissionComponents = ["miner_incentive", "validator_take", "nominator_dividend", "owner_cut", "root_take"];
      const isRecentWindowEnd = (day: any) => {
        if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
            !Number.isFinite(Date.parse(day + "T00:00:00Z")) ||
            new Date(day + "T00:00:00Z").toISOString().slice(0, 10) !== day) return false;
        const ageDays = (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - Date.parse(day + "T00:00:00Z")) / 86400000;
        return ageDays >= -1 && ageDays <= 3;
      };
      const hasCompleteWindow = (row: any, days: number) => {
        const availableDays = Number(row.days_available);
        if (row.window_days !== days || !row.complete || row.floored_at_life === true ||
            !isRecentWindowEnd(row.to_day) ||
            !Number.isFinite(availableDays) || availableDays < days ||
            row.emitted_alpha === null || row.emitted_participants_alpha === null ||
            row.injected_alpha === null || row.burned_alpha === null ||
            row.recycled_alpha === null || row.net_alpha === null) return false;
        return requiredEmissionComponents.every(component => {
          const raw = row.emitted_by_component_alpha_rao?.[component];
          return raw !== null && raw !== undefined && raw !== "" && Number.isFinite(Number(raw));
        });
      };
      const validatedWindows = splitWindows.map((row: any) => ({
        ...row,
        validated_complete: hasCompleteWindow(row, row.window_days)
      }));
      const hasCompleteDay = validatedWindows.some((row: any) => row.window_days === 1 && row.validated_complete);
      const allWindowsComplete = [1, 7, 30].every(days =>
        validatedWindows.some((row: any) => row.window_days === days && row.validated_complete)
      );
      const splitStatus = allWindowsComplete ? "green" : hasCompleteDay ? "yellow" : "unknown";
      metrics.push({
        indicator: "emission_split",
        status: splitStatus,
        value: {
          detail: validatedWindows.length
            ? validatedWindows.map((row: any) => row.window_days + "j " + (row.validated_complete ? "couverture validée" : row.complete ? "réponse complète mais champs/couverture/actualité insuffisants" : "partiel")).join(" · ") + " · émissions par composante, injection, burn et recyclage séparés"
            : "Aucune fenêtre d'émission disponible; aucune valeur assimilée à zéro",
          windows: validatedWindows,
          complete_windows: validatedWindows.filter((row: any) => row.validated_complete).map((row: any) => row.window_days),
          last_day: splitMeta.last_day ?? null,
          history_from_day: splitMeta.history_from_day ?? null,
          generation: splitMeta.generation ?? null,
          life_first_day: splitMeta.life_first_day ?? null,
          life_scoped: splitMeta.life_scoped ?? null,
          rule: "émission totale = émission participants + alpha injecté; net = émission totale - alpha brûlé - alpha recyclé. Les composantes owner, validateurs, mineurs, root et basket restent séparées."
        },
        source: "Bittensor.ai API v2 · /subnets/{netuid}?include=net_emission",
        verified_at: nowIso
      });
    } catch (e) {
      errors.push("SN " + netuid + " emission split: " + String(e).slice(0, 160));
      metrics.push({
        indicator: "emission_split", status: "unknown",
        value: { detail: "Bittensor.ai net-emission indisponible; dernière mesure conservée si elle existe, aucune valeur assimilée à zéro", stale: true },
        source: "Bittensor.ai API v2 · net-emission",
        verified_at: null
      });
    }

    // Prefer authenticated Bittensor.ai chain-level 30d burn and owner buyback metrics.
    // Rაო values are converted to TAO/alpha by dividing by 1e9. Gross owner pool buys remain separate.
    let burnRefreshError: string | null = null;
    try {
      const btPayload = subnetAnalyticsPayload;
      if (!btPayload) throw subnetAnalyticsError || new Error("Bittensor.ai subnet analytics unavailable");
      const toUnits = (raw: any): number | null => {
        if (raw === null || raw === undefined || raw === "") return null;
        const n = Number(raw);
        return Number.isFinite(n) ? n / 1e9 : null;
      };
      const burnAlpha = toUnits(deepValue(btPayload, ["alpha_burned_30d_rao"]));
      const buybackTao = toUnits(deepValue(btPayload, ["owner_buyback_burn_30d_tao_rao"]));
      const buybackAlpha = toUnits(deepValue(btPayload, ["owner_buyback_burn_30d_alpha_rao"]));
      const ownerPoolBuysTao = toUnits(deepValue(btPayload, ["owner_pool_buys_30d_tao_rao"]));
      const ownerPoolBuysAlpha = toUnits(deepValue(btPayload, ["owner_pool_buys_30d_alpha_rao"]));
      if (burnAlpha === null && buybackTao === null && buybackAlpha === null && ownerPoolBuysTao === null && ownerPoolBuysAlpha === null) {
        throw new Error("Bittensor.ai response does not contain numeric 30d buyback fields");
      }
      const fieldCoverage = { alpha_burn_30d: burnAlpha !== null, buyback_tao_30d: buybackTao !== null, buyback_alpha_30d: buybackAlpha !== null, owner_pool_buys_tao_30d: ownerPoolBuysTao !== null, owner_pool_buys_alpha_30d: ownerPoolBuysAlpha !== null };
      const missingFields = Object.entries(fieldCoverage).filter(([, available]) => !available).map(([field]) => field);
      const complete = missingFields.length === 0;
      // A buyback burn may be reported in TAO or Alpha; gross pool purchases are deliberately excluded.
      const ownerBuybackPositive = (buybackTao !== null && buybackTao > 0) || (buybackAlpha !== null && buybackAlpha > 0);
      const networkBurnPositive = burnAlpha !== null && burnAlpha > 0;
      const positive = networkBurnPositive || ownerBuybackPositive;
      metrics.push({
        indicator: "burn",
        status: complete ? ((networkBurnPositive && ownerBuybackPositive) ? "green" : positive ? "yellow" : "red") : positive ? "yellow" : "unknown",
        value: {
          detail: "Bittensor.ai · burn alpha 30j : " + (burnAlpha === null ? "non publié" : burnAlpha + " α") +
            " · buyback brûlé owner 30j : " + (buybackTao === null ? "non publié" : buybackTao + " τ") +
            " · achats pool owner distincts : " + (ownerPoolBuysTao === null ? "non publié" : ownerPoolBuysTao + " τ"),
          alpha_burn_30d: burnAlpha,
          buybacks_30d: buybackTao,
          buyback_alpha_30d: buybackAlpha,
          owner_pool_buys_tao_30d: ownerPoolBuysTao,
          owner_pool_buys_alpha_30d: ownerPoolBuysAlpha,
          coverage: complete ? "complete" : "partial",
          field_coverage: fieldCoverage,
          missing_fields: missingFields,
          zero_is_measured: true,
          source_fields: ["alpha_burned_30d_rao", "owner_buyback_burn_30d_tao_rao", "owner_buyback_burn_30d_alpha_rao", "owner_pool_buys_30d_tao_rao", "owner_pool_buys_30d_alpha_rao"]
        },
        source: "Bittensor.ai API v2 · /subnets/{netuid}?include=buyback,revenue,net_emission",
        verified_at: nowIso
      });
    } catch (btError) {
      burnRefreshError = String(btError).slice(0, 220);
      errors.push("SN " + netuid + " Bittensor.ai burn source: " + burnRefreshError.slice(0, 120));

      // Secondary chain evidence: AddStakeBurn events prove observed burn activity,
      // but do NOT identify the owner/coldkey and are NOT equivalent to owner buybacks.
      let eventFallbackSucceeded = false;
      // The events endpoint uses the same Bittensor.ai plan quota as the subnet
      // analytics endpoint. Do not spend a second request when the provider has
      // explicitly returned 429; preserve the last verified snapshot instead.
      const providerRateLimited = /\bHTTP 429\b/.test(String(btError));
      try {
        if (providerRateLimited) throw new Error("Bittensor.ai daily quota exhausted; events fallback skipped");
        const fromTime = new Date(now.getTime() - 30 * 86400000).toISOString();
        const query = new URLSearchParams({
          event: "SubtensorModule.AddStakeBurn",
          phase: "extrinsic",
          netuid: String(netuid),
          from_time: fromTime,
          to_time: nowIso,
          order: "desc",
          limit: "1000"
        });
        const eventRows: any[] = [];
        let cursor = "";
        let pages = 0;
        let coverage: any = null;
        let pageComplete = false;
        while (pages < 4) {
          const pageUrl = "https://api.bittensor.ai/api/v2/events?" + query.toString() +
            (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
          const eventResponse = await fetch(pageUrl, {
            headers: { accept: "application/json", Authorization: "Bearer " + bittensorApiKey, "X-API-Key": bittensorApiKey },
            signal: AbortSignal.timeout(15000)
          });
          if (!eventResponse.ok) throw new Error("Bittensor.ai events HTTP " + eventResponse.status);
          const eventPayload = await eventResponse.json();
          if (!Array.isArray(eventPayload?.data) || !eventPayload?.meta) throw new Error("Bittensor.ai events schema invalid");
          eventRows.push(...eventPayload.data);
          coverage = eventPayload.meta.coverage ?? coverage;
          cursor = String(eventPayload.meta?.page?.next_cursor || "");
          pages++;
          if (!cursor) { pageComplete = true; break; }
        }
        const parseRao = (raw: any): bigint | null => {
          if (raw === null || raw === undefined || !/^\d+$/.test(String(raw))) return null;
          return BigInt(String(raw));
        };
        const matchingEvents = eventRows.filter((row: any) =>
          row?.event?.pallet === "SubtensorModule" &&
          row?.event?.name === "AddStakeBurn" &&
          row?.phase === "extrinsic" &&
          row?.time && Date.parse(row.time) >= now.getTime() - 30 * 86400000 &&
          Date.parse(row.time) < now.getTime()
        );
        const amounts = matchingEvents.map((row: any) => parseRao(row?.args?.amount));
        const alphas = matchingEvents.map((row: any) => parseRao(row?.args?.alpha));
        const fieldsValid = matchingEvents.length > 0 && amounts.every((v: any) => v !== null) && alphas.every((v: any) => v !== null);
        if (matchingEvents.length > 0 && !fieldsValid) throw new Error("AddStakeBurn args.amount/alpha absent ou non numériques");
        const completeHistory = coverage?.complete_from_genesis === true;
        const exactEventWindow = completeHistory && pageComplete && fieldsValid;
        const taoObservedRao = amounts.reduce((sum: bigint, value: any) => sum + value, 0n);
        const alphaObservedRao = alphas.reduce((sum: bigint, value: any) => sum + value, 0n);
        const taoObserved = Number(taoObservedRao) / 1e9;
        const alphaObserved = Number(alphaObservedRao) / 1e9;

        // Event rows also carry the signed extrinsic's top-level signer. Attribute
        // an owner buyback only when that signer exactly matches the current owner
        // coldkey from the subnet identity; never infer ownership from the event args.
        const ownerCandidate = String(
          subnetDetail?.subnet_data?.owner_coldkey ||
          deepValue(subnetDetail, ["owner_coldkey"]) ||
          deepValue(metagraphProfile, ["owner_coldkey"]) || ""
        ).trim();
        // SS58 uses the case-sensitive Base58 alphabet: never lowercase addresses.
        const ownerColdkey = /^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerCandidate) ? ownerCandidate : "";
        const ownerEvents = ownerColdkey
          ? matchingEvents.filter((row: any) => String(row?.signer || "").trim() === ownerColdkey)
          : [];
        const ownerAmounts = ownerEvents.map((row: any) => parseRao(row?.args?.amount));
        const ownerAlphas = ownerEvents.map((row: any) => parseRao(row?.args?.alpha));
        const ownerFieldsValid = ownerEvents.length > 0 && ownerAmounts.every((v: any) => v !== null) && ownerAlphas.every((v: any) => v !== null);
        const ownerTaoRao = ownerFieldsValid ? ownerAmounts.reduce((sum: bigint, value: any) => sum + value, 0n) : null;
        const ownerAlphaRao = ownerFieldsValid ? ownerAlphas.reduce((sum: bigint, value: any) => sum + value, 0n) : null;
        const ownerTao = ownerTaoRao === null ? null : Number(ownerTaoRao) / 1e9;
        const ownerAlpha = ownerAlphaRao === null ? null : Number(ownerAlphaRao) / 1e9;
        if (matchingEvents.length > 0) {
          const ownerAttributed = ownerFieldsValid && (ownerTao! > 0 || ownerAlpha! > 0);
          metrics.push({
            indicator: "burn",
            status: ownerAttributed || taoObserved > 0 || alphaObserved > 0 ? "yellow" : "unknown",
            value: {
              detail: "Événements AddStakeBurn confirmés : " + matchingEvents.length +
                " · TAO observés : " + taoObserved + " τ · Alpha observé : " + alphaObserved +
                " α · " + (ownerAttributed
                  ? "dont " + ownerEvents.length + " événement(s) signé(s) par le coldkey owner : " + ownerTao + " τ / " + ownerAlpha + " α"
                  : "owner non attribué faute de correspondance exacte du signer") +
                " · " + (exactEventWindow ? "historique complet pour cet événement" : "sous-total confirmé, couverture historique incomplète"),
              alpha_burn_30d: null,
              buybacks_30d: ownerAttributed ? ownerTao : null,
              buyback_alpha_30d: ownerAttributed ? ownerAlpha : null,
              owner_add_stake_burn_tao_30d_observed: ownerAttributed ? ownerTao : null,
              owner_add_stake_burn_alpha_30d_observed: ownerAttributed ? ownerAlpha : null,
              add_stake_burn_tao_30d_observed: taoObserved,
              add_stake_burn_alpha_30d_observed: alphaObserved,
              event_count_30d: matchingEvents.length,
              owner_event_count_30d: ownerAttributed ? ownerEvents.length : 0,
              event_ids: matchingEvents.map((row: any) => row.id).filter(Boolean),
              owner_event_ids: ownerAttributed ? ownerEvents.map((row: any) => row.id).filter(Boolean) : [],
              coverage: ownerAttributed ? "partial_owner_add_stake_burn" : exactEventWindow ? "complete_add_stake_burn_only" : "partial_add_stake_burn",
              history_complete_from_genesis: completeHistory,
              pagination_complete: pageComplete,
              zero_is_measured: false,
              actor_attribution: ownerAttributed ? "event_signer_matches_current_owner_coldkey" : "no_exact_owner_signer_match",
              owner_coldkey_matched: ownerAttributed,
              interpretation: "AddStakeBurn confirme un achat de TAO suivi d'un burn d'Alpha. L'attribution owner n'est retenue que si le signer de l'extrinsic correspond exactement au coldkey owner connu. Cette série ne remplace pas la mesure exhaustive des burns ni des buybacks."
            },
            source: "Bittensor.ai API v2 · events SubtensorModule.AddStakeBurn",
            verified_at: nowIso
          });
          eventFallbackSucceeded = true;
        }
      } catch (eventError) {
        burnRefreshError += " · events: " + String(eventError).slice(0, 100);
      }

      // Last resort: retain third-party aggregates as unverified context only.
      if (!eventFallbackSucceeded) {
        try {
          const { data } = await fetchJson("https://taozoom-belgasmiramzi-1400.vercel.app/api/economics?netuid=" + netuid);
          const parseOptionalMetric = (raw: any): number | null => {
            if (raw === null || raw === undefined || raw === "") return null;
            const value = Number(raw);
            return Number.isFinite(value) ? value : null;
          };
          const burn = parseOptionalMetric(data?.alphaBurn30d?.value);
          const buybacks = parseOptionalMetric(data?.buybacks30d?.value);
          const hasBurnData = burn !== null;
          const hasBuybackData = buybacks !== null;
          if (!hasBurnData && !hasBuybackData) {
            metrics.push({
              indicator: "burn", status: "unknown",
              value: { detail: "Bittensor.ai indisponible (" + String(btError).slice(0, 90) + ") · aucune mesure publique exploitable", alpha_burn_30d: null, buybacks_30d: null, coverage: "none", source_scope: "aggregate_fallback_not_chain_verified" },
              source: "Bittensor.ai + TaoZoom / tao.eco", verified_at: null
            });
          } else {
            metrics.push({
              indicator: "burn", status: "unknown",
              value: {
                detail: "Source secondaire tao.eco · agrégats non assimilés à des mesures on-chain vérifiées · " +
                  (hasBurnData ? "Burn Alpha 30j : " + burn + " α" : "Burn Alpha 30j : non publié") +
                  " · Buybacks 30j : " + (hasBuybackData ? buybacks + " τ" : "non publiés"),
                alpha_burn_30d: null, buybacks_30d: null,
                fallback_metrics: { alpha_burn_30d: burn, buybacks_30d: buybacks },
                coverage: "partial", source_scope: "aggregate_fallback_not_chain_verified",
                missing_fields: ["alpha_burn_30d", "buyback_tao_30d", "buyback_alpha_30d", "owner_pool_buys_tao_30d", "owner_pool_buys_alpha_30d"],
                primary_source_error: String(btError).slice(0, 180)
              },
              source: "TaoZoom / tao.eco · agrégat secondaire, non chain-verified",
              verified_at: null
            });
          }
        } catch (fallbackError) {
          errors.push("SN " + netuid + " Bittensor.ai: " + String(btError).slice(0, 100) + " · fallback: " + String(fallbackError).slice(0, 80));
          metrics.push({ indicator: "burn", status: "unknown", value: { detail: "Sources de burn/buyback indisponibles; aucune valeur assimilée à zéro", alpha_burn_30d: null, buybacks_30d: null, coverage: "unavailable" }, source: "Bittensor.ai + TaoZoom fallback", verified_at: null });
        }
      }
    }

    // Enrich official social links from the verified subnet repository README.
    let officialReadme = "";
    let readmeXUrl = "";
    const repoMatch = String(subnet.repo || "").match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+)/i);
    if (repoMatch) {
      try {
        const rawUrl = "https://raw.githubusercontent.com/" + repoMatch[1] + "/" + repoMatch[2] + "/HEAD/README.md";
        const readmeResponse = await fetch(rawUrl, { headers: { "User-Agent": "TaoZoom-health-collector/1.0" }, signal: AbortSignal.timeout(9000) });
        if (readmeResponse.ok) officialReadme = await readmeResponse.text();
      } catch (_) {}
      const xRegex = /https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})(?:[/?#][^\s)"'<>]*)?/ig;
      for (const match of officialReadme.matchAll(xRegex)) {
        const pos = match.index ?? 0;
        const context = officialReadme.slice(Math.max(0, pos - 140), Math.min(officialReadme.length, pos + match[0].length + 100)).toLowerCase();
        if (/(twitter|follow|social|official|our x|x account)/.test(context)) { readmeXUrl = match[0]; break; }
      }
    }

    // Count real X posts from the documented TAO.app subnet posts API.
    const socialMapRows=await db("taozoom_social_account_map?select=x_url,x_handle,x_source_url,x_verified&netuid=eq."+netuid+"&limit=1");
    const socialMap=socialMapRows?.[0]??null;
    const xc=(socialMap?.x_verified&&socialMap?.x_url)?socialMap.x_url:deepValue(metagraphProfile,["x_url","twitter_url","x_profile","twitter"]) || deepValue(taoMarketDetail,["x_url","twitter_url","x_profile","twitter","x"]) || deepValue(subnetDetail,["x_url","twitter_url","x_profile","twitter","x"]) || readmeXUrl;
    const xUrl=typeof xc==="string"?xc:xc&&typeof xc==="object"?String(xc.url||xc.href||""):"";
    const validX=xUrl.includes("x.com/")||xUrl.includes("twitter.com/");

    // Public Taosis RSS provides per-subnet X posts without an X or TAO.app credential.
    // Prefer a curated official handle; otherwise discover creators explicitly tagged official for this subnet.
    try{
      const handleFromUrl=String(xUrl||"").match(/(?:x\.com|twitter\.com)\/([A-Za-z0-9_]{1,15})/i)?.[1]?.toLowerCase()||"";
      const curatedRaw=String(socialMap?.x_handle||"").trim();
      const curatedHandle=socialMap?.x_verified?(curatedRaw.split("/").filter(Boolean).pop()?.split("?")[0]||"").replace(/^@/,"").toLowerCase():handleFromUrl;
      const rssUrl="https://taosis.com/news/feed.xml?netuid="+netuid+"&types=twitter&limit=100";
      const rssResponse=await fetch(rssUrl,{headers:{accept:"application/rss+xml, application/xml, text/xml","User-Agent":"TaoZoom-health-collector/1.0"},signal:AbortSignal.timeout(12000)});
      if(!rssResponse.ok)throw new Error("Taosis RSS HTTP "+rssResponse.status);
      const rssText=await rssResponse.text();
      if(!rssText.includes("<rss")||!rssText.includes("</channel>"))throw new Error("flux RSS invalide");
      const decodeXml=(v:string)=>v.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'");
      const readTag=(xml:string,tag:string)=>{
        const re=new RegExp("<"+tag+"(?:\\s[^>]*)?>([\\s\\S]*?)</"+tag+">","i");
        const m=xml.match(re);return m?decodeXml(m[1].trim()):"";
      };
      const itemXml=[...rssText.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(m=>m[1]);
      const rows=itemXml.map(xml=>{
        const creator=readTag(xml,"dc:creator");
        const pubDate=readTag(xml,"pubDate");
        const link=readTag(xml,"link");
        const date=pubDate?new Date(pubDate):null;
        const categories=[...xml.matchAll(/<category\b[^>]*>([\s\S]*?)<\/category>/gi)].map(m=>decodeXml(m[1].trim()).toLowerCase());
        const creatorHandle=creator.match(/@([A-Za-z0-9_]+)/)?.[1]?.toLowerCase()||"";
        const subnetLabel=new RegExp("\\bSN\\s*"+netuid+"\\b","i").test(creator);
        const isOfficial=categories.includes("official")&&subnetLabel&&Boolean(creatorHandle);
        return {creator,creatorHandle,isOfficial,link,date:date&&Number.isFinite(date.getTime())?date:null};
      });
      const officialHandles=[...new Set(rows.filter(r=>r.isOfficial).map(r=>r.creatorHandle))];
      const xHandles=[...new Set([...(curatedHandle?[curatedHandle]:[]),...officialHandles])];
      if(!xHandles.length)throw new Error("aucun compte X officiel attribuable à ce subnet dans le flux");
      const xHandleSet=new Set(xHandles);
      const cutoff=now.getTime()-30*86400000;
      const validRows=rows.every(r=>r.creator&&r.date);
      const oldest=rows.map(r=>r.date?.getTime()).filter((v:any)=>typeof v==="number").sort((a:number,b:number)=>a-b)[0]??null;
      const feedCoverage=itemXml.length<100||(oldest!==null&&oldest<cutoff);
      const official=rows.filter(r=>xHandleSet.has(r.creatorHandle)&&r.date&&r.date.getTime()>=cutoff&&r.date.getTime()<=now.getTime());
      const uniqueOfficial=new Map<string,any>();
      official.forEach((r:any)=>uniqueOfficial.set(r.link||r.date.toISOString(),r));
      const officialPosts=[...uniqueOfficial.values()];
      const complete=validRows&&feedCoverage;
      const count=officialPosts.length;
      const last=officialPosts.map((r:any)=>r.date.toISOString()).sort().slice(-1)[0]||null;
      const status=!complete?"unknown":count===0?"red":count<=3?"yellow":"green";
      const buildRaw=readTag(rssText,"lastBuildDate");
      const buildDate=buildRaw?new Date(buildRaw):null;
      const accountUrl=curatedHandle?(xUrl||"https://x.com/"+curatedHandle):"https://x.com/"+xHandles[0];
      const detail=complete?count+" publication(s) officielle(s) sur 30 jours · "+xHandles.map(h=>"@"+h).join(", "):"Flux X incomplet · "+count+" publication(s) confirmée(s) au minimum";
      metrics.push({indicator:"x",status,value:{
        detail,posts_30d:count,last_post_at:last,x_handle:xHandles[0],x_handles:xHandles,account_verified:true,
        account_url:accountUrl,account_source_url:socialMap?.x_source_url||"https://taosis.com/news/feed.xml?netuid="+netuid+"&types=twitter&limit=100",
        feed_items:rows.length,feed_last_build_at:buildDate&&Number.isFinite(buildDate.getTime())?buildDate.toISOString():null,
        oldest_feed_item_at:oldest!==null?new Date(oldest).toISOString():null,coverage:complete?"complete":"partial",window_days:30,
        thresholds:{red:0,yellow_min:1,yellow_max:3,green_min:4}
      },source:"Taosis RSS · catégorie official · auteur exact",verified_at:complete?nowIso:null});
    }catch(e){
      if(!String(e).includes("aucun compte X officiel attribuable"))errors.push("SN "+netuid+" X RSS: "+String(e).slice(0,120));
      metrics.push({indicator:"x",status:"unknown",value:{detail:"Compte ou flux X non attribuable sur 30 jours · "+String(e).slice(0,90),account_verified:false,account_url:null,window_days:30},source:"Taosis public RSS · X",verified_at:null});
    }
    const oldRows = await db("taozoom_health_current?netuid=eq." + netuid + "&select=indicator,status,value,source,observed_at,verified_at");
    const oldByIndicator = new Map((oldRows || []).map((r: any) => [r.indicator, r]));
    // Keep the last confirmed health state during a temporary upstream outage.
    // Preserve its original verification timestamp; the health API will mark it aging/stale
    // after the configured 14h/24h window. Never turn a source failure into a fresh zero.
    const cacheWindowMs = 24 * 60 * 60 * 1000;
    const verifiedTime = (row: any) => {
      const timestamp = Date.parse(row?.verified_at || row?.observed_at || "");
      return Number.isFinite(timestamp) ? timestamp : null;
    };
    const hasMeasuredBurn = (row: any) => {
      const value = row?.value || {};
      const alpha = value.alpha_burn_30d;
      const buybacks = value.buybacks_30d;
      return (alpha !== null && alpha !== undefined && alpha !== "" && Number.isFinite(Number(alpha))) ||
        (buybacks !== null && buybacks !== undefined && buybacks !== "" && Number.isFinite(Number(buybacks)));
    };
    const preservePrevious = async (indicator: string, hasPayload: (row: any) => boolean, maxAgeMs = cacheWindowMs) => {
      const metric: any = metrics.find((row: any) => row.indicator === indicator);
      if (!metric || metric.status !== "unknown") return;
      const history = await db("taozoom_health_history?netuid=eq." + netuid + "&indicator=eq." + indicator +
        "&select=status,value,source,observed_at&order=observed_at.desc&limit=100");
      const candidates = [oldByIndicator.get(indicator), ...(history || [])]
        .filter((row: any) => hasPayload(row))
        .sort((a: any, b: any) => (verifiedTime(b) || 0) - (verifiedTime(a) || 0));
      const previous = candidates.find((row: any) => ["green", "yellow", "red"].includes(String(row.status)));
      const cached = previous || candidates[0];
      if (!cached) return;
      const lastVerifiedAt = cached.verified_at || cached.observed_at || null;
      const age = verifiedTime(cached) === null ? Infinity : now.getTime() - (verifiedTime(cached) as number);
      const statusStillUsable = ["green", "yellow", "red"].includes(String(cached.status)) && age >= 0 && age <= maxAgeMs;
      const sourceError = metric.value?.detail || "La source actuelle n'a pas fourni de nouvelle mesure";
      metric.status = statusStillUsable ? cached.status : "unknown";
      metric.value = {
        ...cached.value,
        detail: "Dernière mesure confirmée conservée · " + (statusStillUsable ? "statut maintenu jusqu'à expiration de la fraîcheur" : "mesure trop ancienne pour conserver une couleur") +
          " · mesure du " + (lastVerifiedAt ? new Date(lastVerifiedAt).toLocaleString("fr-FR", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC" : "date non disponible"),
        cached: true,
        stale: !statusStillUsable,
        last_verified_at: lastVerifiedAt,
        last_check_at: nowIso,
        last_refresh_error: sourceError
      };
      metric.source = (cached.source || metric.source) + " · dernière mesure confirmée conservée";
      metric.verified_at = lastVerifiedAt;
    };

    await preservePrevious("burn", hasMeasuredBurn);
    await preservePrevious("owner_economics", (row: any) => Array.isArray(row?.value?.series) && row.value.series.length > 0);
    await preservePrevious("emission_split", (row: any) => Array.isArray(row?.value?.windows) && row.value.windows.length > 0);
    // Keep verified API, GitHub and X results through short upstream outages, but
    // respect each indicator's stricter freshness window.
    await preservePrevious("api", (row: any) => Number(row?.value?.surfaces_verified) > 0, 2 * 60 * 60 * 1000);
    await preservePrevious("github", (row: any) =>
      typeof row?.value?.repository === "string" && Number.isFinite(Number(row?.value?.commits_30d)), 12 * 60 * 60 * 1000);
    await preservePrevious("x", (row: any) =>
      row?.value?.account_verified === true && Number.isFinite(Number(row?.value?.posts_30d)), 12 * 60 * 60 * 1000);

    const currentRows = metrics.map((m: any) => ({
      netuid,
      indicator: m.indicator,
      status: m.status,
      value: m.value,
      source: m.source,
      observed_at: nowIso,
      verified_at: m.verified_at,
      updated_at: nowIso,
    }));
    const historyRows = currentRows.filter((row: any) => {
      const old: any = oldByIndicator.get(row.indicator);
      return !old || old.status !== row.status || JSON.stringify(old.value) !== JSON.stringify(row.value);
    }).map((row: any) => ({
      netuid: row.netuid, indicator: row.indicator, status: row.status,
      value: row.value, source: row.source, observed_at: row.observed_at,
    }));

    await db("taozoom_health_current?on_conflict=netuid,indicator", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify(currentRows),
    });
    if (historyRows.length) {
      await db("taozoom_health_history", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(historyRows),
      });
    }
    recordsSaved = currentRows.length;

    state.cursor = (index + 1) % subnets.length;
    state.last_netuid = netuid;
    state.last_run_at = nowIso;
    await db("taozoom_collector_state?on_conflict=key", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ key: "subnet_cursor", value: state, updated_at: nowIso }),
    });

    const runStatus = errors.length ? (recordsSaved ? "partial" : "failed") : "success";
    if (runId !== null) {
      await db("taozoom_collector_runs?id=eq." + runId, {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ finished_at: nowIso, netuid, records_saved: recordsSaved, errors, status: runStatus }),
      });
    }
    return Response.json({ ok: true, netuid, subnet: subnet.name, records_saved: recordsSaved, history_rows: historyRows.length, status: runStatus });
  } catch (error) {
    const message = String(error).slice(0, 300);
    if (runId !== null) {
      try {
        const url = Deno.env.get("SUPABASE_URL") ?? "";
        const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
        const secretKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
        await fetch(url + "/rest/v1/taozoom_collector_runs?id=eq." + runId, {
          method: "PATCH",
          headers: { apikey: secretKey, "Content-Type": "application/json" },
          body: JSON.stringify({ finished_at: new Date().toISOString(), netuid, records_saved: recordsSaved, errors: [...errors, message], status: "failed" }),
        });
      } catch (_) {}
    }
    return Response.json({ ok: false, error: "Collector failed", detail: message }, { status: 500 });
  }
});