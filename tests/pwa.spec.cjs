'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const {launch,root,sample,key} = require('./helpers.cjs');

const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript',
  '.webmanifest':'application/manifest+json','.svg':'image/svg+xml'};

test('Version, précache et références des fichiers publiés',async () => {
  const html = await fs.readFile(path.join(root,'index.html'),'utf8');
  const sw = await fs.readFile(path.join(root,'sw.js'),'utf8');
  const version = sw.match(/const VERSION = '([^']+)'/)[1];
  assert.ok(html.includes('<title>MiSetupTracker ' + version + '</title>'));
  assert.ok(html.includes('id="appVersion">' + version + '</span>'));
  const scripts = [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)];
  assert.ok(scripts.length >= 7);
  for (const [,file] of scripts) {
    assert.ok(file.endsWith('?v='+version));
    assert.ok(sw.includes("'" + file.split('?')[0] + "'"));
    await fs.access(path.join(root,file.split('?')[0]));
  }
  for (const name of ['app','storage','files','reports','google','cloud','sw']) {
    new Function(await fs.readFile(path.join(root,name+'.js'),'utf8'));
  }
  const manifest = JSON.parse(await fs.readFile(path.join(root,'manifest.webmanifest'),'utf8'));
  assert.equal(manifest.scope,'./');
  for (const icon of manifest.icons) await fs.access(path.join(root,icon.src.split('?')[0]));
  assert.doesNotMatch(html,/<script[^>]+src="https?:/);
});

test('Migration PWA 2.0 vers 2.0.1 sans réinstallation puis redémarrage hors ligne', {timeout:40000}, async t => {
  let legacy = true;
  const server = http.createServer(async (req,res) => {
    const url = new URL(req.url,'http://localhost');
    if (!/^\/MiSetupTracker\/[\w.-]*$/.test(url.pathname)) {res.writeHead(404).end();return;}
    const name = url.pathname.split('/').pop() || 'index.html';
    if (legacy && name === 'index.html') {
      res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end('<script>navigator.serviceWorker.register("./sw.js?v=2.0")</script>');
      return;
    }
    if (legacy && name === 'sw.js') {
      res.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'no-store'}).end('self.onactivate=e=>e.waitUntil(self.clients.claim())');
      return;
    }
    try {
      const file = await fs.readFile(path.join(root,name));
      res.writeHead(200,{'Content-Type':types[path.extname(name)],'Cache-Control':'no-store'}).end(file);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{ if (server.listening) server.close(); });
  const home = 'http://127.0.0.1:'+server.address().port+'/MiSetupTracker/';
  const browser = await launch();
  t.after(()=>browser.close());
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror',err=>errors.push(err.message));
  p.setDefaultTimeout(7500);
  await p.goto(home);
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('?v=2.0'));
  const old = {items:[sample({name:'Test hors ligne'})]};
  await p.evaluate(async ([k,d])=>{
    localStorage.setItem(k,JSON.stringify(d));
    await caches.open('autre-application');
    const previous = await caches.open('misetuptracker:'+location.href+':2.0');
    await previous.put('./obsolete.js',new Response('ancien'));
  },[key,old]);
  legacy = false;
  await p.reload();
  await p.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('?v=2.0.1'));
  await p.waitForFunction(async () => {
    const names = await window.caches.keys();
    return names.includes('misetuptracker:'+location.href+':2.0.1') && !names.some(k => k.endsWith(':2.0'));
  });
  await p.reload();
  const keys = await p.evaluate(async()=>{
    const names = await caches.keys();
    const cache = await caches.open(names.find(k=>k.startsWith('misetuptracker:')));
    return {names,urls:(await cache.keys()).map(req=>req.url)};
  });
  assert.equal(keys.names.length,2,JSON.stringify(keys.names));
  assert.ok(keys.names.includes('autre-application'));
  assert.ok(keys.urls.every(url => url.startsWith(home) && !url.includes('auth=')));
  for (const asset of ['index.html','app.js','google.js','cloud.js','files.js','reports.js','storage.js','styles.css','icon.svg','manifest.webmanifest']) {
    assert.ok(keys.urls.some(url=>new URL(url).pathname.endsWith('/'+asset)),asset);
  }
  // Couper la source à la place du transport Playwright. Sous WebKit, le mode
  // offline du pilote peut interrompre la navigation avant le service worker.
  await new Promise(resolve => {server.close(resolve);server.closeAllConnections();});
  await p.reload();
  assert.match(await p.textContent('#content'),/Test hors ligne/);
  assert.deepEqual(await p.evaluate(k=>JSON.parse(localStorage[k]),key),old);
  await p.click('.card[data-id]');
  await p.fill('#fName','Modifié hors ligne');
  await p.click('#saveBtn');
  await p.goto(home+'index.html');
  assert.match(await p.textContent('#content'),/Modifié hors ligne/);
  assert.deepEqual(errors,[]);
});
