import { Metadata, TypeRegistry } from "npm:@polkadot/types@16.5.6";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};
const JSON_HEADERS = { "Content-Type": "application/json" };
const ownerResponseCache = new Map<string, { expiresAt: number; body: any }>();
let runtimeMetadataCache: { value: string; expiresAt: number } | null = null;

function headers(serviceKey: string) {
  return { apikey: serviceKey, Authorization: "Bearer " + serviceKey, ...JSON_HEADERS };
}
async function fetchJson(url: string, init: RequestInit, timeoutMs = 8000) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const body = await response.json().catch(() => null);
  return { response, body };
}
async function readOwnerSnapshot(baseUrl: string, serviceKey: string, netuid: number) {
  const q = new URLSearchParams({
    select: "block_number,captured_at,owner_coldkey:payload->>owner_coldkey",
    dataset: "eq.dynamic_info",
    netuid: "eq." + netuid,
    order: "block_number.desc",
    limit: "1",
  });
  const { response, body } = await fetchJson(baseUrl + "/rest/v1/taozoom_chain_snapshots?" + q, { headers: headers(serviceKey) });
  if (!response.ok) throw new Error("owner_snapshot_read_" + response.status);
  return Array.isArray(body) && body.length ? body[0] : null;
}
async function readRuntimeMetadata(baseUrl: string, serviceKey: string) {
  if (runtimeMetadataCache && runtimeMetadataCache.expiresAt > Date.now()) return runtimeMetadataCache.value;
  const q = new URLSearchParams({
    select: "metadata_hex:payload->>metadata_hex",
    dataset: "eq.chain_events",
    "payload->>metadata_hex": "not.is.null",
    order: "block_number.desc",
    limit: "1",
  });
  const { response, body } = await fetchJson(baseUrl + "/rest/v1/taozoom_chain_snapshots?" + q, { headers: headers(serviceKey) });
  if (!response.ok) throw new Error("runtime_metadata_read_" + response.status);
  const value = Array.isArray(body) && body.length ? body[0]?.metadata_hex ?? null : null;
  if (typeof value === "string" && value.startsWith("0x")) runtimeMetadataCache = { value, expiresAt: Date.now() + 10 * 60 * 1000 };
  return value;
}
async function readOwnerCache(baseUrl: string, serviceKey: string, netuid: number) {
  const q = new URLSearchParams({ select: "owner_coldkey,confirmed_at,source", netuid: "eq." + netuid, limit: "1" });
  const { response, body } = await fetchJson(baseUrl + "/rest/v1/taozoom_owner_capture_cache?" + q, { headers: headers(serviceKey) });
  return response.ok && Array.isArray(body) && body.length ? body[0] : null;
}
async function writeOwnerCache(baseUrl: string, serviceKey: string, netuid: number, owner: string) {
  const { response } = await fetchJson(baseUrl + "/rest/v1/taozoom_owner_capture_cache?on_conflict=netuid", {
    method: "POST",
    headers: { ...headers(serviceKey), Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ netuid, owner_coldkey: owner, confirmed_at: new Date().toISOString(), updated_at: new Date().toISOString(), source: "Subtensor chain dynamic_info" }),
  });
  if (!response.ok) console.error("owner_cache_write_failed", response.status);
}
async function clearOwnerCache(baseUrl: string, serviceKey: string, netuid: number) {
  const { response } = await fetchJson(baseUrl + "/rest/v1/taozoom_owner_capture_cache?netuid=eq." + netuid, {
    method: "DELETE", headers: headers(serviceKey),
  });
  if (!response.ok) console.error("owner_cache_clear_failed", response.status);
}
async function readOwnerHistory(baseUrl: string, serviceKey: string, netuid: number) {
  const q = new URLSearchParams({
    select: "owner_coldkey,previous_owner_coldkey,event_type,source,observed_at",
    netuid: "eq." + netuid,
    order: "observed_at.desc",
    limit: "20",
  });
  const { response, body } = await fetchJson(baseUrl + "/rest/v1/taozoom_owner_identity_history?" + q, { headers: headers(serviceKey) });
  if (!response.ok) return [];
  return Array.isArray(body) ? body : [];
}
async function recordOwnerIdentity(baseUrl: string, serviceKey: string, netuid: number, owner: string, previous: string | null, eventType: "first_seen" | "owner_changed") {
  const { response } = await fetchJson(baseUrl + "/rest/v1/taozoom_owner_identity_history", {
    method: "POST",
    headers: { ...headers(serviceKey), Prefer: "return=minimal" },
    body: JSON.stringify({
      netuid,
      owner_coldkey: owner,
      previous_owner_coldkey: previous,
      event_type: eventType,
      source: "Subtensor chain dynamic_info",
      observed_at: new Date().toISOString(),
    }),
  });
  if (!response.ok) console.error("owner_history_write_failed", response.status);
}
async function readActivityCoverage(baseUrl: string, serviceKey: string) {
  const firstQ = new URLSearchParams({ select: "block_number,payload", dataset: "eq.chain_activity", order: "block_number.asc", limit: "1" });
  const lastQ = new URLSearchParams({ select: "block_number", dataset: "eq.chain_activity", order: "block_number.desc", limit: "1" });
  const [first, last] = await Promise.all([
    fetchJson(baseUrl + "/rest/v1/taozoom_chain_snapshots?" + firstQ, { headers: headers(serviceKey) }),
    fetchJson(baseUrl + "/rest/v1/taozoom_chain_snapshots?" + lastQ, { headers: headers(serviceKey) }),
  ]);
  if (!first.response.ok || !last.response.ok || !Array.isArray(first.body) || !first.body.length || !Array.isArray(last.body) || !last.body.length) return null;
  return {
    firstBlock: Number(first.body[0].block_number),
    lastBlock: Number(last.body[0].block_number),
    timestampMs: Number(first.body[0]?.payload?.timestamp_ms) || null,
  };
}

