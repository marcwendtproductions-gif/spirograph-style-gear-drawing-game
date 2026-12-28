// Gear geometry. One world unit = one tooth. A hub always has one tooth more than a
// multiple of its cog's teeth, so each trip round the hub leaves the cog turned exactly
// one tooth further, and the line closes after as many laps as the cog has teeth.
const Gears = (() => {
  const SUB = 16;            // samples per tooth
  const HUB_TEETH = 97;      // the medium hub, which suits every cog
  // Hub teeth for each size, by cog teeth. Each is a multiple of the cog's teeth, plus one.
  const SIZES = ['Small', 'Medium', 'Large', 'Huge'];
  const FIT = { 48: [49, 97, 145, 193], 32: [65, 97, 129, 193], 24: [73, 97, 145, 193], 16: [65, 97, 145, 193] };
  const TAU = Math.PI * 2;
  // Hollows must stay wider than the flattest cog side. Hubs that never meet the
  // 32-tooth cogs (the flattest ones) can keep slightly deeper hollows.
  const maxConcave = teeth => teeth % 32 === 1 ? 1 / 10.2 : 1 / 8.4;
  const MAX_CONVEX = 1 / 1.7;

  // Evenly spaced points round a closed curve, scaled so its length is `len`.
  function resample(p, n, len) {
    const m = p.length, acc = [0];
    for (let i = 0; i < m; i++) {
      const a = p[i], b = p[(i + 1) % m];
      acc.push(acc[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const L = acc[m], k = len / L, out = [];
    let j = 0;
    for (let i = 0; i < n; i++) {
      const d = L * i / n;
      while (acc[j + 1] < d) j++;
      const a = p[j], b = p[(j + 1) % m], f = (d - acc[j]) / (acc[j + 1] - acc[j] || 1);
      out.push([(a[0] + (b[0] - a[0]) * f) * k, (a[1] + (b[1] - a[1]) * f) * k]);
    }
    return out;
  }
  function spline(p, per) {
    const n = p.length, out = [];
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]];
      for (let j = 0; j < per; j++) {
        const t = j / per, q = x => .5 * (2 * b[x] + (c[x] - a[x]) * t + (2 * a[x] - 5 * b[x] + 4 * c[x] - d[x]) * t * t + (3 * b[x] - a[x] - 3 * c[x] + d[x]) * t * t * t);
        out.push([q(0), q(1)]);
      }
    }
    return out;
  }
  function area(p) {
    let A = 0, x = 0, y = 0;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length], c = a[0] * b[1] - b[0] * a[1];
      A += c; x += (a[0] + b[0]) * c; y += (a[1] + b[1]) * c;
    }
    return { A: A / 2, c: [x / (3 * A), y / (3 * A)] };
  }
  function curvature(p, i) {
    const n = p.length, a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    return Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy) / ((Math.hypot(ux, uy) + Math.hypot(vx, vy)) / 2);
  }
  // Relax a drawn outline just enough that every cog can roll all the way round it.
  function relax(raw, teeth) {
    const n = teeth * 4, hollow = maxConcave(teeth);
    let p = resample(raw, n, teeth);
    if (area(p).A < 0) p.reverse();
    for (let round = 0; round < 400; round++) {
      let ok = true;
      for (let i = 0; i < n; i++) {
        const k = curvature(p, i);
        if (k > MAX_CONVEX || k < -hollow) { ok = false; break; }
      }
      if (ok && round > 1) break;
      for (let it = 0; it < 12; it++) p = p.map((b, i) => {
        const a = p[(i + n - 1) % n], c = p[(i + 1) % n];
        return [b[0] * .5 + (a[0] + c[0]) * .25, b[1] * .5 + (a[1] + c[1]) * .25];
      });
      p = resample(p, n, teeth);
    }
    return spline(p, 12);
  }
  function finish(pts, teeth, toothPhase) {
    const n = teeth * SUB;
    let p = resample(pts, n, teeth);
    const { c } = area(p);
    const x = new Float64Array(n), y = new Float64Array(n), tx = new Float64Array(n), ty = new Float64Array(n);
    let rmax = 0;
    p.forEach((q, i) => { x[i] = q[0] - c[0]; y[i] = q[1] - c[1]; rmax = Math.max(rmax, Math.hypot(x[i], y[i])); });
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n, dx = x[b] - x[a], dy = y[b] - y[a], h = Math.hypot(dx, dy);
      tx[i] = dx / h; ty[i] = dy / h;
    }
    // Tooth outline: tips stand proud of the rolling line, roots sit just below it.
    const outline = [];
    for (let t = 0; t < teeth; t++) for (const [d, h] of [[-5, -.36], [-2, .3], [2, .3], [5, -.36]]) {
      const i = (t * SUB + d + toothPhase + n) % n;
      outline.push([x[i] + ty[i] * h, y[i] - tx[i] * h]);
    }
    return { teeth, n, x, y, tx, ty, rmax, outline };
  }

  const polar = f => Array.from({ length: 720 }, (_, i) => { const a = i / 720 * TAU, r = f(a); return [r * Math.cos(a), r * Math.sin(a)]; });
  const HUBS = [
    ['Circle', () => polar(() => 1)],
    ['Oval', () => polar(a => 1 / Math.hypot(Math.cos(a) / 1.35, Math.sin(a)))],
    ['Racetrack', () => polar(a => (Math.abs(Math.cos(a) / 2) ** 2.7 + Math.abs(Math.sin(a)) ** 2.7) ** (-1 / 2.7))],
    ['Egg', () => polar(a => 1).map(([x, y]) => [x * (1 + .2 * y), y * 1.32])],
    ['Pebble', () => polar(a => 1 + .1 * Math.cos(3 * a + Math.PI / 2))],
    ['Pillow', () => polar(a => (Math.abs(Math.cos(a)) ** 3.6 + Math.abs(Math.sin(a)) ** 3.6) ** (-1 / 3.6))],
    ['Leaf', () => polar(() => 1).map(([x, y]) => [x * 1.7, y * (1 - .55 * x * x)])],
    ['Teardrop', () => polar(() => 1).map(([x, y]) => [x * (y < 0 ? (1 + y * .82) : 1), y < 0 ? y * 1.75 : y])],
    ['Bean', () => spline([[-1.5, .1], [-1.25, -.65], [-.6, -.8], [0, -.62], [.6, -.8], [1.25, -.65], [1.5, .1], [1.1, .8], [.4, 1.12], [-.4, 1.12], [-1.1, .8]], 40)],
    ['Peanut', () => polar(a => 1 + .34 * Math.cos(2 * a))],
    ['Paisley', () => spline([[0, 1.4], [-.75, 1.1], [-1.05, .4], [-.95, -.4], [-.5, -1.15], [.3, -1.75], [1.35, -1.95], [1.5, -1.75], [.92, -1.2], [.7, -.7], [.78, -.15], [.98, .4], [.75, 1.1]], 40)],
    ['French curve', () => spline([[-2.2, .1], [-2, -.65], [-1.25, -.85], [-.4, -.45], [.4, -.4], [1.1, -.85], [1.9, -1.25], [2.5, -.95], [2.4, -.2], [1.8, .45], [1, .75], [.2, .8], [-.5, 1.05], [-1.3, 1.15], [-1.95, .8]], 40)],
  ];

  // Cogs are built from their radius of curvature, so they are always convex.
  function convex(rho) {
    const p = []; let x = 0, y = 0; const n = 7200;
    for (let i = 0; i < n; i++) { const a = i / n * TAU, r = rho(a) * TAU / n; p.push([x, y]); x -= Math.sin(a) * r; y += Math.cos(a) * r; }
    return p;
  }
  const COGS = [
    ['Big circle', 48, 12, () => 1],
    ['Circle', 32, 9, () => 1],
    ['Small circle', 24, 7, () => 1],
    ['Tiny circle', 16, 5, () => 1],
    ['Diamond', 32, 9, a => 1 - .62 * Math.cos(4 * a) - .2 * Math.cos(2 * a)],
    ['Square', 32, 9, a => 1 + .72 * Math.cos(4 * a)],
    ['Triangle', 24, 7, a => 1 + .74 * Math.sin(3 * a)],
    ['Oval', 32, 9, a => 1 - .62 * Math.cos(2 * a)],
  ];
  const memo = {};
  const keep = (k, f) => memo[k] || (memo[k] = f());

  const hub = (i, teeth = HUB_TEETH) => keep('h' + i + '/' + teeth, () => ({ name: HUBS[i][0], ...finish(relax(HUBS[i][1](), teeth), teeth, 0) }));
  const hubTeeth = (size, c) => FIT[c === null ? 16 : COGS[c][1]][size];
  const cog = i => keep('c' + i, () => {
    const [name, teeth, count, rho] = COGS[i], g = finish(convex(rho), teeth, SUB / 2);
    const reach = ang => { // distance from centre to edge in a direction
      let best = 9, r = 0;
      for (let k = 0; k < g.n; k++) { const d = Math.abs(Math.atan2(Math.sin(Math.atan2(g.y[k], g.x[k]) - ang), Math.cos(Math.atan2(g.y[k], g.x[k]) - ang))); if (d < best) { best = d; r = Math.hypot(g.x[k], g.y[k]); } }
      return r;
    };
    const holes = [];
    for (let k = 0; k < count; k++) { // spiral in towards the centre
      const a = -.35 + k * .75, f = 1 - k / (count - 1), r = .62 + (reach(a) - 1.05 - .62) * f;
      holes.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return { name, ...g, holes };
  });

  // Cog position after rolling T samples from the hub's first tooth: [cos, sin, x, y].
  function pose(h, c, T) {
    const at = (g, i) => ((i % g.n) + g.n) % g.n;
    const lo = Math.floor(T), f = T - lo;
    const whole = t => {
      const i = at(h, t), j = at(c, -t);
      const co = -(h.tx[i] * c.tx[j] + h.ty[i] * c.ty[j]), si = -(h.ty[i] * c.tx[j] - h.tx[i] * c.ty[j]);
      return [co, si, h.x[i] - (co * c.x[j] - si * c.y[j]), h.y[i] - (si * c.x[j] + co * c.y[j])];
    };
    const a = whole(lo); if (!f) return a;
    const b = whole(lo + 1), m = a.map((v, k) => v + (b[k] - v) * f), q = Math.hypot(m[0], m[1]);
    m[0] /= q; m[1] /= q; return m;
  }
  const place = (p, q) => [p[2] + p[0] * q[0] - p[1] * q[1], p[3] + p[1] * q[0] + p[0] * q[1]];
  // The pen line, starting at sample T0. Full length unless `laps` is given.
  function path(h, c, hole, T0 = 0, laps = c.teeth) {
    const n = h.n * laps, out = new Float32Array((n + 1) * 2);
    for (let t = 0; t <= n; t++) { const q = place(pose(h, c, T0 + t), c.holes[hole]); out[t * 2] = q[0]; out[t * 2 + 1] = q[1]; }
    return out;
  }
  function bounds(h, c) {
    const b = [1e9, 1e9, -1e9, -1e9], add = (x, y) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); };
    for (let i = 0; i < h.n; i += 8) {
      add(h.x[i], h.y[i]);
      if (c) { const p = pose(h, c, i); add(p[2] - c.rmax, p[3] - c.rmax); add(p[2] + c.rmax, p[3] + c.rmax); }
    }
    return b;
  }
  return { SUB, HUB_TEETH, SIZES, HUBS, hubTeeth, COGS, hub, cog, pose, place, path, bounds, curvature };
})();
if (typeof module !== 'undefined') module.exports = Gears;
