'use strict';
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, setup, state, sample } = require('./helpers.cjs');

let browser;
beforeEach(async () => { browser ??= await launch(); });
after(async () => { await browser?.close(); });

async function money(page, selector) {
  const text = await page.textContent(selector);
  assert.match(text, /€/);
  return Number(text.replace(/[\s€]/gu, '').replace(',', '.').replace('−', '-'));
}

test('Composant complet, historique, annulation et suppression après rechargement', async t => {
  const p = await setup(browser, t);
  await p.click('#addItemBtn');
  await p.click('#saveBtn');
  assert.ok(await p.isVisible('#overlay.show'), 'Nom obligatoire');
  await p.click('[data-cat="display"]');
  await p.fill('#fName', 'Écran studio');
  await p.fill('#fBrand', 'Atelier');
  await p.fill('#fNote', 'Dalle mate');
  await p.fill('#fUrl', 'https://catalogue.test/produit');
  await p.fill('#fQuantity', '2');
  await p.fill('#fPrice', '150.50');
  await p.fill('#fPurchasePrice', '140.50');
  await p.click('[data-status="owned"]');
  await p.click('#saveBtn');
  await p.reload();
  const [item] = (await state(p)).items;
  assert.equal(item.name, 'Écran studio');
  assert.equal(item.brand, 'Atelier');
  assert.equal(item.note, 'Dalle mate');
  assert.equal(item.url, 'https://catalogue.test/produit');
  assert.equal(item.category, 'display');
  assert.equal(item.status, 'owned');
  assert.equal(item.quantity, 2);
  assert.equal(await money(p, '#statTotal'), 301);
  assert.equal(await money(p, '#statSavings'), 20);
  await p.click('.card[data-id]');
  await p.fill('#fPrice', '149.99');
  await p.click('#saveBtn');
  await p.click('.card[data-id]');
  await p.fill('#fNote', 'Autre note');
  await p.click('#saveBtn');
  await p.reload();
  const [edited] = (await state(p)).items;
  assert.equal(edited.id, item.id);
  assert.equal(edited.note, 'Autre note');
  assert.deepEqual(edited.history.map(h => h.price), [150.5]);
  assert.ok(edited.history[0].date);
  assert.equal(await money(p, '#statOwned'), 299.98);
  await p.click('.card[data-id]');
  assert.equal(await money(p, '.history-price'), 150.5);
  p.once('dialog', d => d.dismiss());
  await p.click('#deleteBtn');
  assert.equal((await state(p)).items.length, 1);
  p.once('dialog', d => d.accept());
  await p.click('#deleteBtn');
  await p.locator('#overlay.show').waitFor({ state: 'detached' });
  await p.reload();
  assert.equal((await state(p)).items.length, 0);
});

test('Les quantités fractionnaires et montants négatifs ne modifient pas une fiche', async t => {
  const p = await setup(browser, t, { data: { items: [sample()] } });
  await p.click('.card[data-id]');
  for (const [field, value] of [['#fQuantity', '1.5'], ['#fPrice', '-1'], ['#fPurchasePrice', '-0.01']]) {
    const initial = await p.inputValue(field);
    await p.fill(field, value);
    await p.click('#saveBtn');
    assert.ok(await p.isVisible('#overlay.show'), field + ' doit être refusé');
    assert.deepEqual((await state(p)).items, [sample()]);
    await p.fill(field, initial);
  }
  await p.keyboard.press('Escape');
});

test('Dupliquer produit une nouvelle fiche indépendante uniquement à la validation', async t => {
  const original = sample({ history: [{ price: 180, date: '12 mars 2026' }] });
  const p = await setup(browser, t, { data: { items: [original] } });
  await p.click('.card[data-id]');
  await p.click('#duplicateBtn');
  p.once('dialog',d=>d.accept());
  await p.keyboard.press('Escape');
  assert.deepEqual((await state(p)).items, [original]);
  await p.click('.card[data-id]');
  await p.click('#duplicateBtn');
  await p.fill('#fName', 'Écran secondaire');
  await p.click('#saveBtn');
  const { items } = await state(p);
  assert.equal(items.length, 2);
  assert.deepEqual(items.find(it => it.id === original.id), original);
  const clone = items.find(it => it.id !== original.id);
  assert.equal(clone.name, 'Écran secondaire');
  assert.equal(clone.price, original.price);
  assert.equal(clone.category, original.category);
});

