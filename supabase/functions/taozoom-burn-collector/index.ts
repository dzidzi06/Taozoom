import { getBurnStatus, getRetryAfterMs, uniqueBurnOperations } from "./burn-policy.ts";

const WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const CACHE_HOURS = 8;
const MAX_PAGES_PER_EVENT = 3;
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

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });

  const url = Deno.env.get("SUPABASE_URL") ?? "";
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const secretKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !secretKey) return Response.json({ error: "Backend credentials unavailable" }, { status: 503 });

  const db = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(url + "/rest/v1/" + path, {
      ...init,
      headers: { apikey: secretKey, "Content-Type": "application/json", ...(init.headers || {}) },
      signal: init.signal || AbortSignal.timeout(10000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error("Database HTTP " + response.status + ": " + text.slice(0, 160));
    return text ? JSON.parse(text) : null;
  };

  let lockHeld = false;
  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    if (token.length !== 64) return Response.json({ error: "Collector authentication unavailable" }, { status: 503 });
    if (!(await isValidCollectorToken(token))) return Response.json({ error: "Unauthorized" }, { status: 401 });

    // Mark expired Burn rows grey without making any upstream API request.
    await db("rpc/taozoom_burn_mark_expired_cache", { method: "POST", body: "{}" });

    const lock = await db("rpc/taozoom_burn_try_lock", { method: "POST", body: "{}" });
    if (lock !== true) return Response.json({ ok: true, skipped: "lock_held" }, { status: 202 });
    lockHeld = true;

    const stateRows = await db("taozoom_collector_state?key=eq.burn_collector&select=value&limit=1");
    const state = stateRows?.[0]?.value && typeof stateRows[0].value === "object" ? stateRows[0].value : {};
    const now = Date.now();
    const retryAt = Date.parse(String(state.retry_after_at || ""));
    if (Number.isFinite(retryAt) && retryAt > now) {
      return Response.json({ ok: true, skipped: "provider_cooldown", retry_after_at: state.retry_after_at });
    }
    const circuitUntil = Date.parse(String(state.circuit_open_until || ""));
    if (Number.isFinite(circuitUntil) && circuitUntil > now) {
      return Response.json({ ok: true, skipped: "circuit_open", retry_after_at: state.circuit_open_until });
    }

    const subnetRows = await db("taozoom_collector_state?key=eq.subnet_cursor&select=value&limit=1");
    const shared = subnetRows?.[0]?.value && typeof subnetRows[0].value === "object" ? subnetRows[0].value : {};
    const subnets = Array.isArray(shared.subnets)
      ? shared.subnets.map((row: any) => ({ netuid: Number(row?.netuid), name: String(row?.name || "Subnet") }))
        .filter((row: any) => Number.isInteger(row.netuid) && row.netuid >= 1 && row.netuid <= 999)
        .sort((a: any, b: any) => a.netuid - b.netuid)
      : [];
    if (!subnets.length) throw new Error("Subnet registry unavailable; Burn cursor not advanced");

    const cursor = Number.isInteger(Number(state.cursor)) ? Number(state.cursor) : 0;
    const index = ((cursor % subnets.length) + subnets.length) % subnets.length;
    const subnet = subnets[index];
    const apiKeys = await db("rpc/taozoom_get_bittensor_api_keys", { method: "POST", body: "{}" });
    const validApiKeys = Array.isArray(apiKeys) ? apiKeys.filter((key: any) => typeof key === "string" && key.length >= 20) : [];
    if (!validApiKeys.length) throw new Error("Bittensor.ai API keys unavailable in Vault");
    const apiKey = validApiKeys[0];

    const fromTime = new Date(now - WINDOW_MS).toISOString();
    const toTime = new Date(now).toISOString();

    // Compare the events index floor with the first block in this 30-day window.
    // Requiring complete_from_genesis would keep the subnet grey while the index
    // is still backfilling history older than the requested window.
    const blockParams = new URLSearchParams({
      from_time: fromTime, to_time: toTime, order: "asc", limit: "1",
    });
    const blockResponse = await fetch("https://api.bittensor.ai/api/v2/blocks?" + blockParams.toString(), {
      headers: { accept: "application/json", Authorization: "Bearer " + apiKey },
      signal: AbortSignal.timeout(15000),
    });
    if (!blockResponse.ok) throw new Error("Bittensor.ai blocks HTTP " + blockResponse.status);
    const blockPayload = await blockResponse.json();
    const firstWindowBlock = Number(blockPayload?.data?.[0]?.height);
    if (!Number.isInteger(firstWindowBlock)) throw new Error("Could not verify the first block of the 30-day window");

    const allRows: any[] = [];
    const query = new URLSearchParams({
      netuid: String(subnet.netuid),
      from_time: fromTime,
      to_time: toTime,
      phase: "extrinsic",
      order: "desc",
      limit: "1000",
    });
    // The API accepts repeated event parameters (OR), so both event kinds cost one request per page.
    query.append("event", "SubtensorModule.AlphaBurned");
    query.append("event", "SubtensorModule.AddStakeBurn");
    let nextCursor = "";
    let exhausted = false;
    let completeFromGenesis = false;
    let payloadCoverageFloor: number | null = null;
    let pages = 0;
    do {
      const pageQuery = new URLSearchParams(query);
      if (nextCursor) pageQuery.set("cursor", nextCursor);
      const response = await fetch("https://api.bittensor.ai/api/v2/events?" + pageQuery.toString(), {
        headers: { accept: "application/json", Authorization: "Bearer " + apiKey },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        const retry = response.headers.get("Retry-After");
        throw new Error("Bittensor.ai HTTP " + response.status + (retry ? " (Retry-After " + retry + ")" : ""));
      }
      const payload = await response.json();
      if (!Array.isArray(payload?.data) || !payload?.meta) throw new Error("Bittensor.ai event response schema invalid");
      allRows.push(...payload.data);
      completeFromGenesis = payload.meta?.coverage?.complete_from_genesis === true;
      const floor = Number(payload.meta?.coverage?.from_height);
      if (Number.isInteger(floor)) payloadCoverageFloor = payloadCoverageFloor === null ? floor : Math.min(payloadCoverageFloor, floor);
      nextCursor = String(payload.meta?.page?.next_cursor || "");
      pages++;
      exhausted = !nextCursor;
    } while (nextCursor && pages < MAX_PAGES_PER_EVENT);
    const coverageFloor = payloadCoverageFloor === null ? NaN : payloadCoverageFloor;
    const complete = exhausted && Number.isInteger(coverageFloor) && coverageFloor <= firstWindowBlock;

    const validRows = allRows.filter((row: any) => {
      const pallet = String(row?.event?.pallet || "");
      const name = String(row?.event?.name || "");
      const timestamp = Date.parse(String(row?.time || ""));
      return pallet === "SubtensorModule" &&
        (name === "AlphaBurned" || name === "AddStakeBurn") &&
        row?.phase === "extrinsic" &&
        Number.isFinite(timestamp) && timestamp >= now - WINDOW_MS && timestamp <= now;
    });
    const operations = uniqueBurnOperations(validRows);
    const status = getBurnStatus(operations.length, complete);
    const observedAt = new Date().toISOString();
    const value = {
      detail: complete
        ? operations.length + " opération(s) de burn confirmée(s) sur 30 jours"
        : operations.length + " opération(s) observée(s), mais couverture on-chain incomplète",
      event_count_30d: operations.length,
      event_types: ["AlphaBurned", "AddStakeBurn"],
      event_ids: operations.map((row: any) => row.id).filter(Boolean),
      operation_keys: operations.map((row: any) => row.operation_key),
      window_days: 30,
      coverage: complete ? "complete" : "partial",
      complete_from_genesis: completeFromGenesis,
      pages,
      zero_is_measured: complete && operations.length === 0,
      cache_ttl_hours: CACHE_HOURS,
      cache_expires_at: new Date(now + CACHE_HOURS * 60 * 60 * 1000).toISOString(),
    };
    let publishedStatus = status;
    let publishedValue = value;
    let verifiedAt: string | null = complete ? observedAt : null;
    const previousCacheRows = await db("taozoom_burn_cache?netuid=eq." + subnet.netuid + "&select=status,value,source,verified_at,event_count_30d&limit=1");
    const previousCache = previousCacheRows?.[0] || null;
    if (!complete && previousCache) {
      // Never replace a complete measurement with a partial event-index response.
      publishedStatus = "unknown";
      publishedValue = {
        ...(previousCache.value || {}),
        coverage: "stale",
        stale: true,
        last_verified_at: previousCache.verified_at,
        last_attempt_at: observedAt,
        last_attempt_event_count_min: operations.length,
        last_attempt_error: "Event history/pagination incomplete; previous verified cache retained",
      };
      verifiedAt = null;
    }
    const cacheRow = {
      netuid: subnet.netuid, subnet_name: subnet.name, status: publishedStatus,
      event_count_30d: complete ? operations.length : Number(previousCache?.event_count_30d ?? operations.length),
      value: publishedValue,
      source: complete ? "Bittensor.ai API v2 · AlphaBurned + AddStakeBurn" : (previousCache?.source || "Bittensor.ai API v2") + " · cache conservé",
      verified_at: verifiedAt || previousCache?.verified_at || null,
      updated_at: observedAt,
      cache_expires_at: new Date(now + CACHE_HOURS * 60 * 60 * 1000).toISOString(),
    };

    if (complete || !previousCache) {
      await db("taozoom_burn_cache?on_conflict=netuid", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(cacheRow),
      });
    }

    // Keep the existing UI contract: only the Burn row is projected into the shared health table.
    // No other indicator or collector state is modified here.
    await db("taozoom_health_current?on_conflict=netuid,indicator", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify([{
        netuid: subnet.netuid, indicator: "burn", status: publishedStatus, value: publishedValue, source: cacheRow.source,
        observed_at: observedAt, verified_at: verifiedAt, updated_at: observedAt,
      }]),
    });
    const previousRows = await db("taozoom_health_history?netuid=eq." + subnet.netuid +
      "&indicator=eq.burn&select=status,value&order=observed_at.desc&limit=1");
    const previous = previousRows?.[0];
    if (!previous || previous.status !== publishedStatus || JSON.stringify(previous.value) !== JSON.stringify(publishedValue)) {
      await db("taozoom_health_history", {
        method: "POST", headers: { Prefer: "return=minimal" },
        body: JSON.stringify([{
          netuid: subnet.netuid, indicator: "burn", status: publishedStatus, value: publishedValue,
          source: cacheRow.source, observed_at: observedAt,
        }]),
      });
    }

    state.cursor = (index + 1) % subnets.length;
    state.last_netuid = subnet.netuid;
    state.last_run_at = observedAt;
    state.last_success_at = observedAt;
    state.last_error = null;
    state.consecutive_errors = 0;
    state.retry_after_at = null;
    state.circuit_open_until = null;
    state.processed_count = Number(state.processed_count || 0) + 1;
    await db("taozoom_collector_state?on_conflict=key", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ key: "burn_collector", value: state, updated_at: observedAt }),
    });
    return Response.json({ ok: true, netuid: subnet.netuid, status: publishedStatus, event_count_30d: operations.length, complete, cache_hours: CACHE_HOURS });
  } catch (error) {
    const message = String(error).slice(0, 220);
    try {
      const rows = await db("taozoom_collector_state?key=eq.burn_collector&select=value&limit=1");
      const state = rows?.[0]?.value && typeof rows[0].value === "object" ? rows[0].value : {};
      const retryMatch = message.match(/Retry-After\s+(\d+)/i);
      if (/HTTP 429\b/i.test(message)) {
        const retrySeconds = retryMatch ? Math.min(86400, Math.max(60, Number(retryMatch[1]))) : 1800;
        state.retry_after_at = new Date(Date.now() + retrySeconds * 1000).toISOString();
      } else {
        state.consecutive_errors = Number(state.consecutive_errors || 0) + 1;
        if (state.consecutive_errors >= 3) state.circuit_open_until = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      }
      state.last_error = message;
      state.last_run_at = new Date().toISOString();
      await db("taozoom_collector_state?on_conflict=key", {
        method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ key: "burn_collector", value: state, updated_at: new Date().toISOString() }),
      });
    } catch (_) { /* Preserve cache even if diagnostic state cannot be written. */ }
    return Response.json({ ok: false, error: "Burn collector paused; previous cache preserved", detail: message }, { status: 200 });
  } finally {
    if (lockHeld) {
      try { await db("rpc/taozoom_burn_release_lock", { method: "POST", body: "{}" }); } catch (_) {}
    }
  }
});
