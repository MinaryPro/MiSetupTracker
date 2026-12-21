'use strict';
const {test,beforeEach,after} = require('node:test');
const assert = require('node:assert/strict');
const {launch,setup,state,sample,key} = require('./helpers.cjs');

let browser;
beforeEach(async () => { browser ??= await launch(); });
after(async () => { await browser?.close(); });
const site = {apiKey:'fictive',baseUrl:'https://demo-setup-default-rtdb.europe-west1.firebasedatabase.app'};
const user = {...site, enabled:true, email:'test@example.test', uid:'personne-1',refreshToken:'local-fictif',
  idToken:'jeton-fictif', expiresAt:Date.now()+3600000, lastHash:'123',lastRemoteAt:42};
const data = {items:[sample()]};
const session = p => p.evaluate(()=>JSON.parse(localStorage['setupTracker.syncConfig']||'null'));
const waitMessage = (p,word) => p.waitForFunction(w=>document.querySelector('#googleStatus').textContent.includes(w), word);

function init() {
  const mock = window.mock = {loads:0,popups:0,links:0,signouts:0,writes:0,streams:0};
  window.EventSource = class extends EventTarget {
    constructor(url) {
      super();
      mock.path = new URL(url).pathname;
      mock.streams++;
      mock.stream = this;
    }
    close(){this.closed=true;}
  };
  window.fetch = async (url,opt) => {
    if (new URL(url).pathname.endsWith("/setupTrackerProfile.json")) return new Response("null",{headers:{etag:"null_etag"}});
    if(url.includes('accounts:lookup')) return Response.json({users:[{localId:'personne-1',providerUserInfo:mock.providers||[]}]});
    if (url.includes('accounts:signInWithPassword')) {
      return Response.json({localId:'personne-1',idToken:'auth-factice',refreshToken:'test-only',expiresIn:3600});
    }
    if(opt.method==='PUT') mock.writes++;
    return Response.json(mock.remote || null,{headers:{etag:'"r1"'}});
  };
}

const appModule = 'export function initializeApp(options){mock.options=options;return {options}};export async function deleteApp(){}';
const authModule = `
  export const inMemoryPersistence='mémoire', browserPopupRedirectResolver='popup';
  export function initializeAuth(app,opts) {mock.persistence=opts.persistence;return {}}
  export class GoogleAuthProvider {setCustomParameters(params){mock.prompt=params.prompt}}
  function identity(uid) {
    return {uid,email:'test@example.test',refreshToken:'nouveau-test',
      providerData:[{providerId:'google.com',displayName:'Profil de test',photoURL:'https://lh3.googleusercontent.com/photo-test'}],
      async getIdTokenResult(){
        return {token:'jeton-fictif',expirationTime:new Date(Date.now()+3600000).toUTCString(),
          claims:{aud:mock.aud || 'demo-setup',sub:uid}};
      }};
  }
  export async function signInWithEmailAndPassword(a,email,password) {
    if(password!=='confirmation')throw {code:'auth/invalid-credential'};
    return {user:identity(mock.confirmId || 'personne-1')};
  }
  async function popup() {
    mock.popups++;
    if (mock.wait) await new Promise(resolve=>mock.release=resolve);
    if (mock.error) throw {code:mock.error};
    return {user:identity(mock.resultId || 'personne-1')};
  }
  export async function signInWithPopup(){return popup()}
  export async function linkWithPopup(user){mock.links++;mock.linked=user.uid;return popup()}
  export async function signOut(){mock.signouts++}
`;

