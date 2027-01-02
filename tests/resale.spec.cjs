'use strict';
const {test,beforeEach,after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {launch,setup,state,sample} = require('./helpers.cjs');

let browser;
beforeEach(async()=>{ browser ??= await launch(); });
after(async()=>{ await browser?.close(); });
const now = new Date();
const today = new Date(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())).toISOString().slice(0,10);
const source = (price,kind,id,date=today) => ({price,kind,date,url:'https://market.test/'+id});
const quote = (observations,extras={}) => ({model:'Test 500',condition:'good',included:false,observations,...extras});
const readTotals = p => p.evaluate(()=>resale.totals(resaleTest.items,resaleTest.groups,Date.now()));

test('La fiche calcule une estimation datée avec source et conserve la correction dans le JSON',async t=>{
  const p = await setup(browser,t,{data:{items:[sample({purchasePrice:160})]}});
  await p.click('.card[data-id]');
  await p.click('#resaleEditor > summary');
  await p.fill('#resaleModel','Dalle 32 ABC');
  await p.selectOption('#resaleCondition','good');
  await p.click('#resaleAdd');
  const comparable = p.locator('.resale-comparable');
  await comparable.locator('[data-resale="price"]').fill('120');
  await comparable.locator('[data-resale="url"]').fill('https://market.test/vente-32');
  assert.match(await p.textContent('#resaleEstimate'),/120.*Faible/);
  assert.match(await p.textContent('#resaleSources'),/market\.test.*vente/);
  await p.click('#resaleManual > summary');
  await p.fill('#resaleLow','100');
  await p.fill('#resaleValue','110');
  await p.fill('#resaleHigh','125');
  await p.fill('#resaleNote','Rayure légère visible sur cet appareil');
  await p.click('#saveBtn');
  const saved = (await state(p)).items[0];
  assert.equal(saved.purchasePrice,160);
  assert.equal(saved.resale.manual.value,11000);
  assert.equal(saved.resale.observations[0].price,12000);
  await p.click('#settingsBtn');
  const download = p.waitForEvent('download');
  await p.click('#exportBtn');
  const json = JSON.parse(await fs.readFile(await (await download).path(),'utf8'));
  assert.deepEqual(json.items[0].resale,saved.resale);
  await p.reload();
  await p.click('#bilanToggle');
  assert.match(await p.textContent('#statResale'),/110/);
  assert.match(await p.textContent('#statResalePurchase'),/160/);
  assert.match(await p.textContent('#statResaleDifference'),/[-−]\s*50/);
  assert.match(await p.textContent('#statDepreciation'),/31,3/);
});

test('Les ventes priment, la médiane résiste aux extrêmes et les relevés dépassés restent inconnus',async t=>{
  const p = await setup(browser,t);
  const sales = [9000,9500,10000,10500,11000].map((price,i)=>source(price,'sold','v'+i));
  const result = await p.evaluate(([recent,expired,offer])=>[
    resale.estimate(recent),resale.estimate(expired),resale.estimate(offer)
  ],[quote([...sales,source(99000,'offer','vitrine')]),quote([source(100,'sold','ancien','2000-01-01')]),
    quote([source(22000,'offer','valeur-demandee')])]);
  assert.deepEqual([result[0].low,result[0].value,result[0].high,result[0].rows.length],[9000,10000,11000,5]);
  assert.match(result[0].reliability,/Bonne/);
  assert.equal(result[1],null);
  assert.match(result[2].reliability,/prix demandés/);
  await assert.rejects(p.evaluate(record=>resale.normalize(record),quote([
    source(100,'sold','a?utm_source=x'),source(101,'sold','a?utm_source=y')
  ])),/déjà renseigné/);
});

