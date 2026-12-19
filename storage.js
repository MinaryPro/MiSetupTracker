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

  return { load, commit, normalize, current, replace, previous: () => snapshot('readonly'),
    get text() { return committed; }, get raw() { return disk; }, get locked() { return locked; }, key };
}
