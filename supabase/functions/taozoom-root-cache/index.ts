import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

const json = (body: unknown, status = 200, extra: Record<string,string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, ...extra } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const requestUrl = new URL(req.url);
  const historyMode = requestUrl.searchParams.get("history") === "1";
  const netuid = Number(requestUrl.searchParams.get("netuid"));
  if (!historyMode && (!Number.isInteger(netuid) || netuid < 1 || netuid > 999)) {
    return json({ error: "netuid must be an integer between 1 and 999" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
  const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!supabaseUrl || !serviceKey) return json({ error: "Cache service unavailable" }, 503);

  const db = async (path: string, init: RequestInit = {}) => {
    const response = await fetch(supabaseUrl + "/rest/v1/" + path, {
      ...init,
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey,
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(10000),
    });
    const text = await response.text();
    if (!response.ok) throw new Error("Database " + response.status + ": " + text.slice(0, 160));
    return text ? JSON.parse(text) : null;
  };

  if (historyMode) {
    const days = Math.max(1, Math.min(30, Number(requestUrl.searchParams.get("days")) || 7));
    try {
      const [history, validators] = await Promise.all([
        db("rpc/taozoom_root_history_summary", {
          method: "POST",
          body: JSON.stringify({ p_days: days }),
        }),
        db("rpc/taozoom_root_validator_flow_summary", {
          method: "POST",
          body: JSON.stringify({ p_days: days }),
        }),
      ]);
      return json({
        history: Array.isArray(history) ? history : [],
        validators: Array.isArray(validators) ? validators : [],
        days,
        source: "taozoom_root_funds_history",
      }, 200, {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      });
    } catch (error) {
      return json({ error: "Root Basket history unavailable", detail: String(error).slice(0, 160) }, 503);
    }
  }

  // Prefer one network-wide TaoSwap beta-basket snapshot for every subnet.
  // Cache it under netuid=0 so a dashboard opening 140 subnet rows makes one
  // upstream request, not 140 separate requests.
  try {
    const globalRows = await db("taozoom_root_funds_cache?netuid=eq.0&select=payload,source,captured_at,expires_at&limit=1");
    let global = Array.isArray(globalRows) ? globalRows[0] : null;
    const globalFresh = global?.source === "taoswap" &&
      Date.parse(global.expires_at || "") > Date.now() &&
      Array.isArray(global?.payload?.results);
    if (!globalFresh) {
      let ownsGlobalLock = false;
      try {
        const lock = await db("rpc/taozoom_root_cache_try_lock", {
          method: "POST", body: JSON.stringify({ p_netuid: 0, p_ttl_seconds: 45 })
        });
        ownsGlobalLock = lock === true;
      } catch (_) {}
      if (ownsGlobalLock) {
        try {
          const upstream = await fetch("https://api.taoswap.org/v1/beta-baskets/subnets/", {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(15000),
            cache: "no-store",
          });
          if (!upstream.ok) {
            const retryAfter = upstream.headers.get("Retry-After");
            throw new Error("TaoSwap beta-baskets/subnets HTTP " + upstream.status +
              (retryAfter ? " · Retry-After " + retryAfter : ""));
          }
          const snapshot = await upstream.json();
          if (!Array.isArray(snapshot?.results) || !snapshot?.meta ||
              !Number.isFinite(Number(snapshot.meta.funds)) ||
              !Number.isFinite(Number(snapshot.meta.total_nav_tao))) {
            throw new Error("TaoSwap beta-baskets/subnets returned an incomplete snapshot");
          }
          const capturedAt = new Date().toISOString();
          const expiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
          await db("taozoom_root_funds_cache?on_conflict=netuid", {
            method: "POST",
            headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify({
              netuid: 0, payload: snapshot, source: "taoswap",
              captured_at: capturedAt, expires_at: expiresAt, last_error: null, updated_at: capturedAt
            })
          });
          global = { payload: snapshot, source: "taoswap", captured_at: capturedAt, expires_at: expiresAt };
        } finally {
          try {
            await db("rpc/taozoom_root_cache_release_lock", {
              method: "POST", body: JSON.stringify({ p_netuid: 0 })
            });
          } catch (_) {}
        }
      } else if (global?.payload && Array.isArray(global.payload.results)) {
        // Serve the last complete snapshot while another request refreshes it.
      } else {
        // Another request is populating the single network snapshot. Do not
        // fall through to the legacy per-subnet Bittensor.ai route: that would
        // turn a page load into dozens of duplicate upstream requests.
        return json({ error: "TaoSwap root basket snapshot refresh in progress", retry_after_seconds: 5 }, 503, {
          "Retry-After": "5",
          "Cache-Control": "no-store",
        });
      }
    }

    if (global?.payload && Array.isArray(global.payload.results)) {
      const row = global.payload.results.find((item: any) => Number(item?.netuid) === netuid);
      const topFunds = Array.isArray(row?.top_funds) ? row.top_funds : [];
      const data = topFunds.map((fund: any) => ({
        hotkey: fund?.hotkey || null,
        owner_name: fund?.identity?.name || null,
        alpha_rao: null,
        realizable_tao_rao: Number.isFinite(Number(fund?.realizable_tao))
          ? String(Math.round(Number(fund.realizable_tao) * 1e9)) : null,
        spot_tao_rao: null,
        share_pct: Number.isFinite(Number(fund?.share_pct)) ? Number(fund.share_pct) : null,
      }));
      const realizableRao = row && Number.isFinite(Number(row.realizable_tao))
        ? String(Math.round(Number(row.realizable_tao) * 1e9)) : "0";
      const payload = {
        ok: true,
        netuid,
        data,
        meta: {
          totals: {
            realizable_tao_rao: realizableRao,
            spot_tao_rao: null,
            fund_count: Number(row?.funds || 0),
          },
          taoswap: {
            subnet_name: row?.subnet_name ?? null,
            symbol: row?.symbol ?? null,
            alpha: row?.alpha ?? null,
            realizable_tao: row?.realizable_tao ?? 0,
            nav_pct: row?.nav_pct ?? 0,
            equal_pct: row?.equal_pct ?? 0,
            funds: Number(row?.funds || 0),
            top_funds_are_limited: true,
            as_of_block: global.payload.meta.as_of_block ?? null,
            total_nav_tao: global.payload.meta.total_nav_tao ?? null,
          },
        },
        source: "TaoSwap API · /v1/beta-baskets/subnets/",
      };
      const capturedAt = global.captured_at || new Date().toISOString();
      let historySaved = false;
      if (row) {
        try {
          await db("taozoom_root_funds_history", {
            method: "POST",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({
              netuid, captured_at: capturedAt,
              total_realizable_tao_rao: realizableRao,
              total_spot_tao_rao: null,
              fund_count: Number(row.funds || 0),
              payload: { funds: data.slice(0, 25), taoswap: payload.meta.taoswap }
            })
          });
          historySaved = true;
        } catch (historyError) {
          console.error("TaoSwap root basket history write failed", netuid, String(historyError).slice(0, 120));
        }
      }
      return json({
        ...payload,
        _cache: { hit: globalFresh, source: "taoswap", captured_at: capturedAt, expires_at: global.expires_at },
        _history: { saved: historySaved },
      }, 200, { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" });
    }
  } catch (taoswapError) {
    console.error("TaoSwap root basket snapshot unavailable; using legacy cache fallback", String(taoswapError).slice(0, 160));
  }

  let cached: any = null;
  try {
    const rows = await db("taozoom_root_funds_cache?netuid=eq." + netuid + "&select=netuid,payload,source,captured_at,expires_at,last_error");
    cached = Array.isArray(rows) ? rows[0] : null;
    if (cached && Date.parse(cached.expires_at) > Date.now()) {
      return json({ ...cached.payload, _cache: { hit: true, captured_at: cached.captured_at, expires_at: cached.expires_at } }, 200, {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
      });
    }
  } catch (error) {
    return json({ error: "Central cache read failed", detail: String(error).slice(0, 160) }, 503);
  }

  let ownsLock = false;
  try {
    const lockResult = await db("rpc/taozoom_root_cache_try_lock", {
      method: "POST",
      body: JSON.stringify({ p_netuid: netuid, p_ttl_seconds: 45 }),
    });
    ownsLock = lockResult === true;
  } catch (error) {
    if (cached?.payload) {
      return json({ ...cached.payload, _cache: { hit: false, stale: true, captured_at: cached.captured_at, error: "Cache refresh lock unavailable" } }, 200, {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
        "X-TaoZoom-Cache": "stale-fallback",
      });
    }
    return json({ error: "Cache refresh lock unavailable", detail: String(error).slice(0, 120) }, 503);
  }

  if (!ownsLock) {
    if (cached?.payload) {
      return json({ ...cached.payload, _cache: { hit: false, stale: true, refreshing: true, captured_at: cached.captured_at } }, 200, {
        "Cache-Control": "public, max-age=30, stale-while-revalidate=120",
        "X-TaoZoom-Cache": "refresh-in-progress",
      });
    }
    return json({ error: "Refresh already in progress; retry shortly" }, 503, { "Retry-After": "5" });
  }

  try {
    const keys = await db("rpc/taozoom_get_bittensor_api_keys", { method: "POST", body: "{}" });
    const apiKeys = Array.isArray(keys) ? keys.filter((key: unknown) => typeof key === "string" && key.length >= 20) as string[] : [];
    if (!apiKeys.length) throw new Error("No Bittensor.ai API key is available in Supabase Vault");

    let upstream: Response | null = null;
    let lastFailure = "Bittensor.ai unavailable";
    for (const key of apiKeys) {
      try {
        const response = await fetch("https://api.bittensor.ai/api/v2/subnets/" + netuid + "/funds", {
          headers: { Accept: "application/json", Authorization: "Bearer " + key },
          signal: AbortSignal.timeout(12000),
        });
        if (response.ok) {
          upstream = response;
          break;
        }
        lastFailure = "Bittensor.ai HTTP " + response.status;
        if (![401, 403, 429, 500, 502, 503, 504].includes(response.status)) break;
      } catch (error) {
        lastFailure = error instanceof Error ? error.message : "Upstream timeout";
      }
    }

    if (!upstream) throw new Error(lastFailure);
    const payload = await upstream.json();
    const capturedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString();
    await db("taozoom_root_funds_cache?on_conflict=netuid", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({
        netuid,
        payload,
        source: "bittensor.ai",
        captured_at: capturedAt,
        expires_at: expiresAt,
        last_error: null,
        updated_at: capturedAt,
      }),
    });
    let historySaved = false;
    try {
      const funds = Array.isArray(payload?.data) ? payload.data : [];
      const totals = payload?.meta?.totals || {};
      const realizable = totals.realizable_tao_rao ?? funds.reduce((sum: number, fund: any) => sum + Number(fund?.realizable_tao_rao || 0), 0);
      const spot = totals.spot_tao_rao ?? funds.reduce((sum: number, fund: any) => sum + Number(fund?.spot_tao_rao || 0), 0);
      await db("taozoom_root_funds_history", {
        method: "POST",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          netuid,
          captured_at: capturedAt,
          total_realizable_tao_rao: String(Math.max(0, Math.round(Number(realizable) || 0))),
          total_spot_tao_rao: String(Math.max(0, Math.round(Number(spot) || 0))),
          fund_count: funds.length,
          payload: {
            funds: funds.map((fund: any) => ({
              hotkey: fund?.hotkey || null,
              owner_name: fund?.owner_name || null,
              alpha_rao: fund?.alpha_rao || null,
              realizable_tao_rao: fund?.realizable_tao_rao || null,
              spot_tao_rao: fund?.spot_tao_rao || null,
              anchor_height: fund?.anchor_height || null,
            })),
          },
        }),
      });
      historySaved = true;
    } catch (historyError) {
      console.error("Root history snapshot write failed", netuid, String(historyError).slice(0, 160));
    }
    return json({ ...payload, _cache: { hit: false, captured_at: capturedAt, expires_at: expiresAt }, _history: { saved: historySaved } }, 200, {
      "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
    });
  } catch (error) {
    if (cached?.payload) {
      return json({ ...cached.payload, _cache: { hit: false, stale: true, captured_at: cached.captured_at, error: String(error).slice(0, 160) } }, 200, {
        "Cache-Control": "public, max-age=60, stale-while-revalidate=300",
        "X-TaoZoom-Cache": "stale-fallback",
      });
    }
    return json({ error: "Upstream API unavailable and no cached snapshot exists", detail: String(error).slice(0, 160) }, 502);
  } finally {
    try {
      await db("rpc/taozoom_root_cache_release_lock", { method: "POST", body: JSON.stringify({ p_netuid: netuid }) });
    } catch { /* lock expires automatically if release fails */ }
  }
});
