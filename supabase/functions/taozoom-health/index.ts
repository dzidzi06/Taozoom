import { createClient } from "npm:@supabase/supabase-js@2";

const healthResponseCache = new Map<string, { expiresAt: number; body: any }>();

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

function jsonResponse(body: unknown, req: Request, headers: HeadersInit = {}, status = 200) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Content-Type", "application/json; charset=utf-8");
  const json = JSON.stringify(body);
  const acceptsGzip = /(?:^|,)\s*gzip\s*(?:,|$)/i.test(req.headers.get("accept-encoding") || "");
  if (acceptsGzip) {
    responseHeaders.set("Content-Encoding", "gzip");
    responseHeaders.set("Vary", "Accept-Encoding");
    const compressed = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Response(compressed, { status, headers: responseHeaders });
  }
  return new Response(json, { status, headers: responseHeaders });
}

function freshnessLimits(indicator: string) {
  // Limits follow the actual source cadence and the underlying measurement window.
  // Burn is a daily rolling 30-day dataset; X collection is rate-limited and rotates
  // across all subnets, so a successful snapshot remains useful for up to 48 hours.
  if (indicator === "api") return { fresh: 30 * 60, aging: 2 * 60 * 60 };
  if (indicator === "owner") return { fresh: 30 * 60 * 60, aging: 48 * 60 * 60 };
  if (indicator === "burn") return { fresh: 36 * 60 * 60, aging: 72 * 60 * 60 };
  if (indicator === "delivery") return { fresh: 8 * 60 * 60, aging: 14 * 60 * 60 };
  return { fresh: 8 * 60 * 60, aging: 14 * 60 * 60 };
}

function deliveryRowsFromState(stateValue: any, onlyNetuid?: number | null) {
  const cache = stateValue?.delivery_by_netuid && typeof stateValue.delivery_by_netuid === "object"
    ? stateValue.delivery_by_netuid : {};
  const rows: any[] = [];
  for (const [key, record] of Object.entries(cache)) {
    const netuid = Number(key);
    if (!Number.isInteger(netuid) || netuid < 1 || (onlyNetuid !== undefined && onlyNetuid !== null && netuid !== onlyNetuid)) continue;
    const value: any = record && typeof record === "object" ? record : {};
    const verifiedAt = Date.parse(String(value.verified_at || ""));
    const score = Number(value.score);
    if (value.complete !== true || !Number.isFinite(verifiedAt) || !Number.isFinite(score) || score < 0 || score > 100) continue;
    rows.push({
      netuid, indicator: "delivery",
      status: ["green", "yellow", "red"].includes(String(value.status)) ? value.status : score >= 60 ? "green" : score > 0 ? "yellow" : "red",
      value: {
        detail: String(value.detail || "Vérification TAO Daily complète"),
        complete: true, score, publications: Number(value.publications) || 0,
        launches: Number(value.launches) || 0, partnerships: Number(value.partnerships) || 0,
        points: Number(value.points) || 0, window_days: Number(value.window_days) || 90,
        search_successes: Number(value.search_successes) || 0,
        search_total: Number(value.search_total) || 0,
        last_attempt_at: value.last_attempt_at || null,
        last_error: value.last_error || null
      },
      source: String(value.source || "TAO Daily · collecteur par subnet"),
      observed_at: value.last_attempt_at || value.verified_at,
      verified_at: value.verified_at
    });
  }
  return rows;
}


function addFreshness(row: any, nowMs: number) {
  const verified = row.verified_at ? Date.parse(row.verified_at) : NaN;
  const ageSeconds = Number.isFinite(verified) ? Math.max(0, Math.floor((nowMs - verified) / 1000)) : null;
  const limits = freshnessLimits(String(row.indicator || ""));
  let freshness = "unverified";
  if (ageSeconds !== null) {
    if (ageSeconds <= limits.fresh) freshness = "fresh";
    else if (ageSeconds <= limits.aging) freshness = "aging";
    else freshness = "stale";
  }
  return { ...row, freshness, age_seconds: ageSeconds };
}

