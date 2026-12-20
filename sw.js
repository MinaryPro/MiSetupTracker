'use strict';

// N’intercepter que les fichiers statiques de cette application, même si plusieurs
// sites GitHub Pages partagent l’origine. Aucun jeton ni appel Firebase en cache.
const VERSION = '2.0.1';
const PREFIX = 'misetuptracker:' + self.registration.scope + ':';
const CACHE = PREFIX + VERSION;
const assets = ['styles.css','storage.js','google.js','cloud.js','files.js','reports.js','app.js','manifest.webmanifest','icon.svg'];
const shell = ['./index.html', ...assets.map(path => './' + path + '?v=' + VERSION)];
const urls = new Set(shell.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache =>
    cache.addAll(shell.map(path => new Request(path, {cache:'reload'})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const scope = new URL(self.registration.scope);
  if (url.origin !== scope.origin) return;
  if (request.mode === 'navigate' &&
      (url.pathname === scope.pathname || url.pathname === scope.pathname + 'index.html')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request, {cache:'no-cache'});
        if (response.ok) return response;
        return await cache.match('./index.html') || response;
      } catch { return cache.match('./index.html'); }
    })());
  } else if (urls.has(url.href)) {
    event.respondWith(caches.open(CACHE).then(async cache => await cache.match(request) || fetch(request)));
  }
});
