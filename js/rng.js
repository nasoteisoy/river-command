// Seeded random helpers (shared by all files)
(function () {
  const DL = (window.DL = window.DL || {});
  function hashStr(s) {
    let h = 2166136261 >>> 0;
    s = String(s);
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function mulberry32(a) {
    a = a >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  class RNG {
    constructor(seed) { this.f = mulberry32(typeof seed === 'number' ? seed : hashStr(seed)); }
    next() { return this.f(); }
    range(a, b) { return a + (b - a) * this.f(); }
    int(a, b) { return Math.floor(this.range(a, b + 1)); }
    pick(arr) { return arr[Math.floor(this.f() * arr.length)]; }
    chance(p) { return this.f() < p; }
    gauss() { // approx normal, mean 0 sd 1
      let s = 0; for (let i = 0; i < 6; i++) s += this.f();
      return (s - 3) / Math.sqrt(0.5);
    }
  }
  function randomSeed() {
    const words = ['FALCON','RIVER','OAK','IRON','WOLF','CEDAR','HAWK','STONE','RAVEN','MAPLE','VIPER','BISON','LYNX','ASPEN','COBRA','EAGLE'];
    return words[Math.floor(Math.random() * words.length)] + '-' + Math.floor(1000 + Math.random() * 9000);
  }
  DL.RNG = RNG; DL.hashStr = hashStr; DL.randomSeed = randomSeed;
  DL.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  DL.dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  DL.lerp = (a, b, t) => a + (b - a) * t;
})();
