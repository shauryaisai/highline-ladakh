/* Motorcycle and rider, built from code. Bike space: forward is -z, y=0 is the ground.
   Parts are collected in "bags" (one per moving group), merged by material, and given baked ambient shade. */
'use strict';
const dialA = t => (135 + 270 * t) * Math.PI / 180;
/* clock face, 1024 px so the figures stay crisp close up */
function dial(label, max, step, red, num) {
  return canvasTex(1024, 1024, (g, w) => {
    const c = w / 2, gr = g.createRadialGradient(c, c * .8, 40, c, c, c); g.fillStyle = '#04070f'; g.fillRect(0, 0, w, w);
    gr.addColorStop(0, '#15264f'); gr.addColorStop(.7, '#0c1735'); gr.addColorStop(1, '#050a18'); g.fillStyle = gr; g.beginPath(); g.arc(c, c, c, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(190,205,240,.35)'; g.lineWidth = 3; for (const r of [492, 300]) { g.beginPath(); g.arc(c, c, r, 0, TAU); g.stroke(); }
    g.textAlign = 'center'; g.textBaseline = 'middle'; const n = max / step, sub = 10;
    if (red) { g.strokeStyle = '#d42a26'; g.lineWidth = 34; g.beginPath(); g.arc(c, c, 462, dialA(red / max), dialA(1)); g.stroke(); }
    for (let i = 0; i <= n * sub; i++) {
      const a = dialA(i / (n * sub)), big = i % sub === 0, mid = i % (sub / 2) === 0, r = big ? 398 : mid ? 425 : 446;
      g.strokeStyle = '#f3f5fb'; g.lineWidth = big ? 15 : mid ? 9 : 5; g.beginPath(); g.moveTo(c + Math.cos(a) * 480, c + Math.sin(a) * 480); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); g.stroke();
      if (big) { g.fillStyle = '#f6f8ff'; g.font = '700 98px "Barlow Condensed",sans-serif'; g.fillText(i / sub * step, c + Math.cos(a) * 326, c + Math.sin(a) * 326); }
    }
    g.fillStyle = '#b9c6e6'; g.font = '600 54px "Barlow Condensed",sans-serif'; g.fillText(label, c, c - 150);
    const box = (y, t, wd) => { g.fillStyle = '#02040a'; g.fillRect(c - wd / 2, y - 40, wd, 80); g.strokeStyle = '#56627f'; g.lineWidth = 4; g.strokeRect(c - wd / 2, y - 40, wd, 80); g.fillStyle = '#eef2ff'; g.font = '600 64px "Barlow Condensed",sans-serif'; if (t.length > 6) { g.font = '600 54px "Barlow Condensed",sans-serif'; g.fillText(t, c, y + 3); } else [...t].forEach((k, i) => g.fillText(k, c + (i - (t.length - 1) / 2) * 42, y + 3)); };
    box(c + 190, red ? num + ' TWIN' : '00226', 236);
    if (!red) { g.fillStyle = '#b9c6e6'; g.font = '600 38px "Barlow Condensed",sans-serif'; g.fillText('KM', c, c + 258); }
  });
}

const PAINTS = [['Racing green', '#0c3a2a', '#e6dcc3'], ['Oxblood', '#5c1018', '#e6dcc3'], ['Midnight', '#10204a', '#c9ced8'], ['Desert sand', '#b48a52', '#2a2622'], ['Gloss black', '#0b0c0e', '#c79a3e']];
const BIKES = [
  { name: 'Café 650', note: 'Low bars, 47 bhp twin', power: 118, grip: 1, top: 48, bar: 0, scr: 0 },
  { name: 'Scrambler 450', note: 'Wide bars, knobbly tyres', power: 88, grip: 1.12, top: 40, bar: .11, scr: 1 }
];

/* everything below is private to this file; only Bike comes out */
const Bike = (() => {
/* ================= geometry tools ================= */
let fine = 1; // detail multiplier: lowered for wheels and frame, which are never seen as close as the cockpit
const Geo = (() => {
  const buf = (P, N, I, U) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); if (N) g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); if (U) g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); if (!N) g.computeVertexNormals(); return g; };
  /* flat-shaded soup to smooth shading with hard edges kept; big faces win so flats stay flat */
  function creased(g0, cosT = .5) {
    const g = g0.index ? g0.toNonIndexed() : g0, P = g.attributes.position.array, n = P.length / 9, F = new Float32Array(n * 4), map = new Map(), N = new Float32Array(P.length);
    const key = i => Math.round(P[i] * 2e5) + '_' + Math.round(P[i + 1] * 2e5) + '_' + Math.round(P[i + 2] * 2e5);
    const K = []; for (let f = 0; f < n; f++) {
      const o = f * 9, ax = P[o + 3] - P[o], ay = P[o + 4] - P[o + 1], az = P[o + 5] - P[o + 2], bx = P[o + 6] - P[o], by = P[o + 7] - P[o + 1], bz = P[o + 8] - P[o + 2];
      const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = Math.hypot(x, y, z) || 1e-12; F.set([x / l, y / l, z / l, l], f * 4);
      for (let k = 0; k < 3; k++) { const s = key(o + k * 3); K.push(s); let a = map.get(s); if (!a) map.set(s, a = []); a.push(f); }
    }
    for (let f = 0; f < n; f++) for (let k = 0; k < 3; k++) {
      let x = 0, y = 0, z = 0; const a = f * 4; for (const q of map.get(K[f * 3 + k])) { const b = q * 4, d = F[a] * F[b] + F[a + 1] * F[b + 1] + F[a + 2] * F[b + 2]; if (d > cosT) { const w = F[b + 3]; x += F[b] * w; y += F[b + 1] * w; z += F[b + 2] * w; } }
      const l = Math.hypot(x, y, z) || 1; N[f * 9 + k * 3] = x / l; N[f * 9 + k * 3 + 1] = y / l; N[f * 9 + k * 3 + 2] = z / l;
    }
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); return g;
  }
  /* spin a profile [[radius, y], ...] (bottom to top) round the y axis; corners sharper than ~50 deg stay crisp */
  function turn(pr, seg = 24, arc = TAU) {
    const rm = Math.max(...pr.map(p => p[0])); seg = Math.min(seg, rm < .006 ? 6 : rm < .012 ? 9 : rm < .021 ? 13 : rm < .033 ? 18 : rm < .05 ? 28 : rm < .15 ? 44 : 72); if (seg > 6) seg = Math.max(6, Math.round(seg * fine)); // small parts need fewer sides
    const S = []; for (let i = 0; i < pr.length - 1; i++) { const dx = pr[i + 1][0] - pr[i][0], dy = pr[i + 1][1] - pr[i][1], l = Math.hypot(dx, dy) || 1e-9; S.push([dy / l, -dx / l, l]); }
    const mix = (a, b) => { if (!a || !b || a[0] * b[0] + a[1] * b[1] < .6) return null; const x = a[0] * a[2] + b[0] * b[2], y = a[1] * a[2] + b[1] * b[2], l = Math.hypot(x, y); return [x / l, y / l]; };
    const P = [], N = [], I = [];
    S.forEach((s, i) => {
      const n0 = mix(S[i - 1], s) || s, n1 = mix(s, S[i + 1]) || s, o = P.length / 3;
      for (let k = 0; k <= seg; k++) { const a = k / seg * arc, c = Math.cos(a), q = Math.sin(a); P.push(pr[i][0] * c, pr[i][1], pr[i][0] * q, pr[i + 1][0] * c, pr[i + 1][1], pr[i + 1][0] * q); N.push(n0[0] * c, n0[1], n0[0] * q, n1[0] * c, n1[1], n1[0] * q); }
      for (let k = 0; k < seg; k++) { const a = o + k * 2; if (pr[i][0] > 1e-6) I.push(a, a + 1, a + 2); if (pr[i + 1][0] > 1e-6) I.push(a + 1, a + 3, a + 2); }
    }); return buf(P, N, I);
  }
  const cyl = (r, h, b = .002, seg = 20) => turn([[0, -h / 2], [r - b, -h / 2], [r, -h / 2 + b], [r, h / 2 - b], [r - b, h / 2], [0, h / 2]], seg);
  /* box with rounded edges */
  function rbox(w, h, d, r, s = 2) {
    if (!s) return new THREE.BoxGeometry(w, h, d);
    const big = Math.max(w, h, d); s = Math.min(s, big < .06 ? 1 : big < .15 ? 2 : 3); if (fine < 1) s = Math.min(s, big < .15 ? 1 : 2);
    const n = s * 2 + 1, g = new THREE.BoxGeometry(1, 1, 1, n, n, n), p = g.attributes.position, N = g.attributes.normal, H = [w / 2, h / 2, d / 2], R = Math.min(r, w / 2, h / 2, d / 2), v = [0, 0, 0], c = [0, 0, 0];
    for (let i = 0; i < p.count; i++) {
      let l = 0; for (let k = 0; k < 3; k++) { const j = Math.round((p.array[i * 3 + k] + .5) * n), lo = j <= s, a = (lo ? j / s : (j - s - 1) / s) * Math.PI / 4; const t = lo ? -Math.tan(Math.PI / 4 - a) : Math.tan(a); c[k] = (lo ? -1 : 1) * (H[k] - R); v[k] = t; l += t * t; }
      l = Math.sqrt(l); for (let k = 0; k < 3; k++) { p.array[i * 3 + k] = c[k] + v[k] / l * R; N.array[i * 3 + k] = v[k] / l; }
    } return g;
  }
  /* 2D outlines */
  const circ = (x, y, r, n = 18) => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * TAU) * r, y + Math.sin(i / n * TAU) * r]);
  const rrect = (w, h, r, n = 4) => { const o = []; for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= n; i++) { const a = (a0 + i / n) * Math.PI / 2; o.push([sx * (w / 2 - r) + Math.cos(a) * r, sy * (h / 2 - r) + Math.sin(a) * r]); } return o; };
  function hull(cs, n = 24) { // outline round a set of circles
    const p = cs.flatMap(c => circ(c[0], c[1], c[2], n)).sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), h = [];
    for (const l of [p, p.slice().reverse()]) { const s = h.length; for (const q of l) { while (h.length >= s + 2 && cr(h[h.length - 2], h[h.length - 1], q) <= 1e-9) h.pop(); h.push(q); } h.pop(); } return h;
  }
  const smooth = (pts, n = 48) => new THREE.CatmullRomCurve3(pts.map(p => V3(p[0], p[1], 0)), true, 'centripetal').getPoints(n).slice(0, -1).map(p => [p.x, p.y]);
  /* outline to a slab with rolled edges, centred on z=0 */
  function plate(o, depth, bev = .002, holes, bs = 1) {
    const sh = new THREE.Shape(o.map(p => new THREE.Vector2(p[0], p[1]))); if (holes) sh.holes = holes.map(h => new THREE.Path(h.map(p => new THREE.Vector2(p[0], p[1]))));
    const g = new THREE.ExtrudeGeometry(sh, { depth: Math.max(1e-5, depth - bev * 2), bevelEnabled: bev > 0, bevelSize: bev, bevelThickness: bev, bevelOffset: -bev, bevelSegments: bs, curveSegments: 8 }); g.translate(0, 0, -(depth / 2 - bev)); g.deleteAttribute('uv'); return creased(g);
  }
  /* pipe along points. r: number or t=>radius; o: seg, sides, sx, sy (oval), raw (no spline), cap (flat 1, round 2) */
  function sweep(pts, r, o = {}) {
    const c = pts.map(p => p.isVector3 ? p : V3(...p)); let L;
    if (o.raw) L = c; else { const cv = new THREE.CatmullRomCurve3(c, !!o.closed, 'centripetal'); L = cv.getPoints(Math.round((o.seg || 28) * fine)); }
    const m = L.length, sides = o.sides > 9 ? Math.max(8, Math.round(o.sides * fine)) : o.sides || (typeof r === 'number' && r < .0065 ? 6 : 9), P = [], N = [], I = [], R = typeof r === 'function' ? r : () => r, n = V3(), T = V3(), b = V3(), pT = V3(); let len = 0; const D = [0]; for (let i = 1; i < m; i++) D.push(len += L[i].distanceTo(L[i - 1]));
    const at = (p, rr, sl, sc) => { for (let k = 0; k <= sides; k++) { const a = k / sides * TAU, x = Math.cos(a), y = Math.sin(a), sx = o.sx || 1, sy = o.sy || 1; P.push(p.x + (n.x * x * sx + b.x * y * sy) * rr, p.y + (n.y * x * sx + b.y * y * sy) * rr, p.z + (n.z * x * sx + b.z * y * sy) * rr); const nx = x / sx, ny = y / sy, q = Math.hypot(nx, ny), e = sc * q; N.push((n.x * nx + b.x * ny) / q * sc + T.x * sl, (n.y * nx + b.y * ny) / q * sc + T.y * sl, (n.z * nx + b.z * ny) / q * sc + T.z * sl); } };
    const ring = [];
    for (let i = 0; i < m; i++) {
      T.copy(L[Math.min(m - 1, i + 1)]).sub(L[Math.max(0, i - 1)]).normalize();
      if (!i) { n.copy(o.up || (Math.abs(T.y) > .9 ? V3(1, 0, 0) : V3(0, 1, 0))); n.addScaledVector(T, -n.dot(T)).normalize(); } else { n.addScaledVector(T, -n.dot(T)).normalize(); } b.crossVectors(T, n);
      const t = D[i] / len, rr = R(t), sl = i && i < m - 1 ? -(R(D[i + 1] / len) - R(D[i - 1] / len)) / (D[i + 1] - D[i - 1]) : 0, h = Math.hypot(1, sl);
      const cap = (sg) => { if (o.cap === 2) for (const q of sg < 0 ? [1.55, 1.1, .6] : [.6, 1.1, 1.55]) { const p = L[i].clone().addScaledVector(T, sg * Math.sin(q) * rr); ring.push(P.length / 3); at(p, rr * Math.max(.02, Math.cos(q)), sg * Math.sin(q), Math.max(.02, Math.cos(q))); } else if (o.cap) for (const q of sg < 0 ? [.001, 1] : [1, .001]) { ring.push(-(P.length / 3) - 1); at(L[i], rr * q, sg, 0); } };
      if (!i) cap(-1); ring.push(P.length / 3); at(L[i], rr, sl / h, 1 / h); if (i === m - 1) cap(1);
    }
    for (let q = 0; q < ring.length - 1; q++) { let a = ring[q], c2 = ring[q + 1]; if ((a < 0) !== (c2 < 0)) continue; if (a < 0) { a = -a - 1; c2 = -c2 - 1; } for (let k = 0; k < sides; k++) I.push(a + k, c2 + k, a + k + 1, a + k + 1, c2 + k, c2 + k + 1); }
    return buf(P, N, I);
  }
  /* straight runs with rounded corners, for frame tubes */
  function bend(pts, rad = .05, n = 6) { const p = pts.map(q => V3(...q)), o = [p[0]]; for (let i = 1; i < p.length - 1; i++) { const a = p[i - 1].clone().sub(p[i]), b = p[i + 1].clone().sub(p[i]), r = Math.min(rad, a.length() * .45, b.length() * .45), A = p[i].clone().addScaledVector(a.normalize(), r), B = p[i].clone().addScaledVector(b.normalize(), r); for (let k = 0; k <= n; k++) { const t = k / n; o.push(A.clone().multiplyScalar((1 - t) * (1 - t)).addScaledVector(p[i], 2 * t * (1 - t)).addScaledVector(B, t * t)); } } o.push(p[p.length - 1]); return o; }
  /* surface from fn(u,v)=>[x,y,z]; wrapU joins the first and last column's normals */
  function surf(nu, nv, fn, wrapU, uvf) {
    if (fine < .6) { nu = Math.max(4, Math.round(nu * .5)); nv = Math.max(2, Math.round(nv * .5)); }
    const P = [], U = [], I = [], w = nu + 1; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = fn(i / nu, j / nv); P.push(p[0], p[1], p[2]); const q = uvf ? uvf(p, i / nu, j / nv) : [i / nu, j / nv]; U.push(q[0], q[1]); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * w + i; I.push(a, a + 1, a + w, a + 1, a + w + 1, a + w); }
    const g = buf(P, null, I, U), N = g.attributes.normal; if (wrapU) for (let j = 0; j <= nv; j++) { const a = j * w, b = a + nu, v = V3(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); } return g;
  }
  /* smooth skin over a distance field (naive surface nets). Empty blocks are skipped, so cost follows the surface area. col(p...) => tint 0..1+ */
  function field(f, lo, hi, h, col) {
    const n = [0, 1, 2].map(k => Math.ceil((hi[k] - lo[k]) / h / 4) * 4 + 1), [nx, ny, nz] = n, D = new Float32Array(nx * ny * nz).fill(1), id = (i, j, k) => i + nx * (j + ny * k), seen = new Uint8Array(D.length);
    const near = h * 5.2; for (let k = 0; k < nz - 1; k += 4) for (let j = 0; j < ny - 1; j += 4) for (let i = 0; i < nx - 1; i += 4) {
      const c = f(lo[0] + (i + 2) * h, lo[1] + (j + 2) * h, lo[2] + (k + 2) * h); const skip = Math.abs(c) > near;
      for (let z = 0; z < 5; z++) for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) { const q = id(i + x, j + y, k + z); if (seen[q]) continue; if (skip) { D[q] = c; } else { D[q] = f(lo[0] + (i + x) * h, lo[1] + (j + y) * h, lo[2] + (k + z) * h); seen[q] = 1; } }
    }
    const V = new Int32Array(D.length).fill(-1), P = [], N = [], C = [], I = [], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], d = new Float32Array(8), e = h * .5;
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let m = 0; for (let q = 0; q < 8; q++) { d[q] = D[id(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; if (d[q] < 0) m |= 1 << q; } if (!m || m === 255) continue;
      let x = 0, y = 0, z = 0, c = 0; for (const [a, b] of E) if ((d[a] < 0) !== (d[b] < 0)) { const t = d[a] / (d[a] - d[b]); x += lerp(a & 1, b & 1, t); y += lerp(a >> 1 & 1, b >> 1 & 1, t); z += lerp(a >> 2, b >> 2, t); c++; }
      x = lo[0] + (i + x / c) * h; y = lo[1] + (j + y / c) * h; z = lo[2] + (k + z / c) * h; V[id(i, j, k)] = P.length / 3; P.push(x, y, z);
      const gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(gx, gy, gz) || 1; N.push(gx / l, gy / l, gz / l); C.push(col ? col(x, y, z, gy / l) : 1);
    }
    const quad = (a, b, c2, d2, fl) => { if (a < 0 || b < 0 || c2 < 0 || d2 < 0) return; fl ? I.push(a, b, c2, a, c2, d2) : I.push(a, c2, b, a, d2, c2); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = D[id(i, j, k)] < 0;
      if (a !== D[id(i + 1, j, k)] < 0) quad(V[id(i, j, k)], V[id(i, j - 1, k)], V[id(i, j - 1, k - 1)], V[id(i, j, k - 1)], a);
      if (a !== D[id(i, j + 1, k)] < 0) quad(V[id(i, j, k)], V[id(i, j, k - 1)], V[id(i - 1, j, k - 1)], V[id(i - 1, j, k)], a);
      if (a !== D[id(i, j, k + 1)] < 0) quad(V[id(i, j, k)], V[id(i - 1, j, k)], V[id(i - 1, j - 1, k)], V[id(i, j - 1, k)], a); }
    const g = buf(P, N, I); g.setAttribute('tint', new THREE.Float32BufferAttribute(C, 1)); return g;
  }
  const capsule = (x, y, z, a, b, r0, r1) => { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz), 0, 1); return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - lerp(r0, r1 === undefined ? r0 : r1, t); };
  const smin = (a, b, k) => { const q = clamp(.5 + .5 * (b - a) / k, 0, 1); return lerp(b, a, q) - k * q * (1 - q); };
  /* turn normals to point away from a reference point ref(x,y,z) */
  const orient = (g, ref) => { const P = g.attributes.position, N = g.attributes.normal; let s = 0; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), c = ref(x, y, z); s += (x - c[0]) * N.getX(i) + (y - c[1]) * N.getY(i) + (z - c[2]) * N.getZ(i); } if (s < 0) for (let i = 0; i < N.array.length; i++) N.array[i] *= -1; return g; }; // Bag.add fixes the winding
  return { orient, turn, cyl, rbox, circ, rrect, hull, smooth, plate, sweep, bend, surf, field, capsule, smin };
})();
const { orient, turn, cyl, rbox, circ, rrect, hull, smooth, plate, sweep, bend, surf, field, capsule, smin } = Geo;
const place3 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) => new THREE.Matrix4().compose(V3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V3(sx, sy, sz));

