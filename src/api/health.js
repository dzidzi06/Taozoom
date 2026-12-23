const HEALTH_VALUE_FIELDS = {
  github: ["detail", "absence_confirmed", "subnet_age_days", "identity_registry_checks", "bittensor_identity_checked", "bittensor_has_github_link", "bittensor_has_x_link", "bittensor_has_website_link", "repository", "commits_30d", "commits_7d", "last_refresh_error"],
  x: ["detail", "absence_confirmed", "subnet_age_days", "identity_registry_checks", "bittensor_identity_checked", "bittensor_has_x_link", "handle", "username", "account", "account_handle", "x_handle", "x_handles", "account_url", "account_verified", "account_source_url", "posts_30d", "last_post_at", "last_refresh_error"],
  api: ["detail", "absence_confirmed", "website_declared", "website_url", "subnet_age_days", "identity_registry_checks", "bittensor_identity_checked", "bittensor_has_github_link", "bittensor_has_x_link", "bittensor_has_website_link", "surfaces_total", "surfaces_ok", "surfaces_failed", "surfaces_verified", "website_reachable", "website_verified_at", "last_refresh_error"],
  owner: ["detail", "owner_coldkey", "owner_pct", "owner_rank", "holders_count", "top5_pct", "top10_pct", "top20_pct", "percentage_basis", "threshold_defined", "thresholds", "last_refresh_error"],
  lock: ["detail", "owner_coldkey", "owner_hotkey", "owner_cut_auto_lock_enabled", "owner_auto_lock_enabled", "owner_lock_decaying", "owner_locked_ratio_pct", "owner_locked_alpha", "owner_total_alpha", "lock_entries", "locks_known", "ratio_basis", "as_of_block", "last_verified_at", "last_refresh_error"],
  miners: ["detail", "rewarded_miners", "miner_count", "miners", "distinct_rewarded_coldkeys", "coldkeys_with_positive_incentive", "total_neurons", "rewarded_neurons", "complete", "coldkey_coverage", "last_refresh_error"],
  burn: ["detail", "coverage", "field_coverage", "missing_fields", "stale", "alpha_burn_30d", "buybacks_30d", "buyback_alpha_30d", "buyback_tao_30d", "buyback_tao_30d_rao", "owner_pool_buys_tao_30d", "owner_pool_buys_alpha_30d", "data_time", "last_refresh_error"],
  owner_economics: ["detail", "coverage_complete_30d", "health_has_measured_owner_amount", "owner_extra_emission_detected", "owner_extra_emission_alpha_30d", "owner_extra_emission_share_sum_30d", "last_refresh_error"],
  emission_split: ["detail", "complete_windows", "windows", "health_has_positive_emission_amount", "last_refresh_error"],
  delivery: ["detail", "complete", "score", "publications", "launches", "partnerships", "points", "window_days", "search_successes", "search_total", "last_attempt_at", "last_error"]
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

const BACKUP_SHARDS = [
  "health-current-001-016.json", "health-current-017-032.json", "health-current-033-048.json",
  "health-current-049-064.json", "health-current-065-080.json", "health-current-081-096.json",
  "health-current-097-112.json", "health-current-113-128.json", "health-current-129-131.json"
];
let backupCache = null;
let backupCacheAt = 0;
async function loadRepositoryBackup() {
  if (backupCache && Date.now() - backupCacheAt < 15 * 60 * 1000) return backupCache;
  const base = "https://raw.githubusercontent.com/dzidzi06/Taozoom/smart-money-probe/supabase/backup/data/";
  const parts = await Promise.all(BACKUP_SHARDS.map(async name => {
    const response = await fetch(base + name, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error("Backup unavailable: " + name);
    return response.json();
  }));
  const rows = parts.flatMap(part => Array.isArray(part.rows) ? part.rows : []);
  if (!rows.length) throw new Error("Empty repository health backup");
  const exportedAt = parts.map(part => part.exported_at).filter(Boolean).sort().at(-1) || null;
  backupCache = { data: rows, backup: true, backup_exported_at: exportedAt };
  backupCacheAt = Date.now();
  return backupCache;
}

module.exports = async (req, res) => {
  if (req.method !== "GET") return res.status(405).json({ error: "Méthode non autorisée" });
  try {
    const netuid = req.query && req.query.netuid !== undefined ? String(req.query.netuid) : "";
    if (netuid && !/^\d{1,3}$/.test(netuid)) return res.status(400).json({ error: "netuid invalide" });
    const url = new URL("https://pathzbfbsgztwgdhkvxp.supabase.co/functions/v1/taozoom-health");
    if (netuid) url.searchParams.set("netuid", netuid);
    if (req.query && String(req.query.detail || "") === "1") url.searchParams.set("detail", "1");
    if (!netuid) url.searchParams.set("fast", "1");
    let livePayload = null;
    try {
      const upstream = await fetch(url.toString(), { headers: { accept: "application/json", apikey: "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen" }, signal: AbortSignal.timeout(9000) });
      if (upstream.ok) {
        const payload = await upstream.json();
        if (Array.isArray(payload.data) && payload.data.length) livePayload = payload;
      }
    } catch (liveError) {
      // Continue to the repository snapshot if Supabase is unreachable or times out.
    }
    if (livePayload) {
      // Vérification du site officiel uniquement sur une fiche détaillée (un subnet),
      // jamais sur le chargement global des 142 subnets.
      if (netuid && req.query && String(req.query.detail || "") === "1") {
        const apiRow = livePayload.data.find(row => Number(row.netuid) === Number(netuid) && row.indicator === "api");
        const value = apiRow && apiRow.value && typeof apiRow.value === "object" ? apiRow.value : null;
        const website = value && value.website_declared === true ? String(value.website_url || "").trim() : "";
        if (website) {
          try {
            const target = new URL(website);
            const host = target.hostname.toLowerCase();
            const safeProtocol = target.protocol === "https:";
            const safeHost = host && host !== "localhost" && !host.endsWith(".localhost") && !host.endsWith(".local") &&
              !/^127\\./.test(host) && !/^10\\./.test(host) && !/^192\\.168\\./.test(host) && !/^169\\.254\\./.test(host) &&
              !/^172\\.(1[6-9]|2[0-9]|3[01])\\./.test(host);
            if (safeProtocol && safeHost) {
              const probe = await fetch(target.toString(), { method: "GET", headers: { accept: "text/html,*/*", range: "bytes=0-0" }, redirect: "follow", signal: AbortSignal.timeout(4500) });
              value.website_reachable = probe.status >= 200 && probe.status < 400;
              value.website_verified_at = new Date().toISOString();
              const oldTotal = Number(value.surfaces_total) || 0;
              const oldOk = Number(value.surfaces_ok) || 0;
              const oldVerified = Number(value.surfaces_verified) || 0;
              value.surfaces_total = oldTotal + 1;
              value.surfaces_ok = oldOk + (value.website_reachable ? 1 : 0);
              value.surfaces_verified = oldVerified + 1;
              value.detail = (value.detail ? value.detail + " · " : "") + (value.website_reachable ? "site officiel accessible et vérifié" : "site officiel contrôlé mais indisponible");
            }
          } catch (probeError) {
            // Un échec réseau/timeout ne constitue pas une absence confirmée : garder le critère inconnu.
          }
        }
      }
      livePayload.data = livePayload.data.map(compactHealthRow);
      res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=1800, stale-if-error=86400");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      const body = JSON.stringify(livePayload);
      res.setHeader("X-TaoZoom-Health-Compact", "1");
      res.setHeader("X-TaoZoom-Health-Original-Chars", String(body.length));
      res.setHeader("X-TaoZoom-Health-Compact-Chars", String(body.length));
      return res.status(200).send(body);
    }
    const backup = await loadRepositoryBackup();
    const rows = backup.data.filter(row => !netuid || Number(row.netuid) === Number(netuid)).map(row => {
      const age = Date.parse(row.verified_at || row.updated_at || row.observed_at || "") || 0;
      return { ...compactHealthRow(row), backup_stale: true, backup_age_ms: age ? Math.max(0, Date.now() - age) : null };
    });
    // Historical backup rows must not remain in the CDN after the live Supabase source recovers.
    // Keep this emergency fallback briefly cacheable, but never let it mask fresh health data for hours.
    res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=30, stale-if-error=300");
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("X-TaoZoom-Health-Source", "repository-backup");
    return res.status(200).json({ data: rows, backup: true, backup_exported_at: backup.backup_exported_at, warning: "Sauvegarde historique utilisée : les statuts ne sont pas des mesures en temps réel." });
  } catch (error) {
    res.setHeader("Cache-Control", "public, s-maxage=5, stale-while-revalidate=30, stale-if-error=86400");
    return res.status(503).json({ error: "Indicateurs partagés temporairement indisponibles", staleFallback: "Une réponse récente peut être conservée par le cache partagé." });
  }
};
