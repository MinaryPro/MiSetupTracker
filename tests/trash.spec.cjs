'use strict';
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, setup, state, sample, key } = require('./helpers.cjs');

let browser;
beforeEach(async () => { browser ??= await launch(); });
after(async () => { await browser?.close(); });

const restore = '#trashList [data-restore-trash]';
const purge = '#trashList [data-purge-trash]';

async function remove(p, id = 'test-1') {
  await p.click('[data-id="' + id + '"]');
  p.once('dialog', d => d.accept());
  await p.click('#deleteBtn');
  await p.locator('#overlay.show').waitFor({ state: 'detached' });
  assert.ok(!(await state(p)).items.some(item => item.id === id));
}

async function expectRows(p, count) {
  await p.waitForFunction(([selector, n]) => document.querySelectorAll(selector).length === n, [restore, count]);
}

test('Corbeille locale, restauration de la fiche complète après rechargement', async t => {
  const item = sample({ quantity: 2, price: 99.95, purchasePrice: 84.50, note: 'Bureau du haut',
    history: [{ price: 106, date: '13 juin 2026' }], url: 'https://catalogue.test/objet' });
  const p = await setup(browser, t, { data: { items: [item] } });
  await remove(p);
  assert.doesNotMatch(JSON.stringify(await state(p)), /Bureau du haut|deletedAt|trash/);
  await p.reload();
  await p.click('#settingsBtn');
  await expectRows(p, 1);
  assert.ok((await p.textContent('#trashList')).includes(item.name));
  await p.click(restore);
  await expectRows(p, 0);
  await p.reload();
  const [restored] = (await state(p)).items;
  for (const field of ['id', 'name', 'brand', 'note', 'quantity', 'url', 'price', 'purchasePrice',
    'history', 'status', 'category', 'createdAt']) {
    assert.deepEqual(restored[field], item[field], field);
  }
  assert.equal(await p.textContent('#statCount'), '2');
});

test('Catégorie supprimée et groupe absent lors de la restauration sur écran tactile', async t => {
  const category = { id: 'custom_audio', label: 'Son', mono: 'SON' };
  const group = { id: 'g', name: 'Écoute' };
  const item = sample({ groupId: group.id, category: category.id, name: 'Casque' });
  const p = await setup(browser, t, { viewport: { width: 390, height: 844 }, touch: true,
    data: { items: [item], groups: [group], customCategories: [category] } });
  await p.tap('[data-group-toggle="g"]');
  await remove(p);
  await p.tap('[data-group-edit="g"]');
  p.once('dialog', d => d.accept());
  await p.tap('#groupDeleteBtn');
  await p.tap('#settingsBtn');
  p.once('dialog', d => d.accept());
  await p.tap('[data-del-cat="custom_audio"]');
  assert.equal((await state(p)).customCategories.length, 0);
  await expectRows(p, 1);
  p.on('dialog', d => d.accept());
  await p.tap(restore);
  await expectRows(p, 0);
  await p.reload();
  const saved = await state(p);
  assert.equal(saved.groups.length, 0);
  assert.equal(saved.items[0].groupId, null);
  assert.equal(saved.items[0].category, category.id);
  assert.equal(saved.customCategories[0].label, category.label);
  assert.match(await p.textContent('.card[data-id]'), /Casque/);
});

test('Un identifiant réutilisé demande confirmation et ne remplace jamais la nouvelle fiche', async t => {
  const p = await setup(browser, t, { data: { items: [sample()] } });
  await remove(p);
  // Simule une copie réimportée ou reçue du cloud après suppression locale.
  const newer = sample({ name: 'Fiche revenue du cloud', price: 320 });
  await p.evaluate(([k, item]) => localStorage.setItem(k, JSON.stringify({ items: [item] })), [key, newer]);
  await p.reload();
  await p.click('#settingsBtn');
  await expectRows(p, 1);
  p.once('dialog', d => d.dismiss());
  await p.click(restore);
  assert.deepEqual((await state(p)).items, [newer]);
  p.once('dialog', d => d.accept());
  await p.click(restore);
  await expectRows(p, 0);
  const items = (await state(p)).items;
  assert.equal(items.length, 2);
  assert.deepEqual(items.find(it => it.id === newer.id), newer);
  assert.equal(items.find(it => it.id !== newer.id).price, 250);
});