/* finishes: colour, roughness, metalness, grain (casting or powder-coat texture), dust picked up */
const FIN = {
  plain: [0xffffff, .3, 0, 0], // painted parts: the paint material ignores these
  chrome: [0xe6e8ea, .07, 1, 0], alu: [0xc4c7ca, .24, 1, .12], brushed: [0xaeb2b6, .38, 1, .25], cast: [0xc2c5c7, .48, .92, 1], dark: [0x54575b, .5, .85, .9], black: [0x0b0c0e, .34, .1, .3], satin: [0x131416, .56, .05, .7], rubber: [0x101011, .84, 0, .8], steel: [0x84888d, .34, 1, .1], gold: [0xb98a34, .28, 1, .1], hole: [0x020202, .95, 0, 0], red: [0xb3140f, .35, 0, 0], brass: [0xb79a5a, .3, 1, .1], cream: [0xcfc7b4, .3, 0, 0], thread: [0xb09a74, .8, 0, 0]
};
const W3 = [1, 1, 1];
class Bag { // collects parts for one moving group
  constructor(ox = 0, oy = 0, oz = 0) { this.off = [ox, oy, oz]; this.m = [new THREE.Matrix4()]; this.k = {}; this.dust = 0; }
  push(m) { this.m.unshift(this.m[0].clone().multiply(m)); return this; }
  pop() { this.m.shift(); return this; }
  /* fin: name or [colour, rough, metal, grain]; opt: key (material), uv (tiles per metre), col fn(x,y,z)=>brightness */
  add(g, fin, m, opt = {}) {
    if (fine < .6 && opt.key !== 'decal') { g.computeBoundingSphere(); if (g.boundingSphere.radius < .012) return this; } // bolts vanish at chase distance
    if (!g.index) { const n = g.attributes.position.count; g.setIndex(Array.from({ length: n }, (_, i) => i)); }
    const key = opt.key || 'metal', M = m ? this.m[0].clone().multiply(m) : this.m[0], NM = new THREE.Matrix3().getNormalMatrix(M), P0 = g.attributes.position, N0 = g.attributes.normal, n = P0.count, P = new Float32Array(n * 3), N = new Float32Array(n * 3), U = new Float32Array(n * 2), C = new Float32Array(n * 3), R = new Float32Array(n * 4), v = V3();
    const f = typeof fin === 'string' ? FIN[fin] : fin, c = new THREE.Color(f[0]), T = g.attributes.tint, uv = opt.keepUV && g.attributes.uv, q = opt.uv || 12;
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(P0, i); const t = (T ? T.getX(i) : 1) * (opt.col ? opt.col(v.x, v.y, v.z) : 1); v.applyMatrix4(M); const x = v.x, y = v.y, z = v.z, w3 = opt.rgb ? opt.rgb(x, y, z) : W3; P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z;
      v.fromBufferAttribute(N0, i).applyMatrix3(NM); if (!(v.lengthSq() > 1e-12)) v.set(0, 1, 0); v.normalize(); N[i * 3] = v.x; N[i * 3 + 1] = v.y; N[i * 3 + 2] = v.z;
      if (uv) { U[i * 2] = uv.getX(i); U[i * 2 + 1] = uv.getY(i); } else { const a = Math.abs(v.x), b = Math.abs(v.y), d = Math.abs(v.z); if (a > b && a > d) { U[i * 2] = z * q; U[i * 2 + 1] = y * q; } else if (b > d) { U[i * 2] = x * q; U[i * 2 + 1] = z * q; } else { U[i * 2] = x * q; U[i * 2 + 1] = y * q; } }
      const k = this.dust * .6 * clamp((.5 - y - this.off[1]) * 2.4, 0, 1) * (.35 + .9 * fbm((x + z) * 14 + 40, y * 14 + 40, 2)); // road dust settles low down
      C[i * 3] = lerp(c.r * t * w3[0], .33, k); C[i * 3 + 1] = lerp(c.g * t * w3[1], .25, k); C[i * 3 + 2] = lerp(c.b * t * w3[2], .17, k); R[i * 4] = lerp(f[1], .9, k); R[i * 4 + 1] = f[2] * (1 - k); R[i * 4 + 2] = 1; R[i * 4 + 3] = f[3] || 0;
    }
    const I = new Uint32Array(g.index.array); // make every triangle face the way its normals point (mirrored parts included)
    for (let i = 0; i < I.length; i += 3) { const a = I[i] * 3, b = I[i + 1] * 3, d = I[i + 2] * 3, ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], az = P[b + 2] - P[a + 2], bx = P[d] - P[a], by = P[d + 1] - P[a + 1], bz = P[d + 2] - P[a + 2]; if ((ay * bz - az * by) * (N[a] + N[b] + N[d]) + (az * bx - ax * bz) * (N[a + 1] + N[b + 1] + N[d + 1]) + (ax * by - ay * bx) * (N[a + 2] + N[b + 2] + N[d + 2]) < 0) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } }
    (this.k[key] = this.k[key] || []).push({ P, N, U, C, R, I }); return this;
  }
  build(parent, mats, shadow = true) {
    for (const key in this.k) {
      const L = this.k[key]; let n = 0, m = 0; for (const p of L) { n += p.P.length / 3; m += p.I.length; }
      const cat = (q, s) => { const o = new Float32Array(n * s); let c = 0; for (const p of L) { o.set(p[q], c); c += p[q].length; } return new THREE.BufferAttribute(o, s); }, I = new Uint32Array(m); let c = 0, b = 0; for (const p of L) { for (const i of p.I) I[c++] = i + b; b += p.P.length / 3; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', cat('P', 3)); g.setAttribute('normal', cat('N', 3)); g.setAttribute('uv', cat('U', 2)); if (mats[key].vertexColors) { g.setAttribute('color', cat('C', 3)); g.setAttribute('rmag', cat('R', 4)); } g.setIndex(new THREE.BufferAttribute(I, 1));
      const o = new THREE.Mesh(g, mats[key]); o.castShadow = shadow; o.receiveShadow = true; o.name = key; parent.add(o);
    } this.k = {};
  }
}
/* ambient shade: voxelise everything, then look around each vertex */
function bakeShade(bags, targets = bags) {
  const h = .015, lo = [-.5, -.02, -1.14], nx = 68, ny = 92, nz = 152, V = new Uint8Array(nx * ny * nz), at = (x, y, z) => { const i = (x - lo[0]) / h | 0, j = (y - lo[1]) / h | 0, k = (z - lo[2]) / h | 0; return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : i + nx * (j + ny * k); };
  for (const b of bags) for (const key in b.k) if (key !== 'decal' && key !== 'glass') for (const p of b.k[key]) { const [ox, oy, oz] = b.off; for (let i = 0; i < p.I.length; i += 3) { const a = p.I[i] * 3, c = p.I[i + 1] * 3, d = p.I[i + 2] * 3, P = p.P, e = Math.max(Math.abs(P[a] - P[c]) + Math.abs(P[a + 1] - P[c + 1]) + Math.abs(P[a + 2] - P[c + 2]), Math.abs(P[a] - P[d]) + Math.abs(P[a + 1] - P[d + 1]) + Math.abs(P[a + 2] - P[d + 2])), n = Math.min(12, Math.ceil(e / h)); for (let u = 0; u <= n; u++) for (let w = 0; w <= n - u; w++) { const s = u / (n || 1), t = w / (n || 1), q = at(P[a] + (P[c] - P[a]) * s + (P[d] - P[a]) * t + ox, P[a + 1] + (P[c + 1] - P[a + 1]) * s + (P[d + 1] - P[a + 1]) * t + oy, P[a + 2] + (P[c + 2] - P[a + 2]) * s + (P[d + 2] - P[a + 2]) * t + oz); if (q >= 0) V[q] = 1; } } }
  const D = []; for (let i = 0; i < 18; i++) { const y = 1 - (i + .5) / 9, r = Math.sqrt(1 - y * y), a = i * 2.39996; D.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
  for (const b of targets) for (const key in b.k) for (const p of b.k[key]) { const [ox, oy, oz] = b.off; for (let i = 0; i < p.P.length / 3; i++) {
    const nX = p.N[i * 3], nY = p.N[i * 3 + 1], nZ = p.N[i * 3 + 2], x = p.P[i * 3] + ox + nX * h * 1.3, y = p.P[i * 3 + 1] + oy + nY * h * 1.3, z = p.P[i * 3 + 2] + oz + nZ * h * 1.3; let s = 0, w = 0;
    for (const d of D) { const c = d[0] * nX + d[1] * nY + d[2] * nZ; if (c < .12) continue; const k = c * (1 + .5 * d[1]); w += k; let o = 0; for (let q = 1; q < 9; q++) { const t = h * (q * .9 + q * q * .16), v = at(x + d[0] * t, y + d[1] * t, z + d[2] * t); if (v >= 0 && V[v]) { o = 1 - q * .06; break; } } s += o * k; }
    p.R[i * 4 + 2] = Math.max(.22, Math.pow(1 - .92 * s / (w || 1), 1.1));
  } }
}

/* ================= materials and textures ================= */
const BikeKit = window.BikeKit = {
  async load() {
    const L = new THREE.TextureLoader(), get = (f, srgb) => new Promise(r => L.load('assets/' + f, t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; r(t); }, undefined, () => r(null)));
    [this.lm, this.ln] = await Promise.all([get('bike_leather.jpg', true), get('bike_leather_n.jpg')]);
  },
  /* one shader for many finishes: colour, roughness, metalness, ambient shade and grain come from the vertices.
     Polished metal also gets a dark band just under the horizon, standing in for the hills the plain sky map lacks. */
  multi(o) {
    const m = new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true, roughness: 1, metalness: 1 }, o));
    m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 rmag; varying vec4 vRmag;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvRmag = rmag;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vRmag;')
        .replace('#include <map_fragment>', '#ifdef USE_MAP\n vec4 sampledDiffuseColor = texture2D(map, vMapUv); sampledDiffuseColor.rgb = mix(vec3(1.), sampledDiffuseColor.rgb, clamp(vRmag.w, 0., 1.)); diffuseColor *= sampledDiffuseColor;\n#endif')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRmag.x;\n#ifdef USE_MAP\n roughnessFactor = clamp(roughnessFactor * (1.75 - sampledDiffuseColor.g * .95), .04, 1.);\n#endif')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vRmag.y;')
        .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale * vRmag.w;') + '\n{ vec3 dn = max(abs(dFdx(normal)), abs(dFdy(normal))); roughnessFactor = min(1., roughnessFactor + min(.5, max(dn.x, max(dn.y, dn.z)) * .9)); } // rougher where the surface turns fast, so small bright parts do not sparkle')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vRmag.z; reflectedLight.indirectSpecular *= vRmag.z; { vec3 rv = inverseTransformDirection(reflect(-normalize(vViewPosition), normal), viewMatrix); float sh = metalnessFactor * (1. - roughnessFactor); reflectedLight.indirectSpecular *= mix(1., 1.12 - .74 * exp(-pow((rv.y + .10) / .17, 2.)) + .35 * smoothstep(.25, .8, rv.y), sh); } reflectedLight.directSpecular *= mix(.35, 1., vRmag.z); reflectedLight.directDiffuse *= mix(.45, 1., vRmag.z);');
    }; m.customProgramCacheKey = () => 'bikeMulti'; return m;
  },
  mats() {
    if (this.M) return this.M; const N = (x, y, p, o) => fbm(x * p, y * p, o, p, p);
    const grain = bake(256, 1.5, (x, y) => { const h = N(x, y, 48, 2), s = N(x + .3, y, 6, 3), v = .84 + .22 * (s - .5) + .12 * (h - .5); return [h, v, v, v]; });
    /* denim: fine diagonal twill with worn lighter threads */
    const twill = bake(512, 1.6, (x, y) => { const d = Math.sin((x + y) * 64 * TAU) * .5 + .5, w = Math.sin((x - y * .5) * 192 * TAU) * .5 + .5, s = N(x, y, 8, 4), v = .55 + .3 * d + .1 * w + .5 * (s - .5); return [d * .8 + w * .3 + s, v, v, v]; });
    /* quilted seat: diamonds with a stitched groove, one tile = one diamond */
    const quilt = bake(512, 9, (x, y) => { const a = Math.abs(((x + y) % 1) - .5) * 2, b = Math.abs(((x - y + 1) % 1) - .5) * 2, e = Math.min(1 - a, 1 - b), puff = 1 - Math.pow(1 - clamp(e * 2.2, 0, 1), 3), near = e < .028, al = (1 - a < 1 - b ? x - y + 2 : x + y) * 9 % 1, st = near && al < .62 ? 1 : 0, lp = N(x, y, 32, 3), v = (.30 + .5 * puff) * (.85 + .3 * lp); return [puff * 1.6 + lp * .10 + (st ? .12 : 0), st ? .62 : v * .26, st ? .46 : v * .21, st ? .28 : v * .185]; });
    const M = this.M = {
      metal: this.multi({ map: grain.map, normalMap: grain.normal, normalScale: new THREE.Vector2(.55, .55) }),
      leather: this.multi({ map: this.lm || grain.map, normalMap: this.ln || grain.normal, normalScale: new THREE.Vector2(1.5, 1.5) }),
      cloth: this.multi({ map: twill.map, normalMap: twill.normal, normalScale: new THREE.Vector2(.5, .5) }),
      quilt: this.multi({ map: quilt.map, normalMap: quilt.normal, normalScale: new THREE.Vector2(1, 1) }),
      decal: this.decals(), tyre: this.tyre(),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x10141c, roughness: .03, metalness: 0, transparent: true, opacity: .13, depthWrite: false, clearcoat: 1, clearcoatRoughness: .02 }),
      amber: mat(0xe07a14, .22, 0, { emissive: 0xff7a10, emissiveIntensity: .12 })
    }; return M;
  },
  /* tyre: tread grooves and raised sidewall lettering drawn as a height map. x runs round the tyre (6 repeats), y across it */
  tyre() {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#808080'; g.fillRect(0, 0, 512, 512); const S = 512;
    g.strokeStyle = '#000'; g.lineCap = 'round'; const cv = (pts, w) => { for (const o of [-S, 0, S]) { g.lineWidth = w; g.beginPath(); g.moveTo(pts[0] + o, pts[1]); g.bezierCurveTo(pts[2] + o, pts[3], pts[4] + o, pts[5], pts[6] + o, pts[7]); g.stroke(); } };
    for (const y of [240, 272]) { g.fillStyle = '#000'; g.fillRect(0, y - 3, S, 6); }
    for (let i = 0; i < 6; i++) { const x = i * S / 6; cv([x, 228, x + 20, 200, x + 46, 170, x + 96, 138], 8); cv([x + 44, 214, x + 56, 200, x + 74, 188, x + 88, 178], 5); cv([x + 42, 284, x + 62, 312, x + 88, 342, x + 138, 374], 8); cv([x + 86, 298, x + 98, 312, x + 116, 324, x + 130, 334], 5); }
    g.fillStyle = '#a8a8a8'; for (const y of [118, 122, 390, 394, 20, 492]) g.fillRect(0, y, S, 2);
    g.fillStyle = '#e8e8e8'; g.font = '700 46px "Barlow Condensed",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('HIGHLINE  TRAILWAY', S * .4, 72); g.font = '600 30px "Barlow Condensed",sans-serif'; g.fillText('130/70-18', S * .86, 72); g.save(); g.translate(S / 2, 440); g.rotate(Math.PI); g.font = '700 46px "Barlow Condensed",sans-serif'; g.fillText('HIGHLINE  TRAILWAY', S * .1, 0); g.font = '600 30px "Barlow Condensed",sans-serif'; g.fillText('130/70-18', -S * .36, 0); g.restore();
    const d = g.getImageData(0, 0, S, S).data, t = bake(512, 5, (x, y) => { const h = d[((y * S | 0) * S + (x * S | 0)) * 4] / 255, tread = y > .27 && y < .73, w = noise(x * 90, y * 90, 90, 90), dust = clamp(fbm(x * 8, y * 8, 4, 8, 8) * 1.7 - .30, 0, 1) * (tread ? .5 : .3) + (tread && h < .2 ? .35 : 0), v = h < .2 && !tread ? .5 : tread && h < .2 ? .35 : 1; return [h * 1.4 + w * .12, lerp(.225 * v, .54, dust * .8), lerp(.215 * v, .46, dust * .8), lerp(.205 * v, .36, dust * .8)]; });
    return new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normal, roughness: .88, metalness: 0 });
  },
  /* number plate and side badge follow the chosen motorcycle */
  badge(n) {
    const m = this.mats().decal, g = m.map.image.getContext('2d'); if (m.userData.n === n) return; m.userData.n = n; g.save(); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#f2efe4'; g.fillRect(30, 134, 196, 58); g.fillStyle = '#111'; g.font = '700 74px "Barlow Condensed",sans-serif'; g.fillText(n, 128, 168);
    g.clearRect(512, 256, 256, 256); g.fillStyle = '#d8b25a'; g.font = '700 150px "Barlow Condensed",sans-serif'; g.fillText(n, 640, 384); g.restore(); m.map.needsUpdate = true;
  },
  /* small printed things share one sheet: cells of 256 px in a 1024 sheet */
  decals() {
    const t = canvasTex(1024, 1024, g => {
      g.textAlign = 'center'; g.textBaseline = 'middle'; const F = (s, w = 700) => g.font = `${w} ${s}px "Barlow Condensed",sans-serif`, cell = (i, j, f) => { g.save(); g.translate(i * 256 + 128, j * 256 + 128); f(); g.restore(); };
      cell(0, 0, () => { g.fillStyle = '#f2efe4'; g.fillRect(-120, -78, 240, 156); g.strokeStyle = '#111'; g.lineWidth = 6; g.strokeRect(-112, -70, 224, 140); g.fillStyle = '#111'; F(74); g.fillText('HIGH', 0, -28); g.fillText('650', 0, 40); });
      cell(1, 0, () => { g.fillStyle = '#fff'; F(30); g.fillText('BRAKE FLUID', 0, -30); F(24, 600); g.fillText('DOT 4 ONLY', 0, 4); g.fillText('CLEAN BEFORE USE', 0, 34); g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(-122, -56, 244, 112); });
      cell(2, 0, () => { g.fillStyle = '#e9e9e9'; F(46); [['OFF', -1.9], ['ON', -.75], ['P', .35]].forEach(([s, a]) => g.fillText(s, Math.cos(a) * 96, Math.sin(a) * 96)); g.strokeStyle = '#e9e9e9'; g.lineWidth = 6; g.beginPath(); g.arc(0, 0, 62, 0, TAU); g.stroke(); });
      cell(3, 0, () => { g.strokeStyle = '#fff'; g.lineWidth = 16; g.beginPath(); g.arc(0, 8, 62, -.9, Math.PI + .9); g.stroke(); g.beginPath(); g.moveTo(0, -84); g.lineTo(0, 0); g.stroke(); });
      cell(0, 1, () => { g.fillStyle = '#fff'; for (const s of [-1, 1]) { g.beginPath(); g.moveTo(s * 110, 0); g.lineTo(s * 50, -52); g.lineTo(s * 50, -20); g.lineTo(s * 12, -20); g.lineTo(s * 12, 20); g.lineTo(s * 50, 20); g.lineTo(s * 50, 52); g.fill(); } });
      cell(1, 1, () => { g.strokeStyle = '#fff'; g.lineWidth = 13; g.beginPath(); g.arc(20, 0, 56, -Math.PI / 2, Math.PI / 2); g.closePath(); g.stroke(); for (const y of [-40, -13, 13, 40]) { g.beginPath(); g.moveTo(0, y); g.lineTo(-86, y); g.stroke(); } });
      cell(2, 1, () => { g.fillStyle = '#d8b25a'; F(150); g.fillText('650', 0, 0); });
      cell(3, 1, () => { g.fillStyle = '#fff'; F(66); g.fillText('START', 0, 0); });
      g.save(); g.translate(256, 640); // tank badge: name with plain wings
      g.fillStyle = '#e4c069'; F(104); g.fillText('HIGHLINE', 0, 0); for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(s * 176, -26 + i * 15); g.lineTo(s * (246 - i * 14), -36 + i * 17); g.lineTo(s * (238 - i * 14), -26 + i * 17); g.lineTo(s * 176, -17 + i * 15); g.fill(); } F(34, 600); g.fillText('MOUNTAIN MOTOR WORKS', 0, 72); g.restore();
      g.fillStyle = '#bdc3cc'; for (const [x, s] of [[640, 'N'], [768, '!'], [896, 'H']]) { F(70); g.fillText(s, x, 640); }
    }); return new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: .5, metalness: .1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  }
};
/* small printed plane cut from the sheet; u,v,w,h in pixels */
const decalGeo = (w, h, px, py, pw, ph) => { const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv; for (let i = 0; i < 4; i++) uv.setXY(i, (px + uv.getX(i) * pw) / 1024, 1 - (py + (1 - uv.getY(i)) * ph) / 1024); return g; };
const DK = { key: 'decal', keepUV: 1 };

