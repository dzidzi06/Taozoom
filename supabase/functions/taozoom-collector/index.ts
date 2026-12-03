import { classifyOwnerLockHealth } from "./owner-lock-health.ts";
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



function ownerAlphaFromHolder(row: any): number | null {
  if (!row || typeof row !== "object") return null;
  // TaoMarketCap's total_alpha field is returned in Alpha RAO (1e9 RAO = 1 Alpha).
  const totalRao = row.total_alpha_rao ?? row.total_alpha;
  if (totalRao !== null && totalRao !== undefined && totalRao !== "") {
    try {
      const raw = String(totalRao);
      if (/^[0-9]+$/.test(raw)) return Number(BigInt(raw)) / 1e9;
    } catch (_) {}
    return null;
  }
  // Compatibility fallback for older responses exposing decimal Alpha balance and stake separately.
  const balance = Number(row.balance);
  const stake = Number(row.stake);
  if (row.balance !== undefined && row.balance !== null && row.stake !== undefined && row.stake !== null &&
      Number.isFinite(balance) && balance >= 0 && Number.isFinite(stake) && stake >= 0) {
    return balance + stake;
  }
  return null;
}


async function readOwnerConcentrationBittensor(netuid: number, apiKey: string): Promise<any> {
  if (!apiKey || apiKey.length < 20) throw new Error("Clé Bittensor.ai indisponible");
  const headers = { Authorization: "Bearer " + apiKey };
  const dailyResponse = await fetchJson(
    "https://api.bittensor.ai/api/v2/subnets/" + netuid + "/holders/daily?days=7",
    15000, headers
  );
  const dailyRows = dailyResponse.data?.data;
  if (!Array.isArray(dailyRows)) throw new Error("Historique holders journalier absent");
  const subnetRow = dailyRows.find((row: any) => Number(row?.netuid) === netuid) || dailyRows[0];
  const days = Array.isArray(subnetRow?.days) ? subnetRow.days : [];
  const day = days[days.length - 1];
  if (!day) throw new Error("Aucun jour holder clôturé disponible pour ce subnet");
  if (Number(subnetRow?.netuid) !== netuid) throw new Error("Netuid du snapshot holders incohérent");
  const height = Number(day.height ?? day.day_end_height);
  const totalRao = String(day.total_alpha_rao ?? "");
  if (!Number.isSafeInteger(height) || height <= 0) {
    throw new Error("Hauteur du snapshot holders invalide");
  }
  if (!/^[0-9]+$/.test(totalRao) || BigInt(totalRao) <= 0n) {
    throw new Error("Total Alpha journalier absent ou nul");
  }
  const subnetResponse = await fetchJson(
    "https://api.bittensor.ai/api/v2/subnets/" + netuid + "?at=" + height + "&include=state",
    15000, headers
  );
  const owner = subnetResponse.data?.data?.state?.owner;
  const subnetBlock = Number(subnetResponse.data?.meta?.at?.height);
  const ownerColdkey = String(owner?.coldkey || "");
  if (subnetBlock !== height || !/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerColdkey)) {
    throw new Error("Coldkey owner non confirmée au bloc du snapshot holders");
  }
  const positionsResponse = await fetchJson(
    "https://api.bittensor.ai/api/v2/accounts/" + encodeURIComponent(ownerColdkey) +
      "/positions?at=" + height,
    15000, headers
  );
  const positions = positionsResponse.data?.data;
  const positionsBlock = Number(positionsResponse.data?.meta?.at?.height);
  if (!Array.isArray(positions) || positionsBlock !== height) {
    throw new Error("Positions owner non alignées au bloc holders");
  }
  let ownerRao = 0n;
  for (const position of positions) {
    if (Number(position?.netuid) !== netuid) continue;
    const raw = String(position?.alpha_rao ?? "");
    if (!/^[0-9]+$/.test(raw)) throw new Error("Position Alpha owner invalide");
    ownerRao += BigInt(raw);
  }
  const total = BigInt(totalRao);
  if (ownerRao > total) throw new Error("Alpha owner supérieure à la supply holders");
  const ownerPct = Number(ownerRao) / Number(total) * 100;
  return {
    ownerColdkey, ownerPct, ownerAlpha: Number(ownerRao) / 1e9,
    totalAlpha: Number(total) / 1e9, height, day: String(day.day || "")
  };
}

