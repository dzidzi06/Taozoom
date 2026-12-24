async function mergePreviewBurnCache(payload, netuidFilter) {
  if (process.env.VERCEL_ENV !== "preview" || !payload || !Array.isArray(payload.data)) return payload;
  try {
    const endpoint = "https://pathzbfbsgztwgdhkvxp.supabase.co/rest/v1/taozoom_burn_cache?select=netuid,subnet_name,status,event_count_30d,value,source,verified_at,cache_expires_at,updated_at";
    const response = await fetch(endpoint, { headers: { accept: "application/json", apikey: "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen" }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) return payload;
    const rows = await response.json();
    const selected = (Array.isArray(rows) ? rows : []).filter(row => !netuidFilter || Number(row.netuid) === Number(netuidFilter));
    if (!selected.length) return payload;
    const byNetuid = new Set(selected.map(row => Number(row.netuid)));
    payload.data = payload.data.filter(row => row.indicator !== "burn" || !byNetuid.has(Number(row.netuid)));
    for (const row of selected) payload.data.push({
      netuid: Number(row.netuid), indicator: "burn", status: row.status,
      value: { ...(row.value || {}), event_count_30d: Number(row.event_count_30d), coverage: row.value?.coverage || "complete",
        stale: row.status === "unknown" || row.cache_expires_at <= new Date().toISOString() },
      source: row.source, verified_at: row.verified_at, updated_at: row.updated_at
    });
  } catch (_) {}
  return payload;
}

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
    if (payload.mode !== "fast-live" || !Array.isArray(payload.data) || !payload.data.length) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(502).json({ error: "Réponse Santé live incomplète" });
    }
    payload = await mergePreviewBurnCache(payload, "");
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120, stale-if-error=300");
    res.setHeader("X-TaoZoom-Health-Source", "supabase-live-fast");
    return res.status(200).json(payload);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Santé live temporairement indisponible" });
  }
};