/* ================= wheels ================= */
const R = .32, HALF = Math.PI / 2, onX = (x = 0, y = 0, z = 0) => place3(x, y, z, 0, 0, HALF); // turns lathe parts so their axis runs left-right
const bolt = (b, x, y, z, r, axis = 'x', s = 1, fin = 'steel') => { // cap screw with a socket; axis is the way the head faces
  const m = axis === 'x' ? place3(x, y, z, 0, 0, -s * HALF) : axis === 'y' ? place3(x, y, z) : place3(x, y, z, s * HALF, 0, 0);
  b.add(turn([[r, -r * .3], [r, r * .55], [r * .8, r * .8], [r * .5, r * .8], [r * .42, r * .2], [0, r * .2]], 7), fin, m);
};
const hexNut = (b, r, h, m, fin = 'steel') => b.add(plate(circ(0, 0, r, 6), h, h * .16, null, 1), fin, m);

function wheel(b, front, scr) {
  const tw = front ? .052 : .064, rr = front ? .235 : .222; b.dust = .85;
  // tyre: round section, tread in the texture
  b.add(orient(surf(76, 16, (u, v) => { const a = u * TAU, q = (v - .5) * 2 * 2.52, e = Math.abs(q), w = tw * (front ? .98 : 1), r = R - tw + Math.cos(q) * tw * (e > 1.4 ? 1.0 : 1), x = Math.sin(q) * w * (1 + .05 * Math.sin(e * 1.1)); return [x, Math.cos(a) * r, Math.sin(a) * r]; }, false, (p, u, v) => [u * 6, v]), (x, y, z) => { const l = Math.hypot(y, z); return [0, y / l * (R - tw), z / l * (R - tw)]; }), 'rubber', null, { key: 'tyre', keepUV: 1 });
  if (scr) { // knobs
    const kb = (w, l, h) => { // block, narrower at the top
      const g = new THREE.BoxGeometry(w, l, h), p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) { p.setX(i, p.getX(i) * .8); p.setY(i, p.getY(i) * .8); } return g; };
    const A = kb(.026, .030, .020), B = kb(.022, .034, .022); for (let i = 0; i < 34; i++) for (const [q, g, o] of [[-.16, A, 0], [.16, A, .5], [-.72, B, .5], [.72, B, 0]]) { const a = (i + o) / 34 * TAU, sx = Math.sin(q) * tw, r = R - tw + Math.cos(q) * tw - .004; const m = new THREE.Matrix4().makeRotationX(a).multiply(place3(sx, r, 0, -HALF, q, 0)); b.add(g, 'rubber', m); }
  }
  // rim: rolled section with a deep well
  const w = front ? .036 : .046; b.add(turn([[rr + .008, -w - .004], [rr - .004, -w - .006], [rr - .010, -w], [rr - .008, -w + .010], [rr - .022, -w * .45], [rr - .024, 0], [rr - .022, w * .45], [rr - .008, w - .010], [rr - .010, w], [rr - .004, w + .006], [rr + .008, w + .004]], 72), scr ? 'black' : 'chrome', onX());
  // hub with drilled flanges
  const hw = .052; b.add(turn([[.014, -hw - .02], [.026, -hw - .018], [.028, -hw - .004], [.050, -hw], [.052, -hw + .003], [.052, -hw + .007], [.034, -hw + .014], [.027, -.012], [.027, .012], [.034, hw - .014], [.052, hw - .007], [.052, hw - .003], [.050, hw], [.028, hw + .004], [.026, hw + .018], [.014, hw + .02]], 36), scr ? 'black' : 'brushed', onX());
  const v = V3(); for (let i = 0; i < 36; i++) { // crossed spokes and nipples
    const s = i % 2 ? 1 : -1, a = i / 36 * TAU, o = (i % 4 < 2 ? 1 : -1) * 1.05, A = V3(s * (hw - .005), Math.cos(a + o) * .046, Math.sin(a + o) * .046), B = V3(s * .004, Math.cos(a) * (rr - .02), Math.sin(a) * (rr - .02)); b.add(sweep([A, B], .0019, { raw: 1, sides: 4 }), 'steel', null, { key: 'spokes' }); v.copy(B).lerp(A, .075); b.add(sweep([B, v.clone()], .0036, { raw: 1, sides: 6, cap: 1 }), 'chrome');
  }
  // brake disc: drilled rotor on a spidered carrier
  const X = front ? -.066 : .07, ro = front ? .152 : .124, ri = ro - .034, holes = [circ(0, 0, ri, 48)]; for (let i = 0; i < (fine < .6 ? 0 : 40); i++) { const a = i / 40 * TAU, k = i % 4; holes.push(circ(Math.cos(a) * (ri + .006 + k * .0056), Math.sin(a) * (ri + .006 + k * .0056), .0029, 5)); }
  b.add(plate(circ(0, 0, ro, 64), .0045, 0, holes, 1), 'brushed', place3(X, 0, 0, 0, HALF)); const sp = []; for (let i = 0; i < 60; i++) { const a = i / 60 * TAU; sp.push([Math.cos(a) * (ri - .003) * (.74 + .26 * Math.pow(.5 + .5 * Math.cos(a * 6), .8)), Math.sin(a) * (ri - .003) * (.74 + .26 * Math.pow(.5 + .5 * Math.cos(a * 6), .8))]); }
  b.add(plate(sp, .006, .0015, [circ(0, 0, .03, 24)], 1), 'black', place3(X, 0, 0, 0, HALF)); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, S = Math.sign(X); b.add(turn([[0, 0], [.006, 0], [.007, .002], [.007, .007], [.005, .009], [0, .009]], 10), 'steel', place3(X, -Math.sin(a) * (ri - .001) * 0 + Math.sin(a) * (ri - .002), Math.cos(a) * (ri - .002), 0, 0, -S * HALF)); bolt(b, X + S * .004, Math.sin(a + .52) * .045, Math.cos(a + .52) * .045, .005, 'x', S); }
  if (!front) { // rear sprocket
    const n = fine < .6 ? 12 : 38, o = []; for (let i = 0; i < n * 4; i++) { const k = i % 4, a = i / (n * 4) * TAU, r = n < 20 ? .086 : [.0815, .0835, .0895, .0835][k]; o.push([Math.cos(a) * r, Math.sin(a) * r]); } const h = [circ(0, 0, .03, 20)]; for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; h.push(circ(Math.cos(a) * .058, Math.sin(a) * .058, .013, 9)); } b.add(plate(o, .006, .001, h, 1), 'steel', place3(-.088, 0, 0, 0, HALF)); b.add(turn([[.02, -.02], [.040, -.02], [.042, -.014], [.042, .012], [.03, .016]], 24), 'dark', onX(-.074)); for (let i = 0; i < 6; i++) { const a = (i + .5) / 6 * TAU; bolt(b, -.091, Math.sin(a) * .04, Math.cos(a) * .04, .0055, 'x', -1); }
  }
  b.add(turn([[.006, -.022], [.006, .022]], 8), 'steel', place3(front ? .02 : -.02, rr - .035, 0)); // valve
}

/* curved mudguard round a wheel centre */
function guard(b, fin, opt, r, w, a0, a1, depth, z, y) {
  const edge = (u) => Math.pow(sstep(0, .06, u) * sstep(0, .06, 1 - u), .5), sec = (off) => (u, v) => { const a = lerp(a0, a1, u), q = (v - .5) * 2, W = w * (.55 + .45 * edge(u)), rr = r - depth * q * q * q * q - .004 * q * q + off, x = W * Math.sin(q * 1.35) / Math.sin(1.35); return [x, y + Math.sin(a) * rr, z - Math.cos(a) * rr]; };
  const ctr = () => [0, y, z]; b.add(orient(surf(32, 12, sec(0)), ctr), fin, null, opt); const g = orient(surf(24, 6, sec(-.004)), ctr), n = g.attributes.normal; for (let i = 0; i < n.count * 3; i++) n.array[i] *= -1; b.add(g, 'satin'); // inside face
  for (const v of [0, 1]) b.add(sweep(Array.from({ length: 30 }, (_, i) => sec(-.002)(i / 29, v)), .0032, { raw: 1, sides: 6 }), fin === 'plain' ? 'black' : fin, null, fin === 'plain' ? {} : opt);
}

/* ================= tank ================= */
const TANK = [[-.372, .006, .892, .872, 2], [-.366, .052, .930, .828, 2], [-.342, .098, .966, .794, 2.2], [-.285, .136, .992, .766, 2.45], [-.18, .156, 1.003, .748, 2.55], [-.05, .154, .992, .742, 2.5], [.07, .132, .957, .746, 2.4], [.155, .100, .910, .754, 2.3], [.205, .070, .872, .766, 2.2], [.228, .030, .842, .784, 2], [.232, .004, .822, .806, 2]];
const TZ = [-.372, .604]; // z start and length, used to map paint
function tankAt(u, v) { // u round the section (0 = underneath), v front to back
  const n = TANK.length - 1, x = clamp(v, 0, 1) * n, i = Math.min(n - 1, x | 0), t = x - i, a = TANK[Math.max(0, i - 1)], b = TANK[i], c = TANK[i + 1], d = TANK[Math.min(n, i + 2)], S = q => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t);
  const z = S(0), w = Math.max(.002, S(1)), T = S(2), B = S(3), e = S(4), an = u * TAU - HALF, sp = k => Math.sign(k) * Math.pow(Math.abs(k), 2 / e), cx = sp(Math.cos(an)), cy = sp(Math.sin(an)); let X = w * cx, Y = (T + B) / 2 + (T - B) / 2 * cy;
  const h = (Y - .845) / .062, l = (z - .045) / .125, k = Math.exp(-Math.pow(h * h + l * l, 1.6)) * sstep(.45, .85, Math.abs(cx)); X -= Math.sign(cx) * .024 * k; // knee recess
  Y += .004 * Math.exp(-Math.pow(cx / .1, 2)) * sstep(-.3, -.1, z); return [X, Y, z];
}
function tankPoint(u, v) { const p = V3(...tankAt(u, v)), a = V3(...tankAt(u + .004, v)).sub(p), b = V3(...tankAt(u, v + .004)).sub(p), n = a.cross(b).normalize(); if (n.x * p.x + n.y * (p.y - .86) < 0) n.negate(); return { p, n }; }
const face = (p, n, up = V3(0, 1, 0), off = 0) => { const z = n.clone(), x = up.clone().cross(z).normalize(), y = z.clone().cross(x); return new THREE.Matrix4().makeBasis(x, y, z).setPosition(p.clone().addScaledVector(n, off)); }; // stands a flat part on a surface

