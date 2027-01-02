'use strict';

// Chaque version fonctionne avec sa propre liste de fichiers. Ne jamais mettre
// les réponses Firebase ni les données utilisateur dans le cache de l’application.
const VERSION = '2.3.0';
const root = self.registration.scope;
const prefix = 'misetuptracker:' + root + ':';
const shell = prefix + VERSION;
const assets = ['styles.css','resale.js','storage.js','google.js','cloud.js','files.js','reports.js','app.js',
  'pwa.js','profile.js','manifest.webmanifest','icon.svg','icon-180.png','icon-192.png','icon-512.png'];
const url = path => new URL(path, root).href;
const home = url('index.html');
const files = new Set([home,...assets.map(path => url(path + '?v=' + VERSION))]);

async function installShell() {
  const cache = await caches.open(shell);
  // addAll est atomique. Un téléchargement incomplet ne remplace pas la copie utilisable.
  await cache.addAll([...files].map(path => new Request(path,{cache:'reload',credentials:'omit'})));
}
self.addEventListener('install', event => event.waitUntil(installShell()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => k.startsWith(prefix) && k !== shell).map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('message', event => {
  const reply = data => event.ports[0]?.postMessage(data);
  if (event.data === 'INFO') reply({version:VERSION});
  if (event.data === 'ACTIVATE') event.waitUntil(self.skipWaiting());
  if (event.data === 'RESET') event.waitUntil((async () => {
    try {
      const current = await fetch(url('sw.js'),{cache:'no-store', credentials:'omit'});
      if (!current.ok) throw Error();
      if (!(await current.text()).includes("const VERSION = '"+VERSION+"';")) return reply({update:true});
      await installShell();
      reply({ok:true});
    } catch { reply({ok:false}); }
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('Authorization') || req.headers.has('Range')) return;
  const u = new URL(req.url);
  if (!u.href.startsWith(root)) return;
  if (req.mode === 'navigate') u.search = '';
  u.hash = '';
  const key = u.href === root ? home : u.href;
  if (!files.has(key)) return;
  event.respondWith(caches.open(shell).then(async cache => await cache.match(key) || fetch(req)));
});
