// Firebase Realtime Database over REST + event stream. No room codes: games have hidden random ids.
(function () {
  const ROOT = 'https://chummy-games-default-rtdb.firebaseio.com/riverCommand/';
  const url = (path) => ROOT + path.split('/').filter(Boolean).join('/') + '.json';
  async function req(path, method, body, keep) {
    const o = { method: method || 'GET', keepalive: !!keep };
    if (!keep && AbortSignal.timeout) o.signal = AbortSignal.timeout(8000);
    if (body !== undefined) o.body = JSON.stringify(body);
    const r = await fetch(url(path), o);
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
  function listen(path, cb) {
    let data = null;
    const es = new EventSource(url(path));
    es.addEventListener('put', (e) => { const m = JSON.parse(e.data); data = setIn(data, m.path, m.data); cb(data, m.path); });
    es.addEventListener('patch', (e) => { const m = JSON.parse(e.data); for (const k in m.data) data = setIn(data, m.path + '/' + k, m.data[k]); cb(data, m.path); });
    return () => es.close();
  }
  const newId = () => 'g' + Array.from(crypto.getRandomValues(new Uint8Array(9)), (b) => (b % 36).toString(36)).join('');
  async function sha(text) {
    const data = new TextEncoder().encode(text);
    if (crypto.subtle) { const d = await crypto.subtle.digest('SHA-256', data); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join(''); }
    let h = 5381; for (const b of data) h = ((h * 33) ^ b) >>> 0; return 'x' + h.toString(16);
  }
  const ls = {
    get(k) { try { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };
  let cid;
  try { cid = localStorage.getItem('rc-cid'); if (!cid) { cid = Math.random().toString(36).slice(2, 12); localStorage.setItem('rc-cid', cid); } } catch (e) { cid = Math.random().toString(36).slice(2, 12); }
  window.DL.Net = { req, listen, newId, sha, ls, cid };
})();