test('Ancien lien incomplet, recherche Amazon simulée et ouverture du lien corrigé', async t => {
  const item = sample({ url: 'www.exemple.test/article', imageUrl: 'adresse incomplète' });
  const p = await setup(browser, t, { data: { items: [item] } });
  await p.evaluate(() => {
    window.opened = [];
    window.open = url => { window.opened.push(url); return null; };
  });
  await p.click('.card[data-id]');
  assert.equal(await p.inputValue('#fUrl'), item.url);
  assert.equal(await p.inputValue('#fImageUrl'), item.imageUrl);
  assert.equal(await p.isVisible('#imagePreviewWrap'), false);
  await p.click('#amazonSearchBtn');
  assert.deepEqual(await p.evaluate(() => window.opened), []);
  await p.fill('#fUrl', '');
  await p.click('#amazonSearchBtn');
  await p.fill('#fUrl', 'https://catalogue.test/fiche');
  await p.click('#amazonSearchBtn');
  const [search, product] = await p.evaluate(() => window.opened);
  assert.equal(new URL(search).hostname, 'www.amazon.fr');
  assert.ok(new URL(search).searchParams.get('k').includes(item.name));
  assert.equal(product, 'https://catalogue.test/fiche');
  await p.fill('#fImageUrl', '');
  await p.click('#saveBtn');
  assert.equal((await state(p)).items[0].url, 'https://catalogue.test/fiche');
  await p.click('.card[data-id]');
  await p.fill('#fName', 'Brouillon');
  p.once('dialog',d=>d.accept());
  await p.click('#closeModal');
  assert.equal((await state(p)).items[0].name, item.name);
});

test('Glisser-déposer des composants et des catégories, ordre conservé', async t => {
  const p = await setup(browser, t, { data: {
    items: [sample(), sample({ id: 'b', name: 'Seconde dalle', order: 1 })]
  } });
  async function moveBefore(handle, target) {
    await p.hover(handle);
    const box = await p.locator(target).boundingBox();
    await p.mouse.down();
    await p.mouse.move(box.x + 10, box.y + 5, { steps: 6 });
    await p.mouse.up();
  }
  await moveBefore('[data-id="b"] .drag-handle', '[data-id="test-1"]');
  await p.reload();
  assert.equal(await p.locator('.card[data-id]').first().getAttribute('data-id'), 'b');
  await p.click('#settingsBtn');
  await moveBefore('[data-cat-id="gpu"] .settings-drag-handle', '[data-cat-id="cpu"]');
  await p.reload();
  await p.click('#settingsBtn');
  assert.equal(await p.locator('[data-cat-id]').first().getAttribute('data-cat-id'), 'gpu');
});

test('Création du premier groupe, ajout, renommage et dégroupage sans perdre le composant', async t => {
  const p = await setup(browser, t);
  await p.click('#newGroupTopBtn');
  await p.fill('#gName', 'PC principal');
  await p.fill('#gPurchasePrice', '70');
  await p.click('#groupSaveBtn');
  const [group] = (await state(p)).groups;
  assert.equal(group.name, 'PC principal');
  assert.ok(await p.isVisible('[data-group-toggle]'));
  await p.click('[data-add-group]');
  assert.equal(await p.inputValue('#fGroup'), group.id);
  await p.fill('#fName', 'Processeur');
  await p.fill('#fPrice', '100');
  await p.fill('#fPurchasePrice', '80');
  await p.click('[data-status="owned"]');
  await p.click('#saveBtn');
  assert.equal((await state(p)).items[0].groupId, group.id);
  assert.equal(await money(p, '#statSavings'), 30, 'Le prix du groupe prime sur le prix unitaire');
  await p.click('[data-group-edit]');
  await p.fill('#gName', 'Bureau');
  await p.click('#groupSaveBtn');
  await p.reload();
  assert.match(await p.textContent('[data-group-toggle]'), /Bureau/);
  await p.click('[data-group-edit]');
  p.once('dialog', d => d.accept());
  await p.click('#groupDeleteBtn');
  await p.reload();
  const saved = await state(p);
  assert.equal(saved.groups.length, 0);
  assert.equal(saved.items[0].groupId, null);
  assert.equal(saved.items[0].name, 'Processeur');
  assert.equal(await money(p, '#statSavings'), 20);
});

test('Un groupe créé depuis une fiche reste provisoire jusqu’à la validation', async t => {
  const p = await setup(browser, t, { data: { items: [sample()], groups: [] } });
  await p.click('.card[data-id]');
  p.once('dialog', d => d.accept('Groupe abandonné'));
  await p.selectOption('#fGroup', '__new__');
  p.once('dialog',d=>d.accept());
  await p.keyboard.press('Escape');
  assert.equal((await state(p)).groups.length, 0);
  await p.click('.card[data-id]');
  p.once('dialog', d => d.accept('À garder'));
  await p.selectOption('#fGroup', '__new__');
  await p.click('#saveBtn');
  const saved = await state(p);
  assert.deepEqual(saved.groups.map(g => g.name), ['À garder']);
  assert.equal(saved.items[0].groupId, saved.groups[0].id);
});