/* ================= everything fixed to the frame ================= */
function chassis(b, scr) {
  b.dust = .8; const pl = { key: 'plain' }, sym = f => { f(-1); f(1); };
  /* frame */
  const T = (pts, r, fin = 'black', rad) => b.add(sweep(bend(pts, rad || .06), r, { raw: 1, sides: 12, cap: 1 }), fin);
  sym(s => { T([[s * .018, .825, -.478], [s * .07, .64, -.385], [s * .115, .25, -.255], [s * .12, .225, .19], [s * .108, .42, .275], [s * .098, .70, .285], [s * .112, .765, .50], [s * .1, .775, .83]], .0145, 'black', .07); T([[s * .106, .47, .285], [s * .112, .762, .6]], .011); b.add(plate(smooth([[-.03, -.05], [.05, -.03], [.03, .06], [-.03, .05]], 20), .008, .002, null, 1), 'black', place3(s * .128, .42, .285, 0, HALF)); });
  T([[0, .885, -.425], [0, .80, -.1], [0, .745, .3]], .021); T([[-.1, .772, .80], [.1, .772, .80]], .011); T([[-.12, .235, .02], [.12, .235, .02]], .012); T([[-.12, .24, .17], [.12, .24, .17]], .014);
  b.add(turn([[.0, -.075], [.030, -.075], [.032, -.07], [.032, -.058], [.027, -.054], [.027, .054], [.032, .058], [.032, .07], [.030, .075], [0, .075]], 24), 'black', place3(0, .862, -.468, .39)); // head stock

  /* engine: cases, covers, barrels, head */
  const side = smooth([[-.200, .30], [-.198, .37], [-.165, .455], [-.09, .478], [.03, .478], [.08, .452], [.20, .455], [.243, .41], [.243, .33], [.20, .262], [.10, .238], [-.12, .238]], 60), YZ = (x, y = 0, z = 0) => place3(x, y, z, 0, HALF); // outline x = -z after turning
  const flip = o => o.map(p => [-p[0], p[1]]); b.add(plate(flip(side), .206, .016, null, 3), 'cast', YZ(0));
  b.add(plate(rrect(.19, .10, .02), .24, .008), 'cast', YZ(0, .235, 0)); for (let i = 0; i < 8; i++) b.add(rbox(.17, .022, .005, .002, 1), 'cast', place3(0, .186, -.09 + i * .026)); // finned sump
  sym(s => {
    const L = s < 0, cs = [[-.095, .352, .104], [.098, .366, .074], [-.12, .385, .09]], out = hull(cs, 30);
    b.add(plate(out, .006, .001, null, 1), 'hole', YZ(s * .106)); b.add(plate(out, .038, .014, null, 4), 'alu', YZ(s * .124));
    b.add(turn([[0, 0], [.083, 0], [.083, .004], [.079, .007], [.075, .0055], [.070, .010], [.052, .016], [.028, .0185], [0, .019]], 44), L ? 'chrome' : 'alu', place3(s * .141, .352, .095, 0, 0, -s * HALF));
    b.add(turn([[.045, 0], [.045, .008], [.041, .012], [.0, .013]], 28), 'alu', place3(s * .141, .366, -.098, 0, 0, -s * HALF)); b.add(turn([[0, 0], [.013, 0], [.013, .005], [.011, .006], [.0, .006]], 6), 'steel', place3(s * .154, .366, -.098, 0, 0, -s * HALF));
    const n = 12; let per = 0; const D = out.map((p, i) => { const q = out[(i + 1) % out.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); per += l; return per; }), cx = -.005, cy = .362;
    for (let i = 0; i < n; i++) { const t = (i + .3) / n * per, j = D.findIndex(d => d >= t), p = out[j], k = .91; bolt(b, s * .143, cy + (p[1] - cy) * k, -(cx + (p[0] - cx) * k), .0062, 'x', s, 'steel'); }
    b.add(plate(flip(smooth([[.11, .44], [.23, .44], [.25, .38], [.23, .29], [.17, .27], [.15, .34]], 28)), .03, .008, null, 2), 'dark', YZ(s * .115)); // sprocket cover / clutch arm cover
    for (const [z, y] of [[.225, .425], [.235, .345], [.2, .285]]) bolt(b, s * .131, y, z, .006, 'x', s);
  });
  b.push(place3(0, .478, -.085, -.07)); // cylinders lean forward a touch
  b.add(plate(rrect(.205, .152, .03), .175, .003), 'dark', place3(0, .075, 0, HALF)); b.add(plate(rrect(.262, .182, .02), .014, .003), 'cast', place3(0, .004, 0, HALF));
  const finO = (w, d) => { const o = []; for (const p of rrect(w, d, .026, 3)) o.push(p); const n = []; for (let i = 0; i < o.length; i++) { n.push(o[i]); const q = o[(i + 1) % o.length]; if (o[i][0] * q[0] < 0) { const s = Math.sign(q[0]), y = o[i][1], k = Math.sign(y); n.push([-s * .016, y], [-s * .009, y - k * .016], [s * .009, y - k * .016], [s * .016, y]); } } return n; };
  for (let i = 0; i < 9; i++) b.add(plate(finO(.286 - (i < 1 ? .012 : 0), .198), .0056, .0018, null, 1), 'cast', place3(0, .020 + i * .0152, 0, HALF));
  for (let i = 0; i < 4; i++) b.add(plate(finO(.292 - i * .008, .206 - i * .006), .0066, .002, null, 1), 'cast', place3(0, .166 + i * .0165, 0, HALF)); b.add(plate(rrect(.22, .15, .03), .07, .003), 'cast', place3(0, .19, 0, HALF));
  b.add(plate(rrect(.246, .142, .035), .008, .001), 'hole', place3(0, .229, 0, HALF)); b.add(plate(rrect(.25, .146, .036, 7), .040, .015, null, 4), 'alu', place3(0, .247, 0, HALF)); for (let i = 0; i < 5; i++) b.add(rbox(.19 - i % 2 * .0, .007, .006, .0025, 1), 'alu', place3(0, .268, -.036 + i * .018));
  sym(s => { for (const z of [-.055, .055]) b.add(turn([[0, 0], [.0095, 0], [.0095, .004], [.0075, .005], [.007, .010], [0, .013]], 6), 'chrome', place3(s * .108, .264, z)); // domed nuts
    b.add(turn([[.020, -.014], [.030, -.014], [.030, .014], [.024, .018], [.0, .018]], 20), 'alu', place3(s * .142, .194, 0, 0, 0, -s * HALF)); // cam end cap
    b.add(sweep([[s * .13, .174, -.075], [s * .16, .176, -.085]], .007, { raw: 1, sides: 8, cap: 2 }), 'steel'); b.add(sweep([[s * .155, .176, -.083], [s * .178, .19, -.07], [s * .165, .24, .0], [s * .08, .275, .06]], .0042, { sides: 7 }), 'rubber'); b.add(sweep([[s * .150, .175, -.081], [s * .176, .186, -.073]], .0085, { raw: 1, cap: 2 }), 'rubber');
    for (const z of [-.07, .07]) b.add(turn([[0, -.21], [.005, -.21], [.005, .0], [0, .0]], 8), 'steel', place3(s * .1215, .222, z)); });
  b.pop();
  /* fuel system behind the head, airbox, starter, oil filter, cooler, horn */
  sym(s => { const x = s * .058; b.push(place3(x, .655, .015, HALF - .1)); // lathe y axis now points back
    b.add(turn([[.027, 0], [.028, .006], [.025, .010], [.025, .024], [.028, .028], [.028, .034]], 20), 'rubber'); for (const y of [.017, .117]) b.add(turn([[.029, y - .004], [.031, y - .003], [.031, y + .003], [.029, y + .004]], 20), 'chrome'); b.add(turn([[.0, .034], [.031, .034], [.033, .037], [.033, .046], [.026, .05], [.026, .088], [.031, .092], [.031, .1], [0, .1]], 24), 'alu'); b.add(turn([[.028, .1], [.034, .135], [.038, .16]], 20), 'rubber'); b.pop();
    b.add(rbox(.05, .045, .05, .010), 'cast', place3(x, .606, .085)); b.add(turn([[0, -.012], [.014, -.012], [.016, -.009], [.016, .006], [0, .006]], 6), 'brass', place3(x, .58, .085)); b.add(turn([[0, 0], [.021, 0], [.022, .004], [.022, .03], [.018, .038], [0, .04]], 20), 'black', place3(x, .685, .077)); b.add(turn([[0, 0], [.016, 0], [.016, .006], [0, .008]], 16), 'alu', place3(s * .094, .65, .08, 0, 0, -s * HALF)); });
  b.add(sweep([[-.09, .652, .08], [.09, .652, .08]], .004, { raw: 1 }), 'steel');
  b.add(rbox(.216, .20, .20, .028, 3), 'satin', place3(0, .615, .27)); b.add(rbox(.18, .14, .10, .02), 'satin', place3(0, .60, .42));
  b.add(turn([[0, -.075], [.026, -.075], [.030, -.07], [.030, .05], [.024, .056], [.018, .075], [0, .075]], 20), 'dark', onX(-.01, .505, .115)); b.add(turn([[.034, 0], [.036, .004], [.036, .055], [.030, .064], [0, .066]], 22), 'black', place3(.05, .31, -.195, -HALF)); b.add(cyl(.014, .01, .002, 6), 'black', place3(.05, .31, -.264, -HALF));
  b.push(place3(0, .60, -.352, -.14)); b.add(rbox(.21, .008, .036, .003), 'black', place3(0, .046, 0)); b.add(rbox(.21, .008, .036, .003), 'black', place3(0, -.046, 0)); for (let i = 0; i < 13; i++) b.add(rbox(.19, .0016, .030, 0, 0), 'dark', place3(0, -.036 + i * .006, 0)); sym(s => { b.add(rbox(.018, .098, .038, .006), 'black', place3(s * .104, 0, 0)); b.add(sweep([[s * .104, -.045, 0], [s * .112, -.10, .03], [s * .09, -.2, .10], [s * .07, -.27, .14]], .0085), 'rubber'); b.add(cyl(.012, .016, .002, 6), 'steel', place3(s * .105, -.056, .004)); }); b.pop();
  b.add(turn([[0, 0], [.030, 0], [.036, .006], [.040, .022], [.040, .026], [.034, .026], [.024, .020], [.008, .018], [0, .022]], 24), 'black', place3(-.10, .735, -.36, -HALF, .5)); // horn

  /* exhaust */
  sym(s => {
    const e = scr ? .16 : .035, q = [[s * .066, .632, -.180], [s * .070, .628, -.225], [s * .098, .585, -.300], [s * .128, .46, -.345], [s * .150, .32, -.305], [s * .164, .252, -.20], [s * .174, .236, -.02], [s * .182, .240, .20]];
    b.add(sweep(q, .0205, { seg: 48, sides: 14 }), 'chrome', null, { rgb: (x, y, z) => { const k = clamp((y - .33) / .26, 0, 1), a = sstep(.05, .5, k) * (1 - sstep(.75, 1, k) * .5), u = sstep(.72, 1, k); return [1 - .06 * a - .34 * u, 1 - .17 * a - .26 * u, 1 - .40 * a + .02 * u]; } }); // straw and blue heat tint near the ports
    b.push(place3(s * .066, .632, -.187, -HALF + .07)); b.add(turn([[.021, 0], [.029, 0], [.031, .003], [.031, .011], [.027, .015], [.022, .015]], 24), 'chrome'); for (const x of [-1, 1]) { b.add(plate(hull([[0, 0, .012], [x * .036, 0, .008]], 14), .007, .002, null, 1), 'steel', place3(0, .006, 0, HALF)); hexNut(b, .0075, .009, place3(x * .036, .013, 0, HALF), 'steel'); } b.pop();
    const A = V3(s * .182, .240, .19), B = V3(s * .205, .292 + e * .35, .47), C = V3(s * .222, .352 + e, .885), d = C.clone().sub(B).normalize(), path = [A, A.clone().lerp(B, .5).add(V3(0, -.006, 0)), B, B.clone().lerp(C, .5), C];
    b.add(sweep(path, t => t < .30 ? lerp(.0225, .046, sstep(.03, .30, t)) : t < .84 ? .046 : lerp(.046, .036, sstep(.84, 1, t)), { seg: 36, sides: 24 }), 'chrome'); // silencer
    b.add(sweep([C.clone().addScaledVector(d, -.03), C.clone().addScaledVector(d, .002)], t => .0305 - .002 * t, { raw: 1, sides: 24 }), 'hole'); b.push(face(C, d)); b.add(turn([[.029, -.004], [.029, .004], [.032, .006], [.037, .003], [.037, -.004]], 28), 'chrome', place3(0, 0, 0, HALF)); b.add(turn([[.0365, -.006], [0, -.006]], 24), 'hole', place3(0, 0, 0, HALF)); b.add(turn([[.0155, -.0055], [.017, -.004], [.0185, -.0055]], 22), 'steel', place3(0, 0, 0, HALF)); b.pop();
    const ring = (p, dd, r, w2, fin = 'steel') => { b.push(face(p, dd)); b.add(turn([[r, -w2], [r + .002, -w2 + .001], [r + .002, w2 - .001], [r, w2]], 28), fin, place3(0, 0, 0, HALF)); b.pop(); };
    const d0 = B.clone().sub(A).normalize(); ring(A.clone().addScaledVector(d0, .008), d0, .0225, .010); b.add(rbox(.012, .016, .018, .003), 'steel', place3(s * .178, .215, .20)); bolt(b, s * .185, .213, .20, .005, 'x', s); ring(B.clone().addScaledVector(d, .02), d, .0455, .0022, 'chrome'); ring(C.clone().addScaledVector(d, -.115), d, .0455, .0022, 'chrome');
    b.add(sweep([B.clone().addScaledVector(d, .06).add(V3(0, .046, 0)), C.clone().addScaledVector(d, -.14).add(V3(0, .0463, 0))], .0016, { raw: 1, sides: 6 }), 'brushed'); // weld seam
    const H = B.clone().lerp(C, .38); b.add(plate(hull([[0, 0, .016], [.02, .14, .013]], 18), .006, .0015, [circ(.008, .055, .008, 12), circ(.013, .092, .006, 12)], 1), 'black', place3(H.x - s * .052, H.y + .02, H.z, 0, HALF)); bolt(b, H.x - s * .046, H.y + .018, H.z, .007, 'x', s);
  });
  b.add(sweep([[-.17, .235, -.02], [.17, .235, -.02]], .015, { raw: 1 }), 'chrome');

  /* swing arm, axle, shocks */
  sym(s => {
    b.add(sweep([[s * .098, .372, .235], [s * .112, .352, .36], [s * .116, .330, .62]], .021, { seg: 14, sides: 14, sy: .68, cap: 1 }), 'black'); b.add(rbox(.016, .056, .11, .006), 'black', place3(s * .116, R, .67)); b.add(rbox(.004, .012, .052, .002, 1), 'hole', place3(s * .1245, R, .69));
    b.add(turn([[0, 0], [.021, 0], [.021, .003], [.012, .0032], [0, .0032]], 20), 'steel', place3(s * .124, R, .69, 0, 0, -s * HALF)); hexNut(b, .0145, .013, place3(s * .134, R, .69, 0, HALF)); b.add(sweep([[s * .116, R, .725], [s * .116, R, .755]], .0045, { raw: 1, cap: 1 }), 'steel'); hexNut(b, .008, .006, place3(s * .116, R, .735));
    b.add(turn([[0, 0], [.018, 0], [.020, .003], [.020, .008], [.010, .011], [0, .011]], 18), 'steel', place3(s * .12, .372, .235, 0, 0, -s * HALF));
    // shock with chrome spring and gold reservoir
    const A = V3(s * .152, .405, .625), B = V3(s * .146, .748, .555), D = B.clone().sub(A), l = D.length(), q = new THREE.Matrix4().compose(A, new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), D.clone().normalize()), V3(1, 1, 1)); b.push(q);
    for (const y of [0, l]) { b.add(turn([[.006, -.014], [.017, -.014], [.018, -.012], [.018, .012], [.017, .014], [.006, .014]], 18), 'black', onX(0, y)); hexNut(b, .010, .010, place3(s * .019, y, 0, 0, HALF), 'chrome'); } b.add(turn([[.012, .012], [.016, .02], [.016, .15], [.018, .152], [.018, .17], [.014, .172]], 20), 'black'); b.add(turn([[.008, .16], [.008, l - .05]], 14), 'chrome'); b.add(turn([[.012, l - .075], [.027, l - .072], [.029, l - .068], [.029, l - .056], [.020, l - .046], [.018, l - .012]], 22), 'black'); b.add(turn([[.017, .040], [.029, .042], [.029, .050], [.022, .055], [.02, .070]], 22), 'gold');
    const co = [], y0 = .054, y1 = l - .076; for (let i = 0; i <= 120; i++) { const t = i / 120, a = t * TAU * 8.5; co.push(V3(Math.cos(a) * .0245, lerp(y0, y1, t), Math.sin(a) * .0245)); } b.add(sweep(co, .0042, { raw: 1, sides: 6, cap: 1 }), scr ? 'black' : 'chrome');
    b.add(turn([[0, 0], [.013, 0], [.016, .003], [.016, .072], [.0135, .077], [0, .078]], 18), 'gold', place3(0, l - .125, .044)); b.add(turn([[.0163, .015], [.0163, .055]], 18), 'black', place3(0, l - .125, .044)); b.add(rbox(.014, .018, .04, .005), 'black', place3(0, l - .045, .026)); b.pop();
  });
  /* chain runs, guard, front sprocket */
  { const x = -.088, P0 = [.205, .372, .036], P1 = [.69, R, .0855], pts = [], add2 = (z, y) => pts.push([z, y]); const N = 34; for (let i = 0; i < N; i++) add2(lerp(P0[0], P1[0], i / N), lerp(P0[1] + P0[2], P1[1] + P1[2], i / N) - .006 * Math.sin(i / N * Math.PI)); for (let i = 0; i < 17; i++) { const a = HALF - i / 17 * Math.PI; add2(P1[0] + Math.cos(a) * P1[2], P1[1] + Math.sin(a) * P1[2]); } for (let i = 0; i <= N; i++) add2(lerp(P1[0], P0[0], i / N), lerp(P1[1] - P1[2], P0[1] - P0[2], i / N) - .012 * Math.sin(i / N * Math.PI));
    const link = hull([[-.0062, 0, .0055], [.0062, 0, .0055]], 6), inn = plate(link, .0016, 0), roll = turn([[.0042, -.0052], [.0042, .0052]], 6); let len = 0; const D = [0]; for (let i = 1; i < pts.length; i++) D.push(len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const at = d => { let i = 1; while (i < D.length - 1 && D[i] < d) i++; const t = (d - D[i - 1]) / (D[i] - D[i - 1]); return [lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t)]; }; const n = Math.round(len / .0125); for (let i = 0; i < n; i++) { const p = at(i / n * len), q = at((i + 1) / n * len), a = Math.atan2(q[1] - p[1], q[0] - p[0]), o = i % 2 ? .0072 : .0052; for (const k of [-1, 1]) b.add(inn, i % 2 ? 'steel' : 'brass', place3(x + k * o, (p[1] + q[1]) / 2, (p[0] + q[0]) / 2, -a, HALF, 0)); b.add(roll, 'steel', onX(x, p[1], p[0])); }
    b.add(orient(surf(20, 6, (u, v) => { const z = lerp(.31, .74, u), y = lerp(.432, .438, u) - sstep(.8, 1, u) * .05, q = (v - .5) * 2; return [x + q * .018, y - .014 * q * q * q * q, z]; }), () => [x, .3, .5]), 'black'); b.add(rbox(.003, .026, .40, .001, 1), 'black', place3(x - .018, .421, .515)); }

  /* rear sets */
  sym(s => {
    const z0 = scr ? .12 : .235, y0 = scr ? .315 : .325; b.add(plate(hull([[0, 0, .022], [.04, .075, .016], [-.045, .06, .014]], 18), .010, .003, [circ(0, .035, .010, 14), circ(.022, .045, .006, 10)], 2), 'alu', place3(s * .148, y0, z0, 0, HALF)); b.add(sweep([[s * .148, y0, z0], [s * .175, y0, z0]], .008, { raw: 1 }), 'steel');
    b.add(turn([[.0, 0], [.012, 0], ...Array.from({ length: 9 }, (_, i) => [[.0135, .004 + i * .0095], [.0135, .009 + i * .0095], [.0115, .0105 + i * .0095], [.0115, .0125 + i * .0095]]).flat(), [.014, .090], [.014, .096], [.011, .099], [0, .099]], 16), 'rubber', place3(s * .172, y0, z0, 0, 0, -s * HALF));
    if (s > 0) { b.add(sweep([[.158, y0 - .01, z0 + .02], [.17, y0 - .025, z0 - .06], [.185, y0 - .02, z0 - .13], [.21, y0 - .012, z0 - .155]], .0072, { sx: .7 }), 'alu'); b.add(rbox(.042, .008, .024, .003), 'steel', place3(.212, y0 - .008, z0 - .157)); b.add(turn([[0, 0], [.015, 0], [.016, .003], [.016, .035], [0, .037]], 16), 'black', place3(.142, y0 + .10, z0 + .01)); b.add(sweep([[.142, y0 + .10, z0 + .01], [.12, y0 + .11, z0 + .12], [.10, .39, .55], [.085, .40, .62]], .0035), 'rubber'); }
    else { b.add(sweep([[-.158, y0 - .012, z0 - .015], [-.172, y0 - .018, z0 - .08], [-.188, y0 - .004, z0 - .135]], .0065, { sx: .7 }), 'alu'); b.add(turn([[0, 0], [.008, 0], [.009, .003], [.009, .034], [.007, .037], [0, .037]], 12), 'rubber', place3(-.183, y0 - .003, z0 - .137, 0, 0, HALF)); b.add(sweep([[-.150, y0 + .012, z0 - .02], [-.146, y0 + .03, z0 - .10]], .0032, { raw: 1 }), 'steel'); }
  });
  b.add(plate(smooth([[-.006, -.02], [.02, -.02], [.03, .05], [.002, .09], [-.012, .05]], 20), .012, .003), 'alu', place3(.106, R + .04, .615, 0, HALF)); b.add(rbox(.036, .05, .062, .010), 'black', place3(.088, R + .10, .628, .5)); // rear caliper

  /* tank underside lip, seat, tail, side panels */
  b.dust = 0;
  if (scr) b.add(loft([[.15, .055, .852, .765, 2.4], [.20, .108, .845, .748, 2.8], [.40, .138, .836, .742, 3], [.66, .132, .846, .752, 3], [.86, .112, .858, .772, 2.8], [.915, .07, .846, .79, 2.4], [.925, .01, .825, .81, 2]], 36, 5), [0xffffff, .62, 0, 1], null, { key: 'quilt' });
  else { b.add(loft([[.15, .055, .852, .765, 2.4], [.20, .105, .838, .748, 2.7], [.32, .132, .820, .742, 2.9], [.46, .138, .824, .742, 3], [.58, .128, .852, .752, 2.8], [.63, .112, .872, .762, 2.6]], 36, 5), [0xffffff, .62, 0, 1], null, { key: 'quilt' });
    b.add(loft([[.585, .118, .868, .757, 2.6], [.60, .126, .902, .757, 2.5], [.66, .128, .930, .760, 2.4], [.76, .116, .925, .770, 2.3], [.87, .084, .890, .782, 2.2], [.945, .045, .855, .796, 2.1], [.972, .012, .832, .812, 2]], 32, 6), 'plain', null, pl); }
  // rebuild quilt coordinates across the top so the diamonds follow the seat
  for (const p of b.k.quilt) for (let i = 0; i < p.P.length / 3; i++) { const x = p.P[i * 3], y = p.P[i * 3 + 1], z = p.P[i * 3 + 2]; const side2 = Math.max(0, .80 - y); p.U[i * 2] = (x + Math.sign(x) * side2) / .062 + .5; p.U[i * 2 + 1] = z / .062; }
  const se = scr ? [.17, .90, .765] : [.17, .625, .762]; sym(s => { b.add(sweep(Array.from({ length: 24 }, (_, i) => { const t = i / 23, z = lerp(se[0], se[1], t); return V3(s * (scr ? lerp(.09, .1, t) + .042 * Math.sin(Math.min(1, t * 1.15) * Math.PI) : .092 + .046 * Math.sin(Math.min(1, t * 1.25) * HALF)), se[2] - .006, z); }), .0038, { raw: 1, sides: 7 }), [0x24262a, .5, 0, .5]); }); // piping
  sym(s => {
    const o = smooth(scr ? [[-.10, .745], [-.31, .735], [-.36, .66], [-.33, .53], [-.20, .505], [-.10, .56], [-.075, .66]] : [[-.095, .742], [-.33, .728], [-.375, .665], [-.315, .515], [-.19, .495], [-.10, .565], [-.075, .66]], 44); b.add(plate(o, .026, .011, null, 4), 'plain', place3(s * .127, 0, 0, 0, HALF), pl); b.add(plate(o, .004, .001, null, 1), 'rubber', place3(s * .113, 0, 0, 0, HALF)); bolt(b, s * .139, .695, .33, .007, 'x', s, 'chrome');
    b.add(decalGeo(.088, .088, 512, 256, 256, 256), 'black', place3(s * .1408, .645, .215, 0, s * HALF), DK);
  });
  b.dust = .8; guard(b, 'satin', {}, .356, .068, .35, 2.45, .022, .69, R); // rear mudguard, hidden under the seat
  sym(s => b.add(sweep([[s * .066, .60, .905], [s * .08, .70, .87], [s * .095, .772, .80]], .006), 'black'));
  // tail lamp, plate, rear indicators
  b.add(turn([[0, -.03], [.028, -.026], [.034, -.012], [.037, .004], [.037, .010], [.034, .012], [.032, .008]], 28), 'chrome', place3(0, .752, .945, HALF)); b.add(sweep([[0, .752, .92], [0, .765, .86], [0, .772, .80]], .010), 'black');
  b.add(plate(rrect(.19, .125, .008), .003, .001, null, 1), 'black', place3(0, .628, .992, -.22)); b.add(decalGeo(.182, .118, 8, 50, 240, 156), 'black', place3(0, .6284, .9945, -.22), DK); b.add(sweep([[0, .74, .92], [0, .70, .955], [0, .645, .972]], .007, { sx: 2.2 }), 'black'); sym(s => bolt(b, s * .07, .674, .986, .004, 'z', 1, 'chrome'));
  sym(s => { const w = s * .125, y = .705, z = .925; b.add(sweep([[s * .01, .715, .935], [w - s * .012, y, z]], .0055, { raw: 1 }), 'black'); lampBody(b, w, y, z, 1); });
}
/* bullet indicator; dir 1 faces back, -1 faces forward */
function lampBody(b, x, y, z, dir) { b.add(turn([[0, -.030], [.008, -.028], [.015, -.018], [.019, -.002], [.0195, .006], [.018, .008]], 20), 'black', place3(x, y, z, dir * HALF)); b.add(turn([[.0175, .006], [.0165, .014], [.010, .019], [0, .021]], 18), 'steel', place3(x, y, z, dir * HALF), { key: 'amber' }); }

