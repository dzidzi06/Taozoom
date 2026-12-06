module.exports = async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'Method not allowed' }); }
  const feedUrl = 'https://taodaily.io/feed/';
  try {
    const upstream = await fetch(feedUrl, { headers: { accept: 'application/rss+xml, application/xml, text/xml' }, signal: AbortSignal.timeout(10000) });
    if (!upstream.ok) throw new Error('RSS upstream returned ' + upstream.status);
    const xml = await upstream.text();
    const decode = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
    const tag = (block, name) => {
      const m = block.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + name + '>', 'i'));
      return m ? decode(m[1]).trim() : '';
    };
    const items = [...xml.matchAll(/<item(?:\\s[^>]*)?>([\\s\\S]*?)<\\/item>/gi)].slice(0, 100).map(m => {
      const b = m[1], title = tag(b, 'title'), link = tag(b, 'link') || (b.match(/<link[^>]*href=["']([^"']+)/i) || [])[1] || '';
      const description = tag(b, 'description') || tag(b, 'content:encoded');
      const pubDate = tag(b, 'pubDate') || tag(b, 'dc:date');
      const guid = tag(b, 'guid') || link || title;
      const clean = s => s.replace(/<script[\\s\\S]*?<\\/script>/gi, ' ').replace(/<style[\\s\\S]*?<\\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\\s+/g, ' ').trim();
      const text = clean(title + ' ' + description);
      const ids = new Set();
      for (const re of [/\\bSN\\s*#?\\s*(\\d{1,3})\\b/gi, /\\bsubnet\\s*#?\\s*(\\d{1,3})\\b/gi, /\\bnetuid\\s*#?\\s*(\\d{1,3})\\b/gi]) {
        let x; while ((x = re.exec(text))) { const n = Number(x[1]); if (n >= 1 && n <= 131) ids.add(n); }
      }
      return { id: String(guid), title: clean(title), link, date: pubDate, excerpt: clean(description).slice(0, 700), subnets: [...ids] };
    }).filter(x => x.title && /^https:\\/\\/taodaily\\.io\\//i.test(x.link));
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600, stale-if-error=604800');
    return res.status(200).json({ items, fetchedAt: new Date().toISOString(), count: items.length });
  } catch (error) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'TAO Daily RSS temporarily unavailable', detail: 'The existing subnet dossiers remain available.' });
  }
};
