const HEALTH_VALUE_FIELDS = {
  github: ["detail", "absence_confirmed", "subnet_age_days", "identity_registry_checks", "repository", "commits_30d", "commits_7d", "last_refresh_error"],
  api: ["detail", "absence_confirmed", "website_declared", "website_url", "subnet_age_days", "identity_registry_checks", "surfaces_total", "surfaces_ok", "surfaces_failed", "surfaces_verified", "last_refresh_error"],
  owner: ["detail", "owner_coldkey", "owner_pct", "owner_rank", "holders_count", "top5_pct", "top10_pct", "top20_pct", "percentage_basis", "threshold_defined", "thresholds", "last_refresh_error"],
  lock: ["detail", "owner_coldkey", "owner_hotkey", "owner_cut_auto_lock_enabled", "owner_auto_lock_enabled", "owner_lock_decaying", "owner_locked_ratio_pct", "owner_locked_alpha", "owner_total_alpha", "locks_known", "ratio_basis", "as_of_block", "last_verified_at", "last_refresh_error"],
  miners: ["detail", "rewarded_miners", "miner_count", "miners", "distinct_rewarded_coldkeys", "coldkeys_with_positive_incentive", "total_neurons", "rewarded_neurons", "complete", "coldkey_coverage", "last_refresh_error"],
  burn: ["detail", "coverage", "field_coverage", "missing_fields", "stale", "alpha_burn_30d", "buybacks_30d", "buyback_alpha_30d", "buyback_tao_30d", "buyback_tao_30d_rao", "owner_pool_buys_tao_30d", "owner_pool_buys_alpha_30d", "data_time", "last_refresh_error"],
  owner_economics: ["detail", "coverage_complete_30d", "health_has_measured_owner_amount", "owner_extra_emission_detected", "owner_extra_emission_alpha_30d", "owner_extra_emission_share_sum_30d", "last_refresh_error"],
  emission_split: ["detail", "complete_windows", "windows", "health_has_positive_emission_amount", "last_refresh_error"]
};

function compactHealthRow(row) {
  if (!row || !row.value || typeof row.value !== "object") return row;
  const value = { ...row.value };
  if (row.indicator === "owner_economics") {
    const points = Array.isArray(value.points) ? value.points : [];
    const extraAlpha = typeof value.owner_extra_emission_alpha_30d === "number" ? value.owner_extra_emission_alpha_30d : points.reduce((sum, point) => { const n = Number(point?.owner_uid_alpha ?? 0); return sum + (Number.isFinite(n) && n > 0 ? n : 0); }, 0);
    const extraShare = typeof value.owner_extra_emission_share_sum_30d === "number" ? value.owner_extra_emission_share_sum_30d : points.reduce((sum, point) => { const n = Number(point?.owner_attributed_share ?? 0); return sum + (Number.isFinite(n) && n > 0 ? n : 0); }, 0);
    const measured = typeof value.health_has_measured_owner_amount === "boolean" ? value.health_has_measured_owner_amount : points.some(point => ["owner_uid_alpha", "owner_attributed_share", "owner_cut_alpha", "owner_validator_dividends_alpha"].some(key => { const n = Number(point?.[key]); return Number.isFinite(n) && n > 0; }));
    value.health_has_measured_owner_amount = measured;
    value.owner_extra_emission_detected = extraAlpha > 1e-12 || extraShare > 1e-12;
    value.owner_extra_emission_alpha_30d = extraAlpha;
    value.owner_extra_emission_share_sum_30d = extraShare;
  } else if (row.indicator === "emission_split") {
    const points = Array.isArray(value.points) ? value.points : [];
    value.health_has_positive_emission_amount = typeof value.health_has_positive_emission_amount === "boolean" ? value.health_has_positive_emission_amount : points.some(point => ["total_tao", "uid_alpha", "gamma_alpha", "miner_alpha", "owner_alpha", "validator_alpha", "burned_alpha", "removed_alpha"].some(key => { const n = Number(point?.[key]); return Number.isFinite(n) && n > 0; }));
  }
  const fields = HEALTH_VALUE_FIELDS[row.indicator];
  if (!fields) return row;
  const compact = {};
  for (const key of fields) if (Object.prototype.hasOwnProperty.call(value, key)) compact[key] = value[key];
  return { ...row, value: compact };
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
    const originalChars = body.length;
    payload.data = payload.data.map(compactHealthRow);
    const compactBody = JSON.stringify(payload);
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=120, stale-if-error=300");
    res.setHeader("X-TaoZoom-Health-Source", "supabase-live-fast");
    res.setHeader("X-TaoZoom-Health-Compact", "1");
    res.setHeader("X-TaoZoom-Health-Original-Chars", String(originalChars));
    res.setHeader("X-TaoZoom-Health-Compact-Chars", String(compactBody.length));
    return res.status(200).send(compactBody);
  } catch (error) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(503).json({ error: "Santé live temporairement indisponible" });
  }
};
