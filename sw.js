/* ============================================================================
   Service Worker — Solar Inverter Simulators Hub (iOS & Offline PWA)
   Caches Hub shell, icons, fonts, and all available inverter simulator pages.
   ============================================================================ */

const CACHE_NAME = 'inverter-hub-pwa-v1.2.0';

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './deye.jpg',
  './ttnergy.jpg',
  './offgrid.jpg'
];

const SIMULATOR_ASSETS = [
  './deye.html',
  './ttnergy.html',
  './offgrid.html'
];

// Cache optional simulator pages safely so install never fails if one file is added later
async function precacheOptionalAssets(cache, urls) {
  await Promise.allSettled(
    urls.map(async (url) => {
      try {
        const response = await fetch(new Request(url, { cache: 'reload' }));
        if (response && response.ok) {
          await cache.put(url, response.clone());
        }
      } catch (_) {
        // Ignore missing simulator files until the user places them in the folder
      }
    })
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await precacheOptionalAssets(cache, CORE_ASSETS);
      await precacheOptionalAssets(cache, SIMULATOR_ASSETS);
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data.type === 'REFRESH_CACHE') {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        await precacheOptionalAssets(cache, [...CORE_ASSETS, ...SIMULATOR_ASSETS]);
        const clients = await self.clients.matchAll({ includeUncontrolled: true });
        clients.forEach((client) => client.postMessage({ type: 'CACHE_REFRESHED' }));
      })()
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFonts =
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com';

  // 1. HTML Navigation requests: Stale-while-revalidate / Network-first with instant offline fallback
  if (request.mode === 'navigate' || (isSameOrigin && url.pathname.endsWith('.html'))) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            cache.put(request, networkResponse.clone());
            return networkResponse;
          }
          // Fall back to cache if non-OK
          const cached = await cache.match(request, { ignoreSearch: true });
          return cached || networkResponse;
        } catch (_) {
          // Offline mode: match exact page ignoring query params (e.g. index.html?back=1)
          const cached = await cache.match(request, { ignoreSearch: true });
          if (cached) return cached;
          return (await cache.match('./index.html')) || new Response('Offline', { status: 503 });
        }
      })()
    );
    return;
  }

  // 2. Local static assets & Google Fonts: Cache-first with background update
  if (isSameOrigin || isGoogleFonts) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request, { ignoreSearch: isSameOrigin });
        const networkFetch = fetch(request)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkFetch);
          return cached;
        }
        const net = await networkFetch;
        return net || new Response('', { status: 504 });
      })()
    );
  }
});
