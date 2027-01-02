'use strict';
const {test,beforeEach,after} = require('node:test');
const assert = require('node:assert/strict');
const {launch,setup,state,sample,key} = require('./helpers.cjs');

let browser;
beforeEach(async () => { browser ??= await launch(); });
after(async () => { await browser?.close(); });

const config = {
  enabled:true, baseUrl:'https://demo-test.europe-west1.firebasedatabase.app',
  uid:'fictif', apiKey:'test-only', idToken:'factice', refreshToken:'local-test', expiresAt:Date.now()+3600000
};
const data = {items:[sample()]};
function simulate() {
  const mock = window.mock = {writes:[], reads:0, connections:0, refreshes:0, remote:null};
  window.EventSource = class extends EventTarget {
    constructor(url) {
      super();
      mock.connections++;
      mock.stream = this;
      mock.path = new URL(url).pathname;
    }
    close() { this.closed = true; }
  };
  mock.emit = value => {
    mock.remote = value;
    mock.stream.dispatchEvent(new MessageEvent('put',{data:JSON.stringify({path:'/',data:value})}));
  };
  const json = (v,status = 200) => new Response(JSON.stringify(v), {
    status,headers:mock.noTag ? {} : {etag:mock.tag ?? '"rev-1"'}
  });
  window.fetch = async (url,opt) => {
    if (new URL(url).pathname.endsWith("/setupTrackerProfile.json")) return new Response("null",{headers:{etag:"null_etag"}});
    const host = new URL(url).hostname;
    if (host === 'securetoken.googleapis.com') {
      mock.refreshes++;
      return json({user_id:'fictif',id_token:'nouveau',refresh_token:'renouvelé',expires_in:3600});
    }
    if (host === 'identitytoolkit.googleapis.com') {
      return json({localId:'fictif',idToken:'nouveau',refreshToken:'test-only',expiresIn:3600});
    }
    if (host !== 'demo-test.europe-west1.firebasedatabase.app') throw new Error('Domaine inattendu');
    if (opt?.method === 'PUT') {
      const body = JSON.parse(opt.body);
      const h = new Headers(opt.headers);
      mock.writes.push({body,etag:h.get('if-match'),asked:h.has('x-firebase-etag'),
        type:h.get('content-type'),print:new URL(url).searchParams.has('print')});
      if (mock.rejectPut) return json({error:'ETag user@example.test URL '+url+' secret-diagnostic'},mock.rejectPut);
      if (mock.interrupted) throw new TypeError('Hors connexion '+url);
      if (mock.collision) {
        mock.remote = mock.collision;
        mock.collision = null;
        return json(mock.remote,412);
      }
      if (mock.fail) return json({},403);
      if (mock.hold) await new Promise(resolve => { mock.release = resolve; });
      mock.remote = body;
      if (mock.echoBody) return new Response(opt.body,{status:200});
      if (mock.lost) throw new TypeError('Réponse interrompue');
      return new Response(null,{status:204});
    }
    if (!opt?.headers?.['X-Firebase-ETag']) throw new Error('Révision non demandée');
    mock.reads++;
    if (mock.rejectGet) return json({error:'secret-diagnostic '+url},mock.rejectGet);
    return json(mock.remote);
  };
}
const remote = {updatedAt:1700000000000, state:{items:[sample({price:100})]}};
const send = (p,value) => p.evaluate(value => window.mock.emit(value),value);
const button = (p,id) => p.evaluate(id => document.getElementById(id).click(),id);
const status = (p,word) => p.waitForFunction(word => document.getElementById('syncStatusLabel').textContent.includes(word),word);
const connected = async (t,opts={}) => {
  const p = await setup(browser,t,{config,init:simulate,...opts});
  await p.waitForFunction(() => window.mock?.stream);
  return p;
};

test('Première lecture RTDB, collections vides, mise à jour distante et écho sans renvoi',async t=>{
  const p = await connected(t);
  await send(p,remote);
  await status(p,'Sauvegardé');
  assert.equal((await state(p)).items[0].price,100);
  await send(p,{state:{showSavings:false},updatedAt:remote.updatedAt+1});
  await p.waitForFunction(k=>JSON.parse(localStorage[k]).showSavings === false,key);
  const local = await state(p);
  assert.deepEqual(local.items,[]);
  assert.deepEqual(local.groups,[]);
  assert.deepEqual(await p.evaluate(()=>[mock.writes.length,mock.path]),[0,'/users/fictif/setupTracker.json']);
});

