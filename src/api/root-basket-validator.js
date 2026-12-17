const SUPABASE_URL = (process.env.SUPABASE_URL || "https://pathzbfbsgztwgdhkvxp.supabase.co").replace(/\/$/, "");
const PUBLIC_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const hotkey = String(req.query?.hotkey || "").trim();
  if (hotkey.length < 40 || hotkey.length > 66 || !/^(?:0x)?[0-9a-fA-F]{64}$/.test(hotkey) && !/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(hotkey)) {
    return res.status(400).json({ error: "Invalid Bittensor hotkey" });
  }
  try {
    const url = SUPABASE_URL + "/functions/v1/taozoom-root-basket-validator?hotkey=" + encodeURIComponent(hotkey);
    const response = await fetch(url, {
      headers: { apikey: PUBLIC_KEY, Authorization: "Bearer " + PUBLIC_KEY, Accept: "application/json" },
      signal: AbortSignal.timeout(12000)
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      res.setHeader("Cache-Control", response.status === 404 ? "public, s-maxage=30, stale-while-revalidate=30" : "no-store");
      return res.status(response.status).json(body);
    }
    if (body?.ok !== true || !Array.isArray(body.holdings)) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Invalid validator basket response" });
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=900, stale-while-revalidate=1800, stale-if-error=86400");
    res.setHeader("X-TaoZoom-Data-Source", "supabase-root-basket-validator");
    return res.status(200).json(body);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Validator basket temporarily unavailable" });
  }
};
