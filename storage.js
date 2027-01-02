'use strict';

function validLink(value) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname && !url.username && !url.password);
  } catch { return false; }
}

function validImage(value) {
  return validLink(value) || (typeof value === 'string' &&
    /^data:image\/(?:jpeg|jpg|gif|webp|png|avif|bmp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/]+=*$/i.test(value));
}

// Les clés de la première version restent la source de vérité.
// Les instantanés ont leur propre espace pour ne pas doubler le quota localStorage.
function createStorage(categories) {
  const key = 'setupTracker.v1';
  const baseIds = categories.map(c => c.id);
  let disk = null;
  let committed = null;
  let locked = false;
  const object = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
  const id = value => typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value) && !(value in Object.prototype);
  const number = value => (typeof value === 'number' || (typeof value === 'string' && value.trim())) &&
    Number.isFinite(Number(value)) && Math.abs(Number(value)) <= Number.MAX_SAFE_INTEGER;
  function check(condition, reason) {
    if (!condition) throw new Error('Données invalides (' + reason + ').');
  }

  // RTDB omet les collections vides et les valeurs nulles.
  function normalize(data, cloud = false) {
    check(object(data), 'format');
    if (!cloud) check(Array.isArray(data.items), 'liste de composants');
    else check(['items','groups','customCategories','categoryOrder','categoryOverrides','hiddenCategories','showSavings']
      .some(k => k in data), 'sauvegarde cloud inconnue');
    for (const field of ['items','customCategories','groups','hiddenCategories','categoryOrder']) {
      if (data[field] == null) data[field] = [];
      check(Array.isArray(data[field]), field);
    }
    data.categoryOverrides ??= {};
    data.showSavings ??= true;
    check(object(data.categoryOverrides) && typeof data.showSavings === 'boolean', 'préférences');
    for (const field of ['hiddenCategories','categoryOrder']) check(data[field].every(id), field);
    const categoryIds = new Set(baseIds);
    const groups = new Set();
    const items = new Set();
    function unique(row, set) {
      check(object(row) && id(row.id) && !set.has(row.id), 'identifiant manquant ou en double');
      set.add(row.id);
    }
    function labels(row, category) {
      check(object(row) && typeof row.label === 'string' && row.label.trim(), 'libellé');
      if (!category && row.mono == null) row.mono = row.label.slice(0, 3).toUpperCase();
      check(row.mono == null || typeof row.mono === 'string', 'abréviation');
    }
    for (const row of data.customCategories) {
      unique(row, categoryIds);
      labels(row);
    }
    for (const [category, row] of Object.entries(data.categoryOverrides)) {
      check(id(category), 'catégorie renommée');
      labels(row, category);
    }
    function common(row) {
      check(typeof row.name === 'string' && row.name.trim(), 'nom manquant');
      for (const f of ['brand','note','url','imageUrl','imageData']) {
        check(row[f] == null || typeof row[f] === 'string', f);
      }
      // La v1 acceptait les adresses incomplètes. On conserve le texte,
      // et les vues filtrent les URL avant toute ouverture ou prévisualisation.
      for (const f of ['purchasePrice','price','order','createdAt','updatedAt']) {
        check(row[f] == null || number(row[f]), f);
      }
    }
    for (const row of data.groups) {
      unique(row, groups);
      common(row);
    }
    for (const row of data.items) {
      unique(row, items);
      common(row);
      check(categoryIds.has(row.category) && !data.hiddenCategories.includes(row.category), 'catégorie absente');
      check(!row.groupId || groups.has(row.groupId), 'groupe absent');
      check(row.status === 'owned' || row.status === 'wish', 'statut');
      check(row.quantity == null || (number(row.quantity) && Number.isInteger(+row.quantity) && +row.quantity > 0), 'quantité');
      if (row.resale != null) row.resale = resale.normalize(row.resale);
      check(row.history == null || (Array.isArray(row.history) && row.history.every(h =>
        object(h) && number(h.price) && typeof h.date === 'string')), 'historique de prix');
    }
    return data;
  }

  function load() {
    try {
      disk = localStorage.getItem(key);
      const data = normalize(disk === null ? {items: []} : JSON.parse(disk));
      committed = JSON.stringify(data);
      return data;
    } catch {
      locked = true;
      alert('Lecture du stockage impossible. Les écritures et le cloud sont suspendus. Exporte la copie locale avant toute intervention.');
      return normalize({items: []});
    }
  }

  function current() {
    try { return !locked && disk === localStorage.getItem(key); }
    catch { return false; }
  }

  function commit(data) {
    if (!current()) throw new Error('La copie locale a changé ou est inaccessible. Recharge la page avant de continuer.');
    const text = JSON.stringify(data);
    try { localStorage.setItem(key, text); }
    catch { throw new Error('Échec de l’enregistrement local. Libère de l’espace ou optimise les images. Aucune modification envoyée au cloud.'); }
    disk = committed = text;
  }

  // Une transaction n’est terminée qu’au signal oncomplete, même si put() a réussi.
  function snapshot(mode, value, onWrite) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('MiSetupTracker-backups', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('snapshots');
      open.onerror = open.onblocked = () => reject(new Error('Sauvegarde locale indisponible.'));
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('snapshots', mode);
        const store = tx.objectStore('snapshots');
        let failure;
        const req = mode === 'readwrite' ? store.put(value, 'previous') : store.get('previous');
        if (onWrite) req.onsuccess = () => {
          // Une erreur localStorage doit annuler aussi le remplacement de la copie de secours.
          try { onWrite(); }
          catch (err) { failure = err; tx.abort(); }
        };
        tx.oncomplete = () => { db.close(); resolve(req.result); };
        tx.onabort = () => { db.close(); reject(failure || new Error('Espace insuffisant pour la copie de sécurité.')); };
      };
    });
  }

  async function replace(data, canCommit) {
    if (!current()) throw new Error('Recharge la page pour actualiser les données.');
    const before = committed, original = disk;
    let written = null;
    function apply() {
      if (before !== committed || !canCommit()) throw new Error('Données modifiées entre-temps. Réessaie.');
      commit(data);
      written = committed;
    }
    // Au premier démarrage, ne pas remplacer une éventuelle sauvegarde par du vide.
    if (original === null) return apply();
    try {
      await snapshot('readwrite', { text: before, date: Date.now() }, apply);
    } catch (err) {
      // Si IndexedDB refuse la transaction après put(), rétablir la valeur exacte.
      if (written !== null && committed === written && current()) {
        localStorage.setItem(key, original);
        disk = original;
        committed = before;
      }
      throw err;
    }
  }

  // La corbeille ne fait partie ni de l’inventaire synchronisé ni de la copie de secours.
  // Une session anonyme et chaque couple base Firebase / UID ont des listes distinctes.
  const lifetime = 30 * 24 * 60 * 60 * 1000;
  function owner() {
    try {
      const cfg = JSON.parse(localStorage.getItem('setupTracker.syncConfig'));
      if (!cfg?.enabled) return 'local';
      if (!cfg.uid || !cfg.baseUrl) return null;
      return JSON.stringify([new URL(cfg.baseUrl).origin, cfg.uid]);
    } catch { return null; }
  }
  function checkOwner(expected) {
    if (!expected || expected !== owner()) throw new Error('Le compte a changé. Rouvre les réglages.');
  }

  function trashTransaction(run) {
    return new Promise((resolve, reject) => {
      const unavailable = new Error('Corbeille locale indisponible. Vérifie l’espace libre et les autorisations du navigateur.');
      const open = indexedDB.open('MiSetupTracker-trash', 1);
      open.onupgradeneeded = () => {
        const entries = open.result.createObjectStore('entries', { keyPath:'key', autoIncrement:true });
        entries.createIndex('owner', 'owner');
        entries.createIndex('deletedAt', 'deletedAt');
      };
      open.onerror = open.onblocked = () => reject(unavailable);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('entries', 'readwrite');
        let failure;
        function abort(err) {
          failure = err;
          tx.abort();
        }
        function whenReady(request, callback) {
          request.onsuccess = () => {
            try { callback(request.result); }
            catch (err) { abort(err); }
          };
        }
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onabort = () => { db.close(); reject(failure || unavailable); };
        try { run(tx.objectStore('entries'), whenReady); }
        catch (err) { abort(err); }
      };
    });
  }

  function cleanTrash() {
    // L’index permet d’éliminer les fiches expirées sans charger leurs images.
    return trashTransaction((entries, ready) => {
      const expired = IDBKeyRange.upperBound(Date.now() - lifetime);
      ready(entries.index('deletedAt').openKeyCursor(expired), cursor => {
        if (!cursor) return;
        entries.delete(cursor.primaryKey);
        cursor.continue();
      });
    });
  }

  async function listTrash(account) {
    checkOwner(account);
    const rows = [];
    await trashTransaction((entries, ready) => {
      ready(entries.index('owner').openCursor(account, 'prev'), cursor => {
        if (!cursor) return;
        const {key, item, deletedAt} = cursor.value;
        const expires = deletedAt + lifetime;
        if (expires <= Date.now()) cursor.delete();
        else rows.push({key, id:item.id, name:item.name, expires});
        cursor.continue();
      });
    });
    checkOwner(account);
    return rows;
  }

  function purgeTrash(account, keys) {
    return trashTransaction((entries, ready) => {
      checkOwner(account);
      // Ne vider que les entrées affichées lors de la confirmation.
      for (const key of keys) {
        ready(entries.get(key), row => {
          checkOwner(account);
          if (row?.owner === account) entries.delete(key);
        });
      }
    });
  }

  async function archiveItem(account, itemId, canCommit) {
    checkOwner(account);
    const before = committed;
    const data = JSON.parse(before);
    const index = data.items.findIndex(it => it.id === itemId);
    if (index < 0 || !current()) throw new Error('La fiche a changé. Recharge la page.');
    const [item] = data.items.splice(index, 1);
    const category = data.customCategories.find(c => c.id === item.category);
    const override = data.categoryOverrides[item.category];
    let key;
    // Attendre la validation IndexedDB avant de retirer la fiche de l’inventaire.
    await trashTransaction((entries, ready) => {
      checkOwner(account);
      ready(entries.add({owner:account, item, category, override, index, deletedAt:Date.now()}), id => { key = id; });
    });
    try {
      checkOwner(account);
      if (before !== committed || !canCommit()) throw new Error('La fiche a changé. Suppression annulée.');
      commit(data);
      return data;
    } catch (err) {
      // Retirer exclusivement l’entrée qui vient d’être créée, même après un changement de session.
      await trashTransaction(entries => entries.delete(key));
      throw err;
    }
  }

  async function restoreItem(account, entryKey, copyId, canCommit) {
    const before = committed, original = disk;
    let result;
    try {
      await trashTransaction((entries, ready) => {
        ready(entries.get(entryKey), row => {
          checkOwner(account);
          if (row?.owner !== account || row.deletedAt + lifetime <= Date.now()) {
            throw new Error('Cette fiche n’est plus dans la corbeille.');
          }
          if (before !== committed || !canCommit()) throw new Error('Inventaire modifié. Réessaie.');
          const data = JSON.parse(before), item = row.item;
          if (data.items.some(it => it.id === item.id)) {
            if (!copyId) throw new Error('Ce composant existe déjà. Réessaie.');
            item.id = copyId;
          }
          const ungrouped = Boolean(item.groupId && !data.groups.some(g => g.id === item.groupId));
          if (ungrouped) item.groupId = null;
          data.hiddenCategories = data.hiddenCategories.filter(id => id !== item.category);
          if (row.category && !data.customCategories.some(c => c.id === item.category)) {
            data.customCategories.push(row.category);
          }
          if (row.override && !data.categoryOverrides[item.category]) data.categoryOverrides[item.category] = row.override;
          data.items.splice(row.index, 0, item);
          // Si l’écriture locale échoue, l’abandon de la transaction conserve la fiche.
          entries.delete(entryKey);
          commit(normalize(data));
          result = {data, item, ungrouped, written:committed};
        });
      });
      return result;
    } catch (err) {
      if (result && result.written === committed && current()) {
        if (original === null) localStorage.removeItem(key);
        else localStorage.setItem(key, original);
        disk = original;
        committed = before;
      }
      throw err;
    }
  }

  const trash = {owner, clean:cleanTrash, list:listTrash, purge:purgeTrash, archive:archiveItem, restore:restoreItem};
  return { load, commit, normalize, current, replace, trash, previous: () => snapshot('readonly'),
    get text() { return committed; }, get raw() { return disk; }, get locked() { return locked; }, key };
}