function mapTaoswapLedgerRow(row: any, owner: string) {
  const kind = String(row.kind || "other").toLowerCase();
  const rawDirection = String(row.direction || row.transfer_direction || row.side || "").toLowerCase();
  const from = String(row.from || row.source || row.sender || "");
  const to = String(row.to || row.destination || row.recipient || "");
  const isIncoming = kind.endsWith("_in") || ["in","incoming","inbound","received","transfer_in"].includes(rawDirection) || to === owner;
  const isOutgoing = kind.endsWith("_out") || ["out","outgoing","outbound","sent","transfer_out"].includes(rawDirection) || from === owner;
  const action = kind === "alpha_buy" ? "buy"
    : kind === "alpha_sell" ? "sell"
    : kind.startsWith("alpha_swap") ? "swap"
    : kind.startsWith("alpha_move") || kind.startsWith("alpha_transfer") || kind.startsWith("tao_transfer") ? "transfer"
    : kind === "alpha_reward" ? "emission"
    : kind;
  const category = action === "buy" ? "buy" : action === "sell" ? "sell"
    : action === "transfer" ? "transfer" : action === "swap" ? "swap" : kind;
  const alphaRao = row.alpha_rao ?? null;
  const taoRao = row.tao_rao ?? null;
  const tao = taoRao === null ? null : Number(taoRao) / 1_000_000_000;
  return {
    event_id: String(row.block ?? "") + "-" + String(row.event_idx ?? "") + "-" + kind,
    block_number: row.block ?? null,
    extrinsic_index: row.extrinsic_idx ?? null,
    event_index: row.event_idx ?? null,
    timestamp: row.timestamp ?? null,
    action,
    category,
    direction: action === "buy" || action === "sell" ? action
      : isIncoming ? "incoming" : isOutgoing ? "outgoing" : action,
    owner_role: isIncoming ? "destination" : isOutgoing ? "source" : "signer",
    wallet: owner,
    counterparty: row.counterparty ?? null,
    hotkey: row.hotkey ?? null,
    validator: row.hotkey ?? null,
    alpha_amount_rao: alphaRao,
    tao_amount_rao: taoRao,
    value_tao: tao,
    price_per_asset_tao: row.unit_price_rao == null ? null : Number(row.unit_price_rao) / 1_000_000_000,
    chain_fee_rao: null,
    hash: row.extrinsic_idx == null ? null : String(row.block) + "-" + String(row.extrinsic_idx),
    netuid: row.netuid ?? null,
    signer: owner,
    method: kind,
    source_kind: kind,
  };
}
async function fetchTaoswapLedger(owner: string, netuid: number, requestedLimit: number, cursor: string | null, start: string | null, end: string | null) {
  const match = cursor?.match(/^taoswap-page:(\d+)$/);
  const page = match ? Math.max(1, Number(match[1])) : 1;
  const ledgerUrl = new URL("https://api.taoswap.org/v1/account-ledger/");
  ledgerUrl.searchParams.set("account", owner);
  ledgerUrl.searchParams.set("netuid", String(netuid));
  // Exclude alpha_reward: TaoSwap documents that rewards outnumber trade rows
  // and would push real alpha_sell events out of the first paginated pages.
  // The Owner chart tracks buys/sells/transfers, not routine emissions.
  ledgerUrl.searchParams.set("page", String(page));
  ledgerUrl.searchParams.set("page_size", String(Math.max(1, Math.min(100, requestedLimit))));
  ledgerUrl.searchParams.set("success", "true");
  const upstream = await fetchJson(ledgerUrl.toString(), { headers: { Accept: "application/json" } }, 10000);
  const payload: any = upstream.body;
  if (!upstream.response.ok || !payload || !Array.isArray(payload.results)) {
    return { ok: false, status: upstream.response.status, events: [], nextCursor: null, error: payload?.message ?? payload?.detail ?? null };
  }
  const startMs = parseTime(start);
  const endMs = parseTime(end);
  const rawKinds: Record<string, number> = {};
  for (const row of payload.results) {
    const kind = String(row.kind || "unknown").toLowerCase();
    rawKinds[kind] = (rawKinds[kind] || 0) + 1;
  }
  const events = payload.results
    .filter((row: any) => Number(row.netuid) === netuid || Number(row.dest_netuid) === netuid)
    .map((row: any) => mapTaoswapLedgerRow(row, owner))
    .filter((event: any) => {
      const time = parseTime(event.timestamp);
      return (startMs === null || (time !== null && time >= startMs))
        && (endMs === null || (time !== null && time <= endMs));
    });
  const nextCursor = payload.pagination?.has_next ? "taoswap-page:" + (page + 1) : null;
  return { ok: true, events, rawCount: payload.results.length, rawKinds, nextCursor, page, totalPages: payload.pagination?.total_pages ?? null };
}

