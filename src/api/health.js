module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "MÃ©thode non autorisÃ©e" });
  try {
    const netuid = req.query && req.query.netuid !== undefined ? String(req.query.netuid) : "";
    if (netuid && !/^\d{1,3}$/.test(netuid)) return res.status(400).json({ error: "netuid invalide" });
    const url = new URL("https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-health");
    if (netuid) url.searchParams.set("netuid", netuid);
    const upstream = await fetch(url.toString(), {
      headers: { accept: "application/json", apikey: "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen" },
      signal: AbortSignal.timeout(9000)
    });
    const body = await upstream.text();
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300, stale-if-error=86400");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.status(upstream.status).send(body);
  } catch (error) { res.setHeader("Cache-Control", "public, s-maxage=5, stale-while-revalidate=30, stale-if-error=86400"); return res.status(503).json({ error: "Indicateurs partagÃ©s temporairement indisponibles", staleFallback: "Une réponse récente peut être conservée par le cache partagé." }); }
};