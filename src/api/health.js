const HEALTH_VALUE_FIELDS = {
  github: ["detail", "repository", "commits_30d", "commits_7d", "last_refresh_error"],
  x: ["detail", "absence_confirmed", "handle", "username", "account", "account_handle", "x_handle", "x_handles", "account_url", "account_verified", "account_source_url", "posts_30d", "last_post_at", "last_refresh_error"],
  api: ["detail", "surfaces_total", "surfaces_ok", "surfaces_failed", "surfaces_verified", "last_refresh_error"],
  owner: ["detail", "owner_coldkey", "owner_pct", "owner_rank", "holders_count", "top5_pct", "top10_pct", "top20_pct", "percentage_basis", "threshold_defined", "thresholds", "last_refresh_error"],
  lock: ["detail", "owner_coldkey", "owner_hotkey", "owner_cut_auto_lock_enabled", "owner_auto_lock_enabled", "owner_lock_decaying", "owner_locked_ratio_pct", "owner_locked_alpha", "owner_total_alpha", "locks_known", "ratio_basis", "as_of_block", "last_verified_at", "last_refresh_error"],
  miners: ["detail", "rewarded_miners", "miner_count", "coldkeys_with_positive_incentive", "total_neurons", "rewarded_neurons", "complete", "coldkey_coverage", "last_refresh_error"],
  burn: ["detail", "coverage", "field_coverage", "missing_fields", "stale", "alpha_burn_30d", "buybacks_30d", "buyback_alpha_30d", "buyback_tao_30d", "buyback_tao_30d_rao", "owner_pool_buys_tao_30d", "owner_pool_buys_alpha_30d", "data_time", "last_refresh_error"],
  owner_economics: ["detail", "coverage_complete_30d", "health_has_measured_owner_amount", "owner_extra_emission_detected", "owner_extra_emission_alpha_30d", "owner_extra_emission_share_sum_30d", "last_refresh_error"],
  emission_split: ["detail", "complete_windows", "windows", "health_has_positive_emission_amount", "last_refresh_error"]
};

function compactHealthRow(row) {
  if (!row || !row.value || typeof row.value !== "object") return row;
  const value = { ...row.value };
  if (row.indicator === "owner_economics") {
    const points = Array.isArray(value.points) ? value.points : [];
    const extraAlpha = typeof value.owner_extra_emission_alpha_30d === "number"
      ? value.owner_extra_emission_alpha_30d
      : points.reduce((sum, point) => {
          const n = Number(point?.owner_uid_alpha ?? 0);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
    const extraShare = typeof value.owner_extra_emission_share_sum_30d === "number"
      ? value.owner_extra_emission_share_sum_30d
      : points.reduce((sum, point) => {
          const n = Number(point?.owner_attributed_share ?? 0);
          return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
    const measured = typeof value.health_has_measured_owner_amount === "boolean"
      ? value.health_has_measured_owner_amount
      : points.some(point =>
          ["owner_uid_alpha", "owner_attributed_share", "owner_cut_alpha", "owner_validator_dividends_alpha"]
            .some(key => {
              const n = Number(point?.[key]);
              return Number.isFinite(n) && n > 0;
            })
        );
    value.health_has_measured_owner_amount = measured;
    value.owner_extra_emission_detected = extraAlpha > 1e-12 || extraShare > 1e-12;
    value.owner_extra_emission_alpha_30d = extraAlpha;
    value.owner_extra_emission_share_sum_30d = extraShare;
  } else if (row.indicator === "emission_split") {
    const points = Array.isArray(value.points) ? value.points : [];
    value.health_has_positive_emission_amount = typeof value.health_has_positive_emission_amount === "boolean"
      ? value.health_has_positive_emission_amount
      : points.some(point =>
          ["total_tao", "uid_alpha", "gamma_alpha", "miner_alpha", "owner_alpha", "validator_alpha", "burned_alpha", "removed_alpha"]
            .some(key => {
              const n = Number(point?.[key]);
              return Number.isFinite(n) && n > 0;
            })
        );
  }
  const fields = HEALTH_VALUE_FIELDS[row.indicator];
  if (!fields) return row;
  const compact = {};
  for (const key of fields) {
    if (Object.prototype.hasOwnProperty.call(value, key)) compact[key] = value[key];
  }
  return { ...row, value: compact };
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Méthode non autorisée" });
  try {
    const netuid = req.query && req.query.netuid !== undefined ? String(req.query.netuid) : "";
    if (netuid && !/^\d{1,3}$/.test(netuid)) return res.status(400).json({ error: "netuid invalide" });
    const url = new URL("https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-health");
    if (netuid) url.searchParams.set("netuid", netuid);
    if (req.query && String(req.query.detail || "") === "1") url.searchParams.set("detail", "1");
    const upstream = await fetch(url.toString(), {
      headers: { accept: "application/json", apikey: "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen" },
      signal: AbortSignal.timeout(9000)
    });
    const raw = await upstream.text();
    res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    if (!upstream.ok) return res.status(upstream.status).send(raw);
    const payload = JSON.parse(raw);
    if (Array.isArray(payload.data)) payload.data = payload.data.map(compactHealthRow);
    const body = JSON.stringify(payload);
    res.setHeader("X-TaoZoom-Health-Compact", "1");
    res.setHeader("X-TaoZoom-Health-Original-Chars", String(raw.length));
    res.setHeader("X-TaoZoom-Health-Compact-Chars", String(body.length));
    return res.status(200).send(body);
  } catch (error) {
    res.setHeader("Cache-Control", "public, s-maxage=5, stale-while-revalidate=30, stale-if-error=86400");
    return res.status(503).json({ error: "Indicateurs partagés temporairement indisponibles", staleFallback: "Une réponse récente peut être conservée par le cache partagé." });
  }
};
