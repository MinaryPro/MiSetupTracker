'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {launch,setup,state,sample} = require('./helpers.cjs');

test('Un glissement de sélection depuis la fiche vers le fond conserve le brouillon', async t => {
  const browser = await launch();
  t.after(() => browser.close());
  const p = await setup(browser,t,{data:{items:[sample()]}});
  for (const trigger of ['#addItemBtn','.card[data-id]']) {
    await p.click(trigger);
    await p.fill('#fName','Modèle de test');
    const box = await p.locator('#fName').boundingBox();
    await p.mouse.move(box.x+85,box.y+box.height/2);
    await p.mouse.down();
    await p.mouse.move(5,box.y+box.height/2,{steps:10});
    await p.mouse.up();
    assert.ok(await p.isVisible('#overlay.show'));
    assert.equal(await p.inputValue('#fName'),'Modèle de test');
    p.once('dialog',dialog=>dialog.accept());
    await p.click('#closeModal');
  }
  assert.equal((await state(p)).items[0].name,sample().name);
});

test('Brouillon mobile conservé en arrière-plan, après recharge et jusqu’à confirmation', async t => {
  const browser = await launch();
  t.after(() => browser.close());
  const p = await setup(browser,t,{touch:true,viewport:{width:390,height:844},data:{items:[sample()]}});
  await p.click('.card[data-id]');
  await p.fill('#fName','Modèle mobile');
  await p.fill('#fNote','Saisie à conserver');
  await p.evaluate(() => {
    Object.defineProperty(document,'hidden',{configurable:true,value:true});
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document,'hidden',{configurable:true,value:false});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await p.inputValue('#fNote'),'Saisie à conserver');
  await p.reload();
  await p.waitForSelector('#overlay.show');
  assert.equal(await p.inputValue('#fName'),'Modèle mobile');
  assert.equal(await p.inputValue('#fNote'),'Saisie à conserver');
  p.once('dialog',dialog=>dialog.dismiss());
  await p.keyboard.press('Escape');
  assert.ok(await p.isVisible('#overlay.show'));
  assert.equal((await state(p)).items[0].name,sample().name);
  p.once('dialog',dialog=>dialog.accept());
  await p.click('#closeModal');
  await p.reload();
  assert.ok(await p.isHidden('#overlay'));
});
