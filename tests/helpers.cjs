'use strict';
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { chromium } = require('playwright-core');

const root = path.resolve(__dirname, '..');
const origin = 'https://app.test';
const home = origin + '/MiSetupTracker/';
const key = 'setupTracker.v1';

function launch() {
  if (process.env.BROWSER === 'firefox') return require('playwright-core').firefox.launch();
  if (process.env.BROWSER === 'edge') return chromium.launch({channel:'msedge'});
  if (process.env.BROWSER === 'webkit') return require('playwright-core').webkit.launch();
  const executablePath = process.env.CHROME_PATH;
  return chromium.launch(executablePath ? { executablePath } : { channel: 'chrome' });
}

function sample(overrides = {}) {
  return {
    id: 'test-1', name: 'Écran studio', category: 'display', brand: 'Atelier',
    quantity: 1, price: 250, purchasePrice: null, status: 'owned', order: 0,
    groupId: null, note: 'Bureau', imageUrl: '', imageData: null, url: '',
    createdAt: 1700000000000, updatedAt: 1700000000000, history: [],
    ...overrides
  };
}

function state(page) {
  return page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
}

// Seul le contenu local du projet est exposé à cette origine fictive.
async function setup(browser, t, { data, config, viewport, touch = false, init, network, options = {} } = {}) {
  const localStorage = [];
  if (data !== undefined) localStorage.push({ name: key, value: JSON.stringify(data) });
  if (config !== undefined) localStorage.push({ name: 'setupTracker.syncConfig', value: JSON.stringify(config) });
  const context = await browser.newContext({
    viewport: viewport || { width: 1440, height: 900 }, locale: 'fr-FR',
    isMobile: touch && process.env.BROWSER !== 'firefox', hasTouch: touch, reducedMotion: 'reduce', ...options,
    serviceWorkers: 'block', storageState: { cookies: [], origins: [{ origin, localStorage }] }
  });
  const errors = [];
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, [], 'Erreurs JavaScript dans la page');
  });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || !url.pathname.startsWith('/MiSetupTracker/')) return network ? network(route) : route.abort();
    const relative = url.pathname.slice('/MiSetupTracker/'.length) || 'index.html';
    if (!/^[\w.\/-]+$/.test(relative) || relative.includes('..')) return route.abort();
    const file = path.join(root, relative);
    try {
      await fs.access(file);
      await route.fulfill({ path: file });
    } catch {
      await route.fulfill({ status: 404 });
    }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on('pageerror', err => errors.push(err.message));
  // Les téléchargements passent par Playwright, sans ouvrir de boîte de dialogue système.
  await page.addInitScript(() => { delete window.showSaveFilePicker; });
  if (init) await page.addInitScript(init);
  await page.goto(home);
  return page;
}

module.exports = { launch, setup, state, sample, root, origin, home, key };
