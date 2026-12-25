/* Coffre de Ratville : déchiffre les maisons de la version en ligne.
   Chaque maison n'est lisible qu'une fois sa clé libérée par drand (minuit, heure de Paris),
   ou avec le code développeur. Les clés obtenues sont gardées dans le navigateur. */
(function () {
  const C = window.CONFIG; if (!C || !C.coffre) return;
  const KEY = 'ratville-cles-v2', DEVK = 'ratville-dev-cles';
  const b64d = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const b64e = (u) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  let cles = {};
  try { cles = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) {}
  try { Object.assign(cles, JSON.parse(sessionStorage.getItem(DEVK) || '{}')); } catch (e) {}
  const garder = (n, k) => { try { const o = JSON.parse(localStorage.getItem(KEY) || '{}'); o[n] = k; localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} };

  async function aesDec(kb64, data) {
    const key = await crypto.subtle.importKey('raw', b64d(kb64), 'AES-GCM', false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, key, data.subarray(12)));
  }
  const enCours = {}, lu = {}, pret = {};
  async function cle(n) {
    if (cles[n]) return cles[n];
    const c = C.coffre[n]; if (!c) throw Error('Maison inconnue');
    if (Date.now() < TLock.heure(c.r)) throw Error('⏳ Cette maison n\'est pas encore prête… patience !');
    let k;
    try { k = await TLock.ouvrir(c.tl); }
    catch (e) { console.warn(e); throw Error('📡 Impossible de récupérer la clé de la maison (connexion internet ?). Réessaie dans un instant.'); }
    cles[n] = k; garder(n, k); return k;
  }
  async function lire(n) {
    if (lu[n]) return;
    const k = await cle(n);
    const cs = JSON.parse(new TextDecoder().decode(await aesDec(k, b64d(C.coffre[n].ct))));
    const i = C.cases.findIndex((x) => x.n === n);
    if (i >= 0 && C.cases[i]._chiffre) C.cases[i] = cs; else if (i < 0) C.cases.push(cs);
    lu[n] = true;
  }
  async function medias(n) {
    const k = cles[n], cs = C.cases.find((x) => x.n === n), todo = [];
    (function walk(o) {
      if (Array.isArray(o)) return o.forEach(walk);
      if (!o || typeof o !== 'object') return;
      if (o.enc && typeof o.src === 'string') todo.push(o);
      Object.values(o).forEach(walk);
    })(cs);
    await Promise.all(todo.map(async (o) => {
      try {
        const res = await fetch(o.src); const data = await aesDec(k, new Uint8Array(await res.arrayBuffer()));
        o.src = URL.createObjectURL(new Blob([data], { type: o.enc })); delete o.enc;
      } catch (e) { console.warn('média illisible', o.src, e); o.src = ''; delete o.enc; }
    }));
  }
  function ouvrir(n) {
    if (pret[n]) return Promise.resolve();
    if (!enCours[n]) enCours[n] = (async () => { await lire(n); await medias(n); pret[n] = true; })().finally(() => { delete enCours[n]; });
    return enCours[n];
  }
  // au démarrage : relire en silence les maisons déjà débloquées (titres pour l'album, indices…)
  const dispo = () => Object.keys(C.coffre).map(Number).filter((n) => cles[n] || Date.now() >= TLock.heure(C.coffre[n].r));
  const prechauffe = () => Promise.all(dispo().map((n) => lire(n).catch(() => {})));
  prechauffe();
  setInterval(prechauffe, 60e3); // la maison du jour se déverrouille à minuit même si le jeu reste ouvert

  // code développeur : déchiffre le coffre qui contient toutes les clés
  async function dev(code) {
    const d = C.dev; if (!d || !d.coffre) return false;
    try {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
      const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: b64d(d.sel), iterations: d.iter, hash: 'SHA-256' }, base, 256));
      const tout = JSON.parse(new TextDecoder().decode(await aesDec(b64e(bits), b64d(d.coffre))));
      Object.assign(cles, tout); try { sessionStorage.setItem(DEVK, JSON.stringify(tout)); } catch (e) {}
      if (tout[1]) garder(1, tout[1]); if (tout.m) garder('m', tout.m); // musiques, cartes, photo de Sharkai : débloquées pour toujours sur ce navigateur
      await toutLire(); return true;
    } catch (e) { return false; }
  }
  const toutLire = () => Promise.all(Object.keys(C.coffre).map(Number).filter((n) => cles[n]).map((n) => lire(n).catch(() => {})));
  const devActif = () => { try { return !!sessionStorage.getItem(DEVK); } catch (e) { return false; } };

  // fichiers hors maisons (bande-son, pochettes) : déchiffrés à la demande
  const urls = {};
  function fichier(rel) {
    const e = C.fichiers && C.fichiers[rel]; if (!e) return Promise.reject(Error('absent'));
    if (!urls[rel]) urls[rel] = (async () => { const k = await cle(e.n); const res = await fetch(e.f); const data = await aesDec(k, new Uint8Array(await res.arrayBuffer())); return URL.createObjectURL(new Blob([data], { type: e.mime })); })().catch((err) => { delete urls[rel]; throw err; });
    return urls[rel];
  }
  // ---- mise en ligne des corrections du mode dev (API GitHub, jeton gardé seulement dans ce navigateur) ----
  const DEPOT = 'meissou/ratville', API = 'https://api.github.com/repos/' + DEPOT + '/contents/';
  async function aesEnc(kb64, bytes) {
    const key = await crypto.subtle.importKey('raw', b64d(kb64), 'AES-GCM', false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
    const out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12); return out;
  }
  const utf8 = (t) => new TextEncoder().encode(t), deUtf8 = (u) => new TextDecoder().decode(u);
  async function gh(jeton, chemin, opts) {
    const r = await fetch(API + chemin + (opts ? '' : '?t=' + Date.now()), Object.assign({ cache: 'no-store' }, opts || {}, { headers: { Authorization: 'Bearer ' + jeton, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } }));
    if (r.status === 404 && !opts) return null;
    if (r.status === 401) throw Error('🔑 Le jeton GitHub est refusé (expiré ou mal copié). Recrée-le.');
    if (r.status === 403 || r.status === 404) throw Error('🔑 Le jeton n\'a pas le droit d\'écrire sur le dépôt ratville (« Contents : Read and write » + dépôt ratville coché).');
    if (r.status === 409) throw Error('Le site a changé pendant l\'envoi, réessaie dans une minute.');
    if (!r.ok) throw Error('GitHub a répondu ' + r.status);
    return r.json();
  }
  async function testerJeton(jeton) {
    const r = await fetch('https://api.github.com/repos/' + DEPOT, { headers: { Authorization: 'Bearer ' + jeton, Accept: 'application/vnd.github+json' } });
    if (!r.ok) return false; const j = await r.json(); return !!(j.permissions && j.permissions.push);
  }
  // corrs : liste [{n,i,champ,avant,apres}] ; appliquer(cas, liste) modifie la maison déchiffrée
  async function publier(jeton, corrs, appliquer) {
    if (!cles.corr) throw Error('Tape d\'abord le code développeur (le coffre n\'est pas ouvert).');
    // 1) le registre chiffré des corrections (pour que Claude les reporte dans la source)
    const fe = await gh(jeton, 'corrections.enc'); let reg = {};
    if (fe) try { JSON.parse(deUtf8(await aesDec(cles.corr, b64d(atob(fe.content.replace(/\n/g, '')).trim())))).forEach(x => { reg[x.n + '|' + x.i + '|' + x.champ] = x; }); } catch (e) { console.warn('registre illisible', e); }
    corrs.forEach(x => { const k = x.n + '|' + x.i + '|' + x.champ; reg[k] = { n: x.n, i: x.i, champ: x.champ, avant: reg[k] ? reg[k].avant : x.avant, apres: x.apres, t: x.t || Date.now() }; });
    const regTxt = b64e(await aesEnc(cles.corr, utf8(JSON.stringify(Object.values(reg)))));
    await gh(jeton, 'corrections.enc', { method: 'PUT', body: JSON.stringify({ message: 'Corrections du mode dev (registre chiffré)', content: btoa(regTxt + '\n'), sha: fe ? fe.sha : undefined }) });
    // 2) les maisons modifiées, rechiffrées avec leur propre clé dans contenu.js
    const fc = await gh(jeton, 'contenu.js'); if (!fc) throw Error('contenu.js introuvable sur le dépôt');
    const txt = deUtf8(b64d(fc.content.replace(/\n/g, ''))), i0 = txt.indexOf('window.CONFIG = ') + 16, i1 = txt.lastIndexOf(';');
    const pub = JSON.parse(txt.slice(i0, i1)); const maisons = [...new Set(corrs.map(x => x.n))];
    for (const m of maisons.filter(m => typeof m !== 'number' && m !== 'paroles')) if (pub[m]) appliquer(pub[m], Object.values(reg).filter(x => x.n === m)); // musée, bouteille : déjà en clair
    if (maisons.includes('paroles')) { // paroles du concert : chiffrées avec la clé de la maison 1
      let P = {}; if (pub.parolesEnc) P = JSON.parse(deUtf8(await aesDec(cles[1], b64d(pub.parolesEnc))));
      Object.values(reg).filter(x => x.n === 'paroles').forEach(x => { const r = x.champ.split('.')[0]; P[r] = P[r] || {}; const ks = x.champ.split('.'), last = ks.pop(); ks.reduce((a, k) => (a[k] = a[k] || {}), P)[last] = JSON.parse(x.apres); });
      pub.parolesEnc = b64e(await aesEnc(cles[1], utf8(JSON.stringify(P))));
    }
    for (const n of maisons.filter(m => typeof m === 'number')) {
      if (!cles[n] || !pub.coffre[n]) throw Error('Clé de la maison ' + n + ' absente');
      const cas = JSON.parse(deUtf8(await aesDec(cles[n], b64d(pub.coffre[n].ct))));
      appliquer(cas, Object.values(reg).filter(x => x.n === n));
      pub.coffre[n].ct = b64e(await aesEnc(cles[n], utf8(JSON.stringify(cas))));
    }
    const neuf = txt.slice(0, i0) + JSON.stringify(pub) + txt.slice(i1);
    await gh(jeton, 'contenu.js', { method: 'PUT', body: JSON.stringify({ message: 'Corrections du mode dev : ' + maisons.map(m => typeof m === 'number' ? 'maison ' + m : m).join(', '), content: b64e(utf8(neuf)), sha: fc.sha }) });
    return maisons;
  }
  async function paroles() { if (!C.parolesEnc) return {}; let k = cles[1]; if (!k) k = await cle(1); return JSON.parse(deUtf8(await aesDec(k, b64d(C.parolesEnc)))); }
  // mot de passe d'entrée → clé des musiques (gardée dans le navigateur)
  async function porte(v) { try { const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(v), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode('ratville-musique'), iterations: 200000, hash: 'SHA-256' }, base, 256));
    cles.m = b64e(bits); garder('m', cles.m); } catch (e) { console.warn(e); } }
  const musiqueOk = () => !!cles.m || !Object.values(C.fichiers || {}).some(e => e.n === 'm');
  window.Coffre = { porte, musiqueOk, paroles, publier, testerJeton, ouvrir, pret: (n) => !!pret[n], dev, devActif, toutLire, fichier };
})();
