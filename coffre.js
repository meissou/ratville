/* Coffre de Ratville : déchiffre les maisons de la version en ligne.
   Chaque maison n'est lisible qu'une fois sa clé libérée par drand (minuit, heure de Paris),
   ou avec le code développeur. Les clés obtenues sont gardées dans le navigateur. */
(function () {
  const C = window.CONFIG; if (!C || !C.coffre) return;
  const KEY = 'ratville-cles-v1', DEVK = 'ratville-dev-cles';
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
      if (tout[1]) garder(1, tout[1]); // musiques, cartes, photo de Sharkai : débloquées pour toujours sur ce navigateur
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
  window.Coffre = { ouvrir, pret: (n) => !!pret[n], dev, devActif, toutLire, fichier };
})();