test('Le bilan ignore les souhaits et les accessoires inclus et compare un lot complet une seule fois',async t=>{
  const items = [
    sample({id:'lot-1',groupId:'g',quantity:2,purchasePrice:100,resale:quote([source(8000,'sold','p1')])}),
    sample({id:'lot-2',groupId:'g',purchasePrice:200,resale:quote([source(5000,'sold','p2')])}),
    sample({id:'accessoire',groupId:'g',purchasePrice:30,resale:quote([source(3000,'sold','p3')],{included:true})}),
    sample({id:'inconnu',purchasePrice:90}),
    sample({id:'offert',purchasePrice:0,resale:quote([],{manual:{low:0,value:0,high:0,date:today,note:'Pièce hors service'}})}),
    sample({id:'souhait',status:'wish',purchasePrice:500,resale:quote([source(9000,'offer','s')])})
  ];
  const groups = [{id:'g',name:'Lot',purchasePrice:300}];
  const p = await setup(browser,t,{data:{items,groups}});
  await p.evaluate(data=>{window.resaleTest=data;},{items,groups});
  const total = await readTotals(p);
  assert.deepEqual(total,{
    eligible:4,estimated:3,included:1,purchaseKnown:4,comparable:3,
    low:21000,value:21000,high:21000,purchase:39000,difference:-9000,depreciation:30
  });
  const partial = await p.evaluate(() => {
    const data = resaleTest;
    delete data.items.find(row=>row.id==='lot-2').resale;
    return resale.totals(data.items,data.groups);
  });
  assert.equal(partial.value,16000);
  assert.equal(partial.purchase,39000);
  assert.equal(partial.comparable,1);
  assert.equal(partial.depreciation,null);
  assert.equal(await p.evaluate(()=>resale.totals([{status:'owned'}],[]).value),null);
});

test('Import mobile d’une estimation, lien invalide refusé et sauvegarde restaurée',async t=>{
  const initial = {items:[sample()]};
  const p = await setup(browser,t,{data:initial,touch:true,viewport:{width:390,height:844}});
  await p.click('#settingsBtn');
  async function importItems(data, accept) {
    const result = p.waitForEvent('dialog');
    const chooser = p.waitForEvent('filechooser');
    await p.click('#importBtn');
    await (await chooser).setFiles({name:'test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
    const dialog = await result;
    assert.equal(dialog.type(),accept?'confirm':'alert');
    await dialog.accept();
  }
  await importItems({items:[sample({resale:quote([{...source(7000,'sold','ab'),url:'javascript:void(0)'}])})]},false);
  assert.deepEqual(await state(p),initial);
  await importItems({items:[sample({resale:quote([source(7000,'sold','ab')])})]},true);
  await p.waitForFunction(()=>JSON.parse(localStorage['setupTracker.v1']).items[0].resale);
  p.once('dialog',d=>d.accept());
  await p.click('#undoBackupBtn');
  await p.waitForFunction(()=>!JSON.parse(localStorage['setupTracker.v1']).items[0].resale);
});

test('Le formulaire et le bilan de revente restent lisibles sur PC, iPhone et iPad',async t=>{
  for (const [width,height,touch,theme] of [[1366,768,false,'dark'],[390,844,true,'light'],[768,1024,true,'dark'],[1024,768,true,'light']]) {
    const p = await setup(browser,t,{touch,viewport:{width,height},data:{items:[sample()]}});
    await p.evaluate(value=>localStorage.setItem('setupTracker.theme',value),theme);
    await p.reload();
    assert.equal(await p.getAttribute('html','data-theme'),theme);
    await p.click('#bilanToggle');
    const dashboard = await p.locator('.resale-dashboard').boundingBox();
    assert.ok(dashboard.width > 0 && dashboard.x >= 0 && dashboard.x + dashboard.width <= width + 1);
    await p.click('.card[data-id]');
    await p.click('#resaleEditor > summary');
    await p.click('#resaleAdd');
    const box = await p.locator('.resale-comparable').boundingBox();
    assert.ok(box.width > 0 && box.x >= 0 && box.x + box.width <= width + 1);
    await p.close();
  }
});
