'use strict';
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { launch, setup, state, sample, key } = require('./helpers.cjs');

let browser;
beforeEach(async () => { browser ??= await launch(); });
after(async () => { await browser?.close(); });

async function openBackup(p) {
  if (!await p.isVisible('#settingsOverlay.show')) await p.click('#settingsBtn');
}

async function download(p, selector, ext) {
  if (selector === '#exportBtn') await openBackup(p);
  const pending = p.waitForEvent('download', { timeout: 15000 });
  await p.click(selector);
  const file = await pending;
  assert.ok(file.suggestedFilename().endsWith(ext));
  return fs.readFile(await file.path());
}

async function upload(p, contents) {
  await openBackup(p);
  const pending = p.waitForEvent('filechooser');
  await p.click('#importBtn');
  const chooser = await pending;
  await chooser.setFiles({ name: 'sauvegarde.json', mimeType: 'application/json',
    buffer: Buffer.from(typeof contents === 'string' ? contents : JSON.stringify(contents)) });
}

function waitForItem(p, id) {
  return p.waitForFunction(([k, expected]) =>
    JSON.parse(localStorage.getItem(k))?.items?.[0]?.id === expected, [key, id]);
}

test('Import historique, export JSON sans données de connexion et restauration après rechargement', async t => {
  const initial = { items: [sample()] };
  const legacy = { items: [{ id: 'ancien', category: 'cpu', name: 'Ancien processeur',
    status: 'owned', price: 99, history: [{ price: 105, date: '11 mai 2024' }] }] };
  const p = await setup(browser, t, { data: initial, config: { enabled: false, email: 'test@example.test' } });
  p.on('dialog', d => d.accept());
  await upload(p, legacy);
  await waitForItem(p, 'ancien');
  await p.reload();
  const file = await download(p, '#exportBtn', '.json');
  assert.doesNotMatch(file.toString(), /test@example\.test|refreshToken|idToken|syncConfig|apiKey/);
  const exported = JSON.parse(file);
  assert.deepEqual(exported.items[0].history, legacy.items[0].history);
  assert.deepEqual(exported.groups, []);
  assert.equal(exported.showSavings, true);
  await openBackup(p);
  await p.click('#undoBackupBtn');
  await waitForItem(p, initial.items[0].id);
  await p.reload();
  assert.deepEqual((await state(p)).items, initial.items);
  await upload(p, exported);
  await waitForItem(p, 'ancien');
  assert.deepEqual((await state(p)).items, exported.items);
});

test('Un échec de quota lors du deuxième import préserve aussi la première copie de secours', async t => {
  const p = await setup(browser,t,{data:{items:[sample()]}});
  p.once('dialog',d=>d.accept());
  await upload(p,{items:[sample({id:'remplacement',price:125})]});
  await waitForItem(p,'remplacement');
  await p.evaluate(k=>{
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(name,value) {
      if(name===k) throw new DOMException('Quota','QuotaExceededError');
      original.call(this,name,value);
    };
  },key);
  const fail = new Promise(resolve=>p.on('dialog',async d=>{
    await d.accept();
    if(d.type()==='alert') resolve(d.message());
  }));
  await upload(p,{items:[sample({id:'refus',price:500})]});
  assert.match(await fail,/enregistrement/);
  assert.equal((await state(p)).items[0].price,125);
  await p.reload();
  await openBackup(p);
  await p.click('#undoBackupBtn');
  await waitForItem(p,'test-1');
  assert.equal((await state(p)).items[0].price,250);
});

test('Annuler le remplacement préserve les données', async t => {
  const data = { items: [sample()] };
  const p = await setup(browser, t, { data });
  const confirmation = p.waitForEvent('dialog');
  await upload(p, { items: [] });
  const dialog = await confirmation;
  assert.equal(dialog.type(), 'confirm');
  await dialog.dismiss();
  await p.reload();
  assert.deepEqual(await state(p), data);
});

test('Fichier illisible, collection mal typée, doublon ou référence absente refusés avant écriture', async t => {
  const data = { items: [sample()] };
  const p = await setup(browser, t, { data });
  for (const invalid of ['{', { items: {} }, { items: [null] }, { items: [sample(), sample()] },
    { items: [sample({ groupId: 'absent' })] }, { items: [sample({ quantity: 0 })] }]) {
    const message = p.waitForEvent('dialog');
    await upload(p, invalid);
    const dialog = await message;
    await dialog.accept();
    assert.equal(dialog.type(), 'alert');
    assert.deepEqual(await state(p), data);
  }
  await p.reload();
  assert.equal(await p.locator('.card[data-id]').count(), 1);
});

test('Un échec de quota local conserve la valeur enregistrée', async t => {
  const data = { items: [sample()] };
  const p = await setup(browser, t, { data });
  await p.evaluate(k => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(name, value) {
      if (name === k) throw new DOMException('Quota de test', 'QuotaExceededError');
      return set.call(this, name, value);
    };
  }, key);
  await p.click('.card[data-id]');
  await p.fill('#fPrice', '400');
  const message = p.waitForEvent('dialog');
  p.once('dialog', d => d.accept());
  await p.click('#saveBtn');
  assert.match((await message).message(), /enregistrement|stockage|espace/i);
  assert.deepEqual(await state(p), data);
  assert.match(await p.textContent('#statTotal'), /250/);
  await p.reload();
  assert.match(await p.textContent('#statTotal'), /250/);
});