/* ================= everything that turns with the bars ================= */
const FORK = place3(0, .985, -.476, .3908); // y runs up the fork legs, axle at y=-.7193
function steering(b, scr, D) {
  const sym = f => { f(-1); f(1); }, { gx, gy, gz, bh } = D; b.dust = .8;
  b.push(FORK);
  sym(s => {
    const x = s * .098; b.add(turn([[0, -.752], [.016, -.752], [.023, -.745], [.025, -.735], [.025, -.705], [.0275, -.685], [.0280, -.47], [.0315, -.455], [.0315, -.415], [.027, -.405], [.0, -.405]], 26), scr ? 'black' : 'alu', place3(x));
    if (scr) { const p = [[.030, -.42]]; for (let i = 0; i < 11; i++) { const y = -.41 + i * .0185, r = .0325 - i * .0006; p.push([r - .007, y], [r, y + .006], [r, y + .010], [r - .007, y + .0165]); } p.push([.024, -.20]); b.add(turn(p, 24), 'rubber', place3(x)); } else b.add(turn([[.027, -.408], [.0275, -.40], [.0265, -.392], [.0215, -.385]], 22), 'rubber', place3(x));
    b.add(turn([[.0205, -.40], [.0205, scr ? .010 : .046]], 26), 'chrome', place3(x));
    const y = scr ? .010 : .046; b.add(turn([[.0205, y - .002], [.0225, y], [.0225, y + .005], [.021, y + .0065], [.013, y + .0065]], 26), 'black', place3(x)); b.add(plate(circ(0, 0, .0125, 6), .008, .0015, null, 1), 'gold', place3(x, y + .009, 0, HALF)); b.add(turn([[0, 0], [.0045, 0], [.0045, .006], [.003, .007], [0, .007]], 10), 'steel', place3(x, y + .013, 0));
    b.add(rbox(.030, .050, .046, .009), scr ? 'black' : 'alu', place3(x, -.7193, 0)); bolt(b, x + s * .003, -.742, .023, .0045, 'z', 1); hexNut(b, .0135, .010, place3(s * .126, -.7193, 0, 0, HALF)); b.add(turn([[0, 0], [.017, 0], [.017, .004], [0, .004]], 18), 'steel', place3(s * .114, -.7193, 0, 0, 0, -s * HALF));
    b.add(rbox(.008, .02, .022, .003), 'steel', place3(s * .131, -.40, 0)); b.add(rbox(.004, .034, .020, .002, 1), [0xd9731a, .25, 0, 0], place3(s * .1285, -.43, .004)); // side reflector
  });
  b.add(sweep([[-.12, -.7193, 0], [.12, -.7193, 0]], .009, { raw: 1 }), 'steel');
  /* yokes: rounded outline that swells round the legs and the stem */
  const out = (k, r1, r2, nk) => { const T = [], B = []; for (let i = 0; i <= 44; i++) { const t = -Math.cos(i / 44 * Math.PI), x = t * (.098 + r1), a = Math.abs(x), c = k * (1 - sstep(0, .1, a)), q = Math.max(0, r1 * r1 - (a - .098) ** 2), w = Math.max(0, r2 * r2 - x * x), n = a < .1 ? nk : 0, d = Math.pow(Math.pow(q, 3) + Math.pow(w, 3) + Math.pow(n * n, 3), 1 / 6); T.push([x, c + d]); B.unshift([x, c - d]); } return T.concat(B.slice(1, -1)); };
  const yk = [0x767a82, .30, 1, .35], TOP = -.004; b.add(plate(out(.034, .036, .034, .019), .024, .0055, null, 3), yk, place3(0, TOP, 0, HALF)); b.add(plate(out(.034, .037, .034, .022), .034, .006, null, 2), 'black', place3(0, -.195, 0, HALF));
  sym(s => { b.add(plate(hull([[s * .034, .026, .0085], [s * .060, .013, .0075]], 20), .0012, .0004, null, 1), [0x16181b, .6, .4, .8], place3(0, TOP + .0121, 0, HALF)); for (const y of [TOP, -.195]) { b.add(rbox(.0016, .036, .016, .0004, 1), 'hole', place3(s * .098, y, .0295)); bolt(b, s * .116, y, .0245, .0052, 'x', s); } });
  b.add(turn([[0, 0], [.021, 0], [.021, .0025], [.017, .003], [0, .003]], 28), 'steel', place3(0, .008, .045)); b.add(plate(circ(0, 0, .0165, 6), .012, .002, null, 2), 'chrome', place3(0, .017, .045, HALF)); b.add(turn([[.007, .022], [.007, .024], [.0, .024]], 16), 'hole', place3(0, 0, .045));
  /* ignition barrel with key */
  b.add(turn([[.017, .006], [.017, .019], [.0155, .021], [.0125, .021], [.012, .0195], [0, .0195]], 26), 'black', place3(0, 0, .0)); b.add(turn([[.0165, .012], [.0178, .013], [.0178, .016], [.0165, .017]], 26), 'chrome'); b.add(decalGeo(.026, .026, 512, 0, 256, 256), 'black', place3(0, .0213, 0, -HALF), DK);
  b.add(rbox(.0022, .016, .008, .0008, 1), 'brass', place3(0, .027, 0, 0, .5)); b.add(rbox(.006, .020, .024, .0028), 'black', place3(0, .043, 0, 0, .5));
  /* caliper on the left leg */
  b.push(place3(-.072, -.612, .078, -.35)); b.add(rbox(.056, .092, .056, .013, 3), scr ? 'black' : 'dark'); b.add(rbox(.007, .094, .05, .002, 1), 'hole', place3(.006, 0, -.006)); for (const y of [-.02, .022]) { b.add(turn([[0, 0], [.0145, 0], [.0155, .002], [.0155, .006], [.0125, .008], [0, .007]], 20), 'brushed', place3(-.0275, y, 0, 0, 0, HALF)); } for (const y of [-.038, .038]) bolt(b, -.029, y, .012, .0055, 'x', -1); b.add(rbox(.02, .075, .036, .005), 'alu', place3(-.018, 0, -.036)); b.add(rbox(.014, .012, .012, .004), 'steel', place3(-.02, .05, .012)); b.pop();
  /* clip-on clamps (cafe) or risers (scrambler) */
  if (!scr) sym(s => { b.add(turn([[.0207, .012], [.030, .012], [.0315, .014], [.0315, .036], [.030, .038], [.0207, .038]], 28), 'alu', place3(s * .098)); b.add(rbox(.020, .022, .024, .005), 'alu', place3(s * .084, .025, .026)); b.add(rbox(.0204, .0225, .002, .0004, 1), 'hole', place3(s * .084, .025, .030)); bolt(b, s * .084, .025, .038, .0045, 'z', 1); b.add(rbox(.042, .024, .028, .008), 'alu', place3(s * .128, .025, .002)); });
  else sym(s => { b.add(turn([[.016, .008], [.0175, .010], [.015, .05], [.015, .054]], 22), 'alu', place3(s * .045, 0, .012)); b.add(rbox(.032, .042, .040, .010, 3), 'alu', place3(s * .045, .068, .012)); b.add(rbox(.0325, .0014, .0405, .0004, 1), 'hole', place3(s * .045, .072, .012)); for (const z of [-.003, .027]) bolt(b, s * .045, .089, z, .0045, 'y'); });
  b.pop();
  if (scr) guard(b, 'plain', { key: 'plain' }, .385, .064, .85, 2.5, .024, -.75, R); else guard(b, 'plain', { key: 'plain' }, .352, .062, .95, 2.62, .026, -.75, R);
  sym(s => { const r = scr ? .354 : .319; for (const a of scr ? [1.75] : [1.66, 2.26]) b.add(sweep([[s * .062, R + Math.sin(a) * r, -.75 - Math.cos(a) * r], [s * .070, lerp(R + Math.sin(a) * r, .55, .25), lerp(-.75 - Math.cos(a) * r, -.66, .25)], [s * .078, .55, -.66]], .0042, { raw: 1, sides: 8 }), 'chrome'); });
  /* lamp */
  b.dust = 0; b.push(place3(0, .9, -.615, -HALF)); b.add(turn([[0, -.090], [.022, -.088], [.05, -.077], [.074, -.052], [.086, -.018], [.0885, .012], [.0885, .022]], 44), 'black'); b.add(turn([[.0885, .016], [.0945, .018], [.0965, .024], [.0955, .034], [.091, .040], [.086, .040], [.084, .034]], 48), 'chrome'); b.pop();
  sym(s => { b.add(rbox(.008, .034, .10, .003), 'black', place3(s * .0965, .905, -.575)); b.add(turn([[.021, -.02], [.0255, -.018], [.0255, .018], [.021, .02]], 22), 'black', place3(s * .098, .902, -.51, .39)); bolt(b, s * .1, .9, -.615, .010, 'x', s, 'chrome');
    b.add(sweep([[s * .1, .862, -.565], [s * .150, .850, -.578]], .0055, { raw: 1 }), 'black'); lampBody(b, s * .160, .849, -.58, -1); });
  /* bar tubes */
  const I = (s, l) => [s * (gx + l * Math.cos(.27)), gy, gz + l * Math.sin(.27)]; // point on the grip axis
  if (scr) { b.add(sweep([I(-1, .09), I(-1, -.12), I(-1, -.17), [-.13, gy - .024, -.462], [-.08, 1.052, -.4885], [.08, 1.052, -.4885], [.13, gy - .024, -.462], I(1, -.17), I(1, -.12), I(1, .09)], .0112, { seg: 90, sides: 14 }), 'black'); b.add(sweep([[-.135, gy - .012, -.462], [.135, gy - .012, -.462]], .0055, { raw: 1 }), 'alu'); b.add(turn([[0, -.07], [.017, -.07], [.019, -.066], [.019, .066], [.017, .07], [0, .07]], 20), 'satin', onX(0, gy - .012, -.462)); }
  else sym(s => b.add(sweep([[s * .115, 1.007, -.466], [s * .135, 1.004, -.458], I(s, -.150), I(s, -.12), I(s, .09)], .0112, { seg: 40, sides: 14 }), 'black'));
  sym(s => {
    b.push(place3(s * gx, gy, gz, 0, -s * .27)); const X = v => s * v;
    const rib = [[.0112, -.056], [.024, -.056], [.0255, -.053], [.024, -.050], [.0172, -.048]]; for (let i = 0; i < 13; i++) { const x = -.045 + i * .0084; rib.push([.0165, x], [.0180, x + .0016], [.0180, x + .0056], [.0165, x + .0072]); } rib.push([.0172, .066], [.0205, .068], [.0205, .072], [.0112, .072]); b.add(turn(rib, 12), 'rubber', place3(0, 0, 0, 0, 0, -s * HALF));
    b.add(turn([[.0112, .073], [.0165, .073], [.0178, .0745], ...Array.from({ length: 5 }, (_, i) => [[.0178, .0775 + i * .004], [.0166, .0782 + i * .004], [.0166, .0798 + i * .004], [.0178, .0805 + i * .004]]).flat(), [.0178, .101], [.0165, .1035], [.0075, .1035], [.0065, .1], [0, .1]], 28), 'alu', place3(0, 0, 0, 0, 0, -s * HALF));
    /* switch block, in two halves with a visible joint */
    b.add(rbox(.050, .044, .046, .012, 3), 'satin', place3(X(-.0865), 0, .001)); b.add(rbox(.0508, .0012, .0468, .0005, 1), 'hole', place3(X(-.0865), -.004, .001)); b.add(turn([[.0118, -.114], [.0175, -.114], [.019, -.111], [.019, -.105]], 20), 'satin', place3(0, 0, 0, 0, 0, -s * HALF));
    b.push(place3(X(-.0865), .0165, .0165, .78)); // sloping face towards the rider
    if (s > 0) { b.add(rbox(.030, .006, .020, .002), 'hole', place3(0, .001, 0)); b.add(rbox(.025, .010, .015, .004, 3), 'red', place3(-.001, .005, 0, 0, 0, .14)); b.add(decalGeo(.010, .010, 768, 0, 256, 256), 'black', place3(-.001, .0104, 0, -HALF, 0, .14), DK); }
    else { b.add(rbox(.032, .005, .016, .002), 'hole', place3(0, .001, .0)); b.add(rbox(.011, .010, .011, .003, 3), [0x9a9da2, .4, 0, .2], place3(0, .006, 0)); b.add(decalGeo(.026, .026, 0, 256, 256, 256), 'black', place3(0, .0039, -.011, -HALF), DK); } b.pop();
    b.add(turn([[.0095, 0], [.0095, .002], [.0078, .0025], [.0078, .006], [.0065, .0075], [0, .0078]], 20), s > 0 ? 'black' : [0xb98c1c, .4, 0, .2], place3(X(-.080), -.010, .0235, HALF)); if (s > 0) b.add(decalGeo(.014, .014, 768, 256, 256, 256), 'black', place3(X(-.080), -.010, .0317), DK);
    if (s < 0) { b.add(rbox(.016, .010, .012, .004), [0x9a9da2, .4, 0, .2], place3(X(-.099), .021, -.010)); b.add(decalGeo(.011, .011, 256, 256, 256, 256), 'black', place3(X(-.080), .0223, -.008, -HALF), DK); }
    /* lever perch */
    b.add(turn([[.0114, -.137], [.018, -.137], [.0195, -.1355], [.0195, -.1175], [.018, -.116], [.0114, -.116]], 24), 'black', place3(0, 0, 0, 0, 0, -s * HALF)); b.add(rbox(.024, .022, .030, .006, 3), s > 0 ? 'alu' : 'black', place3(X(-.126), 0, -.027)); b.add(rbox(.046, .018, .020, .006, 3), s > 0 ? 'alu' : 'black', place3(X(-.112), 0, -.043)); b.add(turn([[0, -.013], [.0075, -.013], [.0075, -.0095], [.0055, -.009], [.0055, .009], [.0078, .0095], [.0078, .0125], [.0065, .0135], [0, .0135]], 14), 'chrome', place3(X(-.104), 0, -.046)); for (const y of [-.013, .013]) bolt(b, X(-.126), y, .0165, .0036, 'z', 1);
    if (s > 0) { // master cylinder and fluid bottle
      b.add(turn([[0, 0], [.0125, 0], [.014, .002], [.014, .050], [.012, .054], [0, .054]], 20), 'alu', place3(-.122, 0, -.043, 0, 0, HALF)); b.add(turn([[0, 0], [.010, 0], [.010, .006], [.007, .007], [.007, .012], [0, .012]], 6), 'steel', place3(-.176, 0, -.043, 0, 0, HALF));
      b.add(sweep([[-.136, .008, -.040], [-.136, .034, -.040]], .0075, { raw: 1 }), 'alu'); b.push(place3(-.136, .050, -.040, .06)); b.add(rbox(.052, .030, .042, .010, 3), [0x1b1c1e, .28, 0, .1]); b.add(rbox(.056, .0035, .046, .0015), 'rubber', place3(0, .0155, 0)); b.add(rbox(.058, .0095, .048, .0042, 3), 'satin', place3(0, .0215, 0)); b.add(decalGeo(.042, .021, 256, 70, 256, 118), 'black', place3(0, .0265, 0, -HALF), DK); for (const [q, z] of [[-.0235, -.0185], [.0235, .0185], [.0235, -.0185], [-.0235, .0185]]) bolt(b, q, .0262, z, .0027, 'y'); b.add(turn([[.0078, 0], [.0078, .0015], [.006, .002], [0, .0012]], 18), 'chrome', place3(.004, -.001, .021, HALF)); b.add(turn([[0, 0], [.0055, .0], [0, .0012]], 16), [0x9a5a12, .12, 0, 0], place3(.004, -.001, .0226, HALF)); b.pop(); }
    else b.add(turn([[0, 0], [.0095, 0], ...Array.from({ length: 4 }, (_, i) => [[.0098, .001 + i * .0024], [.0088, .0018 + i * .0024]]).flat(), [.0098, .011], [.006, .013], [.0055, .022], [.0, .022]], 14), 'brass', place3(.140, 0, -.046, 0, 0, -HALF));
    /* mirror base */
    b.add(turn([[.0114, -.163], [.0165, -.163], [.018, -.1615], [.018, -.1455], [.0165, -.144], [.0114, -.144]], 22), 'black', place3(0, 0, 0, 0, 0, -s * HALF)); b.add(turn([[0, .010], [.009, .012], [.009, .024], [.0065, .027], [0, .027]], 16), 'black', place3(X(-.1535), 0, -.004)); b.add(plate(circ(0, 0, .0095, 6), .007, .0012, null, 1), 'chrome', place3(X(-.1535), .030, -.004, HALF)); b.pop();
    const a = I(s, -.1535), M = [s * D.mx, D.my, D.mz]; b.add(sweep([[a[0], gy + .022, a[2] - .004], [a[0] + s * .002, gy + .062, a[2] - .008], [a[0] + s * .030, gy + .100, a[2] - .012], [s * (D.mx - .012), D.my - .085, D.mz - .008], [s * D.mx, D.my - .052, D.mz - .010]], .0062, { seg: 34, sides: 12, cap: 1 }), 'black');
    b.push(place3(M[0], M[1], M[2], -.12, -s * .24)); b.add(turn([[0, -.034], [.018, -.033], [.040, -.024], [.055, -.010], [.0612, .002], [.0618, .006], [.0605, .0088], [.0588, .0088], [.0582, .006]], 52), 'black', place3(0, 0, 0, HALF)); b.add(turn([[0, 0], [.0115, 0], [.0125, .002], [.0105, .016], [0, .019]], 16), 'black', place3(0, -.056, -.010)); b.pop();
  });
  /* cables and hose */
  const g2 = I(-1, -.148), g3 = I(1, -.09), g4 = I(1, -.188), up = bh * .5; const C = (p, r) => { b.add(sweep(p, r, { seg: 48, sides: 9 }), 'rubber'); };
  const c0 = [g2[0] + .028, gy, g2[2] - .052]; C([c0, [c0[0] + .02, gy + .012, c0[2] - .025], [-.085, gy + .012 - up * .3, -.560], [-.035, .955, -.565], [.015, .86, -.535], [.045, .74, -.42], [.06, .60, -.30]], .0042); b.add(sweep([c0, [c0[0] + .018, gy + .010, c0[2] - .022]], .0056, { raw: 1, cap: 1 }), 'steel');
  for (const k of [0, 1]) C([[g3[0] + k * .012, gy - .006 + k * .012, g3[2] - .022], [g3[0] - .03 + k * .012, gy + k * .010, g3[2] - .085], [.135, gy + .004 + k * .012 - up * .2, -.545], [.055, .955 + k * .008, -.572 + k * .01], [-.012 - k * .01, .86, -.540], [-.03, .74, -.40], [-.03, .70, -.2]], .0038);
  C([[g4[0] + .010, gy, g4[2] - .046], [g4[0] - .028, gy + .006, g4[2] - .075], [.055, .985 + up * .3, -.578], [-.02, .90, -.575], [-.085, .74, -.62], [-.125, .60, -.690], [-.108, .47, -.68], [-.098, .455, -.645]], .0052); b.add(turn([[0, -.007], [.0085, -.007], [.0085, .007], [0, .007]], 14), 'steel', place3(g4[0] + .010, gy, g4[2] - .046));
  C([[-.058, D.cy - .06, -.585], [-.066, .95, -.60], [-.075, .80, -.625], [-.10, .60, -.700], [-.08, .36, -.77]], .0032);
  /* clocks: cups, bezels, bracket, warning lamps */
  sym(s => {
    b.push(place3(s * .0585, D.cy, -.532, -.62)); const q = place3(0, 0, 0, HALF); b.add(turn([[0, -.076], [.020, -.075], [.030, -.068], [.040, -.054], [.050, -.034], [.0545, -.020], [.0552, .002]], 44), 'black', q);
    b.add(turn([[.0548, -.005], [.0585, -.0035], [.0600, .0], [.0600, .006], [.0580, .0100], [.0548, .0112], [.0528, .0100], [.0518, .0072]], 60), 'chrome', q); b.add(turn([[.0522, .0085], [.0512, .0012]], 48), 'satin', q); b.add(turn([[0, -.082], [.009, -.082], [.009, -.075]], 12), 'steel', q);
    b.add(new THREE.CircleGeometry(.0530, 40), 'black', place3(0, 0, .0085), { key: 'glass' }); b.pop();
    b.add(sweep([[s * .045, D.cy - .058, -.575], [s * .045, 1.0, -.555], [s * .05, .975, -.52]], .006, { sx: 1.8 }), 'black');
  });
  b.push(place3(0, D.cy - .036, -.503, -.62)); b.add(rbox(.030, .040, .020, .007, 3), 'satin', place3(0, .018, -.012)); b.add(rbox(.088, .020, .016, .0065, 3), 'satin', place3(0, -.018, -.004)); [[0x0f7a2c, -.031], [0x1c49b8, -.0105], [0xa31414, .0105], [0xc4760d, .031]].forEach(([c, x]) => { b.add(turn([[.0062, .003], [.0068, .0045], [.0062, .006], [.005, .006]], 18), 'chrome', place3(x, -.018, 0, HALF)); b.add(turn([[.0052, .0045], [.0035, .0065], [0, .0072]], 14), [c, .15, 0, 0], place3(x, -.018, 0, HALF)); }); b.pop();
}

