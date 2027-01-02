'use strict';

// Les montants sont unitaires, en centimes d’euro, et les dates en jours civils.
const resale = (() => {
  const conditions = {
    sealed:'Neuf sous scellé', excellent:'Comme neuf', good:'Bon état',
    fair:'État correct', repair:'Pour pièces ou à réparer'
  };
  const maxObservations = 12;
  const maxAmount = 1000000000;
  const day = 86400000;
  function localDay(timestamp = Date.now()) {
    const value = new Date(timestamp);
    return Date.UTC(value.getFullYear(),value.getMonth(),value.getDate());
  }
  const cleanText = (value, limit) => typeof value === 'string' && value.trim().length <= limit;
  const amount = value => Number.isSafeInteger(value) && value >= 0 && value <= maxAmount;
  const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  const source = value => cleanText(value,700) && validLink(value);
  function checked(ok, label) {
    if (!ok) throw new Error(label);
  }

  function normalize(record) {
    checked(record && typeof record === 'object' && !Array.isArray(record), 'Estimation invalide.');
    const {model = '', condition = '', included = false, observations = [], manual} = record;
    checked(cleanText(model,180) && (condition === '' || Object.hasOwn(conditions,condition)) &&
      typeof included === 'boolean', 'Vérifie le modèle et l’état.');
    checked(Array.isArray(observations) && observations.length <= maxObservations, 'Liste de comparables invalide.');
    const links = new Set();
    const seen = observations.map(row => {
      checked(row && amount(row.price) && row.price > 0 && date(row.date) &&
        (row.kind === 'sold' || row.kind === 'offer') && source(row.url), 'Vérifie le prix, la date et le lien de chaque comparable.');
      const link = new URL(row.url);
      link.hash = '';
      for (const key of [...link.searchParams.keys()]) {
        if (/^(utm_|mkcid$|mkevt$|campid$|toolid$|_trkparms$|_trksid$)/i.test(key)) link.searchParams.delete(key);
      }
      link.searchParams.sort();
      checked(!links.has(link.href), 'Ce lien de comparable est déjà renseigné.');
      links.add(link.href);
      return {price:row.price,date:row.date,kind:row.kind,url:row.url.trim()};
    });
    let correction;
    if (manual != null) {
      checked(amount(manual.low) && amount(manual.value) && amount(manual.high) &&
        manual.low <= manual.value && manual.value <= manual.high && date(manual.date) &&
        cleanText(manual.note,200) && manual.note.trim(), 'Indique une fourchette, une date et le motif de la correction.');
      correction = {low:manual.low,value:manual.value,high:manual.high,date:manual.date,note:manual.note.trim()};
    }
    checked(!(seen.length || correction) || (model.trim() && condition), 'Renseigne le modèle exact et l’état.');
    return {model:model.trim(),condition,included,observations:seen,...(correction ? {manual:correction} : {})};
  }

  function estimate(record, now = Date.now()) {
    if (!record?.model || !record.condition) return null;
    const today = localDay(now);
    const valid = value => Date.parse(value) <= today && today - Date.parse(value) <= 180 * day;
    const recent = (record.observations || []).filter(row => valid(row.date));
    const sold = recent.filter(row => row.kind === 'sold');
    if (record.manual && valid(record.manual.date)) {
      return {...record.manual, reliability:'Manuelle · non vérifiée', rows:recent};
    }
    const rows = sold.length ? sold : recent;
    if (!rows.length) return null;
    const amounts = rows.map(row => row.price).sort((a,b) => a-b);
    const middle = Math.floor(amounts.length/2);
    const value = amounts.length % 2 ? amounts[middle] : Math.round((amounts[middle-1]+amounts[middle])/2);
    const date = rows.map(row=>row.date).sort().at(-1);
    const closePrices = amounts.at(-1) <= amounts[0] * 1.5;
    const reliability = sold.length >= 5 && closePrices && today - Date.parse(date) <= 60*day
      ? 'Bonne · ventes cohérentes'
      : sold.length >= 3 && closePrices ? 'Moyenne · ventes comparables'
      : sold.length ? 'Faible · peu de ventes ou prix dispersés' : 'Faible · prix demandés';
    return {low:amounts[0],value,high:amounts.at(-1),date,reliability,rows};
  }

  function totals(items, groups, now = Date.now()) {
    const owned = items.filter(item => item.status === 'owned');
    const members = new Map(groups.map(group => [group.id,[]]));
    for (const item of items) members.get(item.groupId)?.push(item);
    const total = {eligible:0, estimated:0, included:0, purchaseKnown:0, comparable:0,
      low:null, value:null, high:null, purchase:null, difference:null, depreciation:null};
    const covered = {purchase:0, resale:0};
    const cost = value => value == null || !Number.isFinite(Number(value)) || Number(value) < 0
      ? null : Math.round(Number(value)*100);
    const multiply = (value,units) => value != null && Number.isSafeInteger(value*units) ? value*units : null;
    const sum = (field,value) => { if (value != null) total[field] = (total[field] ?? 0) + value; };
    function countGroup(rows, purchase) {
      const valued = [];
      const standalone = rows.filter(item => !item.resale?.included);
      for (const item of rows) {
        if (item.resale?.included && standalone.length) { total.included++; continue; }
        total.eligible++;
        const quote = estimate(item.resale,now);
        const units = Number(item.quantity || 1);
        const high = multiply(quote?.high,units);
        if (!quote || high == null) continue;
        const value = multiply(quote.value,units);
        total.estimated++;
        valued.push(value);
        sum('low',multiply(quote.low,units));
        sum('value',value);
        sum('high',high);
      }
      const eligible = standalone.length || rows.length;
      if (purchase != null) {
        sum('purchase',purchase);
        total.purchaseKnown += eligible;
        if (valued.length === eligible && eligible > 0) {
          total.comparable += eligible;
          covered.purchase += purchase;
          covered.resale += valued.reduce((result,value)=>result+value,0);
        }
      }
    }
    const grouped = new Set();
    for (const group of groups) {
      const list = members.get(group.id);
      if (!list.length) continue;
      const rows = list.filter(item=>item.status==='owned');
      if (!rows.length) continue;
      // Un groupe peut mélanger des souhaits et des achats, ou des accessoires inclus.
      const bundledCost = rows.length === list.length ? cost(group.purchasePrice) : null;
      const includesAccessories = rows.some(item=>item.resale?.included) && rows.some(item=>!item.resale?.included);
      if (bundledCost != null) {
        countGroup(rows,bundledCost);
        rows.forEach(item=>grouped.add(item.id));
      } else if (includesAccessories) {
        for (const accessory of rows.filter(item=>item.resale?.included)) {
          total.included++;
          grouped.add(accessory.id);
        }
      }
    }
    for (const item of owned) if (!grouped.has(item.id)) {
      countGroup([item],multiply(cost(item.purchasePrice),Number(item.quantity || 1)));
    }
    if (total.comparable) {
      total.difference = covered.resale - covered.purchase;
      if (covered.purchase > 0) total.depreciation = (covered.purchase - covered.resale)*100/covered.purchase;
    }
    return total;
  }

  function editor(box, euro) {
    const byId = id => box.querySelector('#'+id);
    const fields = ['resaleModel','resaleCondition','resaleIncluded','resaleLow','resaleValue','resaleHigh','resaleDate','resaleNote'];
    const rows = byId('resaleRows');
    const status = byId('resaleEstimate');
    const sources = byId('resaleSources');
    const add = byId('resaleAdd');
    let original = null;
    const today = () => new Date(localDay()).toISOString().slice(0,10);
    for (const [value,label] of Object.entries(conditions)) byId('resaleCondition').add(new Option(label,value));
    function createRow(values = {}) {
      const row = byId('resaleRowTemplate').content.firstElementChild.cloneNode(true);
      for (const field of row.querySelectorAll('[data-resale]')) {
        if (values[field.dataset.resale] != null) field.value = values[field.dataset.resale];
      }
      rows.append(row);
      add.disabled = rows.childElementCount >= maxObservations;
      return row;
    }
    function raw() {
      const values = fields.map(id => {
        const field = byId(id);
        return field.type === 'checkbox' ? field.checked : field.value;
      });
      return {values, observations:Array.from(rows.children,row =>
        Object.fromEntries(Array.from(row.querySelectorAll('[data-resale]'),field=>[field.dataset.resale,field.value])))};
    }
    function apply(data) {
      fields.forEach((id,index) => {
        const field = byId(id);
        if (field.type === 'checkbox') field.checked = Boolean(data.values[index]);
        else field.value = data.values[index] ?? '';
      });
      byId('resaleManual').open = data.values.slice(3,6).some(value => value != null && value !== '');
      rows.replaceChildren();
      add.disabled = false;
      data.observations.forEach(createRow);
      refresh();
    }
    const cents = input => input !== '' && /^\d+(?:[.,]\d{1,2})?$/.test(input)
      ? Math.round(Number(input.replace(',','.'))*100) : NaN;
    function parse() {
      const {values:[model,condition,included,low,value,high,when,note], observations} = raw();
      checked(!Array.from(box.querySelectorAll('input[type="number"]')).some(input=>input.validity.badInput),
        'Vérifie les montants de revente.');
      const comparables = observations.filter(row=>row.price || row.url).map(row=>({...row,price:cents(row.price)}));
      const manual = low || value || high || note ? {low:cents(low),value:cents(value),high:cents(high),date:when,note} : undefined;
      checked(!comparables.some(row=>row.date > today()) && (!manual || manual.date <= today()), 'Les relevés ne peuvent pas être datés dans le futur.');
      const record = normalize({model,condition,included,observations:comparables,manual});
      return record.model || record.condition || record.included || record.observations.length || record.manual ? record : null;
    }
    function refresh() {
      sources.replaceChildren();
      const model = byId('resaleModel').value.trim();
      const soldLink = byId('resaleSoldLink');
      soldLink.hidden = !model;
      if (model) soldLink.href = 'https://www.ebay.fr/sch/i.html?LH_Sold=1&LH_Complete=1&_nkw='+encodeURIComponent(model);
      try {
        const quote = estimate(parse());
        status.textContent = quote
          ? euro(quote.value/100)+' · '+euro(quote.low/100)+' à '+euro(quote.high/100)+' · '+quote.date+' · '+quote.reliability
          : 'Estimation inconnue · aucun comparable récent ni correction en cours de validité.';
        for (const row of quote?.rows || []) {
          const li = document.createElement('li');
          const a = document.createElement('a');
          a.href = row.url;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          a.textContent = new URL(row.url).hostname+' · '+euro(row.price/100)+' · '+row.date+' · '+(row.kind==='sold'?'vente':'annonce');
          li.append(a);
          sources.append(li);
        }
        if (quote?.note) {
          const li = document.createElement('li');
          li.textContent = quote.note;
          sources.append(li);
        }
      } catch (error) {
        status.textContent = error.message;
      }
    }
    add.addEventListener('click',() => {
      if (add.disabled) return;
      createRow({date:today()}).querySelector('input').focus();
      box.dispatchEvent(new Event('input',{bubbles:true}));
    });
    rows.addEventListener('click',event => {
      const button = event.target.closest('[data-remove-comparable]');
      if (!button) return;
      button.closest('.resale-comparable').remove();
      add.disabled = false;
      add.focus();
      box.dispatchEvent(new Event('input',{bubbles:true}));
    });
    box.addEventListener('input',refresh);
    box.addEventListener('change',refresh);
    return {
      raw, apply,
      open(record) {
        original = record || null;
        const manual = record?.manual;
        apply({
          values:[record?.model,record?.condition,record?.included,
            manual && manual.low/100,manual && manual.value/100,manual && manual.high/100,manual?.date || today(),manual?.note],
          observations:(record?.observations || []).map(row=>({...row,price:row.price/100}))
        });
        box.open = false;
      },
      read() {
        const record = parse();
        if (record && original && (record.model !== original.model || record.condition !== original.condition) &&
          (record.observations.some(row=>original.observations?.some(old=>row.url===old.url)) || (record.manual && original.manual)) &&
          !confirm('Le modèle ou l’état a changé. Confirme que les prix relevés correspondent toujours à ce produit.')) {
          throw new Error('Vérifie les comparables avant d’enregistrer.');
        }
        return record;
      }
    };
  }
  return {normalize,estimate,totals,editor};
})();
