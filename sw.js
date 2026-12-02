'use strict';

const CACHE_NAME = 'prepflow-cache-v2.5.0';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './data.js',
  './logic.js',
  './ai.js',
  './ui-modals.js',
  './ui-views.js',
  './recipes.json',
  './manifest.json'
];

const OPTIONAL_LOCAL_ASSETS = [
  './icon-192.png',
  './icon-512.png'
];

const EXTERNAL_PRECACHE_URLS = [
  'https://cdn.tailwindcss.com',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap'
];

const EXTERNAL_ASSET_HOSTS = [
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

function isCacheableResponse(res) {
  return !!(res && (res.ok || res.type === 'opaque'));
}

async function precacheOptionalAssets(cache) {
  const localTasks = OPTIONAL_LOCAL_ASSETS.map(async (assetUrl) => {
    try {
      const res = await fetch(assetUrl, { cache: 'no-cache' });
      if (res && res.ok) {
        await cache.put(assetUrl, res.clone());
      }
    } catch (e) {
      // Optionales Asset (z. B. PNG-Icons noch nicht im Repo) still ignorieren
    }
  });

  const externalTasks = EXTERNAL_PRECACHE_URLS.map(async (assetUrl) => {
    try {
      const req = new Request(assetUrl, { mode: 'no-cors' });
      const res = await fetch(req);
      if (isCacheableResponse(res)) {
        await cache.put(req, res.clone());
      }
    } catch (e) {
      // Externer CDN-Fehler darf die PWA-Installation niemals blockieren
    }
  });

  await Promise.all([...localTasks, ...externalTasks]);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(APP_SHELL_ASSETS);
        await precacheOptionalAssets(cache);
      })
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function handleNetworkFirstWithCacheFallback(req, fallbackToIndex) {
  return fetch(req)
    .then((networkRes) => {
      if (isCacheableResponse(networkRes)) {
        const resClone = networkRes.clone();
        return caches.open(CACHE_NAME)
          .then((cache) => cache.put(req, resClone))
          .then(() => networkRes);
      }
      return networkRes;
    })
    .catch(() => {
      return caches.match(req).then((cached) => {
        if (cached) return cached;
        if (fallbackToIndex && req.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return new Response('Offline – Ressource nicht im Cache.', {
          status: 503,
          statusText: 'Service Unavailable',
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      });
    });
}

function handleCacheFirstWithRevalidate(event, req, fallbackToIndex) {
  return caches.match(req).then((cached) => {
    const networkFetch = fetch(req)
      .then((networkRes) => {
        if (isCacheableResponse(networkRes)) {
          const resClone = networkRes.clone();
          return caches.open(CACHE_NAME)
            .then((cache) => cache.put(req, resClone))
            .then(() => networkRes);
        }
        return networkRes;
      })
      .catch(() => null);

    if (cached) {
      if (event && typeof event.waitUntil === 'function') {
        event.waitUntil(networkFetch);
      }
      return cached;
    }

    return networkFetch.then((networkRes) => {
      if (networkRes) return networkRes;
      if (fallbackToIndex && req.mode === 'navigate') {
        return caches.match('./index.html');
      }
      return new Response('Offline – Ressource nicht im Cache.', {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    });
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  const url = new URL(req.url);

  // Externe KI-Aufrufe (Google Gemini API) niemals cachen oder abfangen
  if (url.hostname === 'generativelanguage.googleapis.com') {
    return;
  }

  // Eigene Origin: recipes.json & explizite no-cache Requests Network-First, App-Shell Cache-First + stilles Update
  if (url.origin === self.location.origin) {
    const isRecipesJson = url.pathname.endsWith('/recipes.json') || url.pathname === '/recipes.json';
    if (isRecipesJson || req.cache === 'no-cache') {
      event.respondWith(handleNetworkFirstWithCacheFallback(req, !isRecipesJson));
      return;
    }
    event.respondWith(handleCacheFirstWithRevalidate(event, req, true));
    return;
  }

  // Externe Design-Assets (Tailwind CDN & Google Fonts) für echten Offline-Modus cachen
  if (EXTERNAL_ASSET_HOSTS.includes(url.hostname)) {
    event.respondWith(handleCacheFirstWithRevalidate(event, req, false));
  }
});