test('Clé locale absente avec une session connue : rétablir les fiches sans PUT vide', async t=>{
  const p = await connected(t);
  await send(p,remote);
  await status(p,'Sauvegardé');
  await p.evaluate(k=>localStorage.removeItem(k),key);
  await p.reload();
  await p.waitForFunction(()=>mock.stream);
  await send(p,remote);
  await status(p,'Sauvegardé');
  assert.equal((await state(p)).items[0].price,100);
  assert.deepEqual(await p.evaluate(()=>[mock.reads,mock.writes.length]),[0,0]);
});

test('Réponse PUT perdue après enregistrement distant, reprise sans second envoi', async t=>{
  const p = await connected(t,{data});
  await p.evaluate(()=>mock.lost=true);
  await send(p,null);
  await status(p,'Erreur');
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  await p.waitForFunction(()=>mock.connections===2);
  await p.evaluate(()=>{
    // Une lecture RTDB omet les groupes vides et les champs nuls.
    delete mock.remote.state.groups;
    delete mock.remote.state.items[0].groupId;
    mock.emit(mock.remote);
  });
  await status(p,'Sauvegardé');
  assert.equal(await p.evaluate(()=>mock.writes.length),1);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage['setupTracker.syncConfig']).lastRemoteAt === mock.remote.updatedAt),true);
});

test('Inscription fictive et restauration manuelle, annulation puis confirmation', async t=>{
  const p = await setup(browser,t,{init:simulate,data});
  await p.click('#settingsBtn');
  await p.fill('#syncDbUrl',config.baseUrl);
  await p.fill('#syncEmail','test@example.test');
  await p.fill('#syncApiKey','test-only');
  await p.fill('#syncPassword','fictif-test');
  await p.click('#syncSignUpBtn');
  await p.waitForFunction(()=>mock.stream);
  await p.evaluate(value=>mock.remote=value,remote);
  const cancelled = new Promise(resolve=>p.once('dialog', async d=>{await d.dismiss(); resolve();}));
  await p.click('#syncRestoreBtn');
  await cancelled;
  assert.deepEqual(await state(p),data);
  p.once('dialog', d=>d.accept());
  await p.click('#syncRestoreBtn');
  await status(p,'Sauvegardé');
  assert.equal((await state(p)).items[0].price,100);
  assert.equal(await p.evaluate(()=>mock.writes.length),0);
});

test('Annulation du conflit et reprise explicite depuis le cloud, sauvegarde récupérable',async t=>{
  const p = await connected(t,{data});
  await send(p,remote);
  await p.click('#syncConflict [value="cancel"]');
  await status(p,'pause');
  await send(p,remote);
  assert.deepEqual(await state(p),data);
  assert.equal(await p.evaluate(()=>mock.writes.length),0);
  await button(p,'syncNowBtn');
  await p.click('#syncConflict [value="cloud"]');
  await status(p,'Sauvegardé');
  assert.equal((await state(p)).items[0].price,100);
  await p.waitForFunction(()=>!document.getElementById('undoBackupBtn').disabled);
  assert.equal(await p.evaluate(()=>mock.writes.length),0);
});

test('Une collision juste avant le PUT impose un nouveau choix, y compris si le local est vide',async t=>{
  const p = await connected(t,{data:{items:[]}});
  await send(p,remote);
  await p.evaluate(()=>{mock.collision={...mock.remote,updatedAt:mock.remote.updatedAt+1};});
  await p.click('#syncConflict [value="local"]');
  await p.waitForFunction(()=>mock.writes.length===1 && document.getElementById('syncConflict').open);
  await p.click('#syncConflict [value="cancel"]');
  assert.deepEqual(await p.evaluate(()=>mock.writes.map(w=>[w.etag,w.body.state.items])),[['"rev-1"',[]]]);
  assert.equal((await p.evaluate(()=>mock.remote.state.items)).length,1);
});

test('PUT sans print ni demande de révision, succès 200 sans nouvel ETag, écho sans nouvelle lecture',async t=>{
  const p = await connected(t,{data});
  await p.evaluate(()=>{mock.echoBody=true;mock.tag='AbCd+/123=';});
  await send(p,null);
  await status(p,'Sauvegardé');
  const {body,...contract} = await p.evaluate(()=>mock.writes[0]);
  assert.deepEqual(contract,{etag:'AbCd+/123=',asked:false,type:'application/json',print:false});
  assert.deepEqual(body.state.items,data.items);
  await p.evaluate(()=>{document.querySelector('#syncStatusLabel').textContent='';mock.emit(mock.remote);});
  await status(p,'Sauvegardé');
  assert.deepEqual(await p.evaluate(()=>[mock.reads,mock.writes.length]),[1,1]);
});

