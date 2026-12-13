const CACHE_PREFIX = 'turath-pwa-';
const CACHE_VERSION = 'v2';
const CORE_CACHE = CACHE_PREFIX + CACHE_VERSION + '-core';
const PAGE_CACHE = CACHE_PREFIX + CACHE_VERSION + '-pages';
const ASSET_CACHE = CACHE_PREFIX + CACHE_VERSION + '-assets';
const CORE_URLS = [
  '/',
  '/manifest.json',
  '/android-chrome-192x192.png',
  '/android-chrome-512x512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CORE_CACHE)
      .then((cache) => cache.addAll(CORE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && ![
            CORE_CACHE,
            PAGE_CACHE,
            ASSET_CACHE
          ].includes(key))
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

async function trimAssetCache(cache, maxEntries = 60) {
  const keys = await cache.keys();
  if (keys.length > maxEntries) {
    await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const pages = await caches.open(PAGE_CACHE);
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          await pages.put(request, response.clone());
        }
        return response;
      } catch {
        return await pages.match(request)
          || await caches.match(request)
          || await caches.match('/');
      }
    })());
    return;
  }

  const isAppAsset =
    ['script', 'style', 'font'].includes(request.destination)
    || /^\/(?:android-chrome-.*\.png|apple-touch-icon\.png|favicon(?:-\d+x\d+)?\.png|favicon\.ico)$/.test(url.pathname);

  if (!isAppAsset) return;

  event.respondWith((async () => {
    const cache = await caches.open(ASSET_CACHE);
    const cached = await cache.match(request);
    if (cached) {
      event.waitUntil(fetch(request).then(async (response) => {
        if (response && response.ok) {
          await cache.put(request, response.clone());
          await trimAssetCache(cache);
        }
      }).catch(() => {}));
      return cached;
    }

    try {
      const response = await fetch(request);
      if (response && response.ok) {
        await cache.put(request, response.clone());
        await trimAssetCache(cache);
      }
      return response;
    } catch {
      return Response.error();
    }
  })());
});