function parseTime(value: string | null) {
  if (!value) return null;
  const numeric = Number(value);
  if (Number.isFinite(numeric) && numeric > 0) return numeric < 1_000_000_000_000 ? Math.round(numeric * 1000) : Math.round(numeric);
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function toIso(value: number | null) {
  return value && Number.isFinite(value) ? new Date(value).toISOString() : null;
}
function eventAction(category: string) {
  if (category === "stake_buy") return "buy";
  if (category === "stake_sell") return "sell";
  if (category === "tao_transfer") return "transfer";
  if (category === "emission_auto_stake") return "emission";
  if (category === "tao_burn") return "burn";
  if (category === "root_basket") return "root_basket";
  if (category === "gamma_spend") return "gamma_spend";
  if (category === "swap" || category === "stake_or_swap") return "swap";
  return category || "other";
}
function mapEvent(row: any, owner: string) {
  const event = row.event || {};
  const args = event.args || {};
  const category = String(event.category || "other");
  const from = args.from ?? null;
  const to = args.to ?? null;
  const isOwnerSource = args.coldkey === owner || args.owner === owner || from === owner;
  const isOwnerDestination = to === owner || args.hotkey === owner;
  let direction = eventAction(category);
  if (category === "tao_transfer") direction = from === owner ? "outgoing" : to === owner ? "incoming" : "transfer";
  else if (category === "emission_auto_stake") direction = "incoming";
  const taoRao = event.tao_amount_rao ?? (category === "tao_transfer" ? args.amount : null);
  const alphaRao = event.alpha_amount_rao ?? null;
  const tao = taoRao === null || taoRao === undefined ? null : Number(taoRao) / 1_000_000_000;
  const alpha = alphaRao === null || alphaRao === undefined ? null : Number(alphaRao) / 1_000_000_000;
  const timestamp = Number(row.timestamp_ms) || null;
  return {
    event_id: event.event_id ?? String(row.block_number) + "-" + String(event.event_index ?? ""),
    block_number: Number(row.block_number),
    extrinsic_index: event.extrinsic_index ?? null,
    event_index: event.event_index ?? null,
    timestamp: toIso(timestamp),
    action: eventAction(category),
    category: category === "stake_buy" ? "buy" : category === "stake_sell" ? "sell" : category === "tao_transfer" ? "transfer" : category,
    direction,
    owner_role: isOwnerSource ? "source" : isOwnerDestination ? "destination" : event.signer === owner ? "signer" : "not_resolved",
    wallet: args.coldkey ?? args.owner ?? event.signer ?? from ?? null,
    counterparty: to ?? args.hotkey ?? args.coldkey ?? from ?? null,
    hotkey: args.hotkey ?? args.arg1 ?? null,
    validator: args.hotkey ?? args.arg1 ?? null,
    alpha_amount_rao: alphaRao,
    tao_amount_rao: taoRao,
    value_tao: tao,
    price_per_asset_tao: tao !== null && alpha !== null && alpha > 0 ? tao / alpha : null,
    chain_fee_rao: args.fee ?? args.arg5 ?? null,
    hash: row.block_hash,
    netuid: event.netuid ?? null,
    signer: event.signer ?? null,
    method: event.method ?? null,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return Response.json({ error: "Method not allowed" }, { status: 405, headers: cors });

  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const publicKey = keys.default;
    if (!publicKey || req.headers.get("apikey") !== publicKey) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: cors });
    }
    const baseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!baseUrl || !serviceKey) return Response.json({ error: "Owner activity storage unavailable" }, { status: 503, headers: cors });

    const url = new URL(req.url);
    const raw = url.searchParams.get("netuid");
    if (raw === null || !/^\d{1,3}$/.test(raw) || Number(raw) < 1 || Number(raw) > 255) {
      return Response.json({ error: "netuid must be between 1 and 255" }, { status: 400, headers: cors });
    }
    const netuid = Number(raw);
    const requestedLimit = Number(url.searchParams.get("limit") ?? "100");
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
      return Response.json({ error: "limit must be between 1 and 100" }, { status: 400, headers: cors });
    }
    const cursor = url.searchParams.get("cursor");
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");
    const responseCacheKey = [netuid, requestedLimit, start || "", end || "", cursor || ""].join("|");
    const cachedResponse = ownerResponseCache.get(responseCacheKey);
    if (cachedResponse && cachedResponse.expiresAt > Date.now()) {
      return Response.json(cachedResponse.body, { headers: { ...cors, "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=60, stale-if-error=300" } });
    }

    const ownerSnapshot = await readOwnerSnapshot(baseUrl, serviceKey, netuid);
    if (!ownerSnapshot?.owner_coldkey) {
      return Response.json({
        ok: false, netuid, status: "owner_source_unavailable",
        owner: null, events: null, eventCount: null, counts: null,
        message: "Identité owner indisponible dans le dernier snapshot Subtensor. Aucun flux n'est calculé.",
      }, { status: 503, headers: cors });
    }
    const snapshotAgeMs = Date.now() - Date.parse(ownerSnapshot.captured_at);
    if (!Number.isFinite(snapshotAgeMs) || snapshotAgeMs > 2 * 60 * 60 * 1000) {
      return Response.json({
        ok: false, netuid, status: "owner_source_stale",
        owner: null, events: null, eventCount: null, counts: null,
        ownerSnapshotAt: ownerSnapshot.captured_at,
        message: "Le snapshot on-chain de l'identité owner est trop ancien. Aucun owner actuel ni flux n'est déduit.",
      }, { status: 503, headers: cors });
    }

    const metadataHex = await readRuntimeMetadata(baseUrl, serviceKey);
    if (!metadataHex) return Response.json({ ok: false, netuid, status: "owner_decoder_unavailable", owner: null, events: null, eventCount: null, counts: null }, { status: 503, headers: cors });
    const registry = new TypeRegistry();
    registry.setMetadata(new Metadata(registry, metadataHex));
    const ownerHex = String(ownerSnapshot.owner_coldkey);
    const owner = registry.createType("AccountId", ownerHex).toString();

    const previous = await readOwnerCache(baseUrl, serviceKey, netuid);
    const allOwnerHistory = await readOwnerHistory(baseUrl, serviceKey, netuid);
    const ownerHistory = allOwnerHistory.filter((item: any) => item.source === "Subtensor chain dynamic_info");
    if (!previous || previous.source !== "Subtensor chain dynamic_info") {
      await recordOwnerIdentity(baseUrl, serviceKey, netuid, owner, null, "first_seen");
      await writeOwnerCache(baseUrl, serviceKey, netuid, owner);
    } else if (previous.owner_coldkey && previous.owner_coldkey !== owner) {
      await recordOwnerIdentity(baseUrl, serviceKey, netuid, owner, previous.owner_coldkey, "owner_changed");
      await writeOwnerCache(baseUrl, serviceKey, netuid, owner);
    }

    // Keep independent cursors for TAO Data API and TaoSwap. Never pass a
    // TaoSwap page token to TAO Data API (or vice versa). Fetch half a page
    // from each source so their merged page stays within requestedLimit.
    let taoCursor: string | null = null;
    let taoSwapCursor: string | null = null;
    let taoDone = false;
    let taoSwapDone = false;
    if (cursor) {
      if (cursor.startsWith("owner-merge:")) {
        try {
          const encoded = cursor.slice("owner-merge:".length).replace(/-/g, "+").replace(/_/g, "/");
          const parsed = JSON.parse(atob(encoded));
          taoCursor = typeof parsed.tao === "string" ? parsed.tao : null;
          taoSwapCursor = typeof parsed.taoswap === "string" ? parsed.taoswap : null;
          taoDone = parsed.taoDone === true;
          taoSwapDone = parsed.taoswapDone === true;
        } catch {
          return Response.json({ ok: false, netuid, status: "invalid_cursor", owner, message: "Curseur de pagination invalide. Rechargez la période." }, { status: 400, headers: cors });
        }
      } else if (cursor.startsWith("taoswap-page:")) {
        taoDone = true;
        taoSwapCursor = cursor;
      } else {
        taoSwapDone = true;
        taoCursor = cursor;
      }
    }

    const perSourceLimit = Math.max(1, Math.floor(requestedLimit / 2));
    const tradesUrl = new URL("https://api.tao.com/data/v1/bittensor/subnets/" + netuid + "/trades");
    tradesUrl.searchParams.set("wallet", owner);
    tradesUrl.searchParams.set("limit", String(perSourceLimit));
    if (taoCursor) tradesUrl.searchParams.set("cursor", taoCursor);
    if (start) tradesUrl.searchParams.set("start", start);
    if (end) tradesUrl.searchParams.set("end", end);

    const [upstreamResult, fallbackResult] = await Promise.all([
      taoDone ? Promise.resolve(null) : fetchJson(tradesUrl.toString(), { headers: { Accept: "application/hal+json, application/json" } }, 10000),
      taoSwapDone ? Promise.resolve(null) : fetchTaoswapLedger(owner, netuid, perSourceLimit, taoSwapCursor, start, end),
    ]);
    const upstream: any = upstreamResult ?? { response: { ok: true, status: 200 }, body: { _embedded: { trades: [] }, pagination: { next_cursor: null } } };
    const fallback: any = fallbackResult ?? { ok: true, status: 200, events: [], nextCursor: null, page: null, totalPages: null };
    const payload: any = upstream.body;
    const rawTrades = Array.isArray(payload?._embedded?.trades) ? payload._embedded.trades : [];
    const primaryEvents = rawTrades.map((trade: any) => {
      const action = String(trade.action ?? trade.type ?? "unknown").toLowerCase();
      const isSource = String(trade.wallet ?? "").toLowerCase() === owner.toLowerCase();
      const isDestination = String(trade.counterparty ?? "").toLowerCase() === owner.toLowerCase();
      const direction = action === "transfer"
        ? (isSource ? "outgoing" : isDestination ? "incoming" : "unknown")
        : action === "buy" ? "buy"
        : action === "sell" ? "sell"
        : action;
      return {
        event_id: trade.event_id ?? null,
        block_number: trade.block_number ?? null,
        extrinsic_index: trade.extrinsic_index ?? null,
        event_index: trade.event_index ?? null,
        timestamp: trade.timestamp ?? null,
        action,
        category: action === "buy" ? "buy" : action === "sell" ? "sell" : action === "transfer" ? "transfer" : "other",
        direction,
        owner_role: isSource ? "source" : isDestination ? "destination" : "not_resolved",
        wallet: trade.wallet ?? null,
        counterparty: trade.counterparty ?? null,
        hotkey: trade.hotkey ?? null,
        validator: trade.validator ?? null,
        alpha_amount_rao: trade.tokens?.alpha_amount_rao ?? null,
        tao_amount_rao: trade.tokens?.tao_amount_rao ?? null,
        value_tao: trade.value_tao ?? null,
        price_per_asset_tao: trade.price_per_asset_tao ?? null,
        chain_fee_rao: trade.chain_fee_rao ?? null,
        hash: trade.hash ?? null,
      };
    });

    if (!upstream.response.ok && !fallback.ok) {
      return Response.json({
        ok: false, netuid, status: "trades_source_unavailable", owner,
        upstreamStatus: upstream.response.status, taoswapStatus: fallback.status,
        upstreamErrorCode: payload?.error?.code ?? null,
        upstreamMessage: payload?.error?.message ?? null,
        events: null, eventCount: null, counts: null, ownerHistory,
        ownerSource: "Subtensor chain runtime · dynamic_info",
        message: "Owner confirmé on-chain, mais les deux historiques d’activité sont temporairement indisponibles.",
      }, { status: 503, headers: cors });
    }

    const primaryOk = taoDone || (upstream.response.ok && !!payload && !payload.error);
    const eventsByKey = new Map<string, any>();
    const eventKey = (event: any) => event.block_number != null && event.event_index != null
      ? String(event.block_number) + ":" + String(event.event_index)
      : String(event.event_id ?? event.hash ?? [
          event.timestamp ?? "", event.action ?? event.category ?? "",
          event.wallet ?? "", event.counterparty ?? "", event.alpha_amount_rao ?? "",
          event.tao_amount_rao ?? "", event.value_tao ?? "",
        ].join(":"));
    for (const event of [...(primaryOk ? primaryEvents : []), ...(fallback.ok ? fallback.events : [])]) {
      const key = eventKey(event);
      if (!eventsByKey.has(key)) eventsByKey.set(key, event);
    }
    const events = [...eventsByKey.values()].sort((a: any, b: any) =>
      (parseTime(b.timestamp) ?? 0) - (parseTime(a.timestamp) ?? 0)
    ).slice(0, requestedLimit);

    const nextTaoCursor = taoDone ? null : (primaryOk ? (payload?.pagination?.next_cursor ?? null) : null);
    const nextTaoSwapCursor = taoSwapDone ? null : (fallback.ok ? fallback.nextCursor : null);
    taoDone = taoDone || !nextTaoCursor;
    taoSwapDone = taoSwapDone || !nextTaoSwapCursor;
    const hasNext = !taoDone || !taoSwapDone;
    const nextCursor = hasNext
      ? "owner-merge:" + btoa(JSON.stringify({ tao: nextTaoCursor, taoswap: nextTaoSwapCursor, taoDone, taoswapDone: taoSwapDone })).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/g, "")
      : null;
    const activitySource = primaryOk && fallback.ok
      ? "TAO Data API + TaoSwap · flux fusionné"
      : primaryOk ? "TAO Data API · TaoSwap indisponible"
      : "TaoSwap account ledger · TAO Data API indisponible";
    const sourceMeta: any = {
      taoSwapRawCount: fallback.rawCount ?? null,
      taoSwapKinds: fallback.rawKinds ?? null,
      primary: payload?.freshness ?? null,
      taoDataApiStatus: upstream.response.status,
      taoSwapStatus: fallback.status,
      taoDataApiCount: primaryEvents.length,
      taoSwapCount: fallback.events.length,
      taoSwapPage: fallback.page ?? null,
      taoSwapTotalPages: fallback.totalPages ?? null,
    };

    const counts = { buy: 0, sell: 0, transfer_in: 0, transfer_out: 0, other: 0 };
    for (const event of events) {
      if (event.category === "buy") counts.buy++;
      else if (event.category === "sell") counts.sell++;
      else if (event.category === "transfer" && event.direction === "incoming") counts.transfer_in++;
      else if (event.category === "transfer" && event.direction === "outgoing") counts.transfer_out++;
      else counts.other++;
    }

    const responseBody = {
      ok: true, netuid, status: "measured", owner,
      ownerSource: "Subtensor chain runtime · dynamic_info",
      ownerSnapshotBlock: Number(ownerSnapshot.block_number),
      ownerSnapshotAt: ownerSnapshot.captured_at,
      ownerConfirmedAt: ownerSnapshot.captured_at,
      ownerDataQuality: ownerHistory.length ? "verified_with_history" : "verified_history_not_available",
      eventCount: events.length, events, counts, ownerHistory,
      coverageFrom: null,
      coverageThroughBlock: null,
      coverageComplete: !nextCursor,
      nextCursor,
      hasMore: Boolean(nextCursor),
      limit: payload?.pagination?.limit ?? requestedLimit,
      source: activitySource,
      sourceMeta,
      generatedAt: new Date().toISOString(),
    };
    ownerResponseCache.set(responseCacheKey, { expiresAt: Date.now() + 30_000, body: responseBody });
    if (ownerResponseCache.size > 500) {
      for (const [key, value] of ownerResponseCache) if (value.expiresAt <= Date.now()) ownerResponseCache.delete(key);
    }
    return Response.json(responseBody, { headers: { ...cors, "Cache-Control": "public, max-age=15, s-maxage=30, stale-while-revalidate=60, stale-if-error=300" } });
  } catch (error) {
    console.error("owner chain activity failed", error);
    return Response.json({ error: "Owner events temporarily unavailable", detail: String(error).slice(0, 300) }, { status: 500, headers: cors });
  }
});