test('ETag vide, joker, faible, multiple ou mal formé : aucun PUT',async t=>{
  const p = await connected(t,{data});
  for(const tag of ['', '*', 'W/"rev"', '"a", "b"', '"incomplet', 'non-cité']) {
    await p.evaluate(tag=>{
      mock.tag=tag;
      document.querySelector('#syncStatusLabel').textContent='';
      mock.emit(null);
    },tag);
    await status(p,'Erreur');
    assert.equal(await p.evaluate(()=>mock.writes.length),0);
    assert.deepEqual(await state(p),data);
  }
});

test('Interruption avant validation du PUT puis reprise sur base vide avec null_etag',async t=>{
  const p = await connected(t,{data});
  await p.evaluate(()=>{mock.interrupted=true;mock.tag='null_etag';});
  await send(p,null);
  await status(p,'Erreur');
  assert.deepEqual(await state(p),data);
  assert.equal(await p.evaluate(()=>mock.remote),null);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage['setupTracker.syncConfig']).lastHash),undefined);
  await p.evaluate(()=>{mock.interrupted=false;window.dispatchEvent(new Event('online'));});
  await p.waitForFunction(()=>mock.connections===2);
  await send(p,null);
  await status(p,'Sauvegardé');
  assert.deepEqual(await p.evaluate(()=>mock.writes.map(w=>w.etag)),['null_etag','null_etag']);
  assert.deepEqual(await p.evaluate(()=>mock.remote.state.items),data.items);
});

for (const code of [400,401,403]) {
  test('Refus HTTP '+code+' en lecture et écriture, diagnostic copiable sans données privées',async t=>{
    const p = await connected(t,{data,config:{...config,email:'user@example.test',displayName:'NomPrivé'}});
    await p.evaluate(n=>{
      mock.rejectGet=n;
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{mock.copied=text;}}});
    },code);
    await send(p,null);
    await status(p,'Erreur');
    assert.equal(await p.evaluate(()=>mock.writes.length),0);
    const report = p.locator('#syncReport');
    assert.match(await report.inputValue(),/GET/);
    await p.evaluate(n=>{
      mock.rejectGet=null;
      mock.rejectPut=n;
      document.querySelector('#syncStatusLabel').textContent='';
      mock.emit(null);
    },code);
    await status(p,'Erreur');
    await p.click('#settingsBtn');
    await p.evaluate(()=>document.querySelector('#copySyncReport').closest('details')?.setAttribute('open',''));
    await p.click('#copySyncReport');
    await p.waitForFunction(()=>!!mock.copied);
    const copied = await p.evaluate(()=>mock.copied);
    assert.equal(copied,await report.inputValue());
    assert.match(copied,/PUT/);
    assert.ok(copied.includes(String(code)));
    assert.doesNotMatch(copied,/https?:|demo-test|example.test|NomPrivé|secret-diagnostic|fictif|test-only|factice|local-test|rev-1|Écran studio|auth=/i);
    assert.deepEqual(await state(p),data);
    assert.ok(await p.evaluate(()=>mock.writes.length && mock.writes.every(w=>w.etag==='"rev-1"')));
    assert.equal(await p.evaluate(()=>JSON.parse(localStorage['setupTracker.syncConfig']).lastHash),undefined);
  });
}

test('Deux appareils : préférence partagée, thème local et deux éditions concurrentes',async t=>{
  const a=await connected(t), b=await connected(t,{touch:true,viewport:{width:768,height:1024}});
  for(const p of [a,b]) {
    await send(p,remote);
    await status(p,'Sauvegardé');
  }
  await a.click('#settingsBtn');
  await a.selectOption('#themeSelect','light');
  await a.click('#toggleSavingsBtn');
  await a.click('#closeSettingsModal');
  await a.waitForFunction(()=>mock.writes.length===1);
  const first=await a.evaluate(()=>mock.remote);
  assert.equal(first.state.showSavings,false);
  assert.ok(!('theme' in first.state));
  await send(b,first);
  await b.waitForFunction(k=>JSON.parse(localStorage[k]).showSavings===false,key);
  assert.equal(await b.evaluate(()=>localStorage.getItem('setupTracker.theme')),null);
  assert.deepEqual(await b.evaluate(()=>[mock.reads,mock.writes.length]),[0,0]);
  for(const [p,price] of [[a,'41'],[b,'42']]){
    await p.click('.card-action');
    await p.fill('#fPrice',price);
  }
  await a.click('#saveBtn');
  await a.waitForFunction(()=>mock.writes.length===2);
  await send(b,await a.evaluate(()=>mock.remote));
  await b.click('#saveBtn');
  await b.click('#syncConflict [value="cancel"]');
  assert.equal((await state(a)).items[0].price,41);
  assert.equal((await state(b)).items[0].price,42);
  assert.equal(await b.evaluate(()=>mock.writes.length),0);
});

