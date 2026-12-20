/* RATVILLE · moteur du jeu (pas besoin de toucher, tout le contenu est dans contenu.js) */
(() => {
  'use strict';
  const C = window.CONFIG;
  const COF = window.Coffre || null; // version en ligne (contenu chiffré)
  const T = 16, MW = 64, MH = 56;
  const $ = (s) => document.querySelector(s);
  const SAVE_KEY = 'ratville-save-v1', DEVSET_KEY = 'ratville-dev-v1', DEVAUTH_KEY = 'ratville-dev-auth';
  const NCASES = 26;

  /* ================= SAUVEGARDE ================= */
  const blank = () => ({ opened: {}, solved: {}, sac: [], bons: {}, jeux: {}, fruits: {}, ach: {}, talked: {}, pos: null, georgieHome: false, ratou: 0, son: true, intro: false });
  let save; try { save = Object.assign(blank(), JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { save = blank(); }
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
  const caseOf = (n) => C.cases.find(c => c.n === n) || { n, titre: 'Maison ' + n, pages: [] };

  /* ================= AUDIO ================= */
  let AC = null, master, bgmGain, bgmNext = 0, bgmStep = 0, bgmMuted = false;
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const MEL = [[76, 2], [79, 2], [81, 2], [79, 2], [76, 4], [72, 4], [74, 2], [76, 2], [74, 2], [72, 2], [69, 8],
    [72, 2], [74, 2], [76, 2], [79, 2], [81, 4], [84, 4], [83, 2], [81, 2], [79, 2], [76, 2], [79, 8]];
  const BASS = [48, 45, 41, 43, 48, 45, 41, 43];
  const EIGHTH = 0.24;
  function initAudio() {
    if (AC) return;
    try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    master = AC.createGain(); master.gain.value = save.son ? 1 : 0; master.connect(AC.destination);
    bgmGain = AC.createGain(); bgmGain.gain.value = 0.05; bgmGain.connect(master);
    bgmNext = AC.currentTime + 0.1;
    setInterval(scheduleBgm, 150);
  }
  function tone(f, start, dur, type = 'square', gain = 0.06, dest = master) {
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
  function setBgm(on) { if (!AC) return; bgmMuted = !on; bgmGain.gain.setTargetAtTime(on ? 0.05 : 0, AC.currentTime, 0.3); }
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
  rect(ground, 49, 12, 13, 11, 4);         // Mexique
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
    if (!['flower', 'line'].includes(type)) rect(solid, x, y, w, h, 1);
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
  for (let y = 0; y < MH; y++) { place('bush', 0, y); place('bush', MW - 1, y); }
  for (let x = 0; x < MW; x++) { place('bush', x, 0); place('bush', x, MH - 1); place('bush', x, MH - 2); }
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
  [[50, 13], [60, 13], [51, 21], [59, 20], [57, 15]].forEach(([x, y]) => place('cactus', x, y, 1, 1, true));
  place('taco', 50, 16, 2, 2, true); place('pinata', 59, 16, 1, 2, true); place('sombrero', 52, 20, 1, 1, true);
  // parc
  for (let x = 49; x < 62; x++) { if (x !== 54 && x !== 55) { place('fence', x, 27, 1, 1, true); } place('fence', x, 38, 1, 1, true); }
  for (let y = 28; y < 38; y++) { place('fence', 49, y, 1, 1, true); place('fence', 61, y, 1, 1, true); }
  rect(solid, 54, 38, 2, 1, 0); objs.splice(objs.findIndex(o => o.type === 'fence' && o.x === 54 && o.y === 38), 1); objs.splice(objs.findIndex(o => o.type === 'fence' && o.x === 55 && o.y === 38), 1);
  place('cherry', 51, 29, 2, 2, true); place('pine', 59, 29, 1, 2, true); place('pond', 56, 34, 3, 2, true); rect(ground, 56, 34, 3, 2, 2);
  // Italie
  place('pizza', 50, 44, 2, 2, true); place('fountain', 57, 46, 2, 2, true); place('cherry', 51, 48, 2, 2, true); place('flagIT', 60, 44, 1, 1, true);
  place('yurt', 60, 51, 2, 2, true); for (let j = 51; j < 53; j++) for (let i = 60; i < 62; i++) things[I(i, j)] = { type: 'yurt' };

  // panneaux
  const signs = [
    { x: 3, y: 3, txt: () => [`🐀 ${C.village.toUpperCase()} 🐀`, 'Population : 2 (et Georgie).', 'Les maisons sont mélangées dans le village : à toi de trouver la bonne chaque jour ! Le quartier des réfs est tout à droite →'] },
    { x: 53, y: 7, txt: () => ['⚽ STADE DÉSIRÉ DOUÉ', 'Ici on respecte le PSG et on ne parle pas du score au baby-foot.'] },
    { x: 53, y: 11, txt: () => ['🇲🇽 PEQUEÑO MÉXICO', '¡Bienvenida mi princesa! Attention, il pleut le soir.'] },
    { x: 53, y: 26, txt: () => ['🐾 PARC DES RATS, CHATS, CHIENS & RATONS', 'Interdit aux allergiques (j\'espère que t\'es pas allergique 👀).'] },
    { x: 53, y: 42, txt: () => ['🇮🇹 PICCOLA ITALIA', 'Pizza, pasta, et GORGONZOLAAAA 🤌'] },
  ];
  signs.push({ x: 11, y: 46, txt: () => ['🍎🥭 LE VERGER DE RATVILLE', 'Pommes, litchis et mangues. Oui, en plein hiver. C\'est magique, cherche pas.', 'Approche-toi d\'un arbre et appuie sur Espace pour cueillir.'] });
  signs.forEach(s => { place('sign', s.x, s.y, 1, 1, true); things[I(s.x, s.y)] = { type: 'sign', s }; });

  /* ================= PNJ ================= */
  const npcs = [
    { kind: 'rat', name: 'Ratounet', x: 10, y: 3, home: [3, 1, 44, 2], wander: false, mayor: true },
    { kind: 'dog', name: 'Désiré', x: 56, y: 4, home: [51, 2, 10, 4], lines: 'chien' },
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
  const VPALS = ['#e0435a', '#5b8fd6', '#4fa36b', '#d98a3a', '#8a6ad1', '#3fb0b0', '#f2a6c4', '#ffd65a', '#222', '#fff'];
  const HAIRS = ['#2a1a10', '#3b2219', '#7a4a2e', '#c98a3a', '#f3ead2', '#222', '#9a9aa0', '#d8342c', '#5a3a8a'];
  const SKINS = ['#f6d2b5', '#f2c6a0', '#d9a57a', '#a8704a', '#7a4a2e'];
  (C.villageois || []).forEach((nom, k) => {
    const row = ROWS[k % ROWS.length], sy = row + 5 + (k % 2), sx = 6 + ((k * 13) % 38);
    const palObj = { h: HAIRS[k % HAIRS.length], b: HAIRS[k % HAIRS.length], s: SKINS[(k * 3) % SKINS.length], e: '#222', m: '#a0483a', j: VPALS[k % VPALS.length], w: VPALS[(k + 3) % VPALS.length], p: ['#2a2a5a', '#3a3a3a', '#5a3a22'][k % 3], k: '#222' };
    npcs.push({ kind: 'human', name: nom, x: sx, y: sy, home: [3, row + 5, 43, 2], palObj, villager: true });
  });
  npcs.forEach(n => { n.px = n.x * T; n.py = n.y * T; n.dir = 'down'; n.moving = false; n.wait = 60 + Math.random() * 200; n.flip = false; });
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

  function drawGround() {
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      const g = ground[I(x, y)], px = x * T, py = y * T;
      if (g === 0) { f(m, px, py, T, T, '#eef4f8'); for (let k = 0; k < 3; k++) f(m, px + rnd() * 15, py + rnd() * 15, 1, 1, '#d5e3ee'); if (rnd() < 0.05) f(m, px + 5, py + 9, 2, 1, '#c8d9e6'); }
      else if (g === 1) { f(m, px, py, T, T, '#e6d5b0'); f(m, px, py + 7, T, 1, '#cdb98f'); f(m, px, py + 15, T, 1, '#cdb98f'); f(m, px + ((y % 2) ? 4 : 12), py, 1, 7, '#cdb98f'); f(m, px + ((y % 2) ? 12 : 4), py + 8, 1, 7, '#cdb98f'); }
      else if (g === 2) { f(m, px, py, T, T, '#a9daf2'); f(m, px + 2 + rnd() * 6, py + 4 + rnd() * 8, 5, 1, '#e2f6ff'); }
      else if (g === 3) { f(m, px, py, T, T, (x + y) % 2 ? '#6fbf73' : '#68b86c'); if (rnd() < .3) f(m, px + rnd() * 14, py + rnd() * 14, 1, 2, '#4f9f55'); }
      else if (g === 4) { f(m, px, py, T, T, '#f2d49b'); for (let k = 0; k < 2; k++) f(m, px + rnd() * 15, py + rnd() * 15, 1, 1, '#d9b877'); }
    }
  }
  function drawObj(o) {
    const px = o.x * T, py = o.y * T;
    switch (o.type) {
      case 'pine': f(m, px + 6, py + 25, 4, 7, '#6b4226');
        for (let i = 0; i < 25; i++) { const tier = i / 8 | 0, k = i % 8; const w = Math.min(15, 3 + k * 1.4 + tier * 2) | 0; const x0 = px + 8 - (w >> 1);
          f(m, x0, py + 1 + i, w, 1, k < 2 ? '#ffffff' : '#2f7d4e'); f(m, px + 8, py + 1 + i, w >> 1, 1, k < 2 ? '#e4eef5' : '#256a40'); } break;
      case 'fruit': {
        f(m, px + 13, py + 20, 6, 12, '#7a4a2e'); f(m, px + 12, py + 30, 8, 2, '#5a3a22');
        const leaf = o.fr === 'litchi' ? '#2f6f3e' : o.fr === 'mangue' ? '#3f8f4a' : '#4fa04e';
        disc(m, px + 16, py + 13, 12, shade(leaf, -0.2)); disc(m, px + 15, py + 12, 10, leaf); disc(m, px + 12, py + 8, 4, shade(leaf, 0.2));
        for (let k = 0; k < 5; k++) f(m, px + 7 + rnd() * 16, py + 2 + rnd() * 3, 3, 1, '#fff');
        const spots = [[8, 10], [20, 8], [14, 16], [22, 16], [10, 19], [17, 4]];
        spots.forEach(([sx, sy]) => {
          if (o.fr === 'pomme') { disc(m, px + sx, py + sy, 2, '#d9302f'); f(m, px + sx - 1, py + sy - 1, 1, 1, '#ff8a80'); f(m, px + sx, py + sy - 3, 1, 1, '#5a3a22'); }
          else if (o.fr === 'litchi') { f(m, px + sx - 1, py + sy - 1, 3, 3, '#c2304a'); f(m, px + sx + 2, py + sy, 2, 2, '#d8475e'); f(m, px + sx - 1, py + sy - 1, 1, 1, '#f48a9a'); }
          else { f(m, px + sx - 1, py + sy - 2, 3, 5, '#f5a623'); f(m, px + sx + 1, py + sy - 2, 1, 3, '#e8572a'); f(m, px + sx, py + sy - 3, 1, 1, '#3f8f4a'); }
        });
        break; }
      case 'yurt': disc(m, px + 16, py + 20, 14, '#e8dcc0'); f(m, px + 2, py + 20, 28, 12, '#f3ead2'); f(m, px + 2, py + 20, 28, 2, '#c0392b'); f(m, px + 2, py + 26, 28, 1, '#5ad1ff');
        f(m, px + 12, py + 22, 8, 10, '#c0392b'); f(m, px + 13, py + 23, 6, 9, '#ffd65a'); disc(m, px + 16, py + 6, 3, '#c0392b'); f(m, px + 4, py + 12, 24, 1, '#c99a3a'); f(m, px + 6, py + 4, 20, 3, '#fff'); break;
      case 'cherry': f(m, px + 13, py + 20, 6, 12, '#7a4a2e'); disc(m, px + 16, py + 13, 12, '#e98fb4'); disc(m, px + 14, py + 11, 9, '#f4a7c6'); disc(m, px + 12, py + 8, 4, '#fbd0e2');
        for (let k = 0; k < 7; k++) f(m, px + 6 + rnd() * 20, py + 3 + rnd() * 6, 2, 2, '#fff'); break;
      case 'snowman': disc(m, px + 8, py + 11, 5, '#c9d6e2'); disc(m, px + 8, py + 11, 4, '#fff'); disc(m, px + 8, py + 5, 3, '#c9d6e2'); disc(m, px + 8, py + 5, 3, '#fff');
        f(m, px + 6, py + 4, 1, 1, '#222'); f(m, px + 9, py + 4, 1, 1, '#222'); f(m, px + 8, py + 6, 3, 1, '#f08a2a'); f(m, px + 4, py + 8, 8, 1, '#e0435a'); break;
      case 'lamp': f(m, px + 7, py + 5, 2, 11, '#3c3c4a'); f(m, px + 5, py + 1, 6, 5, '#3c3c4a'); f(m, px + 6, py + 2, 4, 3, '#ffe38a'); f(m, px + 5, py + 0, 6, 1, '#fff'); break;
      case 'bench': f(m, px + 2, py + 6, 28, 3, '#a0683a'); f(m, px + 2, py + 10, 28, 3, '#a0683a'); f(m, px + 4, py + 13, 2, 3, '#5a3a22'); f(m, px + 26, py + 13, 2, 3, '#5a3a22'); f(m, px + 2, py + 5, 28, 1, '#fff'); break;
      case 'gift': f(m, px + 3, py + 6, 10, 9, '#e0435a'); f(m, px + 7, py + 6, 2, 9, '#ffd65a'); f(m, px + 3, py + 9, 10, 2, '#ffd65a'); f(m, px + 5, py + 3, 2, 3, '#ffd65a'); f(m, px + 9, py + 3, 2, 3, '#ffd65a'); break;
      case 'bush': disc(m, px + 8, py + 9, 6, '#2f7d4e'); disc(m, px + 7, py + 8, 4, '#3f8f5a'); f(m, px + 4, py + 3, 8, 2, '#fff'); f(m, px + 3, py + 4, 2, 1, '#fff'); break;
      case 'pond': for (let k = 0; k < o.w * o.h; k++) {} f(m, px, py, o.w * T, 1, '#7fb6d6'); f(m, px, py + o.h * T - 1, o.w * T, 1, '#7fb6d6'); break;
      case 'sign': f(m, px + 7, py + 8, 2, 8, '#6b4226'); f(m, px + 1, py + 2, 14, 8, '#5a3a22'); f(m, px + 2, py + 3, 12, 6, '#c99a5e'); f(m, px + 4, py + 5, 8, 1, '#5a3a22'); f(m, px + 4, py + 7, 5, 1, '#5a3a22'); break;
      case 'goal': f(m, px + 4, py, 8, 32, '#fff'); f(m, px + 6, py + 2, 4, 28, '#cfe3d0'); for (let k = 4; k < 30; k += 4) f(m, px + 6, py + k, 4, 1, '#fff'); break;
      case 'line': if (o.dir === 'h') f(m, px, py + 7, T, 2, '#fff'); else f(m, px + 7, py, 2, o.h * T, '#fff'); if (o.dir === 'v') { m.strokeStyle = '#fff'; m.lineWidth = 2; m.beginPath(); m.arc(px + 8, py + 32, 14, 0, Math.PI * 2); m.stroke(); } break;
      case 'cactus': f(m, px + 6, py + 2, 4, 14, '#2f8a4e'); f(m, px + 2, py + 6, 3, 2, '#2f8a4e'); f(m, px + 2, py + 3, 2, 4, '#2f8a4e'); f(m, px + 11, py + 8, 3, 2, '#2f8a4e'); f(m, px + 12, py + 4, 2, 5, '#2f8a4e'); f(m, px + 7, py + 2, 1, 14, '#46a866'); f(m, px + 7, py + 1, 2, 1, '#e0435a'); break;
      case 'taco': f(m, px, py + 10, 32, 22, '#a0683a'); f(m, px + 2, py + 12, 28, 8, '#e0435a'); for (let k = 0; k < 32; k += 8) { f(m, px + k, py, 4, 10, '#2fb39a'); f(m, px + k + 4, py, 4, 10, '#fff'); }
        f(m, px + 4, py + 14, 24, 3, '#fff'); m.font = '8px monospace'; m.fillStyle = '#fff'; m.fillText('TACOS', px + 4, py + 28); break;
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
    f(c, x0 + W - 22, y0 + 4, 9, 14, outl); f(c, x0 + W - 21, y0 + 5, 7, 13, '#a0523a'); f(c, x0 + W - 23, y0 + 2, 11, 3, '#fff');
    // toit
    for (let i = 0; i < roofH; i++) { const ins = Math.round((roofH - 1 - i) * 0.5); f(c, x0 + ins, y0 + i, W - 2 * ins, 1, outl);
      f(c, x0 + ins + 1, y0 + i, W - 2 * ins - 2, 1, i < 4 ? '#ffffff' : (i % 6 === 0 ? dark : roof)); }
    for (let k = 6; k < W - 6; k += 7) { const ins = Math.round((roofH - 5) * 0.5); if (k > ins + 1 && k < W - ins - 2) f(c, x0 + k, y0 + 4, 2, 1 + ((k * 7) % 3), '#fff'); }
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
  drawGround(); objs.forEach(drawObj); houses.forEach(h => drawHouse(m, h));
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
    pattern(c, rows, x, y, pal, s, flip);
    if (persoId === 'glace') { // tresse
      if (dir === 'down') { f(c, x + 9 * s, y + 7 * s, 2 * s, 5 * s, pal.h); f(c, x + 9 * s, y + 12 * s, 2 * s, s, pal.b); }
      if (dir === 'up') f(c, x + 5 * s, y + 8 * s, 2 * s, 5 * s, pal.h);
      if (dir === 'right' || dir === 'left') { const bx = flip ? 9 : 1; f(c, x + bx * s, y + 8 * s, 2 * s, 5 * s, pal.h); }
    }
    if (persoId === 'sirene' && (dir === 'down' || dir === 'up')) { f(c, x + 3 * s, y + 12 * s, 6 * s, s, '#5ad1c0'); }
    if (pal === PALS.mex) { f(c, x - 3 * s, y + 1 * s, 18 * s, 2 * s, '#c99a3a'); f(c, x + 2 * s, y - 2 * s, 8 * s, 3 * s, '#e8c060'); }
    if (pal === PALS.ita) { f(c, x + 2 * s, y - 4 * s, 8 * s, 5 * s, '#fff'); f(c, x + 1 * s, y - 6 * s, 10 * s, 3 * s, '#fff'); }
  }
  const ANIM = {
    rat: ['..pp........', '.pggp.......', '.ggggggg....', 'gkggggggg...', 'ggggggggggpp', '.gggggggg..p', '..g..g......'],
    cat: ['o...o.......', 'oo.oo.......', 'ooooo......o', 'okoko......o', 'ooooooooooo.', '.oooooooooo.', '.o.o....o.o.'],
    dog: ['dd..........', 'dddd........', 'dkdlll......', 'ddlllllllldd', '.dllllllllld', '..llllllll..', '..l.l..l.l..'],
    teddy: ['..xx.....xx..', '.xhhxxxxxhhx.', '.hhhhhhhhhhh.', '.hkhhhhhhhkh.', 'xhhhhhhhhhhhx', 'xhhnhhhhhnhhx', '.hhhhhhhhhhh.', '..xxhhhhhxx..', '.chhhhhhhhhc.', '.chhhhhhhhhc.', 'cchhhhhhhhhcc', 'ccc.......ccc'],
    raccoon: ['.g...g......', 'ggggggg.....', 'wbwgbwgg....', 'gggggggggbgb', '.ggggggggbgb', '..g.g..g.g..'],
  };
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
  const uiBusy = () => !!dlg || modalOpen() || bookOpen() || titleOpen() || !$('#lightbox').classList.contains('hidden');
  function openModal(html) { $('#modal-box').innerHTML = html; $('#modal').classList.remove('hidden'); }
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
    ['oulan', '⛺', 'Oulan bator mon bébé', 'Trouver la yourte secrète'],
    ['code', '🔐', 'Hackeuse', 'Taper un code secret au clavier'],
    ['ratou', '🐀', 'Pot de colle', 'Parler 11 fois à Ratounet'],
    ['emote', '💗', 'Love bombing', 'Envoyer 11 cœurs'],
    ['collection', '🎆', 'Un an', 'Ouvrir les 26 maisons'],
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
    book = { n, i: 0 };
    $('#book-title').innerHTML = `Maison ${n} · ${esc(cs.titre)}<small>${esc(dateLabel(n))}</small>`;
    $('#book').classList.remove('hidden');
    if (n === 26) { startFx('grandfeux'); fxCv.style.zIndex = 5; clearTimeout(fxFront); fxFront = setTimeout(() => fxCv.style.zIndex = '', 9000); } else if (cs.feux || cs.special) startFx(cs.feux ? 'feux' : 'coeurs'); else stopFx();
    renderPage();
  }
  const gameKey = (n, i) => n + '-' + i;
  function pageLocked(n, i) { const pages = caseOf(n).pages; for (let k = 0; k < i; k++) if (pages[k].type === 'jeu' && !save.jeux[gameKey(n, k)] && !(DEV.on && DEV.skipRiddles)) return true; return false; }
  function closeBook() {
    if (curGame) { curGame.destroy(); curGame = null; }
    document.querySelectorAll('#book-page audio, #book-page video').forEach(a => a.pause());
    $('#book').classList.add('hidden'); $('#book-page').innerHTML = ''; stopFx(); setBgm(true); book = null;
  }
  $('#book-close').onclick = closeBook;
  $('#book-prev').onclick = () => { if (book && book.i > 0) { book.i--; renderPage(); } };
  $('#book-next').onclick = () => { if (book && book.i < caseOf(book.n).pages.length - 1 && !pageLocked(book.n, book.i + 1)) { book.i++; renderPage(); } else if (book && pageLocked(book.n, book.i + 1)) { sfx('error'); toast('🔒 Gagne le jeu pour débloquer la suite !'); } };
  function renderPage() {
    if (curGame) { curGame.destroy(); curGame = null; }
    document.querySelectorAll('#book-page audio, #book-page video').forEach(a => a.pause());
    setBgm(true);
    const { n, i } = book, pages = caseOf(n).pages, pg = pages[i], el = $('#book-page');
    el.innerHTML = ''; el.scrollTop = 0;
    $('#book-dots').innerHTML = pages.map((_, k) => `<div class="dot ${k === i ? 'on' : ''} ${pageLocked(n, k) ? 'lock' : ''}"></div>`).join('');
    $('#book-prev').disabled = i === 0;
    $('#book-next').disabled = i >= pages.length - 1;
    if (!pg) { el.innerHTML = '<div class="ptitle">Cette maison est encore vide ✏️</div>'; return; }
    (RENDER[pg.type] || ((e) => e.textContent = 'Type inconnu : ' + pg.type))(el, pg, n, i);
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
  const RENDER = {
    lettre(el, pg) {
      if (pg.titre) el.insertAdjacentHTML('beforeend', `<div class="ptitle">${esc(pg.titre)}</div>`);
      el.insertAdjacentHTML('beforeend', `<div class="lettre">${fmtText(pg.texte || '')}${pg.signature ? `<div class="sig">${esc(pg.signature)}</div>` : ''}</div>`);
    },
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
      curGame = MiniJeux.create(el, pg, () => { if (!save.jeux[k]) { save.jeux[k] = Date.now(); persist(); } ach('revanche'); if (!C.cases.some(c => c._chiffre) && allGames().every(g => save.jeux[g])) ach('gamer'); $('#book-dots').children[i + 1] && renderDotsOnly(); }, sfx);
      if (save.jeux[k]) el.insertAdjacentHTML('afterbegin', '<div style="text-align:center;font-size:9px;color:#2a7;margin-bottom:8px">✅ Déjà gagné · tu peux passer à la suite ▶</div>');
    },
    gateau(el, pg) {
      const nb = pg.bougies || 5;
      el.innerHTML = `<div class="cake-wrap"><div class="ptitle">${esc(pg.titre || 'Souffle tes bougies !')}</div><div style="font-family:system-ui;font-size:15px">Clique sur chaque flamme pour la souffler 🌬️</div>
        <div class="cake"><div class="candles">${Array.from({ length: nb }, () => '<div class="candle"><div class="flame"></div></div>').join('')}</div><div class="layer"></div></div><div class="ptitle" id="cake-msg"></div></div>`;
      let off = 0;
      el.querySelectorAll('.candle').forEach(cd => cd.onclick = () => { if (cd.classList.contains('off')) return; cd.classList.add('off'); off++; sfx('blip');
        if (off === nb) { sfx('success'); el.querySelector('#cake-msg').textContent = '🎉 JOYEUX ANNIVERSAIRE ' + C.prenom.toUpperCase() + ' 🎆'; startFx('feux'); } });
    },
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
      if (fxOn === 'coeurs' && t % 12 === 1) fxParts.push({ x: Math.random() * fxCv.width, y: fxCv.height + 10, vx: (Math.random() - .5) * .6, vy: -1 - Math.random(), l: 600, col: '#ff8fb8', heart: true, sz: 3 });
      fxParts.forEach(p => { p.x += p.vx; p.y += p.vy; if (!p.heart) { p.vy += 0.04; p.vx *= .985; } p.l--;
        fxC.globalAlpha = Math.min(1, p.l / 40);
        if (p.heart) pattern(fxC, HEART, p.x, p.y, { x: p.col }, p.sz); else { fxC.fillStyle = p.col; fxC.fillRect(p.x, p.y, p.sz, p.sz); if (p.spark && Math.random() < .3) fxC.fillRect(p.x - p.vx * 2, p.y - p.vy * 2, 2, 2); } });
      fxC.globalAlpha = 1; fxParts = fxParts.filter(p => p.l > 0 && p.y > -40);
      fxRAF = requestAnimationFrame(tick);
    };
    tick();
  }
  function stopFx() { fxOn = null; fxParts = []; cancelAnimationFrame(fxRAF); fxC.clearRect(0, 0, fxCv.width, fxCv.height); }

  /* ================= ALBUM & SAC ================= */
  function openAlbum() {
    const tn = todayN();
    const cells = houses.map(h => { const n = h.n, cs = caseOf(n), un = isUnlocked(n), op = !!save.opened[n];
      const cls = ['acell', op ? 'open' : '', !un ? 'locked' : '', n === tn && !op ? 'today' : '', [11, 17, 26].includes(n) ? 'special' : ''].join(' ');
      return `<div class="${cls}" data-n="${n}"><span class="num">${n}</span>${op ? esc(cs.titre) : un ? '✨ à ouvrir' : '🔒 ' + esc(dateLabel(n, { weekday: undefined }))}</div>`; }).join('');
    openModal(`<h2>📖 Album de Ratville</h2><div style="font-size:9px;margin-bottom:14px">${Object.keys(save.opened).length}/26 maisons ouvertes · clique pour revoir ou y aller</div><div class="album">${cells}</div><div class="row" style="margin-top:16px"><button class="pbtn" id="al-x">Fermer</button></div>`);
    $('#al-x').onclick = closeModal;
    document.querySelectorAll('.acell').forEach(c => c.onclick = () => { const n = +c.dataset.n;
      if (save.opened[n] && (!caseOf(n).enigme || save.solved[n] || (DEV.on && DEV.skipRiddles))) { closeModal(); openBook(n); }
      else if (isUnlocked(n)) { closeModal(); goToHouse(n); toast('🏃‍♀️ En route vers la maison ' + n); }
      else { sfx('error'); toast('🔒 Ouvre ' + dateLabel(n)); } });
  }
  function openSac() {
    const bonsU = Object.keys(save.bons).length;
    openModal(`<h2>🎒 Ton sac</h2><div>Lettres trouvées :</div><div class="sac-letters">${save.sac.length ? save.sac.map(s => `<div class="sac-letter" title="maison ${s.n}">${esc(s.l)}</div>`).join('') : '<span style="font-family:system-ui;font-size:14px">Rien pour l\'instant… cherche bien 👀</span>'}</div>
      <div>Fruits cueillis : 🍎 ${save.fruits.pomme || 0} · litchis ${save.fruits.litchi || 0} · 🥭 ${save.fruits.mangue || 0}</div><div style="margin-top:8px">Bons utilisés : ${bonsU}</div><div style="margin-top:8px">Jeux gagnés : ${Object.keys(save.jeux).length}</div><h2 style="margin-top:22px">🏆 Succès ${Object.keys(save.ach).length}/${ACH.length}</h2><div class="achs">${ACH.map(([id, e, nom, d]) => save.ach[id] ? `<div class="ach on"><span>${e}</span><b>${esc(nom)}</b><small>${esc(d)}</small></div>` : `<div class="ach"><span>❔</span><b>???</b><small>${esc(d)}</small></div>`).join('')}</div><div class="row" style="margin-top:20px"><button class="pbtn" id="sac-x">Fermer</button></div>`);
    $('#sac-x').onclick = closeModal;
  }
  $('#b-album').onclick = () => { initAudio(); if (!uiBusy()) openAlbum(); };
  $('#b-sac').onclick = () => { initAudio(); if (!uiBusy()) openSac(); };
  const updSon = () => { $('#b-son').textContent = save.son ? '🔊' : '🔇'; if (master) master.gain.value = save.son ? 1 : 0; };
  $('#b-son').onclick = () => { initAudio(); save.son = !save.son; persist(); updSon(); }; updSon();

  /* ================= INTERACTION ================= */
  function facing() { const [dx, dy] = DIRS[P.dir]; return { x: P.x + dx, y: P.y + dy }; }
  function interact() {
    const { x, y } = facing(); if (!inMap(x, y)) return;
    const n = owner[I(x, y)]; if (n) { openHouse(n); return; }
    const th = things[I(x, y)]; if (th && th.type === 'sign') { sfx('blip'); say(th.s.txt()); return; }
    if (th && th.type === 'fruit') { pickFruit(th.fr); return; }
    if (th && th.type === 'yurt') { sfx('success'); ach('oulan'); say(['⛺ Une yourte… en plein Ratville ?!', 'Sur la porte, un petit mot : « Oulan bator mon bébé, Oulan bator. »', 'À l\'intérieur il y a un ticket : BON POUR UN VOYAGE EN MONGOLIE (un jour, promis). Et un Candy up. Avec un C.', 'Tu as trouvé le coin le plus secret de Ratville 🐀✨']); return; }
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
      if (save.ratou === 11) { ach('ratou'); say(['Ratounet : Tu m\'as parlé 11 fois. Notre chiffre. T\'es un pot de colle.', 'Bon… je te dis un secret. Tout en bas à droite du village, derrière la Piccola Italia, il y a une yourte. Oulan bator mon bébé 👀']); return; }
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
        say([fill(pickNoRepeat('georgie', C.georgie || ['…'])), 'Georgie : …bon ok. Je te suis. Mais c\'est MA place dans le lit. 🧸', '(Georgie te suit partout maintenant. Reparle-lui pour qu\'il rentre à la maison.)']); }
      else { save.georgieHome = true; persist(); np.follow = false; np.x = 8; np.y = 3; np.px = 8 * T; np.py = 3 * T; np.moving = false; say(['Georgie : Je rentre. Je vais chauffer le lit. 🧸']); }
      return;
    }
    const lines = [`${np.name} : ` + fill(pickNoRepeat('refus', C.refus || ['…']))];
    // deuxième phrase : indice du jour, réplique perso, ou référence
    const tn = todayN(), cs = caseOf(tn), r = Math.random();
    if (cs.enigme && isUnlocked(tn) && !save.solved[tn] && r < 0.35) lines.push(`Psst… pour la maison ${tn} : ${cs.enigme.indice}`);
    else if (tn >= 1 && tn <= NCASES && !save.opened[tn] && r < 0.5) lines.push(`Psst… la maison ${tn} d'aujourd'hui, elle est ${whereIs(tn)}.`);
    else if (np.lines && C.pnj && C.pnj[np.lines] && r < 0.7) lines.push(fill(pickNoRepeat(np.lines, C.pnj[np.lines])));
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
    if (e.code === 'Escape') { if (!$('#lightbox').classList.contains('hidden')) $('#lightbox').classList.add('hidden'); else if (bookOpen()) closeBook(); else if (modalOpen()) closeModal(); return; }
    if (bookOpen() && !curGame) { if (e.code === 'ArrowRight') $('#book-next').click(); if (e.code === 'ArrowLeft') $('#book-prev').click(); return; }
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
        const g = npcs.find(n => n.follow); if (g) { if (Math.abs(g.x - P.x) + Math.abs(g.y - P.y) > 1 && !g.moving) { g.x = P.x; g.y = P.y; g.px = P.x * T; g.py = P.y * T; } else { g.tx = P.x; g.ty = P.y; g.moving = true; g.dir = P.dir; g.flip = P.dir === 'right'; } } }
    }
    if (P.moving) {
      const gx = P.tx * T, gy = P.ty * T, st = speed * dt / 16;
      P.px += Math.sign(gx - P.px) * Math.min(Math.abs(gx - P.px), st);
      P.py += Math.sign(gy - P.py) * Math.min(Math.abs(gy - P.py), st);
      if (P.px === gx && P.py === gy) { P.moving = false; P.x = P.tx; P.y = P.ty; P.frame++; }
    }
    // PNJ qui se baladent
    for (const n of npcs) {
      if (n.moving) { const gx = n.tx * T, gy = n.ty * T, st = (n.follow ? speed : 0.04 * T) * dt / 16;
        n.px += Math.sign(gx - n.px) * Math.min(Math.abs(gx - n.px), st); n.py += Math.sign(gy - n.py) * Math.min(Math.abs(gy - n.py), st);
        if (n.px === gx && n.py === gy) { n.moving = false; n.x = n.tx; n.y = n.ty; } continue; }
      if (n.wander === false || dlg) continue;
      n.wait -= dt / 16;
      if (n.wait <= 0) { n.wait = 60 + Math.random() * 220;
        const ds = Object.entries(DIRS)[Math.random() * 4 | 0]; const nx = n.x + ds[1][0], ny = n.y + ds[1][1], [hx, hy, hw, hh] = n.home;
        n.dir = ds[0]; if (ds[0] === 'left') n.flip = false; if (ds[0] === 'right') n.flip = true;
        if (nx >= hx && ny >= hy && nx < hx + hw && ny < hy + hh && walkable(nx, ny) && !(nx === P.x && ny === P.y) && !(P.moving && nx === P.tx && ny === P.ty)) { n.moving = true; n.tx = nx; n.ty = ny; } }
    }
    // horloge
    const now = performance.now();
    if (now - lastSec > 1000) { lastSec = now; const p = paris();
      $('#hud-date').textContent = '📅 ' + new Date(Date.UTC(+p.year, +p.month - 1, +p.day, 12)).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + p.hm + ' (Paris)';
      $('#hud-prog').textContent = '🏠 ' + Object.keys(save.opened).length + '/26 · 🎒 ' + save.sac.length;
      if (p.hm === '22:36' && last2236 !== p.dateStr && !titleOpen()) { last2236 = p.dateStr; hearts2236 = 600; ach('noctambule'); sfx('success'); toast('🕥 Il est 22h36… tu sais ce que ça veut dire 👀🎆', 8000); }
      updateHint();
      if (DEV.on) updDevClock();
      if (perso && !P.moving && (!save.pos || save.pos.x !== P.x || save.pos.y !== P.y)) { save.pos = { x: P.x, y: P.y }; persist(); }
    }
    if (hearts2236 > 0) hearts2236 -= dt / 16;
  }
  function updateHint() {
    const el = $('#hint');
    if (uiBusy() || P.moving) { el.classList.add('hidden'); return; }
    const { x, y } = facing(); let txt = '';
    if (inMap(x, y)) { const n = owner[I(x, y)]; if (n) txt = `Espace : ${isUnlocked(n) ? 'entrer dans la maison ' + n : 'frapper à la porte ' + n}`;
      else if (things[I(x, y)]) txt = { fruit: 'Espace : cueillir un fruit', yurt: 'Espace : entrer dans la yourte ?!', sign: 'Espace : lire le panneau' }[things[I(x, y)].type]; else if (npcAt(x, y)) txt = 'Espace : parler'; }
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
    // entités triées par y
    const ents = npcs.map(n => ({ y: n.py, d: () => drawNpc(n) })).concat([{ y: P.py, d: drawPlayer }]).sort((a, b) => a.y - b.y);
    ents.forEach(e => e.d());
    for (const b of bubbles) { b.t -= 1; const bx = b.who.px + 8, by = b.who.py - 6 - Math.min(6, (90 - b.t) / 3);
      f(ctx, bx - 7, by - 8, 14, 13, '#fff'); f(ctx, bx - 8, by - 7, 16, 11, '#fff'); f(ctx, bx - 1, by + 5, 3, 2, '#fff');
      ctx.font = '10px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(b.e, bx, by - 1); }
    for (let k = bubbles.length - 1; k >= 0; k--) if (bubbles[k].t <= 0) bubbles.splice(k, 1);
    // flèche de chemin
    if (P.path.length) { const g = P.path[P.path.length - 1]; f(ctx, g.x * T + 6, g.y * T + 6, 4, 4, '#ff3d7f'); }
    // nuit
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (night) { ctx.fillStyle = 'rgba(20,25,70,0.28)'; ctx.fillRect(0, 0, cv.width, cv.height); }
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
    for (const s of snow) { s.y += 0.0009 * s.s * 3; s.x += Math.sin(t / 1000 + s.d) * 0.0003; if (s.y > 1) { s.y = 0; s.x = Math.random(); }
      const sz = Math.ceil(s.s * scale); ctx.fillRect(((s.x * cv.width) % cv.width + cv.width) % cv.width, s.y * cv.height, sz, sz); }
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
    if (n.kind === 'human') { drawChar(ctx, n.palObj || PALS[n.pal], n.dir, n.moving ? (Math.floor((n.px + n.py) / 8) % 2) : 0, n.px + 2, n.py - 1, 1); return; }
    const pal = n.kind === 'cat' ? Object.assign({}, APAL, CATPALS[n.name.length % 2]) : APAL;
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
    perso = id; initAudio(); sfx('success');
    if (save.pos && walkable(save.pos.x, save.pos.y)) { P.x = save.pos.x; P.y = save.pos.y; P.px = P.x * T; P.py = P.y * T; }
    const gg = npcs.find(n => n.georgie); if (!save.georgieHome && gg) { ach('georgie'); gg.follow = true; gg.x = P.x; gg.y = P.y; gg.px = P.px; gg.py = P.py; }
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
    $('#b-dev').onclick = () => { DEV.panel = !DEV.panel; devPersist(); $('#devpanel').classList.toggle('hidden', !DEV.panel); };
    buildDev(); $('#devpanel').classList.toggle('hidden', !DEV.panel);
    setupTitle();
  }
  const OVR_KEY = 'ratville-dev-contenu';
  function loadOverrides() { try { const o = JSON.parse(localStorage.getItem(OVR_KEY) || 'null'); if (o && Array.isArray(o.cases)) { Object.assign(C, o); return true; } } catch (e) {} return false; }
  function saveOverrides() { try { localStorage.setItem(OVR_KEY, JSON.stringify(C)); } catch (e) { toast('⚠️ Impossible de sauvegarder (stockage plein ?)'); } }
  function openAt(n, i) { if (viaCoffre(n, () => openAt(n, i))) return; if (bookOpen()) closeBook(); closeModal(); if (!perso) choose('glace'); openBook(n); book.i = Math.min(i || 0, caseOf(n).pages.length - 1); renderPage(); }
  function resetHouse(n) {
    delete save.opened[n]; delete save.solved[n];
    for (const k of Object.keys(save.jeux)) if (k.startsWith(n + '-')) delete save.jeux[k];
    for (const k of Object.keys(save.bons)) if (k.startsWith(n + '-')) delete save.bons[k];
    save.sac = save.sac.filter(x => x.n !== n); persist();
  }
  const PG_ICON = { lettre: '✉️', photos: '📷', musique: '🎵', bon: '🎟️', quiz: '❓', jeu: '🎮', gateau: '🎂', video: '🎬', generique: '🎞️' };
  let devTab = 'temps';
  function buildDev() {
    const p = $('#devpanel');
    const tabs = [['temps', '🕒 Temps'], ['maisons', '🏠 Maisons'], ['jeux', '🎮 Jeux'], ['edit', '✏️ Éditeur'], ['outils', '🧰 Outils']];
    p.innerHTML = `<h3>🛠️ MODE DÉVELOPPEUR <small style="color:#666">· ${esc(paris().dateStr)} ${esc(paris().hm)}</small></h3>
      <div class="dv-tabs">${tabs.map(([id, l]) => `<button class="pbtn ${devTab === id ? 'green' : ''}" data-tab="${id}">${l}</button>`).join('')}</div>
      <button class="pbtn ${DEV.melina ? 'pink' : ''}" id="dv-mel" style="width:100%;margin:6px 0">${DEV.melina ? '👀 Vue Mélina ACTIVE (clique pour revenir)' : '👀 Passer en vue Mélina'}</button>
      <div id="dv-body"></div>`;
    p.querySelectorAll('[data-tab]').forEach(bt => bt.onclick = () => { devTab = bt.dataset.tab; buildDev(); });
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
      body.innerHTML = `<div style="color:#666;font-family:system-ui;font-size:12px;line-height:1.4">Modifie une maison directement ici (format JSON), clique Appliquer, et rouvre-la pour voir. Tes modifs restent sur ce navigateur. Quand c'est bon, « Exporter » te donne le nouveau contenu.js à mettre à la place de l'ancien (ou envoie-le moi).</div>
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
          const idx = C.cases.findIndex(c => c.n === o.n); if (idx < 0) C.cases.push(o); else C.cases[idx] = o; saveOverrides(); $('#dv-err').textContent = ''; toast('✅ Maison ' + o.n + ' mise à jour'); }
        catch (e) { $('#dv-err').textContent = 'Erreur : ' + e.message; }
      };
      $('#dv-view').onclick = () => openAt(+$('#dv-en').value, 0);
      $('#dv-export').onclick = () => { const out = $('#dv-out'); out.value = '/* RATVILLE · contenu du jeu (exporté depuis le mode dev) */\nwindow.CONFIG = ' + JSON.stringify(C, null, 2) + ';\n'; out.classList.remove('hidden'); $('#dv-copy').classList.remove('hidden'); out.select(); };
      $('#dv-copy').onclick = () => { navigator.clipboard.writeText($('#dv-out').value).then(() => toast('📋 Copié !'), () => toast('Sélectionne le texte et fais Ctrl+C')); };
      $('#dv-undo').onclick = (e) => { if (e.target.dataset.sure) { try { localStorage.removeItem(OVR_KEY); } catch (er) {} location.reload(); } else { e.target.dataset.sure = 1; e.target.textContent = 'Sûr ? Clique encore'; } };
    }
    if (devTab === 'outils') {
      body.innerHTML = `<div><button class="pbtn" id="dv-check">Vérifier photos/musiques</button></div><div id="dv-miss" class="miss"></div>
        <div style="margin-top:8px">QR code à lui envoyer :</div>
        <input id="dv-url" style="width:100%;font-size:12px;font-family:system-ui;margin:4px 0" placeholder="adresse finale du jeu">
        <div><button class="pbtn" id="dv-qr">Générer le QR code 💘</button></div><div id="dv-qrout" style="text-align:center"></div>
        <div style="margin-top:8px">Progression : 📖 ${Object.keys(save.opened).length}/26 · 🎮 ${Object.keys(save.jeux).length} · 🏆 ${Object.keys(save.ach || {}).length}/${ACH.length}</div>
        <div><button class="pbtn" id="dv-allach">Débloquer tous les succès</button><button class="pbtn" id="dv-allsac">Remplir le sac</button></div>
        <div style="margin-top:8px"><button class="pbtn" id="dv-reset">⚠️ Remettre à zéro toute la progression</button></div>`;
      $('#dv-check').onclick = checkContent;
      $('#dv-url').value = location.href.split('#')[0].replace(/[?&]dev\b[^&]*/, '');
      $('#dv-qr').onclick = makeQR;
      $('#dv-allach').onclick = () => { ACH.forEach(a => save.ach[a[0]] = save.ach[a[0]] || Date.now()); persist(); toast('🏆 Tous les succès'); buildDev(); };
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
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) { c.fillStyle = '#c2185b'; c.beginPath(); c.roundRect ? c.roundRect(pad + x * cell + 1, pad + y * cell + 1, cell - 2, cell - 2, 3) : c.rect(pad + x * cell, pad + y * cell, cell, cell); c.fill(); }
    // cœur au centre (le niveau H tolère ~30% de perte)
    const hs = Math.round(n * cell * 0.2), hx = size / 2 - hs / 2, hy = size / 2 - hs / 2;
    c.fillStyle = '#fff4f8'; c.fillRect(hx - 6, hy - 6, hs + 12, hs + 12);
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

  /* ================= DÉMARRAGE ================= */
  setupTitle();
  if (wantsDev) devAuth(enableDev);
  requestAnimationFrame(frame);
  window.RATVILLE = { save: () => save, DEV, paris, todayN, openBook, P }; // pour le debug
})();
