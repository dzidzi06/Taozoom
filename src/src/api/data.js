module.exports = async function handler(req, res) {
  const raw = String((req.query && req.query.path) || "");
  let parsed;
  try {
    parsed = new URL("https://api.tao.com/data/v1/" + raw.replace(/^\/+/, ""));
  } catch {
    return res.status(400).json({ error: "Invalid path" });
  }

  const path = parsed.pathname.replace(/^\/data\/v1\//, "");
  const allowed = /^(subnets\/latest|subnet-pools\/latest|tao\/price\/latest|subnet-emissions\/latest|subnets\/\d+\/(metagraph|validators\/latest|holders\/top)|bittensor\/subnets\/\d+\/(trades|trading-volume|economics|conviction|prices))$/;
  if (!allowed.test(path)) return res.status(404).json({ error: "Not found" });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const upstream = await fetch(parsed.toString(), {
      headers: { accept: "application/hal+json, application/json" },
      signal: controller.signal
    });
    const body = await upstream.text();
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json");
    res.setHeader("Cache-Control", upstream.ok ? "s-maxage=20, stale-while-revalidate=60" : "no-store");
    const retry = upstream.headers.get("retry-after");
    if (retry) res.setHeader("Retry-After", retry);
    return res.status(upstream.status).send(body);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({
      error: "TAO public API unavailable",
      detail: error.name === "AbortError" ? "upstream timeout" : "upstream network error"
    });
  } finally {
    clearTimeout(timer);
  }
};