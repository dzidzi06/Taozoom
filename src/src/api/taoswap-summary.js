module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try {
    const q = req.query || {};
    const coldkey = String(q.coldkey || "");
    const dateFrom = String(q.date_from || "");
    const dateTo = String(q.date_to || "");
    const resolution = String(q.resolution || "day");
    const datePattern = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})?)?$/;

    if (!/^[1-9A-HJ-NP-Za-km-z]{40,60}$/.test(coldkey)) return res.status(400).json({ error: "coldkey invalid" });
    if (!datePattern.test(dateFrom) || !datePattern.test(dateTo) || dateTo <= dateFrom) return res.status(400).json({ error: "Invalid period" });
    if (!["hour", "day", "raw"].includes(resolution)) return res.status(400).json({ error: "Invalid resolution" });

    const params = new URLSearchParams({ coldkey, date_from: dateFrom, date_to: dateTo, resolution });
    const upstream = await fetch("https://api.taoswap.org/trades/summary/?" + params.toString(), {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(12000)
    });
    const body = await upstream.text();
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=120");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.status(upstream.status).send(body);
  } catch {
    return res.status(502).json({ error: "Trade summary temporarily unavailable" });
  }
};