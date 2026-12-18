const SUPABASE_URL = "https://pathzbfbsgztwgdhkvxp.supabase.co";
const SUPABASE_PUBLIC_KEY = "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";
const DAY = 86400000;
function validSnapshot(row) {
  return Number(row.provider_count) >= 2 &&
    Array.isArray(row.payload?.alpha_positions) &&
    Array.isArray(row.payload?.hotkeys) &&
    Array.isArray(row.payload?.subnet_aggregates);
}
function shape(row) {
  return {
    captured_at: row.captured_at,
    block_number: row.block_number,
    provider_count: row.provider_count,
    payload: {
      hotkeys: row.payload.hotkeys,
      alpha_positions: row.payload.alpha_positions,
      subnet_aggregates: row.payload.subnet_aggregates
    }
  };
}
async function querySnapshots(params) {
  const response = await fetch(SUPABASE_URL + "/rest/v1/taozoom_chain_snapshots?" + params.toString(), {
    headers: {
      apikey: SUPABASE_PUBLIC_KEY,
      Authorization: "Bearer " + SUPABASE_PUBLIC_KEY,
      Accept: "application/json"
    },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error("Supabase history HTTP " + response.status);
  const rows = await response.json();
  return Array.isArray(rows) ? rows.filter(validSnapshot) : [];
}
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const now = Date.now();
  const series = req.query?.series === "1";
  try {
    if (series) {
      const from = Date.parse(req.query?.from || "");
      const to = Date.parse(req.query?.to || "");
      if (!Number.isFinite(from) || !Number.isFinite(to) ||
          from < now - 36 * DAY || to > now + 3600000 ||
          to <= from || to - from > 31 * DAY) {
        return res.status(400).json({ error: "Invalid history series window" });
      }
      // Request one verified sample around each daily point instead of transferring
      // every four-hour snapshot for the full month.
      const windows = [];
      for (let target = from; target <= to; target += DAY) {
        const start = new Date(Math.max(from, target - 3 * 3600000)).toISOString();
        const end = new Date(Math.min(to, target + 3 * 3600000)).toISOString();
        windows.push("and(captured_at.gte." + start + ",captured_at.lte." + end + ")");
      }
      const params = new URLSearchParams({
        select: "payload,captured_at,block_number,provider_count",
        dataset: "eq.root_basket_history",
        netuid: "eq.-1",
        order: "captured_at.asc",
        limit: "100",
        or: "(" + windows.join(",") + ")"
      });
      const rows = await querySnapshots(params);
      const samples = new Map();
      for (let target = from; target <= to; target += DAY) {
        const nearest = rows.reduce((best, row) => {
          const distance = Math.abs(Date.parse(row.captured_at) - target);
          return !best || distance < best.distance ? { row, distance } : best;
        }, null);
        if (nearest && nearest.distance <= 3 * 3600000) {
          const item = shape(nearest.row);
          samples.set(item.captured_at, item);
        }
      }
      const snapshots = [...samples.values()].sort((a, b) => Date.parse(a.captured_at) - Date.parse(b.captured_at));
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=1800, stale-if-error=86400");
      res.setHeader("Vary", "Accept-Encoding");
      return res.status(200).json({ snapshots });
    }

    const target = Number(req.query?.target);
    const tolerance = Number(req.query?.tolerance);
    if (!Number.isFinite(target) || !Number.isFinite(tolerance) ||
        target < now - 36 * DAY || target > now + 3600000 ||
        tolerance < 60000 || tolerance > 36 * 3600000) {
      return res.status(400).json({ error: "Invalid history window" });
    }
    const from = new Date(target - tolerance).toISOString();
    const to = new Date(target).toISOString();
    const params = new URLSearchParams({
      select: "payload,captured_at,block_number,provider_count",
      dataset: "eq.root_basket_history",
      netuid: "eq.-1",
      order: "captured_at.desc",
      limit: "3",
      and: "(captured_at.gte." + from + ",captured_at.lte." + to + ")"
    });
    const rows = await querySnapshots(params);
    const row = rows[0] || null;
    const snapshot = row ? shape(row) : null;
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
