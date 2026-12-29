// One universal Commander brain: generate splits of units across tasks, score them, pick the best.
(function () {
  const DL = window.DL;
  const W = { cov: 0.25, prio: 0.2, conc: 0.15, res: 0.15, terr: 0.1, risk: 0.15 };
  const RES = -1;

  // units: [{id, str, x, y, prev}]  prev = key of current assignment
  // tasks: [{key, x, y, prio (1|2), need, threat, q, opt, cap}]
  // reserve: {x, y, q, reach} or null
  // opt.bundle: uncovered tasks ride along with the nearest committed unit
  function plan(units, tasks, reserve, travel, opt) {
    opt = opt || {};
    const n = units.length;
    if (!n || !tasks.length) return [];
    const slots = tasks.map((_, i) => i);
    if (reserve && n > 1) slots.push(RES);
    const tt = units.map(u => tasks.map(t => travel(u.x, u.y, t.x, t.y)));
    const tr = units.map(u => reserve ? travel(u.x, u.y, reserve.x, reserve.y) : 0);
    const reach = reserve ? tasks.map(t => travel(reserve.x, reserve.y, t.x, t.y)) : [];
    const near = tasks.map(a => tasks.map(b => travel(a.x, a.y, b.x, b.y)));
    const total = units.reduce((s, u) => s + u.str, 0) || 1;
    const wsum = tasks.reduce((s, t) => s + t.prio, 0);
    const hasHigh = tasks.some(t => t.prio > 1);
    const req = tasks.filter(t => !t.opt).length;
    const maxRes = n >= 3 ? 1 : (opt.allowHalfReserve ? 1 : 0);
    const out = [];
    const cur = new Array(n);

    function evaluate() {
      const str = tasks.map(() => 0), cnt = tasks.map(() => 0);
      let rs = 0, rc = 0;
      for (let i = 0; i < n; i++) { const a = cur[i]; if (a === RES) { rs += units[i].str; rc++; } else { str[a] += units[i].str; cnt[a]++; } }
      if (rc > maxRes || rc === n) return;
      let covered = 0;
      for (let k = 0; k < tasks.length; k++) {
        if (tasks[k].cap && cnt[k] > tasks[k].cap) return;
        if (cnt[k] && !tasks[k].opt) covered++;
      }
      if (req && !covered) return;
      if (covered < Math.min(req, n) - (opt.slack == null ? 1 : opt.slack)) return;
      // pruning: never leave a high-priority task empty while a normal one is covered (unless bundled)
      const extra = {};
      if (opt.bundle && tasks.length > n) {
        if (rc) return;
        for (let k = 0; k < tasks.length; k++) if (!cnt[k]) {
          let bi = -1, bd = 1e9;
          for (let i = 0; i < n; i++) if (cur[i] !== RES && !extra[i]) { const d = near[cur[i]][k]; if (d < bd) { bd = d; bi = i; } }
          if (bi >= 0) { extra[bi] = k; str[k] = units[bi].str * 0.4; str[cur[bi]] -= units[bi].str * 0.4; }
        }
      } else if (hasHigh) {
        const emptyHigh = tasks.some((t, k) => t.prio > 1 && !t.opt && !cnt[k]);
        if (emptyHigh && tasks.some((t, k) => t.prio === 1 && cnt[k])) return;
      }
      let cov = 0, prio = 0, conc = 0, terr = 0, risk = 0, move = 0, keep = 0, pw = 0;
      for (let k = 0; k < tasks.length; k++) {
        const t = tasks[k];
        const f = Math.min(1, str[k] / Math.max(0.05, t.need));
        cov += f * t.prio;
        const w = t.prio > 1 ? 3 : (t.opt ? 0.4 : 1);
        // priority: share of force matches share of weight
        const want = t.prio / wsum, got = str[k] / total;
        prio += w * (0.6 * f + 0.4 * Math.max(0, 1 - Math.abs(want - got) * 1.5)); pw += w;
        if (str[k] > 0) {
          const ratio = t.threat > 0.01 ? str[k] / t.threat : 2;
          risk += Math.min(1, ratio / 1.4) * t.prio;
        } else risk += (t.opt ? 0.7 : 0.25) * t.prio;
      }
      for (let i = 0; i < n; i++) {
        const a = cur[i];
        const key = a === RES ? 'R' : tasks[a].key;
        if (units[i].prev === key) keep++;
        if (a === RES) { conc += 0.8; terr += reserve.q; move += tr[i]; continue; }
        terr += tasks[a].q; move += tt[i][a];
        let s = cnt[a] >= 2 ? 1 : 0.45;
        if (s < 1) for (let k = 0; k < tasks.length; k++) if (k !== a && cnt[k] && near[a][k] < (opt.support || 20)) s = 0.85;
        conc += s;
      }
      let res = 0.35;
      if (rc) {
        let r = 0;
        for (let k = 0; k < tasks.length; k++) r += tasks[k].prio * Math.max(0, 1 - reach[k] / (reserve.reach || 60));
        res = 0.5 + 0.5 * (r / wsum);
        // a reserve is worth less when the front is already short
        const short = tasks.reduce((s, t, k) => s + Math.max(0, t.threat * 1.2 - str[k]), 0) / total;
        res -= Math.min(0.6, short * 1.5);
      } else if (tasks.some(t => t.threat > 0.3)) res = 0.6;
      const f = { cov: cov / wsum, prio: prio / pw, conc: conc / n, res, terr: terr / n, risk: risk / wsum };
      let score = 0;
      for (const k in W) score += W[k] * f[k];
      score -= Math.min(0.12, (move / n) * 0.002);
      score += 0.16 * keep / n; // commitment: stick with the current split unless clearly better
      out.push({ a: cur.slice(), extra, score, f, sig: cnt.join(',') + '|' + rc });
    }
    (function rec(i) {
      if (i === n) return evaluate();
      for (const s of slots) { cur[i] = s; rec(i + 1); }
    })(0);
    out.sort((x, y) => y.score - x.score);
    const top = [], seen = new Set();
    for (const o of out) { if (seen.has(o.sig)) continue; seen.add(o.sig); top.push(o); if (top.length === 3) break; }
    return top;
  }
  DL.Brain = { plan, W, RES };
})();
