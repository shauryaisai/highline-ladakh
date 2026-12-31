/* Auto-rickshaw used by traffic.
   Every body panel is a curved patch: a function (u, v) -> [x, y, z] sampled on a grid. Parts that share a
   material are merged into one mesh and coloured by vertex colour, so an auto costs 11 draw calls.
   Geometry and materials are built once per paint scheme and shared; only the tail material is per auto. */
'use strict';
window.Auto = (() => {
  /* ---------- small geometry kit ---------- */
  const { sin, cos, abs, sqrt, pow, max, min, PI } = Math;
  const M4 = (x, y, z, rx, ry, rz, sx, sy, sz) => new THREE.Matrix4().compose(V3(x || 0, y || 0, z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)), V3(sx || 1, sy || sx || 1, sz || sx || 1));
  const sp = (v, e) => Math.sign(v) * pow(abs(v), 2 / e); // superellipse helper
  // smooth curve through [key, value] pairs
  const curve = k => x => {
    if (x <= k[0][0]) return k[0][1]; const n = k.length - 1; if (x >= k[n][0]) return k[n][1];
    let i = 0; while (x > k[i + 1][0]) i++;
    const m = j => j <= 0 || j >= n ? 0 : (k[j + 1][1] - k[j - 1][1]) / (k[j + 1][0] - k[j - 1][0]);
    const h = k[i + 1][0] - k[i][0], t = (x - k[i][0]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * k[i][1] + (t3 - 2 * t2 + t) * h * m(i) + (3 * t2 - 2 * t3) * k[i + 1][1] + (t3 - t2) * h * m(i + 1);
  };
  /* grid patch with normals pointing away from `c`; `off` moves it along its normals */
  function patch(fn, nu, nv, off, c) {
    const P = [], U = [], I = [], O = c || [0, .95, 0];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const p = fn(i / nu, j / nv); P.push(p[0], p[1], p[2]); U.push(p[3] === undefined ? i / nu : p[3], p[4] === undefined ? j / nv : p[4]); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, d = a + nu + 1; I.push(a, b, d, b, d + 1, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
    let s = 0; const n = g.attributes.normal; for (let i = 0; i < n.count; i++) s += n.getX(i) * (P[i * 3] - O[0]) + n.getY(i) * (P[i * 3 + 1] - O[1]) + n.getZ(i) * (P[i * 3 + 2] - O[2]);
    if (s < 0) { for (let i = 0; i < I.length; i += 3) { const t = I[i]; I[i] = I[i + 1]; I[i + 1] = t; } g.setIndex(I); g.computeVertexNormals(); }
    return off ? push(g, () => off) : g;
  }
  function push(g, f) { const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { const d = f(p.getX(i), p.getY(i), p.getZ(i)); p.setXYZ(i, p.getX(i) + n.getX(i) * d, p.getY(i) + n.getY(i) * d, p.getZ(i) + n.getZ(i) * d); } return g; }
  const crumple = (g, amp, f) => { push(g, (x, y, z) => (fbm(x * f + 40, y * f * .8 + z * f + 40, 3) - .5) * 2 * amp); g.computeVertexNormals(); return g; };
  /* tube of varying radius through points, round ends. rad: number or list; flat: squash across the second axis */
  function sweep(pts, rad, n, seg, flat, round) {
    n = max(1, Math.round(n * .6)); seg = rad < .0068 ? 3 : max(4, Math.round(seg * .72)); // thin wires need fewer sides
    const cv = new THREE.CatmullRomCurve3(pts.map(p => V3(...p)), false, 'centripetal'), F = cv.computeFrenetFrames(n), R = t => { if (!rad.length) return rad; const q = t * (rad.length - 1), i = min(rad.length - 2, q | 0); return lerp(rad[i], rad[i + 1], sstep(0, 1, q - i)); };
    const rings = []; const cap = round ? [[.0, 1], [.75, .66]] : [[0, 0]]; // [radius part, distance part]
    for (const [r, d] of cap) rings.push([0, r, -d]); for (let i = 0; i <= n; i++) rings.push([i, 1, 0]); for (const [r, d] of cap.slice().reverse()) rings.push([n, r, d]);
    const P = [], N = [], U = [], I = [], p = V3(), e = V3();
    for (const [i, rr, d] of rings) { const t = i / n, r = R(t); cv.getPointAt(t, p); p.addScaledVector(F.tangents[i], d * r); for (let j = 0; j <= seg; j++) { const a = j / seg * TAU; e.set(0, 0, 0).addScaledVector(F.normals[i], cos(a)).addScaledVector(F.binormals[i], sin(a) * (flat || 1)); P.push(p.x + e.x * r * rr, p.y + e.y * r * rr, p.z + e.z * r * rr); e.addScaledVector(F.tangents[i], d * 1.2).normalize(); N.push(e.x, e.y, e.z); U.push(j / seg, t); } }
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + 1, c = a + seg + 1; I.push(a, b, c, b, c + 1, c); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
  }
  const bar = (a, b, r, seg) => sweep([a, b], r, 1, seg || 8);
  const ball = (x, y, z, a, b, c, w, h) => { const g = new THREE.SphereGeometry(1, max(5, Math.round((w || 16) * .75)), max(4, Math.round((h || 12) * .7))); g.applyMatrix4(M4(x, y, z, 0, 0, 0, a, b || a, c || a)); return g; };
  /* rounded slab: w x h face, depth d along z, centred, corner radius r, soft edges b */
  function slab(w, h, d, r, b, cs) {
    const s = new THREE.Shape(), x = w / 2 - b, y = h / 2 - b; r = max(.001, min(r, x, y));
    s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, PI / 2, PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, PI, PI * 1.5);
    const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 1, curveSegments: cs > 1 ? 2 : 1 }); g.translate(0, 0, -d / 2 + b); return g;
  }
  const lathe = (pts, seg, m) => { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); if (m) g.applyMatrix4(m); return g; };

  // n points evenly spaced round a w x h rectangle with corner radius r, centred on 0,0, closed
  function outline(w, h, r, n) { const s = new THREE.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, PI / 2); s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, PI / 2, PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, PI, PI * 1.5); return s.getSpacedPoints(n); }
  /* collects parts for one material */
  class Bag {
    constructor(tint) { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; this.tint = tint; }
    add(g, col, m) {
      if (m) g.applyMatrix4(m); const c = new THREE.Color(col === undefined ? 0xffffff : col), a = g.attributes, o = this.P.length / 3, n = a.position.count, k = [0, 0, 0];
      for (let i = 0; i < n; i++) {
        const x = a.position.getX(i), y = a.position.getY(i), z = a.position.getZ(i); this.P.push(x, y, z); this.N.push(a.normal.getX(i), a.normal.getY(i), a.normal.getZ(i)); this.U.push(a.uv.getX(i), a.uv.getY(i));
        k[0] = c.r; k[1] = c.g; k[2] = c.b; if (this.tint) this.tint(k, x, y, z); this.C.push(k[0], k[1], k[2]);
      }
      const E = this.P, id = i => (g.index ? g.index.getX(i) : i) + o, near = (a, b) => abs(E[a * 3] - E[b * 3]) + abs(E[a * 3 + 1] - E[b * 3 + 1]) + abs(E[a * 3 + 2] - E[b * 3 + 2]) < 1e-5;
      for (let i = 0, k = g.index ? g.index.count : n; i < k; i += 3) { const p = id(i), q = id(i + 1), r = id(i + 2); if (!near(p, q) && !near(q, r) && !near(r, p)) this.I.push(p, q, r); } // drops collapsed triangles
      g.dispose(); return this;
      g.dispose(); return this;
    }
    geo() { const g = new THREE.BufferGeometry(), f = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); f('position', this.P, 3); f('normal', this.N, 3); f('uv', this.U, 2); f('color', this.C, 3); g.setIndex(this.I); g.computeBoundingSphere(); return g; }
  }
  /* road dust: strongest near the ground, blotchy */
  const dust = (amt, top) => (k, x, y, z) => { const t = amt * (1 - sstep(.22, top, y)) * (.45 + .9 * fbm(x * 5 + 30, y * 6 + z * 5 + 30, 3)); k[0] = lerp(k[0], .36, t); k[1] = lerp(k[1], .28, t); k[2] = lerp(k[2], .19, t); };

  /* ---------- body shape ---------- */
  const FW = [0, .225, -1.03], RW = [.555, .225, .9], RAD = .225; // wheel centres
  // front shell: cowl, windscreen and header are one surface. y -> half width, nose z, corner squareness
  const ZB = -.46, cw = curve([[.3, .575], [.5, .6], [.8, .628], [1.04, .632], [1.3, .618], [1.62, .59]]), cz = curve([[.3, -1.06], [.5, -1.15], [.8, -1.195], [1.04, -1.14], [1.3, -1.01], [1.62, -.87]]), ce = curve([[.3, 1.9], [.55, 2.1], [.85, 2.5], [1.04, 2.8], [1.62, 3.1]]);
  const plans = new Map();
  function plan(y, u) { // point on the front shell at height y; u 0..1 runs from -x to +x by arc length
    const key = Math.round(y * 500); let L = plans.get(key);
    if (!L) { L = []; const W = cw(y), D = ZB - cz(y), e = ce(y); let d = 0, q; for (let i = 0; i <= 240; i++) { const a = (i / 240 - .5) * PI, p = [W * sp(sin(a), e), ZB - D * sp(cos(a), e)]; if (q) d += Math.hypot(p[0] - q[0], p[1] - q[1]); L.push([p[0], p[1], d]); q = p; } plans.set(key, L); }
    const t = clamp(u, 0, 1) * L[240][2]; let a = 0, b = 240; while (b - a > 1) { const m = a + b >> 1; if (L[m][2] > t) b = m; else a = m; }
    const k = (t - L[a][2]) / (L[b][2] - L[a][2]); return [lerp(L[a][0], L[b][0], k), lerp(L[a][1], L[b][1], k)];
  }
  const HL = [0, .79]; // headlamp centre
  function shell(u, y) { const p = plan(y, u), r2 = p[0] * p[0] * .8 + (y - HL[1]) * (y - HL[1]) * 1.1; let z = p[1]; if (z < -.8) z -= .055 * Math.exp(-pow(r2 / .03, 1.5)) + .012 * Math.exp(-p[0] * p[0] / .0025) * sstep(.86, .96, y) * (1 - sstep(1.0, 1.05, y)); return [p[0], y, z]; }
  const botX = curve([[.1, .525], [.2, .5], [.36, .425], [.5, .345], [.6, .305]]);
  const cowlBot = u => botX(abs(plan(.5, u)[0]));
  const cowl = (v0, v1) => (u, v) => { const b = cowlBot(u); return shell(u, lerp(b, 1.045, lerp(v0, v1, v))); };
  const cowlY = (y0, y1, u0, u1) => (u, v) => shell(lerp(u0 || 0, u1 === undefined ? 1 : u1, u), lerp(y0, y1, v));

  // rear tub: sill, side panel, corner and back as one ribbon. Column i of NC -> plan position
  const tw = curve([[.3, .6], [.5, .645], [.72, .657], [.98, .645]]), tz = curve([[.3, 1.25], [.6, 1.315], [.98, 1.295]]), SIDE = 27, COR = 5, BACK = 6, NC = 2 * (SIDE + COR) + BACK;
  // side columns of the tub are packed where the sill rises and round the wheel arch
  const ST = [-.5, -.2, .08]; for (let i = 1; i <= 8; i++) ST.push(.08 + .4 * i / 8); ST.push(.55); for (let i = 0; i < 13; i++) ST.push(.9 - .292 * cos(i / 18 * PI)); ST.push(1.075, 1.1, 1.12);
  const packed = k => { const i = min(SIDE - 1, k | 0); return (lerp(ST[i], ST[i + 1], k - i) + .5) / 1.62; };
  function ribbon(i, w, zr, rc, zf, pack) { // i in 0..NC, from front left (-x) round the back to front right
    const m = NC / 2, s = i <= m ? -1 : 1, k = i <= m ? i : NC - i; rc = min(rc, w, max(.001, zr - zf));
    if (k <= SIDE) return [s * w, lerp(zf, zr - rc, pack ? packed(k) : k / SIDE)];
    if (k <= SIDE + COR) { const a = (k - SIDE) / COR * PI / 2; return [s * (w - rc + rc * cos(a)), zr - rc + rc * sin(a)]; }
    return [s * (w - rc) * (1 - (k - SIDE - COR) / (BACK / 2)), zr];
  }
  const tubTop = z => lerp(.435, .985, sstep(.1, .46, z));
  const ARCH = .288, tubBot = z => { const d = z - RW[2]; return max(lerp(.3, .37, sstep(.4, 1.2, z)), abs(d) < ARCH ? RW[1] + sqrt(ARCH * ARCH - d * d) : 0); };
  const tubP = (i, y) => { const p = ribbon(i, tw(y), tz(y), .2, -.5, true); return [p[0], y, p[1]]; };
  const tub = (y0, y1, i0, i1) => (u, v) => { const i = lerp(i0 || 0, i1 === undefined ? NC : i1, u), z = tubP(i, .6)[2]; let a = tubBot(z), b = tubTop(z); if (y0 !== undefined) { a = clamp(y0, a, b); b = clamp(y1, a, b); } return tubP(i, lerp(a, b, v)); };

  // canvas hood: same ribbon, closing inward over the roof
  const HW = .662, HS = 1.49, HT = .275, hoodH = z => lerp(1.43, .965, sstep(.3, .56, z)), frontZ = w => ZB + .0 - .47 * pow(max(0, 1 - pow(min(1, w / HW), 3)), 1 / 3), ROWS = 6, ROOF = 9;
  const hoodLen = 2.45; // metres of texture from the front edge to the middle of the back
  function hood(u, v) {
    const i = u * NC, q = v * (ROWS + ROOF); let w, y, zr, a = 0;
    if (q <= ROWS) { const z = ribbon(i, HW, 1.29, .2, frontZ(HW))[1]; y = lerp(hoodH(z), HS, q / ROWS); w = HW - .014 * (1 - sstep(.96, 1.3, y)); zr = lerp(1.315, 1.255, sstep(.96, HS, y)); }
    else { a = (q - ROWS) / ROOF * PI / 2; w = HW * sp(cos(a), 2.7); if (w < 1e-4) w = 0; y = HS + HT * sp(sin(a), 2.7); zr = 1.255 - (HW - w) * .85; }
    const zf = frontZ(w), p = ribbon(i, w, zr, .2 * (w / HW), zf), z = p[1], roof = sin(a);
    // canvas sags between the bows, bunches on the quarters and rolls down at the front edge
    const bow = sin((z + .52) / .43 * PI); let out = 0;
    y -= .03 * bow * bow * roof * (z > -.52 && z < .75 ? 1 : .3); y += .012 * (fbm(p[0] * 5 + 20, z * 7 + 20, 3) - .5) * roof;
    const nose = 1 - sstep(0, .1, z - zf); y -= nose * nose * .035 * (1 - .5 * abs(p[0]) / HW);
    if (a < .6) { out = .034 * (fbm(z * 7 + y * 5 + 50, y * 2.6 + 50, 3) - .5) + .007 * sin(z * 34 + y * 13) * sstep(.3, .6, z); out *= 1 - a / .6; }
    const s = Math.sign(p[0]) || 1, back = sstep(1.05, 1.22, z), k = i <= NC / 2 ? i : NC - i;
    const len = k <= SIDE ? k / SIDE * 1.84 : k <= SIDE + COR ? 1.84 + (k - SIDE) / COR * .3 : 2.14 + (k - SIDE - COR) / (BACK / 2) * .46;
    return [p[0] + s * out * (1 - back), y, z + out * back, len / 2.6, clamp((q <= ROWS ? (y - .96) / 1.2 : .42 + (HW - w) * .87), 0, 1)];
  }

  /* ---------- textures ---------- */
  function hoodTextures() {
    const paint = bump => (c, w, h) => { // 2.6 m x 1.2 m
      const X = m => m / 2.6 * w, Y = v => h - v * h, id = c.createImageData(w, h), D = id.data;
      for (let j = 0, q = 0; j < h; j++) for (let i = 0; i < w; i++, q += 4) {
        const weave = ((i & 1) ^ (j & 1) ? 1 : -1), n = fbm(i / 60, j / 60, 4), f = fbm(i / 7, j / 7, 2);
        if (bump) { const b = 128 + weave * 7 + (n - .5) * 70 + (f - .5) * 26; D[q] = D[q + 1] = D[q + 2] = b; } else { const top = sstep(.55, 1, 1 - j / h), b = 33 + weave * 3 + (n - .5) * 26 + (f - .5) * 12 + top * 15; D[q] = b * 1.05; D[q + 1] = b; D[q + 2] = b * .95; }
        D[q + 3] = 255;
      }
      c.putImageData(id, 0, 0);
      const seam = (x0, y0, x1, y1) => { // folded seam with a row of stitches on each side
        const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l;
        c.lineCap = 'butt'; c.setLineDash([]); c.lineWidth = 9; c.strokeStyle = bump ? 'rgba(215,215,215,.8)' : 'rgba(62,60,57,.55)'; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
        c.lineWidth = 2; c.strokeStyle = bump ? '#222' : '#0d0d0e'; c.beginPath(); c.moveTo(x0 + nx * 5, y0 + ny * 5); c.lineTo(x1 + nx * 5, y1 + ny * 5); c.stroke();
        c.setLineDash([5, 4]); c.strokeStyle = bump ? '#fff' : '#9a968c'; for (const o of [-3, 3]) { c.beginPath(); c.moveTo(x0 + nx * o, y0 + ny * o); c.lineTo(x1 + nx * o, y1 + ny * o); c.stroke(); }
      };
      for (const z of [.02, .36, .78, 1.2, 1.62]) seam(X(z), 0, X(z), Y(z > 1 ? 0 : .36)); seam(0, Y(.4), w, Y(.4)); seam(X(1.15), Y(.035), w, Y(.035));
    };
    const map = canvasTex(1024, 512, paint(false)), bump = canvasTex(1024, 512, paint(true)); bump.colorSpace = THREE.NoColorSpace; return { map, bump };
  }
  function grimeTexture() { // multiplied over the paint: streaks, mud specks and chips, denser near the ground. 2 m x 2 m
    return canvasTex(512, 512, (c, w, h) => {
      const id = c.createImageData(w, h), D = id.data;
      for (let j = 0, q = 0; j < h; j++) for (let i = 0; i < w; i++, q += 4) { const low = 1 - sstep(.1, .42, 1 - j / h), n = fbm(i / 32, j / 32, 5, 16, 16), st = fbm(i / 5, j / 70, 3), t = clamp(low * (n * 1.5 - .2) + .5 * sstep(.5, .75, st) * (.35 + low) + .22 * sstep(.5, .8, n), 0, .8); D[q] = 255 - 92 * t; D[q + 1] = 255 - 122 * t; D[q + 2] = 255 - 158 * t; D[q + 3] = 255; }
      c.putImageData(id, 0, 0);
      for (let i = 0; i < 2600; i++) { const y = 1 - pow(hash(i, 1), 2.2) * .5, r = .35 + 1.3 * pow(hash(i, 3), 4); c.fillStyle = 'rgba(132,108,80,' + (.2 + .45 * hash(i, 4)) + ')'; c.beginPath(); c.ellipse(hash(i, 2) * w, y * h, r, r * (1 + hash(i, 5)), 0, 0, TAU); c.fill(); }
      for (let i = 0; i < 26; i++) { c.strokeStyle = 'rgba(70,62,55,.4)'; c.lineWidth = .8; const x = hash(i, 7) * w, y = h * (.5 + .4 * hash(i, 8)); c.beginPath(); c.moveTo(x, y); c.lineTo(x + 8 + 30 * hash(i, 9), y + 6 * (hash(i, 6) - .5)); c.stroke(); }
    });
  }
  const REG = { plate: [4, 4, 400, 92], plateR: [4, 104, 270, 180], taxi: [420, 4, 330, 92], horn: [290, 110, 700, 90], trim: [0, 300, 1024, 60], flower: [760, 4, 96, 96], permit: [290, 208, 460, 76], strip: [0, 372, 1024, 70], name: [770, 208, 220, 76] };
  function decalTexture() {
    return canvasTex(1024, 512, (c, w, h) => {
      c.clearRect(0, 0, w, h); const F = '"Barlow Condensed","Arial Narrow",Arial,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      const box = (r, f, s, lw) => { c.fillStyle = f; c.strokeStyle = s; c.lineWidth = lw; c.beginPath(); c.roundRect(r[0] + lw / 2, r[1] + lw / 2, r[2] - lw, r[3] - lw, 12); c.fill(); c.stroke(); };
      const txt = (s, x, y, px, col, mw, wt) => { c.font = (wt || 700) + ' ' + px + 'px ' + F; c.fillStyle = col; c.fillText(s, x, y, mw); };
      let r = REG.plate; box(r, '#e9b41c', '#16130c', 5); txt('HL 10 T 2741', r[0] + 200, r[1] + 50, 74, '#14110b', 360);
      r = REG.plateR; box(r, '#e9b41c', '#16130c', 5); txt('HL 10 T', r[0] + 135, r[1] + 52, 76, '#14110b', 236); txt('2741', r[0] + 135, r[1] + 130, 84, '#14110b', 236);
      r = REG.taxi; box(r, '#f0c022', '#15130e', 7); txt('TAXI', r[0] + 165, r[1] + 51, 84, '#15130e', 270, 900);
      r = REG.horn; txt('HORN PLEASE', r[0] + r[2] / 2, r[1] + 48, 88, '#f6edd6', 660);
      r = REG.permit; txt('HILL PERMIT  No. 418', r[0] + r[2] / 2, r[1] + 40, 52, '#f6edd6', 440);
      r = REG.name; txt('SHANTI', r[0] + r[2] / 2, r[1] + 41, 74, '#26160c', 200);
      r = REG.trim; c.fillStyle = '#7d1420'; c.fillRect(...r); for (let i = 0; i < 32; i++) { const x = i * 32 + 16; c.fillStyle = '#f2c43a'; c.beginPath(); c.moveTo(x, r[1] + 8); c.lineTo(x + 13, r[1] + 30); c.lineTo(x, r[1] + 52); c.lineTo(x - 13, r[1] + 30); c.fill(); c.fillStyle = i & 1 ? '#1d6b8c' : '#d8452c'; c.beginPath(); c.arc(x, r[1] + 30, 7, 0, TAU); c.fill(); c.fillStyle = '#f4ead0'; c.beginPath(); c.arc(x + 16, r[1] + 30, 3.5, 0, TAU); c.fill(); } c.fillStyle = '#f4ead0'; c.fillRect(0, r[1], w, 4); c.fillRect(0, r[1] + 56, w, 4);
      r = REG.strip; c.fillStyle = '#10261c'; c.fillRect(...r); txt('SAFE  JOURNEY', w / 2, r[1] + 38, 58, '#f3d878', 560); for (const x of [120, 210, 814, 904]) { c.strokeStyle = '#f3d878'; c.lineWidth = 5; c.beginPath(); c.arc(x, r[1] + 35, 17, 0, TAU); c.stroke(); c.fillStyle = '#d8452c'; c.beginPath(); c.arc(x, r[1] + 35, 8, 0, TAU); c.fill(); }
      r = REG.flower; const x = r[0] + 48, y = r[1] + 48; for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; c.fillStyle = i & 1 ? '#e2532f' : '#f4ead0'; c.beginPath(); c.ellipse(x + cos(a) * 26, y + sin(a) * 26, 18, 9, a, 0, TAU); c.fill(); } c.fillStyle = '#f2c43a'; c.beginPath(); c.arc(x, y, 12, 0, TAU); c.fill();
    });
  }
  function lensTexture() { // fluted glass with a hot bulb
    return canvasTex(256, 256, (c, w) => { const g = c.createRadialGradient(128, 128, 4, 128, 128, 128); g.addColorStop(0, '#fff'); g.addColorStop(.22, '#fff8e6'); g.addColorStop(.5, '#8d8877'); g.addColorStop(.85, '#4b4a45'); g.addColorStop(1, '#24252a'); c.fillStyle = g; c.fillRect(0, 0, w, w); for (let i = 0; i < 26; i++) { c.fillStyle = i & 1 ? 'rgba(255,255,255,.13)' : 'rgba(0,0,0,.2)'; c.fillRect(i * 10, 0, 4, w); } c.fillStyle = 'rgba(0,0,0,.18)'; for (const y of [70, 128, 186]) c.fillRect(0, y, w, 3); });
  }
  const decal = (fn, reg, nu, nv, off, flip) => { const r = REG[reg]; const g = patch((u, v) => { const p = fn(flip ? 1 - u : u, v); return [p[0], p[1], p[2], (r[0] + u * r[2]) / 1024, 1 - (r[1] + (1 - v) * r[3]) / 512]; }, nu, nv, off || .004); return g; };

  /* ---------- parts shared by every auto ---------- */
  const BLK = 0x17181a, RUB = 0x101113;
  function wheelGeo(w) { // axle along x, centre at the origin
    const b = new Bag(), m = M4(0, 0, 0, 0, 0, PI / 2), h = w / 2, tyre = [[.128, -h * .72], [.14, -h * .92], [.17, -h], [.196, -h * .97], [.212, -h * .8]];
    tyre.push([.2215, -h * .5], [.215, -h * .4], [.223, -h * .3], [.224, h * .3], [.215, h * .4], [.2215, h * .5]); tyre.push([.212, h * .8], [.196, h * .97], [.17, h], [.14, h * .92], [.128, h * .72]);
    const tg = lathe(tyre, 30, m.clone()), tp = tg.attributes.position; // grooves run round the tyre, the shoulders are notched
    for (let i = 0; i < tp.count; i++) { const row = i % tyre.length, col = i / tyre.length | 0; if ((row === 4 || row === tyre.length - 5 || row === 3 || row === tyre.length - 4) && col % 30 & 1) { tp.setY(i, tp.getY(i) * .965); tp.setZ(i, tp.getZ(i) * .965); } }
    tg.computeVertexNormals(); b.add(tg, 0x1b1b1d);
    b.add(lathe([[.0, h * .5], [.035, h * .5], [.05, h * .34], [.085, h * .3], [.105, h * .52], [.118, h * .62], [.124, h * .82], [.133, h * .86], [.135, h * .7], [.12, 0], [.135, -h * .7], [.133, -h * .86], [.118, -h * .5], [.09, -h * .3], [0, -h * .4]], 16, m.clone()), 0xb9b6ab);
    for (const s of [-1, 1]) { b.add(ball(s * h * .5, 0, 0, .016, .03, .03, 8, 5), 0x4a4b4e); for (let i = 0; i < 5; i++) { const a = i / 5 * TAU; b.add(new THREE.CylinderGeometry(.006, .0095, .014, 5, 1, true).applyMatrix4(M4(0, 0, 0, 0, 0, PI / 2)), 0x6d6a63, M4(s * h * .4, cos(a) * .052, sin(a) * .052)); const c = a + .63; b.add(new THREE.CircleGeometry(.014, 7).applyMatrix4(M4(s * .006, 0, 0, 0, s * PI / 2, 0)), 0x18181a, M4(s * h * .36, cos(c) * .088, sin(c) * .088)); } }
    return b.geo();
  }
  function driver(b) {
    const skin = 0x7d4e33, khaki = 0x86724a, pant = 0x3c3a36;
    // shirt
    const body = curve([[0, .16], [.2, .15], [.55, .165], [.78, .17], [.89, .125], [.95, .08], [1, .055]]), dep = curve([[0, .125], [.25, .13], [.65, .125], [.85, .1], [1, .05]]);
    b.add(crumple(patch((u, v) => { const a = u * TAU, y = lerp(.66, 1.235, v); return [body(v) * sp(cos(a), 2.4), y, .06 - .05 * sin(v * 2.2) - dep(v) * sp(sin(a), 2.3)]; }, 20, 11, 0, [0, .95, .02]), .014, 10), khaki);
    b.add(patch((u, v) => { const a = u * TAU, r = .062 + .012 * v; return [r * cos(a), 1.215 + .035 * v + .012 * sin(a) * -1, .005 - r * sin(a)]; }, 16, 2, 0, [0, 1.23, 0]), 0x94804f); // collar
    for (let i = 0; i < 4; i++) b.add(ball(0, 1.14 - i * .085, -.128 + (i ? .0 : .022), .006, .006, .004, 6, 5), 0xe8dcc0);
    b.add(slab(.075, .08, .012, .008, .004, 2), 0x978253, M4(.085, 1.06, -.122, .06, -.2, 0)); // pocket
    b.add(sweep([[0, 1.19, .01], [0, 1.29, -.005]], [.052, .05], 3, 12), skin);
    // head
    const hy = 1.372, hz = -.022, G = (x, y, a, b2, w) => Math.exp(-((x - a) * (x - a) + (y - b2) * (y - b2)) / (w * w));
    b.add(patch((u, v) => {
      const a = u * TAU, t = (v - .5) * PI, x = cos(t) * sin(a), y = sin(t), z = cos(t) * cos(a); let r = 1; const f = z > 0 ? 1 : 0;
      const jaw = 1 - .24 * sstep(-.1, -.95, y); r += f * (.2 * G(x, y, 0, -.14, .15) * (1 - .4 * sstep(-.1, .2, y)) + .07 * G(x, y, 0, .06, .1) + .05 * G(abs(x), y, .33, .26, .16) - .075 * G(abs(x), y, .36, .06, .15) + .05 * G(x, y, 0, -.82, .22) + .035 * G(x, y, 0, -.5, .2) + .03 * G(abs(x), y, .5, -.18, .2));
      return [x * .078 * r * jaw, hy + y * .112 * (1 + (r - 1) * .2), hz - z * .096 * r];
    }, 24, 18, 0, [0, hy, hz]), skin);
    b.add(crumple(patch((u, v) => { const a = u * TAU, front = max(0, cos(a)), lo = lerp(-.38, .5, sstep(.05, .75, front)), y = lerp(lo, 1, sin(v * PI / 2)), r = sqrt(max(0, 1 - y * y)); return [r * sin(a) * .085, hy + y * .122, hz - r * cos(a) * .103]; }, 18, 6, 0, [0, hy, hz]), .004, 60), 0x15110f); // hair
    for (const s of [-1, 1]) {
      b.add(ball(s * .078, hy - .004, hz + .012, .009, .028, .017, 8, 8), skin); b.add(ball(s * .0285, hy + .008, hz - .083, .0125, .0075, .008, 10, 8), 0xd9d2c4); b.add(ball(s * .0275, hy + .008, hz - .0895, .0058, .0062, .003, 8, 6), 0x0c0908);
      b.add(sweep([[s * .012, hy + .027, hz - .0955], [s * .03, hy + .032, hz - .0935], [s * .049, hy + .025, hz - .082]], [.003, .0045, .002], 5, 5), 0x120e0c); // brow
      b.add(sweep([[0, hy - .037, hz - .106], [s * .018, hy - .04, hz - .1005], [s * .033, hy - .05, hz - .088]], [.006, .0062, .002], 5, 6), 0x120e0c); // moustache
      // arm: sleeve, forearm, hand on the grip
      const sh = [s * .175, 1.15, -.0], el = [s * .29, .95, -.17], wr = [s * .285, 1.015, -.41], mid = [s * .25, 1.07, -.075];
      b.add(crumple(sweep([[s * .13, 1.165, .0], sh, mid, el], [.05, .062, .057, .056], 12, 12, 1, true), .009, 16), khaki);
      b.add(sweep([mid, el, [s * .29, .985, -.29], wr], [.036, .043, .036, .026], 12, 10), skin);
      b.add(sweep([wr, [s * .285, 1.03, -.45], [s * .285, 1.033, -.49]], [.026, .036, .03], 5, 10, .62), skin);
      for (let i = 0; i < 4; i++) { const x = s * (.257 + i * .0185); b.add(sweep([[x, 1.036, -.475], [x, 1.034, -.51], [x, 1.004, -.522], [x, .985, -.5]], [.0098, .0096, .009, .008], 5, 6, 1, true), skin); }
      b.add(sweep([[s * .25, 1.02, -.45], [s * .243, 1.005, -.485], [s * .25, .988, -.5]], .0098, 5, 6, 1, true), skin);
      // leg and sandal
      b.add(crumple(sweep([[s * .08, .725, .06], [s * .14, .735, -.16], [s * .2, .73, -.36], [s * .205, .64, -.41], [s * .2, .43, -.43]], [.085, .086, .066, .06, .058], 16, 12), .007, 13), pant);
      b.add(sweep([[s * .2, .4, -.43], [s * .2, .365, -.45], [s * .205, .355, -.56]], [.034, .036, .03], 6, 8, .7, true), skin); b.add(slab(.085, .25, .018, .035, .006, 3), 0x2c1d14, M4(s * .204, .337, -.52, PI / 2, 0, 0));
    }
    // cotton scarf round the neck
    b.add(crumple(sweep([[-.075, 1.1, -.125], [-.085, 1.2, -.075], [-.06, 1.245, .03], [0, 1.25, .062], [.06, 1.245, .03], [.085, 1.2, -.075], [.08, 1.05, -.14]], [.018, .026, .026, .026, .026, .024, .02], 26, 8), .005, 40), 0xa3392b);
  }
  function build() {
    const mt = new Bag(dust(.32, .6)), ch = new Bag(dust(.35, .6)), cv = new Bag(), dc = new Bag(), gl = new Bag(), S2 = [-1, 1];
    // hood, its piping and the rolled-up side curtains
    cv.add(patch(hood, NC, ROWS + ROOF, 0, [0, 1.1, .2]));
    const edge = []; for (let i = 0; i <= NC; i++) { const p = hood(i / NC, 0); edge.push([p[0] * 1.004, p[1], p[2] + (p[2] > 1.1 ? .004 : 0)]); } mt.add(sweep(edge, .0085, 80, 5), 0x26262a);
    const lip = []; for (let j = ROWS; j <= ROWS + ROOF; j++) { const p = hood(0, j / (ROWS + ROOF)); lip.push(p); } for (let j = ROWS + ROOF - 1; j >= ROWS; j--) { const p = hood(1, j / (ROWS + ROOF)); lip.push(p); } mt.add(sweep(lip.map(p => [p[0], p[1], p[2]]), .009, 50, 6), 0x26262a);
    for (const s of S2) {
      mt.add(crumple(sweep([[s * .672, 1.440, -.4], [s * .68, 1.427, -.2], [s * .676, 1.437, 0], [s * .682, 1.425, .16], [s * .672, 1.415, .33]], [.026, .036, .034, .037, 0.028], 28, 11, 1, true), .009, 22), 0x232326);
      for (const z of [-.3, .02, .24]) mt.add(new THREE.TorusGeometry(.039, .005, 4, 9), 0x6a5a40, M4(s * .678, 1.432, z, 0, 0, 0, 1, 1, 1.9));
    }
    // clear plastic rear window with piping
    const win = (u, v) => { const x = lerp(-.3, .3, u), y = lerp(1.13, 1.39, v); return [x, y, lerp(1.315, 1.255, sstep(.96, HS, y))]; }; 
    const rim = outline(.6, .26, .06, 48).map(q => win(.5 + q.x / .6, .5 + q.y / .26)), wr = rim.map(p => [p[0], p[1], p[2] + .013]); mt.add(sweep(wr, .009, 44, 5), 0x2c2c30);
    ch.add(patch((u, v) => { const p = rim[Math.round(u * 48)], y = lerp(1.26, p[1], v); return [p[0] * v, y, win(.5, (y - 1.13) / .26)[2] + .012]; }, 48, 1, 0, [0, 1.2, .5]), 0x59656d);
    // windscreen, rubber seal, sun strip, wiper
    const U0 = .1, U1 = .9, Y0 = 1.085, Y1 = 1.535; gl.add(patch(cowlY(Y0, Y1, U0, U1), 20, 4, -.002), 0x7f908c);
    const seal = outline(1.52, Y1 - Y0, .075, 90).map(q => shell(lerp(U0, U1, .5 + q.x / 1.52), (Y0 + Y1) / 2 + q.y)); mt.add(sweep(seal, .0115, 80, 6), RUB);
    dc.add(decal(cowlY(1.455, 1.527, .17, .83), 'strip', 14, 1, .003, true));
    const pt = (u, y, o) => { const p = shell(u, y), q = shell(u + .01, y), n = [-(q[2] - p[2]), 0, q[0] - p[0]], l = Math.hypot(n[0], n[2]); return [p[0] - n[0] / l * -(o || 0) * -1, p[1], p[2] - n[2] / l * (o || 0)]; }; // point standing o off the shell
    mt.add(sweep([pt(.44, 1.065, .02), pt(.47, 1.2, .02), pt(.51, 1.38, .018)], [.0065, .005, .004], 8, 6), RUB); mt.add(sweep([pt(.45, 1.15, .012), pt(.49, 1.29, .012), pt(.535, 1.43, .012)], .0055, 8, 5), RUB); mt.add(ball(...pt(.44, 1.06, .012), .018, .018, .014, 10, 8), RUB);
    // headlamp ring, bucket, indicators bezel
    const hz = shell(.5, HL[1])[2]; ch.add(lathe([[.092, -.035], [.103, -.012], [.108, .012], [.103, .026], [.093, .031], [.083, .02]], 30, M4(0, HL[1], hz + .012, -PI / 2, 0, 0)), 0xffffff);
    for (const s of S2) ch.add(new THREE.TorusGeometry(.036, .006, 6, 20), 0xe8e8e8, M4(s * .3, .8, shell(.5 + s * .165, .8)[2] - .012, 0, s * -.35, 0));
    // front bumper bar and stays, chrome strip under the windscreen
    const bump = []; for (let i = 0; i <= 14; i++) { const u = lerp(.13, .87, i / 14), p = pt(u, .47, .045); bump.push([p[0], p[1] + .085 * pow(1 - abs(i / 7 - 1), 1.3), p[2]]); } ch.add(sweep(bump, .0135, 40, 8), 0xc9cbd0);
    ch.add(sweep([...Array(17)].map((_, i) => pt(lerp(.04, .96, i / 16), 1.052, .004)), .0065, 44, 6), 0xd8dade);
    // dark inside of the cowl, dash, toe board, floor
    mt.add(patch(cowl(0, 1), 16, 3, -.022), 0x202124); mt.add(slab(.98, .1, .2, .03, .02, 3), 0x1c1d20, M4(0, 1.03, -.83, .25, 0, 0)); ch.add(lathe([[.036, 0], [.044, .004], [.042, .014], [.034, .016]], 20, M4(0, 1.06, -.735, 1.0, 0, 0)), 0xffffff);
    mt.add(patch((u, v) => { const a = v * 1.35, x = lerp(-.56, .56, u); return [x * (1 - .35 * v * v), .315 + .3 * (1 - cos(a)), -.6 - .28 * sin(a)]; }, 6, 6, 0, [0, 0, -1.5]), 0x1d1e20); mt.add(slab(1.2, 1.7, .035, .05, .01, 3), 0x1e1f21, M4(0, .31, .24, PI / 2, 0, 0));
    for (let i = 0; i < 7; i++) mt.add(bar([-.5, .33, -.48 + i * .07], [.5, .33, -.48 + i * .07], .006, 5), 0x111113); // floor mat ribs
    // steering column, handlebar, levers, mirrors
    mt.add(sweep([[0, .5, -.84], [0, 1.0, -.55]], .026, 1, 10), BLK); mt.add(slab(.2, .07, .09, .025, .015, 3), 0x232427, M4(0, 1.0, -.54, .4, 0, 0)); ch.add(sweep([[-.35, 1.012, -.49], [-.2, 1.01, -.505], [0, 1.0, -.55], [.2, 1.01, -.505], [.35, 1.012, -.49]], .0115, 20, 8), 0xaaaaaa);
    for (const s of S2) {
      mt.add(sweep([[s * .235, 1.012, -.5], [s * .37, 1.012, -.488]], .0175, 2, 10), RUB); ch.add(sweep([[s * .2, 1.01, -.53], [s * .27, 1.005, -.56], [s * .35, 1.0, -.55]], [.007, .006, .006], 6, 6), 0xcccccc);
      const a = pt(.5 + s * .4, 1.12, .0); mt.add(sweep([a, [s * .7, 1.17, a[2] - .07], [s * .75, 1.235, a[2] - .07]], .0075, 10, 6), BLK); // mirror
      mt.add(slab(.125, .175, .04, .045, .012, 5), BLK, M4(s * .762, 1.3, a[2] - .07, 0, s * .18, 0)); ch.add(slab(.108, .157, .008, .038, .003, 5), 0xffffff, M4(s * .762 - s * .004, 1.3, a[2] - .049, 0, s * .18, 0));
      // frame posts and roof rail
      mt.add(sweep([[s * .585, .33, .16], [s * .6, .9, .16], [s * .61, 1.42, .16], [s * .53, 1.6, .16]], .016, 16, 8), BLK); mt.add(sweep([[s * .61, 1.43, -.5], [s * .625, 1.43, .1], [s * .625, 1.42, .62], [s * .61, 1.0, .66]], .013, 16, 6), BLK); mt.add(sweep([[s * .57, .34, -.48], [s * .6, 1.0, -.475], [s * .59, 1.44, -.5]], .015, 10, 8), BLK);
      ch.add(sweep([[s * .605, .62, -.47], [s * .64, .66, -.462], [s * .64, .94, -.462], [s * .605, .98, -.47]], .01, 12, 8), 0xd0d2d6); // grab handle
    }
    for (const y of [.58, .74, .9]) ch.add(sweep([[.602, y, .16], [.63, y, .18], [.636, y, .42], [.62, y, .47]], .0095, 8, 7), 0xb9bcc2); // guard rails on the right
    mt.add(sweep([[-.6, .93, .2], [0, .93, .2], [.6, .93, .2]], .015, 6, 8), BLK); for (const z of [-.09, .34, .77]) mt.add(sweep([[-.6, 1.45, z], [-.5, 1.62, z], [0, 1.7, z], [.5, 1.62, z], [.6, 1.45, z]], .011, 18, 6), BLK); // passenger grab bar, roof bows
    // seats
    const RX = 0x4a1a1e; mt.add(slab(.5, .36, .24, .06, .03, 3), BLK, M4(0, .5, .05, PI / 2, 0, 0)); mt.add(slab(.54, .4, .1, .08, .035, 4), RX, M4(0, .66, .05, PI / 2, 0, 0)); mt.add(slab(.5, .14, .07, .06, .028, 4), RX, M4(0, .92, .215, -.1, 0, 0));
    mt.add(slab(1.14, .3, .26, .03, .02, 2), 0x222326, M4(0, .45, .72, PI / 2, 0, 0)); mt.add(slab(1.18, .5, .13, .07, .045, 4), RX, M4(0, .65, .76, PI / 2, 0, 0)); mt.add(slab(1.18, .46, .12, .07, .045, 4), RX, M4(0, .95, 1.06, .16, 0, 0));
    for (let i = -4; i < 5; i++) { mt.add(bar([i * .12, .725, .54], [i * .12, .725, .94], .0055, 5), 0x32090d); mt.add(bar([i * .12, .77, .97], [i * .12, 1.13, 1.03], .0055, 5), 0x32090d); }
    const from = mt.P.length; driver(mt); for (let i = from; i < mt.P.length; i += 3) mt.P[i + 1] -= .03 * sstep(.36, .6, mt.P[i + 1]) * sstep(-.42, -.2, mt.P[i + 2]); // settle him into the seat
    // underneath: chassis, wheel wells, front fork, axle, engine, exhaust
    for (const s of S2) { mt.add(sweep([[s * .22, .26, -.62], [s * .24, .26, .3], [s * .24, .33, 1.2]], .028, 10, 8), 0x141416); mt.add(patch((u, v) => { const a = lerp(-.25, PI + .25, u); return [s * lerp(.645, .4, v), RW[1] + sin(a) * .284, RW[2] - cos(a) * .284]; }, 18, 1, 0, [s * .5, .225, .9]), 0x0e0e10); mt.add(sweep([[s * .2, .3, .5], [s * .4, .235, .84], [s * .5, .225, .9]], [.035, .03, .03], 8, 8), 0x1a1a1c);
      mt.add(sweep([[s * .075, .24, -1.0], [s * .078, .4, -.9], [s * .05, .53, -.84]], [.017, .02, .024], 8, 8), 0x1a1a1c); ch.add(ball(s * .07, .225, -1.03, .016, .024, .024, 10, 8), 0x9a9a9a);
      mt.add(patch((u, v) => [s * lerp(.47, .645, u), lerp(.4, .12, v), 1.2 + .03 * v + .006 * sin(u * 9)], 5, 3, 0, [0, .3, 0]), 0x121214); } // mud flaps
    mt.add(slab(.36, .3, .4, .07, .05, 3), 0x37383a, M4(0, .37, 1.02)); for (let i = 0; i < 4; i++) mt.add(slab(.4, .34, .012, .06, .003, 2), 0x2c2d2f, M4(0, .37, .9 + i * .05)); ch.add(sweep([[.14, .3, .95], [.28, .24, 1.05], [.3, .235, 1.3], [.3, .235, 1.36]], [.018, .035, .035, .018], 12, 10), 0x7a7067);
    mt.add(patch((u, v) => { const x = lerp(-.085, .085, u); return [x, lerp(.3, .1, v), -.765 + .025 * v]; }, 4, 2, 0, [0, .2, -1.03]), 0x121214); // front flap
    // back: bumper, louvred engine door, lamp housings, plate, hinges
    ch.add(sweep([[-.62, .43, 1.17], [-.56, .425, 1.31], [-.3, .42, 1.35], [.3, .42, 1.35], [.56, .425, 1.31], [.62, .43, 1.17]], .019, 34, 10), 0xc6c8cc); for (const s of S2) mt.add(bar([s * .3, .42, 1.2], [s * .3, .42, 1.345], .014, 6), BLK);
    for (let i = 0; i < 6; i++) mt.add(slab(.46, .017, .03, .006, .005, 1), 0x0e0f10, M4(0, .655 + i * .027, 1.318, -.6, 0, 0));
    mt.add(slab(.29, .185, .012, .02, .004, 3), BLK, M4(0, .535, 1.34)); dc.add(decal((u, v) => [lerp(-.135, .135, u), lerp(.446, .624, v), 1.3465], 'plateR', 1, 1, .001));
    for (const s of S2) { mt.add(slab(.125, .215, .05, .035, .012, 4), BLK, M4(s * .405, .72, 1.325)); ch.add(slab(.112, .2, .014, .03, .004, 4), 0xe6e6e6, M4(s * .405, .72, 1.35)); }
    dc.add(decal((u, v) => { const x = lerp(-.4, .4, u), y = lerp(.868, .955, v); return [x, y, tz(y)]; }, 'horn', 4, 1, .006));
    // plate on the front mudguard, taxi board, border trim, side lettering, flowers
    mt.add(slab(.32, .078, .01, .014, .003, 3), BLK, M4(0, .605, shell(.5, .6)[2] - .034, .06, 0, 0)); dc.add(decal((u, v) => [lerp(-.152, .152, u), lerp(.571, .64, v), shell(.5, .6)[2] - .041 + (v - .5) * -.004], 'plate', 1, 1, .001, true));
    mt.add(slab(.44, .11, .06, .025, .012, 3), BLK, M4(0, 1.812, -.8)); for (const s of S2) { mt.add(bar([s * .16, 1.7, -.79], [s * .16, 1.77, -.8], .009, 6), BLK); dc.add(decal((u, v) => [lerp(-.2, .2, u), lerp(1.764, 1.86, v), -.8 + s * .033], 'taxi', 1, 1, 1e-6, s < 0).applyMatrix4(M4())); }
    dc.add(decal(cowlY(.955, 1.015, 0, 1), 'trim', 26, 1, .004, true));
    for (const s of S2) dc.add(decal((u, v) => { const y = lerp(.872, .945, v); return [s * tw(y), y, lerp(.58, 1.04, u)]; }, 'permit', 5, 1, .005, s > 0));
    for (const s of S2) dc.add(decal((u, v) => { const x = .3 * s + lerp(-.055, .055, u), y = lerp(.63, .74, v); let a = .5, d = .3; for (let i = 0; i < 14; i++) { if (shell(a, y)[0] < x) a += d; else a -= d; d *= .6; } return shell(a, y); }, 'flower', 4, 4, .005));
    dc.add(decal((u, v) => { const x = lerp(-.12, .12, u), p = v; return [x, lerp(1.648, 1.712, p), lerp(plan(1.625, .5)[1], frontZ(0) + .035, (lerp(1.648, 1.712, p) - 1.625) / .11) + .004 * x * x]; }, 'name', 4, 1, .008, true));
    // marigold garland across the bottom of the windscreen
    for (let i = 0; i <= 36; i++) { const t = i / 36, u = lerp(.16, .84, t), sw = abs(sin(t * PI * 4)), p = pt(u, 1.062 - .05 * sw, .024); mt.add(ball(p[0], p[1], p[2], .0165, .0145, .0165, 5, 4), i % 5 === 0 ? 0xb8260f : i & 1 ? 0xf08a08 : 0xf5b50f); }
    // lenses
    const lens = lathe([[.084, -.002], [.075, .006], [.055, .014], [.03, .0185], [0, .02]], 24, M4(0, HL[1], hz - .012, -PI / 2, 0, 0)); { const p = lens.attributes.position, u = lens.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, .5 + p.getX(i) / .17, .5 + (p.getY(i) - HL[1]) / .17); }
    const tl = new Bag(); for (const s of S2) { tl.add(slab(.094, .1, .024, .022, .008, 4), 0xffffff, M4(s * .405, .76, 1.362)); tl.add(ball(s * .22, .43, 1.372, .02, .02, .008, 10, 6), 0xffffff); }
    return { mt: mt.geo(), ch: ch.geo(), cv: cv.geo(), dc: dc.geo(), gl: gl.geo(), lens, tl: tl.geo(), w1: wheelGeo(.105), w2: wheelGeo(.115) };
  }
  /* painted panels for one colour scheme: main body, band, trim line, front mudguard */
  function paint(c) {
    const b = new Bag(dust(.42, .6)), S2 = [-1, 1];
    b.add(patch(cowl(0, 1), 38, 12), c.main); b.add(patch(tub(), NC, 6), c.main); b.add(patch(cowlY(1.045, 1.085), 24, 1), c.top);
    for (const s of S2) b.add(patch(cowlY(1.045, 1.62, s < 0 ? 0 : .895, s < 0 ? .105 : 1), 4, 6), c.top); b.add(patch(cowlY(1.53, 1.635), 24, 2), c.top); // posts and header
    b.add(patch((u, v) => { const p = shell(u, 1.625), w = abs(p[0]) * lerp(1, 1.06, v), t = HS + HT * pow(max(0, 1 - pow(min(1, w / HW), 2.7)), 1 / 2.7) - .03; return [p[0] * lerp(1, 1.06, v), lerp(1.625, max(1.6, t), v), lerp(p[1] * 0 + p[2], frontZ(w) + .035, v)]; }, 24, 2), c.top); // up to the hood lip
    // visor above the windscreen
    const vis = (u, v) => { const p = plan(1.6, lerp(.03, .97, u)), k = sstep(.02, .3, min(u, 1 - u)); return [p[0] * (1 + .03 * v), 1.612 - .03 * v * v, p[1] - .13 * v * k]; }; b.add(patch(vis, 22, 3, 0, [0, 1.3, -.6]), c.top); b.add(sweep([...Array(21)].map((_, i) => vis(i / 20, 1)), .007, 34, 5), c.top);
    // painted band and pin stripes
    b.add(patch(cowlY(.9, .945), 38, 1, .0025), c.band); b.add(patch(tub(.8, .846), NC, 1, .0025), c.band); b.add(patch(tub(.786, .793), NC, 1, .0028), c.line); b.add(patch(tub(.853, .86), NC, 1, .0028), c.line);
    // rolled edges: sill, wheel arch, belt, door openings
    const e1 = [], e2 = []; for (let i = 0; i <= NC; i++) { const z = tubP(i, .6)[2]; e1.push(tubP(i, tubBot(z))); e2.push(tubP(i, tubTop(z))); } b.add(sweep(e1, .008, 110, 5), c.main); b.add(sweep(e2, .011, 70, 5), c.trim);
    b.add(sweep([...Array(41)].map((_, i) => shell(i / 40, cowlBot(i / 40))), .009, 60, 5), c.main); for (const s of S2) b.add(sweep([...Array(9)].map((_, i) => shell(s < 0 ? 0 : 1, lerp(.305, 1.6, i / 8))), .012, 16, 7), c.trim);
    b.add(slab(.52, .2, .014, .03, .005, 4), c.main, M4(0, .72, 1.312)); // engine door
    // front mudguard hugging the wheel
    const mg = (u, v) => { const a = lerp(-.42, 2.75, u), x = (v - .5) * 2, r = .272 - .055 * pow(abs(x), 3.2) - .02 * sstep(.92, 1, u); return [x * .083, FW[1] + sin(a) * r, FW[2] - cos(a) * r]; }; b.add(patch(mg, 18, 6, 0, FW), c.guard); for (const v of [0, 1]) b.add(sweep([...Array(18)].map((_, i) => mg(i / 17, v)), .005, 28, 4), c.guard);
    // amber indicators, front and rear, and side repeaters
    const am = 0xe07a0a; for (const s of S2) { b.add(ball(s * .3, .8, shell(.5 + s * .165, .8)[2] - .012, .032, .032, .022, 16, 10), am); b.add(slab(.094, .062, .022, .02, .007, 4), am, M4(s * .405, .668, 1.36)); b.add(ball(s * .655, .72, .52, .012, .02, .03, 12, 8), am); }
    for (let i = 0; i < b.U.length / 2; i++) { b.U[i * 2] = (b.P[i * 3] * .9 + b.P[i * 3 + 2]) / 2; b.U[i * 2 + 1] = b.P[i * 3 + 1] / 2; } // grime is projected from the side and front
    return b.geo();
  }
  const SCHEMES = [
    { main: 0x14663a, top: 0xf0b414, band: 0xf0b414, line: 0xf3ead2, trim: 0x101112, guard: 0x14663a },
    { main: 0x0f1012, top: 0xf2b010, band: 0xf2b010, line: 0xf3ead2, trim: 0x1a1a1c, guard: 0xf2b010 },
  ];
  let G, M;
  function init() {
    if (G) return; G = build(); G.paint = SCHEMES.map(paint); const h = hoodTextures(), D = { side: THREE.DoubleSide, vertexColors: true }, grime = grimeTexture(); grime.wrapS = grime.wrapT = THREE.RepeatWrapping;
    M = {
      paint: new THREE.MeshPhysicalMaterial({ map: grime, roughness: .36, metalness: 0, clearcoat: .8, clearcoatRoughness: .14, ...D }), mt: mat(0xffffff, .78, 0, D), ch: mat(0xe9ebee, .2, .95, { vertexColors: true }),
      cv: mat(0xffffff, .86, 0, { map: h.map, bumpMap: h.bump, bumpScale: 1.4, side: THREE.DoubleSide }), gl: mat(0xffffff, .05, .1, { vertexColors: true, transparent: true, opacity: .26, envMapIntensity: 2.6, depthWrite: false, side: THREE.DoubleSide }),
      dc: mat(0xffffff, .5, 0, { map: decalTexture(), transparent: true, alphaTest: .03, depthWrite: false, side: THREE.DoubleSide }), lens: mat(0xdfe6ea, .08, .2, { emissive: 0xfff1d2, emissiveIntensity: 1.25 }), w: mat(0xffffff, .8, 0, { vertexColors: true }),
    };
    M.lens.emissiveMap = lensTexture();
  }
  let last = -1;
  return {
    async load() { init(); },
    make(which) { // which: 0 green and yellow, 1 black and yellow, otherwise random
      init(); const k = which === undefined ? (last = last < 0 || Math.random() < .3 ? Math.random() * 2 | 0 : 1 - last) : which, g = new THREE.Group(), tail = mat(0x9a0f0f, .22, 0, { emissive: 0xff1d10, emissiveIntensity: 1.1 }), wh = [];
      const put = (geo, m, cast) => { const o = new THREE.Mesh(geo, m); o.castShadow = cast; o.receiveShadow = true; o.userData.shared = true; g.add(o); return o; };
      put(G.paint[k], M.paint, true); put(G.mt, M.mt, true); put(G.cv, M.cv, true); put(G.ch, M.ch, false); put(G.dc, M.dc, false); put(G.lens, M.lens, false); put(G.tl, tail, false); put(G.gl, M.gl, false);
      for (const [x, y, z, geo] of [[...FW, G.w1], [-RW[0], RW[1], RW[2], G.w2], [...RW, G.w2]]) { const w = new THREE.Group(), o = new THREE.Mesh(geo, M.w); o.scale.setScalar(1.035); /* tyre reaches the road */ o.castShadow = o.receiveShadow = true; o.userData.shared = true; w.position.set(x, y, z); w.add(o); g.add(w); wh.push(w); }
      Object.assign(g.userData, { len: 2.7, wid: 1.35, v: 10, tail, wh }); return g;
    }
  };
})();
