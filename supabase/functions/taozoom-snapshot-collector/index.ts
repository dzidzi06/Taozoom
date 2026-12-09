const jsonHeaders = { "Content-Type": "application/json" };

function countRows(value: any, depth = 0): number {
  if (Array.isArray(value)) return value.length;
  if (!value || typeof value !== "object" || depth > 6) return 1;
  if (typeof value.count === "number" && Number.isFinite(value.count)) return value.count;
  for (const key of ["data", "results", "items", "subnets", "pools", "emissions"]) {
    if (Array.isArray(value[key])) return value[key].length;
  }
  for (const key of ["data", "result", "payload"]) {
    if (value[key] && typeof value[key] === "object") return countRows(value[key], depth + 1);
  }
  return 1;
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
  try {
    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!supabaseUrl || !serviceKey || token.length < 32) {
      return Response.json({ error: "Snapshot collector authentication unavailable" }, { status: 503 });
    }

    if (!(await isValidCollectorToken(token))) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const now = new Date();
    const wideDatasets = [
      { dataset: "subnet_metrics", path: "/subnets/latest", minutes: 240 },
      { dataset: "subnet_pools", path: "/subnet-pools/latest", minutes: 240 },
      { dataset: "subnet_emissions", path: "/subnet-emissions/latest", minutes: 240 },
    ];
    const results: any[] = [];
    const errors: string[] = [];
    let snapshotState: any = { datasets: {} };
    try {
      const stateResponse = await fetch(
        supabaseUrl + "/rest/v1/taozoom_collector_state?key=eq.market_snapshot_collector&select=value&limit=1",
        {
          headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, Accept: "application/json" },
          signal: AbortSignal.timeout(8000),
        },
      );
      if (!stateResponse.ok) throw new Error("Database monitor read HTTP " + stateResponse.status);
      const stateRows = await stateResponse.json();
      if (Array.isArray(stateRows) && stateRows[0]?.value && typeof stateRows[0].value === "object") {
        snapshotState = stateRows[0].value;
      }
    } catch (error) {
      errors.push("monitor state read: " + String(error).slice(0, 120));
    }
    let wideSnapshot = body?.mode === "full";

    // Use the real persisted freshness, not a wall-clock window that can miss
    // the configured cron minute. If the read fails, force a refresh attempt.
    if (!wideSnapshot) {
      try {
        const latestResponse = await fetch(
          supabaseUrl + "/rest/v1/taozoom_market_snapshots?dataset=in.(subnet_metrics,subnet_pools,subnet_emissions)&select=dataset,snapshot_slot&order=snapshot_slot.desc&limit=12",
          {
            headers: {
              apikey: serviceKey,
              Authorization: "Bearer " + serviceKey,
              Accept: "application/json",
            },
            signal: AbortSignal.timeout(8000),
          },
        );
        if (!latestResponse.ok) throw new Error("Database freshness read HTTP " + latestResponse.status);
        const latestRows = await latestResponse.json();
        const latestByDataset = new Map<string, number>();
        for (const row of Array.isArray(latestRows) ? latestRows : []) {
          if (!latestByDataset.has(row.dataset)) {
            latestByDataset.set(row.dataset, Date.parse(row.snapshot_slot));
          }
        }
        wideSnapshot = wideDatasets.some((item) => {
          const lastSlot = latestByDataset.get(item.dataset);
          return !Number.isFinite(lastSlot) || now.getTime() - Number(lastSlot) >= item.minutes * 60_000;
        });
      } catch (error) {
        wideSnapshot = true;
        errors.push("Vérification de fraîcheur des instantanés impossible : " + String(error).slice(0, 140));
      }
    }

    const datasets = [
      { dataset: "tao_price", path: "/tao/price/latest", minutes: 15 },
      ...(wideSnapshot ? wideDatasets : []),
    ];
    for (const item of datasets) {
      try {
        const origins = [
          { label: "api.tao.com-direct", url: "https://api.tao.com/data/v1" + item.path, proxy: false },
          { label: "taozoom-production-proxy", url: "https://taozoom.vercel.app/api/data?path=" + encodeURIComponent(item.path), proxy: true },
          { label: "taozoom-preview-proxy", url: "https://taozoom-git-health-candidate-belgasmiramzi-1400.vercel.app/api/data?path=" + encodeURIComponent(item.path), proxy: true },
        ];
        let response: Response | null = null;
        let selectedSource = "";
        let responseAgeMs = 0;
        let originError = "";
        for (const origin of origins) {
          try {
            const candidate = await fetch(origin.url, {
              headers: { Accept: "application/json" },
              signal: AbortSignal.timeout(12000),
            });
            if (!candidate.ok) {
              originError = origin.label + " HTTP " + candidate.status;
              continue;
            }
            const rawAgeHeader = candidate.headers.get("age");
            const ageHeader = rawAgeHeader === null ? NaN : Number(rawAgeHeader);
            const dateHeader = Date.parse(candidate.headers.get("date") || "");
            const ageMs = Number.isFinite(ageHeader) && ageHeader >= 0
              ? ageHeader * 1000
              : Number.isFinite(dateHeader) ? Math.max(0, Date.now() - dateHeader) : 0;
            const cacheState = (candidate.headers.get("x-vercel-cache") || "").toUpperCase();
            if (origin.proxy && (cacheState === "STALE" || ageMs > item.minutes * 60_000)) {
              originError = origin.label + " cache trop ancien (" + Math.round(ageMs / 1000) + "s)";
              continue;
            }
            response = candidate;
            selectedSource = origin.label;
            responseAgeMs = ageMs;
            break;
          } catch (error) {
            originError = origin.label + ": " + String(error).slice(0, 100);
          }
        }
        if (!response) throw new Error("Source primaire et replis indisponibles ou périmés : " + originError);
        const observedAt = new Date(Math.max(0, now.getTime() - responseAgeMs));
        const text = await response.text();
        if (!text || text.length > 2_000_000) throw new Error("Empty or oversized payload");
        const payload = JSON.parse(text);
        if (!payload || typeof payload !== "object" || (!Array.isArray(payload) && Object.keys(payload).length === 0) || payload.error) {
          throw new Error("Payload is empty or reports an error");
        }
        const slotMs = item.minutes * 60_000;
        const slot = new Date(Math.floor(observedAt.getTime() / slotMs) * slotMs).toISOString();
        const insert = await fetch(supabaseUrl + "/rest/v1/taozoom_market_snapshots?on_conflict=dataset,snapshot_slot", {
          method: "POST",
          headers: {
            apikey: serviceKey,
            ...jsonHeaders,
            Prefer: "resolution=ignore-duplicates,return=minimal",
          },
          body: JSON.stringify({
            dataset: item.dataset,
            snapshot_slot: slot,
            captured_at: observedAt.toISOString(),
            row_count: countRows(payload),
            payload,
          }),
          signal: AbortSignal.timeout(12000),
        });
        if (!insert.ok) throw new Error("Database HTTP " + insert.status + ": " + (await insert.text()).slice(0, 180));
        results.push({ dataset: item.dataset, slot, captured_at: observedAt.toISOString(), rows: countRows(payload), bytes: text.length, source: selectedSource, source_age_seconds: Math.round(responseAgeMs / 1000) });
      } catch (error) {
        errors.push(item.dataset + ": " + String(error).slice(0, 180));
      }
    }

    // Keep 90 days of central market history; cleanup runs only on the four-hour pass.
    let pruned = 0;
    if (wideSnapshot) {
      const cutoff = new Date(now.getTime() - 90 * 86400_000).toISOString();
      const cleanup = await fetch(supabaseUrl + "/rest/v1/taozoom_market_snapshots?captured_at=lt." + encodeURIComponent(cutoff), {
        method: "DELETE",
        headers: { apikey: serviceKey, Prefer: "return=representation" },
        signal: AbortSignal.timeout(12000),
      });
      if (cleanup.ok) {
        const removed = await cleanup.json().catch(() => []);
        pruned = Array.isArray(removed) ? removed.length : 0;
      } else {
        errors.push("retention cleanup: HTTP " + cleanup.status);
      }
    }

    // Persist per-dataset attempts and successes so a green Cron enqueue cannot
    // hide a failed or stalled market dataset.
    const datasetState = { ...(snapshotState.datasets || {}) };
    for (const item of datasets) {
      const previous = datasetState[item.dataset] || {};
      const saved = results.find((row) => row.dataset === item.dataset);
      const failure = errors.find((message) => message.startsWith(item.dataset + ":"));
      if (saved) {
        datasetState[item.dataset] = {
          ...previous,
          last_attempt_at: now.toISOString(),
          last_success_at: saved.captured_at,
          snapshot_slot: saved.slot,
          source: saved.source,
          source_age_seconds: saved.source_age_seconds,
          rows: saved.rows,
          last_error: null,
        };
      } else {
        datasetState[item.dataset] = {
          ...previous,
          last_attempt_at: now.toISOString(),
          last_error: failure || "Collecte non confirmée",
        };
      }
    }
    const collectorStatus = errors.length ? (results.length ? "partial" : "failed") : "success";
    const nextState = {
      ...snapshotState,
      last_run_at: now.toISOString(),
      last_status: collectorStatus,
      last_errors: errors.slice(0, 12),
      datasets: datasetState,
    };
    try {
      const stateWrite = await fetch(supabaseUrl + "/rest/v1/taozoom_collector_state?on_conflict=key", {
        method: "POST",
        headers: {
          apikey: serviceKey,
          Authorization: "Bearer " + serviceKey,
          ...jsonHeaders,
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify({ key: "market_snapshot_collector", value: nextState, updated_at: now.toISOString() }),
        signal: AbortSignal.timeout(8000),
      });
      if (!stateWrite.ok) throw new Error("Database monitor write HTTP " + stateWrite.status);
    } catch (error) {
      errors.push("monitor state write: " + String(error).slice(0, 120));
    }

    const finalStatus = errors.length ? (results.length ? "partial" : "failed") : collectorStatus;
    return Response.json({
      ok: results.length > 0,
      status: finalStatus,
      captured_at: now.toISOString(),
      saved: results,
      pruned,
      errors,
    }, { status: results.length ? 200 : 502 });
  } catch (error) {
    return Response.json({ error: "Snapshot collector failed", detail: String(error).slice(0, 240) }, { status: 500 });
  }
});
