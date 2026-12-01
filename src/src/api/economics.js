// Transitional compatibility handler.
// The legacy tao.eco scraper is still hosted on this earlier deployment.
// Keep this isolated so it can be replaced without affecting the other API routes.
module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const netuid = String((req.query && req.query.netuid) || "");
  if (!/^\d{1,3}$/.test(netuid) || Number(netuid) < 1 || Number(netuid) > 255) {
    return res.status(400).json({ error: "netuid invalid" });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const url = new URL("https://taozoom-eh16rmn1p-belgasmiramzi-1400.vercel.app/api/economics");
    url.searchParams.set("netuid", netuid);
    const upstream = await fetch(url.toString(), {
      headers: { accept: "application/json" },
      signal: controller.signal
    });
    const body = await upstream.text();
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json; charset=utf-8");
    res.setHeader("Cache-Control", upstream.ok ? "s-maxage=60, stale-while-revalidate=120" : "no-store");
    return res.status(upstream.status).send(body);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({
      error: "Economic data temporarily unavailable",
      detail: error.name === "AbortError" ? "upstream timeout" : "upstream network error"
    });
  } finally {
    clearTimeout(timer);
  }
};