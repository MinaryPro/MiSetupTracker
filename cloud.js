'use strict';

// Un seul flux et une seule opération de comparaison/écriture à la fois.
// Le format RTDB reste /users/<uid>/setupTracker = {state, updatedAt}.
function createCloud({storage, replace, editing, showToast, onAccountChange}) {
  const SYNC_CONFIG_KEY = 'setupTracker.syncConfig';
  const byId = id => document.getElementById(id);
  const conflict = byId('syncConflict');
  let session = null;
  let syncEnabled = false;

  function loadSyncConfig(){
    try{ return JSON.parse(localStorage.getItem(SYNC_CONFIG_KEY) || 'null'); }catch(e){ return null; }
  }
  function hashStr(s){
    var h = 5381;
    for(var i=0;i<s.length;i++){ h = ((h << 5) + h + s.charCodeAt(i)) | 0; }
    return String(h);
  }
  function friendlyErr(err){
    var m = (err && err.message) || '';
    if(err && (err.name === 'TypeError' || m === 'Failed to fetch' || m === 'Load failed')) return 'connexion impossible (hors ligne ?)';
    return m || 'échec de connexion';
  }

  function updateSyncStatusUI(kind, ts, msg){
    var label = document.getElementById('syncStatusLabel');
    if(!label) return;
    label.dataset.sync = kind;
    if(kind === 'connected'){
      label.textContent = 'Connexion au cloud…';
      label.style.color = 'var(--accent)';
    } else if(kind === 'synced'){
      var d = ts ? new Date(ts) : new Date();
      label.textContent = 'Sauvegardé à ' + d.toLocaleTimeString('fr-FR', {hour:'2-digit', minute:'2-digit'});
      label.style.color = 'var(--green)';
    } else if(kind === 'error'){
      label.textContent = 'Erreur : ' + (msg || 'échec de connexion');
      label.style.color = 'var(--red)';
    } else {
      label.textContent = 'Non connecté';
      label.style.color = 'var(--text-tertiary)';
    }
  }
  function saveSyncConfig(cfg) {
    try { localStorage.setItem(SYNC_CONFIG_KEY, JSON.stringify(cfg)); }
    catch { throw new Error('Impossible de sauvegarder la session sur cet appareil.'); }
  }

  function normalizeRtdbUrl(value) {
    try {
      const url = new URL(value.trim().replace(/[\u200B-\u200D\uFEFF\u00A0]/g, ''));
      if (url.protocol === 'https:' && !url.port && !url.username && !url.password &&
          /^([a-z0-9-]+\.)+(firebaseio\.com|firebasedatabase\.app)$/i.test(url.hostname)) return url.origin;
    } catch {}
    return null;
  }

  // ----- authentification (API REST Firebase Auth, sans SDK) -----
  var AUTH_ERRORS = [
    ['EMAIL_EXISTS', 'Un compte existe déjà avec cet e-mail : utilise « Se connecter ».'],
    ['INVALID_LOGIN_CREDENTIALS', 'E-mail ou mot de passe incorrect.'],
    ['INVALID_PASSWORD', 'E-mail ou mot de passe incorrect.'],
    ['EMAIL_NOT_FOUND', 'E-mail ou mot de passe incorrect.'],
    ['WEAK_PASSWORD', 'Mot de passe trop court (6 caractères minimum).'],
    ['INVALID_EMAIL', 'Adresse e-mail invalide.'],
    ['MISSING_PASSWORD', 'Saisis un mot de passe.'],
    ['USER_DISABLED', 'Ce compte a été désactivé.'],
    ['TOO_MANY_ATTEMPTS', 'Trop de tentatives : réessaie dans quelques minutes.'],
    ['OPERATION_NOT_ALLOWED', "La connexion par e-mail/mot de passe n'est pas activée (Firebase → Authentication → Sign-in method)."],
    ['SIGNUP_NOT_ALLOWED', "La création de compte est désactivée dans ce projet Firebase."],
    ['API key not valid', "Clé API Web invalide."],
    ['API_KEY_INVALID', "Clé API Web invalide."]
  ];
  function authErrorMessage(code){
    code = String(code || '');
    for(var i=0;i<AUTH_ERRORS.length;i++){
      if(code.indexOf(AUTH_ERRORS[i][0]) !== -1) return AUTH_ERRORS[i][1];
    }
    return "Échec de l'authentification" + (code ? ' (' + code + ')' : '') + '.';
  }

  function authRequest(kind, apiKey, email, password){
    return fetch('https://identitytoolkit.googleapis.com/v1/accounts:' + kind + '?key=' + encodeURIComponent(apiKey), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email, password: password, returnSecureToken: true })
    }).then(function(res){
      return res.json().then(function(j){
        if(!res.ok) throw new Error(authErrorMessage(j && j.error && j.error.message));
        return j;
      });
    });
  }

  function disconnect() {
    stopSync();
    google.clear();
    history.length = 0;
    reportField.value = '';
    const old = loadSyncConfig() || {};
    const {email, apiKey, baseUrl, projectId} = old;
    saveSyncConfig({enabled:false, email, apiKey, baseUrl, projectId});
    refreshSyncSettingsUI();
  }

  function stopSync() {
    syncEnabled = false;
    if (!session) return;
    session.abort.abort();
    session.stream?.close();
    clearTimeout(session.timer);
    clearTimeout(session.retry);
    clearTimeout(session.renew);
    if (conflict.open) conflict.close('cancel');
    session = null;
  }

  function active(s) {
    if (s !== session) return false;
    const cfg = loadSyncConfig();
    if (cfg?.enabled && cfg.uid === s.uid && cfg.baseUrl === s.baseUrl) return true;
    stopSync();
    refreshSyncSettingsUI();
    return false;
  }

  function status(message, kind='pending') {
    const label = byId('syncStatusLabel');
    label.dataset.sync = kind;
    label.textContent = message;
    label.style.color = 'var(--accent)';
  }

  function report(s, err) {
    if (!active(s)) return;
    if (err.expired) disconnect();
    updateSyncStatusUI('error', null, friendlyErr(err));
    if (err.transient || err instanceof TypeError) reconnect(s);
  }

  async function getToken(s) {
    const cfg = loadSyncConfig();
    if (cfg.idToken && cfg.expiresAt - Date.now() > 120000) return cfg;
    if (s.refresh) return s.refresh;
    s.refresh = (async () => {
      const response = await fetch('https://securetoken.googleapis.com/v1/token?key=' + encodeURIComponent(cfg.apiKey), {
        method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'},
        body:'grant_type=refresh_token&refresh_token=' + encodeURIComponent(cfg.refreshToken),
        signal:s.abort.signal
      });
      record('Session',response.status,response.ok?'renouvelée':'renouvellement refusé');
      const json = await response.json();
      if (!active(s)) return null;
      if (!response.ok || !json.id_token || (json.user_id && json.user_id !== cfg.uid)) {
        const expired = response.status === 400 || response.status === 401;
        throw Object.assign(new Error(expired ? 'Session expirée. Reconnecte-toi.' : 'Renouvellement impossible.'), {expired, transient:!expired});
      }
      const fresh = loadSyncConfig();
      fresh.idToken = json.id_token;
      fresh.refreshToken = json.refresh_token || cfg.refreshToken;
      fresh.expiresAt = Date.now() + Number(json.expires_in || 3600) * 1000;
      saveSyncConfig(fresh);
      return fresh;
    })().finally(() => { s.refresh = null; });
    return s.refresh;
  }

  function userNodeUrl(cfg) {
    return normalizeRtdbUrl(cfg.baseUrl) + '/users/' + encodeURIComponent(cfg.uid) +
      '/setupTracker.json?auth=' + encodeURIComponent(cfg.idToken);
  }

  // Rapport en mémoire uniquement. Les messages du serveur, les données,
  // les URL, les révisions brutes et les identifiants restent hors du rapport.
  const history = [];
  const reportField = byId('syncReport');
  function paintReport() {
    const installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
    const cfg = loadSyncConfig();
    const local = !storage.current() ? 'à vérifier' : !cfg?.enabled ? 'local' :
      storage.raw === null ? 'absent' : cfg.lastHash === hashStr(storage.text) ? 'synchronisé' : 'à synchroniser';
    reportField.value = [
      'MiSetupTracker ' + byId('appVersion').textContent + ' · Firebase RTDB',
      (installed ? 'PWA' : 'Navigateur') + ' · ' + (navigator.onLine ? 'en ligne' : 'hors ligne'),
      'Service worker : ' + (navigator.serviceWorker?.controller ? 'actif' : 'non contrôlé'),
      'Session : ' + (cfg?.enabled ? 'active' : 'inactive') + ' · Inventaire : ' + local,
      'Événements récents (UTC)',
      ...history
    ].join('\n');
  }
  function record(stage, code, info) {
    const http = Number.isInteger(code) && code >= 100 && code <= 599 ? ' HTTP ' + code : '';
    history.push(new Date().toISOString().slice(11,19) + ' ' + stage + http + ' · ' + info);
    if (history.length > 10) history.shift();
    if (code >= 400 || byId('syncDiagnostics').open) paintReport();
  }
  byId('syncDiagnostics').addEventListener('toggle',paintReport);
  byId('copySyncReport').onclick = async () => {
    paintReport();
    try {
      await navigator.clipboard.writeText(reportField.value);
      byId('syncCopyStatus').textContent = 'Rapport copié.';
    } catch {
      reportField.focus();
      reportField.select();
      reportField.setSelectionRange(0,reportField.value.length);
      byId('syncCopyStatus').textContent = 'Copie automatique indisponible. Copie le texte sélectionné.';
    }
  };

  function revision(value, empty) {
    if (!value) return 'ETag absent';
    if ((empty && value === 'null_etag') || /^"[\x21\x23-\x7e]+"$/.test(value)) return 'ETag valide';
    // Firebase peut transmettre la révision comme un jeton Base64 non cité.
    if (/^[A-Za-z0-9+/_-]{8,}={0,2}$/.test(value) && value !== 'null_etag') return 'ETag valide · non cité';
    return 'ETag invalide';
  }

  async function databaseRequest(s, method, url, options, activity = method) {
    const controller = new AbortController();
    const stop = () => controller.abort();
    s.abort.signal.addEventListener('abort',stop,{once:true});
    const timer = setTimeout(stop,30000);
    try {
      const response = await fetch(url,{...options,method,signal:controller.signal});
      const code = response.status;
      if (!response.ok) {
        const reason = ({400:'requête refusée',401:'authentification refusée',403:'accès refusé',
          412:'conflit de révision'})[code] || 'échec serveur';
        record(activity,code,reason + (method === 'PUT' ? ' · If-Match envoyé' : ''));
        if (code === 412 && method === 'PUT') return {conflict:true};
        if (code === 401 && active(s)) saveSyncConfig({...loadSyncConfig(),expiresAt:0});
        throw Object.assign(new Error(method+' HTTP '+code+' · '+reason+'.'),{transient:code>=500});
      }
      if (method === 'PUT') {
        record(activity,code,'If-Match accepté · '+revision(response.headers.get('ETag'),false));
        // La réponse normale peut contenir tout l’inventaire. Pas de second décodage.
        return {conflict:false};
      }
      const remote = await response.json();
      const etag = response.headers.get('ETag');
      record(activity,code,revision(etag,remote===null));
      return {remote,etag};
    } catch (err) {
      if (controller.signal.aborted) {
        if (active(s)) record(activity,null,'délai dépassé');
        throw Object.assign(new Error('Délai de synchronisation dépassé.'),{transient:true});
      }
      if (err instanceof TypeError) record(activity,null,'réseau interrompu');
      if (err instanceof SyntaxError) {
        record(activity,null,'réponse illisible');
        throw new Error('Réponse Firebase illisible.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
      s.abort.signal.removeEventListener('abort',stop);
    }
  }

  function acknowledge(s, text, updatedAt) {
    if (!active(s)) return;
    const cfg = loadSyncConfig();
    cfg.lastHash = hashStr(text);
    cfg.remoteHash = hashStr(comparable(JSON.parse(text)));
    s.conflict = false;
    cfg.lastRemoteAt = updatedAt;
    saveSyncConfig(cfg);
    s.unconfirmed = null;
    if (storage.text === text) updateSyncStatusUI('synced', updatedAt);
    else schedule(s, 0);
  }

  // Après une réponse perdue, RTDB peut renvoyer les mêmes données avec des
  // clés réordonnées et sans les champs nuls ni les collections vides.
  function comparable(data) {
    function clean(value) {
      if (value === null || typeof value !== 'object') return value;
      if (Array.isArray(value)) return value.length ? value.map(clean) : null;
      const entries = Object.keys(value).sort().map(key => [key, clean(value[key])])
        .filter(([,v]) => v !== null);
      return entries.length ? Object.fromEntries(entries) : null;
    }
    return JSON.stringify(clean(data));
  }

  function choose(remote, local) {
    byId('syncDetails').textContent = 'Cet appareil contient ' + JSON.parse(local).items.length +
      ' fiche(s). Le cloud en contient ' + remote.state.items.length + ' au ' +
      new Date(remote.updatedAt).toLocaleString('fr-FR') + '. Choisis la copie à conserver sur les deux appareils.';
    conflict.returnValue = 'cancel';
    return new Promise(resolve => {
      conflict.addEventListener('close', () => resolve(conflict.returnValue), {once:true});
      conflict.showModal();
    });
  }

  // Un événement pendant une édition est relu après fermeture, jamais appliqué à la fiche ouverte.
  function schedule(s, delay = 700, kind = 'check', event) {
    if (!s || s !== session || s.paused) return;
    if (s.pending?.kind !== 'restore') s.pending = {kind, event};
    clearTimeout(s.timer);
    s.timer = setTimeout(() => drain(s), delay);
  }

  async function drain(s) {
    if (!active(s) || s.busy || !s.pending || s.paused) return;
    if (editing()) {
      status('Synchronisation après la modification…');
      s.timer = setTimeout(() => drain(s), 600);
      return;
    }
    const task = s.pending;
    s.pending = null;
    s.busy = true;
    try {
      if (!storage.current()) throw new Error('Copie modifiée dans un autre onglet. Recharge cette page.');
      await reconcile(s, task);
    } catch (err) { report(s, err); }
    finally {
      s.busy = false;
      if (session === s && s.pending && !s.paused) {
        clearTimeout(s.timer);
        s.timer = setTimeout(() => drain(s), 100);
      }
    }
  }

  async function reconcile(s, {kind, event}) {
    const cfg = await getToken(s);
    if (!active(s)) return;
    const url = userNodeUrl(cfg);

    let remote = event, etag;
    const restoring = kind === 'restore';
    const local = storage.text;
    const missing = storage.raw === null;
    const changed = hashStr(local) !== cfg.lastHash;
    // Un événement SSE complet suffit en lecture. Avant une écriture, obtenir la révision serveur.
    if (s.conflict || remote === undefined || (changed && !missing) || remote === null) {
      ({remote,etag} = await databaseRequest(s,'GET',url,{headers:{'X-Firebase-ETag':'true'},cache:'no-store'}));
    }
    if (!active(s)) return;
    if (local !== storage.text || editing() || !storage.current()) return schedule(s, 150, kind);
    if (remote !== null) {
      if (!Number.isFinite(remote.updatedAt)) throw new Error('Version cloud invalide. Copie locale conservée.');
      remote.state = storage.normalize(remote.state, true);
    }
    if (restoring && !remote) return alert('Aucune sauvegarde disponible.');
    // Au changement de compte, ne jamais envoyer silencieusement l’inventaire
    // de l’ancien utilisateur vers un espace Google vide.
    if (!remote && !missing && ((cfg.google && cfg.lastHash == null) || cfg.lastRemoteAt != null || s.conflict) &&
        !confirm('Ce compte (' + cfg.email + ') ne contient aucun inventaire. Envoyer la copie de cet appareil vers ce compte ?')) {
      s.paused = true;
      status('En pause. Choisis « Synchroniser » pour reprendre.', 'paused');
      return;
    }
    if (!restoring && remote && cfg.google && !missing && cfg.lastHash == null &&
        comparable(remote.state) === comparable(JSON.parse(local))) {
      acknowledge(s, local, remote.updatedAt);
      return;
    }
    if (!restoring && remote && !missing && s.unconfirmed?.ts === remote.updatedAt &&
        comparable(remote.state) === comparable(JSON.parse(s.unconfirmed.text))) {
      acknowledge(s, s.unconfirmed.text, remote.updatedAt);
      return;
    }
    // Deux appareils peuvent enregistrer des copies différentes à la même milliseconde.
    const differs = remote && (s.conflict || remote.updatedAt !== cfg.lastRemoteAt ||
      (cfg.remoteHash && hashStr(comparable(remote.state)) !== cfg.remoteHash));
    if (s.conflict && remote && comparable(remote.state) === comparable(JSON.parse(local))) {
      acknowledge(s,local,remote.updatedAt);
      return;
    }
    if (!restoring && !missing && remote && !differs && !changed) {
      updateSyncStatusUI('synced', remote.updatedAt);
      return;
    }
    let useCloud = false;
    if (restoring) {
      useCloud = confirm('Restaurer ' + remote.state.items.length + ' fiche(s) du cloud sur cet appareil ? Une copie locale sera conservée.');
      if (!useCloud) return;
    } else if (missing && remote) {
      // Une clé supprimée par le navigateur ne constitue jamais une suppression volontaire.
      useCloud = true;
    } else if (differs) {
      if (!changed && !s.conflict) useCloud = true;
      else {
        const choice = await choose(remote, local);
        if (!active(s)) return;
        if (choice !== 'cloud' && choice !== 'local') {
          s.paused = true;
          status('En pause. Choisis « Synchroniser » pour reprendre.', 'paused');
          return;
        }
        useCloud = choice === 'cloud';
      }
    }
    if (local !== storage.text || editing() || !storage.current()) return schedule(s, 150, kind);
    if (useCloud) {
      await replace(remote.state, false, () => active(s) && !editing() && !s.pending);
      if (!active(s)) return;
      acknowledge(s, storage.text, remote.updatedAt);
      if (restoring) showToast('Données restaurées');
      return;
    }
    const tagStatus = revision(etag,remote===null);
    if (!tagStatus.startsWith('ETag valide')) {
      paintReport();
      throw new Error('Révision cloud indisponible (' + tagStatus + '). Envoi suspendu.');
    }
    const ts = Math.max(Date.now(), (remote?.updatedAt || 0) + 1);
    status('Enregistrement dans le cloud…');
    s.unconfirmed = {ts, text:local};
    const response = await databaseRequest(s,'PUT',url,{
      headers:{'Content-Type':'application/json','If-Match':etag},
      body:'{"state":' + local + ',"updatedAt":' + ts + '}'
    });
    if (!active(s)) return;
    s.unconfirmed = null;
    if (response.conflict) {
      // Une seule relecture. Une nouvelle écriture nécessite un choix explicite.
      s.conflict = true;
      return schedule(s, 100);
    }
    acknowledge(s, local, ts);
  }

  function reconnect(s) {
    if (!active(s)) return;
    s.stream?.close();
    s.stream = null;
    clearTimeout(s.retry);
    clearTimeout(s.renew);
    if (!navigator.onLine) { status('Hors ligne · données sur cet appareil'); return; }
    s.retry = setTimeout(() => openStream(s), s.delay);
    s.delay = Math.min(60000, s.delay * 2);
  }

  async function openStream(s) {
    if (!active(s)) return;
    clearTimeout(s.retry);
    clearTimeout(s.renew);
    s.stream?.close();
    s.stream = null;
    const attempt = ++s.attempt;
    try {
      const cfg = await getToken(s);
      if (!active(s) || attempt !== s.attempt) return;
      const stream = s.stream = new EventSource(userNodeUrl(cfg));
      const live = () => s === session && s.stream === stream;
      stream.addEventListener('put', e => {
        if (!live()) return;
        s.delay = 2500;
        try {
          const message = JSON.parse(e.data);
          schedule(s, 0, 'check', message.path === '/' ? message.data : undefined);
        } catch { schedule(s, 0); }
      });
      stream.addEventListener('patch', () => { if (live()) schedule(s, 0); });
      stream.addEventListener('auth_revoked', () => {
        if (!live()) return;
        const old = loadSyncConfig();
        old.expiresAt = 0;
        saveSyncConfig(old);
        reconnect(s);
      });
      stream.addEventListener('cancel', () => {
        if (!live()) return;
        stream.close();
        updateSyncStatusUI('error', null, 'Accès refusé par la base Firebase.');
      });
      stream.onerror = () => {
        if (!live()) return;
        record('Flux',null,'interrompu');
        status('Connexion interrompue · nouvelle tentative…');
        reconnect(s);
      };
      s.renew = setTimeout(() => openStream(s), Math.max(60000, cfg.expiresAt - Date.now() - 90000));
    } catch (err) { report(s, err); }
  }

  function startSync() {
    stopSync();
    const cfg = loadSyncConfig();
    if (!cfg?.enabled || !cfg.refreshToken || !cfg.uid || storage.locked) return;
    if (!normalizeRtdbUrl(cfg.baseUrl)) return updateSyncStatusUI('error', null, 'URL Firebase invalide.');
    syncEnabled = true;
    session = {uid:cfg.uid, baseUrl:cfg.baseUrl, abort:new AbortController(), delay:2500, attempt:0};
    updateSyncStatusUI('connected');
    openStream(session);
  }

  function refreshSyncSettingsUI(){
    var cfg = loadSyncConfig();
    var loggedIn = !!(cfg && cfg.enabled && cfg.refreshToken);
    var loginBox = document.getElementById('syncLoginBox');
    var accountBox = document.getElementById('syncAccountBox');
    if(loginBox) loginBox.style.display = loggedIn ? 'none' : '';
    if(accountBox) accountBox.style.display = loggedIn ? '' : 'none';
    if(loggedIn){
      var em = document.getElementById('syncAccountEmail');
      if(em) em.textContent = cfg.email || '';
    } else if(cfg){
      var urlField = document.getElementById('syncDbUrl');
      var keyField = document.getElementById('syncApiKey');
      var mailField = document.getElementById('syncEmail');
      if(urlField && !urlField.value) urlField.value = cfg.baseUrl || '';
      if(keyField && !keyField.value) keyField.value = cfg.apiKey || '';
      if(mailField && !mailField.value) mailField.value = cfg.email || '';
    }
    if(!loggedIn && !syncEnabled) updateSyncStatusUI('signedout');
    google.paint();
    onAccountChange?.();
  }
  const google = createGooglePanel({
    read:loadSyncConfig, normalizeUrl:normalizeRtdbUrl,
    connect(credentials, linking) {
      const current = loadSyncConfig();
      if (linking && (current?.uid !== credentials.uid || current?.baseUrl !== credentials.baseUrl)) {
        throw new Error('Session différente. Association interrompue.');
      }
      saveSyncConfig(linking ? {...current,...credentials} : credentials);
      byId('syncPassword').value = '';
      refreshSyncSettingsUI();
      // Garder le flux, la comparaison et les éventuels changements en attente
      // lors d’une association sur le même compte.
      if (!linking || !session) startSync();
    }
  });

  // Un accès par mot de passe peut appartenir à un compte déjà associé.
  async function checkProvider(s) {
    if (!s || !active(s)) return;
    const cfg = await getToken(s);
    if (!active(s)) return;
    const res = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(cfg.apiKey), {
      method:'POST', headers:{'Content-Type':'application/json'}, signal:s.abort.signal,
      body:JSON.stringify({idToken:cfg.idToken})
    });
    if (!res.ok) {record('Profil',res.status,'lecture refusée');return;}
    const user = (await res.json()).users?.[0];
    if (!active(s) || user?.localId !== s.uid) return;
    const profile = user.providerUserInfo?.find(p=>p.providerId==='google.com');
    if (!profile || google.busy()) return;
    saveSyncConfig({...loadSyncConfig(),google:true,displayName:profile.displayName || user.displayName || '',
      photoURL:profile.photoUrl || user.photoUrl || ''});
    google.paint();
  }
  byId('settingsBtn').addEventListener('click', () => {
    if (session && !loadSyncConfig()?.google && navigator.onLine) checkProvider(session).catch(()=>{});
  });
  // ---------- sauvegarde cloud : UI ----------
  function doAuth(mode){
    if (google.busy()) return;
    var baseUrl = normalizeRtdbUrl(document.getElementById('syncDbUrl').value);
    var apiKey = document.getElementById('syncApiKey').value.replace(/["'\s]/g, '');
    var email = document.getElementById('syncEmail').value.trim();
    var password = document.getElementById('syncPassword').value;
    if(!baseUrl){ alert("URL invalide. Colle l'URL de ta Realtime Database, du type https://ton-projet-default-rtdb.europe-west1.firebasedatabase.app"); return; }
    if(!apiKey){ alert("Colle la clé API Web de ton projet Firebase (Paramètres du projet → Général)."); return; }
    if(!email || !password){ alert('Saisis ton e-mail et ton mot de passe.'); return; }
    if(typeof EventSource === 'undefined'){ alert("Ton navigateur ne supporte pas la synchronisation en temps réel."); return; }

    var btnIn = document.getElementById('syncSignInBtn');
    var btnUp = document.getElementById('syncSignUpBtn');
    btnIn.disabled = true; btnUp.disabled = true;
    byId('googleLogin').disabled = true;
    updateSyncStatusUI('connected');
    authRequest(mode, apiKey, email, password).then(function(j){
      var old = loadSyncConfig();
      var sameAccount = old && old.uid === j.localId && old.baseUrl === baseUrl;
      saveSyncConfig({
        enabled: true, baseUrl: baseUrl, apiKey: apiKey, projectId:byId('syncProjectId').value.trim(),
        email: j.email || email, uid: j.localId,
        idToken: j.idToken, refreshToken: j.refreshToken,
        expiresAt: Date.now() + Number(j.expiresIn || 3600) * 1000,
        lastHash: sameAccount ? old.lastHash : undefined,
        lastRemoteAt: sameAccount ? old.lastRemoteAt : undefined
      });
      document.getElementById('syncPassword').value = '';
      refreshSyncSettingsUI();
      startSync();
      checkProvider(session).catch(()=>{});
    }).catch(function(err){
      updateSyncStatusUI('error', null, friendlyErr(err));
    }).then(function(){
      btnIn.disabled = false; btnUp.disabled = false;
      byId('googleLogin').disabled = false;
    });
  }
  document.getElementById('syncSignInBtn').addEventListener('click', function(){ doAuth('signInWithPassword'); });
  document.getElementById('syncSignUpBtn').addEventListener('click', function(){ doAuth('signUp'); });
  byId('syncSignOutBtn').addEventListener('click', () => {
    disconnect();
    showToast('Déconnecté');
  });
  async function accountProfile(update) {
    const s = session;
    if (!s || !active(s)) throw new Error('Reconnecte-toi pour synchroniser le profil.');
    const cfg = await getToken(s);
    if (!active(s)) throw new Error('Le compte a changé.');
    const url = userNodeUrl(cfg).replace('/setupTracker.json?', '/setupTrackerProfile.json?');
    if (!update) return databaseRequest(s,'GET',url,{headers:{'X-Firebase-ETag':'true'},cache:'no-store'},'Profil GET');
    if (!revision(update.etag,update.empty).startsWith('ETag valide')) throw new Error('Révision du profil indisponible.');
    return databaseRequest(s,'PUT',url,{
      headers:{'Content-Type':'application/json','If-Match':update.etag},
      body:JSON.stringify(update.profile)
    },'Profil PUT');
  }
  function manual(kind) {
    if (!session) startSync();
    if (!session) return;
    session.paused = false;
    schedule(session, 0, kind);
  }
  byId('syncNowBtn').textContent = 'Synchroniser';
  byId('syncNowBtn').addEventListener('click', () => manual('check'));
  byId('syncRestoreBtn').addEventListener('click', () => manual('restore'));
  window.addEventListener('online', () => {
    if (!session || session.paused) return;
    status('Reconnexion au cloud…');
    openStream(session);
  });
  window.addEventListener('storage', e => {
    if (e.key !== SYNC_CONFIG_KEY && e.key !== null) return;
    if (session && !active(session)) google.clear();
    refreshSyncSettingsUI();
  });
  refreshSyncSettingsUI();
  startSync();
  return { profile:accountProfile, refresh:refreshSyncSettingsUI, changed() {
    if (!session || session.paused) return;
    status('Enregistré ici · synchronisation en attente');
    schedule(session);
  }};
}
