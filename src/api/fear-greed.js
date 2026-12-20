// Server-side proxy for the public Alternative.me Crypto Fear & Greed index.
module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const upstream = await fetch("https://api.alternative.me/fng/?limit=1&format=json", {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) throw new Error("Fear & Greed source HTTP " + upstream.status);
    const payload = await upstream.json();
    const item = Array.isArray(payload?.data) ? payload.data[0] : null;
    const value = Number(item?.value);
    if (!item || !Number.isFinite(value) || value < 0 || value > 100) {
      throw new Error("Invalid Fear & Greed payload");
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=1800, stale-if-error=86400");
    return res.status(200).json({ ok: true, data: [item] });
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ ok: false, error: error instanceof Error ? error.message : "Fear & Greed unavailable" });
  }
};
