// Canvas rendering. Draws a per-player snapshot, so host and guest share one path.
(function () {
  const DL = window.DL;
  const TEAM = ['#3b82f6', '#ef4444'], DARK = ['#1e3a8a', '#7f1d1d'];
  const ICON = { take: '⚔️', hold: '🛡️', screen: '👁️', reserve: '🪑', assault: '⚔️', suppress: '💥', flank: '↪️', block: '🚧', idle: '💤' };
  const SPOT = { bridge: '🌉', hill: '⛰️', village: '🏘️', cross: '✖️' };
  const REP = ['📜', '✅', '👁️', '📌', '🆘', '❌', '💀', '❓', '🚩'];
  const PL = ['A', 'B', 'C'];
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

  function draw(c, V, S, now) {
    const { map, cam, team } = V, z = cam.z;
    c.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
    c.fillStyle = '#1b2430'; c.fillRect(0, 0, V.w, V.h);
    c.save();
    c.translate(V.w / 2, V.h / 2);
    if (V.rot === 1) c.rotate(-Math.PI / 2); else if (V.rot === 2) c.rotate(Math.PI / 2);
    c.scale(z, z); c.translate(-cam.x, -cam.y);
    c.drawImage(V.terrain, 0, 0, map.w, map.h);
    c.fillStyle = 'rgba(59,130,246,0.18)'; c.fillRect(0, 0, 160, map.h);
    c.fillStyle = 'rgba(239,68,68,0.18)'; c.fillRect(map.w - 160, 0, 160, map.h);
    const P = DL.Sim.P, snap = S.snap;
    const squads = Object.values(S.sq);

    // sight areas
    c.fillStyle = 'rgba(255,255,230,0.07)';
    for (const s of squads) if (s.team === team) { c.beginPath(); c.arc(s.x, s.y, P.sight, 0, 6.283); c.fill(); }

    snap.z.forEach((zz, i) => {
      const sp = map.spots[i];
      c.beginPath(); c.arc(sp.x, sp.y, P.zone, 0, 6.283);
      c.fillStyle = zz[1] ? 'rgba(250,204,21,0.3)' : zz[0] < 0 ? 'rgba(255,255,255,0.15)' : zz[0] ? 'rgba(239,68,68,0.35)' : 'rgba(59,130,246,0.35)'; c.fill();
      c.lineWidth = 3 / z; c.strokeStyle = zz[1] ? '#facc15' : zz[0] < 0 ? '#fff' : TEAM[zz[0]];
      c.setLineDash([10 / z, 7 / z]); c.stroke(); c.setLineDash([]);
      if (zz[2] >= 0 && zz[3] > 0) { c.beginPath(); c.arc(sp.x, sp.y, P.zone, -Math.PI / 2, -Math.PI / 2 + zz[3] / 10 * 6.283); c.lineWidth = 6 / z; c.strokeStyle = TEAM[zz[2]]; c.stroke(); }
    });

    // thinking arrows
    for (const p of snap.pl) {
      const age = snap.t - p[3], sel = S.sel === p[0];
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

    // tracers
    c.lineWidth = 1.5 / z;
    for (const s of squads) {
      const e = S.sq[s.tgt];
      if (!e || snap.pa || snap.end) continue;
      if (Math.sin(now / 70 + s.id * 7.1) < 0.55) continue;
      const j = Math.sin(now / 130 + s.id) * 14;
      c.strokeStyle = 'rgba(255,245,170,0.85)';
      c.beginPath(); c.moveTo(s.x + j, s.y - j); c.lineTo(e.x - j, e.y + j); c.stroke();
    }
    // dots
    const spread = Math.max(1, 0.45 / z), rad = Math.max(6, 2.2 / z);
    for (const s of squads) {
      const fx = Math.cos(s.face), fy = Math.sin(s.face);
      for (let d = 0; d < s.n; d++) {
        const lx = (Math.floor(d / 4) - 0.5) * 16 * spread, ly = ((d % 4) - 1.5) * 15 * spread + (d % 2) * 4;
        const x = s.x - lx * fx - ly * fy, y = s.y - lx * fy + ly * fx;
        c.beginPath(); c.arc(x, y, rad, 0, 6.283);
        c.fillStyle = TEAM[s.team]; c.fill(); c.lineWidth = 1.2 / z; c.strokeStyle = S.sel === s.pl ? '#fde047' : '#fff'; c.stroke();
      }
    }
    c.restore();

    // screen-space overlays
    const small = z < 0.3;
    for (const sp of map.spots) {
      const [x, y] = toScreen(V, sp.x, sp.y);
      if (x < -40 || y < -40 || x > V.w + 40 || y > V.h + 40) continue;
      const br = sp.kind === 'bridge';
      const R = br ? (small ? 13 : 17) : (small ? 10 : 14);
      const glow = 0.5 + 0.5 * Math.sin(now / 400 + sp.id);
      badge(c, x, y, R + 3 + glow * 3, 'rgba(253,224,71,' + (0.18 + glow * 0.2) + ')');
      const own = br ? snap.z[sp.id][0] : -1;
      badge(c, x, y, R, own >= 0 ? TEAM[own] : 'rgba(20,28,40,0.72)', S.pick === sp.id ? '#fde047' : 'rgba(255,255,255,0.85)', S.pick === sp.id ? 4 : 1.5);
      if (br) { c.font = 'bold ' + (R + 2) + 'px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText(sp.id + 1, x, y + 1); }
      else emoji(c, SPOT[sp.kind], x, y + 1, R * 1.15);
      const marks = [];
      for (const t of snap.tk) if (t[0] === sp.id) marks.push([ICON[DL.Sim.KINDS[t[1]]] + (t[2] ? '⭐' : ''), 1]);
      for (const t of snap.ov) if (t[1] === sp.id) marks.push([PL[t[0] % 3] + ICON[DL.Sim.KINDS[t[2]]], 1]);
      for (const t of snap.pe) if (t[1] === sp.id) marks.push(['📻' + ICON[DL.Sim.KINDS[t[2]]], 0.5 + glow * 0.5]);
      marks.forEach((m, i) => {
        c.globalAlpha = m[1];
        c.font = 'bold 15px sans-serif'; const w = c.measureText(m[0]).width + 10, yy = y - R - 14 - i * 22;
        c.fillStyle = DARK[team]; c.beginPath(); c.roundRect(x - w / 2, yy - 11, w, 22, 11); c.fill();
        c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(m[0], x, yy + 1);
        c.globalAlpha = 1;
      });
    }
    for (const g of snap.gh) {
      const [x, y] = toScreen(V, g[0], g[1]);
      c.globalAlpha = Math.max(0.2, 0.85 - g[3] / P.memory);
      badge(c, x, y, 9, 'rgba(0,0,0,0.35)', TEAM[1 - team], 2);
      c.fillStyle = TEAM[1 - team]; c.font = 'bold 13px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('?', x, y + 1);
      c.globalAlpha = 1;
    }
    for (const s of squads) {
      if (s.team !== team) continue;
      const [x, y] = toScreen(V, s.x, s.y);
      const ic = s.pin ? '📌' : s.st === 4 ? '↩️' : (!small || S.sel === s.pl) && s.role ? ICON[DL.Sim.ROLES[s.role]] : '';
      if (ic) emoji(c, ic, x, y - 18 - (small ? 0 : 8), 14);
    }
    for (const p of snap.pl) {
      const mine = squads.filter(s => s.pl === p[0]);
      if (!mine.length) continue;
      const [x, y] = toScreen(V, p[1], p[2]);
      badge(c, x, y, 12, DARK[team], S.sel === p[0] ? '#fde047' : '#fff', S.sel === p[0] ? 3.5 : 2);
      c.fillStyle = '#fff'; c.font = 'bold 13px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(PL[p[0] % 3], x, y + 1);
      if (snap.t - p[3] < 1.6) emoji(c, '💭', x + 14, y - 12, 16);
    }
    for (const e of S.pops) {
      const age = (now - e.at) / 1000;
      if (age > 3) continue;
      const [x, y] = toScreen(V, e.x, e.y);
      c.globalAlpha = Math.min(1, 3 - age);
      badge(c, x, y - 30 - age * 8, 14, 'rgba(255,255,255,0.9)');
      emoji(c, REP[e.k], x, y - 29 - age * 8, 16);
      c.globalAlpha = 1;
    }
  }

  function minimap(c, V, S, w, h) {
    const m = V.map;
    c.drawImage(V.terrain, 0, 0, w, h);
    const kx = w / m.w, ky = h / m.h;
    S.snap.z.forEach((zz, i) => badge(c, m.spots[i].x * kx, m.spots[i].y * ky, 4, zz[0] < 0 ? '#fff' : TEAM[zz[0]], '#000', 1));
    for (const s of Object.values(S.sq)) { c.fillStyle = TEAM[s.team]; c.fillRect(s.x * kx - 2, s.y * ky - 2, 4, 4); c.strokeStyle = '#fff'; c.lineWidth = 0.7; c.strokeRect(s.x * kx - 2, s.y * ky - 2, 4, 4); }
    const a = toWorld(V, 0, 0), b = toWorld(V, V.w, V.h);
    c.strokeStyle = '#fde047'; c.lineWidth = 1.5;
    c.strokeRect(Math.min(a[0], b[0]) * kx, Math.min(a[1], b[1]) * ky, Math.abs(a[0] - b[0]) * kx, Math.abs(a[1] - b[1]) * ky);
  }
  DL.Render = { buildTerrain, draw, minimap, toScreen, toWorld, toWorldD, ICON, SPOT, REP, PL, TEAM, spotName };
})();
