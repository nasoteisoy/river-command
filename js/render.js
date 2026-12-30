// Canvas rendering. Draws a per-player snapshot, so host and guest share one path.
(function () {
  const DL = window.DL;
  const TEAM = ['#3b82f6', '#ef4444'], DARK = ['#1e3a8a', '#7f1d1d'];
  const ICON = { take: '⚔️', hold: '🛡️', screen: '👁️', reserve: '🪑', assault: '⚔️', suppress: '💥', flank: '↪️', block: '🚧', idle: '💤' };
  const SPOT = { bridge: '🌉', hill: '⛰️', village: '🏘️', cross: '✖️' };
  const REP = ['📜', '✅', '👁️', '📌', '🆘', '❌', '💀', '↩️', '🚩'];
  const PL = ['A', 'B', 'C'];
  const WHY = ['❌', '🌊', '💀', '🚫'];
  const kindOf = (i) => i === 3 ? 'reserve' : DL.Sim.KINDS[i];
  const fitOf = (V) => V.rot ? Math.min(V.w / V.map.h, (V.h - 170) / V.map.w) : Math.min(V.w / V.map.w, V.h / V.map.h);
  const spotName = (map, i) => { const s = map.spots[i]; return s.kind === 'bridge' ? '🌉' + (i + 1) : SPOT[s.kind]; };

  function prng(seed) { return new DL.RNG(seed); }

  function buildTerrain(map) {
    const cv = document.createElement('canvas');
    cv.width = map.w / 2; cv.height = map.h / 2;
    const c = cv.getContext('2d');
    c.scale(0.5, 0.5);
    const T = map.T, C = map.cell;
    const rnd = prng(map.seed + '|paint');
    c.fillStyle = '#8fae62';
    c.fillRect(0, 0, map.w, map.h);
    for (let i = 0; i < 90; i++) {
      c.fillStyle = rnd.chance(0.5) ? 'rgba(160,185,100,0.35)' : 'rgba(120,150,80,0.25)';
      const x = rnd.range(0, map.w), y = rnd.range(0, map.h);
      c.fillRect(x, y, rnd.range(80, 300), rnd.range(60, 220));
    }
    const colors = {};
    colors[T.ROAD] = '#c9b58a';
    colors[T.WOODS] = '#4f7d3a';
    colors[T.HILL] = '#a3a06a';
    colors[T.WATER] = '#4a86c5';
    colors[T.BRIDGE] = '#9a7b52';
    colors[T.WALL] = '#6b6b5a';
    colors[T.BUILDING] = '#b8a48c';
    for (let r = 0; r < map.rows; r++) for (let col = 0; col < map.cols; col++) {
      const t = map.g[r * map.cols + col];
      if (t === T.OPEN) continue;
      c.fillStyle = colors[t];
      c.fillRect(col * C, r * C, C + 0.5, C + 0.5);
    }
    for (const h of map.hills) {
      c.strokeStyle = 'rgba(90,80,40,0.35)'; c.lineWidth = 2;
      for (const k of [0.9, 0.6, 0.3]) { c.beginPath(); c.ellipse(h.x, h.y, h.rx * k, h.ry * k, 0, 0, 6.283); c.stroke(); }
    }
    for (let r = 0; r < map.rows; r++) for (let col = 0; col < map.cols; col++) {
      if (map.g[r * map.cols + col] !== T.WOODS) continue;
      for (let k = 0; k < 2; k++) {
        const x = col * C + rnd.range(3, C - 3), y = r * C + rnd.range(3, C - 3);
        c.fillStyle = '#2f5a26'; c.beginPath(); c.arc(x, y, rnd.range(3.5, 5.5), 0, 6.283); c.fill();
        c.fillStyle = '#6aa04e'; c.beginPath(); c.arc(x - 1, y - 1, 2, 0, 6.283); c.fill();
      }
    }
    for (let r = 0; r < map.rows; r++) for (let col = 0; col < map.cols; col++) {
      if (map.g[r * map.cols + col] !== T.BUILDING) continue;
      c.fillStyle = '#8c4a3a';
      c.fillRect(col * C + 2, r * C + 2, C - 4, C - 4);
      c.strokeStyle = '#4a2a20'; c.lineWidth = 1.5;
      c.strokeRect(col * C + 2, r * C + 2, C - 4, C - 4);
    }
    c.fillStyle = 'rgba(0,0,0,0.15)';
    for (let r = 0; r < map.rows; r++) for (let col = 0; col < map.cols; col++) {
      if (map.g[r * map.cols + col] === T.WALL) c.fillRect(col * C, r * C + C * 0.6, C, C * 0.4);
    }
    c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 1.5;
    for (let i = 0; i < 160; i++) {
      const x = rnd.range(0, map.w), y = rnd.range(0, map.h);
      if (map.terrainAt(x, y) !== T.WATER) continue;
      c.beginPath(); c.moveTo(x, y); c.lineTo(x + 12, y); c.stroke();
    }
    return cv;
  }

  function drawArrow(c, x0, y0, x1, y1, color, width, dashed) {
    const d = Math.hypot(x1 - x0, y1 - y0);
    if (d < 8) return;
    const a = Math.atan2(y1 - y0, x1 - x0);
    c.save();
    c.strokeStyle = color; c.fillStyle = color; c.lineWidth = width;
    c.setLineDash(dashed ? [10, 8] : []);
    c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
    c.setLineDash([]);
    const hs = 10 + width * 2;
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x1 - hs * Math.cos(a - 0.4), y1 - hs * Math.sin(a - 0.4));
    c.lineTo(x1 - hs * Math.cos(a + 0.4), y1 - hs * Math.sin(a + 0.4));
    c.closePath(); c.fill();
    c.restore();
  }


  // camera: rot 0 = blue left; rot 1 = quarter turn (portrait), own side at bottom
  function toScreen(V, x, y) {
    const dx = (x - V.cam.x) * V.cam.z, dy = (y - V.cam.y) * V.cam.z;
    if (V.rot === 1) return [V.w / 2 + dy, V.h / 2 - dx];
    if (V.rot === 2) return [V.w / 2 - dy, V.h / 2 + dx];
    return [V.w / 2 + dx, V.h / 2 + dy];
  }
  function toWorldD(V, dx, dy) {
    const z = V.cam.z;
    if (V.rot === 1) return [-dy / z, dx / z];
    if (V.rot === 2) return [dy / z, -dx / z];
    return [dx / z, dy / z];
  }
  function toWorld(V, sx, sy) { const [a, b] = toWorldD(V, sx - V.w / 2, sy - V.h / 2); return [V.cam.x + a, V.cam.y + b]; }

  function emoji(c, s, x, y, size) { c.font = size + 'px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#000'; c.fillText(s, x, y); }
  function badge(c, x, y, r, fill, stroke, lw) { c.beginPath(); c.arc(x, y, r, 0, 6.283); c.fillStyle = fill; c.fill(); if (stroke) { c.lineWidth = lw || 2; c.strokeStyle = stroke; c.stroke(); } }

  // screen-space copy of terrain + home-bank tints, rebuilt only when the view changes
  function terrainCache(c, V) {
    const cv = c.canvas; if (!cv || !V.terrain) return null;
    const key = [V.cam.x, V.cam.y, V.cam.z, V.rot, cv.width, cv.height, V.w, V.h, V.dpr].join(',');
    let T = V.tcache;
    if (T && T.key === key && T.src === V.terrain) return T.cv;
    if (!T) T = V.tcache = { cv: document.createElement('canvas') };
    if (T.cv.width !== cv.width || T.cv.height !== cv.height) { T.cv.width = cv.width; T.cv.height = cv.height; }
    const t = T.cv.getContext('2d');
    t.setTransform(1, 0, 0, 1, 0, 0);
    t.fillStyle = '#1b2430'; t.fillRect(0, 0, T.cv.width, T.cv.height);
    t.setTransform(c.getTransform());
    t.drawImage(V.terrain, 0, 0, V.map.w, V.map.h);
    t.fillStyle = 'rgba(59,130,246,0.18)'; t.fillRect(0, 0, 160, V.map.h);
    t.fillStyle = 'rgba(239,68,68,0.18)'; t.fillRect(V.map.w - 160, 0, 160, V.map.h);
    T.key = key; T.src = V.terrain;
    return T.cv;
  }

  function draw(c, V, S, now) {
    const { map, cam, team } = V, z = cam.z;
    c.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
    c.fillStyle = '#1b2430'; c.fillRect(0, 0, V.w, V.h);
    c.save();
    c.translate(V.w / 2, V.h / 2);
    if (V.rot === 1) c.rotate(-Math.PI / 2); else if (V.rot === 2) c.rotate(Math.PI / 2);
    c.scale(z, z); c.translate(-cam.x, -cam.y);
    // round 4: the terrain only changes when the camera moves, so keep a screen-sized copy
    // and blit that instead of rescaling the big terrain image every frame
    const tc = terrainCache(c, V);
    if (tc) { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(tc, 0, 0); c.restore(); }
    else {
      c.drawImage(V.terrain, 0, 0, map.w, map.h);
      c.fillStyle = 'rgba(59,130,246,0.18)'; c.fillRect(0, 0, 160, map.h);
      c.fillStyle = 'rgba(239,68,68,0.18)'; c.fillRect(map.w - 160, 0, 160, map.h);
    }
    const P = DL.Sim.P, snap = S.snap;
    const squads = Object.values(S.sq);
    const fit = V.rot ? Math.min(V.w / map.h, (V.h - 170) / map.w) : Math.min(V.w / map.w, V.h / map.h), zr = z / fit; // zoom relative to fit-map
    const big = (snap.sz || 0) > 0;
    // big maps: far = symbols, mid = dots and symbols crossfade, close = dots
    const symA = !big ? 0 : zr < 1.25 ? 1 : zr > 1.95 ? 0 : 1 - (zr - 1.25) / 0.7;
    const dotA = !big ? 1 : zr < 1.25 ? 0 : zr > 1.95 ? 1 : (zr - 1.25) / 0.7;
    const symbols = symA > 0.02;
    const low = V.low || 0; // round 4 adaptive low-effects level: 0 full, 1 lighter, 2 lightest
    S.symA = symA; S.dotA = dotA; S.zr = zr;
    // far out on a big map: hide minor spots unless they matter right now
    const far = (snap.sz || 0) > 0 && (zr < 1.7 || z < 0.16);
    const marked = new Set([...snap.tk.map(t => t[0]), ...snap.ov.map(t => t[1]), ...snap.pe.map(t => t[1])]);
    S.shown = map.spots.map(sp => !far || sp.kind === 'bridge' || S.pick === sp.id || marked.has(sp.id) || !!snap.z[sp.id][1]);
    S.hits = [];

    // sight areas
    c.fillStyle = 'rgba(255,255,230,0.07)';
    if (!symbols) for (const s of squads) if (s.team === team) { c.beginPath(); c.arc(s.x, s.y, P.sight, 0, 6.283); c.fill(); }

    snap.z.forEach((zz, i) => {
      const sp = map.spots[i];
      if (i >= (snap.nb || 3)) { // key spots: small owner ring only when held or contested
        if (zz[0] < 0 && !zz[1]) return;
        if (far && !zz[1]) { c.beginPath(); c.arc(sp.x, sp.y, 3 / z, 0, 6.283); c.fillStyle = TEAM[zz[0]]; c.globalAlpha = 0.7; c.fill(); c.globalAlpha = 1; return; }
        c.beginPath(); c.arc(sp.x, sp.y, P.zone * 0.55, 0, 6.283); c.lineWidth = 4 / z;
        c.strokeStyle = zz[1] ? '#facc15' : TEAM[zz[0]]; c.globalAlpha = 0.8; c.stroke(); c.globalAlpha = 1; return;
      }
      c.beginPath(); c.arc(sp.x, sp.y, P.zone, 0, 6.283);
      c.fillStyle = zz[1] ? 'rgba(250,204,21,0.3)' : zz[0] < 0 ? 'rgba(255,255,255,0.15)' : zz[0] ? 'rgba(239,68,68,0.35)' : 'rgba(59,130,246,0.35)'; c.fill();
      c.lineWidth = 3 / z; c.strokeStyle = zz[1] ? '#facc15' : zz[0] < 0 ? '#fff' : TEAM[zz[0]];
      c.setLineDash([10 / z, 7 / z]); c.stroke(); c.setLineDash([]);
      if (zz[2] >= 0 && zz[3] > 0) { c.beginPath(); c.arc(sp.x, sp.y, P.zone, -Math.PI / 2, -Math.PI / 2 + zz[3] / 10 * 6.283); c.lineWidth = 6 / z; c.strokeStyle = TEAM[zz[2]]; c.stroke(); }
    });

    // thinking arrows
    for (const p of snap.pl) {
      const age = snap.t - p[3], sel = S.sel === p[0];
      if (symbols && !sel) continue;
      const br = S.brain && S.brain.pl.find(b => b.id === p[0]);
      const mine = squads.filter(s => s.pl === p[0]);
      if (age < 1.6 && br) {
        c.globalAlpha = 0.35 + 0.3 * Math.sin(now / 90);
        br.gh.forEach((g, i) => { const s = mine[i]; if (s) drawArrow(c, s.x, s.y, g[0], g[1], '#fff', 2.5 / z, true); });
        c.globalAlpha = 1;
      } else if (age < 6 || sel) {
        c.globalAlpha = sel ? 0.9 : Math.min(0.85, (6 - age) / 2);
        for (const s of mine) if (s.role) drawArrow(c, s.x, s.y, s.tx, s.ty, sel ? '#fde047' : '#dbeafe', 2.5 / z, false);
        c.globalAlpha = 1;
      }
    }

    // control tint: each bridge paints its stretch of river bank in the owner's colour
    if (big) {
      const nb = snap.nb || 3;
      for (let i = 0; i < nb; i++) {
        const zz = snap.z[i], sp = map.spots[i];
        if (zz[0] < 0 && !zz[1]) continue;
        const y0 = i === 0 ? 0 : (map.spots[i - 1].y + sp.y) / 2, y1 = i === nb - 1 ? map.h : (map.spots[i + 1].y + sp.y) / 2;
        const col = zz[1] ? '250,204,21' : zz[0] ? '239,68,68' : '59,130,246';
        const pulse = zz[1] ? 0.16 + 0.12 * Math.sin(now / 220 + i) : 0.14;
        const g = c.createLinearGradient(sp.x - 520, 0, sp.x + 520, 0);
        g.addColorStop(0, 'rgba(' + col + ',0)'); g.addColorStop(0.5, 'rgba(' + col + ',' + pulse + ')'); g.addColorStop(1, 'rgba(' + col + ',0)');
        c.fillStyle = g; c.fillRect(sp.x - 520, y0, 1040, y1 - y0);
      }
    }
    // tracers
    c.lineWidth = (symbols ? 2.2 : 1.5) / z;
    for (const s of squads) {
      const e = S.sq[s.tgt];
      if (!e || snap.pa || snap.end) continue;
      if (low >= 2 && (s.id & 1)) continue; // low effects: half the tracers
      if (Math.sin(now / 70 + s.id * 7.1) < (symbols ? 0.2 : 0.55)) continue;
      const j = Math.sin(now / 130 + s.id) * 14;
      c.strokeStyle = 'rgba(255,245,170,0.85)';
      c.beginPath(); c.moveTo(s.x + j, s.y - j); c.lineTo(e.x - j, e.y + j); c.stroke();
    }
    // dots (hidden when zoomed out on big battles: unit symbols instead)
    const spread = Math.max(1, 0.45 / z), rad = Math.max(6, 2.2 / z);
    c.globalAlpha = dotA;
    if (low >= 1 && dotA >= 0.02) {
      // low effects: batched dots, a few fill/stroke calls instead of two per dot
      const fill = [new Path2D(), new Path2D()], rim = [new Path2D(), new Path2D()];
      for (const s of squads) {
        const fx = Math.cos(s.face), fy = Math.sin(s.face);
        const sel = S.sel === s.pl;
        for (let d = 0; d < s.n; d++) {
          const lx = (Math.floor(d / 4) - 0.5) * 16 * spread, ly = ((d % 4) - 1.5) * 15 * spread + (d % 2) * 4;
          const x = s.x - lx * fx - ly * fy, y = s.y - lx * fy + ly * fx;
          fill[s.team].moveTo(x + rad, y); fill[s.team].arc(x, y, rad, 0, 6.283);
          rim[sel ? 1 : 0].moveTo(x + rad, y); rim[sel ? 1 : 0].arc(x, y, rad, 0, 6.283);
        }
      }
      for (let k = 0; k < 2; k++) { c.fillStyle = TEAM[k]; c.fill(fill[k]); }
      c.lineWidth = 1.2 / z;
      c.strokeStyle = '#fff'; c.stroke(rim[0]);
      c.strokeStyle = '#fde047'; c.stroke(rim[1]);
    } else
    for (const s of dotA < 0.02 ? [] : squads) {
      const fx = Math.cos(s.face), fy = Math.sin(s.face);
      for (let d = 0; d < s.n; d++) {
        const lx = (Math.floor(d / 4) - 0.5) * 16 * spread, ly = ((d % 4) - 1.5) * 15 * spread + (d % 2) * 4;
        const x = s.x - lx * fx - ly * fy, y = s.y - lx * fy + ly * fx;
        c.beginPath(); c.arc(x, y, rad, 0, 6.283);
        c.fillStyle = TEAM[s.team]; c.fill(); c.lineWidth = 1.2 / z; c.strokeStyle = S.sel === s.pl ? '#fde047' : '#fff'; c.stroke();
      }
    }
    c.globalAlpha = 1;
    if (symbols && dotA < 0.02) {
      // faint squad dots under the symbols keep the map alive
      for (const s of squads) { c.fillStyle = TEAM[s.team]; c.globalAlpha = 0.8; c.fillRect(s.x - 1.8 / z, s.y - 1.8 / z, 3.6 / z, 3.6 / z); }
      c.globalAlpha = 1;
    }
    // casualty puffs: a fading smoke ring where a squad was wiped out
    for (const q of low >= 2 ? [] : snap.cs || []) {
      const age = q[3] / 10;
      c.globalAlpha = Math.max(0, 0.7 - age * 0.17);
      c.beginPath(); c.arc(q[0], q[1], 14 + age * 16, 0, 6.283);
      c.fillStyle = q[2] ? 'rgba(120,40,40,0.55)' : 'rgba(40,60,120,0.55)'; c.fill();
      c.lineWidth = 3; c.strokeStyle = '#e5e7eb'; c.stroke();
    }
    c.globalAlpha = 1;
    c.restore();
    if (far) { drawFights(c, V, S, now); drawContested(c, V, S, now); }

    // screen-space overlays
    const small = z < 0.3;
    const taken = []; // occupied screen rects
    const later = [];
    for (const sp of map.spots) {
      if (!S.shown[sp.id]) continue;
      const [x, y] = toScreen(V, sp.x, sp.y);
      if (x < -40 || y < -40 || x > V.w + 40 || y > V.h + 40) continue;
      const br = sp.kind === 'bridge';
      const zz = snap.z[sp.id];
      const R = br ? (small ? 12 : 17) : (far ? 9 : small ? 10 : 14);
      const glow = 0.5 + 0.5 * Math.sin(now / 400 + sp.id);
      const picked = S.pick === sp.id;
      taken.push([x, y, R + 4, R + 4]);
      later.push(() => {
        if (!far || br) badge(c, x, y, R + 3 + glow * 3, 'rgba(253,224,71,' + (0.18 + glow * 0.2) + ')');
        const own = zz[0];
        badge(c, x, y, picked ? R + 4 : R, zz[1] ? '#a16207' : own >= 0 ? TEAM[own] : 'rgba(20,28,40,0.72)', picked ? '#fde047' : zz[1] ? '#fde047' : 'rgba(255,255,255,0.85)', picked ? 4 : zz[1] ? 3 : 1.5);
        if (br) { c.font = 'bold ' + (R + 2) + 'px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText(sp.id + 1, x, y + 1); }
        else emoji(c, SPOT[sp.kind], x, y + 1, R * 1.15);
      });
      const marks = [];
      for (const t of snap.tk) if (t[0] === sp.id) marks.push([ICON[kindOf(t[1])] + (t[2] ? '⭐' : ''), 1, t[1]]);
      for (const t of snap.ov) if (t[1] === sp.id) marks.push([unitLabel(S, t[0]) + ICON[kindOf(t[2])], 1, t[2]]);
      for (const t of snap.pe) if (t[1] === sp.id) marks.push(['📻' + ICON[kindOf(t[2])], 0.5 + glow * 0.5, t[2]]);
      if (far && marks.length) {
        // compact corner badge
        const m = marks[0], mx = x + R, my = y - R;
        taken.push([mx, my, 10, 10]);
        later.push(() => { c.globalAlpha = m[1]; badge(c, mx, my, 10, DARK[team], m[0].includes('⭐') ? '#fde047' : '#fff', 1.5); emoji(c, ICON[kindOf(m[2])], mx, my + 1, 11); c.globalAlpha = 1; });
        continue;
      }
      marks.forEach((m, i) => {
        c.font = 'bold 15px sans-serif'; const w = c.measureText(m[0]).width + 10, yy = y - R - 14 - i * 22;
        taken.push([x, yy, w / 2, 11]);
        later.push(() => {
          c.globalAlpha = m[1];
          c.font = 'bold 15px sans-serif';
          c.fillStyle = DARK[team]; c.beginPath(); c.roundRect(x - w / 2, yy - 11, w, 22, 11); c.fill();
          c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(m[0], x, yy + 1);
          c.globalAlpha = 1;
        });
      });
    }
    const gseen = [];
    for (const g of snap.gh) {
      const [x, y] = toScreen(V, g[0], g[1]);
      if (far) { if (gseen.length > 10 || gseen.some(q => Math.hypot(q[0] - x, q[1] - y) < 45)) continue; gseen.push([x, y]); }
      c.globalAlpha = Math.max(0.2, 0.85 - g[3] / P.memory) * (far ? 0.6 : 1);
      badge(c, x, y, far ? 7 : 9, 'rgba(0,0,0,0.35)', TEAM[1 - team], 2);
      c.fillStyle = TEAM[1 - team]; c.font = 'bold ' + (far ? 11 : 13) + 'px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', x, y + 1);
      c.globalAlpha = 1;
    }
    if (symbols) drawSymbols(c, V, S, zr, taken);
    for (const f of later) f();
    for (const s of dotA < 0.3 ? [] : squads) {
      if (s.team !== team) continue;
      const [x, y] = toScreen(V, s.x, s.y);
      const ic = s.pin ? '📌' : s.st === 4 ? '↩️' : ((!small && (!snap.sz || z > 0.6)) || S.sel === s.pl) && s.role ? ICON[DL.Sim.ROLES[s.role]] : '';
      if (ic) emoji(c, ic, x, y - 18 - (small ? 0 : 8), 14);
    }
    const placed = [];
    const pls = dotA < 0.3 ? [] : snap.pl.slice().sort((a, b) => (b[0] === S.sel) - (a[0] === S.sel));
    for (const p of pls) {
      if (!(p[5] > 0) && !squads.some(s => s.pl === p[0])) continue;
      let [x, y] = toScreen(V, p[1], p[2]);
      const sel = S.sel === p[0];
      if (placed.some(q => Math.hypot(q[0] - x, q[1] - y) < 24)) {
        const q = placed.find(q => Math.hypot(q[0] - x, q[1] - y) < 24); q[2]++; continue;
      }
      const rec = [x, y, 1, p, sel]; placed.push(rec);
      S.hits.push({ id: p[0], x, y, w: 14, h: 14 });
    }
    for (const [x, y, cnt, p, sel] of placed) {
      badge(c, x, y, 12, DARK[team], sel ? '#fde047' : '#fff', sel ? 3.5 : 2);
      c.fillStyle = '#fff'; c.font = 'bold 13px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(PL[(p[8] || 0) % 3], x, y + 1);
      if (cnt > 1) count(c, x + 11, y + 10, cnt);
      if (snap.t - p[3] < 1.6) emoji(c, '💭', x + 14, y - 12, 16);
    }
    for (const e of dotA < 0.3 ? [] : S.pops) {
      const age = (now - e.at) / 1000;
      if (age > 3) continue;
      const [x, y] = toScreen(V, e.x, e.y);
      c.globalAlpha = Math.min(1, 3 - age);
      badge(c, x, y - 30 - age * 8, 13, 'rgba(255,255,255,0.9)');
      emoji(c, e.why ? WHY[e.why] : REP[e.k], x, y - 29 - age * 8, 15);
      c.globalAlpha = 1;
    }
  }
  function count(c, x, y, n) {
    badge(c, x, y, 9, '#fde047', '#0f172a', 1.5);
    c.fillStyle = '#0f172a'; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('×' + n, x, y + 1);
  }

  // NATO-style echelon marks
  const ECH = { 2: 'I I I', 3: 'X X', 4: 'X X X' };
  function unitLabel(S, id) {
    const n = S.snap; if (!n) return '';
    const u = (n.un || []).find(q => q[0] === id);
    if (!u) { const p = n.pl.find(q => q[0] === id); return p ? PL[(p[8] || 0) % 3] : ''; }
    if (u[1] === 4) return '🏴';
    if (u[1] === 3) return ['I', 'II', 'III'][childIndex(n, u)] || '';
    const par = (n.un || []).find(q => q[0] === u[2]);
    const pre = par && par[1] === 3 && n.sz === 2 ? (['I', 'II', 'III'][childIndex(n, par)] || '') + '·' : '';
    return pre + (childIndex(n, u) + 1);
  }
  function childIndex(n, u) { const par = (n.un || []).find(q => q[0] === u[2]); return par ? par[10].indexOf(u[0]) : 0; }
  const OFFS = [[0, 0]];
  for (let r = 1; r <= 5; r++) for (let a = 0; a < 12; a++) OFFS.push([Math.cos(a / 12 * 6.283) * r * 0.5, Math.sin(a / 12 * 6.283) * r * 0.5]);
  // find a free screen slot near (x,y), preferring the unit's own side of the river
  function slot(V, taken, x, y, hw, hh, side) {
    const [ox, oy] = toScreen(V, V.cam.x + (side ? 100 : -100), V.cam.y);
    const bx = (ox - V.w / 2) / (100 * V.cam.z), by = (oy - V.h / 2) / (100 * V.cam.z);
    let best = null, bs = 1e9;
    for (const [a, b] of OFFS) {
      const px = x + a * hw * 2, py = y + b * hh * 2;
      const cost = Math.hypot(a, b) - (a * bx + b * by) * 0.6;
      if (cost >= bs) continue;
      if (taken.some(t => Math.abs(t[0] - px) < t[2] + hw && Math.abs(t[1] - py) < t[3] + hh)) continue;
      bs = cost; best = [px, py];
    }
    return best;
  }
  function drawSymbols(c, V, S, zr, taken) {
    c.save(); c.globalAlpha = S.symA == null ? 1 : S.symA;
    drawSymbolsIn(c, V, S, zr, taken);
    c.restore();
  }
  function drawSymbolsIn(c, V, S, zr, taken) {
    const n = S.snap, team = V.team;
    const uns = n.un || [];
    const top = uns.find(u => u[2] < 0);
    if (!top) return;
    const phone = Math.min(V.w, V.h) < 600;
    const lv = zr < 1.3 ? Math.max(2, top[1] - 1) : 2;
    const w = (lv === 3 ? 46 : 40) * (phone ? 0.9 : 1.15), h = w * 0.62;
    const list = uns.filter(u => u[1] === lv && u[5] > 0).sort((a, b) => (b[0] === S.sel) - (a[0] === S.sel) || a[0] - b[0]);
    const groups = [];
    for (const u of list) {
      const [x, y] = toScreen(V, u[3], u[4]);
      const g = lv === 2 && top[1] === 4 && S.sel !== u[0] && groups.find(g => S.sel !== g.u[0] && Math.hypot(g.x - x, g.y - y) < w * 0.7);
      if (g) { g.k++; g.al += u[5]; g.full += u[6]; continue; }
      groups.push({ u, x, y, k: 1, al: u[5], full: u[6] });
    }
    const en = Object.values(S.sq).filter(s => s.team !== team);
    const cl = [], rad = 55 / V.cam.z;
    for (const s of en) {
      let c0 = cl.find(g => Math.hypot(g.x / g.k - s.x, g.y / g.k - s.y) < Math.max(420, rad));
      if (!c0) { c0 = { x: 0, y: 0, n: 0, k: 0 }; cl.push(c0); }
      c0.x += s.x; c0.y += s.y; c0.n += s.n; c0.k++;
    }
    const box = (x, y, ax, ay, bw, bh, tm, label, sel, big) => {
      if (Math.hypot(x - ax, y - ay) > 10) { c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(ax, ay); c.lineTo(x, y); c.stroke(); }
      c.lineWidth = sel ? 4 : 2; c.strokeStyle = sel ? '#fde047' : '#fff'; c.fillStyle = TEAM[tm];
      c.beginPath(); c.roundRect(x - bw / 2, y - bh / 2, bw, bh, 4); c.fill(); c.stroke();
      c.strokeStyle = '#fff'; c.lineWidth = 2;
      const my = y - bh / 2 - 6;
      c.beginPath();
      if (big) for (const dx of [-5, 5]) { c.moveTo(x + dx - 3, my + 3); c.lineTo(x + dx + 3, my - 3); c.moveTo(x + dx - 3, my - 3); c.lineTo(x + dx + 3, my + 3); }
      else for (const dx of [-6, 0, 6]) { c.moveTo(x + dx, my - 3); c.lineTo(x + dx, my + 3); }
      c.stroke();
      c.fillStyle = '#fff'; c.font = 'bold ' + Math.round(bh * 0.58) + 'px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(label, x, y + 1, bw - 4);
    };
    for (const g of groups) {
      const u = g.u, sel = S.sel === u[0];
      const p = slot(V, taken, g.x, g.y, w / 2 + 4, h / 2 + 10, team) || [g.x, g.y];
      const [x, y] = p;
      taken.push([x, y, w / 2 + 4, h / 2 + 10]);
      // order arrow from the symbol to its target
      const tk = u[9] && u[9][0];
      if (tk && tk[1] !== 3) {
        const sp = V.map.spots[tk[0]], [tx, ty] = toScreen(V, sp.x, sp.y);
        if (Math.hypot(tx - g.x, ty - g.y) > 30) { c.globalAlpha = sel ? 1 : 0.6; drawArrow(c, x, y, tx, ty, sel ? '#fde047' : '#dbeafe', sel ? 3 : 2, !!tk[3]); c.globalAlpha = 1; }
      }
      box(x, y, g.x, g.y, w, h, team, unitLabel(S, u[0]), sel, lv === 3);
      const f = g.full ? g.al / g.full : 0;
      c.fillStyle = '#0f172a'; c.fillRect(x - w / 2, y + h / 2 + 2, w, 5);
      c.fillStyle = f > 0.5 ? '#4ade80' : f > 0.25 ? '#facc15' : '#f87171'; c.fillRect(x - w / 2, y + h / 2 + 2, w * f, 5);
      if (tk) { badge(c, x + w / 2, y - h / 2, 9, DARK[team], '#fff', 1); emoji(c, ICON[kindOf(tk[1])], x + w / 2, y - h / 2 + 1, 11); }
      if (u[8] && u[7] > 1) { badge(c, x - w / 2, y - h / 2, 9, '#fff'); emoji(c, REP[u[7]], x - w / 2, y - h / 2 + 1, 11); }
      if (g.k > 1) count(c, x + w / 2, y + h / 2, g.k);
      S.hits.push({ id: u[0], x, y, w: w / 2 + 4, h: h / 2 + 6 });
    }
    cl.sort((a, b) => b.n - a.n);
    for (const g of cl) {
      const [ax, ay] = toScreen(V, g.x / g.k, g.y / g.k);
      const bw = w * 0.85, bh = h * 0.85;
      const p = slot(V, taken, ax, ay, bw / 2 + 3, bh / 2 + 8, 1 - team);
      if (!p) continue;
      taken.push([p[0], p[1], bw / 2 + 3, bh / 2 + 8]);
      box(p[0], p[1], ax, ay, bw, bh, 1 - team, String(g.n), false, g.k > 9);
    }
  }

  // fights stay visible when fully zoomed out: pulsing flashes where squads are firing
  function drawFights(c, V, S, now) {
    const ft = S.snap.ft; if (!ft || !ft.length) return;
    const z = V.cam.z;
    if (z / fitOf(V) >= 2.2) return;
    const cl = [];
    for (const f of ft) {
      const x = f[0] * 10, y = f[1] * 10;
      let g = cl.find(q => Math.hypot(q.x - x, q.y - y) < Math.max(260, 40 / z));
      if (!g) { g = { x, y, n: 0 }; cl.push(g); }
      g.x += (x - g.x) / (g.n + 1); g.y += (y - g.y) / (g.n + 1); g.n++;
    }
    for (const g of cl) {
      const [x, y] = toScreen(V, g.x, g.y);
      const ph = (now / 180 + g.x * 0.01) % 1;
      const R0 = 9 + Math.min(10, g.n * 1.2);
      if (V.low) {
        // cheaper glow: two flat discs instead of a radial gradient
        c.fillStyle = 'rgba(255,140,30,0.16)'; c.beginPath(); c.arc(x, y, R0 * 3.2, 0, 6.283); c.fill();
        c.fillStyle = 'rgba(255,170,40,' + (0.4 + 0.2 * Math.sin(now / 90 + g.x)) + ')'; c.beginPath(); c.arc(x, y, R0 * 1.6, 0, 6.283); c.fill();
      } else {
      const glow = c.createRadialGradient(x, y, 2, x, y, R0 * 3.2);
      glow.addColorStop(0, 'rgba(255,170,40,' + (0.45 + 0.25 * Math.sin(now / 90 + g.x)) + ')');
      glow.addColorStop(1, 'rgba(255,120,20,0)');
      c.fillStyle = glow; c.beginPath(); c.arc(x, y, R0 * 3.2, 0, 6.283); c.fill();
      }
      c.globalAlpha = 0.45 + 0.4 * Math.sin(now / 120 + g.y);
      c.beginPath(); c.arc(x, y, R0 + ph * 14, 0, 6.283); c.strokeStyle = '#fb923c'; c.lineWidth = 3; c.stroke();
      // quick flashes
      const fl = Math.sin(now / 60 + g.y * 0.3);
      if (fl > 0.6 && !(V.low >= 2)) { c.globalAlpha = 0.9; c.beginPath(); c.arc(x + Math.sin(now / 37 + g.x) * R0 * 0.6, y + Math.cos(now / 41 + g.y) * R0 * 0.6, 4 + fl * 3, 0, 6.283); c.fillStyle = '#fff7cc'; c.fill(); }
      c.globalAlpha = 1;
      emoji(c, '💥', x, y, R0 + 6);
    }
  }
  function drawContested(c, V, S, now) {
    const snap = S.snap;
    snap.z.forEach((zz, i) => {
      if (!zz[1]) return;
      const sp = V.map.spots[i];
      const [x, y] = toScreen(V, sp.x, sp.y);
      const ph = (now / 700) % 1;
      c.globalAlpha = 1 - ph;
      c.beginPath(); c.arc(x, y, 18 + ph * 22, 0, 6.283); c.strokeStyle = '#facc15'; c.lineWidth = 3; c.stroke();
      c.globalAlpha = 1;
    });
  }

  function minimap(c, V, S, w, h) {
    const m = V.map;
    c.drawImage(V.terrain, 0, 0, w, h);
    const kx = w / m.w, ky = h / m.h;
    const big = (S.snap.sz || 0) > 0;
    for (const s of Object.values(S.sq)) { c.fillStyle = TEAM[s.team]; if (big) { c.fillRect(s.x * kx - 1.5, s.y * ky - 1.5, 3, 3); continue; } c.fillRect(s.x * kx - 2, s.y * ky - 2, 4, 4); c.strokeStyle = '#fff'; c.lineWidth = 0.7; c.strokeRect(s.x * kx - 2, s.y * ky - 2, 4, 4); }
    S.snap.z.forEach((zz, i) => { if (big && i >= m.nb && !zz[1]) return; badge(c, m.spots[i].x * kx, m.spots[i].y * ky, big ? 3.5 : 4, zz[1] ? '#facc15' : zz[0] < 0 ? '#fff' : TEAM[zz[0]], '#000', 1); });
    const a = toWorld(V, 0, 0), b = toWorld(V, V.w, V.h);
    c.strokeStyle = '#fde047'; c.lineWidth = 1.5;
    c.strokeRect(Math.min(a[0], b[0]) * kx, Math.min(a[1], b[1]) * ky, Math.abs(a[0] - b[0]) * kx, Math.abs(a[1] - b[1]) * ky);
  }
  DL.Render = { WHY, kindOf, fitOf, drawFights, drawContested, unitLabel, buildTerrain, draw, minimap, toScreen, toWorld, toWorldD, ICON, SPOT, REP, PL, TEAM, spotName };
})();
