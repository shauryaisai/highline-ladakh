/* Shared maths, noise, texture and mesh helpers. Owned by the lead: do not edit. */
'use strict';
const TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
function hash(x, y) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/* value noise 0..1, optionally repeating every px,py cells */
function noise(x, y, px, py) {
  let xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  let x1 = xi + 1, y1 = yi + 1;
  if (px) { xi = ((xi % px) + px) % px; x1 = ((x1 % px) + px) % px; }
  if (py) { yi = ((yi % py) + py) % py; y1 = ((y1 % py) + py) % py; }
  return lerp(lerp(hash(xi, yi), hash(x1, yi), fx), lerp(hash(xi, y1), hash(x1, y1), fx), fy);
}
function fbm(x, y, oct, px, py) {
  let a = .5, sum = 0, tot = 0;
  for (let i = 0; i < oct; i++) {
    sum += a * noise(x, y, px, py); tot += a; a *= .5; x *= 2; y *= 2; if (px) px *= 2; if (py) py *= 2;
  }
  return sum / tot;
}
function worley(x, y, p) { // returns F2-F1 and cell id value
  const xi = Math.floor(x), yi = Math.floor(y); let a = 9, b = 9, id = 0;
  for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
    const cx = (((xi + i) % p) + p) % p, cy = (((yi + j) % p) + p) % p;
    const dx = xi + i + hash(cx, cy + 71) - x, dy = yi + j + hash(cx + 37, cy) - y, d = Math.sqrt(dx * dx + dy * dy);
    if (d < a) { b = a; a = d; id = hash(cx + 5, cy + 9); } else if (d < b) b = d;
  }
  return [a, b - a, id];
}

function dataTex(size, srgb, buf) {
  const t = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = matchMedia('(pointer:coarse)').matches ? 4 : 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
function bake(size, strength, fn) { // fn(x,y) => [height, r,g,b]
  const H = new Float32Array(size * size), A = new Uint8Array(size * size * 4), N = new Uint8Array(size * size * 4);
  for (let j = 0, q = 0; j < size; j++) for (let i = 0; i < size; i++, q++) {
    const c = fn(i / size, j / size); H[q] = c[0];
    A[q * 4] = clamp(c[1], 0, 1) * 255; A[q * 4 + 1] = clamp(c[2], 0, 1) * 255; A[q * 4 + 2] = clamp(c[3], 0, 1) * 255; A[q * 4 + 3] = 255;
  }
  const m = size - 1;
  for (let j = 0, q = 0; j < size; j++) for (let i = 0; i < size; i++, q++) {
    const dx = (H[j * size + ((i + 1) & m)] - H[j * size + ((i - 1) & m)]) * strength, dy = (H[((j + 1) & m) * size + i] - H[((j - 1) & m) * size + i]) * strength;
    const l = 1 / Math.sqrt(dx * dx + dy * dy + 1);
    N[q * 4] = (-dx * l * .5 + .5) * 255; N[q * 4 + 1] = (-dy * l * .5 + .5) * 255; N[q * 4 + 2] = (l * .5 + .5) * 255; N[q * 4 + 3] = 255;
  }
  return { map: dataTex(size, true, A), normal: dataTex(size, false, N) };
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = matchMedia('(pointer:coarse)').matches ? 4 : 8; return t;
}

function mergeColored(parts) {
  const P = [], N = [], C = [], U = [];
  for (const [g0, r, gg, b] of parts) { const g = g0.index ? g0.toNonIndexed() : g0; const a = g.attributes; for (let i = 0; i < a.position.count; i++) { const x = a.position.getX(i), y = a.position.getY(i), z = a.position.getZ(i); P.push(x, y, z); U.push((x + z) * .45, (y + z * .6) * .45); const l = .75 + .5 * noise(x * 5 + 30, y * 5 + z * 4 + 30); N.push(a.normal.getX(i) + (noise(x * 4 + 9, y * 4 + 9) - .5) * .9, a.normal.getY(i) * l + .15, a.normal.getZ(i) + (noise(z * 4 + 9, y * 4 + 60) - .5) * .9); } for (let i = 0; i < g.attributes.position.count; i++) C.push(r, gg, b); }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); return o;
}

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function mat(color, rough, metal, extra) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough, metalness: metal || 0 }, extra)); }
function add(p, g, m, x, y, z, rx, ry, rz) { const o = new THREE.Mesh(g, m); o.position.set(x || 0, y || 0, z || 0); o.rotation.set(rx || 0, ry || 0, rz || 0); o.castShadow = true; p.add(o); return o; }
function rod(p, m, a, b, r, r2, seg) { // cylinder from a to b
  const d = b.clone().sub(a), o = new THREE.Mesh(new THREE.CylinderGeometry(r2 === undefined ? r : r2, r, d.length(), seg || 12), m);
  o.position.copy(a).addScaledVector(d, .5); o.quaternion.setFromUnitVectors(V3(0, 1, 0), d.normalize()); o.castShadow = true; p.add(o); return o;
}
function tube(p, m, pts, r, seg) { const o = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), seg || 28, r, 10), m); o.castShadow = true; p.add(o); return o; }
/* skin through cross-sections [z, halfWidth, top, bottom, squareness] */
function loft(st, seg, sub) {
  const S = []; for (let i = 0; i < st.length - 1; i++) for (let k = 0; k < sub; k++) {
    const t = k / sub, a = st[Math.max(0, i - 1)], b = st[i], c = st[i + 1], d = st[Math.min(st.length - 1, i + 2)];
    S.push(b.map((_, q) => .5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t)));
  } S.push(st[st.length - 1]);
  const P = [], U = [], I = [], z0 = st[0][0], z1 = st[st.length - 1][0], n = seg + 1, sp = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e);
  for (const [z, w, t, b, e] of S) for (let i = 0; i <= seg; i++) { const a = i / seg * TAU - Math.PI / 2; P.push(w * sp(Math.cos(a), e), (t + b) / 2 + (t - b) / 2 * sp(Math.sin(a), e), z); U.push(i / seg, (z - z0) / (z1 - z0)); }
  for (let r = 0; r < S.length - 1; r++) for (let i = 0; i < seg; i++) { const a = r * n + i, b = a + 1, c = a + n, d = c + 1; I.push(a, b, c, b, d, c); }
  for (const r of [0, S.length - 1]) { const s = S[r], c = P.length / 3; P.push(0, (s[2] + s[3]) / 2, s[0]); U.push(.5, r ? 1 : 0); for (let i = 0; i < seg; i++) { const a = r * n + i; r ? I.push(c, a, a + 1) : I.push(c, a + 1, a); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals();
  const N = g.attributes.normal; for (let r = 0; r < S.length; r++) { const a = r * n, b = a + seg, v = V3(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); }
  return g;
}
