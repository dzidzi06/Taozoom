const SUPABASE_URL = (process.env.SUPABASE_URL || "https://pathzbfbsgztwgdhkvxp.supabase.co").replace(/\/$/, "");
const PUBLIC_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const raw = String(req.query?.netuid ?? "");
  if (!/^\d{1,3}$/.test(raw) || Number(raw) > 999) {
    return res.status(400).json({ error: "Invalid netuid" });
  }

  try {
    const query = new URLSearchParams({
      select: "payload,captured_at,last_attempt_at,last_success_at,last_error,source",
      netuid: "eq." + Number(raw),
      order: "captured_at.desc",
      limit: "1"
    });
    const response = await fetch(SUPABASE_URL + "/rest/v1/taozoom_subnet_details?" + query.toString(), {
      headers: {
        apikey: PUBLIC_KEY,
        Authorization: "Bearer " + PUBLIC_KEY,
        Accept: "application/json"
      },
      signal: AbortSignal.timeout(7000)
    });
    if (!response.ok) throw new Error("Supabase HTTP " + response.status);
    const rows = await response.json();
    const row = Array.isArray(rows) ? rows[0] : null;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (!row || !row.payload || typeof row.payload !== "object") {
      res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120, stale-if-error=86400");
      return res.status(200).json(null);
    }
    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=1800, stale-if-error=86400");
    res.setHeader("X-TaoZoom-Data-Source", "supabase-subnet-detail");
    res.setHeader("X-TaoZoom-Snapshot-At", row.captured_at || row.last_success_at || "");
    return res.status(200).json(row);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Subnet detail snapshot unavailable" });
  }
};
