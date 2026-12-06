(() => {
"use strict";
const endpoint = "/api/taodaily";
let feedPromise = null, lastFetch = 0;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const getFeed = async (force = false) => {
  if (force || !feedPromise || Date.now() - lastFetch > 5 * 60 * 1000) {
    lastFetch = Date.now();
    feedPromise = fetch(endpoint, { headers: { accept: "application/json" }, cache: force ? "no-store" : "default" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.detail || "Flux indisponible");
        return data;
      }).catch(error => { feedPromise = null; throw error; });
  }
  return feedPromise;
};
const subnetId = () => {
  const match = (document.getElementById("detailtitle")?.textContent || "").match(/SN\s*(\d{1,3})/i);
  const id = match ? Number(match[1]) : 0;
  return id >= 1 && id <= 255 ? id : 0;
};
const formatDate = value => {
  if (!value) return "Date non précisée";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date non précisée" :
    new Intl.DateTimeFormat("fr-FR", { day:"2-digit", month:"long", year:"numeric" }).format(date);
};
const render = async () => {
  const host = document.getElementById("tz-detail-panel-realisations"), id = subnetId();
  if (!host || !id) return;
  const sectionSelector = '[data-tz-rss-subnet="' + id + '"]';
  host.querySelectorAll("[data-tz-rss-subnet]").forEach(node => { if (node.dataset.tzRssSubnet !== String(id)) node.remove(); });
  let section = host.querySelector(sectionSelector);
  if (!section) {
    section = document.createElement("section");
    section.className = "tz-realizations-source-search";
    section.dataset.tzRssSubnet = String(id);
    section.innerHTML = '<div class="tz-realizations-intro"><strong>Actualités TAO Daily · SN' + id + '</strong><br>Veille automatique des articles qui mentionnent explicitement ce subnet. Une annonce publiée n’est pas une preuve de revenu encaissé ni de livraison terminée.</div><div class="tz-realizations-list" data-tz-rss-items><div class="tz-realizations-empty">Chargement des actualités…</div></div><div class="tz-realizations-foot"><a href="https://taodaily.io/feed/" target="_blank" rel="noopener noreferrer">Ouvrir le flux d’actualités ↗</a></div>';
    host.appendChild(section);
  }
  const list = section.querySelector("[data-tz-rss-items]");
  if (section.dataset.loaded === "1") return;
  try {
    const feed = await getFeed();
    if (subnetId() !== id) return;
    const items = (feed.items || []).filter(item => (item.subnets || []).includes(id))
      .sort((a,b) => (Date.parse(b.date)||0) - (Date.parse(a.date)||0));
    if (!items.length) {
      list.innerHTML = '<div class="tz-realizations-empty">Aucun article TAO Daily du flux actuel n’a été associé automatiquement à SN' + id + '. Ce résultat ne signifie pas que le subnet est inactif. <a href="https://taodaily.io/?s=SN' + id + '" target="_blank" rel="noopener noreferrer">Rechercher SN' + id + ' sur TAO Daily ↗</a></div>';
    } else {
      list.innerHTML = items.slice(0,20).map(item =>
        '<article class="tz-realization-card"><div class="tz-realization-head"><h4>' + esc(item.title) + '</h4><span class="tz-realization-status reported">Article détecté</span></div><div class="small">' + esc(formatDate(item.date)) + '</div>' +
        (item.excerpt ? '<p>' + esc(item.excerpt) + '</p>' : '') +
        '<div class="tz-realization-foot"><span>Veille éditoriale · TAO Daily</span><a href="' + esc(item.link) + '" target="_blank" rel="noopener noreferrer">Lire l’article ↗</a></div></article>'
      ).join("");
    }
    section.dataset.loaded = "1";
    section.dataset.count = String(items.length);
    section.dataset.source = feed.source || "rss";
  } catch (_) {
    list.innerHTML = '<div class="tz-realizations-empty">Le flux TAO Daily est momentanément inaccessible. Les fiches documentées déjà présentes restent consultables. <button type="button" data-tz-rss-retry>Réessayer</button></div>';
  }
};
const start = () => {
  const title = document.getElementById("detailtitle");
  if (title) new MutationObserver(() => render()).observe(title, { childList:true, characterData:true, subtree:true });
  document.querySelector("#tz-detail-tabs")?.addEventListener("click", event => {
    if (event.target.closest('[data-tab="realisations"]')) render();
  });
  document.getElementById("modal")?.addEventListener("click", event => {
    if (event.target.closest("[data-tz-rss-retry]")) {
      const section = document.querySelector("#tz-detail-panel-realisations [data-tz-rss-subnet]");
      if (section) { section.dataset.loaded = ""; const list = section.querySelector("[data-tz-rss-items]"); if (list) list.innerHTML = '<div class="tz-realizations-empty">Actualisation…</div>'; }
      getFeed(true).then(() => render()).catch(() => render());
    }
  });
  const modal = document.getElementById("modal");
  if (modal) new MutationObserver(() => { if (modal.classList.contains("open")) render(); }).observe(modal, { attributes:true, attributeFilter:["class"] });
  render();
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once:true }); else start();
})();