const HEALTH_VALUE_FIELDS: Record<string, string[]> = {
  github: ["detail", "absence_confirmed", "subnet_age_days", "identity_registry_checks", "bittensor_identity_checked", "bittensor_has_github_link", "bittensor_has_website_link", "repository", "commits_30d", "commits_7d", "last_refresh_error"],
  api: ["detail", "absence_confirmed", "website_declared", "website_url", "subnet_age_days", "identity_registry_checks", "bittensor_identity_checked", "bittensor_has_github_link", "bittensor_has_website_link", "surfaces_total", "surfaces_ok", "surfaces_failed", "surfaces_verified", "last_refresh_error"],
  owner: ["detail", "owner_coldkey", "owner_pct", "owner_rank", "holders_count", "top5_pct", "top10_pct", "top20_pct", "percentage_basis", "threshold_defined", "thresholds", "last_refresh_error"],
  lock: ["detail", "owner_coldkey", "owner_cut_auto_lock_enabled", "owner_auto_lock_enabled", "owner_lock_decaying", "owner_locked_ratio_pct", "owner_locked_alpha", "owner_total_alpha", "conviction_pct", "as_of_block", "locks_known", "ratio_basis", "owner_decaying_locked_alpha_rao", "last_verified_at", "last_refresh_error"],
  miners: ["detail", "rewarded_miners", "miner_count", "miners", "distinct_rewarded_coldkeys", "coldkeys_with_positive_incentive", "total_neurons", "rewarded_neurons", "complete", "coldkey_coverage", "taoswap_response_success", "taoswap_data_present", "taoswap_empty_response", "taoswap_empty_attempts", "taoswap_snapshot_fetched_at", "taoswap_last_empty_fetch_at", "taoswap_absence_confirmed", "subnet_age_days", "registration_date", "last_refresh_error"],
  burn: ["detail", "coverage", "event_count_30d", "burn_events_30d", "burn_events_source", "burn_events_window_start", "burn_events_cutoff_block", "burn_events_latest_block", "burn_events_complete", "burn_events_verified_at", "burn_events_error", "economic_error", "burn_events_pages", "event_types", "event_ids", "operation_keys", "window_days", "complete_from_genesis", "pages", "zero_is_measured", "cache_ttl_hours", "cache_expires_at", "field_coverage", "missing_fields", "stale", "alpha_burn_30d", "buybacks_30d", "buyback_alpha_30d", "buyback_tao_30d", "buyback_tao_30d_rao", "owner_pool_buys_tao_30d", "owner_pool_buys_alpha_30d", "alpha_burn_24h", "alpha_burn_7d", "alpha_burn_lifetime", "alpha_burned_supply_ratio", "alpha_issuance", "alpha_recycled_24h", "alpha_recycled_7d", "alpha_recycled_30d", "emission_split", "emission_split_verified", "owner_buyback_burn_30d_tao", "owner_buyback_burn_30d_alpha", "owner_buyback_burn_lifetime_tao", "owner_buyback_burn_lifetime_alpha", "owner_buyback_burn_lifetime_count", "data_time", "last_refresh_error"],
  owner_economics: ["detail", "coverage_complete_30d", "health_has_measured_owner_amount", "owner_extra_emission_detected", "owner_extra_emission_alpha_30d", "owner_extra_emission_share_sum_30d", "last_refresh_error"],
  emission_split: ["detail", "complete_windows", "windows", "health_has_positive_emission_amount", "last_refresh_error"],
  market: ["detail", "complete", "score", "buy", "sell", "total", "buyers", "sellers", "trades", "net", "window_days", "stale", "last_refresh_error"],
  delivery: ["detail", "complete", "score", "publications", "launches", "partnerships", "points", "window_days", "search_successes", "search_total", "last_attempt_at", "last_error"],
};

// Remove large diagnostic point arrays before the response leaves Supabase.
// The UI uses the compact summary fields; the detailed source records remain
// stored in taozoom_health_current for audit and future analysis.
const DETAILED_HEALTH_VALUE_FIELDS: Record<string, string[]> = {
  burn: ["detail", "coverage", "event_count_30d", "burn_events_30d", "burn_events_source", "burn_events_window_start", "burn_events_cutoff_block", "burn_events_latest_block", "burn_events_complete", "burn_events_verified_at", "burn_events_error", "economic_error", "burn_events_pages", "event_types", "event_ids", "operation_keys", "window_days", "complete_from_genesis", "pages", "zero_is_measured", "cache_ttl_hours", "cache_expires_at", "field_coverage", "missing_fields", "stale", "alpha_burn_30d", "alpha_burn_30d_rao", "buybacks_30d", "buyback_alpha_30d", "buyback_alpha_30d_rao", "buyback_tao_30d", "buyback_tao_30d_rao", "owner_pool_buys_tao_30d", "owner_pool_buys_tao_30d_rao", "owner_pool_buys_alpha_30d", "owner_pool_buys_alpha_30d_rao", "alpha_burn_24h", "alpha_burn_7d", "alpha_burn_lifetime", "alpha_burned_supply_ratio", "alpha_issuance", "alpha_recycled_24h", "alpha_recycled_7d", "alpha_recycled_30d", "emission_split", "emission_split_verified", "owner_buyback_burn_30d_tao", "owner_buyback_burn_30d_alpha", "owner_buyback_burn_lifetime_tao", "owner_buyback_burn_lifetime_alpha", "owner_buyback_burn_lifetime_count", "data_time", "data_block", "zero_is_measured", "source_fields", "last_refresh_error"],
  owner_economics: ["detail", "coverage_complete_30d", "health_has_measured_owner_amount", "owner_extra_emission_detected", "owner_extra_emission_alpha_30d", "owner_extra_emission_share_sum_30d", "owner_protocol_cut_alpha_30d", "owner_uid_count", "owner_uids", "owner_coldkey", "latest", "points", "point_count", "window", "interpretation", "attribution", "attribution_vocabulary", "blind_spots", "field_sources", "updated_at", "last_refresh_error"],
  emission_split: ["detail", "complete_windows", "windows", "health_has_positive_emission_amount", "points", "point_count", "window", "miner_earnings", "interpretation", "field_sources", "updated_at", "last_refresh_error"],
};

