const SUPABASE_URL = "https://pathzbfbsgztwgdhkvxp.supabase.co";
const SUPABASE_PUBLIC_KEY = "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const target = Number(req.query?.target);
  const tolerance = Number(req.query?.tolerance);
  const now = Date.now();
  if (!Number.isFinite(target) || !Number.isFinite(tolerance) ||
      target < now - 30 * 86400000 || target > now + 3600000 ||
      tolerance < 60000 || tolerance > 36 * 3600000) {
    return res.status(400).json({ error: "Invalid history window" });
  }
  try {
    const from = new Date(target - tolerance).toISOString();
    const to = new Date(target).toISOString();
    const q = new URLSearchParams({
      select: "payload,captured_at,block_number,provider_count",
      dataset: "eq.root_basket_history",
      netuid: "eq.-1",
      order: "captured_at.desc",
      limit: "3",
      and: "(captured_at.gte." + from + ",captured_at.lte." + to + ")"
    });
    const response = await fetch(SUPABASE_URL + "/rest/v1/taozoom_chain_snapshots?" + q.toString(), {
      headers: {
        apikey: SUPABASE_PUBLIC_KEY,
        Authorization: "Bearer " + SUPABASE_PUBLIC_KEY,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(12000)
    });
    if (!response.ok) throw new Error("Supabase history HTTP " + response.status);
    const rows = await response.json();
    const row = Array.isArray(rows) ? rows.find(item =>
      Number(item.provider_count) >= 2 &&
      Array.isArray(item.payload?.alpha_positions) &&
      Array.isArray(item.payload?.hotkeys) &&
      Array.isArray(item.payload?.subnet_aggregates)
    ) : null;
    const snapshot = row ? {
      captured_at: row.captured_at,
      block_number: row.block_number,
      provider_count: row.provider_count,
      payload: {
        hotkeys: row.payload.hotkeys,
        alpha_positions: row.payload.alpha_positions,
        subnet_aggregates: row.payload.subnet_aggregates
      }
    } : null;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Vary", "Accept-Encoding");
    res.setHeader("Cache-Control", snapshot
      ? "public, s-maxage=3600, stale-while-revalidate=3600, stale-if-error=86400"
      : "public, s-maxage=120, stale-while-revalidate=300");
    return res.status(200).json({ snapshot });
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({
      error: "Root Basket history unavailable",
      detail: error instanceof Error ? error.message : "upstream error"
    });
  }
};
