/* TaoZoom offline/API resilience cache. Public JSON GET responses only. */
const CACHE_NAME = 'taozoom-api-fallback-v1';
const MAX_STALE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 100;
const MAX_RESPONSE_BYTES = 512 * 1024;
const PRUNE_INTERVAL_MS = 30 * 60 * 1000;
let lastPruneAt = 0;

self.addEventListener('install', event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith('taozoom-api-fallback-') && name !== CACHE_NAME)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

function isCacheableApiRequest(request, url) {
  return request.method === 'GET' &&
    url.origin === self.location.origin &&
    (url.pathname === '/api/data' || url.pathname === '/api/data/') &&
    !url.searchParams.has('no_cache');
}

async function pruneCache(cache) {
  const keys = await cache.keys();
  const now = Date.now();
  const entries = [];
  for (const request of keys) {
    const response = await cache.match(request);
    const savedAt = Number(response && response.headers.get('x-tz-cache-saved-at')) || 0;
    if (!savedAt || now - savedAt > MAX_STALE_MS) {
      await cache.delete(request);
    } else {
      entries.push({ request, savedAt });
    }
  }
  entries.sort((a, b) => a.savedAt - b.savedAt);
  while (entries.length > MAX_ENTRIES) {
    const oldest = entries.shift();
    await cache.delete(oldest.request);
  }
}

async function cachedFallback(cache, request, reason) {
  const saved = await cache.match(request);
  if (!saved) return null;
  const savedAt = Number(saved.headers.get('x-tz-cache-saved-at')) || 0;
  if (!savedAt || Date.now() - savedAt > MAX_STALE_MS) {
    await cache.delete(request);
    return null;
  }
  const headers = new Headers(saved.headers);
  headers.set('X-TaoZoom-Cache', 'stale-fallback');
  headers.set('X-TaoZoom-Cache-Age', String(Math.max(0, Math.floor((Date.now() - savedAt) / 1000))));
  headers.set('X-TaoZoom-Cache-Reason', reason);
  return new Response(await saved.arrayBuffer(), {
    status: saved.status,
    statusText: saved.statusText,
    headers
  });
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (!isCacheableApiRequest(request, url)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(request);
      if (response.ok && /application\\/(?:[a-z.+-]*\\+)?json/i.test(response.headers.get('content-type') || '')) {
        // Renvoyer le réseau sans attendre l'écriture ou le nettoyage du cache.
        event.waitUntil((async () => {
          try {
            const bytes = await response.clone().arrayBuffer();
            if (bytes.byteLength <= MAX_RESPONSE_BYTES) {
              const headers = new Headers(response.headers);
              headers.set('X-TaoZoom-Cache-Saved-At', String(Date.now()));
              const stored = new Response(bytes, {
                status: response.status,
                statusText: response.statusText,
                headers
              });
              await cache.put(request, stored);
            }
            const now = Date.now();
            if (now - lastPruneAt >= PRUNE_INTERVAL_MS) {
              lastPruneAt = now;
              await pruneCache(cache);
            }
          } catch (_) {
            // Le cache ne doit jamais ralentir ni empêcher une réponse réseau valide.
          }
        })());
        return response;
      }
      if (response.status === 429 || response.status >= 500) {
        const fallback = await cachedFallback(cache, request, 'http-' + response.status);
        if (fallback) return fallback;
      }
      return response;
    } catch (error) {
      const fallback = await cachedFallback(cache, request, 'network-error');
      if (fallback) return fallback;
      throw error;
    }
  })());
});
