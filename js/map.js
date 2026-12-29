// Mirrored procedural map (adapted from Dot Lab): 3 bridges, key spots, travel-time graph.
(function () {
  const DL = window.DL;
  const T = { OPEN: 0, ROAD: 1, WOODS: 2, HILL: 3, BUILDING: 4, WALL: 5, WATER: 6, BRIDGE: 7 };
  const CELL = 20;
  // battle sizes: 0 company, 1 battalion, 2 brigade
  const SIZES = [{ cols: 180, rows: 110, bridges: 3 }, { cols: 250, rows: 150, bridges: 5 }, { cols: 330, rows: 200, bridges: 7 }];
  const SPEED = 17; // world units per real second (Dot Lab 34 at 0.5x)

  function generate(seed, size) {
    size = size | 0;
    const COLS = SIZES[size].cols, ROWS = SIZES[size].rows, NB = SIZES[size].bridges;
    const W = COLS * CELL, H = ROWS * CELL;
    const K = ROWS / 110;
    const rng = new DL.RNG(seed + '|map');
    const g = new Uint8Array(COLS * ROWS);
    const idx = (c, r) => r * COLS + c;
    const inb = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS;
    // rotational symmetry: (c,r) <-> (COLS-1-c, ROWS-1-r)
    const put = (c, r, t, only) => {
      if (!inb(c, r)) return;
      const i = idx(c, r);
      if (only && !only.includes(g[i])) return;
      g[i] = t; g[idx(COLS - 1 - c, ROWS - 1 - r)] = t;
    };

    const mid = COLS / 2, halfW = 2.2;
    const amp = rng.range(3, 6), freq = rng.range(0.05, 0.09);
    const riverC = new Float32Array(ROWS);
    for (let r = 0; r < ROWS; r++) {
      const o = r + 0.5 - ROWS / 2;
      riverC[r] = mid + Math.sin(o * freq) * amp + Math.sin(o * freq * 2.3) * 1.5;
      for (let c = 0; c < COLS; c++) if (Math.abs(c + 0.5 - riverC[r]) <= halfW) g[idx(c, r)] = T.WATER;
    }

    const bridges = [];
    const rowsB = [];
    if (NB === 3) { const off = rng.int(31, 36); rowsB.push(ROWS / 2 - off - 1, ROWS / 2 - 1, ROWS / 2 + off - 1); }
    else { const span = ROWS - 36 * K, step = span / (NB - 1); for (let i = 0; i < NB; i++) rowsB.push(Math.round(18 * K + step * i) - 1); }
    for (const rr of rowsB) {
      let c0 = COLS, c1 = 0;
      for (let r = rr - 1; r <= rr + 2; r++) for (let c = 0; c < COLS; c++) if (g[idx(c, r)] === T.WATER) { c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
      for (let r = rr - 1; r <= rr + 2; r++) for (let c = c0 - 1; c <= c1 + 1; c++) g[idx(c, r)] = T.BRIDGE;
      bridges.push({ row: rr, c0: c0 - 1, c1: c1 + 1, cx: ((c0 + c1 + 1) / 2) * CELL, cy: (rr + 1) * CELL });
    }

    const bank = Math.round(mid - amp - 14);
    for (const b of bridges) for (let c = 0; c < COLS; c++) { put(c, b.row, T.ROAD, [T.OPEN]); put(c, b.row + 1, T.ROAD, [T.OPEN]); }
    for (let r = 0; r < ROWS; r++) { put(bank, r, T.ROAD, [T.OPEN]); put(bank + 1, r, T.ROAD, [T.OPEN]); }

    // left-bank feature sites (mirrored to the right bank)
    const flip = rng.chance(0.5);
    let sites;
    if (NB === 3) {
      const gapA = Math.round((rowsB[0] + rowsB[1]) / 2), gapB = Math.round((rowsB[1] + rowsB[2]) / 2);
      sites = [
        { kind: flip ? 'hill' : 'village', c: bank - rng.int(9, 12), r: gapA + rng.int(-2, 2) },
        { kind: flip ? 'village' : 'hill', c: bank - rng.int(9, 12), r: gapB + rng.int(-2, 2) },
        { kind: 'hill', c: bank + 7, r: (rng.chance(0.5) ? gapA : gapB) + rng.int(-3, 3) },
        { kind: 'village', c: bank - rng.int(24, 28), r: (rng.chance(0.5) ? rowsB[0] + 9 : rowsB[2] - 8) },
      ];
    } else {
      sites = [];
      for (let i = 0; i < NB - 1; i++) {
        const g = Math.round((rowsB[i] + rowsB[i + 1]) / 2);
        sites.push({ kind: (i % 2 === 0) === flip ? 'hill' : 'village', c: bank - rng.int(9, 12), r: g + rng.int(-2, 2) });
        if (i % 2 === 1) sites.push({ kind: 'hill', c: bank + 7, r: g + rng.int(-3, 3) });
      }
      for (let i = 0; i < NB; i += 2) sites.push({ kind: i % 4 ? 'hill' : 'village', c: bank - rng.int(26, 32), r: rowsB[i] + rng.int(-4, 4) });
    }
    const hills = [];
    const blob = (cx, cy, rx, ry, t, only, rough) => {
      for (let r = Math.floor(cy - ry - 1); r <= cy + ry + 1; r++) for (let c = Math.floor(cx - rx - 1); c <= cx + rx + 1; c++) {
        const d = ((c - cx) / rx) ** 2 + ((r - cy) / ry) ** 2;
        if (d < 1 + (rough ? rng.range(-0.35, 0.25) : 0)) put(c, r, t, only);
      }
    };
    const addHill = (c, r, rx, ry) => {
      blob(c, r, rx, ry, T.HILL, [T.OPEN], false);
      const x = (c + 0.5) * CELL, y = (r + 0.5) * CELL;
      hills.push({ x, y, rx: rx * CELL, ry: ry * CELL }, { x: W - x, y: H - y, rx: rx * CELL, ry: ry * CELL });
    };
    for (const s of sites) if (s.kind === 'hill') addHill(s.c, s.r, s.c > bank ? 3.6 : 6, s.c > bank ? 4.5 : 5);
    if (NB === 3) { addHill(rng.int(14, 26), rng.int(40, 70), 7, 5); addHill(rng.int(16, 30), rng.int(10, 22), 6, 4); }
    else for (let i = 0; i < NB; i++) { addHill(rng.int(12, 30), Math.round(rowsB[i] + (i % 2 ? 12 : -12)), 7, 5); }

    for (let i = 0; i < Math.round(13 * K * COLS / 180); i++) {
      const cx = rng.range(6, mid - 8), cy = rng.range(4, ROWS - 4);
      if (sites.some(s => Math.hypot(s.c - cx, s.r - cy) < 8)) continue;
      blob(cx, cy, rng.range(3, 7), rng.range(3, 6), T.WOODS, [T.OPEN], true);
    }
    // a wood near each approach so attackers have cover
    for (const b of bridges) blob(bank + 6, b.row + 8, 3, 2.5, T.WOODS, [T.OPEN], true);

    const bld = (bx, by, bw, bh) => {
      for (let r = by - 1; r <= by + bh; r++) for (let c = bx - 1; c <= bx + bw; c++) {
        if (!inb(c, r)) return;
        const t = g[idx(c, r)];
        if (t === T.WATER || t === T.BRIDGE || t === T.BUILDING || t === T.ROAD || t === T.WALL) return;
      }
      for (let r = by; r < by + bh; r++) for (let c = bx; c < bx + bw; c++) put(c, r, T.BUILDING);
    };
    const wall = (wx, wy, len, horiz) => { for (let s = 0; s < len; s++) put(horiz ? wx + s : wx, horiz ? wy : wy + s, T.WALL, [T.OPEN, T.HILL, T.WOODS]); };
    for (const s of sites) if (s.kind === 'village') {
      const slots = [[-6, -5], [3, -5], [-6, 3], [3, 3], [-1, -8], [-1, 6], [-10, -1]];
      for (const [dx, dy] of slots) if (rng.chance(0.85)) bld(s.c + dx + rng.int(-1, 1), s.r + dy, rng.int(2, 3), rng.int(2, 3));
      wall(s.c + 8, s.r - 3, 5, false);
      wall(s.c - 3, s.r + 11, 6, true);
    }
    for (let k = 0; k < Math.round(7 * K * COLS / 180); k++) wall(rng.int(8, mid - 16), rng.int(4, ROWS - 12), rng.int(4, 8), rng.chance(0.5));

    // clear spawn lanes
    const spawnC = bank - 20;
    for (const b of bridges) for (let r = b.row - 7; r <= b.row + 8; r++) for (let c = spawnC - 5; c <= spawnC + 5; c++) put(c, r, T.OPEN, [T.BUILDING, T.WALL]);

    const map = {
      seed, size, nb: NB, g, cols: COLS, rows: ROWS, cell: CELL, w: W, h: H, T, bridges, riverC, hills,
      terrainAt(x, y) { const c = Math.floor(x / CELL), r = Math.floor(y / CELL); return inb(c, r) ? g[idx(c, r)] : T.WALL; },
    };
    map.blocked = (x, y) => { const t = map.terrainAt(x, y); return t === T.WATER || t === T.BUILDING || t === T.WALL; };
    map.onHill = (x, y) => map.terrainAt(x, y) === T.HILL;
    map.side = (x, y) => (x < riverC[DL.clamp(Math.floor(y / CELL), 0, ROWS - 1)] * CELL ? 0 : 1);
    const cov = new Float32Array(COLS * ROWS);
    for (let r = 1; r < ROWS - 1; r++) for (let c = 1; c < COLS - 1; c++) {
      const t = g[idx(c, r)];
      let v = t === T.WOODS ? 0.45 : 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const n = g[idx(c + dc, r + dr)]; if (n === T.WALL || n === T.BUILDING) v = 0.6; }
      cov[idx(c, r)] = v;
    }
    map.coverAt = (x, y) => { const c = Math.floor(x / CELL), r = Math.floor(y / CELL); return inb(c, r) ? cov[idx(c, r)] : 0; };
    map.los = (x0, y0, x1, y1) => {
      const d = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.max(1, Math.ceil(d / (CELL * 0.75)));
      let woods = 0;
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const tt = map.terrainAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
        if (tt === T.BUILDING || tt === T.WALL) return 0;
        if (tt === T.WOODS) woods++;
      }
      return woods ? Math.max(0.15, 1 - woods * 0.1) : 1;
    };
    map.clear = (x, y) => {
      x = DL.clamp(x, 40, W - 40); y = DL.clamp(y, 40, H - 40);
      if (!map.blocked(x, y)) return { x, y };
      const [c, r] = nearestPassable(map, Math.floor(x / CELL), Math.floor(y / CELL));
      return { x: (c + 0.5) * CELL, y: (r + 0.5) * CELL };
    };
    // best cover near a point, staying on the same bank
    map.coverNear = (x, y, rad) => {
      const p = map.clear(x, y), side = map.side(p.x, p.y);
      let best = p, bs = -1;
      for (let dy = -rad; dy <= rad; dy += CELL) for (let dx = -rad; dx <= rad; dx += CELL) {
        const d = Math.hypot(dx, dy); if (d > rad) continue;
        const xx = p.x + dx, yy = p.y + dy;
        if (xx < 40 || yy < 40 || xx > W - 40 || yy > H - 40 || map.blocked(xx, yy) || map.side(xx, yy) !== side) continue;
        const s = map.coverAt(xx, yy) + (map.onHill(xx, yy) ? 0.3 : 0) - d / rad * 0.25;
        if (s > bs) { bs = s; best = { x: xx, y: yy }; }
      }
      return best;
    };

    // key spots
    const spots = [];
    const add = (kind, x, y, side) => { spots.push({ id: spots.length, kind, x, y, side }); };
    bridges.forEach(b => add('bridge', b.cx, b.cy, -1));
    const left = [
      ...bridges.map(b => ({ kind: 'cross', x: (bank + 1) * CELL, y: b.cy })),
      ...sites.map(s => ({ kind: s.kind, x: (s.c + 0.5) * CELL, y: (s.r + 0.5) * CELL })),
    ];
    for (const s of left) add(s.kind, s.x, s.y, 0);
    for (const s of left) add(s.kind, W - s.x, H - s.y, 1);
    const Q = { bridge: 0.45, cross: 0.4, hill: 0.8, village: 0.95 };
    for (const s of spots) s.q = Q[s.kind];

    // travel distance that respects the river
    map.route = (ax, ay, bx, by) => {
      const sa = map.side(ax, ay), sb = map.side(bx, by);
      if (sa === sb || Math.abs(ax - riverC[DL.clamp(Math.floor(ay / CELL), 0, ROWS - 1)] * CELL) < 80 || Math.abs(bx - riverC[DL.clamp(Math.floor(by / CELL), 0, ROWS - 1)] * CELL) < 80) return Math.hypot(ax - bx, ay - by);
      let best = 1e9;
      for (const b of bridges) best = Math.min(best, Math.hypot(ax - b.cx, ay - b.cy) + Math.hypot(bx - b.cx, by - b.cy));
      return best;
    };
    map.travel = (ax, ay, bx, by) => map.route(ax, ay, bx, by) / SPEED;
    map.graph = spots.map(a => spots.map(b => map.travel(a.x, a.y, b.x, b.y)));
    map.spots = spots;
    map.spawn = [0, 1].map(team => bridges.map((b, i) => {
      const x = spawnC * CELL, y = b.cy;
      return team === 0 ? { x, y } : { x: W - x, y: H - bridges[NB - 1 - i].cy };
    }));
    return map;
  }

  // ---------- grid A* ----------
  function passableCell(map, c, r) {
    if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return false;
    const t = map.g[r * map.cols + c];
    return t !== T.WATER && t !== T.BUILDING && t !== T.WALL;
  }
  function nearestPassable(map, c, r) {
    if (passableCell(map, c, r)) return [c, r];
    for (let rad = 1; rad < 15; rad++) for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
      if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
      if (passableCell(map, c + dc, r + dr)) return [c + dc, r + dr];
    }
    return [c, r];
  }
  class Heap {
    constructor() { this.a = []; }
    push(n) { const a = this.a; a.push(n); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
    pop() { const a = this.a; const top = a[0]; const last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, rr = l + 1, m = i; if (l < a.length && a[l].f < a[m].f) m = l; if (rr < a.length && a[rr].f < a[m].f) m = rr; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
    get size() { return this.a.length; }
  }
  function findPath(map, x0, y0, x1, y1) {
    const COLS = map.cols, ROWS = map.rows;
    let sc = Math.floor(x0 / CELL), sr = Math.floor(y0 / CELL);
    let tc = Math.floor(x1 / CELL), tr = Math.floor(y1 / CELL);
    [sc, sr] = nearestPassable(map, sc, sr);
    [tc, tr] = nearestPassable(map, tc, tr);
    const start = sr * COLS + sc, goal = tr * COLS + tc;
    if (start === goal) return [{ x: x1, y: y1 }];
    const N = COLS * ROWS;
    const gScore = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const open = new Heap();
    gScore[start] = 0;
    const h = (i) => { const c = i % COLS, r = (i / COLS) | 0; return Math.hypot(c - tc, r - tr); };
    open.push({ i: start, f: h(start) });
    let found = false, iter = 0;
    while (open.size && iter++ < 60000) {
      const cur = open.pop().i;
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === goal) { found = true; break; }
      const c = cur % COLS, r = (cur / COLS) | 0;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        if (!dc && !dr) continue;
        const nc = c + dc, nr = r + dr;
        if (!passableCell(map, nc, nr)) continue;
        if (dc && dr && (!passableCell(map, c + dc, r) || !passableCell(map, c, r + dr))) continue;
        const ni = nr * COLS + nc;
        if (closed[ni]) continue;
        const t = map.g[ni];
        const cost = (dc && dr ? 1.414 : 1) * (t === T.WOODS ? 1.35 : t === T.HILL ? 1.15 : t === T.ROAD || t === T.BRIDGE ? 0.85 : 1);
        const ng = gScore[cur] + cost;
        if (ng < gScore[ni]) { gScore[ni] = ng; came[ni] = cur; open.push({ i: ni, f: ng + h(ni) * 1.1 }); }
      }
    }
    if (!found) return [{ x: (tc + 0.5) * CELL, y: (tr + 0.5) * CELL }];
    const cells = [];
    let c = goal;
    while (c !== -1 && c !== start) { cells.push(c); c = came[c]; }
    cells.reverse();
    const pts = cells.map((i) => ({ x: ((i % COLS) + 0.5) * CELL, y: (((i / COLS) | 0) + 0.5) * CELL }));
    // simplify: keep points where direction changes
    const out = [];
    let px = x0, py = y0, pdx = 0, pdy = 0;
    for (let i = 0; i < pts.length; i++) {
      const dx = Math.sign(pts[i].x - px), dy = Math.sign(pts[i].y - py);
      if (i > 0 && (dx !== pdx || dy !== pdy)) out.push(pts[i - 1]);
      pdx = dx; pdy = dy; px = pts[i].x; py = pts[i].y;
    }
    if (pts.length) out.push(pts[pts.length - 1]);
    return out.length ? out : [{ x: x1, y: y1 }];
  }

  DL.MapGen = { T, CELL, SIZES, SPEED, generate, findPath, passableCell };
})();
