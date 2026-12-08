function compactHealthRow(row) {
  if (!row || !row.value || typeof row.value !== "object") return row;
  const value = { ...row.value };
  if (row.indicator === "owner_economics") {
    const points = Array.isArray(value.points) ? value.points : [];
    const extraAlpha = points.reduce((sum, point) => {
      const n = Number(point?.owner_uid_alpha ?? 0);
      return sum + (Number.isFinite(n) && n > 0 ? n : 0);
    }, 0);
    const extraShare = points.reduce((sum, point) => {
      const n = Number(point?.owner_attributed_share ?? 0);
      return sum + (Number.isFinite(n) && n > 0 ? n : 0);
    }, 0);
    const measured = points.some(point =>
      ["owner_uid_alpha", "owner_attributed_share", "owner_cut_alpha", "owner_validator_dividends_alpha"]
        .some(key => {
          const n = Number(point?.[key]);
          return Number.isFinite(n) && n > 0;
        })
    );
    value.health_compact = true;
    value.health_has_measured_owner_amount = measured;
    value.owner_extra_emission_detected = extraAlpha > 1e-12 || extraShare > 1e-12;
    value.owner_extra_emission_alpha_30d = extraAlpha;
    value.owner_extra_emission_share_sum_30d = extraShare;
    delete value.points;
    delete value.owner_uids;
  } else if (row.indicator === "emission_split") {
    const points = Array.isArray(value.points) ? value.points : [];
    value.health_compact = true;
    value.health_has_positive_emission_amount = points.some(point =>
      ["total_tao", "uid_alpha", "gamma_alpha", "miner_alpha", "owner_alpha", "validator_alpha", "burned_alpha", "removed_alpha"]
        .some(key => {
          const n = Number(point?.[key]);
          return Number.isFinite(n) && n > 0;
        })
    );
    delete value.points;
  } else if (row.indicator === "miners") {
    delete value.miners;
  } else if (row.indicator === "lock") {
    delete value.lock_entries;
  }
  return { ...row, value };
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Méthode non autorisée" });
  try {
    const netuid = req.query && req.query.netuid !== undefined ? String(req.query.netuid) : "";
    if (netuid && !/^\d{1,3}$/.test(netuid)) return res.status(400).json({ error: "netuid invalide" });
    const url = new URL("https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-health");
    if (netuid) url.searchParams.set("netuid", netuid);
    const upstream = await fetch(url.toString(), {
      headers: { accept: "application/json", apikey: "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen" },
      signal: AbortSignal.timeout(9000)
    });
    const raw = await upstream.text();
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=300, stale-if-error=86400");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (!upstream.ok) return res.status(upstream.status).send(raw);
    const payload = JSON.parse(raw);
    if (Array.isArray(payload.data)) payload.data = payload.data.map(compactHealthRow);
    const body = JSON.stringify(payload);
    res.setHeader("X-TaoZoom-Health-Compact", "1");
    res.setHeader("X-TaoZoom-Health-Original-Bytes", String(new TextEncoder().encode(raw).length));
    res.setHeader("X-TaoZoom-Health-Compact-Bytes", String(new TextEncoder().encode(body).length));
    return res.status(200).send(body);
  } catch (error) {
    res.setHeader("Cache-Control", "public, s-maxage=5, stale-while-revalidate=30, stale-if-error=86400");
    return res.status(503).json({ error: "Indicateurs partagés temporairement indisponibles", staleFallback: "Une réponse récente peut être conservée par le cache partagé." });
  }
};
