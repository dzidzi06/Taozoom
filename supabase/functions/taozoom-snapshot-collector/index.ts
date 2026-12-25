const jsonHeaders = { "Content-Type": "application/json" };

function countRows(value: any, depth = 0): number {
  if (Array.isArray(value)) return value.length;
  if (!value || typeof value !== "object" || depth > 6) return 1;
  if (typeof value.count === "number" && Number.isFinite(value.count)) return value.count;
  for (const key of ["data", "results", "items", "subnets", "pools", "emissions"]) {
    if (Array.isArray(value[key])) return value[key].length;
  }
  for (const key of ["data", "result", "payload"]) {
    if (value[key] && typeof value[key] === "object") return countRows(value[key], depth + 1);
  }
  return 1;
}

const COLLECTOR_TOKEN_SHA256 = "0151eddbcaf3b64ca1d220499476c17086587b1cab2a78be8c1b5bc7cb317c42";
async function isValidCollectorToken(candidate: string): Promise<boolean> {
  if (typeof candidate !== "string" || candidate.length !== 64) return false;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(candidate)));
  let difference = 0;
  for (let i = 0; i < digest.length; i++) {
    const byte = digest[i].toString(16).padStart(2, "0");
    difference |= byte.charCodeAt(0) ^ COLLECTOR_TOKEN_SHA256.charCodeAt(i * 2);
    difference |= byte.charCodeAt(1) ^ COLLECTOR_TOKEN_SHA256.charCodeAt(i * 2 + 1);
  }
  return difference === 0;
}

function taoswapBackoffMs(error: unknown): number {
  const message = String(error || "").toLowerCase();
  const retryMatch = message.match(/retry-after\s+(\d+)/i);
  if (retryMatch) return Math.max(15 * 60, Number(retryMatch[1])) * 1000;
  if (/connection refused|error sending request|dns|timed? out|timeout|connect error/.test(message)) return 60 * 60 * 1000;
  return 15 * 60 * 1000;
}

