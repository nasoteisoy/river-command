// Firebase Realtime Database over REST + event stream.
(function () {
  const BASE = 'https://chummy-games-default-rtdb.firebaseio.com/riverCommand/rooms/';
  const url = (code, p) => BASE + code + (p ? '/' + p : '') + '.json';
  async function req(code, p, method, body, keep) {
    const o = { method: method || 'GET', keepalive: !!keep };
    if (!keep && AbortSignal.timeout) o.signal = AbortSignal.timeout(8000);
    if (body !== undefined) o.body = JSON.stringify(body);
    const r = await fetch(url(code, p), o);
    if (!r.ok) throw new Error('net ' + r.status);
    return r.json();
  }
  function setIn(root, path, val) {
    const ks = path.split('/').filter(Boolean);
    if (!ks.length) return val;
    root = root && typeof root === 'object' ? root : {};
    let o = root;
    for (let i = 0; i < ks.length - 1; i++) { if (!o[ks[i]] || typeof o[ks[i]] !== 'object') o[ks[i]] = {}; o = o[ks[i]]; }
    if (val === null) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = val;
    return root;
  }
  function listen(code, p, cb) {
    let data = null;
    const es = new EventSource(url(code, p));
    es.addEventListener('put', (e) => { const m = JSON.parse(e.data); data = setIn(data, m.path, m.data); cb(data, m.path); });
    es.addEventListener('patch', (e) => { const m = JSON.parse(e.data); for (const k in m.data) data = setIn(data, m.path + '/' + k, m.data[k]); cb(data, m.path); });
    return () => es.close();
  }
  function newCode() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; let s = ''; for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)]; return s; }
  let cid;
  try { cid = localStorage.getItem('rc-cid'); if (!cid) { cid = Math.random().toString(36).slice(2, 12); localStorage.setItem('rc-cid', cid); } } catch (e) { cid = Math.random().toString(36).slice(2, 12); }
  window.DL.Net = { req, listen, newCode, cid };
})();
