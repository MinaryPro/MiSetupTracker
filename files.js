'use strict';

function setupFiles({storage, replace, showToast, compressDataUrl}) {
  const byId = id => document.getElementById(id);
  const undo = byId('undoBackupBtn');

  // ---------- storage usage / image optimization ----------
  var STORAGE_QUOTA_ESTIMATE = 5 * 1024 * 1024; // estimation prudente (quota réel variable selon navigateur)

  function currentStorageBytes(){
    try{
      var raw = localStorage.getItem(storage.key) || "";
      return new Blob([raw]).size;
    }catch(e){ return 0; }
  }

  function formatBytes(n){
    if(n < 1024) return n + " o";
    if(n < 1024*1024) return (n/1024).toFixed(0) + " Ko";
    return (n/(1024*1024)).toFixed(1) + " Mo";
  }

  function updateStorageUsage(){
    var used = currentStorageBytes();
    var pct = Math.min(100, Math.round((used / STORAGE_QUOTA_ESTIMATE) * 100));
    var fill = document.getElementById('storageBarFill');
    var label = document.getElementById('storageUsageLabel');
    if(!fill || !label) return;
    fill.style.width = pct + '%';
    fill.classList.remove('warn','crit');
    if(pct >= 90) fill.classList.add('crit');
    else if(pct >= 65) fill.classList.add('warn');
    label.textContent = formatBytes(used) + ' utilisés (estimation ~' + pct + '% d\'un espace typique de ' + formatBytes(STORAGE_QUOTA_ESTIMATE) + ')';
  }

  // ---------- téléchargement de fichiers (laisse choisir le dossier quand le navigateur le permet) ----------
  function triggerClassicDownload(blob, filename){
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); }, 4000);
  }
  function saveBlobSmart(blob, suggestedName, description, accept){
    if(window.showSaveFilePicker){
      return window.showSaveFilePicker({
        suggestedName: suggestedName,
        types: [{ description: description, accept: accept }]
      }).then(function(handle){
        return handle.createWritable().then(function(writable){
          return writable.write(blob).then(function(){ return writable.close(); });
        });
      }).then(function(){ return true; }).catch(function(err){
        if(err && err.name === 'AbortError') return false; // annulé par l'utilisateur
        triggerClassicDownload(blob, suggestedName);
        return true;
      });
    }
    triggerClassicDownload(blob, suggestedName);
    return Promise.resolve(true);
  }

  async function refreshBackup() {
    try {
      const copy = await storage.previous();
      undo.disabled = !copy || storage.locked;
      if (copy) undo.title = 'Copie du ' + new Date(copy.date).toLocaleString('fr-FR');
    } catch { undo.disabled = true; }
  }

  undo.addEventListener('click', async () => {
    try {
      const copy = await storage.previous();
      if (!copy) throw new Error('Aucune copie locale disponible.');
      const data = storage.normalize(JSON.parse(copy.text));
      const when = new Date(copy.date).toLocaleString('fr-FR');
      if (!confirm('Restaurer la copie du ' + when + ' (' + data.items.length + ' fiches) ? La version actuelle deviendra la copie de secours. La synchronisation reprendra si elle est activée.')) return;
      await replace(data);
      showToast('Sauvegarde locale restaurée');
    } catch (err) { alert(err.message); }
  });

  byId('optimizeImagesBtn').addEventListener('click', async function() {
    if (storage.locked) return;
    const before = storage.text;
    const data = JSON.parse(before);
    const candidates = [...data.items, ...data.groups].filter(row =>
      row.imageData?.startsWith('data:image') && validImage(row.imageData));
    if (!candidates.length) return showToast('Aucune image à optimiser');
    const original = this.textContent;
    this.disabled = true;
    try {
      let saved = 0;
      for (const [i, row] of candidates.entries()) {
        this.textContent = 'Optimisation ' + (i + 1) + '/' + candidates.length;
        const compressed = await compressDataUrl(row.imageData, 480, 0.72);
        if (before !== storage.text) throw new Error('Inventaire modifié. Relance l’optimisation.');
        if (compressed && compressed.length < row.imageData.length) {
          saved += row.imageData.length - compressed.length;
          row.imageData = compressed;
        }
      }
      if (saved) await replace(data);
      showToast(saved ? formatBytes(saved) + ' libérés' : 'Images déjà optimisées');
    } catch (err) { alert(err.message); }
    finally { this.disabled = false; this.textContent = original; }
  });

  byId('exportBtn').addEventListener('click', async () => {
    const text = storage.locked ? storage.raw : JSON.stringify(JSON.parse(storage.text), null, 2);
    if (text == null) return alert('Aucune donnée accessible.');
    const blob = new Blob([text], {type:'application/json'});
    const file = storage.locked ? 'misetuptracker-recupération.json' : 'misetuptracker.json';
    if (await saveBlobSmart(blob, file, 'Fichier JSON', {'application/json':['.json']})) showToast('Export terminé');
  });
  const input = byId('fileInput');
  byId('importBtn').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      if (file.size > 24 * 1024 * 1024) throw new Error('Fichier trop volumineux pour le stockage local.');
      const parsed = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
      const data = storage.normalize(parsed);
      if (!confirm('Remplacer cet inventaire par ' + data.items.length + ' fiche(s) et ' + data.groups.length +
        ' groupe(s) ? Une sauvegarde de secours sera conservée. Le cloud sera mis à jour si la synchronisation est active.')) return;
      await replace(data);
      showToast('Import réussi');
    } catch (err) {
      alert(err instanceof SyntaxError ? 'Fichier JSON illisible.' : err.message);
    }
  });
  refreshBackup();
  return {download:saveBlobSmart, refreshBackup, usage:updateStorageUsage};
}
