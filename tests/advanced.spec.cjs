'use strict';
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, setup, state, sample } = require('./helpers.cjs');

let browser;
beforeEach(async () => { browser ??= await launch(); });
after(async () => { await browser?.close(); });

async function savings(page) {
  const text = await page.textContent('#statSavings');
  return Number(text.replace(/[\s€]/gu, '').replace(',', '.').replace('−', '-'));
}

test('Courbe des prix unitaires et remplacement des photos indisponibles',async t=>{
  const history=Array.from({length:15},(_,i)=>({date:'Relevé '+i,price:200+i}));
  const p = await setup(browser,t,{data:{items:[sample({history, imageUrl:'https://images.test/absente.png'})]}});
  await p.waitForSelector('.card .monogram');
  await p.click('.card-action');
  assert.equal(await p.locator('.price-trend circle').count(),12);
  assert.match(await p.textContent('.price-trend'),/Minimum 204.*Maximum 250/);
  assert.equal(await p.locator('.history-item').count(),15);
});

test('Économie d’un lot partiellement acheté, dernière acquisition et badges des autres fiches', async t => {
  const p = await setup(browser, t, { data: {
    groups: [{ id: 'g', name: 'Bureau', purchasePrice: 120 }],
    items: [
      sample({ price: 60, purchasePrice: 45, groupId: 'g' }),
      sample({ id: 's', price: 100, purchasePrice: 30, status: 'wish', groupId: 'g' })
    ]
  } });
  await p.click('[data-group-toggle]');
  assert.equal(await savings(p), 15);
  assert.equal(await p.locator('.card-savings').count(), 2);
  await p.click('[data-id="s"]');
  await p.click('[data-status="owned"]');
  await p.click('#saveBtn');
  assert.equal(await savings(p), 40);
  assert.equal(await p.locator('.card-savings').count(), 1);
  await p.click('[data-id="s"]');
  await p.click('[data-status="wish"]');
  await p.click('#saveBtn');
  assert.equal(await savings(p), 15);
  assert.equal(await p.locator('.card-savings').count(), 2);
  await p.click('[data-filter="wish"]');
  assert.equal(await p.locator('.card-savings').count(), 0);
  assert.equal(await savings(p), 15);
});

test('Prix d’achat à zéro, centimes exacts et quantité totale par catégorie', async t => {
  const p = await setup(browser, t, { data: { items: [sample({ quantity: 3, price: 0.1, purchasePrice: 0 })] } });
  await p.click('[data-view="category"]');
  assert.equal(await savings(p), 0.3);
  assert.equal(await p.textContent('[data-cat-toggle="display"] .pc-count'), '3');
  await p.click('.card[data-id]');
  await p.fill('#fQuantity', '4');
  await p.fill('#fPrice', '0.06');
  await p.click('#saveBtn');
  assert.equal(await savings(p), 0.24);
  assert.equal(await p.textContent('[data-cat-toggle="display"] .pc-count'), '4');
  assert.equal(await p.textContent('#statCount'), '4');
  await p.click('[data-cat-toggle="display"]');
  assert.equal(await p.locator('.card[data-id]').count(), 0);
  await p.click('[data-cat-toggle="display"]');
  assert.equal(await p.locator('.card[data-id]').count(), 1);
});

test('Déplacement au clavier dans un groupe, même si les catégories diffèrent', async t => {
  const p = await setup(browser, t, { data: {
    groups: [{ id: 'g', name: 'PC' }],
    items: [
      sample({ id: 'a', category: 'cpu', groupId: 'g' }),
      sample({ id: 'b', order: 2, category: 'gpu', groupId: 'g' }),
      sample({ id: 'c', order: 1 })
    ]
  } });
  await p.click('[data-group-toggle]');
  await p.press('[data-id="a"] .drag-handle', 'ArrowRight');
  await p.reload();
  await p.click('[data-group-toggle]');
  const ids = await p.locator('.card[data-id]').evaluateAll(nodes => nodes.map(el => el.dataset.id));
  assert.deepEqual(ids, ['b', 'a', 'c']);
  assert.equal((await state(p)).items.find(it => it.id === 'c').order, 1);
  await p.click('#settingsBtn');
  await p.press('[data-cat-id="gpu"] .settings-drag-handle', 'ArrowUp');
  assert.equal((await state(p)).categoryOrder[0], 'gpu');
});

test('Réinitialiser la recherche, groupes vides et navigation au clavier', async t => {
  const p = await setup(browser, t, { data: { groups: [{ id: 'g', name: 'Démo' }], items: [] } });
  await p.fill('#searchInput', 'demo');
  assert.equal(await p.locator('[data-group-toggle]').count(), 1);
  await p.fill('#searchInput', 'introuvable');
  await p.click('[data-reset-filters]');
  assert.equal(await p.inputValue('#searchInput'), '');
  await p.press('.group-card .card-action', 'Space');
  await p.click('[data-add-group]');
  assert.equal(await p.inputValue('#fGroup'), 'g');
});

test('Édition d’une seule fiche sur 300 sans recréer la grille', async t => {
  const items = Array.from({ length: 300 }, (_, i) => sample({ id: 's' + i, order: i }));
  const p = await setup(browser, t, { data: { items } });
  const kept = await p.evaluate(() => {
    const cards = [...document.querySelectorAll('.card[data-id]')];
    cards[0].querySelector('.card-action').click();
    document.getElementById('fPrice').value = '999';
    document.getElementById('saveBtn').click();
    return cards.filter(c => c.isConnected).length;
  });
  assert.equal(kept, 300);
  assert.equal((await state(p)).items[0].price, 999);
});
