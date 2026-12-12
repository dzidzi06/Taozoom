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
    checkedAt: null,
    detailAddress: null,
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
    }).join("") : '<tr><td colspan="6" class="muted">Les flux seront affichés lorsque la couverture des transactions sera complète.</td></tr>';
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
    }).join("") : '<tr><td colspan="9" class="muted">Aucun portefeuille qualifié dans les lots déjà examinés.</td></tr>';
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
    updateStatus("Vérification du lot " + page + " / 500…");
    try {
      const url = "/api/smart-money?page=" + page + (forceRefresh ? "&refresh=1" : "");
      const response = await fetch(url, { headers:{ Accept:"application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Erreur API " + response.status);
      for (const wallet of data.eligibleWallets || []) state.wallets.set(wallet.address, wallet);
      state.scanned = Math.max(state.scanned, Number(data.candidatesScannedTotal) || page * 20);
      state.rejected += (Number(data.rejectedCount) || 0) + (Number(data.pnlRejectedCount) || 0);
      state.unverified += Number(data.unverifiedCount) || 0;
      state.page = page;
      state.hasMore = Boolean(data.hasMore);
      state.checkedAt = data.checkedAt || null;
      succeeded = true;
      renderKpis();
      renderFlows();
      renderWallets();
      const last = state.checkedAt ? date(state.checkedAt) : "—";
      updateStatus(state.scanned + " / 10 000 examinés · " + state.wallets.size + " qualifiés · " + state.rejected + " écartés · " + state.unverified + " non vérifiés · mise à jour " + last);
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
        state.detailAddress = null;
        state.page = 0;
        state.hasMore = true;
        renderKpis();
        renderWallets();
        const ok = await loadPage(1, false);
        if (!ok) return;
        completed += 1;
      }
      while (state.wallets.size < targetWallets && state.hasMore && state.page < 500) {
        const firstPage = state.page + 1;
        const lastPage = Math.min(500, firstPage + 9);
        for (let page = firstPage; page <= lastPage; page++) {
          if (!state.hasMore || state.wallets.size >= targetWallets) break;
          const ok = await loadPage(page, false);
          if (!ok) { batchFailed = true; break; }
          completed += 1;
        }
        if (batchFailed || state.page === lastProgressPage) break;
        lastProgressPage = state.page;
        updateStatus("Objectif : 200 wallets qualifiés · " + state.wallets.size + " / 200 trouvés · " + state.scanned + " / 10 000 candidats examinés.");
        if (!state.hasMore || state.page >= 500 || state.wallets.size >= targetWallets) break;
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

  const discovery = { cursor: null, loading: false, seen: new Set(), pages: 0, scannedTrades: 0, candidates: 0 };
  function renderDiscovery(rows) {
    const body = $("tz-sm-discovery-rows");
    if (!body) return;
    if (!rows.length && discovery.pages === 0) {
      body.innerHTML = '<tr><td colspan="7" class="muted">Aucun wallet vérifié dans ce lot de transactions.</td></tr>';
      return;
    }
    const fresh = rows.filter(row => !discovery.seen.has(row.address));
    for (const row of fresh) discovery.seen.add(row.address);
    if (!fresh.length && discovery.pages === 0) {
      body.innerHTML = '<tr><td colspan="7" class="muted">Aucun wallet ne dépasse actuellement les seuils de capital et de diversification.</td></tr>';
      return;
    }
    if (discovery.pages === 0) body.innerHTML = "";
    body.insertAdjacentHTML("beforeend", fresh.map(wallet =>
      '<tr data-address="' + esc(wallet.address) + '">' +
      '<td><b>' + esc(short(wallet.address)) + '</b><div class="small"><a href="' + esc(wallet.profileUrl) + '" target="_blank" rel="noopener noreferrer">Profil Backprop ↗</a></div></td>' +
      '<td>' + tao(wallet.volumeTao7d) + '</td><td>' + fmt(wallet.tradeCount7d,0) + '</td>' +
      '<td>' + tao(wallet.alphaCapitalTao) + '</td><td>' + fmt(wallet.subnetCount,0) + '</td>' +
      '<td>' + esc(wallet.subnets.slice(0,4).map(x => "SN" + x.netuid).join(" · ")) + '</td>' +
      '<td><span class="tz-sm-signal partial">À vérifier</span></td></tr>'
    ).join(""));
  }
  async function loadDiscovery(refresh = false) {
    if (discovery.loading) return;
    discovery.loading = true;
    const next = $("tz-sm-discovery-next"), refreshButton = $("tz-sm-discovery-refresh");
    if (next) next.disabled = true;
    if (refreshButton) refreshButton.disabled = true;
    const status = $("tz-sm-discovery-status");
    if (status) status.textContent = "Lecture des transactions récentes et vérification groupée des positions…";
    try {
      const params = new URLSearchParams({ source:"discovery" });
      if (discovery.cursor && !refresh) params.set("cursor", discovery.cursor);
      // Le bouton réinitialise l’affichage mais réutilise le cache partagé CDN.
      const response = await fetch("/api/smart-money?" + params.toString(), { headers:{ Accept:"application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Erreur API " + response.status);
      if (refresh) {
        discovery.cursor = null;
        discovery.pages = 0;
        discovery.seen.clear();
        discovery.scannedTrades = 0;
        discovery.candidates = 0;
        $("tz-sm-discovery-rows").innerHTML = "";
      }
      renderDiscovery(data.wallets || []);
      discovery.pages++;
      discovery.scannedTrades += Number(data.scannedTrades) || 0;
      discovery.candidates += Number(data.candidateCount) || 0;
      discovery.cursor = data.nextCursor || null;
      const count = (data.wallets || []).length;
      if (status) status.textContent = discovery.seen.size + " wallets uniques découverts · " + discovery.scannedTrades + " transactions analysées sur " + discovery.pages + " pages · " + discovery.candidates + " adresses candidates vérifiées · +" + count + " dans ce lot · " + date(data.checkedAt);
    } catch (error) {
      if (status) { status.textContent = "Découverte indisponible : " + error.message; status.className = "tz-sm-status error"; }
    } finally {
      discovery.loading = false;
      if (next) { next.disabled = !discovery.cursor; next.textContent = discovery.cursor ? "Analyser les 1 000 transactions suivantes" : "Fin des transactions disponibles"; }
      if (refreshButton) refreshButton.disabled = false;
    }
  }


  const staking = { sort: "stake", offset: 0, loading: false, rows: new Map(), total: 0, checkedAt: null, hasMore: false };
  function renderStaking() {
    const body = $("tz-sm-staking-rows");
    if (!body) return;
    const rows = [...staking.rows.values()];
    body.innerHTML = rows.length ? rows.slice(-1000).map(row =>
      '<tr><td>' + fmt(row.rank,0) + '</td><td><b>' + esc(short(row.address)) + '</b><div class="small"><a href="' + esc(row.profileUrl) + '" target="_blank" rel="noopener noreferrer">Profil portefeuille ↗</a></div></td>' +
      '<td>' + tao(row.stakeTao) + '</td><td>' + tao(row.rewards30dTao) + '</td><td>' + tao(row.appreciation30dTao) + '</td>' +
      '<td>' + fmt(row.subnets,0) + '</td><td>' + fmt(row.positions,0) + (row.unpricedPositions ? ' <span class="small">(' + fmt(row.unpricedPositions,0) + ' non valorisées)</span>' : '') + '</td><td><span class="tz-sm-signal partial">À vérifier</span></td></tr>'
    ).join("") : '<tr><td colspan="8" class="muted">Aucune adresse chargée pour ce classement.</td></tr>';
    const status = $("tz-sm-staking-status");
    if (status) status.textContent = fmt(rows.length,0) + " adresses uniques chargées · " + fmt(staking.total,0) + " dans le classement · " + (staking.checkedAt ? date(staking.checkedAt) : "en attente") + (rows.length > 1000 ? " · 1 000 dernières affichées" : "");
    const next = $("tz-sm-staking-next");
    if (next) { next.disabled = staking.loading || !staking.hasMore; next.textContent = staking.hasMore ? "Charger les 500 adresses suivantes" : "Fin du classement"; }
    document.querySelectorAll("[data-tz-sm-staking-sort]").forEach(button => {
      button.classList.toggle("active", button.dataset.tzSmStakingSort === staking.sort);
    });
  }
  async function loadStaking(reset = false) {
    if (staking.loading) return;
    if (reset) { staking.offset = 0; staking.rows.clear(); staking.total = 0; }
    staking.loading = true;
    renderStaking();
    const status = $("tz-sm-staking-status");
    if (status) status.textContent = "Chargement de 500 adresses du classement…";
    try {
      const params = new URLSearchParams({ source:"staking", sort:staking.sort, offset:String(staking.offset) });
      const response = await fetch("/api/smart-money?" + params.toString(), { headers:{ Accept:"application/json" } });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Erreur API " + response.status);
      for (const row of data.rows || []) staking.rows.set(row.address, row);
      staking.total = Number(data.total) || staking.total;
      staking.checkedAt = data.checkedAt || null;
      staking.hasMore = Boolean(data.hasMore);
      staking.offset = data.nextOffset == null ? staking.offset : data.nextOffset;
    } catch (error) {
      if (status) { status.textContent = "Classement indisponible : " + error.message; status.className = "tz-sm-status error"; }
    } finally {
      staking.loading = false;
      renderStaking();
    }
  }

  function init() {
    $("tz-sm-load-next")?.addEventListener("click", () => loadNext200(false));
    $("tz-sm-refresh")?.addEventListener("click", () => loadNext200(true));
    $("tz-sm-discovery-refresh")?.addEventListener("click", () => loadDiscovery(true));
    $("tz-sm-discovery-next")?.addEventListener("click", () => loadDiscovery(false));
    $("tz-sm-staking-next")?.addEventListener("click", () => loadStaking(false));
    document.querySelectorAll("[data-tz-sm-staking-sort]").forEach(button => button.addEventListener("click", () => {
      const sort = button.dataset.tzSmStakingSort;
      if (sort && sort !== staking.sort) { staking.sort = sort; loadStaking(true); }
    }));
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
      if (discovery.pages === 0 && !discovery.loading) loadDiscovery(true);
      if (staking.rows.size === 0 && !staking.loading) loadStaking(true);
    };
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once:true });
  else init();
})();
