// Le profil reflète la session existante sans ouvrir de deuxième flux Firebase.
function initProfile(requestProfile) {
  'use strict';
  const $ = id => document.getElementById(id);
  const button = $('profileBtn');
  const photo = $('profilePhoto');
  const label = $('syncStatusLabel');
  const labels = {
    local:'Sur cet appareil', pending:'En attente', synced:'Synchronisé',
    offline:'Hors ligne', error:'Erreur cloud', paused:'En pause'
  };
  const prefix = 'setupTracker.profile.v1:';
  const form = $('profileForm');
  const nameInput = $('profileEditName');
  const fileInput = $('profileEditPhoto');
  const removeInput = $('profileRemovePhoto');
  const feedback = $('profileFeedback');
  const preview = $('profilePreview');
  const refreshButton = $('profileRefresh');
  const recoverButton = $('profileRecover');
  let recoveredPhoto = '';
  const recoveryKey = key => key + ':photoRecovery';

  function hasDraft() {
    return nameInput.value !== nameInput.defaultValue || fileInput.files.length || removeInput.checked || recoveredPhoto;
  }
  function validPhoto(value) {
    return typeof value === 'string' && value.length <= 120000 &&
      /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(value);
  }
  let editorKey;
  let editorValue;
  let loadedKey;
  let snapshot;
  let reading;
  let saving = false;
  const editor = $('profileEditor');
  const cloudStatus = $('profileCloudStatus');

  function normalizedProfile(value) {
    if (!value || typeof value.name !== 'string' || typeof value.photo !== 'string' ||
        value.name.length > 60 || value.photo.length > 120000 ||
        (value.photo && !validPhoto(value.photo))) {
      throw new Error('Le profil cloud est illisible.');
    }
    return {name:value.name, photo:value.photo};
  }

  async function loadCloudProfile(force = false, discardDraft = false) {
    if (loadedKey !== editorKey) {
      loadedKey = editorKey;
      snapshot = null;
      cloudStatus.textContent = '';
    }
    if (!session() || !navigator.onLine || saving || (!force && snapshot)) return;
    if (reading?.key === editorKey) return reading.promise;
    const job = {key:editorKey, raw:editorValue};
    reading = job;
    job.promise = (async () => {
      try {
        const result = await requestProfile();
        if (reading !== job || job.key !== profileKey(session())) return;
        const remote = result.remote === null ? null : normalizedProfile(result.remote);
        const remoteRaw = remote === null ? job.raw : JSON.stringify(remote);
        const current = localStorage.getItem(job.key);
        if (job.raw !== current && current !== remoteRaw) return;
        if (current !== remoteRaw) {
          if (editor.open && hasDraft() && !discardDraft) {
            cloudStatus.textContent = 'Le profil cloud a changé. Utilise Actualiser le profil pour charger sa version.';
            return;
          }
          const previous = JSON.parse(current)?.photo;
          if (!remote?.photo && validPhoto(previous)) localStorage.setItem(recoveryKey(job.key),previous);
          localStorage.setItem(job.key,remoteRaw);
        }
        snapshot = {key:job.key, etag:result.etag, empty:result.remote === null};
        if (discardDraft) editorKey = undefined;
        refresh();
        cloudStatus.textContent = remote ? remote.photo ? 'Profil du compte à jour · photo reçue.' : 'Profil du compte à jour · aucune photo personnalisée dans le cloud.' :
          job.raw ? 'Profil local existant. Enregistre-le pour le partager avec tes appareils.' : 'Aucun profil personnalisé dans le cloud.';
      } catch (error) {
        if (reading === job && job.key === editorKey) {
          snapshot = null;
          cloudStatus.textContent = /^GET HTTP (401|403)\b/.test(error.message)
            ? 'Lecture du profil refusée par Firebase. Vérifie le compte et les droits du profil.'
            : 'Profil cloud indisponible. Vérifie la connexion puis réessaie.';
        }
      } finally {
        if (reading === job) reading = null;
      }
    })();
    return job.promise;
  }

  async function persistProfile(key, name, photo) {
    const profile = normalizedProfile({name,photo});
    if (session()) {
      if (!navigator.onLine) throw new Error('Reconnecte l’appareil pour enregistrer le profil du compte.');
      if (reading || !snapshot || snapshot.key !== key) throw new Error('Rouvre la section du profil pour actualiser la copie cloud.');
      const result = await requestProfile({...snapshot,profile});
      snapshot = null;
      if (key !== profileKey(session())) throw new Error('Le compte a changé.');
      if (result.conflict) {
        cloudStatus.textContent = 'Profil modifié sur un autre appareil. Ferme et rouvre la section pour charger sa version.';
        throw new Error('Conflit de profil. La saisie est toujours affichée.');
      }
      cloudStatus.textContent = 'Profil synchronisé.';
    }
    if (name || photo || session()) localStorage.setItem(key,JSON.stringify(profile));
    else localStorage.removeItem(key);
    localStorage.removeItem(recoveryKey(key));
  }

  function session() {
    let cfg;
    try { cfg = JSON.parse(localStorage.getItem('setupTracker.syncConfig')); }
    catch { cfg = null; }
    return cfg?.enabled && cfg.uid && cfg.refreshToken ? cfg : null;
  }
  function profileKey(cfg) {
    return prefix + (cfg ? JSON.stringify([cfg.baseUrl, cfg.uid]) : 'local');
  }
  function refresh() {
    const cfg = session();
    const active = Boolean(cfg);
    const key = profileKey(cfg);
    let raw = null;
    let custom = null;
    try {
      raw = localStorage.getItem(key);
      custom = JSON.parse(raw);
    } catch { /* Utiliser le profil par défaut. */ }
    if (editorKey !== key || editorValue !== raw) {
      recoveredPhoto = '';
      nameInput.defaultValue = typeof custom?.name === 'string' ? custom.name.slice(0,60) : '';
      form.reset();
      removeInput.disabled = !custom?.photo;
      editorKey = key;
      editorValue = raw;
      feedback.textContent = '';
    }
    const kind = label.dataset.sync;
    const state = !navigator.onLine ? 'offline' : kind === 'error' ? 'error' :
      !active ? 'local' : Object.hasOwn(labels, kind) ? kind : 'pending';
    const name = active ? cfg.displayName || 'Mon compte' : 'Mode local';
    const displayName = (typeof custom?.name === 'string' && custom.name.slice(0,60)) || name;
    const avatar = custom?.photo;
    const localAvatar = validPhoto(avatar) ? avatar : '';
    const hasProfile = active || displayName !== name || Boolean(localAvatar);
    $('profileName').textContent = displayName;
    $('profileGuest').toggleAttribute('hidden',hasProfile);
    $('profileInitials').hidden = !hasProfile;
    $('profileInitials').textContent = hasProfile ? displayName.trim().split(/\s+/).slice(0,2)
      .map(word => Array.from(word)[0]).join('').toUpperCase() : '';
    const googleUrl = active && cfg.google && /^https:\/\/(?:[a-z0-9-]+\.)+googleusercontent\.com\//i.test(cfg.photoURL || '')
      ? cfg.photoURL : '';
    const url = localAvatar || googleUrl;
    paintPhoto(photo,url);
    paintPhoto(preview,recoveredPhoto || url);
    refreshButton.hidden = !active;
    try { recoverButton.hidden = !active || !validPhoto(localStorage.getItem(recoveryKey(key))); }
    catch { recoverButton.hidden = true; }
    button.dataset.sync = state;
    if ($('profileStatus').textContent !== labels[state]) $('profileStatus').textContent = labels[state];
    button.setAttribute('aria-label', displayName + ' · ' + labels[state] + ' · Ouvrir les réglages du cloud');
    button.title = button.getAttribute('aria-label');
    if (loadedKey !== editorKey) loadCloudProfile();
  }
  function paintPhoto(image, url) {
    if (!url) {
      image.hidden = true;
      image.removeAttribute('src');
    } else if (url !== image.getAttribute('src')) {
      image.hidden = true;
      image.src = url;
    }
  }
  for (const image of [photo,preview]) {
    image.addEventListener('load', () => { image.hidden = !image.hasAttribute('src'); });
    image.addEventListener('error', () => { image.hidden = true; });
  }
  refreshButton.addEventListener('click', () => {
    if (hasDraft() && !confirm('Remplacer ta saisie par le profil enregistré dans le cloud ?')) return;
    loadCloudProfile(true,true);
  });
  $('syncNowBtn').addEventListener('click', () => loadCloudProfile(true));
  recoverButton.addEventListener('click', () => {
    try {
      const saved = localStorage.getItem(recoveryKey(editorKey));
      if (!validPhoto(saved)) return;
      recoveredPhoto = saved;
      fileInput.value = '';
      removeInput.checked = false;
      paintPhoto(preview,saved);
      feedback.textContent = 'Photo récupérée. Enregistre le profil pour l’envoyer.';
    } catch { feedback.textContent = 'La photo locale est indisponible.'; }
  });
  const observer = new MutationObserver(refresh);
  observer.observe(label, {attributes:true, attributeFilter:['data-sync'], childList:true});
  observer.observe($('accountName'), {childList:true});
  addEventListener('online', () => { refresh(); if (!editor.open) loadCloudProfile(true); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !editor.open) loadCloudProfile(true);
  });
  editor.addEventListener('toggle', () => { if (editor.open) loadCloudProfile(true); });
  addEventListener('offline', refresh);
  addEventListener('storage', e => { if (!e.key || e.key === 'setupTracker.syncConfig' || e.key.startsWith(prefix)) refresh(); });
  refresh();

  async function resizePhoto(file) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
      throw new Error('Choisis une image JPEG, PNG ou WebP de 10 Mo maximum.');
    }
    try {
      const source = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = source;
      });
      const width = Math.min(image.naturalWidth, image.naturalHeight);
      if (!width) throw new Error('Image vide');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = Math.min(width, 256);
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, (image.naturalWidth-width)/2, (image.naturalHeight-width)/2,
        width, width, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.7, 0.5]) {
        const jpeg = canvas.toDataURL('image/jpeg',quality);
        if (validPhoto(jpeg)) return jpeg;
      }
      throw new Error('Photo trop volumineuse');
    } catch {
      throw new Error('Cette image ne peut pas être ouverte.');
    }
  }

  fileInput.addEventListener('change', () => { if (fileInput.files.length) removeInput.checked = false; });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const key = editorKey;
    const raw = editorValue;
    const name = nameInput.value.trim();
    const file = fileInput.files[0];
    const remove = removeInput.checked;
    saving = $('profileSave').disabled = $('profileReset').disabled = true;
    try {
      let previousPhoto;
      try { previousPhoto = JSON.parse(raw)?.photo; } catch { /* Entrée locale illisible. */ }
      const photo = file ? await resizePhoto(file) : remove ? '' : recoveredPhoto || previousPhoto || '';
      if (key !== profileKey(session()) || raw !== localStorage.getItem(key)) {
        refresh();
        feedback.textContent = 'Le profil a changé. Vérifie les réglages avant de réessayer.';
        return;
      }
      await persistProfile(key,name,photo);
      form.reset();
      editorKey = undefined;
      refresh();
      feedback.textContent = 'Profil enregistré.';
    } catch (error) {
      feedback.textContent = error.name === 'QuotaExceededError'
        ? 'Stockage insuffisant. Le profil précédent est conservé.' : error.message;
    } finally {
      saving = $('profileSave').disabled = $('profileReset').disabled = false;
      if (!snapshot && cloudStatus.textContent === 'Profil synchronisé.') loadCloudProfile(true);
    }
  });
  $('profileReset').addEventListener('click', async () => {
    saving = $('profileSave').disabled = $('profileReset').disabled = true;
    try {
      await persistProfile(profileKey(session()),'','');
      editorKey = undefined;
      refresh();
      feedback.textContent = 'Profil par défaut rétabli.';
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      saving = $('profileSave').disabled = $('profileReset').disabled = false;
      if (!snapshot && cloudStatus.textContent === 'Profil synchronisé.') loadCloudProfile(true);
    }
  });

  function focusSection(title) {
    requestAnimationFrame(() => {
      const modal = title.closest('.modal');
      const top = modal.querySelector('.modal-header').getBoundingClientRect().bottom;
      modal.scrollTop += title.getBoundingClientRect().top - top - 18;
      title.focus({preventScroll:true});
    });
  }
  button.addEventListener('click', () => {
    $('settingsBtn').click();
    focusSection($('cloudTitle'));
  });
  for (const id of ['trashShortcut','appShortcut']) {
    $(id).addEventListener('click', () => focusSection($($(id).getAttribute('aria-controls')).querySelector('h2')));
  }
}