async function page(t,options={}) {
  const p = await setup(browser,t,{init,...options});
  await p.route('https://www.gstatic.com/firebasejs/**', async route=>{
    const url = new URL(route.request().url());
    const module = url.pathname.endsWith('/firebase-app.js') ? appModule : authModule;
    await route.fulfill({contentType:'text/javascript',body:module,headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await p.route('https://lh3.googleusercontent.com/**',r=>r.fulfill({
    contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"></svg>'
  }));
  assert.equal(await p.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('gstatic')).length),0);
  await p.click('#settingsBtn');
  return p;
}

async function prepareLogin(p) {
  await p.fill('#syncDbUrl',site.baseUrl);
  await p.fill('#syncApiKey',site.apiKey);
  assert.equal(await p.inputValue('#syncProjectId'),'demo-setup');
}
async function verify(p,pwd='confirmation') {
  await p.click('#googleLinkStart');
  await p.fill('#linkPassword',pwd);
  await p.click('#linkAuthBtn');
}

test('Connexion directe par Google, profil, rechargement et déconnexion',async t=>{
  const p = await page(t);
  await prepareLogin(p);
  await p.click('#googleLogin');
  await waitMessage(p,'réussie');
  const cfg = await session(p);
  assert.equal(cfg.google,true);
  assert.equal(cfg.uid,user.uid);
  assert.equal(cfg.projectId,'demo-setup');
  assert.equal(cfg.baseUrl,site.baseUrl);
  assert.equal(await p.textContent('#accountName'),'Profil de test');
  assert.ok(await p.isVisible('#accountPhoto'));
  assert.equal(await p.textContent('#profileName'),'Profil de test');
  assert.equal(await p.getAttribute('#profilePhoto','src'),cfg.photoURL);
  assert.ok(!(await p.isVisible('#googleLinkStart')));
  assert.deepEqual(await p.evaluate(()=>[mock.options.authDomain,mock.persistence,mock.prompt,mock.path]),
    ['demo-setup.firebaseapp.com','mémoire','select_account','/users/personne-1/setupTracker.json']);
  await p.reload();
  await p.waitForFunction(()=>document.querySelector('#profilePhoto').naturalWidth>0);
  assert.ok(await p.isVisible('#profilePhoto'));
  await p.click('#profileBtn');
  await p.waitForFunction(()=>document.activeElement.id==='cloudTitle');
  assert.equal(await p.evaluate(()=>mock.streams),1);
  assert.ok(await p.isVisible('#googleLinked'));
  await p.click('#syncSignOutBtn');
  const signedOut = await session(p);
  assert.equal(signedOut.enabled,false);
  assert.ok(!signedOut.idToken && !signedOut.refreshToken && !signedOut.photoURL);
  assert.equal(await p.textContent('#profileName'),'Mode local');
  assert.equal(await p.getAttribute('#profilePhoto','src'),null);
  assert.equal(await p.getAttribute('#profileBtn','data-sync'),'local');
  assert.equal(await p.inputValue('#syncProjectId'),'demo-setup');
  assert.ok(await p.isVisible('#googleLogin'));
});

test('Association au compte historique sur iPhone, mot de passe éphémère, UID et état de synchro conservés',async t=>{
  const p = await page(t,{config:user,data,viewport:{width:390,height:844},touch:true});
  await verify(p);
  assert.equal(await p.inputValue('#linkPassword'),'');
  await p.tap('#linkGoogle');
  await waitMessage(p,'Google associé');
  const cfg = await session(p);
  assert.deepEqual([cfg.uid,cfg.lastHash,cfg.lastRemoteAt,cfg.google],[user.uid,user.lastHash,user.lastRemoteAt,true]);
  assert.deepEqual(await state(p),data);
  assert.deepEqual(await p.evaluate(()=>[mock.linked,mock.links,mock.streams,mock.writes]),[user.uid,1,1,0]);
  assert.doesNotMatch(JSON.stringify(cfg),/confirmation/);
  assert.equal(await p.evaluate(()=>{const d=document.querySelector('#settingsOverlay .modal');return d.scrollWidth-d.clientWidth}),0);
  await p.tap('#closeSettingsModal');
  await p.waitForFunction(()=>document.querySelector('#profilePhoto').naturalWidth>0);
  assert.ok(await p.isVisible('#profilePhoto'));
  await p.tap('#profileBtn');
  await p.waitForFunction(()=>document.activeElement.id==='cloudTitle');
  assert.equal(await p.textContent('#accountName'),'Profil de test');
});

test('Un nom long et une photo indisponible laissent un profil accessible sur petit écran', async t=>{
  const displayName = 'Alice ' + 'Dupond'.repeat(12);
  const photoURL = 'https://lh3.googleusercontent.com/indisponible';
  const p = await setup(browser,t,{init,config:{...user,google:true,displayName,photoURL},
    viewport:{width:320,height:568},touch:true});
  await p.waitForSelector('#profileInitials');
  assert.ok((await p.textContent('#profileInitials')).trim());
  assert.equal(await p.isVisible('#profilePhoto'),false);
  assert.equal(await p.textContent('#profileName'),displayName);
  for(const [width,height] of [[320,568],[768,1024],[1024,768],[1440,900]]){
    await p.setViewportSize({width,height});
    const clipped=await p.evaluate(()=>{
      const buttons = ['profileBtn','settingsBtn','addItemBtn'].map(id=>document.getElementById(id));
      return buttons.filter(el=>{
        const r=el.getBoundingClientRect();
        return r.width<=0 || r.left<0 || r.right>innerWidth+1 ||
          !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }).map(el=>el.id);
    });
    assert.deepEqual(clipped,[], 'Boutons inaccessibles à '+width+' px');
  }
});

test('Refus du mot de passe ou changement d’UID avant ou après la fenêtre Google',async t=>{
  const p = await page(t,{config:user,data});
  await verify(p,'incorrect');
  await waitMessage(p,'incorrect');
  await p.evaluate(()=>mock.confirmId='autre');
  await p.fill('#linkPassword','confirmation');
  await p.click('#linkAuthBtn');
  await waitMessage(p,'différent');
  assert.equal(await p.evaluate(()=>mock.popups),0);
  await p.evaluate(()=>{mock.confirmId='personne-1';mock.resultId='autre';});
  await p.fill('#linkPassword','confirmation');
  await p.click('#linkAuthBtn');
  await p.click('#linkGoogle');
  await waitMessage(p,'session initiale');
  assert.deepEqual(await session(p),user);
  assert.deepEqual(await state(p),data);
});

test('Association déjà revendiquée, annulation et refus du domaine ne changent aucune donnée',async t=>{
  const p = await page(t,{config:user,data});
  for (const [error,message] of [['auth/credential-already-in-use','séparés'],['auth/popup-closed-by-user','annulée'],
    ['auth/unauthorized-domain','app.test'],['auth/popup-blocked','fenêtres']]) {
    await p.evaluate(e=>mock.error=e,error);
    await verify(p);
    await p.click('#linkGoogle');
    await waitMessage(p,message);
    assert.deepEqual(await session(p),user);
    assert.equal(await p.evaluate(()=>mock.writes),0);
  }
  await p.click('#googleLinkStart');
  await p.fill('#linkPassword','secret-de-test');
  await p.click('#linkCancel');
  assert.equal(await p.inputValue('#linkPassword'),'');
  assert.deepEqual(await state(p),data);
});

test('Un ID de projet différent bloque la liaison avant tout appel à Google',async t=>{
  const p = await page(t,{config:user,data});
  await p.click('#googleLinkStart');
  await p.fill('#linkProjectId','autre-projet');
  await p.fill('#linkPassword','confirmation');
  await p.click('#linkAuthBtn');
  await waitMessage(p,'projet indiqué');
  assert.equal(await p.evaluate(()=>mock.links),0);
  assert.deepEqual(await session(p),user);
});

test('Une première connexion sur un cloud vide nécessite un accord pour envoyer les données locales',async t=>{
  const p = await page(t,{data});
  await prepareLogin(p);
  await p.click('#googleLogin');
  await waitMessage(p,'réussie');
  const prompt = new Promise(resolve=>p.once('dialog',async d=>{const m=d.message();await d.dismiss();resolve(m);}));
  await p.evaluate(()=>mock.stream.dispatchEvent(new MessageEvent('put',{data:JSON.stringify({path:'/',data:null})})));
  assert.match(await prompt,/Envoyer la copie/);
  await p.waitForFunction(()=>document.querySelector('#syncStatusLabel').textContent.includes('pause'));
  assert.equal(await p.evaluate(()=>mock.writes),0);
  assert.deepEqual(await state(p),data);
});

test('Fermeture de la fiche en cours de connexion et projet incompatible',async t=>{
  const p = await page(t);
  await prepareLogin(p);
  await p.evaluate(()=>mock.aud='autre-projet');
  await p.click('#googleLogin');
  await waitMessage(p,'même projet');
  assert.equal(await session(p),null);
  await p.evaluate(()=>{mock.wait=true;mock.aud='';});
  await p.click('#googleLogin');
  await p.waitForFunction(()=>mock.release);
  await p.click('#closeSettingsModal');
  await p.evaluate(()=>mock.release());
  await p.waitForFunction(()=>!document.querySelector('.settings-sec-cloud').hasAttribute('aria-busy'));
  assert.equal(await session(p),null);
  assert.equal(await p.evaluate(()=>mock.streams),0);
});

test('Le compte reconnu après connexion par e-mail ne propose pas une deuxième association',async t=>{
  const p = await page(t);
  await prepareLogin(p);
  await p.evaluate(()=>mock.providers=[{providerId:'google.com',displayName:'Déjà associé'}]);
  await p.fill('#syncEmail','test@example.test');
  await p.fill('#syncPassword','confirmation');
  await p.click('#syncSignInBtn');
  await p.waitForSelector('#googleLinked');
  assert.ok(!(await p.isVisible('#googleLinkStart')));
  assert.equal(await p.textContent('#accountName'),'Déjà associé');
  assert.equal((await session(p)).uid,user.uid);
});

test('SDK indisponible : la connexion historique reste accessible',async t=>{
  const p = await setup(browser,t,{init});
  await p.click('#settingsBtn');
  await waitMessage(p,'indisponible');
  await prepareLogin(p);
  await p.fill('#syncEmail','test@example.test');
  await p.fill('#syncPassword','confirmation');
  await p.click('#syncSignInBtn');
  await p.waitForFunction(()=>mock.streams===1);
  assert.equal((await session(p)).uid,user.uid);
  assert.equal(await p.evaluate(k=>localStorage.getItem(k),key),null);
});
