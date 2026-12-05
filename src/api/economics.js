module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const netuid = String((req.query && req.query.netuid) || "");
  if (!/^\d{1,3}$/.test(netuid) || Number(netuid) < 1) {
    return res.status(400).json({ error: "netuid invalide" });
  }
  const upstreamUrl = "https://taozoom-eh16rmn1p-belgasmiramzi-1400.vercel.app/api/economics?netuid=" + encodeURIComponent(netuid);
  try {
    const response = await fetch(upstreamUrl, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10000)
    });
    const body = await response.text();
    let payload;
    try { payload = JSON.parse(body); }
    catch (_) { return res.status(502).json({ error: "Réponse économique invalide" }); }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", response.ok ? "s-maxage=300, stale-while-revalidate=900" : "no-store");
    return res.status(response.status).json(payload);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({
      error: "Source économique temporairement indisponible",
      detail: error && error.name === "TimeoutError" ? "upstream timeout" : "upstream network error"
    });
  }
};
