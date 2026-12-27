module.exports = async function handler(req, res) {
  if (req.method !== "GET") return res.status(405).json({ error: "Méthode non autorisée" });
  try {
    const url = new URL("https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-health");
    url.searchParams.set("fast", "1");
    const upstream = await fetch(url.toString(), {
      headers: {
        accept: "application/json",
        apikey: "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen",
      },
      signal: AbortSignal.timeout(20000),
    });
    const body = await upstream.text();
    if (!upstream.ok) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(upstream.status).send(body);
    }
    let payload;
    try { payload = JSON.parse(body); } catch (_) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Réponse Santé invalide" });
    }
    // The validator ranking is served by the dedicated Root Basket endpoints.\n    // Do not ship its large top_validators payload with the Explorer health register.\n    payload.data = payload.data.filter(row => row && row.indicator !== "validators");\n    payload.count = payload.data.length;\n    if (payload.mode !== "fast-live" || !Array.isArray(payload.data) || !payload.data.length) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Réponse Santé live incomplète" });
    }
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120, stale-if-error=300");
    res.setHeader("X-TaoZoom-Health-Source", "supabase-live-fast");
    return res.status(200).json(payload);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Santé live temporairement indisponible" });
  }
};
