'use strict';

const CACHE_NAME = 'prepflow-cache-v1.4';
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './logic.js',
  './ui.js',
  './recipes.json',
  './manifest.json'
];

const EXTERNAL_ASSET_HOSTS = [
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_ASSETS))
      .then(() => self.skipWaiting())
  );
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

function isCacheableResponse(res) {
  return !!(res && (res.ok || res.type === 'opaque'));
}

function handleCacheFirstWithRevalidate(req, fallbackToIndex) {
  return caches.match(req).then((cached) => {
    const networkFetch = fetch(req)
      .then((networkRes) => {
        if (isCacheableResponse(networkRes)) {
          const resClone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
        }
        return networkRes;
      })
      .catch(() => null);

    if (cached) {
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

  // Eigene Origin (App-Shell & recipes.json) Cache-First + stilles Update
  if (url.origin === self.location.origin) {
    event.respondWith(handleCacheFirstWithRevalidate(req, true));
    return;
  }

  // Externe Design-Assets (Tailwind CDN & Google Fonts) für echten Offline-Modus cachen
  if (EXTERNAL_ASSET_HOSTS.includes(url.hostname)) {
    event.respondWith(handleCacheFirstWithRevalidate(req, false));
  }
});