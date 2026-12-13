const BACKPROP_WEB = "https://backprop.finance/api";
const SUPABASE_URL = (process.env.SUPABASE_URL || "https://pathzbfbsgztwgdhkvxp.supabase.co").replace(/\/$/, "");
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || "sb_publishable_bT8NoOCq9d8tNgxnREio6w_QtnU8uen";
const TARGET_WALLETS = 200;
const AUDIT_BATCH = 9;
const SCAN_PAGE_SIZE = 30;
const MAX_SCAN_PAGE = 334;

const inspectWallet = require("../api/smart-money").inspectWallet;

function json(res, status, body, cache = "no-store") {
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", cache);
  return res.status(status).json(body);
}

async function supabase(path, options = {}) {
  const response = await fetch(SUPABASE_URL + path, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
      Accept: "application/json",
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(10000),
  });
  const raw = await response.text();
  let body = null;
  try { body = raw ? JSON.parse(raw) : null; } catch {}
  if (!response.ok) throw new Error("Supabase HTTP " + response.status);
  return body;
}

async function mapLimit(items, concurrency, fn) {
  const output = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      try { output[index] = await fn(items[index], index); }
      catch (error) { output[index] = { transientError: error?.name || "fetch_error" }; }
    }
  }));
  return output;
}

function aggregate(wallets, field, coverageField) {
  const map = new Map();
  let completeWallets = 0;
  for (const wallet of wallets) {
    if (!wallet[coverageField]) continue;
    completeWallets++;
    for (const flow of wallet[field] || []) {
      const row = map.get(flow.netuid) || {
        netuid: flow.netuid, netBuyTao: 0, buyers: 0, sellers: 0, volumeTao: 0,
      };
      row.netBuyTao += Number(flow.netBuy) || 0;
      row.buyers += Number(flow.buys) > 0 ? 1 : 0;
      row.sellers += Number(flow.sells) > 0 ? 1 : 0;
      row.volumeTao += Number(flow.volume) || 0;
      map.set(flow.netuid, row);
    }
  }
  return {
    completeWallets,
    totalWallets: wallets.length,
    rows: [...map.values()].sort((a, b) => Math.abs(b.netBuyTao) - Math.abs(a.netBuyTao)),
  };
}

async function readCache() {
  const rows = await supabase("/rest/v1/smart_money_wallets?select=payload,audited_at&order=realized_pnl_tao.desc&limit=250");
  const stateRows = await supabase("/rest/v1/smart_money_state?select=payload,updated_at&id=eq.1&limit=1");
  const wallets = (Array.isArray(rows) ? rows : []).map(row => ({
    ...row.payload,
    auditedAt: row.audited_at,
  })).filter(wallet => wallet.address && wallet.eligible === true);
  const state = Array.isArray(stateRows) && stateRows[0] ? stateRows[0].payload : {};
  return { wallets, state, stateUpdatedAt: stateRows?.[0]?.updated_at || null };
}

