'use strict';
const { test, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { launch, setup, state, sample } = require('./helpers.cjs');

let browser;
beforeEach(async () => { browser ??= await launch(); });
after(async () => { await browser?.close(); });

async function withinScreen(p, selector) {
  const box = await p.locator(selector).boundingBox();
  const { width, height } = p.viewportSize();
  assert.ok(box && box.width > 0 && box.height > 0 && box.x >= -1 && box.y >= -1 &&
    box.x + box.width <= width + 1 && box.y + box.height <= height + 1,
    selector + ' dépasse de la fenêtre ' + width + '×' + height + ' ' + JSON.stringify(box));
}

const screens = [
  ['iPhone compact', 320, 568, true],
  ['iPhone portrait', 390, 844, true],
  ['iPhone paysage', 844, 390, true],
  ['iPad portrait', 768, 1024, true],
  ['iPad paysage', 1024, 768, true],
  ['PC', 1366, 768, false],
  ['Mac', 1440, 900, false]
];

for (const [label, width, height, touch] of screens) {
  test(label + ' ' + width + '×' + height + ' — menus, bilan, filtres, fiche et réglages', async t => {
    const p = await setup(browser, t, { viewport: { width, height }, touch,
      data: { items: [sample({ name: 'Écran studio ' + 'XL'.repeat(26) })] } });
    const activate = selector => touch ? p.tap(selector) : p.click(selector);
    async function menu(id) {
      if (await p.isVisible('#' + id)) return activate('#' + id);
      await activate('#mobileMoreBtn');
      await activate('[data-relay="' + id + '"]');
    }
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 1, 'Débordement horizontal de ' + overflow + ' px');
    for (const selector of ['#settingsBtn', '#addItemBtn', '#newGroupTopBtn', '#sortDropdownTrigger']) {
      await withinScreen(p, selector);
    }
    await menu('bilanToggle');
    await withinScreen(p, '#bilanBox');
    await menu('bilanToggle');
    assert.equal(await p.isVisible('#bilanBox'), false);
    await menu('exportReportBtn');
    await withinScreen(p, '#exportMenu');
    await activate('.brand-row');
    await activate('#sortDropdownTrigger');
    await withinScreen(p, '#sortDropdownPanel');
    await activate('[data-value="price-desc"]');
    await activate('[data-filter="wish"]');
    await p.locator('.card[data-id]').waitFor({ state: 'detached' });
    await activate('[data-filter="all"]');
    await activate('.card[data-id]');
    await withinScreen(p, '#overlay .modal');
    await p.fill('#fName', 'Version ' + width);
    await activate('#saveBtn');
    assert.equal((await state(p)).items[0].name, 'Version ' + width);
    await activate('#settingsBtn');
    await withinScreen(p, '#settingsOverlay .modal');
    const horizontal = await p.locator('#settingsOverlay .modal').evaluate(e => e.scrollWidth - e.clientWidth);
    assert.ok(horizontal <= 1, 'Débordement des réglages de ' + horizontal + ' px');
    await activate('#closeSettingsModal');
    await activate('[data-view="category"]');
    await activate('[data-view="groups"]');
    await activate('#newGroupTopBtn');
    await withinScreen(p, '#groupOverlay .modal');
    await activate('#closeGroupModal');
    assert.equal((await state(p)).groups.length, 0);
  });
}

test('Clavier, raccourcis hors des champs de saisie, dialogue, focus et Échap', async t => {
  const p = await setup(browser, t, { data: { items: [sample()] } });
  await p.keyboard.press('/');
  await p.waitForFunction(() => document.activeElement.id === 'searchInput');
  await p.keyboard.type('a,');
  assert.equal(await p.inputValue('#searchInput'), 'a,');
  assert.equal(await p.locator('.overlay.show').count(), 0);
  await p.fill('#searchInput', '');
  await p.click('.brand-row');
  await p.keyboard.press('a');
  await p.waitForFunction(() => document.activeElement.id === 'fName');
  await p.keyboard.press('Escape');
  await p.keyboard.press(',');
  assert.ok(await p.isVisible('#settingsOverlay.show'));
  await p.keyboard.press('Escape');
  await p.click('#newGroupTopBtn');
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('.overlay.show').count(), 0);
  const card = p.locator('.card[data-id] .card-action');
  await card.focus();
  await p.keyboard.press('Enter');
  await p.waitForFunction(() => document.activeElement.id === 'fName');
  await p.keyboard.press('Tab');
  assert.ok(await p.evaluate(() => Boolean(document.activeElement.closest('#overlay'))));
  await p.keyboard.press('Escape');
  assert.ok(await card.evaluate(node => node === document.activeElement));
});

test('La réduction des animations est respectée pour la fiche', async t => {
  const p = await setup(browser, t);
  await p.click('#addItemBtn');
  const animated = await p.locator('#overlay').evaluate(el =>
    el.getAnimations({ subtree: true }).some(a => a.effect.getTiming().duration > 5));
  assert.equal(animated, false);
});

test('Thème clair ou système et visibilité du bilan persistent sans modifier les données', async t => {
  const data = { items: [sample()] };
  const p = await setup(browser, t, { data, options: { colorScheme: 'dark', reducedMotion: 'no-preference' } });
  await p.click('#bilanToggle');
  await p.click('#settingsBtn');
  await p.selectOption('#themeSelect', 'light');
  await p.reload();
  assert.equal(await p.getAttribute('html', 'data-theme'), 'light');
  assert.ok(await p.isVisible('#bilanBox'));
  assert.equal(await p.getAttribute('#bilanToggle', 'aria-expanded'), 'true');
  await p.click('#settingsBtn');
  await p.selectOption('#themeSelect', 'system');
  assert.equal(await p.getAttribute('html', 'data-theme'), 'dark');
  await p.emulateMedia({ colorScheme: 'light' });
  await p.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  assert.deepEqual(await state(p), data);
});