async function fetchBurnGammaActivity(supabase: any, netuid: number, days: number) {
  const { data: keyRows, error: keyError } = await supabase.rpc("taozoom_get_bittensor_api_keys");
  if (keyError) throw new Error("Bittensor API keys unavailable");
  const apiKeys = Array.isArray(keyRows) ? keyRows.filter((key: any) => typeof key === "string" && key.length >= 20).slice(0, 2) : [];
  if (!apiKeys.length) throw new Error("No Bittensor API key available");
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

  async function getBittensorJson(endpoint: string) {
    let lastError: any = null;
    for (const apiKey of apiKeys) {
      try {
        const response = await fetch(endpoint, {
          headers: { accept: "application/json", Authorization: "Bearer " + apiKey, "X-API-Key": apiKey },
          signal: AbortSignal.timeout(4000),
        });
        if ([401, 403, 429].includes(response.status) || response.status >= 500) {
          lastError = new Error("Bittensor API HTTP " + response.status);
          continue;
        }
        if (!response.ok) throw new Error("Bittensor API HTTP " + response.status);
        return await response.json();
      } catch (error) {
        lastError = error;
        if ((error as any)?.name === "TimeoutError" || error instanceof TypeError) continue;
        throw error;
      }
    }
    throw lastError || new Error("Bittensor API unavailable");
  }

  async function readKind(kind: "minted" | "emission_minted") {
    const query = new URLSearchParams({ kind, limit: "100" });
    const payload = await getBittensorJson("https://api.bittensor.ai/api/v2/subnets/" + netuid + "/gamma/activity?" + query.toString());
    const batch = Array.isArray(payload?.data) ? payload.data : [];
    const rows: any[] = [];
    let reachedWindowStart = false;
    let unknownTimestamp = false;
    let unknownLife = false;
    for (const event of batch) {
      if (event?.is_current_life === false) continue;
      if (event?.is_current_life !== true) unknownLife = true;
      const timestamp = Date.parse(String(event?.block_time || ""));
      if (!Number.isFinite(timestamp)) unknownTimestamp = true;
      else if (timestamp >= cutoff) rows.push(event);
      else reachedWindowStart = true;
    }
    rows.sort((a, b) => Date.parse(String(b.block_time || "")) - Date.parse(String(a.block_time || "")));
    const hasMore = !!payload?.meta?.page?.next_cursor;
    return {
      ok: true, events: rows, count: rows.length, pages: 1,
      complete: (reachedWindowStart || !hasMore) && !unknownTimestamp && !unknownLife,
      truncated: hasMore && !reachedWindowStart,
      unknown_timestamps: unknownTimestamp,
      unknown_life: unknownLife,
    };
  }

  async function readSubnetMetrics() {
    const payload = await getBittensorJson("https://api.bittensor.ai/api/v2/subnets/" + netuid + "?include=buyback,net_emission");
    const row = payload?.data && typeof payload.data === "object" ? payload.data : null;
    if (!row) throw new Error("Subnet burn metrics missing");
    const units = (raw: any): number | null => raw === null || raw === undefined || raw === "" ? null : Number.isFinite(Number(raw)) ? Number(raw) / 1e9 : null;
    const ratio = (raw: any): number | null => raw === null || raw === undefined || raw === "" ? null : Number.isFinite(Number(raw)) ? Number(raw) : null;
    const split = row.emission_split && typeof row.emission_split === "object" ? {
      burn_ratio: ratio(row.emission_split.burn_ratio),
      recycle_ratio: ratio(row.emission_split.recycle_ratio),
      owner_ratio: ratio(row.emission_split.owner_ratio),
      validator_ratio: ratio(row.emission_split.validator_ratio),
      miner_ratio: ratio(row.emission_split.miner_ratio),
      is_default: row.emission_split.is_default === true,
      set_height: row.emission_split.set_height ?? null,
      gamma_shares: Array.isArray(row.emission_split.gamma_shares) ? row.emission_split.gamma_shares.map((share: any) => ({
        target_netuid: share?.target_netuid ?? null,
        share_ratio: ratio(share?.share_ratio),
      })) : [],
    } : null;
    const netEmissionWindows = Array.isArray(row.net_emission) ? row.net_emission.map((window: any) => {
      const complete = window?.complete === true;
      const emitted = units(window?.emitted_alpha_rao);
      const participants = units(window?.emitted_participants_alpha_rao);
      const components = window?.emitted_by_component_alpha_rao && typeof window.emitted_by_component_alpha_rao === "object"
        ? window.emitted_by_component_alpha_rao : {};
      const credited = Object.values(components).reduce((sum: number, raw: any) => sum + (units(raw) || 0), 0);
      const minerIncentive = complete ? (components.miner_incentive === undefined ? 0 : units(components.miner_incentive)) : null;
      const withheld = complete && participants !== null ? Math.max(0, participants - credited) : null;
      const minerWithheldBase = minerIncentive !== null && withheld !== null ? minerIncentive + withheld : null;
      return {
        window_days: Number(window?.window_days),
        complete,
        emitted_alpha: complete ? emitted : null,
        emitted_participants_alpha: complete ? participants : null,
        injected_alpha: complete ? units(window?.injected_alpha_rao) : null,
        burned_alpha: complete ? units(window?.burned_alpha_rao) : null,
        recycled_alpha: complete ? units(window?.recycled_alpha_rao) : null,
        miner_incentive_credited_alpha: complete ? minerIncentive : null,
        miner_withheld_alpha: withheld,
        miner_withheld_ratio: withheld !== null && minerWithheldBase !== null && minerWithheldBase > 0 ? withheld / minerWithheldBase : null,
        auto_burn_estimate_alpha: complete && emitted !== null && split !== null && split.burn_ratio !== null ? emitted * split.burn_ratio : null,
        auto_recycle_estimate_alpha: complete && emitted !== null && split !== null && split.recycle_ratio !== null ? emitted * split.recycle_ratio : null,
        floored_at_life: window?.floored_at_life === true,
      };
    }).filter((window: any) => Number.isInteger(window.window_days)) : [];
    return {
      alpha_burn_24h: units(row.alpha_burned_24h_rao),
      alpha_burn_7d: units(row.alpha_burned_7d_rao),
      alpha_burn_30d: units(row.alpha_burned_30d_rao),
      alpha_burn_lifetime: units(row.alpha_burned_rao),
      alpha_burned_supply_ratio: ratio(row.alpha_burned_supply_ratio),
      alpha_issuance: units(row.alpha_issuance_rao),
      alpha_recycled_24h: units(row.alpha_recycled_24h_rao),
      alpha_recycled_7d: units(row.alpha_recycled_7d_rao),
      alpha_recycled_30d: units(row.alpha_recycled_30d_rao),
      emission_split: split,
      emission_split_verified: !!split && split.burn_ratio !== null,
      gamma_enabled: typeof row.gamma_enabled === "boolean" ? row.gamma_enabled : null,
      is_gamma_emission_target: typeof row.is_gamma_emission_target === "boolean" ? row.is_gamma_emission_target : null,
      net_emission_windows: netEmissionWindows,
      owner_buyback_burn_30d_tao: units(row.owner_buyback_burn_30d_tao_rao),
      owner_buyback_burn_30d_alpha: units(row.owner_buyback_burn_30d_alpha_rao),
      owner_buyback_burn_lifetime_tao: units(row.owner_buyback_burn_lifetime_tao_rao),
      owner_buyback_burn_lifetime_alpha: units(row.owner_buyback_burn_lifetime_alpha_rao),
      owner_buyback_burn_lifetime_count: row.owner_buyback_burn_lifetime_count ?? null,
      buybacks_30d: units(row.owner_buyback_burn_30d_tao_rao),
      buyback_alpha_30d: units(row.owner_buyback_burn_30d_alpha_rao),
      owner_pool_buys_tao_30d: units(row.owner_pool_buys_30d_tao_rao),
      owner_pool_buys_alpha_30d: units(row.owner_pool_buys_30d_alpha_rao),
      alpha_burn_30d_rao: row.alpha_burned_30d_rao ?? null,
      data_block: payload?.meta?.at?.height ?? null,
      data_time: payload?.meta?.at?.time ?? null,
      data_version: payload?.meta?.data_version ?? null,
      source: "Bittensor.ai API v2 · /subnets/{netuid}?include=buyback,net_emission",
    };
  }

  const [metricsResult, manualResult, emissionResult] = await Promise.allSettled([
    readSubnetMetrics(),
    readKind("minted"),
    readKind("emission_minted"),
  ]);
  const subnetMetrics = metricsResult.status === "fulfilled" ? metricsResult.value : null;
  const manual = manualResult.status === "fulfilled"
    ? manualResult.value
    : { ok: false, events: [], count: 0, pages: 0, complete: false, truncated: false, error: String(manualResult.reason).slice(0, 160) };
  const emission = emissionResult.status === "fulfilled"
    ? emissionResult.value
    : { ok: false, events: [], count: 0, pages: 0, complete: false, truncated: false, error: String(emissionResult.reason).slice(0, 160) };
  const ok = !!subnetMetrics || manual.ok || emission.ok;
  return {
    ok,
    window_days: days,
    generated_at: new Date().toISOString(),
    subnet_metrics: subnetMetrics,
    subnet_error: metricsResult.status === "rejected" ? String(metricsResult.reason).slice(0, 180) : null,
    manual,
    emission,
    source: "Bittensor.ai API v2 · subnet metrics + gamma/activity",
  };
}

