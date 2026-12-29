// River Command simulation: company -> platoons (same Commander brain) -> squads (FSM).
(function () {
  const DL = window.DL;
  const { dist, clamp } = DL;
  const P = { time: 720, goal: 1000, sight: 260, range: 250, zone: 150, delay: 3, kill: 0.012, memory: 60, maxTasks: 4 };
  const KINDS = ['take', 'hold', 'screen'];
  const ROLES = ['idle', 'assault', 'suppress', 'hold', 'flank', 'screen', 'reserve', 'block'];
  const STATES = ['Move', 'Hold', 'Suppress', 'Assault', 'FallBack', 'Dead'];
  const REPORTS = ['order', 'done', 'contact', 'pinned', 'help', 'cant', 'loss', 'ask', 'cap'];
  const dir = (t) => (t === 0 ? 1 : -1);

  // sizes: 0 company (3 platoons), 1 battalion (3 companies), 2 brigade (3 battalions)
  const SZ = [
    { time: 720, goal: 1000, maxTasks: 4 },
    { time: 1080, goal: 2600, maxTasks: 6 },
    { time: 1500, goal: 6000, maxTasks: 8 },
  ];
  const LVL = ['squad', 'platoon', 'company', 'battalion', 'brigade'];
  function create(seed, ai, size) {
    size = size | 0;
    const map = DL.MapGen.generate(seed, size);
    const rng = new DL.RNG(seed + '|sim');
    const nb = map.nb;
    const B = {
      seed, size, map, rng, time: 0, over: false, winner: -1, why: '', paused: false,
      score: [0, 0], zones: map.spots.map((sp, i) => ({ owner: -1, cap: 0, capTeam: -1, contested: false, w: i < nb ? 1 : 0.4 })),
      squads: [], platoons: [], units: [], co: [], msgs: [], events: [], eid: 0, visT: 0, tick: 0,
    };
    const nPl = 3 ** (size + 1); // platoons per side
    const sizes = [];
    for (let i = 0; i < nPl * 3; i++) sizes.push(rng.int(6, 8));
    const topLv = size + 2;
    for (let t = 0; t < 2; t++) {
      const top = { id: B.units.length, team: t, lv: topLv, parent: -1, kids: [], n: 0, ai: !!ai[t], tasks: [], pending: [], over: {}, contacts: {}, next: 1, aiNext: 0.5, top: [], think: -99, focus: rng.int(0, nb - 1), style: rng.int(0, 2), inbox: [], x: 0, y: 0, lastRep: -1, repAt: -99 };
      B.units.push(top); B.co.push(top);
      // build the tree: each officer has 3 children
      const mk = (parent, lv, n) => {
        const u = { id: B.units.length, team: t, lv, parent: parent.id, kids: [], n, tasks: [], purpose: '', sig: '', next: 2 + n * 0.6 + t * 0.3, last: -99, think: -99, top: [], inbox: [], x: 0, y: 0, lastRep: -1, repAt: -99 };
        B.units.push(u); parent.kids.push(u.id);
        return u;
      };
      const pls = [];
      (function build(u) {
        if (u.lv === 2) { for (let k = 0; k < 3; k++) pls.push(mk(u, 1, k)); return; }
        for (let k = 0; k < 3; k++) build(mk(u, u.lv - 1, k));
      })(top);
      pls.forEach((pl, j) => {
        const fy = (j + 0.5) / nPl;
        const sx = t === 0 ? map.spawn[0][0].x : map.w - map.spawn[0][0].x;
        const y = 120 + fy * (map.h - 240);
        Object.assign(pl, { x: sx - dir(t) * 70, y, squads: [], ghosts: [], rep: {}, lostMark: 0 });
        B.platoons.push(pl);
        for (let q = 0; q < 3; q++) {
          const k = (t === 0 ? j : nPl - 1 - j) * 3 + q; // mirrored strengths
          const x = sx + (q === 0 ? 40 : -30) * dir(t), yy = y + (q === 0 ? 0 : q === 1 ? -90 : 90);
          const sq = { id: B.squads.length, team: t, pl: pl.id, n: q, x, y: yy, n0: sizes[k], alive: sizes[k], hp: 0, supp: 0, morale: 1, pinned: false,
            state: 'Hold', st: 0, role: 'idle', key: '', tx: x, ty: yy, fx: 0, fy: 0, stage: 0, path: [], goal: null, face: t ? Math.PI : 0,
            tgt: -1, seen: -99, fbUntil: 0, arrived: false, spot: -1, cool: 0, rest: 0 };
          pl.squads.push(sq.id); pl.kids.push(sq.id); B.squads.push(sq);
        }
      });
    }
    for (const lv of [2, 3, 4]) for (const u of B.units) if (u.lv === lv) center(B, u);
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

  function nearestSpot(B, x, y) { let bi = -1, bd = 1e9; B.map.spots.forEach((s, i) => { const d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; bi = i; } }); return bd < 700 ? bi : -1; }
  function decision(B, u, tasks) {
    if (B.size === 0 && u.lv < 2) return; // company game keeps the old feed
    const t0 = tasks[0];
    B.events.push({ id: ++B.eid, t: B.time, team: u.team, pl: u.id, k: 0, x: Math.round(u.x), y: Math.round(u.y), s: t0 ? t0.s : -1, tk: t0 ? KINDS.indexOf(t0.k) : (t0 === undefined ? -1 : -1), rsv: t0 && t0.k === 'reserve' ? 1 : 0, dec: 1, n: tasks.length });
    if (B.events.length > 80) B.events.shift();
  }
  function report(B, team, pl, kind, x, y, gap) {
    const o = pl >= 0 ? B.units[pl] : B.co[team];
    o.rep = o.rep || {};
    if (B.time - (o.rep[kind] == null ? -999 : o.rep[kind]) < (gap == null ? 15 : gap)) return;
    o.rep[kind] = B.time;
    B.events.push({ id: ++B.eid, t: B.time, team, pl, k: REPORTS.indexOf(kind), x: Math.round(x), y: Math.round(y), s: kind === 'cap' ? nearestSpot(B, x, y) : undefined });
    if (B.events.length > 60) B.events.shift();
    // urgent news wakes the commanders above after a short radio delay
    if (pl >= 0 && ['contact', 'help', 'cant', 'pinned', 'done', 'ask'].includes(kind)) {
      o.next = Math.min(o.next, Math.max(B.time + 1, o.last + 5));
      const co = B.co[team];
      if (kind !== 'done') co.next = Math.min(co.next, Math.max(B.time + 3, (co.last || 0) + 8));
    }
    // roll the report up the chain as a summary, slower at each level
    if (pl >= 0 && kind !== 'order') {
      const sp = nearestSpot(B, x, y);
      let u = B.units[pl], delay = 0;
      u.lastRep = REPORTS.indexOf(kind); u.repAt = B.time;
      while (u.parent >= 0) {
        u = B.units[u.parent]; delay += 2 + u.lv;
        B.msgs.push({ u: u.id, from: pl, k: REPORTS.indexOf(kind), at: B.time + delay, x, y, s: sp });
      }
    }
  }
  function deliverReports(B) {
    if (!B.msgs.length) return;
    const due = B.msgs.filter(m => m.at <= B.time);
    if (!due.length) return;
    B.msgs = B.msgs.filter(m => m.at > B.time);
    for (const m of due) {
      const u = B.units[m.u]; u.lastRep = m.k; u.repAt = B.time; if (m.k !== 1 && m.k !== 0) u.next = Math.min(u.next, B.time + 2);
      // each officer above platoon posts one clean rolled-up report (throttled per officer + kind)
      if (u.lv >= 2 && m.k !== 1) {
        u.feedAt = u.feedAt || {};
        if (B.time - (u.feedAt[m.k] == null ? -999 : u.feedAt[m.k]) < 25) continue;
        u.feedAt[m.k] = B.time;
        B.events.push({ id: ++B.eid, t: B.time, team: u.team, pl: u.id, k: m.k, x: Math.round(m.x), y: Math.round(m.y), s: m.s, up: 1 });
        if (B.events.length > 80) B.events.shift();
      }
    }
  }

  // ---------- player orders ----------
  function order(B, team, o) {
    if (B.over || !o) return;
    const co = B.co[team];
    const spot = o.s | 0;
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
      if (m.a === 'add') {
        if (m.p >= 0) co.over[m.p] = task;
        else {
          const i = co.tasks.findIndex(t => t.s === m.s);
          if (i >= 0) co.tasks[i] = task; else { co.tasks.push(task); if (co.tasks.length > SZ[B.size].maxTasks) co.tasks.shift(); }
        }
      } else if (m.p >= 0) delete co.over[m.p];
      else co.tasks = co.tasks.filter(t => t.s !== m.s);
    }
    co.next = B.time; co.fresh = true;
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

  // ---------- AI company commander (practice) ----------
  function aiCommand(B, co) {
    co.aiNext = B.time + 40 + B.rng.range(0, 15);
    const t = co.team, mine = B.squads.filter(s => s.team === t).reduce((a, s) => a + s.alive, 0);
    const full = B.squads.filter(s => s.team === t).reduce((a, s) => a + s.n0, 0);
    const nb = B.map.nb, nUnits = co.kids.length * (B.size ? 3 : 1);
    const val = B.map.spots.map((sp, i) => {
      const z = B.zones[i];
      let v = (i === co.focus ? 0.3 : 0) + B.rng.range(0, 0.35) + (i < nb ? 0.8 : 0);
      if (z.owner === t) v += 0.4; else if (z.owner === 1 - t) v += 0.3;
      // spots on our side are for holding / watching, enemy-side spots are raids
      if (sp.side === 1 - t) v -= 0.5;
      v -= threatAt(B, t, sp.x, sp.y, 400) * 0.06;
      return { i, v };
    }).sort((a, b) => b.v - a.v);
    const count = mine < full * 0.5 ? Math.max(1, Math.round(nb / 2)) : (co.style === 0 ? nb : Math.max(2, nb - 1));
    const want = val.slice(0, count).map((o, j) => ({ s: o.i, k: B.zones[o.i].owner === t ? 'hold' : 'take', h: j < Math.max(1, Math.round(count / 3)) ? 1 : 0 }));
    if (co.style === 2 && val[count]) want.push({ s: val[count].i, k: 'screen', h: 0 });
    co.tasks = want.slice(0, SZ[B.size].maxTasks); co.next = B.time;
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
  function give(B, pl, tasks, purpose) {
    const sig = JSON.stringify(tasks);
    if (sig === pl.sig) return;
    pl.sig = sig; pl.tasks = tasks; pl.purpose = purpose;
    if (tasks.length) decision(B, pl, tasks);
    pl.next = B.time + 0.8; pl.forced = true;
    report(B, pl.team, pl.id, 'order', pl.x, pl.y, 4);
  }
  function companyThink(B, co) {
    const t = co.team, map = B.map;
    co.last = B.time; co.next = B.time + 18;
    const pls = B.platoons.filter(p => p.team === t && live(B, p).length);
    const free = [];
    for (const p of pls) {
      const o = co.over[p.id];
      if (o) give(B, p, [{ s: o.s, k: o.k, h: o.h }], o.k); else free.push(p);
    }
    if (!co.tasks.length || !free.length) {
      for (const p of free) give(B, p, [], '');
      co.top = []; return;
    }
    const tasks = co.tasks.map((k, i) => {
      const s = map.spots[k.s];
      const th = threatAt(B, t, s.x, s.y, 450);
      const enemyHeld = k.s < B.map.nb && B.zones[k.s].owner === 1 - t;
      const base = k.k === 'screen' ? 1.2 : k.k === 'hold' ? 1.8 : 2.2;
      return { key: 's' + k.s, src: k, x: s.x, y: s.y, prio: k.h ? 2 : 1, threat: th + (enemyHeld ? 1 : 0),
        need: Math.max(base * (k.h ? 1.5 : 1), th * (k.k === 'screen' ? 0.6 : 1.3)) * (1 - i * 0.06), q: s.q, cap: k.k === 'screen' ? 1 : 0 };
    });
    const rs = reserveSpot(B, t, tasks);
    const units = free.map(p => ({ id: p.id, str: plStr(B, p), x: p.x, y: p.y, prev: p.tasks[0] ? (p.tasks[0].k === 'reserve' ? 'R' : 's' + p.tasks[0].s) : '' }));
    const top = DL.Brain.plan(units, tasks, { x: rs.x, y: rs.y, q: rs.q, reach: 70 }, map.travel, { bundle: true, support: 45, slack: 0 });
    if (!top.length) return;
    const best = top[0];
    free.forEach((p, i) => {
      const a = best.a[i];
      if (a < 0) return give(B, p, [{ s: rs.id, k: 'reserve', h: 0 }], 'reserve');
      const list = [tasks[a].src];
      if (best.extra[i] != null) list.push(tasks[best.extra[i]].src);
      give(B, p, list.map(k => ({ s: k.s, k: k.k, h: k.h })), list[0].k);
    });
    co.top = top.map(o => ({ sc: o.score, g: group(o.a, tasks, k => [k.src.s, k.src.k]) }));
  }
  // ---------- higher officers (battalion / brigade): same brain, children are officers ----------
  const isUnder = (B, u, anc) => { let x = u; while (x.parent >= 0) { if (x.parent === anc) return true; x = B.units[x.parent]; } return false; };
  function officerThink(B, u) {
    const t = u.team, map = B.map;
    u.last = B.time; u.next = B.time + 16 + u.lv * 6 + B.rng.range(0, 4);
    const kids = kidsOf(B, u).filter(k => unitAlive(B, k) > 0);
    const free = [], direct = {};
    // orders aimed by the top commander at a specific subordinate
    const top = B.co[t];
    for (const k of kids) {
      let forced = null;
      for (const pid of Object.keys(top.over)) {
        const p = +pid;
        if (p === k.id || isUnder(B, B.units[p], k.id)) { forced = top.over[pid]; if (p !== k.id) forced = Object.assign({}, forced, { sub: p }); }
      }
      if (forced) giveU(B, k, [{ s: forced.s, k: forced.k, h: forced.h }], forced.k, forced.sub); else free.push(k);
    }
    if (!u.tasks.length || !free.length) {
      for (const k of free) giveU(B, k, [], '');
      u.top = []; return;
    }
    const tasks = u.tasks.map((k, i) => {
      const s = map.spots[k.s];
      const th = threatAt(B, t, s.x, s.y, 450);
      const enemyHeld = k.s < map.nb && B.zones[k.s].owner === 1 - t;
      const base = k.k === 'screen' ? 1.2 : k.k === 'hold' ? 1.8 : 2.2;
      const scale = 3 ** (u.lv - 2); // strength units: a company ~ 3 platoons
      return { key: 's' + k.s, src: k, x: s.x, y: s.y, prio: k.h ? 2 : 1, threat: th + (enemyHeld ? 1 : 0),
        need: Math.max(base * (k.h ? 1.5 : 1), th * (k.k === 'screen' ? 0.6 : 1.3)) * (1 - i * 0.06) * scale, q: s.q, cap: k.k === 'screen' ? 1 : 0 };
    });
    const rs = reserveSpot(B, t, tasks);
    const units = free.map(k => ({ id: k.id, str: unitStr(B, k), x: k.x, y: k.y, prev: k.tasks[0] ? (k.tasks[0].k === 'reserve' ? 'R' : 's' + k.tasks[0].s) : '' }));
    const res = free.length > 2 ? { x: rs.x, y: rs.y, q: rs.q, reach: 70 * (u.lv - 1) } : null;
    const planTop = DL.Brain.plan(units, tasks, res, map.travel, { bundle: true, support: 45 * (u.lv - 1), slack: 0 });
    if (!planTop.length) return;
    const best = planTop[0];
    free.forEach((k, i) => {
      const a = best.a[i];
      if (a < 0) return giveU(B, k, [{ s: rs.id, k: 'reserve', h: 0 }], 'reserve');
      const list = [tasks[a].src];
      if (best.extra[i] != null) list.push(tasks[best.extra[i]].src);
      giveU(B, k, list.map(q => ({ s: q.s, k: q.k, h: q.h })), list[0].k);
    });
    u.top = planTop.map(o => ({ sc: o.score, g: group(o.a, tasks, k => [k.src.s, k.src.k]) }));
    u.think = B.time;
  }
  // give an officer (company/battalion/platoon) its tasks; orders travel down with a delay per level
  function giveU(B, k, tasks, purpose, sub) {
    if (k.lv === 1 && sub == null) return give(B, k, tasks, purpose);
    const sig = JSON.stringify([tasks, sub]);
    if (sig === k.sig && k.lv > 1) return;
    const delay = 1.5 + (B.co[k.team].lv - k.lv) * 1.5;
    k.inbox = k.inbox.filter(m => false);
    k.inbox.push({ tasks, purpose, sub, at: B.time + delay, sig });
    if (k.lv > 1) k.sig = sig;
  }
  function deliverDown(B, k) {
    if (!k.inbox.length) return;
    const due = k.inbox.filter(m => m.at <= B.time);
    if (!due.length) return;
    k.inbox = [];
    const m = due[due.length - 1];
    if (k.lv === 1) { k.sig = ''; return give(B, k, m.tasks, m.purpose); }
    k.tasks = m.tasks; k.purpose = m.purpose;
    if (m.tasks.length) decision(B, k, m.tasks);
    k.direct = m.sub != null ? { id: m.sub, task: m.tasks[0] } : null;
    k.next = B.time + 0.5;
    report(B, k.team, -1, 'order', k.x, k.y, 6);
  }

  function group(a, tasks, f) {
    const m = {};
    for (const i of a) m[i] = (m[i] || 0) + 1;
    return Object.keys(m).sort((x, y) => (x < 0) - (y < 0)).map(i => [m[i], ...(i < 0 ? [-1, 'reserve'] : f(tasks[i]))]);
  }

  // ---------- platoon: expand tasks into sub-tasks, then the same brain ----------
  function subTasks(B, pl, k, share, multi) {
    const map = B.map, t = pl.team, d = dir(t), s = map.spots[k.s];
    const th = threatAt(B, t, s.x, s.y, 380);
    const mine = B.zones[k.s].owner === t;
    const out = [];
    const pr = k.h ? 2 : 1;
    const add = (role, x, y, o) => {
      const p = o.exact ? map.clear(x, y) : map.coverNear(x, y, o.rad || 60);
      const q = clamp(0.35 + map.coverAt(p.x, p.y) + (map.onHill(p.x, p.y) ? 0.4 : 0), 0, 1);
      out.push({ key: k.s + role + out.length, role, spot: k.s, x: p.x, y: p.y, prio: o.prio || pr, need: o.need || 0.7, threat: o.threat == null ? th * 0.5 : o.threat, q: o.q || q, opt: !!o.opt, cap: o.cap || 1, fx: o.fx, fy: o.fy });
    };
    // anchor on our side of the spot
    const ax = s.kind === 'bridge' ? s.x - d * 95 : s.x;
    const lane = multi ? 0 : (pl.n - 1) * 25;
    // purpose: if hopelessly outmatched, block the approach behind the spot instead
    const my = plStr(B, pl);
    if ((k.k === 'take' || k.k === 'hold') && !mine && th > my * 2.8 && th > 2.5 && my < 1.6 && s.side !== 1 - t) {
      let back = null, bd = 1e9;
      for (const o of map.spots) if (o.side === t && (o.x - s.x) * d < -150) { const dd = dist(o.x, o.y, s.x, s.y); if (dd < bd) { bd = dd; back = o; } }
      if (back) {
        add('block', back.x, back.y, { need: 1.4, cap: 3, threat: th * 0.3 });
        report(B, t, pl.id, 'cant', pl.x, pl.y, 40);
        report(B, t, pl.id, 'help', pl.x, pl.y, 40);
        return out;
      }
    }
    if (th > my * 1.3 && th > 1) report(B, t, pl.id, 'help', pl.x, pl.y, 40);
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
    const rp = B.map.coverNear(cx - dir(pl.team) * (multi ? 260 : 230), cy, 100);
    const res = pl.tasks[0].k === 'reserve' || tasks[0].role === 'block' ? null : { x: rp.x, y: rp.y, q: 0.5 + B.map.coverAt(rp.x, rp.y) * 0.6, reach: 45 };
    const units = sqs.map(s => ({ id: s.id, str: sqStr(s), x: s.x, y: s.y, prev: s.key }));
    const top = DL.Brain.plan(units, tasks, res, B.map.travel, { support: 14, slack: multi ? 0 : 1 });
    if (!top.length) return;
    let changed = false;
    const best = top[0];
    sqs.forEach((s, i) => {
      const a = best.a[i];
      const T = a < 0 ? { key: 'R', role: 'reserve', x: rp.x, y: rp.y, spot: s0.id } : tasks[a];
      const nth = best.a.slice(0, i).filter(v => v === a).length;
      let tx = T.x, ty = T.y;
      if (nth) { const p = B.map.clear(tx - dir(pl.team) * 45, ty + (nth % 2 ? 55 : -55)); tx = p.x; ty = p.y; }
      if (s.key !== T.key || dist(s.tx, s.ty, tx, ty) > 60) {
        changed = true;
        s.key = T.key; s.role = T.role; s.tx = tx; s.ty = ty; s.spot = T.spot;
        s.fx = T.fx || 0; s.fy = T.fy || 0; s.stage = 0; s.arrived = false; s.goal = null;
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
    if (!s.goal || dist(s.goal.x, s.goal.y, x, y) > 50) {
      if (B.paths > 10 + B.size * 16) return false;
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
    const inRange = e && ed < range;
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
      if (go(B, s, fx, fy, dt, 1) && dist(s.x, s.y, fx, fy) > 15) { if (s.role === 'flank' && s.stage) { s.fx = s.x; s.fy = s.y; } else { s.tx = s.x; s.ty = s.y; } }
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
      let k = P.kill * s.alive * (1.2 - ed / range * 0.6) * (1 - ec * 0.7);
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
    B.time += dt; B.tick++; B.paths = 0;
    for (const co of B.co) {
      for (const id in co.contacts) { co.contacts[id].age += dt; if (co.contacts[id].age > P.memory) delete co.contacts[id]; }
    }
    B.visT -= dt;
    if (B.visT <= 0) { vision(B); B.visT = B.size ? 0.8 : 0.5; }
    else if (B.tick % 2 === 0) buildGrid(B);
    deliverReports(B);
    for (const co of B.co) {
      if (co.ai && B.time >= co.aiNext) aiCommand(B, co);
      deliver(B, co);
      if (B.time >= co.next) { if (B.size === 0) companyThink(B, co); else topThink(B, co); }
    }
    if (B.size) for (const u of B.units) {
      if (u.lv < 2 || u.lv >= B.co[u.team].lv) continue;
      deliverDown(B, u);
      if (B.time >= u.next) midThink(B, u);
      center(B, u);
    }
    for (const pl of B.platoons) {
      if (B.size) deliverDown(B, pl);
      const sqs = live(B, pl);
      if (!sqs.length) continue;
      if (B.time >= pl.next) platoonThink(B, pl);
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
    const goal = SZ[B.size].goal;
    for (const t of [0, 1]) {
      if (B.score[t] >= goal) return end(B, t, 'goal');
      if (!B.squads.some(s => s.team === t && s.alive > 0)) return end(B, 1 - t, 'wipe');
    }
    if (B.time >= SZ[B.size].time) { const a = Math.floor(B.score[0]), b = Math.floor(B.score[1]); end(B, a === b ? -1 : a > b ? 0 : 1, 'time'); }
  }

  // top commander above company level: split its direct subordinates (battalions or companies)
  function topThink(B, co) {
    co.last = B.time; co.next = B.time + 20;
    const t = co.team;
    const kids = kidsOf(B, co).filter(k => unitAlive(B, k) > 0);
    const free = [];
    for (const k of kids) {
      let forced = null, sub = null;
      for (const pid of Object.keys(co.over)) {
        const p = +pid;
        if (p === k.id || isUnder(B, B.units[p], k.id)) { forced = co.over[pid]; sub = p; }
      }
      if (forced) giveU(B, k, [{ s: forced.s, k: forced.k, h: forced.h }], forced.k, sub === k.id ? null : sub); else free.push(k);
    }
    if (!co.tasks.length || !free.length) { for (const k of free) giveU(B, k, [], ''); co.top = []; return; }
    const tasks = mkTasks(B, co, co.tasks);
    const rs = reserveSpot(B, t, tasks);
    const units = free.map(k => ({ id: k.id, str: unitStr(B, k), x: k.x, y: k.y, prev: k.tasks[0] ? (k.tasks[0].k === 'reserve' ? 'R' : 's' + k.tasks[0].s) : '' }));
    const planTop = DL.Brain.plan(units, tasks, free.length > 2 ? { x: rs.x, y: rs.y, q: rs.q, reach: 70 * co.lv } : null, B.map.travel, { bundle: true, support: 45 * co.lv, slack: 0 });
    if (!planTop.length) return;
    const best = planTop[0];
    free.forEach((k, i) => {
      const a = best.a[i];
      if (a < 0) return giveU(B, k, [{ s: rs.id, k: 'reserve', h: 0 }], 'reserve');
      const list = [tasks[a].src];
      if (best.extra[i] != null) list.push(tasks[best.extra[i]].src);
      giveU(B, k, list.map(q => ({ s: q.s, k: q.k, h: q.h })), list[0].k);
    });
    co.top = planTop.map(o => ({ sc: o.score, g: group(o.a, tasks, k => [k.src.s, k.src.k]) }));
  }
  function mkTasks(B, u, list) {
    const t = u.team, map = B.map;
    return list.map((k, i) => {
      const s = map.spots[k.s];
      const th = threatAt(B, t, s.x, s.y, 450);
      const enemyHeld = k.s < map.nb && B.zones[k.s].owner === 1 - t;
      const base = k.k === 'screen' ? 1.2 : k.k === 'hold' ? 1.8 : 2.2;
      const scale = 3 ** (u.lv - 2);
      return { key: 's' + k.s, src: k, x: s.x, y: s.y, prio: k.h ? 2 : 1, threat: th + (enemyHeld ? 1 : 0),
        need: Math.max(base * (k.h ? 1.5 : 1), th * (k.k === 'screen' ? 0.6 : 1.3)) * (1 - i * 0.06) * scale, q: s.q, cap: k.k === 'screen' ? 1 : 0 };
    });
  }
  // middle officer: if the top aimed an order at one of its own subordinates, honour it
  function midThink(B, u) {
    if (u.direct && B.co[u.team].over[u.direct.id]) {
      const keep = B.co[u.team].over;
      const saved = u.tasks;
      // temporarily treat the direct order as an override on this officer's child
      const child = B.units[u.direct.id];
      const host = kidsOf(B, u).find(k => k.id === child.id || isUnder(B, child, k.id));
      if (host) {
        officerThinkFiltered(B, u, host, child);
        return;
      }
    }
    if (u.lv === 2) return companyMid(B, u);
    officerThink(B, u);
  }
  function officerThinkFiltered(B, u, host, child) {
    const d = u.direct.task;
    const t = u.team;
    u.last = B.time; u.next = B.time + 16 + u.lv * 6;
    const kids = kidsOf(B, u).filter(k => unitAlive(B, k) > 0 && k !== host);
    giveU(B, host, [{ s: d.s, k: d.k, h: d.h }], d.k, child.id === host.id ? null : child.id);
    if (!u.tasks.length || !kids.length) { for (const k of kids) giveU(B, k, [], ''); return; }
    const tasks = mkTasks(B, u, u.tasks);
    const rs = reserveSpot(B, t, tasks);
    const units = kids.map(k => ({ id: k.id, str: unitStr(B, k), x: k.x, y: k.y, prev: k.tasks[0] ? (k.tasks[0].k === 'reserve' ? 'R' : 's' + k.tasks[0].s) : '' }));
    const planTop = DL.Brain.plan(units, tasks, kids.length > 2 ? { x: rs.x, y: rs.y, q: rs.q, reach: 70 * u.lv } : null, B.map.travel, { bundle: true, support: 45 * u.lv, slack: 1 });
    if (!planTop.length) return;
    const best = planTop[0];
    kids.forEach((k, i) => {
      const a = best.a[i];
      if (a < 0) return giveU(B, k, [{ s: rs.id, k: 'reserve', h: 0 }], 'reserve');
      const list = [tasks[a].src];
      if (best.extra[i] != null) list.push(tasks[best.extra[i]].src);
      giveU(B, k, list.map(q => ({ s: q.s, k: q.k, h: q.h })), list[0].k);
    });
    u.top = planTop.map(o => ({ sc: o.score, g: group(o.a, tasks, k => [k.src.s, k.src.k]) }));
  }
  // a company under a battalion/brigade: same split as the old company commander, but tasks come from above
  function companyMid(B, co) {
    const t = co.team, map = B.map;
    co.last = B.time; co.next = B.time + 18 + B.rng.range(0, 3);
    const pls = kidsOf(B, co).filter(p => live(B, p).length);
    const free = [];
    const over = B.co[t].over;
    for (const p of pls) {
      if (over[p.id]) give(B, p, [{ s: over[p.id].s, k: over[p.id].k, h: over[p.id].h }], over[p.id].k); else free.push(p);
    }
    if (!co.tasks.length || !free.length) { for (const p of free) give(B, p, [], ''); co.top = []; return; }
    const tasks = mkTasks(B, co, co.tasks);
    const rs = reserveSpot(B, t, tasks);
    const units = free.map(p => ({ id: p.id, str: plStr(B, p), x: p.x, y: p.y, prev: p.tasks[0] ? (p.tasks[0].k === 'reserve' ? 'R' : 's' + p.tasks[0].s) : '' }));
    const top = DL.Brain.plan(units, tasks, { x: rs.x, y: rs.y, q: rs.q, reach: 70 }, map.travel, { bundle: true, support: 45, slack: 0 });
    if (!top.length) return;
    const best = top[0];
    free.forEach((p, i) => {
      const a = best.a[i];
      if (a < 0) return give(B, p, [{ s: rs.id, k: 'reserve', h: 0 }], 'reserve');
      const list = [tasks[a].src];
      if (best.extra[i] != null) list.push(tasks[best.extra[i]].src);
      give(B, p, list.map(k => ({ s: k.s, k: k.k, h: k.h })), list[0].k);
    });
    co.top = top.map(o => ({ sc: o.score, g: group(o.a, tasks, k => [k.src.s, k.src.k]) }));
    co.think = B.time;
  }

  // ---------- per-player view (fog applied) ----------
  const r = Math.round;
  function snapshot(B, team) {
    const co = B.co[team];
    const sq = [];
    for (const s of B.squads) {
      if (s.alive <= 0) continue;
      if (s.team !== team && !s.vis && !B.over) continue;
      const a = [s.id, r(s.x), r(s.y), s.alive, STATES.indexOf(s.state), r(s.face * 10), s.firing ? s.tgt : -1];
      if (s.team === team) a.push(ROLES.indexOf(s.role), r(s.role === 'flank' && s.stage ? s.fx : s.tx), r(s.role === 'flank' && s.stage ? s.fy : s.ty), s.pinned ? 1 : 0);
      sq.push(a);
    }
    const gh = [];
    for (const id in co.contacts) { const c = co.contacts[id]; if (c.age > 1.5) gh.push([r(c.x), r(c.y), c.n, r(c.age)]); }
    const tk = (t) => [t.s, KINDS.indexOf(t.k), t.h];
    return {
      t: Math.round(B.time * 10) / 10, sc: B.score.map(Math.floor), pa: B.paused ? 1 : 0,
      z: B.zones.map(z => [z.owner, z.contested ? 1 : 0, z.capTeam, r(z.cap * 10)]),
      sq, gh,
      pl: B.platoons.filter(p => p.team === team).map(p => [p.id, r(p.x), r(p.y), r(p.think), p.parent, p.squads.reduce((a, i) => a + B.squads[i].alive, 0), p.lastRep == null ? -1 : p.lastRep, B.time - (p.repAt || -99) < 12 ? 1 : 0, p.n]),
      tk: co.tasks.map(tk), ov: Object.keys(co.over).map(p => [+p, ...tk(co.over[p])]),
      pe: co.pending.filter(m => m.a === 'add').map(m => [m.p, ...tk(m)]),
      ev: B.events.filter(e => e.team === team && B.time - e.t < 10).slice(-8).map(e => [e.id, e.k, e.x, e.y, e.pl, e.s == null ? -1 : e.s, e.up ? 1 : 0, e.dec ? 1 : 0, e.tk == null ? -1 : e.tk, e.rsv ? 1 : 0, Math.round(B.time - e.t)]),
      ft: B.squads.filter(s => s.alive > 0 && s.firing && (s.team === team || s.vis || B.over)).map(s => [Math.round(s.x / 10), Math.round(s.y / 10), s.team]),
      end: B.over ? [B.winner, B.why] : 0, sz: B.size, nb: B.map.nb, lim: [SZ[B.size].time, SZ[B.size].goal],
      un: B.units.filter(u => u.team === team && u.lv > 1).map(u => [u.id, u.lv, u.parent, r(u.x), r(u.y), unitAlive(B, u), unitFull(B, u), u.lastRep, B.time - u.repAt < 12 ? 1 : 0,
        u.tasks.map(k => [k.s, k.k === 'reserve' ? 3 : KINDS.indexOf(k.k), k.h]), u.kids]),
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
  function save(B) { const { map, rng, ...rest } = B; return JSON.stringify(rest); }
  function load(str) { const B = JSON.parse(str); B.map = DL.MapGen.generate(B.seed, B.size || 0); if (!B.units) { B.units = []; } B.rng = new DL.RNG(B.seed + '|' + B.tick); return B; }
  DL.Sim = { save, load, P, SZ, LVL, KINDS, ROLES, STATES, REPORTS, create, step, order, snapshot, brains };
})();
