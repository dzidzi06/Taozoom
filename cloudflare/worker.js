import { Client } from "pg";

const json = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      ...extraHeaders,
    },
  });

const PREVIEW_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
].join("; ");

async function servePreviewAsset(request, env) {
  const response = await env.ASSETS.fetch(request);
  const headers = new Headers(response.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "no-referrer");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
  if ((headers.get("content-type") || "").toLowerCase().includes("text/html")) {
    // Existing frontend modules still contain production Supabase URLs.
    // Block browser-side connections to every external API/database until
    // routes have been ported and deliberately allowlisted.
    headers.set("content-security-policy", PREVIEW_CSP);
    headers.set("cache-control", "no-store");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}


const HEALTH_VALUE_FIELDS = {
  github: ["detail", "repository", "commits_30d", "commits_7d", "last_refresh_error"],
  x: ["detail", "absence_confirmed", "handle", "username", "account", "account_handle", "x_handle", "x_handles", "account_url", "account_verified", "account_source_url", "posts_30d", "last_post_at", "last_refresh_error"],
  api: ["detail", "surfaces_total", "surfaces_ok", "surfaces_failed", "surfaces_verified", "last_refresh_error"],
  owner: ["detail", "owner_coldkey", "owner_pct", "owner_rank", "holders_count", "top5_pct", "top10_pct", "top20_pct", "percentage_basis", "threshold_defined", "thresholds", "last_refresh_error"],
  lock: ["detail", "owner_coldkey", "owner_cut_auto_lock_enabled", "owner_auto_lock_enabled", "owner_lock_decaying", "owner_locked_ratio_pct", "owner_locked_alpha", "owner_total_alpha", "last_verified_at", "last_refresh_error"],
  miners: ["detail", "rewarded_miners", "miner_count", "coldkeys_with_positive_incentive", "total_neurons", "rewarded_neurons", "complete", "coldkey_coverage", "last_refresh_error"],
  burn: ["detail", "coverage", "field_coverage", "missing_fields", "stale", "alpha_burn_30d", "buybacks_30d", "buyback_alpha_30d", "buyback_tao_30d", "buyback_tao_30d_rao", "owner_pool_buys_tao_30d", "owner_pool_buys_alpha_30d", "data_time", "last_refresh_error"],
  owner_economics: ["detail", "coverage_complete_30d", "health_has_measured_owner_amount", "owner_extra_emission_detected", "owner_extra_emission_alpha_30d", "owner_extra_emission_share_sum_30d", "last_refresh_error"],
  emission_split: ["detail", "complete_windows", "windows", "health_has_positive_emission_amount", "last_refresh_error"]
};

export function compactHealthRow(row) {
  if (!row || !row.value || typeof row.value !== "object") return row;
  const value = { ...row.value };
  if (row.indicator === "owner_economics") {
    const points = Array.isArray(value.points) ? value.points : [];
    const extraAlpha = typeof value.owner_extra_emission_alpha_30d === "number"
      ? value.owner_extra_emission_alpha_30d
      : points.reduce((sum, point) => {
          const n = Number(point?.owner_uid_alpha ?? 0);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
    const extraShare = typeof value.owner_extra_emission_share_sum_30d === "number"
      ? value.owner_extra_emission_share_sum_30d
      : points.reduce((sum, point) => {
          const n = Number(point?.owner_attributed_share ?? 0);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
    const measured = typeof value.health_has_measured_owner_amount === "boolean"
      ? value.health_has_measured_owner_amount
      : points.some(point => ["owner_uid_alpha", "owner_attributed_share", "owner_cut_alpha", "owner_validator_dividends_alpha"]
          .some(key => {
            const n = Number(point?.[key]);
            return Number.isFinite(n) && n > 0;
          }));
    value.health_has_measured_owner_amount = measured;
    value.owner_extra_emission_detected = extraAlpha > 1e-12 || extraShare > 1e-12;
    value.owner_extra_emission_alpha_30d = extraAlpha;
    value.owner_extra_emission_share_sum_30d = extraShare;
  } else if (row.indicator === "emission_split") {
    const points = Array.isArray(value.points) ? value.points : [];
    value.health_has_positive_emission_amount = typeof value.health_has_positive_emission_amount === "boolean"
      ? value.health_has_positive_emission_amount
      : points.some(point => ["total_tao", "uid_alpha", "gamma_alpha", "miner_alpha", "owner_alpha", "validator_alpha", "burned_alpha", "removed_alpha"]
          .some(key => {
            const n = Number(point?.[key]);
            return Number.isFinite(n) && n > 0;
          }));
  }
  const fields = HEALTH_VALUE_FIELDS[row.indicator];
  if (!fields) return row;
  const compact = {};
  for (const key of fields) {
    if (Object.prototype.hasOwnProperty.call(value, key)) compact[key] = value[key];
  }
  return { ...row, value: compact };
}

export const CHAIN_SNAPSHOT_SQL = `
WITH
      prices AS (
        SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM (
          SELECT payload, captured_at, block_number, block_hash, provider_count
          FROM public.taozoom_chain_snapshots
          WHERE dataset = 'alpha_prices' AND netuid = -1
          ORDER BY block_number DESC LIMIT 1
        ) t
      ),
      dynamic AS (
        SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY netuid ASC), '[]'::jsonb) AS rows FROM (
          SELECT netuid, payload, captured_at, block_number, block_hash, provider_count
          FROM public.taozoom_chain_snapshots
          WHERE dataset = 'dynamic_info'
          ORDER BY netuid ASC LIMIT 200
        ) t
      ),
      weights AS (
        SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY captured_at DESC), '[]'::jsonb) AS rows FROM (
          SELECT netuid, payload, captured_at, block_number, block_hash, provider_count
          FROM public.taozoom_chain_snapshots
          WHERE dataset = 'emission_weights'
          ORDER BY captured_at DESC LIMIT 200
        ) t
      ),
      block_emission AS (
        SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM (
          SELECT payload, captured_at, block_number, block_hash, provider_count
          FROM public.taozoom_chain_snapshots
          WHERE dataset = 'block_emission' AND netuid = -1
          ORDER BY block_number DESC LIMIT 1
        ) t
      ),
      tao_usd AS (
        SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM (
          SELECT payload, captured_at, block_number, block_hash, provider_count
          FROM public.taozoom_chain_snapshots
          WHERE dataset = 'tao_usd_price' AND netuid = -1
          ORDER BY block_number DESC LIMIT 1
        ) t
      )
      SELECT prices.rows AS prices, dynamic.rows AS dynamic, weights.rows AS weights,
        block_emission.rows AS "blockEmission", tao_usd.rows AS "taoUsd"
      FROM prices, dynamic, weights, block_emission, tao_usd
`;

export const ECONOMICS_SQL = `
  WITH
  dynamic_info AS (
    SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM (
      SELECT payload, captured_at, block_number, provider_count
      FROM public.taozoom_chain_snapshots
      WHERE dataset = 'dynamic_info' AND netuid = $1 AND provider_count >= 2
      ORDER BY block_number DESC LIMIT 1
    ) t
  ),
  emission_weights AS (
    SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM (
      SELECT payload, captured_at, block_number, provider_count
      FROM public.taozoom_chain_snapshots
      WHERE dataset = 'emission_weights' AND netuid = $1 AND provider_count >= 2
      ORDER BY block_number DESC LIMIT 1
    ) t
  ),
  block_emission AS (
    SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM (
      SELECT payload, captured_at, block_number, provider_count
      FROM public.taozoom_chain_snapshots
      WHERE dataset = 'block_emission' AND netuid = -1 AND provider_count >= 2
      ORDER BY block_number DESC LIMIT 1
    ) t
  ),
  tao_usd AS (
    SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM (
      SELECT payload, captured_at, block_number, provider_count
      FROM public.taozoom_chain_snapshots
      WHERE dataset = 'tao_usd_price' AND netuid = -1 AND provider_count >= 2
      ORDER BY block_number DESC LIMIT 1
    ) t
  ),
  health AS (
    SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY indicator), '[]'::jsonb) AS rows
    FROM public.taozoom_health_current t
    WHERE netuid = $1 AND indicator IN ('burn', 'owner_economics', 'emission_split')
  )
  SELECT dynamic_info.rows AS dynamic, emission_weights.rows AS weights,
    block_emission.rows AS block_emission, tao_usd.rows AS tao_usd, health.rows AS health
  FROM dynamic_info, emission_weights, block_emission, tao_usd, health
`;

function economicsMetric(value) {
  const n = value === null || value === undefined || value === "" ? null : Number(value);
  return Number.isFinite(n)
    ? { value: n, display: n.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) }
    : null;
}

function economicsHealthRow(rows, indicator) {
  return rows.find(row => row && row.indicator === indicator) || null;
}

async function economicsApi(request, env) {
  const url = new URL(request.url);
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, { allow: "GET" });
  const rawNetuid = url.searchParams.get("netuid") || "";
  if (!/^\d{1,3}$/.test(rawNetuid) || Number(rawNetuid) < 1) {
    return json({ error: "netuid invalide" }, 400);
  }
  const netuid = Number(rawNetuid);
  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) return json({ error: "database_not_configured" }, 503);

  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
    statement_timeout: 10000,
  });
  try {
    await client.connect();
    const result = await client.query(ECONOMICS_SQL, [netuid]);
    const bundle = result.rows[0] || {};
    const dynamicRow = Array.isArray(bundle.dynamic) ? bundle.dynamic[0] || null : null;
    const weightsRow = Array.isArray(bundle.weights) ? bundle.weights[0] || null : null;
    const blockRow = Array.isArray(bundle.block_emission) ? bundle.block_emission[0] || null : null;
    const usdRow = Array.isArray(bundle.tao_usd) ? bundle.tao_usd[0] || null : null;
    const healthRows = Array.isArray(bundle.health) ? bundle.health : [];
    if (!dynamicRow) return json({ error: "Snapshot blockchain du subnet indisponible" }, 503);

    const dynamic = dynamicRow.payload || {};
    const weights = weightsRow?.payload || {};
    const shares = weights.shares_percent || {};
    const share = value => value === null || value === undefined || value === ""
      ? null
      : Number.isFinite(Number(value)) ? Number(value) / 100 : null;
    const points = weightsRow ? [{
      owner_share: share(shares.owner),
      validator_share: share(shares.validator),
      miner_share: share(shares.miner),
      unallocated_share: share(weights.unallocated_percent),
      block_number: weightsRow.block_number,
      provider_count: weightsRow.provider_count,
    }] : [];

    const burnRow = economicsHealthRow(healthRows, "burn");
    const burn = burnRow?.value || null;
    const ownerRow = economicsHealthRow(healthRows, "owner_economics");
    const ownerEconomics = ownerRow?.value ? {
      ...ownerRow.value,
      updated_at: ownerRow.updated_at || ownerRow.verified_at || ownerRow.observed_at || null,
    } : null;
    const splitRow = economicsHealthRow(healthRows, "emission_split");
    const emissionSplit = splitRow?.value ? {
      ...splitRow.value,
      updated_at: splitRow.updated_at || splitRow.verified_at || splitRow.observed_at || null,
    } : {
      points,
      point_count: points.length,
      updated_at: weightsRow?.captured_at || null,
      detail: weightsRow
        ? "Répartition lue directement dans le runtime Subtensor au bloc " + weightsRow.block_number + ", confirmée par " + weightsRow.provider_count + " nœuds."
        : "Répartition on-chain en attente du prochain snapshot d'émissions.",
    };

    return json({
      netuid,
      updated: dynamicRow.captured_at,
      updatedBlock: dynamicRow.block_number,
      providerCount: dynamicRow.provider_count,
      name: dynamic.subnet_identity?.subnet_name || dynamic.subnet_name || "Subnet " + netuid,
      symbol: dynamic.token_symbol || "α",
      ownerHotkey: dynamic.owner_hotkey || null,
      ownerColdkey: dynamic.owner_coldkey || null,
      pool: {
        tao_in_rao: dynamic.tao_in_rao || null,
        alpha_in_rao: dynamic.alpha_in_rao || null,
        subnet_volume_rao: dynamic.subnet_volume_rao || null,
      },
      alphaBurn30d: economicsMetric(burn?.alpha_burn_30d),
      buybacks30d: economicsMetric(burn?.buybacks_30d),
      emissions30d: null,
      buybacksUsd30d: null,
      coveragePct: null,
      ownerBuybackSharePct: null,
      ownerBuyCount: null,
      revenues: [],
      burn,
      ownerEconomics,
      emissionSplit,
      networkEmissionPerBlockTao: blockRow?.payload?.emission_tao_per_block ?? null,
      taoUsd: usdRow?.payload?.accepted_price_usd ?? null,
      taoUsdFresh: usdRow?.payload?.fresh ?? false,
      sourceMode: "subtensor-chain-snapshots+verified-health",
      unavailableFields: ["emissions_30d", "buyback_owner_share", "buyback_operation_count", "commercial_revenue", "gamma_service_credits"],
    }, 200, {
      "cache-control": "public, s-maxage=600, stale-while-revalidate=1800, stale-if-error=604800",
    });
  } catch {
    return json({ error: "Snapshot économique on-chain temporairement indisponible" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

export const SUBNET_DETAIL_SQL = `
  SELECT payload, captured_at, last_attempt_at, last_success_at, last_error, source
  FROM public.taozoom_subnet_details
  WHERE netuid = $1
  ORDER BY captured_at DESC
  LIMIT 1
`;

async function subnetDetailApi(request, env) {
  const url = new URL(request.url);
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, { allow: "GET" });
  const rawNetuid = url.searchParams.get("netuid") || "";
  if (!/^\d{1,3}$/.test(rawNetuid) || Number(rawNetuid) > 999) {
    return json({ error: "Invalid netuid" }, 400);
  }
  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) return json({ error: "database_not_configured" }, 503);

  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 7000,
    statement_timeout: 7000,
  });
  try {
    await client.connect();
    const result = await client.query(SUBNET_DETAIL_SQL, [Number(rawNetuid)]);
    const row = result.rows[0] || null;
    if (!row || !row.payload || typeof row.payload !== "object" || Array.isArray(row.payload)) {
      return json(null, 200, {
        "cache-control": "public, s-maxage=60, stale-while-revalidate=120, stale-if-error=86400",
      });
    }
    return json(row, 200, {
      "cache-control": "public, s-maxage=300, stale-while-revalidate=900, stale-if-error=86400",
      "x-taozoom-data-source": "neon-subnet-detail",
      "x-taozoom-snapshot-at": row.captured_at || row.last_success_at || "",
    });
  } catch {
    return json({ error: "Subnet detail snapshot unavailable" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

const BITTENSOR_KEY_COOLDOWN = new Map();

export function resolveProviderTarget(rawPath) {
  const raw = String(rawPath || "").trim();
  if (!raw || raw.length > 2048 || raw.includes("\\") || /^(?:https?:)?\/\//i.test(raw)) {
    return { error: "Invalid path" };
  }
  let parsed;
  try {
    parsed = new URL(raw.startsWith("/") ? raw : "/" + raw, "https://taozoom.local");
  } catch {
    return { error: "Invalid path" };
  }
  if (parsed.origin !== "https://taozoom.local" || parsed.username || parsed.password) {
    return { error: "Invalid path" };
  }
  const route = parsed.pathname.replace(/^\/+/, "");
  const params = parsed.searchParams;
  const only = (allowed) => [...params.keys()].every(key => allowed.includes(key));
  const hasDigits = value => /^\d+$/.test(value || "") && Number(value) > 0;
  let target, auth = null, cache = "s-maxage=60, stale-while-revalidate=300, stale-if-error=604800", keySlot = 0;

  if (route.startsWith("bittensor-ai/")) {
    const p = route.slice("bittensor-ai/".length).split("/").filter(Boolean);
    const isDirectory = p.length === 1 && p[0] === "subnets";
    const isFunds = p.length === 3 && p[0] === "subnets" && hasDigits(p[1]) && p[2] === "funds";
    const isRevenue = p.length === 3 && p[0] === "subnets" && hasDigits(p[1]) && p[2] === "revenue";
    if (!isDirectory && !isFunds && !isRevenue) return { error: "Not found", status: 404 };
    const allowed = isDirectory ? ["include", "sort", "order", "limit", "cursor"]
      : isRevenue ? ["from_day", "to_day"] : ["sort"];
    if (!only(allowed)) return { error: "Invalid query parameter", status: 400 };
    if (isRevenue) {
      for (const key of ["from_day", "to_day"]) {
        const value = params.get(key);
        if (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { error: "Invalid date parameter", status: 400 };
      }
    }
    target = new URL("https://api.bittensor.ai/api/v2/" + p.join("/"));
    keySlot = isFunds || isRevenue ? Number(p[1]) % 3 : 0;
    cache = isFunds || isRevenue || ["buyback", "emission"].some(v => (params.get("include") || "").split(",").includes(v))
      ? "s-maxage=14400, stale-while-revalidate=1800, stale-if-error=604800"
      : "s-maxage=1800, stale-while-revalidate=300, stale-if-error=604800";
    auth = "bittensor";
  } else if (route.startsWith("taomarketcap/")) {
    const p = route.slice("taomarketcap/".length).split("/").filter(Boolean);
    const isTable = p.length === 2 && p[0] === "subnets" && p[1] === "table";
    const isNeurons = p.length === 3 && p[0] === "subnets" && p[1] === "neurons" && hasDigits(p[2]);
    const isHolders = p.length === 3 && p[0] === "accounts" && p[1] === "subnet-holders" && hasDigits(p[2]);
    if (!isTable && !isNeurons && !isHolders) return { error: "Not found", status: 404 };
    if ((isTable || isNeurons) && params.size) return { error: "Invalid neurons query", status: 400 };
    if (isHolders) {
      const limit = params.get("limit"), orderBy = params.get("order_by"), sort = params.get("sort");
      if (limit && (!/^\d+$/.test(limit) || Number(limit) < 1 || Number(limit) > 100)
        || orderBy && orderBy !== "rank" || sort && sort !== "desc" || !only(["limit", "order_by", "sort"])) {
        return { error: "Invalid holders query", status: 400 };
      }
    }
    target = new URL("https://api.taomarketcap.com/public/v1/" + p.join("/"));
    cache = isTable ? "s-maxage=900, stale-while-revalidate=1800, stale-if-error=604800"
      : "s-maxage=300, stale-while-revalidate=1800, stale-if-error=604800";
  } else if (route.startsWith("taoswap/")) {
    const p = route.slice("taoswap/".length).split("/").filter(Boolean);
    const isList = p.length === 2 && p[0] === "v1" && p[1] === "beta-baskets";
    const isSubnets = p.length === 3 && p[0] === "v1" && p[1] === "beta-baskets" && p[2] === "subnets";
    const isSwaps = p.length === 4 && p[0] === "v1" && p[1] === "beta-baskets"
      && /^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(p[2]) && p[3] === "swaps";
    const isMetrics = p.length === 1 && p[0] === "network-metrics";
    const isMetricsHistory = p.length === 2 && p[0] === "network-metrics" && p[1] === "history";
    const isGamma = p.length === 2 && p[0] === "v1" && p[1] === "gamma";
    const isGammaServices = p.length === 3 && p[0] === "v1" && p[1] === "gamma" && p[2] === "services";
    const isSubnetDetails = p.length === 3 && p[0] === "v2" && p[1] === "subnets" && hasDigits(p[2]);
    if (!isList && !isSubnets && !isSwaps && !isMetrics && !isMetricsHistory && !isGamma && !isGammaServices && !isSubnetDetails) {
      return { error: "Not found", status: 404 };
    }
    if (isMetricsHistory && !only(["date_from", "date_to", "resolution"])) return { error: "Invalid query parameter", status: 400 };
    if (isGamma) {
      const netuid = params.get("netuid"), page = params.get("page"), size = params.get("page_size");
      if (!hasDigits(netuid) || page && !hasDigits(page) || size && (!hasDigits(size) || Number(size) > 100)
        || !only(["netuid", "page", "page_size"])) return { error: "Invalid Gamma query parameter", status: 400 };
    }
    if (isSubnetDetails) {
      const omit = params.get("omit");
      if (!only(["omit"]) || omit && omit !== "conviction,hyperparameters") {
        return { error: "Invalid subnet detail query parameter", status: 400 };
      }
    }
    target = new URL("https://api.taoswap.org/" + p.join("/"));
    cache = isGamma || isGammaServices ? "s-maxage=14400, stale-while-revalidate=1800, stale-if-error=604800"
      : isSubnetDetails ? "s-maxage=300, stale-while-revalidate=1800, stale-if-error=604800"
      : isMetrics || isMetricsHistory ? "s-maxage=60, stale-while-revalidate=300, stale-if-error=604800"
      : "s-maxage=300, stale-while-revalidate=1800, stale-if-error=604800";
  } else {
    const normalized = route.startsWith("data/v1/") ? route.slice(8) : route;
    const p = normalized.split("/").filter(Boolean);
    const isNetwork = p.length === 2 && (p[0] === "subnets" && p[1] === "latest"
      || p[0] === "subnet-pools" && p[1] === "latest"
      || p[0] === "subnet-emissions" && p[1] === "latest")
      || p.length === 3 && p[0] === "tao" && p[1] === "price" && p[2] === "latest";
    const isSubnet = p[0] === "subnets" && hasDigits(p[1]) && (
      p.length === 3 && p[2] === "metagraph"
      || p.length === 4 && p[2] === "validators" && p[3] === "latest"
      || p.length === 4 && p[2] === "holders" && p[3] === "top"
    );
    const isBittensor = p.length === 4 && p[0] === "bittensor" && p[1] === "subnets"
      && hasDigits(p[2]) && ["trades", "trading-volume", "economics", "conviction", "prices"].includes(p[3]);
    if (!isNetwork && !isSubnet && !isBittensor) return { error: "Not found", status: 404 };
    target = new URL("https://api.tao.com/data/v1/" + normalized);
    cache = isNetwork ? "s-maxage=60, stale-while-revalidate=14400, stale-if-error=604800"
      : isSubnet ? "s-maxage=30, stale-while-revalidate=3600, stale-if-error=604800"
      : "s-maxage=60, stale-while-revalidate=14400, stale-if-error=604800";
  }
  for (const [key, value] of params) target.searchParams.append(key, value);
  return { target: target.toString(), auth, cache, keySlot };
}

async function providerDataApi(request, env) {
  const url = new URL(request.url);
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, { allow: "GET" });
  const resolved = resolveProviderTarget(url.searchParams.get("path"));
  if (resolved.error) return json({ error: resolved.error }, resolved.status || 400);
  const headers = { accept: "application/json" };
  let response = null;
  if (resolved.auth === "bittensor") {
    const keys = [env.BITTENSOR_AI_API_KEY, env.BITTENSOR_AI_API_KEY_2, env.BITTENSOR_AI_API_KEY_3].filter(Boolean);
    if (!keys.length) return json({ error: "No Bittensor.ai API key is configured" }, 503);
    const start = resolved.keySlot % keys.length;
    const rotated = keys.map((_, index) => keys[(start + index) % keys.length]);
    const ordered = rotated.map((key, index) => ({ key, index }))
      .sort((a, b) => Number((BITTENSOR_KEY_COOLDOWN.get(a.key) || 0) > Date.now()) - Number((BITTENSOR_KEY_COOLDOWN.get(b.key) || 0) > Date.now()));
    for (const item of ordered) {
      if ((BITTENSOR_KEY_COOLDOWN.get(item.key) || 0) > Date.now() && ordered.some(other => (BITTENSOR_KEY_COOLDOWN.get(other.key) || 0) <= Date.now())) continue;
      try {
        response = await fetch(resolved.target, {
          headers: { ...headers, authorization: "Bearer " + item.key },
          signal: AbortSignal.timeout(12000),
        });
      } catch {
        BITTENSOR_KEY_COOLDOWN.set(item.key, Date.now() + 15000);
        continue;
      }
      if (response.ok) {
        BITTENSOR_KEY_COOLDOWN.delete(item.key);
        break;
      }
      if ([401, 403].includes(response.status)) {
        BITTENSOR_KEY_COOLDOWN.set(item.key, Date.now() + 10 * 60 * 1000);
        continue;
      }
      if (response.status === 429) {
        const retry = Number(response.headers.get("retry-after"));
        BITTENSOR_KEY_COOLDOWN.set(item.key, Date.now() + Math.min(15 * 60 * 1000, Math.max(60 * 1000, Number.isFinite(retry) && retry > 0 ? retry * 1000 : 60 * 1000)));
        continue;
      }
      if (response.status >= 500) {
        BITTENSOR_KEY_COOLDOWN.set(item.key, Date.now() + 15000);
        continue;
      }
      break;
    }
  } else {
    try {
      response = await fetch(resolved.target, { headers, signal: AbortSignal.timeout(12000) });
    } catch {
      return json({ error: "Upstream API unavailable", detail: "upstream timeout or network error" }, 502);
    }
  }
  if (!response) return json({ error: "Upstream API unavailable" }, 502);
  const contentType = response.headers.get("content-type") || "application/json";
  const forwarded = {};
  for (const name of ["retry-after", "x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset", "ratelimit"]) {
    const value = response.headers.get(name);
    if (value) forwarded[name] = value;
  }
  const cache = response.ok ? resolved.cache : "no-store";
  return new Response(response.body, {
    status: response.status,
    headers: {
      "content-type": contentType,
      "cache-control": cache,
      "x-content-type-options": "nosniff",
      ...forwarded,
    },
  });
}

export function normalizeBittensorHotkey(value) {
  const address = String(value || "").trim();
  const hex = address.toLowerCase();
  if (/^0x[0-9a-f]{64}$/.test(hex)) return hex.slice(2);
  if (/^[0-9a-f]{64}$/.test(hex)) return hex;
  // Decode SS58 Base58 while preserving case; TaoZoom's Bittensor addresses use prefix 42.
  if (address.length < 40 || address.length > 60 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(address)) return null;
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let number = 0n;
  for (const char of address) {
    const digit = alphabet.indexOf(char);
    if (digit < 0) return null;
    number = number * 58n + BigInt(digit);
  }
  const bytes = [];
  while (number > 0n) {
    bytes.unshift(Number(number & 255n));
    number >>= 8n;
  }
  for (let i = 0; i < address.length && address[i] === "1"; i++) bytes.unshift(0);
  if (bytes.length !== 35 || bytes[0] !== 42) return null;
  return bytes.slice(1, 33).map(byte => byte.toString(16).padStart(2, "0")).join("");
}

async function rootBasketValidatorApi(request, env) {
  const url = new URL(request.url);
  if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405, { allow: "GET" });
  const hotkey = String(url.searchParams.get("hotkey") || "").trim();
  const target = normalizeBittensorHotkey(hotkey);
  if (!target) return json({ error: "invalid_bittensor_hotkey" }, 400);

  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) return json({ error: "database_not_configured" }, 503);
  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
    statement_timeout: 10000,
  });
  try {
    await client.connect();
    const result = await client.query(ROOT_BASKET_SQL);
    const row = result.rows[0] || {};
    const snapshot = Array.isArray(row.root_basket) ? row.root_basket[0] || null : null;
    if (!snapshot || Number(snapshot.provider_count) < 2 || !Array.isArray(snapshot.payload?.validators)) {
      return json({ error: "root_basket_lookup_failed" }, 503);
    }
    const validator = snapshot.payload.validators.find(item =>
      normalizeBittensorHotkey(item?.hotkey || "") === target
    );
    if (!validator) {
      return json({
        ok: false,
        error: "validator_not_in_latest_snapshot",
        block_number: snapshot.block_number,
        provider_count: snapshot.provider_count,
      }, 404, {
        "cache-control": "public, s-maxage=30, stale-while-revalidate=30",
      });
    }
    const holdings = Array.isArray(validator.holdings) ? validator.holdings : [];
    return json({
      ok: true,
      hotkey: validator.hotkey,
      block_number: snapshot.block_number,
      captured_at: snapshot.captured_at,
      provider_count: snapshot.provider_count,
      holding_count: holdings.length,
      holdings,
    }, 200, {
      "cache-control": "public, s-maxage=300, stale-while-revalidate=600, stale-if-error=86400",
    });
  } catch {
    return json({ error: "root_basket_lookup_failed" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

export const ROOT_BASKET_HISTORY_SQL = `
  SELECT payload, captured_at, block_number, provider_count
  FROM public.taozoom_chain_snapshots
  WHERE dataset = 'root_basket_history'
    AND netuid = -1
    AND provider_count >= 2
    AND captured_at >= to_timestamp(($1::double precision - $2::double precision) / 1000.0)
    AND captured_at <= to_timestamp($1::double precision / 1000.0)
  ORDER BY captured_at DESC
  LIMIT 3
`;

async function rootBasketHistoryApi(request, env) {
  const url = new URL(request.url);
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, { allow: "GET" });
  const target = Number(url.searchParams.get("target"));
  const tolerance = Number(url.searchParams.get("tolerance"));
  const now = Date.now();
  if (!Number.isFinite(target) || !Number.isFinite(tolerance) ||
      target < now - 30 * 86400000 || target > now + 3600000 ||
      tolerance < 60000 || tolerance > 8 * 3600000) {
    return json({ error: "Invalid history window" }, 400);
  }
  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) return json({ error: "database_not_configured" }, 503);

  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
    statement_timeout: 10000,
  });
  try {
    await client.connect();
    const result = await client.query(ROOT_BASKET_HISTORY_SQL, [target, tolerance]);
    const row = result.rows.find(item =>
      Array.isArray(item.payload?.alpha_positions) &&
      Array.isArray(item.payload?.hotkeys) &&
      Array.isArray(item.payload?.subnet_aggregates)
    ) || null;
    const snapshot = row ? {
      captured_at: row.captured_at,
      block_number: row.block_number,
      provider_count: row.provider_count,
      payload: {
        hotkeys: row.payload.hotkeys,
        alpha_positions: row.payload.alpha_positions,
        subnet_aggregates: row.payload.subnet_aggregates,
      },
    } : null;
    return json(
      { snapshot },
      200,
      {
        "cache-control": snapshot
          ? "public, s-maxage=3600, stale-while-revalidate=3600, stale-if-error=86400"
          : "public, s-maxage=120, stale-while-revalidate=300",
        "vary": "Accept-Encoding",
      },
    );
  } catch {
    return json({ error: "Root Basket history unavailable" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

export const ROOT_BASKET_SQL = `
  WITH root_basket AS (
    SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM (
      SELECT payload, captured_at, block_number, provider_count
      FROM public.taozoom_chain_snapshots
      WHERE dataset = 'root_baskets' AND netuid = -1 AND provider_count >= 2
      ORDER BY captured_at DESC LIMIT 1
    ) t
  ),
  root_basket_flows AS (
    SELECT coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) AS rows FROM (
      SELECT payload, captured_at, block_number, provider_count
      FROM public.taozoom_chain_snapshots
      WHERE dataset = 'root_basket_flows' AND netuid = -1 AND provider_count >= 2
      ORDER BY captured_at DESC LIMIT 1
    ) t
  )
  SELECT root_basket.rows AS root_basket, root_basket_flows.rows AS root_basket_flows
  FROM root_basket, root_basket_flows
`;

async function rootBasketApi(request, env) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, { allow: "GET" });
  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) return json({ error: "database_not_configured" }, 503);

  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
    statement_timeout: 10000,
  });
  try {
    await client.connect();
    const result = await client.query(ROOT_BASKET_SQL);
    const row = result.rows[0] || {};
    const rootBasket = Array.isArray(row.root_basket) ? row.root_basket[0] || null : null;
    const rootBasketFlows = Array.isArray(row.root_basket_flows) ? row.root_basket_flows[0] || null : null;
    if (!Array.isArray(rootBasket?.payload?.validators)) {
      return json({ error: "Root Basket snapshot unavailable" }, 503);
    }
    if (!Array.isArray(rootBasketFlows?.payload?.alpha_positions)) {
      return json({ error: "Root Basket flow snapshot unavailable" }, 503);
    }
    return json(
      { rootBasket, rootBasketFlows },
      200,
      {
        "cache-control": "public, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400",
        "vary": "Accept-Encoding",
      },
    );
  } catch {
    return json({ error: "Root Basket snapshot unavailable" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

async function chainSnapshotApi(request, env) {
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, { allow: "GET" });
  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) return json({ error: "database_not_configured" }, 503);

  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 10000,
    statement_timeout: 10000,
  });
  try {
    await client.connect();
    // One bounded SQL statement returns the five datasets used by the dashboard.
    // Keeping the bundle in one statement reduces Hyperdrive statement usage.
    const result = await client.query(CHAIN_SNAPSHOT_SQL);;
    const body = result.rows[0] || { prices: [], dynamic: [], weights: [], blockEmission: [], taoUsd: [] };
    return json(
      body,
      200,
      {
        "cache-control": "public, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400",
        "x-taozoom-chain-snapshot": "shared-cache",
      },
    );
  } catch {
    return json({ error: "Chain snapshot bundle unavailable" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

async function chainMetadataApi(request, env) {
  const url = new URL(request.url);
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405, { allow: "GET" });
  const rawVersion = url.searchParams.get("spec_version") || "";
  if (!/^\d{1,6}$/.test(rawVersion)) return json({ error: "Invalid spec_version" }, 400);
  const version = Number(rawVersion);
  if (!Number.isSafeInteger(version) || version < 1 || version > 999999) {
    return json({ error: "Invalid spec_version" }, 400);
  }

  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) return json({ ok: false, error: "database_not_configured" }, 503);

  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 8000,
    statement_timeout: 8000,
  });
  try {
    await client.connect();
    const result = await client.query(
      "SELECT payload->>'metadata_hex' AS metadata_hex FROM public.taozoom_chain_snapshots WHERE dataset = 'chain_events' AND payload->>'spec_version' = $1 AND payload->>'metadata_hex' IS NOT NULL ORDER BY block_number DESC LIMIT 1",
      [String(version)],
    );
    const metadataHex = result.rows[0]?.metadata_hex;
    if (typeof metadataHex !== "string" || !/^0x[0-9a-f]+$/i.test(metadataHex)) {
      return json({ error: "Runtime metadata not found" }, 404);
    }
    return json(
      { spec_version: version, metadata_hex: metadataHex },
      200,
      {
        "cache-control": "public, s-maxage=86400, stale-while-revalidate=604800, stale-if-error=604800",
        "x-taozoom-metadata-version": String(version),
      },
    );
  } catch {
    return json({ error: "Runtime metadata source unavailable" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

async function healthApi(request, env) {
  const url = new URL(request.url);
  if (request.method !== "GET") return json({ error: "Méthode non autorisée" }, 405, { allow: "GET" });
  const rawNetuid = url.searchParams.get("netuid") || "";
  if (rawNetuid && !/^\d{1,3}$/.test(rawNetuid)) {
    return json({ error: "netuid invalide" }, 400);
  }
  const netuid = rawNetuid ? Number(rawNetuid) : null;
  if (netuid !== null && netuid > 999) return json({ error: "netuid invalide" }, 400);

  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) {
    return json({ ok: false, error: "database_not_configured" }, 503);
  }

  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
    statement_timeout: 5000,
  });
  try {
    await client.connect();
    const result = await client.query(
      "SELECT netuid, indicator, status, value, source, observed_at, verified_at, updated_at FROM public.taozoom_health_current WHERE ($1::integer IS NULL OR netuid = $1) ORDER BY netuid, indicator",
      [netuid],
    );
    return json(
      { data: result.rows.map(compactHealthRow) },
      200,
      { "cache-control": "public, s-maxage=300, stale-while-revalidate=600, stale-if-error=86400" },
    );
  } catch {
    return json({ ok: false, error: "database_unavailable" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

async function databaseHealth(env) {
  const hyperdrive = env.NEON_READ || env.HYPERDRIVE;
  if (!hyperdrive?.connectionString) {
    return json({
      ok: false,
      error: "database_not_configured",
      message: "Hyperdrive Neon n'est pas encore connecté.",
    }, 503);
  }

  const client = new Client({
    connectionString: hyperdrive.connectionString,
    connectionTimeoutMillis: 5000,
    query_timeout: 5000,
    statement_timeout: 5000,
  });

  try {
    await client.connect();
    await client.query("SELECT 1");
    return json({ ok: true, database: "connected", provider: "neon-via-hyperdrive" });
  } catch {
    // Do not leak database hostnames, usernames, or connection details.
    return json({ ok: false, error: "database_unavailable" }, 503);
  } finally {
    try { await client.end(); } catch { /* connection already closed */ }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/healthz") {
      return json({
        ok: true,
        service: "taozoom-migration-preview",
        mode: "isolated-static-preview",
        database: env.NEON_READ?.connectionString || env.HYPERDRIVE?.connectionString ? "configured" : "not-connected",
        collectors: "disabled",
        productionAccess: "blocked-by-csp",
      });
    }

    if (url.pathname === "/api/db-health") {
      return databaseHealth(env);
    }

    if (url.pathname === "/api/health") {
      return healthApi(request, env);
    }

    if (url.pathname === "/api/chain-metadata") {
      return chainMetadataApi(request, env);
    }

    if (url.pathname === "/api/chain-snapshot") {
      return chainSnapshotApi(request, env);
    }

    if (url.pathname === "/api/root-basket") {
      return rootBasketApi(request, env);
    }

    if (url.pathname === "/api/root-basket-validator") {
      return rootBasketValidatorApi(request, env);
    }

    if (url.pathname === "/api/root-basket-history") {
      return rootBasketHistoryApi(request, env);
    }

    if (url.pathname === "/api/subnet-detail") {
      return subnetDetailApi(request, env);
    }

    if (url.pathname === "/api/economics") {
      return economicsApi(request, env);
    }

    if (url.pathname === "/api/data") {
      return providerDataApi(request, env);
    }

    // Fail closed until each API route has been ported and contract-tested.
    // Never proxy migration traffic to the live Supabase/Vercel environment.
    if (url.pathname.startsWith("/api/")) {
      return json(
        {
          ok: false,
          error: "migration_api_not_implemented",
          message: "Cette route n'est pas encore migrée. L'API de production reste séparée.",
        },
        503,
        { "retry-after": "300" },
      );
    }

    return servePreviewAsset(request, env);
  },
};
