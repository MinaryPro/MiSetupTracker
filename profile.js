// Le profil reflète la session existante sans ouvrir de deuxième flux Firebase.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const button = $('profileBtn');
  const photo = $('profilePhoto');
  const label = $('syncStatusLabel');
  const labels = {
    local:'Sur cet appareil', pending:'En attente', synced:'Synchronisé',
    offline:'Hors ligne', error:'Erreur cloud', paused:'En pause'
  };
  function refresh() {
    let cfg;
    try { cfg = JSON.parse(localStorage.getItem('setupTracker.syncConfig')); }
    catch { cfg = null; }
    const active = Boolean(cfg?.enabled && cfg.uid && cfg.refreshToken);
    const kind = label.dataset.sync;
    const state = !navigator.onLine ? 'offline' : kind === 'error' ? 'error' :
      !active ? 'local' : Object.hasOwn(labels, kind) ? kind : 'pending';
    const name = active ? cfg.displayName || 'Mon compte' : 'Mode local';
    $('profileName').textContent = name;
    $('profileGuest').toggleAttribute('hidden',active);
    $('profileInitials').hidden = !active;
    $('profileInitials').textContent = active ? name.trim().split(/\s+/).slice(0,2)
      .map(word => Array.from(word)[0]).join('').toUpperCase() : '';
    const url = active && cfg.google && /^https:\/\/(?:[a-z0-9-]+\.)+googleusercontent\.com\//i.test(cfg.photoURL || '')
      ? cfg.photoURL : '';
    if (!url) {
      photo.hidden = true;
      photo.removeAttribute('src');
    } else if (url !== photo.getAttribute('src')) {
      photo.hidden = true;
      photo.src = url;
    }
    button.dataset.sync = state;
    if ($('profileStatus').textContent !== labels[state]) $('profileStatus').textContent = labels[state];
    button.setAttribute('aria-label', name + ' · ' + labels[state] + ' · Ouvrir les réglages du cloud');
    button.title = button.getAttribute('aria-label');
  }
  photo.addEventListener('load', () => { photo.hidden = !photo.hasAttribute('src'); });
  photo.addEventListener('error', () => { photo.hidden = true; });
  const observer = new MutationObserver(refresh);
  observer.observe(label, {attributes:true, attributeFilter:['data-sync'], childList:true});
  observer.observe($('accountName'), {childList:true});
  addEventListener('online', refresh);
  addEventListener('offline', refresh);
  addEventListener('storage', e => { if (!e.key || e.key === 'setupTracker.syncConfig') refresh(); });
  refresh();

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
})();
