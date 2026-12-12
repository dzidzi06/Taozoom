(() => {
  const $ = id => document.getElementById(id);
  const state = {
    page: 0,
    hasMore: true,
    loading: false,
    wallets: new Map(),
    scanned: 0,
    rejected: 0,
    unverified: 0,
    mevBots: 0,
    checkedAt: null,
    detailAddress: null,
    rejectionBreakdown: null,
  };

  const fmt = (value, digits = 2) => {
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString("fr-FR", { maximumFractionDigits: digits, minimumFractionDigits: 0 }) : "—";
  };
  const tao = value => value == null ? "—" : fmt(value, 2) + " τ";
  const short = value => value ? value.slice(0, 7) + "…" + value.slice(-6) : "—";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[ch]));
  const date = value => {
    if (!value) return "—";
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("fr-FR", { day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" });
  };
  const age = value => {
    if (!value) return "—";
    const hours = Math.max(0, (Date.now() - Date.parse(value)) / 3600000);
    if (!Number.isFinite(hours)) return "—";
    if (hours < 1) return Math.max(1, Math.round(hours * 60)) + " min";
    if (hours < 24) return Math.round(hours) + " h";
    return Math.floor(hours / 24) + " j";
  };
  const signal = value => {
    if (value == null) return { label:"Couverture partielle", cls:"partial" };
    if (value > 0.000001) return { label:"Accumulation", cls:"buy" };
    if (value < -0.000001) return { label:"Distribution", cls:"sell" };
    return { label:"Neutre", cls:"neutral" };
  };

  function updateStatus(message, kind = "") {
    const node = $("tz-sm-status");
    if (node) {
      node.textContent = message;
      node.className = "tz-sm-status" + (kind ? " " + kind : "");
    }
  }

  function aggregateFlows(field) {
    const map = new Map();
    let covered = 0;
    for (const wallet of state.wallets.values()) {
      const rows = wallet[field];
      const complete = field === "flows24h" ? wallet.coverage24hComplete : wallet.coverage7dComplete;
      if (!complete || !Array.isArray(rows)) continue;
      covered++;
      for (const row of rows) {
        const current = map.get(row.netuid) || { netuid:row.netuid, netBuyTao:0, buyers:0, sellers:0, volumeTao:0 };
        current.netBuyTao += Number(row.netBuy) || 0;
        current.buyers += Number(row.buys) > 0 ? 1 : 0;
        current.sellers += Number(row.sells) > 0 ? 1 : 0;
        current.volumeTao += Number(row.volume) || 0;
        map.set(row.netuid, current);
      }
    }
    return { covered, total:state.wallets.size, rows:[...map.values()].sort((a,b)=>Math.abs(b.netBuyTao)-Math.abs(a.netBuyTao)) };
  }

  function renderKpis() {
    const wallets = [...state.wallets.values()];
    const capital = wallets.reduce((sum, wallet) => sum + (Number(wallet.alphaCapitalTao) || 0), 0);
    const net24 = wallets.filter(w => w.netBuy24h != null).reduce((sum,w)=>sum+Number(w.netBuy24h),0);
    const complete24 = wallets.filter(w => w.coverage24hComplete).length;
    $("tz-sm-kpi-scanned").textContent = fmt(state.scanned, 0) + " / 10 000";
    $("tz-sm-kpi-eligible").textContent = fmt(wallets.length, 0);
    $("tz-sm-kpi-capital").textContent = tao(capital);
    $("tz-sm-kpi-netflow").textContent = complete24 ? tao(net24) : "—";
    $("tz-sm-kpi-netflow-note").textContent = complete24 + " / " + wallets.length + " portefeuilles avec couverture 24 h complète";
    $("tz-sm-kpi-filtered").textContent = fmt(state.rejected, 0);
    $("tz-sm-kpi-unverified").textContent = fmt(state.unverified, 0);
  }

  function renderFlows() {
    const f24 = aggregateFlows("flows24h");
    const f7d = aggregateFlows("flows7d");
    const by24 = new Map(f24.rows.map(row => [row.netuid, row]));
    const by7d = new Map(f7d.rows.map(row => [row.netuid, row]));
    const netuids = [...new Set([...by24.keys(), ...by7d.keys()])];
    const rows = netuids.map(netuid => ({ netuid, d24:by24.get(netuid), d7:by7d.get(netuid) }))
      .sort((a,b)=>Math.abs(b.d24?.netBuyTao||0)-Math.abs(a.d24?.netBuyTao||0)).slice(0,15);
    const coverage = $("tz-sm-flow-coverage");
    if (coverage) coverage.textContent = "Couverture complète : " + f24.covered + "/" + f24.total + " wallets · 24 h ; " + f7d.covered + "/" + f7d.total + " · 7 j";
    $("tz-sm-flow-rows").innerHTML = rows.length ? rows.map(row => {
      const s = signal(row.d24 ? row.d24.netBuyTao : null);
      const n24 = row.d24?.netBuyTao;
      const n7d = row.d7?.netBuyTao;
      return '<tr><td>SN' + row.netuid + '</td><td class="' + (n24 > 0 ? "pos" : n24 < 0 ? "neg" : "") + '">' + tao(n24) + '</td><td class="' + (n7d > 0 ? "pos" : n7d < 0 ? "neg" : "") + '">' + tao(n7d) + '</td><td>' + fmt(row.d24?.buyers,0) + '</td><td>' + fmt(row.d24?.sellers,0) + '</td><td><span class="tz-sm-signal ' + s.cls + '">' + s.label + '</span></td></tr>';
    }).join("") : '<tr><td colspan="6" class="muted">' + (state.wallets.size ? "Les flux seront affichés lorsque la couverture des transactions sera complète." : "Aucun portefeuille qualifié pour calculer les flux. La recherche doit identifier des traders répondant à tous les critères.") + '</td></tr>';
  }

  function renderWallets() {
    const wallets = [...state.wallets.values()].sort((a,b)=>Number(b.realizedPnlTao)-Number(a.realizedPnlTao));
    $("tz-sm-wallet-rows").innerHTML = wallets.length ? wallets.map(wallet => {
      const s = signal(wallet.netBuy24h);
      const selected = state.detailAddress === wallet.address ? " selected" : "";
      return '<tr class="tz-sm-wallet-row' + selected + '" data-address="' + esc(wallet.address) + '">' +
        '<td>' + fmt(wallet.rank,0) + '</td>' +
        '<td><b>' + esc(short(wallet.address)) + '</b><div class="small">' + esc(wallet.subnets.map(x=>"SN"+x.netuid).join(" · ")) + '</div></td>' +
        '<td class="pos">' + tao(wallet.realizedPnlTao) + '</td>' +
        '<td>' + tao(wallet.alphaCapitalTao) + '</td>' +
        '<td>' + fmt(wallet.subnetCount,0) + '</td>' +
        '<td>' + esc(age(wallet.lastActivity)) + '<div class="small">' + fmt(wallet.activityCount7d,0) + ' opérations / 7 j</div></td>' +
        '<td class="' + (wallet.netBuy24h > 0 ? "pos" : wallet.netBuy24h < 0 ? "neg" : "") + '">' + tao(wallet.netBuy24h) + '</td>' +
        '<td class="' + (wallet.netBuy7d > 0 ? "pos" : wallet.netBuy7d < 0 ? "neg" : "") + '">' + tao(wallet.netBuy7d) + '</td>' +
        '<td><span class="tz-sm-signal ' + s.cls + '">' + s.label + '</span></td>' +
      '</tr>';
    }).join("") : '<tr><td colspan="9" class="muted">' + (state.scanned ? "Aucun portefeuille ne passe encore les critères stricts parmi les " + fmt(state.scanned,0) + " candidats examinés." : "La recherche des portefeuilles qualifiés n’a pas encore commencé.") + '</td></tr>';
    document.querySelectorAll(".tz-sm-wallet-row").forEach(row => row.addEventListener("click", () => showDetail(row.dataset.address)));
  }

  function showDetail(address) {
    const wallet = state.wallets.get(address);
    if (!wallet) return;
    state.detailAddress = address;
    renderWallets();
    const tx = wallet.recentTransactions || [];
    $("tz-sm-detail").innerHTML =
      '<div class="tz-sm-detail-head"><div><div class="eyebrow">FICHE PORTEFEUILLE</div><h3>' + esc(short(wallet.address)) + '</h3><div class="small">PnL réalisé ' + tao(wallet.realizedPnlTao) + ' · Capital Alpha ' + tao(wallet.alphaCapitalTao) + ' · ' + fmt(wallet.subnetCount,0) + ' subnets</div></div><a href="' + esc(wallet.profileUrl) + '" target="_blank" rel="noopener noreferrer">Historique complet ↗</a></div>' +
      '<div class="tz-sm-detail-grid"><div><small>Dernière activité</small><strong>' + esc(date(wallet.lastActivity)) + '</strong></div><div><small>Flux net 24 h</small><strong>' + tao(wallet.netBuy24h) + '</strong></div><div><small>Flux net 7 j</small><strong>' + tao(wallet.netBuy7d) + '</strong></div><div><small>Couverture 7 j</small><strong>' + (wallet.coverage7dComplete ? "Complète" : "Partielle") + '</strong></div></div>' +
      '<div class="tz-sm-subnets">' + wallet.subnets.map(x=>'<span>SN'+x.netuid+' · '+tao(x.capitalTao)+'</span>').join("") + '</div>' +
      '<h4>Dernières opérations dTAO</h4>' +
      (tx.length ? '<div class="tz-sm-table-wrap"><table class="tz-sm-table tz-sm-transactions"><thead><tr><th>Date</th><th>Opération</th><th>Subnet</th><th>Montant TAO</th></tr></thead><tbody>' +
      tx.map(x=>'<tr><td>'+esc(date(x.time))+'</td><td>'+esc(x.kind)+'</td><td>SN'+fmt(x.netuid,0)+'</td><td>'+tao(x.taoAmount)+'</td></tr>').join("") +
      '</tbody></table></div>' : '<div class="small">Aucune opération Alpha récente disponible.</div>');
  }

  async function loadPage(page, forceRefresh = false) {
    if (state.loading) return false;
    state.loading = true;
    let succeeded = false;
    const nextButton = $("tz-sm-load-next");
    const refreshButton = $("tz-sm-refresh");
    if (nextButton) nextButton.disabled = true;
    if (refreshButton) refreshButton.disabled = true;
    updateStatus("Vérification du lot " + page + " / 2 000…");
    try {
      const url = "/api/smart-money?page=" + page + "&scan=trade-history-v1" + (forceRefresh ? "&refresh=1" : "");
      const response = await fetch(url, { headers:{ Accept:"application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Erreur API " + response.status);
      for (const wallet of data.eligibleWallets || []) state.wallets.set(wallet.address, wallet);
      state.scanned = Math.max(state.scanned, Number(data.candidatesScannedTotal) || page * 20);
      state.rejected += (Number(data.rejectedCount) || 0) + (Number(data.pnlRejectedCount) || 0);
      state.unverified += Number(data.unverifiedCount) || 0;
      state.mevBots += Number(data.mevBotCount) || 0;
      state.page = page;
      state.hasMore = Boolean(data.hasMore);
      state.checkedAt = data.checkedAt || null;
      state.rejectionBreakdown = data.rejectionBreakdown || null;
      succeeded = true;
      renderKpis();
      renderFlows();
      renderWallets();
      const last = state.checkedAt ? date(state.checkedAt) : "—";
      const reasons = state.rejectionBreakdown;
      const reasonText = reasons ? " · PnL insuffisant " + reasons.pnlBelow200 + " · capital insuffisant " + reasons.capitalBelow50 + " · moins de 2 subnets " + reasons.fewerThan2Subnets + " · seuils préalables non atteints " + reasons.preliminaryThresholdsFailed + " · historique indisponible " + reasons.historyUnavailable + " · activité récente absente " + reasons.recentActivityMissing + " · contrôle MEV/historique incomplet " + reasons.mevOrHistoryIncomplete : "";
      updateStatus(state.scanned + " / 10 000 examinés · " + state.wallets.size + " qualifiés · " + state.rejected + " écartés · " + state.unverified + " non vérifiés · " + state.mevBots + " bots MEV exclus" + reasonText + " · mise à jour " + last);
    } catch (error) {
      updateStatus("Impossible de charger ce lot : " + error.message, "error");
    } finally {
      state.loading = false;
      if (nextButton) {
        nextButton.disabled = !state.hasMore;
        nextButton.textContent = state.hasMore ? "Charger 200 candidats supplémentaires" : "Top 10 000 examinés";
      }
      if (refreshButton) refreshButton.disabled = false;
    }
    return succeeded;
  }

  let batchLoading = false;
  async function loadNext200(forceRefresh = false) {
    if (batchLoading || state.loading) return;
    batchLoading = true;
    const button = $("tz-sm-load-next");
    const refresh = $("tz-sm-refresh");
    const targetWallets = 200;
    if (button) { button.disabled = true; button.textContent = "Recherche de 200 wallets qualifiés…"; }
    if (refresh) refresh.disabled = true;
    let completed = 0;
    let lastProgressPage = 0;
    let batchFailed = false;
    try {
      if (forceRefresh) {
        // Repartir du début sans contourner le cache CDN partagé :
        // le même scan ne doit pas refaire les appels Backprop à chaque clic.
        state.wallets.clear();
        state.scanned = 0;
        state.rejected = 0;
        state.unverified = 0;
        state.mevBots = 0;
        state.detailAddress = null;
        state.page = 0;
        state.hasMore = true;
        renderKpis();
        renderWallets();
        const ok = await loadPage(1, false);
        if (!ok) return;
        completed += 1;
      }
      while (state.wallets.size < targetWallets && state.hasMore && state.page < 2000) {
        const firstPage = state.page + 1;
        const lastPage = Math.min(2000, firstPage + 9);
        for (let page = firstPage; page <= lastPage; page++) {
          if (!state.hasMore || state.wallets.size >= targetWallets) break;
          const ok = await loadPage(page, false);
          if (!ok) { batchFailed = true; break; }
          completed += 1;
        }
        if (batchFailed || state.page === lastProgressPage) break;
        lastProgressPage = state.page;
        updateStatus("Objectif : 200 wallets qualifiés · " + state.wallets.size + " / 200 trouvés · " + state.scanned + " / 10 000 candidats examinés.");
        if (!state.hasMore || state.page >= 2000 || state.wallets.size >= targetWallets) break;
        if (batchFailed || completed === 0) break;
      }
      if (state.wallets.size >= targetWallets) {
        updateStatus("Objectif atteint : " + state.wallets.size + " wallets qualifiés · " + state.scanned + " candidats examinés.");
      } else if (!state.hasMore || state.page >= 500) {
        updateStatus("Classement épuisé : " + state.wallets.size + " / 200 wallets qualifiés après " + state.scanned + " candidats examinés. Aucun critère n'a été assoupli.");
      } else {
        updateStatus("Recherche interrompue : " + state.wallets.size + " / 200 qualifiés · " + state.scanned + " candidats examinés. Vous pouvez relancer la recherche.");
      }
    } finally {
      batchLoading = false;
      if (button) {
        button.disabled = !state.hasMore || state.wallets.size >= targetWallets;
        button.textContent = state.wallets.size >= targetWallets ? "Objectif de 200 atteint" : state.hasMore ? "Continuer la recherche vers 200 wallets" : "Classement épuisé";
      }
      if (refresh) refresh.disabled = false;
    }
  }

  function init() {
    $("tz-sm-load-next")?.addEventListener("click", () => loadNext200(false));
    $("tz-sm-refresh")?.addEventListener("click", () => loadNext200(true));
    if ($("tz-sm-kpi-scanned")) {
      $("tz-sm-kpi-scanned").textContent = "—";
      $("tz-sm-kpi-eligible").textContent = "—";
      $("tz-sm-kpi-capital").textContent = "—";
      $("tz-sm-kpi-netflow").textContent = "—";
      $("tz-sm-kpi-filtered").textContent = "—";
      $("tz-sm-kpi-unverified").textContent = "—";
    }
    window.tzLoadSmartMoney = () => {
      if (state.page === 0 && !state.loading) loadNext200(false);
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once:true });
  else init();
})();
