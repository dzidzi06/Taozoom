const FEEDS = [
  "https://taodaily.io/feed/",
  "https://taodaily.io/feed/?paged=2",
  "https://taodaily.io/feed/?paged=3"
];

function decode(value) {
  return String(value || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'");
}

function tag(xml, name) {
  const match = xml.match(new RegExp("<" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)<\\/" + name + "\\s*>", "i"));
  return match ? decode(match[1]).trim() : "";
}

function plainText(value) {
  return decode(value).replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function itemUrl(xml) {
  const atom = xml.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  return atom ? decode(atom[1]) : tag(xml, "link") || tag(xml, "guid");
}

function isTaoDailyUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "taodaily.io" || url.hostname.endsWith(".taodaily.io"));
  } catch (_) {
    return false;
  }
}

function extractNetuids(text) {
  const ids = new Set();
  const patterns = [
    /\bSN\s*#?\s*(\d{1,3})\b/gi,
    /\bsubnet\s*(?:number|no\.?|n°|#)?\s*(\d{1,3})\b/gi,
    /\bnetuid\s*[:#]?\s*(\d{1,3})\b/gi
  ];
  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const id = Number(match[1]);
      if (id >= 1 && id <= 256) ids.add(id);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

function parseFeed(xml) {
  const blocks = xml.match(/<(?:item|entry)\b[\s\S]*?<\/(?:item|entry)\s*>/gi) || [];
  return blocks.map(block => {
    const title = plainText(tag(block, "title"));
    const description = tag(block, "description") || tag(block, "summary");
    const content = tag(block, "content:encoded") || tag(block, "content") || "";
    const categories = [...block.matchAll(/<category\b[^>]*>([\s\S]*?)<\/category\s*>/gi)]
      .map(m => plainText(m[1])).join(" ");
    const excerpt = plainText(content || description).slice(0, 900);
    const url = itemUrl(block);
    const published = tag(block, "pubDate") || tag(block, "published") || tag(block, "updated") || tag(block, "dc:date");
    const date = published && Number.isFinite(Date.parse(published)) ? new Date(published).toISOString() : null;
    const netuids = extractNetuids([title, excerpt, categories].join(" "));
    if (!title || !isTaoDailyUrl(url)) return null;
    return { title, excerpt, url, date, netuids };
  }).filter(Boolean);
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const rawId = req.query && req.query.netuid;
  const netuid = rawId === undefined ? null : Number(rawId);
  if (netuid !== null && (!Number.isInteger(netuid) || netuid < 1 || netuid > 256)) {
    return res.status(400).json({ error: "Invalid netuid" });
  }

  res.setHeader("Cache-Control", "public, s-maxage=600, stale-while-revalidate=3600");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const feeds = FEEDS.slice();
  if (netuid !== null) {
    feeds.push("https://taodaily.io/?s=SN" + netuid + "&feed=rss2");
    feeds.push("https://taodaily.io/?s=subnet%20" + netuid + "&feed=rss2");
  }

  const results = await Promise.allSettled(feeds.map(async url => {
    const response = await fetch(url, {
      headers: { accept: "application/rss+xml, application/atom+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(9000)
    });
    if (!response.ok) throw new Error("Feed HTTP " + response.status);
    return parseFeed(await response.text());
  }));

  const successful = results.filter(result => result.status === "fulfilled");
  if (!successful.length) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(502).json({ error: "News feed temporarily unavailable", items: [] });
  }

  const byUrl = new Map();
  for (const result of successful) {
    for (const item of result.value) {
      const previous = byUrl.get(item.url);
      if (!previous || (item.excerpt && item.excerpt.length > previous.excerpt.length)) {
        byUrl.set(item.url, item);
      }
    }
  }

  const all = [...byUrl.values()].sort((a, b) =>
    (Date.parse(b.date || "") || 0) - (Date.parse(a.date || "") || 0)
  );
  const items = netuid === null ? all : all.filter(item => item.netuids.includes(netuid));
  return res.status(200).json({
    items,
    total: items.length,
    feedPages: successful.length,
    updatedAt: new Date().toISOString()
  });
};