async function scheduledRun(req, res) {
  const token = process.env.SMART_MONEY_WRITE_TOKEN || "";
  const auth = String(req.headers.authorization || "");
  if (!token || auth !== "Bearer " + token) return json(res, 401, { error: "Unauthorized" });

  const apiKey = process.env.BACKPROP_API_KEY || "";
  if (!apiKey) return json(res, 503, { error: "Backprop API key is not configured" });
  const headers = { Authorization: "Bearer " + apiKey, "X-API-Key": apiKey };
  const now = Date.now();

  try {
    const [cachedRows, stateRows] = await Promise.all([
      supabase("/rest/v1/smart_money_wallets?select=address,rank,realized_pnl_tao,alpha_capital_tao,subnet_count,payload,audited_at&order=audited_at.asc&limit=" + AUDIT_BATCH),
      supabase("/rest/v1/smart_money_state?select=payload&id=eq.1&limit=1"),
    ]);
    const state = Array.isArray(stateRows) && stateRows[0] ? stateRows[0].payload || {} : {};
    const currentCountRows = await supabase("/rest/v1/smart_money_wallets?select=address&limit=250");
    const currentAddresses = new Set((currentCountRows || []).map(row => row.address));
    const currentCount = currentAddresses.size;

    const auditResults = await mapLimit(cachedRows || [], 4, row => inspectWallet({
      address: row.address,
      realizedPnl: row.payload?.realizedPnlTao ?? row.realized_pnl_tao, // Use the last verified cumulative leaderboard PnL only when positions omit that field.
      realizedPnlRank: row.rank,
    }, headers, now));

    const updates = [];
    const removals = [];
    let transientErrors = 0;
    for (let i = 0; i < (cachedRows || []).length; i++) {
      const old = cachedRows[i];
      const result = auditResults[i];
      if (!result || result.transientError || result.verified === false) {
        transientErrors++;
        continue; // API failure or unverified response never destroys a valid cached wallet.
      }
      if (result.eligible === true) {
        updates.push({ ...result, auditedAt: new Date(now).toISOString() });
      } else {
        removals.push(old.address);
      }
    }

    let scannedCandidates = 0;
    let added = 0;
    let scanRejected = 0;
    let scanUnverified = 0;
    let scanBreakdown = {};
    let scanPage = Math.max(1, Number(state.scanPage) || 1);
    let scanExhausted = Boolean(state.scanExhausted);
    let scannedCandidatesTotal = state.scannedCandidatesTotal == null
      ? Math.max(0, (scanPage - 1) * 25)
      : Math.max(0, Number(state.scannedCandidatesTotal) || 0);

    if (currentCount - removals.length + added < TARGET_WALLETS && !scanExhausted) {
      const leaderboard = await fetch(
        BACKPROP_WEB + "/leaderboards?roles=trader&sortBy=realized&limit=" + SCAN_PAGE_SIZE + "&page=" + scanPage,
        { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(5000) }
      );
      const leaderboardBody = await leaderboard.json().catch(() => null);
      const candidates = leaderboardBody?.body?.leaderboards
        ?? leaderboardBody?.leaderboards
        ?? leaderboardBody?.data?.leaderboards
        ?? leaderboardBody?.body?.data?.leaderboards;
      if (leaderboard.ok && Array.isArray(candidates)) {
        scannedCandidates = candidates.length;
        scannedCandidatesTotal = Math.min(10000, scannedCandidatesTotal + scannedCandidates);
        const screened = await mapLimit(candidates, 4, wallet => inspectWallet(wallet, headers, now));
        scanRejected = screened.filter(wallet => wallet?.verified && !wallet?.eligible).length;
        scanUnverified = screened.filter(wallet => !wallet?.verified).length;
        scanBreakdown = {
          pnlBelow200: screened.filter(wallet => wallet?.verified && wallet?.criteria?.realizedPnl === false).length,
          capitalBelow50: screened.filter(wallet => wallet?.verified && wallet?.criteria?.alphaCapital === false).length,
          fewerThan2Subnets: screened.filter(wallet => wallet?.verified && wallet?.criteria?.subnetCount === false).length,
          preliminaryThresholdsFailed: screened.filter(wallet => wallet?.verified && wallet?.tradeHistoryPages == null && wallet?.eligible === false).length,
          recentActivityMissing: screened.filter(wallet => wallet?.tradeHistoryPages != null && wallet?.criteria?.recentActivity === false).length,
          mevOrHistoryIncomplete: screened.filter(wallet => wallet?.tradeHistoryPages != null && wallet?.criteria?.notMevBot === false).length,
          historyUnavailable: screened.filter(wallet => wallet?.reason === "Historique d'achats et ventes indisponible").length,
          unverified: scanUnverified,
        };
        const known = new Set(currentAddresses);
        for (const result of screened) {
          if (result?.eligible && !known.has(result.address) && currentCount - removals.length + added < TARGET_WALLETS) {
            updates.push({ ...result, auditedAt: new Date(now).toISOString() });
            known.add(result.address);
            added++;
          }
        }
        if (candidates.length < SCAN_PAGE_SIZE || scanPage >= MAX_SCAN_PAGE) scanExhausted = true;
        scanPage = Math.min(MAX_SCAN_PAGE + 1, scanPage + 1);
      }
    }

    const nextState = {
      ...state,
      scanPage,
      scanExhausted,
      scannedCandidatesTotal,
      targetWallets: TARGET_WALLETS,
      lastRunAt: new Date(now).toISOString(),
      lastAuditCount: (cachedRows || []).length,
      lastAuditUpdated: updates.length,
      lastAuditRemoved: removals.length,
      lastAuditTransientErrors: transientErrors,
      lastScanCandidates: scannedCandidates,
      lastScanAdded: added,
      lastScanRejected: scannedCandidates ? scanRejected : Number(state.lastScanRejected) || 0,
      lastScanUnverified: scannedCandidates ? scanUnverified : Number(state.lastScanUnverified) || 0,
      totalRejected: (Number(state.totalRejected) || 0) + (scannedCandidates ? scanRejected : 0),
      totalUnverified: (Number(state.totalUnverified) || 0) + (scannedCandidates ? scanUnverified : 0),
      diagnosticsStartedAt: state.diagnosticsStartedAt || (scannedCandidates ? new Date(now).toISOString() : null),
      rejectionBreakdown: scannedCandidates
        ? Object.fromEntries(Object.entries(scanBreakdown).map(([key, value]) => [key, (Number(state.rejectionBreakdown?.[key]) || 0) + value]))
        : (state.rejectionBreakdown || {}),
    };
    const rpc = await supabase("/rest/v1/rpc/smart_money_write_cache", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        p_token: token,
        p_wallets: updates.map(wallet => ({
          address: wallet.address,
          rank: wallet.rank,
          realized_pnl_tao: wallet.realizedPnlTao,
          alpha_capital_tao: wallet.alphaCapitalTao,
          subnet_count: wallet.subnetCount,
          payload: wallet,
          audited_at: new Date(now).toISOString(),
        })),
        p_remove_addresses: removals,
        p_state: nextState,
        p_audit: {
          event: "scheduled_audit",
          audited: (cachedRows || []).length,
          updated: updates.length,
          removed: removals.length,
          transientErrors,
          scannedCandidates,
          added,
          rejected: scannedCandidates ? scanRejected : 0,
          unverified: scannedCandidates ? scanUnverified : 0,
          rejectionBreakdown: scannedCandidates ? scanBreakdown : {},
          scanPage,
        },
      }),
    });
    return json(res, 200, {
      ok: true,
      cachedBefore: currentCount,
      audited: (cachedRows || []).length,
      updated: updates.length,
      removed: removals.length,
      transientErrors,
      scannedCandidates,
      added,
      rejected: scannedCandidates ? scanRejected : 0,
      unverified: scannedCandidates ? scanUnverified : 0,
      scanPage,
      database: rpc,
      checkedAt: new Date(now).toISOString(),
    });
  } catch (error) {
    return json(res, 502, { error: "Smart Money scheduled audit failed", detail: error?.name || "fetch_error" });
  }
}

