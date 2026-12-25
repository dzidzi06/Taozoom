import { classifySurfaceHealth } from "./surface-health-score.ts";

const jsonHeaders = { "Content-Type": "application/json" };

function findSurfaceRows(node: any, depth = 0): any[] {
  if (!node || depth > 7) return [];
  if (Array.isArray(node)) {
    if (node.some((row: any) => row && typeof row === "object" && typeof row.status === "string")) return node;
    for (const item of node) {
      const found = findSurfaceRows(item, depth + 1);
      if (found.length) return found;
    }
    return [];
  }
  if (typeof node === "object") {
    for (const key of ["data", "surfaces", "results", "items", "health", "records", "_embedded"]) {
      if (node[key] !== undefined) {
        const found = findSurfaceRows(node[key], depth + 1);
        if (found.length) return found;
      }
    }
    for (const value of Object.values(node)) {
      const found = findSurfaceRows(value, depth + 1);
      if (found.length) return found;
    }
  }
  return [];
}

async function fetchJson(url: string) {
  const response = await fetch(url, {
    headers: { accept: "application/json", "User-Agent": "TaoZoom-surface-health/1.0" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return await response.json();
}

const COLLECTOR_TOKEN_SHA256 = "0151eddbcaf3b64ca1d220499476c17086587b1cab2a78be8c1b5bc7cb317c42";
async function isValidCollectorToken(candidate: string): Promise<boolean> {
  if (typeof candidate !== "string" || candidate.length !== 64) return false;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(candidate)));
  let difference = 0;
  for (let i = 0; i < digest.length; i++) {
    const byte = digest[i].toString(16).padStart(2, "0");
    difference |= byte.charCodeAt(0) ^ COLLECTOR_TOKEN_SHA256.charCodeAt(i * 2);
    difference |= byte.charCodeAt(1) ^ COLLECTOR_TOKEN_SHA256.charCodeAt(i * 2 + 1);
  }
  return difference === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return Response.json({ error: "Method not allowed" }, { status: 405 });
  let runId: number | null = null;
  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const secretKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !secretKey || token.length < 32) return Response.json({ error: "Collector authentication unavailable" }, { status: 503 });

    if (!(await isValidCollectorToken(token))) return Response.json({ error: "Unauthorized" }, { status: 401 });

    const db = async (path: string, init: RequestInit = {}) => {
      const response = await fetch(url + "/rest/v1/" + path, {
        ...init,
        headers: { apikey: secretKey, "Content-Type": "application/json", ...(init.headers || {}) },
        signal: init.signal || AbortSignal.timeout(12000),
      });
      const text = await response.text();
      if (!response.ok) throw new Error("Database " + response.status + ": " + text.slice(0, 180));
      return text ? JSON.parse(text) : null;
    };

    const started = await db("taozoom_collector_runs", {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ status: "running", netuid: null }),
    });
    runId = Array.isArray(started) && started[0]?.id ? Number(started[0].id) : null;

    const netRows = await db("taozoom_health_current?indicator=eq.lock&select=netuid&order=netuid.asc");
    const netuids = [...new Set<number>((netRows || []).map((r: any) => Number(r.netuid)).filter((n: number) => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b);
    const previous = await db("taozoom_health_current?indicator=eq.api&select=netuid,status,value");
    const previousByNetuid = new Map((previous || []).map((r: any) => [Number(r.netuid), r]));
    const now = new Date().toISOString();
    const results: any[] = [];
    const errors: string[] = [];
    let cursor = 0;

    async function worker() {
      while (cursor < netuids.length) {
        const id = netuids[cursor++];
        try {
          const payload = await fetchJson("https://api.metagraph.sh/api/v1/subnets/" + id + "/health?limit=1000");
          const surfaces = findSurfaceRows(payload);
          const known = surfaces.filter((row: any) => ["ok", "degraded", "failed"].includes(String(row.status || "").toLowerCase()));
          const ok = known.filter((row: any) => String(row.status).toLowerCase() === "ok").length;
          const degraded = known.filter((row: any) => String(row.status).toLowerCase() === "degraded").length;
          const failed = known.filter((row: any) => String(row.status).toLowerCase() === "failed").length;
          const kinds = [...new Set(surfaces.map((row: any) => String(row.kind || row.surface_kind || row.type || row.surface?.kind || row.service_kind || "surface inconnue")))];
          const lastChecked = surfaces.map((row: any) => row.last_checked_at || row.checked_at || row.observed_at || row.probed_at).filter(Boolean).sort().slice(-1)[0] || now;
          const previousRow: any = previousByNetuid.get(id);
          const previousValue = previousRow?.value && typeof previousRow.value === "object" ? previousRow.value : {};
          // This sweep measures interface availability only. Preserve the identity
          // registry fields written by taozoom-collector instead of erasing them.
          const ageDays = Number(previousValue.subnet_age_days);
          const registryChecks = Number(previousValue.identity_registry_checks);
          const absenceConfirmed = previousValue.absence_confirmed === true &&
            Number.isFinite(ageDays) && ageDays >= 30 &&
            Number.isFinite(registryChecks) && registryChecks >= 3 &&
            previousValue.bittensor_identity_checked === true;
          const websiteDeclared = previousValue.website_declared === true;
          const allSurfacesFailed = known.length > 0 && failed >= known.length;
          const priorFailureSince = Date.parse(String(previousValue.all_surfaces_failed_since_at || ""));
          const failureSinceAt = allSurfacesFailed
            ? (Number.isFinite(priorFailureSince) ? new Date(priorFailureSince).toISOString() : now)
            : null;
          const failureDays = failureSinceAt
            ? Math.max(0, (Date.parse(now) - Date.parse(failureSinceAt)) / 86400000)
            : 0;
          const classification = classifySurfaceHealth({
            absenceConfirmed, websiteDeclared, failureDays,
            surfacesTotal: surfaces.length, surfacesVerified: known.length,
            ok, degraded, failed
          });
          const status = classification.status;
          const detail = classification.detail;
          results.push({
            netuid: id, indicator: "api", status,
            value: {
              ...previousValue,
              detail,
              absence_confirmed: absenceConfirmed,
              website_declared: previousValue.website_declared ?? null,
              website_url: previousValue.website_url ?? null,
              subnet_age_days: previousValue.subnet_age_days ?? null,
              identity_registry_checks: previousValue.identity_registry_checks ?? null,
              all_surfaces_failed_since_at: failureSinceAt,
              all_surfaces_failed_days: failureDays,
              surfaces_total: surfaces.length, surfaces_verified: known.length,
              surfaces_ok: ok, surfaces_degraded: degraded, surfaces_failed: failed,
              kinds, measured_as: "availability_only", probe_source: "Metagraphed · sondes publiques ~15 min"
            },
            source: "Metagraphed public health API + identité officielle préservée",
            observed_at: now, verified_at: lastChecked, updated_at: now
          });
        } catch (e) {
          errors.push("SN " + id + ": " + String(e).slice(0, 120));
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(8, netuids.length) }, () => worker()));

    const history = results.filter((row: any) => {
      const old: any = previousByNetuid.get(row.netuid);
      return !old || old.status !== row.status || JSON.stringify(old.value) !== JSON.stringify(row.value);
    }).map((row: any) => ({
      netuid: row.netuid, indicator: row.indicator, status: row.status,
      value: row.value, source: row.source, observed_at: row.observed_at,
    }));

    if (results.length) await db("taozoom_health_current?on_conflict=netuid,indicator", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(results),
    });
    if (history.length) await db("taozoom_health_history", {
      method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify(history),
    });

    const status = errors.length ? (results.length ? "partial" : "failed") : "success";
    if (runId !== null) await db("taozoom_collector_runs?id=eq." + runId, {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ finished_at: now, records_saved: results.length, errors, status }),
    });
    return Response.json({ ok: true, subnets: netuids.length, updated: results.length, history_rows: history.length, errors: errors.length, status });
  } catch (error) {
    const message = String(error).slice(0, 300);
    if (runId !== null) {
      try {
        const url = Deno.env.get("SUPABASE_URL") ?? "";
        const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
        const secret = keys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
        await fetch(url + "/rest/v1/taozoom_collector_runs?id=eq." + runId, {
          method: "PATCH", headers: { apikey: secret, "Content-Type": "application/json" },
          body: JSON.stringify({ finished_at: new Date().toISOString(), records_saved: 0, errors: [message], status: "failed" }),
        });
      } catch (_) {}
    }
    return Response.json({ ok: false, error: "Surface health sweep failed", detail: message }, { status: 500 });
  }
});