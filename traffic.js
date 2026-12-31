/* Traffic: vehicle models made in code, and how they drive.
   A vehicle is a Group facing -z whose geometry is built once per type and shared.  Draws per vehicle: paint, trim, glass, tail
   lamps, contact shadow, 2-3 axles, and after dark one lamp-glow mesh and one light pool on the road.
   The auto-rickshaw comes from Auto.make() in auto.js. */
'use strict';
const TrafficParts = (() => {
  /* ---------- mesh builder: collects triangles into named buckets with colour + (roughness, metalness, glow) per vertex ---------- */
  const tmpC = new THREE.Color(), rgb = h => { tmpC.set(h); return [tmpC.r, tmpC.g, tmpC.b]; };
  const RUB = [.86, 0, 0], PLA = [.6, 0, 0], CLOTH = [.95, 0, 0], CHR = [.12, 1, 0], STEEL = [.42, .85, 0], ENA = [.34, .05, 0], PNT = [.36, .15, 0], WOOD = [.8, 0, 0];
  const WHITE = [8 / 1024, 1 - 8 / 1024]; // a plain white spot in every atlas, used by untextured parts
  class Kit {
    constructor() { this.b = {}; this.sym = false; this.fine = false; }
    bucket(n) { return this.b[n] || (this.b[n] = { p: [], n: [], c: [], r: [], u: [], i: [] }); }
    /* P,N flat arrays; I triangles (winding is corrected to agree with the normals); with sym on, a mirrored copy is added at -x */
    push(n, P, N, I, col, rm, U) {
      if (this.fine && n === 'trim') n = 'fine'; // cabins and trinkets: hidden far away, cast no shadow
      const b = this.bucket(n), fn = typeof col === 'function', c0 = fn ? null : rgb(col);
      for (const m of this.sym ? [1, -1] : [1]) {
        const o = b.p.length / 3;
        for (let i = 0; i < P.length; i += 3) { b.p.push(P[i] * m, P[i + 1], P[i + 2]); b.n.push(N[i] * m, N[i + 1], N[i + 2]); const c = c0 || rgb(col(P[i], P[i + 1], P[i + 2])); b.c.push(c[0], c[1], c[2]); b.r.push(rm[0], rm[1], rm[2]); const k = i / 3 * 2; U ? b.u.push(U[k], U[k + 1]) : b.u.push(WHITE[0], WHITE[1]); }
        for (let t = 0; t < I.length; t += 3) {
          const a = I[t] * 3, d = I[t + 1] * 3, e = I[t + 2] * 3, x1 = P[d] - P[a], y1 = P[d + 1] - P[a + 1], z1 = P[d + 2] - P[a + 2], x2 = P[e] - P[a], y2 = P[e + 1] - P[a + 1], z2 = P[e + 2] - P[a + 2];
          const nx = y1 * z2 - z1 * y2, ny = z1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2; if (nx * nx + ny * ny + nz * nz < 1e-16) continue;
          const w = nx * (N[a] + N[d] + N[e]) + ny * (N[a + 1] + N[d + 1] + N[e + 1]) + nz * (N[a + 2] + N[d + 2] + N[e + 2]) >= 0 === (m > 0);
          b.i.push(o + I[t], o + I[w ? t + 1 : t + 2], o + I[w ? t + 2 : t + 1]);
        }
      }
    }
    geo(n, g, col, rm, M, uv) {
      if (M) g.applyMatrix4(M); const P = g.attributes.position.array, N = g.attributes.normal.array, I = g.index ? g.index.array : Array.from({ length: P.length / 3 }, (_, i) => i);
      this.push(n, P, N, I, col, rm, uv ? g.attributes.uv.array : null); g.dispose();
    }
    /* smooth surface f(u,v)->[x,y,z]; normals by central differences, pointing away from c */
    grid(n, f, us, vs, col, rm, c, uv) {
      const P = [], N = [], I = [], U = [], e = 1e-3, W = vs.length;
      for (const u of us) for (const v of vs) {
        const p = f(u, v), a = f(u + e, v), b = f(u - e, v), d = f(u, v + e), g = f(u, v - e);
        const x1 = a[0] - b[0], y1 = a[1] - b[1], z1 = a[2] - b[2], x2 = d[0] - g[0], y2 = d[1] - g[1], z2 = d[2] - g[2]; let nx = y1 * z2 - z1 * y2, ny = z1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2, l = Math.hypot(nx, ny, nz);
        if (l < 1e-12) { nx = p[0] - c[0]; ny = p[1] - c[1]; nz = p[2] - c[2]; l = Math.hypot(nx, ny, nz) || 1; }
        if (nx * (p[0] - c[0]) + ny * (p[1] - c[1]) + nz * (p[2] - c[2]) < 0) l = -l; P.push(p[0], p[1], p[2]); N.push(nx / l, ny / l, nz / l); if (uv) U.push(...uv(u, v));
      }
      for (let i = 0; i < us.length - 1; i++) for (let j = 0; j < W - 1; j++) { const a = i * W + j; I.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
      this.push(n, P, N, I, col, rm, uv ? U : null);
    }
    /* box with rounded edges */
    box(n, w, h, d, x, y, z, col, rm, r, rx, ry, rz) {
      if ([w, h, d].sort((a, b) => a - b)[1] < .055) return this.slab(n, w, h, d, x, y, z, col, rm, rx, ry, rz); // thin strips need no rounding
      if ((r === undefined ? .02 : r) <= .025) return this.chamfer(n, w / 2, h / 2, d / 2, col, rm, r === undefined ? .02 : r, M4(x, y, z, rx, ry, rz));
      const g = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3), P = g.attributes.position, N = g.attributes.normal, H = [w / 2, h / 2, d / 2]; r = Math.min(r === undefined ? .02 : r, H[0], H[1], H[2]);
      for (let i = 0; i < P.count; i++) { let q = [P.getX(i), P.getY(i), P.getZ(i)], k = q.map((v, a) => (Math.abs(v) > .4 ? Math.sign(v) * H[a] : Math.sign(v) * (H[a] - r))), o = k.map((v, a) => clamp(v, r - H[a], H[a] - r)), t = k.map((v, a) => v - o[a]), l = Math.hypot(...t) || 1; P.setXYZ(i, o[0] + t[0] / l * r, o[1] + t[1] / l * r, o[2] + t[2] / l * r); N.setXYZ(i, t[0] / l, t[1] / l, t[2] / l); }
      this.geo(n, g, col, rm, M4(x, y, z, rx, ry, rz));
    }
    /* 44-triangle box: flat faces joined by one smooth-shaded bevel */
    chamfer(n, a, b, c, col, rm, r, M) {
      const H = [a, b, c], P = [], N = [], I = [], S = [-1, 1], id = (ax, s) => ax * 8 + (s[0] > 0) * 4 + (s[1] > 0) * 2 + (s[2] > 0); r = Math.min(r, a * .9, b * .9, c * .9);
      for (let ax = 0; ax < 3; ax++) for (const i of S) for (const j of S) for (const k of S) { const s = [i, j, k]; P.push(...s.map((v, q) => v * (q === ax ? H[q] : H[q] - r))); N.push(...s.map((v, q) => q === ax ? v : 0)); }
      const quad = (p, q, u, v) => I.push(p, q, u, q, v, u);
      for (let ax = 0; ax < 3; ax++) { const o = [0, 1, 2].filter(q => q !== ax), at = (x, i, j) => { const s = []; s[ax] = x; s[o[0]] = i; s[o[1]] = j; return s; }; for (const x of S) quad(id(ax, at(x, -1, -1)), id(ax, at(x, 1, -1)), id(ax, at(x, -1, 1)), id(ax, at(x, 1, 1))); for (const i of S) for (const j of S) quad(id(o[0], at(-1, i, j)), id(o[0], at(1, i, j)), id(o[1], at(-1, i, j)), id(o[1], at(1, i, j))); }
      for (const i of S) for (const j of S) for (const k of S) I.push(id(0, [i, j, k]), id(1, [i, j, k]), id(2, [i, j, k]));
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I); this.geo(n, g, col, rm, M);
    }
    slab(n, w, h, d, x, y, z, col, rm, rx, ry, rz) { this.geo(n, new THREE.BoxGeometry(w, h, d), col, rm, M4(x, y, z, rx, ry, rz)); } // sharp and cheap
    /* solid of revolution: profile [[radius, along]...] from a towards b (unit length unless given) */
    rev(n, prof, a, b, col, rm, seg) { const d = V3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize(), g = new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(Math.max(p[0], 1e-4), p[1])), seg || 16); this.geo(n, g, col, rm, new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), d)).setPosition(a[0], a[1], a[2])); }
    rod(n, a, b, r, col, rm, seg) { const d = b.map((v, i) => Math.abs(v - a[i])), k = d.indexOf(Math.min(...d)); this.sweep(n, [a, b], circ(r, seg || 8), [0, 1, 2].map(i => +(i === k)), col, rm); }
    limb(n, a, b, r1, r2, col, rm, seg) { const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), P = []; for (let i = 0; i <= 3; i++) { const t = i / 3 * Math.PI / 2; P.push([r1 * Math.sin(t), -r1 * Math.cos(t)]); } for (let i = 0; i <= 3; i++) { const t = i / 3 * Math.PI / 2; P.push([r2 * Math.cos(t), L + r2 * Math.sin(t)]); } this.rev(n, P, a, b, col, rm, seg || 12); }
    ball(n, x, y, z, a, b, c, col, rm, sx, sy, cut) { this.geo(n, new THREE.SphereGeometry(1, Math.min(sx || 14, a < .05 ? 8 : 99), Math.min(sy || 10, a < .05 ? 5 : 99), 0, TAU, 0, cut || Math.PI), col, rm, new THREE.Matrix4().makeScale(a, b, c).setPosition(x, y, z)); }
    /* closed section [[a,b,na,nb]...] carried along a path of [x,y,z] */
    sweep(n, path, sec, up, col, rm, loop) {
      const P = [], N = [], I = [], pts = path.map(p => V3(...p)), S = sec.length, U0 = V3(...up), L = pts.length;
      for (let i = 0; i < L; i++) {
        const T = pts[loop ? (i + 1) % L : Math.min(i + 1, L - 1)].clone().sub(pts[loop ? (i + L - 1) % L : Math.max(0, i - 1)]).normalize(), A = T.clone().cross(U0).normalize(), B = A.clone().cross(T).normalize();
        for (const s of sec) { P.push(pts[i].x + A.x * s[0] + B.x * s[1], pts[i].y + A.y * s[0] + B.y * s[1], pts[i].z + A.z * s[0] + B.z * s[1]); N.push(A.x * s[2] + B.x * s[3], A.y * s[2] + B.y * s[3], A.z * s[2] + B.z * s[3]); }
        if (i < L - 1 || loop) for (let j = 0; j < S; j++) { const a = i * S + j, b = i * S + (j + 1) % S, c = (a + S) % (L * S), d = (b + S) % (L * S); I.push(a, b, c, b, d, c); }
        if (!loop && (i === 0 || i === L - 1)) { T.multiplyScalar(i ? 1 : -1); (this._cap || (this._cap = [])).push([i, T]); }
      }
      for (const [i, T] of this._cap || []) { const o = P.length / 3; for (let j = 0; j < S; j++) { const q = (i * S + j) * 3; P.push(P[q], P[q + 1], P[q + 2]); N.push(T.x, T.y, T.z); } for (let j = 1; j < S - 1; j++) I.push(o, o + j, o + j + 1); } this._cap = null;
      this.push(n, P, N, I, col, rm);
    }
    tube(n, pts, r, col, rm, seg, sides) { const c = new THREE.CatmullRomCurve3(pts.map(p => V3(...p)), false, 'centripetal').getPoints(seg || 16).map(p => [p.x, p.y, p.z]); const d = pts[pts.length - 1].map((v, i) => Math.abs(v - pts[0][i])), k = d.indexOf(Math.min(...d)); this.sweep(n, c, circ(r, sides || 7), [0, 1, 2].map(i => +(i === k)), col, rm); }
    /* textured quad: rect in atlas pixels, corners bl br tr tl */
    pic(n, R, a, b, c, d, rm, col) { const e1 = b.map((v, i) => v - a[i]), e2 = d.map((v, i) => v - a[i]), N = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...N), nn = N.map(v => v / l), u0 = (R[0] + 1) / 1024, u1 = (R[0] + R[2] - 1) / 1024, v1 = 1 - (R[1] + 1) / 1024, v0 = 1 - (R[1] + R[3] - 1) / 1024; const s = this.sym; this.sym = false; this.push(n, [...a, ...b, ...c, ...d], [...nn, ...nn, ...nn, ...nn], [0, 1, 2, 0, 2, 3], col || 0xffffff, rm, [u0, v0, u1, v0, u1, v1, u0, v1]); this.sym = s; }
    build() { const out = {}; for (const k in this.b) { const b = this.b[k], g = new THREE.BufferGeometry(), F = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); F('position', b.p, 3); F('normal', b.n, 3); F('color', b.c, 3); F('rm', b.r, 3); F('uv', b.u, 2); g.setIndex(b.i); g.computeBoundingSphere(); out[k] = g; } this.b = {}; return out; }
  }
  const M4 = (x, y, z, rx, ry, rz) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)).setPosition(x || 0, y || 0, z || 0);
  const circ = (r, n) => Array.from({ length: n }, (_, i) => { const a = i / n * TAU, c = Math.cos(a), s = Math.sin(a); return [r * c, r * s, c, s]; });
  const rsec = (w, h, e, n) => Array.from({ length: n || 14 }, (_, i, N) => { const a = (i + .5) / (n || 14) * TAU, c = Math.cos(a), s = Math.sin(a), f = (v, q) => Math.sign(v) * Math.pow(Math.abs(v), q), k = 2 / (e || 4), nx = f(c, 2 - k) / w, ny = f(s, 2 - k) / h, l = Math.hypot(nx, ny); return [w / 2 * f(c, k), h / 2 * f(s, k), nx / l, ny / l]; });
  const span = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
  const both = (K, f) => { f(1); f(-1); };
  function poly(pts, r, C) { // rounded polygon outline (z,y)
    const S = new (C || THREE.Shape)(), n = pts.length;
    pts.forEach((p, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]), q = Math.min(p[2] === undefined ? r : p[2], la * .45, lb * .45); S[i ? 'lineTo' : 'moveTo'](p[0] + (a[0] - p[0]) / la * q, p[1] + (a[1] - p[1]) / la * q); S.quadraticCurveTo(p[0], p[1], p[0] + (b[0] - p[0]) / lb * q, p[1] + (b[1] - p[1]) / lb * q); });
    S.closePath(); return S;
  }
  const inset = (pts, d) => { const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length, x = pts.map(p => p[0]), y = pts.map(p => p[1]), kx = 1 - 2 * d / (Math.max(...x) - Math.min(...x)), ky = 1 - 2 * d / (Math.max(...y) - Math.min(...y)); return pts.map(p => [cx + (p[0] - cx) * kx, cy + (p[1] - cy) * ky, ...p.slice(2)]); };

  /* ---------- body shell below the windows ----------
     W half width, zf/zr ends, sill, top(z), arches [[z,r]], wy arch centre height, cab [z0,z1] open part, rc corner radius seen from above, rt radius of the nose edge, rs shoulder radius */
  function shell(K, p) {
    const L = p.zr - p.zf, rc = p.rc, rs = p.rs, mid = (p.zf + p.zr) / 2;
    const near = (z, r) => { const d = Math.min(z - p.zf, p.zr - z), t = clamp((r - d) / r, 0, 1); return r * (1 - Math.sqrt(Math.max(0, 1 - t * t))); };
    const plan = z => { const f = clamp((mid - z) / (L / 2), 0, 1), r = clamp((z - mid) / (L / 2), 0, 1); return p.W - (p.tf || 0) * f * f * f - (p.tr || 0) * r * r * r - near(z, rc); };
    const top = z => p.top(z) - near(z, p.rt);
    const X = (z, y) => { let x = plan(z) - (p.barrel || 0) * Math.pow((y - p.ym) / .4, 2); if (p.crease) x += .016 * Math.exp(-Math.pow((y - p.crease) / .03, 2)) - .012 * sstep(p.crease, p.crease - .05, y); for (const a of p.arches) { const d = Math.hypot(z - a[0], y - p.wy) - a[1]; if (d < .2) x += (p.bulge || 0) * Math.pow(1 - clamp(d / .2, 0, 1), 2); } return x; };
    const yb = z => { let y = p.sill + near(z, rc) * .6; for (const a of p.arches) { const d = Math.abs(z - a[0]); if (d < a[1]) y = Math.max(y, p.wy + Math.sqrt(a[1] * a[1] - d * d)); } return y; };
    const F = (z, v) => {
      const yt = top(z), y1 = yt - rs;
      if (v <= 1) { const y = lerp(yb(z), y1, v); return [X(z, y), y, z]; }
      const x1 = X(z, y1); if (v <= 2) { const t = (v - 1) * Math.PI / 2; return [x1 - rs * (1 - Math.cos(t)), y1 + rs * Math.sin(t), z]; }
      const xe = p.cab && z > p.cab[0] && z < p.cab[1] ? x1 - rs - .07 : 0, x = lerp(x1 - rs, xe, v - 2), k = x / (x1 - rs); return [x, yt + (xe ? 0 : (p.crown || .03) * (1 - k * k)), z];
    };
    const st = new Set(); const put = z => { if (z > p.zf + 1e-4 && z < p.zr - 1e-4) st.add(+z.toFixed(4)); };
    for (const r of [rc, p.rt]) for (let i = 1; i <= 5; i++) { const d = r * (1 - Math.cos(i / 5 * Math.PI / 2)); put(p.zf + d); put(p.zr - d); }
    for (const a of p.arches) { for (let i = 0; i <= 14; i++) put(a[0] + a[1] * Math.cos(i / 14 * Math.PI) * .9995); put(a[0] - a[1] - .001); put(a[0] + a[1] + .001); }
    for (let z = p.zf; z < p.zr; z += .21) put(z); const all = [p.zf, ...[...st].sort((a, b) => a - b), p.zr];
    const cuts = p.cab ? [[p.zf, p.cab[0]], [p.cab[0] + .001, p.cab[1] - .001], [p.cab[1], p.zr]] : [[p.zf, p.zr]], vs = [...span(0, 1, 9), 1.33, 1.67, 2, 2.3, 2.65, 3], C = [0, .45, mid];
    K.sym = true;
    for (const [a, b] of cuts) { if (b - a < .02) continue; const us = [a, ...all.filter(z => z > a + .004 && z < b - .004), b]; K.grid('paint', (z, v) => F(clamp(z, p.zf, p.zr), clamp(v, 0, 3)), us, vs, p.col || 0xffffff, PNT, C); }
    for (const [ze, d] of [[p.zf, -1], [p.zr, 1]]) K.grid('paint', (u, v) => { const q = F(ze, clamp(v, 0, 3)); return [q[0] * u, q[1], ze]; }, [0, 1], [...span(0, 1, 8), 1.5, 2, 2.5, 3], p.col || 0xffffff, PNT, [0, .5, ze - d]);
    for (const a of p.arches) { const low = Math.asin(clamp((p.sill + .02 - p.wy) / a[1], -.5, .9)); // dark wheel wells
      K.grid('trim', (t, w) => [w, p.wy + Math.sin(t) * (a[1] - .004), a[0] + Math.cos(t) * (a[1] - .004)], span(low, Math.PI - low, 14), [X(a[0], p.wy + a[1]) - .004, X(a[0], p.wy + a[1]) - .5], 0x0d0d0e, RUB, [.6, p.wy + 3, a[0]]);
    }
    K.sym = false; K.slab('trim', p.W * 2 - .5, .05, L - .3, 0, p.sill + .06, mid, 0x101011, RUB);
    return { X, F, top, yb, plan, sill: p.sill };
  }
  /* thin dark line on the body side: pts in (z,y) */
  function seam(K, B, pts, w, col, off) { for (const s of [1]) { const c = []; for (let i = 0; i < pts.length - 1; i++) { const n = Math.max(1, Math.ceil(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]) / .12)); for (let k = i ? 1 : 0; k <= n; k++) { const z = lerp(pts[i][0], pts[i + 1][0], k / n), y = lerp(pts[i][1], pts[i + 1][1], k / n); c.push([B.X(z, y) + (off || 0), y, z]); } } K.sweep('trim', c, [[0, w / 2, 0, 1], [.0025, 0, 1, 0], [0, -w / 2, 0, -1], [-.003, 0, -1, 0]].map(q => [q[1], q[0], 0, 1]), [1, 0, 0], col === undefined ? 0x060607 : col, RUB); } }
  /* patch lying on the body side */
  const skin = (K, B, s, z0, z1, y0, y1, col, rm, R, off) => { const m = K.sym; K.sym = false; K.grid('trim', (z, y) => [s * (B.X(z, y) + (off || .004)), y, z], span(z0, z1, Math.ceil((z1 - z0) / .25)), span(y0, y1, 3), col, rm, [0, (y0 + y1) / 2, (z0 + z1) / 2], R && ((z, y) => { const a = (z - z0) / (z1 - z0); return [(R[0] + 1 + (s > 0 ? 1 - a : a) * (R[2] - 2)) / 1024, 1 - (R[1] + 1 + (1 - (y - y0) / (y1 - y0)) * (R[3] - 2)) / 1024]; })); K.sym = m; };
  /* wheel-arch lip */
  const flare = (K, B, a, wy, r, w, h, col, rm) => { K.sym = true; const x = B.X(a, wy + r); const low = Math.asin(clamp((B.sill - .02 - wy) / r, -.5, .9)); K.sweep('trim', span(low, Math.PI - low, 16).map(t => [x - .02, wy + Math.sin(t) * (r + h * .3), a + Math.cos(t) * (r + h * .3)]), rsec(h, w, 3.2, 10), [1, 0, 0], col, rm); K.sym = false; };

  /* ---------- cabin above the belt line ----------
     a0,d0: foot of windscreen and of the rear edge, a1,d1: their tops, y0 belt, roof(z) underside line, Wb/Wr half widths, wins: window outlines (z,y) */
  function cabin(K, p) {
    const y1 = p.roof((p.a1 + p.d1) / 2), xg = (y, z) => { const t = (y - p.y0) / (y1 - p.y0); return p.Wb + (p.Wr - p.Wb) * t + .02 * Math.sin(clamp(t, 0, 1) * Math.PI); };
    const out = [[p.a0, p.y0, 0], ...span(p.a1, p.d1, 10).map(z => [z, p.roof(z), 0]), [p.d0, p.y0, 0]], sh = new THREE.Shape(); out.forEach((q, i) => i ? sh.lineTo(q[0], q[1]) : sh.moveTo(q[0], q[1])); sh.closePath();
    const bend = (g, off) => { const P = g.attributes.position; for (let i = 0; i < P.count; i++) { const z = P.getX(i), y = P.getY(i), d = P.getZ(i); P.setXYZ(i, xg(y, z) + off - d, y, z); } g.computeVertexNormals(); return g; };
    const fixN = g => { const N = g.attributes.normal; for (let i = 0; i < N.count; i++) if (N.getX(i) < 0) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i)); return g; };
    K.sym = true;
    for (const w of p.wins) sh.holes.push(poly(w, p.wr, THREE.Path)); let g = new THREE.ExtrudeGeometry(sh, { depth: .045, bevelEnabled: false, curveSegments: 5 }); bend(g, 0);
    K.geo('paint', g, p.col || 0xffffff, PNT);
    for (const w of p.wins) {
      K.geo('glass', fixN(bend(new THREE.ShapeGeometry(poly(inset(w, -.01), p.wr), 5), -.024)), p.tint || 0x223034, [.04, 0, 0]);
      const r = poly(inset(w, -.014), p.wr); r.holes.push(poly(inset(w, .014), p.wr, THREE.Path)); K.geo('trim', fixN(bend(new THREE.ShapeGeometry(r, 5), .004)), 0x0b0b0c, RUB); // rubber seal
    }
    for (const q of p.blacks || []) K.geo('trim', fixN(bend(new THREE.ShapeGeometry(poly(q, .005), 2), .0035)), 0x0b0c0e, [.25, 0, 0]);
    K.sym = false;
    /* front and rear screens */
    const screen = (z0, z1, yb, yt, bow, off, ins) => (u, v) => { const y = lerp(yb, yt, v); return [u * (xg(y, 0) - ins), y, lerp(z0, z1, v) + bow * (1 - u * u) + off]; };
    const pane = (z0, z1, yb, yt, bow, d, m, frame, split) => {
      const f = screen(z0, z1, yb, yt, bow, 0, .012), c = [0, (yb + yt) / 2, z0 - d * 3], fo = screen(z0, z1, yb, yt, bow, d * .004, .012), M = m || [.07, .08, .09];
      const strip = (b, col, rm, u0, u1, v0, v1, fn) => K.grid(b, fn || fo, span(u0, u1, u1 - u0 > .5 ? 12 : 1), span(v0, v1, v1 - v0 > .5 ? 4 : 1), col, rm, c);
      const [ms, mb, mt] = M, fb = frame ? 'paint' : 'trim', fc = frame ? p.col || 0xffffff : 0x0b0b0c, fr = frame ? PNT : [.3, 0, 0];
      strip('glass', p.tint || 0x223034, [.04, 0, 0], -1 + ms * .8, 1 - ms * .8, mb * .8, 1 - mt * .8, f);
      strip(fb, fc, fr, -1, -1 + ms, 0, 1); strip(fb, fc, fr, 1 - ms, 1, 0, 1); strip(fb, fc, fr, -1 + ms, 1 - ms, 0, mb); strip(fb, fc, fr, -1 + ms, 1 - ms, 1 - mt, 1);
      if (split) strip(fb, fc, fr, -.02, .02, mb, 1 - mt); return f;
    };
    const ws = pane(p.a0, p.a1, p.y0, p.roof(p.a1), -(p.bow || .06), -1, p.mf, p.ff, p.split), rw = p.noRear ? null : pane(p.d0, p.d1, p.y0, p.roof(p.d1), p.bowR || .04, 1, p.mr, p.fr);
    /* pillars round off the corners between side panel and screens */
    K.sym = true; const pr = p.pr || .03;
    for (const [z0, z1, d] of [[p.a0, p.a1, 1], [p.d0, p.d1, -1]]) { const yt = p.roof(z1) + .005; K.sweep('paint', span(0, 1, 6).map(t => { const y = lerp(p.y0 - .02, yt, t); return [xg(y, 0) - pr * .75, y, lerp(z0, z1, t) + d * pr * .6]; }), circ(pr, 10), [1, 0, 0], p.col || 0xffffff, PNT); }
    K.sym = false;
    /* roof skin and headlining */
    const zc = (p.a1 + p.d1) / 2, zh = (p.d1 - p.a1) / 2 + (p.over || .03), e = p.re || 5, U = span(-1, 1, 16).map(t => Math.sin(t * Math.PI / 2)), wr = xg(y1, 0) + .004;
    const rf = (dy, k) => (u, v) => { u = clamp(u, -1, 1); v = clamp(v, -1, 1); const z = zc + v * zh * k, bo = (v < 0 ? -(p.bow || .06) : (p.bowR || .04)) * (1 - u * u) * Math.pow(Math.abs(v), 3), q = Math.sqrt(Math.max(0, (1 - Math.pow(Math.abs(u), e)) * (1 - Math.pow(Math.abs(v), e * 1.4)))); return [u * wr * k, p.roof(clamp(z, p.a1, p.d1)) - .012 + p.rh * q + dy, z + bo]; };
    K.grid('paint', rf(0, 1), U, U, p.roofCol || p.col || 0xffffff, PNT, [0, 0, zc]);
    K.grid('trim', (u, v) => { const q = rf(-.02, .97)(u, v); return [q[0], Math.min(q[1], p.roof(clamp(q[2], p.a1, p.d1)) + .005), q[2]]; }, span(-1, 1, 6), span(-1, 1, 6), 0x9a958a, CLOTH, [0, 9, zc]);
    return { xg, ws, rw, roofY: (x, z) => rf(0, 1)(x / wr, (z - zc) / zh)[1] };
  }

  /* ---------- small parts ---------- */
  function lampRound(K, x, y, z, r, d) { // chrome bowl, bulb, clear cover; d = -1 facing front
    K.rev('trim', [[r * .15, .07], [r * .5, .06], [r * .8, .03], [r * .97, 0]], [x, y, z - d * .06], [x, y, z - d * 1.06], 0xf4f6f8, [.12, 1, .25], 20);
    K.rev('trim', [[r * .95, -.01], [r * 1.12, -.02], [r * 1.18, .005], [r * 1.12, .04]], [x, y, z - d * .04], [x, y, z + d], 0xd8dade, CHR, 20);
    K.ball('trim', x, y, z - d * .035, r * .3, r * .3, r * .3, 0xfff2d2, [.3, 0, 3], 10, 8);
    K.rev('glass', [[0, .035], [r * .5, .028], [r * .85, .01], [r, -.005]], [x, y, z - d * .02], [x, y, z + d], 0xc9d4d8, [.03, 0, 0], 20);
  }
  function lampBox(K, x, y, z, w, h, d, tail) { // rectangular lamp: reflector bucket with bulb and cover, or red/amber/white cluster
    if (!tail) { K.box('trim', w + .03, h + .03, .05, x, y, z - d * .035, 0x111113, PLA, .02); K.box('trim', w, h, .03, x, y, z - d * .018, 0xe8ecf0, [.16, 1, .2], .012); for (const o of w > h * 1.5 ? [-.22, .22] : [0]) K.ball('trim', x + o * w, y, z - d * .004, h * .27, h * .27, .02, 0xfff2d2, [.25, .2, 2.4], 12, 8); K.box('glass', w + .012, h + .012, .03, x, y, z + d * .008, 0xd2dade, [.03, 0, 0], .014); return; }
    K.box('trim', w + .03, h + .03, .04, x, y, z - d * .012, 0x121214, PLA, .012); const v = h > w, n = [.5, .27, .23]; let o = -.5; for (let i = 0; i < 3; i++) { const c = (o + n[i] / 2); o += n[i]; const W = v ? w : w * n[i] - .008, H = v ? h * n[i] - .008 : h, X = v ? x : x + Math.sign(x || 1) * c * w, Y = v ? y + c * h : y; K.box(i === 0 ? 'tail' : 'trim', W, H, .035, X, Y, z + d * .008, i === 1 ? 0xe07a14 : i === 2 ? 0xe9e6e0 : 0xffffff, [.12, 0, i === 1 ? .1 : 0], .01); }
  }
  const COMMON_PLATES = [[16, 40, 200, 48], [232, 40, 200, 48], [448, 40, 200, 48], [664, 40, 200, 48]]; // in the shared atlas
  const plate = (K, i, y, z, d, w, h) => { const PLATES = K.plates || COMMON_PLATES; w /= 2; h /= 2; K.box('trim', w * 2 + .02, h * 2 + .02, .014, 0, y, z - d * .009, 0x18181a, PLA, .005); d < 0 ? K.pic('trim', PLATES[i], [w, y - h, z], [-w, y - h, z], [-w, y + h, z], [w, y + h, z], ENA) : K.pic('trim', PLATES[i], [-w, y - h, z], [w, y - h, z], [w, y + h, z], [-w, y + h, z], ENA); };
  function mirror(K, x, y, z, w, h, col, arm) { K.sym = false; for (const s of [1, -1]) { K.box(col === null ? 'paint' : 'trim', w, h, .1, s * (x + w / 2), y, z, col === null ? 0xffffff : col, col === null ? PNT : PLA, .045); K.box('trim', w * .82, h * .8, .01, s * (x + w / 2), y, z + .05, 0xb9c6cf, [.04, 1, 0], .004); K.rod('trim', [s * (x - (arm || .08)), y - h * .4, z - .02], [s * (x + .03), y - h * .2, z], .014, 0x141416, PLA); } }
  const SKIN = 0x8a5a3c;
  function person(K, x, y, z, o) { // seated; (x,y,z) = hip point; hands on a wheel in front if o.wheel
    const c = o.shirt, h = y + .66, sk = o.skin || SKIN;
    K.limb('trim', [x, y, z], [x, y + .4, z + .06], .15, .165, c, CLOTH, 14); K.sym = false; K.limb('trim', [x - .13, y + .44, z + .06], [x + .13, y + .44, z + .06], .085, .085, c, CLOTH);
    K.limb('trim', [x, y + .48, z + .05], [x, y + .58, z + .03], .055, .052, sk, [.6, 0, 0]); K.ball('trim', x, h, z + .01, .082, .112, .098, sk, [.55, 0, 0]); K.ball('trim', x, h - .012, z - .09, .016, .024, .022, sk, [.55, 0, 0], 8, 6);
    if (o.turban) { K.ball('trim', x, h + .055, z + .025, .118, .085, .128, o.turban, CLOTH, 16, 10); K.ball('trim', x, h - .075, z - .02, .072, .07, .085, 0x15110f, CLOTH); } else if (o.cap) { K.ball('trim', x, h + .03, z + .02, .094, .095, .11, o.cap, CLOTH, 14, 8, 1.6); K.box('trim', .13, .012, .09, x, h + .036, z - .115, o.cap, CLOTH, .006); } else K.ball('trim', x, h + .018, z + .022, .09, .108, .1, 0x14110f, [.7, 0, 0], 14, 8, 1.75);
    if (o.legs !== false) for (const s of [-1, 1]) K.limb('trim', [x + s * .09, y - .02, z - .05], [x + s * .11, y + .02, z - .42], .08, .06, 0x2a2f3a, CLOTH, 10);
    const w = o.wheel; for (const s of [-1, 1]) { const S = [x + s * .185, y + .42, z + .05], E = w ? [x + s * .25, y + .2, z - .16] : [x + s * .22, y + .16, z + .02], H = w ? [w[0] + s * .15, w[1] + .06, w[2] + .02] : [x + s * .1, y + .1, z - .22]; K.limb('trim', S, E, .058, .046, c, CLOTH, 10); K.limb('trim', E, H, .044, .032, w ? sk : c, CLOTH, 10); K.ball('trim', H[0], H[1], H[2], .035, .04, .045, sk, [.6, 0, 0], 8, 6); }
  }
  function steering(K, x, y, z, r, tilt) { const p = []; for (let i = 0; i < 22; i++) { const a = i / 22 * TAU; p.push([x + r * Math.cos(a), y + r * Math.sin(a) * Math.cos(tilt), z + r * Math.sin(a) * Math.sin(tilt)]); } K.sweep('trim', p, circ(.014, 6), [0, Math.sin(tilt), -Math.cos(tilt)], 0x121213, PLA, true); K.rod('trim', [x - r, y, z], [x + r, y, z], .012, 0x1a1a1c, PLA, 6); K.rod('trim', [x, y, z], [x, y - .16, z - .3], .025, 0x121213, PLA, 8); }
  function seat(K, x, y, z, w, col) { K.box('trim', w, .15, .5, x, y, z, col, CLOTH, .055); K.box('trim', w, .62, .15, x, y + .33, z + .25, col, CLOTH, .06, .16); K.box('trim', w * .55, .17, .1, x, y + .74, z + .33, col, CLOTH, .04, .1); for (const s of [-1, 1]) K.rod('trim', [x + s * .06, y + .6, z + .3], [x + s * .06, y + .7, z + .325], .008, 0x8a8a8a, STEEL, 6); }

  /* ---------- wheels: one mesh per axle, centred on the axle ---------- */
  function tyre(K, x, r, w, rim, lug, s, hid) { // s = outward side
    const h = w / 2, P = [[rim * .96, -h * .78], [rim * 1.05, -h * .92], [lerp(rim, r, .5), -h * 1.02], [r * .94, -h * .95], [r * .985, -h * .78], [r, -h * .45], [r, -h * .13], [r - .012, -h * .1], [r - .012, h * .1], [r, h * .13], [r, h * .45], [r * .985, h * .78], [r * .94, h * .95], [lerp(rim, r, .5), h * 1.02], [rim * 1.05, h * .92], [rim * .96, h * .78]];
    K.rev('wheel', P, [x, 0, 0], [x + s, 0, 0], 0x191919, RUB, hid ? 18 : 32); if (hid) return;
    const n = Math.round(TAU * r / (lug ? .085 : .06)); for (let i = 0; i < n; i++) for (const e of [-1, 1]) { const a = (i + (e > 0 ? .5 : 0)) / n * TAU; const q = TAU / n * .28, R = r + (lug ? .012 : .005), y0 = x + e * h * .3, y1 = x + e * h * .94, V = []; for (const [t, rr] of [[a - q, r - .004], [a - q, R], [a + q, R], [a + q, r - .004]]) for (const y of [y0, y1]) V.push([y, Math.cos(t) * rr, Math.sin(t) * rr]);
      for (let f = 0; f < 3; f++) { const v = [0, 1, 2, 3].map(j => V[f * 2 + j]), t = f === 1 ? a : a + (f ? 1 : -1) * Math.PI / 2, N = [0, Math.cos(t), Math.sin(t)]; K.push('wheel', v.flat(), [...N, ...N, ...N, ...N], [0, 1, 2, 1, 3, 2], 0x1d1d1d, RUB); } }
    K.rev('wheel', [[lerp(rim, r, .55), h * 1.022], [lerp(rim, r, .58), h * 1.035], [lerp(rim, r, .61), h * 1.022]], [x, 0, 0], [x + s, 0, 0], 0x2a2a2a, RUB, 24);
  }
  function alloy(K, x, s, rim, w, col, dark, n) {
    const h = w / 2; K.rev('wheel', [[rim * .98, h * .8], [rim * 1.02, h * .86], [rim * .99, h * .9], [rim * .93, h * .78], [rim * .9, h * .3], [rim * .88, -h * .7]], [x, 0, 0], [x + s, 0, 0], col, [.28, .8, 0], 28);
    K.rev('wheel', [[0, -h * .1], [rim * .72, -h * .1], [rim * .72, -h * .2]], [x, 0, 0], [x + s, 0, 0], 0x6d6a66, [.35, .9, 0], 24); K.rev('wheel', [[0, -h * .3], [rim * .92, -h * .3]], [x, 0, 0], [x + s, 0, 0], 0x0c0c0d, RUB, 20);
    for (let i = 0; i < n; i++) for (const o of [-.13, .13]) { const a = i / n * TAU + o * .9, a2 = i / n * TAU + o * 1.7, p = (r, t, d) => [x + s * d, Math.cos(t) * r, Math.sin(t) * r]; K.sweep('wheel', [p(rim * .14, a, h * .52), p(rim * .5, lerp(a, a2, .5), h * .66), p(rim * .95, a2, h * .74)], rsec(rim * .13, .035, 3, 6), [1, 0, 0], col, [.28, .8, 0]); }
    K.rev('wheel', [[rim * .25, h * .3], [rim * .25, h * .55], [rim * .2, h * .64], [0, h * .66]], [x, 0, 0], [x + s, 0, 0], col, [.3, .8, 0], 18); K.rev('wheel', [[rim * .13, h * .6], [rim * .12, h * .7], [0, h * .72]], [x, 0, 0], [x + s, 0, 0], dark, PLA, 14);
    for (let i = 0; i < 5; i++) { const a = (i + .5) / 5 * TAU; K.rod('wheel', [x + s * h * .5, Math.cos(a) * rim * .2, Math.sin(a) * rim * .2], [x + s * h * .68, Math.cos(a) * rim * .2, Math.sin(a) * rim * .2], .009, 0x222222, STEEL, 6); }
  }
  function steelRim(K, x, s, rim, w, col, hub, deep, nuts) { // pressed steel disc with hand holes
    const h = w / 2, k = deep ? -.55 : .35; K.rev('wheel', [[rim * .98, h * .82], [rim * 1.03, h * .9], [rim * .99, h * .93], [rim * .92, h * .8], [rim * .9, h * .45], [rim * .86, h * k], [rim * .8, h * (k + .02)], [rim * .72, h * (k + .16)], [rim * .5, h * (k + .3)], [rim * .4, h * (k + .3)], [0, h * (k + .3)]], [x, 0, 0], [x + s, 0, 0], col, [.45, .35, 0], 28);
    for (let i = 0; i < 9; i++) { const a = i / 9 * TAU; K.geo('wheel', new THREE.CircleGeometry(1, 10).rotateY(s * Math.PI / 2), 0x060606, RUB, new THREE.Matrix4().makeRotationX(a).multiply(M4(x + s * (h * (k + .24) + .004), rim * .62, 0)).multiply(new THREE.Matrix4().makeScale(1, rim * .075, rim * .1))); }
    K.rev('wheel', [[rim * .3, h * (k + .28)], [rim * .28, h * (k + .28) + hub], [rim * .2, h * (k + .3) + hub * 1.15], [0, h * (k + .3) + hub * 1.2]], [x, 0, 0], [x + s, 0, 0], deep ? 0xb0261c : 0xa9adb2, deep ? ENA : CHR, 18);
    for (let i = 0; i < nuts; i++) { const a = i / nuts * TAU, y = Math.cos(a) * rim * .39, z = Math.sin(a) * rim * .39; K.rod('wheel', [x + s * h * (k + .26), y, z], [x + s * (h * (k + .3) + .028), y, z], .013, 0xb9bcc0, STEEL, 6); }
  }

  /* ---------- atlases (1024 px, made once) ---------- */
  const T = {};
  const grime = (c, w, h, n) => { for (let i = 0; i < n; i++) { const x = hash(i, 1) * w, y = 20 + hash(i, 2) * h; c.globalAlpha = .05 + .1 * hash(i, 5); c.fillStyle = hash(i, 3) < .55 ? '#5a4a38' : '#efe3cc'; c.fillRect(x, y, 1 + hash(i, 6) * 16, .7 + hash(i, 7) * 1.6); } c.globalAlpha = 1; };
  const white = c => { c.fillStyle = '#fff'; c.fillRect(0, 0, 18, 18); };
  const F1 = '"Barlow Condensed","Arial Narrow",sans-serif';
  function commonTex() {
    return T.common || (T.common = canvasTex(1024, 1024, (c, w, h) => {
      c.fillStyle = '#ddd'; c.fillRect(0, 0, w, h);
      [['HL 02 K 4417', 0], ['HL 10 C 2863', 0], ['HL 07 T 9051', 1], ['HL 01 B 6630', 1]].forEach(([t, y], i) => { const x = 16 + i * 216; c.fillStyle = y ? '#e8b912' : '#eceae2'; c.fillRect(x, 40, 200, 48); c.strokeStyle = '#111'; c.lineWidth = 2; c.strokeRect(x + 3, 43, 194, 42); c.fillStyle = '#111'; c.font = '700 36px ' + F1; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x + 100, 66, 176); });
      c.fillStyle = '#a5222a'; c.fillRect(0, 100, w, 110); c.fillStyle = '#e8c04a'; c.fillRect(0, 104, w, 5); c.fillRect(0, 201, w, 5); c.fillStyle = '#fff4dc'; c.font = '700 78px ' + F1; c.letterSpacing = '6px'; c.fillText('HILL STATE TRANSPORT', w / 2, 158); c.letterSpacing = '0px'; // bus waist band
      c.fillStyle = '#0d0f12'; c.fillRect(0, 220, 640, 90); c.fillStyle = '#ffb52a'; c.font = '700 66px ' + F1; c.fillText('HILL EXPRESS', 320, 268); // destination board
      c.fillStyle = '#ece8da'; c.fillRect(660, 220, 340, 90); c.fillStyle = '#a5222a'; c.font = '700 44px ' + F1; c.fillText('KEEP DISTANCE', 830, 268);
      c.fillStyle = '#ece8da'; c.fillRect(0, 320, 512, 60); c.fillStyle = '#1c4f7c'; c.font = '700 38px ' + F1; c.fillText('EMERGENCY EXIT', 256, 352);
      c.fillStyle = '#e8b912'; c.fillRect(520, 320, 504, 60); c.fillStyle = '#151515'; c.font = '700 40px ' + F1; c.fillText('GOODS CARRIER', 772, 352);
      for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#d9d4c4' : '#b3202a'; c.fillRect(i * 32, 390, 32, 30); } // reflective tape
      grime(c, w, 420, 1100); white(c);
    }));
  }
  const PANEL = i => [i * 256, 24, 256, 190], CROWN = [0, 222, 1024, 130], TAILG = [0, 360, 1024, 290], BUMP = [0, 660, 1024, 80], DOORP = [0, 750, 256, 256], FLAP = [264, 750, 170, 200], GOODS = [444, 750, 560, 80], EDGE = [444, 840, 560, 60], TPLATE = [0, 0, 1, 2].map(i => [444 + i * 190, 912, 180, 44]);
  function truckTex() {
    return T.truck || (T.truck = canvasTex(1024, 1024, (c, w, h) => {
      const Y = '#f0b91e', R = '#b51f27', B = '#1a5f9c', G = '#1f7d45', W = '#f6ecd4', K = '#241612', O = '#dd6a1c', P = '#d8518a'; c.lineJoin = 'round';
      const petal = (x, y, r, a, k, col) => { c.save(); c.translate(x, y); c.rotate(a); c.fillStyle = col; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(k, -r * .55, 0, -r); c.quadraticCurveTo(-k, -r * .55, 0, 0); c.fill(); c.strokeStyle = 'rgba(30,12,8,.55)'; c.lineWidth = 1.3; c.stroke(); c.restore(); };
      const flower = (x, y, r, n, cols) => { cols.forEach((q, j) => { const rr = r * (1 - j * .27); for (let i = 0; i < n; i++) petal(x, y, rr, (i + j * .5) / n * TAU, rr * .34, q); }); c.fillStyle = Y; c.beginPath(); c.arc(x, y, r * .17, 0, TAU); c.fill(); c.fillStyle = R; c.beginPath(); c.arc(x, y, r * .08, 0, TAU); c.fill(); };
      const scallop = (x, y, w, n, r, col, up) => { for (let i = 0; i < n; i++) { c.fillStyle = col[i % col.length]; c.beginPath(); c.arc(x + (i + .5) * w / n, y, r, up ? Math.PI : 0, up ? TAU : Math.PI); c.fill(); } };
      const frame = (x, y, w, h, bg, a, b) => { c.fillStyle = a; c.fillRect(x, y, w, h); c.fillStyle = b; c.fillRect(x + 7, y + 7, w - 14, h - 14); c.fillStyle = bg; c.fillRect(x + 12, y + 12, w - 24, h - 24); for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { c.fillStyle = a; c.beginPath(); c.arc(x + 12 + i * (w - 24), y + 12 + j * (h - 24), 22, 0, TAU); c.fill(); flower(x + 16 + i * (w - 32), y + 16 + j * (h - 32), 13, 6, [W, P]); } };
      const text = (t, x, y, s, col, out, mw) => { c.font = `700 ${s}px ${F1}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = s * .16; c.strokeStyle = out; c.strokeText(t, x + s * .04, y + s * .05, mw); c.fillStyle = col; c.fillText(t, x, y, mw); };
      for (let i = 0; i < 4; i++) { const [x, y, pw, ph] = PANEL(i), cx = x + pw / 2, cy = y + ph / 2; c.save(); c.beginPath(); c.rect(x, y, pw, ph); c.clip(); frame(x, y, pw, ph, [B, W, R, G][i], [Y, R, Y, Y][i], [R, Y, G, R][i]);
        if (i === 0) { for (const s of [-1, 1]) { petal(cx, cy + 52, 84, s * 1.25, 22, G); petal(cx, cy + 52, 66, s * 1.55, 18, G); } for (const [a, r, q] of [[1.05, 76, P], [-1.05, 76, P], [.62, 86, '#ee86ac'], [-.62, 86, '#ee86ac'], [.26, 92, '#f7b4cb'], [-.26, 92, '#f7b4cb'], [0, 88, W]]) petal(cx, cy + 50, r, a, 30, q); c.fillStyle = W; for (let k = 0; k < 3; k++) c.fillRect(cx - 60 + k * 8, cy + 56 + k * 6, 120 - k * 16, 2.5); }
        if (i === 1) { flower(cx, cy, 76, 14, [R, O, Y]); for (const s of [-1, 1]) flower(cx + s * 92, cy, 24, 8, [B, W]); }
        if (i === 2) { const g = c.createLinearGradient(0, y, 0, y + ph); g.addColorStop(0, '#2f6fb0'); g.addColorStop(.6, '#f2a65a'); c.fillStyle = g; c.fillRect(x + 32, y + 22, pw - 64, ph - 44); c.fillStyle = Y; c.beginPath(); c.arc(cx, cy, 22, 0, TAU); c.fill(); c.fillStyle = '#4b5f86'; c.beginPath(); c.moveTo(x + 32, cy + 34); [[62, -30], [88, 8], [124, -42], [160, 10], [190, -22], [224, 34]].forEach(q => c.lineTo(x + q[0], cy + q[1])); c.fill(); c.fillStyle = W; for (const [px, py] of [[62, -30], [124, -42], [190, -22]]) { c.beginPath(); c.moveTo(x + px, cy + py); c.lineTo(x + px - 13, cy + py + 17); c.lineTo(x + px, cy + py + 12); c.lineTo(x + px + 13, cy + py + 17); c.fill(); } c.fillStyle = G; c.fillRect(x + 32, cy + 34, pw - 64, 39); c.fillStyle = '#4aa6c4'; c.beginPath(); c.moveTo(cx - 8, cy + 34); c.quadraticCurveTo(cx + 50, cy + 50, cx - 40, cy + 73); c.lineTo(cx + 30, cy + 73); c.quadraticCurveTo(cx + 80, cy + 48, cx + 6, cy + 34); c.fill(); }
        if (i === 3) { for (let k = 4; k > 0; k--) { c.fillStyle = [R, Y, B, W][k - 1]; c.beginPath(); c.moveTo(cx, cy - k * 17); c.lineTo(cx + k * 24, cy); c.lineTo(cx, cy + k * 17); c.lineTo(cx - k * 24, cy); c.fill(); } flower(cx, cy, 20, 8, [W, R]); for (const s of [-1, 1]) for (const t of [-1, 1]) flower(cx + s * 72, cy + t * 48, 17, 7, [Y, O]); } c.restore(); }
      { const [x, y, pw, ph] = CROWN; c.fillStyle = R; c.fillRect(x, y, pw, ph); c.fillStyle = Y; c.fillRect(x, y, pw, 9); c.fillRect(x, y + ph - 9, pw, 9); scallop(x, y + 9, pw, 32, 14, [G, W, B, W]); scallop(x, y + ph - 9, pw, 32, 14, [B, W, G, W], true); for (const s of [70, 190, pw - 190, pw - 70]) flower(s, y + ph / 2, 38, 10, [W, P, Y]); text('MOUNTAIN KING', pw / 2, y + ph / 2 + 4, 84, Y, K, 560); }
      { const [x, y, pw, ph] = TAILG; c.fillStyle = '#c4511a'; c.fillRect(x, y, pw, ph); c.fillStyle = Y; c.fillRect(x, y, pw, 12); c.fillRect(x, y + ph - 12, pw, 12); c.fillStyle = G; c.fillRect(x, y + 12, pw, 8); c.fillRect(x, y + ph - 20, pw, 8); scallop(x, y + 20, pw, 26, 17, [B, W, R, W]); text('HORN OK PLEASE', pw / 2, y + 132, 138, Y, K, 760); for (const s of [70, pw - 70]) flower(s, y + 150, 58, 12, [W, R, Y]); text('USE DIPPER AT NIGHT', pw / 2, y + 236, 54, W, R, 640); }
      { const [x, y, pw, ph] = BUMP; c.fillStyle = Y; c.fillRect(x, y, pw, ph); for (let i = 0; i < 16; i++) { c.fillStyle = [R, B, G][i % 3]; c.beginPath(); c.moveTo(i * 64 + 32, y + 8); c.lineTo(i * 64 + 60, y + 40); c.lineTo(i * 64 + 32, y + 72); c.lineTo(i * 64 + 4, y + 40); c.fill(); flower(i * 64 + 32, y + 40, 15, 8, [W, O]); } }
      { const [x, y, pw, ph] = DOORP; c.save(); c.beginPath(); c.rect(x, y, pw, ph); c.clip(); frame(x, y, pw, ph, '#c4511a', Y, G); flower(x + 128, y + 104, 74, 12, [W, R, Y]); text('ALL ROUTES', x + 128, y + 208, 42, W, K, 190); c.restore(); }
      { const [x, y, pw, ph] = FLAP; c.fillStyle = '#17120f'; c.fillRect(x, y, pw, ph); c.strokeStyle = Y; c.lineWidth = 5; c.strokeRect(x + 10, y + 10, pw - 20, ph - 20); flower(x + 85, y + 82, 50, 8, [R, W, Y]); text('STOP', x + 85, y + 164, 44, Y, R, 130); }
      { const [x, y, pw, ph] = GOODS; c.fillStyle = Y; c.fillRect(x, y, pw, ph); text('GOODS CARRIER', x + pw / 2, y + 44, 60, R, W, 500); }
      { const [x, y, pw, ph] = EDGE; for (let i = 0; i < 14; i++) { c.fillStyle = [R, W, B, Y][i % 4]; c.fillRect(x + i * 40, y, 40, ph); c.fillStyle = [Y, G, W, R][i % 4]; c.beginPath(); c.arc(x + i * 40 + 20, y + 30, 13, 0, TAU); c.fill(); } }
      ['HL 07 T 9051', 'HL 01 B 6630', 'HL 01 B 6630'].forEach((t, i) => { const x = 444 + i * 190; c.fillStyle = Y; c.fillRect(x, 912, 180, 44); c.strokeStyle = '#111'; c.lineWidth = 2; c.strokeRect(x + 3, 915, 174, 38); c.fillStyle = '#111'; c.font = '700 33px ' + F1; c.fillText(t, x + 90, 936, 160); });
      grime(c, w, h - 40, 2600); white(c);
    }));
  }

  /* ---------- shared materials ---------- */
  const SH = { uDust: { value: 0 }, uDustC: { value: new THREE.Color(.5, .4, .3) }, uLamp: { value: .25 } }, MATS = {};
  function patch(m, wheel) {
    m.vertexColors = true; m.onBeforeCompile = s => {
      Object.assign(s.uniforms, SH);
      s.vertexShader = 'attribute vec3 rm;varying vec3 vRM;varying vec3 vO;varying float vUp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM=rm;vO=position;vUp=normal.y;');
      s.fragmentShader = 'varying vec3 vRM;varying vec3 vO;varying float vUp;uniform float uDust,uLamp;uniform vec3 uDustC;float th(vec2 p){p=fract(p*vec2(.1031,.1137));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}float tn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(th(i),th(i+vec2(1.,0.)),f.x),mix(th(i+vec2(0.,1.)),th(i+1.),f.x),f.y);}\n' + s.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 dp=vec2(vO.z+vO.x*.8,vO.y);float dn=tn(dp*vec2(2.1,2.6))*.5+tn(dp*vec2(7.,6.))*.3+tn(dp*vec2(31.,24.))*.2,run=tn(vec2(dp.x*17.,vO.y*1.3)); // blotches, specks, water runs
          float dirt=uDust*${wheel ? '(.25+.5*dn)' : '((1.-smoothstep(.15,1.45,vO.y+(dn-.5)*1.1+(run-.5)*.35))*.8+max(vUp,0.)*.3*dn+.04+.16*dn*run)'};
          diffuseColor.rgb=mix(diffuseColor.rgb,uDustC,dirt);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(vRM.x,.95,dirt);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vRM.y*(1.-dirt);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=diffuseColor.rgb*vRM.z*uLamp;').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat*=1.-dirt*1.1;\n#endif');
    }; m.customProgramCacheKey = () => 'traffic' + (wheel ? 'W' : 'B'); return m;
  }
  const once = (k, f) => MATS[k] || (MATS[k] = f());
  const paint = col => once('p' + col, () => patch(new THREE.MeshPhysicalMaterial({ color: col, roughness: .4, metalness: .15, clearcoat: 1, clearcoatRoughness: .06 })));
  const trim = atlas => once('t' + atlas, () => patch(new THREE.MeshStandardMaterial({ map: atlas === 'truck' ? truckTex() : commonTex() })));
  const wheelMat = () => once('w', () => patch(new THREE.MeshStandardMaterial(), true));
  const glassMat = () => once('g', () => { // see-through from the front, mirror-like at a glance; highlights keep full strength
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: .46, roughness: .03, metalness: 0, depthWrite: false, envMapIntensity: 2 });
    m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'float fr=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);float al=mix(diffuseColor.a,.96,fr);outgoingLight+=totalSpecular*(1./al-1.);diffuseColor.a=al;\n#include <opaque_fragment>'); }; m.customProgramCacheKey = () => 'trafficG'; return m;
  });
  const blobMat = () => once('b', () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, vertexShader: 'varying vec2 q;void main(){q=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 q;void main(){vec2 a=1.-smoothstep(vec2(.55,.8),vec2(1.),abs(q));gl_FragColor=vec4(0.,0.,0.,a.x*a.y*.62);}' }));
  /* camera-facing lamp glow, drawn additively; faces the way the lamp points */
  const GL = { k: { value: 0 }, dustC: { value: new THREE.Color(.5, .4, .3) } };
  const glowMat = () => once('l', () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: GL, vertexShader: `attribute vec3 cen;attribute vec4 tint;varying vec2 q;varying vec3 c;void main(){q=uv*2.-1.;vec4 m=modelViewMatrix*vec4(cen,1.);vec3 f=normalize((modelViewMatrix*vec4(0.,0.,tint.a>0.?-1.:1.,0.)).xyz);float d=length(m.xyz),a=smoothstep(.05,.75,dot(f,-m.xyz/d));m.xyz*=1.-.25/d;m.xy+=q*abs(tint.a)*(1.+d*.022)*(.35+.65*a);c=tint.rgb*a*exp(-d*.004);gl_Position=projectionMatrix*m;}`, fragmentShader: `varying vec2 q;varying vec3 c;uniform float k;void main(){float r=length(q);float g=exp(-r*r*26.)*1.6+exp(-r*4.6)*.36;g*=1.-smoothstep(.75,1.,r);gl_FragColor=vec4(c*g*k,1.);
    #include <colorspace_fragment>
    }` }));
  const poolMat = () => once('o', () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, uniforms: GL, vertexShader: 'varying vec2 q;void main(){q=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 q;uniform float k;uniform vec3 dustC;void main(){float d=q.y,x=q.x*2.-1.,w=.32+.6*d;float s=exp(-pow(x/w,2.)*3.)*(1.-smoothstep(.7,1.,abs(x)));float l=smoothstep(0.,.16,d)*pow(1.-d,1.5);gl_FragColor=vec4(vec3(1.,.86,.62)*dustC*s*l*k*.55,1.);
    #include <colorspace_fragment>
    }` }));
  const beamMat = () => once('e', () => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: GL, vertexShader: 'varying float t,f;void main(){t=uv.y;vec4 m=modelViewMatrix*vec4(position,1.);vec3 n=normalize(normalMatrix*normal);f=abs(dot(n,normalize(m.xyz)));gl_Position=projectionMatrix*m;}', fragmentShader: `varying float t,f;uniform float k;void main(){float a=pow(1.-t,2.6)*smoothstep(0.,.05,t)*f*f*f*.085;gl_FragColor=vec4(vec3(1.,.88,.66)*a*k,1.);
    #include <colorspace_fragment>
    }` }));
  function beamGeo(list) { // one cone per headlamp in a glow list, dipped slightly
    const P = [], N = [], U = [], I = [], S = 20; for (const [x, y, z, s] of list) if (s > .3) for (let j = 0; j < 7; j++) { const t = j / 6, r = .07 + 1.15 * t; if (j < 6) { const o = P.length / 3; for (let i = 0; i < S; i++) I.push(o + i, o + S + 1 + i, o + i + 1, o + i + 1, o + S + 1 + i, o + S + 2 + i); } for (let i = 0; i <= S; i++) { const a = i / S * TAU; P.push(x + Math.cos(a) * r * 1.2, y - .055 * 11 * t + Math.sin(a) * r * .5, z - 11 * t); N.push(Math.cos(a), Math.sin(a), .1); U.push(i / S, t); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
  }
  function glowGeo(list) { // [x,y,z,size,hex]; negative size = points backwards
    const P = [], C = [], T = [], U = [], I = []; for (const [x, y, z, s, h] of list) { const o = P.length / 3, c = rgb(h); for (const q of [[0, 0], [1, 0], [1, 1], [0, 1]]) { P.push(x, y, z); C.push(x, y, z); T.push(...c, s); U.push(...q); } I.push(o, o + 1, o + 2, o, o + 2, o + 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('cen', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('tint', new THREE.Float32BufferAttribute(T, 4)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); g.boundingSphere = new THREE.Sphere(V3(0, 1, 0), 7); return g;
  }
  return { Kit, shell, cabin, seam, skin, flare, lampRound, lampBox, plate, mirror, person, steering, seat, tyre, alloy, steelRim, poly, rsec, circ, span, rgb, M4, paint, trim, wheelMat, glassMat, blobMat, glowMat, poolMat, beamMat, beamGeo, glowGeo, SH, GL, PANEL, CROWN, TAILG, BUMP, DOORP, FLAP, GOODS, EDGE, TPLATE, RUB, PLA, CLOTH, CHR, STEEL, ENA, PNT, WOOD, SKIN };
})();

/* ---------- the vehicles: each builder returns shared geometry plus a description ---------- */
const TrafficModels = (() => {
  const A = TrafficParts, { Kit, span, rsec, circ, RUB, PLA, CLOTH, CHR, STEEL, ENA, PNT, WOOD } = A, BLK = 0x141517, DK = [.45, 0, 0];
  const pairs = f => { for (const s of [1, -1]) f(s); };
  /* path round a corner of a shell seen from above: distance from x0 on the end face -> [x,z]; for lamps and bumpers that wrap */
  function wrapPath(B, ze, d, y, x0, len) {
    const xe = B.X(ze, y), P = [], D = [0]; for (let i = 0; i <= 4; i++) P.push([lerp(Math.min(x0, xe - .01), xe, i / 4), ze]); for (let i = 1; i <= 24; i++) { const z = ze - d * len * Math.pow(i / 24, 1.8); P.push([B.X(z, y), z]); }
    for (let i = 1; i < P.length; i++) D.push(D[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    return t => { t = clamp(t, 0, D[D.length - 1] - 1e-4); let i = 0; while (D[i + 1] <= t) i++; const k = (t - D[i]) / (D[i + 1] - D[i]); return [lerp(P[i][0], P[i + 1][0], k), lerp(P[i][1], P[i + 1][1], k)]; };
  }
  const out = (W, s, e, d, off) => { const q = W(s), a = W(s - e), b = W(s + e), nx = -(b[1] - a[1]) * d, nz = (b[0] - a[0]) * d, l = Math.hypot(nx, nz) || 1; return [q[0] + nx / l * off, q[1] + nz / l * off]; };
  /* patch following the wrapped corner: s along, y up; lower and upper edge may slope; edges roll down to the body */
  function wrap(K, n, B, ze, d, x0, s0, s1, lo, hi, off, col, rm) {
    const ym = (lo(0) + hi(0)) / 2, W = wrapPath(B, ze, d, ym, x0, 1.2), f = (s, v) => { const t = (s - s0) / (s1 - s0), e = off * Math.min(1, Math.max(0, Math.min(t, 1 - t, v, 1 - v)) * 9 + .15), q = out(W, s, .02, d, e); return [q[0], lerp(lo(t), hi(t), v), q[1]]; };
    K.grid(n, f, span(s0, s1, 12), [0, .07, .16, .84, .93, 1], col, rm, [0, ym, ze - d * .9]); return f;
  }
  const bumper = (K, B, ze, d, y, len, sec, off, col, rm, n) => { const W = wrapPath(B, ze, d, y, 0, len), S = [], tot = B.X(ze, y) + len; for (let i = 0; i <= 22; i++) { const q = out(W, i / 22 * tot * .99, .03, d, off); S.push([q[0], y, q[1]]); } K.sweep(n || 'trim', [...S.slice(1).reverse().map(p => [-p[0], p[1], p[2]]), ...S], sec, [0, 1, 0], col, rm); };
  const handle = (K, B, z, y, col) => pairs(s => { const x = B.X(z, y); K.box('trim', .012, .05, .2, s * (x + .003), y, z, 0x0a0a0b, RUB, .006); K.box(col ? 'trim' : 'paint', .026, .026, .19, s * (x + .024), y + .008, z, col || 0xffffff, col ? CHR : PNT, .012); });
  const wipers = (K, f, n) => { for (let i = 0; i < n; i++) { const u0 = -.55 + i * .75, a = f(u0 + .42, .04), b = f(u0 - .02, .1), c = f(u0 + .45, .13); a[2] -= .02; b[2] -= .022; c[2] -= .022; K.rod('trim', [a[0], a[1] - .03, a[2]], [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2, (b[2] + c[2]) / 2], .008, 0x0c0c0d, PLA, 6); K.rod('trim', b, c, .009, 0x0c0c0d, RUB, 6); } };
  const axle = (r, build) => { const K = new Kit(); build(K); return { r, geo: K.build().wheel }; };
  /* copy one kit's buckets into another, optionally mirrored, keeping vertex colours */
  const merge = (K, N, sx, to) => { const m = K.sym; K.sym = false; for (const k in N) { const b = N[k], o = K.bucket(to || k), c0 = o.c.length; K.push(to || k, b.p.map((v, i) => i % 3 ? v : v * sx), b.n.map((v, i) => i % 3 ? v : v * sx), b.i, 0xffffff, [0, 0, 0]); for (let i = 0; i < b.c.length; i++) { o.c[c0 + i] = b.c[i]; o.r[c0 + i] = b.r[i]; } } K.sym = m; };
  const inside = (K, o) => { // floor, dashboard, seats, driver on the right (Indian traffic keeps left)
    K.fine = true;
    K.slab('trim', o.W * 2 - .16, .04, o.z1 - o.z0, 0, o.floor, (o.z0 + o.z1) / 2, 0x1b1a19, CLOTH); K.box('trim', o.W * 2 - .2, .2, .34, 0, o.dash, o.z0 + .14, 0x1d1e20, PLA, .07); K.box('trim', .34, .12, .2, o.dx, o.dash + .1, o.z0 + .2, 0x17181a, PLA, .05);
    const st = [o.dx, o.dash + .06, o.z0 + .4]; A.steering(K, ...st, .175, 1.05); for (const [x, z] of o.seats) A.seat(K, x, o.hip - .1, z, o.sw || .48, o.cloth);
    for (const p of o.people) A.person(K, p.x, o.hip, p.z, Object.assign({ wheel: p.drive ? st : null }, p)); K.fine = false;
  };
  const shut = (K, f, za, zb, n, x) => K.sweep('trim', span(za, zb, n).map(z => [x(z), f(x(z), z) + .001, z]), [[-.005, 0, 0, 1], [0, .002, 0, 1], [.005, 0, 0, 1], [0, -.003, 0, 1]], [0, 1, 0], 0x070708, RUB); // bonnet gap

  /* boxy 4x4 */
  function suv() {
    const K = new Kit(), W = .89, zf = -2.06, zr = 1.98, wy = .38, ar = .455, ax = [-1.28, 1.27], belt = 1.15;
    const B = A.shell(K, { W, zf, zr, sill: .5, top: z => z < -.7 ? 1.10 + .05 * sstep(-2.1, -.7, z) : belt, arches: ax.map(z => [z, ar]), wy, cab: [-.74, 1.9], rc: .1, rt: .09, rs: .045, barrel: .012, ym: .8, crease: .98, bulge: .012, tf: .05, tr: .015, crown: .045 });
    const win = [[[-.52, 1.2], [-.215, 1.68], [.32, 1.68], [.32, 1.2]], [[.42, 1.2], [.42, 1.68], [1.08, 1.68], [1.08, 1.2]], [[1.2, 1.2], [1.2, 1.68], [1.76, 1.68], [1.8, 1.2]]];
    const C = A.cabin(K, { y0: belt - .005, Wb: W - .035, Wr: .76, a0: -.72, a1: -.3, d1: 1.88, d0: 1.95, roof: z => 1.745 + .015 * Math.sin(clamp((z + .3) / 2.2, 0, 1) * Math.PI), wins: win, wr: .05, rh: .065, re: 7, bow: .07, bowR: .03, over: .035, pr: .038, mf: [.06, .07, .07], mr: [.12, .1, .1], fr: true, blacks: [[[.335, 1.17], [.335, 1.71], [.405, 1.71], [.405, 1.17]]] });
    K.sym = true;
    for (const p of [[[-.62, 1.13], [-.66, .62], [-.6, .55], [.36, .55]], [[.37, 1.13], [.37, .55]], [[.37, .55], [.82, .55]], [[1.14, 1.13], [1.12, .9]], [[-1.0, 1.05], [-.66, 1.05]]]) A.seam(K, B, p, .011);
    K.sym = false; handle(K, B, .2, 1.03); handle(K, B, .98, 1.03); for (const a of ax) A.flare(K, B, a, wy, ar, .085, .07, BLK, PLA);
    pairs(s => { K.box('trim', .1, .13, 1.66, s * (W - .015), .55, 0, BLK, PLA, .04); K.sweep('trim', [[s * .9, .4, -.72], [s * .96, .4, -.6], [s * .96, .4, .6], [s * .9, .4, .72]], rsec(.13, .035, 5), [0, 1, 0], 0x1a1b1d, PLA); });
    /* face: slotted grille between round lamps, bumper with fog lamps and tow hooks */
    K.box('trim', 1.44, .32, .05, 0, .89, zf - .006, BLK, DK, .05); for (let i = -3; i <= 4; i++) { if (i < 4) K.box('trim', .052, .22, .03, i * .098, .89, zf - .03, 0x050506, RUB, .02); K.box('paint', .036, .25, .04, i * .098 - .049, .89, zf - .03, 0xffffff, PNT, .014); } for (const y of [1.03, .755]) K.box('paint', .76, .035, .045, 0, y, zf - .025, 0xffffff, PNT, .015);
    pairs(s => { A.lampRound(K, s * .56, .9, zf - .055, .118, -1); K.box('trim', .13, .055, .05, s * .8, .73, zf + .02, 0xe07a14, [.15, 0, .12], .02); K.rev('trim', [[.02, 0], [.045, .02], [.058, .05]], [s * .62, .57, zf - .11], [s * .62, .57, zf - 1], 0xe8ecf0, [.15, 1, .4], 14); K.sweep('trim', [[s * .4, .47, zf - .1], [s * .4, .45, zf - .17], [s * .4, .5, zf - .19], [s * .4, .53, zf - .14]], circ(.013, 7), [1, 0, 0], 0xa02018, ENA); });
    bumper(K, B, zf, -1, .57, .3, rsec(.12, .2, 4), .06, BLK, PLA); K.box('trim', 1.0, .05, .1, 0, .42, zf + .03, 0x8f9296, STEEL, .02); A.plate(K, 0, .585, zf - .128, -1, .46, .11);
    /* bonnet: raised centre, gaps, latches; wipers */
    const hood = (x, z) => B.top(z) + .045 * (1 - Math.pow(x / (W - .07), 2)); K.sym = true; shut(K, hood, zf + .07, -.78, 8, z => z < -1.6 ? .71 : .74); K.box('trim', .035, .02, .1, .72, hood(.72, -1.65) + .008, -1.65, BLK, PLA, .008); K.sym = false;
    K.grid('paint', (x, z) => [x, hood(x, z) + .028 * clamp(6 * Math.min(1 - Math.abs(x / .43), (z + 1.92) / .5, (-.86 - z) / .5), -.3, 1), z], [-.43, -.41, -.36, -.18, 0, .18, .36, .41, .43], [-1.92, -1.88, -1.84, -1.6, -1.2, -.95, -.92, -.86], 0xffffff, PNT, [0, 0, -1.4]); K.box('trim', 1.36, .03, .1, 0, 1.18, -.76, 0x0c0c0d, PLA, .012); wipers(K, C.ws, 2); A.mirror(K, W + .05, 1.29, -.52, .19, .2, BLK, .1);
    /* roof carrier with bags, rear lamps, spare wheel, exhaust */
    pairs(s => { K.rod('trim', [s * .66, 1.875, -.1], [s * .66, 1.875, 1.7], .016, BLK, STEEL, 7); for (const z of [0, .8, 1.6]) K.rod('trim', [s * .68, 1.79, z], [s * .66, 1.88, z], .014, BLK, STEEL, 6); }); for (let i = 0; i < 6; i++) K.rod('trim', [-.66, 1.868, i * .32], [.66, 1.868, i * .32], .012, BLK, STEEL, 6);
    K.limb('trim', [-.42, 1.99, 1.28], [.12, 1.99, 1.3], .125, .125, 0x3d4a2c, CLOTH, 14); for (const x of [-.32, .02]) K.rev('trim', [[.128, -.015], [.132, 0], [.128, .015]], [x, 1.99, 1.29], [x + 1, 1.99, 1.29], 0x17140f, CLOTH, 14); K.box('trim', .5, .24, .38, .28, 2.0, .68, 0x54402c, [.6, 0, 0], .05); for (const x of [.14, .42]) K.slab('trim', .035, .25, .39, x, 2.001, .68, 0x1c1712, CLOTH);
    pairs(s => { A.lampBox(K, s * .8, .92, zr + .012, .11, .3, 1, true); K.box('trim', .1, .04, .02, s * .66, .6, zr + .1, 0xb01510, [.2, 0, 0], .01); }); bumper(K, B, zr, 1, .57, .32, rsec(.1, .17, 4), .05, BLK, PLA); A.plate(K, 1, .72, zr + .02, 1, .44, .11); K.slab('trim', .006, .5, .006, -.68, .92, zr, 0x070708, RUB); K.slab('trim', 1.36, .01, .006, 0, .665, zr, 0x070708, RUB); K.box('trim', .03, .14, .03, -.58, 1.0, zr + .02, BLK, PLA, .01);
    { const w = new Kit(); A.tyre(w, 0, .355, .22, .21, true, 1); A.steelRim(w, 0, 1, .21, .22, 0x9ba0a5, .03, false, 5); const b = w.b.wheel; for (let i = 0; i < b.p.length; i += 3) { const [x, , z] = [b.p[i], 0, b.p[i + 2]], nx = b.n[i]; b.p[i] = .08 - z; b.p[i + 1] += 1.05; b.p[i + 2] = zr + .15 + x; b.n[i] = -b.n[i + 2]; b.n[i + 2] = nx; } merge(K, w.b, 1, 'trim'); } // axle x -> rear z
    K.rod('trim', [.55, .36, 1.5], [.55, .35, zr + .1], .03, 0x77736c, STEEL, 10); for (const z of ax) K.rod('trim', [-.7, wy, z], [.7, wy, z], .05, 0x111112, RUB, 8);
    inside(K, { W: .84, z0: -.7, z1: 1.9, floor: .62, dash: 1.1, dx: .36, hip: .94, cloth: 0x5b5348, seats: [[.36, .22], [-.36, .22], [.36, 1.0], [-.36, 1.0], [0, 1.02]], people: [{ x: .36, z: .27, drive: true, shirt: 0x6c7d92, turban: 0x9c2f24 }, { x: -.36, z: .27, shirt: 0x8a6a3e }] });
    return { parts: K.build(), atlas: 'common', ax: ax.map(z => ({ z, w: 'suv' })), glow: [[-.56, .9, zf - .13, .5, 0xffe2b0], [.56, .9, zf - .13, .5, 0xffe2b0], [-.8, .95, zr + .08, -.2, 0xff2010], [.8, .95, zr + .08, -.2, 0xff2010]], cols: [0x2c4a34, 0xb9bbb8, 0x7d1a18, 0x24282d, 0xa58a5c, 0x27476b], meta: { len: 4.35, wid: 1.9, v: 16, kind: 'car', soft: 1 } };
  }

  /* rounded five-door hatchback */
  function hatch() {
    const K = new Kit(), W = .85, zf = -1.86, zr = 1.84, wy = .305, ar = .362, ax = [-1.17, 1.2], bl = z => .94 + .05 * sstep(-.8, 1.7, z), top = z => z < -.82 ? .80 + .14 * Math.pow(sstep(-2.3, -.78, z), .9) : bl(z);
    const B = A.shell(K, { W, zf, zr, sill: .24, top, arches: ax.map(z => [z, ar]), wy, cab: [-.8, 1.62], rc: .3, rt: .12, rs: .06, barrel: .028, ym: .55, crease: .8, bulge: .022, tf: .07, tr: .05, crown: .05 });
    const win = [[[-.62, .985, .03], [-.12, 1.31, .08], [.2, 1.375, .05], [.24, .995, .04]], [[.33, 1.0, .04], [.29, 1.38, .05], [.92, 1.345, .1], [1.13, 1.02, .05]], [[1.21, 1.03, .03], [1.06, 1.3, .06], [1.38, 1.12, .05]]];
    const C = A.cabin(K, { y0: .938, Wb: W - .055, Wr: .62, a0: -.93, a1: -.1, d1: 1.42, d0: 1.76, roof: z => 1.40 + .05 * Math.sin(clamp((z + .1) / 1.52, 0, 1) * Math.PI) - .055 * sstep(.4, 1.42, z), wins: win, wr: .04, rh: .06, re: 4, bow: .16, bowR: .1, over: .05, pr: .035, mf: [.05, .05, .08], mr: [.1, .12, .12], fr: true, blacks: [[[.255, .985], [.215, 1.385], [.28, 1.385], [.315, .985]]] });
    K.sym = true; for (const p of [[[-.68, .93], [-.72, .4], [-.68, .33], [.24, .33]], [[.27, .95], [.27, .36], [.3, .33], [.74, .33]], [[1.12, .98], [1.05, .82], [.86, .62]]]) A.seam(K, B, p, .009); A.seam(K, B, [[-.76, .27], [.78, .27]], .05, BLK); K.sym = false; handle(K, B, .12, .83); handle(K, B, .98, .85);
    { const N = new Kit(), lo = t => .575 + .05 * t, hi = t => .715 + .055 * t; // corner lamps, built on the right and mirrored
      wrap(N, 'trim', B, zf, -1, .4, .02, .56, lo, hi, .012, 0x101113, PLA); wrap(N, 'trim', B, zf, -1, .4, .05, .50, t => lo(t) + .018, t => hi(t) - .018, .018, 0xc8ced4, [.16, 1, .12]);
      const f = wrap(N, 'glass', B, zf, -1, .4, .02, .56, lo, hi, .034, 0xd2dade, [.03, 0, 0]); for (const u of [.13, .27]) { const q = f(u, .5); N.ball('trim', q[0], q[1], q[2] + .022, .045, .045, .03, 0xfff2d2, [.2, .3, 2.6], 14, 8); N.rev('trim', [[.05, .0], [.056, .01], [.05, .02]], [q[0], q[1], q[2] + .022], [q[0], q[1], q[2] - 1], 0xdfe3e6, CHR, 16); } wrap(N, 'trim', B, zf, -1, .4, .40, .50, t => lo(.8) + .03, t => hi(.8) - .03, .024, 0xe07a14, [.2, 0, .12]);
      const l2 = t => .66 + .02 * t, h2 = t => .90 - .05 * t; wrap(N, 'trim', B, zr, 1, .42, .0, .46, l2, h2, .012, 0x16100f, PLA); wrap(N, 'tail', B, zr, 1, .42, .1, .44, t => l2(t) + .075, t => h2(t) - .012, .028, 0xffffff, [.1, 0, 0]); wrap(N, 'trim', B, zr, 1, .42, .1, .42, t => l2(t) + .014, t => l2(t) + .065, .024, 0xd98030, [.15, 0, .05]); wrap(N, 'trim', B, zr, 1, .42, .012, .09, t => l2(0) + .014, t => h2(0) - .012, .024, 0xe9e6e0, [.15, 0, 0]);
      wrap(N, 'trim', B, zf, -1, .45, .08, .34, t => .34, t => .43, .01, 0x0b0b0c, RUB); const x = f(0, .5)[0] + .2; N.rev('trim', [[.01, 0], [.03, .01], [.04, .03]], [x, .385, zf - .006], [x, .385, zf - 1], 0xe8ecf0, [.15, 1, .3], 12); merge(K, N.b, 1); merge(K, N.b, -1); }
    K.box('trim', .78, .075, .03, 0, .655, zf - .004, 0x0c0d0f, PLA, .025); K.box('trim', .72, .014, .02, 0, .672, zf - .02, 0xd8dade, CHR, .006); K.box('trim', .92, .17, .04, 0, .385, zf - .002, 0x0b0b0c, RUB, .04); for (let i = 0; i < 4; i++) K.box('trim', .86, .012, .03, 0, .33 + i * .036, zf - .016, 0x2a2c2f, PLA, .005); A.plate(K, 2, .51, zf - .02, -1, .46, .1); bumper(K, B, zf, -1, .262, .3, rsec(.06, .06, 3), .0, BLK, PLA); bumper(K, B, zr, 1, .32, .3, rsec(.05, .13, 4), .0, BLK, PLA); bumper(K, B, zr, 1, .565, .3, rsec(.045, .045, 3), .0, 0xffffff, PNT, 'paint');
    const hood = (x, z) => B.top(z) + .05 * (1 - Math.pow(x / (B.X(z, .7) - .06), 2)); K.sym = true; shut(K, hood, zf + .1, -.95, 9, z => lerp(.52, .7, sstep(zf, -1.2, z))); K.sym = false; K.grid('trim', (u, z) => [u * .74, .965 + .02 * (1 - u * u), z - .13 * (1 - u * u)], span(-1, 1, 8), [-.93, -.84], 0x0c0c0d, PLA, [0, 0, -.9]); wipers(K, C.ws, 2);
    A.mirror(K, W, 1.03, -.58, .17, .12, null, .06); A.plate(K, 1, .74, zr + .012, 1, .44, .1); K.box('trim', .5, .02, .02, 0, .83, zr + .008, 0xd8dade, CHR, .008); K.box('paint', 1.16, .025, .13, 0, 1.40, 1.5, 0xffffff, PNT, .012, .14); K.rod('trim', [0, 1.44, .98], [0, 1.6, 1.16], .005, 0x111111, PLA, 5); K.rod('trim', [.45, .26, 1.5], [.45, .25, zr + .03], .026, 0x77736c, STEEL, 10);
    inside(K, { W: .76, z0: -.72, z1: 1.55, floor: .32, dash: .88, dx: .34, hip: .62, cloth: 0x4b4c52, sw: .46, seats: [[.34, .2], [-.34, .2], [.34, .92], [-.34, .92], [0, .93]], people: [{ x: .34, z: .24, drive: true, shirt: 0xc9c4b6 }, { x: -.34, z: .24, shirt: 0x7a2e4a, skin: 0x9a6a48 }, { x: -.34, z: .96, shirt: 0xb98a2c, legs: false }] });
    return { parts: K.build(), atlas: 'common', ax: ax.map(z => ({ z, w: 'hatch' })), glow: [[-.6, .67, zf - .02, .46, 0xfff0d4], [.6, .67, zf - .02, .46, 0xfff0d4], [-.62, .8, zr + .03, -.2, 0xff2010], [.62, .8, zr + .03, -.2, 0xff2010]], cols: [0xc9cacb, 0x8c1614, 0x1d3d78, 0xe6e6e2, 0x5c6066, 0xb06a1c, 0x1f5d63], meta: { len: 3.85, wid: 1.78, v: 16.5, kind: 'car', soft: 1.1 } };
  }

  /* bulging tarpaulin tied over a load */
  const tmp = new THREE.Color(), wood = i => [0x8a5a34, 0x7c4d2b, 0x96683e, 0x6f4526, 0x84603c][i % 5];
  function tarp(K, W, z0, z1, y0, h, col, seed) {
    const f = (u, v) => { u = clamp(u, -1, 1); v = clamp(v, -1, 1); const e = Math.sqrt(Math.max(0, (1 - Math.pow(Math.abs(u), 4)) * (1 - Math.pow(Math.abs(v), 8)))), z = lerp(z0, z1, (v + 1) / 2), x = u * W, lump = .5 + noise(x * 1.7 + seed, z * 1.5 + 9) * .55 + noise(x * 5, z * 5 + seed) * .12, tie = Math.pow(Math.abs(Math.sin((z - z0) / (z1 - z0) * Math.PI * 4)), .35); return [x * (1 - .015 * tie), y0 + h * e * lump * (.86 + .14 * tie), z]; };
    K.grid('trim', f, span(-1, 1, 18).map(t => Math.sin(t * 1.5) / Math.sin(1.5)), span(-1, 1, 32), (x, y, z) => tmp.set(col).multiplyScalar(.7 + .5 * noise(x * 4, z * 4)).getHex(), [.7, 0, 0], [0, y0 - 1, (z0 + z1) / 2]);
    for (let i = 1; i < 4; i++) K.sweep('trim', span(-1, 1, 20).map(u => { const q = f(u * .995, -1 + i / 2); return [q[0] * 1.008, q[1] + .01, q[2]]; }), circ(.013, 5), [0, 0, 1], 0xc9b48a, CLOTH);
  }
  const sack = (K, x, y, z, a, b, c, col) => K.box('trim', a, b, c, x, y, z, col, CLOTH, Math.min(a, b, c) * .42, (hash(x * 99, z * 99) - .5) * .2, (hash(z * 99, 4) - .5) * .5, (hash(x * 77, 5) - .5) * .2);

  /* tempo: small pickup with a loaded steel tray */
  function pickup() {
    const K = new Kit(), W = .84, zf = -2.42, zc = -.36, wy = .345, ar = .42, ax = [-1.62, 1.3], belt = 1.12;
    const B = A.shell(K, { W, zf, zr: zc, sill: .44, top: z => z < -1.3 ? 1.0 + .11 * sstep(-2.6, -1.3, z) : belt, arches: [[ax[0], ar]], wy, cab: [-1.3, zc - .06], rc: .13, rt: .1, rs: .05, barrel: .014, ym: .76, crease: .96, bulge: .015, tf: .05, crown: .05 });
    const C = A.cabin(K, { y0: belt - .005, Wb: W - .03, Wr: .71, a0: -1.33, a1: -.88, d1: -.4, d0: -.38, roof: z => 1.76, wins: [[[-1.1, 1.17], [-.79, 1.68], [-.5, 1.68], [-.5, 1.17]]], wr: .05, rh: .06, re: 6, bow: .07, bowR: .01, over: .03, pr: .035, mf: [.06, .07, .08], mr: [.16, .2, .16], fr: true });
    K.sym = true; A.seam(K, B, [[-1.22, 1.1], [-1.24, .62], [-1.16, .52], [-.46, .52], [-.46, 1.1]], .011); K.sym = false; handle(K, B, -.62, 1.0, BLK); A.flare(K, B, ax[0], wy, ar, .05, .045, BLK, PLA);
    K.box('trim', 1.0, .24, .05, 0, .82, zf - .004, BLK, DK, .04); for (let i = 0; i < 4; i++) K.box('trim', .92, .02, .03, 0, .745 + i * .05, zf - .03, 0xb9bdc1, CHR, .008); pairs(s => { A.lampBox(K, s * .62, .82, zf - .012, .26, .17, -1); K.box('trim', .09, .17, .05, s * .79, .82, zf + .025, 0xe07a14, [.15, 0, .12], .02); });
    bumper(K, B, zf, -1, .55, .32, rsec(.11, .19, 5), .045, 0xc7c5bd, [.5, .1, 0]); A.plate(K, 2, .56, zf - .108, -1, .46, .11); K.box('trim', 1.3, .03, .1, 0, 1.135, -1.36, 0x0c0c0d, PLA, .012); wipers(K, C.ws, 2); A.mirror(K, W + .06, 1.3, -1.12, .13, .24, BLK, .13);
    const hood = (x, z) => B.top(z) + .05 * (1 - Math.pow(x / (W - .07), 2)); K.sym = true; shut(K, hood, zf + .08, -1.38, 8, z => .7); K.sym = false;
    /* tray: ribbed steel sides, tailgate, guard frame, load */
    const z0 = -.28, z1 = 2.4, bw = .86, fl = .78; K.slab('trim', bw * 2, .05, z1 - z0, 0, fl, (z0 + z1) / 2, 0x3a3b3d, STEEL);
    pairs(s => { K.box('paint', .035, .4, z1 - z0, s * bw, fl + .22, (z0 + z1) / 2, 0xffffff, PNT, .012); K.box('paint', .06, .05, z1 - z0 + .04, s * bw, fl + .43, (z0 + z1) / 2, 0xffffff, PNT, .02); for (let i = 0; i < 9; i++) K.box('paint', .05, .34, .05, s * (bw + .012), fl + .21, z0 + .12 + i * (z1 - z0 - .24) / 8, 0xffffff, PNT, .018); for (const z of [.35, 1.6]) K.box('trim', .03, .08, .05, s * (bw + .035), fl + .36, z, 0x8f9296, STEEL, .01);
      K.sweep('trim', span(.15, Math.PI - .15, 12).map(t => [s * .72, wy + Math.sin(t) * .41, ax[1] + Math.cos(t) * .41]), rsec(.02, .24, 5, 10), [1, 0, 0], 0x18191b, PLA); K.box('trim', .22, .3, .02, s * .72, .42, ax[1] + .47, 0x131314, RUB, .006); K.rod('trim', [s * .78, .62, -.1], [s * .78, .62, .8], .02, 0x2c2d2f, STEEL, 6); K.slab('trim', .1, .14, 2.9, s * .4, .64, 1.0, 0x1a1a1b, RUB); K.rod('trim', [s * .8, fl + .4, z0 + .02], [s * .8, 1.86, z0 + .02], .022, 0xe9e6e0, ENA, 8); });
    K.rod('trim', [-.8, 1.86, z0 + .02], [.8, 1.86, z0 + .02], .022, 0xe9e6e0, ENA, 8); K.rod('trim', [-.8, 1.55, z0 + .02], [.8, 1.55, z0 + .02], .016, 0xe9e6e0, ENA, 6); K.box('paint', bw * 2, .4, .035, 0, fl + .22, z1, 0xffffff, PNT, .012); K.box('paint', bw * 2 + .05, .05, .06, 0, fl + .43, z1, 0xffffff, PNT, .02); K.pic('trim', [520, 320, 504, 60], [-.55, fl + .12, z1 + .021], [.55, fl + .12, z1 + .021], [.55, fl + .31, z1 + .021], [-.55, fl + .31, z1 + .021], ENA);
    pairs(s => { A.lampBox(K, s * .66, .63, z1 + .03, .28, .1, 1, true); K.rod('trim', [s * .86, fl + .3, z1 + .02], [s * .86, fl + .42, z1 + .02], .012, 0x8f9296, STEEL, 6); }); K.box('trim', 1.6, .08, .06, 0, .5, z1 - .02, 0x26272a, STEEL, .02); A.plate(K, 3, .63, z1 + .035, 1, .42, .1); K.rod('trim', [-.6, wy, ax[1]], [.6, wy, ax[1]], .05, 0x111112, RUB, 8); K.ball('trim', 0, wy, ax[1], .13, .12, .14, 0x141414, RUB, 10, 8);
    for (let i = 4; i < 22; i++) { const r = Math.floor(i / 9), n = i % 9; sack(K, ((n % 3) - 1) * .53 + (hash(i, 3) - .5) * .06, fl + .16 + r * .24, z0 + .42 + Math.floor(n / 3) * .8 + (hash(i, 6) - .5) * .1 + r * .1, .54, .27, .82, [0xb59a68, 0xa88a58, 0xc4ad7e, 0xbfb7a2][i % 4]); }
    for (const [x, z, c] of [[-.45, .35, 0x1f6d4a], [.2, .4, 0x24589a], [.5, 1.0, 0x1f6d4a]]) { K.box('trim', .52, .3, .38, x, fl + .92, z, c, PLA, .02); for (let k = 0; k < 12; k++) K.ball('trim', x - .19 + (k % 4) * .125, fl + 1.08, z - .12 + Math.floor(k / 4) * .12, .062, .055, .062, k % 5 ? 0xc23a18 : 0xd9861c, [.4, 0, 0], 7, 4); }
    for (const z of [.15, 1.35]) K.sweep('trim', [[-.88, fl + .4, z], [-.7, fl + .85, z], [0, fl + .98, z + .1], [.7, fl + .85, z], [.88, fl + .4, z]], circ(.012, 5), [0, 0, 1], 0x2f6fb0, CLOTH);
    inside(K, { W: .78, z0: -1.24, z1: -.42, floor: .55, dash: 1.08, dx: .36, hip: .93, cloth: 0x51483c, seats: [[.36, -.68], [-.36, -.68]], people: [{ x: .36, z: -.62, drive: true, shirt: 0x9aa07c, cap: 0x5a3a22 }, { x: -.36, z: -.62, shirt: 0x5c4a7a }] });
    return { parts: K.build(), atlas: 'common', ax: ax.map((z, i) => ({ z, w: i ? 'pickR' : 'pickF' })), glow: [[-.62, .82, zf - .06, .48, 0xffe2b0], [.62, .82, zf - .06, .48, 0xffe2b0], [-.68, .63, z1 + .08, -.2, 0xff2010], [.68, .63, z1 + .08, -.2, 0xff2010]], cols: [0xe4e2da, 0xc99a24, 0x2b5e8c, 0x7a7f82], meta: { len: 5.0, wid: 1.85, v: 14, kind: 'truck', soft: .9 } };
  }

  /* painted goods truck */
  function truck() {
    const K = Object.assign(new Kit(), { plates: A.TPLATE }), W = 1.12, zf = -3.5, zc = -1.72, wy = .5, ar = .61, belt = 1.6, ax = [-2.62, 1.45, 2.56], BR = 0xa8481a, YL = 0xe9b81c, RD = 0xb51f27;
    const B = A.shell(K, { W, zf, zr: zc, sill: .66, top: z => belt, arches: [[ax[0], ar]], wy, cab: [zf + .1, zc - .05], rc: .16, rt: .02, rs: .03, barrel: .01, ym: 1.1, crease: 1.5, bulge: .02, crown: .01 });
    const C = A.cabin(K, { y0: belt - .01, Wb: W - .02, Wr: 1.04, a0: zf + .05, a1: zf + .17, d1: zc - .03, d0: zc, roof: z => 2.46, wins: [[[-3.2, 1.68], [-3.12, 2.34], [-2.32, 2.34], [-2.32, 1.68]], [[-2.2, 1.74], [-2.2, 2.28], [-1.92, 2.28], [-1.92, 1.74]]], wr: .06, rh: .14, re: 5, bow: .1, bowR: .0, over: .03, pr: .05, mf: [.07, .1, .1], mr: [.35, .3, .3], ff: true, fr: true, split: true });
    K.sym = true; A.seam(K, B, [[-3.24, 1.58], [-3.24, 1.0], [-3.2, .9]], .014); A.seam(K, B, [[-2.26, 1.58], [-2.26, 1.12]], .014); K.sym = false; handle(K, B, -2.42, 1.46, 0xc9ccd0); A.flare(K, B, ax[0], wy, ar, .1, .06, YL, ENA);
    pairs(s => { A.skin(K, B, s, -2.2, -1.8, 1.02, 1.42, 0xffffff, ENA, A.DOORP); A.skin(K, B, s, -3.16, -2.34, 1.2, 1.38, 0xffffff, ENA, A.GOODS); K.box('trim', .1, .06, .34, s * 1.08, .62, -1.95, 0x2a2b2d, STEEL, .015); K.sweep('trim', [[s * 1.12, 1.35, -1.79], [s * 1.18, 1.42, -1.79], [s * 1.17, 2.1, -1.79], [s * 1.1, 2.18, -1.79]], circ(.014, 7), [0, 0, 1], 0xc9ccd0, CHR); });
    /* face */
    K.box('trim', 1.24, .5, .05, 0, 1.17, zf - .008, 0x141416, DK, .04); for (let i = 0; i < 7; i++) K.box('trim', 1.18, .032, .05, 0, .975 + i * .066, zf - .034, i % 2 ? 0xd8dade : YL, i % 2 ? CHR : ENA, .012); K.box('trim', .06, .52, .05, 0, 1.17, zf - .045, RD, ENA, .02); for (const y of [1.45, .89]) K.box('trim', 1.36, .045, .06, 0, y, zf - .02, 0xd8dade, CHR, .02);
    K.pic('trim', A.EDGE, [.96, 1.49, zf - .006], [-.96, 1.49, zf - .006], [-.96, 1.575, zf - .006], [.96, 1.575, zf - .006], ENA); pairs(s => { K.box('trim', .33, .33, .04, s * .8, 1.12, zf - .01, YL, ENA, .03); A.lampRound(K, s * .8, 1.12, zf - .05, .125, -1); K.box('trim', .11, .07, .05, s * .8, 1.36, zf - .02, 0xe07a14, [.15, 0, .15], .02); });
    K.box('trim', 2.3, .3, .16, 0, .71, zf - .1, YL, ENA, .04); K.pic('trim', A.BUMP, [1.1, .59, zf - .183], [-1.1, .59, zf - .183], [-1.1, .83, zf - .183], [1.1, .83, zf - .183], ENA); A.plate(K, 2, .71, zf - .196, -1, .5, .12); pairs(s => { K.box('trim', .05, .16, .06, s * .55, .52, zf - .1, 0x2a2b2d, STEEL, .015); K.rod('trim', [s * 1.1, .8, zf - .12], [s * 1.12, 1.2, zf - .14], .009, 0xd8dade, CHR, 6); K.ball('trim', s * 1.12, 1.21, zf - .14, .022, .03, .022, RD, ENA, 8, 6); });
    wipers(K, C.ws, 2); K.sweep('trim', span(-1, 1, 12).map(u => [u * 1.06, 2.46, zf - .02 - .16 * (1 - Math.pow(Math.abs(u), 4))]), rsec(.3, .025, 6), [0, .94, -.34], 0x1a5f9c, ENA); // visor
    /* crown board over the cab with fringe, marker lamps, horns */
    K.box('trim', 2.3, .4, .07, 0, 2.8, zf + .2, RD, ENA, .03); K.pic('trim', A.CROWN, [1.13, 2.62, zf + .163], [-1.13, 2.62, zf + .163], [-1.13, 2.98, zf + .163], [1.13, 2.98, zf + .163], ENA);
    pairs(s => { const x = s * 1.15; K.box('trim', .05, .4, 1.5, s * 1.122, 2.79, -2.55, RD, ENA, .015); K.pic('trim', A.EDGE, ...(s > 0 ? [[x, 2.62, -1.82], [x, 2.62, -3.28], [x, 2.97, -3.28], [x, 2.97, -1.82]] : [[x, 2.62, -3.28], [x, 2.62, -1.82], [x, 2.97, -1.82], [x, 2.97, -3.28]]), ENA); });
    for (let i = -2; i <= 2; i++) K.ball('trim', i * .48, 3.02, zf + .2, .035, .035, .035, i % 2 ? 0xffa21c : 0xe02a18, [.2, 0, 1.2], 8, 6); for (const x of [-.2, .2]) K.rev('trim', [[.02, 0], [.022, .22], [.035, .3], [.07, .36], [.072, .37]], [x, 3.06, -2.6], [x, 3.06, -4], 0xd8dade, CHR, 12);
    K.fine = true; for (let i = 0; i < 26; i++) { const x = -1.05 + i * .084, z = zf - .155 + .14 * Math.pow(Math.abs(x) / 1.05, 4); K.limb('trim', [x, 2.4, z], [x, 2.33, z], .008, .017, [0x111111, RD, YL][i % 3], CLOTH, 4); }
    for (let i = 0; i < 44; i++) { const t = -1 + i / 21.5; K.ball('trim', t * .98, 1.47 - .12 * Math.pow(Math.sin((t * .5 + .5) * Math.PI * 3), 2), zf - .075, .024, .024, .024, i % 4 ? 0xf09a14 : 0xf6ecd4, CLOTH, 6, 4); } K.fine = false; // marigold garland
    A.mirror(K, W + .1, 1.96, zf + .12, .2, .36, 0x18191b, .2); pairs(s => { for (let i = 0; i < 5; i++) K.limb('trim', [s * 1.32, 1.77, zf + .1 + i * .012], [s * (1.32 + (i - 2) * .025), 1.45, zf + .08 + (i % 2) * .05], .012, .03, 0x0c0c0d, CLOTH, 6); });
    /* wooden body: posts, boards, painted panels */
    const z0 = -1.55, z1 = 3.5, y0 = 1.16, y1 = 2.66, bx = 1.14, n = 6, bay = (z1 - z0) / n; K.slab('trim', bx * 2, .1, z1 - z0, 0, y0 - .04, (z0 + z1) / 2, 0x4a3220, WOOD);
    pairs(s => {
      for (let j = 0; j < 4; j++) K.box('trim', .035, .135, z1 - z0, s * (bx - .03), y0 + .81 + j * .175, (z0 + z1) / 2, wood(j + (s > 0 ? 2 : 0)), WOOD, .01); K.box('trim', .03, .7, z1 - z0, s * (bx - .035), y0 + .36, (z0 + z1) / 2, BR, WOOD, .008); K.box('trim', .07, .07, z1 - z0 + .06, s * (bx - .02), y1, (z0 + z1) / 2, YL, ENA, .02);
      for (let i = 0; i <= n; i++) { const z = z0 + i * bay; K.box('trim', .055, y1 - y0 + .1, .075, s * (bx + .01), (y0 + y1) / 2 - .05, z, i % 2 ? 0x1a5f9c : RD, ENA, .014); for (const y of [y0 + .1, y0 + .62, y0 + 1.1]) K.ball('trim', s * (bx + .04), y, z, .014, .014, .014, 0xc9ccd0, STEEL, 6, 4); }
      for (let i = 0; i < n; i++) { const a = z0 + i * bay + .045, b = a + bay - .09, x = s * (bx - .017), yb = y0 + .05, yt = y0 + .69; K.pic('trim', A.PANEL((s > 0 ? n - 1 - i : i) % 4), ...(s > 0 ? [[x, yb, b], [x, yb, a], [x, yt, a], [x, yt, b]] : [[x, yb, a], [x, yb, b], [x, yt, b], [x, yt, a]]), [.42, 0, 0]);
        K.fine = true; const p = []; for (let k = 0; k <= 8; k++) p.push([s * (bx + .02), y0 - .1 - .13 * Math.sin(k / 8 * Math.PI), a - .04 + k / 8 * bay]); K.sweep('trim', p, circ(.011, 5), [1, 0, 0], 0x9a9da0, STEEL); K.fine = false; } // chains
      /* underside: rails, side guard, mudguards, flaps, springs */
      K.box('trim', .09, .22, 6.6, s * .42, .93, .1, 0x241c18, RUB, .01); for (const y of [.62, .82]) K.box('trim', .03, .07, 1.7, s * 1.05, y, -.35, y > .7 ? YL : 0xf6ecd4, ENA, .012); for (const z of [-1.1, .4]) K.box('trim', .04, .4, .05, s * 1.03, .87, z, 0x2a2b2d, STEEL, .01);
      for (const z of ax.slice(1)) K.sweep('trim', span(.2, Math.PI - .2, 12).map(t => [s * .88, wy + Math.sin(t) * .575, z + Math.cos(t) * .54]), rsec(.022, .5, 6, 10), [1, 0, 0], 0x1a5f9c, ENA); K.box('trim', .5, .5, .018, s * .86, .52, 3.2, 0x17120f, RUB, .006); K.pic('trim', A.FLAP, [s * .86 - .22, .29, 3.211], [s * .86 + .22, .29, 3.211], [s * .86 + .22, .75, 3.211], [s * .86 - .22, .75, 3.211], [.6, 0, 0]);
      for (const z of ax) { const q = []; for (let k = 0; k <= 8; k++) q.push([s * .52, wy + .22 - .16 * Math.sin(k / 8 * Math.PI), z - .5 + k / 8]); K.sweep('trim', q, rsec(.05, .08, 6, 6), [1, 0, 0], 0x1b1714, RUB); }
    });
    K.rev('trim', [[0, 0], [.2, 0], [.225, .02], [.225, .88], [.2, .9], [0, .9]], [.76, .7, -1.2], [.76, .7, 9], 0xa9adb2, [.4, .7, 0], 18); K.box('trim', .36, .34, .5, -.78, .78, -.9, 0x26272a, PLA, .02); for (const z of ax) K.rod('trim', [-.95, wy, z], [.95, wy, z], .075, 0x161412, RUB, 8); for (const z of ax.slice(1)) K.ball('trim', 0, wy, z, .2, .19, .22, 0x1c1815, RUB, 12, 8);
    /* headboard, tailgate, rear bumper */
    for (let j = 0; j < 9; j++) K.box('trim', bx * 2 - .08, .15, .035, 0, y0 + .08 + j * .168, z0, wood(j), WOOD, .01); K.box('trim', bx * 2 - .02, 1.02, .05, 0, y0 + .5, z1, BR, WOOD, .012); K.pic('trim', A.TAILG, [-1.06, y0 + .06, z1 + .027], [1.06, y0 + .06, z1 + .027], [1.06, y0 + .93, z1 + .027], [-1.06, y0 + .93, z1 + .027], [.42, 0, 0]); for (let j = 0; j < 2; j++) K.box('trim', bx * 2 - .1, .15, .035, 0, y0 + 1.12 + j * .22, z1, wood(j + 1), WOOD, .01); K.box('trim', bx * 2 + .04, .08, .08, 0, y1, z1, YL, ENA, .02);
    pairs(s => { K.box('trim', .1, y1 - y0 + .1, .1, s * (bx - .02), (y0 + y1) / 2, z1, 0x1f7d45, ENA, .02); A.lampBox(K, s * .92, .95, z1 + .045, .34, .13, 1, true); K.ball('trim', s * .55, .95, z1 + .05, .04, .04, .016, 0xc01810, [.15, 0, .2], 10, 6); const p = []; for (let k = 0; k <= 10; k++) p.push([s * (.12 + k * .088), y0 + .02 - .16 * Math.sin(k / 10 * Math.PI), z1 + .07]); K.sweep('trim', p, circ(.012, 5), [0, 0, 1], 0x9a9da0, STEEL); K.box('trim', .06, .3, .06, s * .5, .72, z1 - .04, 0x2a2b2d, STEEL, .01); });
    K.box('trim', 2.2, .07, .06, 0, .95, z1, 0x241c18, RUB, .01); K.box('trim', 2.2, .17, .09, 0, .56, z1 - .02, YL, ENA, .03); K.pic('trim', A.BUMP, [-1.07, .49, z1 + .027], [1.07, .49, z1 + .027], [1.07, .63, z1 + .027], [-1.07, .63, z1 + .027], ENA); A.plate(K, 3, .95, z1 + .05, 1, .5, .12);
    tarp(K, bx - .06, z0 + .06, z1 - .06, y1 - .24, .72, 0x4a5a3a, 3);
    inside(K, { W: 1.02, z0: zf + .16, z1: zc - .08, floor: 1.0, dash: 1.55, dx: .52, hip: 1.42, cloth: 0x7a2c22, seats: [[.52, -2.42], [-.52, -2.42]], people: [{ x: .52, z: -2.38, drive: true, shirt: 0x7a8a9c, turban: 0xd0701a }, { x: -.52, z: -2.38, shirt: 0xa0543a, cap: 0xe8e2d2 }] });
    return { parts: K.build(), atlas: 'truck', ax: ax.map((z, i) => ({ z, w: i ? 'truckR' : 'truckF' })), glow: [[-.8, 1.12, zf - .12, .55, 0xffdda0], [.8, 1.12, zf - .12, .55, 0xffdda0], ...[-.96, -.48, 0, .48, .96].map((x, i) => [x, 3.02, zf + .16, .13, i % 2 ? 0xff9a20 : 0xff3018]), [-.95, .95, z1 + .1, -.22, 0xff2010], [.95, .95, z1 + .1, -.22, 0xff2010]], cols: [0xc4511a, 0x9c1d1f, 0x1c5788, 0xd99a16], meta: { len: 7.3, wid: 2.42, v: 11.5, kind: 'truck', soft: .55 } };
  }

  /* hill-state bus */
  function bus() {
    const RD = 0xa5222a, SM = [.35, .05, 0], K = new Kit(), W = 1.17, zf = -4.25, zr = 4.25, wy = .48, ar = .58, belt = 1.56, ax = [-2.55, 2.5];
    const B = A.shell(K, { W, zf, zr, sill: .5, top: z => belt, arches: ax.map(z => [z, ar]), wy, cab: [zf + .1, zr - .1], rc: .17, rt: .02, rs: .02, barrel: .012, ym: 1.05, bulge: 0, crown: .01 });
    const wins = [[[-3.96, 1.64], [-3.9, 2.46], [-3.2, 2.46], [-3.2, 1.64]]]; for (let i = 0; i < 7; i++) { const z = -3.06 + i; wins.push([[z, 1.7], [z, 2.4], [z + .9, 2.4], [z + .9, 1.7]]); }
    const C = A.cabin(K, { y0: belt - .01, Wb: W - .008, Wr: 1.1, a0: zf + .03, a1: zf + .13, d1: zr - .1, d0: zr - .03, roof: z => 2.62, wins, wr: .07, rh: .17, re: 4, bow: .1, bowR: .05, over: .03, pr: .07, mf: [.07, .07, .3], mr: [.14, .16, .3], ff: true, fr: true, split: true, roofCol: 0xf2efe4 });
    /* livery, window bars, body lines */
    pairs(s => { for (const [a, b] of [[zf + .22, ax[0]], [ax[0], ax[1]], [ax[1], zr - .22]]) A.skin(K, B, s, a, b, 1.16, 1.43, RD, SM); A.skin(K, B, s, -1.45, 1.5, 1.17, 1.42, 0xffffff, SM, [0, 100, 1024, 110], .006); A.skin(K, B, s, zf + .22, zr - .22, 1.455, 1.49, 0x1c4f7c, SM); for (const [y, w] of [[1.09, W + .004], [1.575, W - .01]]) K.sweep('trim', [[s * w, y, zf + .2], [s * w, y, zr - .2]], rsec(.03, .025, 4, 8), [0, 1, 0], 0xb4b8bb, STEEL);
      for (let i = 0; i < 7; i++) { const z = -2.61 + i; for (const y of [1.86, 2.02]) K.rod('trim', [s * (C.xg(y, 0) + .006), y, z - .45], [s * (C.xg(y, 0) + .006), y, z + .45], .009, 0xc9ccd0, STEEL, 6); K.slab('trim', .012, .7, .02, s * (C.xg(2.05, 0) - .015), 2.05, z, 0xb4b8bb, STEEL, 0, 0, s * .06); }
      const side = { sweep: (n, p, ...r) => K.sweep(n, p.map(q => [s * q[0], q[1], q[2]]), ...r) }; for (const z of [-1.4, -.2, 1.0]) { A.seam(side, B, [[z, .62], [z, 1.02], [z + 1.05, 1.02], [z + 1.05, .62], [z, .62]], .012); K.box('trim', .02, .03, .1, s * (W + .008), .94, z + .52, 0x9a9da0, STEEL, .008); } });
    for (const a of ax) A.flare(K, B, a, wy, ar, .05, .05, 0x1c1d1f, PLA);
    /* folding door on the kerb (left) side */
    A.skin(K, B, -1, -3.9, -3.2, .56, 1.54, 0xd9d2bc, SM, null, .008); for (const z of [-3.91, -3.55, -3.19]) K.slab('trim', .02, .98, .022, -(W + .003), 1.05, z, 0x0a0a0b, RUB); for (const z of [-3.73, -3.37]) K.box('trim', .02, .4, .26, -(W + .004), 1.28, z, 0x1b2428, [.06, 0, 0], .05); K.box('trim', .2, .05, .7, -(W - .02), .47, -3.55, 0x2a2b2d, STEEL, .015); K.rod('trim', [-(W + .04), .8, -3.14], [-(W + .04), 1.5, -3.14], .015, 0xc9ccd0, CHR, 7);
    /* face */
    K.box('trim', 1.6, .26, .05, 0, 2.45, zf + .02, 0x0d0f12, PLA, .02); K.pic('trim', [0, 220, 640, 90], [.78, 2.34, zf - .008], [-.78, 2.34, zf - .008], [-.78, 2.56, zf - .008], [.78, 2.56, zf - .008], [.2, 0, .5]); wipers(K, C.ws, 2);
    const face = (y0, y1, col) => { const W2 = wrapPath(B, zf, -1, (y0 + y1) / 2, 0, .3); K.grid('trim', (s, v) => { const o = out(W2, Math.abs(s), .02, -1, .008); return [Math.sign(s) * Math.max(0, o[0]), lerp(y0, y1, v), o[1]]; }, span(-1.24, 1.24, 30), [0, 1], col, SM, [0, 1, zf + 1]); }; face(1.16, 1.43, RD); face(1.455, 1.49, 0x1c4f7c);
    K.box('trim', 1.1, .26, .05, 0, .98, zf - .008, 0x141416, DK, .03); for (let i = 0; i < 5; i++) K.box('trim', 1.04, .022, .04, 0, .885 + i * .048, zf - .034, 0xb9bdc1, CHR, .008); K.ball('trim', 0, 1.3, zf - .012, .11, .11, .02, 0xe8c04a, [.25, .7, 0], 18, 8); pairs(s => { K.box('trim', .36, .24, .04, s * .8, .99, zf - .01, 0xc9ccd0, STEEL, .03); A.lampRound(K, s * .74, .99, zf - .045, .095, -1); K.box('trim', .08, .15, .05, s * .92, .99, zf - .02, 0xe07a14, [.15, 0, .15], .02); K.ball('trim', s * .88, 2.69, zf + .1, .035, .03, .03, 0xffa21c, [.2, 0, 1], 8, 6); });
    bumper(K, B, zf, -1, .64, .34, rsec(.1, .24, 5), .05, 0x2a2b2d, PLA); for (let i = -3; i <= 3; i++) if (i) K.box('trim', .12, .16, .01, i * .3, .64, zf - .102, i % 2 ? 0xe8b912 : 0xeceae2, ENA, .003); A.plate(K, 3, .64, zf - .115, -1, .48, .12); A.mirror(K, W + .12, 2.15, zf - .05, .17, .34, BLK, .22);
    /* tail: lamps, ladder, bumper, signs */
    pairs(s => { A.lampBox(K, s * .88, 1.0, zr + .012, .13, .4, 1, true); K.box('trim', .12, .05, .02, s * .8, .7, zr + .1, 0xb01510, [.2, 0, 0], .008); }); bumper(K, B, zr, 1, .62, .34, rsec(.09, .22, 5), .045, 0x2a2b2d, PLA); A.plate(K, 1, .98, zr + .02, 1, .48, .12); K.pic('trim', [0, 320, 512, 60], [-.62, 1.22, zr + .004], [.38, 1.22, zr + .004], [.38, 1.36, zr + .004], [-.62, 1.36, zr + .004], ENA); K.pic('trim', [660, 220, 340, 90], [-.3, .56, zr + .096], [.3, .56, zr + .096], [.3, .7, zr + .096], [-.3, .7, zr + .096], ENA);
    for (const x of [.5, .8]) K.tube('trim', [[x, .78, zr + .1], [x, 1.5, zr + .13], [x, 2.6, zr + .1], [x, 2.98, zr - .02], [x, 3.0, zr - .3]], .017, 0xc9ccd0, STEEL, 16); for (let i = 0; i < 8; i++) K.rod('trim', [.5, .92 + i * .25, zr + .118 - (i > 6 ? .02 : 0)], [.8, .92 + i * .25, zr + .118 - (i > 6 ? .02 : 0)], .014, 0xc9ccd0, STEEL, 6);
    /* roof carrier and luggage */
    const r0 = -2.4, r1 = 3.9, ry = 2.86, R3 = [ry, ry + .13, ry + .26]; pairs(s => { for (const y of R3) K.rod('trim', [s * .98, y, r0], [s * .98, y, r1], .013, 0xb4b8bb, STEEL, 6); for (let i = 0; i <= 7; i++) K.rod('trim', [s * .98, 2.68, r0 + i * .9], [s * .98, ry + .27, r0 + i * .9], .015, 0xb4b8bb, STEEL, 6); }); for (const z of [r0, r1]) for (const y of R3) K.rod('trim', [-.98, y, z], [.98, y, z], .013, 0xb4b8bb, STEEL, 6); for (let i = 0; i < 12; i++) K.box('trim', 1.94, .02, .06, 0, ry - .01, r0 + .2 + i * .53, 0x8a6a44, WOOD, .006);
    const bag = [0x7a2f25, 0x2e4f74, 0x4a4238, 0x6d5a32, 0x365a3c, 0x59304f, 0x8a7a5a];
    for (let i = 0; i < 13; i++) { const z = -2.05 + (i >> 1) * .52, x = (i & 1 ? .48 : -.46) + (hash(i, 9) - .5) * .16, h = .24 + hash(i, 2) * .2, w = .62 + hash(i, 3) * .24, d = .4 + hash(i, 5) * .08, c = bag[i % 7]; if (hash(i, 7) < .55) { K.box('trim', w, h, d, x, ry + h / 2 + .01, z, c, [.55, 0, 0], .04); for (const o of [-.28, .28]) K.slab('trim', .035, h + .012, d + .012, x + o * w, ry + h / 2 + .012, z, 0x1a1512, CLOTH); K.box('trim', .16, .03, .03, x, ry + h * .6, z - d / 2 - .02, 0x1a1512, PLA, .012); } else sack(K, x, ry + .17, z, w, .36, .5, [0xb59a68, 0xc4ad7e, 0xbfb7a2][i % 3]); }
    tarp(K, .93, 1.5, 3.8, ry + .02, .42, 0x26598c, 17);
    /* cabin: floor, seats, passengers, driver */
    K.fine = true; K.slab('trim', 2.14, .05, 8.2, 0, 1.0, 0, 0x3a3632, CLOTH); K.box('trim', 2.0, .3, .4, 0, 1.45, zf + .36, 0x24262a, PLA, .08); const st = [.55, 1.66, zf + .72]; A.steering(K, ...st, .23, .7); K.box('trim', .5, .6, .14, .55, 1.62, zf + 1.42, 0x274a6c, CLOTH, .06); A.person(K, .55, 1.4, zf + 1.24, { wheel: st, shirt: 0xb49a6a, cap: 0x3a3a3c });
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) { const z = -2.35 + i * 1.02; K.box('trim', .88, .62, .11, s * .6, 1.58, z + .24, 0x2d5a80, CLOTH, .05, .1); K.rod('trim', [s * .2, 1.93, z + .27], [s * 1.0, 1.93, z + .27], .014, 0xc9ccd0, CHR, 6); for (const o of [.36, .82]) if (hash(i * 5 + (s > 0 ? 1 : 0), o * 100 | 0) < .55) { const c = [0xa8452e, 0xd0b070, 0x4d6e96, 0x6a3a66, 0x3f7258, 0xc9c4b6][Math.floor(hash(i, o * 50 + s) * 6)], x = s * o; K.limb('trim', [x, 1.42, z + .02], [x, 1.74, z + .06], .15, .15, c, CLOTH, 8); K.ball('trim', x, 2.02, z + .03, .085, .115, .1, [0x8a5a3c, 0x9a6a48, 0x7a4e34][i % 3], CLOTH, 10, 7); K.ball('trim', x, 2.045, z + .045, .093, .108, .1, i % 4 === 1 ? 0xb8352a : 0x15110f, CLOTH, 10, 6, 1.8); } }
    K.fine = false; pairs(s => { K.box('trim', .08, .2, 7.6, s * .45, .52, 0, 0x1a1a1b, RUB, .01); K.box('trim', .34, .34, .015, s * .92, .42, ax[1] + .68, 0x131314, RUB, .005); }); for (const z of ax) K.rod('trim', [-.9, wy, z], [.9, wy, z], .07, 0x141414, RUB, 8); K.rod('trim', [.6, .42, 3.2], [.6, .4, zr + .05], .045, 0x6d655c, STEEL, 10);
    return { parts: K.build(), atlas: 'common', ax: ax.map((z, i) => ({ z, w: i ? 'busR' : 'busF' })), glow: [[-.74, .99, zf - .11, .5, 0xffe2b0], [.74, .99, zf - .11, .5, 0xffe2b0], [-.88, 2.69, zf + .05, .12, 0xff9a20], [.88, 2.69, zf + .05, .12, 0xff9a20], [-.88, 1.05, zr + .07, -.22, 0xff2010], [.88, 1.05, zr + .07, -.22, 0xff2010]], cols: [0xe9d9b0, 0xc9dcd8, 0xe6e0d0], meta: { len: 8.75, wid: 2.5, v: 13, kind: 'bus', soft: .7 } };
  }

  /* commuter motorcycle and rider */
  function moto() {
    const K = new Kit(), ax = [-.66, .62], r = .3, JK = 0x3c4a3a, MET = 0x9b9ea2, PT = 0x2b303b, HEL = 0xd8d6cf;
    const guard = (z, a, b, R, w) => K.sweep('paint', span(a, b, 14).map(t => [0, r + Math.sin(t) * R, z + Math.cos(t) * R]), rsec(.02, w, 5, 10), [1, 0, 0], 0xffffff, PNT); guard(ax[0], .35, 2.5, .33, .12); guard(ax[1], .25, 2.1, .335, .15);
    pairs(s => { K.rod('trim', [s * .085, r, ax[0]], [s * .085, .93, ax[0] + .2], .02, 0xb9bdc1, CHR, 10); K.rod('trim', [s * .085, r + .02, ax[0]], [s * .085, .55, ax[0] + .083], .028, 0x26272a, PLA, 10); K.limb('trim', [s * .095, .34, ax[1] - .02], [s * .105, .68, ax[1] - .12], .02, .02, 0x111112, PLA, 8); for (let i = 0; i < 7; i++) { const t = i / 7, x = s * lerp(.095, .105, t); K.rev('trim', [[.03, -.006], [.034, 0], [.03, .006]], [x, lerp(.38, .6, t), ax[1] - .035 - .07 * t], [x, 9, ax[1] - 3], 0xc9ccd0, CHR, 10); } K.rod('trim', [s * .06, .32, .12], [s * .08, r, ax[1]], .018, 0x141517, PLA, 8); });
    K.tube('trim', [[0, .9, -.42], [0, .8, -.2], [0, .74, .2], [0, .72, .6]], .025, 0x141517, PLA); K.tube('trim', [[0, .86, -.42], [0, .5, -.3], [0, .3, -.18], [0, .28, .15]], .022, 0x141517, PLA);
    K.box('trim', .24, .2, .36, 0, .36, -.02, 0x6f7276, STEEL, .06); K.box('trim', .2, .05, .3, 0, .5, -.02, 0x5c5f63, STEEL, .02, -.2); for (let i = 0; i < 6; i++) K.box('trim', .22, .014, .2, 0, .47 + i * .032, -.13 - i * .006, 0x3a3c3f, STEEL, .005, .2); K.rev('trim', [[0, 0], [.08, 0], [.085, .015], [.085, .04]], [.13, .36, .04], [-1, .36, .04], 0xa9adb2, STEEL, 16);
    K.tube('trim', [[.05, .52, -.22], [.07, .36, -.3], [.1, .24, -.15], [.13, .24, .2], [.14, .3, .4]], .02, MET, CHR); K.limb('trim', [.14, .29, .32], [.15, .37, .82], .042, .05, MET, CHR, 12); K.rod('trim', [.15, .37, .85], [.15, .378, .885], .024, 0x0a0a0a, RUB, 8);
    K.geo('paint', loft([[-.42, .02, .82, .76, 2.2], [-.36, .1, .93, .7, 2.4], [-.22, .135, .97, .68, 2.5], [-.02, .12, .94, .7, 2.4], [.08, .07, .86, .72, 2.2]], 20, 4), 0xffffff, PNT); K.rev('trim', [[.03, 0], [.034, .01], [.03, .018], [0, .02]], [0, .966, -.22], [0, 9, -.22], 0xd8dade, CHR, 12);
    K.geo('trim', loft([[.04, .06, .82, .74, 2.6], [.12, .12, .82, .73, 3], [.35, .13, .81, .73, 3], [.52, .12, .85, .76, 3], [.76, .09, .87, .8, 3]], 18, 3), 0x161412, [.7, 0, 0]); pairs(s => { K.box('paint', .02, .16, .3, s * .1, .62, .2, 0xffffff, PNT, .01); K.sweep('trim', [[s * .1, .78, .45], [s * .11, .84, .7], [s * .06, .88, .86], [0, .89, .9]], circ(.012, 6), [0, 1, 0], MET, CHR); });
    A.lampRound(K, 0, .86, -.62, .085, -1); K.ball('paint', 0, .86, -.545, .092, .092, .085, 0xffffff, PNT, 16, 10); K.tube('trim', [[-.34, .98, -.3], [-.2, 1.03, -.36], [0, .96, -.42], [.2, 1.03, -.36], [.34, .98, -.3]], .012, MET, CHR); pairs(s => { K.rod('trim', [s * .24, 1.018, -.35], [s * .35, .977, -.295], .018, 0x141414, RUB, 8); K.rod('trim', [s * .22, 1.02, -.36], [s * .3, 1.18, -.4], .006, 0x141414, PLA, 5); K.box('trim', .12, .075, .02, s * .32, 1.2, -.4, 0x141414, PLA, .02); K.box('trim', .1, .058, .005, s * .32, 1.2, -.388, 0xb9c6cf, [.04, 1, 0], .002); K.rod('trim', [s * .06, .82, -.52], [s * .17, .82, -.5], .008, 0x141414, PLA, 5); K.ball('trim', s * .18, .82, -.5, .025, .025, .03, 0xe07a14, [.15, 0, .2], 8, 6); });
    K.box('tail', .11, .055, .03, 0, .8, .9, 0xffffff, [.1, 0, 0], .012); A.plate(K, 1, .64, .945, 1, .24, .12); K.box('trim', .06, .2, .03, 0, .7, .92, 0x141517, PLA, .01, .1); pairs(s => { K.ball('trim', s * .1, .74, .9, .022, .022, .028, 0xe07a14, [.15, 0, .2], 8, 6); K.rod('trim', [s * .1, .3, .02], [s * .26, .28, 0], .012, 0x141414, STEEL, 6); });
    /* rider: legs to the pegs, jacket, gloves, full-face helmet, rucksack */
    pairs(s => { K.limb('trim', [s * .1, .88, .2], [s * .2, .76, -.16], .095, .07, PT, CLOTH, 12); K.limb('trim', [s * .2, .76, -.16], [s * .19, .38, .06], .07, .045, PT, CLOTH, 12); K.limb('trim', [s * .2, .33, .08], [s * .2, .29, -.1], .045, .04, 0x1a1512, [.6, 0, 0], 10); K.limb('trim', [s * .19, 1.36, .1], [s * .3, 1.16, -.06], .068, .054, JK, CLOTH, 12); K.limb('trim', [s * .3, 1.16, -.06], [s * .3, 1.02, -.29], .052, .04, JK, CLOTH, 12); K.ball('trim', s * .3, 1.0, -.32, .045, .045, .055, 0x15130f, [.6, 0, 0], 10, 8); });
    K.limb('trim', [0, .93, .22], [0, 1.28, .13], .15, .175, JK, CLOTH, 16); K.limb('trim', [-.13, 1.36, .1], [.13, 1.36, .1], .09, .09, JK, CLOTH, 12); K.box('trim', .32, .44, .17, 0, 1.2, .34, 0x7a3a1e, CLOTH, .07, .18); K.box('trim', .24, .2, .06, 0, 1.12, .44, 0x5e2c16, CLOTH, .03, .18); K.limb('trim', [0, 1.4, .08], [0, 1.5, .05], .065, .06, 0x1a1512, CLOTH);
    K.ball('trim', 0, 1.6, .03, .132, .145, .16, HEL, [.2, 0, 0], 22, 16); K.sweep('trim', span(-1.15, 1.15, 12).map(a => [Math.sin(a) * .128, 1.605, .03 - Math.cos(a) * .15]), rsec(.02, .09, 3, 10), [0, 1, 0], 0x0c1014, [.05, .3, 0]); K.sweep('trim', span(-1.2, 1.2, 12).map(a => [Math.sin(a) * .122, 1.525, .025 - Math.cos(a) * .16]), rsec(.03, .075, 3, 10), [0, 1, 0], HEL, [.2, 0, 0]); K.sweep('trim', span(.7, 3.3, 14).map(a => [0, 1.6 + Math.sin(a) * .146, .03 - Math.cos(a) * .161]), rsec(.004, .035, 5, 8), [1, 0, 0], 0xa5222a, [.2, 0, 0]);
    return { parts: K.build(), atlas: 'common', ax: ax.map(z => ({ z, w: 'moto' })), glow: [[0, .86, -.7, .46, 0xffe2b0], [0, .8, .96, -.16, 0xff2010]], cols: [0x111418, 0x8c1614, 0x1d3d78], meta: { len: 2.1, wid: .8, v: 16, kind: 'bike', soft: 1, lean: true } };
  }

  const twin = f => k => { for (const s of [1, -1]) f(k, s); }, wheel = (x, r, w, rim, lug, col, hub, deep, nuts, x2) => [r, twin((k, s) => { A.tyre(k, s * x, r, w, rim, lug, s); if (x2) A.tyre(k, s * x2, r, w, rim, false, s, true); A.steelRim(k, s * x, s, rim, w, col, hub, deep, nuts); })];
  const AX = {
    suv: [.38, twin((k, s) => { A.tyre(k, s * .78, .38, .235, .215, true, s); A.alloy(k, s * .78, s, .215, .235, 0x6e7276, 0x17181a, 6); })], hatch: [.305, twin((k, s) => { A.tyre(k, s * .73, .305, .185, .2, false, s); A.alloy(k, s * .73, s, .2, .185, 0xb4b8bc, 0x26272a, 5); })],
    pickF: wheel(.72, .345, .2, .195, true, 0xb9bcbf, .03, false, 5), pickR: wheel(.72, .345, .2, .195, true, 0xb9bcbf, .05, true, 5), truckF: wheel(.97, .5, .26, .27, true, 0xe0b024, .05, false, 8), truckR: wheel(1.0, .5, .23, .27, true, 0xe0b024, .1, true, 8, .73), busF: wheel(1.01, .48, .25, .27, false, 0xbfc2c4, .05, false, 8), busR: wheel(1.02, .48, .22, .27, false, 0xbfc2c4, .1, true, 8, .77),
    moto: [.3, k => { A.tyre(k, 0, .3, .1, .225, false, 1); k.rev('wheel', [[.215, -.035], [.228, -.04], [.222, 0], [.228, .04], [.215, .035], [.205, 0], [.215, -.035]], [0, 0, 0], [1, 0, 0], 0xb9bdc1, CHR, 32); k.rod('wheel', [-.06, 0, 0], [.06, 0, 0], .045, 0x7b7e82, STEEL, 14); k.rev('wheel', [[.05, 0], [.11, .004], [.11, .01], [.05, .014]], [.06, 0, 0], [1, 0, 0], 0x8f9296, STEEL, 20); for (let i = 0; i < 24; i++) { const a = i / 24 * TAU, b = a + (i % 2 ? .35 : -.35), x = i % 4 < 2 ? .045 : -.045; k.rod('wheel', [x, Math.cos(b) * .04, Math.sin(b) * .04], [0, Math.cos(a) * .215, Math.sin(a) * .215], .0028, 0xc9ccd0, CHR, 4); } }]
  };
  const BUILD = { suv, hatch, pickup, truck, bus, moto }, done = {}, axg = {};
  return { names: Object.keys(BUILD), get(n) { if (!done[n]) { const d = done[n] = BUILD[n](); d.gl = A.glowGeo(d.glow); d.bm = A.beamGeo(d.glow); } return done[n]; }, axleGeo: n => axg[n] || (axg[n] = axle(...AX[n])) };
})();

/* models are built while the loading bar runs, so the first vehicle does not cause a stutter */
window.TrafficKit = { async load(renderer) { this.renderer = renderer; for (const n of TrafficModels.names) { TrafficModels.get(n).ax.forEach(a => TrafficModels.axleGeo(a.w)); await new Promise(r => setTimeout(r, 0)); } } };

/* ---------- traffic ---------- */
/* spawn kinds: car truck bus auto bike pick a model at random; a model name (suv hatch pickup goods moto) picks that one. Entries report kind car|truck|bus|auto|bike. */
const TRAFFIC_KINDS = { car: ['suv', 'hatch'], truck: ['truck', 'truck', 'pickup'], bus: ['bus'], auto: ['auto'], bike: ['moto'], suv: ['suv'], hatch: ['hatch'], pickup: ['pickup'], goods: ['truck'], moto: ['moto'] };
class Traffic {
  constructor(scene, world) { this.scene = scene; this.w = world; this.list = []; this.timer = 0; this.mode = 'two'; this.pool = {}; this.nearMiss = 0; this.made = 0; this.lamp = 0; this.ps = 0; this.pt = { x: 0, z: 0 }; }
  make(model) {
    const A = TrafficParts, g = new THREE.Group(), D = g.userData;
    if (model === 'auto') {
      const a = Auto.make(), d = a.userData; g.add(a); Object.assign(D, { len: d.len, wid: d.wid, v: d.v, tail: d.tail, wh: d.wh, kind: 'auto', soft: .8, whole: a, model });
      if (!this.ag) { const l = [], box = (f, back) => a.traverse(o => { if (!o.isMesh || !f(o.material)) return; o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox, y = (b.min.y + b.max.y) / 2, x = b.max.x, z = back ? b.max.z + .03 : b.min.z - .05, two = x > .22; for (const s of two ? [-1, 1] : [0]) l.push([s * (x - .06), y, z, back ? -.18 : two ? .42 : .46, back ? 0xff2010 : 0xffe2b0]); }); box(m => m.emissiveMap, false); box(m => m === d.tail, true); if (!l.some(q => q[3] > 0)) l.push([0, .75, -d.len / 2, .42, 0xffe2b0]); this.ag = [A.glowGeo(l), A.beamGeo(l)]; } this.finish(g, a, ...this.ag, d.len, d.wid); return g;
    }
    const M = TrafficModels.get(model), P = M.parts, body = new THREE.Group(), tail = mat(0x8a0d0a, .12, 0, { emissive: 0xff1808, emissiveIntensity: .35 }), put = (p, geo, m, cast) => { const o = new THREE.Mesh(geo, m); o.castShadow = cast; o.receiveShadow = true; o.userData.shared = true; p.add(o); return o; };
    put(body, P.paint, A.paint(M.cols[this.made++ % M.cols.length]), true); put(body, P.trim, A.trim(M.atlas), true); if (P.fine) D.fine = put(body, P.fine, A.trim(M.atlas), false); put(body, P.tail, tail, false); if (P.glass) { const o = put(body, P.glass, A.glassMat(), false); o.receiveShadow = false; o.renderOrder = 2; } g.add(body);
    const wh = M.ax.map(a => { const d = TrafficModels.axleGeo(a.w), o = put(g, d.geo, A.wheelMat(), true); o.position.set(0, d.r, a.z); o.rotation.x = Math.random() * TAU; return o; });
    Object.assign(D, M.meta, { tail, wh, body, model }); this.finish(g, body, M.gl, M.bm, D.len, D.wid); return g;
  }
  /* contact shadow, lamp glow and beam, light on the road */
  finish(g, body, glow, beam, len, wid) {
    const A = TrafficParts, plane = this.plane || (this.plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), b = new THREE.Mesh(plane, A.blobMat()); b.scale.set(wid * 1.22, 1, len * 1.1); b.position.y = .035; b.renderOrder = 1; g.add(b);
    const l = new THREE.Mesh(glow, A.glowMat()), e = new THREE.Mesh(beam, A.beamMat()); l.renderOrder = 4; e.renderOrder = 3; const n = 11, pg = new THREE.PlaneGeometry(1, 1, 1, n - 1), p = new THREE.Mesh(pg, A.poolMat()), a = pg.attributes;
    for (let i = 0; i < n; i++) for (let k = 0; k < 2; k++) { const d = 1 - i / (n - 1), q = i * 2 + k; a.position.setXYZ(q, (k - .5) * 7.5, .06, -len / 2 + .2 - d * 24); a.uv.setXY(q, k, d); } pg.computeBoundingSphere(); pg.boundingSphere.radius += 3; p.renderOrder = 1; Object.assign(g.userData, { lights: [[body, l], [body, e], [g, p]], pool: p });
  }
  take(kind) { const o = TRAFFIC_KINDS[kind] || TRAFFIC_KINDS.car, model = o[Math.random() * o.length | 0], p = this.pool[model] || (this.pool[model] = []), n = this.list.filter(c => c.g.userData.model === model).length, g = p.length && (p.length + n >= 3 || Math.random() < .5) ? p.shift() : this.make(model); this.scene.add(g); return g; } // idle vehicles are reused once three of a model exist
  spawn(s, dir, kind) {
    const g = this.take(kind || (r => r < .38 ? 'car' : r < .54 ? 'auto' : r < .74 ? 'truck' : r < .86 ? 'bus' : 'bike')(Math.random())), d = g.userData, c = { g, s, dir, u: 0, v: d.v * (.85 + Math.random() * .3), len: d.len, wid: d.wid, kind: d.kind, passed: false, honk: 0, a: 0, side: 0, ph: Math.random() * 99, roll: 0, pit: 0, rv: 0, pv: 0, yaw: 0 };
    c.v0 = c.v; c.base = (dir < 0 ? 2.15 : -2.15) - (d.kind === 'bike' ? (Math.random() - .3) * .5 * dir : 0); c.u = this.lane(c); this.settings(); if (window.highline) this.ps = highline.P.s; this.list.push(c); this.put(c, 0); return c;
  }
  lane(c) { const k = c.kind === 'bike' ? .22 : c.wid > 2 ? .07 : .12; return c.base + c.side + k * (Math.sin(c.s * .021 + c.ph) + .5 * Math.sin(c.s * .053 + c.ph * 2)); }
  /* dust and lamps follow the route and the time of day */
  settings() {
    const A = TrafficParts, r = this.w.route, time = window.highline && highline.store ? highline.store.time : 0; if (r === this.rt && time === this.tm) return; this.rt = r; this.tm = time;
    A.SH.uDust.value = r.paved ? 0 : r.snow ? .55 : .8; A.SH.uDustC.value.setRGB(...r.ground).multiplyScalar(.42); A.GL.dustC.value.setRGB(...(r.paved ? r.road : r.ground)); this.lamp = time === 2 ? 1 : time === 1 ? .55 : 0; A.SH.uLamp.value = time === 2 ? 2.2 : time === 1 ? 1.3 : .22; A.GL.k.value = this.lamp;
  }
  remove(c) { const i = this.list.indexOf(c), m = c.g.userData.model; if (i < 0) return; this.scene.remove(c.g); this.list.splice(i, 1); (this.pool[m] || (this.pool[m] = [])).push(c.g); }
  clear(s, r) { for (const c of this.list.slice()) if (s === undefined || Math.abs(c.s - s) < r) this.remove(c); if (s !== undefined) this.warm(); }
  /* compile the shaders once while the menu is up */
  warm() { const R = TrafficKit.renderer; if (this.warmed || !R || typeof camera === 'undefined' || !camera) return; this.warmed = true; this.settings(); const g = this.make('truck'), h = this.make('auto'); this.scene.add(g, h); R.compile(this.scene, camera); this.scene.remove(g, h); this.pool.truck = [g]; this.pool.auto = [h]; }
  put(c, dt) {
    const R = this.w.road, d = c.g.userData, p = R.at(c.s, c.u, this.pt), sl = Math.atan(R.slope(c.s) * c.dir), y = R.y(c.s), k = R.k(c.s), g = c.g, pu = c.pu === undefined ? c.u : c.pu;
    if (dt > 0) c.yaw = damp(c.yaw, c.v > 1 ? clamp((c.u - pu) / (c.v * dt), -.12, .12) * c.dir : 0, 5, dt); c.pu = c.u;
    g.position.set(p.x, y + .005, p.z); g.rotation.set(sl, -R.th(c.s) + (c.dir < 0 ? Math.PI : 0) - c.yaw + (c.hy || 0), 0, 'YXZ');
    /* sprung body: leans out of bends, squats and dives, shakes on rough ground */
    if (dt > 0 && dt < .2) {
      const soft = d.soft || 1, rough = (this.w.route.paved ? .25 : 1) * Math.min(1, c.v / 9), lat = c.v * c.v * k * c.dir, wr = d.lean ? -Math.atan(lat / 9.8) : clamp(lat * .011 / soft, -.05, .05) + (noise(c.s * .55, c.ph) - .5) * .022 * rough, wp = d.lean ? 0 : clamp(c.a * .0065, -.035, .02) + (noise(c.s * .5, c.ph + 40) - .5) * .016 * rough, n = 7.5 * soft + 2, h = dt / 2;
      for (let i = 0; i < 2; i++) { c.rv += ((wr - c.roll) * n * n - c.rv * n * .9) * h; c.roll += c.rv * h; c.pv += ((wp - c.pit) * n * n - c.pv * n * .9) * h; c.pit += c.pv * h; }
      if (d.lean) g.rotation.z = c.roll; else if (d.body) { d.body.rotation.set(c.pit, 0, c.roll); d.body.position.y = (noise(c.s * .7, c.ph + 80) - .5) * .02 * rough; } else d.whole.rotation.set(c.pit * .4, 0, c.roll * .5);
    } else if (!dt) { const b = d.body || d.whole; b.rotation.set(0, 0, 0); b.position.y = 0; }
    for (const w of d.wh) w.rotation.x -= c.v * dt / w.position.y;
    if (d.fine) d.fine.visible = Math.abs(c.s - this.ps) < 90;
    const on = this.lamp > 0; if (on !== !!d.lit) { d.lit = on; for (const [q, m] of d.lights) on ? q.add(m) : q.remove(m); } // attached only after dark, so daytime bounds stay tight
    if (on) { const a = d.pool.geometry.attributes.position, sn = Math.sin(sl), cs = Math.cos(sl); for (let i = 0; i < a.count; i += 2) { const f = -a.getZ(i), yl = (R.y(Math.max(0, c.s + c.dir * f)) - y - f * sn) / cs + .07; a.setY(i, yl); a.setY(i + 1, yl); } a.needsUpdate = true; } // the light pool follows the road's rise and fall
  }
  /* returns a vehicle that hit the player, if any */
  update(dt, P, density) {
    let hit = null; this.timer -= dt; this.ps = P.s; this.settings(); const L = this.list, R = this.w.road;
    if (this.mode !== 'off' && this.timer <= 0 && L.length < 9) {
      this.timer = (2.4 + Math.random() * 4.2) / density; const on = this.mode === 'two' && Math.random() < .62, s = P.s + (on ? 330 + Math.random() * 60 : 170 + Math.random() * 130), dir = on ? -1 : 1;
      if ((on || P.v > 5) && !L.some(c => c.dir === dir && Math.abs(c.s - s) < 32 + c.len / 2)) this.spawn(s, dir);
    }
    for (const c of L.slice()) {
      const kk = Math.max(Math.abs(R.k(c.s)), Math.abs(R.k(c.s + c.dir * 18))), free = Math.max(.01, c.v0 * (1 - Math.min(.45, kk * 28))); // slow for bends
      let a = Math.max(-2.2, 1.5 * (1 - Math.pow(c.v / free, 4)));
      /* intelligent-driver spacing: brakes gently and early behind anything in the lane */
      const follow = (gap, v, hold) => { const want = 2.6 + Math.max(0, c.v * 1.15 + c.v * (c.v - v) / 4.2); a = Math.min(a, 1.5 * (1 - Math.pow(want / Math.max(.3, gap), 2))); if (gap < 1.4 && !hold) c.v = Math.min(c.v, Math.max(0, v)); };
      for (const o of L) if (o !== c && o.dir === c.dir) { const gap = (o.s - c.s) * c.dir, cl = gap - (o.len + c.len) / 2; if (gap > 0 && cl < 80) follow(cl, o.v); }
      const gp = (P.s - c.s) * c.dir - c.len / 2 - 1, over = Math.abs(P.u - c.u) - c.wid / 2 - .38, ahead = gp > 0 && gp < 60; let side = 0;
      if (ahead && over < .25 && (!P.crash || c.v0)) { follow(gp, P.crash ? 0 : P.v * Math.cos(P.phi) * c.dir, P.v > 3); if (c.dir < 0 && P.v > 3) a = Math.max(a, -4.5); /* no vehicle can stop dead in front of a moving rider */ if (c.dir < 0 && gp < 45 && c.honk <= 0) { c.honk = 4; if (this.onHonk) this.onHonk(gp, c.kind); } }
      if (ahead && c.dir < 0 && over < .9) side = Math.max(0, Math.min(.4, 1.6 - c.wid / 2)); // give an oncoming rider some room
      c.side = damp(c.side, side, 1.6, dt); c.u = this.lane(c); if (c.v0 === 0) a = c.soft ? -1.6 : -7;
      c.honk -= dt; a = clamp(a, -7.5, 1.5); c.a = damp(c.a, a, a < -4 ? 20 : 7, dt); c.v = Math.max(0, c.v + c.a * dt); if (c.v < .05 && a < .1) c.v = c.a = 0;
      const T = c.g.userData.tail; T.emissiveIntensity = damp(T.emissiveIntensity, a < -.8 || c.v < .3 ? 3.4 : this.lamp ? 1.4 : .35, 18, dt); c.s += c.v * c.dir * dt; this.put(c, dt);
      const ds = Math.abs(P.s - c.s) - c.len / 2 - .95, dw = Math.abs(P.u - c.u) - c.wid / 2 - .34; c.gap = Math.max(ds, dw);
      if (ds < 0 && dw < 0) hit = c;
      const rel = c.s - P.s; if (!c.passed && rel < 0 && P.v > 8) { c.passed = true; if (dw < .75 && dw > 0) { this.nearMiss++; if (this.onNear) this.onNear(c); } }
      if (rel < -75 || rel > 480 || c.s < 5) this.remove(c);
    }
    return hit;
  }
}
