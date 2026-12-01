const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

// Bounded outbound requests: a timeout or transient 5xx gets one retry.
async function fetchWithRetry(url: string, init: RequestInit = {}, timeoutMs = 5000, retries = 1): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      if ((response.status >= 500 || response.status === 429) && attempt < retries) { await response.body?.cancel(); await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1))); continue; }
      return response;
    } catch (error) { lastError = error; if (attempt < retries) { await new Promise((resolve) => setTimeout(resolve, 250 * (attempt + 1))); continue; } }
    finally { clearTimeout(timer); }
  }
  throw lastError ?? new Error('Upstream request failed');
}
function supabaseHeaders(serviceKey: string) { return { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' }; }
async function readOwnerCache(baseUrl: string, serviceKey: string, netuid: number) {
  const url = baseUrl + '/rest/v1/taozoom_owner_capture_cache?netuid=eq.' + netuid + '&select=owner_coldkey,confirmed_at,source&limit=1';
  const response = await fetchWithRetry(url, { headers: supabaseHeaders(serviceKey) }, 3500, 0); if (!response.ok) return null;
  const rows = await response.json(); return Array.isArray(rows) && rows.length ? rows[0] : null;
}
async function writeOwnerCache(baseUrl: string, serviceKey: string, netuid: number, owner: string) {
  const url = baseUrl + '/rest/v1/taozoom_owner_capture_cache?on_conflict=netuid';
  const response = await fetchWithRetry(url, { method: 'POST', headers: { ...supabaseHeaders(serviceKey), Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ netuid, owner_coldkey: owner, confirmed_at: new Date().toISOString(), updated_at: new Date().toISOString(), source: 'metagraph.sh owner-capture · SubtensorModule.SubnetOwner' }) }, 3500, 0);
  if (!response.ok) console.error('owner_cache_write_failed', response.status);
}
async function clearOwnerCache(baseUrl: string, serviceKey: string, netuid: number) {
  const url = baseUrl + '/rest/v1/taozoom_owner_capture_cache?netuid=eq.' + netuid;
  const response = await fetchWithRetry(url, { method: 'DELETE', headers: supabaseHeaders(serviceKey) }, 3500, 0); if (!response.ok) console.error('owner_cache_clear_failed', response.status);
}

async function readOwnerHistory(baseUrl: string, serviceKey: string, netuid: number) {
  const params = new URLSearchParams({
    select: 'owner_coldkey,previous_owner_coldkey,event_type,source,observed_at',
    netuid: 'eq.' + netuid,
    order: 'observed_at.desc',
    limit: '20'
  });
  const response = await fetchWithRetry(baseUrl + '/rest/v1/taozoom_owner_identity_history?' + params.toString(), { headers: supabaseHeaders(serviceKey) }, 3500, 0);
  if (!response.ok) throw new Error('owner_history_read_failed_' + response.status);
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}
async function recordOwnerIdentity(baseUrl: string, serviceKey: string, netuid: number, owner: string, previousOwner: string | null, eventType: 'first_seen' | 'owner_changed') {
  const url = baseUrl + '/rest/v1/taozoom_owner_identity_history';
  const response = await fetchWithRetry(url, {
    method: 'POST',
    headers: { ...supabaseHeaders(serviceKey), Prefer: 'return=minimal' },
    body: JSON.stringify({
      netuid,
      owner_coldkey: owner,
      previous_owner_coldkey: previousOwner,
      event_type: eventType,
      source: 'metagraph.sh owner-capture · SubtensorModule.SubnetOwner',
      observed_at: new Date().toISOString()
    })
  }, 3500, 0);
  if (!response.ok) console.error('owner_identity_history_write_failed', response.status);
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

    const url = new URL(req.url);
    const raw = url.searchParams.get("netuid");
    if (raw === null || !/^\d{1,3}$/.test(raw) || Number(raw) < 1 || Number(raw) > 128) {
      return Response.json({ error: "netuid must be between 1 and 128" }, { status: 400, headers: cors });
    }
    const netuid = Number(raw);
    const requestedLimit = Number(url.searchParams.get("limit") ?? "100");
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 100) {
      return Response.json({ error: "limit must be between 1 and 100" }, { status: 400, headers: cors });
    }

    // Resolve the current protocol owner from SubtensorModule.SubnetOwner.
    const ownerUrl = "https://api.metagraph.sh/api/v1/subnets/" + netuid + "/owner-capture";
    const ownerResponse = await fetchWithRetry(ownerUrl, { headers: { Accept: "application/json" } }, 5000, 1);
    const ownerText = await ownerResponse.text();
    let ownerPayload: any = null;
    try { ownerPayload = JSON.parse(ownerText); } catch { ownerPayload = null; }
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const cacheEnabled = Boolean(supabaseUrl && serviceKey);
    if (!ownerResponse.ok || !ownerPayload || ownerPayload.ok === false ||
        ownerPayload.meta?.source === "data-worker-unavailable") {
      let cachedOwner: any = null;
      if (cacheEnabled) { try { cachedOwner = await readOwnerCache(supabaseUrl!, serviceKey!, netuid); } catch (error) { console.error("owner_cache_read_failed", String(error)); } }
      return Response.json({
        ok: false, netuid, status: "owner_source_unavailable",
        owner: null, events: null, eventCount: null, counts: null,
        cachedOwner: cachedOwner ? { coldkey: cachedOwner.owner_coldkey, confirmedAt: cachedOwner.confirmed_at, isCurrent: false } : null,
        ownerSourceStatus: ownerResponse.status,
        message: cachedOwner
          ? "Source owner indisponible. Dernière identité confirmée affichée à titre historique uniquement ; elle n'est pas considérée comme l'owner actuel et aucun flux n'est calculé."
          : "Identité owner protocolaire indisponible : aucune activité n'est déduite."
      }, { status: 503, headers: cors });
    }

    const ownerData = ownerPayload.data ?? ownerPayload;
    const owner = ownerData.owner_coldkey ?? null;
    if (cacheEnabled && owner) {
      try {
        const previous = await readOwnerCache(supabaseUrl!, serviceKey!, netuid);
        if (!previous) {
          await recordOwnerIdentity(supabaseUrl!, serviceKey!, netuid, owner, null, 'first_seen');
        } else if (previous.owner_coldkey && previous.owner_coldkey !== owner) {
          await recordOwnerIdentity(supabaseUrl!, serviceKey!, netuid, owner, previous.owner_coldkey, 'owner_changed');
        }
        await writeOwnerCache(supabaseUrl!, serviceKey!, netuid, owner);
      } catch (error) { console.error("owner_identity_tracking_failed", String(error)); }
    }
    if (!owner) {
      if (cacheEnabled) { try { await clearOwnerCache(supabaseUrl!, serviceKey!, netuid); } catch (error) { console.error("owner_cache_clear_failed", String(error)); } }
      return Response.json({
        ok: true, netuid, status: "owner_not_captured",
        owner: null, events: [], eventCount: null, counts: null,
        ownerSource: "Metagraphed owner-capture · SubtensorModule.SubnetOwner",
        message: "Aucune identité owner capturée pour ce subnet. Ce résultat ne signifie pas zéro activité."
      }, { headers: { ...cors, "Cache-Control": "public, max-age=30, s-maxage=60" } });
    }

    let ownerHistory: any[] = [];
    if (cacheEnabled) {
      try { ownerHistory = await readOwnerHistory(supabaseUrl!, serviceKey!, netuid); }
      catch (error) { console.error("owner_history_read_failed", String(error)); }
    }
    const ownerConfirmedAt = ownerData.confirmed_at ?? ownerData.observed_at ?? ownerHistory[0]?.observed_at ?? null;
    const ownerDataQuality = ownerHistory.length ? "verified_with_history" : "verified_history_not_available";

    // Canonical subnet stake activity, including buys, sells and direct transfers.
    // The API is public; wallet filtering includes the owner as source or transfer counterparty.
    const tradesUrl = new URL("https://api.tao.com/data/v1/bittensor/subnets/" + netuid + "/trades");
    tradesUrl.searchParams.set("wallet", owner);
    tradesUrl.searchParams.set("limit", String(requestedLimit));
    const cursor = url.searchParams.get("cursor");
    if (cursor) tradesUrl.searchParams.set("cursor", cursor);
    const start = url.searchParams.get("start");
    const end = url.searchParams.get("end");
    if (start) tradesUrl.searchParams.set("start", start);
    if (end) tradesUrl.searchParams.set("end", end);

    const upstream = await fetchWithRetry(tradesUrl.toString(), { headers: { Accept: "application/hal+json, application/json" } }, 7000, 1);
    const upstreamText = await upstream.text();
    let payload: any = null;
    try { payload = JSON.parse(upstreamText); } catch { payload = null; }
    if (!upstream.ok || !payload || payload.error) {
      return Response.json({
        ok: false, netuid, status: "trades_source_unavailable", owner,
        upstreamStatus: upstream.status,
        upstreamErrorCode: payload?.error?.code ?? null,
        upstreamMessage: payload?.error?.message ?? null,
        events: null, eventCount: null, counts: null, ownerHistory, ownerConfirmedAt, ownerDataQuality,
        ownerSource: "Metagraphed owner-capture · SubtensorModule.SubnetOwner",
        source: "TAO Data API",
        message: "Owner confirmé, mais le flux canonique d'opérations est indisponible."
      }, { status: upstream.status === 400 ? 400 : 503, headers: cors });
    }

    const rawTrades = Array.isArray(payload._embedded?.trades) ? payload._embedded.trades : [];
    const events = rawTrades.map((trade: any) => {
      const action = String(trade.action ?? trade.type ?? "unknown").toLowerCase();
      const isSource = trade.wallet === owner;
      const isDestination = trade.counterparty === owner;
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
        hash: trade.hash ?? null
      };
    });

    const counts = { buy: 0, sell: 0, transfer_in: 0, transfer_out: 0, other: 0 };
    for (const event of events) {
      if (event.category === "buy") counts.buy++;
      else if (event.category === "sell") counts.sell++;
      else if (event.category === "transfer" && event.direction === "incoming") counts.transfer_in++;
      else if (event.category === "transfer" && event.direction === "outgoing") counts.transfer_out++;
      else counts.other++;
    }

    return Response.json({
      ok: true, netuid, status: "measured", owner,
      ownerSource: "Metagraphed owner-capture · SubtensorModule.SubnetOwner",
      eventCount: events.length, events, counts, ownerHistory, ownerConfirmedAt, ownerDataQuality,
      nextCursor: payload.pagination?.next_cursor ?? null,
      hasMore: Boolean(payload.pagination?.next_cursor),
      limit: payload.pagination?.limit ?? requestedLimit,
      source: "TAO Data API · canonical subnet stake activity",
      sourceMeta: payload.freshness ?? null,
      generatedAt: new Date().toISOString()
    }, { headers: { ...cors, "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=120" } });
  } catch (_error) {
    return Response.json({ error: "Owner events temporarily unavailable" }, { status: 500, headers: cors });
  }
});