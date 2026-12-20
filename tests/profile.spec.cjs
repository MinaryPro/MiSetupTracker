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
