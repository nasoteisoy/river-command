// River Command simulation: company -> platoons (same Commander brain) -> squads (FSM).
(function () {
  const DL = window.DL;
  const { dist, clamp } = DL;
  const P = { time: 720, goal: 1000, sight: 260, range: 250, zone: 150, delay: 3, kill: 0.012, memory: 60, maxTasks: 4 };
  const KINDS = ['take', 'hold', 'screen'];
  const ROLES = ['idle', 'assault', 'suppress', 'hold', 'flank', 'screen', 'reserve', 'block'];
  const STATES = ['Move', 'Hold', 'Suppress', 'Assault', 'FallBack', 'Dead'];
  const REPORTS = ['order', 'done', 'contact', 'pinned', 'help', 'cant', 'loss', 'ask', 'cap'];
  const WHY = ['', 'route', 'weak', 'strong']; // why an officer can't: 🌊 💀 🚫
  // practice difficulty: 0 easy, 1 normal, 2 hard
  const DIFF = [
    { every: 130, start: 25, noise: 0.9, maxCov: 2, mass: 0.12, fire: [0.68, 0.78, 0.72], think: 1.8, smart: 0, span: [2, 3, 4] },
    { every: 80, start: 15, noise: 0.5, maxCov: 0, mass: 0, fire: [0.82, 0.84, 0.82], think: 1.2, smart: 1, span: [2, 4, 6] },
    { every: 35, start: 0.5, noise: 0.2, maxCov: 0, mass: 0, fire: [1.08, 1.08, 1.02], think: 0.9, smart: 2, span: [3, 5, 7] },
  ];
  const diffOf = (B, t) => (B.diff != null && B.co[t].ai && !B.co[1 - t].ai) ? DIFF[B.diff] : null;
  const dir = (t) => (t === 0 ? 1 : -1);

  // sizes: 0 company (3 platoons), 1 battalion (3 companies), 2 brigade (3 battalions)
  const SZ = [
    { time: 720, goal: 1000, maxTasks: 4 },
    { time: 1080, goal: 2600, maxTasks: 6 },
    { time: 1500, goal: 6000, maxTasks: 8 },
  ];
  const LVL = ['squad', 'platoon', 'company', 'battalion', 'brigade'];
  function create(seed, ai, size, diff) {
    size = size | 0;
    const map = DL.MapGen.generate(seed, size);
    const rng = new DL.RNG(seed + '|sim');
    const nb = map.nb;
    const B = {
      seed, size, diff: diff == null ? 1 : clamp(diff | 0, 0, 2), map, rng, time: 0, over: false, winner: -1, why: '', paused: false,
      score: [0, 0], zones: map.spots.map((sp, i) => ({ owner: -1, cap: 0, capTeam: -1, contested: false, w: i < nb ? 1 : 0.4 })),
      squads: [], platoons: [], units: [], co: [], msgs: [], events: [], eid: 0, visT: 0, tick: 0,
    };
    const nPl = 3 ** (size + 1); // platoons per side
    const sizes = [];
    for (let i = 0; i < nPl * 3; i++) sizes.push(rng.int(6, 8));
    const topLv = size + 2;
    for (let t = 0; t < 2; t++) {
      const top = { id: B.units.length, team: t, lv: topLv, parent: -1, kids: [], n: 0, ai: !!ai[t], tasks: [], pending: [], over: {}, contacts: {}, next: 1, aiNext: 0.5, top: [], think: -99, focus: rng.int(0, nb - 1), style: rng.int(0, 2), inbox: [], x: 0, y: 0, lastRep: -1, repAt: -99, lastOrder: 0, chiefAt: 75, sug: null, defs: [], cantAt: {} };
      if (top.ai && !ai[1 - t]) top.aiNext = DIFF[B.diff].start;
      B.units.push(top); B.co.push(top);
      // build the tree: each officer has 3 children
      const mk = (parent, lv, n) => {
        const u = { id: B.units.length, team: t, lv, parent: parent.id, kids: [], n, tasks: [], purpose: '', sig: '', next: 2 + n * 0.6, last: -99, think: -99, top: [], inbox: [], x: 0, y: 0, lastRep: -1, repAt: -99 };
        B.units.push(u); parent.kids.push(u.id);
        return u;
      };
      const pls = [];
      (function build(u) {
        if (u.lv === 2) { for (let k = 0; k < 3; k++) pls.push(mk(u, 1, k)); return; }
        for (let k = 0; k < 3; k++) build(mk(u, u.lv - 1, k));
      })(top);
      pls.forEach((pl, j) => {
        const fy = ((t === 0 ? j : nPl - 1 - j) + 0.5) / nPl;
        const sx = t === 0 ? map.spawn[0][0].x : map.w - map.spawn[0][0].x;
        const y = 120 + fy * (map.h - 240);
        Object.assign(pl, { x: sx - dir(t) * 70, y, squads: [], ghosts: [], rep: {}, lostMark: 0 });
        B.platoons.push(pl);
        for (let q = 0; q < 3; q++) {
          const k = (t === 0 ? j : nPl - 1 - j) * 3 + q; // mirrored strengths
          const x = sx + (q === 0 ? 40 : -30) * dir(t), yy = y + (q === 0 ? 0 : q === 1 ? -90 : 90) * dir(t);
          const sq = { id: B.squads.length, team: t, pl: pl.id, n: q, x, y: yy, n0: sizes[k], alive: sizes[k], hp: 0, supp: 0, morale: 1, pinned: false,
            state: 'Hold', st: 0, role: 'idle', key: '', tx: x, ty: yy, fx: 0, fy: 0, stage: 0, path: [], goal: null, face: t ? Math.PI : 0,
            tgt: -1, seen: -99, fbUntil: 0, arrived: false, spot: -1, cool: 0, rest: 0 };
          pl.squads.push(sq.id); pl.kids.push(sq.id); B.squads.push(sq);
        }
      });
    }
    for (const lv of [2, 3, 4]) for (const u of B.units) if (u.lv === lv) center(B, u);
    B.fire = [0, 1].map(t => { const D = diffOf(B, t); return D ? D.fire[B.size] : 1; });
    return B;
  }
  const kidsOf = (B, u) => u.kids.map(i => B.units[i]);
  function center(B, u) {
    const ks = kidsOf(B, u).filter(k => k.lv === 1 ? live(B, k).length : true);
    if (!ks.length) return;
    u.x = ks.reduce((a, k) => a + k.x, 0) / ks.length - dir(u.team) * 40; u.y = ks.reduce((a, k) => a + k.y, 0) / ks.length;
  }
  function unitStr(B, u) { return u.lv === 1 ? plStr(B, u) : kidsOf(B, u).reduce((a, k) => a + unitStr(B, k), 0); }
  function unitAlive(B, u) { return u.lv === 1 ? live(B, u).reduce((a, s) => a + s.alive, 0) : kidsOf(B, u).reduce((a, k) => a + unitAlive(B, k), 0); }
  function unitFull(B, u) { return u.lv === 1 ? u.squads.reduce((a, i) => a + B.squads[i].n0, 0) : kidsOf(B, u).reduce((a, k) => a + unitFull(B, k), 0); }

  const live = (B, pl) => pl.squads.map(i => B.squads[i]).filter(s => s.alive > 0);
  const sqStr = (s) => (s.alive / 8) * (0.6 + 0.4 * s.morale) * (s.pinned ? 0.8 : 1);
  const plStr = (B, pl) => live(B, pl).reduce((a, s) => a + sqStr(s), 0);

  function nearestSpot(B, x, y, exact) { let bi = -1, bd = 1e9; B.map.spots.forEach((s, i) => { const d = Math.hypot(s.x - x, s.y - y) * (!exact && i < B.map.nb ? 0.5 : 1); if (d < bd) { bd = d; bi = i; } }); return bd < 700 ? bi : -1; }
  function pushEv(B, e) {
    e.id = ++B.eid; e.t = B.time; e.x = Math.round(e.x); e.y = Math.round(e.y);
    B.events.push(e);
    if (B.events.length > 80) B.events.shift();
  }
  function decision(B, u, tasks) {
    if (B.size === 0 && u.lv < 2) return; // company game keeps the old feed
    if (B.size === 2 && u.lv < 2) return; // brigade: platoon chatter stays in the tree
    const t0 = tasks[0];
    pushEv(B, { team: u.team, pl: u.id, k: 0, x: u.x, y: u.y, s: t0 ? t0.s : -1, tk: t0 ? KINDS.indexOf(t0.k) : -1, rsv: t0 && t0.k === 'reserve' ? 1 : 0, dec: 1, n: tasks.length });
  }
  function report(B, team, pl, kind, x, y, gap, why, spot) {
    const o = pl >= 0 ? B.units[pl] : B.co[team];
    o.rep = o.rep || {};
    if (B.time - (o.rep[kind] == null ? -999 : o.rep[kind]) < (gap == null ? 15 : gap)) return;
    o.rep[kind] = B.time;
    const k = REPORTS.indexOf(kind);
    const sp = spot != null ? spot : nearestSpot(B, x, y, kind === 'cap');
    // on big maps low-level chatter is merged by the master officer above
    if (pl < 0 || !B.size || kind === 'cant') pushEv(B, { team, pl, k, x, y, s: sp, why: why || 0 });
    // urgent news wakes the commanders above after a short radio delay
    if (pl >= 0 && ['contact', 'help', 'cant', 'pinned', 'done', 'ask'].includes(kind)) {
      o.next = Math.min(o.next, Math.max(B.time + 1, o.last + 6));
      const co = B.co[team];
      if (kind !== 'done') co.next = Math.min(co.next, Math.max(B.time + 3, (co.last || 0) + 10));
    }
    // roll the report up the chain as a summary, slower at each level
    if (pl >= 0 && kind !== 'order') {
      let u = B.units[pl], delay = 0;
      u.lastRep = k; u.repAt = B.time;
      while (u.parent >= 0) {
        u = B.units[u.parent]; delay += 2 + u.lv;
        B.msgs.push({ u: u.id, from: pl, k, at: B.time + delay, x, y, s: sp, why: why || 0 });
      }
    }
  }
  const URGENT = { 4: 5, 5: 7, 7: 3, 6: 4, 3: 3.5, 2: 2.5, 1: 0 };
  function deliverReports(B) {
    if (B.msgs.length) {
      const due = B.msgs.filter(m => m.at <= B.time);
      if (due.length) {
        B.msgs = B.msgs.filter(m => m.at > B.time);
        for (const m of due) {
          const u = B.units[m.u]; u.lastRep = m.k; u.repAt = B.time;
          if (m.k !== 1 && m.k !== 0) u.next = Math.min(u.next, Math.max(B.time + 2, (u.last || 0) + 10));
          if (m.k === 5) continue; // already reported once
          if (!B.size) {
            if (m.k === 1) continue;
            u.feedAt = u.feedAt || {};
            if (B.time - (u.feedAt[m.k] == null ? -999 : u.feedAt[m.k]) < 25) continue;
            u.feedAt[m.k] = B.time;
            pushEv(B, { team: u.team, pl: u.id, k: m.k, x: m.x, y: m.y, s: m.s, up: 1 });
            continue;
          }
          // master officers (direct subordinates of the top) collect and merge
          if (u.parent !== B.co[u.team].id) continue;
          u.bag = u.bag || {};
          const key = m.k + ':' + m.s;
          const g = u.bag[key] || (u.bag[key] = { k: m.k, s: m.s, x: m.x, y: m.y, from: [] });
          if (!g.from.includes(m.from)) g.from.push(m.from);
          if (!u.bagAt) u.bagAt = Math.max(B.time + 3, (u.sumAt == null ? -99 : u.sumAt) + 14);
        }
      }
    }
    if (B.size && B.tick % 5 === 0) for (const co of B.co) for (const id of co.kids) {
      const u = B.units[id];
      if (!u.bagAt || B.time < u.bagAt) continue;
      const gs = Object.values(u.bag).sort((a, b) => (URGENT[b.k] + b.from.length * 1.5) - (URGENT[a.k] + a.from.length * 1.5));
      u.bag = {}; u.bagAt = 0; u.sumAt = B.time;
      const g = gs[0];
      if (g) pushEv(B, { team: u.team, pl: u.id, k: g.k, x: g.x, y: g.y, s: g.s, up: 1, c: g.from.length });
    }
  }
  // "Can't" is rare: once per spot per side in a long while
  function cant(B, pl, spot, why) {
    const co = B.co[pl.team];
    co.cantAt = co.cantAt || {};
    if (B.time - (co.cantAt[spot] == null ? -999 : co.cantAt[spot]) < 240) return;
    if (B.time - (co.cantLast == null ? -999 : co.cantLast) < 120) return;
    co.cantAt[spot] = B.time; co.cantLast = B.time;
    report(B, pl.team, pl.id, 'cant', pl.x, pl.y, 60, why, spot);
  }

  // ---------- player orders ----------
  function order(B, team, o) {
    if (B.over || !o) return;
    const co = B.co[team];
    const spot = o.s | 0;
    if (o.a === 'accept' || o.a === 'dismiss') {
      const sg = co.sug;
      if (!sg) return;
      co.sug = null; co.lastOrder = B.time; co.chiefAt = B.time + (o.a === 'accept' ? 90 : 120);
      if (o.a === 'accept') {
        co.pending = co.pending.filter(m => m.p >= 0);
        co.pending.push({ a: 'set', list: sg.list, p: -1, at: B.time + P.delay });
      }
      return;
    }
    if (!co.ai && ['add', 'del', 'move'].includes(o.a)) { co.lastOrder = B.time; co.chiefAt = B.time + 75; co.sug = null; }
    if (o.a === 'add') {
      if (!B.map.spots[spot] || !KINDS.includes(o.k)) return;
      const pl = o.p == null ? -1 : o.p | 0;
      if (pl >= 0 && (!B.units[pl] || B.units[pl].team !== team || B.units[pl].lv >= B.co[team].lv || B.units[pl].lv < 1)) return;
      co.pending = co.pending.filter(m => !(m.a === 'add' && (pl >= 0 ? m.p === pl : m.p < 0 && m.s === spot)));
      co.pending.push({ a: 'add', s: spot, k: o.k, h: o.h ? 1 : 0, p: pl, at: B.time + (co.ai ? 0 : P.delay) });
    } else if (o.a === 'del') {
      const pl = o.p == null ? -1 : o.p | 0;
      co.pending.push({ a: 'del', s: spot, p: pl, at: B.time + (co.ai ? 0 : 1.5) });
    } else if (o.a === 'move') {
      const i = co.tasks.findIndex(t => t.s === spot);
      if (i < 0) return;
      const [t] = co.tasks.splice(i, 1);
      co.tasks.splice(clamp(o.i | 0, 0, co.tasks.length), 0, t);
      co.next = B.time;
    }
  }
  function deliver(B, co) {
    const due = co.pending.filter(m => m.at <= B.time);
    if (!due.length) return;
    co.pending = co.pending.filter(m => m.at > B.time);
    for (const m of due) {
      const task = { s: m.s, k: m.k, h: m.h };
      if (m.a === 'set') co.tasks = m.list.map(t => ({ s: t.s, k: t.k, h: t.h }));
      else if (m.a === 'add') {
        if (m.p >= 0) co.over[m.p] = task;
        else {
          const i = co.tasks.findIndex(t => t.s === m.s);
          if (i >= 0) co.tasks[i] = task; else { co.tasks.push(task); if (co.tasks.length > SZ[B.size].maxTasks) co.tasks.shift(); }
        }
      } else if (m.p >= 0) delete co.over[m.p];
      else co.tasks = co.tasks.filter(t => t.s !== m.s);
    }
    co.next = B.time; co.fresh = true;
    const osig = JSON.stringify([co.tasks.map(q => [q.s, q.k]), co.over]);
    if (osig !== co.osig) {
      const prev = co.osig ? JSON.parse(co.osig) : [[], {}];
      const now = JSON.parse(osig);
      const ps = new Set(prev[0].map(q => q[0]));
      co.ochg = co.ochg || {};
      for (const q of now[0]) if (!ps.has(q[0])) co.ochg[q[0]] = B.time;
      for (const q of prev[0]) if (!now[0].some(n => n[0] === q[0])) co.ochg[q[0]] = B.time;
      for (const id in now[1]) if (JSON.stringify(now[1][id]) !== JSON.stringify(prev[1][id])) co.ochg['p' + id] = B.time;
      co.osig = osig; co.orderChg = B.time;
    }
  }

  function threatAt(B, team, x, y, r) {
    let v = 0;
    for (const id in B.co[team].contacts) {
      const c = B.co[team].contacts[id];
      const d = dist(c.x, c.y, x, y);
      if (d < r) v += (c.n / 8) * (1 - c.age / (P.memory * 1.5)) * (d < r * 0.6 ? 1 : 0.6);
    }
    return v;
  }

  // ---------- shared planner for the AI commander and the chief of staff ----------
  function makePlan(B, co, D, rnd) {
    const t = co.team, map = B.map, nb = map.nb;
    const mine = unitAlive(B, co), full = unitFull(B, co);
    const per = 2.5 * 3 ** B.size; // rough strength of one direct subordinate
    const cur = new Set(co.tasks.map(q => q.s));
    const val = map.spots.map((sp, i) => {
      const z = B.zones[i], th = threatAt(B, t, sp.x, sp.y, 450) / per;
      let v = (i < nb ? 1.2 : 0) + rnd() * D.noise;
      if (D.smart === 0) { v += i === co.focus ? 0.4 : 0; if (sp.side === 1 - t) v -= 0.6; if (cur.has(i)) v += 0.5; }
      else {
        if (z.owner === t) v += 0.5; else if (z.owner === -1 && !z.contested) v += 0.35; else v += 0.1;
        if (cur.has(i)) v += D.stick || 0.8;
        else if (co.dropped && co.dropped[i] != null && B.time - co.dropped[i] < 240) v -= 0.6;
        v -= Math.min(0.9, th * (D.smart === 2 ? 0.7 : 0.45));
        if (i === co.focus) v += 0.15;
        if (sp.side === 1 - t) v -= 0.6;
      }
      return { i, v, th };
    }).sort((a, b) => b.v - a.v);
    let count = D.span[B.size];
    if (mine < full * 0.42) co.thin = true; else if (mine > full * 0.6) co.thin = false;
    if (co.thin) count = Math.max(1, Math.round(count * 0.6));
    const pick = val.slice(0, count);
    // main effort: where we can win
    const hiN = Math.max(1, Math.round(count / 3));
    const keepHi = pick.filter(o => co.tasks.some(q => q.s === o.i && q.h)).slice(0, hiN).map(o => o.i);
    for (const o of pick) if (keepHi.length < hiN && !keepHi.includes(o.i)) keepHi.push(o.i);
    const want = pick.map((o, j) => {
      const z = B.zones[o.i];
      const old = co.tasks.find(q => q.s === o.i);
      // keep the same kind of order so subordinates aren't re-tasked for nothing
      const k = old && old.k !== 'screen' ? old.k : (z.owner === t ? 'hold' : 'take');
      return { s: o.i, k, h: keepHi.includes(o.i) ? 1 : 0 };
    });
    return want.slice(0, SZ[B.size].maxTasks);
  }
  const FAIR = { every: 45, noise: 0.3, smart: 2, span: [2, 4, 6] };
  function aiCommand(B, co) {
    const D = diffOf(B, co.team) || FAIR;
    co.aiNext = B.time + D.every + B.rng.range(0, D.every * 0.3);
    const next = makePlan(B, co, D, () => B.rng.next());
    co.dropped = co.dropped || {};
    for (const q of co.tasks) if (!next.some(n => n.s === q.s)) co.dropped[q.s] = B.time;
    co.tasks = next; co.next = B.time;
  }

  // ---------- chief of staff: proposes, never applies ----------
  const CHIEF = { noise: 0, smart: 2, span: [2, 4, 5], stick: 0.25 };
  function chiefThink(B, co) {
    if (co.ai) return;
    if (co.chiefAt == null) { co.chiefAt = B.time + 75; co.lastOrder = B.time; }
    if (co.sug) { if (B.time > co.sug.until) { co.sug = null; co.chiefAt = B.time + 75; } return; }
    if (B.time < co.chiefAt || co.pending.length) return;
    if (SZ[B.size].time - B.time < 60) return;
    const list = makePlan(B, co, CHIEF, () => 0);
    const same = list.length === co.tasks.length && list.every(q => co.tasks.some(c => c.s === q.s));
    if (same) {
      // same ground: propose shifting the main effort to where it is needed
      const alt = list.filter(q => !co.tasks.some(c => c.s === q.s && c.h)).map(q => { const sp = B.map.spots[q.s]; return { q, th: threatAt(B, co.team, sp.x, sp.y, 450) }; }).sort((a, b) => b.th - a.th)[0];
      if (!alt || alt.th < 1.5) { co.chiefAt = B.time + 30; return; }
      for (const q of list) q.h = q === alt.q ? 1 : 0;
      co.sug = { list, lead: alt.q.s, why: 4, until: B.time + 60 };
      return;
    }
    // headline: the new spot that matters most
    const lead = list.find(q => !co.tasks.some(c => c.s === q.s)) || list[0];
    const z = B.zones[lead.s];
    const reason = !co.tasks.length ? 0 : z.owner === co.team ? 1 : z.owner === 1 - co.team ? 2 : 3;
    co.sug = { list, lead: lead.s, why: reason, until: B.time + 60 };
  }

  // ---------- standing orders: hold our bank, contest the nearest bridges, keep a reserve ----------
  function standing(B, co, free) {
    const t = co.team, map = B.map, nb = map.nb;
    const taken = new Set(co.tasks.map(q => q.s));
    for (const p in co.over) taken.add(co.over[p].s);
    const want = (co.tasks.length ? [2, 3, 5] : [1, 2, 3])[B.size];
    const room = Math.max(0, want - co.tasks.length - (co.tasks.length ? 0 : 0));
    if (!room || !free.length || (co.tasks.length && free.length < 2)) { co.defs = []; return []; }
    const prev = new Set((co.defs || []).map(q => q.s));
    const cands = [];
    for (let i = 0; i < nb; i++) {
      if (taken.has(i)) continue;
      const sp = map.spots[i];
      let d = 1e9;
      for (const k of free) d = Math.min(d, map.route(k.x, k.y, sp.x, sp.y));
      // spread away from the player's own orders
      let gap = 1e9;
      for (const s of taken) gap = Math.min(gap, dist(sp.x, sp.y, map.spots[s].x, map.spots[s].y));
      const z = B.zones[i];
      const v = -d / 600 + (prev.has(i) ? 1.5 : 0) + (z.owner === t ? 0.6 : 0) + (taken.size ? Math.min(1.2, gap / 900) : 0);
      cands.push({ i, v });
    }
    cands.sort((a, b) => b.v - a.v);
    const out = [];
    // pick spread-out bridges: one near each subordinate first
    const chosen = [];
    if (!co.tasks.length && nb > 3) {
      for (const k of free) {
        if (chosen.length >= room) break;
        const c = cands.filter(c => !chosen.includes(c.i)).map(c => ({ i: c.i, v: -map.route(k.x, k.y, map.spots[c.i].x, map.spots[c.i].y) / 600 + (prev.has(c.i) ? 1.5 : 0) })).sort((a, b) => b.v - a.v)[0];
        if (c) chosen.push(c.i);
      }
    }
    for (const c of cands) { if (chosen.length >= room) break; if (!chosen.includes(c.i)) chosen.push(c.i); }
    chosen.sort((a, b) => a - b);
    for (const i of chosen) {
      const old = (co.defs || []).find(q => q.s === i);
      out.push({ s: i, k: old ? old.k : 'take', h: 0, d: 1 });
    }
    // hold our bank: one crossroads behind the line
    if (!co.tasks.length && out.length) {
      const b = map.spots[out[0].s];
      const c = map.spots.find(o => o.side === t && o.kind === 'cross' && Math.abs(o.y - b.y) < 5);
      if (c && !taken.has(c.id)) out.push({ s: c.id, k: 'hold', h: 0, d: 2 });
    }
    co.defs = out;
    return out;
  }
  // ---------- company split ----------
  function reserveSpot(B, team, tasks) {
    const cx = tasks.reduce((a, t) => a + t.x, 0) / tasks.length - dir(team) * 300;
    const cy = tasks.reduce((a, t) => a + t.y, 0) / tasks.length;
    let best = null, bs = 1e9;
    for (const s of B.map.spots) {
      if (s.side !== team) continue;
      const d = dist(s.x, s.y, cx, cy) - s.q * 100;
      if (d < bs) { bs = d; best = s; }
    }
    return best;
  }
  const tkey = (tasks) => tasks[0] ? (tasks[0].k === 'reserve' ? 'R' : 's' + tasks[0].s) : '';
  const copyT = (q) => q.d ? { s: q.s, k: q.k, h: q.h, d: q.d } : { s: q.s, k: q.k, h: q.h };
  function note(B, k, tasks) {
    const a = tkey(k.tasks), b = tkey(tasks);
    if (a !== b) { k.old = a; k.moved = B.time; }
  }
  function give(B, pl, tasks, purpose) {
    const sig = JSON.stringify(tasks);
    if (sig === pl.sig) return;
    note(B, pl, tasks);
    pl.sig = sig; pl.tasks = tasks; pl.purpose = purpose;
    if (tasks.length) decision(B, pl, tasks);
    pl.next = B.time + 0.8; pl.forced = true;
    report(B, pl.team, pl.id, 'order', pl.x, pl.y, 4);
  }
  const isUnder = (B, u, anc) => { let x = u; while (x && x.parent >= 0) { if (x.parent === anc) return true; x = B.units[x.parent]; } return false; };
  // give an officer (company/battalion/platoon) its tasks; orders travel down with a delay per level
  function giveU(B, k, tasks, purpose) {
    if (k.lv === 1) return give(B, k, tasks, purpose);
    const sig = JSON.stringify(tasks);
    if (sig === k.sig) return;
    note(B, k, tasks);
    const delay = 1.5 + (B.co[k.team].lv - k.lv) * 1.5;
    k.inbox = [{ tasks, purpose, at: B.time + delay, sig }];
    k.sig = sig;
  }
  function deliverDown(B, k) {
    if (!k.inbox.length) return;
    const due = k.inbox.filter(m => m.at <= B.time);
    if (!due.length) return;
    k.inbox = [];
    const m = due[due.length - 1];
    if (k.lv === 1) { k.sig = ''; return give(B, k, m.tasks, m.purpose); }
    const before = k.tasks.map(q => q.s).join();
    k.tasks = m.tasks; k.purpose = m.purpose;
    if (m.tasks.length) decision(B, k, m.tasks);
    if (before !== k.tasks.map(q => q.s).join()) k.fresh = true;
    k.next = B.time + 0.5;
  }
  const pendingTasks = (k) => k.inbox && k.inbox.length ? k.inbox[k.inbox.length - 1].tasks : k.tasks;

  function mkTasks(B, u, list, hasPlayer) {
    const t = u.team, map = B.map;
    const scale = 3 ** (u.lv - 2);
    return list.map((k, i) => {
      const s = map.spots[k.s];
      const th = threatAt(B, t, s.x, s.y, 450);
      const enemyHeld = k.s < map.nb && B.zones[k.s].owner === 1 - t;
      const base = k.k === 'screen' ? 1.2 : k.k === 'hold' ? 1.8 : 2.2;
      const side = k.d === 2 || !!(k.d && hasPlayer);
      return { key: 's' + k.s, src: k, x: s.x, y: s.y, prio: k.h ? 2 : 1, threat: th + (enemyHeld ? 1 : 0), opt: side,
        need: Math.max(base * (k.h ? 1.5 : 1), Math.min(th, 3 * scale) * (k.k === 'screen' ? 0.6 : 1.3) / scale) * (1 - i * 0.06) * scale * (side ? 0.6 : 1),
        q: s.q, cap: k.k === 'screen' || side ? 1 : 0 };
    });
  }

  // One split routine for every officer above platoon level.
  function commandThink(B, u) {
    const t = u.team, map = B.map, top = B.co[t], isTop = u === top;
    const D = diffOf(B, t);
    u.last = B.time;
    u.next = B.time + (isTop ? 20 : 16 + u.lv * 4 + B.rng.range(0, 4)) * (D ? D.think : 1);
    const kids = kidsOf(B, u).filter(k => unitAlive(B, k) > 0);
    const free = [], carried = [];
    for (const k of kids) {
      let forced = null, below = null;
      for (const pid of Object.keys(top.over)) {
        const p = +pid;
        if (p === k.id) forced = top.over[pid];
        else if (isUnder(B, B.units[p], k.id)) below = top.over[pid];
      }
      if (forced) giveU(B, k, [copyT(forced)], forced.k);
      else if (below) { giveU(B, k, [copyT(below)], below.k); carried.push(k); } // the child passes it on
      else free.push(k);
    }
    let list = u.tasks, hasPlayer = false;
    if (isTop && !u.ai) { hasPlayer = list.length > 0; list = list.concat(standing(B, u, free)); }
    // bridges a subordinate chose to exploit stay on this officer's list while the call holds
    for (const k of kids) if (k.callRs === 1 && (B.time < (k.holdUntil || 0) || callStillGood(B, k)) && !list.some(q => q.s === k.callS) && B.map.spots[k.callS]) {
      if (!(!top.ai && top.ochg && (top.ochg[k.callS] || 0) > (k.callAtT || 0))) list = list.concat([{ s: k.callS, k: 'take', h: 0, x: 1 }]);
    }
    
    if (!list.length || !free.length) { for (const k of free) giveU(B, k, [], ''); u.top = []; u.fresh = false; return; }
    if (list.length === 1 && list[0].k === 'reserve') {
      for (const k of free) giveU(B, k, [copyT(list[0])], 'reserve');
      u.top = [{ sc: 1, g: [[free.length, -1, 'reserve']] }]; u.fresh = false; return;
    }
    const tasks = mkTasks(B, u, list, hasPlayer);
    const rs = reserveSpot(B, t, tasks.filter(q => !q.opt).length ? tasks.filter(q => !q.opt) : tasks);
    const units = free.map(k => ({ id: k.id, str: unitStr(B, k), x: k.x, y: k.y, prev: tkey(pendingTasks(k)), old: k.old }));
    const sig = list.map(q => q.s + (q.h ? 'h' : '') + (q.k === 'screen' ? 'w' : '')).sort().join() + '|' + free.map(k => k.id).join();
    const changedSet = sig !== u.planSig;
    const cool = 30 + u.lv * 12;
    const lock = !changedSet && !u.fresh && B.time - (u.planAt == null ? -999 : u.planAt) < cool * (0.8 + 0.4 * traitOf(B, u).steady);
    const allDef = isTop && !u.ai && !hasPlayer;
    const res = free.length > 2 && (isTop || u.lv > 2 || tasks.length > 1) ? { x: rs.x, y: rs.y, q: rs.q, reach: 70 * (u.lv - 1) } : null;
    const planTop = DL.Brain.plan(units, tasks, res, map.travel, {
      bundle: true, flip: t === 1, bundleMax: u.lv > 2 ? 3 : 2, bundlePen: u.lv > 2 ? 60 : 25, support: 45 * (u.lv - 1), slack: 0, retry: true,
      margin: 0.08 * (0.75 + 0.5 * traitOf(B, u).steady), backPen: 0.12, lock, wantRes: allDef ? 0.12 : 0, tb: traitBias(B, u, tasks),
      maxCov: D && isTop ? D.maxCov : 0, mass: D ? D.mass : 0,
    });
    if (!planTop.length) return;
    const best = planTop[0];
    if (!best.same) { u.planAt = B.time; u.think = B.time; }
    u.planSig = sig; u.fresh = false;
    free.forEach((k, i) => {
      // an officer that just made its own call keeps it for a while, unless the orders above changed
      if (pendingTasks(k).length && (B.time < (k.holdUntil || 0) || callStillGood(B, k))) {
        const q = pendingTasks(k)[0];
        const qq = pendingTasks(k)[0];
        const byPlayer = !top.ai && !!top.ochg && ((top.ochg[qq.s] || 0) > (k.callAtT || 0) || (top.ochg['p' + k.id] || 0) > (k.callAtT || 0));
        if (!byPlayer && (q.k === 'reserve' || list.some(l => l.s === q.s) || k.callRs === 1 || k.callRs === 3)) return;
      }
      const a = best.a[i];
      // round 5: a company/battalion keeps the bridge it is on while that bridge is still on the orders above,
      // instead of sliding to a neighbour a sibling left and sliding back when the plan changes (no officer call).
      {
        const pk = pendingTasks(k);
        if (top.ai && pk.length === 1 && pk[0].k !== 'reserve' && list.some(l => l.s === pk[0].s) && !(a >= 0 && tasks[a].src.s === pk[0].s) && !k.fresh) {
          const held = list.find(l => l.s === pk[0].s);
          return giveU(B, k, [copyT(held)], held.d ? 'guard' : held.k);
        }
      }
      if (a < 0) return giveU(B, k, [{ s: rs.id, k: 'reserve', h: 0 }], 'reserve');
      let out = [tasks[a].src];
      if (best.extra[i] != null) out.push(tasks[best.extra[i]].src);
      if (best.more[i]) for (const j of best.more[i]) out.push(tasks[j].src);
      // keep the same bundle if nothing about the split changed
      const prev = pendingTasks(k);
      if (best.same && !changedSet && prev.length && prev.every(q => list.some(l => l.s === q.s))) out = prev.map(q => list.find(l => l.s === q.s));
      giveU(B, k, out.map(copyT), out[0].d ? 'guard' : out[0].k);
    });
    u.top = planTop.map(o => ({ sc: o.score, g: group(o.a, tasks, k => [k.src.s, k.src.k]) }));
  }

  function group(a, tasks, f) {
    const m = {};
    for (const i of a) m[i] = (m[i] || 0) + 1;
    return Object.keys(m).sort((x, y) => (x < 0) - (y < 0)).map(i => [m[i], ...(i < 0 ? [-1, 'reserve'] : f(tasks[i]))]);
  }

  // ---------- platoon: expand tasks into sub-tasks, then the same brain ----------
  function forces(B) {
    if (B.forceT != null && B.time - B.forceT < 2) return;
    B.forceT = B.time;
    B.force = [{}, {}]; B.rank = {};
    for (const p of B.platoons) {
      const st = plStr(B, p); if (!st) continue;
      for (const k of p.tasks) {
        const f = B.force[p.team], e = f[k.s] || (f[k.s] = { str: 0, n: 0 });
        e.str += st / p.tasks.length; B.rank[p.id + ':' + k.s] = e.n++;
      }
    }
  }
  function forceAt(B, t, s) { forces(B); const e = B.force[t][s]; return e ? e.str : 0; }
  // is there a crossing that isn't held in overwhelming strength?
  function safeCrossing(B, t, pl, s) {
    const map = B.map;
    const cs = [];
    for (let i = 0; i < map.nb; i++) { const b = map.spots[i]; cs.push({ i, d: dist(pl.x, pl.y, b.x, b.y) + dist(s.x, s.y, b.x, b.y) }); }
    cs.sort((a, b) => a.d - b.d);
    for (const c of cs.slice(0, 2)) {
      const b = map.spots[c.i], th = threatAt(B, t, b.x, b.y, 350);
      const own = Math.max(plStr(B, pl), forceAt(B, t, c.i));
      if (th < 3 || th < own * 2.5) return true;
    }
    return false;
  }
  function subTasks(B, pl, k, share, multi) {
    const map = B.map, t = pl.team, d = dir(t), s = map.spots[k.s];
    const th = threatAt(B, t, s.x, s.y, 380);
    const z = B.zones[k.s];
    // sticky ownership for planning, so a brief contest doesn't flip assault <-> hold
    pl.held = pl.held || {};
    if (z.owner === t) pl.held[k.s] = B.time;
    const mine = z.owner === t || (z.owner !== 1 - t && pl.held[k.s] != null && B.time - pl.held[k.s] < 30);
    const out = [];
    const pr = k.h ? 2 : 1;
    const add = (role, x, y, o) => {
      if (role !== 'assault' && role !== 'hold' && role !== 'flank') x -= depth;
      const p = o.exact ? map.clear(x, y) : map.coverNear(x, y, o.rad || 60);
      const q = clamp(0.35 + map.coverAt(p.x, p.y) + (map.onHill(p.x, p.y) ? 0.4 : 0), 0, 1);
      out.push({ key: k.s + role + out.length, role, spot: k.s, x: p.x, y: p.y, prio: o.prio || pr, need: o.need || 0.7, threat: o.threat == null ? th * 0.5 : o.threat, q: o.q || q, opt: !!o.opt, cap: o.cap || 1, fx: o.fx, fy: o.fy });
    };
    // anchor on our side of the spot
    const ax = s.kind === 'bridge' ? s.x - d * 95 : s.x;
    forces(B);
    const rk = B.rank[pl.id + ':' + k.s] || 0;
    const lane = ((pl.n - 1) * 25 + (rk >= 3 ? (rk % 2 ? 30 : -30) : 0)) * d;
    const depth = Math.min(3, Math.floor(rk / 3)) * 35 * d;
    // purpose: if hopelessly outmatched, block the approach behind the spot instead.
    // Judge with the whole friendly force committed here, not one platoon alone.
    const my = plStr(B, pl);
    if (k.k === 'take' || k.k === 'hold') {
      const force = Math.max(my, forceAt(B, t, k.s));
      const full = pl.squads.reduce((a, i) => a + B.squads[i].n0, 0);
      const men = live(B, pl).reduce((a, s) => a + s.alive, 0);
      const was = pl.blk && pl.blk.s === k.s && B.time < pl.blk.until;
      let why = was ? pl.blk.why : 0;
      if (!was && !mine) {
        if (s.side === 1 - t && map.side(pl.x, pl.y) === t && !safeCrossing(B, t, pl, s)) why = 1;
        else if (men < full * 0.25 && th > 2 && th > force * 2.5) why = 2;
        else if (th > 4 && th > force * 4) why = 3;
      }
      if (why) {
        let back = was ? map.spots[pl.blk.b] : null, bd = 1e9;
        if (!back) for (const o of map.spots) if (o.side === t && (o.x - s.x) * d < -150) { const dd = dist(o.x, o.y, s.x, s.y); if (dd < bd) { bd = dd; back = o; } }
        if (back) {
          if (!was) { pl.blk = { s: k.s, b: back.id, why, until: B.time + 60 }; cant(B, pl, k.s, why); }
          add('block', back.x, back.y, { need: 1.4, cap: 3, threat: th * 0.3 });
          return out;
        }
      }
      if (th > force * 1.4 && th > 1.5) report(B, t, pl.id, 'help', pl.x, pl.y, 45, 0, k.s);
    }
    if (k.k === 'reserve') { add('reserve', s.x, s.y, { need: 2.5, cap: 3, threat: 0, rad: 80 }); return out; }
    if (k.k === 'screen') {
      const bx = s.kind === 'bridge' ? s.x - d * 170 : s.x - d * 40;
      add('screen', bx, s.y, { need: 0.6, threat: th * 0.2 });
      if (!multi) { add('screen', bx - d * 30, s.y - 170, { need: 0.6, opt: true, threat: 0.1, prio: 1 }); add('screen', bx - d * 30, s.y + 170, { need: 0.6, opt: true, threat: 0.1, prio: 1 }); }
      return out;
    }
    if (k.k === 'take' && !mine) {
      const fy = (s.y < map.h / 2 ? 1 : -1) * 190;
      add('assault', s.kind === 'bridge' ? s.x - d * 70 : s.x, s.y + lane, { exact: true, need: Math.max(0.8, th * 0.9), cap: 3, threat: th * 0.6, q: 0.6 });
      if (!multi) {
        add('suppress', ax - d * 110, s.y - fy * 0.4, { need: th > 0.2 ? 0.8 : 0.3, opt: true, threat: th * 0.3, prio: 1 });
        const f = map.clear(s.kind === 'bridge' ? s.x + d * 130 : s.x + d * 40, s.y + (s.kind === 'bridge' ? fy * 0.5 : fy));
        add('flank', ax - d * 120, s.y + fy, { exact: true, need: th > 0.8 ? 0.7 : 0.15, opt: true, threat: th * 0.3, prio: 1, fx: f.x, fy: f.y });
      }
      return out;
    }
    // hold (or hold what we took)
    add('hold', ax, s.y + lane, { rad: 40, need: Math.max(0.8, th * 0.8), cap: 2, threat: th * 0.5 });
    if (!multi) {
      add('hold', ax - d * 10, s.y - 85, { rad: 30, need: 0.6, opt: true, threat: th * 0.3, prio: 1 });
      add('suppress', ax - d * 10, s.y + 85, { rad: 30, need: 0.6, opt: true, threat: th * 0.3, prio: 1 });
    } else if (share > 1) out[0].cap = 2;
    return out;
  }

  function platoonThink(B, pl) {
    pl.last = B.time; pl.next = B.time + 14 + B.rng.range(0, 3);
    const sqs = live(B, pl);
    if (!sqs.length) return;
    if (!pl.tasks.length) {
      for (const s of sqs) { s.role = 'idle'; s.key = ''; s.tx = s.x; s.ty = s.y; s.path = []; s.goal = null; }
      pl.top = []; pl.ghosts = []; return;
    }
    const multi = pl.tasks.length > 1;
    let tasks = [];
    for (const k of pl.tasks) tasks = tasks.concat(subTasks(B, pl, k, sqs.length / pl.tasks.length, multi));
    const s0 = B.map.spots[pl.tasks[0].s];
    const cx = tasks.reduce((a, t) => a + t.x, 0) / tasks.length, cy = tasks.reduce((a, t) => a + t.y, 0) / tasks.length;
    const rp = B.map.coverNear(cx - dir(pl.team) * (multi ? 260 : 230), cy + (pl.n - 1) * 70 * dir(pl.team), 60);
    const res = pl.tasks[0].k === 'reserve' || tasks[0].role === 'block' ? null : { x: rp.x, y: rp.y, q: 0.5 + B.map.coverAt(rp.x, rp.y) * 0.6, reach: 45 };
    const units = sqs.map(s => ({ id: s.id, str: sqStr(s), x: s.x, y: s.y, prev: s.key, old: s.old }));
    const top = DL.Brain.plan(units, tasks, res, B.map.travel, { support: 14, slack: multi ? 0 : 1, retry: true, margin: 0.1, backPen: 0.1, lock: !pl.forced && (B.time - (pl.planAt || -99) < 35 || sqs.some(s => s.state === 'Move' && s.st < 60 && dist(s.x, s.y, s.tx, s.ty) > 60)) });
    if (top.length && !top[0].same) pl.planAt = B.time;
    if (!top.length) return;
    let changed = false;
    const best = top[0];
    sqs.forEach((s, i) => {
      const a = best.a[i];
      const T = a < 0 ? { key: 'R', role: 'reserve', x: rp.x, y: rp.y, spot: s0.id } : tasks[a];
      const nth = best.a.slice(0, i).filter(v => v === a).length;
      let tx = T.x, ty = T.y;
      if (nth) { const p = B.map.clear(tx - dir(pl.team) * 45, ty + (nth % 2 ? 55 : -55) * dir(pl.team)); tx = p.x; ty = p.y; }
      if (s.key !== T.key || dist(s.bx == null ? s.tx : s.bx, s.by == null ? s.ty : s.by, tx, ty) > (T.key === 'R' ? 150 : 90)) {
        changed = true; s.bx = tx; s.by = ty;
        if (s.key !== T.key) s.old = s.key;
        s.key = T.key; s.role = T.role; s.tx = tx; s.ty = ty; s.spot = T.spot;
        s.fx = T.fx || 0; s.fy = T.fy || 0; s.stage = T.role === 'flank' && dist(s.x, s.y, T.fx, T.fy) < dist(tx, ty, T.fx, T.fy) ? 1 : 0; s.arrived = false; s.goal = null;
      }
    });
    pl.top = top.map(o => ({ sc: o.score, g: group(o.a, tasks, k => [k.spot, k.role]) }));
    if (changed || pl.forced) {
      pl.think = B.time;
      const alt = top[1];
      pl.ghosts = alt ? alt.a.map(a => a < 0 ? [Math.round(rp.x), Math.round(rp.y)] : [Math.round(tasks[a].x), Math.round(tasks[a].y)]) : [];
    }
    pl.forced = false;
  }

  // ---------- vision ----------
  // spatial grid (rebuilt each vision pass) for sight, targeting and local counts
  const GC = 320;
  function buildGrid(B) {
    const cols = Math.ceil(B.map.w / GC) + 1, rows = Math.ceil(B.map.h / GC) + 1;
    const g = B.grid && B.grid.cols === cols ? B.grid : (B.grid = { cols, rows, cells: Array.from({ length: cols * rows }, () => []) });
    for (const c of g.cells) c.length = 0;
    for (const s of B.squads) {
      if (s.alive <= 0) continue;
      const c = Math.min(cols - 1, Math.max(0, Math.floor(s.x / GC))), r = Math.min(rows - 1, Math.max(0, Math.floor(s.y / GC)));
      s.gc = c; s.gr = r; g.cells[r * cols + c].push(s);
    }
    return g;
  }
  function near(B, x, y, rad, out) {
    const g = B.grid; out.length = 0;
    if (!g) return out;
    const c0 = Math.max(0, Math.floor((x - rad) / GC)), c1 = Math.min(g.cols - 1, Math.floor((x + rad) / GC));
    const r0 = Math.max(0, Math.floor((y - rad) / GC)), r1 = Math.min(g.rows - 1, Math.floor((y + rad) / GC));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) for (const s of g.cells[r * g.cols + c]) out.push(s);
    return out;
  }
  const NB1 = [], NB2 = [];
  function vision(B) {
    buildGrid(B);
    for (const s of B.squads) { s.tgt = -1; s.vis = 0; s.bd = 1e9; }
    const R = P.sight * 1.25;
    for (const a of B.squads) {
      if (a.alive <= 0 || a.team !== 0) continue;
      for (const b of near(B, a.x, a.y, R, NB1)) {
        if (b.team !== 1) continue;
        const d = dist(a.x, a.y, b.x, b.y);
        if (d > R) continue;
        const los = B.map.los(a.x, a.y, b.x, b.y);
        if (los < 0.2 && d > 80) continue;
        for (const [o, e] of [[a, b], [b, a]]) {
          let sight = P.sight * (B.map.onHill(o.x, o.y) ? 1.15 : 1) * (o.role === 'screen' ? 1.1 : 1);
          if (B.map.terrainAt(e.x, e.y) === B.map.T.WOODS && e.tgt < 0) sight *= 0.8;
          if (d > sight) continue;
          e.vis = 1;
          if (d < o.bd) { o.bd = d; o.tgt = e.id; }
          const cs = B.co[o.team].contacts;
          if (!cs[e.id] || cs[e.id].age > 20) report(B, o.team, o.pl, 'contact', o.x, o.y, 20);
          cs[e.id] = { x: e.x, y: e.y, n: e.alive, age: 0 };
        }
      }
    }
  }

  // ---------- squad FSM ----------
  function go(B, s, x, y, dt, mul) {
    // an empty path while still short of the goal means the old route ended elsewhere (target moved): re-path
    const stale = !s.path.length && dist(s.x, s.y, x, y) > 8;
    if (!s.goal || stale || dist(s.goal.x, s.goal.y, x, y) > 50) {
      if (B.paths > 10 + B.size * 16) return false;
      if (B.pathsT && B.pathsT[s.team] > (10 + B.size * 16) / 2) return false;
      if (B.pathsT) B.pathsT[s.team]++;
      B.paths++;
      s.path = DL.MapGen.findPath(B.map, s.x, s.y, x, y); s.goal = { x, y };
    }
    let step = DL.MapGen.SPEED * mul * dt * (B.map.terrainAt(s.x, s.y) === B.map.T.WOODS ? 0.8 : B.map.terrainAt(s.x, s.y) === B.map.T.ROAD ? 1.15 : 1);
    while (s.path.length && step > 0) {
      const w = s.path[0], d = dist(s.x, s.y, w.x, w.y);
      if (d > 0.5) s.face = Math.atan2(w.y - s.y, w.x - s.x);
      if (d <= step) { s.x = w.x; s.y = w.y; step -= d; s.path.shift(); }
      else { s.x += (w.x - s.x) / d * step; s.y += (w.y - s.y) / d * step; step = 0; }
    }
    return !s.path.length;
  }

  function squad(B, s, dt) {
    if (s.alive <= 0) { s.state = 'Dead'; return; }
    s.st += dt;
    // round 5: vision refreshes only every 0.5-0.8 s, so a killed target left tgt pointing at a corpse until
    // the next refresh; the squad dropped Assault/Suppress for Move and snapped back a moment later.
    // Pick the nearest living enemy that was visible at the last refresh instead.
    if (s.tgt >= 0 && B.squads[s.tgt].alive <= 0) {
      let best = -1, bd = 1e9;
      const sight = P.sight * 1.25 * (B.map.onHill(s.x, s.y) ? 1.15 : 1);
      for (const o of near(B, s.x, s.y, sight, NB2)) {
        if (o.team === s.team || o.alive <= 0 || !o.vis) continue;
        const d = dist(s.x, s.y, o.x, o.y);
        if (d < bd && d <= sight && (d <= 80 || B.map.los(s.x, s.y, o.x, o.y) >= 0.2)) { bd = d; best = o.id; }
      }
      s.tgt = best;
    }
    const e = s.tgt >= 0 && B.squads[s.tgt].alive > 0 ? B.squads[s.tgt] : null;
    const ed = e ? dist(s.x, s.y, e.x, e.y) : 1e9;
    const range = P.range * (B.map.onHill(s.x, s.y) ? 1.15 : 1);
    const cover = B.map.coverAt(s.x, s.y);
    s.supp = Math.max(0, s.supp - dt * (cover ? 0.07 : 0.05));
    const was = s.pinned;
    s.pinned = was ? s.supp > 0.35 : s.supp > 0.65;
    if (s.pinned && !was) report(B, s.team, s.pl, 'pinned', s.x, s.y, 25);
    let friends = 0, foes = 0;
    for (const o of near(B, s.x, s.y, 300, NB2)) if (o !== s && o.alive > 0 && dist(o.x, o.y, s.x, s.y) < 300) { if (o.team === s.team) friends++; else if (o.vis) foes++; }
    const loss = 1 - s.alive / s.n0;
    const target = clamp(1.05 - loss * 0.7 - s.supp * 0.3 - (foes > friends + 2 ? 0.25 : 0) + Math.min(0.1, friends * 0.05), 0, 1);
    s.morale += (target - s.morale) * Math.min(1, dt * 0.15);
    if (e) s.seen = B.time;
    // slow regroup: out of combat, a battered squad recovers men up to its start strength
    if (!e && B.time - s.seen > 20) { s.rest += dt; if (s.rest > 30 && s.alive < s.n0) { s.alive++; s.rest = 0; } } else s.rest = 0;

    const gd = dist(s.x, s.y, s.tx, s.ty);
    const inRange = e && ed < range + ((s.state === 'Assault' || s.state === 'Suppress') ? 30 : 0); // sticky range: no Move<->fire flicker at the edge
    let ns;
    if (s.morale < 0.3 && B.time > s.fbUntil + 15) {
      s.fbUntil = B.time + 14;
      const p = B.map.coverNear(s.x - dir(s.team) * 280, s.y, 80); s.bx = p.x; s.by = p.y;
      report(B, s.team, s.pl, 'ask', s.x, s.y, 30);
    }
    if (B.time < s.fbUntil) ns = 'FallBack';
    else if (s.pinned) ns = inRange ? 'Suppress' : 'Hold';
    else if (s.role === 'assault') {
      const sp = B.map.spots[s.spot];
      const relevant = inRange && (dist(e.x, e.y, sp.x, sp.y) < 330 || ed < 160);
      if (relevant) {
        const helper = near(B, e.x, e.y, 280, []).some(o => o !== s && o.team === s.team && o.alive > 0 && o.state === 'Suppress' && dist(o.x, o.y, e.x, e.y) < 280);
        if ((s.state === 'Assault' && s.st < 8) || e.supp > 0.3 || (helper && e.supp > 0.15) || (s.state === 'Suppress' && s.st > 14) || friends > foes + 1) ns = 'Assault';
        else ns = 'Suppress';
      } else ns = gd > 15 ? 'Move' : 'Hold';
    } else if (s.role === 'flank') {
      if (s.stage === 0) ns = inRange && ed < 140 ? 'Suppress' : (gd > 20 ? 'Move' : (s.stage = 1, 'Move'));
      else if (inRange) ns = 'Assault';
      else ns = dist(s.x, s.y, s.fx, s.fy) > 20 ? 'Move' : 'Hold';
    } else if (s.role === 'screen') {
      if (inRange && (foes > 1 || s.supp > 0.3) && B.time > s.fbUntil + 20) {
        s.fbUntil = B.time + 8; const p = B.map.coverNear(s.x - dir(s.team) * 160, s.y, 60); s.bx = p.x; s.by = p.y; ns = 'FallBack';
      } else ns = inRange ? 'Suppress' : gd > 15 ? 'Move' : 'Hold';
    } else if (s.role === 'suppress') ns = inRange ? 'Suppress' : gd > 15 ? 'Move' : 'Hold';
    else if (s.role === 'reserve') ns = gd > 15 && !(inRange && ed < 150) ? 'Move' : inRange ? 'Suppress' : 'Hold';
    else ns = gd > 15 && !(inRange && (gd < 40 || ed < 130)) ? 'Move' : inRange ? 'Suppress' : 'Hold';
    if (ns !== s.state) { s.state = ns; s.st = 0; }

    if (ns === 'Move') {
      const fx = s.role === 'flank' && s.stage ? s.fx : s.tx, fy = s.role === 'flank' && s.stage ? s.fy : s.ty;
      let stop = go(B, s, fx, fy, dt, 1);
      // watchdog: no progress for 6s -> re-path once, then settle here
      if (!s.wd || s.st < dt * 1.5 || dist(s.x, s.y, s.wd[0], s.wd[1]) > 12) s.wd = [s.x, s.y, B.time, 0];
      else if (B.time - s.wd[2] > 6) { if (!s.wd[3]) { s.goal = null; s.wd = [s.x, s.y, B.time, 1]; } else stop = true; }
      // round 4: a squad heading for its formation lane that stopped short keeps its lane and tries again
      // (giving up moved its target onto itself, and the formation moved it back: a shuffle in place)
      if (stop && s.fx0 && !(s.role === 'flank' && s.stage) && dist(s.x, s.y, fx, fy) > 15 && (s.laneTry || 0) < 3 && B.time - (s.laneTryAt || -99) > 3) {
        s.laneTry = B.time - (s.laneTryAt || -99) > 30 ? 1 : (s.laneTry || 0) + 1; s.laneTryAt = B.time;
        s.goal = null; s.path = []; s.wd = null; stop = false;
      }
      if (stop && dist(s.x, s.y, fx, fy) > 15) { if (s.role === 'flank' && s.stage) { s.fx = s.x; s.fy = s.y; } else { s.tx = s.x; s.ty = s.y; } s.wd = null; }
    } else if (ns === 'Assault') {
      if (ed > 70) go(B, s, e.x, e.y, dt, 1.1);
      s.face = Math.atan2(e.y - s.y, e.x - s.x);
    } else if (ns === 'FallBack') go(B, s, s.bx, s.by, dt, 1.15);
    else {
      s.face = e ? Math.atan2(e.y - s.y, e.x - s.x) : (s.team ? Math.PI : 0);
      if (!s.arrived && gd <= 20 && s.role !== 'idle') { s.arrived = true; if (s.role !== 'reserve') report(B, s.team, s.pl, 'done', s.x, s.y, 30); }
    }

    // fire
    s.firing = inRange ? 1 : 0;
    if (inRange) {
      const ec = B.map.coverAt(e.x, e.y);
      let k = P.kill * (B.fire ? B.fire[s.team] : 1) * s.alive * (1.2 - ed / range * 0.6) * (1 - ec * 0.7);
      if (ns === 'Move' || ns === 'Assault') k *= 0.7;
      if (ns === 'FallBack') k *= 0.3;
      if (s.pinned) k *= 0.5;
      if (e.state === 'Move' || e.state === 'Assault') k *= 1.25;
      e.hp += k * dt;
      e.supp = Math.min(1.2, e.supp + dt * (s.role === 'suppress' ? 0.022 : 0.014) * s.alive * (1 - ec * 0.5) * (s.pinned ? 0.5 : 1));
      while (e.hp >= 0.5 && e.alive > 0) {
        e.hp -= 0.5;
        if (B.rng.next() < 0.5) {
          e.alive--; e.morale -= 0.05;
          if (e.alive === 0) { e.state = 'Dead'; delete B.co[s.team].contacts[e.id]; report(B, e.team, e.pl, 'loss', e.x, e.y, 5); }
        }
      }
    }
  }

  function zones(B, dt) {
    B.zones.forEach((z, i) => {
      const sp = B.map.spots[i], c = [0, 0];
      const rad = i < B.map.nb ? P.zone : P.zone * 0.8;
      for (const s of near(B, sp.x, sp.y, rad, NB2)) if (s.alive > 0 && dist(s.x, s.y, sp.x, sp.y) < rad) c[s.team]++;
      const who = c[0] && !c[1] ? 0 : c[1] && !c[0] ? 1 : -1;
      z.contested = !!(c[0] && c[1]);
      if (who >= 0) {
        if (z.owner !== who) {
          if (z.capTeam !== who) { z.capTeam = who; z.cap = 0; }
          z.cap += dt / 4;
          if (z.cap >= 1) { z.owner = who; z.cap = 0; z.capTeam = -1; for (const t of [0, 1]) report(B, t, -1, 'cap', sp.x, sp.y, 0); }
        }
      } else { z.owner = -1; z.cap = 0; z.capTeam = -1; }
      if (z.owner >= 0) B.score[z.owner] += dt * z.w;
    });
  }

  function end(B, w, why) { B.over = true; B.winner = w; B.why = why; }

  function step(B, dt) {
    if (B.over || B.paused) return;
    B.time += dt; B.tick++; B.paths = 0; B.pathsT = [0, 0];
    for (const co of B.co) {
      for (const id in co.contacts) { co.contacts[id].age += dt; if (co.contacts[id].age > P.memory) delete co.contacts[id]; }
    }
    B.visT -= dt;
    if (B.visT <= 0) { vision(B); B.visT = B.size ? 0.8 : 0.5; }
    else if (B.tick % 2 === 0) buildGrid(B);
    deliverReports(B);
    const flip = B.tick % 2;
    for (const co of flip ? [B.co[1], B.co[0]] : B.co) {
      if (co.ai && B.time >= co.aiNext) aiCommand(B, co);
      deliver(B, co);
      if (!co.ai && B.tick % 10 === 0) chiefThink(B, co);
      if (B.time >= co.next) commandThink(B, co);
    }
    if (B.size) for (let i = 0; i < B.units.length; i++) {
      const u = B.units[flip ? B.units.length - 1 - i : i];
      if (u.lv < 2 || u.lv >= B.co[u.team].lv) continue;
      deliverDown(B, u);
      if (B.time >= u.next) commandThink(B, u);
      center(B, u);
    }
    for (let i = 0; i < B.platoons.length; i++) {
      const pl = B.platoons[flip ? B.platoons.length - 1 - i : i];
      if (B.size) deliverDown(B, pl);
      const sqs = live(B, pl);
      if (!sqs.length) continue;
      if (B.time >= pl.next) {
      const held = (B.time < (pl.holdUntil || 0) || callStillGood(B, pl)) && pl.tasks.length && !(!B.co[pl.team].ai && B.co[pl.team].ochg && (B.co[pl.team].ochg[pl.tasks[0].s] || 0) > (pl.callAtT || 0));
      if (held && B.time < (pl.holdUntil || 0) + 240) pl.next = B.time + 6; else platoonThink(B, pl);
    }
      const cx = sqs.reduce((a, s) => a + s.x, 0) / sqs.length - dir(pl.team) * 90, cy = sqs.reduce((a, s) => a + s.y, 0) / sqs.length;
      const d = dist(pl.x, pl.y, cx, cy);
      if (d > 5) { const m = Math.min(d, 24 * dt); pl.x += (cx - pl.x) / d * m; pl.y += (cy - pl.y) / d * m; }
      const lost = pl.squads.reduce((a, i) => a + B.squads[i].n0 - B.squads[i].alive, 0);
      if (lost >= pl.lostMark + 5) { pl.lostMark = lost; report(B, pl.team, pl.id, 'loss', pl.x, pl.y, 10); }
      if (lost < pl.lostMark - 4) pl.lostMark = lost;
    }
    // alternate order for fairness
    const n = B.squads.length;
    for (let i = 0; i < n; i++) squad(B, B.squads[B.tick % 2 ? i : n - 1 - i], dt);
    zones(B, dt);
    if (B.tick % 5 === 0) formation(B);
    if (B.tick % 20 === 7) { officers(B); track(B); }
    const goal = SZ[B.size].goal;
    for (const t of [0, 1]) {
      if (B.score[t] >= goal) return end(B, t, 'goal');
      if (!B.squads.some(s => s.team === t && s.alive > 0)) return end(B, 1 - t, 'wipe');
    }
    if (B.time >= SZ[B.size].time) { const a = Math.floor(B.score[0]), b = Math.floor(B.score[1]); end(B, a === b ? -1 : a > b ? 0 : 1, 'time'); }
  }


  // ================= round 3: living officers =================
  // traits: 0 Bold, 1 Careful, 2 Steady, 3 Clever
  const TRAIT = [
    { steady: 0.6, take: 0.05, hold: -0.02, risk: 0.5 },
    { steady: 1.1, take: -0.03, hold: 0.04, risk: 1.6 },
    { steady: 1.5, take: 0, hold: 0.02, risk: 1 },
    { steady: 0.9, take: 0.02, hold: 0, risk: 1 },
  ];
  const genOf = (u) => u.gen || 0;
  function traitIdx(B, u) { return DL.hashStr(B.seed + '|tr|' + u.id + '|' + genOf(u)) % 4; }
  const traitOf = (B, u) => TRAIT[traitIdx(B, u)];
  function traitBias(B, u, tasks) {
    const ti = traitIdx(B, u), T = TRAIT[ti];
    return tasks.map(q => {
      const k = q.src || q;
      let b = k.k === 'take' ? T.take : k.k === 'hold' ? T.hold : 0;
      if (T.risk > 1 && q.threat > 1.5) b -= 0.03 * T.risk;
      if (T.risk < 1 && k.k === 'take' && q.threat > 0.5) b += 0.02;
      if (ti === 3 && k.s < B.map.nb && B.zones[k.s].owner === -1 && !B.zones[k.s].contested && q.threat < 0.6) b += 0.05;
      return b;
    });
  }
  function moment(B, m) { B.mom = B.mom || []; B.mom.push(m); if (B.mom.length > 60) B.mom.shift(); }
  function call(B, u, rs, spot) {
    pushEv(B, { team: u.team, pl: u.id, k: 9, x: u.x, y: u.y, s: spot, rs, up: 1, gen: genOf(u) });
    u.calls = (u.calls || 0) + 1;
    if (rs === 0 || rs === 1) moment(B, [Math.round(B.time), rs === 0 ? 2 : 3, u.team, spot, u.id, genOf(u)]);
    B.nCalls = B.nCalls || [0, 0, 0, 0, 0]; B.nCalls[rs]++;
  }
  const kidsLive = (B, u) => kidsOf(B, u).filter(k => unitAlive(B, k) > 0);
  const frac = (B, u) => { const f = unitFull(B, u); return f ? unitAlive(B, u) / f : 0; };
  const spotOf = (k) => { const q = pendingTasks(k)[0]; return q && q.k !== 'reserve' ? q.s : -1; };
  const isReserve = (k) => { const q = pendingTasks(k)[0]; return !!q && q.k === 'reserve'; };
  function forcedByPlayer(B, k) {
    const top = B.co[k.team];
    for (const pid of Object.keys(top.over)) { const p = +pid; if (p === k.id || isUnder(B, k, p) || isUnder(B, B.units[p], k.id)) return true; }
    return false;
  }
  function enemyNear(B, t, s, r) {
    let n = 0; const sp = B.map.spots[s];
    for (const id in B.co[t].contacts) { const c = B.co[t].contacts[id]; if (dist(c.x, c.y, sp.x, sp.y) < r) n += c.n; }
    return n;
  }
  function ownNear(B, t, s, r) { let n = 0; const sp = B.map.spots[s]; for (const q of B.squads) if (q.team === t && q.alive > 0 && dist(q.x, q.y, sp.x, sp.y) < r) n += q.alive; return n; }
  function tiredTick(B) {
    for (const s of B.squads) {
      if (s.alive <= 0) continue;
      if (B.time - s.seen < 6) s.fight = (s.fight || 0) + 2; else s.fight = Math.max(0, (s.fight || 0) - 1.2);
    }
  }
  function unitTired(B, u) {
    let f = 0, n = 0;
    const walk = (x) => { if (x.lv === 1) { for (const i of x.squads) { const s = B.squads[i]; if (s.alive > 0) { f += s.fight || 0; n++; } } } else for (const k of kidsOf(B, x)) walk(k); };
    walk(u);
    return n ? f / n : 0;
  }
  function officers(B) {
    tiredTick(B);
    const pars = new Set();
    for (const u of B.units) {
      if (u.parent < 0) { topCalls(B, u); continue; }
      const f = frac(B, u);
      if (f > 0.6) { u.wasStrong = true; u.regrouped = false; }
      const broken = (u.lv >= 2 || B.size === 0) && (f === 0 || (u.wasStrong && f < 0.3));
      if (broken && !u.broken) {
        u.broken = true; u.wasStrong = false; u.gen = genOf(u) + 1;
        pushEv(B, { team: u.team, pl: u.id, k: 10, x: u.x, y: u.y, s: nearestSpot(B, u.x, u.y), up: 1, gen: u.gen });
        moment(B, [Math.round(B.time), 4, u.team, -1, u.id, u.gen]);
      } else if (u.broken && f > 0.45) u.broken = false;
      if (u.lv >= 2) u.tired = unitTired(B, u) > 70 ? 1 : 0;
      if (u.lv >= 1 && u.lv >= 1) pars.add(u.parent);
    }
    if (B.time < 60) return;
    for (const pid of pars) { const par = B.units[pid]; if (par.lv >= 2 && par !== B.co[par.team]) initiative(B, par); }
    // company games: platoon leaders answer to the top, so the top's AI side lets them adapt too
    for (const co of B.co) if (co.lv === 2) initiative(B, co);
  }
  function topCalls(B, co) {
    if (!co.ai || B.time < 90 || B.time < (co.callNext || 0)) return;
    const t = co.team, nb = B.map.nb;
    for (let s = 0; s < nb; s++) {
      const z = B.zones[s];
      if (co.tasks.some(q => q.s === s)) continue;
      if (co.dropped && co.dropped[s] != null && B.time - co.dropped[s] < 150) continue;
      const en = enemyNear(B, t, s, 380), own = ownNear(B, t, s, 380);
      const open = z.owner === -1 && !z.contested && en < 3;
      const weak = z.owner === 1 - t && en < 4 && own === 0;
      if (!open && !weak) continue;
      const kids = kidsLive(B, co);
      const spare = kids.some(k => isReserve(k)) || kids.some(k => { const q = spotOf(k); return q >= 0 && B.zones[q].owner === t && !B.zones[q].contested && enemyNear(B, t, q, 380) < 2 && frac(B, k) > 0.6; });
      if (!spare || co.tasks.length >= SZ[B.size].maxTasks) continue;
      co.tasks.push({ s, k: 'take', h: 0 });
      co.next = B.time; co.fresh = true; co.callNext = B.time + 120;
      const who = kids.find(k => isReserve(k)) || co;
      call(B, who, open ? 1 : 0, s);
      return;
    }
  }
  function initiative(B, par) {
    if (B.time < (par.initNext || 0)) return;
    const t = par.team, kids = kidsLive(B, par).filter(k => !forcedByPlayer(B, k));
    if (kids.length < 2) return;
    const done = (k, wait) => { par.initNext = B.time + (wait || 70); k.callNext = B.time + 100; k.holdUntil = B.time + 110; k.callAtT = B.time; par.holdPlanUntil = B.time + 45; };
    const quiet = (h) => { const q = spotOf(h); return q >= 0 && B.zones[q].owner === t && !B.zones[q].contested && enemyNear(B, t, q, 380) < 2; };
    // 1. regroup: a shattered child pulls back
    for (const k of kids) {
      if (isReserve(k) || B.time < (k.callNext || 0) || spotOf(k) < 0) continue;
      const f = frac(B, k), ti = traitIdx(B, k), lim = 0.22 + (ti === 1 ? 0.06 : ti === 0 ? -0.05 : 0);
      if (f > 0 && f < lim && !k.regrouped) {
        k.regrouped = true;
        const rs = reserveSpot(B, t, [{ x: k.x, y: k.y }]);
        if (!rs) continue;
        const s0 = spotOf(k);
        giveU(B, k, [{ s: rs.id, k: 'reserve', h: 0 }], 'reserve');
        k.callRs = 2; call(B, k, 2, s0); done(k, 60); return;
      }
    }
    // 2. reinforce a neighbor calling for help or badly outnumbered
    for (const k of kids) {
      const s = spotOf(k); if (s < 0) continue;
      const help = (k.lastRep === 4 && B.time - (k.repAt || -99) < 40) || (B.zones[s].contested && enemyNear(B, t, s, 380) > ownNear(B, t, s, 380) * 1.4 + 3);
      if (!help) continue;
      const helper = kids.filter(h => h !== k && B.time >= (h.callNext || 0) && frac(B, h) > 0.55 && (isReserve(h) || (quiet(h) && spotOf(h) !== s)))
        .sort((a, b) => (isReserve(b) - isReserve(a)) || dist(a.x, a.y, k.x, k.y) - dist(b.x, b.y, k.x, k.y))[0];
      if (!helper) continue;
      if (traitIdx(B, helper) === 1 && !isReserve(helper) && enemyNear(B, t, s, 380) > ownNear(B, t, s, 380) * 2.5) continue;
      giveU(B, helper, [{ s, k: B.zones[s].owner === t ? 'hold' : 'take', h: 1 }], 'help');
      helper.callRs = 3; helper.callS = s; call(B, helper, 3, s); done(helper); return;
    }
    // 3. counterattack: enemy at a bridge we hold is weakened
    for (const k of kids) {
      const s = spotOf(k); if (s < 0 || s >= B.map.nb || B.time < (k.callNext || 0)) continue;
      const z = B.zones[s], q = pendingTasks(k)[0];
      k.peak = Math.max((k.peak || 0) * 0.97, enemyNear(B, t, s, 420));
      if (z.owner !== t || z.contested || !q || q.k === 'take') continue;
      const en = enemyNear(B, t, s, 420), own = ownNear(B, t, s, 420);
      const bold = traitIdx(B, k) === 0;
      if (k.peak >= 6 && en < k.peak * 0.45 && own > en * (bold ? 1.2 : 1.8) && frac(B, k) > 0.55) {
        giveU(B, k, [{ s, k: 'take', h: q.h }], 'take');
        k.peak = 0; k.callRs = 0; k.callS = s; call(B, k, 0, s); done(k); return;
      }
    }
    // 4. exploit an open bridge next door
    for (const k of kids) {
      if (B.time < (k.callNext || 0) || frac(B, k) < 0.6) continue;
      const s = spotOf(k);
      if (!(isReserve(k) || (s >= 0 && quiet(k)))) continue;
      const reach = traitIdx(B, k) === 3 ? 1400 : 900;
      let best = -1, bd = reach;
      for (let b = 0; b < B.map.nb; b++) {
        const z = B.zones[b];
        if (z.owner !== -1 || z.contested || enemyNear(B, t, b, 380) >= 3) continue;
        if (kids.some(h => spotOf(h) === b)) continue;
        if (B.squads.some(q => q.team === t && q.alive > 0 && q.spot === b && Math.hypot(q.x - B.map.spots[b].x, q.y - B.map.spots[b].y) < 500)) continue;
        if (B.units.some(q => q.team === t && q.callRs === 1 && q.callS === b && B.time < (q.holdUntil || 0))) continue;
        const top = B.co[t];
        const wanted = par.tasks.concat(par === top ? (top.defs || []) : []).some(q => q.s === b) || top.tasks.some(q => q.s === b);
        if (!wanted) continue;
        const d = dist(k.x, k.y, B.map.spots[b].x, B.map.spots[b].y);
        if (d < bd) { bd = d; best = b; }
      }
      if (best < 0) continue;
      giveU(B, k, [{ s: best, k: 'take', h: 0 }], 'take');
      k.callRs = 1; k.callS = best; call(B, k, 1, best); done(k); return;
    }
    // 5. rotate tired units with a rested reserve
    for (const k of kids) {
      if (B.time < (k.callNext || 0) || isReserve(k) || spotOf(k) < 0) continue;
      const ks = spotOf(k);
      if (B.zones[ks].contested && enemyNear(B, t, ks, 380) > ownNear(B, t, ks, 380)) continue; // never rotate while losing the fight
      if (unitTired(B, k) < 70) continue;
      const rested = (h) => unitTired(B, h) < 45 && frac(B, h) > 0.7 && B.time >= (h.callNext || 0);
      let rest = kids.find(h => h !== k && isReserve(h) && rested(h));
      if (!rest) rest = kids.find(h => h !== k && quiet(h) && rested(h) && unitTired(B, h) + 30 < unitTired(B, k));
      if (!rest) continue;
      const swap = !isReserve(rest);
      const kt = pendingTasks(k).map(copyT), rsv = pendingTasks(rest).map(copyT), s = ks;
      giveU(B, rest, kt, kt[0].k);
      if (swap) giveU(B, k, rsv, rsv[0].k); else giveU(B, k, rsv, 'reserve');
      const clear = (y) => { if (y.lv === 1) { for (const i of y.squads) B.squads[i].fight = 0; } else kidsOf(B, y).forEach(clear); };
      clear(k); clear(rest);
      k.callRs = 4; call(B, k, 4, s); done(k); return;
    }
  }


  // after the commitment window, a call stays in force while its reason still holds
  function callStillGood(B, k) {
    if (k.callRs == null || B.time > (k.holdUntil || 0) + 240) return false;
    const t = k.team, q = pendingTasks(k)[0];
    if (!q) return false;
    if (k.callRs === 2) return q.k === 'reserve' && frac(B, k) < 0.45;
    if (k.callRs === 1) return q.s === k.callS && B.zones[q.s] && B.zones[q.s].owner !== t;
    if (k.callRs === 0) return q.s === k.callS && q.k === 'take' && enemyNear(B, t, q.s, 420) < ownNear(B, t, q.s, 420) * 0.8;
    if (k.callRs === 3) return q.s === k.callS && (B.zones[q.s].contested || enemyNear(B, t, q.s, 380) > 2);
    if (k.callRs === 4) return q.k === 'reserve' && B.time < (k.holdUntil || 0) + 120;
    return false;
  }

  // ---------- bridge formation: squads sharing a bridge spread along the bank ----------
  // round 4: each squad keeps its own lane for as long as it stays at the bridge, so lanes don't
  // renumber (and squads don't shuffle back and forth) whenever a neighbour joins, leaves or charges.
  function formation(B) {
    const groups = {};
    for (const s of B.squads) {
      if (s.alive <= 0 || s.spot == null || s.spot < 0 || s.bx == null) { s.fl = null; continue; }
      if (!['hold', 'assault', 'suppress', 'screen', 'block'].includes(s.role)) { s.fl = null; continue; }
      const sp = B.map.spots[s.spot];
      if (Math.hypot(s.bx - sp.x, s.by - sp.y) > 330 || Math.hypot(s.x - sp.x, s.y - sp.y) > 380) { s.fl = null; continue; }
      (groups[s.team + ':' + s.spot] = groups[s.team + ':' + s.spot] || []).push(s);
    }
    for (const key in groups) {
      const g = groups[key];
      const sp = B.map.spots[g[0].spot];
      // lanes: keep held lanes, newcomers take the free lane nearest the middle
      const taken = new Set();
      for (const s of g) if (s.fl && s.fl.k === key && !taken.has(s.fl.i)) taken.add(s.fl.i); else s.fl = null;
      const order = [0]; for (let j = 1; j < 40; j++) order.push(j, -j);
      for (const s of g.sort((a, b) => a.id - b.id)) if (!s.fl) { const i = order.find(j => !taken.has(j)); taken.add(i); s.fl = { k: key, i }; }
      const lanes = g.map(s => s.fl.i), lo = Math.min(...lanes), hi = Math.max(...lanes);
      const mid = (lo + hi) / 2, span = hi - lo + 1;
      const movers = g.filter(s => s.state !== 'Assault' && s.state !== 'FallBack');
      if (g.length < 2) { for (const s of movers) if (s.fx0 != null) { s.tx = s.bx; s.ty = s.by; s.fx0 = null; } continue; }
      const gap = Math.min(62, 520 / span);
      for (const s of movers) {
        const off = (s.fl.i - mid) * gap;
        const side = B.map.side(s.bx, s.by);
        const back = (Math.abs(s.fl.i) % 2) * 44 * (side === s.team ? 1 : -1);
        const p = B.map.clear(s.bx - dir(s.team) * back, sp.y + off + (s.by - sp.y) * 0.15);
        if (Math.hypot(p.x - s.tx, p.y - s.ty) > 14) { s.tx = p.x; s.ty = p.y; }
        s.fx0 = 1;
      }
    }
  }

  // ---------- key moments and best officer ----------
  function track(B) {
    B.zo = B.zo || B.zones.map(z => z.owner);
    B.zones.forEach((z, i) => { if (i < B.map.nb && z.owner !== B.zo[i]) { if (z.owner >= 0) moment(B, [Math.round(B.time), z.owner === 0 ? 0 : 1, z.owner, i, -1, 0]); B.zo[i] = z.owner; } });
    for (const u of B.units) {
      if (u.lv < 1 || u.parent < 0) continue;
      const s = spotOf(u);
      if (s >= 0 && s < B.map.nb && B.zones[s].owner === u.team) u.credit = (u.credit || 0) + 2 * u.lv;
    }
  }
  function bestOf(B, team) {
    let best = null;
    for (const u of B.units) if (u.team === team && u.lv >= 1 && u.parent >= 0 && (!best || (u.credit || 0) > (best.credit || 0))) best = u;
    return best ? [best.id, genOf(best), Math.round(best.credit || 0)] : 0;
  }
  function frontLine(B, team, all) {
    const out = [];
    for (let i = 0; i < B.map.nb; i++) {
      const sp = B.map.spots[i]; let a = 0, b = 0, fire = 0;
      for (const s of B.squads) {
        if (s.alive <= 0 || Math.hypot(s.x - sp.x, s.y - sp.y) > 420) continue;
        if (s.team !== team && !s.vis && !B.over && !all) continue;
        if (s.team === team) a += s.alive; else b += s.alive;
        if (s.firing) fire++;
      }
      out.push([a, b, fire]);
    }
    return out;
  }

  // ---------- per-player view (fog applied) ----------
  const r = Math.round;
  function snapshot(B, team, all) {
    const co = B.co[team];
    const sq = [];
    for (const s of B.squads) {
      if (s.alive <= 0) continue;
      if (s.team !== team && !s.vis && !B.over && !all) continue;
      const a = [s.id, r(s.x), r(s.y), s.alive, STATES.indexOf(s.state), r(s.face * 10), s.firing ? s.tgt : -1];
      if (s.team === team) a.push(ROLES.indexOf(s.role), r(s.role === 'flank' && s.stage ? s.fx : s.tx), r(s.role === 'flank' && s.stage ? s.fy : s.ty), s.pinned ? 1 : 0);
      sq.push(a);
    }
    const gh = [];
    if (!all)
    for (const id in co.contacts) { const c = co.contacts[id]; if (c.age > 1.5) gh.push([r(c.x), r(c.y), c.n, r(c.age)]); }
    const tk = (t) => [t.s, KINDS.indexOf(t.k), t.h];
    const uk = (t) => [t.s, t.k === 'reserve' ? 3 : KINDS.indexOf(t.k), t.h, t.d ? 1 : 0];
    return {
      t: Math.round(B.time * 10) / 10, sc: B.score.map(Math.floor), pa: B.paused ? 1 : 0,
      z: B.zones.map(z => [z.owner, z.contested ? 1 : 0, z.capTeam, r(z.cap * 10)]),
      sq, gh,
      pl: B.platoons.filter(p => p.team === team).map(p => [p.id, r(p.x), r(p.y), r(p.think), p.parent, p.squads.reduce((a, i) => a + B.squads[i].alive, 0), p.lastRep == null ? -1 : p.lastRep, B.time - (p.repAt || -99) < 12 ? 1 : 0, p.n, p.tasks.map(uk)]),
      tk: co.tasks.map(tk), ov: Object.keys(co.over).map(p => [+p, ...tk(co.over[p])]),
      pe: co.pending.filter(m => m.a === 'add').map(m => [m.p, ...tk(m)]),
      ev: B.events.filter(e => e.team === team && B.time - e.t < 10).slice(-10).map(e => [e.id, e.k, e.x, e.y, e.pl, e.s == null ? -1 : e.s, e.up ? 1 : 0, e.dec ? 1 : 0, e.tk == null ? -1 : e.tk, e.rsv ? 1 : 0, Math.round(B.time - e.t), e.c || 1, e.why || 0, e.rs == null ? -1 : e.rs, e.gen || 0]),
      ft: B.squads.filter(s => s.alive > 0 && s.firing && (s.team === team || s.vis || B.over || all)).map(s => [Math.round(s.x / 10), Math.round(s.y / 10), s.team]),
      end: B.over ? [B.winner, B.why] : 0, sz: B.size, nb: B.map.nb, lim: [SZ[B.size].time, SZ[B.size].goal],
      un: B.units.filter(u => u.team === team && u.lv > 1).map(u => [u.id, u.lv, u.parent, r(u.x), r(u.y), unitAlive(B, u), unitFull(B, u), u.lastRep, B.time - u.repAt < 12 ? 1 : 0,
        (u === co ? co.tasks.concat(co.defs || []) : u.tasks).map(uk), u.kids]),
      df: (co.defs || []).map(tk),
      sg: co.sug ? [co.sug.lead, co.sug.why, co.sug.list.map(tk)] : 0,
      oc: B.units.filter(u => u.team === team || B.over || all).map(u => [u.id, genOf(u), traitIdx(B, u), u.tired ? 1 : 0]),
      mom: (B.mom || []).slice(-40), bs: bestOf(B, team),
      cas: [0, 1].map(t => [B.squads.filter(q => q.team === t).reduce((a, q) => a + q.n0, 0), B.squads.filter(q => q.team === t).reduce((a, q) => a + q.alive, 0)]),
      cs: B.squads.filter(s => s.alive <= 0 && s.diedAt != null && B.time - s.diedAt < 4 && (s.team === team || s.vis0 || B.over || all)).map(s => [r(s.x), r(s.y), s.team, Math.round((B.time - s.diedAt) * 10)]),
      fl: frontLine(B, team, all),
      al: [0, 1].map(t => (t === team || B.over) ? B.squads.filter(s => s.team === t).reduce((a, s) => a + s.alive, 0) : -1),
    };
  }
  function brains(B, team) {
    const f = (top) => top.map(o => [Math.round(o.sc * 100), o.g]);
    const units = {};
    for (const u of B.units) if (u.team === team && u.lv > 1) units[u.id] = { lv: u.lv, tk: u.tasks.map(t => [t.s, t.k, t.h]), purpose: u.purpose || '', top: f(u.top || []) };
    return {
      units,
      co: f(B.co[team].top),
      pl: B.platoons.filter(p => p.team === team).map(p => ({ id: p.id, tk: p.tasks.map(t => [t.s, t.k, t.h]), top: f(p.top), gh: p.ghosts })),
    };
  }
  function save(B) { const { map, rng, grid, ...rest } = B; return JSON.stringify(rest); }
  function load(str) { const B = JSON.parse(str); B.map = DL.MapGen.generate(B.seed, B.size || 0); if (!B.units) { B.units = []; } B.rng = new DL.RNG(B.seed + '|' + B.tick); delete B.grid; buildGrid(B); return B; }
  DL.Sim = { WHY, DIFF, save, load, P, SZ, LVL, KINDS, ROLES, STATES, REPORTS, create, step, order, snapshot, brains };
})();