function compactHealthRow(row: any, detailed = false) {
  if (!row?.value || typeof row.value !== "object" || Array.isArray(row.value)) return row;
  const value = { ...row.value };
  if (row.indicator === "burn") {
    const eventCount = value.burn_events_30d ?? value.event_count_30d;
    if (eventCount !== null && eventCount !== undefined && Number.isFinite(Number(eventCount))) {
      value.burn_events_30d = Number(eventCount);
      value.event_count_30d = Number(eventCount);
    }
  }
  if (row.indicator === "owner_economics") {
    const points = Array.isArray(value.points) ? value.points : [];
    const extraAlpha = typeof value.owner_extra_emission_alpha_30d === "number"
      ? value.owner_extra_emission_alpha_30d
      : points.reduce((sum: number, point: any) => {
          const n = Number(point?.owner_uid_alpha ?? 0);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
    const extraShare = typeof value.owner_extra_emission_share_sum_30d === "number"
      ? value.owner_extra_emission_share_sum_30d
      : points.reduce((sum: number, point: any) => {
          const n = Number(point?.owner_attributed_share ?? 0);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
    const measured = typeof value.health_has_measured_owner_amount === "boolean"
      ? value.health_has_measured_owner_amount
      : points.some((point: any) =>
          ["owner_uid_alpha", "owner_attributed_share", "owner_cut_alpha", "owner_validator_dividends_alpha"]
            .some((key) => {
              const n = Number(point?.[key]);
              return Number.isFinite(n) && n > 0;
            })
        );
    value.health_has_measured_owner_amount = measured;
    value.owner_extra_emission_detected = value.owner_extra_emission_detected === true || extraAlpha > 1e-12 || extraShare > 1e-12;
    value.owner_extra_emission_alpha_30d = extraAlpha;
    value.owner_extra_emission_share_sum_30d = extraShare;
  } else if (row.indicator === "emission_split") {
    const points = Array.isArray(value.points) ? value.points : [];
    value.health_has_positive_emission_amount = typeof value.health_has_positive_emission_amount === "boolean"
      ? value.health_has_positive_emission_amount
      : points.some((point: any) =>
          ["total_tao", "uid_alpha", "gamma_alpha", "miner_alpha", "owner_alpha", "validator_alpha", "burned_alpha", "removed_alpha"]
            .some((key) => {
              const n = Number(point?.[key]);
              return Number.isFinite(n) && n > 0;
            })
        );
  }
  const fields = (detailed ? DETAILED_HEALTH_VALUE_FIELDS[row.indicator] : null) || HEALTH_VALUE_FIELDS[row.indicator];
  if (!fields) return row;
  const compact: Record<string, unknown> = {};
  for (const key of fields) if (Object.prototype.hasOwnProperty.call(value, key)) compact[key] = value[key];
  return { ...row, value: compact };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  try {
    const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") ?? "{}");
    const publicKey = publishableKeys.default;
    if (!publicKey || req.headers.get("apikey") !== publicKey) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const secretKey = secretKeys.default;
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    if (!supabaseUrl || !secretKey) throw new Error("Server configuration unavailable");
    const url = new URL(req.url);
    const netuidParam = url.searchParams.get("netuid");
    if (netuidParam !== null && !/^\d{1,3}$/.test(netuidParam)) {
      return Response.json({ error: "Invalid netuid" }, { status: 400, headers: corsHeaders });
    }
    const fastMode = url.searchParams.get("fast") === "1";
    const detailedMode = netuidParam !== null && url.searchParams.get("detail") === "1";
    const burnActivityMode = detailedMode && url.searchParams.get("burn_activity") === "1";
    const requestedBurnDays = Number(url.searchParams.get("burn_days") || "7");
    const burnDays = Number.isInteger(requestedBurnDays) ? Math.min(30, Math.max(1, requestedBurnDays)) : 7;
    const cacheKey = (netuidParam === null ? "all" : netuidParam) + (fastMode ? ":fast" : detailedMode ? ":detail" : "") + (burnActivityMode ? ":burn_activity:" + burnDays : "");
    const cached = healthResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return jsonResponse(cached.body, req, { ...corsHeaders, "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300, stale-if-error=86400" });
    }
    const supabase = createClient(supabaseUrl, secretKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const data: any[] = [];
    const pageSize = 1000;
    let offset = 0;
    for (let page = 0; page < 10; page++) {
      let query = supabase.from("taozoom_health_current")
        .select("netuid,indicator,status,value,source,observed_at,verified_at,updated_at")
        .order("netuid", { ascending: true }).order("indicator", { ascending: true })
        .range(offset, offset + pageSize - 1);
      if (netuidParam !== null) query = query.eq("netuid", Number(netuidParam));
      const { data: rows, error } = await query;
      if (error) throw error;
      const batch = rows ?? [];
      data.push(...batch);
      if (batch.length < pageSize) break;
      offset += pageSize;
    }
    if (fastMode) {
      const { data: logoState, error: logoStateError } = await supabase.from("taozoom_collector_state")
        .select("value").eq("key", "subnet_cursor").maybeSingle();
      if (logoStateError) throw logoStateError;
      data.push(...deliveryRowsFromState(logoState?.value));
      const savedLogos = Array.isArray(logoState?.value?.subnet_logos) ? logoState.value.subnet_logos : [];
      const logoByNetuid = new Map<number, any>();
      for (const row of savedLogos) {
        const netuid = Number(row?.netuid);
        if (Number.isInteger(netuid) && netuid >= 0 && netuid <= 999 &&
          typeof row.logo_url === "string" && /^https:\/\//i.test(row.logo_url)) {
          logoByNetuid.set(netuid, { netuid, logo_url: row.logo_url, name: row.name, symbol: row.symbol });
        }
      }
      // Fill gaps in the Bittensor.ai directory from the independently verified
      // Subtensor dynamic-info identity snapshot. Existing directory logos win.
      if (logoByNetuid.size < 141) {
        try {
          const { data: identityRows, error: identityError } = await supabase.from("taozoom_chain_snapshots")
            .select("netuid,payload,provider_count,captured_at")
            .eq("dataset", "dynamic_info")
            .order("captured_at", { ascending: false })
            .limit(300);
          if (identityError) throw identityError;
          for (const row of identityRows || []) {
            const netuid = Number(row.netuid);
            if (!Number.isInteger(netuid) || netuid < 0 || netuid > 999 ||
              Number(row.provider_count) < 2 || logoByNetuid.has(netuid)) continue;
            const identity = row.payload?.subnet_identity || {};
            const logoUrl = identity.logo_url;
            if (typeof logoUrl !== "string" || !/^https:\/\//i.test(logoUrl)) continue;
            logoByNetuid.set(netuid, {
              netuid, logo_url: logoUrl,
              name: identity.subnet_name || row.payload?.subnet_name || null,
              symbol: row.payload?.token_symbol || null,
            });
          }
        } catch (_) { /* Keep the last known directory logos if the chain snapshot is unavailable. */ }
      }
      const logos = [...logoByNetuid.values()];
      const now = new Date();
      const enriched = data.map(row => addFreshness(row, now.getTime()));
      const responseBody = {
        ok: true,
        mode: "fast-live",
        count: enriched.length,
        generated_at: now.toISOString(),
        logos,
        data: enriched.map(row => compactHealthRow(row)),
      };
      healthResponseCache.set(cacheKey, { expiresAt: Date.now() + 60_000, body: responseBody });
      if (healthResponseCache.size > 20) {
        for (const [key, value] of healthResponseCache) if (value.expiresAt <= Date.now()) healthResponseCache.delete(key);
      }
      return jsonResponse(responseBody, req, {
        ...corsHeaders,
        "Cache-Control": "public, max-age=15, s-maxage=60, stale-while-revalidate=300, stale-if-error=86400",
      });
    }

    if (detailedMode) {
      const { data: deliveryStateRow, error: deliveryStateError } = await supabase.from("taozoom_collector_state")
        .select("value").eq("key", "subnet_cursor").maybeSingle();
      if (deliveryStateError) throw deliveryStateError;
      data.push(...deliveryRowsFromState(deliveryStateRow?.value, Number(netuidParam)));
      const now = new Date();
      const detailedData = data.map(row => addFreshness(row, now.getTime())).map(row => compactHealthRow(row, true));
      let burnActivity: any = null;
      if (burnActivityMode) {
        try {
          burnActivity = await fetchBurnGammaActivity(supabase, Number(netuidParam), burnDays);
        } catch (burnError) {
          burnActivity = { ok: false, window_days: burnDays, error: String(burnError).slice(0, 180), manual: null, emission: null };
        }
      }
      const responseBody = {
        ok: true,
        count: detailedData.length,
        generated_at: now.toISOString(),
        data: detailedData,
        ...(burnActivityMode ? { burn_activity: burnActivity } : {}),
      };
      const cacheTtl = burnActivityMode ? 10 * 60_000 : 60_000;
      healthResponseCache.set(cacheKey, { expiresAt: Date.now() + cacheTtl, body: responseBody });
      if (healthResponseCache.size > 20) {
        for (const [key, value] of healthResponseCache) if (value.expiresAt <= Date.now()) healthResponseCache.delete(key);
      }
      return jsonResponse(responseBody, req, {
        ...corsHeaders,
        "Cache-Control": burnActivityMode
          ? "public, max-age=60, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400"
          : "public, max-age=30, s-maxage=300, stale-while-revalidate=900, stale-if-error=86400",
      });
    }
    // Read both collector states in one PostgREST request instead of two.
    const { data: collectorStateRows, error: collectorStateError } = await supabase.from("taozoom_collector_state")
      .select("key,value,updated_at").in("key", ["subnet_cursor", "market_snapshot_collector"]);
    if (collectorStateError) throw collectorStateError;
    const stateRow = (collectorStateRows || []).find((row: any) => row.key === "subnet_cursor");
    const snapshotStateRow = (collectorStateRows || []).find((row: any) => row.key === "market_snapshot_collector");
    const stateValue = stateRow?.value && typeof stateRow.value === "object" ? stateRow.value : {};
    data.push(...deliveryRowsFromState(stateValue));
    const snapshotState = snapshotStateRow?.value && typeof snapshotStateRow.value === "object" ? snapshotStateRow.value : {};
    const snapshotNow = Date.now();
    const snapshotLimits: Record<string, number> = {
      tao_price: 30 * 60,
      subnet_metrics: 5 * 60 * 60,
      subnet_pools: 5 * 60 * 60,
      subnet_emissions: 5 * 60 * 60,
      taoswap_network_metrics: 30 * 60,
      taoswap_subnets: 5 * 60 * 60,
      taoswap_network_history_30d: 26 * 60 * 60,
    };
    const { data: latestSnapshotRows, error: latestSnapshotError } = await supabase.from("taozoom_market_latest")
      .select("dataset,captured_at,snapshot_slot")
      .in("dataset", Object.keys(snapshotLimits));
    if (latestSnapshotError) throw latestSnapshotError;
    const latestSnapshots = new Map<string, any>();
    for (const row of latestSnapshotRows || []) if (!latestSnapshots.has(row.dataset)) latestSnapshots.set(row.dataset, row);
    const snapshotDatasets = Object.entries(snapshotLimits).map(([dataset, limitSeconds]) => {
      const item: any = snapshotState.datasets?.[dataset] || {};
      const storedSnapshot = latestSnapshots.get(dataset);
      const lastSuccess = item.last_success_at ? Date.parse(item.last_success_at) :
        storedSnapshot?.captured_at ? Date.parse(storedSnapshot.captured_at) : NaN;
      const ageSeconds = Number.isFinite(lastSuccess) ? Math.max(0, Math.floor((snapshotNow - lastSuccess) / 1000)) : null;
      const freshness = ageSeconds === null ? "unavailable" : ageSeconds <= limitSeconds ? "fresh" : "stale";
      return {
        dataset,
        freshness,
        age_seconds: ageSeconds,
        last_success_at: Number.isFinite(lastSuccess) ? new Date(lastSuccess).toISOString() : null,
        last_attempt_at: item.last_attempt_at || null,
        source: item.source || null,
        last_error: !!item.last_error,
      };
    });
    const snapshotOverall = snapshotDatasets.every((item) => item.freshness === "fresh") ? "fresh" :
      snapshotDatasets.some((item) => item.freshness === "unavailable") ? "unavailable" : "degraded";

    // Monitor chain snapshots independently from the market API cache.
    // The private view returns one latest row per dataset/netuid, avoiding a
    // large scan of the append-only chain history table.
    const chainFreshnessLimits: Record<string, { fresh: number; aging: number }> = {
      alpha_prices: { fresh: 40 * 60, aging: 75 * 60 },
      block_emission: { fresh: 40 * 60, aging: 75 * 60 },
      dynamic_info: { fresh: 75 * 60, aging: 120 * 60 },
      emission_weights: { fresh: 40 * 60, aging: 75 * 60 },
      root_baskets: { fresh: 40 * 60, aging: 75 * 60 },
      root_basket_flows: { fresh: 40 * 60, aging: 75 * 60 },
      root_basket_history: { fresh: 270 * 60, aging: 360 * 60 },
      rpc_health: { fresh: 40 * 60, aging: 75 * 60 },
      tao_usd_price: { fresh: 40 * 60, aging: 75 * 60 },
      chain_events: { fresh: 15 * 60, aging: 30 * 60 },
      chain_activity: { fresh: 15 * 60, aging: 30 * 60 },
    };
    const { data: latestChainRows, error: latestChainError } = await supabase
      .from("taozoom_backup_chain_latest")
      .select("dataset,netuid,captured_at,provider_count")
      .order("captured_at", { ascending: false });
    if (latestChainError) throw latestChainError;
    const chainByDataset = new Map<string, { lastCaptured: number; rows: number; netuids: Set<number>; providers: number }>();
    for (const row of latestChainRows || []) {
      const dataset = String(row.dataset || "");
      if (!chainFreshnessLimits[dataset]) continue;
      const captured = Date.parse(row.captured_at);
      if (!Number.isFinite(captured)) continue;
      const current = chainByDataset.get(dataset) || { lastCaptured: 0, rows: 0, netuids: new Set<number>(), providers: 0 };
      current.lastCaptured = Math.max(current.lastCaptured, captured);
      current.rows++;
      current.netuids.add(Number(row.netuid));
      current.providers = Math.max(current.providers, Number(row.provider_count) || 0);
      chainByDataset.set(dataset, current);
    }
    const chainDatasets = Object.entries(chainFreshnessLimits).map(([dataset, limits]) => {
      const current = chainByDataset.get(dataset);
      const ageSeconds = current ? Math.max(0, Math.floor((snapshotNow - current.lastCaptured) / 1000)) : null;
      const freshness = ageSeconds === null ? "unavailable" :
        ageSeconds <= limits.fresh ? "fresh" : ageSeconds <= limits.aging ? "aging" : "stale";
      return {
        dataset,
        freshness,
        age_seconds: ageSeconds,
        last_captured_at: current ? new Date(current.lastCaptured).toISOString() : null,
        rows: current?.rows || 0,
        netuids: current?.netuids.size || 0,
        provider_count: current?.providers || 0,
      };
    });
    const chainOverall = chainDatasets.every((item) => item.freshness === "fresh") ? "fresh" :
      chainDatasets.some((item) => item.freshness === "unavailable") ? "unavailable" :
      chainDatasets.some((item) => item.freshness === "stale") ? "degraded" : "aging";

    const { data: subnetDetailRows, error: subnetDetailError } = await supabase
      .from("taozoom_subnet_details")
      .select("netuid,captured_at,last_success_at,last_attempt_at,last_error")
      .order("netuid", { ascending: true });
    if (subnetDetailError) throw subnetDetailError;
    const expectedSubnetIds = [...new Set(data
      .filter((row: any) => row.indicator === "lock")
      .map((row: any) => Number(row.netuid))
      .filter((id: number) => Number.isInteger(id) && id >= 0))];
    const detailByNetuid = new Map((subnetDetailRows || []).map((row: any) => [Number(row.netuid), row]));
    let detailFresh = 0, detailAging = 0, detailStale = 0, detailMissing = 0, detailErrorCount = 0;
    let oldestDetailAge: number | null = null;
    let oldestDetailSuccess: number | null = null;
    for (const netuid of expectedSubnetIds) {
      const row: any = detailByNetuid.get(netuid);
      if (row?.last_error) detailErrorCount++;
      const successAt = row ? Date.parse(row.last_success_at || row.captured_at || "") : NaN;
      if (!Number.isFinite(successAt)) {
        detailMissing++;
        continue;
      }
      const age = Math.max(0, Math.floor((snapshotNow - successAt) / 1000));
      oldestDetailAge = oldestDetailAge === null ? age : Math.max(oldestDetailAge, age);
      oldestDetailSuccess = oldestDetailSuccess === null ? successAt : Math.min(oldestDetailSuccess, successAt);
      if (age <= 90 * 60) detailFresh++;
      else if (age <= 180 * 60) detailAging++;
      else detailStale++;
    }
    const subnetDetailStatus = expectedSubnetIds.length === 0 || detailMissing >= expectedSubnetIds.length ? "unavailable" :
      detailMissing > 0 || detailStale > 0 ? "degraded" : detailAging > 0 ? "aging" :
      detailFresh === expectedSubnetIds.length ? "fresh" : "unavailable";
    const subnetDetails = {
      dataset: "taoswap_subnet_details",
      status: subnetDetailStatus,
      freshness: subnetDetailStatus,
      age_seconds: oldestDetailAge,
      last_success_at: oldestDetailSuccess === null ? null : new Date(oldestDetailSuccess).toISOString(),
      rows: detailByNetuid.size,
      expected_rows: expectedSubnetIds.length,
      fresh_rows: detailFresh,
      aging_rows: detailAging,
      stale_rows: detailStale,
      missing_rows: detailMissing,
      last_error_count: detailErrorCount,
    };
    const pipelineStatuses = [snapshotOverall, chainOverall, subnetDetailStatus];
    const pipelineOverall = pipelineStatuses.every((status) => status === "fresh") ? "fresh" :
      pipelineStatuses.some((status) => status === "unavailable") ? "unavailable" :
      pipelineStatuses.some((status) => status === "degraded") ? "degraded" : "aging";
    let savedLogos = Array.isArray(stateValue.subnet_logos) ? stateValue.subnet_logos : [];
    const logoSnapshotAge = stateValue.subnet_logos_refreshed_at ? Date.now() - Date.parse(stateValue.subnet_logos_refreshed_at) : Infinity;
    if (!savedLogos.length || !Number.isFinite(logoSnapshotAge) || logoSnapshotAge > 30 * 60 * 1000) {
      try {
        const { data: apiKey, error: keyError } = await supabase.rpc("taozoom_get_bittensor_api_key");
        if (keyError) throw keyError;
        if (typeof apiKey !== "string" || apiKey.length < 20) throw new Error("Bittensor.ai key unavailable");
        const response = await fetch("https://api.bittensor.ai/api/v2/subnets/names", {
          headers: { accept: "application/json", Authorization: "Bearer " + apiKey },
          signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error("Bittensor.ai HTTP " + response.status);
        const payload = await response.json();
        const rows = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.results) ? payload.results : Array.isArray(payload?.items) ? payload.items : [];
        const freshLogos = rows.map((row: any) => ({
          netuid: Number(row.netuid), name: row.name == null ? null : String(row.name),
          symbol: row.symbol == null ? null : String(row.symbol),
          logo_url: typeof row.logo_url === "string" && /^https:\/\//i.test(row.logo_url) ? row.logo_url : null
        })).filter((row: any) => Number.isInteger(row.netuid) && row.netuid >= 0 && row.netuid <= 999);
        if (freshLogos.length) {
          const nextState = { ...stateValue, subnet_logos: freshLogos, subnet_logos_refreshed_at: new Date().toISOString() };
          const { error: saveError } = await supabase.from("taozoom_collector_state").update({ value: nextState }).eq("key", "subnet_cursor");
          if (saveError) throw saveError;
          savedLogos = freshLogos;
        }
      } catch (_) { /* Keep the last known logo snapshot; health metrics remain available. */ }
    }
    const logos = savedLogos.filter((row: any) => Number.isInteger(Number(row?.netuid)) && Number(row.netuid) >= 0 &&
      Number(row.netuid) <= 999 && typeof row.logo_url === "string" && /^https:\/\//i.test(row.logo_url))
      .map((row: any) => ({ netuid: Number(row.netuid), logo_url: row.logo_url, name: row.name, symbol: row.symbol }));

    const now = new Date();
    const enriched = data.map(row => addFreshness(row, now.getTime()));
    const freshnessSummary = enriched.reduce((acc: any, row: any) => {
      acc[row.freshness] = (acc[row.freshness] || 0) + 1;
      return acc;
    }, {});
    const responseBody = {
      ok: true, count: enriched.length, generated_at: now.toISOString(), logos,
      freshness_policy: {
        basis: "verified_at; unknown/null verification is unverified",
        api: { fresh_max_minutes: 30, aging_max_hours: 2, stale_after_hours: 2 },
        subnet_metrics: { fresh_max_hours: 8, aging_max_hours: 14, stale_after_hours: 14 },
        owner_concentration: { refresh_target_hours: 24, fresh_max_hours: 30, aging_max_hours: 48, stale_after_hours: 48 }
      },
      freshness_summary: freshnessSummary,
      market_snapshots: {
        status: snapshotOverall,
        last_run_at: snapshotState.last_run_at || null,
        last_status: snapshotState.last_status || "unknown",
        datasets: snapshotDatasets,
      },
      chain_snapshots: {
        status: chainOverall,
        datasets: chainDatasets,
      },
      subnet_details: subnetDetails,
      data_pipeline: { status: pipelineOverall },
      data: enriched.map(row => compactHealthRow(row, detailedMode)),
    };
    healthResponseCache.set(cacheKey, { expiresAt: Date.now() + 60_000, body: responseBody });
    if (healthResponseCache.size > 20) {
      for (const [key, value] of healthResponseCache) if (value.expiresAt <= Date.now()) healthResponseCache.delete(key);
    }
    return jsonResponse(responseBody, req, {
      ...corsHeaders,
      "Cache-Control": "public, max-age=30, s-maxage=60, stale-while-revalidate=300, stale-if-error=86400",
    });
  } catch (_error) {
    return Response.json({ error: "Health data temporarily unavailable" }, { status: 503, headers: { ...corsHeaders, "Cache-Control": "public, s-maxage=5, stale-if-error=86400" } });
  }
});