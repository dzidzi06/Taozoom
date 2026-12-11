// Shared CDN cache for the seven public chain snapshots used by the dashboard.
// Browsers call this route once; Supabase is read only when the Vercel cache expires.
const SUPABASE_URL = "https://pathzbfbsgztwgdhkvxp.supabase.co";
const SUPABASE_PUBLIC_KEY = "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";

async function readRows(params) {
  const query = new URLSearchParams(params);
  const response = await fetch(
    SUPABASE_URL + "/rest/v1/taozoom_chain_snapshots?" + query.toString(),
    {
      headers: {
        apikey: SUPABASE_PUBLIC_KEY,
        Authorization: "Bearer " + SUPABASE_PUBLIC_KEY,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10000),
    },
  );
  if (!response.ok) throw new Error("Supabase snapshot HTTP " + response.status);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("Invalid snapshot response");
  return rows;
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const [prices, dynamic, weights, blockEmission, rootBasket, rootBasketFlows, taoUsd] =
      await Promise.all([
        readRows({
          select: "payload,captured_at,block_number,block_hash,provider_count",
          dataset: "eq.alpha_prices",
          netuid: "eq.-1",
          order: "block_number.desc",
          limit: "1",
        }),
        readRows({
          select: "netuid,payload,captured_at,block_number,block_hash,provider_count",
          dataset: "eq.dynamic_info",
          order: "netuid.asc",
          limit: "200",
        }),
        readRows({
          select: "netuid,payload,captured_at,block_number,block_hash,provider_count",
          dataset: "eq.emission_weights",
          order: "captured_at.desc",
          limit: "200",
        }),
        readRows({
          select: "payload,captured_at,block_number,block_hash,provider_count",
          dataset: "eq.block_emission",
          netuid: "eq.-1",
          order: "block_number.desc",
          limit: "1",
        }),
        readRows({
          select: "payload,captured_at,block_number,block_hash,provider_count",
          dataset: "eq.root_baskets",
          netuid: "eq.-1",
          order: "block_number.desc",
          limit: "1",
        }),
        readRows({
          select: "payload,captured_at,block_number,block_hash,provider_count",
          dataset: "eq.root_basket_flows",
          netuid: "eq.-1",
          order: "block_number.desc",
          limit: "1",
        }),
        readRows({
          select: "payload,captured_at,block_number,block_hash,provider_count",
          dataset: "eq.tao_usd_price",
          netuid: "eq.-1",
          order: "block_number.desc",
          limit: "1",
        }),
      ]);

    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400",
    );
    res.setHeader("X-TaoZoom-Chain-Snapshot", "shared-cdn-cache");
    return res.status(200).json({
      prices, dynamic, weights, blockEmission, rootBasket, rootBasketFlows, taoUsd,
    });
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({
      error: "Chain snapshot bundle unavailable",
      detail: error instanceof Error ? error.name : "upstream error",
    });
  }
};
