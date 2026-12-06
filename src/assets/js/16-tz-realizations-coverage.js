(() => {
  "use strict";
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
  const cache = new Map();
  const curated91 = [
    { title:"Cascade dépasse Salesforce Moirai 2.0 sur le score probabiliste GIFT-Eval", status:"Résultat de benchmark rapporté", date:"2026-11-18", body:"Cascade rapporte un CRPS de 0,511 sur GIFT-Eval, contre 0,5164 pour Moirai 2.0 de Salesforce. Le benchmark couvre 144 000 séries temporelles et 177 millions de points de données sur sept domaines.", facts:["Résultat rapporté par l'équipe Cascade et relayé dans l'article : il doit encore être reproduit ou confirmé indépendamment sur le classement officiel.","Un CRPS plus faible est meilleur ; l'écart annoncé reste étroit.","Cascade atteint également 86,2 % de la performance de Mistral Timestral sur MASE ; cela ne signifie pas qu'il le dépasse."], url:"https://taodaily.io/cascade-sn91-just-beatsalesforces-ai-forecasting-model-it-took-19-days/" },
    { title:"Modèle mixture-of-experts d'environ 1,23 milliard de paramètres", status:"Développement technique rapporté", date:"2026-11", body:"La deuxième compétition Cascade entraîne un modèle mixture-of-experts d'environ 1,23 milliard de paramètres, avec approximativement 112 à 120 millions de paramètres actifs par token selon les présentations publiées.", facts:["Les miners produisent des données synthétiques évaluées sur plusieurs benchmarks de prévision.","Les performances restent à suivre sur des tests reproductibles et des usages réels."], url:"https://taodaily.io/cascade-sn91s-road-from-miner-competition-to-commercial-ai-forecasting/" },
    { title:"Ephemeris : API de prévision avec sept modèles", status:"Produit présenté par l'équipe", date:"2026-11", body:"Cascade présente Ephemeris comme une API donnant accès à sept modèles de prévision pour les développeurs et les entreprises.", facts:["Produit annoncé, mais aucun chiffre d'affaires vérifié ni contrat client chiffré n'est établi par cette information.","Alphacast et Gnomon sont également présentés dans l'écosystème produit."], url:"https://taodaily.io/cascade-sn91s-road-from-miner-competition-to-commercial-ai-forecasting/" },
    { title:"Soutien en crédits de calcul par Targon", status:"Soutien annoncé", date:"2026-09-01", body:"Targon a annoncé fournir des crédits de calcul à Cascade pour accélérer sa recherche.", facts:["Soutien en nature : ce n'est pas un revenu commercial de Cascade.","La collaboration relie Bitstarter, Targon (SN4) et Cascade (SN91)."], url:"https://taodaily.io/targon-backs-cascade-with-compute-credits-for-bittensor-subnet-91-research/" }
  ];
  function importance(title, excerpt) {
    const text = (title + " " + excerpt).toLowerCase();
    if (/(mainnet|production launch|commercial launch|contrat signé|contract signed|benchmark|surpass|outperform|partnership|partenariat|funding|financement|release|released|lancement)/.test(text)) return "Avancée majeure potentielle";
    if (/(update|upgrade|version|model|modèle|api|product|produit|integration|intégration|miner|validator|validateur)/.test(text)) return "Avancée à suivre";
    return "Information";
  }
  function bindRefresh(host, id) {
    const button = host.querySelector("[data-news-refresh]");
    if (button) button.addEventListener("click", () => loadForSubnet(host, id, true));
  }
  function renderItems(host, id, items, updatedAt) {
    const curated = id === 91 ? curated91 : [];
    const merged = new Map();
    for (const item of [...curated, ...items]) if (item.url && !merged.has(item.url)) merged.set(item.url, item);
    const rows = [...merged.values()].sort((a, b) => (Date.parse(b.date || "") || 0) - (Date.parse(a.date || "") || 0));
    const refresh = '<button type="button" class="btn" data-news-refresh>Actualiser la veille</button>';
    if (!rows.length) {
      host.innerHTML = refresh + '<div class="tz-realizations-empty"><strong>Aucune publication identifiée pour SN' + id + '</strong><br>La veille n’a pas trouvé d’article explicitement rattaché à ce subnet dans les derniers flux consultés. Cela ne signifie pas qu’aucune avancée n’existe.</div>';
      bindRefresh(host, id);
      return;
    }
    host.innerHTML = refresh + '<div class="tz-realizations-intro"><strong>Veille publique · SN' + id + '</strong><br>' +
      rows.length + ' publication(s) identifiée(s). Les annonces sont distinguées des résultats indépendamment vérifiés.' +
      (updatedAt ? '<br><span class="small">Dernière collecte : ' + esc(new Date(updatedAt).toLocaleString("fr-FR")) + '</span>' : '') +
      '</div><div class="tz-realizations-list">' + rows.map(item => {
        const date = item.date && Number.isFinite(Date.parse(item.date)) ? new Date(item.date).toLocaleDateString("fr-FR") : "Date non précisée";
        const status = item.status || "Publication externe · à recouper";
        const body = item.body || item.excerpt || "Consulter la publication pour le détail de cette information.";
        const facts = Array.isArray(item.facts) ? item.facts : [];
        return '<article class="tz-realization-card"><div class="tz-realization-head"><h4>' + esc(item.title) +
          '</h4><span class="tz-realization-status reported">' + esc(status) + '</span></div>' +
          '<div class="small">' + esc(date) + ' · ' + esc(item.importance || importance(item.title, body)) + '</div>' +
          '<p>' + esc(body) + '</p>' + (facts.length ? '<ul>' + facts.map(f => '<li>' + esc(f) + '</li>').join("") + '</ul>' : '') +
          '<div class="tz-realization-foot"><span>Information à recouper avant décision</span><a href="' + esc(item.url) + '" target="_blank" rel="noopener noreferrer">Lire l’article ↗</a></div></article>';
      }).join("") + '</div>';
    bindRefresh(host, id);
  }
  async function loadForSubnet(host, id, force) {
    const key = String(id);
    if (!force && cache.has(key)) {
      const saved = cache.get(key);
      renderItems(host, id, saved.items, saved.updatedAt);
      return;
    }
    host.innerHTML = '<div class="tz-realizations-empty">Chargement des actualités et avancées du subnet SN' + id + '…</div>';
    try {
      const response = await fetch("/api/news?netuid=" + encodeURIComponent(key), { headers: { accept: "application/json" }, cache: force ? "no-store" : "default" });
      if (!response.ok) throw new Error("Flux temporairement indisponible (" + response.status + ")");
      const payload = await response.json();
      const items = Array.isArray(payload.items) ? payload.items : [];
      cache.set(key, { items, updatedAt: payload.updatedAt || null });
      renderItems(host, id, items, payload.updatedAt);
    } catch (error) {
      if (id === 91) renderItems(host, id, [], null);
      else host.innerHTML = '<div class="tz-realizations-empty"><strong>Veille temporairement indisponible</strong><br>' + esc(error.message) + '. Les données économiques du subnet restent accessibles dans les autres onglets.</div>';
    }
  }
  function setup() {
    if (!document.getElementById("tz-news-styles")) { const st=document.createElement("style"); st.id="tz-news-styles"; st.textContent="#tz-detail-panel-realisations{padding:14px 2px;overflow:auto}#tz-detail-panel-realisations>[data-news-refresh]{margin:0 0 14px auto;display:block}#tz-detail-panel-realisations .tz-realizations-intro,#tz-detail-panel-realisations .tz-realization-card,#tz-detail-panel-realisations .tz-realizations-empty{padding:14px 16px;margin:0 0 12px;border:1px solid var(--line,#263548);border-radius:10px;background:var(--panel,#101a29);line-height:1.55}#tz-detail-panel-realisations .tz-realizations-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,360px),1fr));gap:12px}#tz-detail-panel-realisations .tz-realization-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}#tz-detail-panel-realisations .tz-realization-head h4{margin:0 0 8px;font-size:14px}#tz-detail-panel-realisations .tz-realization-status{font-size:10px;color:var(--green,#55d6a0);border:1px solid currentColor;border-radius:20px;padding:3px 8px}#tz-detail-panel-realisations .small{color:var(--muted,#91a2b9);font-size:11px}#tz-detail-panel-realisations ul{padding-left:18px;color:var(--muted,#91a2b9)}#tz-detail-panel-realisations .tz-realization-foot{display:flex;justify-content:space-between;gap:12px;border-top:1px solid var(--line,#263548);padding-top:10px;margin-top:12px;font-size:11px;color:var(--muted,#91a2b9)}#tz-detail-panel-realisations a{color:var(--green,#55d6a0)}@media(max-width:600px){#tz-detail-panel-realisations .tz-realization-head,#tz-detail-panel-realisations .tz-realization-foot{display:block}}"; document.head.appendChild(st); }
    const nav = document.getElementById("tz-detail-tabs");
    const panels = document.getElementById("tz-detail-panels");
    const modal = document.getElementById("modal");
    const title = document.getElementById("detailtitle");
    if (!nav || !panels || !modal || nav.dataset.tzNewsReady === "1") return;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Réalisations";
    button.dataset.tab = "realisations";
    button.setAttribute("aria-selected", "false");
    nav.appendChild(button);
    const panel = document.createElement("section");
    panel.className = "tz-detail-panel";
    panel.id = "tz-detail-panel-realisations";
    panels.appendChild(panel);
    function currentId() {
      const match = (title?.textContent || "").match(/SN\s*#?\s*(\d+)/i);
      return match ? Number(match[1]) : null;
    }
    function activateNews() {
      const id = currentId();
      panels.querySelectorAll(".tz-detail-panel").forEach(node => node.classList.toggle("active", node === panel));
      nav.querySelectorAll("button[data-tab]").forEach(node => node.setAttribute("aria-selected", node === button ? "true" : "false"));
      if (!id) {
        panel.innerHTML = '<div class="tz-realizations-empty">Impossible d’identifier le subnet sélectionné.</div>';
        return;
      }
      loadForSubnet(panel, id, false);
    }
    nav.addEventListener("click", event => {
      if (event.target.closest('button[data-tab="realisations"]')) activateNews();
    });
    const observer = new MutationObserver(() => {
      if (modal.classList.contains("open") && panel.classList.contains("active")) {
        const id = currentId();
        if (id) loadForSubnet(panel, id, false);
      }
    });
    observer.observe(modal, { attributes: true, attributeFilter: ["class"] });
    if (title) observer.observe(title, { childList: true, characterData: true, subtree: true });
    nav.dataset.tzNewsReady = "1";
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup, { once: true });
  else setup();
})();