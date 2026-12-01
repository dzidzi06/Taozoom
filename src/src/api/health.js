module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try {
    const netuid = req.query && req.query.netuid !== undefined ? String(req.query.netuid) : "";
    if (netuid && !/^\d{1,3}$/.test(netuid)) return res.status(400).json({ error: "netuid invalid" });

    const base = process.env.SUPABASE_URL || "https://pathzbfbsgztwgdhkvxp.supabase.co";
    const publicKey = process.env.SUPABASE_ANON_KEY || "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";
    const url = new URL("/functions/v1/taozoom-health", base);
    if (netuid) url.searchParams.set("netuid", netuid);

    const upstream = await fetch(url.toString(), {
      headers: { accept: "application/json", apikey: publicKey },
      signal: AbortSignal.timeout(9000)
    });
    const body = await upstream.text();
    res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=90");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.status(upstream.status).send(body);
  } catch {
    return res.status(502).json({ error: "Subnet health indicators temporarily unavailable" });
  }
};