async function readOwnerLockChainState(netuid: number, apiKey: string): Promise<any> {
  if (!apiKey || apiKey.length < 20) throw new Error("Clé Bittensor.ai indisponible");
  const headers = { Authorization: "Bearer " + apiKey };
  const initialSubnet = await fetchJson(
    "https://api.bittensor.ai/api/v2/subnets/" + netuid + "?include=state",
    15000, headers
  );
  const initialOwner = initialSubnet.data?.data?.state?.owner;
  const ownerHotkey = String(initialOwner?.hotkey || "");
  const initialColdkey = String(initialOwner?.coldkey || "");
  if (!/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(ownerHotkey) ||
      !/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(initialColdkey)) {
    throw new Error("SubnetOwner hotkey/coldkey absent ou invalide");
  }

  // The hotkey route is head-only. Read it, then read the subnet state at
  // the current head as well. Historical `at` lookups can be outside
  // Bittensor.ai's retained coverage, so use two fresh head snapshots and
  // accept a maximum 20-block gap (roughly a few minutes), while still
  // requiring exact coldkey and hotkey identity matches below.
  const hotkeyResult = await fetchJson(
    "https://api.bittensor.ai/api/v2/hotkeys/" + encodeURIComponent(ownerHotkey) + "?include=subnets",
    15000, headers
  );
  const hotkeyData = hotkeyResult.data?.data;
  const hotkeyBlock = Number(hotkeyResult.data?.meta?.at?.height);
  const hotkeySubnets = hotkeyData?.subnets;
  if (!hotkeyData || !Array.isArray(hotkeySubnets) || !Number.isSafeInteger(hotkeyBlock) || hotkeyBlock <= 0) {
    throw new Error("Snapshot hotkey owner incomplet");
  }
  const subnetStake = hotkeySubnets.find((row: any) => Number(row?.netuid) === netuid);
  if (!subnetStake) throw new Error("Stake du hotkey owner absent sur ce subnet");
  const alignedSubnet = await fetchJson(
    "https://api.bittensor.ai/api/v2/subnets/" + netuid + "?include=state",
    15000, headers
  );
  const subnetData = alignedSubnet.data?.data;
  const owner = subnetData?.state?.owner;
  const subnetBlock = Number(alignedSubnet.data?.meta?.at?.height);
  const ownerColdkey = String(owner?.coldkey || "");
  const alignedHotkey = String(owner?.hotkey || "");
  const blockDelta = Math.abs(subnetBlock - hotkeyBlock);
  if (!Number.isSafeInteger(subnetBlock) || blockDelta > 20) {
    throw new Error("Snapshots head subnet/hotkey trop éloignés (écart " + blockDelta + " blocs)");
  }
  if (!ownerColdkey || ownerColdkey.toLowerCase() !== initialColdkey.toLowerCase()) {
    throw new Error("Coldkey owner différente au bloc du snapshot hotkey");
  }
  if (!alignedHotkey || alignedHotkey.toLowerCase() !== ownerHotkey.toLowerCase()) {
    throw new Error("Hotkey owner différente au bloc du snapshot hotkey");
  }
  if (typeof owner?.cut_auto_lock !== "boolean") {
    throw new Error("Champ cut_auto_lock absent au bloc du snapshot hotkey");
  }
  const totalRaw = String(subnetStake.stake_alpha_rao ?? subnetStake.pool_alpha_rao ?? "");
  if (!/^[0-9]+$/.test(totalRaw)) throw new Error("TotalHotkeyAlpha invalide");
  const totalRao = BigInt(totalRaw);

  const parseLock = (value: any, field: string): bigint => {
    if (value === null || value === undefined) return 0n;
    const raw = String(value);
    if (!/^[0-9]+$/.test(raw)) throw new Error(field + " invalide");
    return BigInt(raw);
  };
  const perpetualRao = parseLock(owner.locked_alpha_rao, "OwnerLock locked_alpha_rao");
  const decayingRao = parseLock(owner.decaying_locked_alpha_rao, "DecayingOwnerLock locked_alpha_rao");
  const lockedRao = perpetualRao + decayingRao;
  if (totalRao <= 0n) throw new Error("TotalHotkeyAlpha nul ou non détenu sur ce subnet");
  return {
    ownerColdkey,
    ownerHotkey,
    autoLock: owner.cut_auto_lock,
    decaying: decayingRao > 0n,
    lockedAlpha: Number(lockedRao) / 1e9,
    lockedAlphaRao: lockedRao.toString(),
    perpetualLockedAlphaRao: perpetualRao.toString(),
    decayingLockedAlphaRao: decayingRao.toString(),
    ownerTotalAlpha: Number(totalRao) / 1e9,
    ownerTotalAlphaRao: totalRao.toString(),
    ownerTotalAlphaBasis: "TotalHotkeyAlpha · owner hotkey + nominators",
    hotkeyBlock: String(hotkeyBlock),
    blockDelta,
    lockEntries: (perpetualRao > 0n ? 1 : 0) + (decayingRao > 0n ? 1 : 0),
    block: String(hotkeyBlock)
  };
}