function isTaoSwapTransportError(error: unknown): boolean {
  const message = String(error || "").toLowerCase();
  return /connection refused|error sending request|dns|timed? out|timeout|connect error|retry-after|http 429|http 5\d\d/.test(message);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!supabaseUrl || !serviceKey || token.length < 32) {
      return Response.json({ error: "Snapshot collector authentication unavailable" }, { status: 503 });
    }

    if (!(await isValidCollectorToken(token))) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const now = new Date();
    const historyFrom = new Date(now.getTime() - 30 * 86400_000).toISOString();
    const historyTo = now.toISOString();
    const scheduledDatasets = [
      { dataset: "tao_price", path: "/tao/price/latest", minutes: 15, provider: "tao" },
      { dataset: "taoswap_network_metrics", path: "/network-metrics/", minutes: 15, provider: "taoswap" },
      { dataset: "taoswap_subnets", path: "/v2/subnets/", minutes: 240, provider: "taoswap" },
      { dataset: "subnet_metrics", path: "/subnets/latest", minutes: 240, provider: "tao" },
      { dataset: "subnet_pools", path: "/subnet-pools/latest", minutes: 240, provider: "tao" },
      { dataset: "subnet_emissions", path: "/subnet-emissions/latest", minutes: 240, provider: "tao" },
      {
        dataset: "taoswap_network_history_30d",
        path: "/network-metrics/history/?date_from=" + encodeURIComponent(historyFrom) +
          "&date_to=" + encodeURIComponent(historyTo) + "&resolution=hour",
        minutes: 1440,
        provider: "taoswap",
      },
    ];
    const results: any[] = [];
    const errors: string[] = [];
    let snapshotState: any = { datasets: {} };
    let sharedCollectorState: any = {};
    let taoswapPaused = false;
    try {
      const collectorStateResponse = await fetch(
        supabaseUrl + "/rest/v1/taozoom_collector_state?key=eq.subnet_cursor&select=value&limit=1",
        { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json" }, signal: AbortSignal.timeout(8000) },
      );
      if (!collectorStateResponse.ok) throw new Error("Shared collector state HTTP " + collectorStateResponse.status);
      const collectorStateRows = await collectorStateResponse.json();
      if (Array.isArray(collectorStateRows) && collectorStateRows[0]?.value && typeof collectorStateRows[0].value === "object") {
        sharedCollectorState = collectorStateRows[0].value;
      }
      const retryAt = Date.parse(String(sharedCollectorState.taoswap_api_retry_after_at || ""));
      taoswapPaused = Number.isFinite(retryAt) && now.getTime() < retryAt;
    } catch (error) {
      errors.push("TaoSwap cooldown state read: " + String(error).slice(0, 120));
    }
    try {
      const stateResponse = await fetch(
        supabaseUrl + "/rest/v1/taozoom_collector_state?key=eq.market_snapshot_collector&select=value&limit=1",
        {
          headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!stateResponse.ok) throw new Error("Database monitor read HTTP " + stateResponse.status);
      const stateRows = await stateResponse.json();
      if (Array.isArray(stateRows) && stateRows[0]?.value && typeof stateRows[0].value === "object") {
        snapshotState = stateRows[0].value;
      }
    } catch (error) {
      errors.push("monitor state read: " + String(error).slice(0, 120));
    }

    // Decide each dataset from its last persisted slot. This avoids missed
    // wall-clock windows and lets 15m, 4h and daily jobs share one collector.
    let datasets = scheduledDatasets;
    try {
      const latestResponse = await fetch(
        supabaseUrl + "/rest/v1/taozoom_market_snapshots?dataset=in.(tao_price,taoswap_network_metrics,taoswap_subnets,subnet_metrics,subnet_pools,subnet_emissions,taoswap_network_history_30d)&select=dataset,snapshot_slot&order=snapshot_slot.desc&limit=30",
        {
          headers: {
            apikey: serviceKey,
            Authorization: "Bearer " + serviceKey,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!latestResponse.ok) throw new Error("Database freshness read HTTP " + latestResponse.status);
      const latestRows = await latestResponse.json();
      const latestByDataset = new Map<string, number>();
      for (const row of Array.isArray(latestRows) ? latestRows : []) {
        if (!latestByDataset.has(row.dataset)) latestByDataset.set(row.dataset, Date.parse(row.snapshot_slot));
      }
      datasets = scheduledDatasets.filter((item) => {
        const lastSlot = latestByDataset.get(item.dataset);
        return body?.mode === "full" || !Number.isFinite(lastSlot) ||
          now.getTime() - Number(lastSlot) >= item.minutes * 60_000;
      });
    } catch (error) {
      datasets = scheduledDatasets;
      errors.push("Vérification de fraîcheur des instantanés impossible : " + String(error).slice(0, 140));
    }
    if (taoswapPaused) datasets = datasets.filter((item) => item.provider !== "taoswap");
    const wideSnapshot = datasets.some((item) => item.minutes >= 240);
    for (const item of datasets) {
      if (taoswapPaused && item.provider === "taoswap") {
        errors.push(item.dataset + ": skipped during TaoSwap provider cooldown");
        continue;
      }
      try {
        const directBase = item.provider === "taoswap" ? "https://api.taoswap.org" : "https://api.tao.com/data/v1";
        const proxyPath = item.provider === "taoswap" ? "taoswap" + item.path : item.path;
        const directLabel = item.provider === "taoswap" ? "api.taoswap.org-direct" : "api.tao.com-direct";
        // Do not route around TaoSwap rate limits through a second IP/proxy.
        const origins = item.provider === "taoswap"
          ? [{ label: directLabel, url: directBase + item.path, proxy: false }]
          : [
              { label: directLabel, url: directBase + item.path, proxy: false },
              { label: "taozoom-production-proxy", url: "https://taozoom.vercel.app/api/data?path=" + encodeURIComponent(proxyPath), proxy: true },
              { label: "taozoom-preview-proxy", url: "https://taozoom-git-health-candidate-belgasmiramzi-1400.vercel.app/api/data?path=" + encodeURIComponent(proxyPath), proxy: true },
            ];
        let response: Response | null = null;
        let selectedSource = "";
        let responseAgeMs = 0;
        let originError = "";
        for (const origin of origins) {
          try {
            const candidate = await fetch(origin.url, {
              headers: { Accept: "application/json" },
              signal: AbortSignal.timeout(12000),
            });
            if (!candidate.ok) {
              originError = origin.label + " HTTP " + candidate.status;
              if (item.provider === "taoswap" && [429, 500, 502, 503, 504].includes(candidate.status)) {
                const retryAfter = candidate.headers.get("retry-after");
                const retryMessage = originError + (retryAfter ? " Retry-After " + retryAfter : "");
                sharedCollectorState.taoswap_api_retry_after_at = new Date(Date.now() + taoswapBackoffMs(retryMessage)).toISOString();
                sharedCollectorState.taoswap_api_last_error = retryMessage.slice(0, 180);
                taoswapPaused = true;
                break;
              }
              continue;
            }
            const rawAgeHeader = candidate.headers.get("age");
            const ageHeader = rawAgeHeader === null ? NaN : Number(rawAgeHeader);
            const dateHeader = Date.parse(candidate.headers.get("date") || "");
            const ageMs = Number.isFinite(ageHeader) && ageHeader >= 0
              ? ageHeader * 1000
              : Number.isFinite(dateHeader) ? Math.max(0, Date.now() - dateHeader) : 0;
            const cacheState = (candidate.headers.get("x-vercel-cache") || "").toUpperCase();
            if (origin.proxy && (cacheState === "STALE" || ageMs > item.minutes * 60_000)) {
              originError = origin.label + " cache trop ancien (" + Math.round(ageMs / 1000) + "s)";
              continue;
            }
            response = candidate;
            selectedSource = origin.label;
            responseAgeMs = ageMs;
            break;
          } catch (error) {
            originError = origin.label + ": " + String(error).slice(0, 100);
            if (item.provider === "taoswap" && isTaoSwapTransportError(error)) {
              sharedCollectorState.taoswap_api_retry_after_at = new Date(Date.now() + taoswapBackoffMs(error)).toISOString();
              sharedCollectorState.taoswap_api_last_error = originError.slice(0, 180);
              taoswapPaused = true;
              break;
            }
          }
        }
        if (!response) throw new Error("Source primaire et replis indisponibles ou périmés : " + originError);
        const observedAt = new Date(Math.max(0, now.getTime() - responseAgeMs));
        const text = await response.text();
        if (!text || text.length > 2_000_000) throw new Error("Empty or oversized payload");
        const payload = JSON.parse(text);
        if (!payload || typeof payload !== "object" || (!Array.isArray(payload) && Object.keys(payload).length === 0) || payload.error) {
          throw new Error("Payload is empty or reports an error");
        }
        const slotMs = item.minutes * 60_000;
        const slot = new Date(Math.floor(observedAt.getTime() / slotMs) * slotMs).toISOString();
        const insert = await fetch(supabaseUrl + "/rest/v1/taozoom_market_snapshots?on_conflict=dataset,snapshot_slot", {
          method: "POST",
          headers: {
            apikey: serviceKey,
            ...jsonHeaders,
            Prefer: "resolution=ignore-duplicates,return=minimal",
          },
          body: JSON.stringify({
            dataset: item.dataset,
            snapshot_slot: slot,
            captured_at: observedAt.toISOString(),
            row_count: countRows(payload),
            payload,
          }),
          signal: AbortSignal.timeout(12000),
        });
        if (!insert.ok) throw new Error("Database HTTP " + insert.status + ": " + (await insert.text()).slice(0, 180));
        results.push({ dataset: item.dataset, slot, captured_at: observedAt.toISOString(), rows: countRows(payload), bytes: text.length, source: selectedSource, source_age_seconds: Math.round(responseAgeMs / 1000) });
      } catch (error) {
        errors.push(item.dataset + ": " + String(error).slice(0, 180));
        if (item.provider === "taoswap" && isTaoSwapTransportError(error)) {
          sharedCollectorState.taoswap_api_retry_after_at = new Date(Date.now() + taoswapBackoffMs(error)).toISOString();
          sharedCollectorState.taoswap_api_last_error = String(error).slice(0, 180);
          taoswapPaused = true;
        }
      }
    }
    if (sharedCollectorState.taoswap_api_retry_after_at) {
      const cooldownWrite = await fetch(supabaseUrl + "/rest/v1/taozoom_collector_state?on_conflict=key", {
        method: "POST",
        headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, ...jsonHeaders, Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ key: "subnet_cursor", value: sharedCollectorState, updated_at: now.toISOString() }),
        signal: AbortSignal.timeout(8000),
      });
      if (!cooldownWrite.ok) errors.push("TaoSwap cooldown state write HTTP " + cooldownWrite.status);
    }

    // Rotate through subnet-specific Taoswap detail records so the browser can
    // read a durable snapshot instead of calling the provider on every modal open.
    const subnetDetailResults: any[] = [];
    const subnetDetailErrors: string[] = [];
    if (taoswapPaused) {
      subnetDetailErrors.push("Taoswap details skipped while provider cooldown is active");
    } else try {
      const netuidResponse = await fetch(
        supabaseUrl + "/rest/v1/taozoom_health_current?indicator=eq.lock&select=netuid&order=netuid.asc",
        {
          headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!netuidResponse.ok) throw new Error("Subnet list HTTP " + netuidResponse.status);
      const netuidRows = await netuidResponse.json();
      const netuids = [...new Set((Array.isArray(netuidRows) ? netuidRows : [])
        .map((row: any) => Number(row.netuid))
        .filter((id: number) => Number.isInteger(id) && id >= 0 && id <= 999))]
        .sort((a: number, b: number) => a - b);
      if (!netuids.length) throw new Error("No subnet IDs available for detail refresh");

      let detailCursor = 0;
      const cursorRead = await fetch(
        supabaseUrl + "/rest/v1/taozoom_collector_state?key=eq.taoswap_detail_cursor&select=value&limit=1",
        {
          headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (cursorRead.ok) {
        const rows = await cursorRead.json();
        const value = Array.isArray(rows) ? rows[0]?.value : null;
        if (value && typeof value === "object") detailCursor = Number(value.cursor) || 0;
      }

      const fullRefresh = body?.mode === "full";
      const batchSize = fullRefresh ? netuids.length : Math.min(34, netuids.length);
      const batch = Array.from({ length: batchSize }, (_, index) => netuids[(detailCursor + index) % netuids.length]);
      let cursorIndex = 0;

      async function refreshOneSubnet(netuid: number) {
        const directUrl = "https://api.taoswap.org/v2/subnets/" + netuid + "/?omit=conviction,hyperparameters";
        let lastError = "";
        let selected: any = null;

        // Direct provider only: no proxy fallback when TaoSwap throttles or refuses connections.
        for (const origin of [
          { label: "api.taoswap.org-direct", url: directUrl, proxy: false },
        ]) {
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              const response = await fetch(origin.url, {
                headers: { Accept: "application/json" },
                signal: AbortSignal.timeout(7000),
              });
              if (!response.ok) {
                lastError = origin.label + " HTTP " + response.status;
                if ([429, 500, 502, 503, 504].includes(response.status)) {
                  const retryAfter = response.headers.get("retry-after");
                  const retryMessage = lastError + (retryAfter ? " Retry-After " + retryAfter : "");
                  sharedCollectorState.taoswap_api_retry_after_at = new Date(Date.now() + taoswapBackoffMs(retryMessage)).toISOString();
                  sharedCollectorState.taoswap_api_last_error = retryMessage.slice(0, 180);
                  taoswapPaused = true;
                  subnetDetailErrors.push("SN " + netuid + ": " + retryMessage);
                  return;
                }
                break;
              }

              const ageHeaderRaw = response.headers.get("age");
              const ageHeader = ageHeaderRaw === null ? NaN : Number(ageHeaderRaw);
              const dateHeader = Date.parse(response.headers.get("date") || "");
              const ageMs = Number.isFinite(ageHeader) && ageHeader >= 0
                ? ageHeader * 1000
                : Number.isFinite(dateHeader) ? Math.max(0, Date.now() - dateHeader) : 0;
              const cacheState = (response.headers.get("x-vercel-cache") || "").toUpperCase();
              if (origin.proxy && (cacheState === "STALE" || ageMs > 90 * 60_000)) {
                lastError = origin.label + " cache trop ancien";
                break;
              }

              const text = await response.text();
              if (!text || text.length > 2_000_000) throw new Error("Payload vide ou supérieur à 2 MB");
              const envelope = JSON.parse(text);
              const payload = envelope?.data && typeof envelope.data === "object" ? envelope.data : envelope;
              if (!payload || typeof payload !== "object" || Object.keys(payload).length === 0 || payload.error) {
                throw new Error("Payload Taoswap invalide");
              }

              // Preserve the emission amounts calculated from the large neuron
              // list, then omit that list from the persisted detail snapshot.
              const numeric = (value: any): number | null => {
                if (value === null || value === undefined || value === "") return null;
                const number = Number(value);
                return Number.isFinite(number) ? number : null;
              };
              const roleTotals: Record<string, { sum: number; count: number }> = {
                owner: { sum: 0, count: 0 },
                validator: { sum: 0, count: 0 },
                miner: { sum: 0, count: 0 },
              };
              const neurons = Array.isArray(payload.neurons) ? payload.neurons : [];
              const subnetTokenPrice = numeric(payload.token_price);
              for (const neuron of neurons) {
                const kind = String(neuron.type || neuron.role || "").toLowerCase();
                const isOwner = neuron.is_owner === true || neuron.owner === true || kind === "owner";
                const isValidator = kind === "validator" || neuron.is_validator === true || neuron.validator_permit === true;
                const isMiner = kind === "miner" || (neuron.validator_permit === false && neuron.is_validator !== true);
                const direct = numeric(neuron.daily_rewards);
                const dailyAlpha = numeric(neuron.daily_rewards_alpha);
                const neuronPrice = numeric(neuron.token_price) ?? subnetTokenPrice;
                const amount = direct !== null ? direct :
                  dailyAlpha !== null && neuronPrice !== null ? dailyAlpha * neuronPrice : null;
                if (amount === null) continue;
                const role = isOwner ? "owner" : isValidator ? "validator" : isMiner ? "miner" : null;
                if (role) {
                  roleTotals[role].sum += amount;
                  roleTotals[role].count++;
                }
              }
              const compactPayload: any = {
                ...payload,
                role_amounts_tao: Object.fromEntries(Object.entries(roleTotals).map(([role, total]) => [
                  role,
                  total.count ? total.sum : null,
                ])),
                role_amounts_count: Object.fromEntries(Object.entries(roleTotals).map(([role, total]) => [role, total.count])),
              };
              for (const field of ["neurons", "metagraph", "validators", "holders", "conviction", "hyperparameters"]) {
                delete compactPayload[field];
              }
              selected = {
                payload: compactPayload,
                source: origin.label,
                capturedAt: new Date(Math.max(0, Date.now() - ageMs)).toISOString(),
              };
              break;
            } catch (error) {
              lastError = origin.label + ": " + String(error).slice(0, 100);
              if (isTaoSwapTransportError(error)) {
                sharedCollectorState.taoswap_api_retry_after_at = new Date(Date.now() + taoswapBackoffMs(error)).toISOString();
                sharedCollectorState.taoswap_api_last_error = lastError.slice(0, 180);
                taoswapPaused = true;
                subnetDetailErrors.push("SN " + netuid + ": " + lastError);
                return;
              }
              if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 300));
            }
          }
          if (selected) break;
        }

        if (selected) {
          const saved = await fetch(supabaseUrl + "/rest/v1/taozoom_subnet_details?on_conflict=netuid", {
            method: "POST",
            headers: {
              apikey: serviceKey,
              Authorization: "Bearer " + serviceKey,
              ...jsonHeaders,
              Prefer: "resolution=merge-duplicates,return=minimal",
            },
            body: JSON.stringify({
              netuid,
              payload: selected.payload,
              captured_at: selected.capturedAt,
              last_attempt_at: now.toISOString(),
              last_success_at: selected.capturedAt,
              last_error: null,
              source: selected.source,
            }),
            signal: AbortSignal.timeout(10000),
          });
          if (!saved.ok) throw new Error("Database HTTP " + saved.status + ": " + (await saved.text()).slice(0, 120));
          subnetDetailResults.push({ netuid, source: selected.source, captured_at: selected.capturedAt });
        } else {
          const failureWrite = await fetch(supabaseUrl + "/rest/v1/taozoom_subnet_details?on_conflict=netuid", {
            method: "POST",
            headers: {
              apikey: serviceKey,
              Authorization: "Bearer " + serviceKey,
              ...jsonHeaders,
              Prefer: "resolution=merge-duplicates,return=minimal",
            },
            body: JSON.stringify({
              netuid,
              last_attempt_at: now.toISOString(),
              last_error: lastError || "Source unavailable",
              source: "api.taoswap.org",
            }),
            signal: AbortSignal.timeout(8000),
          });
          if (!failureWrite.ok) throw new Error("Failure-state write HTTP " + failureWrite.status);
          subnetDetailErrors.push("SN " + netuid + ": " + (lastError || "source unavailable"));
        }
      }

      async function detailWorker() {
        while (cursorIndex < batch.length && !taoswapPaused) {
          const netuid = batch[cursorIndex++];
          try {
            await refreshOneSubnet(netuid);
          } catch (error) {
            subnetDetailErrors.push("SN " + netuid + ": " + String(error).slice(0, 140));
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(fullRefresh ? 8 : 6, batch.length) }, () => detailWorker()));

      const nextCursor = taoswapPaused ? detailCursor : (detailCursor + batchSize) % netuids.length;
      const cursorWrite = await fetch(supabaseUrl + "/rest/v1/taozoom_collector_state?on_conflict=key", {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: "Bearer " + serviceKey,
          ...jsonHeaders,
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify({
          key: "taoswap_detail_cursor",
          value: { cursor: nextCursor, total_subnets: netuids.length, batch_size: batchSize, last_run_at: now.toISOString() },
          updated_at: now.toISOString(),
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!cursorWrite.ok) throw new Error("Cursor state write HTTP " + cursorWrite.status);
    } catch (error) {
      subnetDetailErrors.push("Taoswap detail batch: " + String(error).slice(0, 180));
    }
    if (sharedCollectorState.taoswap_api_retry_after_at) {
      const cooldownWrite = await fetch(supabaseUrl + "/rest/v1/taozoom_collector_state?on_conflict=key", {
        method: "POST",
        headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, ...jsonHeaders, Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ key: "subnet_cursor", value: sharedCollectorState, updated_at: now.toISOString() }),
        signal: AbortSignal.timeout(8000),
      });
      if (!cooldownWrite.ok) errors.push("TaoSwap cooldown state write HTTP " + cooldownWrite.status);
    }
    errors.push(...subnetDetailErrors.slice(0, 20));

    // Keep 90 days of central market history; cleanup runs only on the four-hour pass.
    let pruned = 0;
    if (wideSnapshot) {
      const cutoff = new Date(now.getTime() - 90 * 86400_000).toISOString();
      const cleanup = await fetch(supabaseUrl + "/rest/v1/taozoom_market_snapshots?captured_at=lt." + encodeURIComponent(cutoff), {
        method: "DELETE",
        headers: { apikey: serviceKey, Prefer: "return=representation" },
        signal: AbortSignal.timeout(12000),
      });
      if (cleanup.ok) {
        const removed = await cleanup.json().catch(() => []);
        pruned = Array.isArray(removed) ? removed.length : 0;
      } else {
        errors.push("retention cleanup: HTTP " + cleanup.status);
      }
    }

    // Keep only three daily copies of the large 30-day Taoswap history snapshot.
    const historyCutoff = new Date(now.getTime() - 3 * 86400_000).toISOString();
    const historyCleanup = await fetch(
      supabaseUrl + "/rest/v1/taozoom_market_snapshots?dataset=eq.taoswap_network_history_30d&captured_at=lt." + encodeURIComponent(historyCutoff),
      {
        method: "DELETE",
        headers: {
          apikey: serviceKey,
          Authorization: "Bearer " + serviceKey,
          Prefer: "return=representation",
        },
        signal: AbortSignal.timeout(12000),
      },
    );
    if (historyCleanup.ok) {
      const removed = await historyCleanup.json().catch(() => []);
      pruned += Array.isArray(removed) ? removed.length : 0;
    } else {
      errors.push("Taoswap history retention cleanup: HTTP " + historyCleanup.status);
    }

    // Persist per-dataset attempts and successes so a green Cron enqueue cannot
    // hide a failed or stalled market dataset.
    const datasetState = { ...(snapshotState.datasets || {}) };
    for (const item of datasets) {
      const previous = datasetState[item.dataset] || {};
      const saved = results.find((row) => row.dataset === item.dataset);
      const failure = errors.find((message) => message.startsWith(item.dataset + ":"));
      if (saved) {
        datasetState[item.dataset] = {
          ...previous,
          last_attempt_at: now.toISOString(),
          last_success_at: saved.captured_at,
          snapshot_slot: saved.slot,
          source: saved.source,
          source_age_seconds: saved.source_age_seconds,
          rows: saved.rows,
          last_error: null,
        };
      } else {
        datasetState[item.dataset] = {
          ...previous,
          last_attempt_at: now.toISOString(),
          last_error: failure || "Collecte non confirmée",
        };
      }
    }
    const collectorStatus = errors.length ? (results.length ? "partial" : "failed") : "success";
    const nextState = {
      ...snapshotState,
      last_run_at: now.toISOString(),
      last_status: collectorStatus,
      last_errors: errors.slice(0, 12),
      datasets: datasetState,
    };
    try {
      const stateWrite = await fetch(supabaseUrl + "/rest/v1/taozoom_collector_state?on_conflict=key", {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: "Bearer " + serviceKey,
          ...jsonHeaders,
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify({ key: "market_snapshot_collector", value: nextState, updated_at: now.toISOString() }),
        signal: AbortSignal.timeout(8000),
      });
      if (!stateWrite.ok) throw new Error("Database monitor write HTTP " + stateWrite.status);
    } catch (error) {
      errors.push("monitor state write: " + String(error).slice(0, 120));
    }

    const finalStatus = errors.length ? (results.length ? "partial" : "failed") : collectorStatus;
    return Response.json({
      ok: results.length > 0 || subnetDetailResults.length > 0,
      status: finalStatus,
      captured_at: now.toISOString(),
      saved: results,
      subnet_details: { attempted: subnetDetailResults.length + subnetDetailErrors.length, saved: subnetDetailResults.length, errors: subnetDetailErrors.slice(0, 20) },
      pruned,
      errors,
    }, { status: results.length ? 200 : 502 });
  } catch (error) {
    return Response.json({ error: "Snapshot collector failed", detail: String(error).slice(0, 240) }, { status: 500 });
  }
});
