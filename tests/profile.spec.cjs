'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {launch,setup} = require('./helpers.cjs');

test('Profil local sur mobile, photo redimensionnée, persistance, isolation et réinitialisation',async t=>{
  const browser = await launch();
  t.after(()=>browser.close());
  const p = await setup(browser,t,{touch:true,viewport:{width:390,height:844}});
  const open = async () => {
    await p.click('#profileBtn');
    await p.click('#profileEditor summary');
  };
  await open();
  await p.fill('#profileEditName','Atelier');
  const bytes = await p.evaluate(()=>{
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await p.setInputFiles('#profileEditPhoto',{name:'avatar.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
  await p.click('#profileSave');
  await p.waitForFunction(()=>document.querySelector('#profileFeedback').textContent !== '');
  assert.equal(await p.textContent('#profileFeedback'),'Profil enregistré.');
  await p.reload();
  await p.waitForFunction(()=>document.querySelector('#profilePhoto').naturalWidth===256);
  assert.equal(await p.textContent('#profileName'),'Atelier');
  await p.evaluate(()=>{
    localStorage.setItem('setupTracker.syncConfig',JSON.stringify({enabled:true,uid:'autre-compte',refreshToken:'fictif',displayName:'Autre profil'}));
    dispatchEvent(new StorageEvent('storage',{key:'setupTracker.syncConfig'}));
  });
  assert.equal(await p.textContent('#profileName'),'Autre profil');
  assert.equal(await p.getAttribute('#profilePhoto','src'),null);
  await p.evaluate(()=>{
    localStorage.removeItem('setupTracker.syncConfig');
    dispatchEvent(new StorageEvent('storage',{key:'setupTracker.syncConfig'}));
  });
  await open();
  await p.setInputFiles('#profileEditPhoto',{name:'corrompue.png',mimeType:'image/png',buffer:Buffer.from('invalide')});
  await p.click('#profileSave');
  await p.waitForFunction(()=>document.querySelector('#profileFeedback').textContent.includes('ne peut pas'));
  assert.equal(await p.textContent('#profileName'),'Atelier');
  await p.click('#profileReset');
  assert.equal(await p.textContent('#profileName'),'Mode local');
  assert.equal(await p.getAttribute('#profilePhoto','src'),null);
});

test('Le profil suit le compte et un conflit ne force aucune écriture', async t => {
  const browser = await launch();
  t.after(()=>browser.close());
  const baseUrl = 'https://demo-test.europe-west1.firebasedatabase.app';
  const config = {enabled:true, baseUrl, uid:'test-compte', idToken:'fictif', refreshToken:'fictif', expiresAt:Date.now()+3600000};
  let remote = null;
  let revision = 'null_etag';
  let writes = 0;
  let collision = false;
  const device = () => setup(browser,t,{config,init:() => {
    window.EventSource = class extends EventTarget { close() {} };
  }, network: async route => {
    const req = route.request();
    if (new URL(req.url()).pathname !== '/users/test-compte/setupTrackerProfile.json') return route.abort();
    if (req.method() === 'GET') {
      assert.equal(req.headers()['x-firebase-etag'],'true');
      return route.fulfill({json:remote,headers:{etag:revision,'Access-Control-Expose-Headers':'ETag'}});
    }
    assert.equal(req.method(),'PUT');
    assert.equal(req.headers()['if-match'],revision);
    writes++;
    if (collision) return route.fulfill({status:412,json:remote});
    remote = req.postDataJSON();
    revision = '"rev-'+writes+'"';
    return route.fulfill({status:204});
  }});
  const first = await device();
  await first.click('#profileBtn');
  await first.click('#profileEditor summary');
  await first.waitForFunction(()=>document.querySelector('#profileCloudStatus').textContent.includes('Aucun profil'));
  const second = await device();
  await second.click('#profileBtn');
  await second.click('#profileEditor summary');
  await second.waitForFunction(()=>document.querySelector('#profileCloudStatus').textContent.includes('Aucun profil'));
  await first.fill('#profileEditName','Atelier partagé');
  const bytes = await first.evaluate(()=>document.createElement('canvas').toDataURL('image/png').split(',')[1]);
  await first.setInputFiles('#profileEditPhoto',{name:'photo.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
  await first.click('#profileSave');
  await first.waitForFunction(()=>document.querySelector('#profileFeedback').textContent !== '');
  assert.equal(await first.textContent('#profileFeedback'),'Profil enregistré.');
  assert.equal(await first.textContent('#profileName'),'Atelier partagé');
  await second.click('#profileRefresh');
  await second.waitForFunction(()=>document.querySelector('#profileName').textContent==='Atelier partagé');
  await second.waitForFunction(()=>document.querySelector('#profilePhoto').naturalWidth===150);
  await second.waitForFunction(()=>document.querySelector('#profilePreview').naturalWidth===150 && !document.querySelector('#profilePreview').hidden);
  collision = true;
  await second.fill('#profileEditName','Saisie à conserver');
  await second.click('#profileSave');
  await second.waitForFunction(()=>document.querySelector('#profileFeedback').textContent.includes('Conflit'));
  assert.equal(await second.inputValue('#profileEditName'),'Saisie à conserver');
  assert.equal(remote.name,'Atelier partagé');
  assert.equal(writes,2);
  collision = false;
  second.once('dialog',dialog=>dialog.accept());
  await second.click('#profileRefresh');
  await second.waitForFunction(()=>document.querySelector('#profileCloudStatus').textContent.includes('à jour'));
  await second.click('#profileReset');
  await second.waitForFunction(()=>document.querySelector('#profileFeedback').textContent.includes('rétabli'));
  assert.deepEqual(remote,{name:'',photo:''});
  await first.click('#profileRefresh');
  await first.waitForFunction(()=>document.querySelector('#profileName').textContent==='Mon compte');
  assert.equal(await first.getAttribute('#profilePhoto','src'),null);
  await first.click('#profileRecover');
  await first.waitForFunction(()=>document.querySelector('#profilePreview').naturalWidth===150);
  await first.click('#profileSave');
  await first.waitForFunction(()=>document.querySelector('#profileFeedback').textContent==='Profil enregistré.');
  assert.match(remote.photo,/^data:image\/jpeg;base64,/);
});