function unknownMetric(source: string, detail: string) {
  return { indicator: "", status: "unknown", value: { detail }, source, verified_at: null };
}

async function fetchJson(url: string, timeout = 9000, extraHeaders: Record<string,string> = {}): Promise<{data:any,response:Response}> {
  // Retry only transient upstream failures. A 429 may mean the daily budget is exhausted.
  const retryStatuses = new Set([408, 425, 500, 502, 503, 504]);
  let lastError: any = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json", "User-Agent": "TaoZoom-health-collector/1.0", ...extraHeaders },
        signal: AbortSignal.timeout(timeout),
      });
      if (response.ok) return { data: await response.json(), response };
      const responseText = await response.text().catch(() => "");
      const responseDetail = [400, 404, 422].includes(response.status)
        ? " · " + responseText.replace(/\s+/g, " ").slice(0, 180)
        : "";
      const retryAfter = response.headers.get("Retry-After");
      const detail = response.status === 429
        ? "HTTP 429 (Retry-After " + (retryAfter || "unknown") + ")"
        : "HTTP " + response.status + responseDetail;
      if (!retryStatuses.has(response.status) || attempt === 2) throw new Error(detail);
      lastError = new Error(detail);
    } catch (e) {
      lastError = e;
      const message = String(e);
      const permanentHttp = /^Error: HTTP (?!408|425|500|502|503|504)\d{3}/.test(message);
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

    // Refresh the complete official logo directory in one request; retain the last good snapshot on errors.
    const logosStale = !state.subnet_logos_refreshed_at || Date.now() - Date.parse(state.subnet_logos_refreshed_at) > 30 * 60 * 1000;
    if (logosStale) {
      try {
        const { data: logoPayload } = await fetchJson("https://api.bittensor.ai/api/v2/subnets/names", 12000, { Authorization: "Bearer " + bittensorApiKey });
        const logoRows = rowsFrom(logoPayload).map((row: any) => ({
          netuid: Number(row.netuid),
          name: row.name == null ? null : String(row.name),
          symbol: row.symbol == null ? null : String(row.symbol),
          logo_url: typeof row.logo_url === "string" && /^https:\/\//i.test(row.logo_url) ? row.logo_url : null,
          logo_url_unavailable_reason: row.logo_url_unavailable_reason == null ? null : String(row.logo_url_unavailable_reason)
        })).filter((row: any) => Number.isInteger(row.netuid) && row.netuid >= 0 && row.netuid <= 999);
        if (logoRows.length) { state.subnet_logos = logoRows; state.subnet_logos_refreshed_at = new Date().toISOString(); }
      } catch (_) { /* Keep the last successful directory snapshot. */ }
    }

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
      const noPublicSurface = surfaces.length === 0;
      const status = noPublicSurface ? "red" : !known.length ? "unknown" : failedCount === known.length ? "red" : (degradedCount || failedCount) ? "yellow" : "green";
      metrics.push({
        indicator: "api",
        status,
        value: {
          detail: noPublicSurface ? "Aucune interface publique déclarée et suivie dans le registre contrôlé" : !known.length ? "Interfaces déclarées mais état non vérifiable" :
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
        metrics.push({ indicator: "github", status: "red", value: { detail: "Aucun dépôt GitHub officiel communiqué dans les fiches publiques vérifiées (Bittensor.ai, Tao.com, TaoMarketCap et profil metagraph)" }, source: "Répertoires publics · identité subnet", verified_at: nowIso });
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

    // Owner lock health: read the actual Subtensor storage, never infer lock mode from conviction alone.
    try {
      if (netuid === null) throw new Error("Netuid non résolu");
      const chain = await readOwnerLockChainState(netuid, bittensorApiKey);
      const ownerColdkey = chain.ownerColdkey;

      const ownerTotalAlpha = chain.ownerTotalAlpha;
      if (!Number.isFinite(ownerTotalAlpha) || ownerTotalAlpha <= 0) throw new Error("Alpha totale owner absente ou nulle");
      const classified = classifyOwnerLockHealth({
        autoLock: chain.autoLock,
        decaying: chain.decaying,
        lockedAlpha: chain.lockedAlpha,
        ownerTotalAlpha
      });
      const detail = classified.detail +
        (classified.ratioPct === null ? "" : " · " + chain.lockedAlpha.toFixed(4) + " / " + ownerTotalAlpha!.toFixed(4) + " α") +
        " · auto-lock " + (chain.autoLock ? "activé" : "désactivé") +
        " · mode " + (chain.decaying ? "décroissant" : "perpétuel");
      metrics.push({
        indicator: "lock",
        status: classified.status,
        value: {
          detail,
          owner_coldkey: ownerColdkey,
          owner_cut_auto_lock_enabled: chain.autoLock,
          owner_lock_decaying: chain.decaying,
          owner_locked_alpha: chain.lockedAlpha,
          owner_locked_alpha_rao: chain.lockedAlphaRao,
          owner_perpetual_locked_alpha_rao: chain.perpetualLockedAlphaRao,
          owner_decaying_locked_alpha_rao: chain.decayingLockedAlphaRao,
          owner_total_alpha: ownerTotalAlpha,
          owner_locked_ratio_pct: classified.ratioPct,
          lock_entries: chain.lockEntries,
          as_of_block: chain.block,
          ratio_basis: "OwnerLock + DecayingOwnerLock / TotalHotkeyAlpha du hotkey owner (owner + nominators), au bloc de lecture",
          thresholds: { red_below_pct: 10, yellow_min_pct: 10, yellow_max_pct: 50, green_above_pct: 50 },
          decay_has_priority: true
        },
        source: "Bittensor.ai · Subtensor on-chain · OwnerLock + DecayingOwnerLock + owner hotkey TotalHotkeyAlpha",
        verified_at: nowIso
      });
    } catch (e) {
      errors.push("SN " + netuid + " owner lock: " + String(e).slice(0, 160));
      const cachedRows = await db("taozoom_health_current?netuid=eq." + netuid + "&indicator=eq.lock&select=status,value,source,observed_at,verified_at&limit=1");
      const cached = cachedRows?.[0] || null;
      const cachedAt = cached?.verified_at || cached?.observed_at || null;
      const cacheAgeMs = cachedAt ? Date.now() - Date.parse(cachedAt) : Number.POSITIVE_INFINITY;
      const cachedValue = cached?.value || {};
      const hasActualChainLock = String(cached?.source || "").includes("Subtensor on-chain") &&
        typeof cachedValue.owner_cut_auto_lock_enabled === "boolean" &&
        typeof cachedValue.owner_lock_decaying === "boolean" &&
        cachedValue.owner_locked_alpha !== null && cachedValue.owner_locked_alpha !== undefined &&
        cachedValue.owner_total_alpha !== null && cachedValue.owner_total_alpha !== undefined;
      const cacheUsable = Boolean(hasActualChainLock && cachedAt && Number.isFinite(cacheAgeMs) && cacheAgeMs >= 0 && cacheAgeMs <= 6 * 60 * 60 * 1000);
      metrics.push({
        indicator: "lock",
        status: cacheUsable ? cached.status : "unknown",
        value: cacheUsable ? {
          ...(cached.value || {}),
          detail: (cached.value?.detail || "Dernière mesure owner lock") + " · mesure on-chain conservée, vérification actuelle indisponible",
          stale: true,
          last_verified_at: cachedAt,
          last_check_error: String(e).slice(0, 100)
        } : { detail: "Auto-lock, mode et ratio owner non vérifiés · " + String(e).slice(0, 100), last_verified_at: cachedAt },
        source: cacheUsable ? (cached.source || "Subtensor on-chain") + " · cache récent" : "Subtensor on-chain / TaoMarketCap",
        verified_at: cacheUsable ? cached.verified_at : null
      });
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
        if (holdersCount === 0) {
          if (netuid === null) throw new Error("Netuid non résolu pour le fallback owner concentration");
          const concentration = await readOwnerConcentrationBittensor(netuid, bittensorApiKey);
          const ownerStatus = concentration.ownerPct > 30 ? "red" : concentration.ownerPct > 11 ? "yellow" : "green";
          metrics.push({
            indicator: "owner",
            status: ownerStatus,
            value: {
              detail: "Owner " + concentration.ownerPct.toFixed(2) + "% de la supply Alpha · snapshot journalier Bittensor.ai · rang Top 20 non publié",
              owner_pct: concentration.ownerPct,
              owner_alpha: concentration.ownerAlpha,
              total_alpha: concentration.totalAlpha,
              owner_rank: null,
              owner_coldkey: concentration.ownerColdkey,
              holders_count: null,
              top5_pct: null,
              top10_pct: null,
              top20_pct: null,
              snapshot_day: concentration.day,
              as_of_block: concentration.height,
              percentage_basis: "Alpha owner / total_alpha_rao Bittensor.ai au même bloc"
            },
            source: "Bittensor.ai · holders daily + owner positions",
            verified_at: nowIso
          });
        } else if (holdersCount === null || !Number.isInteger(holdersCount) || holdersCount < 1 || topRows.length < Math.min(20, holdersCount)) {
          throw new Error("Réponse holders non exploitable · count=" + String(rawHoldersCount) + " · lignes=" + topRows.length + " · clés=" + Object.keys(topPayload || {}).join(",").slice(0, 100));
        }

        if (holdersCount !== 0) {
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

    // Owner economics: protocol cut (L1) and owner-held UID emission (L2).
    // This is attribution/capture, NOT proof of what the operator ultimately keeps.
    try {
      let ownerRaw: any = null;
      let ownerEndpoint = "owner-cut";
      try {
        ownerRaw = (await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/owner-cut?window=30d", 15000)).data;
      } catch (_) {
        ownerEndpoint = "owner-capture";
        ownerRaw = (await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/owner-capture?window=30d", 15000)).data;
      }
      const ownerPayload = ownerRaw?.data && typeof ownerRaw.data === "object" ? ownerRaw.data : ownerRaw;
      if (!ownerPayload || typeof ownerPayload !== "object") throw new Error("Owner capture payload invalid");
      const ownerPoints = Array.isArray(ownerPayload.points) ? ownerPayload.points : [];
      const ownerPointCount = Number(ownerPayload.point_count ?? ownerPoints.length);
      const ownerColdkey = ownerPayload.owner_coldkey ?? null;
      const blindSpots = Array.isArray(ownerPayload.blind_spots) ? ownerPayload.blind_spots : [];
      const latestOwnerPoint = ownerPoints[0] ?? null;
      // The protocol owner cut is the intended owner allocation. Emission paid to
      // UIDs held by the owner's coldkey is an additional capture from participant
      // emissions (validator/miner leg), and is flagged red per the health rule.
      const ownerUidAlpha30d = ownerPoints.reduce((sum: number, point: any) => {
        const amount = Number(point?.owner_uid_alpha ?? 0);
        return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
      }, 0);
      const ownerAttributedShare30d = ownerPoints.reduce((sum: number, point: any) => {
        const share = Number(point?.owner_attributed_share ?? 0);
        return sum + (Number.isFinite(share) && share > 0 ? share : 0);
      }, 0);
      const ownerExtraEmissionDetected = ownerUidAlpha30d > 1e-12 || ownerAttributedShare30d > 1e-12;
      const ownerCutAlpha30d = ownerPoints.reduce((sum: number, point: any) => {
        const amount = Number(point?.owner_cut_alpha ?? 0);
        return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
      }, 0);
      metrics.push({
        indicator: "owner_economics",
        status: ownerExtraEmissionDetected ? "red" : ownerPointCount > 0 ? "green" : "unknown",
        value: {
          detail: ownerExtraEmissionDetected
            ? "ALERTE : émission supplémentaire attribuée à des UID détenus par l'owner, en plus de son cut protocolaire"
            : ownerPointCount > 0
              ? ownerPointCount + " point(s) mesuré(s) · aucune émission supplémentaire détectée sur les UID détenus par l'owner"
              : "Aucun historique d'émission owner mesuré sur cette fenêtre",
          owner_extra_emission_detected: ownerExtraEmissionDetected,
          owner_extra_emission_alpha_30d: ownerUidAlpha30d,
          owner_extra_emission_share_sum_30d: ownerAttributedShare30d,
          owner_protocol_cut_alpha_30d: ownerCutAlpha30d,
          window: ownerPayload.window ?? "30d",
          point_count: ownerPointCount,
          owner_coldkey: ownerColdkey,
          owner_uid_count: ownerPayload.owner_uid_count ?? null,
          owner_uids: ownerPayload.owner_uids ?? [],
          points: ownerPoints,
          latest: latestOwnerPoint,
          attribution: ownerPayload.attribution ?? [],
          attribution_vocabulary: ownerPayload.attribution_vocabulary ?? [],
          blind_spots: blindSpots,
          field_sources: ownerPayload.field_sources ?? {},
          schema_version: ownerPayload.schema_version ?? null,
          endpoint: ownerEndpoint,
          interpretation: "L1 owner cut + L2 emission vers UID détenus; ne mesure pas le montant finalement conservé par l'équipe (L3/L4)."
        },
        source: "Metagraphed · owner capture · " + ownerEndpoint,
        verified_at: nowIso
      });
    } catch (e) {
      errors.push("SN " + netuid + " owner economics: " + String(e).slice(0, 140));
      metrics.push({
        indicator: "owner_economics", status: "unknown",
        value: { detail: "Capture owner non disponible; aucune valeur assimilée à zéro", window: "30d" },
        source: "Metagraphed owner capture API", verified_at: null
      });
    }

    // Measured miner/validator split and reconstructed owner leg are stored separately.
    try {
      const splitRaw = (await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + netuid + "/emission-split/history?window=30d")).data;
      const splitPayload = splitRaw?.data && typeof splitRaw.data === "object" ? splitRaw.data : splitRaw;
      if (!splitPayload || typeof splitPayload !== "object") throw new Error("Emission split payload invalid");
      const splitPoints = Array.isArray(splitPayload.points) ? splitPayload.points : [];
      const splitCount = Number(splitPayload.point_count ?? splitPoints.length);
      metrics.push({
        indicator: "emission_split",
        status: splitCount > 0 ? "green" : "unknown",
        value: {
          detail: splitCount > 0
            ? splitCount + " journée(s) de répartition owner / validateurs / mineurs sur 30 jours"
            : "Historique de répartition des émissions non disponible",
          window: splitPayload.window ?? "30d",
          point_count: splitCount,
          points: splitPoints,
          field_sources: splitPayload.field_sources ?? {},
          miner_earnings: splitPayload.miner_earnings ?? null,
          schema_version: splitPayload.schema_version ?? null,
          interpretation: "Parts validateurs/mineurs mesurées depuis les UID; part owner et montants absolus reconstruits lorsque le champ source le précise."
        },
        source: "Metagraphed · emission-split/history",
        verified_at: nowIso
      });
    } catch (e) {
      errors.push("SN " + netuid + " emission split: " + String(e).slice(0, 140));
      metrics.push({
        indicator: "emission_split", status: "unknown",
        value: { detail: "Répartition des émissions non disponible; aucune valeur assimilée à zéro", window: "30d" },
        source: "Metagraphed emission split API", verified_at: null
      });
    }

    // Prefer authenticated Bittensor.ai chain-level 30d burn and owner buyback metrics.
    // Rაო values are converted to TAO/alpha by dividing by 1e9. Gross owner pool buys remain separate.
    try {
      const { data: btPayload } = await fetchJson(
        "https://api.bittensor.ai/api/v2/subnets/" + netuid + "?include=buyback",
        12000,
        { Authorization: "Bearer " + bittensorApiKey, "X-API-Key": bittensorApiKey }
      );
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
        source: "Bittensor.ai API v2 · /subnets/{netuid}?include=buyback",
        verified_at: nowIso
      });
    } catch (btError) {
      // Preserve the previous public source as a fallback; never interpret missing values as zero.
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
            value: { detail: "Bittensor.ai indisponible (" + String(btError).slice(0,90) + ") · aucune mesure publique exploitable", alpha_burn_30d: null, buybacks_30d: null, coverage: "none", source_scope: "aggregate_fallback_not_chain_verified" },
            source: "Bittensor.ai + TaoZoom / tao.eco", verified_at: null
          });
        } else {
          metrics.push({
            indicator: "burn", status: "unknown",
            value: {
              detail: "Source secondaire tao.eco · mesures agrégées non assimilées aux champs chain-level Bittensor.ai · " + (hasBurnData ? "Burn Alpha 30j : " + burn + " α" : "Burn Alpha 30j : non publié") +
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
        errors.push("SN " + netuid + " Bittensor.ai: " + String(btError).slice(0,100) + " · fallback: " + String(fallbackError).slice(0,80));
        metrics.push({ indicator: "burn", status: "unknown", value: { detail: "Sources de burn/buyback indisponibles; aucune valeur assimilée à zéro", alpha_burn_30d: null, buybacks_30d: null, coverage: "unavailable" }, source: "Bittensor.ai + TaoZoom fallback", verified_at: null });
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
      const noOfficialAccount=String(e).includes("aucun compte X officiel attribuable");
      if(!noOfficialAccount)errors.push("SN "+netuid+" X RSS: "+String(e).slice(0,120));
      metrics.push({indicator:"x",status:noOfficialAccount?"red":"unknown",value:{detail:noOfficialAccount?"Aucun compte X officiel communiqué dans les fiches publiques vérifiées ni attribuable dans le flux Taosis":"Compte ou flux X non vérifiable actuellement · "+String(e).slice(0,90),account_verified:false,account_url:null,window_days:30,absence_confirmed:noOfficialAccount},source:"Répertoires publics + Taosis RSS · X",verified_at:noOfficialAccount?nowIso:null});
    }
    const oldRows = await db("taozoom_health_current?netuid=eq." + netuid + "&select=indicator,status,value,source,observed_at,verified_at");
    const oldByIndicator = new Map((oldRows || []).map((r: any) => [r.indicator, r]));
    // Keep the last measured Burn/Buyback figures when the live economics endpoint temporarily returns no values.
    // The health status remains unknown (neutral grey), while the preserved figures are explicitly marked stale.
    const burnMetric = metrics.find((m: any) => m.indicator === "burn");
    let previousBurn: any = oldByIndicator.get("burn");
    const hasMeasuredBurn = (row: any) => {
      const value = row?.value || {};
      const alpha = value.alpha_burn_30d;
      const buybacks = value.buybacks_30d;
      return (alpha !== null && alpha !== undefined && alpha !== "" && Number.isFinite(Number(alpha))) ||
        (buybacks !== null && buybacks !== undefined && buybacks !== "" && Number.isFinite(Number(buybacks)));
    };
    if (burnMetric && burnMetric.status === "unknown" && !hasMeasuredBurn(previousBurn)) {
      // The current row may already have been overwritten by an earlier collector run.
      // Recover the latest historical observation containing at least one real numeric value.
      const burnHistory = await db("taozoom_health_history?netuid=eq." + netuid + "&indicator=eq.burn&select=status,value,source,observed_at&order=observed_at.desc&limit=50");
      previousBurn = (burnHistory || []).find((row: any) => hasMeasuredBurn(row)) || previousBurn;
    }
    if (burnMetric && burnMetric.status === "unknown" && previousBurn?.value && hasMeasuredBurn(previousBurn)) {
      const previousBurnValue = previousBurn.value;
      const previousAlphaBurn = previousBurnValue.alpha_burn_30d;
      const previousBuybacks = previousBurnValue.buybacks_30d;
      const hasPreviousMeasurement =
        (previousAlphaBurn !== null && previousAlphaBurn !== undefined && Number.isFinite(Number(previousAlphaBurn))) ||
        (previousBuybacks !== null && previousBuybacks !== undefined && Number.isFinite(Number(previousBuybacks)));
      if (hasPreviousMeasurement) {
        const lastVerifiedAt = previousBurn.verified_at || previousBurn.observed_at || null;
        const lastVerifiedLabel = lastVerifiedAt ? new Date(lastVerifiedAt).toLocaleString("fr-FR", { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC" : "date non disponible";
        burnMetric.status = "unknown";
        burnMetric.value = {
          ...previousBurnValue,
          detail: "Dernière mesure conservée · Burn Alpha 30j : " +
            (previousAlphaBurn ?? "non publié") + " α · buybacks 30j : " +
            (previousBuybacks ?? "non publiés") + " τ · contrôle actuel sans données · mesure du " + lastVerifiedLabel,
          coverage: "stale",
          stale: true,
          last_verified_at: lastVerifiedAt,
          last_check_at: nowIso
        };
        burnMetric.source = (previousBurn.source || "TaoZoom / tao.eco") + " · dernière mesure conservée";
        burnMetric.verified_at = lastVerifiedAt;
      }
    }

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