test('Un stockage invalide reste exportable en l’état sans écrasement', async t => {
  const data = { items: {}, groups: [{ id: 'precieux', name: 'À récupérer' }] };
  const p = await setup(browser, t, { data });
  const copy = await download(p, '#exportBtn', '.json');
  assert.deepEqual(JSON.parse(copy), data);
  assert.deepEqual(await state(p), data);
});

test('Un onglet inactif se met à jour, une fiche ouverte ne peut pas écraser une modification récente', async t => {
  const p = await setup(browser, t, { data: { items: [sample()] } });
  const other = await p.context().newPage();
  other.setDefaultTimeout(5000);
  await other.goto(p.url());
  async function change(price) {
    await other.bringToFront();
    await other.click('.card[data-id]');
    await other.fill('#fPrice', price);
    await other.click('#saveBtn');
    await p.bringToFront();
  }
  await change('300');
  await p.waitForFunction(() => document.getElementById('statTotal').textContent.includes('300'));
  await p.click('.card[data-id]');
  await p.fill('#fPrice', '400');
  await change('350');
  assert.equal(await p.inputValue('#fPrice'), '400');
  const message = p.waitForEvent('dialog');
  p.once('dialog', d => d.accept());
  await p.click('#saveBtn');
  assert.match((await message).message(), /actualiser|recharge|changé/i);
  assert.equal((await state(p)).items[0].price, 350);
  await p.reload();
  assert.match(await p.textContent('#statTotal'), /350/);
});

test('Images de composant et de groupe, téléchargement simulé, optimisation et rechargement', async t => {
  const p = await setup(browser, t, { data: { items: [sample()] } });
  const png = await p.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 600;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1479eb';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const url = 'https://images.test/objet.png';
  await p.route(url, route => route.fulfill({ contentType: 'image/png',
    headers: { 'Access-Control-Allow-Origin': '*' }, body: Buffer.from(png, 'base64') }));
  await p.click('.card[data-id]');
  await p.fill('#fImageUrl', url);
  await p.click('#fetchImageBtn');
  await p.waitForFunction(() => document.getElementById('imagePreview').src.startsWith('data:image/'));
  await p.click('#saveBtn');
  const stored = (await state(p)).items[0].imageData;
  assert.match(stored, /^data:image\//);
  await p.click('#newGroupTopBtn');
  await p.fill('#gName', 'Studio');
  await p.fill('#gImageUrl', url);
  await p.click('#gFetchImageBtn');
  await p.waitForFunction(() => document.getElementById('gImagePreview').src.startsWith('data:image/'));
  await p.click('#groupSaveBtn');
  assert.match((await state(p)).groups[0].imageData, /^data:image\//);
  await p.click('#settingsBtn');
  await p.click('#optimizeImagesBtn');
  await p.waitForFunction(() => !document.getElementById('optimizeImagesBtn').disabled);
  await p.reload();
  const { groups, items } = await state(p);
  for (const row of [groups[0], items[0]]) {
    assert.match(row.imageData, /^data:image\//);
    assert.ok(row.imageData.length <= stored.length);
  }
});

test('Bilan PNG décodable et PDF multipage générés localement', async t => {
  const customCategories = Array.from({ length: 15 }, (_, i) =>
    ({ id: 'cat_' + i, label: 'Catégorie ' + i, mono: 'C' + i }));
  const items = customCategories.map(({ id }, i) => sample({ id: 'objet_' + i, category: id }));
  const p = await setup(browser, t, { data: { customCategories, items } });
  await p.click('#exportReportBtn');
  const png = await download(p, '#exportBilanImgBtn', '.png');
  const valid = await p.evaluate(async bytes => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + bytes;
    await img.decode();
    return img.naturalWidth >= 320 && img.naturalHeight >= 150;
  }, png.toString('base64'));
  assert.ok(valid);
  await p.click('#exportReportBtn');
  const pdf = await download(p, '#exportBilanPdfBtn', '.pdf');
  assert.match(pdf.toString('ascii', 0, 8), /^%PDF-/);
  const source = pdf.toString('latin1');
  assert.match(source, /\/Type \/Pages \/Count 2\b/);
  const trailer = source.match(/startxref\s+(\d+)\s+%%EOF\s*$/);
  assert.ok(trailer);
  const table = source.slice(Number(trailer[1])).split('\n');
  assert.equal(table[0], 'xref');
  const count = Number(table[1].split(' ')[1]);
  assert.ok(count > 2);
  for (let id = 1; id < count; id++) {
    const offset = Number(table[id + 2].slice(0, 10));
    assert.ok(source.startsWith(id + ' 0 obj', offset), 'Décalage PDF de l’objet ' + id);
  }
});
