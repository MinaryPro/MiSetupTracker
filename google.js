'use strict';

// La fenêtre Google et la confirmation du mot de passe utilisent une session
// Firebase temporaire. Le module cloud reste l’unique propriétaire de la session durable.
function createGooglePanel({read, normalizeUrl, connect}) {
  const $ = id => document.getElementById(id);
  const overlay = $('settingsOverlay');
  const panel = document.querySelector('.settings-sec-cloud');
  const root = 'https://www.gstatic.com/firebasejs/13.5.1/';
  const projectPattern = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;
  let modules, loading, instance, challenge, timeout, busy = false, generation = 0;
  let lastProject = '', appNumber = 0;
  const errors = {
    'auth/popup-blocked':'Autorise les fenêtres de connexion pour ce site et réessaie dans le navigateur.',
    'auth/popup-closed-by-user':'Connexion Google annulée.',
    'auth/cancelled-popup-request':'Connexion Google annulée.',
    'auth/operation-not-allowed':'Active Google dans les modes de connexion Firebase.',
    'auth/unauthorized-domain':'Ajoute ' + location.hostname + ' aux domaines autorisés de Firebase Authentication.',
    'auth/invalid-api-key':'Vérifie la clé API Web du projet Firebase.',
    'auth/invalid-credential':'Mot de passe incorrect ou session expirée.',
    'auth/wrong-password':'Mot de passe incorrect.',
    'auth/too-many-requests':'Trop de tentatives. Réessaie plus tard.',
    'auth/credential-already-in-use':'Ce compte Google est déjà associé à un autre compte. Les inventaires restent séparés.',
    'auth/email-already-in-use':'Cette adresse est déjà utilisée par un autre compte. Aucun inventaire fusionné.',
    'auth/provider-already-linked':'Ce compte a déjà un accès Google. Reconnecte-toi avec Google.',
    'auth/account-exists-with-different-credential':'Connecte-toi par e-mail, puis choisis « Associer Google ».',
    'auth/network-request-failed':'Vérifie la connexion Internet avant de réessayer.'
  };

  function tell(text = '', problem = false) {
    $('googleStatus').textContent = text;
    $('googleStatus').hidden = !text;
    $('googleStatus').classList.toggle('problem', problem);
  }

  function guessProject(url) {
    const base = normalizeUrl(url);
    if (!base) return '';
    const candidate = new URL(base).hostname.split('.')[0].replace(/-default-rtdb$/,'');
    return projectPattern.test(candidate) ? candidate : '';
  }

  function config(linking) {
    const cfg = linking ? read() : null;
    const baseUrl = normalizeUrl(cfg ? cfg.baseUrl : $('syncDbUrl').value);
    const apiKey = cfg ? cfg.apiKey : $('syncApiKey').value.replace(/["'\s]/g,'');
    const projectId = (linking ? $('linkProjectId') : $('syncProjectId')).value.trim() || guessProject(baseUrl);
    if (!baseUrl || !apiKey || !projectPattern.test(projectId)) {
      throw new Error('Vérifie l’URL, la clé Web et l’ID du projet Firebase dans les réglages.');
    }
    return {baseUrl, apiKey, projectId};
  }

  function projectChanged() {
    const next = guessProject($('syncDbUrl').value);
    const field = $('syncProjectId');
    if (!field.value || field.value === lastProject) field.value = next;
    lastProject = next;
  }
  $('syncDbUrl').addEventListener('input', projectChanged);

  function paint() {
    const cfg = read();
    const connected = !!(cfg?.enabled && cfg.uid && cfg.refreshToken);
    if (!connected) {
      if (cfg?.projectId && !$('syncProjectId').value) $('syncProjectId').value = cfg.projectId;
      projectChanged();
    }
    $('accountName').textContent = connected ? (cfg.displayName || 'Mon compte') : '';
    $('googleLinked').hidden = !connected || !cfg.google;
    $('googleLinkArea').hidden = !connected || !!cfg.google;
    const photo = $('accountPhoto');
    const url = connected && cfg.google && /^https:\/\/(?:[a-z0-9-]+\.)+googleusercontent\.com\//i.test(cfg.photoURL || '')
      ? cfg.photoURL : '';
    if (url && overlay.classList.contains('show')) {
      if (photo.getAttribute('src') !== url) {
        photo.hidden = false;
        photo.src = url;
      }
    } else if (!url) {
      photo.hidden = true;
      photo.removeAttribute('src');
    }
  }
  $('accountPhoto').addEventListener('error', () => { $('accountPhoto').hidden = true; });

  function prepare() {
    if (modules || loading || !navigator.onLine || !/^https?:$/.test(location.protocol)) return;
    $('googleLogin').disabled = true;
    $('linkAuthBtn').disabled = true;
    loading = Promise.all([import(root+'firebase-app.js'), import(root+'firebase-auth.js')])
      .then(([app,sdk]) => { modules = {app,sdk}; })
      .catch(() => {
        if (overlay.classList.contains('show')) tell('Google indisponible. Tu peux toujours utiliser ton e-mail.',true);
      }).finally(() => {
        loading = null;
        if (!busy) {
          $('googleLogin').disabled = $('syncSignInBtn').disabled;
          $('linkAuthBtn').disabled = false;
        }
      });
  }

  function authFor(site) {
    if (!navigator.onLine) throw new Error('La connexion Google nécessite Internet.');
    if (!/^https?:$/.test(location.protocol)) throw new Error('Ouvre le site en HTTPS pour utiliser Google.');
    if (!modules) {
      prepare();
      throw new Error('Chargement de Google. Réessaie dans un instant ou utilise ton e-mail.');
    }
    if (!instance || instance.projectId !== site.projectId || instance.apiKey !== site.apiKey) {
      const {app,sdk} = modules;
      if (instance) app.deleteApp(instance.app).catch(()=>{});
      const {apiKey,projectId} = site;
      const client = app.initializeApp({apiKey,projectId,authDomain:projectId+'.firebaseapp.com'},'setup-google-'+(++appNumber));
      const auth = sdk.initializeAuth(client,{persistence:sdk.inMemoryPersistence,popupRedirectResolver:sdk.browserPopupRedirectResolver});
      auth.languageCode = 'fr';
      instance = {auth, app:client, apiKey, projectId};
    }
    return instance.auth;
  }
  function reset() {
    generation++;
    clearTimeout(timeout);
    challenge = null;
    $('linkPassword').value = '';
    $('googleChallenge').hidden = true;
    $('googleVerify').hidden = false;
    $('googleLinkStart').hidden = false;
    $('linkGoogle').hidden = true;
    if (instance) modules.sdk.signOut(instance.auth).catch(()=>{});
  }

  async function run(action) {
    if (busy) return;
    const turn = generation;
    busy = true;
    const controls = panel.querySelectorAll('input,button');
    controls.forEach(el => { el.disabled = true; });
    panel.setAttribute('aria-busy','true');
    tell();
    try { await action(turn); }
    catch (err) {
      if (turn === generation) {
        tell(errors[err.code] || (err.code || err instanceof TypeError ?
          'Connexion Google impossible. Vérifie le projet Firebase et réessaie.' : err.message),true);
      }
    } finally {
      busy = false;
      panel.removeAttribute('aria-busy');
      controls.forEach(el => { el.disabled = false; });
      if (loading) $('googleLogin').disabled = $('linkAuthBtn').disabled = true;
      if (!challenge && instance) await modules.sdk.signOut(instance.auth).catch(()=>{});
      paint();
    }
  }

  $('googleLinkStart').addEventListener('click', () => {
    tell();
    const cfg = read();
    $('linkProjectId').value = cfg?.projectId || guessProject(cfg?.baseUrl);
    $('googleLinkStart').hidden = true;
    $('googleChallenge').hidden = false;
    $('linkPassword').focus();
    prepare();
  });
  $('linkCancel').addEventListener('click', () => { reset(); tell(); $('googleLinkStart').focus(); });
  $('googleVerify').addEventListener('submit', event => {
    event.preventDefault();
    run(async turn => {
      const cfg = read();
      const pwd = $('linkPassword').value;
      $('linkPassword').value = '';
      if (!cfg?.enabled || !cfg.email || !pwd) throw new Error('Confirme ton mot de passe MiSetupTracker.');
      const site = config(true);
      const auth = authFor(site);
      const {user} = await modules.sdk.signInWithEmailAndPassword(auth,cfg.email,pwd);
      if (generation !== turn) return;
      if (user.uid !== cfg.uid || read()?.uid !== cfg.uid) throw new Error('Compte différent. Association interrompue.');
      const {claims} = await user.getIdTokenResult();
      if (generation !== turn) return;
      if (claims.aud !== site.projectId || claims.sub !== cfg.uid) {
        throw new Error('Le projet indiqué ne correspond pas au compte actuel. Vérifie son ID.');
      }
      challenge = {user,site,expires:Date.now()+120000};
      $('googleVerify').hidden = true;
      $('linkGoogle').hidden = false;
      timeout = setTimeout(() => { reset(); tell('Confirmation expirée. Confirme à nouveau ton mot de passe.',true); },120000);
    }).then(() => { if (challenge) $('linkGoogle').focus(); });
  });

  function useGoogle(linking) {
    run(async turn => {
      const original = read();
      const site = config(linking);
      const auth = authFor(site);
      const {sdk} = modules;
      const provider = new sdk.GoogleAuthProvider();
      provider.setCustomParameters({prompt:'select_account'});
      if (linking && (!challenge || challenge.expires < Date.now() ||
          !original?.enabled || original.uid !== challenge.user.uid ||
          site.baseUrl !== challenge.site.baseUrl || site.apiKey !== challenge.site.apiKey)) {
        throw new Error('Confirme de nouveau ton identité avant l’association.');
      }
      if (!linking && original?.enabled) throw new Error('Une session est déjà active. Rouvre les réglages.');
      clearTimeout(timeout);
      // Aucune attente réseau avant l’ouverture, pour garder le geste de l’utilisateur sur Safari.
      const request = linking ? sdk.linkWithPopup(challenge.user,provider) : sdk.signInWithPopup(auth,provider);
      challenge = null;
      const {user} = await request;
      if (turn !== generation) return;
      if (!user?.uid || !user.email || (linking && user.uid !== original.uid)) {
        throw new Error('Compte différent. La session initiale est conservée.');
      }
      const result = await user.getIdTokenResult(true);
      if (turn !== generation) return;
      const latest = read();
      if ((linking && (!latest?.enabled || latest.uid !== user.uid || latest.baseUrl !== site.baseUrl ||
          latest.apiKey !== site.apiKey)) || (!linking && latest?.enabled)) {
        throw new Error('La session a changé. Rouvre les réglages.');
      }
      if (!result.token || !user.refreshToken || result.claims.aud !== site.projectId || result.claims.sub !== user.uid) {
        throw new Error('Vérifie que la clé Web et l’ID correspondent au même projet Firebase.');
      }
      const profile = user.providerData?.find(p => p.providerId === 'google.com');
      connect({...site,enabled:true,uid:user.uid,email:user.email,google:true,
        idToken:result.token,refreshToken:user.refreshToken,expiresAt:Date.parse(result.expirationTime),
        displayName:profile?.displayName || user.displayName || '',photoURL:profile?.photoURL || user.photoURL || ''},linking);
      tell(linking ? 'Google associé. Ton inventaire reste sur le même compte.' : 'Connexion Google réussie.');
    }).finally(() => { if (linking) reset(); });
  }
  $('googleLogin').addEventListener('click', () => useGoogle(false));
  $('linkGoogle').addEventListener('click', () => useGoogle(true));
  const open = () => {
    paint();
    if (!read()?.google) prepare();
  };
  new MutationObserver(() => {
    if (overlay.classList.contains('show')) open();
    else {
      reset();
      $('syncPassword').value = '';
      tell();
    }
  }).observe(overlay,{attributes:true, attributeFilter:['class']});
  window.addEventListener('online', () => { if (overlay.classList.contains('show')) open(); });
  return {paint,clear() { reset(); tell(); }, busy:() => busy};
}
