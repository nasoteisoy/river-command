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
    const maxCov = opt.maxCov || 99;
    const out = [];
    const order = tasks.map((_, i) => i).sort((a, b) => tasks[b].prio - tasks[a].prio || (tasks[a].y - tasks[b].y) * (opt.flip ? -1 : 1));
    const cur = new Array(n);

    function evaluate() {
      const str = tasks.map(() => 0), cnt = tasks.map(() => 0);
      let rs = 0, rc = 0;
      for (let i = 0; i < n; i++) { const a = cur[i]; if (a === RES) { rs += units[i].str; rc++; } else { str[a] += units[i].str; cnt[a]++; } }
      if (rc > maxRes || rc === n) return;
      let covered = 0;
      for (let k = 0; k < tasks.length; k++) {
        if (tasks[k].cap && cnt[k] > tasks[k].cap && !opt.loose) return;
        if (cnt[k] && !tasks[k].opt) covered++;
      }
      if (req && !covered) return;
      if (covered < Math.min(req, n, maxCov) - (opt.slack == null ? 1 : opt.slack)) return;
      if (covered > maxCov) return;
      // pruning: never leave a high-priority task empty while a normal one is covered (unless bundled)
      const extra = {}, more = {}; let spreadPen = 0;
      if (opt.bundle && tasks.length > n) {
        if (rc) return;
        const load = cur.map(() => 1);
        let spread = 0;
        for (const k of order) if (!cnt[k]) {
          let bi = -1, bd = 1e9;
          for (let i = 0; i < n; i++) if (cur[i] !== RES && load[i] < (opt.bundleMax || 2)) { const d = near[cur[i]][k] + (load[i] - 1) * (opt.bundlePen || 25); if (d < bd) { bd = d; bi = i; } }
          if (bi >= 0) spread += near[cur[bi]][k];
          if (bi >= 0) {
            if (extra[bi] == null) extra[bi] = k; else (more[bi] = more[bi] || []).push(k);
            load[bi]++; str[k] = units[bi].str * 0.4; str[cur[bi]] = Math.max(units[bi].str * 0.3, str[cur[bi]] - units[bi].str * 0.3);
          }
        }
        spreadPen = Math.min(0.15, spread / n * 0.003);
      } else if (hasHigh && !opt.loose) {
        const emptyHigh = tasks.some((t, k) => t.prio > 1 && !t.opt && !cnt[k]);
        if (emptyHigh && tasks.some((t, k) => t.prio === 1 && cnt[k])) return;
      }
      let back = 0, cov = 0, prio = 0, conc = 0, terr = 0, risk = 0, move = 0, keep = 0, pw = 0;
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
        else if (units[i].old === key) back++;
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
      score -= spreadPen;
      score -= (opt.backPen || 0) * back / n; // going straight back to the last assignment is costly
      if (opt.wantRes && rc) score += opt.wantRes;
      if (opt.mass) score += opt.mass * (n - cnt.filter(Boolean).length) / n;
      if (opt.tb) for (let i = 0; i < n; i++) { const a = cur[i]; if (a !== RES && opt.tb[a]) score += opt.tb[a] / n; } // officer personality
      out.push({ a: cur.slice(), extra, more, score, f, same: keep === n, sig: cnt.join(',') + '|' + rc });
    }
    (function rec(i) {
      if (i === n) return evaluate();
      for (const s of slots) { cur[i] = s; rec(i + 1); }
    })(0);
    out.sort((x, y) => y.score - x.score);
    if (!out.length && !opt.loose && opt.retry) return plan(units, tasks, reserve, travel, Object.assign({}, opt, { loose: true, slack: 3, maxCov: 0 }));
    // hysteresis: a new split must beat the current one by a margin
    if (opt.margin != null) {
      const i = out.findIndex(o => o.same);
      if (i > 0 && (opt.lock || out[0].score - out[i].score < opt.margin)) out.unshift(out.splice(i, 1)[0]);
    }
    const top = [], seen = new Set();
    for (const o of out) { if (seen.has(o.sig)) continue; seen.add(o.sig); top.push(o); if (top.length === 3) break; }
    return top;
  }
  DL.Brain = { plan, W, RES };
})();
