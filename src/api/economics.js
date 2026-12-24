const SNAPSHOT_URL = "https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_chain_snapshots";
const HEALTH_URL = "https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-health";
const PUBLIC_KEY = "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";

async function latest(dataset, netuid) {
  const query = new URLSearchParams({
    select: "payload,captured_at,block_number,provider_count",
    dataset: "eq." + dataset,
    netuid: "eq." + netuid,
    provider_count: "gte.2",
    order: "block_number.desc",
    limit: "1",
  });
  const response = await fetch(SNAPSHOT_URL + "?" + query.toString(), {
    headers: { apikey: PUBLIC_KEY, Authorization: "Bearer " + PUBLIC_KEY, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("Chain snapshot HTTP " + response.status);
  const rows = await response.json();
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function detailedHealth(netuid) {
  const url = new URL(HEALTH_URL);
  url.searchParams.set("netuid", String(netuid));
  url.searchParams.set("detail", "1");
  url.searchParams.set("burn_activity", "1");
  url.searchParams.set("burn_days", "7");
  const response = await fetch(url.toString(), {
    headers: { apikey: PUBLIC_KEY, accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) throw new Error("Health economics HTTP " + response.status);
  const payload = await response.json();
  return payload && typeof payload === "object" ? payload : { data: [] };
}

function metric(value) {
  const n = value === null || value === undefined || value === "" ? null : Number(value);
  return Number.isFinite(n) ? { value: n, display: n.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) } : null;
}

function rowFor(rows, indicator) {
  return rows.find(row => row && row.indicator === indicator) || null;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const queryValue = (key) => {
    const value = req.query && req.query[key];
    if (typeof value === "string") return value;
    if (Array.isArray(value) && typeof value[0] === "string") return value[0];
    try {
      return new URL(req.url || "/", "https://taozoom.local").searchParams.get(key) || "";
    } catch (_) {
      return "";
    }
  };
  const netuid = queryValue("netuid").trim();
  if (!/^\d{1,3}$/.test(netuid) || Number(netuid) < 1) {
    return res.status(400).json({ error: "netuid invalide" });
  }

  try {
    const [dynamicRow, weightsRow, blockRow, usdRow, healthPayload] = await Promise.all([
      latest("dynamic_info", netuid),
      latest("emission_weights", netuid),
      latest("block_emission", -1),
      latest("tao_usd_price", -1),
      detailedHealth(netuid).catch(() => ({ data: [] })),
    ]);
    if (!dynamicRow) return res.status(503).json({ error: "Snapshot blockchain du subnet indisponible" });
    const healthRows = Array.isArray(healthPayload?.data) ? healthPayload.data : [];
    const burnActivity = healthPayload?.burn_activity || null;

    const dynamic = dynamicRow.payload || {};
    const weights = weightsRow?.payload || {};
    const shares = weights.shares_percent || {};
    const share = (value) => value === null || value === undefined || value === "" ? null : Number.isFinite(Number(value)) ? Number(value) / 100 : null;
    const points = weightsRow ? [{
      owner_share: share(shares.owner),
      validator_share: share(shares.validator),
      miner_share: share(shares.miner),
      unallocated_share: share(weights.unallocated_percent),
      block_number: weightsRow.block_number,
      provider_count: weightsRow.provider_count,
    }] : [];

    const burnRow = rowFor(healthRows, "burn");
    const burn = burnRow?.value || null;
    const ownerRow = rowFor(healthRows, "owner_economics");
    const ownerEconomics = ownerRow?.value ? {
      ...ownerRow.value,
      updated_at: ownerRow.updated_at || ownerRow.verified_at || ownerRow.observed_at || null,
    } : null;
    const splitRow = rowFor(healthRows, "emission_split");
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

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    // Cache one subnet detail for 5 minutes; the detailed health read is limited to this subnet.
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=1800, stale-if-error=604800");
    return res.status(200).json({
      netuid: Number(netuid),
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
      alphaBurn30d: metric(burn?.alpha_burn_30d),
      buybacks30d: metric(burn?.buybacks_30d),
      emissions30d: null,
      buybacksUsd30d: null,
      coveragePct: null,
      ownerBuybackSharePct: null,
      ownerBuyCount: null,
      revenues: [],
      burn,
      burnActivity,
      ownerEconomics,
      emissionSplit,
      networkEmissionPerBlockTao: blockRow?.payload?.emission_tao_per_block ?? null,
      taoUsd: usdRow?.payload?.accepted_price_usd ?? null,
      taoUsdFresh: usdRow?.payload?.fresh ?? false,
      sourceMode: "subtensor-chain-snapshots+verified-health",
      unavailableFields: ["emissions_30d", "buyback_owner_share", "buyback_operation_count", "commercial_revenue", "gamma_service_credits"],
    });
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({
      error: "Snapshot économique on-chain temporairement indisponible",
      detail: error && error.name === "TimeoutError" ? "snapshot timeout" : "snapshot read error",
    });
  }
};
