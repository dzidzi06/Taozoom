const SUPABASE_URL = (process.env.SUPABASE_URL || "https://pathzbfbsgztwgdhkvxp.supabase.co").replace(/\/$/, "");
const PUBLIC_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const netuid = String(req.query?.netuid || "");
  const limit = String(req.query?.limit || "100");
  const cursor = req.query?.cursor == null ? "" : String(req.query.cursor);
  const start = req.query?.start == null ? "" : String(req.query.start);
  const end = req.query?.end == null ? "" : String(req.query.end);
  const fundedProbe = req.query?.fundedProbe == null ? "" : String(req.query.fundedProbe);
  if (!/^\d{1,3}$/.test(netuid) || Number(netuid) < 1 || Number(netuid) > 255) {
    return res.status(400).json({ error: "Invalid netuid" });
  }
  if (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 100) {
    return res.status(400).json({ error: "Invalid limit" });
  }
  if (fundedProbe && fundedProbe.length > 64) return res.status(400).json({ error: "Invalid fundedProbe" });
  if (cursor.length > 512 || start.length > 64 || end.length > 64) {
    return res.status(400).json({ error: "Invalid pagination parameters" });
  }
  const params = new URLSearchParams({ netuid, limit });
  if (cursor) params.set("cursor", cursor);
  if (start) params.set("start", start);
  if (end) params.set("end", end);
  if (fundedProbe) params.set("fundedProbe", fundedProbe);
  try {
    const url = SUPABASE_URL + "/functions/v1/taozoom-owner-events-preview?" + params.toString();
    const response = await fetch(url, {
      headers: { apikey: PUBLIC_KEY, Authorization: "Bearer " + PUBLIC_KEY, Accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      res.setHeader("Cache-Control", response.status >= 500 ? "public, s-maxage=10, stale-while-revalidate=20" : "no-store");
      return res.status(response.status).json(body);
    }
    if (!body || typeof body !== "object" || !Object.prototype.hasOwnProperty.call(body, "status") && body.diagnosticOnly !== true) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Invalid owner events response" });
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    const historicalPage = Boolean(cursor || start || end);
    res.setHeader("Cache-Control", historicalPage
      ? "public, s-maxage=900, stale-while-revalidate=1800, stale-if-error=86400"
      : "public, s-maxage=60, stale-while-revalidate=180, stale-if-error=3600");
    res.setHeader("X-TaoZoom-Data-Source", "supabase-owner-events");
    return res.status(200).json(body);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Owner activity temporarily unavailable" });
  }
};
