module.exports = async function handler(req, res) {
  const requestUrl = new URL(req.url || "/", "https://taozoom.local");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Method not allowed" }); }

  const decode = (value) => String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, code) => {
      const n = code[0].toLowerCase() === "x" ? parseInt(code.slice(1), 16) : parseInt(code, 10);
      return Number.isFinite(n) ? String.fromCodePoint(Math.min(n, 0x10ffff)) : _;
    })
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;|&#0?39;/g, "'");
  const clean = (value) => decode(value).replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  const field = (block, name) => {
    const safe = name.replace(/[.*+?^|[\]\\]/g, "\\$&");
    const match = block.match(new RegExp("<" + safe + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + safe + ">", "i"));
    return match ? decode(match[1]).trim() : "";
  };
  const atomLink = (block) => {
    const links = [...block.matchAll(/<link\b([^>]*)\/?\s*>/gi)];
    for (const match of links) {
      const attrs = match[1];
      const href = (attrs.match(/\bhref=["']([^"']+)["']/i) || [])[1];
      const rel = (attrs.match(/\brel=["']([^"']+)["']/i) || [])[1] || "alternate";
      if (href && (rel === "alternate" || !rel)) return decode(href);
    }
    return "";
  };
  const aliases = {
    3:["Teutonic"],4:["Targon"],6:["Numinous"],7:["Allways"],8:["Vanta"],
    11:["TrajectoryRL"],12:["Horde"],13:["Data Universe"],14:["Cacheon"],17:["404GEN"],
    19:["BlockMachine"],20:["Bounty Hunter"],22:["Desearch"],23:["Trishool"],
    24:["MS Computer"],25:["URnetwork","UR Network"],26:["Perturb"],27:["Komms"],
    28:["SayGM"],33:["ReadyAI"],34:["BitMind"],41:["Almanac"],42:["CADmind"],
    44:["Manako"],48:["Quantum Compute"],49:["Nepher Robotics"],
    51:["Lium"],53:["Engy"],55:["NIOME"],58:["Attune","Robotensor"],60:["Bitsec"],
    61:["RedTeam"],62:["Ridges"],63:["Enigma"],64:["Chutes"],65:["TPN"],66:["Conjectures","TorchLean"],
    67:["Harnyx","Tenexium"],68:["MetaNova"],70:["Fugal"],74:["Gittensor"],
    75:["Hippius"],79:["MVTRX"],80:["OpenRoboto"],81:["Reliquary"],
    85:["Vidaio"],87:["Provenonce"],90:["KubeTEE"],
    91:["Cascade"],92:["REAX"],93:["Bitcast"],94:["Cathedral"],
    97:["Ingot"],99:["Axonry"],103:["Terza Inference"],106:["Nodexo"],
    110:["Green Compute"],117:["Everyframe"],
    121:["Sundae","Sundae Bar"],127:["Zils"],132:["Kitani"]
  };
  const ambiguousAliases = new Set(["iota","zeus","ralph","synth","liquidity","noah","investing","actual","beam","claims","thor","affine","nova"]);
  const extractSubnetIds = (text) => {
    const ids = new Set();
    for (const regex of [/\b(?:SN|subnet|netuid)\s*#?\s*(\d{1,3})\b/gi, /\bSN[-_ ]?(\d{1,3})\b/gi]) {
      let match;
      while ((match = regex.exec(text))) {
        const id = Number(match[1]);
        if (id >= 1 && id <= 255) ids.add(id);
      }
    }
    const normalized = text.toLowerCase();
    for (const [id, terms] of Object.entries(aliases)) {
      if (terms.some((term) => {
        const escaped = term.replace(/[.*+?^|[\]\\]/g, "\\$&").toLowerCase().replace(/\s+/g, "\\s+");
        return new RegExp("(^|[^a-z0-9])" + escaped + "([^a-z0-9]|$)", "i").test(normalized);
      })) ids.add(Number(id));
    }
    return [...ids].sort((a,b) => a-b);
  };
  const normalizeItem = (raw) => {
    const title = clean(raw.title?.rendered || raw.title || "");
    const description = raw.excerpt?.rendered || raw.description || raw["content:encoded"] || raw.content?.rendered || raw.content || "";
    const link = raw.link || raw.url || "";
    let valid = false;
    try { const host = new URL(link).hostname; valid = host === "taodaily.io" || host.endsWith(".taodaily.io"); } catch (_) {}
    if (!title || !valid) return null;
    const excerpt = clean(description).slice(0, 900);
    const date = raw.pubDate || raw.isoDate || raw.date || raw.published || raw.updated || "";
    const id = String(raw.guid || raw.id || link || title);
    return { id, title, link, date, excerpt, subnets: extractSubnetIds(title + " " + link + " " + (excerpt.match(/\b(?:SN|subnet|netuid)\s*#?\s*\d{1,3}\b/i)?.[0] || "")), source: "TAO Daily" };
  };
  const parseXml = (xml) => {
    const blocks = [...xml.matchAll(/<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi)];
    return blocks.map((match) => {
      const block = match[2];
      const title = field(block, "title");
      const link = field(block, "link") || atomLink(block);
      const content = field(block, "content:encoded") || field(block, "content") || field(block, "description") || field(block, "summary");
      return normalizeItem({
        title, link, description: content,
        pubDate: field(block, "pubDate") || field(block, "published") || field(block, "updated") || field(block, "dc:date"),
        guid: field(block, "guid") || field(block, "id") || link
      });
    }).filter(Boolean);
  };
  const fetchText = async (url, accept) => {
    const response = await fetch(url, { headers: { accept }, signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error("Upstream returned " + response.status);
    return response.text();
  };


  // Traduction limitée au titre : évite les appels longs sur les extraits.
  const translateTitleToFrench = async (value) => {
    const title = String(value || "").trim();
    if (!title) return "";
    // Primary translation service.
    try {
      const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fr&dt=t&q=" + encodeURIComponent(title.slice(0, 500));
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.ok) {
        const data = await response.json();
        const translated = Array.isArray(data?.[0]) ? data[0].map(part => part?.[0] || "").join("").trim() : "";
        if (translated && translated.length > 1) return translated;
      }
    } catch (_) { /* Try the independent fallback below. */ }
    // Secondary free service, used only when the primary service fails.
    try {
      const fallbackUrl = "https://api.mymemory.translated.net/get?q=" + encodeURIComponent(title.slice(0, 450)) + "&langpair=en|fr";
      const fallbackResponse = await fetch(fallbackUrl, { signal: AbortSignal.timeout(5000) });
      if (fallbackResponse.ok) {
        const fallbackData = await fallbackResponse.json();
        const fallbackText = String(fallbackData?.responseData?.translatedText || "").trim();
        if (fallbackText && fallbackText.length > 1 && fallbackData?.responseStatus === 200) return fallbackText;
      }
    } catch (_) { /* Keep the original title if both translation services are unavailable. */ }
    return "";
  };
  const enrichFrenchTitles = async (items) => {
    const queue = items;
    let cursor = 0;
    await Promise.all(Array.from({length: 8}, async () => {
      while (cursor < queue.length) {
        const item = queue[cursor++];
        const translated = await translateTitleToFrench(item.title);
        item.titleFr = translated || item.title;
        item.translationStatus = translated ? "fr" : "original";
      }
    }));
  };
  const classifyRelevance = (item) => {
    const text = (item.title + " " + item.excerpt).toLowerCase();
    const hardEvidence = /on-chain|on chain|transaction hash|independent benchmark|benchmark indépendant|third-party benchmark|benchmark tiers|public dataset|jeu de données public|open[- ]source weights|poids ouverts|public api|api publique|verified revenue|revenu.*vérifi|audited|audité|benchmark public|benchmark publié|première place|classé premier|top 10|score de \\d|\\d+(?:[,.]\\d+)?%|millions? de tokens|milliards? de tokens|utilisateurs uniques|clients facturés|facturés sur \\d+ jours|vulnérabilités détectées|modèle publié|produit lancé|mainnet lancé|trafic.*par minute|flux .*observé sur la chaîne/i.test(text);
    const weak = /rumou?r|speculation|may launch|could launch|plans to|aims to|ambition|teaser|roadmap|coming soon|exploring|vision|en discussion|pourrait|envisage|à venir/i.test(text);
    const announcement = /announc|partnership|partner|launch|launched|release|released|pilot|deal|agreement|collaboration|annonce|partenariat|lancement|lancé|accord|pilote|collaboration/i.test(text);
    if (hardEvidence) return {level:"high",label:"Pertinente",reason:"Élément concret ou vérifiable mentionné dans la publication"};
    if (weak || (!announcement && text.length < 180)) return {level:"low",label:"Faible valeur",reason:"Information trop vague ou sans élément concret suffisant"};
    return {level:"medium",label:"À surveiller",reason:"Annonce ou résultat rapporté qui demande une confirmation indépendante"};
  };

  const queryValue = (key) => {
    const value = req.query && req.query[key];
    if (typeof value === "string") return value;
    try { return new URL(req.url || "/", "https://taozoom.local").searchParams.get(key) || ""; } catch (_) { return ""; }
  };
  const rawNetuid = queryValue("netuid").trim();
  const netuid = rawNetuid ? Number(rawNetuid) : null;
  const summaryOnly = queryValue("summary") === "1" && netuid !== null;
  if (rawNetuid && (!Number.isInteger(netuid) || netuid < 1 || netuid > 255)) {
    return res.status(400).json({ error: "Invalid netuid" });
  }
  const subnetName = queryValue("name").replace(/[<>]/g, "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  const searchTerms = netuid ? [...new Set([
    "SN" + netuid,
    "subnet " + netuid,
    ...(subnetName.length >= 3 ? [subnetName] : [])
  ])] : [];
  const searchPromise = searchTerms.length ? Promise.allSettled(searchTerms.map(async (term) => {
    const url = "https://taodaily.io/wp-json/wp/v2/posts?search=" + encodeURIComponent(term) +
      "&per_page=50&orderby=date&order=desc&_fields=id,date,link,title,excerpt,content";
    const json = await fetchText(url, "application/json");
    const posts = JSON.parse(json);
    if (!Array.isArray(posts)) throw new Error("Invalid search response");
    return { term, posts };
  })) : Promise.resolve([]);

  try {
    let items = [], source = summaryOnly ? "wordpress-search-summary" : "rss";
    if (!summaryOnly) {
      try {
        const xml = await fetchText("https://taodaily.io/feed/", "application/rss+xml, application/atom+xml, application/xml, text/xml");
        items = parseXml(xml);
        if (!items.length) throw new Error("Feed XML contains no readable entries");
      } catch (_) {
        source = netuid ? "wordpress-search" : "wordpress-api";
        if (!netuid) {
          try {
            const json = await fetchText("https://taodaily.io/wp-json/wp/v2/posts?per_page=100&_fields=id,date,link,title,excerpt,content", "application/json");
            const posts = JSON.parse(json);
            if (Array.isArray(posts)) items = posts.map(normalizeItem).filter(Boolean);
          } catch (_) { /* Search requests below remain an independent fallback. */ }
        }
      }
    }

    const searched = await searchPromise;
    const searchSuccesses = searched.filter(result => result.status === "fulfilled").length;
    const searchTotal = searchTerms.length;
    const searchComplete = !netuid || (searchTotal > 0 && searchSuccesses === searchTotal);
    for (const result of searched) {
      if (result.status !== "fulfilled") continue;
      const { term, posts } = result.value;
      for (const post of posts) {
        const title = clean(post.title?.rendered || post.title || "");
        const excerpt = clean(post.excerpt?.rendered || post.excerpt || "");
        const content = clean(post.content?.rendered || post.content || "");
        const focusedText = (title + " " + excerpt).toLowerCase();
        const titleSubnetIds = extractSubnetIds(title);
        const numericTerm = term.match(/^(?:SN|subnet\s+)(\d{1,3})$/i);
        let matches = false;
        if (numericTerm) {
          const id = Number(numericTerm[1]);
          const numericPattern = new RegExp("\\b(?:SN|subnet|netuid)\\s*#?\\s*" + id + "\\b|\\bSN[-_ ]" + id + "\\b", "i");
          matches = numericPattern.test(focusedText);
        } else {
          const normalizedText = focusedText.replace(/[^a-z0-9]+/g, " ").trim();
          const normalizedTerm = term.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          matches = normalizedTerm.length >= 3 && normalizedText.includes(normalizedTerm) &&
            (!ambiguousAliases.has(normalizedTerm) || new RegExp("\\b(?:SN|subnet|netuid)\\s*#?\\s*" + netuid + "\\b|\\bSN[-_ ]" + netuid + "\\b", "i").test(focusedText));
        }
        if (!matches) continue;
        if (netuid && titleSubnetIds.length && !titleSubnetIds.includes(netuid)) continue;
        const item = normalizeItem(post);
        if (!item) continue;
        if (netuid) item.subnets = [...new Set([...(item.subnets || []), netuid])];
        items.push(item);
      }
    }
    if (!items.length && !netuid) throw new Error("No readable publications returned");
    if (netuid && !searchComplete) throw new Error("TAO Daily subnet search incomplete");

    const unique = new Map();
    for (const item of items) {
      const key = item.id || item.link;
      if (!unique.has(key)) unique.set(key, item);
      else if (netuid) {
        const current = unique.get(key);
        current.subnets = [...new Set([...(current.subnets || []), ...(item.subnets || [])])];
      }
    }
    // Filtrer par subnet avant traduction : les 12 publications affichées doivent toutes être traduites.
    const subnetItems = [...unique.values()]
      .filter(item => !netuid || (item.subnets || []).includes(netuid))
      .sort((a,b) => (Date.parse(b.date)||0) - (Date.parse(a.date)||0));
    const now = Date.now(), windowMs = 90 * 86400000;
    const evidence = netuid ? subnetItems.filter(item => {
      const at = Date.parse(item.date || "");
      return Number.isFinite(at) && at <= now && now - at <= windowMs;
    }) : [];
    let launches = 0, partnerships = 0;
    for (const item of evidence) {
      const text = (item.title + " " + item.excerpt).toLowerCase();
      if (/parten|partner|alliance|joint venture|collaboration/.test(text)) partnerships++;
      else if (/launch|lancement|launched|mainnet|mise à jour|update|version|release|déploie|déploiement/.test(text)) launches++;
    }
    const points = launches + partnerships * 2;
    const score = Math.max(0, Math.min(100, Math.min(6, points) / 6 * 100));
    const latestAt = evidence.reduce((latest, item) => Math.max(latest, Date.parse(item.date || "") || 0), 0);
    const delivery = netuid ? {
      complete: searchComplete, launches, partnerships, publications: evidence.length,
      points, score, status: score >= 60 ? "green" : score > 0 ? "yellow" : "red",
      window_days: 90, verified_at: new Date(now).toISOString(),
      latest_publication_at: latestAt ? new Date(latestAt).toISOString() : null,
      search_successes: searchSuccesses, search_total: searchTotal,
      detail: launches + " développement(s)/lancement(s) et " + partnerships + " partenariat(s) TAO Daily vérifiés sur 90 jours"
    } : null;
    if (summaryOnly) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", (searchComplete ? "s-maxage=600, stale-while-revalidate=600" : "s-maxage=60, stale-while-revalidate=120") + ", stale-if-error=3600");
      return res.status(200).json({ items: [], delivery, fetchedAt: new Date(now).toISOString(), count: 0, source, netuid, complete: searchComplete, search_successes: searchSuccesses, search_total: searchTotal });
    }
    const result = subnetItems.slice(0,12);
    await enrichFrenchTitles(result);
    for (const item of result) item.relevance = classifyRelevance(item);
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=600, stale-if-error=3600");
    return res.status(200).json({ items: result, delivery, fetchedAt: new Date(now).toISOString(), count: result.length, source, netuid, complete: searchComplete, search_successes: searchSuccesses, search_total: searchTotal });
  } catch (_) {
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");
    return res.status(502).json({ error: "Subnet publications temporarily unavailable", items: [], detail: "The saved subnet dossiers remain available; retry the live search shortly." });
  }
};