/* ================= tank fittings ================= */
function tankParts(b) {
  const zu = (u, z) => { let a = 0, c = 1; for (let i = 0; i < 18; i++) { const m = (a + c) / 2; tankAt(u, m)[2] < z ? a = m : c = m; } return (a + c) / 2; }, sym = f => { f(-1); f(1); };
  const at = (u, z, off) => { const { p, n } = tankPoint(u, zu(u, z)); return p.addScaledVector(n, off); };
  b.add(orient(surf(56, 38, (u, v) => tankAt(u, v), true, (p, u) => [u, (p[2] - TZ[0]) / TZ[1]]), (x, y, z) => [0, .87, clamp(z, -.28, .14)]), 'black', null, { key: 'paint', keepUV: 1 });
  sym(s => {
    const U = k => s > 0 ? .25 + k : .75 - k; // rubber knee pad set in the recess
    const pad = surf(40, 10, (a, r) => { const t = a * TAU, e = 2 / 3.6, c = Math.sign(Math.cos(t)) * Math.pow(Math.abs(Math.cos(t)), e) * r, q = Math.sign(Math.sin(t)) * Math.pow(Math.abs(Math.sin(t)), e) * r, h = .0052 * (1 - Math.pow(r, 8)) + .0012 * Math.pow(Math.abs(Math.sin(q * 11)), .5) * (r < .85 ? 1 : 0) - .0004, p = at(U(q * .072 - .006), .045 + c * .080 - q * .010, h); return [p.x, p.y, p.z]; }, true); b.add(orient(pad, () => [0, .85, .05]), 'rubber');
    const bd = surf(20, 8, (a, c) => { const p = at(U(.056 + (c - .5) * -.062), -.165 + (a - .5) * .165 * -s, .0009); return [p.x, p.y, p.z]; }, false, (p, a, c) => [(a * 512) / 1024, 1 - (528 + c * 224) / 1024]); b.add(orient(bd, () => [0, .86, -.16]), 'black', null, DK); // name badge
  });
  /* filler cap */
  b.push(place3(0, 1.0045, -.165, .03)); b.add(turn([[.047, -.008], [.050, -.001], [.049, .0025], [.047, .0035], [.0405, .0038], [.0400, .0015], [.036, .0015]], 64), 'alu'); for (let i = 0; i < 8; i++) { const a = (i + .5) / 8 * TAU; bolt(b, Math.cos(a) * .0445, .0035, Math.sin(a) * .0445, .0025, 'y'); }
  const kn = []; for (let i = 0; i < 80; i++) { const a = i / 80 * TAU, r = i % 2 ? .0380 : .0368; kn.push([Math.cos(a) * r, Math.sin(a) * r]); } b.add(plate(kn, .010, .001, null, 1), 'alu', place3(0, .006, 0, HALF)); b.add(turn([[.0362, .010], [.0362, .0125], [.034, .0145], [.0300, .0148], [.0292, .0138], [.0275, .0138], [.0268, .0150], [.016, .0162], [0, .0165]], 60), 'brushed');
  b.add(turn([[.0118, .015], [.0118, .0185], [.0105, .0195], [.0088, .0195], [.0084, .0180], [0, .0180]], 30), 'chrome'); b.add(rbox(.0022, .0012, .0095, .0003, 1), 'hole', place3(0, .0181, 0)); b.add(turn([[.0, .0], [.003, 0], [.003, .003], [0, .0035]], 10), 'steel', place3(.0165, .0155, 0)); // lock
  b.add(rbox(.020, .008, .010, .003), 'alu', place3(0, .0065, -.040)); b.add(turn([[0, -.013], [.0032, -.013], [.0032, .013], [0, .013]], 10), 'steel', onX(0, .0095, -.0425)); b.add(rbox(.017, .0045, .010, .002), 'alu', place3(0, .0085, .039)); b.pop();
}

