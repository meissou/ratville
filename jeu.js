/* RATVILLE · moteur du jeu (pas besoin de toucher, tout le contenu est dans contenu.js) */
(() => {
  'use strict';
  const C = window.CONFIG;
  const COF = window.Coffre || null; // version en ligne (contenu chiffré)
  const T = 16, MW = 96, MH = 56;
  const $ = (s) => document.querySelector(s);
  const SAVE_KEY = 'ratville-save-v1', DEVSET_KEY = 'ratville-dev-v1', DEVAUTH_KEY = 'ratville-dev-auth';
  const NCASES = 26;

  /* ================= SAUVEGARDE ================= */
  const blank = () => ({ opened: {}, solved: {}, sac: [], bons: {}, jeux: {}, fruits: {}, ach: {}, talked: {}, pos: null, georgieHome: true, ratou: 0, son: true, intro: false, feux: [], fin: false, reglages: null, cartes: {}, fete: {}, sharkai: false });
  let save; try { save = Object.assign(blank(), JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { save = blank(); }
  if (!save.reglages) save.reglages = { mus: save.son === false ? 0 : 70, fx: save.son === false ? 0 : 80, piste: 'ratville' };
  const R = () => save.reglages;
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {} };

  /* ================= MODE DEV ================= */
  const DEV = Object.assign({ on: false, unlockAll: false, skipRiddles: false, showAnswers: false, offset: 0, sim: '', fast: false, panel: true },
    (() => { try { return JSON.parse(localStorage.getItem(DEVSET_KEY) || '{}'); } catch (e) { return {}; } })());
  DEV.on = false;
  const devPersist = () => { const { on, ...rest } = DEV; try { localStorage.setItem(DEVSET_KEY, JSON.stringify(rest)); } catch (e) {} };
  const wantsDev = new URLSearchParams(location.search).has('dev') || location.hash === '#dev';

  /* ================= TEMPS (heure de Paris) ================= */
  const FMT = new Intl.DateTimeFormat('en-CA', { timeZone: C.fuseau || 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  function parts(d) { const o = {}; for (const p of FMT.formatToParts(d)) o[p.type] = p.value; if (o.hour === '24') o.hour = '00'; return o; }
  const wallUTC = (d) => { const p = parts(d); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second); };
  const nowDate = () => new Date(Date.now() + (DEV.on ? DEV.offset : 0));
  function paris() { const p = parts(nowDate()); return Object.assign(p, { dateStr: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` }); }
  function dateOf(n) { const [y, m, d] = C.debut.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n - 1)).toISOString().slice(0, 10); }
  const dateLabel = (n, opts) => new Date(dateOf(n) + 'T12:00:00Z').toLocaleDateString('fr-FR', Object.assign({ timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }, opts || {}));
  const isUnlocked = (n) => (DEV.on && DEV.unlockAll) || paris().dateStr >= dateOf(n);
  function msUntil(n) { const [y, m, d] = dateOf(n).split('-').map(Number); return Date.UTC(y, m - 1, d) - wallUTC(nowDate()); }
  function todayN() { const p = paris(); const [y, m, d] = C.debut.split('-').map(Number); return Math.floor((Date.UTC(+p.year, +p.month - 1, +p.day) - Date.UTC(y, m - 1, d)) / 864e5) + 1; }
  function fmtDur(ms) { const s = Math.max(0, ms / 1000 | 0), j = s / 86400 | 0, h = (s % 86400) / 3600 | 0, mi = (s % 3600) / 60 | 0;
    return (j ? j + ' j ' : '') + (j || h ? h + ' h ' : '') + mi + ' min'; }
  /* ---- corrections rapides du mode dev (✏️ sur chaque page) : gardées dans ce navigateur jusqu'à leur mise en ligne ---- */
  const CORR_KEY = 'ratville-corrections';
  let CORR = {}; try { CORR = JSON.parse(localStorage.getItem(CORR_KEY) || '{}') || {}; } catch (e) { CORR = {}; }
  const corrSave = () => { try { localStorage.setItem(CORR_KEY, JSON.stringify(CORR)); } catch (e) {} };
  const cheminGet = (o, ch) => ch.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
  const cheminSet = (o, ch, v) => { const ks = ch.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => (a == null ? undefined : a[k]), o); if (t != null && typeof t === 'object') t[last] = v; };
  const corrVues = new WeakSet();
  function corrAppliquer(c) {
    if (!c || c._chiffre) return c; const neuf = !corrVues.has(c); let change = false;
    for (const [k, x] of Object.entries(CORR)) { if (x.n !== c.n) continue; const cible = x.i < 0 ? c : (c.pages || [])[x.i]; if (!cible) continue; const v = cheminGet(cible, x.champ);
      if (neuf && v === x.apres) { delete CORR[k]; change = true; continue; } // déjà en ligne : on oublie la correction
      if (neuf && typeof v !== 'string' && x.avant !== '') { delete CORR[k]; change = true; continue; } // la page a changé de forme : correction périmée
      if (typeof v === 'string' && v !== x.apres) cheminSet(cible, x.champ, x.apres); }
    corrVues.add(c); if (change) corrSave(); return c;
  }
  const caseOf = (n) => corrAppliquer(C.cases.find(c => c.n === n)) || { n, titre: 'Maison ' + n, pages: [] };

  /* ================= AUDIO ================= */
  let AC = null, master, sfxGain, bgmGain, bgmNext = 0, bgmStep = 0, bgmMuted = false;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const MEL = [[76, 2], [79, 2], [81, 2], [79, 2], [76, 4], [72, 4], [74, 2], [76, 2], [74, 2], [72, 2], [69, 8],
    [72, 2], [74, 2], [76, 2], [79, 2], [81, 4], [84, 4], [83, 2], [81, 2], [79, 2], [76, 2], [79, 8]];
  const BASS = [48, 45, 41, 43, 48, 45, 41, 43];
  const EIGHTH = 0.24;
  function initAudio() {
    if (AC) return;
    try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    master = AC.createGain(); master.gain.value = 1; master.connect(AC.destination);
    sfxGain = AC.createGain(); sfxGain.gain.value = R().fx / 100; sfxGain.connect(master);
    bgmGain = AC.createGain(); bgmGain.gain.value = 0; bgmGain.connect(master);
    applyPiste();
    bgmNext = AC.currentTime + 0.1;
    setInterval(scheduleBgm, 150);
  }
  function tone(f, start, dur, type = 'square', gain = 0.06, dest = sfxGain) {
    if (!AC) return;
    const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(gain, start); g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); g.connect(dest); o.start(start); o.stop(start + dur + 0.05);
  }
  const melTimes = (() => { let t = 0; return MEL.map(([m, d]) => { const r = { m, t, d }; t += d; return r; }); })();
  function scheduleBgm() {
    if (!AC) return;
    while (bgmNext < AC.currentTime + 0.5) {
      const loopStart = bgmNext, step = bgmStep % 64;
      melTimes.forEach(n => { if (n.t === step) tone(mtof(n.m), loopStart, n.d * EIGHTH * 0.9, 'square', 0.5, bgmGain); });
      if (step % 8 === 0) tone(mtof(BASS[step / 8]), loopStart, 8 * EIGHTH * 0.95, 'triangle', 0.9, bgmGain);
      if (step % 2 === 0) tone(mtof(BASS[step / 8 | 0] + 12 + (step % 4 ? 7 : 0)), loopStart, EIGHTH * 0.8, 'triangle', 0.35, bgmGain);
      bgmStep++; bgmNext += EIGHTH;
    }
  }
  // bande-son : chiptune du village ou un mp3 choisi dans les réglages
  let bgAudio = null, pisteOk = false, bgWanted = true;
  function chipLevel() { return (bgWanted && !pisteOk && !C.musiqueFond ? 0.05 : 0) * R().mus / 100; } // musique de fond imposée : jamais l'ancienne chiptune, même pendant le chargement
  function setBgm(on) {
    bgWanted = on;
    if (AC) bgmGain.gain.setTargetAtTime(chipLevel(), AC.currentTime, 0.3);
    if (bgAudio && pisteOk) { if (on) bgAudio.play().catch(() => {}); else bgAudio.pause(); }
  }
  function applyVolumes() {
    if (AC) { sfxGain.gain.value = R().fx / 100; bgmGain.gain.setTargetAtTime(chipLevel(), AC.currentTime, 0.1); }
    if (bgAudio) bgAudio.volume = Math.min(1, R().mus / 100);
  }
  // Safari / Chrome refusent parfois la lecture sans geste : on relance au premier clic ou touche
  function relancerAuClic(a) { const go = () => { removeEventListener('pointerdown', go, true); removeEventListener('keydown', go, true); if (bgAudio === a && bgWanted && !sceneOpen() && a.paused) a.play().catch(() => {}); }; addEventListener('pointerdown', go, true); addEventListener('keydown', go, true); }
  function applyPiste() {
    const pi = (C.bandeSon || []).find(x => x.id === (C.musiqueFond || R().piste));
    if (bgAudio) { bgAudio.pause(); bgAudio = null; } pisteOk = false;
    if (pi && pi.src) {
      const a = new Audio(); a.loop = true; bgAudio = a; a.volume = Math.min(1, R().mus / 100);
      resolveSrc(pi.src).then((u) => { if (bgAudio !== a) return; a.src = u; if (/^blob:/.test(u)) { pisteOk = true; applyVolumes(); if (bgWanted && !sceneOpen()) a.play().catch(() => relancerAuClic(a)); } a.oncanplay = () => { if (bgAudio !== a || pisteOk) return; pisteOk = true; applyVolumes(); if (bgWanted && !sceneOpen()) a.play().catch(() => {}); }; a.onerror = () => { if (bgAudio === a) { pisteOk = false; applyVolumes(); } }; a.load(); },
        () => { pisteOk = false; applyVolumes(); });
    }
    applyVolumes();
  }
  // fichiers (mp3, pochettes) : chiffrés dans la version en ligne
  function resolveSrc(src) { if (!src) return Promise.reject(Error('vide')); if (/^clair\//.test(src)) return Promise.resolve(src); if (COF && C.fichiers && C.fichiers[src]) return COF.fichier(src); if (COF && C.coffre) return Promise.reject(Error('absent')); return Promise.resolve(src); }
  const verrou = (src) => !DEV.on && !!(COF && C.fichiers && src && C.fichiers[src] && C.fichiers[src].n !== 'm'); // chiffré avec la clé de la maison 1 → libre le 1er février
  const DATE1 = 'le 1er février à minuit';
  const dispoCache = {};
  function fichierDispo(src) {
    if (dispoCache[src]) return dispoCache[src];
    const p = dispoCache[src] = resolveSrc(src).then((u) => /^blob:/.test(u) ? u : new Promise((ok) => { // déchiffré = disponible (Safari ne charge pas toujours les métadonnées sans lecture)
      const a = new Audio(); let done = false; const fin = (v) => { if (!done) { done = true; ok(v ? u : null); } };
      a.preload = 'metadata'; a.onloadedmetadata = () => fin(true); a.oncanplay = () => fin(true); a.onerror = () => fin(false); setTimeout(() => fin(false), 8000); a.src = u; a.load();
    }), () => null);
    p.then((u) => { if (!u) delete dispoCache[src]; }); // un échec ne reste pas en mémoire (ex. code dev tapé après)
    return p;
  }
  function sfx(k) {
    if (!AC) return; const t = AC.currentTime;
    if (k === 'blip') tone(1046, t, 0.03, 'square', 0.03);
    else if (k === 'coin') { tone(988, t, 0.06, 'square', 0.05); tone(1319, t + 0.06, 0.12, 'square', 0.05); }
    else if (k === 'open') [72, 76, 79, 84].forEach((m, i) => tone(mtof(m), t + i * 0.08, 0.18, 'square', 0.05));
    else if (k === 'success') [76, 79, 84, 88, 91].forEach((m, i) => tone(mtof(m), t + i * 0.09, 0.25, 'square', 0.05));
    else if (k === 'error') { tone(140, t, 0.15, 'sawtooth', 0.05); tone(110, t + 0.15, 0.2, 'sawtooth', 0.05); }
    else if (k === 'scratch') tone(2000 + Math.random() * 800, t, 0.02, 'sawtooth', 0.01);
    else if (k === 'bump') tone(90, t, 0.06, 'square', 0.04);
  }

  /* ================= CARTE ================= */
  const I = (x, y) => y * MW + x;
  const ground = new Uint8Array(MW * MH);   // 0 neige 1 chemin 2 eau 3 herbe 4 sable
  const solid = new Uint8Array(MW * MH);
  const owner = new Int16Array(MW * MH);    // n° de maison
  const objs = [], things = {};
  const inMap = (x, y) => x >= 0 && y >= 0 && x < MW && y < MH;
  function rect(arr, x, y, w, h, v) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (inMap(i, j)) arr[I(i, j)] = v; }
  const COLS = [4, 13, 22, 31, 40], ROWS = [4, 12, 20, 28, 36];
  const houses = [];
  const nums = Array.from({ length: 25 }, (_, k) => k + 1);
  { let sd = C.melange || 1102; const r2 = () => (sd = (sd * 48271) % 2147483647) / 2147483647; for (let k = nums.length - 1; k > 0; k--) { const j = Math.floor(r2() * (k + 1)); [nums[k], nums[j]] = [nums[j], nums[k]]; } }
  ROWS.forEach((y, r) => COLS.forEach((x, c) => { const n = nums[r * 5 + c]; houses.push({ n, x, y, w: 5, h: 4, front: { x: x + 2, y: y + 4 } }); }));
  houses.push({ n: 26, x: 19, y: 45, w: 12, h: 6, front: { x: 24, y: 51 }, big: true });
  houses.sort((a, b) => a.n - b.n);
  const houseOf = (n) => houses[n - 1];

  // sols
  rect(ground, 1, 1, 47, 2, 1);
  rect(ground, 1, 1, 2, 53, 1); rect(ground, 46, 1, 2, 53, 1);
  ROWS.forEach(y => rect(ground, 1, y + 5, 47, 2, 1));
  rect(ground, 1, 51, 47, 3, 1);
  houses.forEach(h => { if (!h.big) rect(ground, h.front.x, h.front.y, 1, 1, 1); });
  // quartiers à droite
  rect(ground, 48, 8, 14, 2, 1); rect(ground, 48, 24, 14, 2, 1); rect(ground, 48, 40, 14, 2, 1); rect(ground, 54, 8, 2, 40, 1);
  rect(ground, 50, 1, 12, 6, 3);           // stade
  rect(ground, 48, 12, 14, 11, 4);         // Mexique
  rect(ground, 49, 27, 13, 12, 3);         // parc animaux
  rect(ground, 49, 43, 13, 8, 1);          // Italie (place pavée)
  rect(ground, 54, 8, 2, 4, 1); rect(ground, 54, 23, 2, 4, 1); rect(ground, 54, 39, 2, 4, 1);

  houses.forEach(h => { rect(solid, h.x, h.y, h.w, h.h, 1); rect(owner, h.x, h.y, h.w, h.h, h.n); });

  let seed = 26; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  function place(type, x, y, w = 1, h = 1, force = false, extra) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if (!inMap(i, j)) return false;
      if (!force && (ground[I(i, j)] === 1 || solid[I(i, j)])) return false;
    }
    objs.push(Object.assign({ type, x, y, w, h }, extra || {}));
    if (!['flower', 'line', 'plaza', 'papel'].includes(type)) rect(solid, x, y, w, h, 1);
    return true;
  }
  // arbres fruitiers
  function fruitTree(fr, x, y, force) { if (place('fruit', x, y, 2, 2, force, { fr })) for (let j = y; j < y + 2; j++) for (let i = x; i < x + 2; i++) things[I(i, j)] = { type: 'fruit', fr }; }
  // décors entre les maisons
  const pats = [
    (gx, y) => { place('pine', gx, y, 1, 2); place('pine', gx + 2, y + 1, 1, 2); place('pine', gx + 3, y, 1, 2); },
    (gx, y) => { if (place('pond', gx, y + 1, 4, 2)) rect(ground, gx, y + 1, 4, 2, 2); place('snowman', gx + 1, y + 3); },
    (gx, y) => { fruitTree(['pomme', 'litchi', 'mangue'][(gx + y) % 3], gx + 1, y); place('bench', gx + 1, y + 3, 2, 1); },
    (gx, y) => { place('pine', gx, y, 1, 2); place('snowman', gx + 2, y + 1); place('gift', gx + 3, y + 3); },
    (gx, y) => { fruitTree(['litchi', 'mangue', 'pomme'][(gx + y) % 3], gx, y + 1); place('pine', gx + 3, y, 1, 2); },
  ];
  ROWS.forEach((y, r) => [9, 18, 27, 36].forEach((gx, c) => pats[(r * 3 + c * 2 + 1) % pats.length](gx, y)));
  houses.forEach(h => { if (!h.big) place('lamp', h.x, h.y + 4); });
  [3, ...ROWS.map(y => y + 7)].forEach(y => { for (let x = 3; x < 46; x++) if (rnd() < 0.1) place('bush', x, y); });
  for (let y = 0; y < MH; y++) { place('bush', 0, y, 1, 1, false, { border: 1 }); place('bush', MW - 1, y, 1, 1, false, { border: 1 }); }
  for (let x = 0; x < MW; x++) { place('bush', x, 0, 1, 1, false, { border: 1 }); place('bush', x, MH - 1, 1, 1, false, { border: 1 }); place('bush', x, MH - 2, 1, 1, false, { border: 1 }); }
  // place de la maison 26
  place('pine', 16, 45, 1, 2); place('pine', 33, 45, 1, 2); place('cherry', 14, 47, 2, 2); place('cherry', 34, 47, 2, 2);
  place('lamp', 22, 51, 1, 1, true); place('lamp', 27, 51, 1, 1, true);
  // le verger
  [['pomme', 3, 44], ['litchi', 6, 44], ['mangue', 9, 44], ['litchi', 3, 47], ['mangue', 6, 47], ['pomme', 9, 47], ['litchi', 12, 44]].forEach(([fr, x, y]) => fruitTree(fr, x, y, true)); place('snowman', 13, 48); place('pond', 38, 46, 4, 2) && rect(ground, 38, 46, 4, 2, 2);
  // stade
  place('goal', 50, 3, 1, 2, true); place('goal', 61, 3, 1, 2, true);
  for (let x = 51; x < 61; x++) { place('line', x, 1, 1, 1, true, { dir: 'h' }); place('line', x, 6, 1, 1, true, { dir: 'h' }); }
  place('line', 55, 2, 1, 4, true, { dir: 'v' });
  // Mexique
  place('plaza', 53, 17, 5, 3, true); // la place au dallage talavera
  place('temple', 48, 12, 5, 4, true); place('temple', 58, 12, 4, 3, true); // petits temples mayas
  place('poteau', 53, 16, 1, 1, true); place('poteau', 58, 16, 1, 1, true); place('papel', 53, 16, 5, 1, true);
  [[51, 21], [60, 21], [48, 19], [61, 17]].forEach(([x, y]) => place('cactus', x, y, 1, 1, true));
  [[49, 17], [60, 16], [52, 22], [58, 22], [61, 19]].forEach(([x, y]) => place('agave', x, y, 1, 1, true));
  place('taco', 49, 20, 2, 2, true); place('pinata', 59, 18, 1, 2, true); place('sombrero', 52, 20, 1, 1, true);
  // parc
  for (let x = 49; x < 62; x++) { if (x !== 54 && x !== 55) { place('fence', x, 27, 1, 1, true); } place('fence', x, 38, 1, 1, true); }
  for (let y = 28; y < 38; y++) { place('fence', 49, y, 1, 1, true); place('fence', 61, y, 1, 1, true); }
  rect(solid, 54, 38, 2, 1, 0); objs.splice(objs.findIndex(o => o.type === 'fence' && o.x === 54 && o.y === 38), 1); objs.splice(objs.findIndex(o => o.type === 'fence' && o.x === 55 && o.y === 38), 1);
  place('cherry', 51, 29, 2, 2, true); place('pine', 59, 29, 1, 2, true); place('pond', 56, 34, 3, 2, true); rect(ground, 56, 34, 3, 2, 2);
  const BOUTEILLE = { x: 57, y: 35 }; things[I(BOUTEILLE.x, BOUTEILLE.y)] = { type: 'bouteille' }; // bouteille à la mer (quête secondaire)
  // Italie
  place('pizza', 50, 44, 2, 2, true); place('fountain', 57, 46, 2, 2, true); place('cherry', 51, 48, 2, 2, true); place('flagIT', 60, 44, 1, 1, true);
  place('yurt', 60, 51, 2, 2, true); for (let j = 51; j < 53; j++) for (let i = 60; i < 62; i++) things[I(i, j)] = { type: 'yurt' };
  place('flagLGBT', 50, 1, 1, 2, true);
  // quartier de la nuit (à l'est) : salle de concert + boîte de nuit
  rect(ground, 62, 8, 17, 2, 1); rect(ground, 62, 24, 17, 2, 1); rect(ground, 62, 40, 17, 2, 1); rect(ground, 63, 8, 2, 46, 1); rect(ground, 62, 51, 34, 2, 1);
  const BLDG = [
    { id: 'concert', x: 66, y: 11, w: 12, h: 8, front: { x: 71, y: 19 } },
    { id: 'club', x: 67, y: 29, w: 10, h: 7, front: { x: 71, y: 36 } },
    { id: 'cinema', x: 81, y: 28, w: 12, h: 8, front: { x: 86, y: 36 } },
    { id: 'cheval', x: 81, y: 16, w: 5, h: 3, front: { x: 83, y: 19 }, len: 1 },
    { id: 'carabine', x: 89, y: 16, w: 5, h: 3, front: { x: 91, y: 19 }, len: 1 },
    { id: 'danse', x: 82, y: 44, w: 10, h: 6, front: { x: 86, y: 50 }, len: 2 },
    { id: 'musee', x: 66, y: 43, w: 12, h: 7, front: { x: 71, y: 50 }, len: 1 },
  ];
  // fête foraine (en haut à droite) + cinéma
  rect(ground, 78, 8, 18, 2, 1); rect(ground, 78, 24, 18, 2, 1); rect(ground, 78, 40, 18, 2, 1);
  rect(ground, 80, 1, 15, 22, 3); rect(ground, 86, 1, 2, 23, 1); rect(ground, 80, 11, 15, 2, 1); rect(ground, 80, 20, 15, 2, 1);
  BLDG.forEach(b => { rect(ground, b.front.x, b.front.y, 2, b.len || (b.id === 'concert' ? 5 : 4), 1); rect(solid, b.x, b.y, b.w, b.h, 1); for (let j = b.y; j < b.y + b.h; j++) for (let i = b.x; i < b.x + b.w; i++) things[I(i, j)] = { type: b.id, b }; });
  place('lamp', 70, 19, 1, 1, true); place('lamp', 73, 19, 1, 1, true); place('lamp', 70, 36, 1, 1, true); place('lamp', 73, 36, 1, 1, true);
  place('billboard', 67, 2, 6, 4, true); place('pine', 75, 2, 1, 2, true); place('pine', 77, 4, 1, 2, true); 
  [[67, 21], [76, 21], [66, 38], [77, 38], [78, 47]].forEach(([x, y]) => place('pine', x, y, 1, 2, true));
  place('roue', 80, 1, 6, 7, true); place('manege', 89, 2, 6, 5, true);
  place('chapiteau', 89, 7, 5, 4, true); for (let j = 7; j < 11; j++) for (let i = 89; i < 94; i++) things[I(i, j)] = { type: 'sign', s: { txt: () => ['🎪 LE GRAND CHAPITEAU', 'Ce soir : les rats acrobates de Ratounet, le chat-requin volant et Georgie l\'hippopotame équilibriste.', 'Complet. (Georgie a pris toutes les places.)'] } };
  place('ballons', 82, 8, 3, 2, true); place('pilier', 85, 23, 1, 1, true); place('pilier', 88, 23, 1, 1, true);
  const STANDS = [[80, 13], [83, 13], [89, 13], [92, 13]];
  STANDS.forEach(([x, y], k) => { place('stand', x, y, 3, 2, true, { k }); for (let j = y; j < y + 2; j++) for (let i = x; i < x + 3; i++) things[I(i, j)] = { type: 'bouffe', k }; });
  [[94, 8], [80, 9]].forEach(([x, y]) => place('lamp', x, y, 1, 1, true));
  place('pine', 79, 44, 1, 2, true); place('pine', 94, 44, 1, 2, true); place('cherry', 79, 48, 2, 2, true); place('cherry', 93, 47, 2, 2, true); place('lamp', 85, 50, 1, 1, true); place('lamp', 88, 50, 1, 1, true);
  place('bench', 74, 50, 2, 1, true); place('lamp', 69, 50, 1, 1, true); place('lamp', 74, 51, 1, 1, true); place('cherry', 66, 26, 2, 2, true); place('cherry', 75, 26, 2, 2, true);

  // panneaux
  const signs = [
    { x: 3, y: 3, txt: () => [`🐀 ${C.village.toUpperCase()} 🐀`, 'Population : 2 (et Georgie).', 'Les maisons sont mélangées dans le village : à toi de trouver la bonne chaque jour ! Le quartier des réfs est tout à droite →'] },
    { x: 53, y: 7, txt: () => ['⚽ STADE DÉSIRÉ DOUÉ', 'Ici on respecte le PSG et on ne parle pas du score au baby-foot.'] },
    { x: 53, y: 11, txt: () => ['🇲🇽 PEQUEÑO MÉXICO', '¡Bienvenida mi princesa! Attention, il pleut le soir.'] },
    { x: 53, y: 26, txt: () => ['🐾 PARC DES RATS, CHATS, CHIENS & RATONS', 'Interdit aux allergiques (j\'espère que t\'es pas allergique 👀).'] },
    { x: 53, y: 42, txt: () => ['🇮🇹 PICCOLA ITALIA', 'Pizza, pasta, et GORGONZOLAAAA 🤌'] },
  ];
  signs.push({ x: 69, y: 20, txt: () => ['🎤 SALLE DE CONCERT DE RATVILLE', `Ce soir : ${(C.concert && C.concert.artiste) || 'Billie Eilish'} 🖤 Complet. Mais pour toi il reste une place.`, 'Entre par la grande porte.'] });
  signs.push({ x: 69, y: 37, txt: () => ['🪩 CLUB LE 22H36', 'Ouvert toute la nuit. Dress code : être sucrée.', 'Videur : « Toi tu rentres. T\'es sur la liste de ' + C.auteur + '. »'] });
  signs.push({ x: 85, y: 22, txt: () => ['🎡 FÊTE FORAINE DE RATVILLE', 'Grande roue, manège, barbe à papa… et deux stands de jeux.', '🏇 Course de chevaux : la GROSSE PELUCHE 🦈 à gagner. 🎯 Carabine : un lot très rare…'] });
  signs.push({ x: 85, y: 37, txt: () => ['🎬 CINÉMA DE RATVILLE', 'À l\'affiche : « La Femme de ménage » et « L\'HOTISTE » (un film à se glacer le sang).'] });
  signs.push({ x: 84, y: 51, txt: () => ['💃 LA MAISON DE LA DANSE', 'Une seule personne à l\'intérieur. Elle t\'attend.', 'Tenue correcte exigée : ton plus beau sourire.'] });
  signs.push({ x: 11, y: 46, txt: () => ['🍎🥭 LE VERGER DE RATVILLE', 'Pommes, litchis et mangues. Oui, en plein hiver. C\'est magique, cherche pas.', 'Approche-toi d\'un arbre et appuie sur Espace pour cueillir.'] });
  signs.forEach(s => { place('sign', s.x, s.y, 1, 1, true); things[I(s.x, s.y)] = { type: 'sign', s }; });

  /* ================= PNJ ================= */
  const npcs = [
    { kind: 'rat', name: 'Ratounet', x: 10, y: 3, home: [3, 1, 44, 2], wander: false, mayor: true },
    { kind: 'rat', name: 'aRATbe', x: 56, y: 4, home: [51, 2, 10, 4], lines: 'chien' },
    { kind: 'dog', name: 'Pépito', x: 52, y: 32, home: [50, 28, 11, 9], lines: 'chien' },
    { kind: 'cat', name: 'Casimodo', x: 58, y: 31, home: [50, 28, 11, 9], lines: 'chat' },
    { kind: 'cat', name: 'Minou', x: 53, y: 35, home: [50, 28, 11, 9], lines: 'chat' },
    { kind: 'rat', name: 'Rat musqué', x: 50, y: 30, home: [50, 28, 11, 9], lines: 'rat' },
    { kind: 'rat', name: 'Rat débusqué', x: 59, y: 36, home: [50, 28, 11, 9], lines: 'rat' },
    { kind: 'raccoon', name: 'Raton', x: 55, y: 30, home: [50, 28, 11, 9], lines: 'raton' },
    { kind: 'raccoon', name: 'Ratonne', x: 57, y: 37, home: [50, 28, 11, 9], lines: 'raton' },
    { kind: 'raccoon', name: 'Raton voleur', x: 30, y: 43, home: [3, 43, 44, 1], lines: 'raton' },
    { kind: 'cat', name: 'Litchi', x: 20, y: 11, home: [3, 11, 44, 1], lines: 'chat' },
    { kind: 'human', name: 'Señora Lupita', x: 55, y: 17, home: [50, 13, 11, 9], lines: 'mexique', pal: 'mex' },
    { kind: 'human', name: 'Nonna Pina', x: 53, y: 46, home: [50, 43, 11, 7], lines: 'italie', pal: 'ita' },
    { kind: 'human', name: 'L\'arbitre', x: 58, y: 3, home: [51, 2, 10, 4], lines: 'foot', pal: 'ref' },
  ];
  { const gi = objs.findIndex(o => o.x === 8 && o.y === 3); if (gi >= 0) objs.splice(gi, 1); rect(solid, 8, 3, 1, 1, 0); }
  npcs.push({ kind: 'teddy', name: 'Georgie', x: 8, y: 3, home: [0, 0, 0, 0], wander: false, georgie: true });
  npcs.push({ kind: 'renard', name: save.rounard ? 'Rounard' : '???', x: 65, y: 46, home: [64, 41, 15, 11], rounard: true });
  const VPALS = ['#e0435a', '#5b8fd6', '#4fa36b', '#d98a3a', '#8a6ad1', '#3fb0b0', '#f2a6c4', '#ffd65a', '#222', '#fff'];
  const HAIRS = ['#2a1a10', '#3b2219', '#7a4a2e', '#c98a3a', '#f3ead2', '#222', '#9a9aa0', '#d8342c', '#5a3a8a'];
  const SKINS = ['#f6d2b5', '#f2c6a0', '#d9a57a', '#a8704a', '#7a4a2e'];
  (C.villageois || []).forEach((nom, k) => {
    const row = ROWS[k % ROWS.length], sy = row + 5 + (k % 2), sx = 6 + ((k * 13) % 38);
    const palObj = { h: HAIRS[k % HAIRS.length], b: HAIRS[k % HAIRS.length], s: SKINS[(k * 3) % SKINS.length], e: '#222', m: '#a0483a', j: VPALS[k % VPALS.length], w: VPALS[(k + 3) % VPALS.length], p: ['#2a2a5a', '#3a3a3a', '#5a3a22'][k % 3], k: '#222' };
    npcs.push({ kind: 'human', name: nom, x: sx, y: sy, home: [3, row + 5, 43, 2], palObj, villager: true, lines: nom === 'Nesrine' ? 'nesrine' : undefined });
  });
  const SP = C.speciaux || {};
  const spPal = (h, s, j, w, p) => ({ h, b: h, s, e: '#222', m: '#c25a5a', j, w, p, k: '#222' });
  if (SP.juliette) npcs.push({ kind: 'human', sp: 'juliette', name: SP.juliette.nom, x: 53, y: 3, home: [51, 2, 10, 4], palObj: spPal('#5a3a22', '#f2c6a0', '#1d4fa0', '#ffffff', '#1d4fa0'), ballon: true });
  if (SP.manok) npcs.push({ kind: 'human', sp: 'manok', name: SP.manok.nom, x: 58, y: 8, home: [48, 8, 14, 2], palObj: spPal('#1a1a1a', '#d9a57a', '#2a2a2a', '#ffd65a', '#3a3a3a') });
  if (SP.emma) npcs.push({ kind: 'human', sp: 'emma', name: SP.emma.nom, x: 20, y: 25, home: [3, 25, 43, 2], palObj: spPal('#c98a3a', '#f6d2b5', '#f2a6c4', '#ffffff', '#5b8fd6') });
  if (SP.elena) npcs.push({ kind: 'human', sp: 'elena', name: SP.elena.nom, x: 30, y: 17, home: [3, 17, 43, 2], palObj: spPal('#111111', '#f6d2b5', '#e0435a', '#ffd65a', '#2a2a5a'), court: true });
  if (SP.anouk) npcs.push({ kind: 'human', sp: 'anouk', name: SP.anouk.nom, x: 14, y: 9, home: [3, 9, 43, 2], palObj: spPal('#7a4a2e', '#f6d2b5', '#8a6ad1', '#ffffff', '#2a2a5a') });
  if (SP.mimi) npcs.push({ kind: 'human', sp: 'mimi', name: SP.mimi.nom, x: 36, y: 33, home: [3, 33, 43, 2], palObj: spPal('#222', '#f2c6a0', '#f2a6c4', '#ffd65a', '#3a3a3a') });
  if (SP.enzo) npcs.push({ kind: 'human', sp: 'enzo', name: SP.enzo.nom, x: 10, y: 41, home: [3, 41, 43, 2], palObj: spPal('#3b2219', '#d9a57a', '#3fb0b0', '#222', '#2a2a5a') });
  if (SP.marius) npcs.push({ kind: 'human', sp: 'marius', name: SP.marius.nom, x: 55, y: 5, home: [51, 2, 10, 4], palObj: spPal('#4a2e1a', '#f2c6a0', '#5b8fd6', '#f3ead2', '#3a3a5a'), court: true, lunettes: true });
  if (SP.tiramisu) npcs.push({ kind: 'human', sp: 'tiramisu', name: SP.tiramisu.nom, x: 55, y: 45, home: [50, 43, 11, 7], palObj: spPal('#5a3a22', '#f2c6a0', '#7a4a2e', '#f3ead2', '#3a2a1a'), toque: true });
  if (SP.lucie) npcs.push({ kind: 'human', sp: 'lucie', name: SP.lucie.nom, x: 26, y: 33, home: [3, 33, 43, 2], palObj: spPal('#f2d27a', '#f6d2b5', '#e0435a', '#ffffff', '#5b8fd6'), blonde: true });
  if (SP.isabella) npcs.push({ kind: 'human', sp: 'isabella', name: SP.isabella.nom, x: 66, y: 25, home: [62, 24, 14, 2], palObj: spPal('#111', '#f2c6a0', '#2a2a2a', '#f3ead2', '#2a2a2a'), sac: true });
  { const isa = npcs.find(n => n.sp === 'isabella'); if (isa) isa.palObj.e = '#2f7fe0'; }
  if (SP.cricrou) npcs.push({ kind: 'human', sp: 'cricrou', name: SP.cricrou.nom, x: 88, y: 41, home: [80, 40, 14, 2], palObj: spPal('#151515', '#f2c6a0', '#5b8fd6', '#ffffff', '#3a3a3a'), court: true, bequilles: true, lent: true });
  npcs.forEach(n => { n.x0 = n.x; n.y0 = n.y; n.px = n.x * T; n.py = n.y * T; n.dir = 'down'; n.moving = false; n.wait = 60 + Math.random() * 200; n.flip = false; });
  const npcAt = (x, y) => npcs.find(n => !n.follow && (n.x === x && n.y === y) || (n.moving && n.tx === x && n.ty === y));

  /* ================= DESSIN DE LA CARTE ================= */
  const mapCv = document.createElement('canvas'); mapCv.width = MW * T; mapCv.height = MH * T;
  const m = mapCv.getContext('2d');
  const f = (c, x, y, w, h, col) => { c.fillStyle = col; c.fillRect(x | 0, y | 0, w | 0, h | 0); };
  function disc(c, cx, cy, r, col) { c.fillStyle = col; for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r - y * y)); c.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2 + 1, 1); } }
  function shade(hex, k) { const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255; const t = k < 0 ? 0 : 255, p = Math.abs(k);
    r = Math.round((t - r) * p) + r; g = Math.round((t - g) * p) + g; b = Math.round((t - b) * p) + b; return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1); }
  function pattern(c, rows, x, y, pal, s = 1, flip = false) {
    rows.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const ch = row[flip ? row.length - 1 - i : i]; if (ch !== '.' && ch !== ' ' && pal[ch]) f(c, x + i * s, y + j * s, s, s, pal[ch]); } });
  }
  const DIG = { 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111' };
  function drawNum(c, str, cx, y, s, col) { const w = str.length * 4 * s - s; let x = Math.round(cx - w / 2);
    for (const ch of str) { const b = DIG[ch]; for (let k = 0; k < 15; k++) if (b[k] === '1') f(c, x + (k % 3) * s, y + (k / 3 | 0) * s, s, s, col); x += 4 * s; } }
  const HEART = ['.xx.xx.', 'xxxxxxx', 'xxxxxxx', '.xxxxx.', '..xxx..', '...x...'];
  const PIX = '"Press Start 2P", monospace', SCRIPT = '"Caveat", "Comic Sans MS", cursive';
  function label(c, txt, cx, y, size, col, out, font) { c.save(); c.font = `${size}px ${font || PIX}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    if (out) { c.fillStyle = out; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) c.fillText(txt, cx + dx, y + dy); }
    c.fillStyle = col; c.fillText(txt, cx, y); c.restore(); }
  function fitLabel(c, txt, cx, y, maxW, size, col, out, font) { let sz = size; c.save(); c.font = `${sz}px ${font || PIX}`; while (sz > 4 && c.measureText(txt).width > maxW) { sz--; c.font = `${sz}px ${font || PIX}`; } c.restore(); label(c, txt, cx, y, sz, col, out, font); }
  function awning(c, x, y, w, h, c1, c2, st = 8) { for (let k = 0; k < w; k += st) { const col = (k / st) % 2 ? c2 : c1, ww = Math.min(st, w - k); f(c, x + k, y, ww, h, col); disc(c, x + k + ww / 2 - 0.5, y + h, ww / 2 - 0.5, col); f(c, x + k, y, 1, h, 'rgba(0,0,0,0.08)'); }
    f(c, x, y, w, 2, 'rgba(255,255,255,0.35)'); f(c, x - 1, y - 1, w + 2, 1, '#3a2a22'); }

  let OCEAN = false; // Mélodie = thème océan, Elsa = thème neige
  function drawGround() {
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const g = ground[I(x, y)], px = x * T, py = y * T;
      if (g === 0 && OCEAN) { f(m, px, py, T, T, (x + y) % 2 ? '#f6e7c1' : '#f3e3ba'); for (let k = 0; k < 3; k++) f(m, px + rnd() * 15, py + rnd() * 15, 1, 1, '#e2cd98');
        const r0 = rnd(); if (r0 < 0.03) { f(m, px + 6, py + 6, 3, 3, '#f7a6b8'); f(m, px + 7, py + 5, 1, 1, '#fff'); } else if (r0 < 0.05) { const sx = px + 7, sy = py + 7; f(m, sx - 2, sy, 5, 1, '#f08a3a'); f(m, sx, sy - 2, 1, 5, '#f08a3a'); f(m, sx - 1, sy + 1, 1, 1, '#f08a3a'); f(m, sx + 1, sy + 1, 1, 1, '#f08a3a'); } }
      else if (g === 0) { f(m, px, py, T, T, '#eef4f8'); for (let k = 0; k < 3; k++) f(m, px + rnd() * 15, py + rnd() * 15, 1, 1, '#d5e3ee'); if (rnd() < 0.05) f(m, px + 5, py + 9, 2, 1, '#c8d9e6'); }
      else if (g === 1) { f(m, px, py, T, T, '#e6d5b0'); f(m, px, py + 7, T, 1, '#cdb98f'); f(m, px, py + 15, T, 1, '#cdb98f'); f(m, px + ((y % 2) ? 4 : 12), py, 1, 7, '#cdb98f'); f(m, px + ((y % 2) ? 12 : 4), py + 8, 1, 7, '#cdb98f'); }
      else if (g === 2 && OCEAN) { const W2 = (i, j) => inMap(i, j) && ground[I(i, j)] === 2; let d = 3; for (let r = 1; r <= 2 && d === 3; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (!W2(x + i, y + j)) d = Math.min(d, r - 1);
        f(m, px, py, T, T, ['#6fdbe6', '#3fbfd8', '#2aa3c8', '#1e88b8'][d]); for (let k = 0; k < 2; k++) f(m, px + rnd() * 12, py + rnd() * 14, 3, 1, d ? '#7fe3f0' : '#bff3ff');
        if (!W2(x, y - 1)) { f(m, px, py, T, 2, '#f2fdff'); f(m, px + 3, py + 2, 4, 1, '#d8f7ff'); f(m, px + 10, py + 2, 3, 1, '#d8f7ff'); } if (!W2(x, y + 1)) f(m, px, py + T - 2, T, 2, '#e2f9ff');
        if (!W2(x - 1, y)) f(m, px, py, 2, T, '#f2fdff'); if (!W2(x + 1, y)) f(m, px + T - 2, py, 2, T, '#f2fdff'); }
      else if (g === 2) { f(m, px, py, T, T, '#a9daf2'); f(m, px + 2 + rnd() * 6, py + 4 + rnd() * 8, 5, 1, '#e2f6ff'); }
      else if (g === 3) { f(m, px, py, T, T, (x + y) % 2 ? '#6fbf73' : '#68b86c'); if (rnd() < .3) f(m, px + rnd() * 14, py + rnd() * 14, 1, 2, '#4f9f55'); }
      else if (g === 4) { f(m, px, py, T, T, '#f2d49b'); for (let k = 0; k < 2; k++) f(m, px + rnd() * 15, py + rnd() * 15, 1, 1, '#d9b877'); }
    }
  }
  function drawObj(o) {
    const px = o.x * T, py = o.y * T;
    switch (o.type) {
      case 'pine': if (OCEAN) { for (let k = 0; k < 20; k++) f(m, px + 6 + Math.round(Math.sin(k / 6) * 2), py + 10 + k, 4, 1, k % 3 ? '#a0683a' : '#7a4a2e');
          [[-7, 2], [7, 2], [-5, -2], [5, -2], [0, -4]].forEach(([dx, dy]) => { for (let k = 0; k < 8; k++) f(m, px + 8 + dx * k / 7, py + 10 + dy + Math.abs(k - 3) * 0.6 - (dx ? 0 : k * 0.8), 3, 2, k % 2 ? '#2f9a4e' : '#3fb86a'); });
          disc(m, px + 8, py + 11, 2, '#7a4a2e'); break; }
        f(m, px + 6, py + 25, 4, 7, '#6b4226');
        for (let i = 0; i < 25; i++) { const tier = i / 8 | 0, k = i % 8; const w = Math.min(15, 3 + k * 1.4 + tier * 2) | 0; const x0 = px + 8 - (w >> 1);
          f(m, x0, py + 1 + i, w, 1, k < 2 ? '#ffffff' : '#2f7d4e'); f(m, px + 8, py + 1 + i, w >> 1, 1, k < 2 ? '#e4eef5' : '#256a40'); } break;
      case 'fruit': {
        f(m, px + 13, py + 20, 6, 12, '#7a4a2e'); f(m, px + 12, py + 30, 8, 2, '#5a3a22');
        const leaf = o.fr === 'litchi' ? '#2f6f3e' : o.fr === 'mangue' ? '#3f8f4a' : '#4fa04e';
        disc(m, px + 16, py + 13, 12, shade(leaf, -0.2)); disc(m, px + 15, py + 12, 10, leaf); disc(m, px + 12, py + 8, 4, shade(leaf, 0.2));
        for (let k = 0; k < 5; k++) { const a = px + 7 + rnd() * 16, b = py + 2 + rnd() * 3; if (!OCEAN) f(m, a, b, 3, 1, '#fff'); }
        const spots = [[8, 10], [20, 8], [14, 16], [22, 16], [10, 19], [17, 4]];
        spots.forEach(([sx, sy]) => {
          if (o.fr === 'pomme') { disc(m, px + sx, py + sy, 2, '#d9302f'); f(m, px + sx - 1, py + sy - 1, 1, 1, '#ff8a80'); f(m, px + sx, py + sy - 3, 1, 1, '#5a3a22'); }
          else if (o.fr === 'litchi') { f(m, px + sx - 1, py + sy - 1, 3, 3, '#c2304a'); f(m, px + sx + 2, py + sy, 2, 2, '#d8475e'); f(m, px + sx - 1, py + sy - 1, 1, 1, '#f48a9a'); }
          else { f(m, px + sx - 1, py + sy - 2, 3, 5, '#f5a623'); f(m, px + sx + 1, py + sy - 2, 1, 3, '#e8572a'); f(m, px + sx, py + sy - 3, 1, 1, '#3f8f4a'); }
        });
        break; }
      case 'yurt': // immeuble parisien (haussmannien), ex-yourte
        f(m, px + 25, py, 3, 4, '#b5654a'); f(m, px + 3, py + 2, 26, 8, '#8796a8'); f(m, px + 5, py + 1, 22, 2, '#9aa8b8');
        [7, 20].forEach(dx => { f(m, px + dx, py + 3, 5, 6, '#e8edf2'); f(m, px + dx + 1, py + 4, 3, 5, '#46648c'); });
        f(m, px + 1, py + 9, 30, 2, '#e2d4b4'); f(m, px + 2, py + 11, 28, 21, '#f1e6cc'); f(m, px + 2, py + 18, 28, 1, '#dccca8'); f(m, px + 2, py + 25, 28, 1, '#dccca8');
        [5, 14, 23].forEach(dx => [12, 19].forEach(dy => { f(m, px + dx, py + dy, 4, 5, '#46648c'); f(m, px + dx + 1, py + dy + 1, 1, 2, '#9fc0e6'); f(m, px + dx - 1, py + dy + 4, 6, 1, '#2a2a33'); f(m, px + dx - 1, py + dy + 3, 1, 1, '#2a2a33'); f(m, px + dx + 4, py + dy + 3, 1, 1, '#2a2a33'); }));
        f(m, px + 13, py + 26, 6, 6, '#2f5a46'); f(m, px + 14, py + 27, 4, 5, '#3c7058'); f(m, px + 15, py + 29, 1, 1, '#ffd65a'); f(m, px + 5, py + 27, 4, 4, '#46648c'); f(m, px + 23, py + 27, 4, 4, '#46648c'); break;
      case 'cherry': f(m, px + 13, py + 20, 6, 12, '#7a4a2e'); disc(m, px + 16, py + 13, 12, '#e98fb4'); disc(m, px + 14, py + 11, 9, '#f4a7c6'); disc(m, px + 12, py + 8, 4, '#fbd0e2');
        for (let k = 0; k < 7; k++) f(m, px + 6 + rnd() * 20, py + 3 + rnd() * 6, 2, 2, '#fff'); break;
      case 'snowman': if (OCEAN) { f(m, px + 1, py + 9, 14, 7, '#e8c88a'); f(m, px + 3, py + 4, 10, 6, '#e8c88a'); f(m, px + 6, py + 1, 4, 4, '#e8c88a'); f(m, px + 1, py + 8, 2, 1, '#d9b877'); f(m, px + 13, py + 8, 2, 1, '#d9b877');
          f(m, px + 7, py + 11, 2, 5, '#b89458'); f(m, px + 8, py - 3, 1, 4, '#5a3a22'); f(m, px + 9, py - 3, 3, 2, '#e0435a'); break; }
        disc(m, px + 8, py + 11, 5, '#c9d6e2'); disc(m, px + 8, py + 11, 4, '#fff'); disc(m, px + 8, py + 5, 3, '#c9d6e2'); disc(m, px + 8, py + 5, 3, '#fff');
        f(m, px + 6, py + 4, 1, 1, '#222'); f(m, px + 9, py + 4, 1, 1, '#222'); f(m, px + 8, py + 6, 3, 1, '#f08a2a'); f(m, px + 4, py + 8, 8, 1, '#e0435a'); break;
      case 'lamp': f(m, px + 7, py + 5, 2, 11, '#3c3c4a'); f(m, px + 5, py + 1, 6, 5, '#3c3c4a'); f(m, px + 6, py + 2, 4, 3, '#ffe38a'); f(m, px + 5, py + 0, 6, 1, '#fff'); break;
      case 'bench': f(m, px + 2, py + 6, 28, 3, '#a0683a'); f(m, px + 2, py + 10, 28, 3, '#a0683a'); f(m, px + 4, py + 13, 2, 3, '#5a3a22'); f(m, px + 26, py + 13, 2, 3, '#5a3a22'); if (!OCEAN) f(m, px + 2, py + 5, 28, 1, '#fff'); break;
      case 'gift': f(m, px + 3, py + 6, 10, 9, '#e0435a'); f(m, px + 7, py + 6, 2, 9, '#ffd65a'); f(m, px + 3, py + 9, 10, 2, '#ffd65a'); f(m, px + 5, py + 3, 2, 3, '#ffd65a'); f(m, px + 9, py + 3, 2, 3, '#ffd65a'); break;
      case 'bush': if (OCEAN && o.border) { f(m, px, py, T, T, '#1e88b8'); f(m, px, py + 4, T, 5, '#2aa3c8'); f(m, px + ((o.x * 5) % 9), py + ((o.x + o.y) % 2) * 6 + 3, 6, 1, '#7fe3f0'); break; }
        disc(m, px + 8, py + 9, 6, '#2f7d4e'); disc(m, px + 7, py + 8, 4, '#3f8f5a'); if (!OCEAN) { f(m, px + 4, py + 3, 8, 2, '#fff'); f(m, px + 3, py + 4, 2, 1, '#fff'); } break;
      case 'roue': f(m, px + 46, py + 48, 4, 62, '#5a5a6a'); f(m, px + 30, py + 106, 36, 6, '#5a5a6a'); f(m, px + 20, py + 100, 56, 6, '#7a7a8a'); break;
      case 'manege': f(m, px + 4, py + 56, 88, 22, '#e0435a'); f(m, px + 4, py + 62, 88, 4, '#ffd65a'); f(m, px + 46, py + 14, 4, 46, '#d8b04a'); break;
      case 'stand': { const k = o.k % 4, col = ['#ff7eb6', '#f0a040', '#e0435a', '#8a6ad1'][k], nom = ['BARBAPAPA', 'CHURROS', 'POMMES', 'CRÊPES'][k];
        f(m, px + 3, py + 8, 2, 24, '#5a3a22'); f(m, px + 43, py + 8, 2, 24, '#5a3a22');
        f(m, px + 5, py + 10, 38, 12, '#2a1a22'); f(m, px + 5, py + 10, 38, 1, '#000');
        disc(m, px + 24, py + 15, 4, ['#f2c6a0', '#d9a57a', '#a8704a', '#f6d2b5'][k]); f(m, px + 20, py + 18, 9, 4, col); f(m, px + 21, py + 10, 7, 3, ['#2a1a10', '#c98a3a', '#111', '#7a4a2e'][k]); f(m, px + 22, py + 15, 1, 1, '#222'); f(m, px + 26, py + 15, 1, 1, '#222');
        awning(m, px + 1, py + 1, 46, 7, col, '#fff');
        f(m, px + 3, py + 21, 42, 11, '#a0683a'); f(m, px + 3, py + 21, 42, 2, '#c99a5e'); f(m, px + 5, py + 24, 38, 7, col); f(m, px + 5, py + 24, 38, 1, '#fff');
        fitLabel(m, nom, px + 24, py + 30, 36, 5, '#fff', '#3a2a22');
        if (k === 0) for (let q = 0; q < 3; q++) { f(m, px + 9 + q * 13, py + 17, 1, 5, '#fff'); disc(m, px + 9 + q * 13, py + 15, 3, ['#ffb3d9', '#b3e0ff', '#ffd6f0'][q]); }
        if (k === 1) for (let q = 0; q < 4; q++) { f(m, px + 8 + q * 3, py + 14 + (q % 2), 2, 7, '#c8823a'); f(m, px + 36 - q * 3, py + 14 + (q % 2), 2, 7, '#c8823a'); }
        if (k === 2) for (let q = 0; q < 3; q++) { f(m, px + 9 + q * 13, py + 14, 1, 4, '#c99a5e'); disc(m, px + 9 + q * 13, py + 19, 3, '#d8142c'); f(m, px + 8 + q * 13, py + 17, 1, 1, '#ff8a9a'); }
        if (k === 3) { for (let q = 0; q < 4; q++) f(m, px + 7, py + 20 - q * 2, 10, 2, q % 2 ? '#f2c66a' : '#e8b04a'); f(m, px + 9, py + 13, 6, 1, '#6a3a1a'); for (let q = 0; q < 4; q++) f(m, px + 31, py + 20 - q * 2, 10, 2, q % 2 ? '#f2c66a' : '#e8b04a'); }
        break; }
      case 'flagLGBT': f(m, px + 2, py, 1, 32, '#5a3a22'); ['#e40303', '#ff8c00', '#ffed00', '#008026', '#004dff', '#750787'].forEach((c, k) => f(m, px + 3, py + 1 + k * 2, 12, 2, c)); break;
      case 'billboard': f(m, px + 4, py + 40, 3, 24, '#3c3c4a'); f(m, px + 88, py + 40, 3, 24, '#3c3c4a'); f(m, px, py, 96, 44, '#111'); f(m, px + 2, py + 2, 92, 40, '#1b1b1b');
        f(m, px + 4, py + 4, 30, 36, '#2b2b2b'); disc(m, px + 19, py + 16, 7, '#9ae64a'); f(m, px + 12, py + 16, 14, 20, '#1b1b1b'); f(m, px + 11, py + 9, 4, 22, '#9ae64a'); f(m, px + 23, py + 9, 4, 22, '#111'); disc(m, px + 19, py + 18, 4, '#f2d2b5'); f(m, px + 16, py + 17, 2, 1, '#222'); f(m, px + 21, py + 17, 2, 1, '#222');
        m.font = 'bold 9px monospace'; m.fillStyle = '#9ae64a'; m.textAlign = 'left'; m.fillText('BILLIE', px + 40, py + 16); m.fillText('EILISH', px + 40, py + 27); m.font = '6px monospace'; m.fillStyle = '#fff'; m.fillText('LIVE · RATVILLE', px + 38, py + 37); break;
      case 'pond': if (!OCEAN) { f(m, px, py, o.w * T, 1, '#7fb6d6'); f(m, px, py + o.h * T - 1, o.w * T, 1, '#7fb6d6'); } break;
      case 'chapiteau': { const W3 = o.w * T, H3 = o.h * T; for (let k = 0; k < W3 - 4; k += 8) f(m, px + 2 + k, py + 26, 8, H3 - 26, (k / 8) % 2 ? '#fff' : '#d8342c'); f(m, px + 2, py + H3 - 2, W3 - 4, 2, '#7a1a1a');
        for (let j = 0; j < 26; j++) { const hw = Math.round((j / 26) * (W3 / 2 - 1)); for (let i = -hw; i < hw; i++) f(m, px + W3 / 2 + i, py + 2 + j, 1, 1, (Math.floor((i + 40) / (3 + j / 4))) % 2 ? '#fff' : '#d8342c'); } f(m, px + 2, py + 27, W3 - 4, 2, '#ffd65a');
        f(m, px + W3 / 2 - 1, py - 8, 2, 12, '#5a3a22'); f(m, px + W3 / 2 + 1, py - 8, 8, 5, '#5ad1ff'); for (let j = 0; j < 22; j++) { const hw = Math.round(j / 2); f(m, px + W3 / 2 - hw, py + H3 - 22 + j, hw * 2, 1, '#2a0a10'); } f(m, px + W3 / 2 - 12, py + H3 - 24, 6, 6, '#ffd65a'); f(m, px + W3 / 2 + 6, py + H3 - 24, 6, 6, '#ffd65a'); break; }
      case 'ballons': f(m, px + 6, py + 14, 36, 14, '#5ad1ff'); f(m, px + 6, py + 14, 36, 3, '#fff'); f(m, px + 8, py + 26, 6, 6, '#333'); f(m, px + 34, py + 26, 6, 6, '#333'); disc(m, px + 11, py + 29, 2, '#888'); disc(m, px + 37, py + 29, 2, '#888'); f(m, px + 22, py + 6, 2, 8, '#888'); break;
      case 'sign': f(m, px + 7, py + 8, 2, 8, '#6b4226'); f(m, px + 1, py + 2, 14, 8, '#5a3a22'); f(m, px + 2, py + 3, 12, 6, '#c99a5e'); f(m, px + 4, py + 5, 8, 1, '#5a3a22'); f(m, px + 4, py + 7, 5, 1, '#5a3a22'); break;
      case 'goal': f(m, px + 4, py, 8, 32, '#fff'); f(m, px + 6, py + 2, 4, 28, '#cfe3d0'); for (let k = 4; k < 30; k += 4) f(m, px + 6, py + k, 4, 1, '#fff'); break;
      case 'line': if (o.dir === 'h') f(m, px, py + 7, T, 2, '#fff'); else f(m, px + 7, py, 2, o.h * T, '#fff'); if (o.dir === 'v') { m.strokeStyle = '#fff'; m.lineWidth = 2; m.beginPath(); m.arc(px + 8, py + 32, 14, 0, Math.PI * 2); m.stroke(); } break;
      case 'temple': { // petite pyramide maya à degrés
        const Wt = o.w * T, Ht = o.h * T, N = o.h + 1, pierre = ['#b9a27a', '#ad966e', '#a28b63', '#97805a', '#8d7652'];
        f(m, px + 2, py + Ht - 3, Wt - 2, 4, 'rgba(0,0,0,.18)');
        for (let k = 0; k < N; k++) { const ins = k * Math.floor(Wt / (2 * N + 2)), hh = Math.floor((Ht - 14) / N), y = py + Ht - (k + 1) * hh;
          f(m, px + ins, y, Wt - 2 * ins, hh, pierre[k % 5]); f(m, px + ins, y, Wt - 2 * ins, 2, '#d1bc93'); f(m, px + ins, y + hh - 1, Wt - 2 * ins, 1, '#6f5c3e');
          for (let b = px + ins + 3; b < px + Wt - ins - 3; b += 7) f(m, b, y + 3 + (k % 2) * 2, 2, 1, '#7d6a4a');
          if (k % 2 === 0) { f(m, px + ins, y + 2, 3, 2, '#6a8f48'); f(m, px + Wt - ins - 4, y + hh - 4, 3, 2, '#5f8540'); } }
        const sw = Math.max(10, Math.floor(Wt / 4)), sx = px + Wt / 2 - sw / 2; // grand escalier central
        f(m, sx, py + 12, sw, Ht - 12, '#cdb68c'); for (let y = py + 14; y < py + Ht; y += 3) f(m, sx, y, sw, 1, '#a68f66'); f(m, sx - 2, py + 12, 2, Ht - 12, '#7d6a4a'); f(m, sx + sw, py + 12, 2, Ht - 12, '#7d6a4a');
        const tw = sw + 10, tx = px + Wt / 2 - tw / 2; // le petit sanctuaire au sommet
        f(m, tx, py + 2, tw, 11, '#a88f66'); f(m, tx, py + 2, tw, 2, '#c94a3a'); f(m, tx + 2, py, tw - 4, 2, '#c94a3a'); f(m, tx + tw / 2 - 3, py + 5, 6, 8, '#2a1d14');
        f(m, tx + 1, py + 5, 2, 2, '#2fb39a'); f(m, tx + tw - 3, py + 5, 2, 2, '#2fb39a'); break; }
      case 'plaza': { // dallage façon talavera
        const pal = ['#2a5aa8', '#f2ead8', '#e0b13a', '#f2ead8'];
        for (let j = 0; j < o.h * 2; j++) for (let i = 0; i < o.w * 2; i++) { const x = px + i * 8, y = py + j * 8; f(m, x, y, 8, 8, (i + j) % 2 ? '#f2ead8' : '#e8dcc2'); f(m, x, y, 8, 1, 'rgba(120,90,50,.25)'); f(m, x, y, 1, 8, 'rgba(120,90,50,.25)');
          if ((i + j) % 2 === 0) { f(m, x + 3, y + 1, 2, 6, pal[0]); f(m, x + 1, y + 3, 6, 2, pal[0]); f(m, x + 3, y + 3, 2, 2, pal[2]); } }
        break; }
      case 'poteau': f(m, px + 7, py - 6, 2, 22, '#6b4226'); f(m, px + 6, py - 7, 4, 2, '#8a5a32'); f(m, px + 5, py + 14, 6, 2, 'rgba(0,0,0,.2)'); break;
      case 'papel': { // guirlande de papel picado entre deux poteaux
        const L = o.w * T, cols = ['#e0435a', '#ffb02e', '#2fb39a', '#8a4fd8', '#ff6fa8', '#3a8ee0'];
        for (let x = 0; x < L; x++) { const y = py - 5 + Math.round(Math.sin(x / L * Math.PI) * 7); f(m, px + 8 + x, y, 1, 1, '#4a3a2a'); if (x % 9 === 0 && x > 2 && x < L - 6) { const c = cols[(x / 9 | 0) % 6]; f(m, px + 8 + x, y + 1, 7, 7, c); f(m, px + 10 + x, y + 3, 1, 1, '#fff7'); f(m, px + 12 + x, y + 5, 1, 1, '#fff7'); f(m, px + 9 + x, y + 7, 1, 1, c); f(m, px + 13 + x, y + 7, 1, 1, c); } }
        break; }
      case 'agave': for (let k = -3; k <= 3; k++) { const h = 9 - Math.abs(k) * 2; f(m, px + 7 + k * 2, py + 14 - h, 2, h, k % 2 ? '#4f8f7a' : '#5fa38c'); } f(m, px + 3, py + 13, 10, 2, '#3f7563'); break;
      case 'cactus': f(m, px + 6, py + 2, 4, 14, '#2f8a4e'); f(m, px + 2, py + 6, 3, 2, '#2f8a4e'); f(m, px + 2, py + 3, 2, 4, '#2f8a4e'); f(m, px + 11, py + 8, 3, 2, '#2f8a4e'); f(m, px + 12, py + 4, 2, 5, '#2f8a4e'); f(m, px + 7, py + 2, 1, 14, '#46a866'); f(m, px + 7, py + 1, 2, 1, '#e0435a'); break;
      case 'taco': f(m, px + 2, py + 8, 2, 24, '#5a3a22'); f(m, px + 28, py + 8, 2, 24, '#5a3a22'); f(m, px + 4, py + 9, 24, 12, '#2a1a22');
        disc(m, px + 16, py + 14, 4, '#c98a6a'); f(m, px + 11, py + 9, 10, 3, '#c99a3a'); f(m, px + 9, py + 11, 14, 1, '#e8c060'); f(m, px + 13, py + 18, 7, 3, '#e0435a');
        awning(m, px + 1, py + 1, 30, 7, '#2fb39a', '#fff', 6);
        f(m, px + 2, py + 20, 28, 12, '#a0683a'); f(m, px + 2, py + 20, 28, 2, '#c99a5e'); f(m, px + 4, py + 23, 24, 8, '#e0435a'); f(m, px + 4, py + 23, 24, 1, '#ffd65a');
        fitLabel(m, 'TACOS', px + 16, py + 30, 22, 6, '#fff', '#5a1a1a');
        for (let q = 0; q < 2; q++) { const tx = px + 6 + q * 14; f(m, tx, py + 18, 8, 3, '#e8c060'); f(m, tx + 1, py + 17, 6, 1, '#4fa36b'); f(m, tx + 2, py + 16, 2, 1, '#e0435a'); }
        break;
      case 'pinata': f(m, px + 7, py, 1, 10, '#5a3a22'); ['#e0435a', '#ffd65a', '#2fb39a', '#5ad1ff'].forEach((c, k) => f(m, px + 2, py + 10 + k * 3, 12, 3, c)); f(m, px + 11, py + 6, 4, 5, '#e0435a'); f(m, px + 3, py + 22, 2, 4, '#2fb39a'); f(m, px + 10, py + 22, 2, 4, '#2fb39a'); break;
      case 'sombrero': disc(m, px + 8, py + 11, 7, '#c99a3a'); disc(m, px + 8, py + 8, 4, '#e8c060'); f(m, px + 4, py + 10, 8, 1, '#e0435a'); break;
      case 'fence': f(m, px + 1, py + 3, 3, 12, '#a0683a'); f(m, px + 12, py + 3, 3, 12, '#a0683a'); f(m, px, py + 6, 16, 2, '#c08850'); f(m, px, py + 11, 16, 2, '#c08850'); f(m, px + 1, py + 2, 3, 1, '#fff'); f(m, px + 12, py + 2, 3, 1, '#fff'); break;
      case 'pizza': f(m, px, py + 10, 32, 22, '#fff'); for (let k = 0; k < 32; k += 8) { f(m, px + k, py + 2, 4, 8, '#2f9a4e'); f(m, px + k + 4, py + 2, 4, 8, '#e0435a'); }
        f(m, px + 2, py + 12, 28, 2, '#e0e0e0'); disc(m, px + 16, py + 21, 7, '#f2c26b'); disc(m, px + 16, py + 21, 5, '#e0603a'); f(m, px + 13, py + 19, 2, 2, '#fff'); f(m, px + 18, py + 22, 2, 2, '#fff'); f(m, px + 15, py + 24, 2, 1, '#2f9a4e'); break;
      case 'fountain': disc(m, px + 16, py + 18, 13, '#b8b8c4'); disc(m, px + 16, py + 18, 10, '#7fc8ee'); f(m, px + 14, py + 6, 4, 12, '#b8b8c4'); disc(m, px + 16, py + 6, 4, '#a9daf2'); break;
      case 'flagIT': f(m, px + 2, py, 1, 16, '#5a3a22'); f(m, px + 3, py + 1, 4, 7, '#2f9a4e'); f(m, px + 7, py + 1, 4, 7, '#fff'); f(m, px + 11, py + 1, 4, 7, '#e0435a'); break;
    }
  }
  const ROOFS = ['#5b8fd6', '#d9604a', '#4fa36b', '#d98a3a', '#8a6ad1', '#3fb0b0'];
  function drawHouse(c, h) {
    const x0 = h.x * T, y0 = h.y * T, W = h.w * T, H = h.h * T;
    let roof = ROOFS[h.n % ROOFS.length], wall = '#f6ead0';
    if (h.n === 11) { roof = '#ec6fa8'; wall = '#fff1f7'; }
    if (h.n === 17) { roof = '#c0392b'; wall = '#fff6e0'; }
    if (h.big) { roof = '#e2557a'; wall = '#fff4f4'; }
    const roofH = Math.round(H * 0.52), dark = shade(roof, -0.28), outl = '#4a3328';
    f(c, x0 + 5, y0 + roofH - 2, W - 10, H - roofH + 2, outl); f(c, x0 + 6, y0 + roofH - 1, W - 12, H - roofH, wall);
    for (let k = x0 + 6; k < x0 + W - 6; k += 8) f(c, k, y0 + roofH, 1, H - roofH - 3, shade(wall, -0.05));
    f(c, x0 + 6, y0 + H - 3, W - 12, 3, '#d8c8a8');
    // cheminée
    f(c, x0 + W - 22, y0 + 4, 9, 14, outl); f(c, x0 + W - 21, y0 + 5, 7, 13, '#a0523a'); f(c, x0 + W - 23, y0 + 2, 11, 3, OCEAN ? outl : '#fff');
    // toit
    for (let i = 0; i < roofH; i++) { const ins = Math.round((roofH - 1 - i) * 0.5); f(c, x0 + ins, y0 + i, W - 2 * ins, 1, outl);
      f(c, x0 + ins + 1, y0 + i, W - 2 * ins - 2, 1, i < 4 && !OCEAN ? '#ffffff' : (i % 6 === 0 ? dark : roof)); }
    for (let k = 6; k < W - 6; k += 7) { const ins = Math.round((roofH - 5) * 0.5); if (k > ins + 1 && k < W - ins - 2 && !OCEAN) f(c, x0 + k, y0 + 4, 2, 1 + ((k * 7) % 3), '#fff'); }
    f(c, x0, y0 + roofH - 2, W, 2, outl);
    // guirlande
    const gcols = ['#ff5a5a', '#ffd65a', '#5ad1ff', '#7cff7c'];
    for (let k = x0 + 8, i = 0; k < x0 + W - 8; k += 6, i++) f(c, k, y0 + roofH + 1 + (i % 2), 2, 2, gcols[i % 4]);
    // porte
    const dw = h.big ? 24 : 16, dh = h.big ? 30 : 20, dx = x0 + W / 2 - dw / 2, dy = y0 + H - dh - 1;
    f(c, dx - 1, dy - 1, dw + 2, dh + 1, outl); f(c, dx, dy, dw, dh, '#9a5a32'); f(c, dx + 2, dy + 2, dw - 4, dh / 2 - 3, '#b06a3c'); f(c, dx + 2, dy + dh / 2 + 1, dw - 4, dh / 2 - 3, '#b06a3c');
    f(c, dx + dw - 5, dy + dh / 2, 2, 2, '#ffd65a');
    h.door = { x: dx, y: dy, w: dw, h: dh };
    // fenêtres
    h.wins = [];
    const wy = y0 + roofH + 6, wxs = h.big ? [x0 + 14, x0 + 44, x0 + W - 58, x0 + W - 28] : [x0 + 11, x0 + W - 23];
    wxs.forEach(wx => { f(c, wx - 1, wy - 1, 14, 12, outl); f(c, wx, wy, 12, 10, '#8cc4ea'); f(c, wx + 5, wy, 2, 10, '#fff'); f(c, wx, wy + 4, 12, 2, '#fff'); f(c, wx - 2, wy + 10, 16, 2, '#fff'); h.wins.push({ x: wx, y: wy }); });
    // panneau du numéro
    if (h.big) {
      pattern(c, HEART, x0 + W / 2 - 21, y0 + 6, { x: outl }, 6); pattern(c, HEART, x0 + W / 2 - 18, y0 + 9, { x: '#ff8fb8' }, 5.2);
      drawNum(c, '26', x0 + W / 2, y0 + 16, 3, '#fff');
    } else {
      const sw = h.n > 9 ? 22 : 16, sx = x0 + W / 2 - sw / 2, sy = y0 + 9;
      f(c, sx - 1, sy - 1, sw + 2, 16, outl); f(c, sx, sy, sw, 14, (h.n === 11 || h.n === 17) ? '#ffe27a' : '#fbeec4');
      drawNum(c, String(h.n), x0 + W / 2, sy + 2, 2, (h.n === 11 || h.n === 17) ? '#c2185b' : '#5a3a22');
    }
    if (h.n === 11) { pattern(c, HEART, x0 + 7, y0 + roofH + 22, { x: '#ec6fa8' }, 1); pattern(c, HEART, x0 + W - 14, y0 + roofH + 22, { x: '#ec6fa8' }, 1); }
    if (h.n === 17) { f(c, x0 + 14, y0 + 6, 3, roofH - 8, '#ffd65a'); f(c, x0 + W - 17 - 8, y0 + 18, 3, roofH - 20, '#ffd65a'); }
  }
  function drawBldg(c, b) {
    const x0 = b.x * T, y0 = b.y * T, W = b.w * T, H = b.h * T, outl = '#1a1222';
    if (b.id === 'concert') {
      const cx0 = x0 + W / 2, gold = '#d8b04a';
      f(c, x0, y0 + 10, W, H - 10, outl); f(c, x0 + 2, y0 + 12, W - 4, H - 14, '#241430');
      for (let k = x0 + 4; k < x0 + W - 4; k += 12) { f(c, k, y0 + 12, 6, H - 14, '#2e1a3e'); f(c, k + 6, y0 + 12, 1, H - 14, '#1a0e24'); }
      f(c, x0 - 4, y0, W + 8, 14, outl); f(c, x0 - 2, y0 + 2, W + 4, 10, '#120a1a'); if (!OCEAN) f(c, x0 - 2, y0, W + 4, 2, '#ffffff'); else f(c, x0 - 2, y0 + 2, W + 4, 2, '#3aa9c9');
      fitLabel(c, 'SALLE DE CONCERT', cx0, y0 + 11, W - 20, 6, '#ffd65a', '#000');
      b.screen = { x: x0 + 16, y: y0 + 18, w: W - 32, h: 44 }; f(c, b.screen.x - 3, b.screen.y - 3, b.screen.w + 6, b.screen.h + 6, '#000'); f(c, b.screen.x - 2, b.screen.y - 2, b.screen.w + 4, b.screen.h + 4, '#3a3a44'); f(c, b.screen.x, b.screen.y, b.screen.w, b.screen.h, '#050805');
      [[x0 + 8, y0 + 72], [x0 + W - 36, y0 + 72]].forEach(([px, py]) => { f(c, px - 2, py - 2, 32, 40, gold); f(c, px, py, 28, 36, '#0b0b0b'); disc(c, px + 14, py + 13, 7, '#1a1a1a'); f(c, px + 8, py + 6, 12, 3, '#9ae64a'); disc(c, px + 14, py + 14, 4, '#f2d2b5'); f(c, px + 7, py + 20, 14, 8, '#1a1a1a'); label(c, 'BILLIE', px + 14, py + 33, 5, '#9ae64a', '#000'); });
      const dx = cx0 - 18, dy = y0 + H - 38; f(c, dx - 3, dy - 3, 42, 41, outl); f(c, dx - 1, dy - 1, 38, 39, gold); f(c, dx, dy, 17, 38, '#6fb8d8'); f(c, dx + 19, dy, 17, 38, '#6fb8d8'); f(c, dx + 2, dy + 2, 4, 34, '#bfe6f5'); f(c, dx + 21, dy + 2, 4, 34, '#bfe6f5'); f(c, dx + 14, dy + 18, 2, 6, gold); f(c, dx + 20, dy + 18, 2, 6, gold);
      f(c, cx0 - 14, y0 + H, 28, 64, '#1a1a2a'); for (let k = 0; k < 64; k += 4) { f(c, cx0 - 14, y0 + H + k, 2, 2, '#9ae64a'); f(c, cx0 + 12, y0 + H + k + 2, 2, 2, '#9ae64a'); }
      b.lights = []; for (let k = x0; k < x0 + W; k += 6) b.lights.push([k, y0 + 13]);
    } else if (b.id === 'cinema') {
      const gold = '#d8b04a', red = '#8a1f2a', cream = '#f3e6c8', cx0 = x0 + W / 2;
      f(c, x0, y0 + 6, W, H - 6, outl); f(c, x0 + 2, y0 + 8, W - 4, H - 10, cream);
      for (let j = y0 + 46; j < y0 + H - 2; j += 8) f(c, x0 + 2, j, W - 4, 1, '#e4d2ac');
      [x0 + 2, x0 + W - 14, cx0 - 50, cx0 + 38].forEach(px => { f(c, px, y0 + 8, 12, H - 10, red); f(c, px + 2, y0 + 8, 2, H - 10, '#a8323e'); f(c, px + 5, y0 + 8, 1, H - 10, gold); f(c, px - 1, y0 + H - 8, 14, 6, '#5a1018'); });
      f(c, x0 - 4, y0, W + 8, 8, outl); f(c, x0 - 2, y0 + 2, W + 4, 4, gold); f(c, x0 - 2, y0 + 6, W + 4, 2, '#5a3a10');
      if (!OCEAN) f(c, x0 - 2, y0 - 1, W + 4, 2, '#ffffff');
      for (let k = 0; k < 4; k++) f(c, cx0 - 26 + k * 6, y0 - 2 - k * 3, 52 - k * 12, 3, k % 2 ? gold : red);
      const mx = x0 + 18, my = y0 + 12, mw = W - 36, mh = 30;
      f(c, mx - 3, my - 3, mw + 6, mh + 6, outl); f(c, mx - 1, my - 1, mw + 2, mh + 2, red); f(c, mx + 4, my + 4, mw - 8, mh - 8, '#fffaf0');
      c.font = 'bold 7px monospace'; c.textAlign = 'center'; c.fillStyle = '#111'; c.fillText('LA FEMME DE MÉNAGE', cx0, my + 14); c.fillStyle = '#c0101a'; c.fillText("★ L'HOTISTE ★", cx0, my + 23);
      b.lights = []; for (let k = mx; k <= mx + mw - 2; k += 6) { b.lights.push([k, my - 1]); b.lights.push([k, my + mh - 1]); } for (let k = my + 5; k < my + mh - 2; k += 6) { b.lights.push([mx - 1, k]); b.lights.push([mx + mw - 1, k]); }
      const bx = x0 + W - 34, by = y0 - 40; f(c, bx, by, 20, 50, outl); f(c, bx + 2, by + 2, 16, 46, red); c.font = 'bold 8px monospace'; c.fillStyle = '#ffd65a'; ['C', 'I', 'N', 'É'].forEach((l, k) => c.fillText(l, bx + 10, by + 12 + k * 10));
      for (let k = by + 3; k < by + 48; k += 5) { b.lights.push([bx, k]); b.lights.push([bx + 18, k]); }
      b.lights.forEach(([lx, ly]) => f(c, lx, ly, 2, 2, '#7a5a20'));
      b.posters = [];
      [[x0 + 18, y0 + 50], [x0 + W - 54, y0 + 50]].forEach(([px, py], k) => { f(c, px - 3, py - 3, 42, 62, outl); f(c, px - 2, py - 2, 40, 60, gold); f(c, px, py, 36, 56, k ? '#151515' : '#d9b23a');
        if (k) { f(c, px, py, 12, 56, '#0f1a12'); for (let q = 0; q < 56; q += 4) f(c, px + 11 + (q % 8 ? 1 : 0), py + q, 3, 4, '#eee'); disc(c, px + 25, py + 24, 9, '#c98a6a'); f(c, px + 19, py + 21, 4, 2, '#222'); f(c, px + 27, py + 21, 4, 2, '#222'); f(c, px + 21, py + 29, 8, 2, '#fff'); c.font = 'bold 5px monospace'; c.fillStyle = '#fff'; c.fillText("L'HOTISTE", px + 18, py + 50); }
        else { disc(c, px + 11, py + 22, 8, '#e0b080'); disc(c, px + 25, py + 22, 8, '#f2d27a'); f(c, px + 16, py + 30, 4, 10, '#2a4a8a'); c.font = 'bold 5px monospace'; c.fillStyle = '#ffef5a'; c.fillText('FEMME DE', px + 18, py + 46); c.fillText('MÉNAGE', px + 18, py + 52); }
        b.posters.push({ x: px, y: py, w: 36, h: 56 }); });
      const tx = cx0 - 16, ty = y0 + 50; f(c, tx - 2, ty - 2, 36, 32, outl); f(c, tx, ty, 32, 28, '#a8323e'); f(c, tx + 4, ty + 4, 24, 13, '#7fd6e8'); f(c, tx + 6, ty + 5, 5, 11, '#bff3ff'); f(c, tx + 2, ty + 18, 28, 2, gold); c.font = 'bold 5px monospace'; c.fillStyle = '#ffd65a'; c.fillText('TICKETS', cx0, ty + 26);
      const dx = cx0 - 20, dy = y0 + H - 36; f(c, dx - 2, dy - 2, 44, 38, outl); f(c, dx, dy, 19, 36, '#3a0a10'); f(c, dx + 21, dy, 19, 36, '#3a0a10'); f(c, dx + 3, dy + 3, 13, 20, '#7fd6e8'); f(c, dx + 24, dy + 3, 13, 20, '#7fd6e8'); f(c, dx + 4, dy + 4, 3, 18, '#d8f6ff'); f(c, dx + 25, dy + 4, 3, 18, '#d8f6ff'); f(c, dx + 15, dy + 25, 2, 6, gold); f(c, dx + 23, dy + 25, 2, 6, gold);
      f(c, cx0 - 14, y0 + H, 28, 64, '#b01e2e'); f(c, cx0 - 14, y0 + H, 2, 64, gold); f(c, cx0 + 12, y0 + H, 2, 64, gold); for (let k = 0; k < 64; k += 8) f(c, cx0 - 12, y0 + H + k, 24, 1, '#9a1424');
      [cx0 - 24, cx0 + 21].forEach(px => { for (let k = 0; k < 3; k++) { f(c, px, y0 + H + 6 + k * 20, 3, 11, gold); disc(c, px + 1, y0 + H + 5 + k * 20, 2, '#ffd65a'); } f(c, px + 1, y0 + H + 10, 1, 42, '#c0392b'); f(c, px + 2, y0 + H + 10, 1, 42, '#8a1f2a'); });
    } else if (b.id === 'musee') {
      // inspiré du musée des Beaux-Arts de Lyon (palais Saint-Pierre, place des Terreaux) : façade classique en pierre blonde
      const cx0 = x0 + W / 2, pierre = '#e9d9b4', joint = '#d6c398', ombre = '#c4ae80', ardoise = '#4a5563', gold = '#d8b04a';
      // toit d'ardoise
      f(c, x0, y0 + 2, W, 14, outl); f(c, x0 + 2, y0 + 4, W - 4, 10, ardoise); for (let k = x0 + 4; k < x0 + W - 4; k += 6) f(c, k, y0 + 5, 1, 8, '#3a4452');
      if (!OCEAN) f(c, x0 + 2, y0 + 2, W - 4, 3, '#fff');
      [x0 + 24, x0 + W - 34].forEach(lx => { f(c, lx, y0 - 2, 10, 10, outl); f(c, lx + 1, y0 - 1, 8, 8, ardoise); f(c, lx + 3, y0 + 1, 4, 5, '#cfe6f5'); });
      // corps en pierre
      f(c, x0, y0 + 16, W, H - 22, outl); f(c, x0 + 2, y0 + 17, W - 4, H - 24, pierre);
      for (let j = y0 + 22; j < y0 + H - 8; j += 6) f(c, x0 + 2, j, W - 4, 1, joint);
      f(c, x0 + 2, y0 + 54, W - 4, 3, ombre); f(c, x0 + 2, y0 + 17, W - 4, 3, ombre); // corniches
      // pilastres
      for (let k = 0; k < 7; k++) { const px = x0 + 8 + k * ((W - 22) / 6); f(c, px, y0 + 20, 5, H - 28, '#f3e6c6'); f(c, px + 4, y0 + 20, 1, H - 28, ombre); }
      // fenêtres cintrées sur deux niveaux
      const fen = (fx, fy, fw, fh) => { f(c, fx - 1, fy + 3, fw + 2, fh - 2, outl); disc(c, fx + fw / 2, fy + 4, fw / 2 + 1, outl); f(c, fx, fy + 4, fw, fh - 4, '#3a5a78'); disc(c, fx + fw / 2, fy + 4, fw / 2, '#3a5a78'); f(c, fx + fw / 2, fy, 1, fh, '#c9d8e4'); f(c, fx, fy + fh / 2, fw, 1, '#c9d8e4'); f(c, fx + 1, fy + 5, 2, fh - 8, '#7aa2c2'); };
      for (let k = 0; k < 6; k++) { const fx = x0 + 15 + k * ((W - 22) / 6); if (Math.abs(fx + 5 - cx0) < 18) continue; fen(fx, y0 + 26, 10, 22); fen(fx, y0 + 62, 10, 26); }
      // portail central à fronton
      f(c, cx0 - 20, y0 + 22, 40, H - 30, '#f3e6c6'); f(c, cx0 - 20, y0 + 22, 1, H - 30, ombre); f(c, cx0 + 19, y0 + 22, 1, H - 30, ombre);
      c.fillStyle = outl; c.beginPath(); c.moveTo(cx0 - 24, y0 + 30); c.lineTo(cx0, y0 + 16); c.lineTo(cx0 + 24, y0 + 30); c.fill();
      c.fillStyle = '#f3e6c6'; c.beginPath(); c.moveTo(cx0 - 20, y0 + 29); c.lineTo(cx0, y0 + 19); c.lineTo(cx0 + 20, y0 + 29); c.fill();
      disc(c, cx0, y0 + 25, 3, gold);
      f(c, cx0 - 18, y0 + 31, 36, 12, '#1a1222'); label(c, 'Musée', cx0, y0 + 41, 12, '#ffd65a', '#000', SCRIPT);
      f(c, cx0 - 11, y0 + H - 38, 22, 30, outl); disc(c, cx0, y0 + H - 37, 11, outl); f(c, cx0 - 9, y0 + H - 36, 18, 28, '#5a2a1a'); disc(c, cx0, y0 + H - 36, 9, '#5a2a1a'); f(c, cx0, y0 + H - 44, 1, 36, '#3a1a10'); f(c, cx0 - 4, y0 + H - 22, 2, 3, gold); f(c, cx0 + 3, y0 + H - 22, 2, 3, gold);
      // bannières d'expo
      [[cx0 - 34, '#c2185b'], [cx0 + 24, '#2a6ab0']].forEach(([bx, col]) => { f(c, bx, y0 + 60, 10, 30, col); f(c, bx, y0 + 90, 3, 3, col); f(c, bx + 7, y0 + 90, 3, 3, col); f(c, bx + 2, y0 + 64, 6, 8, '#fff7e0'); f(c, bx + 3, y0 + 66, 4, 3, col); });
      // soubassement + marches
      f(c, x0 + 2, y0 + H - 8, W - 4, 2, ombre); for (let k = 0; k < 3; k++) f(c, cx0 - 16 - k * 3, y0 + H - 6 + k * 2, 32 + k * 6, 2, k % 2 ? '#d9cfb8' : '#e8dfca');
      fitLabel(c, 'BEAUX-ARTS · RATVILLE', cx0, y0 + 14, W - 70, 5, '#fff7e0', '#1a1222');
      b.lights = []; for (let k = x0 + 10; k < x0 + W - 8; k += 12) b.lights.push([k, y0 + 57]);
    } else if (b.id === 'danse') {
      const cx0 = x0 + W / 2, gold = '#d8b04a';
      f(c, x0, y0 + 10, W, H - 10, outl); f(c, x0 + 2, y0 + 12, W - 4, H - 14, '#f3d9e4'); for (let k = x0 + 6; k < x0 + W - 4; k += 8) f(c, k, y0 + 14, 1, H - 18, '#ebc6d6');
      f(c, x0 + 2, y0 + H - 10, W - 4, 8, '#c2185b'); f(c, x0 + 2, y0 + H - 10, W - 4, 1, gold);
      awning(c, x0 - 4, y0 + 1, W + 8, 9, '#c2185b', '#fff', 8);
      f(c, x0 + 14, y0 + 16, W - 28, 30, '#2a0f24'); f(c, x0 + 14, y0 + 16, W - 28, 1, gold); f(c, x0 + 14, y0 + 45, W - 28, 1, gold);
      b.enseigne = { x: cx0, y: y0 + 34 };
      label(c, 'Chez Meïssou', cx0, y0 + 34, 18, '#6a2a4a', null, SCRIPT);
      fitLabel(c, 'MAISON DE LA DANSE', cx0, y0 + 43, W - 40, 5, '#ffd65a', '#2a0f24');
      const mx = x0 + 26, my = y0 + 66; disc(c, mx, my, 15, gold); disc(c, mx, my, 13, '#2a0f24'); disc(c, mx, my + 1, 12, '#ff9ec8');
      [[-9, -8], [-4, -11], [2, -11], [8, -8], [-11, -2], [10, -2], [-10, 4], [9, 4]].forEach(([dx2, dy2], k) => disc(c, mx + dx2, my + dy2, 4, k % 2 ? '#e0b850' : '#f2d27a'));
      disc(c, mx, my + 1, 7, '#f6d2b5'); f(c, mx - 4, my - 1, 2, 2, '#2f9a4e'); f(c, mx + 2, my - 1, 2, 2, '#2f9a4e'); f(c, mx - 4, my - 2, 2, 1, '#fff'); f(c, mx - 2, my + 4, 4, 1, '#c2185b'); f(c, mx - 5, my + 2, 2, 1, '#ff9ec8'); f(c, mx + 3, my + 2, 2, 1, '#ff9ec8');
      b.portrait = { x: mx, y: my };
      b.fenetre = { x: x0 + W - 46, y: y0 + 52, w: 32, h: 26 }; const fw = b.fenetre; f(c, fw.x - 3, fw.y - 3, fw.w + 6, fw.h + 6, gold); f(c, fw.x - 1, fw.y - 1, fw.w + 2, fw.h + 2, outl); f(c, fw.x, fw.y, fw.w, fw.h, '#ffe9a8');
      const dx = cx0 - 14, dy = y0 + H - 36; f(c, dx - 2, dy - 2, 32, 36, outl); f(c, dx, dy, 13, 34, '#8a1f4a'); f(c, dx + 15, dy, 13, 34, '#8a1f4a'); f(c, dx + 2, dy + 2, 9, 14, '#ffd0e4'); f(c, dx + 17, dy + 2, 9, 14, '#ffd0e4'); f(c, dx + 9, dy + 20, 2, 4, gold); f(c, dx + 17, dy + 20, 2, 4, gold);
      pattern(c, HEART, cx0 - 4, dy - 9, { x: '#ff3d7f' }, 1);
      f(c, cx0 - 14, y0 + H, 28, 32, '#c2185b'); f(c, cx0 - 14, y0 + H, 2, 32, gold); f(c, cx0 + 12, y0 + H, 2, 32, gold); for (let k = 4; k < 32; k += 8) pattern(c, HEART, cx0 - 3, y0 + H + k, { x: '#ff8fb8' }, 1);
      b.lights = []; for (let k = x0 + 16; k < x0 + W - 15; k += 5) { b.lights.push([k, y0 + 14]); b.lights.push([k, y0 + 46]); }
    } else if (b.id === 'cheval' || b.id === 'carabine') {
      const cheval = b.id === 'cheval', aw = cheval ? '#2f9a4e' : '#e0435a';
      f(c, x0 + 2, y0 + 8, 3, H - 8, '#5a3a22'); f(c, x0 + W - 5, y0 + 8, 3, H - 8, '#5a3a22');
      f(c, x0 + 5, y0 + 10, W - 10, H - 12, '#2a1a2a');
      for (let k = 0; k < 9; k++) { const px = x0 + 9 + k * 7, py = y0 + 13 + (k % 2); if (k % 3 === 0) { disc(c, px + 2, py + 3, 3, '#5ad1ff'); f(c, px, py + 5, 5, 2, '#fff'); f(c, px + 4, py, 1, 2, '#5ad1ff'); } else if (k % 3 === 1) { disc(c, px + 2, py + 3, 3, '#a0683a'); disc(c, px, py, 1, '#a0683a'); disc(c, px + 4, py, 1, '#a0683a'); } else pattern(c, HEART, px - 1, py + 1, { x: '#ff6fa8' }, 1); f(c, px + 2, y0 + 10, 1, 3, '#888'); }
      f(c, x0 + 7, y0 + 22, W - 14, 14, cheval ? '#3f8f4a' : '#1a1030');
      if (cheval) { for (let k = 0; k < 3; k++) f(c, x0 + 7, y0 + 25 + k * 4, W - 14, 1, '#2f7a3a'); for (let k = 0; k < 4; k++) { const hx = x0 + 12 + ((k * 17) % (W - 34)), hy = y0 + 23 + k * 3; const hc = ['#8a5a32', '#fff', '#222', '#c99a6a'][k]; f(c, hx, hy, 6, 3, hc); f(c, hx + 5, hy - 1, 2, 2, hc); f(c, hx + 1, hy + 3, 1, 1, hc); f(c, hx + 4, hy + 3, 1, 1, hc); f(c, hx + 2, hy - 1, 2, 1, ['#e0435a', '#5ad1ff', '#ffd65a', '#b98aff'][k]); } f(c, x0 + W - 12, y0 + 22, 2, 14, '#fff'); for (let k = 0; k < 14; k += 2) f(c, x0 + W - 12, y0 + 22 + k, 2, 1, '#222'); }
      else { for (let k = 0; k < 5; k++) { const tx = x0 + 14 + k * 13, ty = y0 + 29 + (k % 2 ? -2 : 1); disc(c, tx, ty, 4, '#fff'); disc(c, tx, ty, 3, '#e0435a'); disc(c, tx, ty, 2, '#fff'); disc(c, tx, ty, 1, '#e0435a'); } for (let k = 0; k < 6; k++) f(c, x0 + 10 + k * 12, y0 + 35, 6, 1, '#ffd65a'); }
      awning(c, x0, y0, W, 9, aw, '#fff', 8);
      f(c, x0 + 3, y0 + 36, W - 6, 12, '#a0683a'); f(c, x0 + 3, y0 + 36, W - 6, 2, '#c99a5e'); f(c, x0 + 8, y0 + 39, W - 16, 8, '#3a1a10'); f(c, x0 + 8, y0 + 39, W - 16, 1, '#ffd65a');
      fitLabel(c, cheval ? 'COURSE DE CHEVAUX' : 'CARABINE', x0 + W / 2, y0 + 46, W - 20, 6, '#ffd65a', '#1a0a05');
      b.lights = []; for (let k = x0 + 4; k < x0 + W - 4; k += 6) b.lights.push([k, y0 + 18 - 8]); for (let k = y0 + 14; k < y0 + H - 6; k += 6) { b.lights.push([x0 + 2, k]); b.lights.push([x0 + W - 4, k]); }
    } else {
      const cx0 = x0 + W / 2;
      f(c, x0, y0 + 6, W, H - 6, outl); f(c, x0 + 2, y0 + 8, W - 4, H - 10, '#1c1426');
      for (let j = y0 + 10, r = 0; j < y0 + H - 2; j += 6, r++) { f(c, x0 + 2, j, W - 4, 1, '#2a1f38'); for (let i = x0 + 2 + (r % 2) * 8; i < x0 + W - 2; i += 16) f(c, i, j, 1, 6, '#2a1f38'); }
      f(c, x0 - 2, y0, W + 4, 8, outl); f(c, x0, y0 + 2, W, 4, OCEAN ? '#3aa9c9' : '#e8eef5');
      f(c, x0 + 8, y0 - 6, 10, 8, '#2a2a34'); f(c, x0 + W - 18, y0 - 6, 10, 8, '#2a2a34'); disc(c, x0 + 13, y0 - 2, 3, '#111'); disc(c, x0 + W - 13, y0 - 2, 3, '#111');
      f(c, x0 + 18, y0 + 12, W - 36, 32, '#0b0710'); f(c, x0 + 17, y0 + 11, W - 34, 1, '#3a1a3a'); f(c, x0 + 17, y0 + 44, W - 34, 1, '#3a1a3a');
      c.font = 'bold 12px monospace'; c.textAlign = 'center'; c.fillStyle = '#4a1630'; c.fillText('LE 22H36', cx0, y0 + 30); c.font = 'bold 6px monospace'; c.fillStyle = '#163a4a'; c.fillText('· CLUB · OPEN ·', cx0, y0 + 40);
      b.neon = { x: cx0, y: y0 + 30 };
      b.wins = [[x0 + 12, y0 + 52], [x0 + W - 32, y0 + 52]]; b.wins.forEach(([wx, wy]) => { f(c, wx - 2, wy - 2, 24, 26, outl); f(c, wx, wy, 20, 22, '#3a1450'); });
      const dx = cx0 - 14, dy = y0 + H - 36; f(c, dx - 3, dy - 3, 34, 39, '#ff4fa3'); f(c, dx - 1, dy - 1, 30, 37, outl); f(c, dx, dy, 28, 36, '#120812'); f(c, dx + 13, dy, 2, 36, '#2a1a2a'); f(c, dx + 10, dy + 18, 2, 4, '#d8b04a'); f(c, dx + 16, dy + 18, 2, 4, '#d8b04a');
      const vx = dx - 22, vy = y0 + H - 30; f(c, vx, vy + 8, 14, 22, '#0a0a0a'); f(c, vx - 2, vy + 10, 3, 12, '#0a0a0a'); f(c, vx + 13, vy + 10, 3, 12, '#0a0a0a'); disc(c, vx + 7, vy + 4, 5, '#7a4a2e'); f(c, vx + 3, vy + 3, 9, 2, '#000'); f(c, vx + 4, vy + 12, 6, 1, '#ff4fa3');
      f(c, cx0 - 14, y0 + H, 28, 64, '#5a0f3a'); f(c, cx0 - 14, y0 + H, 2, 64, '#d8b04a'); f(c, cx0 + 12, y0 + H, 2, 64, '#d8b04a'); for (let k = 0; k < 64; k += 8) f(c, cx0 - 12, y0 + H + k, 24, 1, '#4a0a30');
      [cx0 - 24, cx0 + 21].forEach(px => { for (let k = 0; k < 3; k++) { f(c, px, y0 + H + 6 + k * 20, 3, 11, '#d8b04a'); disc(c, px + 1, y0 + H + 5 + k * 20, 2, '#ffd65a'); } f(c, px + 1, y0 + H + 10, 1, 42, '#c0392b'); f(c, px + 2, y0 + H + 10, 1, 42, '#8a1f2a'); });
      b.lights = []; for (let k = x0 + 18; k < x0 + W - 18; k += 6) { b.lights.push([k, y0 + 10]); b.lights.push([k, y0 + 45]); }
    }
  }
  function bords() { // adoucit les frontières neige/herbe/sable
    const COL = { 3: ['#6fbf73', '#68b86c'], 4: ['#f2d49b', '#e9c98a'] };
    for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) { const g = ground[I(x, y)]; if (g !== 3 && g !== 4) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const g2 = ground[I(x + dx, y + dy)]; if (g2 !== 0) continue; const px = (x + dx) * T, py = (y + dy) * T;
        for (let k = 0; k < T; k++) { const d = 1 + ((k * 7 + x * 3 + y * 5) % 3); const col = COL[g][k % 2];
          if (dx === 1) f(m, px, py + k, d, 1, col); if (dx === -1) f(m, px + T - d, py + k, d, 1, col); if (dy === 1) f(m, px + k, py, 1, d, col); if (dy === -1) f(m, px + k, py + T - d, 1, d, col); } } } }
  function allee() { for (let y = 1; y < 24; y++) for (let x = 80; x < 95; x++) if (ground[I(x, y)] === 1) { const px = x * T, py = y * T; f(m, px, py, T, T, '#f3dfb8'); f(m, px, py, 8, 8, '#ecd0a0'); f(m, px + 8, py + 8, 8, 8, '#ecd0a0'); f(m, px, py + 15, T, 1, '#dcbf8c'); f(m, px + 15, py, 1, T, '#dcbf8c'); } }
  function confettis() { for (let y = 1; y < 23; y++) for (let x = 80; x < 95; x++) if (ground[I(x, y)] === 3 && !solid[I(x, y)]) for (let k = 0; k < 3; k++) if (rnd() < 0.5) f(m, x * T + rnd() * 15, y * T + rnd() * 15, 1, 1, ['#ff5a8a', '#ffd65a', '#5ad1ff', '#ffffff', '#b98aff'][rnd() * 5 | 0]); }
  function bakeMap() { m.clearRect(0, 0, mapCv.width, mapCv.height); const sd = seed; seed = 4242; drawGround(); bords(); allee(); confettis(); objs.forEach(drawObj); houses.forEach(h => drawHouse(m, h)); BLDG.forEach(b => drawBldg(m, b)); seed = sd; }
  bakeMap();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { document.fonts.load('18px "Caveat"').then(() => bakeMap(), () => bakeMap()); });
  // fleurs du 26 février
  const FLOWERS = [];
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (!solid[I(x, y)] && (ground[I(x, y)] === 0 || ground[I(x, y)] === 3) && rnd() < 0.7) for (let q = 0; q < 2; q++)
    FLOWERS.push({ x: x * T + 1 + rnd() * 12, y: y * T + 1 + rnd() * 11, c: ['#ff6f9f', '#ffd65a', '#ffffff', '#b98aff', '#ff5a5a', '#5ad1ff'][rnd() * 6 | 0], k: rnd() * 3 | 0 });
  const flowerDay = () => paris().dateStr >= dateOf(26);

  /* ================= SPRITES ================= */
  const SPR = {
    down: ['...hhhhhh...', '..hhhhhhhhbb', '.hhhhhhhhhbb', '.hhsssssshh.', '.hsessssesh.', '.hssssssssh.', '.hhssmmsshh.', '.hh.ssss.hh.', '.h.jjwwjj.h.', '..jjjwwjjj..', '.sjjjjjjjjs.', '.sjjjjjjjjs.', '..jjjjjjjj..', '..jjjjjjjj..', '...pp..pp...', '...kk..kk...'],
    up: ['...hhhhhh...', 'bbhhhhhhhh..', 'bbhhhhhhhhh.', '.hhhhhhhhhh.', '.hhhhhhhhhh.', '.hhhhhhhhhh.', '.hhhhhhhhhh.', '.hhhhhhhhhh.', '.hhjjjjjjhh.', '..jjjjjjjj..', '.sjjjjjjjjs.', '.sjjjjjjjjs.', '..jjjjjjjj..', '..jjjjjjjj..', '...pp..pp...', '...kk..kk...'],
    right: ['...hhhhhh...', '..hhhhhhhh..', '.bbhhhhhhhh.', '.bhhhhsssh..', '.hhhhhsses..', '.hhhhssssss.', '.hhhhhsssm..', '.hhh..sss...', '.hh.jjjjj...', '.h.jjjwjj...', '...jjjjsj...', '...jjjjsj...', '..jjjjjjjj..', '..jjjjjjjj..', '....pp.pp...', '....kk.kk...'],
  };
  const LEGS = { a: ['...pp...pp..', '...kk...kk..'], b: ['....pp.pp...', '....kk..kk..'] };
  const PALS = {
    glace: { h: '#f3ead2', b: '#9fd8ff', s: '#f6d2b5', e: '#2a4a7a', m: '#d77a8a', j: '#7ec8f0', w: '#d8f1ff', p: '#5aa6d8', k: '#3a6a9a' },
    sirene: { h: '#d8342c', b: '#ffd65a', s: '#f2c6a0', e: '#1b6a5a', m: '#c25a5a', j: '#8a5ad1', w: '#b79cf0', p: '#2fb39a', k: '#1f8a7a' },
    mex: { h: '#2a1a10', b: '#2a1a10', s: '#d9a57a', e: '#222', m: '#a0483a', j: '#e0435a', w: '#ffd65a', p: '#2a2a5a', k: '#222' },
    ita: { h: '#9a9aa0', b: '#9a9aa0', s: '#f2c6a0', e: '#222', m: '#c25a5a', j: '#ffffff', w: '#e0435a', p: '#2f9a4e', k: '#222' },
    ref: { h: '#3b2219', b: '#3b2219', s: '#e8b88a', e: '#222', m: '#a0483a', j: '#222', w: '#fff', p: '#222', k: '#111' },
  };
  function drawChar(c, pal, dir, frame, x, y, s = 1, persoId) {
    const flip = dir === 'left', base = SPR[dir === 'left' ? 'right' : dir];
    let rows = base.slice();
    if (frame % 2 === 1) rows = rows.slice(0, 14).concat(dir === 'down' || dir === 'up' ? LEGS.a : LEGS.b);
    if (persoId === 'court') rows = rows.map((r, j) => (j >= (dir === 'up' ? 7 : 6) && j < 9) ? r.replace(/h/g, '.').replace(/b/g, '.') : r.replace(/b/g, 'h'));
    pattern(c, rows, x, y, pal, s, flip);
    if (persoId === 'glace') { // tresse
      if (dir === 'down') { f(c, x + 9 * s, y + 7 * s, 2 * s, 5 * s, pal.h); f(c, x + 9 * s, y + 12 * s, 2 * s, s, pal.b); }
      if (dir === 'up') f(c, x + 5 * s, y + 8 * s, 2 * s, 5 * s, pal.h);
      if (dir === 'right' || dir === 'left') { const bx = flip ? 9 : 1; f(c, x + bx * s, y + 8 * s, 2 * s, 5 * s, pal.h); }
    }
    if (persoId === 'boucles') { const hc = pal.h, dk = shade(pal.h, -0.25); [[1, 1], [10, 1], [0, 3], [11, 3], [0, 5], [11, 5], [1, 7], [10, 7], [3, -1], [6, -1], [9, -1]].forEach(([cx, cy], k) => { if ((dir === 'right' || dir === 'left') && cx > 9) return; f(c, x + cx * s, y + cy * s, 2 * s, 2 * s, k % 2 ? dk : hc); }); }
    if (persoId === 'sirene' && (dir === 'down' || dir === 'up')) { f(c, x + 3 * s, y + 12 * s, 6 * s, s, '#5ad1c0'); }
    if (pal === PALS.mex) { f(c, x - 3 * s, y + 1 * s, 18 * s, 2 * s, '#c99a3a'); f(c, x + 2 * s, y - 2 * s, 8 * s, 3 * s, '#e8c060'); }
    if (pal === PALS.ita) { f(c, x + 2 * s, y - 4 * s, 8 * s, 5 * s, '#fff'); f(c, x + 1 * s, y - 6 * s, 10 * s, 3 * s, '#fff'); }
  }
  const ANIM = {
    rat: ['..pp........', '.pggp.......', '.ggggggg....', 'gkggggggg...', 'ggggggggggpp', '.gggggggg..p', '..g..g......'],
    cat: ['o...o.......', 'oo.oo.......', 'ooooo......o', 'okoko......o', 'ooooooooooo.', '.oooooooooo.', '.o.o....o.o.'],
    dog: ['dd..........', 'dddd........', 'dkdlll......', 'ddlllllllldd', '.dllllllllld', '..llllllll..', '..l.l..l.l..'],
    teddy: ['..xx.....xx..', '.xhhxxxxxhhx.', '.hhhhhhhhhhh.', '.hkhhhhhhhkh.', 'xhhhhhhhhhhhx', 'xhhnhhhhhnhhx', '.hhhhhhhhhhh.', '..xxhhhhhxx..', '.chhhhhhhhhc.', '.chhhhhhhhhc.', 'cchhhhhhhhhcc', 'ccc.......ccc'],
    shark: ['....bb.......', '..bbbbbb.....', '.bbbbbbbb....', 'bwwwwwwwwb...', 'bwoooooowbbb.', 'bwoeoeoowbb..', 'bwwwnnwwwb...', '.wwwwwwww....', 'oowwwwwwoo...', 'oowwwwwwoo...', '.ww....ww....'],
    renard: ['.dd.....dd.', '.ooo...ooo.', '.ooooooooo.', '.ookoookoo.', '.owwwwwwwo.', '..wwwkwww..', '...wwwww...', '..ggggggg..', '.gggwwwggg.', 'ogggggggggo', 'dgyyyyyyygdo', '.gggggggggoo', '.ggggggggg.w', '..gg...gg..', '..dd...dd..'],
    raccoon: ['.g...g......', 'ggggggg.....', 'wbwgbwgg....', 'gggggggggbgb', '.ggggggggbgb', '..g.g..g.g..'],
  };
  const FOXPAL = { o: '#e8842c', d: '#7a3a1a', w: '#fff4e0', k: '#222', g: '#2f8f86', y: '#f0c040' };
  const SHPAL = { b: '#3aa0e0', w: '#ffffff', o: '#f0a040', e: '#2f8a8a', n: '#c25a5a' };
  const APAL = { h: '#a3a3ad', x: '#83838f', c: '#efe6cf', n: '#5a5a66', g: '#9a9aa8', p: '#f2a6c4', k: '#222', o: '#f0a040', d: '#8a5a32', l: '#c99a6a', b: '#2a2a32', w: '#fff' };
  const CATPALS = [{ o: '#f0a040', k: '#222' }, { o: '#555560', k: '#ffd65a' }];

  /* ================= JOUEUR ================= */
  let perso = null;
  const START = { x: 6, y: 2 };
  const P = { x: START.x, y: START.y, px: START.x * T, py: START.y * T, dir: 'down', moving: false, tx: 0, ty: 0, frame: 0, path: [], after: null };
  const keys = {};
  const walkable = (x, y) => inMap(x, y) && !solid[I(x, y)] && ground[I(x, y)] !== 2 && !npcAt(x, y);
  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

  function bfs(sx, sy, tx, ty) {
    if (sx === tx && sy === ty) return [];
    const prev = new Int32Array(MW * MH).fill(-1), q = [I(sx, sy)]; prev[I(sx, sy)] = I(sx, sy);
    while (q.length) { const cur = q.shift(), cx = cur % MW, cy = cur / MW | 0;
      if (cx === tx && cy === ty) break;
      for (const [dx, dy] of Object.values(DIRS)) { const nx = cx + dx, ny = cy + dy;
        if (!inMap(nx, ny) || prev[I(nx, ny)] !== -1) continue;
        if (!(nx === tx && ny === ty) && !walkable(nx, ny)) continue;
        if (nx === tx && ny === ty && !walkable(nx, ny)) continue;
        prev[I(nx, ny)] = cur; q.push(I(nx, ny)); } }
    if (prev[I(tx, ty)] === -1) return null;
    const path = []; let c = I(tx, ty); while (c !== I(sx, sy)) { path.unshift({ x: c % MW, y: c / MW | 0 }); c = prev[c]; } return path;
  }
  function walkTo(tx, ty, after) { const p = bfs(P.x, P.y, tx, ty); if (p) { P.path = p; P.after = after || null; if (!p.length && after) { P.after = null; after(); } } }
  function goToHouse(n) { const h = houseOf(n); walkTo(h.front.x, h.front.y, () => { P.dir = 'up'; openHouse(n); }); }

  /* ================= UI : dialogue ================= */
  let dlg = null;
  function say(lines, cb) {
    lines = (lines || []).filter(Boolean);
    if (!lines.length) { cb && cb(); return; }
    dlg = { lines, i: 0, shown: 0, cb }; $('#dialog').classList.remove('hidden'); renderDlg();
  }
  function renderDlg() { if (!dlg) return; $('#dialog-text').textContent = dlg.lines[dlg.i].slice(0, dlg.shown); }
  function advanceDlg() {
    if (!dlg) return; const line = dlg.lines[dlg.i];
    if (dlg.shown < line.length) { dlg.shown = line.length; renderDlg(); return; }
    dlg.i++; dlg.shown = 0;
    if (dlg.i >= dlg.lines.length) { const cb = dlg.cb; dlg = null; $('#dialog').classList.add('hidden'); cb && cb(); } else renderDlg();
  }
  $('#dialog').addEventListener('click', advanceDlg);
  let toastT = null;
  function toast(txt, ms = 3500) { const el = $('#toast'); el.textContent = txt; el.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), ms); }
  const modalOpen = () => !$('#modal').classList.contains('hidden');
  const bookOpen = () => !$('#book').classList.contains('hidden');
  const titleOpen = () => !$('#title').classList.contains('hidden');
  const sceneOpen = () => !!$('#scene') && !$('#scene').classList.contains('hidden');
  const uiBusy = () => !!dlg || modalOpen() || bookOpen() || titleOpen() || sceneOpen() || finEnCours || !$('#lightbox').classList.contains('hidden') || !$('#musee').classList.contains('hidden');
  let finEnCours = false;
  function openModal(html) { $('#modal-box').className = 'box'; $('#modal-box').innerHTML = html; $('#modal').classList.remove('hidden'); }
  /* carnet : habillage commun de l'album, du sac, des quêtes et des réglages */
  const CARNET = [['album', '📖', 'Album'], ['sac', '🎒', 'Sac'], ['quetes', '📜', 'Quêtes'], ['set', '⚙️', 'Réglages']];
  function carnet(id, titre, sous, corps) {
    openModal(`<div class="cn-head"><div class="cn-tabs">${CARNET.map(([k, e, l]) => `<button class="cn-tab ${k === id ? 'on' : ''}" data-cn="${k}"><span>${e}</span>${l}</button>`).join('')}</div><button class="cn-x" id="cn-x" title="Fermer">✕</button></div>
      <div class="cn-titre"><h2>${titre}</h2>${sous ? `<p>${sous}</p>` : ''}</div><div class="cn-corps">${corps}</div>`);
    $('#modal-box').className = 'box carnet cn-' + id;
    $('#cn-x').onclick = closeModal;
    document.querySelectorAll('[data-cn]').forEach(b => b.onclick = () => { const k = b.dataset.cn; if (k === id) return; sfx('coin'); ({ album: openAlbum, sac: openSac, quetes: openQuetes, set: openSettings })[k](); });
  }
  const barre = (v, max, coul) => `<div class="cn-barre"><i style="width:${Math.round(100 * Math.min(v, max) / (max || 1))}%;${coul ? 'background:' + coul : ''}"></i></div>`;
  function closeModal() { $('#modal').classList.add('hidden'); $('#modal-box').innerHTML = ''; }
  $('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(); });
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

  /* ================= SUCCÈS ================= */
  const ACH = [
    ['noctambule', '🕥', 'Noctambule', 'Être là à 22h36 pile'],
    ['voeu', '🌠', 'Fais un vœu', 'Voir une étoile filante'],
    ['cueilleuse', '🍎', 'Cueilleuse pro', 'Cueillir 11 fruits'],
    ['amie', '🐾', 'Amie des bêtes', 'Parler à tous les animaux'],
    ['sociable', '💬', 'Star du village', 'Parler à tous les villageois'],
    ['faillotte', '🤓', 'Faillotte certifiée', 'Faire un sans-faute à un quiz'],
    ['revanche', '🎮', 'Première victoire', 'Gagner un mini-jeu'],
    ['gamer', '🏆', 'Tu AZUMZUMes tout', 'Gagner tous les mini-jeux'],
    ['bon', '🎟️', 'Profiteuse', 'Utiliser un bon'],
    ['georgie', '🧸', 'Doudou adopté', 'Se faire suivre par Georgie'],
    ['oulan', '🏙️', 'Appartement à Opéra', 'Trouver l\'appart parisien secret'],
    ['bouteille', '🍾', 'Bouteille à la mer', 'Repêcher la bouteille et lire son message'],
    ['paroles', '🎤', 'N\'oublie pas les paroles', 'Retrouver les paroles manquantes au concert'],
    ['code', '🔐', 'Hackeuse', 'Taper un code secret au clavier'],
    ['ratou', '🐀', 'Pot de colle', 'Parler 11 fois à Ratounet'],
    ['emote', '💗', 'Love bombing', 'Envoyer 11 cœurs'],
    ['collection', '🎆', 'Un an', 'Ouvrir les 26 maisons'],
    ['details', '🔎', 'Les détails', 'Trouver les 11 🎆 cachés dans le village'],
    ['prof', '🎓', '5 de GPA', 'Faire 5/5 au quiz de Marius, le prof de SY02'],
    ['concert', '🎤', 'Fan de Billie', 'Aller au concert'],
    ['danse', '💃', 'Reine de la piste', 'Danser au 22h36'],
    ['blindtest', '🎧', 'Oreille d\'or', 'Gagner le blind test'],
    ['fin', '💋', 'Pour toujours', 'Voir la fin de l\'histoire'],
    ['sharkai', '🦈', 'Reine de la fête', 'Gagner la grosse peluche à la course de chevaux'],
    ['musee', '🏛️', 'Amatrice d\'art', 'Visiter le musée de Ratville'],
    ['rounard', '🦊', 'Fine connaisseuse', 'Démasquer le drôle de marchand du musée'],
    ['cartes', '🃏', 'Attrapez-les toutes', 'Trouver les 6 cartes Pokémon'],
    ['cinephile', '🎬', 'Cinéphile', 'Voir la bande-annonce de L\'HOTISTE en entier'],
    ['ethan', '😡', 'Je note', 'Dire oui à Ethan au club (oups)'],
    ['baile', '🕺', 'Baile inolvidable', 'Danser avec Meïssou dans la maison de la danse'],
    ['jalouse', '😤', 'Même pas jalouse', 'Entendre tous les prétendants de Meïssou'],
  ];
  function ach(id) {
    if (save.ach[id]) return; const a = ACH.find(x => x[0] === id); if (!a) return;
    save.ach[id] = Date.now(); persist();
    setTimeout(() => { sfx('success'); toast(`🏆 Succès débloqué : ${a[1]} ${a[2]} (${Object.keys(save.ach).length}/${ACH.length})`, 5000); }, 900);
  }
  const allGames = () => C.cases.flatMap(c => c.pages.map((pg, i) => pg.type === 'jeu' ? c.n + '-' + i : null)).filter(Boolean);

  /* ================= MAISONS ================= */
  // version en ligne : le contenu est chiffré, on le déverrouille avant d'entrer
  function viaCoffre(n, suite) {
    if (!COF || COF.pret(n)) return false;
    toast('🔑 La maison se déverrouille…', 2500);
    COF.ouvrir(n).then(suite, (e) => { sfx('error'); toast(e.message, 5000); });
    return true;
  }
  function openHouse(n) {
    if (isUnlocked(n) && viaCoffre(n, () => openHouse(n))) return;
    const cs = caseOf(n);
    if (!isUnlocked(n)) {
      sfx('error');
      const ms = msUntil(n);
      say([`Maison ${n}. La porte est fermée à clé 🔒`, `Elle s'ouvrira ${dateLabel(n)} à minuit (heure de Paris).`,
        ms < 864e5 ? `Plus que ${fmtDur(ms)}… patience ma princesse 🐀` : `Encore ${fmtDur(ms)}. Même une faillotte doit attendre.`]);
      return;
    }
    const first = !save.opened[n];
    const needRiddle = cs.enigme && !save.solved[n] && !(DEV.on && DEV.skipRiddles);
    const go = () => needRiddle ? askRiddle(n) : enterCase(n, first);
    if (first || needRiddle) say(cs.intro || [], go); else go();
  }
  function askRiddle(n) {
    const cs = caseOf(n), e = cs.enigme; let tries = 0;
    openModal(`<h2>🔐 Maison ${n} · le mot dépassé</h2>
      <div class="riddle-q">${esc(e.question)}</div>
      <input class="riddle-in" id="r-in" autocomplete="off" placeholder="ta réponse…">
      <div class="riddle-msg" id="r-msg"></div>
      ${DEV.on && DEV.showAnswers ? `<div class="riddle-dev">🛠️ réponses : ${esc(e.reponses.join(' / '))}</div>` : ''}
      <div class="row"><button class="pbtn pink" id="r-ok">Valider</button><button class="pbtn hidden" id="r-hint">💡 Indice</button><button class="pbtn" id="r-no">Plus tard</button></div>`);
    const inp = $('#r-in'); setTimeout(() => inp.focus(), 50);
    const WRONG = ['Nope 🙄 réfléchis un piti peu', 'Faux ! Même avec un GPA de 5 ça se trouve.', 'Toujours pas… (et pas toujours pâte)', 'Mhmhm non. Essaie encore ma princesse.', 'Raté. Je preshot le « c\'est trop dur ».'];
    const check = () => {
      const a = norm(inp.value); if (!a) return;
      if (e.reponses.some(r => norm(r) === a)) { save.solved[n] = true; persist(); sfx('success'); closeModal(); toast('🔓 Bonne réponse !'); enterCase(n, !save.opened[n]); return; }
      tries++; sfx('error');
      const trap = Object.keys(e.pieges || {}).find(k => norm(k) === a);
      $('#r-msg').textContent = trap ? e.pieges[trap] : WRONG[(tries - 1) % WRONG.length];
      if (tries >= 2 && e.indice) $('#r-hint').classList.remove('hidden');
      inp.select();
    };
    $('#r-ok').onclick = check; inp.onkeydown = (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') check(); };
    $('#r-hint').onclick = () => { $('#r-msg').textContent = '💡 ' + e.indice; };
    $('#r-no').onclick = closeModal;
  }
  function enterCase(n, first) {
    const cs = caseOf(n);
    if (first) {
      save.opened[n] = Date.now(); if (Object.keys(save.opened).length >= NCASES) ach('collection');
      if (cs.sac && !save.sac.some(s => s.n === n)) { save.sac.push({ n, l: cs.sac }); setTimeout(() => toast(`🎒 Tu as trouvé la lettre « ${cs.sac} » ! Elle est dans ton sac.`, 5000), 600); }
      persist();
    }
    sfx('open'); openBook(n);
  }

  /* ================= LIVRE (contenu d'une case) ================= */
  let book = null, curGame = null;
  function openBook(n) {
    if (viaCoffre(n, () => openBook(n))) return;
    const cs = caseOf(n);
    book = { n, i: 0, max: 0 };
    $('#book-title').innerHTML = `Maison ${n} · ${esc(cs.titre)}<small>${esc(dateLabel(n))}</small>`;
    $('#book').classList.remove('hidden');
    if (n === 26) { startFx('grandfeux'); fxCv.style.zIndex = 5; clearTimeout(fxFront); fxFront = setTimeout(() => fxCv.style.zIndex = '', 9000); } else if (cs.feux || cs.special) startFx(cs.feux ? 'feux' : 'coeurs'); else stopFx();
    renderPage();
  }
  const gameKey = (n, i) => n + '-' + i;
  function pageLocked(n, i) { const pages = caseOf(n).pages; for (let k = 0; k < i; k++) if (pages[k].type === 'jeu' && !save.jeux[gameKey(n, k)] && !(DEV.on && DEV.skipRiddles)) return true; return false; }
  function closeBook() {
    const fin26 = book && book.n === 26 && caseOf(26).fin && !save.fin && book.max >= caseOf(26).pages.length - 1;
    if (fin26) setTimeout(() => runFin(), 500);
    if (curGame) { curGame.destroy(); curGame = null; }
    document.querySelectorAll('#book-page audio, #book-page video').forEach(a => a.pause());
    $('#book').classList.add('hidden'); $('#book-page').innerHTML = ''; stopFx(); setBgm(true); book = null;
  }
  $('#book-close').onclick = closeBook;
  $('#book-edit').onclick = () => editerPage();
  $('#book-prev').onclick = () => { if (book && book.i > 0) { book.i--; renderPage(); } };
  $('#book-next').onclick = () => { if (book && book.i < caseOf(book.n).pages.length - 1 && !pageLocked(book.n, book.i + 1)) { book.i++; renderPage(); } else if (book && pageLocked(book.n, book.i + 1)) { sfx('error'); toast('🔒 Gagne le jeu pour débloquer la suite !'); } };
  function renderPage() {
    if (book) book.max = Math.max(book.max || 0, book.i);
    if (curGame) { curGame.destroy(); curGame = null; }
    document.querySelectorAll('#book-page audio, #book-page video').forEach(a => a.pause());
    setBgm(true);
    const { n, i } = book, pages = caseOf(n).pages, pg = pages[i], el = $('#book-page');
    const bEd = $('#book-edit'); if (bEd) bEd.classList.toggle('hidden', !DEV.on || !!DEV.melina); book.edit = false;
    el.innerHTML = ''; el.scrollTop = 0;
    $('#book-dots').innerHTML = pages.map((_, k) => `<div class="dot ${k === i ? 'on' : ''} ${pageLocked(n, k) ? 'lock' : ''}"></div>`).join('');
    $('#book-prev').disabled = i === 0;
    $('#book-next').disabled = i >= pages.length - 1;
    if (!pg) { el.innerHTML = '<div class="ptitle">Cette maison est encore vide ✏️</div>'; return; }
    (RENDER[pg.type] || ((e) => e.textContent = 'Type inconnu : ' + pg.type))(el, pg, n, i);
  }
  /* ---- éditeur de page sur place ---- */
  const CH_IGNORE = new Set(['type', 'src', 'jeu', 'style', 'image', 'id', 'enc', 'affiche', 'spotify', 'm', 'd', 'pochette', 'cartes', 'mime', 'f', 'chanson']);
  const CH_NOM = { titre: 'Titre', texte: 'Texte', signature: 'Signature', detail: 'Détail du bon', legende: 'Légende', description: 'Description de la photo', consigne: 'Consigne', q: 'Question', choix: 'Réponse proposée', indice: 'Indice', question: 'Question (mot de passe)', reponses: 'Réponse acceptée', intro: 'Phrase d\'arrivée', carte: 'Petite carte', message: 'Message', accroche: 'Accroche' };
  function champsTexte(o, base, out, cles) {
    if (Array.isArray(o)) o.forEach((v, k) => champsTexte(v, base ? base + '.' + k : String(k), out, null));
    else if (o && typeof o === 'object') Object.keys(o).forEach(k => { if (CH_IGNORE.has(k) || (cles && !cles.includes(k))) return; champsTexte(o[k], base ? base + '.' + k : k, out, null); });
    else if (typeof o === 'string' && base) out.push(base);
    return out;
  }
  const nomChamp = (ch) => { const p = ch.split('.'); const mot = p.filter(x => isNaN(x)).pop() || ch; const num = p.filter(x => !isNaN(x)).map(x => +x + 1); return (CH_NOM[mot] || mot) + (num.length ? ' ' + num.join('.') : ''); };
  function editerPage() {
    if (!book || !DEV.on) return; const { n, i } = book, cs = caseOf(n), pg = cs.pages[i], el = $('#book-page');
    if (curGame) { curGame.destroy(); curGame = null; }
    book.edit = true; $('#book-edit').classList.add('hidden');
    const bloc = (cible, idx, champs) => champs.map(ch => { const v = cheminGet(cible, ch), long = v.length > 60 || v.includes('\n');
      return `<label class="ed-l"><span>${esc(nomChamp(ch))}${CORR[n + '|' + idx + '|' + ch] ? ' <em>✏️ modifié</em>' : ''}</span>${long ? `<textarea data-i="${idx}" data-ch="${esc(ch)}" rows="${Math.min(16, 2 + Math.ceil(v.length / 70) + (v.match(/\n/g) || []).length)}">${esc(v)}</textarea>` : `<input data-i="${idx}" data-ch="${esc(ch)}" value="${esc(v)}">`}</label>`; }).join('');
    const chP = pg ? champsTexte(pg, '', [], null) : [], chC = champsTexte(cs, '', [], ['titre', 'intro', 'enigme']);
    el.innerHTML = `<div class="ed"><div class="ptitle">✏️ Modifier la page ${i + 1}</div>
      <div class="ed-aide">Corrige directement, puis « Enregistrer ». C'est visible tout de suite sur ce navigateur. Pour que Mélina le voie aussi : 🛠️ → « 🚀 Mettre en ligne ». <b>**gras**</b>, <i>*italique*</i>, ~~barré~~ marchent dans les lettres.</div>
      ${chP.length ? bloc(pg, i, chP) : '<div class="ed-aide">Rien à écrire sur cette page.</div>'}
      <details class="ed-maison"><summary>🏠 La maison (titre, phrase d'arrivée, mot de passe)</summary>${bloc(cs, -1, chC)}</details>
      <div class="row" style="justify-content:center;margin-top:12px"><button class="pbtn green" id="ed-ok">💾 Enregistrer</button><button class="pbtn" id="ed-x">Annuler</button></div></div>`;
    el.querySelectorAll('input, textarea').forEach(x => { x.addEventListener('keydown', e => e.stopPropagation()); x.addEventListener('keyup', e => e.stopPropagation()); });
    $('#ed-x').onclick = () => renderPage();
    $('#ed-ok').onclick = () => { let nb = 0;
      el.querySelectorAll('[data-ch]').forEach(x => { const idx = +x.dataset.i, ch = x.dataset.ch, cible = idx < 0 ? cs : cs.pages[idx], avant = cheminGet(cible, ch), apres = x.value; if (apres === avant) return;
        const k = n + '|' + idx + '|' + ch; CORR[k] = { n, i: idx, champ: ch, avant: CORR[k] ? CORR[k].avant : avant, apres, t: Date.now() }; if (CORR[k].avant === apres) delete CORR[k]; cheminSet(cible, ch, apres); nb++; });
      corrSave(); $('#book-title').innerHTML = `Maison ${n} · ${esc(cs.titre)}<small>${esc(dateLabel(n))}</small>`;
      toast(nb ? `✅ ${nb} correction${nb > 1 ? 's' : ''} enregistrée${nb > 1 ? 's' : ''} (ce navigateur). Quand tu as fini : 🛠️ → « 🚀 Mettre en ligne ».` : 'Rien n\'a changé', 4500); renderPage(); if ($('#devpanel') && DEV.on) buildDev(); };
  }
  const GH_KEY = 'ratville-gh';
  const GH_LIEN = 'https://github.com/settings/personal-access-tokens/new?name=Ratville+corrections&description=Mise+en+ligne+des+corrections+du+mode+dev&target_name=meissou&expires_in=90&contents=write';
  function appliquerCorr(cas, liste) { for (const x of liste) { const cible = x.i < 0 ? cas : (cas.pages || [])[x.i]; if (!cible) continue; const v = cheminGet(cible, x.champ); if (typeof v === 'string' || (x.n === 'musee' && v === undefined)) cheminSet(cible, x.champ, x.apres); } }
  function publierCorr() {
    const L = $('#dv-corr-liste');
    if (!window.Coffre || !Coffre.publier) { toast('🚀 Ça marche seulement sur le vrai site (meissou.github.io). Ici, utilise « 📋 Copier ».', 5000); return; }
    let jeton = ''; try { jeton = localStorage.getItem(GH_KEY) || ''; } catch (e) {}
    if (!jeton) {
      L.innerHTML = `<div class="dv-gh"><b>Une seule fois : autoriser ce navigateur à mettre en ligne</b>
        <ol><li>Ouvre <a href="${GH_LIEN}" target="_blank" rel="noopener">ce lien GitHub</a> (connecté avec le compte <b>meissou</b>). Le nom, la durée (90 jours) et le droit « Contents » sont déjà remplis.</li>
        <li>À « Repository access », choisis <b>Only select repositories</b> puis coche <b>ratville</b>.</li>
        <li>Clique sur <b>Generate token</b> en bas, copie le code qui commence par <code>github_pat_</code>.</li>
        <li>Colle-le ici. Il reste seulement dans ce navigateur, il n'est jamais envoyé ailleurs qu'à GitHub.</li></ol>
        <input id="dv-gh-in" type="password" placeholder="github_pat_…" autocomplete="off"><button class="pbtn green" id="dv-gh-ok">Enregistrer et mettre en ligne</button></div>`;
      const inp = $('#dv-gh-in'); ['keydown', 'keyup'].forEach(ev => inp.addEventListener(ev, e => e.stopPropagation()));
      $('#dv-gh-ok').onclick = async () => { const j = inp.value.trim(); if (!j) return; $('#dv-gh-ok').textContent = 'Vérification…';
        if (await Coffre.testerJeton(j)) { try { localStorage.setItem(GH_KEY, j); } catch (e) {} L.innerHTML = ''; publierCorr(); }
        else { $('#dv-gh-ok').textContent = 'Enregistrer et mettre en ligne'; toast('🔑 Ce jeton ne peut pas écrire sur ratville. Vérifie l\'étape 2 (ratville coché) et « Contents : Read and write ».', 6500); } };
      return;
    }
    const liste = Object.values(CORR); if (!liste.length) return;
    const bt = $('#dv-corr-pub'); bt.disabled = true; bt.textContent = '⏳ Envoi…';
    Coffre.publier(jeton, liste, appliquerCorr).then((ms) => {
      bt.textContent = '✅ En ligne'; toast(`🚀 Envoyé ! ${ms.map(m => m === 'musee' ? 'Musée' : 'Maison ' + m).join(', ')} : Mélina verra la nouvelle version d'ici 2 minutes (le temps que GitHub republie).`, 7000);
      L.innerHTML = '<div class="dv-gh ok">✅ Corrections envoyées, chiffrées. Elles restent affichées ici jusqu\'à ce que le site soit republié, puis disparaissent toutes seules de cette liste.</div>';
    }, (e) => { bt.disabled = false; bt.textContent = '🚀 Mettre en ligne'; toast('❌ ' + e.message, 7000);
      if (/jeton/.test(e.message)) { try { localStorage.removeItem(GH_KEY); } catch (er) {} } });
  }
  function corrTexte() {
    const l = Object.values(CORR).sort((a, b) => String(a.n).localeCompare(String(b.n), 'fr', { numeric: true }) || a.i - b.i);
    return 'CORRECTIONS RATVILLE (à coller à Claude)\n\n' + l.map(x => `${x.n === 'musee' ? 'Musée · ' + x.champ : `Maison ${x.n} · ${x.i < 0 ? 'la maison' : 'page ' + (x.i + 1)} · ${nomChamp(x.champ)}`}\nAVANT : ${x.avant}\nAPRÈS : ${x.apres}`).join('\n\n---\n\n') + '\n\nCODE : ' + JSON.stringify(l.map(({ n, i, champ, apres }) => ({ n, i, champ, apres })));
  }
  /* ================= MUSÉE ================= */
  const normMu = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const lev = (a, b) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
  const fillMu = (t) => String(t).replace(/\{auteur\}/g, C.auteur);
  /* corrections du musée (mode dev) : même registre que les maisons, n = 'musee', champ = chemin dans C.musee */
  let museeVu = false;
  function museeCorr() {
    const M = C.musee; if (!M) return M; let change = false;
    for (const [k, x] of Object.entries(CORR)) { if (x.n !== 'musee') continue; const v = cheminGet(M, x.champ);
      if (!museeVu && v === x.apres) { delete CORR[k]; change = true; continue; }
      if (v !== x.apres) cheminSet(M, x.champ, x.apres); }
    museeVu = true; if (change) corrSave(); return M;
  }
  const ROMAIN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'];
  const cadreDe = (o, j) => o.cadre || (o.images ? 'noir' : o.socle ? 'vitrine' : o.clair ? 'dore' : ['dore', 'noyer', 'dore', 'argent'][j % 4]);
  function cartelHTML(o, k, j) {
    const ed = DEV.on && !DEV.melina;
    return `<figcaption class="mu-cartel">${ed ? `<button class="mu-ed" data-ed="${k}-${j}" title="Modifier le cartel">✏️</button>` : ''}<b>${esc(o.titre || 'Sans titre')}</b>${o.artiste ? `<span class="mu-art">${esc(o.artiste)}</span>` : ''}${o.date ? `<span class="mu-date">${esc(o.date)}</span>` : ''}${o.note ? `<i>${esc(o.note)}</i>` : ''}</figcaption>`;
  }
  function editerCartel(fig, k, j) {
    const o = C.musee.salles[k].oeuvres[j], cap = fig.querySelector('.mu-cartel');
    const champs = [['titre', 'Titre'], ['artiste', 'Artiste'], ['date', 'Date'], ['note', 'Petit mot (manuscrit)']];
    cap.classList.add('edit');
    cap.innerHTML = champs.map(([c, l]) => `<label><span>${l}</span>${c === 'note' ? `<textarea data-c="${c}" rows="2">${esc(o[c] || '')}</textarea>` : `<input data-c="${c}" value="${esc(o[c] || '')}">`}</label>`).join('') + `<div class="mu-ed-b"><button class="pbtn green" data-ok>💾 Enregistrer</button><button class="pbtn" data-x>Annuler</button></div>`;
    cap.querySelectorAll('input,textarea').forEach(x => ['keydown', 'keyup'].forEach(ev => x.addEventListener(ev, e => { e.stopPropagation(); if (ev === 'keydown' && e.key === 'Escape') cap.querySelector('[data-x]').click(); })));
    cap.querySelector('input').focus();
    cap.querySelector('[data-x]').onclick = () => { cap.outerHTML = cartelHTML(o, k, j); brancherCartels(); };
    cap.querySelector('[data-ok]').onclick = () => { let nb = 0;
      cap.querySelectorAll('[data-c]').forEach(x => { const c = x.dataset.c, ch = `salles.${k}.oeuvres.${j}.${c}`, avant = o[c] || '', apres = x.value.trim(); if (apres === avant) return;
        const key = 'musee|-1|' + ch; CORR[key] = { n: 'musee', i: -1, champ: ch, avant: CORR[key] ? CORR[key].avant : avant, apres, t: Date.now() }; if (CORR[key].avant === apres) delete CORR[key];
        if (apres) o[c] = apres; else delete o[c]; nb++; });
      corrSave(); fig.querySelector('.mu-cartel').outerHTML = cartelHTML(o, k, j); brancherCartels(); if ($('#devpanel') && DEV.on) buildDev();
      toast(nb ? `✅ Cartel modifié (ce navigateur). Pour Mélina : 🛠️ → « 🚀 Mettre en ligne ».` : 'Rien n\'a changé', 4500); };
  }
  function brancherCartels() { $('#mu-salles').querySelectorAll('[data-ed]').forEach(b => b.onclick = (e) => { e.stopPropagation(); const [k, j] = b.dataset.ed.split('-').map(Number); editerCartel(b.closest('figure'), k, j); }); }
  function openMusee(focus) {
    const M = museeCorr(); if (!M) return; ach('musee');
    const box = $('#mu-salles'); $('#mu-nom').innerHTML = `<small>Ratville</small>${esc((M.nom || 'Musée').replace(/ de Ratville$/, ''))}`;
    box.innerHTML = (M.salles || []).map((sa, k) => { const t = (sa.titre || '').split('·'), nom = (t[1] || t[0]).trim();
      return `<section class="mu-salle ${sa.fond ? 'mu-' + sa.fond : ''}"><div class="mu-corniche">${'<span class="mu-rail"></span>'.repeat(1)}</div>
      <header class="mu-entete"><span class="mu-num">Salle ${ROMAIN[k] || k + 1}</span><h2>${esc(nom)}</h2>${sa.sousTitre ? `<p>${esc(sa.sousTitre)}</p>` : ''}<span class="mu-filet"></span></header>
      <div class="mu-mur">${(sa.oeuvres || []).map((o, j) => { const srcs = o.images || [o.src];
        return `<figure class="mu-oeuvre c-${cadreDe(o, j)}" data-k="${k}-${j}"><div class="mu-lampe"></div><div class="mu-cadre"><div class="mu-pp">${srcs.map(sr => `<div class="mu-img" data-src="${esc(sr)}"><span>🖼️</span></div>`).join('')}</div></div>${o.socle ? '<div class="mu-socle"></div>' : ''}${cartelHTML(o, k, j)}</figure>`; }).join('')}</div>
      <div class="mu-sol"><span class="mu-cordon"></span></div></section>`; }).join('') + `<footer class="mu-fin">Fin de la visite · Merci d'être venue 💗</footer>`;
    box.querySelectorAll('.mu-img').forEach(d => { const sr = d.dataset.src; resolveSrc(sr).then(u => { const im = new Image(); im.onload = () => { d.innerHTML = ''; d.appendChild(im); d.classList.add('ok'); }; im.src = u; d.onclick = () => { $('#lightbox-img').src = u; $('#lightbox').classList.remove('hidden'); }; },
      () => { d.innerHTML = `<span>${verrou(sr) ? '🔒' : '🖼️'}</span>${verrou(sr) ? `<small>Exposée ${DATE1}</small>` : ''}`; }); });
    brancherCartels();
    $('#mu-tabs').innerHTML = (M.salles || []).map((sa, k) => { const t = (sa.titre || '').split('·'); return `<button data-salle="${k}"><b>${ROMAIN[k] || k + 1}</b>${esc((t[1] || t[0]).trim())}</button>`; }).join('');
    $('#mu-tabs').querySelectorAll('[data-salle]').forEach(bt => bt.onclick = () => box.querySelectorAll('.mu-salle')[+bt.dataset.salle].scrollIntoView({ behavior: 'smooth', block: 'start' }));
    $('#musee').classList.remove('hidden'); box.scrollTop = 0;
    if (focus) { const fig = [...box.querySelectorAll('.mu-img')].find(d => d.dataset.src === focus); if (fig) setTimeout(() => fig.closest('figure').scrollIntoView({ behavior: 'smooth', block: 'center' }), 150); }
  }
  function closeMusee() { $('#musee').classList.add('hidden'); }
  $('#mu-x').onclick = closeMusee;
  function parlerRounard(np) {
    if (save.rounard) { say([fillMu(pickNoRepeat('rounard', (C.musee && C.musee.rounard && C.musee.rounard.apres) || ['Rounard : 🦊']))]); return; }
    const R0 = (C.musee && C.musee.rounard) || {};
    say((R0.intro || ['??? : Psst… toi. Une petite devinette : qui suis-je ? 🦊']).map(fillMu), () => {
      openModal(`<h2>🦊 Qui suis-je ?</h2><div class="riddle-q">${esc(R0.question || 'Qui suis-je ?')}</div><input class="riddle-in" id="ro-in" autocomplete="off" placeholder="Son nom…"><div class="riddle-msg" id="ro-msg"></div><div class="row"><button class="pbtn pink" id="ro-ok">Valider</button><button class="pbtn" id="ro-ind">💡 Un indice ?</button><button class="pbtn" id="ro-x">Plus tard</button></div>`);
      const inp = $('#ro-in'); inp.focus(); inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') $('#ro-ok').click(); };
      $('#ro-ind').onclick = () => { $('#ro-msg').textContent = '🦊 « ' + (R0.indice || 'Je vends des fausses œuvres, c\'est tout.') + ' »'; };
      $('#ro-x').onclick = closeModal;
      $('#ro-ok').onclick = () => { const v = normMu(inp.value); const ok = v && (R0.reponses || ['rounard', 'redd']).some(r => { const n = normMu(r); return v === n || (n.length >= 5 && lev(v, n) <= 1); });
        if (!ok) { sfx('error'); $('#ro-msg').textContent = '🦊 « Hé hé… non. Regarde-moi bien. »'; inp.select(); return; }
        save.rounard = Date.now(); persist(); np.name = 'Rounard'; ach('rounard'); closeModal(); sfx('success'); startGlobalFx('feux', 4000);
        say((R0.trouve || ['Rounard : Bien vu ! Tous mes tableaux sont authentiques. Enfin… presque 🦊']).map(fillMu)); };
    });
  }
  function fmtText(s) {
    return esc(s).replace(/~~(.+?)~~/g, '<del>$1</del>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\*(.+?)\*/g, '<i>$1</i>');
  }
  function photoEl(src, desc) {
    const img = document.createElement('img'); img.className = 'ph'; img.src = src; img.alt = desc || '';
    img.onerror = () => { const d = document.createElement('div'); d.className = 'ph ph-missing';
      d.innerHTML = `<div><div style="font-size:30px">📷</div><div class="ph-desc">${esc(desc || 'Photo à venir')}</div>${DEV.on ? `<div class="ph-path">${esc(src)}</div>` : ''}</div>`;
      img.replaceWith(d); };
    img.onclick = () => { $('#lightbox-img').src = src; $('#lightbox').classList.remove('hidden'); };
    return img;
  }
  $('#lightbox').onclick = () => $('#lightbox').classList.add('hidden');
  /* ================= PETITES SURPRISES SUR LES LETTRES ================= */
  // effet: machine | dechiree | encre | buee | constellation. Une fois réussie, la lettre reste normale (save.surprises).
  function surprise(el, lettre, pg) {
    const cle = book.n + '-' + book.i; save.surprises = save.surprises || {}; if (save.surprises[cle]) return;
    const FX = { machine: spMachine, dechiree: spDechiree, encre: (a, b, c) => spFrotter(a, b, c, 'encre'), buee: (a, b, c) => spFrotter(a, b, c, 'buee'), constellation: spConstellation };
    const fn = FX[pg.effet]; if (!fn) return;
    const AIDE = { machine: '⌨️ La lettre est en train de s\'écrire…', dechiree: '🧩 Oups, la lettre est déchirée. Clique sur deux morceaux pour les échanger, et recolle-la !', encre: '🕯️ La lettre a l\'air vide… passe la bougie dessus (souris ou doigt) pour faire apparaître l\'encre invisible', buee: '🌫️ La vitre est toute embuée. Frotte avec ta souris (ou ton doigt) pour lire derrière', constellation: '✨ Relie les étoiles dans l\'ordre (1, 2, 3…) pour découvrir la lettre' };
    el.insertAdjacentHTML('afterbegin', `<div class="sp-aide">${AIDE[pg.effet]} <button class="pbtn" id="sp-pass">⏩ Passer</button></div>`);
    let fini = false, stop = null;
    const finir = (msg) => { if (fini) return; fini = true; save.surprises[cle] = 1; persist(); const a = el.querySelector('.sp-aide'); if (a) a.innerHTML = msg || '💗'; };
    stop = fn(el, lettre, finir);
    $('#sp-pass').onclick = () => { if (stop) stop(); finir('💗'); };
  }
  function spTick(f, g) { if (!AC) return; try { tone(f, AC.currentTime, 0.03, 'square', g || 0.015); } catch (e) {} }
  function spMachine(el, lettre, finir) {
    const html = lettre.innerHTML, txt = lettre.innerText; lettre.classList.add('sp-machine'); lettre.innerHTML = '<span class="sp-typed"></span><span class="sp-curseur">▌</span>';
    const out = lettre.querySelector('.sp-typed'); let i = 0, tm = 0, mort = false;
    const voisins = 'azertyuiopqsdfghjklmwxcvbn';
    const fin = () => { if (mort) return; mort = true; clearTimeout(tm); lettre.classList.remove('sp-machine'); lettre.innerHTML = html; finir('⌨️ Tapé à la main, rien que pour toi.'); };
    const pas = () => {
      if (mort) return; if (!lettre.isConnected) { mort = true; return; }
      if (i >= txt.length) { tm = setTimeout(fin, 900); return; }
      const ch = txt[i];
      if (/[a-zà-ÿ]/i.test(ch) && Math.random() < 0.025) { // petite faute de frappe, effacée aussitôt
        const faux = voisins[Math.random() * voisins.length | 0]; out.textContent += faux; spTick(1500, 0.02);
        tm = setTimeout(() => { if (mort) return; out.textContent = out.textContent.slice(0, -1); spTick(600, 0.02); tm = setTimeout(pas, 220); }, 380); return; }
      out.textContent += ch; i++; if (ch.trim()) spTick(1700 + Math.random() * 500);
      const d = /[.!?…]/.test(ch) ? 380 + Math.random() * 500 : ch === '\n' ? 520 : ch === ',' ? 220 : 26 + Math.random() * 40;
      tm = setTimeout(pas, Math.random() < 0.015 ? d + 900 : d); // et parfois une hésitation
    };
    pas(); return fin;
  }
  function spDechiree(el, lettre, finir) {
    const W = lettre.offsetWidth, H = lettre.offsetHeight, CO = 2, RO = 3, w = W / CO, h = H / RO;
    const zone = document.createElement('div'); zone.className = 'sp-puzzle'; zone.style.height = H + 'px'; zone.style.maxWidth = W + 'px';
    lettre.before(zone); lettre.style.display = 'none';
    let ordre = [...Array(CO * RO).keys()]; do { ordre.sort(() => Math.random() - 0.5); } while (ordre.every((v, k) => v === k));
    const pieces = ordre.map((id, slot) => { const p = document.createElement('div'); p.className = 'sp-piece'; p.dataset.id = id;
      const c = lettre.cloneNode(true); c.style.display = ''; c.style.width = W + 'px'; c.style.margin = '0'; c.style.left = (-(id % CO) * w) + 'px'; c.style.top = (-Math.floor(id / CO) * h) + 'px'; c.className += ' sp-clone';
      p.appendChild(c); p.style.width = w + 'px'; p.style.height = h + 'px'; zone.appendChild(p); return p; });
    let slots = ordre.slice(), choisi = null, fini = false;
    const placer = () => pieces.forEach((p, k) => { const s = slots.indexOf(+p.dataset.id); const ok = s === +p.dataset.id;
      p.style.left = (s % CO) * w + 'px'; p.style.top = Math.floor(s / CO) * h + 'px'; p.style.transform = ok ? 'none' : `rotate(${[-4, 3, -2, 5, -3, 2][k % 6]}deg)`; p.classList.toggle('ok', ok); });
    const fin = () => { if (fini) return; fini = true; zone.remove(); lettre.style.display = ''; lettre.classList.add('sp-scotch'); finir('🧩 Recollée ! (avec un peu de scotch)'); };
    pieces.forEach(p => p.onclick = () => { if (!choisi) { choisi = p; p.classList.add('choisi'); spTick(900, 0.03); return; }
      if (choisi === p) { p.classList.remove('choisi'); choisi = null; return; }
      const a = slots.indexOf(+choisi.dataset.id), b = slots.indexOf(+p.dataset.id); [slots[a], slots[b]] = [slots[b], slots[a]]; choisi.classList.remove('choisi'); choisi = null; spTick(1200, 0.03); placer();
      if (slots.every((v, k) => v === k)) { sfx('success'); setTimeout(fin, 700); } });
    placer(); return fin;
  }
  function spFrotter(el, lettre, finir, mode) {
    const wrap = document.createElement('div'); wrap.className = 'sp-frotte sp-' + mode; lettre.before(wrap); wrap.appendChild(lettre);
    const cv = document.createElement('canvas'), dpr = Math.min(2, window.devicePixelRatio || 1), W = lettre.offsetWidth, H = lettre.offsetHeight;
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; wrap.appendChild(cv);
    const g = cv.getContext('2d'); g.scale(dpr, dpr);
    if (mode === 'encre') { lettre.classList.add('sp-encre-txt'); g.fillStyle = '#f4ead5'; g.fillRect(0, 0, W, H); g.fillStyle = '#d9c9a8'; for (let y = 37; y < H; y += 38) g.fillRect(0, y, W, 1); }
    else { const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, 'rgba(226,234,240,.95)'); gr.addColorStop(1, 'rgba(204,216,226,.95)'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      for (let k = 0; k < W * H / 900; k++) { g.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.4})`; g.beginPath(); g.arc(Math.random() * W, Math.random() * H, 0.6 + Math.random() * 2.2, 0, 7); g.fill(); } }
    const flamme = document.createElement('div'); flamme.className = 'sp-bougie'; flamme.textContent = '🕯️'; if (mode === 'encre') wrap.appendChild(flamme);
    let fini = false, n = 0;
    const R = mode === 'encre' ? 42 : 34;
    const frotte = (x, y) => { if (fini) return; const r = cv.getBoundingClientRect(), px = (x - r.left) * W / r.width, py = (y - r.top) * H / r.height;
      flamme.style.left = px + 'px'; flamme.style.top = py + 'px';
      g.globalCompositeOperation = 'destination-out'; const rg = g.createRadialGradient(px, py, 0, px, py, R); rg.addColorStop(0, 'rgba(0,0,0,.9)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.beginPath(); g.arc(px, py, R, 0, 7); g.fill(); g.globalCompositeOperation = 'source-over';
      if (++n % 25 === 0) { const d = g.getImageData(0, 0, cv.width, cv.height).data; let plein = 0, tot = 0; for (let k = 3; k < d.length; k += 4 * 97) { tot++; if (d[k] > 60) plein++; } if (plein / tot < 0.3) fin(); } };
    const fin = () => { if (fini) return; fini = true; cv.style.transition = 'opacity 1s'; cv.style.opacity = 0; flamme.remove(); wrap.classList.add('fini'); setTimeout(() => cv.remove(), 1100); finir(mode === 'encre' ? '🕯️ L\'encre est apparue.' : '🌫️ Plus de buée.'); };
    wrap.addEventListener('pointermove', e => frotte(e.clientX, e.clientY)); wrap.addEventListener('pointerdown', e => frotte(e.clientX, e.clientY));
    wrap.addEventListener('touchmove', e => { if (!fini) { e.preventDefault(); frotte(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
    return fin;
  }
  function spConstellation(el, lettre, finir) {
    lettre.style.display = 'none'; const box = document.createElement('div'); box.className = 'sp-ciel'; lettre.before(box);
    const cv = document.createElement('canvas'), W = Math.min(720, el.clientWidth - 20), H = 300, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px'; box.appendChild(cv); const g = cv.getContext('2d'); g.scale(dpr, dpr);
    const un = (cx) => [[cx - 34, 92], [cx, 60], [cx, 120], [cx, 180], [cx, 240]]; // un « 1 » : le petit trait puis la barre
    const pts = [...un(W / 2 - 60), ...un(W / 2 + 70)]; const fond = Array.from({ length: 90 }, () => [Math.random() * W, Math.random() * H, Math.random() * 1.4 + 0.3, Math.random() * 6]);
    let k = 0, fini = false, raf = 0;
    const dessine = (t) => { if (!cv.isConnected) { cancelAnimationFrame(raf); return; }
      g.clearRect(0, 0, W, H); fond.forEach(([x, y, r, ph]) => { g.fillStyle = `rgba(255,255,255,${0.35 + 0.35 * Math.sin(t / 700 + ph)})`; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); });
      g.strokeStyle = 'rgba(255,214,120,.9)'; g.lineWidth = 2.5; g.shadowColor = '#ffd678'; g.shadowBlur = 10;
      for (let q = 1; q < k; q++) { if (q === 5) continue; g.beginPath(); g.moveTo(...pts[q - 1]); g.lineTo(...pts[q]); g.stroke(); }
      g.shadowBlur = 0;
      pts.forEach(([x, y], q) => { const fait = q < k, next = q === k; g.fillStyle = fait ? '#ffe39a' : '#fff'; g.beginPath(); g.arc(x, y, fait ? 5 : next ? 4.5 + Math.sin(t / 200) : 3.5, 0, 7); g.fill();
        if (!fait) { g.fillStyle = next ? '#ffd678' : 'rgba(255,255,255,.55)'; g.font = '11px system-ui'; g.fillText(q + 1, x + 8, y - 6); } });
      if (fini) { g.fillStyle = '#ffe39a'; g.font = '22px Caveat, cursive'; g.textAlign = 'center'; g.fillText('notre chiffre ✨', W / 2, H - 14); g.textAlign = 'left'; }
      raf = requestAnimationFrame(dessine); };
    raf = requestAnimationFrame(dessine);
    const fin = () => { if (fini && !box.isConnected) return; fini = true; setTimeout(() => { box.classList.add('fini'); lettre.style.display = ''; finir('✨ 11 · 11 · 11'); }, 1400); };
    cv.addEventListener('pointerdown', e => { if (fini) return; const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width, y = (e.clientY - r.top) * H / r.height;
      const [px, py] = pts[k]; if (Math.hypot(px - x, py - y) < 24) { k++; spTick(800 + k * 90, 0.03); if (k >= pts.length) { sfx('success'); fin(); } } else spTick(200, 0.02); });
    return () => { fini = true; box.remove(); lettre.style.display = ''; };
  }
  /* ---- le téléphone qui sonne (maison 24) ---- */
  function telephone(el, pg) {
    el.insertAdjacentHTML('beforeend', `<div class="sp-tel sonne"><div class="sp-tel-ecran"><div class="sp-tel-av">💗</div><div class="sp-tel-nom">${esc(C.auteur)}</div><div class="sp-tel-etat">Appel entrant…</div></div>
      <div class="sp-tel-btns"><button class="sp-tel-ok" id="tel-ok">📞</button></div></div>`);
    const tel = el.querySelector('.sp-tel'), etat = tel.querySelector('.sp-tel-etat'); let son = null, ring = 0, t0 = 0, horloge = 0;
    const sonner = () => { if (!tel.isConnected) { clearInterval(ring); if (son) son.pause(); clearInterval(horloge); return; } if (AC && tel.classList.contains('sonne')) { const t = AC.currentTime; [0, 0.18, 0.36, 0.54].forEach(d => { tone(880, t + d, 0.12, 'sine', 0.05); tone(1320, t + d + 0.06, 0.08, 'sine', 0.03); }); } };
    sonner(); ring = setInterval(sonner, 2200);
    const raccroche = () => { if (son) son.pause(); clearInterval(horloge); tel.className = 'sp-tel fini'; etat.textContent = 'Appel terminé'; setBgm(true); tel.querySelector('.sp-tel-btns').innerHTML = '<button class="pbtn" id="tel-re">↻ Réécouter</button>'; $('#tel-re').onclick = () => decroche(); };
    const decroche = () => { clearInterval(ring); tel.className = 'sp-tel encours'; etat.textContent = 'Connexion…'; setBgm(false);
      tel.querySelector('.sp-tel-btns').innerHTML = '<button class="sp-tel-non" id="tel-non">📞</button>'; $('#tel-non').onclick = raccroche;
      (pg.src ? Promise.resolve(pg.src) : Promise.reject(Error('vide'))).then(u => { if (!tel.isConnected) return; son = new Audio(u); son.volume = 1; son.play().catch(() => {}); t0 = Date.now(); son.onended = raccroche;
        horloge = setInterval(() => { if (!tel.isConnected) { son.pause(); clearInterval(horloge); return; } const s = (Date.now() - t0) / 1000 | 0; etat.textContent = `En ligne · ${s / 60 | 0}:${String(s % 60).padStart(2, '0')}`; }, 250); },
        () => { etat.textContent = verrou(pg.src) ? `🔒 Le message se débloque ${DATE1}` : 'Messagerie indisponible'; }); };
    $('#tel-ok').onclick = decroche;
  }
  /* lettre dans le noir : la souris (ou le doigt) est une lampe torche */
  function lampeTorche(el, lettre, cle) {
    save.lumiere = save.lumiere || {}; if (save.lumiere[cle]) return;
    const wrap = document.createElement('div'); wrap.className = 'noir-wrap'; lettre.before(wrap); wrap.appendChild(lettre);
    const nuit = document.createElement('div'); nuit.className = 'noir-nuit'; wrap.appendChild(nuit);
    el.insertAdjacentHTML('afterbegin', `<div class="noir-aide">🔦 Il fait tout noir… glisse ta souris (ou ton doigt) pour éclairer la lettre <button class="pbtn" id="noir-on">💡 Allumer</button></div>`);
    const G = 12, vus = new Set(); let fini = false;
    const allumer = () => { if (fini) return; fini = true; wrap.classList.add('allume'); sfx('success'); save.lumiere[cle] = 1; persist(); const a = $('.noir-aide'); if (a) a.innerHTML = '💡 Et la lumière fut.'; };
    const bouge = (x, y) => { const r = wrap.getBoundingClientRect(); const px = x - r.left, py = y - r.top; nuit.style.setProperty('--x', px + 'px'); nuit.style.setProperty('--y', py + 'px');
      if (px >= 0 && py >= 0 && px <= r.width && py <= r.height) { vus.add(Math.floor(px / r.width * G) + ',' + Math.floor(py / r.height * G)); if (vus.size >= G * G * 0.55) setTimeout(allumer, 600); } };
    wrap.addEventListener('pointermove', e => bouge(e.clientX, e.clientY));
    wrap.addEventListener('pointerdown', e => bouge(e.clientX, e.clientY));
    wrap.addEventListener('touchmove', e => { if (!fini) { e.preventDefault(); const t = e.touches[0]; bouge(t.clientX, t.clientY); } }, { passive: false });
    wrap.addEventListener('pointerleave', () => { nuit.style.setProperty('--x', '-999px'); });
    $('#noir-on').onclick = allumer;
  }
  const RENDER = {
    lettre(el, pg) {
      if (pg.titre) el.insertAdjacentHTML('beforeend', `<div class="ptitle">${esc(pg.titre)}</div>`);
      el.insertAdjacentHTML('beforeend', `<div class="lettre">${fmtText(pg.texte || '')}${pg.signature ? `<div class="sig">${esc(pg.signature)}</div>` : ''}</div>`);
      if (pg.noir) lampeTorche(el, el.querySelector('.lettre'), book.n + '-' + book.i);
      else if (pg.effet) surprise(el, el.querySelector('.lettre'), pg);
    },
    telephone(el, pg) { if (pg.titre) el.insertAdjacentHTML('beforeend', `<div class="ptitle">${esc(pg.titre)}</div>`); telephone(el, pg); },
    photos(el, pg) {
      if (pg.titre) el.insertAdjacentHTML('beforeend', `<div class="ptitle">${esc(pg.titre)}</div>`);
      const wrap = document.createElement('div'); wrap.className = 'photos'; el.appendChild(wrap);
      if (pg.style === 'photomaton') { const s = document.createElement('div'); s.className = 'strip'; (pg.images || []).forEach(im => s.appendChild(photoEl(im.src, im.description))); wrap.appendChild(s); }
      else (pg.images || []).forEach((im, k) => { const p = document.createElement('div'); p.className = 'polaroid'; p.style.transform = `rotate(${[-3, 2, -1.5, 3, -2.5, 1][k % 6]}deg)`;
        p.appendChild(photoEl(im.src, im.description)); p.insertAdjacentHTML('beforeend', `<div class="cap">${esc(im.legende || '')}</div>`); wrap.appendChild(p); });
    },
    musique(el, pg) {
      if (pg.spotify) { el.innerHTML = `<div class="ptitle">🎵 ${esc(pg.titre || '')}</div><iframe style="border-radius:12px;width:100%;max-width:520px;display:block;margin:0 auto" src="https://open.spotify.com/embed/track/${esc(pg.spotify)}" height="352" frameborder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>`; return; }
      el.innerHTML = `<div class="ipod"><div class="ipod-screen"><div>♫ En écoute</div><div><div class="t">${esc(pg.titre || '')}</div><div>${esc(pg.artiste || '')}</div></div><div><div class="ipod-bar"><div id="ip-bar"></div></div><div id="ip-time" style="margin-top:6px">0:00</div></div></div>
        <div class="ipod-wheel"><span class="lbl" style="top:10px">MENU</span><span class="lbl" style="left:12px">⏮</span><span class="lbl" style="right:12px">⏭</span><button id="ip-play">▶</button></div></div>`;
      const a = new Audio(pg.src); a.preload = 'auto'; el.appendChild(a);
      const btn = el.querySelector('#ip-play'), bar = el.querySelector('#ip-bar'), tm = el.querySelector('#ip-time');
      btn.onclick = () => { if (a.paused) { a.play().catch(() => toast(DEV.on ? '🎵 fichier introuvable : ' + pg.src : '🎵 musique bientôt là')); } else a.pause(); };
      a.onplay = () => { btn.textContent = '❚❚'; setBgm(false); }; a.onpause = () => { btn.textContent = '▶'; setBgm(true); };
      a.ontimeupdate = () => { bar.style.width = (a.currentTime / (a.duration || 1) * 100) + '%'; const s = a.currentTime | 0; tm.textContent = (s / 60 | 0) + ':' + String(s % 60).padStart(2, '0'); };
      a.onerror = () => { tm.textContent = DEV.on ? '⚠️ manquant : ' + pg.src : '🎵 chanson bientôt ici'; btn.disabled = true; };
    },
    video(el, pg) {
      if (pg.titre) el.insertAdjacentHTML('beforeend', `<div class="ptitle">${esc(pg.titre)}</div>`);
      const v = document.createElement('video'); v.src = pg.src; v.controls = true; v.playsInline = true; el.appendChild(v);
      v.onplay = () => setBgm(false); v.onpause = () => setBgm(true);
      v.onerror = () => { v.replaceWith(Object.assign(document.createElement('div'), { className: 'ptitle', textContent: DEV.on ? '⚠️ vidéo manquante : ' + pg.src : '🎬' })); };
    },
    bon(el, pg, n, i) {
      const k = gameKey(n, i), used = save.bons[k];
      el.innerHTML = `<div class="ticket"><div class="big">${esc(pg.texte)}</div><div class="det">${esc(pg.detail || '')}</div>${used ? `<div class="stamp">UTILISÉ<br><small style="font-size:8px">${new Date(used).toLocaleDateString('fr-FR')}</small></div>` : ''}</div>
        <div style="text-align:center;margin-top:20px">${used ? '' : '<button class="pbtn pink" id="use-bon">Utiliser ce bon 🎟️</button>'}<div style="font-family:system-ui;font-size:13px;margin-top:12px;color:#7a2e3a">${used ? 'Bon déjà utilisé. Mais tu peux toujours redemander 👀' : 'Montre-le à Meïssou, ou utilise-le quand tu veux.'}</div></div>`;
      const b = el.querySelector('#use-bon');
      if (b) b.onclick = () => { if (b.dataset.sure) { save.bons[k] = Date.now(); persist(); ach('bon'); sfx('success'); renderPage(); } else { b.dataset.sure = 1; b.textContent = 'Sûre ? Clique encore'; } };
    },
    quiz(el, pg) {
      const qs = pg.questions || []; let q = 0, score = 0;
      const show = () => {
        if (q >= qs.length) { if (score === qs.length) ach('faillotte');
          sfx('success');
          el.innerHTML = `<div class="quiz"><div class="ptitle">${esc(pg.titre || 'Quiz')}</div><div class="q">Score : ${score} / ${qs.length}</div><div class="q">${score === qs.length ? 'Sans faute. Une vraie faillotte 🤓🎆' : score >= qs.length / 2 ? 'Pas mal du tout… mais je preshot que tu vas dire que c\'était dur.' : 'Mhmhm… on va réviser ensemble 🙄'}</div><button class="pbtn" id="qz-re">Rejouer</button></div>`;
          el.querySelector('#qz-re').onclick = () => { q = 0; score = 0; show(); }; return;
        }
        const Q = qs[q];
        el.innerHTML = `<div class="quiz"><div class="ptitle">${esc(pg.titre || 'Quiz')} · ${q + 1}/${qs.length}</div>${Q.image ? `<img src="${esc(Q.image)}" alt="">` : ''}<div class="q">${esc(Q.q)}</div><div class="choices">${Q.choix.map((c, k) => `<button class="pbtn" data-k="${k}">${esc(c)}</button>`).join('')}</div></div>`;
        el.querySelectorAll('.choices button').forEach(b => b.onclick = () => {
          const k = +b.dataset.k; el.querySelectorAll('.choices button').forEach(x => x.disabled = true);
          if (k === Q.bonne) { score++; b.classList.add('good'); sfx('coin'); } else { b.classList.add('bad'); el.querySelector(`[data-k="${Q.bonne}"]`).classList.add('good'); sfx('error'); }
          setTimeout(() => { q++; show(); }, 1100);
        });
      };
      show();
    },
    jeu(el, pg, n, i) {
      const k = gameKey(n, i);
      curGame = (pg.jeu === 'blindtest' ? blindInline : MiniJeux.create)(el, pg, () => { if (!save.jeux[k]) { save.jeux[k] = Date.now(); persist(); } ach('revanche'); if (!C.cases.some(c => c._chiffre) && allGames().every(g => save.jeux[g])) ach('gamer'); $('#book-dots').children[i + 1] && renderDotsOnly(); }, sfx);
      if (save.jeux[k]) el.insertAdjacentHTML('afterbegin', '<div style="text-align:center;font-size:9px;color:#2a7;margin-bottom:8px">✅ Déjà gagné · tu peux passer à la suite ▶</div>');
    },
    bouquet(el, pg) {
      const nb = pg.fleurs || 11, F = ['🌹', '🌷', '🌹', '🌸', '🌺', '🌹', '🌷', '🌼', '🌹', '🌸', '🌹'];
      el.innerHTML = `<div class="bq-wrap"><div class="ptitle">${esc(pg.titre || 'Un bouquet pour toi')}</div><div class="bq-cons" id="bq-cons">Clique sur le bouquet pour ajouter des fleurs 🌹 (0/${nb})</div>
        <div class="bq" id="bq"><div class="bq-fleurs"></div><div class="bq-papier"></div><div class="bq-noeud">🎀</div></div><div class="bq-carte hidden" id="bq-carte">💌 ${esc(pg.carte || '')}</div></div>`;
      const ordre = Array.from({ length: nb }, (_, k) => k).sort((a, b) => Math.abs(a - (nb - 1) / 2) - Math.abs(b - (nb - 1) / 2));
      let n = 0; const box = el.querySelector('.bq-fleurs');
      el.querySelector('#bq').onclick = () => { if (n >= nb) return; const k = ordre[n], t = nb > 1 ? k / (nb - 1) : 0.5, ang = (-58 + t * 116) * Math.PI / 180, r = 78 + ((k * 37) % 3) * 16 - Math.abs(t - 0.5) * 20;
        const sp = document.createElement('span'); sp.textContent = F[n % F.length]; sp.style.left = (150 + Math.sin(ang) * r) + 'px'; sp.style.top = (150 - Math.cos(ang) * r) + 'px'; sp.style.setProperty('--rot', (ang * 40) + 'deg'); box.appendChild(sp);
        const tige = document.createElement('div'); tige.className = 'bq-tige'; tige.style.height = r + 'px'; tige.style.transform = `rotate(${ang}rad)`; box.prepend(tige);
        n++; sfx(n >= nb ? 'success' : 'blip'); el.querySelector('#bq-cons').textContent = n >= nb ? 'Le bouquet est prêt 💐 Joyeuse Saint-Valentin !' : `Encore ! (${n}/${nb})`;
        if (n >= nb) { el.querySelector('#bq-carte').classList.remove('hidden'); startFx('coeurs'); } };
    },
    musee(el, pg) {
      el.innerHTML = `<div class="mu-ticket"><div class="mu-t-haut">🎟️ MUSÉE DE RATVILLE · ENTRÉE LIBRE</div><div class="ptitle">${esc(pg.titre || '')}</div><div class="mu-t-txt">${fmtText(pg.texte || '')}</div><button class="pbtn pink" id="mu-go">🏛️ Aller voir au musée</button></div>`;
      el.querySelector('#mu-go').onclick = () => openMusee(pg.focus);
    },
    gateau(el, pg) {
      const nb = pg.bougies || 5;
      el.innerHTML = `<div class="cake-wrap"><div class="ptitle">${esc(pg.titre || 'Souffle tes bougies !')}</div><div style="font-family:system-ui;font-size:15px">Clique sur chaque flamme pour la souffler 🌬️</div>
        <div class="cake"><div class="candles">${Array.from({ length: nb }, () => '<div class="candle"><div class="flame"></div></div>').join('')}</div><div class="tier2"><i></i></div><div class="layer"><i></i><b></b></div><div class="plate"></div></div><div class="ptitle" id="cake-msg"></div></div>`;
      let off = 0;
      el.querySelectorAll('.candle').forEach(cd => cd.onclick = () => { if (cd.classList.contains('off')) return; cd.classList.add('off'); off++; sfx('blip');
        if (off === nb) { sfx('success'); el.querySelector('#cake-msg').textContent = pg.message || ('🎉 JOYEUX ANNIVERSAIRE ' + C.prenom.toUpperCase() + ' 🎆'); startFx('feux'); } });
    },
  };
  RENDER.carte = (el, pg) => {
      if (pg.titre) el.insertAdjacentHTML('beforeend', `<div class="ptitle">${esc(pg.titre)}</div>`);
      const w = document.createElement('div'); w.className = 'carte-page'; el.appendChild(w);
      const im = new Image(); im.className = 'carte-img'; im.alt = ''; im.src = pg.src; im.onerror = () => { w.innerHTML = '<div class="ph-missing">🃏 carte JeTeMange</div>'; }; w.appendChild(im);
      if (pg.texte) w.insertAdjacentHTML('beforeend', `<div class="cap">${esc(pg.texte)}</div>`);
      if (pg.id && !save.cartes[pg.id]) { save.cartes[pg.id] = Date.now(); persist(); sfx('success'); setTimeout(() => toast(`🃏 Carte « ${(C.cartes || []).find(c => c.id === pg.id)?.nom || pg.id} » ajoutée à ta collection ! (${Object.keys(save.cartes).length}/${(C.cartes || []).length})`, 5000), 400); checkCartes(); }
  };
  RENDER.generique = (el) => {
    const nb = Object.keys(save.opened).length, jx = Object.keys(save.jeux).length, bn = Object.keys(save.bons).length;
    const roles = [['Réalisation, scénario, code', C.auteur], ['Héroïne', C.prenom + ' (' + (C.surnom || '') + ')'], ['Doudou officiel', 'Georgie l\'hippopotame'], ['Maire de Ratville', 'Ratounet'], ['Gardien de but', 'Désiré (le chien)'],
      ['Figurants', (C.villageois || []).join(', ')], ['Ratons laveurs', 'Raton, Ratonne, Raton voleur'], ['Boisson officielle', 'Candy up (avec un C)'], ['Heure officielle', '22h36'], ['Chiffres porte-bonheur', '11 et 17'],
      ['Maisons ouvertes', nb + ' / 26'], ['Jeux gagnés', String(jx)], ['Bons utilisés', bn + ' (il en reste plein)'], ['Aucun rat n\'a été blessé', 'pendant le tournage']];
    el.innerHTML = `<div class="credits"><div class="credits-roll"><div class="ptitle" style="font-size:20px">RATVILLE</div><div class="ptitle">Les 26 jours de ${esc(C.prenom)}</div><br>` +
      roles.map(([a, b]) => `<div class="cr-a">${esc(a)}</div><div class="cr-b">${esc(b)}</div>`).join('') +
      `<br><br><div class="ptitle" style="font-size:18px">FIN</div><div class="cr-b">…ou plutôt le début de l'année 2 🎆</div><br><div class="cr-b" style="font-size:30px">🐀❤️🐀</div></div></div>`;
    startFx('feux');
  };
  function renderDotsOnly() { const { n, i } = book; const pages = caseOf(n).pages; $('#book-dots').innerHTML = pages.map((_, k) => `<div class="dot ${k === i ? 'on' : ''} ${pageLocked(n, k) ? 'lock' : ''}"></div>`).join(''); }

  /* ================= EFFETS (feux d'artifice / cœurs) ================= */
  let fxFront = 0;
  let fxOn = null, fxParts = [], fxRAF = 0;
  const fxCv = $('#fx'), fxC = fxCv.getContext('2d');
  function startFx(kind) {
    fxOn = kind; fxCv.width = innerWidth; fxCv.height = innerHeight; cancelAnimationFrame(fxRAF);
    let t = 0;
    const tick = () => {
      if (!fxOn) return; t++;
      fxC.clearRect(0, 0, fxCv.width, fxCv.height);
      if (fxOn === 'feux' && t % 40 === 1) { const x = Math.random() * fxCv.width, y = 60 + Math.random() * fxCv.height * 0.4, col = ['#ff5a8a', '#ffd65a', '#5ad1ff', '#b98aff', '#7cff9c'][Math.random() * 5 | 0];
        for (let i = 0; i < 46; i++) { const a = i / 46 * Math.PI * 2, s = 2 + Math.random() * 2.5; fxParts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, l: 70, col, sz: 3 }); } }
      if (fxOn === 'grandfeux' && t % 14 === 1) {
        const x = 40 + Math.random() * (fxCv.width - 80), y = 50 + Math.random() * fxCv.height * 0.5, col = ['#ff5a8a', '#ffd65a', '#5ad1ff', '#b98aff', '#7cff9c', '#ffffff', '#ff9d2a'][Math.random() * 7 | 0], col2 = ['#ffd65a', '#ff5a8a', '#fff'][Math.random() * 3 | 0];
        const heart = Math.random() < 0.3, N = heart ? 60 : 80, big = 1 + Math.random() * 1.2;
        for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2; let vx, vy;
          if (heart) { vx = 16 * Math.pow(Math.sin(a), 3) / 6; vy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 6; }
          else { const sp = (2 + Math.random() * 2.5) * big; vx = Math.cos(a) * sp; vy = Math.sin(a) * sp; }
          fxParts.push({ x, y, vx, vy, l: 80 + Math.random() * 20, col: i % 3 ? col : col2, sz: 3, spark: true }); }
        for (let i = 0; i < 12; i++) fxParts.push({ x: x + (Math.random() - .5) * 6, y: fxCv.height, vx: (Math.random() - .5) * .4, vy: -(fxCv.height - y) / 40, l: 40, col: '#fff7c0', sz: 2 });
      }
      if (fxOn === 'pluiecoeurs' && t % 2 === 1) for (let k = 0; k < 3; k++) fxParts.push({ x: Math.random() * fxCv.width, y: -20, vx: (Math.random() - .5) * 1.2, vy: 2 + Math.random() * 3, l: 400, col: ['#ff8fb8', '#ff3d7f', '#ffd0e4', '#e0435a', '#ffffff'][Math.random() * 5 | 0], heart: true, sz: 2 + (Math.random() * 4 | 0) });
      if (fxOn === 'coeurs' && t % 12 === 1) fxParts.push({ x: Math.random() * fxCv.width, y: fxCv.height + 10, vx: (Math.random() - .5) * .6, vy: -1 - Math.random(), l: 600, col: '#ff8fb8', heart: true, sz: 3 });
      fxParts.forEach(p => { p.x += p.vx; p.y += p.vy; if (!p.heart) { p.vy += 0.04; p.vx *= .985; } p.l--;
        fxC.globalAlpha = Math.min(1, p.l / 40);
        if (p.heart) pattern(fxC, HEART, p.x, p.y, { x: p.col }, p.sz); else { fxC.fillStyle = p.col; fxC.fillRect(p.x, p.y, p.sz, p.sz); if (p.spark && Math.random() < .3) fxC.fillRect(p.x - p.vx * 2, p.y - p.vy * 2, 2, 2); } });
      fxC.globalAlpha = 1; fxParts = fxParts.filter(p => p.l > 0 && p.y > -40 && p.y < fxCv.height + 40);
      fxRAF = requestAnimationFrame(tick);
    };
    tick();
  }
  function stopFx() { fxOn = null; fxParts = []; cancelAnimationFrame(fxRAF); fxC.clearRect(0, 0, fxCv.width, fxCv.height); }

  /* ================= ALBUM & SAC ================= */
  function openAlbum() {
    const tn = todayN(), nbO = Object.keys(save.opened).length;
    const cells = houses.map(h => { const n = h.n, cs = caseOf(n), un = isUnlocked(n), op = !!save.opened[n];
      const cls = ['acell', op ? 'open' : un ? 'dispo' : 'locked', n === tn && !op ? 'today' : '', [11, 17, 26].includes(n) ? 'special' : ''].join(' ');
      const badge = n === 26 ? '💗' : n === 17 ? '🎂' : n === 11 ? '⭐' : '';
      return `<button class="${cls}" data-n="${n}"><span class="ac-num">${n}</span>${badge ? `<span class="ac-badge">${badge}</span>` : ''}<span class="ac-t">${op ? esc(cs.titre) : un ? 'À ouvrir ✨' : esc(dateLabel(n, { weekday: undefined }))}</span>${!un && !op ? '<span class="ac-lock">🔒</span>' : ''}</button>`; }).join('');
    carnet('album', 'Album de Ratville', `${nbO} maison${nbO > 1 ? 's' : ''} ouverte${nbO > 1 ? 's' : ''} sur 26 · clique pour revoir ou y aller`, `${barre(nbO, 26)}<div class="album">${cells}</div>`);
    document.querySelectorAll('.acell').forEach(c => c.onclick = () => { const n = +c.dataset.n;
      if (save.opened[n] && (!caseOf(n).enigme || save.solved[n] || (DEV.on && DEV.skipRiddles))) { closeModal(); openBook(n); }
      else if (isUnlocked(n)) { closeModal(); goToHouse(n); toast('🏃‍♀️ En route vers la maison ' + n); }
      else { sfx('error'); toast('🔒 Ouvre ' + dateLabel(n)); } });
  }
  function openSac() {
    const bonsU = Object.keys(save.bons).length, nbA = Object.keys(save.ach).length, f = save.fruits || {};
    const stat = (e, v, l) => `<div class="cn-stat"><span>${e}</span><b>${v}</b><small>${l}</small></div>`;
    carnet('sac', 'Ton sac', 'Tout ce que tu as ramassé dans Ratville', `
      <div class="cn-stats">${stat('🔤', save.sac.length, 'lettres')}${stat('🍎', (f.pomme || 0) + (f.litchi || 0) + (f.mangue || 0), 'fruits')}${stat('🎟️', bonsU, 'bons utilisés')}${stat('🎮', Object.keys(save.jeux).length, 'jeux gagnés')}</div>
      <section class="cn-sec"><h3>Lettres trouvées</h3><div class="sac-letters">${save.sac.length ? save.sac.map(x => `<div class="sac-letter" title="maison ${x.n}">${esc(x.l)}<small>${x.n}</small></div>`).join('') : '<span class="cn-vide">Rien pour l\'instant… cherche bien 👀</span>'}</div>
        <div class="cn-fruits">🍎 ${f.pomme || 0} pomme${(f.pomme || 0) > 1 ? 's' : ''} · 🫐 ${f.litchi || 0} litchi${(f.litchi || 0) > 1 ? 's' : ''} · 🥭 ${f.mangue || 0} mangue${(f.mangue || 0) > 1 ? 's' : ''}${save.sharkai ? ' · 🦈 Sharkai te suit partout' : ''}</div></section>
      <div id="sac-cartes"></div>
      <section class="cn-sec"><h3>Succès <em>${nbA}/${ACH.length}</em></h3>${barre(nbA, ACH.length, 'linear-gradient(90deg,#f6c445,#f39a3d)')}
        <div class="achs">${ACH.map(([id, e, nom, d]) => save.ach[id] ? `<div class="ach on"><span>${e}</span><b>${esc(nom)}</b><small>${esc(d)}</small></div>` : `<div class="ach"><span>?</span><b>???</b><small>${esc(d)}</small></div>`).join('')}</div></section>`);
    if (C.cartes) { const box = $('#sac-cartes'), nbC = Object.keys(save.cartes).length; box.outerHTML = `<section class="cn-sec" id="sac-cartes"><h3>Cartes Pokémon <em>${nbC}/${C.cartes.length}</em></h3><div class="cartes-grid"></div></section>`;
      const g = $('#sac-cartes .cartes-grid');
      C.cartes.forEach(c => { const d = document.createElement('button'); d.className = 'carte-mini' + (save.cartes[c.id] ? ' ok' : '');
        if (save.cartes[c.id]) { d.innerHTML = `<div class="cm-img"></div><div>${esc(c.nom)}</div>`; carteSrc(c).then(u => { const im = new Image(); im.src = u; d.querySelector('.cm-img').appendChild(im); }, () => { d.querySelector('.cm-img').textContent = '🔒'; }); d.onclick = () => montrerCarte(c); }
        else { d.innerHTML = `<div class="cm-img dos">?</div><div class="cm-ou">${esc(c.ou || '')}</div>`; }
        g.appendChild(d); }); }
  }
  function openQuetes() {
    const A = (id) => !!save.ach[id], nbO = Object.keys(save.opened).length, nbF = (C.feuxCaches && C.feuxCaches.nombre) || 11, nbC = (C.cartes || []).length;
    const tot = Object.values(save.fruits || {}).reduce((a, b) => a + b, 0);
    const side = [
      ['🦈', 'La grosse peluche', 'Gagner la course de chevaux à la fête foraine', !!save.sharkai],
      ['🏛️', 'Le musée', 'Visiter le musée de Ratville', A('musee')],
      ['🦊', save.rounard ? 'Qui suis-je ? Rounard !' : 'Qui suis-je ?', 'Un drôle de marchand rôde autour du musée…', !!save.rounard],
      ['🃏', 'Attrapez-les toutes', 'Trouver les cartes Pokémon cachées partout', Object.keys(save.cartes).length >= nbC, Object.keys(save.cartes).length + '/' + nbC],
      ['🎆', 'Les détails', 'Trouver les feux d\'artifice cachés dans le village', save.feux.length >= nbF, save.feux.length + '/' + nbF],
      ['🕺', 'Une danse inoubliable', 'Entrer dans la maison de la danse et dire oui', A('baile')],
      ['🎤', 'Le concert', 'Aller voir Billie à la salle de concert', A('concert')],
      ['🎧', 'Oreille d\'or', 'Gagner le blind test de la maison 22', A('blindtest')],
      ['💃', 'Reine de la piste', 'Danser au club Le 22h36', A('danse')],
      ['🎬', 'Cinéphile', 'Voir la bande-annonce de L\'HOTISTE jusqu\'au bout', A('cinephile')],
      ['🎓', '5 de GPA', 'Faire 5/5 au quiz de Marius, le prof de SY02', A('prof')],
      ['😤', 'Même pas jalouse', 'Écouter tous ceux qui veulent te voler ta copine', A('jalouse')],
      ['👜', 'Où est Isabella ?', 'Retrouver la maman de Mélina quelque part dans Ratville', !!save.talked['trouve-isabella']],
      ['🩼', 'Où est Cricrou ?', 'Retrouver Cricrou (elle ne va pas bien vite…)', !!save.talked['trouve-cricrou']],
      ['😡', 'Je note', 'Dire oui à Ethan au club (attention à l\'alarme…)', !!save.ethanOui],
      ['🍾', 'Bouteille à la mer', 'Une bouteille flotte quelque part sur l\'eau… avec un message dedans ?', !!save.bouteille],
      ['🎤', 'N\'oublie pas les paroles', 'Au concert de Billie, ne pas rater les paroles quand la musique s\'arrête', !!save.parolesOk],
      ['💸', 'Le billet perdu', 'Trouver un billet tombé par terre quelque part dans Ratville', !!save.billet],
      ['🧸', 'Doudou adopté', 'Se faire suivre par Georgie', A('georgie')],
      ['🍎', 'Cueilleuse pro', 'Cueillir 11 fruits', A('cueilleuse'), Math.min(tot, 11) + '/11'],
      ['🏙️', 'Appartement à Opéra', 'Trouver l\'appart parisien secret', A('oulan')],
    ];
    const done = side.filter(x => x[3]).length;
    const li = ([e, nom, d, ok, prog]) => `<div class="quete${ok ? ' ok' : ''}"><span>${e}</span><div><b>${esc(nom)}</b><small>${esc(d)}</small></div>${ok ? '<i class="q-ok">✓ Fait</i>' : prog ? `<i>${prog}</i>` : '<i class="q-todo">À faire</i>'}</div>`;
    carnet('quetes', 'Quêtes', 'Tout ce qui est hors des maisons, c\'est du bonus. Mais les détails comptent 👀', `
      <div class="quete main${save.fin ? ' ok' : ''}"><span>${save.fin ? '💋' : '💗'}</span><div><em>Quête principale</em><b>Un an avec ${esc(C.auteur)}</b><small>Ouvrir les 26 maisons, une par jour. La dernière cache le plus important : le hand placement et le bisou 💋</small>${barre(nbO, 26, 'linear-gradient(90deg,#ff8fbf,#e2588f)')}</div><i>${nbO}/26</i></div>
      <section class="cn-sec"><h3>Quêtes secondaires <em>${done}/${side.length}</em></h3>${barre(done, side.length, 'linear-gradient(90deg,#7fd48a,#3fae5a)')}<div class="quetes">${side.map(li).join('')}</div></section>`);
  }
  $('#b-album').onclick = () => { initAudio(); if (!uiBusy()) openAlbum(); };
  $('#b-sac').onclick = () => { initAudio(); if (!uiBusy()) openSac(); };
  $('#b-quetes').onclick = () => { initAudio(); if (!uiBusy()) openQuetes(); };
  $('#b-set').onclick = () => { initAudio(); openSettings(); };

  /* ================= INTERACTION ================= */
  function facing() { const [dx, dy] = DIRS[P.dir]; return { x: P.x + dx, y: P.y + dy }; }
  function interact() {
    const { x, y } = facing(); if (!inMap(x, y)) return;
    const n = owner[I(x, y)]; if (n) { openHouse(n); return; }
    const th = things[I(x, y)]; if (th && th.type === 'sign') { sfx('blip'); say(th.s.txt()); return; }
    if (th && th.type === 'fruit') { pickFruit(th.fr); return; }
    if (th && th.type === 'bouteille') { bouteille(); return; }
    if (th && th.b) { entrerBldg(th.b.id); return; }
    if (th && th.type === 'bouffe') { standBouffe(th.k); return; }
    if (th && th.type === 'yurt') { sfx('success'); ach('oulan'); say(['🏙️ Un immeuble parisien… en plein Ratville ?!', 'Mhmmhmh, appartement à Opéra apparemment 👀', 'Tu as trouvé le coin le plus secret de Ratville 🐀✨']); return; }
    const np = npcAt(x, y); if (np) { talk(np); return; }
  }
  function whereIs(n) {
    const h = houseOf(n); if (h.big) return 'tout en bas, le grand manoir';
    const r = ROWS.indexOf(h.y), c = COLS.indexOf(h.x);
    return ['tout en haut', 'en haut', 'au milieu', 'en bas', 'tout en bas'][r] + ' du village, ' + ['tout à gauche', 'à gauche', 'au centre', 'à droite', 'tout à droite'][c];
  }
  const FRUITS = {
    pomme: { e: '🍎', nom: 'une pomme', l: ['Croquante. Comme toi (je parle de ta répartie hein).', 'Une pomme par jour éloigne le médecin. Deux pommes par jour éloignent Georgie.', 'Rouge comme tes joues sous le froid. Ou sous mon charme.', 'Pas empoisonnée, promis. T\'es pas Blanche-Neige, t\'es une princesse des glaces.'] },
    litchi: { e: '', nom: 'un litchi', l: ['Un litchi ! Sucré. Comme toi. (Sale litchi va 🐀)', 'Rose dehors, sucré dedans. Ça me rappelle quelqu\'un.', 'Tu as cueilli un litchi. Garde-le précieusement… indice pour le 26 👀', 'Il est presque aussi sucré que toi. Presque.'] },
    mangue: { e: '🥭', nom: 'une mangue', l: ['Une mangue bien mûre. Douce comme une douceur au miel.', 'Mangue du Mexique, importée spécialement pour la miss Clarisse.', 'Tu manges la mangue et tu pars. Non je rigole, reste.', 'Attention ça coule partout. Finis pas wet (à cause de la mangue hein).'] },
  };
  function pickFruit(fr) {
    const F = FRUITS[fr]; save.fruits[fr] = (save.fruits[fr] || 0) + 1; persist(); sfx('coin');
    const tot = Object.values(save.fruits).reduce((a, b) => a + b, 0);
    say([`Tu cueilles ${F.nom} ${F.e}`, F.l[Math.random() * F.l.length | 0], (tot >= 11 && ach('cueilleuse'), tot === 11) ? '🎆 11 fruits cueillis ! Notre chiffre. Tu le fais exprès ?' : '']);
  }
  function talk(np) {
    sfx('blip');
    np.dir = { up: 'down', down: 'up', left: 'right', right: 'left' }[P.dir]; np.flip = np.dir === 'left' ? false : np.dir === 'right';
    if (np.name) { save.talked[np.name] = 1; persist();
      if (npcs.filter(n => ['dog', 'cat', 'rat', 'raccoon'].includes(n.kind) && !n.mayor).every(n => save.talked[n.name])) ach('amie');
      if (npcs.filter(n => n.villager).every(n => save.talked[n.name])) ach('sociable'); }
    if (np.mayor) {
      save.ratou = (save.ratou || 0) + 1; persist();
      if (save.ratou === 11) { ach('ratou'); say(['Ratounet : Tu m\'as parlé 11 fois. Notre chiffre. T\'es un pot de colle.', 'Bon… je te dis un secret. Tout en bas à droite du village, derrière la Piccola Italia, il y a un appart parisien. Mhmmhmh 👀']); return; }
      const tn = todayN();
      let l;
      if (tn < 1) l = [`Le jeu commence ${dateLabel(1)}. Encore ${fmtDur(msUntil(1))} !`, 'En attendant tu peux visiter le quartier des réfs, tout à droite →'];
      else if (tn <= NCASES) l = [`Aujourd'hui, ${dateLabel(tn)}, c'est la maison ${tn} qui s'ouvre !`, save.opened[tn] ? 'Tu l\'as déjà ouverte, faillotte va 🐀' : 'Elle est ' + whereIs(tn) + '. File la voir ! (Ou passe par l\'Album 📖)'];
      else l = ['Les 26 maisons sont ouvertes. Tu peux toutes les revisiter depuis l\'Album 📖.', 'Joyeux un an 🎆'];
      say([`${np.name} : ` + l[0], l[1]]);
      return;
    }
    const fill = (t) => String(t).replace(/\{auteur\}/g, C.auteur);
    if (np.georgie) {
      if (!np.follow) { save.georgieHome = false; persist(); np.follow = true; ach('georgie');
        say([fill(pickNoRepeat('georgie', C.georgie || ['…'])), '*Georgie, le doudou hippopotame, se dandine jusqu\'à toi* 💗', '(Georgie te suit partout maintenant. Reparle-lui pour qu\'il rentre à la maison.)']); }
      else { save.georgieHome = true; persist(); np.follow = false; np.x = 8; np.y = 3; np.px = 8 * T; np.py = 3 * T; np.moving = false; say(['*Georgie retourne se poser à la maison. Tu sais où le trouver* 💗']); }
      return;
    }
    if (np.sp && C.speciaux && C.speciaux[np.sp]) { const S = C.speciaux[np.sp];
      save.talked['sp-' + np.sp] = 1; persist(); if (['anouk', 'mimi', 'enzo', 'marius', 'tiramisu', 'lucie'].filter(k => SP[k]).every(k => save.talked['sp-' + k])) ach('jalouse');
      if (np.sp === 'elena') say([fill(pickNoRepeat('sp-elena-c', S.crie)), fill(pickNoRepeat('sp-elena', S.lignes))]);
      else if (np.sp === 'marius' && C.quizVillage) say(pickNoRepeat('sp-marius', S.lignes).map(fill).concat(['Marius : *remonte ses lunettes* 🤓 Bon. Je suis aussi ton prof de SY02, je te rappelle. Petite interro surprise ? 5 questions. Je veux du 5 de GPA, faillotte.']), () => quizVillage());
      else say(pickNoRepeat('sp-' + np.sp, S.lignes).map(fill));
      bubbles.push({ who: np, e: { juliette: '😏', manok: '💪', emma: '🥺', elena: '💗', anouk: '😍', mimi: '🙈', enzo: '🌙', marius: '⚽', tiramisu: '🍰', lucie: '🚪', marius: '🤓', isabella: '👜', cricrou: '🩼' }[np.sp] || '💗', t: 90 }); if (S.trouve && !save.talked['trouve-' + np.sp]) { save.talked['trouve-' + np.sp] = 1; persist(); sfx('success'); setTimeout(() => toast('🔎 Quête réussie : ' + S.trouve, 4000), 400); } if (np.sp === 'isabella' || np.sp === 'cricrou') return; setTimeout(() => bubbles.push({ who: P, e: ['😤', '😒', '🙄', '😠'][Math.random() * 4 | 0], t: 90 }), 600); return; }
    if (np.rounard) { parlerRounard(np); return; }
    if (np.sharkai) { const pe = (C.fete && C.fete.peluche) || {}; say([pickNoRepeat('sharkai', pe.lignes || ['🦈'])]); bubbles.push({ who: np, e: '🦈', t: 90 }); return; }
    if (np.fin) { say([fill(pickNoRepeat('fin', np.finLignes || ['💗']))]); bubbles.push({ who: np, e: '💗', t: 90 }); bubbles.push({ who: P, e: '💗', t: 90 }); return; }
    if (np.name === 'Le prof de SY02' && C.quizVillage) { say([`${np.name} : ` + fill(pickNoRepeat('refus', C.refus || ['…'])), `${np.name} : Bon. Petite interro surprise ? 5 questions. Je veux du 5 de GPA, faillotte.`], () => quizVillage()); return; }
    const lines = [`${np.name} : ` + fill(pickNoRepeat('refus', C.refus || ['…']))];
    // deuxième phrase : indice du jour, réplique perso, ou référence
    const tn = todayN(), cs = caseOf(tn), r = Math.random();
    if (cs.enigme && isUnlocked(tn) && !save.solved[tn] && r < 0.35) lines.push(`Psst… pour la maison ${tn} : ${cs.enigme.indice}`);
    else if (tn >= 1 && tn <= NCASES && !save.opened[tn] && r < 0.5) lines.push(`Psst… la maison ${tn} d'aujourd'hui, elle est ${whereIs(tn)}.`);
    else if (np.lines && C.pnj && C.pnj[np.lines] && (r < 0.7 || np.lines === 'nesrine')) lines.push(fill(pickNoRepeat(np.lines, C.pnj[np.lines])));
    else lines.push(fill(pickNoRepeat('refs', C.references || [])));
    say(lines);
  }
  const lastPick = {};
  function pickNoRepeat(key, arr) {
    if (!arr.length) return '';
    let k; do { k = Math.random() * arr.length | 0; } while (arr.length > 1 && k === lastPick[key]);
    lastPick[key] = k; return arr[k];
  }

  /* ================= ÉMOTES & SECRETS ================= */
  const bubbles = []; let typed = '', rainEmoji = null, rainT = 0;
  const REACT = ['😳', '🙈', '💗', '😏', '🫣', '❗'];
  function emote() {
    sfx('coin'); bubbles.push({ who: P, e: '❤️', t: 90 }); save.hearts = (save.hearts || 0) + 1; persist(); if (save.hearts >= 11) ach('emote');
    npcs.filter(n => Math.abs(n.x - P.x) + Math.abs(n.y - P.y) <= 4 && !n.follow).forEach((n, k) => setTimeout(() => bubbles.push({ who: n, e: n.georgie ? '🙄' : REACT[Math.random() * REACT.length | 0], t: 90 }), 300 + k * 150));
    const g = npcs.find(n => n.follow); if (g) setTimeout(() => bubbles.push({ who: g, e: '🙄', t: 90 }), 300);
  }
  function checkCodes() {
    const codes = { litchi: ['LITCHI', 'Il pleut des litchis. Sale litchi va 🐀'], candyup: ['🥤', 'Il pleut des Candy up (avec un C) !'], georgie: ['🧸', 'Pluie de Georgie. Il est partout. Il te surveille.'], oulanbator: ['⛺', 'Oulan bator mon bébé, Oulan bator !'], jetaime: ['💗', 'Moi aussi. Plus que tout. 💗'], gorgonzola: ['🧀', 'GORGONZOLAAAAAA 🤌'] };
    for (const [c, [em, msg]] of Object.entries(codes)) if (typed.endsWith(c)) { typed = ''; rainEmoji = em; rainT = 360; toast(msg, 4000); sfx('success'); ach('code'); }
  }
  $('#b-emote') && ($('#b-emote').onclick = () => { initAudio(); if (!uiBusy()) emote(); });

  /* ================= ENTRÉES ================= */
  const KMAP = { ArrowUp: 'up', KeyW: 'up', KeyZ: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', KeyQ: 'left', ArrowRight: 'right', KeyD: 'right' };
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    initAudio();
    if (titleOpen()) return;
    if (dlg && (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE')) { e.preventDefault(); advanceDlg(); return; }
    if (baOpen() && !dlg) { if (e.code === 'Escape' && baStop) { e.preventDefault(); baStop(); return; } if (e.code === 'ArrowRight' || e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); $('#ba-skip').click(); return; } return; }
    if (e.code === 'Escape') { if (!$('#lightbox').classList.contains('hidden')) $('#lightbox').classList.add('hidden'); else if (!$('#musee').classList.contains('hidden')) closeMusee(); else if (modalOpen()) closeModal(); else if (bookOpen()) closeBook(); else if (sceneOpen()) closeScene(); return; }
    if (bookOpen() && !curGame) { if (e.code === 'ArrowRight') $('#book-next').click(); if (e.code === 'ArrowLeft') $('#book-prev').click(); return; }
    if (sceneOpen() && scene && scene.id === 'danse' && !dlg && !modalOpen() && (e.key || '').toLowerCase() === 'q') { e.preventDefault(); danseQ(); return; }
    if (uiBusy()) return;
    if (KMAP[e.code]) { keys[KMAP[e.code]] = true; P.path = []; P.after = null; e.preventDefault(); }
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE') { e.preventDefault(); interact(); }
    if (e.code === 'KeyH') emote();
    if (e.key && e.key.length === 1) { typed = (typed + e.key.toLowerCase()).slice(-12); checkCodes(); }
  });
  window.addEventListener('keyup', (e) => { if (KMAP[e.code]) keys[KMAP[e.code]] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  const cv = $('#game'), ctx = cv.getContext('2d');
  let scale = 3, cam = { x: 0, y: 0 };
  function resize() { cv.width = innerWidth; cv.height = innerHeight; scale = Math.max(2, Math.round(Math.min(innerWidth / (T * 22), innerHeight / (T * 14)))); }
  addEventListener('resize', resize); resize();
  cv.addEventListener('pointerdown', (e) => {
    initAudio(); if (uiBusy()) { if (dlg) advanceDlg(); return; }
    const wx = e.clientX / scale + cam.x, wy = e.clientY / scale + cam.y, tx = Math.floor(wx / T), ty = Math.floor(wy / T);
    if (!inMap(tx, ty)) return;
    const n = owner[I(tx, ty)];
    if (n) { goToHouse(n); return; }
    const np = npcAt(tx, ty), th = things[I(tx, ty)];
    if (th && th.b) { walkTo(th.b.front.x, th.b.front.y, () => { P.dir = 'up'; entrerBldg(th.b.id); }); return; }
    if (th && th.type === 'bouteille') { walkTo(BOUTEILLE.x, BOUTEILLE.y + 1, () => { P.dir = 'up'; bouteille(); }); return; }
    if (np || th) {
      const adj = Object.entries(DIRS).map(([d, [dx, dy]]) => ({ x: tx - dx, y: ty - dy, d })).filter(a => walkable(a.x, a.y) || (a.x === P.x && a.y === P.y));
      let best = null, bl = 1e9; for (const a of adj) { const p = bfs(P.x, P.y, a.x, a.y); if (p && p.length < bl) { bl = p.length; best = a; } }
      if (best) walkTo(best.x, best.y, () => { P.dir = best.d; interact(); });
      return;
    }
    if (walkable(tx, ty)) walkTo(tx, ty);
  });
  // pad tactile
  if ('ontouchstart' in window || navigator.maxTouchPoints > 0) $('#dpad').classList.remove('hidden');
  document.querySelectorAll('#dpad button').forEach(b => {
    const k = b.dataset.k;
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); initAudio(); if (k === 'a') { if (dlg) advanceDlg(); else if (!uiBusy()) interact(); } else { keys[k] = true; P.path = []; } });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, () => { if (k !== 'a') keys[k] = false; }));
  });

  /* ================= BOUCLE ================= */
  let stars = [];
  const snow = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), s: 0.3 + Math.random() * 0.7, d: Math.random() * 6 }));
  let last = performance.now(), dlgAcc = 0, lastSec = 0, hearts2236 = 0, last2236 = '';
  function update(dt) {
    // dialogue machine à écrire
    if (dlg) { dlgAcc += dt; while (dlgAcc > 22 && dlg && dlg.shown < dlg.lines[dlg.i].length) { dlgAcc -= 22; dlg.shown++; if (dlg.shown % 3 === 0) sfx('blip'); renderDlg(); } if (dlg && dlg.shown >= dlg.lines[dlg.i].length) dlgAcc = 0; }
    // joueur
    const speed = (DEV.on && DEV.fast ? 2.2 : 1) * 0.085 * T; // px / ms·(1/16)
    if (!P.moving && !uiBusy()) {
      let d = ['up', 'down', 'left', 'right'].find(k => keys[k]);
      let target = null;
      if (d) { const [dx, dy] = DIRS[d]; P.dir = d; if (walkable(P.x + dx, P.y + dy)) target = { x: P.x + dx, y: P.y + dy }; }
      else if (P.path.length) { const nx = P.path[0]; if (walkable(nx.x, nx.y)) { P.path.shift(); P.dir = nx.x > P.x ? 'right' : nx.x < P.x ? 'left' : nx.y > P.y ? 'down' : 'up'; target = nx; } else { P.path = []; P.after = null; } }
      else if (P.after) { const a = P.after; P.after = null; a(); }
      if (target) { P.moving = true; P.tx = target.x; P.ty = target.y;
        let lx = P.x, ly = P.y; for (const g of npcs.filter(n => n.follow).sort((a, b) => (a.fo || 1) - (b.fo || 1))) { const ox = g.x, oy = g.y; if (Math.abs(g.x - lx) + Math.abs(g.y - ly) > 1 && !g.moving) { g.x = lx; g.y = ly; g.px = lx * T; g.py = ly * T; } else { g.tx = lx; g.ty = ly; g.moving = true; g.dir = P.dir; g.flip = P.dir === 'right'; } lx = ox; ly = oy; } }
    }
    if (P.moving) {
      const gx = P.tx * T, gy = P.ty * T, st = speed * dt / 16;
      P.px += Math.sign(gx - P.px) * Math.min(Math.abs(gx - P.px), st);
      P.py += Math.sign(gy - P.py) * Math.min(Math.abs(gy - P.py), st);
      if (P.px === gx && P.py === gy) { P.moving = false; P.x = P.tx; P.y = P.ty; P.frame++; checkFeu(); }
    }
    // PNJ qui se baladent
    for (const n of npcs) {
      if (n.moving) { const gx = n.tx * T, gy = n.ty * T, st = (n.follow ? speed : n.chase || n.fast ? speed * 0.75 : n.lent ? 0.02 * T : 0.04 * T) * dt / 16;
        n.px += Math.sign(gx - n.px) * Math.min(Math.abs(gx - n.px), st); n.py += Math.sign(gy - n.py) * Math.min(Math.abs(gy - n.py), st);
        if (n.px === gx && n.py === gy) { n.moving = false; n.x = n.tx; n.y = n.ty; } continue; }
      if (n.npath && n.npath.length && !dlg) { const nx = n.npath[0]; if (!solid[I(nx.x, nx.y)] && !(nx.x === P.x && nx.y === P.y) && !(P.moving && nx.x === P.tx && nx.y === P.ty)) { n.npath.shift(); n.dir = nx.x > n.x ? 'right' : nx.x < n.x ? 'left' : nx.y > n.y ? 'down' : 'up'; n.flip = n.dir === 'right'; n.moving = true; n.tx = nx.x; n.ty = nx.y; } else n.npath = []; continue; }
      if (n.chase || (n.npath && n.npath.length)) continue;
      if (n.wander === false || dlg) continue;
      n.wait -= dt / 16;
      if (n.wait <= 0) { n.wait = 60 + Math.random() * 220;
        const ds = Object.entries(DIRS)[Math.random() * 4 | 0]; const nx = n.x + ds[1][0], ny = n.y + ds[1][1], [hx, hy, hw, hh] = n.home;
        n.dir = ds[0]; if (ds[0] === 'left') n.flip = false; if (ds[0] === 'right') n.flip = true;
        if (nx >= hx && ny >= hy && nx < hx + hw && ny < hy + hh && walkable(nx, ny) && !(nx === P.x && ny === P.y) && !(P.moving && nx === P.tx && ny === P.ty)) { n.moving = true; n.tx = nx; n.ty = ny; } }
    }
    updElena(dt);
    // horloge
    const now = performance.now();
    if (now - lastSec > 1000) { lastSec = now; const p = paris();
      $('#hud-date').textContent = '📅 ' + new Date(Date.UTC(+p.year, +p.month - 1, +p.day, 12)).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + p.hm + ' (Paris)';
      $('#hud-prog').textContent = '🏠 ' + Object.keys(save.opened).length + '/26 · 🎒 ' + save.sac.length;
      if (p.hm === '22:36' && last2236 !== p.dateStr && !titleOpen()) { last2236 = p.dateStr; hearts2236 = 600; ach('noctambule'); sfx('success'); toast('🕥 Il est 22h36… tu sais ce que ça veut dire 👀🎆', 8000); }
      updateHint();
      if (DEV.on) updDevClock();
      if (perso && !P.moving && (!save.pos || save.pos.x !== P.x || save.pos.y !== P.y)) { save.pos = { x: P.x, y: P.y }; persist(); }
      if (save.fin && !finEnCours && !npcs.some(n => n.fin) && caseOf(26).fin) spawnMeissou(25, 52);
    }
    if (hearts2236 > 0) hearts2236 -= dt / 16;
  }
  function updateHint() {
    const el = $('#hint');
    if (uiBusy() || P.moving) { el.classList.add('hidden'); return; }
    const { x, y } = facing(); let txt = '';
    if (inMap(x, y)) { const n = owner[I(x, y)]; if (n) txt = `Espace : ${isUnlocked(n) ? 'entrer dans la maison ' + n : 'frapper à la porte ' + n}`;
      else if (things[I(x, y)]) txt = { fruit: 'Espace : cueillir un fruit', yurt: 'Espace : sonner à l\'interphone 🏙️', sign: 'Espace : lire le panneau', concert: 'Espace : entrer au concert 🎤', club: 'Espace : entrer au 22h36 🪩', cinema: 'Espace : entrer au cinéma 🎬', cheval: 'Espace : jouer à la course de chevaux 🏇', carabine: 'Espace : jouer à la carabine 🎯', bouffe: 'Espace : acheter un truc 🍭', danse: 'Espace : entrer dans la maison de la danse 💃', musee: 'Espace : entrer au musée 🏛️', bouteille: save.bouteille ? 'Espace : relire le message de la bouteille 🍾' : 'Espace : repêcher la bouteille 🍾' }[things[I(x, y)].type]; else if (npcAt(x, y)) txt = 'Espace : parler'; }
    el.textContent = txt; el.classList.toggle('hidden', !txt);
  }

  function draw() {
    const vw = cv.width / scale, vh = cv.height / scale;
    cam.x = Math.round(Math.max(0, Math.min(MW * T - vw, P.px + 8 - vw / 2)));
    cam.y = Math.round(Math.max(0, Math.min(MH * T - vh, P.py + 8 - vh / 2)));
    if (MW * T < vw) cam.x = Math.round((MW * T - vw) / 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#1f2a1f'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(scale, 0, 0, scale, -cam.x * scale, -cam.y * scale);
    ctx.drawImage(mapCv, 0, 0);
    const t = performance.now(), p = paris(), hour = +p.hour, night = hour >= 19 || hour < 7, tn = todayN();
    // états des maisons
    for (const h of houses) {
      const un = isUnlocked(h.n), op = !!save.opened[h.n], d = h.door;
      if (op || night) h.wins.forEach(w => { f(ctx, w.x, w.y, 12, 10, op ? '#ffe27a' : '#ffefb0'); f(ctx, w.x + 5, w.y, 2, 10, '#fff7d0'); f(ctx, w.x, w.y + 4, 12, 2, '#fff7d0'); });
      if (op) { f(ctx, d.x + 2, d.y + 2, d.w - 4, d.h - 2, '#2a1a12'); f(ctx, d.x + 3, d.y + d.h - 4, d.w - 6, 2, '#ffe27a'); }
      if (!un) { const lx = d.x + d.w / 2 - 4, ly = d.y + d.h / 2 - 3; f(ctx, lx + 1, ly - 3, 6, 4, '#555'); f(ctx, lx + 2, ly - 2, 4, 3, '#9a5a32'); f(ctx, lx, ly, 8, 7, '#c9c9d4'); f(ctx, lx + 3, ly + 2, 2, 3, '#444'); }
      if (un && !op) { const bob = Math.sin(t / 250) * 3; pattern(ctx, HEART, h.x * T + h.w * T / 2 - 7, h.y * T - 14 + bob, { x: h.n === tn ? '#ff3d7f' : '#ff8fb8' }, 2); }
      if ([11, 17, 26].includes(h.n)) for (let k = 0; k < 4; k++) { const ph = (t / 400 + k * 1.7 + h.n) % 4; if (ph < 1) { const sx = h.x * T + ((k * 37 + h.n * 13) % (h.w * T)), sy = h.y * T + ((k * 23) % 30); f(ctx, sx, sy - 2, 1, 5, '#fff'); f(ctx, sx - 2, sy, 5, 1, '#fff'); f(ctx, sx, sy, 1, 1, '#ffd65a'); } }
      if (h.n === 17) { const bx = h.x * T + h.w * T + 2; ['#e0435a', '#5ad1ff', '#ffd65a'].forEach((c, k) => { const by = h.y * T + 4 + k * 9 + Math.sin(t / 500 + k) * 2; f(ctx, bx + 3, by + 8, 1, 12, '#888'); disc(ctx, bx + 3, by + 4, 3, c); }); }
      if (h.big && op) for (let k = 0; k < 3; k++) { const ph = ((t / 1000 + k * 0.7) % 2); if (ph < 1) { const cx = h.x * T + 30 + k * 60, cy = h.y * T - 10 - ph * 10; for (let a = 0; a < 8; a++) f(ctx, cx + Math.cos(a / 8 * 6.28) * ph * 14, cy + Math.sin(a / 8 * 6.28) * ph * 14, 2, 2, ['#ff5a8a', '#ffd65a', '#5ad1ff'][k]); } }
    }
    if (flowerDay()) for (const fl of FLOWERS) {
      if (fl.x < cam.x - 8 || fl.y < cam.y - 8 || fl.x > cam.x + vw + 8 || fl.y > cam.y + vh + 8) continue;
      f(ctx, fl.x + 1, fl.y + 3, 1, 3, '#3f8f4a');
      if (fl.k === 0) { f(ctx, fl.x, fl.y + 1, 3, 1, fl.c); f(ctx, fl.x + 1, fl.y, 1, 3, fl.c); f(ctx, fl.x + 1, fl.y + 1, 1, 1, '#ffd65a'); }
      else if (fl.k === 1) { f(ctx, fl.x, fl.y, 3, 3, fl.c); f(ctx, fl.x + 1, fl.y + 1, 1, 1, '#fff'); }
      else { pattern(ctx, ['.x.x.', 'xxxxx', '.xxx.', '..x..'], fl.x - 1, fl.y - 1, { x: fl.c }, 1); }
    }
    // 🎆 cachés
    { const bx = BOUTEILLE.x * T + 4, by = BOUTEILLE.y * T + 5 + Math.sin(t / 500) * 1.5, tl = Math.sin(t / 700) > 0 ? 1 : 0; // la bouteille flotte
      if (!save.bouteille) { f(ctx, bx - 2, by + 8, 12, 2, 'rgba(255,255,255,.55)'); f(ctx, bx, by + 2 + tl, 8, 5, '#3f9a6a'); f(ctx, bx + 1, by + 3 + tl, 6, 3, '#6fd0a0'); f(ctx, bx + 2, by + 3 + tl, 3, 2, '#f3e2b0'); f(ctx, bx + 8, by + 3 + tl, 2, 3, '#2f7a50'); f(ctx, bx + 10, by + 3 + tl, 2, 3, '#a86a3a'); if ((t / 300 | 0) % 9 === 0) f(ctx, bx + 3, by + 1, 1, 1, '#fff'); } }
    if (BILLET && !save.billet) { const bx = BILLET.x * T + 3, by = BILLET.y * T + 6, w = Math.sin(t / 400) > 0.6 ? 1 : 0; f(ctx, bx, by + w, 10, 5, '#2f7a3a'); f(ctx, bx + 1, by + 1 + w, 8, 3, '#7fc48a'); f(ctx, bx + 4, by + 2 + w, 2, 1, '#2f7a3a'); if ((t / 250 | 0) % 8 === 0) f(ctx, bx + 9, by - 1, 1, 1, '#fff'); }
    FEUX.forEach((fe, k) => { if (save.feux.includes(k)) return; const ph = (t / 300 + k) % 6; if (ph > 2.5 && !(DEV.on && DEV.voirFeux)) return; const cx = fe.x * T + 8, cy = fe.y * T + 8, col = ['#ff5a8a', '#ffd65a', '#5ad1ff', '#b98aff'][k % 4], r = DEV.on && DEV.voirFeux ? 4 : 1 + (ph % 2.5);
      for (let a = 0; a < 8; a++) f(ctx, cx + Math.cos(a * 0.785) * r, cy + Math.sin(a * 0.785) * r, 1, 1, col); f(ctx, cx, cy, 1, 1, '#fff'); });
    // grande roue + manège animés
    { const rx = 83 * T, ry = 4 * T, R0 = 42, a0 = t / 3000; ctx.strokeStyle = '#8a8a9a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(rx, ry, R0, 0, 6.283); ctx.stroke();
      for (let k = 0; k < 8; k++) { const a = a0 + k * 0.785, cx = rx + Math.cos(a) * R0, cy = ry + Math.sin(a) * R0; ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(cx, cy); ctx.stroke(); f(ctx, cx - 5, cy, 10, 8, ['#e0435a', '#ffd65a', '#5ad1ff', '#7cff7c'][k % 4]); f(ctx, cx - 4, cy + 1, 8, 3, '#fff7d0'); }
      disc(ctx, rx, ry, 4, '#d8b04a');
      const mx = 92 * T, my = 2 * T; f(ctx, mx - 44, my + 8, 88, 10, '#ff7eb6'); for (let k = 0; k < 11; k++) f(ctx, mx - 44 + k * 8, my + 4, 8, 6, k % 2 ? '#fff' : '#e0435a'); f(ctx, mx - 3, my - 6, 6, 10, '#d8b04a');
      for (let k = 0; k < 5; k++) { const a = t / 900 + k * 1.256, hx = mx + Math.cos(a) * 34, hy = my + 40 + Math.sin(a) * 6 + Math.sin(t / 200 + k) * 2; f(ctx, hx, my + 18, 1, hy - my - 18, '#d8b04a'); f(ctx, hx - 5, hy, 10, 5, ['#fff', '#8a5a32', '#f2a6c4', '#5ad1ff', '#ffd65a'][k]); f(ctx, hx + 3, hy - 3, 3, 3, ['#fff', '#8a5a32', '#f2a6c4', '#5ad1ff', '#ffd65a'][k]); } }
    // écran géant de la salle de concert
    { const cb = BLDG.find(b => b.id === 'concert'); if (cb && cb.screen) { const sc2 = cb.screen; ctx.save(); ctx.beginPath(); ctx.rect(sc2.x, sc2.y, sc2.w, sc2.h); ctx.clip(); f(ctx, sc2.x, sc2.y, sc2.w, sc2.h, '#050805');
        for (let k = 0; k < sc2.w; k += 4) { const hgt = 6 + Math.abs(Math.sin(t / 260 + k * 0.35) * Math.cos(t / 610 + k * 0.11)) * (sc2.h - 16); f(ctx, sc2.x + k, sc2.y + sc2.h - hgt, 3, hgt, k % 12 === 0 ? '#c8ff7a' : '#9ae64a'); }
        ctx.globalAlpha = 0.85; f(ctx, sc2.x, sc2.y + 2, sc2.w, 12, '#000'); ctx.globalAlpha = 1;
        const msg = 'BILLIE EILISH  ★  LIVE CE SOIR  ★  COMPLET  ★  ', tw = msg.length * 7, off = (t / 30) % tw; for (let r = 0; r < 3; r++) label(ctx, msg, sc2.x + sc2.w / 2 - off + r * tw - tw, sc2.y + 11, 7, '#ffffff', null);
        ctx.restore();
        ctx.save(); ctx.globalAlpha = night ? 0.14 : 0.07; [[sc2.x - 8, 0], [sc2.x + sc2.w + 8, 1.7]].forEach(([sx, o]) => { const a = -Math.PI / 2 + Math.sin(t / 1600 + o) * 0.6; ctx.fillStyle = '#9ae64a'; ctx.beginPath(); ctx.moveTo(sx, cb.y * T); ctx.lineTo(sx + Math.cos(a - 0.07) * 240, cb.y * T + Math.sin(a - 0.07) * 240); ctx.lineTo(sx + Math.cos(a + 0.07) * 240, cb.y * T + Math.sin(a + 0.07) * 240); ctx.fill(); }); ctx.restore(); } }
    // maison de la danse : enseigne néon, portrait qui brille, silhouettes qui dansent
    { const db = BLDG.find(b => b.id === 'danse'); if (db && db.enseigne) { const on = Math.floor(t / 100) % 53 !== 0;
        ctx.save(); ctx.shadowColor = '#ff6fa8'; ctx.shadowBlur = on ? 7 * scale : 0; label(ctx, 'Chez Meïssou', db.enseigne.x, db.enseigne.y, 18, on ? '#ffd0e4' : '#6a2a4a', null, SCRIPT); ctx.restore();
        const pr = db.portrait, pul = 15 + Math.sin(t / 300) * 1.5; ctx.save(); ctx.globalAlpha = 0.35 + Math.sin(t / 300) * 0.15; ctx.strokeStyle = '#ffd65a'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(pr.x, pr.y, pul + 2, 0, 6.283); ctx.stroke(); ctx.restore();
        const fw = db.fenetre, ph = t / 400; f(ctx, fw.x, fw.y, fw.w, fw.h, `hsl(${330 + Math.sin(ph) * 20},90%,${78 + Math.sin(ph * 2) * 6}%)`);
        const a = Math.sin(ph * 2) * 3, b2 = Math.cos(ph * 2) * 2; f(ctx, fw.x + 8 + a, fw.y + 10, 5, 14, '#5a1a3a'); disc(ctx, fw.x + 10 + a, fw.y + 7, 3, '#5a1a3a'); f(ctx, fw.x + 19 - a, fw.y + 10 + b2 / 2, 5, 14, '#5a1a3a'); disc(ctx, fw.x + 21 - a, fw.y + 7 + b2 / 2, 3, '#5a1a3a'); f(ctx, fw.x + 12 + a, fw.y + 12, 8 - 2 * a, 1, '#5a1a3a');
        f(ctx, fw.x + fw.w / 2 - 1, fw.y, 2, fw.h, '#d8b04a'); f(ctx, fw.x, fw.y + fw.h / 2 - 1, fw.w, 1, 'rgba(216,176,74,0.6)');
        pattern(ctx, HEART, fw.x + fw.w / 2 - 3 + Math.sin(ph) * 2, fw.y + 2 - ((t / 40) % 10), { x: '#ff3d7f' }, 1); } }
    // fête foraine : guirlandes, fanions, ballons
    { const COLS = ['#ff5a8a', '#ffd65a', '#5ad1ff', '#7cff9c', '#b98aff'];
      [[80 * T, 11 * T - 2, 95 * T, 11 * T - 2], [80 * T, 20 * T - 2, 95 * T, 20 * T - 2]].forEach(([ax, ay, bx2, by2], gi) => { ctx.strokeStyle = '#3a3a44'; ctx.lineWidth = 1; ctx.beginPath(); const N = 60;
        for (let k = 0; k <= N; k++) { const u = k / N, x = ax + (bx2 - ax) * u, y = ay + (by2 - ay) * u + Math.sin(u * Math.PI * 5) ** 2 * 7; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
        for (let k = 0; k <= N; k += 2) { const u = k / N, x = ax + (bx2 - ax) * u, y = ay + (by2 - ay) * u + Math.sin(u * Math.PI * 5) ** 2 * 7; const on = (Math.floor(t / 180) + k / 2 + gi) % 4; f(ctx, x - 1, y + 1, 3, 3, on ? COLS[(k / 2) % 5] : '#555'); } });
      [3, 6, 15, 17].forEach((ry, gi) => { const y = ry * T - 4, x1 = 85 * T + 8, x2 = 89 * T; for (let x = x1; x < x2; x += 7) { const sw = Math.sin(t / 300 + x / 9) * 1; ctx.fillStyle = COLS[((x - x1) / 7 + gi) % 5]; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 6, y); ctx.lineTo(x + 3 + sw, y + 7); ctx.fill(); } f(ctx, x1, y - 1, x2 - x1, 1, '#555'); });
      for (let k = 0; k < 7; k++) { const bx = 82 * T + 10 + k * 5, by = 8 * T - 16 + Math.sin(t / 500 + k * 1.3) * 3 - (k % 2) * 6; ctx.strokeStyle = '#ddd'; ctx.beginPath(); ctx.moveTo(82 * T + 23, 8 * T + 8); ctx.lineTo(bx + 3, by + 8); ctx.stroke(); disc(ctx, bx + 3, by + 3, 4, COLS[k % 5]); f(ctx, bx + 1, by, 2, 2, '#ffffffaa'); }
    }
    // eau animée (thème océan)
    if (OCEAN) { const x0 = Math.max(0, cam.x / T | 0), y0 = Math.max(0, cam.y / T | 0), x1 = Math.min(MW, x0 + Math.ceil(vw / T) + 2), y1 = Math.min(MH, y0 + Math.ceil(vh / T) + 2);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { if (!(ground[I(x, y)] === 2 || x === 0 || y === 0 || x === MW - 1 || y >= MH - 2)) continue;
        const ph = t / 650 + x * 0.9 + y * 0.45, wy = y * T + 7 + Math.sin(ph) * 3, wx = x * T + ((t / 60 + y * 5) % 16); ctx.globalAlpha = 0.55; f(ctx, wx - 3, wy, 6, 1, '#e8fbff'); f(ctx, (wx + 8) % 16 + x * T - 2, wy + 5, 4, 1, '#bff3ff'); ctx.globalAlpha = 1;
        if (((t / 120 | 0) + x * 7 + y * 13) % 53 === 0) { f(ctx, x * T + 8, y * T + 4, 1, 1, '#fff'); f(ctx, x * T + 7, y * T + 5, 3, 1, '#fff'); f(ctx, x * T + 8, y * T + 6, 1, 1, '#fff'); } } }
    // affiches du cinéma (les vraies, si elles sont lisibles)
    { const cb = BLDG.find(b => b.id === 'cinema'); if (cb && cb.posters) { chargerAffiches(); ctx.imageSmoothingEnabled = true; cb.posters.forEach((pz, k) => { const im = AFFICHES[k]; if (im) ctx.drawImage(im, pz.x, pz.y, pz.w, pz.h); }); ctx.imageSmoothingEnabled = false;
        const sh = (t / 18) % 120; ctx.globalAlpha = 0.25; cb.posters.forEach(pz => { if (sh < pz.h) f(ctx, pz.x, pz.y + sh, pz.w, 2, '#fff'); }); ctx.globalAlpha = 1; } }
    // club : néon qui grésille, fenêtres qui dansent, projecteurs
    { const cb = BLDG.find(b => b.id === 'club'); if (cb && cb.neon) { const fl = Math.floor(t / 90) % 41, on = !(fl === 0 || fl === 2 || fl === 3);
        ctx.save(); ctx.textAlign = 'center'; ctx.font = 'bold 12px monospace'; ctx.shadowColor = '#ff4fa3'; ctx.shadowBlur = on ? 6 * scale : 0; ctx.fillStyle = on ? '#ff8fca' : '#5a1a3a'; ctx.fillText('LE 22H36', cb.neon.x, cb.neon.y);
        ctx.font = 'bold 6px monospace'; ctx.shadowColor = '#5ad1ff'; ctx.shadowBlur = 4 * scale; ctx.fillStyle = '#9fefff'; ctx.fillText('· CLUB · OPEN ·', cb.neon.x, cb.neon.y + 10);
        ctx.strokeStyle = '#5ad1ff'; ctx.lineWidth = 1; ctx.shadowBlur = 4 * scale; const gx = cb.neon.x - 62, gy = cb.neon.y - 14; ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + 10, gy); ctx.lineTo(gx + 5, gy + 7); ctx.closePath(); ctx.moveTo(gx + 5, gy + 7); ctx.lineTo(gx + 5, gy + 13); ctx.moveTo(gx + 2, gy + 13); ctx.lineTo(gx + 8, gy + 13); ctx.stroke();
        ctx.strokeStyle = '#ffd65a'; ctx.shadowColor = '#ffd65a'; ctx.beginPath(); ctx.arc(cb.neon.x + 58, gy + 6, 6, 0.6, 5.2); ctx.stroke(); ctx.restore();
        cb.wins.forEach(([wx, wy], k) => { const hue = (t / 20 + k * 120) % 360; ctx.fillStyle = `hsl(${hue},80%,45%)`; ctx.fillRect(wx, wy, 20, 22); ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(wx + 2, wy + 2, 3, 8); for (let q = 0; q < 2; q++) { const bob = Math.abs(Math.sin(t / 180 + q * 1.7 + k)) * 2, sx = wx + 5 + q * 8, arm = Math.sin(t / 200 + q + k) > 0; f(ctx, sx, wy + 13 - bob, 4, 9 + bob, '#0b0710'); disc(ctx, sx + 2, wy + 10 - bob, 2, '#0b0710'); f(ctx, arm ? sx + 4 : sx - 1, wy + 6 - bob, 1, 6, '#0b0710'); } f(ctx, wx, wy + 20, 20, 2, '#120812'); });
        ctx.save(); ctx.globalAlpha = night ? 0.16 : 0.08; [[cb.x * T + 13, cb.y * T - 2, 0], [cb.x * T + cb.w * T - 13, cb.y * T - 2, 2]].forEach(([sx, sy, o]) => { const a = -Math.PI / 2 + Math.sin(t / 1400 + o) * 0.7; ctx.fillStyle = o ? '#5ad1ff' : '#ff4fa3'; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(a - 0.08) * 220, sy + Math.sin(a - 0.08) * 220); ctx.lineTo(sx + Math.cos(a + 0.08) * 220, sy + Math.sin(a + 0.08) * 220); ctx.fill(); }); ctx.restore(); } }
    // néons du quartier de la nuit
    BLDG.forEach(b => (b.lights || []).forEach(([lx, ly], k) => { if ((Math.floor(t / 200) + k) % 3) f(ctx, lx, ly, 2, 2, b.id === 'club' ? ['#ff4fa3', '#5ad1ff', '#b98aff'][k % 3] : b.id === 'danse' ? ['#ff6fa8', '#ffd65a'][k % 2] : b.id === 'musee' ? '#fff2b0' : '#ffe27a'); }));
    // entités triées par y
    const ents = npcs.map(n => ({ y: n.py, d: () => drawNpc(n) })).concat([{ y: P.py, d: drawPlayer }]).sort((a, b) => a.y - b.y);
    ents.forEach(e => e.d());
    if (kissT > 0) { kissT--; const a = npcs.find(n => n.fin); if (a) { const kx = (P.px + a.px) / 2 + 8, ky = Math.min(P.py, a.py) - 10 - Math.sin(t / 200) * 2, sc = 2 + (Math.sin(t / 150) > 0 ? 1 : 0); pattern(ctx, HEART, kx - 3.5 * sc, ky - 3 * sc, { x: '#ff3d7f' }, sc); } }
    { const lx = 85 * T + 4, rx = 88 * T + 4, top = 23 * T - 26, base = 24 * T;
      [lx, rx].forEach(px => { for (let y = top; y < base; y += 6) f(ctx, px, y, 8, 6, ((y - top) / 6) % 2 ? '#fff' : '#e0435a'); f(ctx, px - 1, top - 2, 10, 3, '#d8b04a'); });
      f(ctx, lx - 4, top - 16, rx - lx + 16, 16, '#2a0a10'); f(ctx, lx - 3, top - 15, rx - lx + 14, 14, '#e0435a'); f(ctx, lx - 1, top - 13, rx - lx + 10, 10, '#fff3d0');
      ctx.font = 'bold 6px monospace'; ctx.textAlign = 'center'; ctx.fillStyle = '#c0101a'; ctx.fillText('FÊTE FORAINE', (lx + rx) / 2 + 4, top - 6); ctx.textAlign = 'left';
      for (let k = 0; k < 14; k++) { const bx2 = lx - 3 + k * ((rx - lx + 14) / 13), on = (Math.floor(t / 150) + k) % 3; f(ctx, bx2, top - 18, 2, 2, on ? ['#ffd65a', '#ff5a8a', '#5ad1ff'][k % 3] : '#5a4a2a'); }
      pattern(ctx, HEART, (lx + rx) / 2 + 1, top - 26 + Math.sin(t / 300) * 1.5, { x: '#ff3d7f' }, 1); }
    for (const b of bubbles) { b.t -= 1; const bx = b.who.px + 8, by = b.who.py - 6 - Math.min(6, (90 - b.t) / 3);
      f(ctx, bx - 7, by - 8, 14, 13, '#fff'); f(ctx, bx - 8, by - 7, 16, 11, '#fff'); f(ctx, bx - 1, by + 5, 3, 2, '#fff');
      ctx.font = '10px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.e, bx, by - 1); }
    for (let k = bubbles.length - 1; k >= 0; k--) if (bubbles[k].t <= 0) bubbles.splice(k, 1);
    // flèche de chemin
    if (P.path.length) { const g = P.path[P.path.length - 1]; f(ctx, g.x * T + 6, g.y * T + 6, 4, 4, '#ff3d7f'); }
    // nuit
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (night) { ctx.fillStyle = 'rgba(40,50,120,0.12)'; ctx.fillRect(0, 0, cv.width, cv.height); }
    // neige
    const fday = flowerDay();
    ctx.fillStyle = fday ? '#ffb3cf' : '#fff';
    // étoiles filantes
    if (!uiBusy() && Math.random() < (night ? 1 / 500 : 1 / 1500)) {
      stars.push({ x: Math.random() * cv.width * 0.8 + cv.width * 0.2, y: Math.random() * cv.height * 0.3, l: 0 });
      ach('voeu'); if (!save.etoile || Math.random() < 0.25) { save.etoile = (save.etoile || 0) + 1; persist(); setTimeout(() => toast(['🌠 Une étoile filante ! Fais un vœu…', '🌠 Encore une ! Je sais déjà quel vœu je ferais.', '🌠 Comme à la mi-août… fais un vœu ✨'][Math.min(2, save.etoile - 1)], 4000), 300); }
    }
    for (const st of stars) { st.l++; const hx = st.x - st.l * 9, hy = st.y + st.l * 4.5;
      const g = ctx.createLinearGradient(hx, hy, hx + 90, hy - 45); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g; ctx.lineWidth = Math.max(2, scale * 0.8); ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + 90, hy - 45); ctx.stroke();
      ctx.fillStyle = '#fffbe0'; ctx.fillRect(hx - scale, hy - scale, scale * 2, scale * 2); }
    stars = stars.filter(st => st.l < 50);
    ctx.fillStyle = fday ? '#ffb3cf' : '#fff';
    if (OCEAN && !fday) { ctx.fillStyle = 'rgba(40,150,210,0.07)'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = Math.max(1, scale / 2);
      for (const s of snow) { s.y -= 0.0007 * s.s * 3; if (s.y < 0) { s.y = 1; s.x = Math.random(); } const bx = ((s.x * cv.width + Math.sin(t / 600 + s.d) * 8) % cv.width + cv.width) % cv.width, by = s.y * cv.height, r = (1 + s.s * 2) * scale / 2;
        ctx.beginPath(); ctx.arc(bx, by, r, 0, 6.283); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillRect(bx - r / 2, by - r / 2, Math.max(1, scale / 2), Math.max(1, scale / 2)); } }
    else for (const s of snow) { s.y += 0.0009 * s.s * 3; s.x += Math.sin(t / 1000 + s.d) * 0.0003; if (s.y > 1) { s.y = 0; s.x = Math.random(); }
      const sz = Math.ceil(s.s * scale), sxp = ((s.x * cv.width) % cv.width + cv.width) % cv.width, syp = s.y * cv.height, gx = (cam.x + sxp / scale) / T | 0, gy = (cam.y + syp / scale) / T | 0; if (!fday && inMap(gx, gy) && (ground[I(gx, gy)] === 4 || ground[I(gx, gy)] === 3)) continue; ctx.fillRect(sxp, syp, sz, sz); }
    if (rainT > 0) { rainT--; ctx.font = (8 * scale) + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; ctx.textAlign = 'center';
      for (let k = 0; k < 34; k++) { const rx = ((k * 7919) % 997) / 997 * cv.width + Math.sin(t / 700 + k) * 20, ry = (((k * 104729) % 991) / 991 * (cv.height + 60) + t / 5 * (0.7 + (k % 5) * 0.15)) % (cv.height + 60) - 30;
        if (rainEmoji === 'LITCHI') { disc(ctx, rx, ry, 3 * scale, '#b8283e'); disc(ctx, rx - scale, ry - scale, 1.4 * scale, '#e8687e'); f(ctx, rx - scale / 2, ry - 4 * scale, scale, 2 * scale, '#3f8f4a'); }
        else ctx.fillText(rainEmoji, rx, ry); } }
    if (hearts2236 > 0) for (let k = 0; k < 24; k++) { const hx = (k * 97 + t / 20) % cv.width, hy = ((k * 61 + t / 8) % (cv.height + 40)) - 20; pattern(ctx, HEART, hx, hy, { x: '#ff6f9f' }, scale); }
  }
  function drawPlayer() {
    if (!perso) return;
    const bob = P.moving ? (P.frame % 2) : 0;
    f(ctx, P.px + 3, P.py + 14, 10, 2, 'rgba(0,0,0,.15)');
    drawChar(ctx, PALS[perso], P.dir, P.moving ? (Math.floor((P.px + P.py) / 8) % 2) : 0, P.px + 2, P.py - 1 - bob, 1, perso);
  }
  function drawNpc(n) {
    f(ctx, n.px + 3, n.py + 14, 10, 2, 'rgba(0,0,0,.15)');
    if (n.kind === 'human') { drawChar(ctx, n.palObj || PALS[n.pal], n.dir, n.moving ? (Math.floor((n.px + n.py) / 8) % 2) : 0, n.px + 2, n.py - 1, 1, n.curly ? 'boucles' : n.court ? 'court' : undefined); if (n.toque) { f(ctx, n.px + 4, n.py - 4, 8, 3, '#fff'); f(ctx, n.px + 3, n.py - 7, 10, 4, '#fff'); f(ctx, n.px + 4, n.py - 2, 8, 1, '#ddd'); }
      if (n.lunettes && n.dir !== 'up') { const gx = n.px + 2, gy = n.py - 1, G = '#111';
        if (n.dir === 'down') { [2, 7].forEach(o => { f(ctx, gx + o, gy + 3, 3, 1, G); f(ctx, gx + o, gy + 5, 3, 1, G); f(ctx, gx + o, gy + 4, 1, 1, G); f(ctx, gx + o + 2, gy + 4, 1, 1, G); }); f(ctx, gx + 5, gy + 4, 2, 1, G); }
        else { const L = n.dir === 'left', X = (c) => gx + (L ? 11 - c : c); [7, 8, 9].forEach(c => { f(ctx, X(c), gy + 3, 1, 1, G); f(ctx, X(c), gy + 5, 1, 1, G); }); f(ctx, X(7), gy + 4, 1, 1, G); f(ctx, X(9), gy + 4, 1, 1, G); [4, 5, 6].forEach(c => f(ctx, X(c), gy + 4, 1, 1, G)); } }
      if (n.capuche) { const dn = n.dir === 'up'; f(ctx, n.px + 3, n.py - 1, 3, 3, '#8a8f9a'); f(ctx, n.px + 10, n.py - 1, 3, 3, '#8a8f9a'); f(ctx, n.px + 4, n.py, 1, 1, '#f3e6c8'); f(ctx, n.px + 11, n.py, 1, 1, '#f3e6c8'); if (!dn) { f(ctx, n.px + 6, n.py + 9, 1, 3, '#f3e6c8'); f(ctx, n.px + 9, n.py + 9, 1, 3, '#f3e6c8'); } }
      if (n.sac) { const sx = n.flip || n.dir === 'right' ? n.px + 1 : n.px + 12; f(ctx, sx, n.py + 8, 4, 4, '#c9a24a'); f(ctx, sx + 1, n.py + 7, 2, 1, '#8a6a2a'); f(ctx, sx + 1, n.py + 9, 2, 1, '#fff2b0'); }
      if (n.bequilles) { [n.px + 1, n.px + 14].forEach(bx => { f(ctx, bx, n.py + 6, 1, 10, '#9aa0a8'); f(ctx, bx - 1, n.py + 6, 3, 1, '#6a7078'); f(ctx, bx - 1, n.py + 15, 2, 1, '#333'); }); }
      if (n.ballon) { const bx = n.px + (n.dir === 'left' ? -2 : 12), by = n.py + 11 - Math.abs(Math.sin(performance.now() / 180)) * 4; disc(ctx, bx, by, 2, '#fff'); f(ctx, bx - 1, by - 1, 1, 1, '#222'); }
      return; }
    const pal = n.kind === 'cat' ? Object.assign({}, APAL, CATPALS[n.name.length % 2]) : n.kind === 'shark' ? SHPAL : n.kind === 'renard' ? FOXPAL : APAL;
    const hop = n.moving ? Math.abs(Math.sin((n.px + n.py) / 3)) * 2 : 0;
    const rows = ANIM[n.kind];
    pattern(ctx, rows, n.px + 2, n.py + 16 - rows.length - 1 - hop, pal, 1, n.flip);
    if (n.mayor) { f(ctx, n.px + 3, n.py + 3, 6, 1, '#222'); f(ctx, n.px + 4, n.py, 4, 3, '#222'); } // chapeau de maire
  }
  function frame(t) { const dt = Math.min(50, t - last); last = t; update(dt); draw(); requestAnimationFrame(frame); }

  /* ================= ÉCRAN TITRE ================= */
  function setupTitle() {
    $('#title-sub').textContent = `Les 26 jours de ${C.prenom} 🎆`;
    const tn = todayN();
    $('#title-status').textContent = tn < 1 ? `Ouverture de la 1ère maison dans ${fmtDur(msUntil(1))}` : tn <= NCASES ? `Aujourd'hui : maison ${tn} ✨` : 'Toutes les maisons sont ouvertes 🎆';
    const box = $('#perso-choice'); box.innerHTML = '';
    C.persos.forEach((pp, k) => {
      const b = document.createElement('button'); b.className = 'perso';
      const c = document.createElement('canvas'); c.width = 24; c.height = 32;
      const cc = c.getContext('2d'); let fr = 0;
      const anim = () => { cc.clearRect(0, 0, 24, 32); drawChar(cc, PALS[pp.id], 'down', fr, 6, 8, 1, pp.id); };
      anim(); setInterval(() => { fr = (fr + 1) % 2; anim(); }, 400);
      b.appendChild(c); b.insertAdjacentHTML('beforeend', `<b>${esc(pp.nom)}</b><span>${esc(pp.desc)}</span>`);
      b.onclick = () => choose(pp.id);
      box.appendChild(b);
    });
  }
  function choose(id) {
    perso = id; initAudio(); sfx('success'); setTheme(id);
    if (save.pos && walkable(save.pos.x, save.pos.y)) { P.x = save.pos.x; P.y = save.pos.y; P.px = P.x * T; P.py = P.y * T; }
    const gg = npcs.find(n => n.georgie); if (gg) gg.fo = 1; if (!save.georgieHome && gg) { ach('georgie'); gg.follow = true; gg.x = P.x; gg.y = P.y; gg.px = P.px; gg.py = P.py; }
    if (save.sharkai) spawnSharkai();
    $('#title').classList.add('hidden'); $('#hud').classList.remove('hidden');
    if (!save.intro) { save.intro = true; persist(); say(C.introRat.map(l => 'Ratounet : ' + l)); }
    else { const tn = todayN(); if (tn >= 1 && tn <= NCASES && !save.opened[tn]) toast(`✨ La maison ${tn} t'attend !`); }
    if (flowerDay()) setTimeout(() => toast('🌸 Ratville a fleuri pour vos 1 an 🌸', 6000), 1500);
  }

  /* ================= PANNEAU DEV ================= */
  function devAuth(cb) {
    let ok0 = false; try { ok0 = sessionStorage.getItem(DEVAUTH_KEY) === '1'; } catch (e) {}
    if (ok0 && COF && !COF.devActif()) ok0 = false;
    if (ok0) { if (COF) COF.toutLire().then(cb); else cb(); return; }
    openModal(`<h2>🛠️ Mode développeur</h2><input class="riddle-in" id="dv-in" type="password" placeholder="code"><div class="riddle-msg" id="dv-msg"></div><div class="row"><button class="pbtn green" id="dv-ok">Entrer</button><button class="pbtn" id="dv-no">Mode normal</button></div>`);
    const inp = $('#dv-in'); setTimeout(() => inp.focus(), 50);
    const reussi = () => { try { sessionStorage.setItem(DEVAUTH_KEY, '1'); } catch (e) {} closeModal(); cb(); };
    const ok = () => {
      if (C.dev.coffre && COF) { $('#dv-msg').textContent = '🔑 vérification…'; COF.dev(inp.value).then((v) => v ? reussi() : ($('#dv-msg').textContent = 'Mauvais code')); }
      else if (inp.value === C.dev.code) reussi(); else $('#dv-msg').textContent = 'Mauvais code';
    };
    $('#dv-ok').onclick = ok; inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') ok(); };
    $('#dv-no').onclick = closeModal;
  }
  function enableDev() {
    DEV.on = true;
    if (loadOverrides()) setTimeout(() => toast('✏️ Tes modifs de contenu (éditeur dev) sont chargées'), 800);
    $('#b-dev').classList.remove('hidden');
    document.body.insertAdjacentHTML('beforeend', '<div class="devbadge">MODE DEV</div>');
    $('#b-dev').onclick = () => devReplier(DEV.panel);
    buildDev(); $('#devpanel').classList.remove('hidden'); $('#devpanel').classList.toggle('replie', !DEV.panel);
    setupTitle();
  }
  const OVR_KEY = 'ratville-dev-contenu';
  function loadOverrides() { try { const o = JSON.parse(localStorage.getItem(OVR_KEY) || 'null'); if (o && Array.isArray(o.cases)) { Object.assign(C, o); return true; } } catch (e) {} return false; }
  function saveOverrides() { try { localStorage.setItem(OVR_KEY, JSON.stringify(C)); } catch (e) { toast('⚠️ Impossible de sauvegarder (stockage plein ?)'); } }
  function openAt(n, i) { if (viaCoffre(n, () => openAt(n, i))) return; if (bookOpen()) closeBook(); closeModal(); if (!perso) choose('glace'); openBook(n); book.i = Math.min(i || 0, caseOf(n).pages.length - 1); renderPage(); }
  function resetHouse(n) {
    delete save.opened[n]; delete save.solved[n]; if (save.lumiere) for (const k of Object.keys(save.lumiere)) if (k.startsWith(n + '-')) delete save.lumiere[k];
    for (const k of Object.keys(save.jeux)) if (k.startsWith(n + '-')) delete save.jeux[k];
    for (const k of Object.keys(save.bons)) if (k.startsWith(n + '-')) delete save.bons[k];
    save.sac = save.sac.filter(x => x.n !== n); persist();
  }
  const PG_ICON = { telephone: '📞', lettre: '✉️', photos: '📷', musique: '🎵', bon: '🎟️', quiz: '❓', jeu: '🎮', gateau: '🎂', video: '🎬', generique: '🎞️', carte: '🃏' };
  let devTab = 'temps';
  function devReplier(replier) { DEV.panel = !replier; devPersist(); const p = $('#devpanel'); p.classList.remove('hidden'); p.classList.toggle('replie', replier); const b = $('#dv-pli'); if (b) b.textContent = replier ? '🛠️ Ouvrir' : '▴ Replier'; }
  function buildDev() {
    const p = $('#devpanel');
    const tabs = [['temps', '🕒 Temps'], ['maisons', '🏠 Maisons'], ['jeux', '🎮 Jeux'], ['edit', '✏️ Textes'], ['outils', '🧰 Outils']];
    p.innerHTML = `<div class="dv-head" id="dv-head"><b>🛠️ Dev</b><span class="dv-h-date">${esc(paris().dateStr)} ${esc(paris().hm)}</span><button class="dv-pli" id="dv-pli" title="Replier / déplier">${DEV.panel ? '▴ Replier' : '🛠️ Ouvrir'}</button></div>
      <div class="dv-tabs">${tabs.map(([id, l]) => `<button class="pbtn ${devTab === id ? 'green' : ''}" data-tab="${id}">${l}</button>`).join('')}</div>
      <button class="pbtn ${DEV.melina ? 'pink' : ''}" id="dv-mel" style="width:100%;margin:6px 0">${DEV.melina ? '👀 Vue Mélina ACTIVE (clique pour revenir)' : '👀 Passer en vue Mélina'}</button>
      ${(() => { const nb = Object.keys(CORR).length; return `<div class="dv-corr ${nb ? '' : 'ok'}"><div class="dv-corr-l"><button class="pbtn ${nb ? 'green' : ''}" id="dv-corr-pub" ${nb ? '' : 'data-vide="1"'}>🚀 Mettre en ligne${nb ? ` (${nb})` : ''}</button>${nb ? `<button class="pbtn" id="dv-corr-voir">👀 Voir</button><button class="pbtn" id="dv-corr-copy">📋 Copier</button><button class="pbtn" id="dv-corr-del">🗑️</button>` : ''}</div>
        <div class="dv-corr-t">${nb ? `<b>${nb} correction${nb > 1 ? 's' : ''}</b> visible${nb > 1 ? 's' : ''} seulement ici. Clique sur 🚀 pour que Mélina les ait aussi.` : `Rien à envoyer. Pour corriger : ouvre une maison → « ✏️ Modifier » en haut du livre, ou au musée → ✏️ sur un cartel. Puis reviens cliquer sur 🚀.`}</div><div id="dv-corr-liste"></div></div>`; })()}
      <div id="dv-body"></div>`;
    p.querySelectorAll('[data-tab]').forEach(bt => bt.onclick = () => { devTab = bt.dataset.tab; buildDev(); });
    $('#dv-head').onclick = () => devReplier(DEV.panel);
    $('#dv-corr-pub').onclick = (e) => e.currentTarget.dataset.vide ? toast('🚀 Rien à envoyer pour l\'instant : corrige d\'abord un texte (« ✏️ Modifier » dans une maison, ou ✏️ sur un cartel du musée).', 6000) : publierCorr();
    if ($('#dv-corr-copy')) {
      $('#dv-corr-copy').onclick = () => { const t = corrTexte(); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('📋 Copié ! Colle-le-moi dans la conversation et je le mets en ligne.', 5000), () => { $('#dv-corr-liste').innerHTML = `<textarea readonly style="width:100%;height:160px">${esc(t)}</textarea>`; $('#dv-corr-liste textarea').select(); toast('Sélectionne le texte et copie-le (Cmd+C)'); }); };
      $('#dv-corr-voir').onclick = () => { const L = $('#dv-corr-liste'); L.innerHTML = L.innerHTML ? '' : Object.values(CORR).map(x => `<div class="dv-c1"><b>${x.n === 'musee' ? '🏛️' : x.n}${x.i >= 0 ? ' · p' + (x.i + 1) : ''}</b> ${esc(nomChamp(x.champ))} : <span>${esc(x.apres.slice(0, 90))}${x.apres.length > 90 ? '…' : ''}</span> <button class="pbtn" data-go="${x.n}" data-i="${Math.max(0, x.i)}">↗</button></div>`).join(''); L.querySelectorAll('[data-go]').forEach(b => b.onclick = () => b.dataset.go === 'musee' ? openMusee() : openAt(+b.dataset.go, +b.dataset.i)); };
      $('#dv-corr-del').onclick = (e) => { if (e.target.dataset.sure) { CORR = {}; corrSave(); location.reload(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Sûr ? Re-clique'; } };
    }
    $('#dv-mel').onclick = () => {
      if (!DEV.melina) { DEV.saved = { unlockAll: DEV.unlockAll, skipRiddles: DEV.skipRiddles, showAnswers: DEV.showAnswers, fast: DEV.fast }; Object.assign(DEV, { unlockAll: false, skipRiddles: false, showAnswers: false, fast: false, melina: true }); toast('👀 Vue Mélina : exactement ce qu\'elle verra (à la date simulée)'); }
      else { Object.assign(DEV, DEV.saved || {}, { melina: false }); toast('🛠️ Retour aux réglages dev'); }
      devPersist(); buildDev();
    };
    const body = $('#dv-body'), sv = () => devPersist();
    if (devTab === 'temps') {
      body.innerHTML = `<div>Heure simulée (Paris) : <b id="dv-clock"></b></div>
        <input type="datetime-local" id="dv-date" value="${DEV.sim || ''}">
        <div><button class="pbtn" id="dv-set">Appliquer</button><button class="pbtn" id="dv-real">Heure réelle</button></div>
        <div style="margin-top:6px">Raccourcis :</div>
        <div><button class="pbtn" data-sim="2027-01-31T23:59">Veille J1</button><button class="pbtn" data-sim="${dateOf(11)}T22:35">J11 · 22h35</button><button class="pbtn" data-sim="${dateOf(17)}T00:00">J17</button><button class="pbtn" data-sim="${dateOf(26)}T21:00">J26 🌸</button></div>
        <select id="dv-day" style="margin-top:6px">${Array.from({ length: 26 }, (_, k) => `<option value="${k + 1}">Jour ${k + 1} · ${esc(dateLabel(k + 1))}</option>`).join('')}</select>
        <button class="pbtn" id="dv-dayset">Aller à ce jour (10h)</button>
        <label><input type="checkbox" id="dv-ul" ${DEV.unlockAll ? 'checked' : ''}> Tout déverrouiller</label>
        <label><input type="checkbox" id="dv-sk" ${DEV.skipRiddles ? 'checked' : ''}> Sauter énigmes & jeux</label>
        <label><input type="checkbox" id="dv-sa" ${DEV.showAnswers ? 'checked' : ''}> Montrer les réponses</label>
        <label><input type="checkbox" id="dv-fa" ${DEV.fast ? 'checked' : ''}> Marche rapide</label>`;
      const setSim = (v) => { $('#dv-date').value = v; DEV.sim = v; DEV.offset = Date.parse(v + ':00Z') - wallUTC(new Date()); sv(); toast('🕒 Heure simulée : ' + v.replace('T', ' ')); setupTitle(); };
      $('#dv-set').onclick = () => { const v = $('#dv-date').value; if (v) setSim(v); };
      $('#dv-real').onclick = () => { DEV.sim = ''; DEV.offset = 0; $('#dv-date').value = ''; sv(); toast('🕒 Heure réelle'); setupTitle(); };
      body.querySelectorAll('[data-sim]').forEach(bt => bt.onclick = () => setSim(bt.dataset.sim));
      $('#dv-dayset').onclick = () => setSim(dateOf(+$('#dv-day').value) + 'T10:00');
      $('#dv-ul').onchange = (e) => { DEV.unlockAll = e.target.checked; sv(); };
      $('#dv-sk').onchange = (e) => { DEV.skipRiddles = e.target.checked; sv(); };
      $('#dv-sa').onchange = (e) => { DEV.showAnswers = e.target.checked; sv(); };
      $('#dv-fa').onchange = (e) => { DEV.fast = e.target.checked; sv(); };
      updDevClock();
    }
    if (devTab === 'maisons') {
      const rows = houses.map(h => { const n = h.n, cs = caseOf(n), g = cs.pages.map((pg, i) => pg.type === 'jeu' ? n + '-' + i : null).filter(Boolean);
        return `<div class="dv-row"><b>${n}</b> <span class="dv-t">${esc(cs.titre)}</span>
          <div class="dv-st">${isUnlocked(n) ? '🔓' : '🔒'} ${save.opened[n] ? '📖' : '·'} ${cs.enigme ? (save.solved[n] ? '🔑' : '🔐') : ''} ${g.length ? '🎮' + g.filter(k => save.jeux[k]).length + '/' + g.length : ''} ${cs.sac ? '« ' + esc(cs.sac) + ' »' : ''}</div>
          <div class="dv-pages">${cs.pages.map((pg, i) => `<button class="pbtn" data-open="${n}" data-i="${i}" title="${esc(pg.type)}">${PG_ICON[pg.type] || '?'}</button>`).join('')}
          ${cs.enigme ? `<button class="pbtn" data-riddle="${n}" title="tester l'énigme">🔐</button>` : ''}<button class="pbtn" data-tp="${n}" title="téléporter devant">🗺️</button><button class="pbtn" data-rst="${n}" title="remettre cette maison à zéro">♻️</button></div></div>`; }).join('');
      body.innerHTML = `<div style="color:#666">🔓 ouverte par la date · 📖 visitée · 🔑 énigme trouvée · clique une icône pour ouvrir cette page</div>${rows}`;
      body.querySelectorAll('[data-open]').forEach(bt => bt.onclick = () => openAt(+bt.dataset.open, +bt.dataset.i));
      body.querySelectorAll('[data-riddle]').forEach(bt => bt.onclick = () => { if (bookOpen()) closeBook(); askRiddle(+bt.dataset.riddle); });
      body.querySelectorAll('[data-tp]').forEach(bt => bt.onclick = () => { const h = houseOf(+bt.dataset.tp); if (bookOpen()) closeBook(); P.x = h.front.x; P.y = h.front.y; P.px = P.x * T; P.py = P.y * T; P.dir = 'up'; P.moving = false; P.path = []; npcs.filter(n => n.follow).forEach(n => { n.x = P.x; n.y = P.y; n.px = P.px; n.py = P.py; n.moving = false; }); });
      body.querySelectorAll('[data-rst]').forEach(bt => bt.onclick = () => { resetHouse(+bt.dataset.rst); toast('♻️ Maison ' + bt.dataset.rst + ' remise à zéro'); buildDev(); });
    }
    if (devTab === 'jeux') {
      const list = C.cases.flatMap(c => c.pages.map((pg, i) => ({ c, pg, i })).filter(x => x.pg.type === 'jeu'));
      body.innerHTML = `<div style="color:#666">Tous les mini-jeux. ▶ = jouer, ✅ = marquer gagné, ♻️ = rejouer depuis zéro.</div>` + list.map(({ c, pg, i }) => { const k = c.n + '-' + i;
        return `<div class="dv-row"><b>${c.n}</b> ${esc(pg.titre || pg.jeu)} <span style="color:#888">(${esc(pg.jeu)}${pg.objectif ? ' · obj ' + pg.objectif : ''})</span> ${save.jeux[k] ? '✅' : '❌'}
        <div class="dv-pages"><button class="pbtn" data-play="${c.n}" data-i="${i}">▶ Jouer</button><button class="pbtn" data-win="${k}">✅</button><button class="pbtn" data-unwin="${k}">♻️</button></div></div>`; }).join('') +
        `<div style="margin-top:8px">Quiz :</div>` + C.cases.flatMap(c => c.pages.map((pg, i) => ({ c, pg, i })).filter(x => x.pg.type === 'quiz' || x.pg.type === 'gateau')).map(({ c, pg, i }) => `<div class="dv-row"><b>${c.n}</b> ${esc(pg.titre || pg.type)} <button class="pbtn" data-play="${c.n}" data-i="${i}">▶</button></div>`).join('');
      body.querySelectorAll('[data-play]').forEach(bt => bt.onclick = () => openAt(+bt.dataset.play, +bt.dataset.i));
      body.querySelectorAll('[data-win]').forEach(bt => bt.onclick = () => { save.jeux[bt.dataset.win] = Date.now(); persist(); buildDev(); });
      body.querySelectorAll('[data-unwin]').forEach(bt => bt.onclick = () => { delete save.jeux[bt.dataset.unwin]; persist(); buildDev(); });
    }
    if (devTab === 'edit') {
      body.innerHTML = `<div style="color:#666;font-family:system-ui;font-size:12px;line-height:1.4">Le plus simple : ouvre la maison et clique « ✏️ Modifier » en haut du livre. Ici, c'est la version avancée (format JSON) : change les textes entre guillemets, clique Appliquer, puis 🚀 Mettre en ligne en haut du panneau.</div>
        <select id="dv-en">${C.cases.map(c => `<option value="${c.n}">${c.n} · ${esc(c.titre)}</option>`).join('')}</select>
        <div><button class="pbtn" id="dv-tpl-l">+ lettre</button><button class="pbtn" id="dv-tpl-p">+ photo</button><button class="pbtn" id="dv-tpl-b">+ bon</button><button class="pbtn" id="dv-tpl-j">+ jeu</button></div>
        <textarea id="dv-json" spellcheck="false"></textarea>
        <div id="dv-err" class="miss"></div>
        <div><button class="pbtn green" id="dv-apply">Appliquer</button><button class="pbtn" id="dv-view">Voir la maison</button></div>
        <div style="margin-top:8px"><button class="pbtn" id="dv-export">📤 Exporter contenu.js</button><button class="pbtn" id="dv-undo">↩️ Annuler toutes mes modifs</button></div>
        <textarea id="dv-out" class="hidden" readonly></textarea><button class="pbtn hidden" id="dv-copy">Copier</button>`;
      const load = () => { $('#dv-json').value = JSON.stringify(caseOf(+$('#dv-en').value), null, 2); $('#dv-err').textContent = ''; };
      $('#dv-en').onchange = load; load();
      $('#dv-json').onkeydown = (e) => e.stopPropagation();
      const addPage = (pg) => { try { const o = JSON.parse($('#dv-json').value); o.pages.push(pg); $('#dv-json').value = JSON.stringify(o, null, 2); } catch (e) { $('#dv-err').textContent = 'JSON invalide : ' + e.message; } };
      $('#dv-tpl-l').onclick = () => addPage({ type: 'lettre', titre: 'Titre', texte: 'Ton texte ici', signature: C.auteur });
      $('#dv-tpl-p').onclick = () => addPage({ type: 'photos', style: 'polaroid', titre: '', images: [{ src: 'photos/xx-1.jpg', legende: 'légende', description: 'quelle photo mettre' }] });
      $('#dv-tpl-b').onclick = () => addPage({ type: 'bon', texte: 'BON POUR …', detail: 'détail' });
      $('#dv-tpl-j').onclick = () => addPage({ type: 'jeu', jeu: 'flappy', titre: 'Flappy Rat', consigne: 'Atteins 11', objectif: 11 });
      $('#dv-apply').onclick = () => {
        try { const o = JSON.parse($('#dv-json').value); if (!o.n || !Array.isArray(o.pages)) throw new Error('il faut "n" et "pages"');
          const cs = caseOf(o.n), memeForme = cs.pages.length === o.pages.length && cs.pages.every((pg, i) => pg.type === o.pages[i].type);
          if (memeForme) { // seulement des textes changés → corrections normales (🚀 Mettre en ligne)
            let nb = 0; const diff = (a, b, ch, i) => { if (typeof b === 'string' && typeof a === 'string') { if (a !== b) { const k = o.n + '|' + i + '|' + ch; CORR[k] = { n: o.n, i, champ: ch, avant: CORR[k] ? CORR[k].avant : a, apres: b, t: Date.now() }; if (CORR[k].avant === b) delete CORR[k]; nb++; } return; }
              if (a && b && typeof a === 'object' && typeof b === 'object') Object.keys(b).forEach(k => diff(a[k], b[k], ch ? ch + '.' + k : k, i)); };
            ['titre', 'intro', 'enigme'].forEach(k => diff(cs[k], o[k], k, -1)); o.pages.forEach((pg, i) => diff(cs.pages[i], pg, '', i));
            Object.values(CORR).filter(x => x.n === o.n).forEach(x => { const c = x.i < 0 ? cs : cs.pages[x.i]; if (c) cheminSet(c, x.champ, x.apres); });
            corrSave(); $('#dv-err').textContent = ''; toast(nb ? `✅ ${nb} texte${nb > 1 ? 's' : ''} modifié${nb > 1 ? 's' : ''}. Clique sur 🚀 Mettre en ligne en haut du panneau.` : 'Rien n\'a changé', 5000); buildDev(); return; }
          const idx = C.cases.findIndex(c => c.n === o.n); if (idx < 0) C.cases.push(o); else C.cases[idx] = o; saveOverrides(); $('#dv-err').textContent = '⚠️ Tu as ajouté, retiré ou changé des pages : ça ne part pas avec 🚀. Envoie-moi la maison (bouton 📤 Exporter puis colle-la-moi).'; toast('✅ Maison ' + o.n + ' mise à jour sur ce navigateur'); }
        catch (e) { $('#dv-err').textContent = 'Erreur : ' + e.message; }
      };
      $('#dv-view').onclick = () => openAt(+$('#dv-en').value, 0);
      $('#dv-export').onclick = () => { const out = $('#dv-out'); out.value = '/* RATVILLE · contenu du jeu (exporté depuis le mode dev) */\nwindow.CONFIG = ' + JSON.stringify(C, null, 2) + ';\n'; out.classList.remove('hidden'); $('#dv-copy').classList.remove('hidden'); out.select(); };
      $('#dv-copy').onclick = () => { navigator.clipboard.writeText($('#dv-out').value).then(() => toast('📋 Copié !'), () => toast('Sélectionne le texte et fais Ctrl+C')); };
      $('#dv-undo').onclick = (e) => { if (e.target.dataset.sure) { try { localStorage.removeItem(OVR_KEY); } catch (er) {} location.reload(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Sûr ? Clique encore'; } };
    }
    if (devTab === 'outils') {
      body.innerHTML = `<div><button class="pbtn" id="dv-check">Vérifier photos/musiques</button></div><div id="dv-miss" class="miss"></div>
        <div style="margin-top:8px">QR code à lui envoyer (il ouvre la fiche explicative, sans spoiler) :</div>
        <input id="dv-url" style="width:100%;font-size:12px;font-family:system-ui;margin:4px 0" placeholder="adresse finale du jeu">
        <div><button class="pbtn" id="dv-qr">Générer le QR code 💘</button></div><div id="dv-qrout" style="text-align:center"></div>
        <div style="margin-top:8px">Progression : 📖 ${Object.keys(save.opened).length}/26 · 🎮 ${Object.keys(save.jeux).length} · 🏆 ${Object.keys(save.ach || {}).length}/${ACH.length}</div>
        <div><button class="pbtn" id="dv-allach">Débloquer tous les succès</button><button class="pbtn" id="dv-allsac">Remplir le sac</button></div>
        <div style="margin-top:8px">Scènes & surprises :</div>
        <div><button class="pbtn" id="dv-concert">🎤 Concert</button><button class="pbtn" id="dv-club">🪩 Boîte</button><button class="pbtn" id="dv-fin">💋 La fin</button><button class="pbtn" id="dv-elena">💗 Elena</button><button class="pbtn" id="dv-feux">🎆 Voir les feux cachés</button><button class="pbtn" id="dv-quiz">🎓 Quiz SY02</button><button class="pbtn" id="dv-blind">🎧 Blind test</button><button class="pbtn" id="dv-theme">🌊/❄️ Thème</button><button class="pbtn" id="dv-cine">🎬 Ciné</button><button class="pbtn" id="dv-cheval">🏇 Cheval</button><button class="pbtn" id="dv-carab">🎯 Carabine</button><button class="pbtn" id="dv-shark">🦈 Sharkai</button><button class="pbtn" id="dv-cartes">🃏 Voir les cartes</button><button class="pbtn" id="dv-danse">💃 Danse</button><button class="pbtn" id="dv-quetes">📜 Quêtes</button><button class="pbtn" id="dv-musee">🏛️ Musée</button><button class="pbtn" id="dv-rounard">🦊 Qui suis-je ?</button></div>
        <div style="margin-top:8px"><button class="pbtn" id="dv-reset">⚠️ Remettre à zéro toute la progression</button></div>`;
      $('#dv-check').onclick = checkContent;
      $('#dv-url').value = location.href.split('#')[0].split('?')[0].replace(/index\.html$/, '').replace(/\/?$/, '/') + 'bienvenue.html';
      $('#dv-qr').onclick = makeQR;
      $('#dv-allach').onclick = () => { ACH.forEach(a => save.ach[a[0]] = save.ach[a[0]] || Date.now()); persist(); toast('🏆 Tous les succès'); buildDev(); };
      const needPerso = () => { if (!perso) choose('glace'); };
      $('#dv-concert').onclick = () => { needPerso(); openScene('concert'); };
      $('#dv-club').onclick = () => { needPerso(); openScene('club'); };
      $('#dv-fin').onclick = () => { needPerso(); if (viaCoffre(26, () => runFin(true))) return; if (!caseOf(26).fin) { toast('Pas de fin dans la maison 26'); return; } runFin(true); };
      $('#dv-elena').onclick = () => { needPerso(); elenaT = 0; const el = npcs.find(n => n.sp === 'elena'); if (el) { el.x = Math.max(3, P.x - 5); el.y = P.y; el.px = el.x * T; el.py = el.y * T; el.npath = []; } toast('💗 Elena arrive…'); };
      $('#dv-feux').onclick = () => { DEV.voirFeux = !DEV.voirFeux; toast(DEV.voirFeux ? '🎆 Feux cachés visibles : ' + FEUX.map(fe => fe.x + ',' + fe.y).join(' · ') : '🎆 Feux cachés re-cachés', 8000); };
      $('#dv-quiz').onclick = () => { needPerso(); quizVillage(); };
      $('#dv-blind').onclick = () => { needPerso(); blindTest(); };
      $('#dv-cine').onclick = () => { needPerso(); openScene('cinema'); };
      $('#dv-danse').onclick = () => { needPerso(); openScene('danse'); };
      $('#dv-musee').onclick = () => { needPerso(); openMusee(); }; $('#dv-rounard').onclick = () => { needPerso(); const n = npcs.find(x => x.rounard); if (n) { delete save.rounard; n.name = '???'; parlerRounard(n); } };
      $('#dv-quetes').onclick = () => openQuetes();
      $('#dv-cheval').onclick = () => { needPerso(); jeuForain('cheval'); };
      $('#dv-carab').onclick = () => { needPerso(); jeuForain('carabine'); };
      $('#dv-shark').onclick = () => { needPerso(); save.fete.cheval = save.fete.carabine = 1; gagnerSharkai(); };
      $('#dv-cartes').onclick = () => { needPerso(); const c = (C.cartes || [])[0]; let k = 0; const nxt = () => { const cc = C.cartes[k++]; if (!cc) return; montrerCarte(cc); const w = setInterval(() => { if (!modalOpen()) { clearInterval(w); nxt(); } }, 300); }; nxt(); };
      $('#dv-theme').onclick = () => { needPerso(); perso = perso === 'sirene' ? 'glace' : 'sirene'; setTheme(perso); };
      $('#dv-allsac').onclick = () => { C.cases.filter(c => c.sac).forEach(c => { if (!save.sac.some(x => x.n === c.n)) save.sac.push({ n: c.n, l: c.sac }); }); persist(); toast('🎒 Sac rempli'); };
      $('#dv-reset').onclick = (e) => { if (e.target.dataset.sure) { try { localStorage.removeItem(SAVE_KEY); } catch (er) {} save = blank(); persist(); toast('Progression remise à zéro'); buildDev(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Sûr ? Clique encore'; } };
    }
  }
  function loadScript(src) { return new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = src; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); }); }
  async function makeQR() {
    const out = $('#dv-qrout'), url = $('#dv-url').value.trim(); if (!url) return;
    try { if (!window.qrcode) await loadScript('qrcode.js'); } catch (e) { out.textContent = 'Impossible de charger le générateur de QR.'; return; }
    const qr = qrcode(0, 'H'); qr.addData(url); qr.make();
    const n = qr.getModuleCount(), cell = 12, pad = 4 * cell, size = n * cell + pad * 2, cv2 = document.createElement('canvas');
    cv2.width = size; cv2.height = size + 70; const c = cv2.getContext('2d');
    c.fillStyle = '#fff4f8'; c.fillRect(0, 0, cv2.width, cv2.height);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) { c.fillStyle = '#c2185b'; c.fillRect(pad + x * cell, pad + y * cell, cell, cell); }
    // cœur au centre (le niveau H tolère ~30% de perte)
    const hs = Math.round(n * cell * 0.14), hx = size / 2 - hs / 2, hy = size / 2 - hs / 2;
    c.fillStyle = '#fff4f8'; c.fillRect(hx - 3, hy - 3, hs + 6, hs + 6);
    pattern(c, HEART, hx + (hs - 7 * Math.floor(hs / 7)) / 2, hy + hs * 0.12, { x: '#e0435a' }, Math.floor(hs / 7));
    c.fillStyle = '#7a2e3a'; c.font = '20px "Press Start 2P", monospace'; c.textAlign = 'center'; c.fillText('RATVILLE', size / 2, size + 30);
    c.font = '12px "Press Start 2P", monospace'; c.fillText('scanne-moi 🐀', size / 2, size + 56);
    out.innerHTML = ''; cv2.style.cssText = 'width:100%;margin-top:8px;border:3px solid #3a3a52;border-radius:6px'; out.appendChild(cv2);
    const a = document.createElement('a'); a.textContent = 'Télécharger le QR (PNG)'; a.download = 'ratville-qr.png'; a.href = cv2.toDataURL('image/png'); a.style.cssText = 'display:block;margin-top:6px;font-size:9px';
    out.appendChild(a); out.insertAdjacentHTML('beforeend', '<div style="font-size:8px;color:#666">Si le bouton ne marche pas ici, fais clic droit sur l\'image > Enregistrer.</div>');
  }
  function updDevClock() { const el = $('#dv-clock'); if (el) { const p = paris(); el.textContent = `${p.dateStr} ${p.hm}`; } }
  function checkContent() {
    const out = $('#dv-miss'); out.textContent = 'Vérification…';
    const items = [];
    C.cases.forEach(c => c.pages.forEach(pg => {
      if (pg.type === 'photos') (pg.images || []).forEach(im => items.push({ n: c.n, src: im.src, kind: 'img' }));
      if (pg.type === 'musique' && pg.src) items.push({ n: c.n, src: pg.src, kind: 'audio' });
      if (pg.type === 'video' && pg.src) items.push({ n: c.n, src: pg.src, kind: 'video' });
      if (pg.type === 'jeu' && pg.dessous && pg.dessous.image) items.push({ n: c.n, src: pg.dessous.image, kind: 'img' });
    }));
    const todo = C.cases.flatMap(c => c.pages.filter(pg => /✏️|À choisir|à compléter/.test(JSON.stringify(pg))).map(() => c.n));
    Promise.all(items.map(it => new Promise(res => {
      const el = it.kind === 'img' ? new Image() : document.createElement(it.kind);
      const done = (ok) => res(Object.assign(it, { ok }));
      if (it.kind === 'img') { el.onload = () => done(true); el.onerror = () => done(false); }
      else { el.preload = 'metadata'; el.onloadedmetadata = () => done(true); el.onerror = () => done(false); }
      setTimeout(() => done(false), 6000); el.src = it.src;
    }))).then(r => {
      const miss = r.filter(x => !x.ok);
      out.innerHTML = `<b>${r.length - miss.length}/${r.length} fichiers trouvés</b><br>` + miss.map(x => `• maison ${x.n} : ${esc(x.src)}`).join('<br>') +
        `<br><br><b>✏️ textes/musiques à choisir :</b> maisons ${[...new Set(todo)].join(', ') || 'aucune 🎉'}`;
    });
  }

  /* ================= THÈME (neige / océan) ================= */
  function setTheme(id) { const oc = id === 'sirene'; save.lastPerso = id; if (oc !== OCEAN) { OCEAN = oc; bakeMap(); } document.body.classList.toggle('ocean', OCEAN); }

  /* ================= 🎆 CACHÉS (quête des détails) ================= */
  const FEUX = (() => {
    const out = [], nb = (C.feuxCaches && C.feuxCaches.nombre) || 11; let sd = 1136; const r = () => (sd = (sd * 48271) % 2147483647) / 2147483647;
    let guard = 0;
    while (out.length < nb && guard++ < 20000) {
      const x = 2 + Math.floor(r() * (MW - 4)), y = 2 + Math.floor(r() * (MH - 5));
      if (solid[I(x, y)] || ground[I(x, y)] === 2 || ground[I(x, y)] === 1 || owner[I(x, y)] || things[I(x, y)]) continue;
      if (out.some(o => Math.abs(o.x - x) + Math.abs(o.y - y) < 12)) continue;
      if (Math.abs(x - START.x) + Math.abs(y - START.y) < 6) continue;
      out.push({ x, y });
    }
    return out;
  })();
  const BILLET = (() => { for (const [x, y] of [[93, 53], [47, 54], [94, 27], [2, 30], [60, 54]]) if (inMap(x, y) && !solid[I(x, y)] && !owner[I(x, y)] && !things[I(x, y)] && ground[I(x, y)] !== 2 && !FEUX.some(fe => fe.x === x && fe.y === y)) return { x, y }; return null; })();
  function bouteille() {
    const B = C.bouteille; if (!B) return; for (const x of Object.values(CORR)) if (x.n === 'bouteille') cheminSet(B, x.champ, x.apres);
    const premiere = !save.bouteille; if (premiere) { save.bouteille = Date.now(); ach('bouteille'); persist(); sfx('success'); }
    const ed = DEV.on && !DEV.melina, sig = String(B.signature || '').replace(/\{auteur\}/g, C.auteur);
    openModal(`<div class="bt-mer"><div class="bt-bouteille">🍾</div><div class="bt-papier"><div class="lettre">${fmtText(B.message || '')}${sig ? `<div class="sig">${esc(sig)}</div>` : ''}</div></div>
      <div class="row" style="margin-top:14px">${ed ? '<button class="pbtn" id="bt-ed">✏️ Modifier le message</button>' : ''}<button class="pbtn pink" id="bt-x">Remettre à l'eau</button></div></div>`);
    $('#bt-x').onclick = () => { closeModal(); if (premiere) toast('🔎 Quête réussie : bouteille à la mer 🍾', 4000); };
    if (ed) $('#bt-ed').onclick = () => { $('.bt-papier').innerHTML = `<label class="ed-l"><span>Message</span><textarea id="bt-m" rows="7">${esc(B.message || '')}</textarea></label><label class="ed-l"><span>Signature ({auteur} = ton prénom)</span><input id="bt-s" value="${esc(B.signature || '')}"></label><button class="pbtn green" id="bt-ok">💾 Enregistrer</button>`;
      $('.bt-papier').querySelectorAll('input,textarea').forEach(x => ['keydown', 'keyup'].forEach(ev => x.addEventListener(ev, e => e.stopPropagation())));
      $('#bt-ok').onclick = () => { [['message', '#bt-m'], ['signature', '#bt-s']].forEach(([c, id]) => { const avant = B[c] || '', apres = $(id).value; if (apres === avant) return; const k = 'bouteille|-1|' + c;
        CORR[k] = { n: 'bouteille', i: -1, champ: c, avant: CORR[k] ? CORR[k].avant : avant, apres, t: Date.now() }; if (CORR[k].avant === apres) delete CORR[k]; B[c] = apres; });
        corrSave(); toast('✅ Message modifié (ce navigateur). Pour Mélina : 🛠️ → « 🚀 Mettre en ligne ».', 4500); if ($('#devpanel') && DEV.on) buildDev(); bouteille(); }; };
  }
  function checkBillet() {
    if (!BILLET || save.billet || P.x !== BILLET.x || P.y !== BILLET.y) return;
    save.billet = Date.now(); persist(); sfx('success'); bubbles.push({ who: P, e: '💸', t: 90 });
    say(((C.billet && C.billet.lignes) || ['Un billet ! 💸']).map(t => String(t).replace(/\{auteur\}/g, C.auteur)), () => toast('🔎 Quête réussie : le billet perdu 💸', 4000));
  }
  function checkFeu() {
    checkBillet();
    const k = FEUX.findIndex(fe => fe.x === P.x && fe.y === P.y); if (k < 0 || save.feux.includes(k)) return;
    save.feux.push(k); persist(); sfx('success'); bubbles.push({ who: P, e: '🎆', t: 90 });
    const nb = FEUX.length;
    if (save.feux.length >= nb) { ach('details'); say([`🎆 ${nb}/${nb} !`, String((C.feuxCaches && C.feuxCaches.message) || '').replace(/\{auteur\}/g, C.auteur)]); startGlobalFx('feux', 6000); }
    else toast(`🎆 Un feu d'artifice caché ! (${save.feux.length}/${nb}) Les détails, toujours les détails…`, 3500);
  }

  /* ================= ELENA (elle te suit avec des cœurs) ================= */
  let elenaT = 45000;
  function updElena(dt) {
    const el = npcs.find(n => n.sp === 'elena'); if (!el || !perso || !C.speciaux || !C.speciaux.elena) return;
    const S = C.speciaux.elena, fill = (t) => String(t).replace(/\{auteur\}/g, C.auteur), d = Math.abs(el.x - P.x) + Math.abs(el.y - P.y);
    if (uiBusy()) return;
    if (!el.chase) { elenaT -= dt; if (elenaT <= 0 && d < 16 && !(el.npath && el.npath.length)) { el.chase = true; el.chaseT = 0; el.npath = []; toast(fill(pickNoRepeat('sp-elena-c', S.crie)), 4000); bubbles.push({ who: el, e: '😍', t: 90 }); } return; }
    el.chaseT += dt; if (Math.floor(el.chaseT / 700) !== Math.floor((el.chaseT - dt) / 700)) bubbles.push({ who: el, e: '💗', t: 60 });
    const fini = () => { el.chase = false; elenaT = 100000 + Math.random() * 140000; const p = bfs(el.x, el.y, el.x0, el.y0); el.npath = p || []; if (!p) { el.x = el.x0; el.y = el.y0; el.px = el.x * T; el.py = el.y * T; } };
    if (d <= 1 && !el.moving) {
      const g = npcs.find(n => n.georgie); const gl = fill(pickNoRepeat('sp-elena-g', S.georgie));
      if (g && g.follow) bubbles.push({ who: g, e: '😤', t: 120 });
      const sk = npcs.find(n => n.sharkai); if (sk) bubbles.push({ who: sk, e: '🦈', t: 120 });
      say([fill(pickNoRepeat('sp-elena-c', S.crie)), g && g.follow ? gl : gl.replace('Georgie :', 'Georgie (qui a tout vu depuis la maison) :'), sk && S.sharkai ? fill(pickNoRepeat('sp-elena-s', S.sharkai)) : ''], fini); return;
    }
    if (el.chaseT > 45000) { fini(); return; }
    if (!el.moving) { const p = bfs(el.x, el.y, P.x, P.y); if (p && p.length > 1) { const nx = p[0]; if (!(nx.x === P.x && nx.y === P.y)) { el.dir = nx.x > el.x ? 'right' : nx.x < el.x ? 'left' : nx.y > el.y ? 'down' : 'up'; el.flip = el.dir === 'right'; el.moving = true; el.tx = nx.x; el.ty = nx.y; } } }
  }

  /* ================= FX PLEIN ÉCRAN (hors du livre) ================= */
  const fxHome = fxCv.parentNode; let gfxT = 0;
  function startGlobalFx(kind, ms) {
    document.body.appendChild(fxCv); fxCv.classList.add('fx-global'); startFx(kind);
    clearTimeout(gfxT); gfxT = setTimeout(stopGlobalFx, ms || 8000);
  }
  function stopGlobalFx() { stopFx(); fxCv.classList.remove('fx-global'); fxHome.insertBefore(fxCv, fxHome.firstChild); }

  /* ================= LA FIN (maison 26) ================= */
  let kissT = 0;
  const MPAL = { h: '#f2d27a', b: '#e0b850', s: '#f6d2b5', e: '#2f9a4e', m: '#d77a8a', j: '#2a2a3a', w: '#ffffff', p: '#3a4a6a', k: '#222' };
  function spawnMeissou(x, y) {
    const fin = caseOf(26).fin || {}; let np = npcs.find(n => n.fin);
    if (!np) { np = { kind: 'human', name: fin.perso || C.auteur, fin: true, curly: true, finLignes: fin.lignes, palObj: MPAL, home: [21, 52, 8, 1], wander: true, fast: true }; npcs.push(np); }
    np.x = np.x0 = x; np.y = np.y0 = y; np.px = x * T; np.py = y * T; np.dir = 'left'; np.moving = false; np.wait = 200; np.npath = []; return np;
  }
  function runFin(force) {
    const fin = caseOf(26).fin; if (!fin || finEnCours) return; if (save.fin && !force) return;
    finEnCours = true; if (bookOpen()) closeBook(); closeModal(); if (sceneOpen()) closeScene();
    const fill = (t) => String(t).replace(/\{auteur\}/g, C.auteur);
    P.path = []; P.after = null; P.moving = false; P.x = 23; P.y = 52; P.px = P.x * T; P.py = P.y * T; P.dir = 'right';
    const g = npcs.find(n => n.follow); if (g) { g.x = 22; g.y = 52; g.px = g.x * T; g.py = g.y * T; g.moving = false; }
    const np = spawnMeissou(31, 52); np.wander = false; np.npath = bfs(31, 52, 24, 52) || [];
    finEnCours = false; // laisse les dialogues tourner
    say(fin.arrivee.map(fill), () => {
      finEnCours = true;
      const wait = setInterval(() => {
        if (np.moving || (np.npath && np.npath.length)) return; clearInterval(wait); finEnCours = false;
        np.dir = 'left'; np.flip = false; P.dir = 'right';
        say(fin.dialogue.map(fill), () => {
          finEnCours = true; kissT = 700; sfx('success'); bubbles.push({ who: np, e: '💋', t: 160 }); bubbles.push({ who: P, e: '💗', t: 160 });
          setTimeout(() => { startGlobalFx('grandfeux', 16000); hearts2236 = 700; for (let k = 0; k < 14; k++) setTimeout(() => stars.push({ x: Math.random() * cv.width * 0.8 + cv.width * 0.2, y: Math.random() * cv.height * 0.35, l: 0 }), k * 350); }, 900);
          setTimeout(() => { finEnCours = false; save.fin = true; persist(); ach('fin'); np.wander = true; np.home = [21, 52, 8, 1]; say(fin.apres.map(fill)); }, 7000);
        });
      }, 200);
    });
  }

  /* ================= RÉGLAGES ================= */
  const coverHue = (s) => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
  function pochette(pi) {
    const d = document.createElement('div'); d.className = 'cover';
    const fake = () => { const h = coverHue(pi.titre); d.innerHTML = `<div class="cover-fake" style="background:linear-gradient(135deg,hsl(${h},70%,55%),hsl(${(h + 60) % 360},70%,30%))"><span>${pi.id === 'ratville' ? '🐀' : '🎵'}</span><b>${esc(pi.titre)}</b></div>`; };
    fake();
    if (pi.pochette) resolveSrc(pi.pochette).then((u) => { const im = new Image(); im.onload = () => { d.innerHTML = ''; d.appendChild(im); }; im.src = u; }, () => {});
    return d;
  }
  function openSettings() {
    const r = R();
    carnet('set', 'Réglages', '', `
      <section class="cn-sec"><h3>🔊 Son</h3>
        <div class="set-row"><span>🎵 Musique</span><input type="range" id="s-mus" min="0" max="100" value="${r.mus}"><span id="s-mus-v">${r.mus}</span></div>
        <div class="set-row"><span>🔔 Effets</span><input type="range" id="s-fx" min="0" max="100" value="${r.fx}"><span id="s-fx-v">${r.fx}</span></div>
        <div class="set-fond">🎶 En fond : <b id="s-fond"></b></div></section>
      <section class="cn-sec"><h3>👑 Personnage</h3><div class="set-persos" id="s-persos"></div></section>
      <section class="cn-sec cn-dev"><h3>🛠️ Développeur</h3><button class="pbtn" id="s-dev">${DEV.on ? 'Ouvrir / fermer le panneau dev' : 'Mode développeur (code)'}</button></section>`);
    const mus = $('#s-mus'), fx = $('#s-fx');
    mus.oninput = () => { r.mus = +mus.value; $('#s-mus-v').textContent = r.mus; applyVolumes(); persist(); };
    fx.oninput = () => { r.fx = +fx.value; $('#s-fx-v').textContent = r.fx; applyVolumes(); persist(); };
    fx.onchange = () => sfx('coin');
    { const pf = (C.bandeSon || []).find(x => x.id === C.musiqueFond); $('#s-fond').textContent = pf ? pf.titre + (pf.artiste ? ' · ' + pf.artiste : '') : 'la chanson de Ratville'; }
    const pbox = $('#s-persos');
    (C.persos || []).forEach(pp => { const b = document.createElement('button'); b.className = 'set-perso ' + (pp.id === 'glace' ? 'glace' : 'ocean') + (perso === pp.id ? ' on' : ''); b.innerHTML = `<span>${pp.id === 'glace' ? '❄️' : '🌊'}</span><b>${esc(pp.nom)}</b><small>${esc(pp.desc || '')}<br>${pp.id === 'glace' ? 'Ratville sous la neige' : 'Ratville dans l\'océan'}</small>${perso === pp.id ? '<i>✓ choisie</i>' : ''}`;
      b.onclick = () => { if (perso === pp.id) return; perso = pp.id; setTheme(pp.id); persist(); sfx('success'); closeModal(); toast(pp.id === 'glace' ? '❄️ Ratville est sous la neige' : '🌊 Ratville plonge dans l\'océan'); }; pbox.appendChild(b); });
    $('#s-dev').onclick = () => { closeModal(); if (DEV.on) $('#b-dev').click(); else devAuth(enableDev); };
  }

  /* ================= QUIZ DU PROF DE SY02 ================= */
  const FLAG_SVG = {
    rs: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 90 60'><rect width='90' height='20' fill='#c6363c'/><rect y='20' width='90' height='20' fill='#0c4076'/><rect y='40' width='90' height='20' fill='#fff'/><path d='M22 14h16v20q0 8-8 10q-8-2-8-10z' fill='#c6363c' stroke='#edb92e' stroke-width='2'/><path d='M30 18v22M24 26h12' stroke='#fff' stroke-width='3'/><path d='M22 12l4-5 4 3 4-3 4 5z' fill='#edb92e'/></svg>",
    sk: "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 90 60'><rect width='90' height='20' fill='#fff'/><rect y='20' width='90' height='20' fill='#0b4ea2'/><rect y='40' width='90' height='20' fill='#ee1c25'/><path d='M20 12h24v18q0 12-12 16q-12-4-12-16z' fill='#ee1c25' stroke='#fff' stroke-width='2'/><path d='M32 16v22M26 21h12M24 27h16' stroke='#fff' stroke-width='3'/><path d='M22 40q5-6 10-2q5-4 10 2q-5 5-10 6q-5-1-10-6z' fill='#0b4ea2'/></svg>"
  };
  function quizVillage() {
    const all = C.quizVillage.slice(), qs = []; const fl = all.filter(q => q.drapeau); if (fl.length) qs.push(fl[Math.random() * fl.length | 0]);
    const rest = all.filter(q => !qs.includes(q)).sort(() => Math.random() - 0.5); while (qs.length < Math.min(5, all.length)) qs.push(rest.shift());
    qs.sort(() => Math.random() - 0.5); let i = 0, score = 0;
    const show = () => {
      if (i >= qs.length) { const ok = score === qs.length; if (ok) ach('prof'); sfx(ok ? 'success' : 'coin');
        openModal(`<h2>🎓 Résultat : ${score}/${qs.length}</h2><div class="riddle-q">${ok ? 'Marius : 5 de GPA. Faillotte certifiée, je m\'incline 🤓' : score >= 3 ? 'Marius : Pas mal… mais une faillotte vise le 5/5. Reviens quand tu veux.' : 'Marius : Hmm. On révise les drapeaux et on revient 🇷🇸🇸🇰'}</div><div class="row"><button class="pbtn pink" id="q-re">Rejouer</button><button class="pbtn" id="q-x">Fermer</button></div>`);
        $('#q-re').onclick = quizVillage; $('#q-x').onclick = closeModal; return; }
      const q = qs[i];
      openModal(`<h2>🤓 Quiz de Marius (prof de SY02) · ${i + 1}/${qs.length}</h2>${q.drapeau ? `<div class="qflag"><img alt="" src="data:image/svg+xml;utf8,${encodeURIComponent(FLAG_SVG[q.drapeau] || '')}"></div>` : ''}<div class="riddle-q">${esc(q.q)}</div><div class="qchoix">${q.choix.map((c, k) => `<button class="pbtn" data-k="${k}">${esc(c)}</button>`).join('')}</div><div class="riddle-msg" id="q-msg"></div>`);
      document.querySelectorAll('.qchoix button').forEach(b => b.onclick = () => {
        const good = +b.dataset.k === q.bonne; if (good) score++; sfx(good ? 'coin' : 'error');
        document.querySelectorAll('.qchoix button').forEach(x => { x.disabled = true; if (+x.dataset.k === q.bonne) x.classList.add('pink'); });
        $('#q-msg').textContent = good ? '✅ Bien joué !' : (q.drapeau ? '❌ Les drapeaux 🇷🇸🇸🇰… le grand classique.' : '❌ Raté !');
        setTimeout(() => { i++; show(); }, 1100);
      });
    };
    show();
  }

  /* ================= SCÈNES : CONCERT & BOÎTE DE NUIT ================= */
  const scCv = $('#scene-cv'), sc = scCv.getContext('2d'); const SW = 256, SH = 144; scCv.width = SW; scCv.height = SH;
  /* ================= PAROLES DU CONCERT + « N'OUBLIE PAS LES PAROLES » ================= */
  function parolesDe(id) {
    const base = C.paroles ? Promise.resolve(C.paroles) : (COF && COF.paroles ? COF.paroles() : Promise.resolve(null));
    return base.then(o => { o = o ? JSON.parse(JSON.stringify(o)) : {};
      for (const x of Object.values(CORR)) if (x.n === 'paroles') { const r = x.champ.split('.')[0]; o[r] = o[r] || {}; try { cheminSet(o, x.champ, JSON.parse(x.apres)); } catch (e) {} }
      return o[id] || null; }).catch(() => null);
  }
  function concertParoles(id) {
    parolesDe(id).then(P => { if (!P || !scene || scene.id !== 'concert' || !P.lignes || !P.lignes.length) return; scene.par = P;
      const dev = DEV.on && !DEV.melina;
      if (dev) { scene.add('🎤 Caler les paroles', () => calerParoles(P, id));
        const decal = (d) => { P.decalage = Math.round(((+P.decalage || 0) + d) * 100) / 100; const key = 'paroles|-1|' + id + '.decalage'; CORR[key] = { n: 'paroles', i: -1, champ: id + '.decalage', avant: '', apres: JSON.stringify(P.decalage), t: Date.now() }; corrSave(); toast(`🎤 Paroles ${P.decalage > 0 ? 'en avance' : P.decalage < 0 ? 'en retard' : 'à l\'heure'} de ${Math.abs(P.decalage).toFixed(2)} s (pense à 🚀)`, 2500); if ($('#devpanel') && DEV.on) buildDev(); };
        scene.add('⏪ Paroles plus tard', () => decal(-0.25)); scene.add('⏩ Paroles plus tôt', () => decal(0.25)); if (P.t && P.t.length === P.lignes.length) scene.add('🎯 Tester l\'arrêt', () => { if (!scAudio) return; scene.test = true; scene.trouve = false; scene.rate = false; scAudio.currentTime = Math.max(0, P.t[P.trou] - 10); scAudio.play().catch(() => {}); }); }
      if (!(P.t && P.t.length === P.lignes.length)) { if (dev) toast('🎤 Les paroles ne sont pas encore calées sur la musique : clique « 🎤 Caler les paroles » (seulement toi le vois).', 6000); return; }
      lancerPanneau(P);
    });
  }
  const AVANCE = 0.6;
  function lancerPanneau(P) {
    let box = $('#sc-paroles'); if (!box) { box = document.createElement('div'); box.id = 'sc-paroles'; $('#scene').appendChild(box); }
    box.classList.remove('hidden'); let dernier = -2, bloque = false;
    const cache = (k) => k === P.trou && !save.parolesOk && !scene.trouve;
    const rendu = (cur) => { const a = Math.max(0, cur - 3), b = Math.min(P.lignes.length, cur + 5);
      box.innerHTML = `<div class="scp-titre">🎤 Paroles</div>` + P.lignes.slice(a, b).map((l, j) => { const k = a + j; return `<div class="scp-l ${k === cur ? 'on' : k < cur ? 'passe' : ''}">${cache(k) ? `<span class="scp-trou">${P.lignes[k].split(/\s+/).map(() => '____').join(' ')}</span>` : esc(l)}</div>`; }).join(''); };
    clearInterval(scene.parT);
    scene.parT = setInterval(() => {
      if (!scene || scene.id !== 'concert' || !scAudio) { clearInterval(scene && scene.parT); return; }
      if (scene.cal) return;
      const ct = scAudio.currentTime + AVANCE + (+P.decalage || 0); let cur = -1; for (let k = 0; k < P.t.length; k++) if (P.t[k] <= ct) cur = k; // AVANCE : on affiche la ligne un peu avant (le temps de réaction au calage)
      if (cur !== dernier) { dernier = cur; rendu(Math.max(cur, 0)); }
      if (scene.rate) return;
      const jeu = (!save.parolesOk || scene.test) && !scene.trouve;
      if (jeu && !bloque && $('#modal').classList.contains('hidden') && ct >= P.t[P.trou] - 0.1 && ct < P.t[P.trou] + 1.5) { bloque = true; scAudio.pause(); quizParoles(P, () => { bloque = false; dernier = -2; }); }
    }, 100);
  }
  function quizParoles(P, apres) {
    const rep = P.lignes[P.trou], nb = rep.split(/\s+/).filter(Boolean).length;
    let q = $('#sc-quiz'); if (!q) { q = document.createElement('div'); q.id = 'sc-quiz'; $('#scene').appendChild(q); }
    q.innerHTML = `<div class="scq-box"><div class="scq-t">🎤 N'oublie pas les paroles !</div><div class="scq-av">${esc(P.lignes[P.trou - 1] || '')}</div>
      <div class="scq-mots">${Array.from({ length: nb }, () => '<span></span>').join('')}</div><div class="scq-nb">${nb} mots</div>
      <input id="scq-in" autocomplete="off" placeholder="Tape la suite…"><div class="row"><button class="pbtn pink" id="scq-ok">Valider</button></div><div id="scq-msg"></div></div>`;
    q.classList.remove('hidden'); const inp = $('#scq-in'); inp.focus();
    inp.addEventListener('input', () => { const n = inp.value.trim().split(/\s+/).filter(Boolean).length; q.querySelectorAll('.scq-mots span').forEach((s, k) => s.classList.toggle('on', k < n)); });
    ['keydown', 'keyup'].forEach(ev => inp.addEventListener(ev, e => { e.stopPropagation(); if (ev === 'keydown' && e.key === 'Enter') $('#scq-ok').click(); }));
    $('#scq-ok').onclick = () => {
      const a = normMu(inp.value), b = normMu(rep);
      if (a && (a === b || lev(a, b) <= Math.max(1, Math.floor(b.length / 12)))) { sfx('success'); scene.trouve = true; const prem = !save.parolesOk && !scene.test; if (!scene.test) { save.parolesOk = Date.now(); ach('paroles'); persist(); } scene.test = false;
        q.innerHTML = `<div class="scq-box ok"><div class="scq-t">🎉 Bravo !</div><div class="scq-av">${esc(rep)}</div></div>`;
        setTimeout(() => { q.classList.add('hidden'); scAudio.play().catch(() => {}); apres(); if (prem) toast('🔎 Quête réussie : N\'oublie pas les paroles 🎤', 4000); }, 1600); }
      else { sfx('error'); scene.test = false; scene.rate = true;
        q.innerHTML = `<div class="scq-box rate"><div class="scq-t">😶 Raté…</div><div class="scq-av">La musique s'est arrêtée. Ressors et reviens au concert pour retenter ta chance depuis le début.</div><div class="row"><button class="pbtn" id="scq-x">D'accord</button></div></div>`;
        $('#scq-x').onclick = () => q.classList.add('hidden'); }
    };
  }
  function calerParoles(P, id) {
    if (!scAudio) { toast('🎵 La chanson n\'est pas chargée, impossible de caler.'); return; }
    scene.cal = true; const N = P.lignes.length; let k = 0, times = [];
    let o = $('#sc-cal'); if (!o) { o = document.createElement('div'); o.id = 'sc-cal'; $('#scene').appendChild(o); }
    const aff = () => { o.innerHTML = `<div class="scc-box"><b>🎤 Caler les paroles (${k}/${N})</b>
      <p>Clique « Démarrer », puis appuie sur <kbd>Espace</kbd> (ou le gros bouton) <b>pile au moment où chaque ligne commence</b> à être chantée.</p>
      <div class="scc-prev">${esc(P.lignes[k - 1] || '…')}</div><div class="scc-next">${k < N ? esc(P.lignes[k]) : '✅ Toutes les lignes sont calées'}</div>
      <div class="row"><button class="pbtn" id="scc-go">▶️ ${k ? 'Recommencer' : 'Démarrer'}</button><button class="pbtn pink" id="scc-tap" ${k >= N ? 'disabled' : ''}>⏎ Ligne suivante</button><button class="pbtn" id="scc-back" ${k ? '' : 'disabled'}>↩️ Annuler la dernière</button></div>
      <div class="row"><button class="pbtn green" id="scc-ok" ${k >= N ? '' : 'disabled'}>💾 Enregistrer</button><button class="pbtn" id="scc-x">✕ Fermer</button></div></div>`;
      $('#scc-go').onclick = () => { k = 0; times = []; scAudio.loop = false; scAudio.currentTime = 0; scAudio.play().catch(() => {}); aff(); };
      $('#scc-tap').onclick = tap; $('#scc-back').onclick = () => { if (k) { k--; times.pop(); aff(); } };
      $('#scc-x').onclick = fermer;
      $('#scc-ok').onclick = () => { const key = 'paroles|-1|' + id + '.t'; CORR[key] = { n: 'paroles', i: -1, champ: id + '.t', avant: '', apres: JSON.stringify(times.map(x => Math.round(x * 100) / 100)), t: Date.now() }; corrSave();
        P.t = times.slice(); toast('✅ Paroles calées (ce navigateur). Teste avec « 🎯 Tester l\'arrêt », puis 🛠️ → « 🚀 Mettre en ligne ».', 6500); if ($('#devpanel') && DEV.on) buildDev(); fermer(); lancerPanneau(P); }; };
    const tap = () => { if (k >= N) return; times[k] = scAudio.currentTime; k++; aff(); };
    const clavier = (e) => { if (!scene || !scene.cal) return; if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); tap(); } };
    window.addEventListener('keydown', clavier, true);
    const fermer = () => { scene.cal = false; scAudio.loop = true; window.removeEventListener('keydown', clavier, true); o.remove(); };
    aff();
  }
  let scene = null, scRAF = 0, scAudio = null, clubTimer = 0;
  const CROWD = Array.from({ length: 140 }, (_, k) => ({ x: (k * 73.3) % SW, y: 96 + ((k * 37) % 48), ph: k * 0.7, arm: k % 3 === 0, tel: k % 5 === 0 }));
  function openScene(id) {
    if (sceneOpen()) return; scene = { id, t0: performance.now(), danse: false };
    $('#scene').classList.remove('hidden'); $('#scene').dataset.id = id; setBgm(false); $('#hint').classList.add('hidden');
    const btns = $('#scene-btns'); btns.innerHTML = ''; $('#scene-msg').textContent = '';
    const add = (txt, fn, cls) => { const b = document.createElement('button'); b.className = 'pbtn ' + (cls || ''); b.textContent = txt; b.onclick = fn; btns.appendChild(b); return b; }; scene.add = add;
    if (id === 'concert') {
      ach('concert'); const art = (C.concert && C.concert.artiste) || 'Billie Eilish';
      $('#scene-title').textContent = `🖤 ${art} · live à Ratville`;
      const pi = (C.bandeSon || []).find(x => x.id === (C.concert && C.concert.chanson));
      if (pi && pi.src) fichierDispo(pi.src).then(u => { if (!scene || scene.id !== 'concert') return; if (u) { scAudio = new Audio(u); scAudio.volume = Math.max(0.15, R().mus / 100); scAudio.loop = true; scAudio.play().catch(() => {}); $('#scene-msg').textContent = `🎵 ${pi.titre} · ${pi.artiste}`; concertParoles(pi.id); } else $('#scene-msg').textContent = verrou(pi.src) ? `🔒 ${pi.titre} · la vraie chanson se débloque ${DATE1}` : DEV.on ? `🎵 ajoute ${pi.src} pour entendre ${pi.titre}` : `🎵 ${pi.titre} (le son arrive bientôt)`; });
      add('📸 Photo souvenir', photoScene, 'pink'); add('🚪 Sortir', closeScene);
      say([`Tu entres dans la salle. Des milliers de lumières de téléphones. Et sur scène… ${art} 🖤`, `Quelqu'un te glisse : « C'est ${C.auteur} qui t'a eu la place. Évidemment. »`], () => { if (!save.cartes['tequieromucho']) trouverCarte('tequieromucho', ['…tiens ? Sous ton siège, quelque chose brille. Une carte Pokémon ?!']); });
    } else if (id === 'danse') {
      const D = C.salleDanse || {}; scene.etat = 'attente'; scene.add = add;
      $('#scene-title').textContent = '💃 La maison de la danse';
      danseBoutons();
      say([`La salle est immense, toute dorée. Le parquet brille. Une boule à facettes tourne doucement…`, `Et au milieu, il n'y a qu'une seule personne. ${D.perso || C.auteur}. Qui t'attend.`]);
    } else if (id === 'cinema') {
      $('#scene-title').textContent = '🎬 Cinéma de Ratville';
      add('🚪 Sortir', closeScene); afficheLobby(true);
      say(['Tu t\'installes au milieu de la salle, siège rouge, pop-corn sucré 🍿', 'Ce soir, deux films à l\'affiche. Choisis !']);
    } else {
      $('#scene-title').textContent = '🪩 Club Le 22h36';
      { const pi = (C.bandeSon || []).find(x => x.id === (C.club && C.club.chanson));
        if (pi && pi.src) fichierDispo(pi.src).then(u => { if (!scene || scene.id !== 'club' || scAudio) return; if (u) { scAudio = new Audio(u); scAudio.volume = Math.max(0.15, R().mus / 100); scAudio.loop = true; scAudio.play().catch(() => {}); toast(`🎶 ${pi.titre} · ${pi.artiste}`, 3000); } else { clubMusic(true); if (verrou(pi.src)) toast(`🔒 « ${pi.titre} » se débloque ${DATE1}`, 3500); } });
        else clubMusic(true); }
      add('💬 Parler à Ethan', parlerEthan);
      add('💃 Danser', (e) => { scene.danse = !scene.danse; e.target.textContent = scene.danse ? '🛑 Arrêter de danser' : '💃 Danser'; if (scene.danse) { ach('danse'); sfx('success'); if (!save.cartes['mon-bebew']) setTimeout(() => { if (scene && scene.danse) trouverCarte('mon-bebew', ['En dansant, tu glisses sur un truc… une carte Pokémon, au milieu de la piste 💃']); }, 2500); } }, 'pink');
      add('📸 Photo souvenir', photoScene); add('🚪 Sortir', closeScene);
      say(((C.club && C.club.videur) || []).map(l => String(l).replace(/\{auteur\}/g, C.auteur)).concat(['Boum boum boum. Les basses font trembler le sol. DJ Ratounet est aux platines 🐀🎧', 'Un garçon s\'approche de toi avec un sourire beaucoup trop sûr de lui…']));
    }
    cancelAnimationFrame(scRAF); const loop = (t) => { if (!scene) return; drawScene(t); scRAF = requestAnimationFrame(loop); }; scRAF = requestAnimationFrame(loop);
  }
  function danseBoutons() {
    if (!scene || scene.id !== 'danse') return; const btns = $('#scene-btns'); btns.innerHTML = ''; const add = scene.add, D = C.salleDanse || {}, fill = (t) => String(t).replace(/\{auteur\}/g, C.auteur);
    if (scene.etat === 'attente') { add('💬 Parler à ' + (D.perso || C.auteur), dansePropose, 'pink'); add('🚪 Sortir', closeScene); $('#scene-msg').textContent = ''; }
    else if (scene.etat === 'duo') { add('🛑 Arrêter (Q)', danseQ, 'pink'); add('📸 Photo souvenir', photoScene); add('🚪 Sortir', closeScene); $('#scene-msg').textContent = 'Appuie sur Q pour arrêter de danser'; }
    else { add('💃 Revenir danser', () => { scene.etat = 'duo'; scene.tE = performance.now(); danseBoutons(); say((D.revient || ['💗']).map(fill)); }, 'pink'); add('📸 Photo souvenir', photoScene); add('🚪 Sortir', closeScene); $('#scene-msg').textContent = (D.perso || C.auteur) + ' danse pour toi 🎶'; }
  }
  function dansePropose() {
    const D = C.salleDanse || {}, fill = (t) => String(t).replace(/\{auteur\}/g, C.auteur);
    const pi0 = (C.bandeSon || []).find(x => x.id === D.chanson); if (pi0 && pi0.src) fichierDispo(pi0.src); // la chanson se prépare pendant l'accueil : elle part tout de suite au « Oui »
    say((D.accueil || ['Tu danses ?']).map(fill), () => {
      if (!scene || scene.id !== 'danse') return; const btns = $('#scene-btns'); btns.innerHTML = '';
      scene.add('💃 Oui !', () => { scene.etat = 'duo'; scene.tE = performance.now(); sfx('success'); ach('baile'); danseMusique(); danseBoutons(); say((D.oui || ['💗']).map(fill)); }, 'pink');
      scene.add('🙈 Pas maintenant', () => { danseBoutons(); say((D.non || ['…']).map(fill)); });
    });
  }
  function danseMusique() {
    if (scAudio || !scene) return; const pi = (C.bandeSon || []).find(x => x.id === (C.salleDanse && C.salleDanse.chanson));
    const repli = () => { if (scene && scene.id === 'danse' && !scAudio) { clubMusic(true); if (DEV.on && pi) toast('🎵 ajoute ' + pi.src); } };
    if (!pi || !pi.src) return repli();
    fichierDispo(pi.src).then(u => { if (!scene || scene.id !== 'danse') return; if (!u) { if (verrou(pi.src)) toast(`🔒 « ${pi.titre} » se débloque ${DATE1}`, 3500); return repli(); } scAudio = new Audio(u); scAudio.volume = Math.max(0.15, R().mus / 100); scAudio.loop = true; scAudio.play().catch(() => {}); toast(`🎶 ${pi.titre} · ${pi.artiste}`, 3500); });
  }
  function danseQ() {
    if (!scene || scene.id !== 'danse' || scene.etat !== 'duo') return; const D = C.salleDanse || {};
    scene.etat = 'solo'; scene.tE = performance.now(); sfx('coin'); danseBoutons(); say((D.solo || ['…']).map(t => String(t).replace(/\{auteur\}/g, C.auteur)));
  }
  function parlerEthan() {
    const S = C.speciaux && C.speciaux.ethan; if (!S || !scene) return; const fill = (t) => String(t).replace(/\{auteur\}/g, C.auteur);
    const lignes = Array.isArray(S.lignes) ? S.lignes : []; const flat = lignes.filter(l => typeof l === 'string');
    say(flat.map(fill), () => {
      if (!scene || scene.id !== 'club' || !S.oui) return; const btns = $('#scene-btns'), old = [...btns.children]; btns.innerHTML = '';
      $('#scene-msg').textContent = S.question || 'Tu dis oui ?';
      const fini = () => { btns.innerHTML = ''; old.forEach(b => btns.appendChild(b)); $('#scene-msg').textContent = ''; };
      scene.add('😏 Oui', () => { fini(); pov(S.oui.pov, 'colere'); save.ethanOui = Date.now(); persist(); ach('ethan'); setTimeout(() => say((S.oui.lignes || []).map(fill)), 3600); });
      scene.add('🙅‍♀️ Non', () => { fini(); pov(S.non.pov, 'amour'); setTimeout(() => say((S.non.lignes || []).map(fill)), 3600); }, 'pink');
    });
  }
  // gros message « POV » plein écran : colère (rouge + alarme) ou amour (pluie de cœurs)
  let povT = 0, alarmT = 0;
  function pov(txt, kind) {
    const el = $('#pov'); el.className = 'pov-' + kind; el.innerHTML = `<div>${esc(txt)}</div>`; clearTimeout(povT); clearInterval(alarmT);
    if (kind === 'colere') { let k = 0; if (AC) { const v = Math.max(0.3, R().fx / 100); alarmT = setInterval(() => { const t0 = AC.currentTime; for (let i = 0; i < 2; i++) { const o = AC.createOscillator(), g = AC.createGain(); o.type = 'square'; o.frequency.setValueAtTime(i ? 660 : 880, t0 + i * 0.25); g.gain.setValueAtTime(0.07 * v, t0 + i * 0.25); g.gain.setValueAtTime(0, t0 + i * 0.25 + 0.24); o.connect(g); g.connect(master); o.start(t0 + i * 0.25); o.stop(t0 + i * 0.25 + 0.25); } if (++k >= 7) clearInterval(alarmT); }, 500); } }
    else { startGlobalFx('pluiecoeurs', 4500); fxCv.classList.add('fx-top'); setTimeout(() => fxCv.classList.remove('fx-top'), 4600); sfx('success'); }
    povT = setTimeout(() => { el.className = 'hidden'; clearInterval(alarmT); }, 3800);
  }
  const AFFICHES = []; let affT = 0;
  function chargerAffiches() { const now = performance.now(); if (now < affT) return; affT = now + 60000;
    ((C.cinema && C.cinema.films) || []).forEach((fm, k) => { if (AFFICHES[k] || !fm.affiche) return; resolveSrc(fm.affiche).then(u => { const im = new Image(); im.onload = () => { AFFICHES[k] = im; }; im.src = u; }, () => {}); }); }
  /* ---------- cinéma : les affiches en vedette ---------- */
  function afficheLobby(on) {
    const box = $('#scene-affiches'); if (!on) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden'); if (box.dataset.ok) return; box.dataset.ok = 1;
    const films = (C.cinema && C.cinema.films) || [];
    box.innerHTML = `<div class="aff-head">★ À L'AFFICHE CE SOIR ★</div><div class="aff-row"></div>`;
    films.forEach(fm => {
      const d = document.createElement('div'); d.className = 'aff-card' + (fm.bandeAnnonce ? ' star' : '');
      d.innerHTML = `<div class="aff-frame"><div class="aff-fake"><b>${esc(fm.titre)}</b></div></div><div class="aff-t">${esc(fm.titre)}</div><div class="aff-a">${esc(fm.accroche || fm.sousTitre || '')}</div><button class="pbtn ${fm.bandeAnnonce ? 'pink' : ''}">${fm.bandeAnnonce ? '▶ Voir la bande-annonce' : '🎬 Voir le film'}</button>`;
      if (fm.affiche) resolveSrc(fm.affiche).then(u => { const im = new Image(); im.onload = () => { const fr = d.querySelector('.aff-frame'); fr.innerHTML = ''; fr.appendChild(im); }; im.src = u; }, () => {});
      const go = () => { if (dlg) return; sfx('coin'); if (fm.bandeAnnonce) bandeAnnonce(fm); else filmSimple(fm); };
      d.querySelector('button').onclick = go; d.querySelector('.aff-frame').onclick = go;
      box.querySelector('.aff-row').appendChild(d);
    });
  }
  function filmSimple(fm) {
    const fill = (t) => String(t).replace(/\{auteur\}/g, C.auteur); afficheLobby(false); const pst = $('#scene-poster');
    if (fm.affiche) resolveSrc(fm.affiche).then(u => { if (!scene) return; pst.src = u; pst.classList.remove('hidden'); }, () => {});
    scene.film = { fm, t0: performance.now() };
    say((fm.texte || [fm.titre]).map(fill), () => { pst.classList.add('hidden'); if (scene && scene.id === 'cinema') { scene.film = null; afficheLobby(true); } });
  }
  /* ---------- la bande-annonce de L'HOTISTE (plein écran, façon vrai trailer) ---------- */
  let baStop = null;
  const baOpen = () => !$('#ba').classList.contains('hidden');
  function bandeAnnonce(fm) {
    const cards = fm.bandeAnnonce || []; if (!cards.length) return;
    const el = $('#ba'), cv2 = $('#ba-cv'), g = cv2.getContext('2d'), txt = $('#ba-txt'), BW = 1280, BH = 720; cv2.width = BW; cv2.height = BH;
    const fill = (t) => String(t).replace(/\{auteur\}/g, C.auteur);
    afficheLobby(false); el.classList.remove('hidden'); if (scAudio) scAudio.pause();
    let img = null; if (fm.affiche) resolveSrc(fm.affiche).then(u => { const im = new Image(); im.onload = () => { img = im; }; im.src = u; }, () => {});
    const st = { i: -1, t0: 0, dur: 1, raf: 0, fini: false, flash: 0, light: 0, lastSec: -1, lastBeat: -1 };
    const vol = () => Math.max(0.2, R().mus / 100);
    let NB = null;
    const noise = (dur, gain, f0) => { if (!AC) return; if (!NB) { NB = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate); const d = NB.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
      const b = AC.createBufferSource(), fl = AC.createBiquadFilter(), gg = AC.createGain(), t = AC.currentTime; b.buffer = NB; b.loop = true; fl.type = 'lowpass'; fl.frequency.value = f0;
      gg.gain.setValueAtTime(gain, t); gg.gain.exponentialRampToValueAtTime(0.0001, t + dur); b.connect(fl); fl.connect(gg); gg.connect(master); b.start(t); b.stop(t + dur + 0.05); };
    const hit = (big) => { if (!AC) return; const v = vol(), t = AC.currentTime, o = AC.createOscillator(), gg = AC.createGain(); o.type = 'sine';
      o.frequency.setValueAtTime(big ? 95 : 70, t); o.frequency.exponentialRampToValueAtTime(28, t + (big ? 1.8 : 0.6)); gg.gain.setValueAtTime((big ? 0.55 : 0.3) * v, t); gg.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 2.2 : 0.8));
      o.connect(gg); gg.connect(master); o.start(t); o.stop(t + 2.3); noise(big ? 1.4 : 0.35, (big ? 0.22 : 0.1) * v, big ? 1400 : 700);
      if (big) [55, 65.4, 82.4, 110].forEach(fq => { const o2 = AC.createOscillator(), g2 = AC.createGain(); o2.type = 'sawtooth'; o2.frequency.setValueAtTime(fq, t); o2.frequency.linearRampToValueAtTime(fq * 0.93, t + 2.4); g2.gain.setValueAtTime(0.07 * v, t); g2.gain.exponentialRampToValueAtTime(0.0001, t + 2.6); o2.connect(g2); g2.connect(master); o2.start(t); o2.stop(t + 2.7); }); };
    let drone = null;
    if (AC) { const gg = AC.createGain(), lp = AC.createBiquadFilter(), o1 = AC.createOscillator(), o2 = AC.createOscillator(), o3 = AC.createOscillator(); lp.type = 'lowpass'; lp.frequency.value = 420;
      o1.type = o2.type = 'sawtooth'; o3.type = 'sine'; o1.frequency.value = 55; o2.frequency.value = 55.6; o3.frequency.value = 880; const g3 = AC.createGain(); g3.gain.value = 0.012;
      o1.connect(lp); o2.connect(lp); o3.connect(g3); g3.connect(gg); lp.connect(gg); gg.connect(master); gg.gain.value = 0; gg.gain.setTargetAtTime(0.08 * vol(), AC.currentTime, 1.2); [o1, o2, o3].forEach(o => o.start()); drone = { gg, os: [o1, o2, o3], lp }; }
    const KIND = { citation: 'quote', titre: 'titre', fin: 'fin' };
    const next = () => {
      st.i++; if (st.i >= cards.length) return finir(true);
      const c = cards[st.i]; st.t0 = performance.now(); st.dur = Math.max(3.4, 1.6 + c.t.length * 0.055) * (c.v === 'titre' ? 1.3 : 1); st.flash = 1;
      const k = KIND[c.v] || 'sub'; txt.className = 'ba-' + k; txt.innerHTML = '';
      const span = document.createElement('div'); span.className = 'ba-l';
      if (k === 'titre') txt.innerHTML = `<div class="ba-big">L'HOTISTE</div><div class="ba-l">${esc(fill(c.t))}</div>`;
      else if (k === 'fin') txt.innerHTML = `<div class="ba-big sm">PROCHAINEMENT</div><div class="ba-l">${esc(fill(c.t))}</div>`;
      else { span.textContent = fill(c.t); txt.appendChild(span); }
      void txt.offsetWidth; txt.classList.add('on');
      hit(c.v === 'titre' || c.v === 'affiche' || c.v === 'fin');
      if ((c.v === 'rue' || c.v === 'silhouette') && AC) noise(st.dur, 0.035 * vol(), 4000);
      if (drone) drone.lp.frequency.setTargetAtTime(c.v === 'tunnel' || c.v === 'yeux' ? 700 : 420, AC.currentTime, 0.5);
      if (c.v === 'silhouette' || c.v === 'double') st.light = 0;
    };
    const finir = (complet) => {
      if (st.fini) return; st.fini = true; cancelAnimationFrame(st.raf); el.classList.add('hidden'); txt.className = ''; txt.innerHTML = ''; baStop = null;
      if (drone) { const t = AC.currentTime; drone.gg.gain.setTargetAtTime(0, t, 0.25); drone.os.forEach(o => o.stop(t + 1.5)); drone = null; }
      if (!scene || scene.id !== 'cinema') return;
      afficheLobby(true); if (scAudio) scAudio.play().catch(() => {});
      if (complet) { ach('cinephile'); if (!save.cartes['lyon-wouarw']) trouverCarte('lyon-wouarw', ['Les lumières se rallument. Sur le siège d\'à côté, quelqu\'un a oublié… une carte Pokémon 🎞️']); }
    };
    baStop = () => finir(false); st.next = next;
    $('#ba-skip').onclick = () => { sfx('blip'); next(); }; $('#ba-x').onclick = () => finir(false); el.onclick = (e) => { if (e.target === cv2) next(); };
    // décor de rue (fixe)
    const BLD = Array.from({ length: 14 }, (_, k) => ({ x: k * 110 - 60, w: 90 + (k * 37) % 50, h: 180 + (k * 71) % 220, win: Array.from({ length: 12 }, (_, j) => ((k * 7 + j * 3) % 5 === 0)) }));
    const RAIN = Array.from({ length: 260 }, (_, k) => ({ x: (k * 97) % BW, y: (k * 53) % BH, s: 14 + (k % 7) * 3 }));
    const RATS = Array.from({ length: 7 }, (_, k) => ({ x: (k * 211) % BW, sp: 60 + (k * 23) % 90, y: 560 + (k * 17) % 60 }));
    const cover = (im, sx, sy, sw, sh) => g.drawImage(im, sx, sy, sw, sh, 0, 0, BW, BH);
    const rue = (ts, pan, avecRats) => {
      const sky = g.createLinearGradient(0, 0, 0, BH); sky.addColorStop(0, '#05070d'); sky.addColorStop(1, '#141a26'); g.fillStyle = sky; g.fillRect(0, 0, BW, BH);
      disc(g, 1040 - pan * 0.2, 150, 46, '#cfd4dc'); disc(g, 1056 - pan * 0.2, 140, 44, '#0b0e16');
      BLD.forEach((b, k) => { const x = b.x - pan; g.fillStyle = '#0a0d14'; g.fillRect(x, 600 - b.h, b.w, b.h); b.win.forEach((on, j) => { if (on && !((Math.floor(ts * 2) + k + j) % 23 === 0)) { g.fillStyle = '#d8b04a'; g.fillRect(x + 12 + (j % 3) * 26, 600 - b.h + 20 + (j / 3 | 0) * 40, 12, 18); } }); });
      g.fillStyle = '#07090e'; g.fillRect(0, 600, BW, 120); g.fillStyle = 'rgba(216,176,74,0.08)'; g.fillRect(0, 602, BW, 40);
      const lx = 360 - pan * 0.6; g.fillStyle = '#1a1d24'; g.fillRect(lx, 300, 8, 300); g.fillRect(lx, 300, 60, 8);
      const cone = g.createRadialGradient(lx + 56, 320, 4, lx + 56, 420, 260); cone.addColorStop(0, 'rgba(255,220,140,0.55)'); cone.addColorStop(1, 'rgba(255,220,140,0)'); g.fillStyle = cone; g.beginPath(); g.moveTo(lx + 46, 310); g.lineTo(lx + 66, 310); g.lineTo(lx + 200, 600); g.lineTo(lx - 90, 600); g.fill();
      g.strokeStyle = 'rgba(160,180,210,0.35)'; g.lineWidth = 1.5; g.beginPath(); RAIN.forEach(r => { const y = (r.y + ts * 900) % BH, x = (r.x - ts * 140 + BW * 4) % BW; g.moveTo(x, y); g.lineTo(x - 4, y + r.s); }); g.stroke();
      if (avecRats) RATS.forEach(r => { const x = (r.x + ts * r.sp) % (BW + 80) - 40; g.fillStyle = '#000'; g.beginPath(); g.ellipse(x, r.y + 40, 16, 7, 0, 0, 6.283); g.fill(); g.fillRect(x - 30, r.y + 42, 16, 2); g.fillStyle = '#ff2a2a'; g.fillRect(x + 12, r.y + 37, 3, 2); });
    };
    const silhouette = (x, y, sc, col) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y - 150 * sc, 26 * sc, 30 * sc, 0, 0, 6.283); g.fill(); g.beginPath(); g.moveTo(x - 30 * sc, y - 170 * sc); g.quadraticCurveTo(x, y - 215 * sc, x + 30 * sc, y - 170 * sc); g.lineTo(x + 48 * sc, y); g.lineTo(x - 48 * sc, y); g.closePath(); g.fill(); };
    const frame = (now) => {
      if (st.fini) return; const c = cards[st.i]; const ts = (now - st.t0) / 1000, p = Math.min(1, ts / st.dur), v = c.v;
      g.save(); g.globalAlpha = 1; g.fillStyle = '#000'; g.fillRect(0, 0, BW, BH);
      const fade = Math.min(1, ts / 0.45, (st.dur - ts) / 0.45); g.globalAlpha = Math.max(0, fade);
      if (v === 'horloge') { const z = 1 + p * 0.15; g.translate(BW / 2, BH / 2); g.scale(z, z); g.font = 'bold 190px "Courier New", monospace'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.shadowColor = '#ff0000'; g.shadowBlur = 50; g.fillStyle = '#ff2222';
        g.fillText(Math.floor(ts * 2) % 2 ? '22 36' : '22:36', 0, 0); g.shadowBlur = 0; const sec = Math.floor(ts); if (sec !== st.lastSec && AC) { st.lastSec = sec; tone(1900, AC.currentTime, 0.03, 'square', 0.05 * vol(), master); } }
      else if (v === 'rue') rue(ts, p * 120, true);
      else if (v === 'silhouette') { rue(ts, 40 + p * 60, false); silhouette(300 + p * 380, 640, 1.2, '#000'); if (Math.random() < 0.006 || (ts > 1 && ts < 1.05)) { st.light = 1; if (AC) noise(1.6, 0.18 * vol(), 260); } }
      else if (v === 'double') { if (img) { const s0 = Math.min(BW / img.width, BH / img.height);
          g.save(); g.filter = 'blur(22px) brightness(0.3) grayscale(0.7)'; cover(img, 0, 0, img.width, img.height); g.restore(); g.filter = 'none';
          const z = s0 * (0.9 + p * 0.1), w = img.width * z, h = img.height * z, x0 = BW / 2 - w / 2, y0 = BH / 2 - h / 2;
          g.save(); g.shadowColor = '#000'; g.shadowBlur = 50; g.filter = 'contrast(1.12) brightness(0.95)'; g.drawImage(img, x0, y0, w, h); g.restore(); g.filter = 'none';
          // double exposition : le reflet rouge qui se décale (la double vie)
          const dx = 26 + Math.sin(ts * 1.4) * 22, dy = Math.sin(ts * 0.9) * 6;
          g.save(); g.beginPath(); g.rect(x0, y0, w, h); g.clip(); g.globalCompositeOperation = 'screen'; g.globalAlpha = 0.32 + Math.sin(ts * 5) * 0.06; g.filter = 'grayscale(1) sepia(1) saturate(6) hue-rotate(-45deg)'; g.drawImage(img, x0 + dx, y0 + dy, w, h); g.restore(); g.filter = 'none';
          const vg = g.createRadialGradient(BW / 2, BH / 2, BH * 0.25, BW / 2, BH / 2, BW * 0.65); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.75)'); g.fillStyle = vg; g.fillRect(0, 0, BW, BH);
          if (Math.random() < 0.04) { g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, 0, BW, BH); } }
        else { rue(ts, 80, false); silhouette(520, 640, 1.2, '#000'); g.globalAlpha *= 0.5 + Math.sin(ts * 7) * 0.3; silhouette(760, 640, 1.2, '#5a0f18'); } }
      else if (v === 'yeux') { if (img) { const z = 1.25 + p * 0.45, sw = img.width / z, sh = sw * BH / BW, cx = img.width * 0.66, cy = img.height * 0.53;
          g.filter = 'contrast(1.2) saturate(1.2) brightness(' + (0.9 + Math.sin(ts * 7) * 0.08) + ')'; cover(img, cx - sw / 2, cy - sh / 2, sw, sh); g.filter = 'none'; g.fillStyle = 'rgba(120,0,0,0.12)'; g.fillRect(0, 0, BW, BH); }
        for (let k = 0; k < 10; k++) { const ex = (k * 131) % BW, ey = 120 + (k * 89) % 480; if (Math.sin(ts * 2.5 + k) > 0.2) { g.fillStyle = '#ff2020'; g.shadowColor = '#f00'; g.shadowBlur = 12; g.fillRect(ex, ey, 9, 5); g.fillRect(ex + 20, ey, 9, 5); g.shadowBlur = 0; } }
        const beat = Math.floor(ts / 0.85); if (beat !== st.lastBeat && AC) { st.lastBeat = beat; const t = AC.currentTime; tone(52, t, 0.18, 'sine', 0.35 * vol(), master); tone(48, t + 0.22, 0.2, 'sine', 0.28 * vol(), master); } }
      else if (v === 'tunnel') { for (let k = 9; k >= 0; k--) { const z = ((k + ts * 0.9) % 10) / 10, r = 40 + z * z * 900; g.strokeStyle = `rgba(150,110,70,${0.12 + z * 0.5})`; g.lineWidth = 4 + z * 26; g.beginPath(); g.arc(BW / 2, BH / 2 + 80, r, Math.PI, 0); g.lineTo(BW / 2 + r, BH); g.moveTo(BW / 2 - r, BH / 2 + 80); g.lineTo(BW / 2 - r, BH); g.stroke(); }
        const lg = g.createRadialGradient(BW / 2, BH / 2 + 60, 4, BW / 2, BH / 2 + 60, 120); lg.addColorStop(0, 'rgba(255,214,90,0.9)'); lg.addColorStop(1, 'rgba(255,214,90,0)'); g.fillStyle = lg; g.fillRect(0, 0, BW, BH);
        RATS.forEach((r, k) => { const x = (r.x + ts * r.sp * 1.6) % (BW + 80) - 40; g.fillStyle = '#000'; g.beginPath(); g.ellipse(x, 640 + (k % 3) * 18, 18, 8, 0, 0, 6.283); g.fill(); g.fillStyle = '#ff2a2a'; g.fillRect(x + 13, 636 + (k % 3) * 18, 3, 2); }); }
      else if (v === 'affiche') { if (img) { const sc = Math.min(BW / img.width, (BH - 120) / img.height) * (1 + p * 0.06), w = img.width * sc, h = img.height * sc; g.shadowColor = '#000'; g.shadowBlur = 60; g.drawImage(img, BW / 2 - w / 2, BH / 2 - h / 2 - 20, w, h); g.shadowBlur = 0; } }
      else if (v === 'titre' && ts < 0.25) { g.fillStyle = '#8a0000'; g.fillRect(0, 0, BW, BH); }
      g.restore();
      if (st.light > 0) { g.fillStyle = `rgba(220,230,255,${st.light * 0.8})`; g.fillRect(0, 0, BW, BH); st.light *= 0.82; if (st.light < 0.02) st.light = 0; }
      if (st.flash > 0) { g.fillStyle = `rgba(255,255,255,${st.flash * 0.5})`; g.fillRect(0, 0, BW, BH); st.flash *= 0.7; if (st.flash < 0.02) st.flash = 0; }
      for (let k = 0; k < 500; k++) { g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.12)'; g.fillRect(Math.random() * BW, Math.random() * BH, 2, 2); }
      if (Math.random() < 0.08) { g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(Math.random() * BW, 0, 2, BH); }
      const vg = g.createRadialGradient(BW / 2, BH / 2, BH * 0.35, BW / 2, BH / 2, BH * 0.95); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.85)'); g.fillStyle = vg; g.fillRect(0, 0, BW, BH);
      g.fillStyle = '#000'; g.fillRect(0, 0, BW, 78); g.fillRect(0, BH - 78, BW, 78);
      if (ts >= st.dur) next();
      st.raf = requestAnimationFrame(frame);
    };
    next(); st.raf = requestAnimationFrame(frame);
  }
  function voirFilm(fm) {
    const fill = (t) => String(t).replace(/\{auteur\}/g, C.auteur);
    if (!fm.bandeAnnonce) { scene.film = { fm, t0: performance.now() }; say((fm.texte || [fm.titre]).map(fill)); return; }
    scene.ba = { fm, i: 0, t0: performance.now() }; $('#scene-btns').classList.add('hidden'); $('#scene-sub').classList.remove('hidden');
    if (fm.affiche) resolveSrc(fm.affiche).then(u => { scene && scene.ba && (scene.ba.img = u); }, () => {});
    const next = () => {
      if (!scene || !scene.ba) return; const ba = scene.ba, c = ba.fm.bandeAnnonce[ba.i];
      if (!c) { $('#scene-sub').classList.add('hidden'); $('#scene-btns').classList.remove('hidden'); $('#scene-poster').classList.add('hidden'); scene.ba = null; ach('cinephile');
        if (!save.cartes['lyon-wouarw']) trouverCarte('lyon-wouarw', ['Les lumières se rallument. Sur le siège d\'à côté, quelqu\'un a oublié… une carte Pokémon 🎞️']); return; }
      ba.v = c.v; ba.ct = performance.now(); $('#scene-sub').textContent = fill(c.t);
      const pst = $('#scene-poster'); if (c.v === 'affiche' && ba.img) { pst.src = ba.img; pst.classList.remove('hidden'); } else pst.classList.add('hidden');
      if (AC) { const t = AC.currentTime, v = R().mus / 100; tone(55, t, 2.6, 'sawtooth', 0.06 * v, master); tone(82, t, 2.6, 'triangle', 0.05 * v, master); if (c.v !== 'citation') tone(1760, t, 0.4, 'sine', 0.03 * v, master); }
      ba.i++; ba.timer = setTimeout(next, Math.max(3200, 1400 + c.t.length * 55));
    };
    next();
  }
  function closeScene() {
    if (scene && scene.ba) clearTimeout(scene.ba.timer); $('#scene-sub') && $('#scene-sub').classList.add('hidden'); $('#scene-poster') && $('#scene-poster').classList.add('hidden'); $('#scene-btns').classList.remove('hidden');
    if (baStop) baStop(); afficheLobby(false);
    if (scene && scene.parT) clearInterval(scene.parT); ['#sc-paroles', '#sc-quiz', '#sc-cal'].forEach(q => { const e = $(q); if (e) e.remove(); });
    if (!scene) return; scene = null; cancelAnimationFrame(scRAF); if (scAudio) { scAudio.pause(); scAudio = null; } clubMusic(false);
    $('#scene').classList.add('hidden'); setBgm(true); if (dlg) { dlg = null; $('#dialog').classList.add('hidden'); }
  }
  function photoScene() {
    const big = document.createElement('canvas'); big.width = SW * 4; big.height = SH * 4; const b = big.getContext('2d'); b.imageSmoothingEnabled = false; b.drawImage(scCv, 0, 0, big.width, big.height);
    b.fillStyle = 'rgba(255,255,255,.9)'; b.font = 'bold 22px monospace'; b.fillText('Ratville · ' + new Date().toLocaleDateString('fr-FR') + ' 💗', 16, big.height - 16);
    const fl = $('#scene-flash'); fl.classList.remove('hidden'); setTimeout(() => fl.classList.add('hidden'), 180); sfx('coin');
    const a = document.createElement('a'); a.download = 'ratville-' + scene.id + '.png'; a.href = big.toDataURL('image/png'); a.click(); toast('📸 Photo enregistrée !');
  }
  function clubMusic(on) {
    clearInterval(clubTimer); if (!on || !AC) return; let step = 0, next = AC.currentTime + 0.1; const B = 0.125; // 120 bpm, croches
    const bass = [45, 45, 52, 45, 48, 48, 55, 47], chords = [[69, 72, 76], [65, 69, 72], [67, 71, 74], [64, 67, 71]];
    clubTimer = setInterval(() => {
      while (next < AC.currentTime + 0.4) {
        const k = step % 64, vol = R().mus / 100;
        if (k % 4 === 0) { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.setValueAtTime(140, next); o.frequency.exponentialRampToValueAtTime(40, next + 0.12); g.gain.setValueAtTime(0.5 * vol, next); g.gain.exponentialRampToValueAtTime(0.001, next + 0.15); o.connect(g); g.connect(master); o.start(next); o.stop(next + 0.2); }
        if (k % 2 === 1) tone(9000 + Math.random() * 2000, next, 0.03, 'square', 0.012 * vol, master);
        if (k % 2 === 0) tone(mtof(bass[(k / 8 | 0) % 8]), next, B * 1.8, 'sawtooth', 0.05 * vol, master);
        if (k % 16 === 4 || k % 16 === 12) chords[(k / 16 | 0) % 4].forEach(mn => tone(mtof(mn), next, B * 2, 'triangle', 0.025 * vol, master));
        step++; next += B;
      }
    }, 100);
  }
  function drawScene(t) {
    const g = sc; g.imageSmoothingEnabled = false; const s = (t - scene.t0) / 1000;
    if (scene.id === 'concert') {
      const beat = s * 1.6, pulse = Math.pow(1 - (beat % 1), 3);
      const bg = g.createLinearGradient(0, 0, 0, SH); bg.addColorStop(0, '#03060a'); bg.addColorStop(0.55, '#0a1410'); bg.addColorStop(1, '#020303'); g.fillStyle = bg; g.fillRect(0, 0, SW, SH);
      // structure (truss) + projecteurs
      f(g, 0, 2, SW, 3, '#2a2e33'); for (let x = 0; x < SW; x += 8) { f(g, x, 2, 1, 3, '#555b63'); } f(g, 10, 2, 3, 70, '#2a2e33'); f(g, SW - 13, 2, 3, 70, '#2a2e33');
      // écran LED géant
      const ex = 58, ey = 8, ew = 140, eh = 52; f(g, ex - 3, ey - 3, ew + 6, eh + 6, '#15181c'); f(g, ex, ey, ew, eh, '#020402');
      const mode = Math.floor(s / 6) % 3;
      if (mode === 0) { for (let k = 0; k < 28; k++) { const h = Math.max(2, Math.round((Math.sin(s * 5 + k * 0.7) * 0.5 + 0.5) * (Math.sin(s * 2.3 + k * 1.9) * 0.4 + 0.6) * 44 * (0.6 + pulse * 0.4))); for (let y = 0; y < h; y += 2) f(g, ex + 2 + k * 5, ey + eh - 2 - y, 4, 1, y > 34 ? '#eaff8a' : y > 22 ? '#b6f23a' : '#4fd12a'); } }
      else if (mode === 1) { for (let y = 0; y < eh; y += 2) for (let x = 0; x < ew; x += 2) { const v = Math.sin(x / 9 + s * 2) + Math.sin(y / 7 - s * 1.5) + Math.sin((x + y) / 13 + s); if (v > 0.9) f(g, ex + x, ey + y, 1, 1, v > 1.8 ? '#d8ff6a' : '#3c9a1e'); } }
      else { g.save(); g.beginPath(); g.rect(ex, ey, ew, eh); g.clip(); for (let r = 4; r < 90; r += 8) { g.strokeStyle = (Math.floor(r / 8 + s * 4) % 2) ? '#7be22e' : '#173d0c'; g.lineWidth = 2; g.beginPath(); g.arc(ex + ew / 2, ey + eh / 2, (r + s * 20) % 90, 0, Math.PI * 2); g.stroke(); } g.restore(); }
      label(g, 'BILLIE EILISH', ex + ew / 2, ey + 11, 8, '#ffffff', '#0a2a06'); 
      g.globalAlpha = 0.18; for (let y = ey; y < ey + eh; y += 2) f(g, ex, y, ew, 1, '#000'); g.globalAlpha = 1;
      // lasers
      g.save(); g.globalCompositeOperation = 'lighter';
      [[20, '#33ff66'], [SW - 20, '#33aaff'], [SW / 2, '#a6ff3a']].forEach(([lx, col], k) => { for (let j = 0; j < 4; j++) { const a = Math.PI / 2 + Math.sin(s * (0.9 + k * 0.3) + j * 0.5 + k) * 0.9; g.globalAlpha = 0.28 + pulse * 0.25; g.strokeStyle = col; g.lineWidth = 1; g.beginPath(); g.moveTo(lx, 4); g.lineTo(lx + Math.cos(a) * 260, 4 + Math.sin(a) * 260); g.stroke(); } });
      // poursuites (faisceaux) sur la chanteuse
      const sx = 128 + Math.sin(s * 0.7) * 18;
      g.globalAlpha = 0.1 + pulse * 0.06; g.fillStyle = '#e8ffd8'; [[30, 4], [SW - 30, 4]].forEach(([x, y]) => { g.beginPath(); g.moveTo(x - 2, y); g.lineTo(x + 2, y); g.lineTo(sx + 14, 96); g.lineTo(sx - 14, 96); g.fill(); });
      g.restore(); g.globalAlpha = 1;
      // fumée
      for (let k = 0; k < 14; k++) { const x = ((k * 47 + s * (6 + k % 3 * 3)) % (SW + 60)) - 30, y = 84 + (k % 4) * 5; g.globalAlpha = 0.05; g.fillStyle = '#cfe8d0'; g.beginPath(); g.ellipse(x, y, 34 + (k % 3) * 8, 7, 0, 0, Math.PI * 2); g.fill(); } g.globalAlpha = 1;
      // scène
      f(g, 20, 92, SW - 40, 3, '#3a3f45'); f(g, 20, 95, SW - 40, 10, '#101215'); for (let x = 24; x < SW - 24; x += 10) f(g, x, 97, 6, 2, ((x / 10 + Math.floor(s * 6)) % 4) ? '#1c2a14' : '#9cff3a');
      [[34, 84], [208, 84]].forEach(([x, y]) => { f(g, x, y, 14, 8, '#0b0b0b'); f(g, x + 2, y + 2, 10, 4, '#222'); disc(g, x + 7, y + 4, 2 + pulse, '#333'); });
      // la chanteuse (cheveux noirs, racines vertes, tenue oversize)
      const by = 62 - Math.round(Math.abs(Math.sin(s * 3.2)) * 2), X = Math.round(sx) - 10;
      g.globalAlpha = 0.35; g.fillStyle = '#000'; g.beginPath(); g.ellipse(X + 10, 92, 12, 2.5, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      f(g, X + 4, by - 1, 12, 3, '#7be22e'); f(g, X + 3, by + 2, 14, 13, '#0b0b0b'); f(g, X + 5, by + 4, 10, 9, '#f1d3bd'); f(g, X + 5, by + 2, 10, 3, '#0b0b0b'); f(g, X + 7, by + 7, 2, 2, '#2a5a8a'); f(g, X + 11, by + 7, 2, 2, '#2a5a8a'); f(g, X + 9, by + 11, 3, 1, '#c07a7a');
      f(g, X + 1, by + 15, 18, 12, '#1d1f22'); f(g, X + 3, by + 17, 14, 2, '#7be22e'); f(g, X - 1, by + 16, 3, 9, '#1d1f22'); f(g, X + 18, by + 13, 3, 6, '#1d1f22'); f(g, X + 18, by + 11, 3, 3, '#f1d3bd'); f(g, X + 17, by + 9, 2, 3, '#888'); f(g, X + 17, by + 8, 2, 2, '#bbb');
      f(g, X + 3, by + 27, 6, 3, '#2c3136'); f(g, X + 11, by + 27, 6, 3, '#2c3136'); f(g, X + 2, by + 30, 7, 2, '#eee'); f(g, X + 11, by + 30, 7, 2, '#eee');
      // notes et cœurs qui montent
      for (let k = 0; k < 6; k++) { const ph = (s * 0.4 + k / 6) % 1; g.globalAlpha = 1 - ph; label(g, k % 2 ? '♪' : '♥', sx + Math.sin(ph * 6 + k) * 30, 80 - ph * 60, 8, k % 2 ? '#b6f23a' : '#ff7ab0', '#000'); } g.globalAlpha = 1;
      // public
      for (const c of CROWD) { const bob = Math.sin(s * 4 + c.ph) * 1.2 - pulse; f(g, c.x, c.y + bob, 5, 6, '#020403'); f(g, c.x + 1, c.y - 2 + bob, 3, 3, '#020403'); if (c.arm) { f(g, c.x + 4, c.y - 6 + bob, 1, 6, '#020403'); if (c.tel) { f(g, c.x + 3, c.y - 9 + bob, 3, 3, (Math.floor(s * 2 + c.ph) % 4) ? '#fffbe0' : '#9cff3a'); g.globalAlpha = 0.15; disc(g, c.x + 4, c.y - 8 + bob, 4, '#fffbe0'); g.globalAlpha = 1; } } }
    } else if (scene.id === 'danse') {
      const et = scene.etat, se = ((t - (scene.tE || scene.t0)) / 1000), bpm = 96 / 60, beat = se * bpm;
      const HZ = 62, Y = 66; const bg = g.createLinearGradient(0, 0, 0, HZ); bg.addColorStop(0, '#2a0a1e'); bg.addColorStop(1, et === 'attente' ? '#5a1a3a' : '#7a1f4a'); g.fillStyle = bg; g.fillRect(0, 0, SW, HZ);
      for (let k = 0; k < 7; k++) { const mx = 14 + k * 36; f(g, mx, 12, 26, 42, '#d8b04a'); f(g, mx + 2, 14, 22, 38, '#3a1a34'); g.globalAlpha = 0.25; f(g, mx + 4, 16, 4, 34, '#fff'); g.globalAlpha = 1; } f(g, 0, HZ - 6, SW, 6, '#4a1630'); f(g, 0, HZ - 6, SW, 1, '#d8b04a');
      f(g, 0, 0, 18, HZ, '#8a1f2a'); f(g, SW - 18, 0, 18, HZ, '#8a1f2a'); for (let k = 0; k < 18; k += 4) { f(g, k, 0, 2, HZ, '#6a1220'); f(g, SW - 18 + k, 0, 2, HZ, '#6a1220'); }
      f(g, 0, 0, SW, 6, '#6a1220'); for (let k = 0; k < SW; k += 12) disc(g, k + 6, 6, 5, '#6a1220');
      { let y = HZ; for (let j = 0; y < SH; j++) { const h = 5 + j * 2, w = 14 + j * 4, off = (j % 2) * w / 2; for (let x = -w + off; x < SW; x += w) { g.fillStyle = ((x - off) / w + j) % 2 ? '#b07a3a' : '#c48c48'; g.fillRect(Math.round(x), y, Math.ceil(w), h); f(g, x, y, 1, h, '#9a6630'); } f(g, 0, y, SW, 1, '#d8a860'); y += h; } }
      const bx = 128, by = 14; f(g, bx, 0, 1, 7, '#888'); disc(g, bx, by, 8, '#cfd6e0'); for (let k = 0; k < 18; k++) { const a = k * 0.9 + s * 1.2; f(g, bx + Math.cos(a) * 6 | 0, by + Math.sin(a * 1.3) * 6 | 0, 2, 2, (k + Math.floor(s * 6)) % 3 ? '#fff' : '#9ad'); }
      for (let k = 0; k < 40; k++) { const a = k * 2.399 + s * (et === 'attente' ? 0.3 : 0.8), r = 30 + (k * 17) % 110; const x = bx + Math.cos(a) * r * 1.6, y = 40 + Math.sin(a) * r * 0.55 + 30; if (x > 0 && x < SW && y > 0 && y < SH) f(g, x, y, 2, 1, ['#fff', '#ffd6e8', '#ffe9a8'][k % 3]); }
      const cx = et === 'solo' ? 128 + Math.sin(se * 0.9) * 40 : 128;
      g.globalAlpha = et === 'attente' ? 0.12 : 0.2; g.fillStyle = '#fff4d0'; g.beginPath(); g.moveTo(cx - 6, 0); g.lineTo(cx + 6, 0); g.lineTo(cx + 40, Y + 33); g.lineTo(cx - 40, Y + 33); g.fill();
      g.globalAlpha = 0.28; g.fillStyle = '#fff4d0'; g.beginPath(); g.ellipse(cx, Y + 33, 40, 8, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
      const hero = PALS[perso || 'glace'], hid = perso || 'glace', sc2 = 2;
      const ombre = (x) => { g.globalAlpha = 0.3; g.fillStyle = '#000'; g.beginPath(); g.ellipse(x + 12, Y + 33, 11, 3, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1; };
      const meiss = (dir, fr, x, y) => { ombre(x); drawChar(g, MPAL, dir, fr, x, y, sc2, 'boucles'); };
      const elle = (dir, fr, x, y) => { ombre(x); drawChar(g, hero, dir, fr, x, y, sc2, hid); };
      const SPIN = ['down', 'right', 'up', 'left'];
      if (et === 'attente') { const sw = Math.sin(s * 2) * 1.5; meiss(Math.floor(s / 3) % 2 ? 'down' : 'left', 0, 140 + sw, Y); elle('right', 0, 70, Y);
        if (Math.floor(s * 1.5) % 4 === 0) pattern(g, HEART, 152, Y - 12, { x: '#ff6fa8' }, 1); }
      else if (et === 'duo') { const ph = Math.floor(beat / 8) % 5, b = beat % 8, fr = Math.floor(beat * 2) % 2, hop = Math.abs(Math.sin(beat * Math.PI)) * 3;
        let ex = 112, mx = 136, ed = 'right', md = 'left', ey = Y, my = Y;
        if (ph === 0) { const o = Math.sin(beat * Math.PI / 2) * 10; ex += o; mx += o; ey -= hop; my -= hop; }
        else if (ph === 1) { ed = SPIN[Math.floor(beat * 2) % 4]; ex = 116; ey -= hop * 1.5; my -= hop * 0.5; }
        else if (ph === 2) { ex = 118 - Math.sin(b / 8 * Math.PI) * 4; mx = 132 + Math.sin(b / 8 * Math.PI) * 2; ey -= hop * 0.5; my -= hop * 0.5; for (let k = 0; k < 5; k++) pattern(g, HEART, 120 + ((k * 13 + se * 20) % 26), 86 - ((se * 22 + k * 12) % 50), { x: ['#ff6fa8', '#ffd65a', '#ff3a6a'][k % 3] }, 1); }
        else if (ph === 3) { const a = beat * Math.PI / 4; ex = 124 + Math.cos(a) * 22; mx = 124 - Math.cos(a) * 22; ey = Y - Math.sin(a) * 4; my = Y + Math.sin(a) * 4; ed = ex < mx ? 'right' : 'left'; md = ex < mx ? 'left' : 'right'; }
        else { const dip = Math.min(1, b / 3) * (b < 6 ? 1 : (8 - b) / 2); ex = 114 + dip * 6; ey = Y + dip * 5; mx = 134; my = Y - dip * 2; if (dip > 0.8) pattern(g, HEART, 128, Y - 18, { x: '#ff3a6a' }, 2); }
        if (ex > mx) { meiss(md, fr, mx, my); elle(ed, fr, ex, ey); } else { elle(ed, fr, ex, ey); meiss(md, fr, mx, my); }
        if (ph !== 3) f(g, Math.min(ex, mx) + 22, Math.min(ey, my) + 18, Math.abs(mx - ex) - 18 > 0 ? Math.abs(mx - ex) - 18 : 0, 2, hero.s);
        for (let k = 0; k < 4; k++) { const nx = (k * 67 + se * 35) % SW, ny = 70 - ((se * 18 + k * 20) % 50); g.fillStyle = '#ffe9a8'; g.font = '8px monospace'; g.fillText(k % 2 ? '♪' : '♫', nx, ny); } }
      else { const ph = Math.floor(beat / 4) % 4, fr = Math.floor(beat * 2) % 2; let md = 'down', my = Y - Math.abs(Math.sin(beat * Math.PI)) * 4;
        if (ph === 1) md = SPIN[Math.floor(beat * 3) % 4]; else if (ph === 2) { md = Math.floor(beat) % 2 ? 'left' : 'right'; my = Y - Math.abs(Math.sin(beat * Math.PI)) * 8; } else if (ph === 3) md = Math.floor(beat * 2) % 2 ? 'left' : 'right';
        meiss(md, fr, cx - 12, my); elle('right', 0, 30, Y + 6); if (Math.floor(se) % 3 === 0) pattern(g, HEART, 40, Y - 8, { x: '#ff6fa8' }, 1);
        g.fillStyle = '#ffe9a8'; g.font = '8px monospace'; for (let k = 0; k < 3; k++) g.fillText('♪', (cx - 20 + k * 18 + se * 10) % SW, 70 - ((se * 20 + k * 15) % 40)); }
      g.fillStyle = '#fff'; g.font = '6px monospace'; g.textAlign = 'center'; if (et !== 'duo') g.fillText((C.salleDanse && C.salleDanse.perso) || C.auteur, et === 'solo' ? cx : 152, Y + 42); g.textAlign = 'left';
    } else if (scene.id === 'cinema') {
      g.fillStyle = '#1a0608'; g.fillRect(0, 0, SW, SH); f(g, 0, 0, 22, SH, '#5a0f18'); f(g, SW - 22, 0, 22, SH, '#5a0f18'); for (let k = 0; k < 22; k += 4) { f(g, k, 0, 2, SH, '#3a0a10'); f(g, SW - 22 + k, 0, 2, SH, '#3a0a10'); }
      const X = 30, Y = 8, Wd = 196, Hd = 84; f(g, X - 2, Y - 2, Wd + 4, Hd + 4, '#222');
      const ba = scene.ba;
      if (ba) { const v = ba.v, ts = (t - ba.ct) / 1000;
        g.fillStyle = '#000'; g.fillRect(X, Y, Wd, Hd);
        if (v === 'horloge') { g.fillStyle = '#ff2a2a'; g.font = 'bold 28px monospace'; g.textAlign = 'center'; if (Math.floor(ts * 2) % 2 === 0 || ts > 1.5) g.fillText('22:36', X + Wd / 2, Y + 54); }
        if (v === 'rue' || v === 'silhouette' || v === 'double') { for (let k = 0; k < 6; k++) { const bx = X + k * 34, bh = 30 + (k * 17) % 30; f(g, bx, Y + Hd - bh, 30, bh, '#10141c'); for (let w = 0; w < 4; w++) if ((k + w) % 3) f(g, bx + 5 + (w % 2) * 12, Y + Hd - bh + 6 + (w >> 1) * 10, 5, 4, '#3a3420'); }
          f(g, X + 40, Y + 20, 2, 64, '#333'); disc(g, X + 41, Y + 20, 4, '#ffe38a'); g.globalAlpha = 0.15; g.fillStyle = '#ffe38a'; g.beginPath(); g.moveTo(X + 41, Y + 20); g.lineTo(X + 10, Y + Hd); g.lineTo(X + 72, Y + Hd); g.fill(); g.globalAlpha = 1;
          for (let k = 0; k < 40; k++) { const rx = X + ((k * 47 + ts * 90) % Wd), ry = Y + ((k * 31 + ts * 160) % Hd); f(g, rx, ry, 1, 3, '#7a8aa0'); }
          if (v === 'rue') { const rx2 = X + ((ts * 30) % (Wd + 20)) - 10; f(g, rx2, Y + Hd - 5, 8, 4, '#555'); f(g, rx2 - 4, Y + Hd - 4, 4, 1, '#555'); f(g, rx2 + 7, Y + Hd - 5, 1, 1, '#f22'); }
          if (v === 'silhouette' || v === 'double') { const sx = X + 120 - (v === 'double' ? 20 : 0); f(g, sx, Y + 40, 10, 34, '#000'); disc(g, sx + 5, Y + 36, 6, '#000'); f(g, sx + 1, Y + 32, 9, 14, '#000');
            if (v === 'double') { g.globalAlpha = 0.5 + Math.sin(ts * 6) * 0.3; f(g, sx + 40, Y + 40, 10, 34, '#4a0f18'); disc(g, sx + 45, Y + 36, 6, '#4a0f18'); g.globalAlpha = 1; } } }
        if (v === 'yeux') { for (let k = 0; k < 9; k++) { const ex = X + 14 + ((k * 61) % (Wd - 30)), ey = Y + 10 + ((k * 37) % (Hd - 20)), on = Math.sin(ts * 3 + k) > -0.3; if (on) { f(g, ex, ey, 3, 2, '#ff2a2a'); f(g, ex + 6, ey, 3, 2, '#ff2a2a'); } } }
        if (v === 'tunnel') { for (let k = 6; k > 0; k--) { const r = k * 14 + (ts * 10) % 14; g.strokeStyle = `rgba(120,90,60,${0.15 + 0.1 * (6 - k)})`; g.lineWidth = 3; g.beginPath(); g.arc(X + Wd / 2, Y + Hd / 2 + 10, r, Math.PI, 0); g.stroke(); } for (let k = 0; k < 5; k++) { const rx3 = X + Wd / 2 - 30 + ((ts * 25 + k * 13) % 60); f(g, rx3, Y + Hd - 8, 6, 3, '#777'); } disc(g, X + Wd / 2, Y + Hd / 2 + 8, 5, '#ffd65a'); }
        if (v === 'citation' || v === 'titre' || v === 'fin') { g.fillStyle = '#111'; g.fillRect(X, Y, Wd, Hd); g.fillStyle = v === 'fin' ? '#ffd65a' : '#fff'; g.font = 'bold 12px monospace'; g.textAlign = 'center'; g.fillText(v === 'fin' ? "L'HOTISTE" : v === 'titre' ? "L'HOTISTE" : '« … »', X + Wd / 2, Y + 48); }
        if (v === 'affiche') { g.fillStyle = '#0a0a0a'; g.fillRect(X, Y, Wd, Hd); }
        g.textAlign = 'left';
      } else if (scene.film && (t - scene.film.t0) < 60000) { g.fillStyle = '#1c2a4a'; g.fillRect(X, Y, Wd, Hd); disc(g, X + Wd / 2, Y + 34, 14, '#e8e8f0'); f(g, X + Wd / 2 - 12, Y + 44, 24, 30, '#e8e8f0'); f(g, X + Wd / 2 - 6, Y + 30, 3, 3, '#222'); f(g, X + Wd / 2 + 3, Y + 30, 3, 3, '#222');
        g.fillStyle = '#fff'; g.font = 'bold 9px monospace'; g.textAlign = 'center'; g.fillText(scene.film.fm.titre.toUpperCase(), X + Wd / 2, Y + 16); g.textAlign = 'left'; }
      else { g.fillStyle = '#e8e0d0'; g.fillRect(X, Y, Wd, Hd); g.fillStyle = '#8a1f2a'; g.font = 'bold 10px monospace'; g.textAlign = 'center'; g.fillText('CINÉMA DE RATVILLE', X + Wd / 2, Y + 40); g.font = '7px monospace'; g.fillText('🍿 choisis ton film', X + Wd / 2, Y + 56); g.textAlign = 'left'; }
      for (let r = 0; r < 4; r++) for (let k = 0; k < 12; k++) { const sx = 8 + k * 21 + (r % 2) * 6, sy = 100 + r * 12; f(g, sx, sy, 17, 10, '#8a1f2a'); f(g, sx, sy, 17, 3, '#a8323e'); if ((k * 7 + r * 3) % 5 === 0) { disc(g, sx + 8, sy - 3, 4, '#120406'); } }
      f(g, 128, 94, 16, 10, '#d8342c'); f(g, 130, 90, 12, 5, '#fff7d0');
    } else {
      g.fillStyle = '#0b0614'; g.fillRect(0, 0, SW, SH); const beat = Math.floor(s * 2), cols = ['#ff4fa3', '#5ad1ff', '#ffd65a', '#b98aff'];
      for (let k = 0; k < 30; k++) { const a = k * 0.6 + s * 0.8, x = 128 + Math.cos(a) * (60 + k * 3), y = 40 + Math.sin(a) * 30; f(g, x, y, 2, 2, cols[k % 4]); }
      f(g, 0, 70, SW, 74, '#120a1c'); for (let j = 0; j < 6; j++) for (let i = 0; i < 16; i++) { const on = (i + j + beat) % 4; g.fillStyle = on === 0 ? cols[(i + beat) % 4] : '#1e1430'; g.fillRect(i * 16 + 1, 72 + j * 12, 14, 10); }
      g.fillStyle = '#ff4fa3'; g.font = 'bold 12px monospace'; g.textAlign = 'center'; if (beat % 4 !== 3) g.fillText('LE 22H36', 64, 22); g.fillStyle = '#5ad1ff'; g.font = '7px monospace'; g.fillText('CLUB', 64, 31);
      disc(g, 128, 12, 7, '#ccc'); for (let k = 0; k < 10; k++) f(g, 122 + (k * 5 + beat) % 12, 6 + (k * 3) % 12, 1, 1, '#fff'); f(g, 127, 0, 1, 5, '#888');
      g.globalAlpha = 0.25; for (let k = 0; k < 4; k++) { g.strokeStyle = cols[k]; g.lineWidth = 1; g.beginPath(); g.moveTo(190, 44); g.lineTo((k * 70 + s * 60) % SW, SH); g.stroke(); } g.globalAlpha = 1;
      f(g, 172, 40, 48, 16, '#2a1a3a'); f(g, 174, 42, 44, 3, '#ff4fa3'); pattern(g, ANIM.rat, 186, 30 + (beat % 2), APAL, 2); f(g, 192, 27 + (beat % 2), 8, 2, '#222'); g.fillStyle = '#fff'; g.font = '6px monospace'; g.fillText('DJ RATOUNET', 196, 64);
      for (let k = 0; k < 12; k++) { const x = 10 + k * 21, y = 100 + (k % 3) * 8, bob = Math.abs(Math.sin(s * 4 + k)) * 3; f(g, x, y - bob, 6, 10, '#05030a'); f(g, x + 1, y - 4 - bob, 4, 4, '#05030a'); if (k % 2) f(g, x + 5, y - 9 - bob, 1, 5, '#05030a'); }
      const dance = scene.danse, fr = dance ? Math.floor(s * 4) % 2 : 0, jump = dance ? Math.abs(Math.sin(s * 8)) * 4 : 0;
      drawChar(g, PALS[perso || 'glace'], dance ? (Math.floor(s * 2) % 2 ? 'left' : 'right') : 'right', fr, 92, 86 - jump, 2, perso || 'glace');
      const ePal = { h: '#3b2219', b: '#3b2219', s: '#e8b88a', e: '#222', m: '#a0483a', j: '#1a1a1a', w: '#ff4fa3', p: '#2a2a5a', k: '#111' };
      drawChar(g, ePal, 'left', dance ? fr : 0, 140, 86 - (dance ? Math.abs(Math.sin(s * 8 + 1)) * 3 : 0), 2);
      g.fillStyle = '#fff'; g.font = '6px monospace'; g.fillText('Ethan', 152, 124);
      if (dance) for (let k = 0; k < 6; k++) pattern(g, HEART, 90 + ((k * 23 + s * 30) % 40), 84 - ((s * 25 + k * 15) % 60), { x: cols[k % 4] }, 1);
    }
  }
  function blindInline(el, pg, onWin) {
    el.innerHTML = `<div class="mj"><div class="ptitle">${esc(pg.titre || 'Blind test')}</div><div class="cons">${esc(pg.consigne || '')}</div><div class="bt-zone"><div class="bt-platine">🎧</div><button class="pbtn pink" id="bt-go">▶ Lancer le blind test</button></div><div class="res" id="bt-res"></div></div>`;
    const zone = el.querySelector('.bt-zone'); let a = null, dead = false;
    const stopA = () => { if (a) { a.pause(); a = null; setBgm(true); } };
    const go = () => {
      zone.innerHTML = '<div class="riddle-q">⏳ Je prépare les vinyles…</div>';
      const items = (C.bandeSon || []).filter(x => x.src && !x.pasBlindTest && x.id !== C.musiqueFond);
      Promise.all(items.map(pi => fichierDispo(pi.src).then(u => u ? Object.assign({ u }, pi) : null))).then(list => {
        if (dead) return; const ok = list.filter(Boolean);
        if (ok.length < 2) { zone.innerHTML = `<div class="riddle-q">${items.some(x => verrou(x.src)) ? `🔒 Les chansons se débloquent ${DATE1}.` : 'Les chansons arrivent bientôt 🎵'}</div>`; return; }
        const rounds = ok.slice().sort(() => Math.random() - 0.5).slice(0, Math.min(5, ok.length)), goal = Math.min(pg.objectif || 4, rounds.length); let i = 0, score = 0;
        const show = () => {
          stopA(); if (dead) return;
          if (i >= rounds.length) { const win = score >= goal; if (win) { ach('blindtest'); onWin(); } sfx(win ? 'success' : 'error');
            zone.innerHTML = `<div class="bt-platine">${win ? '🏆' : '🎧'}</div><div class="riddle-q">${score}/${rounds.length} · ${win ? 'Oreille d\'or ! Tu connais nos sons par cœur 🎶' : `Presque ! Il en faut ${goal} sur ${rounds.length}. Réessaie 🎶`}</div><button class="pbtn pink" id="bt-go">🔁 Rejouer</button>`;
            zone.querySelector('#bt-go').onclick = go; return; }
          const good = rounds[i]; const opts = [good].concat(ok.filter(x => x !== good).sort(() => Math.random() - 0.5).slice(0, 3)).sort(() => Math.random() - 0.5);
          a = new Audio(good.u); a.volume = Math.max(0.25, R().mus / 100); setBgm(false); a.addEventListener('loadedmetadata', () => { try { a.currentTime = Math.min(30, (a.duration || 60) * 0.3); } catch (e) {} if (!dead) a.play().catch(() => {}); }, { once: true });
          zone.innerHTML = `<div class="bt-platine tourne">💿</div><div class="riddle-q">Extrait ${i + 1}/${rounds.length} · c'est quoi ce son ? 🎶</div><div class="qchoix bt">${opts.map((o, k) => `<button class="pbtn" data-k="${k}">${esc(o.titre)}<small>${esc(o.artiste || '')}</small></button>`).join('')}</div><div class="riddle-msg" id="bt-msg"></div>`;
          zone.querySelectorAll('.qchoix button').forEach(b => b.onclick = () => { const o = opts[+b.dataset.k], g = o === good; if (g) score++; sfx(g ? 'coin' : 'error');
            zone.querySelectorAll('.qchoix button').forEach(x => { x.disabled = true; if (opts[+x.dataset.k] === good) x.classList.add('pink'); }); zone.querySelector('#bt-msg').textContent = g ? '✅ Évidemment !' : `❌ C'était ${good.titre}`; setTimeout(() => { i++; show(); }, 1400); });
        };
        show();
      });
    };
    el.querySelector('#bt-go').onclick = go;
    return { destroy() { dead = true; stopA(); } };
  }
  function blindTest() {
    const items = (C.bandeSon || []).filter(x => x.src && !x.pasBlindTest && x.id !== C.musiqueFond);
    Promise.all(items.map(pi => fichierDispo(pi.src).then(u => u ? Object.assign({ u }, pi) : null))).then(list => {
      const ok = list.filter(Boolean);
      if (ok.length < 2) { openModal(`<h2>🎧 Blind test</h2><div class="riddle-q">${items.some(x => verrou(x.src)) ? `🔒 Les chansons du blind test se débloquent ${DATE1}. Reviens à ce moment-là 🎵` : `Il faut au moins 2 chansons pour jouer… ${C.auteur} les ajoute bientôt 🎵`}</div>${DEV.on ? `<div class="riddle-dev">🛠️ dossier musiques/fond/ : ${esc(items.map(x => x.src.split('/').pop()).join(', '))}</div>` : ''}<div class="row"><button class="pbtn" id="bt-x">OK</button></div>`); $('#bt-x').onclick = closeModal; return; }
      if (scAudio) scAudio.pause();
      const rounds = ok.slice().sort(() => Math.random() - 0.5).slice(0, Math.min(5, ok.length)); let i = 0, score = 0, a = null;
      const end = () => { if (a) a.pause(); if (scAudio) scAudio.play().catch(() => {}); };
      const show = () => {
        if (a) a.pause();
        if (i >= rounds.length) { const win = score >= Math.ceil(rounds.length * 0.8); if (win) ach('blindtest'); sfx(win ? 'success' : 'coin');
          openModal(`<h2>🎧 ${score}/${rounds.length}</h2><div class="riddle-q">${win ? 'Oreille d\'or 🎧 Tu connais nos sons par cœur.' : 'Pas mal ! Réécoute nos sons et reviens.'}</div><div class="row"><button class="pbtn pink" id="bt-re">Rejouer</button><button class="pbtn" id="bt-x">Fermer</button></div>`);
          $('#bt-re').onclick = blindTest; $('#bt-x').onclick = () => { closeModal(); end(); }; return; }
        const good = rounds[i]; const opts = [good].concat(ok.filter(x => x !== good).sort(() => Math.random() - 0.5).slice(0, 3)).sort(() => Math.random() - 0.5);
        a = new Audio(good.u); a.volume = Math.max(0.2, R().mus / 100); a.addEventListener('loadedmetadata', () => { try { a.currentTime = Math.min(30, (a.duration || 60) * 0.3); } catch (e) {} a.play().catch(() => {}); }, { once: true });
        openModal(`<h2>🎧 Blind test · ${i + 1}/${rounds.length}</h2><div class="riddle-q">C'est quoi ce son ? 🎶</div><div class="qchoix bt">${opts.map((o, k) => `<button class="pbtn" data-k="${k}">${esc(o.titre)}<small>${esc(o.artiste || '')}</small></button>`).join('')}</div><div class="riddle-msg" id="bt-msg"></div>`);
        document.querySelectorAll('.qchoix button').forEach(b => b.onclick = () => { const o = opts[+b.dataset.k], g = o === good; if (g) score++; sfx(g ? 'coin' : 'error');
          document.querySelectorAll('.qchoix button').forEach(x => { x.disabled = true; if (opts[+x.dataset.k] === good) x.classList.add('pink'); }); $('#bt-msg').textContent = g ? '✅ Évidemment !' : `❌ C'était ${good.titre}`; setTimeout(() => { i++; show(); }, 1400); });
      };
      show();
      const obs = setInterval(() => { if (!modalOpen()) { clearInterval(obs); end(); } }, 400);
    });
  }

  /* ================= CARTES POKÉMON ================= */
  function carteSrc(c) {
    if (c.maison) { const go = () => { const pg = (caseOf(c.maison).pages || []).find(x => x.type === 'carte' && x.id === c.id); return pg && pg.src ? pg.src : Promise.reject(Error('pas encore')); };
      return COF && !COF.pret(c.maison) ? COF.ouvrir(c.maison).then(go) : Promise.resolve().then(go); }
    return resolveSrc(c.src);
  }
  const carteDos = (c) => `<div class="carte-dos"><div class="cd-logo">🃏</div><b>${esc(c.nom)}</b><span>🔒 Ta carte est bien dans ta collection.<br>Elle se révélera ${DATE1} ✨</span></div>`;
  function montrerCarte(c, nouvelle) {
    openModal(`<h2>🃏 ${nouvelle ? 'Nouvelle carte !' : esc(c.nom)}</h2><div class="carte-big"><div class="carte-shine"></div></div>${nouvelle ? `<div class="riddle-q">Carte « ${esc(c.nom)} » ajoutée à ta collection (${Object.keys(save.cartes).length}/${C.cartes.length}) · regarde dans ton sac 🎒</div>` : ''}<div class="row"><button class="pbtn pink" id="ca-x">Trop bien</button></div>`);
    const box = document.querySelector('.carte-big');
    carteSrc(c).then(u => { const im = new Image(); im.src = u; im.alt = c.nom; box.prepend(im); }, () => box.insertAdjacentHTML('afterbegin', carteDos(c)));
    $('#ca-x').onclick = closeModal;
  }
  function trouverCarte(id, intro) {
    const c = (C.cartes || []).find(x => x.id === id); if (!c || save.cartes[id]) return false;
    save.cartes[id] = Date.now(); persist(); sfx('success');
    const show = () => { montrerCarte(c, true); checkCartes(); };
    if (intro) say(intro, show); else show();
    return true;
  }
  function checkCartes() { if (C.cartes && C.cartes.every(c => save.cartes[c.id])) ach('cartes'); }

  /* ================= BÂTIMENTS ================= */
  function entrerBldg(id) {
    if (id === 'musee') openMusee();
    else if (id === 'concert' || id === 'club' || id === 'cinema' || id === 'danse') openScene(id);
    else if (id === 'cheval') jeuForain('cheval');
    else if (id === 'carabine') jeuForain('carabine');
  }
  function standBouffe(k) {
    const st = C.fete && C.fete.bouffe && C.fete.bouffe[k]; if (!st) return; sfx('coin');
    const l = [String(st.ligne).replace(/\{auteur\}/g, C.auteur)];
    if (st.carte && !save.cartes[st.carte]) say(l, () => trouverCarte(st.carte)); else say(l);
    bubbles.push({ who: P, e: ['🍭', '🥨', '🍎', '🥞'][k % 4], t: 90 });
  }

  /* ================= FÊTE FORAINE : course de chevaux & carabine ================= */
  function jeuForain(kind) {
    const cheval = kind === 'cheval';
    openModal(`<h2>${cheval ? '🏇 Course de chevaux' : '🎯 Carabine'}</h2>
      <div class="riddle-q" id="jf-msg">${cheval ? 'Appuie sur <b>Espace</b> (ou clique) quand la balle passe sur une couleur : 🟡 = 3, 🔴 = 2, 🔵 = 1. Ton cheval est le rose. Premier à l\'arrivée !' : 'Vise avec la souris (ou les flèches) et tire avec un clic (ou Espace). 12 balles, il faut toucher 8 cibles !'}</div>
      <canvas id="jf-cv" width="480" height="270" class="jf-cv"></canvas>
      <div class="row"><button class="pbtn pink" id="jf-go">${cheval ? 'Lancer la balle' : 'Tirer'}</button><button class="pbtn" id="jf-x">Quitter</button></div>`);
    const cv2 = $('#jf-cv'), g = cv2.getContext('2d'); g.imageSmoothingEnabled = false;
    let fini = false, raf = 0; const t0 = performance.now();
    const stop = () => { fini = true; cancelAnimationFrame(raf); window.removeEventListener('keydown', key, true); };
    $('#jf-x').onclick = () => { stop(); closeModal(); };
    const watch = setInterval(() => { if (!modalOpen() || !$('#jf-cv')) { clearInterval(watch); stop(); } }, 300);
    const gagne = () => {
      stop(); clearInterval(watch); sfx('success'); save.fete[kind] = Date.now(); persist();
      closeModal();
      if (cheval) { if (!save.sharkai) say(['Le forain : Bravo championne ! 🏇 Premier cheval arrivé… tu gagnes LA GROSSE PELUCHE !'], () => gagnerSharkai()); else { toast('🎉 Encore gagné ! Sharkai est fière de toi 🦈'); setTimeout(() => montrerSharkai(false), 350); } }
      else if (!save.cartes['sortie2farfadet']) say(['Le forain : Dans le mille ! 🎯 Le lot de la carabine, c\'est… une carte Pokémon rare !'], () => trouverCarte('sortie2farfadet'));
      else toast('🎯 Encore dans le mille ! Tireuse d\'élite.');
    };
    const perdu = (txt) => { stop(); sfx('error'); $('#jf-msg').innerHTML = txt; const b = $('#jf-go'); b.textContent = 'Rejouer'; b.onclick = () => jeuForain(kind); };
    let key;
    if (cheval) {
      const lanes = [{ c: '#ff7eb6', p: 0, nom: 'Toi' }, { c: '#8a5a32', p: 0 }, { c: '#f2f2f2', p: 0 }, { c: '#222', p: 0 }];
      let cool = 0, ballX = 0, lastAI = performance.now(), flash = null;
      const zones = [[0, .2, 1], [.2, .32, 2], [.32, .4, 3], [.4, .6, 1], [.6, .68, 3], [.68, .8, 2], [.8, 1, 1]];
      const lancer = () => { if (fini || performance.now() < cool) return; cool = performance.now() + 450; const z = zones.find(([a, b]) => ballX >= a && ballX < b); const pts = z ? z[2] : 0; lanes[0].p += pts * 3.2; flash = { pts, t: performance.now() }; sfx(pts === 3 ? 'success' : 'coin'); };
      key = (e) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); e.stopPropagation(); lancer(); } };
      window.addEventListener('keydown', key, true); $('#jf-go').onclick = lancer; cv2.onclick = lancer;
      const loop = (now) => { if (fini) return; const s = (now - t0) / 1000; ballX = (Math.sin(s * 3.1) + 1) / 2;
        if (now - lastAI > 650) { lastAI = now; for (let k = 1; k < 4; k++) lanes[k].p += [0, 1, 1, 2, 2, 3][Math.random() * 6 | 0] * 2.1; }
        g.fillStyle = '#2f7d4e'; g.fillRect(0, 0, 480, 270); g.fillStyle = '#3f8f4a'; for (let k = 0; k < 4; k++) g.fillRect(0, 20 + k * 44, 480, 40);
        g.fillStyle = '#fff'; for (let y = 20; y < 196; y += 8) g.fillRect(440, y, 4, 4);
        lanes.forEach((l, k) => { const x = 20 + Math.min(100, l.p) * 4.1, y = 28 + k * 44, bob = Math.abs(Math.sin(s * 10 + k)) * 3; g.fillStyle = l.c; g.fillRect(x, y + 8 - bob, 26, 12); g.fillRect(x + 22, y - bob, 8, 12); g.fillRect(x + 2, y + 20 - bob, 3, 8); g.fillRect(x + 20, y + 20 - bob, 3, 8); g.fillStyle = '#222'; g.fillRect(x + 26, y + 2 - bob, 2, 2);
          if (k === 0) { g.fillStyle = '#ffd65a'; g.fillRect(x + 8, y + 2 - bob, 8, 6); g.font = '10px monospace'; g.fillStyle = '#fff'; g.fillText('TOI', x - 2, y - 2); } });
        g.fillStyle = '#4a3328'; g.fillRect(0, 200, 480, 70); zones.forEach(([a, b, p]) => { g.fillStyle = p === 3 ? '#ffd65a' : p === 2 ? '#e0435a' : '#5b8fd6'; g.fillRect(20 + a * 440, 220, (b - a) * 440 - 2, 30); });
        disc(g, 20 + ballX * 440, 235, 8, '#fff'); disc(g, 18 + ballX * 440, 233, 3, '#ddd');
        if (flash && now - flash.t < 600) { g.font = 'bold 22px monospace'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText('+' + flash.pts, 240, 214); g.textAlign = 'left'; }
        const win = lanes.findIndex(l => l.p >= 100);
        if (win === 0) { gagne(); return; } if (win > 0) { perdu('Le cheval ' + ['', 'marron', 'blanc', 'noir'][win] + ' a gagné 😤 Allez, une revanche !'); return; }
        raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    } else {
      let mx = 240, my = 130, balles = 12, touche = 0, shots = []; const keys2 = {};
      const cibles = []; for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) cibles.push({ r, x: k * 90 + r * 30, hit: 0 });
      const tirer = () => { if (fini || balles <= 0) return; balles--; sfx('bump'); shots.push({ x: mx, y: my, t: performance.now() });
        const c = cibles.find(c => !c.hit && Math.abs(((c.x % 540) - 30) + 14 - mx) < 16 && Math.abs(40 + c.r * 70 + 14 - my) < 16);
        if (c) { c.hit = performance.now(); touche++; sfx('coin'); }
        if (touche >= 8) setTimeout(gagne, 300); else if (balles <= 0) setTimeout(() => perdu(`${touche}/8 cibles… presque ! Les forains trichent, c'est connu. Rejoue 🎯`), 300); };
      key = (e) => { const m = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.code]; if (m) { e.preventDefault(); e.stopPropagation(); keys2[e.code] = e.type === 'keydown'; } if (e.type === 'keydown' && (e.code === 'Space' || e.code === 'Enter')) { e.preventDefault(); e.stopPropagation(); tirer(); } };
      window.addEventListener('keydown', key, true); window.addEventListener('keyup', key, true);
      cv2.onmousemove = (e) => { const r = cv2.getBoundingClientRect(); mx = (e.clientX - r.left) * 480 / r.width; my = (e.clientY - r.top) * 270 / r.height; };
      cv2.onclick = (e) => { cv2.onmousemove(e); tirer(); }; $('#jf-go').onclick = tirer; cv2.style.cursor = 'none';
      const loop = (now) => { if (fini) return; const s = (now - t0) / 1000;
        if (keys2.ArrowLeft) mx -= 5; if (keys2.ArrowRight) mx += 5; if (keys2.ArrowUp) my -= 5; if (keys2.ArrowDown) my += 5; mx = Math.max(0, Math.min(480, mx)); my = Math.max(0, Math.min(270, my));
        g.fillStyle = '#2a1a3a'; g.fillRect(0, 0, 480, 270); for (let k = 0; k < 480; k += 30) { g.fillStyle = (k / 30) % 2 ? '#e0435a' : '#fff'; g.fillRect(k, 0, 30, 14); }
        cibles.forEach(c => { c.x += (c.r % 2 ? -1 : 1) * (1.1 + c.r * 0.45); if (c.x < 0) c.x += 540; const x = ((c.x % 540) + 540) % 540 - 30, y = 40 + c.r * 70; g.fillStyle = '#5a3a22'; g.fillRect(0, y + 30, 480, 4);
          if (c.hit) { if (now - c.hit < 400) { g.fillStyle = '#ffd65a'; g.font = 'bold 16px monospace'; g.fillText('PAF', x, y + 20); } return; }
          if (c.r === 1) { g.fillStyle = '#9a9aa8'; g.fillRect(x + 2, y + 10, 22, 12); g.fillRect(x + 18, y + 6, 10, 10); g.fillStyle = '#f2a6c4'; g.fillRect(x + 20, y + 4, 4, 4); g.fillRect(x, y + 14, 4, 2); g.fillStyle = '#222'; g.fillRect(x + 24, y + 9, 2, 2); }
          else { g.fillStyle = '#ffd65a'; g.fillRect(x + 4, y + 10, 20, 14); g.fillRect(x + 16, y + 2, 10, 10); g.fillStyle = '#f08a2a'; g.fillRect(x + 26, y + 6, 5, 3); g.fillStyle = '#222'; g.fillRect(x + 21, y + 5, 2, 2); } });
        shots.forEach(sh => { if (now - sh.t < 200) { g.fillStyle = '#fff'; g.fillRect(sh.x - 2, sh.y - 2, 4, 4); } });
        g.strokeStyle = '#ff3d7f'; g.lineWidth = 2; g.beginPath(); g.arc(mx, my, 12, 0, 6.283); g.moveTo(mx - 18, my); g.lineTo(mx + 18, my); g.moveTo(mx, my - 18); g.lineTo(mx, my + 18); g.stroke();
        g.fillStyle = '#fff'; g.font = '12px monospace'; g.fillText(`Balles : ${'|'.repeat(balles)}   Touchées : ${touche}/8`, 10, 262);
        raf = requestAnimationFrame(loop); };
      raf = requestAnimationFrame(loop);
    }
  }
  function spawnSharkai() {
    if (npcs.some(n => n.sharkai)) return; const n = { kind: 'shark', name: 'Sharkai', sharkai: true, follow: true, fo: 2, wander: false, home: [0, 0, 0, 0], x: P.x, y: P.y, px: P.px, py: P.py, dir: 'down', moving: false, wait: 0 };
    npcs.push(n);
  }
  function gagnerSharkai() {
    const pe = (C.fete && C.fete.peluche) || { nom: 'Sharkai' }; save.sharkai = Date.now(); persist(); ach('sharkai'); startGlobalFx('feux', 5000);
    setTimeout(() => montrerSharkai(true), 350); // la photo d'abord, elle la ferme, et ENSUITE Sharkai la suit
  }
  function montrerSharkai(nouveau) {
    const pe = (C.fete && C.fete.peluche) || { nom: 'Sharkai' };
    openModal(`<h2>🦈 ${esc(pe.nom)} !</h2><div class="sharkai-photo"></div><div class="riddle-q">${esc(pe.texte || '')}</div><div class="row"><button class="pbtn pink" id="sh-x">Je l'adore 🦈</button></div>`);
    resolveSrc(pe.photo).then(u => { const im = new Image(); im.src = u; im.onerror = () => im.remove(); $('.sharkai-photo') && $('.sharkai-photo').appendChild(im); }, () => { if (verrou(pe.photo) && $('.sharkai-photo')) $('.sharkai-photo').innerHTML = `<div class="riddle-q">🔒 Sa photo se révélera ${DATE1} 📸</div>`; });
    const btn = $('#sh-x'); btn.disabled = true; setTimeout(() => { btn.disabled = false; }, 700); // évite qu'une touche du dialogue la ferme aussitôt
    const suivre = () => { if (nouveau && !npcs.some(n => n.sharkai)) { spawnSharkai(); toast('🦈 Sharkai te suit maintenant !', 3000); } };
    btn.onclick = () => { closeModal(); suivre(); };
    const w = setInterval(() => { if (!modalOpen() || !$('.sharkai-photo')) { clearInterval(w); suivre(); } }, 400);
  }

  // un bouton cliqué ne doit pas garder le focus (sinon Espace le re-clique)
  document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('#hud button, #devpanel button, #dpad button'); if (b) b.blur(); }, true);
  /* ================= PORTE D'ENTRÉE ================= */
  function porte(suite) {
    const P0 = C.porte; if (!P0 || !P0.empreinte || (localStorage.getItem('ratville-porte') === P0.empreinte && (!COF || !COF.musiqueOk || COF.musiqueOk())) || !(window.crypto && crypto.subtle)) return suite();
    const el = $('#porte'), inp = $('#porte-in'), msg = $('#porte-msg'); el.classList.remove('hidden');
    $('#porte-q').textContent = P0.question || 'Mot de passe'; $('#porte-f').textContent = P0.format || '';
    let essais = 0; setTimeout(() => inp.focus(), 100);
    const ok = () => { const v = inp.value.replace(/\D/g, '');
      if (v.length !== 8) { msg.textContent = '8 chiffres : JJMMAAAA (jour, mois, année, tout attaché)'; return; }
      crypto.subtle.digest('SHA-256', new TextEncoder().encode('ratville-porte:' + v)).then(h => {
        const hex = Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join('');
        if (hex === P0.empreinte) { localStorage.setItem('ratville-porte', hex); if (COF && COF.porte) COF.porte(v).then(() => { if (bgAudio && !pisteOk) applyPiste(); }); initAudio(); sfx('success'); el.classList.add('hidden'); suite(); }
        else { essais++; sfx('error'); inp.value = ''; msg.textContent = essais >= 3 ? 'Toujours pas… réfléchis bien : le jour où tout a commencé 🥺 (JJMMAAAA)' : 'Mauvaise date ! 🙈 Rappel : JJMMAAAA, sans espaces'; inp.classList.remove('shake'); void inp.offsetWidth; inp.classList.add('shake'); }
      }); };
    $('#porte-ok').onclick = ok; inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') ok(); };
  }

  /* ================= DÉMARRAGE ================= */
  setupTitle();
  porte(() => { if (wantsDev) devAuth(enableDev); });
  if (save.lastPerso === 'sirene') setTheme('sirene');
  requestAnimationFrame(frame);
  window.RATVILLE = { save: () => save, DEV, paris, todayN, openBook, P, bfs, BILLET, npcs, talk: (n) => talk(n) }; // pour le debug
})();