module.exports = async function handler(req, res) {
  if (req.method === "POST" && req.query?.mode === "scheduled") return scheduledRun(req, res);
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
  try {
    const { wallets, state, stateUpdatedAt } = await readCache();
    const flows24h = aggregate(wallets, "flows24h", "coverage24hComplete");
    const flows7d = aggregate(wallets, "flows7d", "coverage7dComplete");
    const scanned = state.scannedCandidatesTotal == null
      ? Math.min(10000, Math.max(0, (Number(state.scanPage) || 1) - 1) * 25)
      : Math.min(10000, Math.max(0, Number(state.scannedCandidatesTotal) || 0));
    return json(res, 200, {
      source: "supabase-cache",
      page: 1,
      pageSize: wallets.length,
      maxPages: 1,
      candidatesScanned: scanned,
      candidatesScannedTotal: scanned,
      eligibleCount: wallets.length,
      rejectedCount: Number(state.totalRejected) || 0,
      unverifiedCount: Number(state.totalUnverified) || 0,
      rejectionBreakdown: state.rejectionBreakdown || null,
      eligibleWallets: wallets,
      flows24h,
      flows7d,
      hasMore: false,
      checkedAt: state.lastRunAt || stateUpdatedAt || null,
      state: {
        targetWallets: TARGET_WALLETS,
        scanPage: Number(state.scanPage) || 1,
        lastRunAt: state.lastRunAt || null,
        lastAuditCount: Number(state.lastAuditCount) || 0,
        lastAuditTransientErrors: Number(state.lastAuditTransientErrors) || 0,
        diagnosticsStartedAt: state.diagnosticsStartedAt || null,
      },
      criteria: {
        realizedPnlTao: 200,
        alphaCapitalTao: 50,
        minSubnets: 2,
        activeWithinDays: 7,
      },
      note: "Cache Supabase persistant. Les visites ne déclenchent aucun scan Backprop.",
    }, "public, s-maxage=60, stale-while-revalidate=120, stale-if-error=86400");
  } catch (error) {
    return json(res, 502, { error: "Smart Money cache unavailable", detail: error?.name || "fetch_error" });
  }
};