/* ================= rider ================= */
const SKIN = { glove: [0x4b3423, .60, 0, 1], jacket: [0x322b27, .62, 0, 1], jean: [0x46505f, .9, 0, 1], boot: [0x3a2718, .5, 0, 1] }, cache = {};
/* right hand closed round a bar on the x axis; thumb towards -x, wrist towards +z */
function handShape(h = .0045) {
  const pol = (d, r) => [Math.sin(d * Math.PI / 180) * r, Math.cos(d * Math.PI / 180) * r], F = [[-.0345, .0116, 1], [-.0125, .0121, 1.05], [.0095, .0117, 1], [.0305, .0104, .88]].map(([x, r, l], i) => {
    const K = pol(70, .0455 + (i === 1 ? .001 : i === 3 ? -.003 : 0)), P = pol(70 + 80 * l, .0400), D = pol(70 + 142 * l, .0312), T = pol(70 + 188 * l, .0296); return { x, r, j: [[x * 1.07, K[0], K[1] + (i === 3 ? .006 : i === 0 ? .002 : 0)], [x * 1.03, P[0], P[1]], [x, D[0], D[1]], [x * .98, T[0], T[1]]], w: [x * .60 + .006, .035 - Math.abs(i - 1.3) * .002, .090] }; });
  const f = (x, y, z) => {
    let d = 9; for (const q of F) { const [K, P, D, T] = q.j, r = q.r; let e = capsule(x, y, z, K, P, r * 1.10, r * 1.0); e = smin(e, capsule(x, y, z, P, D, r * 1.02, r * .95), .004); e = smin(e, capsule(x, y, z, D, T, r * .97, r * .90), .003);
      const kd = Math.hypot(x - P[0], y - P[1], z - P[2]); e += .0007 * Math.sin((y - z) * 1500) * Math.exp(-kd * kd / 1.4e-4); d = d > 8 ? e : smin(d, e, .0035); }
    let p = 9; for (const q of F) { const e = capsule(x, y, z, q.j[0], q.w, q.r * 1.12, .0185); p = p > 8 ? e : smin(p, e, .016); }
    p = smin(p, capsule(x, y, z, [-.020, .026, .052], [.028, .025, .050], .0165), .014); d = smin(d, p, .009);
    let t = capsule(x, y, z, [-.014, .028, .066], [-.0445, .012, .040], .0185, .0142); t = smin(t, capsule(x, y, z, [-.0445, .012, .040], [-.0475, -.013, .0275], .0142, .0125), .006); t = smin(t, capsule(x, y, z, [-.0475, -.013, .0275], [-.0425, -.0285, .0055], .0126, .0108), .004); d = smin(d, t, .012);
    d = smin(d, capsule(x, y * .92 + .003, z, [.004, .035, .088], [.013, .036, .14], .0275, .0315), .018);
    if (z > .070) { d -= .0012 * Math.sin(z * 620 + Math.sin(x * 90) * 1.2) * sstep(.070, .082, z) * sstep(.104, .094, z); const e = (z - .117) / .0105; d -= .0022 * Math.exp(-Math.pow(e, 6)); } // wrist creases, then the strap
    if (y > .02) { const e = (z - .046 - x * x * 5) / .0017; d += .0011 * Math.exp(-e * e); } return d; // seam behind the knuckles
  };
  const tint = (x, y, z, ny) => { let t = .92 + .22 * (fbm(x * 60 + 9, y * 60 + z * 60 + 9, 3) - .5); for (const q of F) { const k = q.j[0], a = Math.hypot(x - k[0], y - k[1] - .008, z - k[2]); t += .30 * Math.exp(-a * a / 7e-5); const b2 = q.j[1], c = Math.hypot(x - b2[0], y - b2[1], z - b2[2] + .008); t += .22 * Math.exp(-c * c / 6e-5); } if (y > .02) { const e = (z - .046 - x * x * 5) / .0024; t *= 1 - .55 * Math.exp(-e * e); } if (Math.abs(z - .117) < .0105) t *= .62; if (ny < -.3) t *= .8; return t; };
  return { f, F, geo: field(f, [-.080, -.050, -.060], [.075, .085, .145], h, tint) };
}
/* thread dashes laid on the skin of a distance field */
function stitches(b, f, pts, m, fin, r = .00055, dash = .0030, gap = .0022) {
  const c = new THREE.CatmullRomCurve3(pts.map(p => V3(...p))), n = Math.floor(c.getLength() / (dash + gap)), e = .0008, pr = p => { for (let i = 0; i < 6; i++) { const d = f(p.x, p.y, p.z), g = V3(f(p.x + e, p.y, p.z) - d, f(p.x, p.y + e, p.z) - d, f(p.x, p.y, p.z + e) - d).divideScalar(e); p.addScaledVector(g, -(d - .0003) / Math.max(.2, g.lengthSq())); } return p; };
  for (let i = 0; i < n; i++) { const t = i / n, u = t + dash / (dash + gap) / n; b.add(sweep([pr(c.getPointAt(t)), pr(c.getPointAt(Math.min(1, u)))], r, { raw: 1, sides: 4 }), fin, m); }
}
/* jacket sleeve: y from -L/2 to L/2. The forearm has a cuff at the bottom; every other end is closed by a dome so joints never show a hole */
function sleeve(L, r0, r1, seed, cuff) {
  const crease = (a, y) => { const n = noise(a / TAU * 4 + y * 12 + seed, y * 34 + seed * 3, 0, 0), q = 1 - Math.abs(2 * n - 1); return q * q; };
  const rad = (a, v) => { const y = v * L, k = .0115 * (sstep(.40, .92, v) + (cuff ? sstep(.34, .14, v) * sstep(.075, .11, v) * .75 : sstep(.4, 0, v)) + .24), w = a / TAU, q = lerp(crease(a, y), crease(a - TAU, y), sstep(.85, 1, w)); let r = lerp(r0, r1, Math.pow(v, .85)) + k * (q - .4) + .002 * Math.sin(a * 2 + y * 20); if (cuff) { const e = (v - .035) / .030; r += .0022 * Math.exp(-Math.pow(e, 8)); r -= .0012 * Math.exp(-Math.pow((v - .072) / .006, 2)); } return r; };
  const lo = cuff ? .06 : .14, hi = .86, P = (a, v) => { const y = clamp((v - lo) / (hi - lo), 0, 1), r = rad(a, y), t = v > hi ? (v - hi) / (1 - hi) : v < lo ? (v - lo) / lo : 0, c = Math.cos(t * HALF); if (cuff && t < 0) { const q = r * (1 + t * .34); return [Math.cos(a) * q, -L / 2 + .014 * t * t - .004 * Math.sin(-t * Math.PI), Math.sin(a) * q]; } return [Math.cos(a) * r * c, (y - .5) * L + Math.sin(t * HALF) * r * .92, Math.sin(a) * r * c]; }; // the cuff edge rolls in to meet the glove
  const g = orient(surf(cuff ? 40 : 30, cuff ? 44 : 26, (u, v) => P(u * TAU, v), true), (x, y, z) => [0, clamp(y, -L / 2, L / 2), 0]); return { g, P: (a, y) => V3(...P(a, lo + y * (hi - lo))) };
}
function riderParts() { // built once and shared by both motorcycles
  if (cache.r) return cache.r; const LA = .32, arm = s => {
    const lo = new Bag(), up = new Bag(), S = sleeve(LA, .0405, .058, 3 + s, true), T = sleeve(LA, .0585, .072, 11 + s, false), fj = SKIN.jacket, leather = { key: 'leather', uv: 7 }; lo.add(S.g, fj, null, leather); up.add(T.g, fj, null, leather);
    const line = (Q, a, y0, y1, off, n) => Array.from({ length: n }, (_, i) => { const y = lerp(y0, y1, i / (n - 1)), p = Q.P(a, y), l = Math.hypot(p.x, p.z), k = (l + off) / l; return V3(p.x * k, p.y, p.z * k); });
    const zipA = Math.atan2(-.80, -s * .60) + TAU, seamA = Math.atan2(-.45, s * .9) + TAU; // zip and seam on the sides the rider sees
    lo.add(sweep(line(S, zipA, .02, .52, .0006, 20), .0040, { raw: 1, sides: 8, sx: .25, up: V3(Math.cos(zipA), 0, Math.sin(zipA)) }), [0x0d0d0e, .9, 0, 0]);
    const z = line(S, zipA, .03, .50, .0014, 58); z.forEach((p, i) => { const o = i % 2 ? .0008 : -.0008; lo.add(rbox(.0024, .0013, .0014, 0, 0), [0x8a7040, .35, 1, 0], place3(p.x - Math.sin(zipA) * o, p.y, p.z + Math.cos(zipA) * o, 0, -zipA + HALF)); }); const zp = z[8]; lo.add(rbox(.0055, .013, .0035, .0015), 'steel', place3(zp.x, zp.y, zp.z, 0, -zipA + HALF)); lo.add(rbox(.0040, .022, .0014, .0006, 1), 'steel', place3(zp.x * 1.04, zp.y - .013, zp.z * 1.04, 0, -zipA + HALF));
    for (const a of [seamA, zipA + .14, zipA - .14]) { const p = line(S, a, .10, .86, .0002, 150); for (let i = 0; i < 148; i += 3) lo.add(sweep([p[i], p[i + 2].clone().lerp(p[i + 1], .4)], .0006, { raw: 1, sides: 4 }), [0x4a4542, .8, 0, 0]); }
    for (const y of [.068, .012]) { const p = Array.from({ length: 121 }, (_, i) => { const q = S.P(i / 120 * TAU, y); q.x *= 1.004; q.z *= 1.004; return q; }); for (let i = 0; i < 120; i += 2) lo.add(sweep([p[i], p[i].clone().lerp(p[i + 1], 1.1)], .0006, { raw: 1, sides: 4 }), [0x4a4542, .8, 0, 0]); }
    return { lo, up };
  };
  /* gloves */
  const H = handShape(), far = handShape(.0075), gl = (m, q) => { const b = new Bag(), th = [0x9a7f58, .8, 0, 0]; b.add((q ? far : H).geo, SKIN.glove, m, { key: 'leather', uv: 11 }); if (q) return b; const arc = z => Array.from({ length: 9 }, (_, i) => { const x = -.036 + i * .0092; return [x, .058, z + x * x * 5]; }); stitches(b, H.f, arc(.0495), m, th); stitches(b, H.f, arc(.0425), m, th);
    for (const z of [.108, .126]) stitches(b, H.f, Array.from({ length: 11 }, (_, i) => { const a = -.5 + i / 10 * (Math.PI + 1); return [.011 - Math.cos(a) * .04, .036 + Math.sin(a) * .04, z]; }), m, th); for (const q of H.F) { const [K, P] = q.j; stitches(b, H.f, [0, .33, .66, 1].map(t => [lerp(K[0], P[0], .15 + t * .7) - q.r * .62, lerp(K[1], P[1], .15 + t * .7) + .012, lerp(K[2], P[2], .15 + t * .7) - .010]), m, th, .0005, .0026, .002); }
    b.add(rbox(.012, .0035, .015, .0015), 'steel', m.clone().multiply(place3(.012, .0705, .117))); return b; };
  /* whole body for the chase view, in bike space */
  const fold = (x, y, z, k) => { const n = noise(x * k + 20, y * k * 1.7 + 20, 0, 0) * .5 + noise(z * k + 40 + y * k * .5, x * k * .7 + 7, 0, 0) * .5, q = 1 - Math.abs(2 * n - 1); return q * q; };
  const up = (y, z) => (y - .90) * .80 - (z - .43) * .6; // distance up the back
  /* weight a little to the right, right shoulder lower, back rounded */
  const jk = (x1, y1, z) => { const h = sstep(.92, 1.34, y1), x0 = x1 - .022 * h, y = y1 + x0 * .11 * h, x = Math.abs(x0); let d = capsule(x, y, z, [0, .955, .395], [.062, .955, .395], .112, .106); d = smin(d, capsule(x, y, z, [0, 1.07, .345], [.052, 1.07, .345], .108, .098), .05); d = smin(d, capsule(x, y, z, [0, 1.19, .252], [.086, 1.195, .240], .114, .106), .05); d = smin(d, capsule(x, y, z, [.05, 1.305, .145], [.168, 1.280, .135], .066, .067), .05); d = smin(d, capsule(x, y, z, [0, 1.32, .125], [0, 1.390, .060], .060, .057), .022); const t = up(y, z);
    d -= .020 * (fold(x0, y, z, 13) - .35) * (1 - .45 * sstep(.20, .36, t)); d -= .007 * Math.sin(t * 95 + x0 * 14 + 3 * noise(x0 * 12 + 9, t * 14 + 9, 0, 0)) * sstep(.05, .09, t) * sstep(.24, .12, t) * (.4 + 6 * x); d -= .004 * Math.exp(-Math.pow((t - .025) / .022, 6)); d += .004 * Math.exp(-Math.pow((t - .052) / .006, 2)); d += .003 * Math.exp(-Math.pow((t - .33 + x * .10) / .005, 2)) + .0025 * Math.exp(-Math.pow(x / .004, 2)) * (t < .33 ? 1 : 0); return Math.max(d, -(t + .005)); };
  const jt = (x, y, z) => { const t = up(y, z), l = Math.min(Math.abs(t - .33 + Math.abs(x) * .10), t < .33 ? Math.abs(x) : 9, Math.abs(t - .052)); return (.62 + .55 * fold(x - .022 * sstep(.92, 1.34, y), y + x * .11 * sstep(.92, 1.34, y), z, 13) + .4 * (fbm(x * 14 + 9, y * 14 + z * 9 + 9, 3) - .5)) * (1 - .5 * Math.exp(-Math.pow(l / .006, 2))); };
  const lg = (x0, y, z) => { const x = Math.abs(x0); let d = capsule(x, y, z, [.0, .905, .405], [.075, .900, .400], .100, .100); d = smin(d, capsule(x, y, z, [.09, .895, .385], [.208, .730, .0], .088, .064), .03); d = smin(d, capsule(x, y, z, [.208, .730, .0], [.200, .435, .225], .063, .052), .018); const kn = Math.hypot(x - .205, y - .70, z - .03), an = Math.abs(y - .47); return d - .0085 * (fold(x0, y, z, 16) - .35) * (.35 + 1.2 * Math.exp(-kn * kn / .016) + .8 * Math.exp(-an * an / .004)); };
  const bt = (x0, y, z) => { const x = Math.abs(x0); let d = capsule(x, y, z, [.200, .386, .262], [.205, .374, .110], .037, .037); d = smin(d, capsule(x, y, z, [.205, .374, .110], [.206, .371, .045], .037, .030), .02); d = smin(d, capsule(x, y, z, [.200, .405, .245], [.200, .515, .168], .042, .050), .03); return Math.max(d, .346 - y); };
  cache.shape = { jk, lg }; const body = new Bag(), leather = { key: 'leather', uv: 5 }; body.add(field(jk, [-.27, .84, 0], [.27, 1.47, .56], .0155, jt), SKIN.jacket, null, leather); body.add(field(lg, [-.30, .42, -.09], [.30, 1.02, .54], .0165, (x, y, z) => .8 + .5 * (fbm(x * 9 + 5, y * 9 + z * 7 + 5, 3) - .5) + (z < .05 && y > .6 ? .25 : 0)), SKIN.jean, null, { key: 'cloth', uv: 3 });
  body.add(field(bt, [-.27, .335, -.01], [.27, .58, .33], .0125, (x, y) => y < .356 ? .3 : .9), SKIN.boot, null, leather); for (const s of [-1, 1]) { body.add(plate(hull([[-.262, 0, .036], [-.11, 0, .042], [-.046, 0, .032]], 18).map(p => [p[1], -p[0]]), .014, .004, null, 1), 'rubber', place3(s * .204, .343, 0, HALF)); body.add(rbox(.03, .024, .030, .005), 'rubber', place3(s * .2, .335, .272)); }
  /* full-face helmet, a little chin-down */
  body.push(place3(.026, 1.458, -.028, .16, -.20, -.07)); /* looking a little into the bend */ const hs = (x, y, z) => { const e = Math.hypot(x / .130, y / .146, (z - .008) / .158), k = (e - 1) * .13; const d = smin(k, capsule(Math.abs(x), y, z, [0, -.078, -.105], [.062, -.074, -.062], .052, .050), .05); return Math.max(d, -(y + .128)); };
  const skin = (az, el, off) => { const c = Math.cos(el), d = [Math.sin(az) * c, Math.sin(el), -Math.cos(az) * c]; let lo = .05, hi = .26; for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; hs(d[0] * m, d[1] * m, d[2] * m) < 0 ? lo = m : hi = m; } return [d[0] * (lo + off), d[1] * (lo + off), d[2] * (lo + off)]; }, mid = () => [0, 0, 0]; // march out to the shell
  body.add(orient(surf(44, 30, (u, v) => skin((u - .5) * TAU, lerp(-1.25, HALF, v), 0), true), mid), [0xd9d0ba, .14, 0, 0]);
  const over = (g, f) => body.add(orient(g, mid), f), band = (x, w, off, f) => over(surf(2, 34, (u, v) => { const a = lerp(.42, 3.35, v), y = Math.sin(a), z = -Math.cos(a), X = x + (u - .5) * w; return skin(Math.atan2(X, -z), Math.atan2(y, Math.hypot(X, z)), off); }), f);
  band(0, .30, .0012, [0x12382b, .14, 0, 0]); for (const s of [-1, 1]) band(s * .20, .035, .0012, [0x12382b, .14, 0, 0]);
  over(surf(36, 10, (u, v) => { const a = (u - .5) * 2.7; return skin(a, lerp(-.30 + .05 * Math.cos(a), .36 - .05 * a * a, v), .0045); }), [0x0a0d13, .05, .2, 0]); over(surf(36, 1, (u, v) => { const a = (u - .5) * 2.8; return skin(a, .385 - .05 * a * a + v * .03, .003); }), 'rubber'); over(surf(36, 1, (u, v) => { const a = (u - .5) * 2.8; return skin(a, -.345 + .05 * Math.cos(a) + v * .035, .003); }), 'rubber');
  /* moulded seam, crown and rear vents, rear lip */
  const patch = (az, el, w, h, off, f, tilt = 0) => over(surf(8, 4, (u, v) => { const a = (u - .5) * 2, b = (v - .5) * 2, q = Math.sqrt(1 - .75 * a * a); return skin(az + a * w, el + b * h * q + a * tilt, off); }), f), SLOT = [0x08090a, .7, 0, 0], RIM = [0x2a2c2f, .4, .2, 0];
  for (const s of [-1, 1]) { patch(Math.PI + s * .62, .62, .20, .075, .0035, RIM, -s * .10); patch(Math.PI + s * .62, .62, .15, .040, .0050, SLOT, -s * .075); patch(s * .42, 1.02, .22, .050, .0035, RIM, s * .05); patch(s * .42, 1.02, .17, .026, .0050, SLOT, s * .04); }
  over(surf(60, 1, (u, v) => skin(lerp(1.42, TAU - 1.42, u), -.30 + .10 * Math.cos((u - .5) * TAU) + v * .018, .0012)), SLOT); over(surf(30, 3, (u, v) => skin(Math.PI + (u - .5) * 1.7, -.62 + v * .10, .007 * Math.sin(v * Math.PI) + .001)), RIM); patch(Math.PI, -.40, .20, .055, .0016, [0x9a9da2, .5, .3, 0]);
  for (const s of [-1, 1]) body.add(turn([[0, 0], [.020, 0], [.020, .005], [.017, .007], [0, .007]], 24), 'black', place3(s * .131, .004, .012, 0, 0, -s * HALF)); body.add(turn([[.07, -.15], [.088, -.140], [.104, -.134], [.10, -.128]], 30), 'rubber', place3(0, 0, .01)); body.pop();
  return cache.r = { arms: [arm(-1), arm(1)], gl, body, LA };
}

/* ================= shadow stand-ins =================
   Only these plain shapes are drawn into the shadow map; on screen they are invisible. */
