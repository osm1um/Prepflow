'use strict';

const CACHE_NAME = 'prepflow-cache-v1.3';
const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './logic.js',
  './ui.js',
  './recipes.json',
  './manifest.json'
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

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'GET') return;

  const url = new URL(req.url);

  // Externe KI-Aufrufe (Google Gemini API) niemals cachen oder abfangen
  if (url.hostname === 'generativelanguage.googleapis.com') {
    return;
  }

  // Nur eigene Origin (App-Shell & recipes.json) Cache-First bedienen
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) {
          // Im Hintergrund still aktualisieren, falls online
          fetch(req)
            .then((networkRes) => {
              if (networkRes && networkRes.ok) {
                caches.open(CACHE_NAME).then((cache) => cache.put(req, networkRes.clone()));
              }
            })
            .catch(() => {});
          return cached;
        }

        return fetch(req)
          .then((networkRes) => {
            if (networkRes && networkRes.ok) {
              const resClone = networkRes.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
            }
            return networkRes;
          })
          .catch(() => {
            if (req.mode === 'navigate') {
              return caches.match('./index.html');
            }
            return new Response('Offline – Ressource nicht im Cache.', {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'text/plain; charset=utf-8' }
            });
          });
      })
    );
  }
});