'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const {launch,root,sample,key,setup} = require('./helpers.cjs');

const types = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript',
  '.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};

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
  for (const name of ['app','storage','files','reports','google','cloud','sw','profile','pwa','resale']) {
    new Function(await fs.readFile(path.join(root,name+'.js'),'utf8'));
  }
  const manifest = JSON.parse(await fs.readFile(path.join(root,'manifest.webmanifest'),'utf8'));
  assert.equal(manifest.scope,'./');
  assert.equal(manifest.start_url,'./');
  const start = new URL(manifest.start_url,'https://minarypro.github.io/MiSetupTracker/manifest.webmanifest');
  assert.equal(new URL(manifest.id,start.origin).href,start.href);
  for (const icon of manifest.icons) await fs.access(path.join(root,icon.src.split('?')[0]));
  for (const size of [180,192,512]) {
    const png = await fs.readFile(path.join(root,'icon-'+size+'.png'));
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[size,size]);
  }
  assert.doesNotMatch(html,/<script[^>]+src="https?:/);
});

test('Migration depuis la version sans service worker et démarrage hors ligne sous un sous-dossier GitHub Pages', {timeout:30000}, async t => {
  let legacy = true;
  const server = http.createServer(async (req,res) => {
    const url = new URL(req.url,'http://localhost');
    if (!/^\/MiSetupTracker\/[\w.-]*$/.test(url.pathname)) {res.writeHead(404).end();return;}
    const name = url.pathname.split('/').pop() || 'index.html';
    if (legacy && name === 'index.html') {
      res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end('<title>Ancienne version</title>');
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
  const old = {items:[sample({name:'Test hors ligne'})]};
  await p.evaluate(async ([k,d])=>{
    localStorage.setItem(k,JSON.stringify(d));
    await caches.open('autre-application');
    const previous = await caches.open('misetuptracker:'+location.href+':1.9');
    await previous.put('./obsolete.js',new Response('ancien'));
  },[key,old]);
  legacy = false;
  await p.reload();
  await p.waitForFunction(()=>navigator.serviceWorker.controller);
  const keys = await p.evaluate(async()=>{
    const names = await caches.keys();
    const cache = await caches.open(names.find(k=>k.startsWith('misetuptracker:')));
    return {names,urls:(await cache.keys()).map(req=>req.url)};
  });
  assert.equal(keys.names.length,2);
  assert.ok(keys.names.includes('autre-application'));
  assert.ok(keys.urls.every(url => url.startsWith(home) && !url.includes('auth=')));
  for (const asset of ['index.html','app.js','google.js','cloud.js','files.js','reports.js','storage.js','resale.js','styles.css','icon.svg','manifest.webmanifest']) {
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

test('Installation guidée ou native et mode installé',async t=>{
  const browser=await launch();
  t.after(()=>browser.close());
  const p=await setup(browser,t);
  await p.click('#settingsBtn');
  await p.click('#installApp');
  assert.ok(await p.isVisible('#installHelp'));
  await p.evaluate(()=>{
    const event=new Event('beforeinstallprompt',{cancelable:true});
    event.prompt=async()=>{window.prompted=true;};
    event.userChoice=Promise.resolve({outcome:'accepted'});
    dispatchEvent(event);
  });
  await p.click('#installApp');
  assert.ok(await p.evaluate(()=>window.prompted));
  await p.evaluate(()=>dispatchEvent(new Event('appinstalled')));
  assert.ok(await p.isHidden('#installApp'));
  assert.equal(await p.textContent('#appMode'),'Installée');
});

for(const from of ['2.0','2.0.1','2.2.3']) test('Transition '+from+' → 2.3.0, report, activation, réparation, autre onglet et échec réseau', {timeout:60000},async t=>{
  let legacy=true, fault=false, next=false;
  const server=http.createServer(async(req,res)=>{
    const u=new URL(req.url,'http://localhost');
    if(!/^\/MiSetupTracker\/[\w.-]*$/.test(u.pathname))return res.writeHead(404).end();
    const name=u.pathname.split('/').pop()||'index.html';
    const send=body=>res.writeHead(200,{'Content-Type':types[path.extname(name)],'Cache-Control':'no-store'}).end(body);
    if(legacy && name==='index.html')return send('<script>navigator.serviceWorker.register("./sw.js?v='+from+'")</script>');
    if(legacy && name==='sw.js')return send('self.onactivate=e=>e.waitUntil(self.clients.claim());');
    if(fault && name==='styles.css')return res.writeHead(503).end();
    try{
      const data=await fs.readFile(path.join(root,name));
      if(next && ['index.html','sw.js','manifest.webmanifest'].includes(name))return send(data.toString().replaceAll('2.3.0','2.4.0'));
      send(data);
    }catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.close();server.closeAllConnections();});
  const browser=await launch();
  t.after(()=>browser.close());
  const ctx=await browser.newContext();
  await ctx.route('https://**',route=>route.abort());
  const home='http://127.0.0.1:'+server.address().port+'/MiSetupTracker/';
  const p=await ctx.newPage();
  p.setDefaultTimeout(11000);
  await p.goto(home);
  await p.waitForFunction(()=>navigator.serviceWorker.controller);
  const old={items:[sample()]};
  await p.evaluate(([k,d])=>localStorage.setItem(k,JSON.stringify(d)),[key,old]);
  legacy=false;
  await p.reload();
  await p.waitForSelector('#updateNotice');
  await p.click('#updateLater');
  assert.ok(await p.isHidden('#updateNotice'));
  await p.click('#settingsBtn');
  await Promise.all([p.waitForEvent('load'),p.click('#applyApp')]);
  await p.waitForFunction(()=>document.querySelector('#appReady')?.textContent==='Disponible');
  await p.click('#settingsBtn');
  await p.click('#checkApp');
  await p.waitForFunction(()=>document.querySelector('#appUpdateStatus').textContent.includes('à jour'));
  p.on('dialog',d=>d.accept());
  fault=true;
  await p.click('#resetApp');
  await p.waitForFunction(()=>document.querySelector('#cacheStatus').textContent.includes('impossible'));
  assert.ok(await p.evaluate(async()=>!!(await caches.match('./styles.css?v=2.3.0'))));
  fault=false;
  await p.click('#resetApp');
  await p.waitForFunction(()=>document.querySelector('#cacheStatus').textContent.includes('renouvelé'));
  assert.deepEqual(await p.evaluate(k=>JSON.parse(localStorage[k]),key),old);
  const other=await ctx.newPage();
  await other.goto(home);
  await other.click('.card-action');
  await other.fill('#fName','Saisie non validée');
  await p.bringToFront();
  if (!await p.isVisible('#settingsOverlay.show')) await p.click('#settingsBtn');
  const checkApp = p.locator('#checkApp');
  await checkApp.scrollIntoViewIfNeeded();
  next=true;
  await checkApp.click();
  await p.waitForSelector('#applyApp');
  await Promise.all([p.waitForEvent('load'),p.click('#applyApp')]);
  assert.equal(await p.textContent('#appVersion'),'2.4.0');
  assert.equal(await other.inputValue('#fName'),'Saisie non validée');
  await other.waitForFunction(()=>document.querySelector('#applyApp')?.textContent==='Recharger');
  assert.equal(await other.textContent('#appVersion'),'2.3.0');
  assert.deepEqual(await p.evaluate(k=>JSON.parse(localStorage[k]),key),old);
});
