(function () {
  const DL = window.DL, { Sim, Render: R, Net, clamp } = DL;
  const $ = (id) => document.getElementById(id);
  const cv = $('cv'), ctx = cv.getContext('2d'), mini = $('mini'), mctx = mini.getContext('2d');
  const NAME = { take: 'Take', hold: 'Hold', screen: 'Watch', reserve: 'Reserve', assault: 'Assault', suppress: 'Suppress', flank: 'Flank', block: 'Block', idle: 'Idle' };
  const SNAME = { bridge: 'Bridge', hill: 'Hill', village: 'Village', cross: 'Crossroads' };
  const RNAME = ['Order', 'In place', 'Contact', 'Pinned', 'Help!', "Can't", 'Losses', 'Falling back', 'Bridge taken'];
  const V = { cam: { x: 1800, y: 1100, z: 0.3 }, w: 1, h: 1, dpr: 1, rot: 0, team: 0 };
  const G = window.RC = { mode: null, B: null, S: null, V, speed: 1, net: null, warp: 1 };

  // ---------- view ----------
  const MW = () => V.map ? V.map.w : 3600, MH = () => V.map ? V.map.h : 2200;
  function fitZ() { return V.rot ? Math.min(V.w / MH(), (V.h - 170) / MW()) : Math.min(V.w / MW(), V.h / MH()); }
  function fit() { V.cam.z = fitZ(); V.cam.x = MW() / 2; V.cam.y = MH() / 2; }
  function resize() {
    const old = V.rot, first = V.w === 1;
    V.w = innerWidth; V.h = innerHeight; V.dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = V.w * V.dpr; cv.height = V.h * V.dpr;
    V.rot = V.h > V.w * 1.1 ? (V.team ? 2 : 1) : 0;
    if (first || old !== V.rot) fit();
  }
  addEventListener('resize', resize);
  function zoomAt(f, sx, sy) {
    const a = R.toWorld(V, sx, sy);
    V.cam.z = clamp(V.cam.z * f, fitZ() * 0.8, 2.5);
    const b = R.toWorld(V, sx, sy);
    V.cam.x += a[0] - b[0]; V.cam.y += a[1] - b[1]; clampCam();
  }
  function clampCam() { V.cam.x = clamp(V.cam.x, 0, MW()); V.cam.y = clamp(V.cam.y, 0, MH()); }
  function pan(dx, dy) { const d = R.toWorldD(V, dx, dy); V.cam.x -= d[0]; V.cam.y -= d[1]; clampCam(); }

  const ptrs = new Map(); let moved = 0, pinch = 0;
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); if (ptrs.size === 1) moved = 0; else { moved = 99; pinch = 0; } });
  cv.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p[0], dy = e.clientY - p[1];
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 1) { moved += Math.abs(dx) + Math.abs(dy); if (moved > 8) pan(dx, dy); }
    else {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoomAt(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      pinch = d; pan(dx / 2, dy / 2);
    }
  });
  cv.addEventListener('pointerup', (e) => { if (ptrs.has(e.pointerId) && ptrs.size === 1 && moved <= 8) tap(e.clientX, e.clientY); ptrs.delete(e.pointerId); pinch = 0; });
  cv.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); pinch = 0; });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX, e.clientY); }, { passive: false });
  const miniGo = (e) => { const r = mini.getBoundingClientRect(); V.cam.x = (e.clientX - r.left) / r.width * MW(); V.cam.y = (e.clientY - r.top) / r.height * MH(); clampCam(); };
  mini.addEventListener('pointerdown', (e) => { mini.setPointerCapture(e.pointerId); miniGo(e); });
  mini.addEventListener('pointermove', (e) => { if (e.buttons) miniGo(e); });

  function tap(x, y) {
    const S = G.S; if (!S || !S.snap || S.snap.end) return;
    const d = (wx, wy) => { const p = R.toScreen(V, wx, wy); return Math.hypot(p[0] - x, p[1] - y); };
    let spot = -1, bd = 30;
    for (const s of V.map.spots) { const k = d(s.x, s.y) - (s.kind === 'bridge' ? 6 : 0); if (k < bd) { bd = k; spot = s.id; } }
    let pl = -1, pd = 22;
    const zr = V.cam.z / (V.fitZ || 0.3);
    if (zr < 1.7 && S.snap.sz) {
      const top = (S.snap.un || []).find(u => u[2] < 0);
      const lv = top && zr < 1.3 ? top[1] - 1 : 2;
      for (const u of S.snap.un || []) if (u[1] === lv && u[5] > 0) { const k = d(u[3], u[4]); if (k < 34) { pd = k; pl = u[0]; } }
      if (pl >= 0) return select(pl);
    }
    for (const p of S.snap.pl) { if (!alive(p[0])) continue; const k = d(p[1], p[2]); if (k < pd) { pd = k; pl = p[0]; } }
    if (pl < 0 && spot < 0) for (const s of Object.values(S.sq)) if (s.team === V.team) { const k = d(s.x, s.y); if (k < 24 && (pl < 0 || k < pd)) { pd = k; pl = s.pl; } }
    if (pl >= 0 && (spot < 0 || (pd < bd && S.sel < 0))) return select(pl);
    if (spot >= 0) return pick(spot);
    close();
  }
  const alive = (pl) => Object.values(G.S.sq).filter(s => s.pl === pl).reduce((a, s) => a + s.n, 0);

  // ---------- state ----------
  function startView(seed, map, team) {
    V.team = team; V.map = map || DL.MapGen.generate(seed, G.size || 0); V.fitZ = fitZ(); V.terrain = R.buildTerrain(V.map);
    G.S = { snap: null, brain: null, sq: {}, pops: [], seen: 0, sel: -1, pick: -1, hi: 0, who: -1, keys: {}, local: [] };
    $('feed').innerHTML = ''; $('chips').innerHTML = ''; $('plts').innerHTML = '';
    $('lobby').hidden = true; $('endS').hidden = true; $('game').hidden = false;
    $('bSpeed').hidden = G.mode !== 'solo'; G.speed = 1; $('bSpeed').textContent = '1×';
    $('bAgain').disabled = false; $('bAgain').textContent = '🔁 Rematch';
    $('s0').classList.toggle('me', team === 0); $('s1').classList.toggle('me', team === 1);
    close(); resize(); fit();
    if (!V.rot && V.w < 1000) V.cam.z = fitZ() * 1.25;
  }
  function apply(snap) {
    const S = G.S, now = performance.now(), keep = {};
    const span = S.at ? clamp(now - S.at, 100, 500) : 0;
    for (const a of snap.sq) {
      const o = S.sq[a[0]];
      const s = o || { id: a[0], team: a[0] < 9 ? 0 : 1, pl: Math.floor(a[0] / 3), x: a[1], y: a[2] };
      s.x0 = s.x; s.y0 = s.y; s.x1 = a[1]; s.y1 = a[2]; s.t0 = now; s.span = span;
      s.n = a[3]; s.st = a[4]; s.face = a[5] / 10; s.tgt = a[6];
      s.role = a[7] || 0; s.tx = a[8]; s.ty = a[9]; s.pin = a[10];
      keep[a[0]] = s;
    }
    S.sq = keep; S.snap = snap; S.at = now;
    for (const e of snap.ev) {
      if (e[0] <= S.seen) continue;
      S.seen = e[0];
      if (e[1] !== 0) S.pops.push({ k: e[1], x: e[2], y: e[3], at: now });
      feed(e);
    }
    S.pops = S.pops.filter(p => now - p.at < 3000);
    S.local = S.local.filter(l => now - l.at < 1500 && !snap.pe.some(p => p[1] === l.s));
    hud();
  }
  const NAMES = ['Lindqvist', 'Nakamura', 'Okafor', 'Reyes', 'Haddad', 'Kowalski', 'Moreau', 'Singh', 'Novak', 'Costa', 'Bauer', 'Tanaka', 'Mensah', 'Ivanov', 'Silva', 'Park', 'Dubois', 'Khan', 'Rossi', 'Andersen', 'Osei', 'Petrov', 'Fischer', 'Yamamoto', 'Garcia', 'Novotny', 'Larsen', 'Mwangi', 'Sato', 'Weber', 'Diallo', 'Horvat', 'Kim', 'Berg', 'Ali', 'Novakova', 'Schmidt', 'Lopez', 'Johansson', 'Adeyemi'];
  const RANK = { 1: 'Lt.', 2: 'Capt.', 3: 'Maj.', 4: 'Col.' };
  function officerName(id) {
    const n = G.S && G.S.snap; if (!n) return '';
    const u = (n.un || []).find(q => q[0] === id);
    const lv = u ? u[1] : 1;
    const h = (DL.hashStr((V.map ? V.map.seed : '') + '|' + id + '|' + V.team) >>> 0) % NAMES.length;
    return RANK[lv] + ' ' + NAMES[h];
  }
  function spotShort(i) { if (i < 0 || !V.map.spots[i]) return ''; const sp = V.map.spots[i]; return sp.kind === 'bridge' ? '🌉' + (i + 1) : R.SPOT[sp.kind]; }
  function feed(e) {
    const el = document.createElement('div'); el.className = 'fi' + (e[6] ? ' up' : '') + (e[7] ? ' dec' : '');
    const who = e[4];
    if (e[1] === 8 && e[5] >= 0 && V.map.spots[e[5]] && V.map.spots[e[5]].kind !== 'bridge') return;
    let txt;
    if (e[7]) {
      const task = e[9] ? '🪑 reserve' : e[8] >= 0 ? R.ICON[K[e[8]]] + ' ' + NAME[K[e[8]]] + ' ' + spotShort(e[5]) : '💤';
      txt = '<b class="nm">' + officerName(who) + '</b> 📜 ' + task;
    } else if (e[6]) {
      txt = '<b class="nm">' + officerName(who) + '</b> ' + R.REP[e[1]] + ' ' + RNAME[e[1]] + ' ' + spotShort(e[5]);
    } else {
      txt = (who >= 0 ? '<b style="background:' + R.TEAM[V.team] + '">' + R.unitLabel(G.S, who) + '</b>' : '') + R.REP[e[1]] + ' ' + RNAME[e[1]];
    }
    el.innerHTML = txt;
    el.onclick = () => { V.cam.x = e[2]; V.cam.y = e[3]; V.cam.z = Math.max(V.cam.z, 0.6); };
    const f = $('feed'); f.prepend(el);
    while (f.children.length > 6) f.lastChild.remove();
    setTimeout(() => el.remove(), 14000);
  }

  // ---------- orders ----------
  function send(o) {
    if (G.mode === 'guest') { Net.req('games/' + G.net.id + '/o', 'POST', Object.assign({ r: G.net.round }, o)).catch(() => {}); }
    else if (o.a === 'pause') G.B.paused = !!o.v;
    else Sim.order(G.B, 0, o);
    if (o.a === 'add') G.S.local.push({ s: o.s, k: o.k, at: performance.now() });
    if (G.B) refresh();
  }
  function refresh() { G.S.brain = Sim.brains(G.B, 0); apply(Sim.snapshot(G.B, 0)); }

  // ---------- HUD ----------
  const K = Sim.KINDS;
  const taskTxt = (s, k, h) => R.ICON[k] + ' ' + R.spotName(V.map, s) + (h ? ' ⭐' : '');
  function setHTML(id, html) { if (G.S.keys[id] !== html) { G.S.keys[id] = html; $(id).innerHTML = html; return true; } return false; }
  function hud() {
    const S = G.S, n = S.snap;
    for (const t of [0, 1]) { const el = $('s' + t); el.lastChild.textContent = n.sc[t]; el.firstChild.style.width = Math.min(100, n.sc[t] / (n.lim ? n.lim[1] : Sim.P.goal) * 100) + '%'; }
    const left = Math.max(0, Math.ceil((n.lim ? n.lim[0] : Sim.P.time) - n.t));
    $('clock').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    setHTML('zones', n.z.slice(0, n.nb || 3).map((z, i) => '<span style="background:' + (z[1] ? '#ca8a04' : z[0] < 0 ? '#64748b' : R.TEAM[z[0]]) + '">' + (i + 1) + '</span>').join(''));
    $('bPause').textContent = n.pa ? '▶️' : '⏸️';

    let ch = n.tk.map((t, i) => '<div class="chip" data-s="' + t[0] + '" data-i="' + i + '">' + taskTxt(t[0], K[t[1]], t[2]) + '<button data-del="' + t[0] + '">✕</button></div>').join('');
    ch += n.ov.map(t => '<div class="chip" data-s="' + t[1] + '"><b>' + R.unitLabel(S, t[0]) + '</b>&nbsp;' + taskTxt(t[1], K[t[2]], t[3]) + '<button data-del="' + t[1] + '" data-p="' + t[0] + '">✕</button></div>').join('');
    ch += n.pe.map(t => '<div class="chip pend">📻 ' + taskTxt(t[1], K[t[2]], t[3]) + '</div>').join('');
    ch += S.local.map(t => '<div class="chip pend">📻 ' + taskTxt(t.s, t.k, 0) + '</div>').join('');
    if (!ch) ch = '<div class="hint pulse">👆 Tap a 🌉 to give orders</div>';
    if (!drag) setHTML('chips', ch);

    setHTML('plts', '<button data-pl="co" class="' + (S.sel === 'co' ? 'on' : '') + '">🧠<span class="hp"><i style="width:' + Math.round(n.al[V.team] / Math.max(1, n.al[V.team] > 72 ? n.al[V.team] : 72) * 100) + '%"></i></span></button>' +
      (n.sz ? subsAll().map(u => '<button data-pl="' + u[0] + '" class="' + (S.sel === u[0] ? 'on' : '') + '"><span><b>' + R.unitLabel(S, u[0]) + '</b> ' + (u[9][0] ? R.ICON[K[u[9][0][1]]] : '💤') + (u[8] && u[7] >= 0 ? ' ' + R.REP[u[7]] : '') + '</span><span class="hp"><i style="width:' + Math.round(u[6] ? u[5] / u[6] * 100 : 0) + '%"></i></span></button>').join('')
      : n.pl.map(p => {
        const a = alive(p[0]), b = S.brain && S.brain.pl.find(q => q.id === p[0]);
        const ic = !a ? '💀' : b && b.tk[0] ? R.ICON[b.tk[0][1]] : '💤';
        return '<button data-pl="' + p[0] + '" class="' + (S.sel === p[0] ? 'on' : '') + '"><span><b>' + R.unitLabel(S, p[0]) + '</b> ' + ic + '</span><span class="hp"><i style="width:' + Math.round(a / 24 * 100) + '%"></i></span></button>';
      }).join('')));
    if (S.pick < 0 && S.sel !== -1) info();

    let ban = '';
    const N = G.net;
    if (N && N.gone) ban = N.gone;
    else if (n.pa) ban = '⏸️ Paused';
    $('banner').hidden = !ban || !!n.end; $('banner').textContent = ban;
    if (n.end && $('endS').hidden) showEnd();
  }
  $('plts').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; const v = b.dataset.pl === 'co' ? 'co' : +b.dataset.pl; if (G.S.sel === v) close(); else select(v); };

  // chips: tap to look, drag sideways to reorder, drag up to remove
  let drag = null;
  $('chips').addEventListener('pointerdown', (e) => {
    const c = e.target.closest('.chip'); if (!c || e.target.closest('button') || c.dataset.s == null) return;
    drag = { c, x: e.clientX, y: e.clientY, on: false }; c.setPointerCapture(e.pointerId);
  });
  $('chips').addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 10 && drag.c.dataset.i != null) { drag.on = true; drag.c.classList.add('drag'); }
    if (drag.on) drag.c.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  });
  $('chips').addEventListener('pointerup', (e) => {
    if (!drag) return;
    const { c, on, y } = drag; drag = null;
    const s = +c.dataset.s;
    c.style.transform = ''; c.classList.remove('drag');
    if (!on) { const sp = V.map.spots[s]; V.cam.x = sp.x; V.cam.y = sp.y; return; }
    G.S.keys.chips = '';
    if (y - e.clientY > 60) return send({ a: 'del', s });
    let i = 0;
    for (const o of $('chips').querySelectorAll('.chip[data-i]')) { if (o === c) continue; const r = o.getBoundingClientRect(); if (e.clientX > r.left + r.width / 2) i++; }
    send({ a: 'move', s, i });
  });
  $('chips').addEventListener('pointercancel', () => { drag = null; G.S.keys.chips = ''; });
  $('chips').addEventListener('click', (e) => { const b = e.target.closest('button[data-del]'); if (b) send({ a: 'del', s: +b.dataset.del, p: b.dataset.p == null ? -1 : +b.dataset.p }); });

  // ---------- sheet ----------
  function sheet(html) { $('sheet').hidden = false; document.body.classList.add('sheetopen'); setHTML('sheet', html); }
  function close() { const S = G.S; S.sel = -1; S.pick = -1; $('sheet').hidden = true; document.body.classList.remove('sheetopen'); if (S.snap) hud(); }
  function select(pl) { G.S.sel = pl; G.S.pick = -1; hud(); }
  function pick(i) {
    const S = G.S;
    S.who = typeof S.sel === 'number' && S.sel >= 0 ? S.sel : -1;
    const ex = S.snap.tk.find(t => t[0] === i);
    S.hi = ex ? ex[2] : 0; S.pick = i; S.sel = -1; picker(); hud();
  }
  function subsAll() {
    const n = G.S.snap, top = (n.un || []).find(u => u[2] < 0);
    return top ? top[10].map(id => n.un.find(q => q[0] === id)).filter(Boolean) : [];
  }
  function subs() {
    const n = G.S.snap;
    if (!n.sz) return n.pl.filter(p => alive(p[0])).map(p => p[0]);
    const top = (n.un || []).find(u => u[2] < 0);
    return top ? top[10].filter(id => { const u = n.un.find(q => q[0] === id); return u && u[5] > 0; }) : [];
  }
  function picker() {
    const S = G.S, sp = V.map.spots[S.pick];
    const ex = S.snap.tk.find(t => t[0] === S.pick);
    sheet('<div class="sh">' + R.SPOT[sp.kind] + ' ' + SNAME[sp.kind] + (sp.kind === 'bridge' ? ' ' + (sp.id + 1) : '') +
      '<button data-hi="1" class="' + (S.hi ? 'on' : '') + '" style="margin-left:auto;min-height:34px;padding:2px 10px;font-size:15px">' + (S.hi ? '⭐ High' : '☆ Normal') + '</button>' +
      '<button class="x" data-x="1" style="margin-left:0">✕</button></div>' +
      '<div class="opts">' + K.map(k => '<button data-k="' + k + '" class="' + (ex && K[ex[1]] === k ? 'on' : '') + '"><span>' + R.ICON[k] + '</span>' + NAME[k] + '</button>').join('') + '</div>' +
      '<div class="opts small"><button data-w="-1" class="' + (S.who < 0 ? 'on' : '') + '">🧠 Auto</button>' +
      subs().map(p => '<button data-w="' + p + '" class="' + (S.who === p ? 'on' : '') + '"><b>' + R.unitLabel(S, p) + '</b></button>').join('') + '</div>');
  }
  function bars(top) {
    if (!top || !top.length) return '<div class="muted">💤 No orders yet</div>';
    top = top.map(o => { const m = []; for (const g of o[1]) { const e = m.find(q => q[2] === g[2] && (q[1] === g[1] || g[2] === 'reserve')); if (e) e[0] += g[0]; else m.push(g.slice()); } return [o[0], m]; });
    return '<div class="lbl">Options scored</div>' + top.map((o, i) => '<div class="bar ' + (i ? '' : 'win') + '" title="' + o[1].map(g => g[0] + ' ' + NAME[g[2]]).join(', ') + '"><i style="width:' + clamp(o[0], 0, 100) + '%"></i><span>' +
      o[1].map(g => g[0] + R.ICON[g[2]] + (g[1] >= 0 && g[2] !== 'reserve' && (G.S.sel === 'co' || new Set(o[1].filter(q => q[1] >= 0).map(q => q[1])).size > 1) ? R.spotName(V.map, g[1]) : '')).join(' · ') +
      '</span><span>' + (o[0] / 100).toFixed(2) + '</span></div>').join('');
  }
  const LNAME = ['Squad', 'Platoon', 'Company', 'Battalion', 'Brigade'];
  const LICON = ['•', '🔰', '🎖️', '⭐⭐', '⭐⭐⭐'];
  function splitLine(best, u) {
    if (!best) return '';
    return '<div style="font-size:14px">🧩 ' + best[1].map(g => g[0] + '× ' + (g[2] === 'reserve' ? '🪑' : R.ICON[g[2]] + R.spotName(V.map, g[1]))).join(' · ') + '</div>';
  }
  function info() {
    const S = G.S, br = S.brain || { co: [], pl: [] };
    const x = '<button class="x" data-x="1">✕</button>';
    if (S.sel === 'co') return sheet('<div class="sh">🧠 ' + LNAME[(S.snap.sz || 0) + 2] + ' plan' + x + '</div>' + bars(br.co));
    const hu = (S.snap.un || []).find(u => u[0] === S.sel);
    if (hu) {
      const b = (br.units && br.units[hu[0]]) || { tk: [], top: [] };
      return sheet('<div class="sh">' + LICON[hu[1]] + ' ' + LNAME[hu[1]] + ' ' + R.unitLabel(S, hu[0]) + ' <span style="font-weight:400;font-size:15px">🪖' + hu[5] + '</span>' + x + '</div>' +
        '<div>📜 ' + (hu[9].length ? hu[9].map(t => taskTxt(t[0], K[t[1]], t[2]) + ' ' + NAME[K[t[1]]]).join(' + ') : '💤 Idle') + (S.snap.ov.some(t => t[0] === hu[0]) ? ' 🔒' : '') + '</div>' +
        splitLine(b.top && b.top[0], hu) +
        bars(b.top) +
        '<div class="opts small"><button data-look="1">🔍</button>' + (S.snap.ov.some(t => t[0] === hu[0]) ? '<button data-free="1">🧠 Auto</button>' : '') + '</div>');
    }
    const b = br.pl.find(q => q.id === S.sel) || { tk: [], top: [] };
    const ov = S.snap.ov.find(t => t[0] === S.sel);
    const roles = {};
    for (const s of Object.values(S.sq)) if (s.pl === S.sel) { const r = Sim.ROLES[s.role]; roles[r] = (roles[r] || 0) + 1; }
    sheet('<div class="sh">Platoon ' + R.unitLabel(S, S.sel) + ' <span style="font-weight:400;font-size:15px">🪖' + alive(S.sel) + '</span>' + x + '</div>' +
      '<div>📜 ' + (b.tk.length ? b.tk.map(t => taskTxt(t[0], t[1], t[2]) + ' ' + NAME[t[1]]).join(' + ') : '💤 Idle') + (ov ? ' 🔒' : '') + '</div>' +
      '<div style="font-size:14px">' + Object.keys(roles).map(r => roles[r] + '× ' + R.ICON[r] + ' ' + NAME[r]).join(' · ') + '</div>' +
      bars(b.top) +
      '<div class="opts small"><button data-look="1">🔍</button>' + (ov ? '<button data-free="1">🧠 Auto</button>' : '') + '<span class="muted" style="flex:3;align-self:center;font-size:13px">👆 Tap a spot to send ' + R.unitLabel(S, S.sel) + ' there</span></div>');
  }
  $('sheet').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset, S = G.S;
    if (d.x) close();
    else if (d.hi) { S.hi = S.hi ? 0 : 1; picker(); }
    else if (d.w != null) { S.who = +d.w; picker(); }
    else if (d.k) { const o = { a: 'add', s: S.pick, k: d.k, h: S.hi, p: S.who }; close(); send(o); }
    else if (d.look) { const p = S.snap.pl.find(q => q[0] === S.sel) || (S.snap.un || []).find(q => q[0] === S.sel); if (p) { V.cam.x = p[1]; V.cam.y = p[2]; V.cam.z = 0.7; } }
    else if (d.free) { send({ a: 'del', s: 0, p: S.sel }); close(); }
  };

  // ---------- command tree ----------
  let treeOn = false, treeAt = 0;
  function renderTree() {
    const S = G.S; if (!S || !S.snap || !treeOn) return;
    const n = S.snap, br = S.brain || {};
    const top = (n.un || []).find(u => u[2] < 0);
    let html = '<div class="sh">🌳 ' + LICON[(n.sz || 0) + 2] + '<button class="x" data-tx="1">✕</button></div>';
    const row = (id, depth) => {
      const u = (n.un || []).find(q => q[0] === id), p = n.pl.find(q => q[0] === id);
      let lv, al, full, tk, rep, kids;
      if (u) { lv = u[1]; al = u[5]; full = u[6]; tk = u[9]; rep = u[8] && u[7] >= 0 ? R.REP[u[7]] : ''; kids = u[10]; }
      else if (p) { lv = 1; al = p[5]; full = 24; tk = ((br.pl || []).find(b => b.id === id) || { tk: [] }).tk.map(t => [t[0], typeof t[1] === 'string' ? K.indexOf(t[1]) : t[1], t[2]]); rep = p[7] && p[6] >= 0 ? R.REP[p[6]] : ''; kids = []; }
      else return '';
      const f = full ? al / full : 0;
      let h = '<button class="trow' + (S.sel === id ? ' on' : '') + '" data-tu="' + id + '" style="padding-left:' + (6 + depth * 16) + 'px"><span class="tn">' + LICON[lv] + ' <b>' + (lv > 1 && u && u[2] < 0 ? '' : R.unitLabel(S, id)) + '</b> <small class="onm">' + officerName(id).split(' ').slice(1).join(' ') + '</small></span>' +
        '<span class="hp"><i style="width:' + Math.round(f * 100) + '%"></i></span><span class="tt">' + (tk.length ? tk.map(t => t[1] === 3 ? '🪑' : (R.ICON[K[t[1]]] || '') + R.spotName(V.map, t[0]) + (t[2] ? '⭐' : '')).join('') : '💤') + '</span><span class="tr">' + rep + '</span></button>';
      if (lv > 1) for (const k of kids) h += row(k, depth + 1);
      return h;
    };
    if (top) html += row(top[0], 0);
    $('tree').innerHTML = html;
  }
  $('bTree').onclick = () => { treeOn = !treeOn; $('tree').hidden = !treeOn; if (treeOn) { close(); renderTree(); } };
  $('tree').onclick = (e) => {
    if (e.target.closest('[data-tx]')) { treeOn = false; $('tree').hidden = true; return; }
    const b = e.target.closest('[data-tu]'); if (!b) return;
    const id = +b.dataset.tu; select(id);
    const u = (G.S.snap.un || []).find(q => q[0] === id) || G.S.snap.pl.find(q => q[0] === id);
    if (u) { V.cam.x = u[u.length > 8 && G.S.snap.un.includes(u) ? 3 : 1]; V.cam.y = u[u.length > 8 && G.S.snap.un.includes(u) ? 4 : 2]; }
    renderTree();
  };
  setInterval(() => { if (treeOn) renderTree(); }, 700);

  function showEnd() {
    const n = G.S.snap, w = n.end[0];
    $('endS').hidden = false;
    close();
    $('eIcon').textContent = w < 0 ? '🤝' : w === V.team ? '🏆' : '💀';
    $('eTitle').textContent = w < 0 ? 'Draw' : w === V.team ? 'You win!' : (G.mode === 'solo' ? 'AI wins' : (w ? 'Red' : 'Blue') + ' wins');
    $('eScore').innerHTML = '<span style="color:#60a5fa">🔵 ' + n.sc[0] + '</span> – <span style="color:#f87171">' + n.sc[1] + ' 🔴</span>';
    $('eWhy').textContent = ({ goal: 'Reached ' + (n.lim ? n.lim[1] : Sim.P.goal) + ' points', time: 'Time up', wipe: 'Army wiped out' }[n.end[1]] || '') + ' · 🪖 ' + n.al[0] + ' vs ' + n.al[1];
    $('endS').hidden = false;
  }

  // ---------- loop ----------
  let last = performance.now(), acc = 0, pub = 0;
  function tick() {
    const now = performance.now(), dt = Math.min(1, (now - last) / 1000); last = now;
    const B = G.B;
    if (!B || G.mode === 'guest') return;
    acc += dt * G.speed * G.warp;
    let k = 0;
    while (acc >= 0.1 && k++ < 400) { Sim.step(B, 0.1); acc -= 0.1; }
    if (now - pub >= 200) { pub = now; refresh(); if (G.net) publish(now); }
  }
  setInterval(tick, 50);
  function frame(now) {
    requestAnimationFrame(frame);
    const S = G.S;
    if (!S || !S.snap) return;
    for (const s of Object.values(S.sq)) { const f = s.span ? Math.min(1, (now - s.t0) / s.span) : 1; s.x = s.x0 + (s.x1 - s.x0) * f; s.y = s.y0 + (s.y1 - s.y0) * f; }
    R.draw(ctx, V, S, now);
    R.drawContested(ctx, V, S, now);
    R.drawFights(ctx, V, S, now);
    R.minimap(mctx, V, S, 150, 92);
  }
  requestAnimationFrame(frame);

  // ---------- solo ----------
  const LS = Net.ls;
  const SIZE_ICON = ['🎖️', '⭐⭐', '⭐⭐⭐'];
  let soloSaveAt = 0;
  let pickSize = LS0('rc-size') || 0;
  function LS0(k) { try { return JSON.parse(localStorage.getItem(k)) || 0; } catch (e) { return 0; } }
  function solo(saved) {
    leaveNet(false); G.mode = 'solo';
    G.B = saved ? Sim.load(saved.b) : Sim.create(DL.randomSeed(), [0, 1], pickSize);
    G.size = G.B.size || 0;
    startView(G.B.seed, G.B.map, 0); refresh();
    soloSaveAt = 0;
  }
  function saveSolo() {
    if (G.mode !== 'solo' || !G.B) return;
    if (G.B.over) return LS.del('rc-solo');
    LS.set('rc-solo', { at: Date.now(), size: G.B.size || 0, t: Math.round(G.B.time), b: Sim.save(G.B) });
  }

  // ---------- lobby screens ----------
  const msg = (t) => { $('lMsg').textContent = t; };
  const PANES = ['lMain', 'lPublic', 'lHost', 'lPw', 'lWait'];
  let listOff = null, listData = null, listTick = null, pwTarget = null;
  function pane(id) {
    $('lobby').hidden = false; $('game').hidden = true; $('endS').hidden = true;
    for (const p of PANES) $(p).hidden = p !== id;
    msg('');
    if (id !== 'lPublic') stopList();
    if (id === 'lMain') refreshContinue();
  }
  const myName = () => ($('pname').value || '').trim().slice(0, 14) || 'Player';
  $('pname').value = LS.get('rc-name') || '';
  $('pname').oninput = () => LS.set('rc-name', $('pname').value.trim().slice(0, 14));
  const fmtT = (t) => { try { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STALE = 120000;

  function refreshContinue() {
    const sv = LS.get('rc-solo');
    $('bContSolo').hidden = !(sv && sv.b);
    if (sv) $('contSoloInfo').textContent = SIZE_ICON[sv.size || 0] + ' ' + fmtT(sv.at);
    const m = LS.get('rc-mine');
    $('bContOn').hidden = !m;
    if (m) $('contOnInfo').textContent = (m.role === 'host' ? '🔵 ' : '🔴 ') + (m.name || '') ;
  }

  function stopList() { if (listOff) listOff(); listOff = null; clearInterval(listTick); listTick = null; }
  function openPublic() {
    pane('lPublic');
    $('glist').innerHTML = '<div class="empty">⏳</div>';
    listOff = Net.listen('lobby', (d) => { listData = d || {}; renderList(); });
    listTick = setInterval(renderList, 10000);
  }
  function renderList() {
    if ($('lPublic').hidden || !listData) return;
    const now = Date.now(), mine = LS.get('rc-mine');
    const rows = Object.entries(listData).filter(([id, g]) => g && now - (g.at || 0) < STALE && (!g.full || (mine && mine.id === id)))
      .sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
    // tidy very old leftovers
    for (const [id, g] of Object.entries(listData)) if (g && now - (g.at || 0) > 86400000) Net.req('lobby/' + id, 'DELETE').catch(() => {});
    if (!rows.length) { $('glist').innerHTML = '<div class="empty">🌐 ∅</div>'; return; }
    $('glist').innerHTML = rows.map(([id, g]) => '<button class="g" data-id="' + esc(id) + '"><span style="font-size:24px">' + (g.lock ? '🔒' : '🌐') + '</span>' +
      '<span class="gi"><b>' + esc(g.name) + '</b><small>' + esc(g.host || '') + ' · ' + fmtT(g.made || g.at) + ' · ' + SIZE_ICON[g.size || 0] + '</small></span><span>➜</span></button>').join('');
  }
  $('glist').onclick = (e) => {
    const b = e.target.closest('.g'); if (!b) return;
    const id = b.dataset.id, g = listData && listData[id]; if (!g) return;
    const mine = LS.get('rc-mine');
    if (mine && mine.id === id) return resumeOnline();
    if (g.lock) { pwTarget = id; pane('lPw'); $('pwName').textContent = g.name; $('jpw').value = ''; $('jpw').focus(); return; }
    joinGame(id, '');
  };

  // ---------- online ----------
  const G_ = (id, p) => 'games/' + id + (p ? '/' + p : '');
  function leaveNet(quit) {
    const N = G.net; if (!N) return;
    G.net = null; N.off.forEach(f => f()); clearInterval(N.iv);
    if (!quit) { if (N.host && G.B) saveHost(true); return; } // reload / navigation: keep everything
    LS.del('rc-mine');
    if (N.host) {
      Net.req('lobby/' + N.id, 'DELETE', undefined, true).catch(() => {});
      Net.req(G_(N.id, 'meta/left'), 'PUT', 1, true).catch(() => {});
    } else Net.req(G_(N.id, 'g'), 'PUT', 0, true).catch(() => {});
  }
  function home() {
    saveSolo();
    leaveNet(true); G.mode = null; G.B = null; G.S = null;
    pane('lMain');
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  }
  async function hostGame() {
    msg('⏳');
    const id = Net.newId();
    const name = ($('gname').value || '').trim().slice(0, 24) || myName() + ' · ' + fmtT(Date.now());
    const pw = $('gpw').value || '';
    try {
      const hash = pw ? await Net.sha(id + ':' + pw) : '';
      const size = pickSize;
      await Net.req(G_(id), 'PUT', { meta: { host: Net.cid, hn: myName(), at: Date.now(), round: 0, size, name } });
      await Net.req('lobby/' + id, 'PUT', { name, host: myName(), lock: !!pw, pw: hash, at: Date.now(), made: Date.now(), size, full: 0 });
      LS.set('rc-mine', { id, role: 'host', name });
      host(id, null, false);
    } catch (e) { msg('⚠️ No connection'); }
  }
  function listAgain(N) {
    // host back before anyone joined: refresh listing heartbeat
    Net.req('lobby/' + N.id, 'PATCH', { at: Date.now() }).catch(() => {});
  }
  function host(id, saved, started) {
    const N = G.net = { id, host: true, off: [], round: 0, gSeen: 0, gVal: 0, ready: {}, bAt: 0, busy: false, done: {}, lbAt: 0, svAt: 0 };
    G.mode = 'host';
    LS.set('rc-mine', Object.assign(LS.get('rc-mine') || {}, { id, role: 'host' }));
    N.size = (N.meta && N.meta.size) || 0;
    if (saved) { G.B = Sim.load(saved.b); G.size = G.B.size || 0; N.round = saved.round || 1; N.gSeen = performance.now(); startView(G.B.seed, G.B.map, 0); refresh(); Net.req(G_(id, 'meta/left'), 'PUT', 0).catch(() => {}); }
    else if (started) { /* filled but no save yet: wait for meta listener to start the round */ }
    else { pane('lWait'); $('waitSide').textContent = '🔵 You are Blue'; $('waitTxt').textContent = '⏳ Waiting for 🔴…'; }
    N.off.push(Net.listen(G_(id, 'meta'), (m) => {
      if (G.net !== N || !m) return;
      N.meta = m;
      if (m.size != null) N.size = m.size;
      if (m.guest && !N.round) newRound();
    }));
    N.off.push(Net.listen(G_(id, 'g'), (v) => {
      if (G.net !== N || v == null) return;
      if (v === 0) N.gSeen = -1e9; else if (v !== N.gVal) { N.gVal = v; N.gSeen = performance.now(); }
    }));
    N.off.push(Net.listen(G_(id, 'o'), (os) => {
      if (G.net !== N || !os) return;
      for (const k of Object.keys(os).sort()) {
        if (N.done[k]) continue; N.done[k] = 1;
        const o = os[k];
        Net.req(G_(id, 'o/' + k), 'DELETE').catch(() => {});
        if (!G.B || o.r !== N.round) continue;
        if (o.a === 'pause') G.B.paused = !!o.v;
        else if (o.a === 'again') again(1);
        else Sim.order(G.B, 1, o);
      }
    }));
    N.iv = setInterval(() => {
      const now = Date.now();
      if (!G.B) { if (now - N.lbAt > 15000) { N.lbAt = now; listAgain(N); } return; }
      const away = performance.now() - N.gSeen > 12000;
      if (away && !N.away) { N.away = true; N.wasPaused = G.B.paused; G.B.paused = true; }
      if (!away && N.away) { N.away = false; G.B.paused = !!N.wasPaused; }
      N.gone = away ? '📵 🔴 disconnected. They can rejoin from 🌐' : '';
      if (away && G.B.over) $('eWhy').textContent = '📵 🔴 left';
      if (now - N.svAt > 4000) { N.svAt = now; saveHost(false); }
    }, 1000);
  }
  function saveHost(keep) {
    const N = G.net; if (!N || !N.host || !G.B) return;
    const sv = { round: N.round, at: Date.now(), b: Sim.save(G.B) };
    LS.set('rc-hsave', Object.assign({ id: N.id }, sv));
    Net.req(G_(N.id, 'save'), 'PUT', sv, keep).catch(() => {});
  }
  function newRound() {
    const N = G.net;
    N.round++; N.ready = {}; N.bLast = ''; N.bAt = 0; N.sLast = '';
    if (!N.gSeen) N.gSeen = performance.now();
    G.B = Sim.create(DL.randomSeed(), [0, 0], N.size || 0); G.size = G.B.size || 0;
    startView(G.B.seed, G.B.map, 0); refresh();
    Net.req(G_(N.id, 'meta'), 'PATCH', { round: N.round, seed: G.B.seed, size: G.size }).catch(() => {});
    Net.req('lobby/' + N.id, 'DELETE').catch(() => {});
    saveHost(false);
  }
  function again(t) {
    const N = G.net;
    if (!G.B.over) return;
    N.ready[t] = 1;
    if (N.ready[0] && N.ready[1]) return newRound();
    if (t === 1) $('bAgain').textContent = '🔁 Rematch (🔴 ready)';
    N.sLast = '';
  }
  function publish(now) {
    const N = G.net;
    if (N.busy) return;
    const s = Sim.snapshot(G.B, 1); s.r = N.round; if (N.ready[0]) s.ag = 1;
    const str = JSON.stringify(s);
    if (str === N.sLast && now - N.sAt < 2000) return;
    const body = { s: str, h: Date.now() };
    if (now - N.bAt > 1000) { N.bAt = now; const b = JSON.stringify(Sim.brains(G.B, 1)); if (b !== N.bLast) { N.bLast = b; body.b = b; } }
    N.sLast = str; N.sAt = now; N.busy = true;
    Net.req(G_(N.id, 'live'), 'PATCH', body).catch(() => { N.bLast = ''; }).finally(() => { N.busy = false; });
  }
  async function joinGame(id, pw) {
    msg('⏳');
    try {
      const mine = LS.get('rc-mine');
      const m = await Net.req(G_(id, 'meta'));
      if (!m) { Net.req('lobby/' + id, 'DELETE').catch(() => {}); msg('🚪 Game is gone'); return openPublic(); }
      if (m.host === Net.cid) return resumeOnline();
      if (m.left) return msg('🚪 The host left');
      if (m.guest && m.guest !== Net.cid) return msg('🚫 Game is full');
      if (!m.guest) {
        const lb = await Net.req('lobby/' + id);
        if (lb && lb.lock) {
          const h = await Net.sha(id + ':' + (pw || ''));
          if (h !== lb.pw) { msg('🔒 ✕'); $('jpw').classList.add('bad'); return; }
        }
        await Net.req(G_(id, 'meta/guest'), 'PUT', Net.cid);
        if ((await Net.req(G_(id, 'meta/guest'))) !== Net.cid) return msg('🚫 Game is full');
        Net.req('lobby/' + id, 'PATCH', { full: 1 }).catch(() => {});
      }
      LS.set('rc-mine', { id, role: 'guest', name: m.name || '' });
      guest(id);
    } catch (e) { msg('⚠️ No connection'); }
  }
  function guest(id) {
    const N = G.net = { id, host: false, off: [], round: 0, seen: performance.now(), live: {} };
    G.mode = 'guest'; G.B = null;
    stopList();
    pane('lWait'); $('waitSide').textContent = '🔴 You are Red'; $('waitTxt').textContent = '⏳ Waiting for 🔵…';
    const beat = () => Net.req(G_(id, 'g'), 'PUT', Date.now()).catch(() => {});
    beat();
    const sync = () => {
      const L = N.live, m = N.meta;
      if (!L.s || !m) return;
      const s = JSON.parse(L.s);
      if (s.r !== m.round) return;
      if (s.r !== N.round) { N.round = s.r; G.size = m.size || s.sz || 0; startView(m.seed, null, 1); msg(''); }
      if (L.b && L.b !== N.bRaw || !G.S.brain && L.b) { N.bRaw = L.b; G.S.brain = JSON.parse(L.b); }
      if (L.s !== N.sRaw || !G.S.snap) { N.sRaw = L.s; apply(s); if (s.ag && !$('bAgain').disabled) $('bAgain').textContent = '🔁 Rematch (🔵 ready)'; }
    };
    N.off.push(Net.listen(G_(id, 'meta'), (m) => { if (G.net !== N) return; N.meta = m; N.left = !m || m.left; sync(); check(); }));
    N.off.push(Net.listen(G_(id, 'live'), (L) => { if (G.net !== N || !L) return; if (L.h !== N.h) { N.h = L.h; N.seen = performance.now(); } N.live = L; sync(); }));
    const check = () => {
      const quiet = performance.now() - N.seen;
      N.gone = N.left ? '🚪 Host left the game' : quiet > 20000 ? '🚪 Host seems to have left' : quiet > 7000 ? '📵 Waiting for host…' : '';
      if (G.S && G.S.snap) { hud(); if (G.S.snap.end && N.gone) $('eWhy').textContent = N.gone; }
      else if (N.gone) $('waitTxt').textContent = N.gone;
    };
    let c = 0;
    N.iv = setInterval(() => { if (c++ % 3 === 0) beat(); check(); }, 1000);
  }

  // resume an online game remembered on this device (no codes)
  async function resumeOnline() {
    const mine = LS.get('rc-mine'); if (!mine) return pane('lMain');
    msg('⏳');
    try {
      const m = await Net.req(G_(mine.id, 'meta'));
      if (!m || m.left) { LS.del('rc-mine'); msg('🚪 Game is gone'); refreshContinue(); if (!$('lPublic').hidden) return; return; }
      if (mine.role === 'host' && m.host === Net.cid) {
        if (!m.guest) { G.net = null; host(mine.id, null, false); G.net.size = m.size || 0; listAgain(G.net); return; }
        let sv = await Net.req(G_(mine.id, 'save')).catch(() => null);
        const loc = LS.get('rc-hsave');
        if (loc && loc.id === mine.id && (!sv || loc.at > sv.at)) sv = loc;
        if (sv && sv.b && sv.round === m.round) return host(mine.id, sv, true);
        // no save: restart this round from its seed
        host(mine.id, null, true);
        const N = G.net; N.round = m.round || 1;
        G.B = Sim.create(m.seed || DL.randomSeed(), [0, 0], m.size || 0); G.size = G.B.size || 0;
        startView(G.B.seed, G.B.map, 0); refresh();
        return;
      }
      if (m.guest === Net.cid) { LS.set('rc-mine', { id: mine.id, role: 'guest', name: m.name || '' }); return guest(mine.id); }
      LS.del('rc-mine'); refreshContinue(); msg('🚪 Game is gone');
    } catch (e) { msg('⚠️ No connection'); }
  }

  addEventListener('pagehide', () => {
    const N = G.net; if (!N) return;
    if (N.host && G.B) saveHost(true);
  });
  setInterval(() => { saveSolo(); }, 3000);
  addEventListener('visibilitychange', () => { if (document.hidden) saveSolo(); });

  function paintSizes() { for (const b of $('sizes').children) b.classList.toggle('on', +b.dataset.size === pickSize); }
  $('sizes').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; pickSize = +b.dataset.size; try { localStorage.setItem('rc-size', JSON.stringify(pickSize)); } catch (x) {} paintSizes(); };
  paintSizes();
  $('bPractice').onclick = () => solo();
  $('bContSolo').onclick = () => { const sv = LS.get('rc-solo'); if (sv && sv.b) solo(sv); };
  $('bContOn').onclick = resumeOnline;
  $('bPublic').onclick = openPublic;
  $('bHost').onclick = () => { pane('lHost'); $('gname').value = myName() + ' · ' + fmtT(Date.now()); $('gpw').value = ''; };
  $('bHostGo').onclick = hostGame;
  $('bPwGo').onclick = () => joinGame(pwTarget, $('jpw').value);
  $('jpw').onkeydown = (e) => { if (e.key === 'Enter') joinGame(pwTarget, $('jpw').value); };
  $('bBack1').onclick = () => pane('lMain');
  $('bBack2').onclick = openPublic;
  $('bBack3').onclick = openPublic;
  $('bCancel').onclick = home;
  $('bHome').onclick = home;
  $('bAgain').onclick = () => {
    if (G.mode === 'solo') { LS.del('rc-solo'); return solo(); }
    $('bAgain').disabled = true; $('bAgain').textContent = '⏳ Waiting…';
    if (G.mode === 'host') again(0); else send({ a: 'again' });
  };
  $('bPause').onclick = () => send({ a: 'pause', v: G.S.snap.pa ? 0 : 1 });
  $('bFit').onclick = fit;
  $('bSpeed').onclick = () => { G.speed = G.speed === 1 ? 2 : G.speed === 2 ? 4 : 1; $('bSpeed').textContent = G.speed + '×'; };
  $('bQuit').onclick = () => { if (G.mode === 'solo' || confirm('Leave this game?')) home(); };
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);

  // on load: a guest who reloaded goes straight back into the game; a host sees ▶️ Continue
  (async function boot() {
    pane('lMain');
    const mine = LS.get('rc-mine');
    if (mine && mine.role === 'guest') resumeOnline();
    else if (mine && mine.role === 'host') {
      // came back by reload while in the game? resume directly
      let flag = null; try { flag = sessionStorage.getItem('rc-in'); } catch (e) {}
      if (flag === mine.id) resumeOnline();
    }
  })();
  setInterval(() => { const N = G.net; try { if (N && N.host) sessionStorage.setItem('rc-in', N.id); else if (!N && G.mode !== 'solo') sessionStorage.removeItem('rc-in'); } catch (e) {} }, 2000);
})();
