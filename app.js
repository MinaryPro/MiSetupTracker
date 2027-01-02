(function(){
  'use strict';
  var CATEGORIES = [
    { id:"cpu",     label:"Processeur",     mono:"CPU", color:"#0a84ff" },
    { id:"gpu",     label:"Carte graphique",mono:"GPU", color:"#bf5af2" },
    { id:"mb",      label:"Carte mère",     mono:"CM",  color:"#ff9f0a" },
    { id:"ram",     label:"Mémoire vive",   mono:"RAM", color:"#30d158" },
    { id:"storage", label:"Stockage",       mono:"SSD", color:"#64d2ff" },
    { id:"psu",     label:"Alimentation",   mono:"ALIM",color:"#ff375f" },
    { id:"case",    label:"Boîtier",        mono:"BOX", color:"#98989d" },
    { id:"cooling", label:"Refroidissement",mono:"COOL",color:"#5ac8fa" },
    { id:"display", label:"Écran",          mono:"ECR", color:"#ffd60a" },
    { id:"periph",  label:"Périphériques",  mono:"PER", color:"#ac8e68" }
  ];

  const storage = createStorage(CATEGORIES);
  var state = storage.load();
  var editingId = null;
  let editingOwner = null;
  var currentFilter = "all";
  var currentSort = "cat";
  var currentView = "groups";
  var searchQuery = "";
  var expandedGroups = Object.create(null);
  var searchGroups = Object.create(null);
  var pcSectionExpanded = true;
  var collapsedCategories = Object.create(null);
  var PC_CATEGORY_IDS = ["cpu","gpu","mb","ram","storage","psu","case","cooling"];
  var APP_NAME = "MiSetupTracker";

  // Un seul index pour toute la grille. Une nouvelle sauvegarde ou un nouvel
  // état distant l’invalide, une recherche ou un changement de tri le réutilise.
  var catalog;
  function getCatalog(){
    if(catalog && catalog.source === state) return catalog;
    var categories = new Map(), groups = new Map(), members = new Map();
    var hidden = new Set(state.hiddenCategories);
    var order = new Map(state.categoryOrder.map(function(id, i){ return [id, i]; }));
    CATEGORIES.concat(state.customCategories).forEach(function(c){
      if(hidden.has(c.id)) return;
      var ov = state.categoryOverrides[c.id] || {};
      categories.set(c.id, {
        id:c.id, label:ov.label || c.label, mono:ov.mono || c.mono || '?',
        color: CATEGORIES.includes(c) ? c.color : '#81818a'
      });
    });
    var sorted = Array.from(categories.values()).sort(function(a,b){
      return (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity);
    });
    state.groups.forEach(function(g){
      groups.set(g.id, g);
      members.set(g.id, []);
    });
    state.items.forEach(function(it){
      if(members.has(it.groupId)) members.get(it.groupId).push(it);
    });
    var bundles = new Set();
    groups.forEach(function(g){
      var list = members.get(g.id);
      if(g.purchasePrice != null && list.length && list.every(isOwned)) bundles.add(g.id);
    });
    catalog = { source:state, categories:categories, sorted:sorted, groups:groups,
      members:members, bundles:bundles, search:new Map() };
    return catalog;
  }
  function allCategories(){ return getCatalog().sorted; }
  function catInfo(id){ return getCatalog().categories.get(id) || {id:id, label:id, mono:'?', color:'#81818a'}; }

  var wholeEuros = new Intl.NumberFormat('fr-FR', {style:'currency', currency:'EUR', maximumFractionDigits:0});
  var decimalEuros = new Intl.NumberFormat('fr-FR', {style:'currency', currency:'EUR'});
  function cents(n){ return Math.round((Number(n) || 0) * 100); }
  function euro(n){
    var amount = cents(n);
    return (amount % 100 ? decimalEuros : wholeEuros).format(amount / 100);
  }
  function itemQty(it){ return Number(it.quantity) || 1; }
  function itemTotal(it){ return cents(it.price) * itemQty(it) / 100; }
  function itemPurchaseTotal(it){ return it.purchasePrice == null ? null : cents(it.purchasePrice) * itemQty(it) / 100; }
  function isOwned(it){ return it.status === 'owned'; }
  function unitCount(list){ return list.reduce(function(sum,it){ return sum + itemQty(it); }, 0); }

  // Tous les calculs du bilan se font en centimes. Une remise sur un lot
  // entièrement acquis remplace les remises individuelles de ce lot.
  function individualSavings(it){
    if(!isOwned(it) || it.purchasePrice == null || getCatalog().bundles.has(it.groupId)) return 0;
    return cents(itemTotal(it)) - cents(itemPurchaseTotal(it));
  }
  function groupSavings(g, list){
    if(getCatalog().bundles.has(g.id)){
      return list.reduce(function(sum,it){ return sum + cents(itemTotal(it)); }, 0) - cents(g.purchasePrice);
    }
    return list.reduce(function(sum,it){ return sum + individualSavings(it); }, 0);
  }
  function setupStats(){
    var owned = 0, wish = 0, savings = 0, index = getCatalog();
    state.items.forEach(function(it){
      if(isOwned(it)) owned += cents(itemTotal(it)); else wish += cents(itemTotal(it));
      if(!index.groups.has(it.groupId)) savings += individualSavings(it);
    });
    state.groups.forEach(function(g){ savings += groupSavings(g, index.members.get(g.id)); });
    return { total:(owned + wish)/100, owned:owned/100, wish:wish/100,
      count:unitCount(state.items), savings:savings/100 };
  }

  function uid(){ return Math.random().toString(36).slice(2,10) + Date.now().toString(36); }

  function todayStr(){
    var d = new Date();
    return d.toLocaleDateString('fr-FR', { day:'2-digit', month:'short', year:'numeric' });
  }

  function render(){
    catalog = null;
    renderStats();
    renderContent();
  }

  function renderStats(){
    var stats = setupStats();
    document.getElementById('setupSub').textContent = stats.count + (stats.count > 1 ? ' éléments' : ' élément');
    document.getElementById('statTotal').textContent = euro(stats.total);
    document.getElementById('statOwned').textContent = euro(stats.owned);
    document.getElementById('statWish').textContent = euro(stats.wish);
    document.getElementById('statCount').textContent = stats.count;
    var savings = document.getElementById('statSavings');
    savings.textContent = euro(stats.savings);
    savings.style.color = stats.savings < 0 ? 'var(--red)' : '';
    renderResaleStats();
  }

  function renderResaleStats(){
    const estimate = resale.totals(state.items,state.groups);
    const money = (value,unknown) => value == null ? unknown : euro(value/100);
    document.getElementById('statResale').textContent = money(estimate.value,'Inconnue');
    document.getElementById('statResalePurchase').textContent = money(estimate.purchase,'Inconnu');
    document.getElementById('statResaleDifference').textContent = money(estimate.difference,'Inconnu');
    document.getElementById('statDepreciation').textContent = estimate.depreciation == null ? 'Inconnue' :
      new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(estimate.depreciation)+' %';
    document.getElementById('statResaleCoverage').textContent =
      estimate.estimated+' sur '+estimate.eligible+' fiches estimées' +
      (estimate.value == null ? '' : ' · Fourchette '+money(estimate.low)+' à '+money(estimate.high)) +
      ' · Achats renseignés pour '+estimate.purchaseKnown+' fiches · Comparaison achat/revente sur '+estimate.comparable+' fiches' +
      (estimate.included ? ' · '+estimate.included+' accessoire(s) compris dans un lot' : '') + '.';
  }

  function searchText(s){
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }
  function searchableItem(it){
    var index = getCatalog();
    if(!index.search.has(it.id)){
      var group = index.groups.get(it.groupId);
      var cat = catInfo(it.category);
      index.search.set(it.id, searchText([it.name, it.brand, it.note, group && group.name, cat.label, cat.mono].join(' ')));
    }
    return index.search.get(it.id);
  }
  function filteredSorted(){
    var words = searchQuery ? searchText(searchQuery).split(/\s+/) : [];
    var items = state.items.filter(function(it){
      if(currentFilter !== 'all' && it.status !== currentFilter) return false;
      return words.every(function(word){ return searchableItem(it).includes(word); });
    });
    switch(currentSort){
      case 'price-desc': return items.sort(function(a,b){ return itemTotal(b)-itemTotal(a); });
      case 'price-asc': return items.sort(function(a,b){ return itemTotal(a)-itemTotal(b); });
      case 'name': return items.sort(function(a,b){ return a.name.localeCompare(b.name, 'fr', {numeric:true}); });
      case 'recent': return items.sort(function(a,b){ return (b.updatedAt||0)-(a.updatedAt||0); });
      default: return items.sort(byManualOrder);
    }
  }
  function byManualOrder(a,b){ return (a.order || 0) - (b.order || 0); }
  function hasFilter(){ return currentFilter !== 'all' || !!searchQuery; }
  function canReorder(){ return currentSort === 'cat' && !hasFilter(); }

  var content = document.getElementById('content');
  function renderContent(){
    var items = filteredSorted();
    content.classList.toggle('manual-order', canReorder());
    var showGroups = currentView === 'groups' && state.groups.some(showEmptyGroup);
    if(!items.length && !showGroups){
      if(!hasFilter()){
        content.innerHTML = '<div class="empty-global welcome">' +
          '<svg class="setup-sketch" viewBox="0 0 360 228" aria-hidden="true"><use href="#setupIllustration"/></svg>' +
          '<h3>Compose ton setup</h3>' +
          '<p>Ajoute ton matériel et tes envies pour suivre leur valeur au fil du temps.</p>' +
          '<button type="button" class="btn btn-primary" data-add-item>Ajouter un composant</button></div>';
      } else {
        content.innerHTML = '<div class="empty-global">' + emptyIconSvg() +
          '<h3>Aucun résultat</h3><p>Essaie une autre recherche ou un autre filtre.</p>' +
          '<button type="button" class="ghost-btn" data-reset-filters>Tout afficher</button></div>';
      }
    } else if(currentView === 'groups'){
      content.innerHTML = groupsViewHtml(items);
    } else if(canReorder()){
      content.innerHTML = categoryGridsHtml(items);
    } else {
      content.innerHTML = '<div class="grid">' + items.map(function(it){ return cardHtml(it, 'flat'); }).join('') + '</div>';
    }
  }

  function plusSvg(){
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>';
  }
  function editIconSvg(){
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
  }
  function chevronSvg(){
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg>';
  }
  function dragHandleSvg(){
    return '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
  }

  function showEmptyGroup(g){
    return currentFilter === 'all' && (!searchQuery ||
      (!getCatalog().members.get(g.id).length && searchText(g.name).includes(searchText(searchQuery))));
  }
  function groupIsOpen(id){ return searchQuery ? searchGroups[id] !== false : !!expandedGroups[id]; }
  function groupContentHtml(id, list){
    return list.map(function(it){ return cardHtml(it, 'group:' + id); }).join('') +
      '<button class="empty-slot" type="button" data-add-group="' + escapeHtml(id) + '">' +
      plusSvg() + '<span>Ajouter au groupe</span></button>';
  }
  function groupsViewHtml(items){
    var byGroup = new Map(), index = getCatalog(), ungrouped = [];
    state.groups.forEach(function(g){ byGroup.set(g.id, []); });
    items.forEach(function(it){ (byGroup.get(it.groupId) || ungrouped).push(it); });

    var rows = state.groups.map(function(g){
      var list = byGroup.get(g.id);
      var total = list.reduce(function(sum,it){ return sum + cents(itemTotal(it)); }, 0) / 100;
      var recent = list.reduce(function(ts,it){ return Math.max(ts,it.updatedAt || 0); }, g.updatedAt || g.createdAt || 0);
      return {group:g, list:list, total:total, recent:recent};
    }).filter(function(row){ return row.list.length || showEmptyGroup(row.group); });
    switch(currentSort){
      case 'price-asc': rows.sort(function(a,b){ return a.total - b.total; }); break;
      case 'price-desc': rows.sort(function(a,b){ return b.total - a.total; }); break;
      case 'name': rows.sort(function(a,b){ return a.group.name.localeCompare(b.group.name,'fr'); }); break;
      case 'recent': rows.sort(function(a,b){ return b.recent - a.recent; }); break;
    }
    var html = '<div class="grid">';
    rows.forEach(function(row){
      var g = row.group, open = groupIsOpen(g.id);
      html += groupCardHtml(g, row.list, open, row.total);
      if(open) html += groupContentHtml(g.id, row.list);
    });
    html += ungrouped.map(function(it){ return cardHtml(it, 'ungrouped'); }).join('');
    return html + '</div>';
  }

  function savingsHtml(amount){
    if(!amount || state.showSavings === false) return '';
    return '<div class="card-savings ' + (amount>0?'pos':'neg') + '">' +
      (amount > 0 ? 'Économie ' + euro(amount/100) : 'Payé ' + euro(-amount/100) + ' de plus') + '</div>';
  }
  function cardTop(record, cat, status){
    var imgSrc = record.imageData || record.imageUrl;
    var dot = status ? '<div aria-hidden="true" class="status-dot ' + status + '"></div>' : '';
    if(imgSrc && validImage(imgSrc)){
      return '<div class="card-thumb-banner" data-fallback="' + escapeHtml(cat.mono) + '">' +
        '<img src="' + escapeHtml(imgSrc) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" alt="" ' +
        'style="width:100%;height:100%;object-fit:cover;display:block">' + dot + '</div>';
    }
    return '<div class="card-top"><div class="monogram" style="background:' + hexA(cat.color,0.16) +
      ';color:' + cat.color + ';">' + escapeHtml(cat.mono) + '</div>' + dot + '</div>';
  }

  // Les liens distants peuvent expirer ou ne pas être disponibles hors ligne.
  content.addEventListener('error', function(event){
    if(!event.target.matches('.card-thumb-banner img')) return;
    const banner = event.target.parentElement;
    const mono = document.createElement('span');
    mono.className = 'monogram';
    mono.textContent = banner.dataset.fallback;
    banner.className = 'card-top';
    event.target.replaceWith(mono);
  }, true);

  function groupCardHtml(g, list, isOpen, subtotal){
    var all = getCatalog().members.get(g.id);
    var complete = list.length === all.length;
    var savings = complete ? savingsHtml(groupSavings(g, list)) : '';
    var count = unitCount(list);
    var desc = count + (complete ? '' : ' sur ' + unitCount(all)) + (unitCount(all)>1?' composants':' composant');
    return '<div class="card group-card' + (isOpen?' expanded':'') + '" data-group-toggle="' + escapeHtml(g.id) + '">' +
      '<button type="button" class="card-action" aria-expanded="' + isOpen + '" aria-label="' +
        escapeHtml('Groupe ' + g.name + ', ' + desc + ', ' + euro(subtotal)) + '"></button>' +
      '<button type="button" class="group-card-edit" data-group-edit="' + escapeHtml(g.id) +
        '" aria-label="Modifier le groupe ' + escapeHtml(g.name) + '">' + editIconSvg() + '</button>' +
      cardTop(g, {mono:'GRP', color:'#7771f4'}) +
      '<div class="card-cat">Groupe</div>' +
      '<div class="card-name">' + escapeHtml(g.name) + '</div>' +
      '<div class="card-brand">' + desc + '<span class="group-card-chevron">' + chevronSvg() + '</span></div>' +
      (savings ? '<div class="card-extra">' + savings + '</div>' : '') +
      '<div class="card-bottom"><div class="card-price">' + euro(subtotal) + '</div></div>' +
    '</div>';
  }

  function emptyIconSvg(){
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 10h16"/><path d="M10 4v16"/></svg>';
  }
  function categoryItemsHtml(cat, list){
    return '<div class="grid">' + list.map(function(it){ return cardHtml(it, 'cat:' + cat.id); }).join('') +
      '<button type="button" class="empty-slot" data-add-cat="' + escapeHtml(cat.id) +
      '" aria-label="Ajouter dans ' + escapeHtml(cat.label) + '">' +
      plusSvg() + '<span>Ajouter</span></button></div>';
  }
  function categoryBlockHtml(cat, list){
    var isOpen = !collapsedCategories[cat.id];
    return '<button class="pc-section-header cat-section-header' + (isOpen?' open':'') +
      '" aria-expanded="' + isOpen + '" data-cat-toggle="' + escapeHtml(cat.id) + '">' +
      '<span>' + escapeHtml(cat.label) + '<span class="pc-count">' + unitCount(list) + '</span></span>' +
      '<svg class="pc-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>' +
    '</button>' + (isOpen ? categoryItemsHtml(cat,list) : '');
  }

  function categoryGridsHtml(items){
    var byCat = Object.create(null);
    items.forEach(function(it){
      if(!byCat[it.category]) byCat[it.category] = [];
      byCat[it.category].push(it);
    });
    var all = allCategories();
    var pcCats = all.filter(function(c){ return PC_CATEGORY_IDS.indexOf(c.id) !== -1; });
    var otherCats = all.filter(function(c){ return PC_CATEGORY_IDS.indexOf(c.id) === -1; });
    var pcCount = pcCats.reduce(function(sum,c){ return sum + unitCount(byCat[c.id]||[]); }, 0);

    var html = '';
    if(pcCats.length){
    html += '<button class="pc-section-header' + (pcSectionExpanded?' open':'') + '" id="pcSectionToggle" aria-expanded="' + pcSectionExpanded + '">' +
      '<span>' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="13" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>' +
        'PC<span class="pc-count">' + pcCount + '</span>' +
      '</span>' +
      '<svg class="pc-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>' +
    '</button>';
    html += '<div class="pc-section-body" id="pcSectionBody" style="display:' + (pcSectionExpanded?'block':'none') + ';">';
    pcCats.forEach(function(cat){
      html += categoryBlockHtml(cat, byCat[cat.id] || []);
    });
    html += '</div>';

    }
    otherCats.forEach(function(cat){
      html += categoryBlockHtml(cat, byCat[cat.id] || []);
    });
    html += '<button type="button" class="add-custom-card" id="addCustomCatBtn">' +
      plusSvg() + 'Nouvelle catégorie</button>';
    return html;
  }

  function handleHtml(css, label){
    return '<button type="button" class="' + css + '" aria-label="Déplacer ' + escapeHtml(label) +
      ' avec les flèches" title="Glisser ou utiliser les flèches">' + dragHandleSvg() + '</button>';
  }

  function cardHtml(it, scope){
    var cat = catInfo(it.category);
    var group = getCatalog().groups.get(it.groupId);
    var groupTag = group ? '<div class="card-group-tag">' + escapeHtml(group.name) + '</div>' : '';
    var q = itemQty(it), total = itemTotal(it);
    var qtyTag = q > 1 ? '<div class="card-qty-tag">×' + q + '</div>' : '';
    var tagsHtml = (groupTag || qtyTag) ? ('<div class="card-tags">' + groupTag + qtyTag + '</div>') : '';
    var delta = '';
    if(state.showSavings !== false && it.history && it.history.length){
      var prev = it.history[it.history.length-1].price;
      var diff = (cents(it.price) - cents(prev)) * q / 100;
      if(diff) delta = '<div class="card-delta ' + (diff>0?'up':'down') + '">' + (diff>0?'+':'') + euro(diff) + '</div>';
    }
    var savings = savingsHtml(individualSavings(it));
    var unitPriceLine = q > 1 ? '<div class="card-unit-price">' + euro(it.price) + ' / unité</div>' : '';
    var extraHtml = (unitPriceLine || savings) ? ('<div class="card-extra">' + unitPriceLine + savings + '</div>') : '';
    var label = it.name + ', ' + (isOwned(it) ? 'possédé' : 'souhaité') + ', quantité ' + q + ', ' + euro(total);
    return '<div class="card" data-id="' + escapeHtml(it.id) + '" data-scope="' + escapeHtml(scope) + '">' +
      '<button type="button" class="card-action" aria-label="Modifier ' + escapeHtml(label) + '"></button>' +
      (canReorder() ? handleHtml('drag-handle', it.name) : '') +
      cardTop(it, cat, isOwned(it) ? 'owned' : 'wish') +
      '<div class="card-cat">' + escapeHtml(cat.label) + (it.brand ? ' · ' + escapeHtml(it.brand) : '') + '</div>' +
      '<div class="card-name">' + escapeHtml(it.name || 'Sans nom') + '</div>' +
      tagsHtml + extraHtml +
      '<div class="card-bottom"><div class="card-price">' + euro(total) + '</div>' + delta + '</div>' +
    '</div>';
  }

  function hexA(hex, alpha){
    var r = parseInt(hex.slice(1,3),16), g = parseInt(hex.slice(3,5),16), b = parseInt(hex.slice(5,7),16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  function escapeHtml(s){
    return String(s).replace(/[&<>"']/g, function(c){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
    });
  }

  // Les fiches qui gardent leur place ne doivent pas recréer les autres cartes,
  // ni recharger leurs images. On préserve aussi le bouton qui détenait le focus.
  function patchCard(node, html){
    var template = document.createElement('template');
    template.innerHTML = html;
    var fresh = template.content.firstElementChild;
    ['.card-action', '.group-card-edit'].forEach(function(selector){
      var previous = node.querySelector(selector);
      var next = fresh.querySelector(selector);
      if(previous && next){
        previous.setAttribute('aria-label', next.getAttribute('aria-label'));
        next.replaceWith(previous);
      }
    });
    node.replaceChildren(...fresh.childNodes);
  }
  function renderEdit(item, groupId, updateMembers){
    if(!canReorder()){ render(); return; }
    catalog = null;
    renderStats();
    var index = getCatalog(), members = index.members.get(groupId);
    var changed = new Map();
    if(item) changed.set(item.id, item);
    if(updateMembers && members) members.forEach(function(it){ changed.set(it.id, it); });
    content.querySelectorAll('.card[data-id]').forEach(function(node){
      var current = changed.get(node.dataset.id);
      if(current) patchCard(node, cardHtml(current, node.dataset.scope));
    });
    if(members && currentView === 'groups'){
      var group = index.groups.get(groupId);
      var total = members.reduce(function(sum,it){ return sum + cents(itemTotal(it)); }, 0)/100;
      content.querySelectorAll('[data-group-toggle]').forEach(function(node){
        if(node.dataset.groupToggle === groupId) patchCard(node, groupCardHtml(group, members, groupIsOpen(groupId), total));
      });
    }
    if(item && currentView === 'category'){
      var units = 0, pcUnits = 0;
      state.items.forEach(function(it){
        if(it.category === item.category) units += itemQty(it);
        if(PC_CATEGORY_IDS.includes(it.category)) pcUnits += itemQty(it);
      });
      content.querySelectorAll('[data-cat-toggle]').forEach(function(node){
        if(node.dataset.catToggle === item.category) node.querySelector('.pc-count').textContent = units;
      });
      var pcCount = content.querySelector('#pcSectionToggle .pc-count');
      if(pcCount) pcCount.textContent = pcUnits;
    }
  }

  function toggleGroup(node){
    var id = node.dataset.groupToggle;
    var open = !groupIsOpen(id);
    (searchQuery ? searchGroups : expandedGroups)[id] = open;
    node.classList.toggle('expanded', open);
    node.querySelector('.card-action').setAttribute('aria-expanded', String(open));
    if(open){
      var list = filteredSorted().filter(function(it){ return it.groupId === id; });
      node.insertAdjacentHTML('afterend', groupContentHtml(id, list));
    } else {
      content.querySelectorAll('[data-scope], [data-add-group]').forEach(function(el){
        if(el.dataset.scope === 'group:' + id || el.dataset.addGroup === id) el.remove();
      });
    }
  }

  function toggleCategory(node){
    var id = node.dataset.catToggle;
    var open = !!collapsedCategories[id];
    collapsedCategories[id] = !open;
    node.classList.toggle('open', open);
    node.setAttribute('aria-expanded', String(open));
    if(open){
      var list = state.items.filter(function(it){ return it.category === id; }).sort(byManualOrder);
      node.insertAdjacentHTML('afterend', categoryItemsHtml(catInfo(id), list));
    } else {
      node.nextElementSibling.remove();
    }
  }

  content.addEventListener('click', function(e){
    if(e.target.closest('.drag-handle')) return;
    var action = e.target.closest('button');
    if(action){
      var data = action.dataset;
      if(data.groupEdit) return openGroupModal(data.groupEdit);
      if(data.addCat) return openModal(null, data.addCat);
      if(data.addGroup) return openModal(null, null, data.addGroup);
      if(data.catToggle) return toggleCategory(action);
      if(action.matches('[data-add-item]')) return openModal(null);
      if(action.matches('[data-reset-filters]')){
        resetFilters();
        renderContent();
        return;
      }
      if(action.id === 'addCustomCatBtn') return addCustomCategory(true);
      if(action.id === 'pcSectionToggle'){
        pcSectionExpanded = !pcSectionExpanded;
        action.classList.toggle('open', pcSectionExpanded);
        action.setAttribute('aria-expanded', String(pcSectionExpanded));
        document.getElementById('pcSectionBody').style.display = pcSectionExpanded ? 'block' : 'none';
        return;
      }
    }
    var card = e.target.closest('.card');
    if(!card) return;
    if(card.dataset.groupToggle) toggleGroup(card);
    else if(card.dataset.id) openModal(card.dataset.id);
  });

  // ---------- Catégories ----------
  function monogram(label){ return Array.from(label).slice(0,3).join('').toUpperCase(); }
  function addCustomCategory(openItem){
    var label = (prompt('Nom de la nouvelle catégorie') || '').trim();
    if(!label) return;
    var id = 'custom_' + uid();
    state.customCategories.push({id:id, label:label, mono:monogram(label)});
    if(!saveState()) return;
    render();
    if(openItem) openModal(null, id);
    else { renderSettingsCatList(); updateStorageUsage(); showToast('Catégorie ajoutée'); }
  }

  function trashIconSvg(){
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
  }

  function renameIconSvg(){
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  }

  function renderSettingsCatList(){
    var itemsByCat = Object.create(null);
    state.items.forEach(function(it){ itemsByCat[it.category] = (itemsByCat[it.category]||0) + itemQty(it); });
    var list = allCategories();
    document.getElementById('settingsCatList').innerHTML = list.map(function(cat){
      var count = itemsByCat[cat.id] || 0;
      var disabled = count > 0 || list.length === 1;
      return '<div class="settings-cat-row" data-cat-id="' + escapeHtml(cat.id) + '">' +
        '<div class="settings-cat-info">' +
          handleHtml('settings-drag-handle', cat.label) +
          '<span class="settings-cat-mono" style="background:' + hexA(cat.color,0.16) + ';color:' + cat.color + ';">' + escapeHtml(cat.mono) + '</span>' +
          '<span class="settings-cat-label">' + escapeHtml(cat.label) + '</span>' +
          '<span class="settings-cat-count">' + count + (count>1?' composants':' composant') + '</span>' +
        '</div>' +
        '<div class="settings-cat-actions">' +
          '<button class="settings-cat-rename" data-rename-cat="' + escapeHtml(cat.id) + '" aria-label="Renommer ' + escapeHtml(cat.label) + '" title="Renommer la catégorie">' +
            renameIconSvg() +
          '</button>' +
          '<button class="settings-cat-delete" aria-label="Supprimer ' + escapeHtml(cat.label) + '" data-del-cat="' + escapeHtml(cat.id) + '"' + (disabled?' disabled':'') +
            ' title="' + (list.length === 1 ? 'Conserve au moins une catégorie' : count ? 'Vide la catégorie avant de la supprimer' : 'Supprimer la catégorie') + '">' +
            trashIconSvg() +
          '</button>' +
        '</div>' +
      '</div>';
    }).join('');
    document.getElementById('settingsRestoreCategoryBtn').style.display = state.hiddenCategories.length ? '' : 'none';
  }

  document.getElementById('settingsCatList').addEventListener('click', function(e){
    var button = e.target.closest('button');
    if(!button || button.disabled) return;
    if(button.dataset.delCat) deleteCategory(button.dataset.delCat);
    if(button.dataset.renameCat) renameCategory(button.dataset.renameCat);
  });
  document.getElementById('settingsAddCategoryBtn').addEventListener('click', function(){ addCustomCategory(false); });
  document.getElementById('settingsRestoreCategoryBtn').addEventListener('click', function(){
    state.hiddenCategories = [];
    if(!saveState()) return;
    render();
    renderSettingsCatList();
    updateStorageUsage();
    showToast('Catégories par défaut restaurées');
  });

  function renameCategory(id){
    var cat = catInfo(id);
    var label = (prompt('Nouveau nom de la catégorie', cat.label) || '').trim();
    if(!label || label === cat.label) return;
    var custom = state.customCategories.find(function(c){ return c.id === id; });
    if(custom){
      custom.label = label;
      custom.mono = monogram(label);
    } else {
      state.categoryOverrides[id] = Object.assign({}, state.categoryOverrides[id], {label:label, mono:cat.mono});
    }
    if(!saveState()) return;
    render();
    renderSettingsCatList();
    updateStorageUsage();
    showToast('Catégorie renommée');
  }

  function deleteCategory(id){
    if(allCategories().length < 2 || state.items.some(function(it){ return it.category === id; })) return;
    if(!confirm('Supprimer la catégorie « ' + catInfo(id).label + ' » ?')) return;
    if(state.customCategories.some(function(c){ return c.id === id; })){
      state.customCategories = state.customCategories.filter(function(c){ return c.id !== id; });
      state.categoryOrder = state.categoryOrder.filter(function(c){ return c !== id; });
      delete state.categoryOverrides[id];
    } else if(!state.hiddenCategories.includes(id)){
      state.hiddenCategories.push(id);
    }
    if(!saveState()) return;
    render();
    renderSettingsCatList();
    updateStorageUsage();
    showToast('Catégorie supprimée');
  }

  // ---------- liquid-glass header : n'active le flou que lorsqu'il y a du contenu défilé dessous ----------
  var stickyHeaderEl = document.getElementById('stickyHeader');
  function updateStickyHeaderGlass(){
    var y = window.scrollY || document.documentElement.scrollTop || 0;
    stickyHeaderEl.classList.toggle('scrolled', y > 4);
  }
  window.addEventListener('scroll', updateStickyHeaderGlass, { passive: true });
  updateStickyHeaderGlass();

  // ---------- Validation et images des deux fiches ----------
  function invalidField(field, message){
    field.setCustomValidity(message);
    field.focus();
    field.reportValidity();
    field.setCustomValidity('');
  }
  function readNumber(id, fallback){
    var field = document.getElementById(id);
    var quantity = id === 'fQuantity';
    if(!field.validity.badInput && !field.value && !quantity) return fallback;
    var n = field.valueAsNumber;
    if(!field.validity.valid || !Number.isFinite(n) || n < 0 ||
        (quantity ? (!Number.isSafeInteger(n) || n < 1) : !Number.isSafeInteger(cents(n)))){
      return invalidField(field, quantity ? 'Saisis une quantité entière, au moins 1.' :
        'Saisis un prix positif ou nul avec deux décimales au maximum.');
    }
    return quantity ? n : cents(n)/100;
  }

  // Redimensionne + recompresse une image (data URL) pour limiter son poids en stockage local.
  function compressDataUrl(dataUrl, maxDim, quality){
    maxDim = maxDim || 480; quality = quality || 0.72;
    return new Promise(function(resolve){
      if(!validImage(dataUrl) || !/^data:/i.test(dataUrl)){ resolve(dataUrl); return; }
      var img = new Image();
      img.onload = function(){
        var w = img.naturalWidth, h = img.naturalHeight;
        if(!w || !h){ resolve(dataUrl); return; }
        var scale = Math.min(1, maxDim / Math.max(w, h));
        var cw = Math.max(1, Math.round(w * scale));
        var ch = Math.max(1, Math.round(h * scale));
        var canvas = document.createElement('canvas');
        canvas.width = cw; canvas.height = ch;
        try{
          var ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, cw, ch);
          var out = canvas.toDataURL('image/jpeg', quality);
          // Ne garder la version compressée que si elle est vraiment plus légère.
          resolve(out.length < dataUrl.length ? out : dataUrl);
        }catch(e){ resolve(dataUrl); }
      };
      img.onerror = function(){ resolve(dataUrl); };
      img.src = dataUrl;
    });
  }

  async function attemptDownloadImage(url, signal){
    var response = await fetch(url, {mode:'cors', signal:signal, referrerPolicy:'no-referrer', credentials:'omit'});
    if(!response.ok) throw new Error('Téléchargement impossible');
    var blob = await response.blob();
    if(!blob.type.startsWith('image/') || blob.size > 8*1024*1024) throw new Error('Image non prise en charge');
    var dataUrl = await new Promise(function(resolve,reject){
      var reader = new FileReader();
      reader.onload = function(){ resolve(reader.result); };
      reader.onerror = function(){ reject(reader.error); };
      reader.readAsDataURL(blob);
    });
    if(!validImage(dataUrl)) throw new Error('Image non valide');
    return compressDataUrl(dataUrl, 480, 0.72);
  }

  function imageField(inputId, previewId, fetchId, saveId, onPrepared){
    var field = document.getElementById(inputId);
    var preview = document.getElementById(previewId);
    var wrap = document.getElementById(previewId + 'Wrap');
    var button = document.getElementById(fetchId);
    var save = document.getElementById(saveId);
    var initialLabel = button.textContent;
    var pending = null, controller = null, original = '';

    function stop(){
      if(controller) controller.abort();
      controller = null;
      button.disabled = save.disabled = false;
      button.textContent = initialLabel;
    }
    function refresh(){
      var src = pending || field.value.trim();
      if(src && validImage(src)){
        preview.referrerPolicy = 'no-referrer';
        preview.src = src;
        wrap.style.display = 'block';
      } else {
        preview.removeAttribute('src');
        wrap.style.display = 'none';
      }
    }
    field.addEventListener('input', function(){ stop(); pending = null; });
    field.addEventListener('blur', refresh);
    button.addEventListener('click', async function(){
      var url = field.value.trim();
      if(!validLink(url)) return invalidField(field, 'Saisis une adresse d’image HTTP ou HTTPS.');
      stop();
      var request = new AbortController();
      controller = request;
      button.disabled = save.disabled = true;
      button.textContent = '…';
      var timer = setTimeout(function(){ request.abort(); }, 15000);
      try {
        var result = await attemptDownloadImage(url, request.signal);
        if(request !== controller) return;
        pending = result;
        refresh();
        onPrepared?.();
        showToast('Image prête à enregistrer');
      } catch {
        if(request === controller) showToast('Téléchargement impossible. Le lien sera conservé.');
      } finally {
        clearTimeout(timer);
        if(request === controller) stop();
      }
    });
    return {
      open:function(record){
        stop();
        field.value = original = (record && record.imageUrl) || '';
        pending = (record && record.imageData) || null;
        refresh();
      },
      close:function(){
        stop();
        pending = null;
        preview.removeAttribute('src');
        wrap.style.display = 'none';
      },
      draft:() => ({imageUrl:field.value,imageData:pending}),
      read:function(){
        var url = field.value.trim();
        if(url && url !== original && !validImage(url)) return invalidField(field, 'Adresse d’image invalide.');
        return {imageUrl:url, imageData:pending};
      }
    };
  }
  var groupImage = imageField('gImageUrl','gImagePreview','gFetchImageBtn','groupSaveBtn');
  var itemImage = imageField('fImageUrl','imagePreview','fetchImageBtn','saveBtn',scheduleDraft);

  // ---------- Groupes ----------
  var editingGroupId = null;
  function addGroup(){ openGroupModal(null); }
  function openGroupModal(id){
    var g = id ? getCatalog().groups.get(id) : null;
    if(id && !g) return;
    editingGroupId = id;
    document.getElementById('groupModalTitle').textContent = g ? 'Modifier le groupe' : 'Nouveau groupe';
    document.getElementById('gName').value = g ? g.name : '';
    document.getElementById('gPurchasePrice').value = g && g.purchasePrice != null ? g.purchasePrice : '';
    groupImage.open(g);
    document.getElementById('groupDeleteBtn').style.display = g ? 'flex' : 'none';
    document.getElementById('groupOverlay').classList.add('show');
  }
  function closeGroupModal(){
    groupImage.close();
    document.getElementById('groupOverlay').classList.remove('show');
    editingGroupId = null;
  }
  document.getElementById('closeGroupModal').addEventListener('click', closeGroupModal);
  document.getElementById('groupOverlay').addEventListener('click', function(e){
    if(e.target.id === 'groupOverlay') closeGroupModal();
  });
  document.getElementById('groupSaveBtn').addEventListener('click', function(){
    var nameField = document.getElementById('gName');
    var name = nameField.value.trim();
    if(!name) return invalidField(nameField, 'Indique le nom du groupe.');
    var purchasePrice = readNumber('gPurchasePrice', null);
    if(purchasePrice === undefined) return;
    var image = groupImage.read();
    if(!image) return;
    var isNew = !editingGroupId;
    var group = isNew ? {id:'grp_'+uid(), createdAt:Date.now()} : getCatalog().groups.get(editingGroupId);
    if(!group) return;
    Object.assign(group, image, {name:name, purchasePrice:purchasePrice, updatedAt:Date.now()});
    if(isNew) state.groups.push(group);
    if(!saveState()) return;
    closeGroupModal();
    if(isNew){
      expandedGroups[group.id] = true;
      if(hasFilter()) resetFilters();
      render();
    } else {
      renderEdit(null, group.id, true);
    }
    showToast(isNew ? 'Groupe créé' : 'Groupe mis à jour');
  });

  document.getElementById('groupDeleteBtn').addEventListener('click', function(){
    var g = getCatalog().groups.get(editingGroupId);
    if(!g || !confirm('Supprimer le groupe « ' + g.name + ' » ? Ses composants seront conservés.')) return;
    state.items.forEach(function(it){ if(it.groupId === g.id) it.groupId = null; });
    state.groups = state.groups.filter(function(x){ return x.id !== g.id; });
    if(!saveState()) return;
    delete expandedGroups[g.id];
    closeGroupModal();
    render();
    showToast('Groupe supprimé');
  });

  // ---------- Composants ----------
  var overlay = document.getElementById('overlay');
  var selectedCategory = null;
  var selectedStatus = 'wish';
  var catPicker = document.getElementById('catPicker');
  function buildCatPicker(){
    catPicker.innerHTML = allCategories().map(function(c){
      return '<button type="button" class="cat-chip" data-cat="' + escapeHtml(c.id) + '">' + escapeHtml(c.label) + '</button>';
    }).join('');
    refreshCatPicker();
  }
  catPicker.addEventListener('click', function(e){
    var button = e.target.closest('[data-cat]');
    if(!button) return;
    selectedCategory = button.dataset.cat;
    refreshCatPicker();
  });
  function refreshCatPicker(){
    catPicker.querySelectorAll('.cat-chip').forEach(function(el){
      var active = el.dataset.cat === selectedCategory;
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', String(active));
    });
  }

  // Le nouveau groupe reste un brouillon jusqu’à la validation du composant.
  var draftGroup = null, previousGroup = '';
  var groupSelect = document.getElementById('fGroup');
  function buildGroupSelect(selected){
    groupSelect.replaceChildren(new Option('Aucun groupe', ''));
    state.groups.forEach(function(g){ groupSelect.add(new Option(g.name, g.id)); });
    if(draftGroup) groupSelect.add(new Option(draftGroup.name, draftGroup.id));
    groupSelect.add(new Option('+ Nouveau groupe…', '__new__'));
    groupSelect.value = previousGroup = selected || '';
  }
  groupSelect.addEventListener('change', function(){
    if(groupSelect.value !== '__new__'){
      previousGroup = groupSelect.value;
      return;
    }
    var name = (prompt('Nom du groupe (ex. PC principal)') || '').trim();
    if(!name){ groupSelect.value = previousGroup; return; }
    draftGroup = {id:'grp_'+uid(), name:name, createdAt:Date.now()};
    buildGroupSelect(draftGroup.id);
  });

  // L’historique v1 date le remplacement d’un prix. Le graphe représente donc
  // la suite des relevés, sans supposer un intervalle de temps régulier.
  function priceTrend(item){
    const prices = item.history.slice(-11).map(h => cents(h.price)).concat(cents(item.price));
    const low = Math.min(...prices), high = Math.max(...prices);
    const delta = prices.at(-1) - prices[0];
    const variation = delta === 0 ? 'Stable' : (delta > 0 ? '+' : '') + euro(delta/100);
    const points = prices.map((value,i) => {
      const x = 6 + 308 * i / (prices.length - 1);
      const y = high === low ? 29 : 50 - 42 * (value - low) / (high - low);
      return [x.toFixed(1),y.toFixed(1)];
    });
    const color = delta === 0 ? 'accent' : (delta > 0 ? 'red' : 'green');
    return '<div class="price-trend" style="color:var(--' + color + ')">' +
      '<div style="display:flex;justify-content:space-between;gap:8px;font-size:13px">' +
      '<span style="color:var(--text-secondary)">Sur les ' + prices.length + ' derniers prix unitaires</span>' +
      '<strong>' + variation + '</strong></div>' +
      '<svg viewBox="0 0 320 60" width="100%" aria-hidden="true" style="display:block;max-height:68px">' +
      '<polygon points="6,58 ' + points.join(' ') + ' 314,58" fill="currentColor" opacity=".09"/>' +
      '<polyline points="' + points.join(' ') + '" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round"/>' +
      points.map(([x,y]) => '<circle cx="' + x + '" cy="' + y + '" r="3.3" fill="currentColor"/>').join('') +
      '</svg><div class="hint" style="margin-top:0">Minimum ' + euro(low/100) + ' · Maximum ' + euro(high/100) + '</div></div>';
  }


  const resaleEditor = resale.editor(document.getElementById('resaleEditor'),euro);
  const draftKey = owner => 'setupTracker.itemDraft:' + owner;
  const draftFields = ['fName','fBrand','fQuantity','fPrice','fPurchasePrice','fUrl','fNote'];
  let draftBaseline, draftSource, draftTimer, draftWarning = false;
  function captureDraft() {
    return {
      fields:Object.fromEntries(draftFields.map(id => [id,document.getElementById(id).value])),
      category:selectedCategory, status:selectedStatus, group:groupSelect.value,
      draftGroup, duplicate:Boolean(draftSource && !editingId), image:itemImage.draft(), resale:resaleEditor.raw()
    };
  }
  function draftChanged() {
    return JSON.stringify(captureDraft()) !== draftBaseline ||
      draftFields.some(id => document.getElementById(id).validity.badInput);
  }
  function storeDraft() {
    clearTimeout(draftTimer);
    if (!overlay.classList.contains('show') || !editingOwner) return;
    const key = draftKey(editingOwner);
    try {
      if (!draftChanged()) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify({
        owner:editingOwner, source:draftSource, original:state.items.find(i=>i.id===draftSource)?.updatedAt ?? null,
        form:captureDraft()
      }));
    } catch {
      if (!draftWarning) showToast('Le brouillon reste ouvert. Impossible de le conserver après rechargement.');
      draftWarning = true;
    }
  }
  function scheduleDraft() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(storeDraft,250);
  }
  overlay.addEventListener('input',scheduleDraft);
  overlay.addEventListener('change',scheduleDraft);
  overlay.addEventListener('click',event => {
    if (event.target.closest('#catPicker,#statusToggle,#duplicateBtn')) scheduleDraft();
  });
  document.addEventListener('visibilitychange',() => { if (document.hidden) storeDraft(); });
  addEventListener('pagehide',storeDraft);

  function restoreDraft() {
    try {
      const owner = storage.trash.owner();
      if (!owner) return;
      const draft = JSON.parse(sessionStorage.getItem(draftKey(owner)));
      if (!draft || draft.owner !== owner) return;
      const item = state.items.find(i=>i.id===draft.source);
      if (draft.source && (!item || (item.updatedAt ?? null) !== draft.original)) {
        // La version enregistrée peut avoir changé avant la reprise de l’onglet.
        if (!confirm('La fiche d’origine a changé. Récupérer ta saisie dans une nouvelle fiche ?')) return;
        draft.source = null;
      }
      openModal(draft.source);
      const data = draft.form;
      for (const id of draftFields) document.getElementById(id).value = data.fields[id] ?? '';
      if (allCategories().some(c=>c.id===data.category)) selectedCategory = data.category;
      selectedStatus = data.status === 'owned' ? 'owned' : 'wish';
      if (data.draftGroup) draftGroup = data.draftGroup;
      buildGroupSelect(draftGroup?.id === data.group || state.groups.some(g=>g.id===data.group) ? data.group : '');
      itemImage.open(data.image);
      if (data.resale) {
        const changed = JSON.stringify(data.resale) !== JSON.stringify(resaleEditor.raw());
        resaleEditor.apply(data.resale);
        if (changed) document.getElementById('resaleEditor').open = true;
      }
      refreshCatPicker();
      refreshStatusToggle();
      if (data.duplicate && draft.source) {
        editingId = null;
        document.getElementById('duplicateBtn').style.display = 'none';
        document.getElementById('deleteBtn').style.display = 'none';
        document.getElementById('historyField').style.display = 'none';
        document.getElementById('modalTitle').textContent = 'Dupliquer le composant';
      }
      showToast('Brouillon récupéré');
    } catch { /* Une copie illisible ne bloque pas l’inventaire. */ }
  }

  function openModal(id, presetCategory, presetGroup){
    var item = id ? state.items.find(function(it){ return it.id === id; }) : null;
    if(id && !item) return;
    if(!allCategories().length) return addCustomCategory(true);
    editingId = draftSource = id || null;
    draftWarning = false;
    editingOwner = storage.trash.owner();
    draftGroup = null;
    selectedCategory = item ? item.category : (presetCategory || allCategories()[0].id);
    buildCatPicker();
    buildGroupSelect(item ? item.groupId : presetGroup);

    document.getElementById('modalTitle').textContent = item ? 'Modifier le composant' : 'Ajouter un composant';
    document.getElementById('fName').value = item ? item.name : '';
    document.getElementById('fBrand').value = (item && item.brand) || '';
    document.getElementById('fQuantity').value = item ? itemQty(item) : 1;
    document.getElementById('fPrice').value = item ? item.price ?? '' : '';
    document.getElementById('fPurchasePrice').value = item ? item.purchasePrice ?? '' : '';
    document.getElementById('fUrl').value = (item && item.url) || '';
    document.getElementById('fNote').value = (item && item.note) || '';
    itemImage.open(item);
    resaleEditor.open(item?.resale);
    selectedStatus = item ? item.status : (currentFilter === 'owned' ? 'owned' : 'wish');
    refreshStatusToggle();

    var histField = document.getElementById('historyField');
    var histBox = document.getElementById('historyBox');
    histField.querySelector('.price-trend')?.remove();
    if(item && item.history && item.history.length){
      histField.style.display = 'block';
      histBox.insertAdjacentHTML('beforebegin', priceTrend(item));
      histBox.innerHTML = item.history.slice().reverse().map(function(h){
        return '<div class="history-item"><span class="history-price">' + euro(h.price) + '</span><span class="history-date">' + escapeHtml(h.date) + '</span></div>';
      }).join('');
    } else if (item) {
      histField.style.display = 'block';
      histBox.innerHTML = '<div class="history-empty">Pas encore d\'historique — modifie le prix pour commencer le suivi.</div>';
    } else {
      histField.style.display = 'none';
    }

    document.getElementById('deleteBtn').style.display = item ? 'flex' : 'none';
    document.getElementById('duplicateBtn').style.display = item ? 'inline-flex' : 'none';
    draftBaseline = JSON.stringify(captureDraft());
    overlay.classList.add('show');
  }

  function refreshStatusToggle(){
    document.querySelectorAll('#statusToggle button').forEach(function(b){
      var active = b.dataset.status === selectedStatus;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }

  document.getElementById('statusToggle').addEventListener('click', function(e){
    var btn = e.target.closest('button');
    if(!btn) return;
    selectedStatus = btn.getAttribute('data-status');
    refreshStatusToggle();
  });

  function closeModal(){
    clearTimeout(draftTimer);
    try { sessionStorage.removeItem(draftKey(editingOwner)); } catch { /* Stockage indisponible. */ }
    overlay.classList.remove('show');
    editingId = null;
    draftGroup = null;
    itemImage.close();
  }
  // La fin d’un glissement de sélection peut déclencher un clic sur le fond.
  // La fiche se ferme seulement avec une action explicite.
  document.getElementById('closeModal').addEventListener('click', () => {
    if (trashBusy || (draftChanged() && !confirm('Abandonner les modifications non enregistrées ?'))) return;
    closeModal();
  });
  document.getElementById('addItemBtn').addEventListener('click', function(){ openModal(null); });
  document.getElementById('duplicateBtn').addEventListener('click', function(){
    if(!editingId) return;
    editingId = null;
    this.style.display = 'none';
    document.getElementById('deleteBtn').style.display = 'none';
    document.getElementById('historyField').style.display = 'none';
    document.getElementById('modalTitle').textContent = 'Dupliquer le composant';
    var field = document.getElementById('fName');
    field.value = field.value.trim() + ' (copie)';
    field.select();
  });

  document.getElementById('saveBtn').addEventListener('click', function(){
    if (!editingOwner || editingOwner !== storage.trash.owner()) return showToast('Le compte a changé. Vérifie la session avant d’enregistrer.');
    var nameField = document.getElementById('fName');
    var name = nameField.value.trim();
    if(!name) return invalidField(nameField, 'Indique le nom du composant.');
    var quantity = readNumber('fQuantity');
    if(quantity === undefined) return;
    var price = readNumber('fPrice', 0);
    if(price === undefined) return;
    var purchasePrice = readNumber('fPurchasePrice', null);
    if(purchasePrice === undefined) return;
    if(!Number.isSafeInteger(cents(price)*quantity) || !Number.isSafeInteger(cents(purchasePrice)*quantity)){
      return invalidField(document.getElementById('fQuantity'), 'Le montant total est trop élevé.');
    }
    var isNew = !editingId;
    var item = isNew ? {id:uid(), history:[], createdAt:Date.now()} : state.items.find(function(x){ return x.id === editingId; });
    if(!item) return;
    var urlField = document.getElementById('fUrl');
    var url = urlField.value.trim();
    if(url && url !== item.url && !validLink(url)) return invalidField(urlField, 'Utilise une adresse HTTP ou HTTPS.');
    var image = itemImage.read();
    if(!image) return;
    let quote;
    try { quote = resaleEditor.read(); } catch (error) {
      document.getElementById('resaleEditor').open = true;
      showToast(error.message);
      return;
    }
    var groupId = groupSelect.value || null;
    var moved = (item.groupId || null) !== groupId || item.category !== selectedCategory;
    var ownershipChanged = item.status !== selectedStatus;
    if(draftGroup && groupId === draftGroup.id) state.groups.push(draftGroup);
    if(isNew){
      item.order = state.items.reduce(function(max,it){ return Math.max(max, Number(it.order)||0); }, -1) + 1;
      state.items.push(item);
    } else if(item.price != null && Number(item.price) !== price){
      item.history = item.history || [];
      item.history.push({price:item.price, date:todayStr()});
    }
    Object.assign(item, image, {name:name, brand:document.getElementById('fBrand').value.trim(),
      quantity:quantity, price:price, purchasePrice:purchasePrice, url:url,
      note:document.getElementById('fNote').value.trim(), status:selectedStatus,
      category:selectedCategory, groupId:groupId, updatedAt:Date.now()});
    if (quote) item.resale = quote; else delete item.resale;
    if(!saveState()) return;
    closeModal();
    if(isNew || moved){
      catalog = null;
      if(groupId) expandedGroups[groupId] = true;
      if(PC_CATEGORY_IDS.includes(selectedCategory)) pcSectionExpanded = true;
      delete collapsedCategories[selectedCategory];
      if(isNew && hasFilter() && !filteredSorted().includes(item)) resetFilters();
      render();
    } else {
      renderEdit(item, groupId, ownershipChanged);
    }
    showToast(isNew ? 'Composant ajouté' : 'Composant mis à jour');
  });

  // La corbeille ne touche pas à la copie de secours utilisée par les imports.
  const trashList = document.getElementById('trashList');
  const trashStatus = document.getElementById('trashStatus');
  const emptyTrash = document.getElementById('emptyTrashBtn');
  let trashBusy = false, trashVersion = 0, trashTimer;
  let trashRows = [], trashAccount = null;
  storage.trash.clean().catch(() => { /* L’erreur sera signalée à l’ouverture des réglages. */ });

  document.getElementById('deleteBtn').addEventListener('click', async function(){
    if (!editingId || trashBusy || replacing) return;
    if (draftChanged() && !confirm('Abandonner les modifications non enregistrées avant de supprimer ?')) return;
    if (!confirm('Placer ce composant dans la corbeille de cet appareil pendant 30 jours ?')) return;
    const id = editingId;
    trashBusy = this.disabled = true;
    try {
      state = await storage.trash.archive(editingOwner, id, () => editingId === id);
      closeModal();
      refreshSetup();
      cloud.changed();
      showToast('Composant placé dans la corbeille');
    } catch (err) {
      alert(err.message);
    } finally { trashBusy = this.disabled = false; }
  });

  async function refreshTrash() {
    // Changer de compte efface immédiatement les libellés de la session précédente.
    const version = ++trashVersion;
    clearTimeout(trashTimer);
    trashAccount = storage.trash.owner();
    trashRows = [];
    trashList.replaceChildren();
    trashStatus.textContent = '';
    emptyTrash.hidden = true;
    if (!settingsOverlay.classList.contains('show')) return;
    try {
      const rows = await storage.trash.list(trashAccount);
      if (version !== trashVersion) return;
      trashRows = rows;
      trashStatus.textContent = rows.length ? rows.length + (rows.length === 1 ? ' composant' : ' composants') : 'Corbeille vide';
      emptyTrash.hidden = !rows.length;
      if (!rows.length) return;
      const date = new Intl.DateTimeFormat('fr-FR', {day:'numeric', month:'long', year:'numeric'});
      trashList.innerHTML = rows.map(row => {
        const name = escapeHtml(row.name);
        return '<div class="trash-row"><div class="trash-info"><strong>' + name +
          '</strong><small>Suppression le ' + date.format(row.expires) + '</small></div>' +
          '<div class="trash-actions"><button type="button" class="ghost-btn" data-restore-trash="' + row.key +
          '" aria-label="Restaurer ' + name + '">Restaurer</button>' +
          '<button type="button" class="ghost-btn" data-purge-trash="' + row.key +
          '" aria-label="Effacer définitivement ' + name + '">Effacer</button></div></div>';
      }).join('');
      const next = rows.reduce((time, row) => Math.min(time, row.expires), Date.now() + 86400000);
      trashTimer = setTimeout(refreshTrash, Math.max(1, next - Date.now()));
    } catch (err) {
      if (version === trashVersion) trashStatus.textContent = err.message;
    }
  }

  async function changeTrash(row, restore) {
    if (trashBusy || replacing || !trashRows.length) return;
    const account = trashAccount;
    if (account !== storage.trash.owner()) return refreshTrash();
    const collision = restore && state.items.some(it => it.id === row.id);
    if (collision && !confirm('Cette fiche existe déjà. Restaurer une copie distincte sans modifier l’original ?')) return;
    if (!restore && !confirm(row ? 'Effacer définitivement « ' + row.name + ' » ?' :
      'Effacer définitivement tous les composants de cette corbeille ?')) return;
    trashBusy = true;
    const focusIndex = row ? trashRows.indexOf(row) : 0;
    try {
      if (restore) {
        const result = await storage.trash.restore(account, row.key, collision ? uid() : null,
          () => settingsOverlay.classList.contains('show'));
        state = result.data;
        const item = result.item;
        if (item.groupId) expandedGroups[item.groupId] = true;
        if (PC_CATEGORY_IDS.includes(item.category)) pcSectionExpanded = true;
        delete collapsedCategories[item.category];
        resetFilters();
        refreshSetup();
        cloud.changed();
        showToast(result.ungrouped ? 'Composant restauré sans son ancien groupe' : 'Composant restauré');
      } else {
        await storage.trash.purge(account, row ? [row.key] : trashRows.map(entry => entry.key));
        showToast(row ? 'Composant effacé' : 'Corbeille vidée');
      }
    } catch (err) {
      alert(err.message);
    } finally {
      trashBusy = false;
      await refreshTrash();
      if (settingsOverlay.classList.contains('show') && account === trashAccount) {
        const buttons = trashList.querySelectorAll('[data-restore-trash]');
        const target = buttons[Math.min(focusIndex, buttons.length - 1)] || document.getElementById('closeSettingsModal');
        target.focus({preventScroll:true});
      }
    }
  }

  emptyTrash.addEventListener('click', () => changeTrash(null, false));
  trashList.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    const key = Number(button.dataset.restoreTrash || button.dataset.purgeTrash);
    const row = trashRows.find(entry => entry.key === key);
    if (row) changeTrash(row, button.hasAttribute('data-restore-trash'));
  });
  document.getElementById('amazonSearchBtn').addEventListener('click', function(){
    var field = document.getElementById('fUrl');
    var url = field.value.trim();
    if(url && !validLink(url)) return invalidField(field, 'Utilise une adresse HTTP ou HTTPS.');
    if(!url){
      var query = [document.getElementById('fBrand').value, document.getElementById('fName').value].join(' ').trim();
      if(!query) return document.getElementById('fName').focus();
      url = 'https://www.amazon.fr/s?k=' + encodeURIComponent(query);
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  });

  // ---------- menu "plus d'actions" (mobile uniquement) : relaie vers les vrais boutons ----------
  var mobileMoreBtn = document.getElementById('mobileMoreBtn');
  var mobileMoreMenu = document.getElementById('mobileMoreMenu');
  function closeMobileMoreMenu(){
    mobileMoreMenu.classList.remove('show');
    mobileMoreBtn.classList.remove('active');
  }
  mobileMoreBtn.addEventListener('click', function(e){
    e.stopPropagation();
    var isOpen = mobileMoreMenu.classList.contains('show');
    mobileMoreMenu.classList.toggle('show', !isOpen);
    mobileMoreBtn.classList.toggle('active', !isOpen);
  });
  mobileMoreMenu.querySelectorAll('[data-relay]').forEach(function(item){
    item.addEventListener('click', function(e){
      e.stopPropagation();
      closeMobileMoreMenu();
      var targetId = item.getAttribute('data-relay');
      var target = document.getElementById(targetId);
      if(target) target.click();
    });
  });
  document.addEventListener('click', function(e){
    if(!mobileMoreMenu.classList.contains('show')) return;
    if(mobileMoreMenu.contains(e.target) || mobileMoreBtn.contains(e.target)) return;
    closeMobileMoreMenu();
  });

  var settingsOverlay = document.getElementById('settingsOverlay');
  document.getElementById('settingsBtn').addEventListener('click', function(){
    renderSettingsCatList();
    updateStorageUsage();
    updateSavingsToggleUI();
    settingsOverlay.classList.add('show');
    refreshSyncSettingsUI();
  });
  document.getElementById('closeSettingsModal').addEventListener('click', function(){
    settingsOverlay.classList.remove('show');
  });
  settingsOverlay.addEventListener('click', function(e){ if(e.target === settingsOverlay) settingsOverlay.classList.remove('show'); });

  function updateSavingsToggleUI(){
    var btn = document.getElementById('toggleSavingsBtn');
    if(!btn) return;
    var on = state.showSavings !== false;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  }
  var toggleSavingsBtn = document.getElementById('toggleSavingsBtn');
  if(toggleSavingsBtn){
    toggleSavingsBtn.addEventListener('click', function(){
      state.showSavings = state.showSavings === false ? true : false;
      if(!saveState()) return;
      updateSavingsToggleUI();
      render();
    });
  }

  // ---------- setup name (fixe, non modifiable) ----------
  document.getElementById('setupName').textContent = APP_NAME;

  // ---------- export report menu (image / PDF) ----------
  var exportReportBtn = document.getElementById('exportReportBtn');
  var exportMenu = document.getElementById('exportMenu');
  function closeExportMenu(){
    exportMenu.classList.remove('show');
    exportReportBtn.classList.remove('active');
  }
  exportReportBtn.addEventListener('click', function(e){
    e.stopPropagation();
    var isOpen = exportMenu.classList.contains('show');
    exportMenu.classList.toggle('show', !isOpen);
    exportReportBtn.classList.toggle('active', !isOpen);
  });
  document.addEventListener('click', function(e){
    if(!exportMenu.classList.contains('show')) return;
    if(exportMenu.contains(e.target) || exportReportBtn.contains(e.target)) return;
    closeExportMenu();
  });

  // ---------- bilan panel toggle ----------
  var bilanToggle = document.getElementById('bilanToggle');
  var bilanBox = document.getElementById('bilanBox');
  bilanToggle.addEventListener('click', function(e){
    e.stopPropagation();
    var isOpen = bilanBox.style.display !== 'none';
    bilanBox.style.display = isOpen ? 'none' : 'flex';
    bilanToggle.classList.toggle('active', !isOpen);
    bilanToggle.title = isOpen ? 'Afficher le bilan' : 'Masquer le bilan';
  });

  function resetFilters(){
    currentFilter = 'all';
    searchQuery = '';
    searchGroups = Object.create(null);
    document.getElementById('searchInput').value = '';
    document.querySelectorAll('#filterSeg button').forEach(function(b){
      b.classList.toggle('active', b.dataset.filter === 'all');
    });
  }

  // ---------- controls ----------
  document.getElementById('searchInput').addEventListener('input', function(e){
    var next = e.target.value.trim();
    if(next === searchQuery) return;
    searchQuery = next;
    searchGroups = Object.create(null);
    renderContent();
  });
  document.getElementById('filterSeg').addEventListener('click', function(e){
    var btn = e.target.closest('button'); if(!btn) return;
    currentFilter = btn.getAttribute('data-filter');
    document.querySelectorAll('#filterSeg button').forEach(function(b){ b.classList.toggle('active', b===btn); });
    renderContent();
  });
  document.getElementById('sortSelect').addEventListener('change', function(e){
    currentSort = e.target.value;
    setPreference('sort', currentSort);
    renderContent();
  });

  // ---------- liquid-glass sort dropdown ----------
  var sortDropdownWrap = document.getElementById('sortDropdownWrap');
  var sortDropdownTrigger = document.getElementById('sortDropdownTrigger');
  var sortDropdownPanel = document.getElementById('sortDropdownPanel');
  var sortDropdownLabel = document.getElementById('sortDropdownLabel');
  var sortSelectHidden = document.getElementById('sortSelect');
  function closeSortDropdown(){
    sortDropdownPanel.classList.remove('show');
    sortDropdownTrigger.classList.remove('active');
  }
  sortDropdownTrigger.addEventListener('click', function(e){
    e.stopPropagation();
    var isOpen = sortDropdownPanel.classList.contains('show');
    closeSortDropdown();
    if(!isOpen){
      sortDropdownPanel.classList.add('show');
      sortDropdownTrigger.classList.add('active');
    }
  });
  sortDropdownPanel.querySelectorAll('.dropdown-option').forEach(function(opt){
    opt.addEventListener('click', function(e){
      e.stopPropagation();
      var val = opt.getAttribute('data-value');
      sortSelectHidden.value = val;
      sortDropdownLabel.textContent = opt.textContent;
      sortDropdownPanel.querySelectorAll('.dropdown-option').forEach(function(o){ o.classList.remove('active'); });
      opt.classList.add('active');
      closeSortDropdown();
      sortSelectHidden.dispatchEvent(new Event('change'));
    });
  });
  document.addEventListener('click', function(e){
    if(!sortDropdownPanel.classList.contains('show')) return;
    if(sortDropdownWrap.contains(e.target)) return;
    closeSortDropdown();
  });

  function refreshNewGroupBtn(){
    document.getElementById('newGroupTopBtn').classList.toggle('show', currentView === 'groups');
  }
  document.getElementById('newGroupTopBtn').addEventListener('click', addGroup);

  document.getElementById('viewSeg').addEventListener('click', function(e){
    var btn = e.target.closest('button'); if(!btn) return;
    currentView = btn.getAttribute('data-view');
    setPreference('view', currentView);
    document.querySelectorAll('#viewSeg button').forEach(function(b){ b.classList.toggle('active', b===btn); });
    refreshNewGroupBtn();
    renderContent();
  });
  // Les seules valeurs admises sont celles que proposent les boutons de cette version.
  const savedSort = readPreference('sort');
  const savedView = readPreference('view');
  sortDropdownPanel.querySelectorAll('.dropdown-option').forEach(option => {
    if (option.dataset.value === savedSort) {
      sortSelectHidden.value = currentSort = savedSort;
      sortDropdownLabel.textContent = option.textContent;
    }
  });
  sortDropdownPanel.querySelectorAll('.dropdown-option').forEach(option => {
    option.classList.toggle('active', option.dataset.value === currentSort);
  });
  if (savedView === 'category') currentView = savedView;
  document.querySelectorAll('#viewSeg button').forEach(button => {
    button.classList.toggle('active', button.dataset.view === currentView);
  });
  refreshNewGroupBtn();

  // ---------- toast ----------
  var toastTimer;
  function showToast(msg){
    var toast = document.getElementById('toast');
    document.getElementById('toastMsg').textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function(){ toast.classList.remove('show'); }, 2200);
  }

  // ---------- Réorganisation à la souris, au toucher et au clavier ----------
  function persistOrder(nodes, categories){
    if(categories){
      state.categoryOrder = nodes.map(function(el){ return el.dataset.catId; });
      if(!saveState()) return;
      render();
      updateStorageUsage();
      return;
    }
    // Ne jamais réécrire l’ordre des autres groupes à partir du seul sous-ensemble visible.
    var ranks = new Map(nodes.map(function(el,i){ return [el.dataset.id,i]; }));
    var ordered = state.items.slice().sort(byManualOrder);
    var subset = ordered.filter(function(it){ return ranks.has(it.id); });
    subset.sort(function(a,b){ return ranks.get(a.id) - ranks.get(b.id); });
    var next = 0;
    ordered.forEach(function(it,i){
      var target = ranks.has(it.id) ? subset[next++] : it;
      target.order = i;
    });
    if(!saveState()) return;
  }

  function enableReorder(container, categories){
    var grip = categories ? '.settings-drag-handle' : '.drag-handle';
    var selector = categories ? '.settings-cat-row[data-cat-id]' : '.card[data-id]';
    function peers(node){
      return Array.from(container.querySelectorAll(selector)).filter(function(other){
        return categories || other.dataset.scope === node.dataset.scope;
      });
    }
    container.addEventListener('keydown', function(e){
      if(!e.target.matches(grip)) return;
      var step = {ArrowUp:-1, ArrowLeft:-1, ArrowDown:1, ArrowRight:1}[e.key];
      if(!step) return;
      e.preventDefault();
      var node = e.target.closest(selector);
      var list = peers(node);
      var target = list[list.indexOf(node) + step];
      if(!target) return;
      if(step < 0) target.before(node); else target.after(node);
      persistOrder(peers(node), categories);
      e.target.focus();
    });

    container.addEventListener('pointerdown', function(e){
      if(e.button !== 0 || !e.isPrimary || !e.target.closest(grip)) return;
      var node = e.target.closest(selector);
      if(!node || peers(node).length < 2) return;
      e.preventDefault();
      var rect = node.getBoundingClientRect();
      var original = node.nextSibling, parent = node.parentNode;
      var ghost = null;
      function move(p){
        if(p.pointerId !== e.pointerId || !node.isConnected) return;
        var dx = p.clientX - e.clientX, dy = p.clientY - e.clientY;
        if(!ghost){
          if(Math.hypot(dx,dy) < 4) return;
          ghost = node.cloneNode(true);
          ghost.classList.add(categories ? 'dragging-row' : 'dragging-card');
          ghost.setAttribute('aria-hidden','true');
          ghost.inert = true;
          Object.assign(ghost.style, {position:'fixed', zIndex:1000, pointerEvents:'none',
            left:rect.left + 'px', top:rect.top + 'px', width:rect.width + 'px', height:rect.height + 'px'});
          document.body.appendChild(ghost);
          node.classList.add('drag-placeholder');
        }
        ghost.style.left = rect.left + (categories ? 0 : dx) + 'px';
        ghost.style.top = rect.top + dy + 'px';
        var target = null, best = Infinity;
        peers(node).forEach(function(other){
          var r = other.getBoundingClientRect();
          var distance = Math.hypot(categories ? 0 : p.clientX - r.left - r.width/2, p.clientY - r.top - r.height/2);
          if(distance < best){ best = distance; target = other; }
        });
        if(!target || target === node) return;
        // La carte glissée occupe la place de la carte la plus proche.
        if(node.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING) target.after(node);
        else target.before(node);
      }
      function finish(p){
        if(p.pointerId != null && p.pointerId !== e.pointerId) return;
        if(p.type === 'keydown' && p.key !== 'Escape') return;
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', finish);
        document.removeEventListener('pointercancel', finish);
        document.removeEventListener('keydown', finish, true);
        window.removeEventListener('blur', finish);
        if(!ghost) return;
        if(p.type === 'keydown'){ p.stopImmediatePropagation(); p.preventDefault(); }
        node.classList.remove('drag-placeholder');
        ghost.remove();
        if(!node.isConnected || original === node.nextSibling) return;
        if(p.type !== 'pointerup') parent.insertBefore(node, original);
        else persistOrder(peers(node), categories);
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', finish);
      document.addEventListener('pointercancel', finish);
      document.addEventListener('keydown', finish, true);
      window.addEventListener('blur', finish);
    });
  }

  enableReorder(content, false);
  enableReorder(document.getElementById('settingsCatList'), true);
  render();

  function editing() {
    return trashBusy || Boolean(document.querySelector('#overlay.show,#groupOverlay.show,.drag-placeholder,.dragging-card,.dragging-row'));
  }

  function refreshSetup() {
    render();
    if (settingsOverlay.classList.contains('show')) {
      renderSettingsCatList();
      updateSavingsToggleUI();
      updateStorageUsage();
    }
  }

  function saveState() {
    try {
      if (replacing || trashBusy) throw new Error('Enregistrement en cours. Réessaie dans un instant.');
      storage.commit(state);
    }
    catch (err) {
      if (storage.text) state = JSON.parse(storage.text);
      else state = storage.normalize({items:[]});
      refreshSetup();
      alert(err.message);
      return false;
    }
    cloud.changed();
    return true;
  }

  // Tout remplacement est précédé d’une copie récupérable, y compris une restauration.
  let replacing = false;
  async function replace(data, push = true, canCommit = () => !editing()) {
    if (replacing || trashBusy || !canCommit()) throw new Error('Une opération est déjà en cours. Réessaie.');
    replacing = true;
    try {
      await storage.replace(data, canCommit);
      state = data;
      refreshSetup();
      if (push) cloud.changed();
      files.refreshBackup();
    } finally { replacing = false; }
  }

  const cloud = createCloud({storage, replace, editing, showToast, onAccountChange:refreshTrash});
  initProfile(cloud.profile);
  const files = setupFiles({storage, replace, showToast, compressDataUrl});
  setupReports({getItems:() => state.items, showSavings:() => state.showSavings,
    allCategories, itemQty, itemTotal, setupStats, euro, todayStr, closeExportMenu,
    download:files.download, showToast});
  function refreshSyncSettingsUI() { cloud.refresh(); }
  function updateStorageUsage() { files.usage(); }

  // Un onglet inactif suit les modifications. Une fiche ouverte ne peut écraser une édition plus récente.
  window.addEventListener('storage', e => {
    if (e.key !== storage.key || storage.current()) return;
    if (editing() || replacing || !e.newValue) {
      showToast('Autre onglet modifié. Recharge cette page.');
      return;
    }
    state = storage.load();
    refreshSetup();
  });

  initPWA({editing, showToast});

  // Les préférences de présentation restent sur cet appareil, hors de la sauvegarde.
  function readPreference(key) {
    try { return localStorage.getItem('setupTracker.' + key); }
    catch { return null; }
  }
  function setPreference(key, value) {
    try { localStorage.setItem('setupTracker.' + key, value); }
    catch { showToast('Préférence appliquée pour cette session seulement.'); }
  }

  const theme = document.getElementById('themeSelect');
  const systemTheme = window.matchMedia('(prefers-color-scheme: light)');
  function applyTheme() {
    const light = theme.value === 'light' || (theme.value === 'system' && systemTheme.matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.querySelector('meta[name="theme-color"]').content = light ? '#ffffff' : '#101319';
  }
  theme.value = readPreference('theme') || 'dark';
  if (!theme.value) theme.value = 'dark';
  applyTheme();
  theme.addEventListener('change', () => {
    applyTheme();
    setPreference('theme', theme.value);
  });
  if (systemTheme.addEventListener) systemTheme.addEventListener('change', applyTheme);
  else systemTheme.addListener(applyTheme);

  function announceBilan() {
    const visible = bilanBox.style.display !== 'none';
    bilanToggle.setAttribute('aria-expanded', String(visible));
    bilanToggle.setAttribute('aria-label', bilanToggle.title);
    return visible;
  }
  if (readPreference('bilan') === 'true') bilanToggle.click();
  announceBilan();
  bilanToggle.addEventListener('click', () => setPreference('bilan', String(announceBilan())));

  const search = document.getElementById('searchInput');
  const addItem = document.getElementById('addItemBtn');
  const openSettings = document.getElementById('settingsBtn');
  const isVisible = node => node && node.isConnected && !node.disabled && node.getClientRects().length;
  const focusable = el => Array.from(el.querySelectorAll('button, input, select, textarea, a[href], [tabindex]'))
    .filter(node => node.tabIndex >= 0 && isVisible(node));

  // Isoler la fiche ouverte. Les boutons d’origine peuvent être recréés lors d’un tri.
  const background = document.querySelectorAll('.skip-link, .sticky-header, main');
  let currentModal = null;
  let previousFocus = null;
  const modalTargets = { overlay: 'fName', groupOverlay: 'gName', settingsOverlay: 'closeSettingsModal' };
  function modalState() {
    const active = document.querySelector('.overlay.show');
    if (active === currentModal) return;
    const before = currentModal;
    currentModal = active;
    if (active) {
      if (!before) previousFocus = document.activeElement;
      active.querySelector('.modal').scrollTop = 0;
      document.getElementById(modalTargets[active.id]).focus({ preventScroll: true });
    }
    background.forEach(el => { el.inert = Boolean(active); });
    document.documentElement.classList.toggle('modal-open', Boolean(active));
    if (!active && !document.querySelector('dialog[open]')) {
      const target = isVisible(previousFocus) && previousFocus !== document.body ? previousFocus : addItem;
      target.focus({ preventScroll: true });
      previousFocus = null;
    }
  }
  const modalChanges = new MutationObserver(modalState);
  document.querySelectorAll('.overlay').forEach(el => modalChanges.observe(el, { attributes: true, attributeFilter: ['class'] }));
  modalState();

  // Seuls les contrôles permanents sont observés, jamais la grille de composants.
  const pressed = new MutationObserver(changes => changes.forEach(change => markSelection(change.target)));
  function markSelection(button) {
    button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    if (button.matches('.dropdown-option.active')) {
      sortDropdownTrigger.setAttribute('aria-label', 'Trier par ' + button.textContent.toLowerCase());
    }
  }
  document.querySelectorAll('#filterSeg button, #viewSeg button, .dropdown-option').forEach(button => {
    markSelection(button);
    pressed.observe(button, { attributes: true, attributeFilter: ['class'] });
  });
  const popups = [
    { trigger: mobileMoreBtn, panel: mobileMoreMenu, close: closeMobileMoreMenu },
    { trigger: exportReportBtn, panel: exportMenu, close: closeExportMenu },
    { trigger: sortDropdownTrigger, panel: sortDropdownPanel, close: closeSortDropdown }
  ];
  const openedPopup = () => popups.find(({panel}) => panel.classList.contains('show'));
  function positionSortOptions() {
    const rect = sortDropdownTrigger.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom - 18;
    const above = rect.top - 18;
    const flip = below < 210 && above > below;
    sortDropdownPanel.classList.toggle('above', flip);
    sortDropdownPanel.style.maxHeight = Math.max(50, flip ? above : below) + 'px';
  }
  window.addEventListener('resize', () => {
    if (sortDropdownPanel.classList.contains('show')) positionSortOptions();
  });
  function returnToTrigger(popup) {
    const trigger = isVisible(popup.trigger) ? popup.trigger : mobileMoreBtn;
    trigger.focus({ preventScroll: true });
  }
  popups.forEach(popup => {
    const {trigger, panel} = popup;
    const changes = new MutationObserver(() => {
      const open = panel.classList.contains('show');
      trigger.setAttribute('aria-expanded', String(open));
      if (open) {
        if (panel === sortDropdownPanel) positionSortOptions();
        popups.forEach(other => { if (other !== popup) other.close(); });
        const selected = panel.querySelector('button.active') || focusable(panel)[0];
        if (selected) selected.focus();
      } else if (!openedPopup() && (panel.contains(document.activeElement) || document.activeElement === document.body)) {
        returnToTrigger(popup);
      }
    });
    changes.observe(panel, { attributes: true, attributeFilter: ['class'] });
  });
  document.addEventListener('focusin', e => {
    const popup = openedPopup();
    if (!popup || popup.panel.contains(e.target) || popup.trigger.contains(e.target)) return;
    popup.close();
  });

  document.addEventListener('keydown', e => {
    if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return;
    if (currentModal) {
      if (e.key === 'Escape') {
        e.preventDefault();
        currentModal.querySelector('.close-btn').click();
      } else if (e.key === 'Tab') {
        const nodes = focusable(currentModal);
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (!nodes.includes(document.activeElement) || document.activeElement === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
      return;
    }
    const popup = openedPopup();
    if (popup) {
      if (e.key === 'Escape') {
        e.preventDefault();
        popup.close();
        returnToTrigger(popup);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const buttons = focusable(popup.panel);
        if (!buttons.length) return;
        const next = buttons.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1);
        e.preventDefault();
        buttons[(next + buttons.length) % buttons.length].focus();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.target.isContentEditable ||
        e.target.matches('input, textarea, select')) return;
    if (e.key === '/') {
      e.preventDefault();
      search.focus();
      search.select();
    } else if (e.key.toLowerCase() === 'a' || e.key === ',') {
      e.preventDefault();
      (e.key === ',' ? openSettings : addItem).click();
    }
  });

  restoreDraft();
})();