test('Effacement individuel et vidage, avec annulation puis confirmation', async t => {
  const p = await setup(browser, t, { data: { items: [sample(), sample({ id: 'b', name: 'Clavier' })] } });
  await remove(p);
  await remove(p, 'b');
  await p.click('#settingsBtn');
  await expectRows(p, 2);
  p.once('dialog', d => d.dismiss());
  await p.locator(purge).first().click();
  await expectRows(p, 2);
  p.once('dialog', d => d.accept());
  await p.locator(purge).first().click();
  await expectRows(p, 1);
  p.once('dialog', d => d.dismiss());
  await p.click('#emptyTrashBtn');
  await expectRows(p, 1);
  p.once('dialog', d => d.accept());
  await p.click('#emptyTrashBtn');
  await expectRows(p, 0);
  assert.equal((await state(p)).items.length, 0);
});

test('Un échec de quota pendant la restauration conserve la fiche dans la corbeille', async t => {
  const p = await setup(browser, t, { data: { items: [sample()] } });
  await remove(p);
  await p.click('#settingsBtn');
  await expectRows(p, 1);
  await p.evaluate(k => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(name, value) {
      if (name === k) throw new DOMException('Quota de test', 'QuotaExceededError');
      return set.call(this, name, value);
    };
  }, key);
  const problem = p.waitForEvent('dialog');
  p.once('dialog', d => d.accept());
  await p.click(restore);
  assert.match((await problem).message(), /enregistrement|stockage|espace/i);
  assert.deepEqual((await state(p)).items, []);
  await p.reload();
  await p.click('#settingsBtn');
  await expectRows(p, 1);
  await p.click(restore);
  await expectRows(p, 0);
  assert.deepEqual((await state(p)).items, [sample()]);
});

test('Une erreur de stockage lors de la suppression ne retire ni ne duplique la fiche', async t => {
  const p = await setup(browser, t, { data: { items: [sample()] } });
  await p.click('.card[data-id]');
  await p.evaluate(() => {
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function(name, ...opts) {
      if (name === 'MiSetupTracker-trash') throw new DOMException('Indisponible', 'InvalidStateError');
      return open.call(this, name, ...opts);
    };
  });
  const error = p.waitForEvent('dialog', d => d.type() === 'alert');
  p.on('dialog', d => d.accept());
  await p.click('#deleteBtn');
  await error;
  assert.deepEqual((await state(p)).items, [sample()]);
  await p.reload();
  await p.click('#settingsBtn');
  await p.waitForFunction(() => document.getElementById('trashStatus').textContent.length > 0);
  assert.equal(await p.locator(restore).count(), 0);
});

// On décale uniquement l’horloge de la page, jamais celle de l’appareil.
test('Corbeille disponible à 29 jours, purgée d’IndexedDB après 30 jours', async t => {
  const p = await setup(browser, t, { data: { items: [sample()] }, init: () => {
    const now = Date.now;
    Date.now = () => now() + Number(sessionStorage.days || 0) * 86400000;
  } });
  await remove(p);
  await p.evaluate(() => { sessionStorage.days = '29'; });
  await p.reload();
  await p.click('#settingsBtn');
  await expectRows(p, 1);
  await p.evaluate(() => { sessionStorage.days = '30'; });
  await p.reload();
  await p.waitForFunction(() => new Promise(resolve => {
    const req = indexedDB.open('MiSetupTracker-trash');
    req.onsuccess = () => {
      const db = req.result;
      const count = db.transaction('entries').objectStore('entries').count();
      count.onsuccess = () => { db.close(); resolve(count.result === 0); };
    };
  }), null, { polling: 100 });
  await p.click('#settingsBtn');
  assert.equal(await p.locator(restore).count(), 0);
  assert.deepEqual((await state(p)).items, []);
});
