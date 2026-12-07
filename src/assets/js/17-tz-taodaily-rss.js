(() => {
"use strict";
const endpoint = "/api/taodaily";
const cache = new Map();
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const titleText = () => document.getElementById("detailtitle")?.textContent || "";
const subnetId = () => {
  const match = titleText().match(/SN\s*#?\s*(\d{1,3})/i);
  const id = match ? Number(match[1]) : 0;
  return id >= 1 && id <= 255 ? id : 0;
};
const subnetName = () => {
  const name = titleText().replace(/\bSN\s*#?\s*\d{1,3}\b/i, "")
    .replace(/^[\s:·—–|/,-]+|[\s:·—–|/,-]+$/g, "").trim();
  return name.length >= 3 ? name : "";
};
const getFeed = async (id, name, force = false) => {
  const key = id + ":" + name.toLowerCase();
  const current = cache.get(key);
  if (!force && current && Date.now() - current.time < 5 * 60 * 1000) return current.promise;
  const params = new URLSearchParams({ netuid: String(id) });
  if (name) params.set("name", name);
  const promise = fetch(endpoint + "?" + params.toString(), {
    headers: { accept: "application/json" },
    cache: force ? "no-store" : "default"
  }).then(async response => {
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Recherche temporairement indisponible");
    return data;
  }).catch(error => {
    cache.delete(key);
    throw error;
  });
  cache.set(key, { time: Date.now(), promise });
  return promise;
};
const formatDate = value => {
  if (!value) return "Date non précisée";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date non précisée" :
    new Intl.DateTimeFormat("fr-FR", { day:"2-digit", month:"long", year:"numeric" }).format(date);
};
const render = async () => {
  const host = document.getElementById("tz-detail-panel-realisations"), id = subnetId(), name = subnetName();
  if (!host || !id) return;
  const selector = '[data-tz-rss-subnet="' + id + '"]';
  host.querySelectorAll("[data-tz-rss-subnet]").forEach(node => {
    if (node.dataset.tzRssSubnet !== String(id)) node.remove();
  });
  let section = host.querySelector(selector);
  if (!section) {
    section = document.createElement("section");
    section.className = "tz-realizations-source-search";
    section.dataset.tzRssSubnet = String(id);
    section.innerHTML = '<div class="tz-realizations-intro"><strong>Réalisations et avancées · SN' + id + '</strong><br>Recherche automatique par numéro et nom du projet. Les titres sont traduits en français. Chaque fiche présente le statut de l’information et son intérêt potentiel ; la publication d’origine reste accessible pour vérifier les détails.</div><div class="tz-realizations-list" data-tz-rss-items><div class="tz-realizations-empty">Recherche des publications…</div></div><div class="tz-realizations-foot"><a href="https://taodaily.io/?s=SN' + id + '" target="_blank" rel="noopener noreferrer">Élargir la recherche ↗</a></div>';
    host.appendChild(section);
  }
  const list = section.querySelector("[data-tz-rss-items]");
  if (section.dataset.loaded === "1") return;
  try {
    const feed = await getFeed(id, name);
    if (subnetId() !== id) return;
    const items = (feed.items || []).filter(item => (item.subnets || []).includes(id))
      .sort((a,b) => (Date.parse(b.date)||0) - (Date.parse(a.date)||0));
    if (!items.length) {
      list.innerHTML = '<div class="tz-realizations-empty">Aucune publication n’a été retrouvée pour SN' + id + ' dans les recherches automatiques actuelles. Cela ne signifie pas que le subnet est inactif. <a href="https://taodaily.io/?s=SN' + id + '" target="_blank" rel="noopener noreferrer">Lancer une recherche complémentaire ↗</a></div>';
    } else {
      list.innerHTML = items.slice(0,12).map(item =>
        '<article class="tz-realization-card"><div class="tz-realization-head"><h4>' + esc(item.titleFr || "Traduction française momentanément indisponible") + '</h4><span class="tz-realization-status reported">Publication détectée</span></div><div class="small">' + esc(formatDate(item.date)) + '</div>' +
        (item.relevance ? '<div class="tz-relevance-badge ' + esc(item.relevance.level) + '" title="' + esc(item.relevance.reason) + '"><i></i>' + esc(item.relevance.label) + '</div>' : '') +
        (item.translationStatus === "original" ? '<p class="tz-translation-note">La traduction du titre est temporairement indisponible ; la publication d’origine reste accessible.</p>' : '') +
        '<p class="tz-realization-summary">Publication repérée pour ce subnet. Le titre est traduit en français ; consultez la publication pour contrôler les résultats, le périmètre et les éventuelles preuves commerciales.</p>' +
        '<div class="tz-realization-foot"><span>Veille éditoriale</span><a href="' + esc(item.link) + '" target="_blank" rel="noopener noreferrer">Lire la publication ↗</a></div></article>'
      ).join("");
    }
    section.dataset.loaded = "1";
    section.dataset.count = String(items.length);
  } catch (_) {
    list.innerHTML = '<div class="tz-realizations-empty">La recherche en direct est momentanément indisponible. Les fiches documentées déjà présentes restent consultables. <button type="button" data-tz-rss-retry>Réessayer</button></div>';
  }
};
const start = () => {
  const title = document.getElementById("detailtitle");
  if (title) new MutationObserver(() => render()).observe(title, { childList:true, characterData:true, subtree:true });
  document.querySelector("#tz-detail-tabs")?.addEventListener("click", event => {
    if (event.target.closest('[data-tab="realisations"]')) render();
  });
  document.getElementById("modal")?.addEventListener("click", event => {
    if (!event.target.closest("[data-tz-rss-retry]")) return;
    const section = document.querySelector("#tz-detail-panel-realisations [data-tz-rss-subnet]");
    const id = subnetId(), name = subnetName();
    if (!section || !id) return;
    section.dataset.loaded = "";
    const list = section.querySelector("[data-tz-rss-items]");
    if (list) list.innerHTML = '<div class="tz-realizations-empty">Actualisation…</div>';
    getFeed(id, name, true).then(() => render()).catch(() => render());
  });
  const modal = document.getElementById("modal");
  if (modal) new MutationObserver(() => { if (modal.classList.contains("open")) render(); })
    .observe(modal, { attributes:true, attributeFilter:["class"] });
  render();
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once:true }); else start();
})();