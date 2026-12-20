(() => {
  "use strict";

  const CACHE_TTL = 10 * 60 * 1000;
  const cache = new Map();
  let activeRequest = null;
  let lastSubnet = null;

  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[char]));

  function subnetId() {
    const title = document.getElementById("detailtitle")?.textContent || "";
    const match = title.match(/SN\s*#?\s*(\d{1,3})/i);
    if (!match) return null;
    const id = Number(match[1]);
    return Number.isInteger(id) && id >= 1 && id <= 256 ? id : null;
  }

  function panel() {
    return document.getElementById("tz-detail-panel-realisations");
  }

  function ensureStyles() {
    if (document.getElementById("tz-live-news-style")) return;
    const style = document.createElement("style");
    style.id = "tz-live-news-style";
    style.textContent = [
      "#tz-live-news{margin:18px 0 4px;padding-top:14px;border-top:1px solid var(--line,#263548)}",
      "#tz-live-news .tz-live-news-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}",
      "#tz-live-news h3{margin:0;font-size:14px}",
      "#tz-live-news .tz-live-news-meta{font-size:11px;color:var(--muted,#91a2b9)}",
      "#tz-live-news .tz-live-news-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:10px}",
      "#tz-live-news .tz-live-news-card{padding:12px 14px;border:1px solid var(--line,#263548);border-radius:10px;background:var(--panel,#101a29)}",
      "#tz-live-news .tz-live-news-card h4{margin:0 0 7px;font-size:13px;line-height:1.45}",
      "#tz-live-news .tz-live-news-card p{margin:7px 0;font-size:12px;line-height:1.5;color:var(--muted,#91a2b9)}",
      "#tz-live-news .tz-live-news-card a{font-size:11px;color:var(--green,#55d6a0)}",
      "#tz-live-news .tz-live-news-empty{padding:12px;border:1px solid var(--line,#263548);border-radius:9px;color:var(--muted,#91a2b9);font-size:12px}",
      "#tz-live-news button{font:inherit;font-size:11px;padding:5px 9px;border:1px solid var(--line,#526176);border-radius:7px;background:transparent;color:inherit;cursor:pointer}",
      "@media(max-width:600px){#tz-live-news .tz-live-news-head{align-items:flex-start;flex-direction:column}}"
    ].join("");
    document.head.appendChild(style);
  }

  function getHost() {
    const host = panel();
    if (!host) return null;
    ensureStyles();
    let target = host.querySelector("#tz-live-news");
    if (!target) {
      target = document.createElement("section");
      target.id = "tz-live-news";
      target.setAttribute("aria-live", "polite");
      host.appendChild(target);
    }
    return target;
  }

  function safeArticleUrl(value) {
    try {
      const url = new URL(value);
      if (url.protocol !== "https:" || !(url.hostname === "taodaily.io" || url.hostname.endsWith(".taodaily.io"))) return null;
      return url.href;
    } catch (_) {
      return null;
    }
  }

  function formatDate(value) {
    if (!value || !Number.isFinite(Date.parse(value))) return "Date non précisée";
    return new Date(value).toLocaleDateString("fr-FR");
  }

  function render(target, id, items, updatedAt) {
    const rows = (Array.isArray(items) ? items : []).filter(item => safeArticleUrl(item.url)).slice(0, 8);
    const refreshed = updatedAt ? " · collecte " + formatDate(updatedAt) : "";
    const header = '<div class="tz-live-news-head"><div><h3>Veille TAO Daily · SN' + id + '</h3><div class="tz-live-news-meta">Articles détectés automatiquement' + esc(refreshed) + '</div></div><button type="button" data-tz-live-refresh>Actualiser</button></div>';
    if (!rows.length) {
      target.innerHTML = header + '<div class="tz-live-news-empty">Aucune publication explicitement rattachée à SN' + id + ' dans les flux consultés. Cela ne signifie pas que le subnet est inactif.</div>';
    } else {
      target.innerHTML = header + '<div class="tz-live-news-list">' + rows.map(item => {
        const url = safeArticleUrl(item.url);
        return '<article class="tz-live-news-card"><h4>' + esc(item.title) + '</h4>' +
          '<div class="tz-live-news-meta">' + esc(formatDate(item.date)) + '</div>' +
          (item.excerpt ? '<p>' + esc(item.excerpt.slice(0, 420)) + '</p>' : '') +
          '<a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Lire l’article ↗</a></article>';
      }).join("") + '</div>';
    }
    target.querySelector("[data-tz-live-refresh]")?.addEventListener("click", () => load(true));
  }

  async function load(force) {
    const id = subnetId();
    const target = getHost();
    if (!id || !target) return;
    const cached = cache.get(id);
    if (!force && cached && Date.now() - cached.savedAt < CACHE_TTL) {
      render(target, id, cached.items, cached.updatedAt);
      return;
    }
    if (activeRequest) activeRequest.abort();
    activeRequest = new AbortController();
    const request = activeRequest;
    lastSubnet = id;
    target.innerHTML = '<div class="tz-live-news-empty">Chargement de la veille TAO Daily pour SN' + id + '…</div>';
    try {
      const response = await fetch("/api/news?netuid=" + encodeURIComponent(id), {
        headers: { accept: "application/json" },
        signal: request.signal
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const payload = await response.json();
      if (request !== activeRequest || id !== subnetId()) return;
      const items = Array.isArray(payload.items) ? payload.items : [];
      cache.set(id, { items, updatedAt: payload.updatedAt || null, savedAt: Date.now() });
      render(target, id, items, payload.updatedAt || null);
    } catch (error) {
      if (error.name === "AbortError") return;
      if (id !== subnetId()) return;
      target.innerHTML = '<div class="tz-live-news-empty">Veille TAO Daily temporairement indisponible. Les autres informations du subnet restent accessibles.</div>';
    }
  }

  function isNewsTabActive() {
    const tab = document.querySelector('#tz-detail-tabs [data-tab="realisations"]');
    const host = panel();
    return !!tab && (tab.getAttribute("aria-selected") === "true" || !!host?.classList.contains("active"));
  }

  function start() {
    const nav = document.getElementById("tz-detail-tabs");
    const modal = document.getElementById("modal");
    const title = document.getElementById("detailtitle");
    if (!nav || !modal) return;

    nav.addEventListener("click", event => {
      if (event.target.closest('[data-tab="realisations"]')) {
        window.setTimeout(() => load(false), 0);
      }
    });

    const refreshIfVisible = () => {
      if (modal.classList.contains("open") && isNewsTabActive()) {
        const id = subnetId();
        if (id && id !== lastSubnet) load(false);
      }
    };

    new MutationObserver(refreshIfVisible).observe(modal, {
      attributes: true,
      attributeFilter: ["class"]
    });
    if (title) new MutationObserver(refreshIfVisible).observe(title, {
      childList: true,
      characterData: true,
      subtree: true
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