const ghost = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const joinGhost = list => { const b = new Bag(); for (const [g, m] of list) b.add(g, 'black', m); const o = new THREE.Group(); b.build(o, { metal: ghost }); return o.children[0]; };
function bodyGhost() { if (!cache.ghost) { const q = cache.shape; cache.ghost = joinGhost([[field(q.jk, [-.27, .84, 0], [.27, 1.47, .56], .04)], [field(q.lg, [-.30, .42, -.09], [.30, 1.02, .54], .035)], ...[-1, 1].map(s => [new THREE.BoxGeometry(.07, .08, .27), place3(s * .203, .372, .14)]), [new THREE.SphereGeometry(.145, 14, 10), place3(.026, 1.458, -.028, 0, 0, 0, .95, 1, 1.1)]]).geometry; cache.ghost.userData.keep = true; } const m = new THREE.Mesh(cache.ghost, ghost); m.castShadow = true; return m; }
/* ================= the motorcycle ================= */
const Y1 = new THREE.Vector3(0, 1, 0), tA = V3(), tB = V3(), tC = V3(), tD = V3(), tM = new THREE.Matrix4();
const shared = () => cache.g = cache.g || {}; // rider meshes survive a change of motorcycle
class Bike {
  constructor(spec, paint) {
    this.spec = spec; const scr = spec.scr, root = this.root = new THREE.Group(), body = this.body = new THREE.Group(), st = this.steer = new THREE.Group(), M = BikeKit.mats(), num = spec.name.split(' ').pop(); BikeKit.badge(num); root.userData.bike = true; root.add(body);
    this.paintMat = new THREE.MeshPhysicalMaterial({ roughness: .30, metalness: .12, clearcoat: 1, clearcoatRoughness: .04 }); this.plainMat = this.paintMat.clone(); this.setPaint(paint);
    const mats = Object.assign({}, M, { spokes: M.metal, paint: this.paintMat, plain: this.plainMat });
    /* moving groups: the bars turn about a raked stem; G is bike space again, but turns with the bars */
    const rake = .42, HY = .93, HZ = -.44, piv = new THREE.Group(), un = new THREE.Group(), G = this.bar = new THREE.Group(); piv.position.set(0, HY, HZ); piv.rotation.x = rake; body.add(piv); piv.add(st); un.rotation.x = -rake; st.add(un); G.position.set(0, -HY, -HZ); un.add(G);
    const bh = spec.bar, gx = scr ? .345 : .305, gy = .985 + bh, gz = -.385, D = { gx, gy, gz, bh, mx: gx - .018, my: gy + .195, mz: gz - .045, cy: 1.075 + bh * .35 }; this.grip = [V3(-gx, gy, gz), V3(gx, gy, gz)];
    const hand = s => place3(s * gx, gy, gz, 0, -s * .27, 0, s, 1, 1), rp = riderParts(); this.rear = new THREE.Group(); this.rear.position.set(0, R, .69); body.add(this.rear); this.front = new THREE.Group(); this.front.position.set(0, R, -.75); G.add(this.front);
    /* two levels of detail. 0: garage and cockpit, 1: chase view (and the front wheel seen from the saddle) */
    this.set = [null, null]; this.makeSet = q => {
      if (this.set[q]) return this.set[q]; const rw = new Bag(0, R, .69), fw = new Bag(0, R, -.75), cb = new Bag(), tb = new Bag(), gb = new Bag(), hb = new Bag();
      fine = q ? .455 : .62; chassis(cb, scr); fine = q ? .455 : .74; wheel(rw, false, scr); wheel(fw, true, scr); fine = q ? .5 : 1; tankParts(tb); fine = q ? .47 : .86; steering(gb, scr, D); for (const s of [-1, 1]) { const g = rp.gl(hand(s), q); for (const k in g.k) (hb.k[k] = hb.k[k] || []).push(...g.k[k]); } fine = 1;
      const all = [rw, fw, cb, tb, gb]; bakeShade(all); bakeShade([...all, hb], [hb]); const S = this.set[q] = {}, put = (n, b, p) => { S[n] = new THREE.Group(); p.add(S[n]); b.build(S[n], mats, false); }; put('rear', rw, this.rear); put('front', fw, this.front); put('chassis', cb, body); put('tank', tb, body); put('steer', gb, G); put('gloves', hb, G);
      for (const w of [S.rear, S.front]) this.spokes.push(w.children.find(o => o.name === 'spokes')); return S;
    }; this.spokes = []; this.makeSet(0); this.makeSet(1); // both now, so changing the camera never stalls
    this.hands = [-1, 1].map(s => { const h = new THREE.Group(); h.position.set(s * gx, gy, gz); h.rotation.y = -s * .27; G.add(h); return h; });
    /* at speed the spokes give way to a soft streaked disc */
    const bl = canvasTex(256, 256, g => { g.translate(128, 128); for (let i = 0; i < 40; i++) { const r = 34 + i * 2.36; g.strokeStyle = `rgba(200,203,206,${.95 - i * .012})`; g.lineWidth = 2.6; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke(); } });
    this.blurM = new THREE.MeshStandardMaterial({ map: bl, transparent: true, opacity: 0, roughness: .45, metalness: .5, depthWrite: false, side: THREE.DoubleSide }); this.blur = [[body, .69, .222], [G, -.75, .235]].map(([p, z, r]) => { const o = new THREE.Mesh(new THREE.CircleGeometry(r - .012, 40), this.blurM); o.position.set(0, R, z); o.rotation.y = HALF; o.visible = false; p.add(o); return o; });
    /* side stand */
    const sb = new Bag(); sb.add(sweep([[-.115, .255, .10], [-.185, .13, .135], [-.262, .012, .185]], t => .0115 - .002 * t, { sides: 12 }), 'black'); sb.add(plate(hull([[0, 0, .017], [.03, .004, .012]], 14), .006, .002, null, 1), 'black', place3(-.268, .006, .19, HALF)); sb.add(sweep([[-.12, .30, .13], [-.17, .165, .13]], .005, { raw: 1 }), 'steel'); this.stand = new THREE.Group(); body.add(this.stand); sb.build(this.stand, mats, false);
    /* levers swing on their pivots */
    [-1, 1].forEach(s => { const o = this.hands[s < 0 ? 0 : 1], lv = new THREE.Group(), b = new Bag(); lv.position.set(-s * .104, 0, -.046); b.add(sweep([[-s * .004, 0, 0], [s * .020, 0, -.013], [s * .055, .001, -.024], [s * .105, -.001, -.022], [s * .150, -.003, -.010], [s * .166, -.003, -.004]], t => .0062 - .0016 * Math.sin(t * Math.PI) + (t > .9 ? .0028 * sstep(.9, .97, t) : 0), { seg: 36, sides: 12, sx: 1.25, sy: .72, cap: 2 }), 'alu'); b.add(turn([[.0, -.0085], [.011, -.0085], [.0122, -.007], [.0122, .007], [.011, .0085], [0, .0085]], 18), 'alu'); b.build(lv, mats, false); const pl = new THREE.Group(); pl.position.set(s * gx, gy, gz); pl.rotation.y = -s * .27; pl.add(lv); G.add(pl); if (s > 0) this.lever = lv; else this.clutch = lv; });
    /* mirror glass: the game swaps in its live picture, so the left glass maps to one half of it and the right to the other */
    this.glass = []; for (const s of [-1, 1]) { const mh = new THREE.Group(); mh.position.set(s * D.mx, D.my, D.mz); mh.rotation.set(-.12, -s * .24, 0); G.add(mh); const cg = new THREE.CircleGeometry(.0586, 48), uv = cg.attributes.uv; for (let i = 0; i < uv.count; i++) { const x = uv.getX(i); uv.setX(i, s < 0 ? 1 - .5 * x : .5 - .5 * x); } const gl = add(mh, cg, M.amber, 0, 0, .0066); gl.castShadow = false; this.glass.push(gl); }
    /* clock faces and needles */
    this.needle = []; this.dials = []; const nm = mat(0xff6a3c, .5, 0, { emissive: 0xff4a22, emissiveIntensity: .35 });
    [[-1, dial('km/h', 200, 40)], [1, dial('rpm x1000', 9, 1, 7.5, num)]].forEach(([s, t]) => {
      const o = new THREE.Group(); o.position.set(s * .0585, D.cy, -.532); o.rotation.x = -.62; G.add(o); const dm = new THREE.MeshStandardMaterial({ map: t, roughness: .9, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .12, envMapIntensity: .3 }); this.dials.push(dm); add(o, new THREE.CircleGeometry(.0513, 56), dm, 0, 0, .0014).castShadow = false;
      const n = new THREE.Group(); n.position.z = .0036; const sh = new THREE.Shape([[-.013, -.0016], [.030, -.0011], [.0435, -.0004], [.0435, .0004], [.030, .0011], [-.013, .0016]].map(p => new THREE.Vector2(...p))); n.add(new THREE.Mesh(new THREE.ShapeGeometry(sh), nm)); const hub = new Bag(); hub.add(turn([[0, 0], [.0062, 0], [.0062, .0018], [.005, .0026], [0, .0028]], 22), 'black', place3(0, 0, -.0006, HALF)); hub.build(n, mats, false); o.add(n); this.needle.push(n);
    });
    /* lamps */
    const lt = canvasTex(512, 512, (g, w) => { const c = w / 2, r = g.createRadialGradient(c, c, 10, c, c, c); r.addColorStop(0, '#fffdf4'); r.addColorStop(.16, '#fff8e6'); r.addColorStop(.3, '#b9bcbf'); r.addColorStop(.62, '#7f868d'); r.addColorStop(.86, '#c9ced2'); r.addColorStop(1, '#4b5054'); g.fillStyle = r; g.fillRect(0, 0, w, w); for (let i = 0; i < 26; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,.16)' : 'rgba(20,26,34,.20)'; g.fillRect(i * w / 26, 0, w / 26, w); } g.strokeStyle = 'rgba(20,26,34,.35)'; g.lineWidth = 4; for (const y of [.3, .72]) { g.beginPath(); g.moveTo(0, w * y); g.lineTo(w, w * y); g.stroke(); } });
    this.lens = mat(0xffffff, .08, .1, { map: lt, emissive: 0xfff2d8, emissiveMap: lt, emissiveIntensity: .9 }); const lg = turn([[.086, .032], [.076, .041], [.056, .049], [.030, .054], [0, .056]], 44), P = lg.attributes.position, U = []; for (let i = 0; i < P.count; i++) U.push(.5 + P.getX(i) / .174, .5 + P.getZ(i) / .174); lg.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); for (let i = 0, I = lg.index.array; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; } this.lens.side = THREE.DoubleSide; add(G, lg, this.lens, 0, .9, -.615, -HALF).castShadow = false;
    this.tailMat = mat(0x9c0d0d, .18, 0, { emissive: 0xff1a10, emissiveIntensity: .5, side: THREE.DoubleSide }); const tl = [[.0325, .009], [.031, .014]]; for (let i = 0; i < 7; i++) { const r = .029 - i * .004; tl.push([r, .0165 + i * .0009], [Math.max(0, r - .0028), .0152 + i * .0010]); } tl.push([0, .0225]); add(body, turn(tl, 32), this.tailMat, 0, .752, .945, HALF).castShadow = false;
    this.shade(body, G, scr, D); this.rider(rp, mats);
    this.lamp = new THREE.SpotLight(0xffecc8, 0, 110, .55, 1, .75); this.lamp.position.set(0, .92, -.75); this.lamp.target.position.set(0, -.2, -20); G.add(this.lamp, this.lamp.target);
    // soft contact shade so the tyres sit on the ground
    const bt = canvasTex(128, 128, g => { const r = g.createRadialGradient(64, 64, 2, 64, 64, 62); r.addColorStop(0, 'rgba(0,0,0,.95)'); r.addColorStop(.35, 'rgba(0,0,0,.62)'); r.addColorStop(.7, 'rgba(0,0,0,.18)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); }), bm = o => new THREE.MeshBasicMaterial({ map: bt, transparent: true, opacity: o, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }); this.blob = new THREE.Group(); root.add(this.blob);
    for (const [w, l, z, o] of [[.24, .46, -.75, 1], [.28, .50, .69, 1], [.80, 2.1, 0, .82]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), bm(o)); m.rotation.x = -HALF; m.position.set(0, .03, z); this.blob.add(m); }
  }
  /* simple solids that throw the motorcycle's shadow */
  shade(body, G, scr, D) {
    const bx = (w, h, d, x, y, z, rx) => [new THREE.BoxGeometry(w, h, d), place3(x, y, z, rx || 0)], ln = (p, r) => [sweep(p, r, { raw: 1, sides: 6 })], ty = (z, w) => [new THREE.TorusGeometry(R - w - .004, w, 7, 30), place3(0, R, z, 0, HALF)], two = f => [f(-1), f(1)], e = scr ? .16 : .035;
    const b = joinGhost([[orient(surf(14, 10, tankAt, true), (x, y, z) => [0, .87, z])], [loft([[.15, .05, .84, .77, 2], [.4, .13, .82, .75, 3], [.62, .12, scr ? .84 : .90, .76, 2], [scr ? .9 : .80, .10, scr ? .85 : .90, .78, 2], [scr ? .92 : .96, .02, .83, .80, 2]], 10, 1)], bx(.23, .22, .40, 0, .36, .02), bx(.26, .27, .18, 0, .61, -.09), bx(.25, .21, .26, 0, .62, .23), bx(.19, .12, .01, 0, .628, .985), ty(.69, .06), ty(.69, .012), bx(.10, .11, .11, 0, R, .69),
      ...[-1, 1].flatMap(s => [ln([[s * .066, .632, -.2], [s * .128, .46, -.34], [s * .16, .26, -.22], [s * .18, .24, .2]], .019), ln([[s * .19, .26, .28], [s * .222, .35 + e, .88]], .040), ln([[s * .15, .40, .625], [s * .146, .75, .555]], .024), ln([[s * .11, .37, .23], [s * .116, R, .69]], .018), ln([[s * .03, .82, -.47], [s * .115, .25, -.255], [s * .12, .22, .19], [s * .1, .70, .285], [s * .1, .775, .83]], .013)])]); body.add(b);
    const cone = scr ? .376 : .345; G.add(joinGhost([ty(-.75, .048), bx(.08, .10, .10, 0, R, -.75), bx(.24, .03, .09, 0, .985, -.47, .39), bx(.24, .04, .09, 0, .80, -.55, .39), [new THREE.SphereGeometry(.09, 12, 8), place3(0, .9, -.60)], [orient(surf(8, 2, (u, v) => { const a = lerp(.95, 2.55, u); return [(v - .5) * .11, R + Math.sin(a) * cone, -.75 - Math.cos(a) * cone]; }), () => [0, R, -.75])],
      ...[-1, 1].flatMap(s => [ln([[s * .098, .30, -.76], [s * .098, 1.0, -.47]], .023), ln([[s * .1, D.gy, -.46], [s * (D.gx - .1), D.gy, D.gz - .03], [s * (D.gx + .10), D.gy, D.gz + .025]], .018), ln([[s * .0585, D.cy, -.53], [s * .0585, D.cy - .05, -.57]], .05), ln([[s * .16, D.gy, -.43], [s * .17, D.gy + .1, -.45], [s * D.mx, D.my - .05, D.mz]], .006), [new THREE.CylinderGeometry(.06, .04, .03, 12), place3(s * D.mx, D.my, D.mz - .01, HALF)]])]));
    this.fistShade = joinGhost([-1, 1].map(s => bx(.09, .08, .12, s * D.gx, D.gy + .015, D.gz + .02))); G.add(this.fistShade);
  }
  setPaint(i) { // tank art: cream nose, dark line, fine pinstripes that dip down the sides
    const p = PAINTS[i]; if (this.paintMat.map) this.paintMat.map.dispose();
    this.paintMat.map = canvasTex(1024, 1024, (g, w, h) => {
      const Y = (u, v) => h - (v + .055 * Math.cos((u - .5) * TAU) - .02 * Math.cos((u - .5) * 2 * TAU)) * h, path = v => { g.beginPath(); for (let k = 0; k <= 64; k++) g.lineTo(k / 64 * w, Y(k / 64, v)); };
      g.fillStyle = p[1]; g.fillRect(0, 0, w, h); path(.255); g.lineTo(w, h); g.lineTo(0, h); g.fillStyle = p[2]; g.fill(); g.lineJoin = 'round';
      path(.262); g.strokeStyle = '#08090a'; g.lineWidth = 17; g.stroke(); path(.290); g.strokeStyle = p[2]; g.lineWidth = 5; g.stroke(); path(.301); g.lineWidth = 2; g.stroke();
    }); this.paintMat.needsUpdate = true; this.plainMat.map = null; this.plainMat.color.set(p[1]);
  }
  rider(rp, mats) {
    const S = shared(), get = (name, bag) => { if (!S[name]) { const g = new THREE.Group(); bag.build(g, mats); g.traverse(o => { if (o.isMesh) o.geometry.userData.keep = true; }); S[name] = g.children.map(m => [m.geometry, m.material]); } const g = new THREE.Group(); for (const [a, m] of S[name]) { const o = new THREE.Mesh(a, m); o.name = m === mats.metal ? 'metal' : ''; o.castShadow = false; o.receiveShadow = true; g.add(o); } this.body.add(g); return g; };
    this.arm = [-1, 1].map((s, i) => ({ s, up: get('up' + i, rp.arms[i].up), lo: get('lo' + i, rp.arms[i].lo) })); this.L = rp.LA; if (!cache.shaded) { cache.shaded = 1; bakeShade([rp.body]); } this.torso = get('body', rp.body); for (const a of this.arm) { const m = new THREE.Mesh(new THREE.CylinderGeometry(.056, .046, this.L, 8), ghost); m.castShadow = true; a.lo.add(m); const n = m.clone(); a.up.add(n); a.zip = a.lo.children.filter(o => o.name === 'metal'); } this.torso.add(bodyGhost()); this.pose();
  }
  seg(m, p, q) { tC.copy(q).sub(p); const l = tC.length(); m.position.copy(p).addScaledVector(tC, .5); m.scale.set(1, l / this.L, 1); m.quaternion.setFromUnitVectors(Y1, tC.divideScalar(l)); }
  /* one loose glove, wrist at the origin, for the thrown rider */
  fist(s) { const g = new THREE.Group(), b = riderParts().gl(place3(-s * .013, -.036, -.112, 0, 0, 0, s, 1, 1), 1); b.build(g, BikeKit.mats()); for (const m of g.children) m.geometry.userData.keep = true; return g; }
  /* point both arms at the hands, which move with the bars */
  pose() {
    this.root.updateMatrixWorld(true); tM.copy(this.body.matrixWorld).invert(); const ch = this.torso.visible;
    for (let i = 0; i < 2; i++) { const a = this.arm[i], s = a.s; this.hands[i].localToWorld(tA.set(s * .013, .036, .112)).applyMatrix4(tM); ch ? tB.set(.022 + s * .186, 1.278 - s * .018, .138) : tB.set(s * .235, 1.13, .50); tD.copy(tB).lerp(tA, .5); tD.x += s * (ch ? .085 + s * .018 : .075); tD.y -= ch ? .095 + s * .022 : .075; tD.z += .03; this.seg(a.up, tD, tB); this.seg(a.lo, tA, tD); }
  }
  setLight(v) { if (v === !!this.light) return; this.light = v; const h = window.highline; if (h && h.state === 'crash') return; /* the thrown rider is drawn apart; dressed again after the crash */ if (this.mode) this.dress(this.fallen ? 'chase' : this.mode); } // simpler cockpit for weak phones
  show(mode) { this.mode = mode; this.fallen = false; this.dress(mode); }
  /* The tank hides the engine and back wheel from the rider, so they are drawn only while the camera is away from the saddle (start swoop, crash). */
  lookFrom() {
    const h = window.highline; if (this.mode !== 'fp') return; const fell = !!h && h.state === 'crash'; if (fell !== this.fallen) { this.fallen = fell; this.dress(fell ? 'chase' : 'fp'); } if (fell) return;
    let near = false; if (h && h.camera) near = this.body.worldToLocal(tA.copy(h.camera.position)).distanceToSquared(tB.set(0, 1.43, .4)) < .3; const S = this.set[1]; S.chassis.visible = S.rear.visible = !near;
  }
  dress(mode) {
    const r = mode !== 'garage', far = mode === 'chase', A = this.makeSet(0), B = this.makeSet(1); for (const k in A) { const useB = far || (mode === 'fp' && (this.light || (k !== 'tank' && k !== 'steer' && k !== 'gloves'))); A[k].visible = !useB; B[k].visible = useB; } this.gloves = (far || (mode === 'fp' && this.light) ? B : A).gloves; if (!r) this.gloves.visible = false; for (const a of this.arm) for (const m of a.zip) m.visible = !far;
    this.fistShade.visible = r; for (const h of this.hands) h.visible = r; for (const a of this.arm) a.up.visible = a.lo.visible = r; this.torso.visible = far; this.stand.visible = !r;
  }
  update(o, dt) { // o: speed m/s, rpm 0..1, steer rad, brake, lamp, night
    const w = o.v * dt / R; this.front.rotation.x -= w; this.rear.rotation.x -= w; this.steer.rotation.y = -o.steer;
    const fast = o.v > 9; this.blurM.opacity = .42 * sstep(4, 12, o.v); for (const w of this.spokes) w.visible = !fast; for (const b of this.blur) b.visible = o.v > 4;
    this.needle[0].rotation.z = -dialA(clamp(o.v * 3.6 / 200, 0, 1)); this.needle[1].rotation.z = -dialA(clamp(o.rpm * 7.8 / 9, 0, 1));
    this.tailMat.emissiveIntensity = o.brake > .03 ? 3.2 : .5; this.lever.rotation.y = -.1 * o.brake; this.lamp.intensity = o.lamp ? (o.night ? 48 : 6) : 0; this.lens.emissiveIntensity = o.lamp ? 2.2 : .12; for (const d of this.dials) d.emissiveIntensity = o.night ? .75 : .1;
    if (this.torso.visible || this.gloves.visible) this.pose(); this.lookFrom();
  }
  dispose() { // the shared finishes and the rider stay; the rest is freed, or phones run out of memory after a few changes
    const keep = new Set(Object.values(BikeKit.mats())); keep.add(ghost);
    this.root.traverse(o => { if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose(); const m = o.material; if (!m || keep.has(m)) return; keep.add(m); for (const t of [m.map, m.emissiveMap]) if (t && !t.isRenderTargetTexture) t.dispose(); if (!m.map || !m.map.isRenderTargetTexture) m.dispose(); });
  }
}
return Bike;
})();