test('Une fiche ouverte retarde une réception. Une édition locale simultanée provoque un conflit',async t=>{
  const p = await connected(t);
  await send(p,remote);
  await status(p,'Sauvegardé');
  await p.click('.card[data-id]');
  await p.fill('#fPrice','42');
  await send(p,{updatedAt:remote.updatedAt+3,state:data});
  await status(p,'après');
  assert.equal((await state(p)).items[0].price,100);
  await p.click('#saveBtn');
  await p.click('#syncConflict [value="local"]');
  await status(p,'Sauvegardé');
  assert.deepEqual(await p.evaluate(()=>mock.writes.map(w=>w.body.state.items[0].price)),[42]);
});

test('Session renouvelée une fois, déconnexion pendant un envoi sans recréer de session',async t=>{
  const p = await connected(t,{data,config:{...config,expiresAt:0}});
  await p.evaluate(()=>mock.hold=true);
  await send(p,null);
  await p.waitForFunction(()=>mock.release !== undefined);
  await button(p,'syncSignOutBtn');
  await p.evaluate(()=>mock.release());
  assert.equal(await p.evaluate(()=>mock.refreshes),1);
  assert.equal(await p.evaluate(()=>mock.stream.closed),true);
  const cfg = await p.evaluate(()=>JSON.parse(localStorage['setupTracker.syncConfig']));
  assert.equal(cfg.enabled,false);
  assert.ok(!cfg.idToken && !cfg.refreshToken);
});

test('Refus distant ou révision indisponible : aucune fausse confirmation',async t=>{
  const p = await connected(t,{data});
  await p.evaluate(()=>mock.noTag=true);
  await send(p,null);
  await status(p,'Révision');
  assert.equal(await p.evaluate(()=>mock.writes.length),0);
  await p.evaluate(()=>{mock.noTag=false;mock.fail=true;});
  await button(p,'syncNowBtn');
  await status(p,'refusé');
  assert.deepEqual(await state(p),data);
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage['setupTracker.syncConfig']).lastHash),undefined);
});

test('Données mal formées ou quota local refusé : ni écrasement ni envoi',async t=>{
  const p = await connected(t);
  await send(p,{updatedAt:1,state:{items:{}}});
  await status(p,'invalides');
  await p.evaluate(k=>{
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem=function(name,value) {
      if (name===k) throw new DOMException('Quota','QuotaExceededError');
      original.call(this,name,value);
    };
  },key);
  await send(p,remote);
  await status(p,'enregistrement');
  assert.equal(await state(p),null);
  assert.equal(await p.evaluate(()=>mock.writes.length),0);
});

test('Connexion simulée, mot de passe jamais conservé et URL hors Firebase refusée',async t=>{
  const p = await setup(browser,t,{init:simulate});
  await p.click('#settingsBtn');
  await p.fill('#syncDbUrl','https://example.test');
  await p.fill('#syncEmail','test@example.test');
  await p.fill('#syncPassword','uniquement-fictif');
  await p.fill('#syncApiKey','test-only');
  let error;
  p.once('dialog',d=>{error=d.message();return d.accept();});
  await p.click('#syncSignInBtn');
  assert.match(error,/URL/);
  await p.fill('#syncDbUrl',config.baseUrl);
  await p.click('#syncSignInBtn');
  await p.waitForFunction(()=>mock.connections===1);
  assert.equal(await p.inputValue('#syncPassword'),'');
  assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(localStorage)),/uniquement-fictif/);
});

test('Les estimations sont transférées avec les fiches sans changer le prix payé',async t=>{
  const first = await connected(t);
  await send(first,{updatedAt:1700000000000,state:{items:[sample({purchasePrice:155})]}});
  await status(first,'Sauvegardé');
  await first.click('.card[data-id]');
  await first.click('#resaleEditor > summary');
  await first.fill('#resaleModel','Modèle de test');
  await first.selectOption('#resaleCondition','good');
  await first.click('#resaleManual > summary');
  for (const [field,value] of [['Low','70'],['Value','80'],['High','95'],['Note','Devis fictif']]) {
    await first.fill('#resale'+field,value);
  }
  await first.click('#saveBtn');
  await first.waitForFunction(()=>mock.writes.length === 1);
  const envelope = await first.evaluate(()=>mock.remote);
  assert.equal(envelope.state.items[0].purchasePrice,155);
  assert.equal(envelope.state.items[0].resale.manual.value,8000);
  // Realtime Database supprime les tableaux vides.
  delete envelope.state.items[0].resale.observations;
  const second = await connected(t);
  await send(second,envelope);
  await status(second,'Sauvegardé');
  assert.equal((await state(second)).items[0].resale.manual.value,8000);
  assert.equal((await state(second)).items[0].purchasePrice,155);
  assert.equal(await second.evaluate(()=>mock.writes.length),0);
});