test('Bilan global, achats groupés et souhaits sous filtre', async t => {
  const p = await setup(browser, t, { data: {
    groups: [{ id: 'g', name: 'Studio', purchasePrice: 220 }],
    items: [
      sample({ groupId: 'g', name: 'Lampe', price: 100, purchasePrice: 80 }),
      sample({ id: 'b', groupId: 'g', name: 'Table', price: 150 }),
      sample({ id: 'c', name: 'Pied', quantity: 2, price: 25, purchasePrice: 10, status: 'wish' })
    ]
  } });
  assert.equal(await money(p, '#statTotal'), 300);
  assert.equal(await money(p, '#statOwned'), 250);
  assert.equal(await money(p, '#statWish'), 50);
  assert.equal(await money(p, '#statSavings'), 30);
  assert.equal(await p.textContent('#statCount'), '4');
  await p.fill('#searchInput', 'Lampe');
  await p.waitForFunction(() => !document.querySelector('[data-id="c"]'));
  assert.doesNotMatch(await p.textContent('[data-group-toggle]'), /120\s*€/);
  assert.equal(await money(p, '#statTotal'), 300);
});

test('Filtres, tris et recherche sans accents sur les noms, catégories, groupes, notes et marques', async t => {
  const p = await setup(browser, t, { data: {
    groups: [{ id: 'g', name: 'Séjour' }],
    items: [
      sample({ groupId: 'g', brand: 'Série', note: 'Étalonné' }),
      sample({ id: 'b', name: 'Armoire', category: 'periph', price: 10, quantity: 2, updatedAt: 1700100000000, status: 'wish' }),
      sample({ id: 'c', name: 'Pied', category: 'periph', price: 15, updatedAt: 1700200000000 })
    ]
  } });
  const cards = async ids => p.waitForFunction(expected =>
    [...document.querySelectorAll('.card[data-id]')].map(e => e.dataset.id).join(',') === expected, ids);
  await p.click('[data-view="category"]');
  await p.click('[data-filter="owned"]');
  await cards('test-1,c');
  await p.click('[data-filter="wish"]');
  await cards('b');
  await p.click('[data-filter="all"]');
  for (const [sort, expected] of [['name', 'b,test-1,c'], ['price-asc', 'c,b,test-1'],
    ['price-desc', 'test-1,b,c'], ['recent', 'c,b,test-1']]) {
    await p.click('#sortDropdownTrigger');
    await p.click('#sortDropdownPanel [data-value="' + sort + '"]');
    await cards(expected);
  }
  for (const term of ['ecran studio', 'serie', 'etalonne', 'sejour', 'peripheriques']) {
    await p.fill('#searchInput', term);
    await cards(term === 'peripheriques' ? 'c,b' : 'test-1');
    await p.fill('#searchInput', '');
    await cards('c,b,test-1');
  }
  await p.fill('#searchInput', 'Introuvable');
  await cards('');
  assert.match(await p.textContent('#content'), /Aucun résultat/i);
  await p.click('[data-reset-filters]');
  assert.equal(await p.inputValue('#searchInput'), '');
  await cards('c,b,test-1');
  assert.equal((await state(p)).items.length, 3);
});

test('Réglages, catégories utilisées, restauration, renommage, préférence et texte littéral', async t => {
  const p = await setup(browser, t, { data: { items: [sample({ purchasePrice: 210 })] } });
  await p.click('#settingsBtn');
  assert.ok(await p.isDisabled('[data-del-cat="display"]'));
  p.once('dialog', d => d.accept('Moniteurs'));
  await p.click('[data-rename-cat="display"]');
  p.once('dialog', d => d.accept());
  await p.click('[data-del-cat="ram"]');
  assert.ok((await state(p)).hiddenCategories.includes('ram'));
  await p.click('#settingsRestoreCategoryBtn');
  assert.ok(await p.isVisible('[data-cat-id="ram"]'));
  p.once('dialog', d => d.accept('Audio <b>Hi-Fi</b>'));
  await p.click('#settingsAddCategoryBtn');
  assert.equal((await state(p)).customCategories[0].label, 'Audio <b>Hi-Fi</b>');
  await p.reload();
  await p.click('#settingsBtn');
  await p.click('#toggleSavingsBtn');
  assert.equal(await p.getAttribute('#toggleSavingsBtn', 'aria-checked'), 'false');
  await p.reload();
  assert.equal((await state(p)).showSavings, false);
  assert.equal(await p.locator('.card-savings').count(), 0);
  assert.match(await p.textContent('.card[data-id]'), /Moniteurs/);
  await p.click('.card[data-id]');
  assert.match(await p.textContent('#catPicker'), /Audio <b>Hi-Fi<\/b>/);
  assert.equal(await p.locator('#catPicker b').count(), 0);
});
