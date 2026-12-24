/* RATVILLE · mini-jeux
   Chaque jeu : MiniJeux.create(conteneur, page, onWin, sfx) -> { destroy() } */
(function () {
  'use strict';
  const W = 480, H = 320;

  function setup(el, page, extraClass) {
    el.innerHTML = '';
    const wrap = document.createElement('div'); wrap.className = 'mj ' + (extraClass || '');
    if (page.titre) { const t = document.createElement('div'); t.className = 'ptitle'; t.textContent = page.titre; wrap.appendChild(t); }
    if (page.consigne) { const c = document.createElement('div'); c.className = 'cons'; c.textContent = page.consigne; wrap.appendChild(c); }
    el.appendChild(wrap);
    const res = document.createElement('div'); res.className = 'res';
    return { wrap, res };
  }
  function makeCanvas(wrap, w = W, h = H) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.style.height = 'min(46vh, 400px)'; cv.style.width = 'auto';
    wrap.appendChild(cv);
    return { cv, ctx: cv.getContext('2d') };
  }
  function pos(cv, e) {
    const r = cv.getBoundingClientRect();
    const p = e.touches ? e.touches[0] : e;
    return { x: (p.clientX - r.left) * cv.width / r.width, y: (p.clientY - r.top) * cv.height / r.height };
  }
  function emoji(ctx, ch, x, y, size) {
    ctx.font = size + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(ch, x, y);
  }
  function pixText(ctx, txt, x, y, size, col, align) {
    ctx.font = size + 'px "Press Start 2P", monospace'; ctx.fillStyle = col || '#2b2b3a';
    ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x, y);
  }
  function banner(ctx, l1, l2) {
    ctx.fillStyle = 'rgba(255,253,247,.92)'; ctx.fillRect(40, H / 2 - 50, W - 80, 100);
    ctx.strokeStyle = '#3a3a52'; ctx.lineWidth = 4; ctx.strokeRect(40, H / 2 - 50, W - 80, 100);
    pixText(ctx, l1, W / 2, H / 2 - 16, 14, '#c2185b');
    if (l2) pixText(ctx, l2, W / 2, H / 2 + 18, 9, '#2b2b3a');
  }
  function loop(fn) {
    let id, last = performance.now(), alive = true;
    const tick = (t) => { if (!alive) return; const dt = Math.min(2.5, (t - last) / 16.67); last = t; fn(dt); id = requestAnimationFrame(tick); };
    id = requestAnimationFrame(tick);
    return () => { alive = false; cancelAnimationFrame(id); };
  }
  function bindKeys(handler) {
    const kd = (e) => handler(e, true), ku = (e) => handler(e, false);
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
  }

  /* ---------------- FLAPPY RAT ---------------- */
  function flappy(el, page, onWin, sfx) {
    const { wrap, res } = setup(el, page);
    const { cv, ctx } = makeCanvas(wrap); wrap.appendChild(res);
    const goal = page.objectif || 11;
    let st = 'ready', y, vy, pipes, score, t, best = 0, won = false;
    const reset = () => { y = H / 2; vy = 0; pipes = []; score = 0; t = 0; };
    reset();
    const flap = () => {
      if (st === 'ready') { st = 'play'; }
      if (st === 'dead') { reset(); st = 'play'; }
      if (st === 'play') { vy = -6.4; sfx && sfx('blip'); }
    };
    cv.addEventListener('pointerdown', (e) => { e.preventDefault(); flap(); });
    const unk = bindKeys((e, d) => { if (d && (e.code === 'Space' || e.code === 'ArrowUp')) { e.preventDefault(); flap(); } });
    const hills = [...Array(8)].map((_, i) => ({ x: i * 80, h: 30 + (i * 37) % 40 }));
    const stop = loop((dt) => {
      // fond
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#ffd6e6'); g.addColorStop(1, '#bde6ff');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff';
      hills.forEach(h => { if (st === 'play') h.x -= 0.5 * dt; if (h.x < -80) h.x += 640; ctx.beginPath(); ctx.arc(h.x + 40, H, 40 + h.h, Math.PI, 0); ctx.fill(); });
      if (st === 'play') {
        t += dt; vy += 0.36 * dt; y += vy * dt;
        if (t > 88) { t = 0; pipes.push({ x: W + 10, gy: 70 + Math.random() * (H - 180), passed: false }); }
        pipes.forEach(p => p.x -= 2.6 * dt);
        pipes = pipes.filter(p => p.x > -70);
        const gap = 118;
        for (const p of pipes) {
          if (!p.passed && p.x + 50 < 90) { p.passed = true; score++; sfx && sfx('coin'); if (score > best) best = score;
            if (score >= goal && !won) { won = true; onWin(); sfx && sfx('success'); } }
          if (90 + 14 > p.x && 90 - 14 < p.x + 50 && (y - 11 < p.gy - gap / 2 || y + 11 > p.gy + gap / 2)) st = 'dead';
        }
        if (y > H - 8 || y < -30) st = 'dead';
        if (st === 'dead') sfx && sfx('error');
      }
      // tuyaux = grands Candy up
      for (const p of pipes) {
        const gap = 118;
        [[0, p.gy - gap / 2], [p.gy + gap / 2, H]].forEach(([a, b]) => {
          ctx.fillStyle = '#7a4a2e'; ctx.fillRect(p.x, a, 50, b - a);
          ctx.fillStyle = '#f2a6c4'; ctx.fillRect(p.x + 4, a, 42, b - a);
          ctx.fillStyle = '#fff'; for (let k = a; k < b; k += 22) ctx.fillRect(p.x + 4, k, 42, 6);
          ctx.fillStyle = '#7a4a2e'; ctx.fillRect(p.x - 4, a === 0 ? b - 14 : a, 58, 14);
        });
      }
      // le rat
      ctx.save(); ctx.translate(90, y); ctx.rotate(Math.max(-0.5, Math.min(0.8, vy / 10)));
      ctx.fillStyle = '#9a9aa8'; ctx.beginPath(); ctx.ellipse(0, 0, 16, 11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#f2a6c4'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-15, 2); ctx.quadraticCurveTo(-30, 10 + Math.sin(performance.now() / 80) * 6, -36, -2); ctx.stroke();
      ctx.fillStyle = '#f2a6c4'; ctx.beginPath(); ctx.arc(6, -10, 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#9a9aa8'; ctx.beginPath(); ctx.arc(6, -10, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#222'; ctx.fillRect(9, -4, 3, 3);
      ctx.fillStyle = '#e0435a'; ctx.fillRect(16, 0, 3, 3);
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.ellipse(-2, -2 + (vy < 0 ? -4 : 2), 8, 4, -0.4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      pixText(ctx, String(score), W / 2, 28, 20, '#fff');
      pixText(ctx, 'Objectif ' + goal, W - 70, 18, 8, '#7a2e3a');
      if (st === 'ready') banner(ctx, 'FLAPPY RAT', 'Clique ou Espace pour voler');
      if (st === 'dead') banner(ctx, won ? 'GAGNÉ ! 🎆' : 'Aïe ! Score ' + score, won ? 'Rejouer pour le fun ?' : 'Clique pour réessayer');
      res.textContent = won ? '🎉 Bravo ! La suite est débloquée ▶' : 'Meilleur score : ' + best;
    });
    return { destroy() { stop(); unk(); } };
  }

  /* ---------------- ATTRAPE ---------------- */
  function attrape(el, page, onWin, sfx) {
    const { wrap, res } = setup(el, page);
    const { cv, ctx } = makeCanvas(wrap); wrap.appendChild(res);
    const goal = page.objectif || 11, bons = page.bons || ['🥤'], mauvais = page.mauvais || ['🥫'];
    let st = 'ready', px = W / 2, items, score, lives, t, won = false, keys = {};
    const reset = () => { items = []; score = 0; lives = 3; t = 0; };
    reset();
    const start = () => { if (st !== 'play') { reset(); st = 'play'; } };
    cv.addEventListener('pointerdown', (e) => { start(); px = pos(cv, e).x; });
    cv.addEventListener('pointermove', (e) => { px = pos(cv, e).x; });
    const unk = bindKeys((e, d) => { keys[e.code] = d; if (d && e.code === 'Space') { e.preventDefault(); start(); } });
    const stop = loop((dt) => {
      ctx.fillStyle = '#fff4f8'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f7d9e4'; for (let i = 0; i < W; i += 40) ctx.fillRect(i, 0, 20, H);
      if (keys.ArrowLeft || keys.KeyA || keys.KeyQ) px -= 7 * dt;
      if (keys.ArrowRight || keys.KeyD) px += 7 * dt;
      px = Math.max(30, Math.min(W - 30, px));
      if (st === 'play') {
        t += dt;
        if (t > Math.max(22, 46 - score)) { t = 0; const bad = Math.random() < 0.3;
          items.push({ x: 20 + Math.random() * (W - 40), y: -20, v: 2.2 + Math.random() * 1.5 + score * 0.06, bad, ch: bad ? mauvais[Math.random() * mauvais.length | 0] : bons[Math.random() * bons.length | 0] }); }
        items.forEach(it => it.y += it.v * dt);
        for (const it of items) {
          if (!it.done && it.y > H - 52 && it.y < H - 20 && Math.abs(it.x - px) < 34) {
            it.done = true;
            if (it.bad) { lives--; sfx && sfx('error'); if (lives <= 0) st = 'over'; }
            else { score++; sfx && sfx('coin'); if (score >= goal && !won) { won = true; st = 'win'; onWin(); sfx && sfx('success'); } }
          }
        }
        items = items.filter(it => !it.done && it.y < H + 30);
      }
      items.forEach(it => {
        if (it.ch === 'K') { ctx.fillStyle = '#c0392b'; ctx.fillRect(it.x - 14, it.y - 16, 28, 32); pixText(ctx, 'K', it.x, it.y + 1, 16, '#fff'); }
        else emoji(ctx, it.ch, it.x, it.y, 30);
      });
      emoji(ctx, '🧺', px, H - 30, 44);
      pixText(ctx, score + ' / ' + goal, 14, 20, 12, '#c2185b', 'left');
      pixText(ctx, '❤'.repeat(Math.max(0, lives)), W - 14, 20, 12, '#e0435a', 'right');
      if (st === 'ready') banner(ctx, 'PRÊTE ?', 'Clique pour commencer · souris ou flèches');
      if (st === 'over') banner(ctx, 'Perdu ! ' + score + '/' + goal, 'Clique pour réessayer');
      if (st === 'win') banner(ctx, 'GAGNÉ ! 🎆', 'La suite est débloquée');
      res.textContent = won ? '🎉 Bravo ! La suite est débloquée ▶' : '';
    });
    return { destroy() { stop(); unk(); } };
  }

  /* ---------------- TAPE-RATON ---------------- */
  function taupe(el, page, onWin, sfx) {
    const { wrap, res } = setup(el, page);
    const { cv, ctx } = makeCanvas(wrap); wrap.appendChild(res);
    const goal = page.objectif || 20, DUR = (page.duree || 30) * 60;
    let st = 'ready', holes, score, time, t, won = false, hitFx = [];
    const reset = () => { holes = [...Array(9)].map((_, i) => ({ x: 100 + (i % 3) * 140, y: 90 + (i / 3 | 0) * 85, who: null, ttl: 0 })); score = 0; time = DUR; t = 0; };
    reset();
    cv.addEventListener('pointerdown', (e) => {
      if (st !== 'play') { reset(); st = 'play'; return; }
      const p = pos(cv, e);
      for (const h of holes) if (h.who && Math.abs(p.x - h.x) < 45 && Math.abs(p.y - (h.y - 10)) < 40) {
        if (h.who === 'r') { score++; sfx && sfx('coin'); hitFx.push({ x: h.x, y: h.y - 30, txt: '+1', l: 30 }); }
        else { score = Math.max(0, score - 2); sfx && sfx('error'); hitFx.push({ x: h.x, y: h.y - 30, txt: 'Miaou ! -2', l: 40 }); }
        h.who = null;
        if (score >= goal && !won) { won = true; st = 'win'; onWin(); sfx && sfx('success'); }
      }
    });
    const stop = loop((dt) => {
      ctx.fillStyle = '#cfe9c8'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#bfe0b6'; for (let i = 0; i < 30; i++) ctx.fillRect((i * 97) % W, (i * 53) % H, 4, 4);
      if (st === 'play') {
        time -= dt; t += dt;
        if (t > 26) { t = 0; const free = holes.filter(h => !h.who); if (free.length) { const h = free[Math.random() * free.length | 0]; h.who = Math.random() < 0.22 ? 'c' : 'r'; h.ttl = 55 - Math.min(25, score); } }
        holes.forEach(h => { if (h.who) { h.ttl -= dt; if (h.ttl <= 0) h.who = null; } });
        if (time <= 0) st = 'over';
      }
      holes.forEach(h => {
        ctx.fillStyle = '#5a3a22'; ctx.beginPath(); ctx.ellipse(h.x, h.y + 10, 46, 16, 0, 0, Math.PI * 2); ctx.fill();
        if (h.who) emoji(ctx, h.who === 'r' ? '🦝' : '🐈', h.x, h.y - 12, 46);
        ctx.fillStyle = '#7a5a3a'; ctx.fillRect(h.x - 48, h.y + 12, 96, 14);
      });
      hitFx.forEach(f => { f.l -= dt; f.y -= 0.6 * dt; pixText(ctx, f.txt, f.x, f.y, 10, '#c2185b'); }); hitFx = hitFx.filter(f => f.l > 0);
      pixText(ctx, score + ' / ' + goal, 14, 20, 12, '#2b2b3a', 'left');
      pixText(ctx, '⏱ ' + Math.max(0, Math.ceil(time / 60)), W - 14, 20, 12, '#2b2b3a', 'right');
      if (st === 'ready') banner(ctx, 'TAPE-RATON', 'Clique pour commencer');
      if (st === 'over') banner(ctx, 'Temps écoulé ! ' + score, 'Clique pour réessayer');
      if (st === 'win') banner(ctx, 'GAGNÉ ! 🦝', 'Les ratons sont tout propres');
      res.textContent = won ? '🎉 Bravo ! La suite est débloquée ▶' : '';
    });
    return { destroy() { stop(); } };
  }

  /* ---------------- TIRS AU BUT ---------------- */
  function penalty(el, page, onWin, sfx) {
    const { wrap, res } = setup(el, page);
    const { cv, ctx } = makeCanvas(wrap); wrap.appendChild(res);
    const goal = page.objectif || 5;
    let goals = 0, shots = 0, aim = 0, kx = W / 2, kdir = 1, ball = null, msg = '', msgT = 0, won = false;
    const shoot = () => { if (ball) return; ball = { x: W / 2, y: H - 40, tx: W / 2 + aim * 150, ty: 90, p: 0 }; shots++; sfx && sfx('blip'); };
    cv.addEventListener('pointerdown', (e) => { e.preventDefault(); shoot(); });
    const unk = bindKeys((e, d) => { if (d && e.code === 'Space') { e.preventDefault(); shoot(); } });
    const stop = loop((dt) => {
      ctx.fillStyle = '#4fa36b'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#5bb378'; for (let i = 0; i < H; i += 40) ctx.fillRect(0, i, W, 20);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(70, 40, W - 140, 120);
      // but
      ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(90, 50, W - 180, 80);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(90, 130); ctx.lineTo(90, 50); ctx.lineTo(W - 90, 50); ctx.lineTo(W - 90, 130); ctx.stroke();
      ctx.lineWidth = 1; for (let i = 95; i < W - 90; i += 12) { ctx.beginPath(); ctx.moveTo(i, 52); ctx.lineTo(i, 130); ctx.stroke(); }
      // gardien (aRATbe le rat)
      const spd = 1.6 + goals * 0.45;
      if (!ball) { kx += kdir * spd * dt; if (kx > W - 120 || kx < 120) kdir *= -1; }
      emoji(ctx, '🐀', kx, 105, 44); emoji(ctx, '🧤', kx - 26, 92, 18); emoji(ctx, '🧤', kx + 26, 92, 18);
      pixText(ctx, 'aRATbe', kx, 140, 7, '#fff');
      // visée
      aim = Math.sin(performance.now() / 420);
      if (!ball) { ctx.strokeStyle = '#ffd65a'; ctx.lineWidth = 4; ctx.setLineDash([8, 8]); ctx.beginPath(); ctx.moveTo(W / 2, H - 40); ctx.lineTo(W / 2 + aim * 150, 90); ctx.stroke(); ctx.setLineDash([]); }
      if (ball) {
        ball.p += 0.045 * dt;
        const p = Math.min(1, ball.p);
        ball.x = W / 2 + (ball.tx - W / 2) * p; ball.y = (H - 40) + (ball.ty - (H - 40)) * p;
        if (ball.p >= 1) {
          const inGoal = ball.tx > 98 && ball.tx < W - 98, saved = Math.abs(ball.tx - kx) < 40;
          if (inGoal && !saved) { goals++; msg = 'BUUUUT ! ⚽'; sfx && sfx('coin'); }
          else { msg = saved ? 'Arrêté par aRATbe 🐀' : 'À côté !'; sfx && sfx('error'); }
          msgT = 70; ball = null;
          if (goals >= goal && !won) { won = true; onWin(); sfx && sfx('success'); }
        }
      }
      emoji(ctx, '⚽', ball ? ball.x : W / 2, ball ? ball.y : H - 40, ball ? 30 - ball.p * 10 : 30);
      pixText(ctx, 'Buts ' + goals + '/' + goal, 14, H - 16, 10, '#fff', 'left');
      pixText(ctx, 'Tirs ' + shots, W - 14, H - 16, 10, '#fff', 'right');
      if (msgT > 0) { msgT -= dt; pixText(ctx, msg, W / 2, 200, 14, '#fff'); }
      res.textContent = won ? '🎉 Gagné ! La suite est débloquée ▶' : 'Clique ou Espace pour tirer';
    });
    return { destroy() { stop(); unk(); } };
  }

  /* ---------------- MEMORY ---------------- */
  function memory(el, page, onWin, sfx) {
    const { wrap, res } = setup(el, page);
    const cartes = page.cartes || ['🐀', '🥥', '🍵', '🎆'];
    const deck = [...cartes, ...cartes].map((c, i) => ({ c, id: i })).sort(() => Math.random() - 0.5);
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(4,minmax(60px,92px));gap:10px;justify-content:center;';
    wrap.appendChild(grid); wrap.appendChild(res);
    let open = [], found = 0, moves = 0, lock = false, won = false;
    deck.forEach(card => {
      const b = document.createElement('button'); b.className = 'pbtn';
      b.style.cssText = 'height:92px;font-size:38px;background:#7a2e3a;color:#fff;';
      b.textContent = '🐀'; b.style.fontSize = '22px'; b.textContent = '?';
      b.onclick = () => {
        if (lock || b.dataset.ok || open.includes(b)) return;
        b.textContent = card.c; b.style.background = '#fffdf7'; b.style.fontSize = '38px'; open.push(b); b.card = card;
        sfx && sfx('blip');
        if (open.length === 2) {
          moves++; lock = true;
          const [x, y] = open;
          if (x.card.c === y.card.c) {
            x.dataset.ok = y.dataset.ok = 1; x.style.background = y.style.background = '#b8ecc4';
            open = []; lock = false; found++; sfx && sfx('coin');
            if (found === cartes.length && !won) { won = true; onWin(); sfx && sfx('success'); res.textContent = '🎉 En ' + moves + ' coups ! La suite est débloquée ▶'; }
          } else setTimeout(() => { [x, y].forEach(z => { z.textContent = '?'; z.style.background = '#7a2e3a'; z.style.fontSize = '22px'; }); open = []; lock = false; }, 800);
        }
        if (!won) res.textContent = 'Coups : ' + moves;
      };
      grid.appendChild(b);
    });
    return { destroy() {} };
  }

  /* ---------------- TICKET À GRATTER ---------------- */
  function grattage(el, page, onWin, sfx) {
    const { wrap, res } = setup(el, page);
    const box = document.createElement('div');
    box.style.cssText = 'position:relative;width:min(420px,90%);height:220px;margin:0 auto;border:4px solid #c0392b;border-radius:8px;background:#f3dca7;display:flex;align-items:center;justify-content:center;overflow:hidden;';
    const under = document.createElement('div');
    under.style.cssText = 'font-size:20px;color:#c0392b;text-align:center;line-height:1.6;padding:16px;';
    const d = page.dessous || {};
    if (d.image) { const im = document.createElement('img'); im.src = d.image; im.style.cssText = 'max-width:100%;max-height:200px;'; under.appendChild(im); }
    if (d.texte) { const s = document.createElement('div'); s.textContent = d.texte; under.appendChild(s); }
    box.appendChild(under);
    const cv = document.createElement('canvas'); cv.width = 420; cv.height = 220;
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;cursor:crosshair;touch-action:none;border:none;background:transparent;';
    box.appendChild(cv); wrap.appendChild(box); wrap.appendChild(res);
    const ctx = cv.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 420, 220); g.addColorStop(0, '#b9b9c4'); g.addColorStop(.5, '#e6e6ee'); g.addColorStop(1, '#a4a4b2');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 420, 220);
    ctx.fillStyle = '#8a8a98'; for (let i = 0; i < 300; i++) ctx.fillRect(Math.random() * 420, Math.random() * 220, 2, 2);
    ctx.font = '16px "Press Start 2P", monospace'; ctx.fillStyle = '#6a6a78'; ctx.textAlign = 'center'; ctx.fillText('GRATTE ICI 🐀', 210, 116);
    let down = false, won = false, n = 0;
    const scratch = (e) => {
      if (!down || won) return; e.preventDefault();
      const p = pos(cv, e);
      ctx.globalCompositeOperation = 'destination-out'; ctx.beginPath(); ctx.arc(p.x, p.y, 24, 0, Math.PI * 2); ctx.fill(); ctx.globalCompositeOperation = 'source-over';
      if (++n % 6 === 0) { if (n % 18 === 0) sfx && sfx('scratch');
        const data = ctx.getImageData(0, 0, 420, 220).data; let clear = 0, tot = 0;
        for (let i = 3; i < data.length; i += 4 * 37) { tot++; if (data[i] < 20) clear++; }
        if (clear / tot > 0.55) { won = true; ctx.clearRect(0, 0, 420, 220); onWin(); sfx && sfx('success'); res.textContent = '🎉 Gratté ! (et pas 2 misérables points)'; } }
    };
    cv.addEventListener('pointerdown', (e) => { down = true; cv.setPointerCapture(e.pointerId); scratch(e); });
    cv.addEventListener('pointermove', scratch);
    cv.addEventListener('pointerup', () => down = false);
    return { destroy() {} };
  }

  /* ---------------- PIÑATA ---------------- */
  function pinata(el, page, onWin, sfx) {
    const { wrap, res } = setup(el, page);
    const { cv, ctx } = makeCanvas(wrap); wrap.appendChild(res);
    const goal = page.objectif || 11;
    let hits = 0, shake = 0, parts = [], won = false, a = 0;
    const pinPos = () => { const ang = Math.sin(a) * 0.6; return { x: W / 2 + Math.sin(ang) * 150, y: 30 + Math.cos(ang) * 150, ang }; };
    cv.addEventListener('pointerdown', (e) => {
      if (won) return;
      const p = pos(cv, e), q = pinPos();
      if (Math.hypot(p.x - q.x, p.y - q.y) < 46) {
        hits++; shake = 12; sfx && sfx('coin');
        for (let i = 0; i < 4; i++) parts.push({ x: q.x, y: q.y, vx: (Math.random() - .5) * 6, vy: -Math.random() * 4, ch: ['🍬', '🍭', '⭐'][i % 3], l: 60 });
        if (hits >= goal) { won = true; onWin(); sfx && sfx('success');
          for (let i = 0; i < 40; i++) parts.push({ x: q.x, y: q.y, vx: (Math.random() - .5) * 12, vy: -Math.random() * 9, ch: ['🍬', '🍭', '💌', '🌮', '❤️', '🎆'][i % 6], l: 140 }); }
      } else sfx && sfx('error');
    });
    const stop = loop((dt) => {
      a += 0.035 * dt * (1 + hits * 0.08);
      const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#ffcf7a'); g.addColorStop(1, '#ff8a65');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ['#e0435a', '#2fb39a', '#ffd65a', '#5ad1ff'].forEach((c, i) => { ctx.fillStyle = c; for (let x = i * 15; x < W; x += 60) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 15, 0); ctx.lineTo(x + 7, 16); ctx.fill(); } });
      emoji(ctx, '🌵', 40, H - 40, 50); emoji(ctx, '🌵', W - 40, H - 50, 60);
      const q = pinPos();
      if (!won) {
        ctx.strokeStyle = '#5a3a22'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(q.x, q.y - 30); ctx.stroke();
        const sx = shake > 0 ? (Math.random() - .5) * shake : 0; shake = Math.max(0, shake - dt);
        ctx.save(); ctx.translate(q.x + sx, q.y); ctx.rotate(-q.ang);
        const cols = ['#e0435a', '#ffd65a', '#2fb39a', '#5ad1ff', '#8a5ad1'];
        for (let i = 0; i < 6; i++) { ctx.fillStyle = cols[i % 5]; ctx.fillRect(-36, -30 + i * 10, 64, 10); }
        ctx.fillStyle = cols[0]; ctx.fillRect(22, -44, 14, 24); ctx.fillStyle = cols[2]; ctx.fillRect(-36, 30, 10, 18); ctx.fillRect(14, 30, 10, 18);
        ctx.fillStyle = '#222'; ctx.fillRect(26, -38, 4, 4);
        ctx.restore();
      }
      parts.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 0.25 * dt; p.l -= dt; emoji(ctx, p.ch, p.x, p.y, 24); });
      parts = parts.filter(p => p.l > 0 && p.y < H + 30);
      pixText(ctx, hits + ' / ' + goal, 14, H - 16, 12, '#fff', 'left');
      if (won) banner(ctx, '¡OLÉ! 🇲🇽', 'La suite est débloquée');
      res.textContent = won ? '🎉 ¡Muy bien mi princesa! ▶' : 'Clique sur la piñata (elle bouge !)';
    });
    return { destroy() { stop(); } };
  }


  /* ---------------- MOTS CROISÉS ---------------- */
  function motscroises(el, page, onWin, sfx) {
    const { wrap, res } = setup(el, page, 'mc');
    const mots = (page.mots || []).map((m, k) => Object.assign({ k, m: m.m.toUpperCase() }, m));
    let W2 = 0, H2 = 0; mots.forEach(o => { W2 = Math.max(W2, o.x + (o.d === 'h' ? o.m.length : 1)); H2 = Math.max(H2, o.y + (o.d === 'v' ? o.m.length : 1)); });
    const cell = {}; const key = (x, y) => x + ',' + y;
    mots.forEach(o => { for (let i = 0; i < o.m.length; i++) { const x = o.x + (o.d === 'h' ? i : 0), y = o.y + (o.d === 'v' ? i : 0); const c = cell[key(x, y)] || (cell[key(x, y)] = { x, y, ch: o.m[i], words: [] }); c.words.push(o); } });
    // numéros façon mots croisés (haut-gauche → bas-droite)
    const starts = [...new Set(mots.map(o => key(o.x, o.y)))].sort((a, b) => { const [ax, ay] = a.split(',').map(Number), [bx, by] = b.split(',').map(Number); return ay - by || ax - bx; });
    mots.forEach(o => { o.num = starts.indexOf(key(o.x, o.y)) + 1; });
    const grid = document.createElement('div'); grid.className = 'mc-grid'; grid.style.gridTemplateColumns = `repeat(${W2}, var(--mc))`;
    let dir = 'h', won = false;
    for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
      const c = cell[key(x, y)], d = document.createElement('div');
      if (!c) { d.className = 'mc-vide'; grid.appendChild(d); continue; }
      d.className = 'mc-case'; const n = starts.indexOf(key(x, y)); if (n >= 0) d.insertAdjacentHTML('beforeend', `<span class="mc-n">${n + 1}</span>`);
      const inp = document.createElement('input'); inp.maxLength = 1; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('autocapitalize', 'characters'); c.inp = inp; c.el = d; d.appendChild(inp);
      inp.addEventListener('focus', () => { if (c.words.length === 1) dir = c.words[0].d; surligne(c); });
      inp.addEventListener('click', () => { if (c.words.length > 1 && document.activeElement === inp && inp.dataset.f) { dir = dir === 'h' ? 'v' : 'h'; surligne(c); } inp.dataset.f = 1; });
      inp.addEventListener('blur', () => { delete inp.dataset.f; });
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        const mv = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
        if (mv) { e.preventDefault(); const t = cell[key(x + mv[0], y + mv[1])]; if (t) { dir = mv[0] ? 'h' : 'v'; t.inp.focus(); } return; }
        if (e.key === 'Backspace' && !inp.value) { e.preventDefault(); const t = cell[dir === 'h' ? key(x - 1, y) : key(x, y - 1)]; if (t) { t.inp.value = ''; t.inp.focus(); verif(); } }
      });
      inp.addEventListener('keyup', (e) => e.stopPropagation());
      inp.addEventListener('input', () => {
        const v = inp.value.normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(-1); inp.value = v;
        if (v) { sfx && sfx('blip'); const t = cell[dir === 'h' ? key(x + 1, y) : key(x, y + 1)]; if (t && t.words.some(o => o.d === dir)) t.inp.focus(); }
        verif();
      });
      grid.appendChild(d);
    }
    const surligne = (c) => { Object.values(cell).forEach(q => q.el.classList.remove('mc-hl', 'mc-cur')); const o = c.words.find(w => w.d === dir) || c.words[0]; dir = o.d;
      Object.values(cell).forEach(q => { if (q.words.includes(o)) q.el.classList.add('mc-hl'); }); c.el.classList.add('mc-cur');
      wrap.querySelectorAll('.mc-indice').forEach(li => li.classList.toggle('on', +li.dataset.k === o.k)); };
    const box = document.createElement('div'); box.className = 'mc-box'; box.appendChild(grid);
    const ind = document.createElement('div'); ind.className = 'mc-indices';
    [['h', '➡️ Horizontal'], ['v', '⬇️ Vertical']].forEach(([d, t]) => { ind.insertAdjacentHTML('beforeend', `<div class="mc-t">${t}</div>`);
      mots.filter(o => o.d === d).sort((a, b) => a.num - b.num).forEach(o => ind.insertAdjacentHTML('beforeend', `<div class="mc-indice" data-k="${o.k}"><b>${o.num}.</b> ${o.indice} <i>(${o.m.length})</i></div>`)); });
    ind.querySelectorAll('.mc-indice').forEach(li => li.onclick = () => { const o = mots[+li.dataset.k]; dir = o.d; cell[key(o.x, o.y)].inp.focus(); });
    box.appendChild(ind); wrap.appendChild(box);
    const aide = document.createElement('button'); aide.className = 'pbtn'; aide.textContent = '💡 Une lettre'; aide.onclick = () => { const vides = Object.values(cell).filter(c => c.inp.value !== c.ch); if (!vides.length) return; const c = vides[Math.floor(Math.random() * vides.length)]; c.inp.value = c.ch; c.el.classList.add('mc-aide'); verif(); };
    const row = document.createElement('div'); row.className = 'row'; row.style.justifyContent = 'center'; row.appendChild(aide); wrap.appendChild(row); wrap.appendChild(res);
    function verif() {
      mots.forEach(o => { const ok = Object.values(cell).filter(c => c.words.includes(o)).every(c => c.inp.value === c.ch); const li = ind.querySelector(`[data-k="${o.k}"]`); if (ok && !li.classList.contains('ok')) sfx && sfx('coin'); li.classList.toggle('ok', ok); if (ok) Object.values(cell).forEach(c => { if (c.words.includes(o)) c.el.classList.add('mc-ok'); }); });
      const fini = Object.values(cell).every(c => c.inp.value === c.ch);
      if (fini && !won) { won = true; onWin(); sfx && sfx('success'); }
      res.textContent = won ? '🎉 Grille complète ! La suite est débloquée ▶' : `${ind.querySelectorAll('.mc-indice.ok').length}/${mots.length} mots trouvés`;
    }
    verif();
    return { destroy() {} };
  }

  /* ---------------- LANCER DE HACHE ---------------- */
  function hache(el, page, onWin, sfx) {
    const { wrap, res } = setup(el, page);
    const { cv, ctx } = makeCanvas(wrap); wrap.appendChild(res);
    const goal = page.objectif || 12, LANCERS = page.lancers || 5, CX = W / 2, CY = 118, RAY = 78;
    let etape = 0, ax = 0, ay = 0, lance = null, plantees = [], score = 0, n = 0, won = false, msg = '', msgT = 0, mille = false, t0 = performance.now(), fin = false;
    const tir = () => {
      if (won || lance) return;
      if (fin) { plantees = []; score = 0; n = 0; fin = false; mille = false; etape = 0; return; }
      if (etape === 0) { etape = 1; sfx && sfx('blip'); return; }
      etape = 0; n++; lance = { tx: CX + ax, ty: CY + ay, p: 0 }; sfx && sfx('blip');
    };
    cv.addEventListener('pointerdown', (e) => { e.preventDefault(); tir(); });
    const unk = bindKeys((e, d) => { if (d && e.code === 'Space') { e.preventDefault(); tir(); } });
    const dessHache = (x, y, rot, s) => { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s);
      ctx.fillStyle = '#7a4a24'; ctx.fillRect(-3, -4, 6, 46); ctx.fillStyle = '#5a3418'; ctx.fillRect(-3, 30, 6, 4); ctx.fillRect(-3, 38, 6, 3);
      ctx.fillStyle = '#9aa3ad'; ctx.beginPath(); ctx.moveTo(-3, -6); ctx.lineTo(-22, -14); ctx.quadraticCurveTo(-28, 0, -22, 12); ctx.lineTo(-3, 6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#dfe5ea'; ctx.beginPath(); ctx.moveTo(-22, -14); ctx.quadraticCurveTo(-28, 0, -22, 12); ctx.lineTo(-19, 9); ctx.quadraticCurveTo(-24, 0, -19, -11); ctx.closePath(); ctx.fill();
      ctx.restore(); };
    const stop = loop((dt) => {
      const t = (performance.now() - t0) / 1000;
      // mur en planches
      ctx.fillStyle = '#6b4226'; ctx.fillRect(0, 0, W, H);
      for (let y = 0; y < H; y += 32) { ctx.fillStyle = (y / 32) % 2 ? '#734829' : '#683f23'; ctx.fillRect(0, y, W, 31); ctx.fillStyle = '#4e2e17'; ctx.fillRect(0, y + 31, W, 1); }
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(0, H - 60, W, 60);
      // cible (rondin)
      ctx.fillStyle = '#4e2e17'; ctx.beginPath(); ctx.arc(CX + 3, CY + 5, RAY + 8, 0, 7); ctx.fill();
      ctx.fillStyle = '#d9b07a'; ctx.beginPath(); ctx.arc(CX, CY, RAY + 6, 0, 7); ctx.fill();
      [[RAY, '#f4efe4'], [RAY * 0.76, '#c8323c'], [RAY * 0.52, '#f4efe4'], [RAY * 0.3, '#c8323c'], [RAY * 0.12, '#ffd65a']].forEach(([r, c]) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(CX, CY, r, 0, 7); ctx.fill(); });
      ctx.strokeStyle = 'rgba(90,52,24,.35)'; ctx.lineWidth = 1; for (let r = 10; r < RAY; r += 9) { ctx.beginPath(); ctx.arc(CX, CY, r, 0, 7); ctx.stroke(); }
      plantees.forEach(p => dessHache(p.x + 12, p.y + 4, -0.5, 0.7));
      // visée : d'abord gauche-droite, puis haut-bas
      if (!lance && !won && !fin) {
        if (etape === 0) ax = Math.sin(t * 2.6) * (RAY + 20); else ay = Math.sin(t * 3.1) * (RAY + 20);
        ctx.strokeStyle = '#ffd65a'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
        ctx.beginPath(); ctx.moveTo(CX + ax, CY - RAY - 20); ctx.lineTo(CX + ax, CY + RAY + 20); ctx.stroke();
        if (etape === 1) { ctx.beginPath(); ctx.moveTo(CX - RAY - 20, CY + ay); ctx.lineTo(CX + RAY + 20, CY + ay); ctx.stroke(); }
        ctx.setLineDash([]);
        if (etape === 1) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(CX + ax, CY + ay, 7, 0, 7); ctx.stroke(); }
        dessHache(CX + 150, H - 80, -0.3 + Math.sin(t * 3) * 0.05, 1.1);
      }
      if (lance) {
        lance.p += 0.05 * dt; const p = Math.min(1, lance.p), x = CX + 150 + (lance.tx - CX - 150) * p, y = H - 80 + (lance.ty - (H - 80)) * p - Math.sin(p * Math.PI) * 40;
        dessHache(x, y, p * Math.PI * 4, 1.1 - p * 0.4);
        if (lance.p >= 1) {
          const d = Math.hypot(lance.tx - CX, lance.ty - CY); let pts = 0;
          if (d <= RAY * 0.12) { pts = 5; mille = true; msg = '🎯 Dans le mille !'; }
          else if (d <= RAY * 0.3) { pts = 4; msg = '+4'; } else if (d <= RAY * 0.52) { pts = 3; msg = '+3'; } else if (d <= RAY * 0.76) { pts = 2; msg = '+2'; } else if (d <= RAY) { pts = 1; msg = '+1'; } else msg = 'Raté ! 🙈';
          if (pts) { plantees.push({ x: lance.tx, y: lance.ty }); sfx && sfx(pts >= 4 ? 'coin' : 'blip'); } else sfx && sfx('error');
          score += pts; msgT = 60; lance = null;
          if ((score >= goal || mille) && !won) { won = true; onWin(); sfx && sfx('success'); }
          else if (n >= LANCERS && !won) fin = true;
        }
      }
      pixText(ctx, 'Points ' + score + '/' + goal, 14, H - 16, 10, '#fff', 'left');
      pixText(ctx, 'Haches ' + (LANCERS - n), W - 14, H - 16, 10, '#fff', 'right');
      if (msgT > 0) { msgT -= dt; pixText(ctx, msg, CX, CY + RAY + 34, 13, '#ffd65a'); }
      if (won) banner(ctx, 'VIKING ! 🪓', mille ? 'Dans le mille 🎯' : score + ' points');
      else if (fin) banner(ctx, 'Encore !', 'Clique pour réessayer');
      res.textContent = won ? '🎉 Gagné ! La suite est débloquée ▶' : fin ? 'Clique ou Espace pour recommencer' : etape === 0 ? 'Clique (ou Espace) pour bloquer la visée gauche-droite' : 'Et maintenant la hauteur : clique (ou Espace) pour lancer !';
    });
    return { destroy() { stop(); unk(); } };
  }

  window.MiniJeux = {
    create(el, page, onWin, sfx) {
      const f = { flappy, attrape, taupe, penalty, memory, grattage, pinata, motscroises, hache }[page.jeu];
      if (!f) { el.textContent = 'Jeu inconnu : ' + page.jeu; return { destroy() {} }; }
      return f(el, page, onWin, sfx);
    }
  };
})();
