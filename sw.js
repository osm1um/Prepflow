'use strict';

const CACHE_NAME = 'prepflow-cache-v2.9.0';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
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

function isCacheableResponse(res) {
  return !!(res && (res.ok || res.type === 'opaque'));
}

async function precacheAppShell(cache) {
  // Mit { cache: 'no-cache' } laden, damit der HTTP-Browsercache (z. B. GitHub Pages max-age=600)
  // keine veraltete Datei in den neuen atomaren Cache einschleppt.
  await Promise.all(APP_SHELL_ASSETS.map(async (assetUrl) => {
    const res = await fetch(assetUrl, { cache: 'no-cache' });
    if (!res || !res.ok) {
      throw new Error('Precache fehlgeschlagen für ' + assetUrl + ' (HTTP ' + (res ? res.status : '0') + ')');
    }
    await cache.put(assetUrl, res);
  }));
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

  await Promise.all(localTasks);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await precacheAppShell(cache);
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

function handleStrictCacheFirst(req, fallbackToIndex) {
  return caches.match(req).then((cached) => {
    // Strikt Cache-First ohne stilles Hintergrund-Überschreiben:
    // Verhindert Mixed-Version-Crashes; Updates laufen ausschließlich atomar über neuen CACHE_NAME.
    if (cached) {
      return cached;
    }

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
  if (req.cache === 'no-store') return;

  const url = new URL(req.url);

  // Externe KI-Aufrufe (Google Gemini API) niemals cachen oder abfangen
  if (url.hostname === 'generativelanguage.googleapis.com') {
    return;
  }

  // Eigene Origin: recipes.json & explizite no-cache Requests Network-First, App-Shell strikt atomar Cache-First
  if (url.origin === self.location.origin) {
    const isRecipesJson = url.pathname.endsWith('/recipes.json') || url.pathname === '/recipes.json';
    if (isRecipesJson || req.cache === 'no-cache') {
      event.respondWith(handleNetworkFirstWithCacheFallback(req, !isRecipesJson));
      return;
    }
    event.respondWith(handleStrictCacheFirst(req, true));
  }
});
