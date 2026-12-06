const SNAPSHOT_URL = "https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_chain_snapshots";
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

module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const netuid = String((req.query && req.query.netuid) || "");
  if (!/^\d{1,3}$/.test(netuid) || Number(netuid) < 1) {
    return res.status(400).json({ error: "netuid invalide" });
  }

  try {
    const [dynamicRow, weightsRow, blockRow, usdRow] = await Promise.all([
      latest("dynamic_info", netuid),
      latest("emission_weights", netuid),
      latest("block_emission", -1),
      latest("tao_usd_price", -1),
    ]);
    if (!dynamicRow) return res.status(503).json({ error: "Snapshot blockchain du subnet indisponible" });

    const dynamic = dynamicRow.payload || {};
    const weights = weightsRow?.payload || {};
    const shares = weights.shares_percent || {};
    const points = weightsRow ? [{
      owner_share: Number.isFinite(Number(shares.owner)) ? Number(shares.owner) / 100 : null,
      validator_share: Number.isFinite(Number(shares.validator)) ? Number(shares.validator) / 100 : null,
      miner_share: Number.isFinite(Number(shares.miner)) ? Number(shares.miner) / 100 : null,
      unallocated_share: Number.isFinite(Number(weights.unallocated_percent)) ? Number(weights.unallocated_percent) / 100 : null,
      block_number: weightsRow.block_number,
      provider_count: weightsRow.provider_count,
    }] : [];

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300, stale-if-error=604800");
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
      alphaBurn30d: null,
      buybacks30d: null,
      emissions30d: null,
      coveragePct: null,
      ownerBuybackSharePct: null,
      ownerBuyCount: null,
      revenues: [],
      ownerEconomics: null,
      emissionSplit: {
        points,
        point_count: points.length,
        updated_at: weightsRow?.captured_at || null,
        detail: weightsRow
          ? "Répartition lue directement dans le runtime Subtensor au bloc " + weightsRow.block_number + ", confirmée par " + weightsRow.provider_count + " nœuds. Les montants quotidiens par acteur, les burn/buybacks et les revenus commerciaux ne sont pas reconstruits par ce snapshot."
          : "Répartition on-chain en attente du prochain snapshot d'émissions.",
      },
      networkEmissionPerBlockTao: blockRow?.payload?.emission_tao_per_block ?? null,
      taoUsd: usdRow?.payload?.accepted_price_usd ?? null,
      taoUsdFresh: usdRow?.payload?.fresh ?? false,
      sourceMode: "subtensor-chain-snapshots",
      unavailableFields: ["burn_30d", "buyback_30d", "owner_daily_amount", "commercial_revenue", "gamma_service_credits"],
    });
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({
      error: "Snapshot économique on-chain temporairement indisponible",
      detail: error && error.name === "TimeoutError" ? "snapshot timeout" : "snapshot read error",
    });
  }
};
