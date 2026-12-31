/* Roadside buildings and villages for the four routes.
   How it works: every house, stall or shed is a prefab, one geometry built once per route and reused by all villages.
   All of them share ONE material: the 16 surface textures live in a texture array and each vertex says which layer it uses,
   so a whole house is one draw call. Lamp light for the night sky is baked per vertex when a prefab is built.
   Prefab space: metres, x along the road, y up, +z towards the road, origin at the middle of the front on the ground. */
'use strict';
window.Buildings = (() => {
  /* ---------- surface layers (assets/buildings_c*.jpg colour, buildings_n*.jpg normal: Poly Haven, CC0) ---------- */
  const WHITE = 0, MUD = 1, RUBBLE = 2, TIMBER = 3, PLANK = 4, BARK = 5, RUST = 6, TILES = 7, THATCH = 8, SAND = 9, LATER = 10, PAINT = 11, DIRT = 12, PWOOD = 13, CLOTH = 14, SMOOTH = 15, SIGN = 16;
  const TILE_M = [2.6, 2, 2.2, 1, 1.5, .7, 1.7, 2.7, 1.5, 2, 2.1, 2.3, 2.5, 1.3, .5, 1, 1]; // metres covered by one texture repeat
  const FLAGS = [0x2f5fb4, 0xe9e6dc, 0xb92f2c, 0x2f8048, 0xe2ae2f], CUT = 0xb98d5c, DARKWOOD = 0x3a281c, BLACK = 0x1a1715;
  const roots = new Map(), rootCol = hex => { // colours are stored as square roots of linear light: enough precision in 8 bits
    let c = roots.get(hex); if (!c) { const k = new THREE.Color(hex); roots.set(hex, c = [Math.sqrt(k.r), Math.sqrt(k.g), Math.sqrt(k.b)]); } return c;
  };
  const uni = { bC: { value: null }, bN: { value: null }, bS: { value: null }, bNight: { value: 0 }, bSnow: { value: 0 } };
  let material = null;

  /* ---------- geometry builder ---------- */
  class Geo {
    constructor(seed) { this.P = []; this.N = []; this.U = []; this.C = []; this.B = []; this.I = []; this.n = 0; this.m = new THREE.Matrix4(); this.stack = []; this.bulbs = []; this.seed = seed || 1; this.k = 0; }
    rnd() { return hash(this.seed * 7919 + this.k++, 4021); }
    r(a, b) { return a + (b - a) * this.rnd(); }
    pick(a) { return a[Math.floor(this.rnd() * a.length) % a.length]; }
    at(x, y, z, fn, ry, rx, rz) { // run fn with a moved and turned frame
      this.stack.push(this.m.clone());
      this.m.multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0, 'YXZ')).setPosition(x, y, z));
      fn(this); this.m = this.stack.pop();
    }
    vert(x, y, z, nx, ny, nz, u, v, o, shade) {
      const e = this.m.elements, c = o.rc, s = (shade === undefined ? 1 : shade) * o.jv;
      this.P.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      const a = e[0] * nx + e[4] * ny + e[8] * nz, b = e[1] * nx + e[5] * ny + e[9] * nz, d = e[2] * nx + e[6] * ny + e[10] * nz, l = Math.hypot(a, b, d) || 1;
      this.N.push(a / l, b / l, d / l); this.U.push(u, v);
      const q = Math.sqrt(Math.max(0, s)); this.C.push(Math.min(255, c[0] * q * 255), Math.min(255, c[1] * q * 255), Math.min(255, c[2] * q * 255), o.in ? 0 : 255);
      this.B.push(o.l === undefined ? SMOOTH : o.l, (o.e || 0) * 255, 0, (o.r === undefined ? .92 : o.r) * 255); return this.n++;
    }
    /* o: l layer, c colour, r roughness, e lit at night, in sheltered (no snow), v random brightness, bv bevel */
    style(o) { o.rc = rootCol(o.c === undefined ? 0xffffff : o.c); o.jv = 1 + (this.rnd() - .5) * 2 * (o.v === undefined ? .06 : o.v); return o; }
    /* patch from f(i,j) => [x,y,z,u,v,shade]; the outside is where di x dj points. mask(i,j) drops cells, two adds the back */
    grid(nu, nv, f, o) {
      this.style(o); const Q = [], w = nu + 1, A = V3(), D = V3(), C = V3();
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) Q.push(f(i, j));
      const N = Q.map(() => V3()), cells = [], hit = (a, b, c) => { A.set(Q[b][0] - Q[a][0], Q[b][1] - Q[a][1], Q[b][2] - Q[a][2]); D.set(Q[c][0] - Q[a][0], Q[c][1] - Q[a][1], Q[c][2] - Q[a][2]); C.crossVectors(A, D); N[a].add(C); N[b].add(C); N[c].add(C); };
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { if (o.mask && o.mask(i, j)) continue; const a = j * w + i; cells.push(a); hit(a, a + 1, a + w); hit(a + 1, a + w + 1, a + w); }
      if (o.ring) for (let j = 0; j <= nv; j++) { const a = j * w, b = a + nu; N[a].add(N[b]); N[b].copy(N[a]); } // closed around
      for (let s = 0; s < (o.two ? 2 : 1); s++) {
        const id = new Int32Array(Q.length).fill(-1), g = s ? -1 : 1, use = k => { if (id[k] < 0) { const q = Q[k], n = N[k].normalize(); id[k] = this.vert(q[0], q[1], q[2], n.x * g, n.y * g, n.z * g, q[3], q[4], o, (q[5] === undefined ? 1 : q[5]) * (s ? .8 : 1)); } return id[k]; };
        for (const a of cells) { const p = use(a), q = use(a + 1), r = use(a + w), t = use(a + w + 1); if (s) this.I.push(p, r, q, q, r, t); else this.I.push(p, q, r, q, t, r); }
      }
    }
    /* box with softened edges: 24 corners joined by bevel strips that share the face normals */
    box(x, y, z, w, h, d, o, ry, rx, rz) {
      this.at(x, y, z, () => {
        this.style(o); const H = [w / 2, h / 2, d / 2], thin = Math.min(w, h, d) < .075 && !(o.bv > .013), b = thin ? 0 : Math.min(o.bv === undefined ? .012 : o.bv, H[0] * .45, H[1] * .45, H[2] * .45), T = TILE_M[o.l === undefined ? SMOOTH : o.l], ou = this.rnd() * 5, ov = this.rnd() * 5;
        const long = o.grain === undefined ? (h >= w && h >= d ? 1 : w >= d ? 0 : 2) : o.grain, wood = o.l === TIMBER || o.l === PLANK || o.l === BARK || o.l === PWOOD || o.l === THATCH;
        const id = {}, key = (a, S) => a + '' + S;
        for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
          const u = (a + 1) % 3, v = (a + 2) % 3, q = [];
          for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            const p = [0, 0, 0], S = [0, 0, 0], n = [0, 0, 0]; S[a] = s; S[u] = su; S[v] = sv; n[a] = s; p[a] = s * H[a]; p[u] = su * (H[u] - b); p[v] = sv * (H[v] - b);
            let uu = a === 0 ? p[2] : p[0], vv = a === 1 ? p[2] : p[1]; if (wood && a !== long) { uu = p[3 - a - long]; vv = p[long]; } // grain follows the long side
            const i = this.vert(p[0], p[1], p[2], n[0], n[1], n[2], uu / T + ou, vv / T + ov, o); id[key(a, S)] = i; q.push(i);
          }
          if (s > 0) this.I.push(q[0], q[1], q[2], q[0], q[2], q[3]); else this.I.push(q[0], q[2], q[1], q[0], q[3], q[2]);
        }
        if (thin) return; // slim sticks and boards: the bevel would not be seen
        for (let a = 0; a < 3; a++) { // 12 edges, along axis a between faces u and v
          const u = (a + 1) % 3, v = (a + 2) % 3;
          for (const su of [-1, 1]) for (const sv of [-1, 1]) {
            const S0 = [0, 0, 0], S1 = [0, 0, 0]; S0[a] = -1; S1[a] = 1; S0[u] = S1[u] = su; S0[v] = S1[v] = sv;
            const p = id[key(u, S0)], q = id[key(u, S1)], r = id[key(v, S0)], t = id[key(v, S1)];
            if (su * sv > 0) this.I.push(p, r, q, q, r, t); else this.I.push(p, q, r, q, t, r);
          }
        }
        for (const x1 of [-1, 1]) for (const y1 of [-1, 1]) for (const z1 of [-1, 1]) { const S = [x1, y1, z1], p = id[key(0, S)], q = id[key(1, S)], r = id[key(2, S)]; if (x1 * y1 * z1 > 0) this.I.push(p, q, r); else this.I.push(p, r, q); }
      }, ry, rx, rz);
    }
    /* round bar between two points; cap = colour of the ends */
    bar(a, b, r0, r1, seg, o, cap) {
      const A = V3(...a), d = V3(...b).sub(A), len = d.length(); d.normalize(); const steep = Math.abs(d.y) > .9, X = V3(steep ? 1 : 0, steep ? 0 : 1, 0).cross(d).normalize(), Y = V3().crossVectors(d, X), T = TILE_M[o.l === undefined ? SMOOTH : o.l], ou = this.rnd() * 4, rep = Math.max(1, Math.round(TAU * r0 / T * 2)) * .5;
      const ringAt = (k, grow, fn) => { for (let i = 0; i <= seg; i++) { const t = i / seg * TAU, c = Math.cos(t), s = Math.sin(t), r = (k ? r1 : r0) * grow, nx = X.x * c + Y.x * s, ny = X.y * c + Y.y * s, nz = X.z * c + Y.z * s; fn(A.x + d.x * len * k + nx * r, A.y + d.y * len * k + ny * r, A.z + d.z * len * k + nz * r, nx, ny, nz, i, c * r, s * r); } };
      this.style(o); const n0 = this.n; for (let k = 0; k < 2; k++) ringAt(k, 1, (x, y, z, nx, ny, nz, i) => this.vert(x, y, z, nx, ny, nz, i / seg * rep + ou, len * k / T + ou, o));
      for (let i = 0; i < seg; i++) { const p = n0 + i, q = p + seg + 1; this.I.push(p, p + 1, q, p + 1, q + 1, q); }
      if (cap !== undefined) { const oc = this.style({ l: TIMBER, c: cap, in: o.in, v: .22, r: o.r }); for (const k of o.oneEnd ? [1] : [0, 1]) { const g = k ? 1 : -1, n1 = this.n; ringAt(k, 1, (x, y, z, nx, ny, nz, i, c, s) => this.vert(x, y, z, d.x * g, d.y * g, d.z * g, c + ou, s + ou, oc)); for (let i = 1; i < seg - 1; i++) if (k) this.I.push(n1, n1 + i, n1 + i + 1); else this.I.push(n1, n1 + i + 1, n1 + i); } }
    }
    /* turned shape: profile [[radius, y], ...] from the bottom up, around y */
    lathe(x, y, z, prof, seg, o, sx, sz) {
      const T = TILE_M[o.l === undefined ? SMOOTH : o.l], rep = Math.max(1, Math.round(TAU * Math.max(...prof.map(p => p[0])) / T));
      let run = 0; const V = prof.map((p, i) => { if (i) run += Math.hypot(p[0] - prof[i - 1][0], p[1] - prof[i - 1][1]); return run / T; });
      this.grid(seg, prof.length - 1, (i, j) => { const t = -i / seg * TAU, r = prof[j][0]; return [x + Math.cos(t) * r * (sx || 1), y + prof[j][1], z + Math.sin(t) * r * (sz || 1), i / seg * rep, V[j]]; }, Object.assign({}, o, { ring: true }));
    }
    torus(x, y, z, R, r, seg, ring, o, ry, rx) { this.at(x, y, z, () => this.grid(seg, ring, (i, j) => { const t = i / seg * TAU, q = j / ring * TAU, c = Math.cos(q), s = Math.sin(q), k = R + r * Math.sign(c) * Math.pow(Math.abs(c), .6); return [Math.cos(t) * k, Math.sin(t) * k, r * 1.15 * Math.sign(s) * Math.pow(Math.abs(s), .7), i / seg * 6, j / ring]; }, o), ry, rx); }
    sign(x, y, z, w, h, cell, e) { // flat face with a cell of the sign sheet, facing +z
      const u0 = (cell % 2) * .5, v0 = 1 - (Math.floor(cell / 2) + 1) / 8; this.grid(1, 1, (i, j) => [x + (i - .5) * w, y + (j - .5) * h, z, u0 + .004 + i * .492, v0 + .004 + j * .117], { l: SIGN, v: 0, r: .75, e: e || 0, in: 1 });
    }
    bulb(x, y, z, power) { // lamp: bakes light around it and draws a small glowing globe on a flex
      const p = V3(x, y, z).applyMatrix4(this.m); this.bulbs.push([p.x, p.y, p.z, power]);
      this.lathe(x, y - .05, z, [[.004, 0], [.03, .015], [.036, .04], [.02, .075], [.004, .08]], 8, { c: 0xfff3d8, e: 1, r: .3, in: 1 }); this.bar([x, y + .03, z], [x, y + .3, z], .006, .006, 4, { c: BLACK, in: 1 });
    }
    bake(extra) { // light every vertex from the lamps (extra: lamps of the neighbours, same space)
      const L = extra ? this.bulbs.concat(extra) : this.bulbs; if (!L.length) return;
      for (let i = 0; i < this.n; i++) { const x = this.P[i * 3], y = this.P[i * 3 + 1], z = this.P[i * 3 + 2]; let s = 0; for (const b of L) { const dx = b[0] - x, dy = b[1] - y, dz = b[2] - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > 60) continue; const nl = (this.N[i * 3] * dx + this.N[i * 3 + 1] * dy + this.N[i * 3 + 2] * dz) / (Math.sqrt(d2) || .01); s += b[3] * Math.max(0, nl * .85 + .15) / (d2 + .5) * (1 - d2 / 60); } this.B[i * 4 + 2] = Math.min(255, Math.sqrt(s * .5) * 255); }
    }
    build() {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
      g.setAttribute('aC', new THREE.BufferAttribute(new Uint8Array(this.C), 4, true)); g.setAttribute('aB', new THREE.BufferAttribute(new Uint8Array(this.B), 4, false)); g.setIndex(this.I); g.computeBoundingSphere(); return g;
    }

    /* ---------- walls ---------- */
    /* wall surface with openings [x middle, y bottom, w, h]. pos(x,y,depth) => [x,y,z]. Adds the reveals of each opening */
    panel(x0, x1, y0, y1, ops, pos, o, D, step) {
      const cut = (a, b, list) => { const q = [...new Set([a, b, ...list.filter(v => v > a + .01 && v < b - .01)])].sort((p, r) => p - r), out = []; for (let i = 0; i < q.length - 1; i++) { const n = Math.max(1, Math.round((q[i + 1] - q[i]) / (step || .7))); for (let k = 0; k < n; k++) out.push(lerp(q[i], q[i + 1], k / n)); } out.push(b); return out; };
      const X = cut(x0, x1, ops.flatMap(p => [p[0] - p[2] / 2, p[0] + p[2] / 2])), Y = cut(y0, y1, ops.flatMap(p => [p[1], p[1] + p[3]])), T = TILE_M[o.l], ou = this.rnd() * 3, sh = o.shade || (() => 1);
      const holed = (x, y) => ops.some(p => Math.abs(x - p[0]) < p[2] / 2 && y > p[1] && y < p[1] + p[3]);
      this.grid(X.length - 1, Y.length - 1, (i, j) => [...pos(X[i], Y[j], 0), X[i] / T + ou, Y[j] / T, sh(X[i], Y[j])], Object.assign({}, o, { mask: (i, j) => holed((X[i] + X[i + 1]) / 2, (Y[j] + Y[j + 1]) / 2) }));
      const r = () => Object.assign({}, o, { in: 1, mask: null });
      for (const p of ops) {
        const a = p[0] - p[2] / 2, b = p[0] + p[2] / 2, c = Math.max(y0, p[1]), d = Math.min(y1, p[1] + p[3]), xs = X.filter(v => v > a - .001 && v < b + .001), ys = Y.filter(v => v > c - .001 && v < d + .001);
        this.grid(1, ys.length - 1, (i, j) => [...pos(a, ys[j], i ? D : 0), i * D / T, ys[j] / T, i ? .5 : .85], r()); this.grid(1, ys.length - 1, (i, j) => [...pos(b, ys[j], i ? 0 : D), i * D / T, ys[j] / T, i ? .85 : .5], r());
        this.grid(xs.length - 1, 1, (i, j) => [...pos(xs[i], c, j ? D : 0), xs[i] / T, j * D / T, j ? .55 : .95], r()); this.grid(xs.length - 1, 1, (i, j) => [...pos(xs[i], d, j ? 0 : D), xs[i] / T, j * D / T, j ? .6 : .35], r());
      }
    }
    /* four walls with rounded corners, leaning inwards and slightly wavy. Openings per wall; origin: middle of the front */
    shell(L, D, y0, y1, o, front, left, right) {
      const r = o.corner === undefined ? .09 : o.corner, bt = o.batter === undefined ? .02 : o.batter, am = o.wavy === undefined ? .05 : o.wavy, sd = this.rnd() * 50;
      const shade = o.shade || ((x, y) => (.66 + .34 * clamp((y - y0) / .7, 0, 1)) * (.82 + .18 * clamp((y1 - y) / .5, 0, 1)) * (.93 + .14 * noise(x * .9 + sd, y * .8 + 3))), st = Object.assign({}, o, { shade });
      const face = (len, off, ops) => { const h = len / 2 - r; this.panel(-h, h, y0, y1, ops || [], (x, y, d) => [x * (1 - bt * (y - y0) / h), y, off - bt * (y - y0) - d + (noise(x * .8 + sd + off * 9, y * .9 + sd) - .5) * am * sstep(0, .5, h - Math.abs(x))], st, o.deep || .2); };
      this.at(0, 0, -D / 2, () => {
        face(L, D / 2, front); this.at(0, 0, 0, () => face(D, L / 2, right), Math.PI / 2); this.at(0, 0, 0, () => face(D, L / 2, left), -Math.PI / 2); this.at(0, 0, 0, () => face(L, D / 2), Math.PI);
        [[1, 1, 0], [1, -1, -Math.PI / 2], [-1, -1, Math.PI], [-1, 1, Math.PI / 2]].forEach(([sx, sz, a0], q) => { const ny = Math.max(2, Math.round((y1 - y0) / .8)); this.grid(3, ny, (i, j) => { const y = lerp(y0, y1, j / ny), a = a0 + Math.PI / 2 * (1 - i / 3); return [sx * (L / 2 - r - bt * (y - y0)) + Math.cos(a) * r, y, sz * (D / 2 - r - bt * (y - y0)) + Math.sin(a) * r, i * r * .5 / TILE_M[o.l], y / TILE_M[o.l], shade(q * 3, y)]; }, Object.assign({}, st)); });
      });
    }
    end(L, D, side, fn) { this.at(side * L / 2, 0, -D / 2, fn, side * Math.PI / 2); } // frame on an end wall: +z out of it
    ends(L, D, fn) { this.end(L, D, -1, fn); this.end(L, D, 1, fn); }

    /* ---------- openings ---------- */
    /* Himalayan window: black surround wider at the foot, deep timber frame, panes, half curtain, stepped lintel with joist ends */
    winH(x, y, w, h, z, o) {
      const f = { l: TIMBER, c: o.wood || DARKWOOD, in: 1, r: .8 }, W = w / 2, col = 2 + (w > 1.1 ? 1 : 0) + (w > 1.9 ? 2 : 0), a = W + .2, b = W + .13, y0 = y - .13, y1 = y + h + .03;
      const ring = (...k) => this.grid(1, 1, (i, j) => { const q = k[j ? 3 - i : i]; return [q[0] + x, q[1], z + .03, q[0], q[1]]; }, { l: WHITE, c: BLACK, r: .85, in: 1 });
      ring([-a, y0], [a, y0], [W, y], [-W, y]); ring([a, y0], [b, y1], [W, y + h], [W, y]); ring([-b, y1], [-a, y0], [-W, y], [-W, y + h]); ring([b, y1], [-b, y1], [-W, y + h], [W, y + h]);
      this.box(x, y + .035, z - .02, w + .12, .07, .2, f); this.box(x, y + h - .035, z - .07, w, .07, .12, f);
      for (let i = 0; i <= col; i++) this.box(x - W + .035 + (w - .07) * i / col, y + h / 2, z - .08, i % col ? .045 : .07, h - .14, .1, f);
      this.box(x, y + h * .66, z - .08, w - .1, .045, .08, f); this.pane(x, y + h / 2, z - .13, w - .06, h - .06, o.lit); this.cloth(x, y + h - .07, z - .112, w - .12, h * .36, o.curtain || 0xe8e2d4, o.lit ? .35 : 0);
      const yl = y + h + .05; this.box(x, yl + .035, z + .05, w + .34, .07, .22, f);
      for (let i = 0, n = Math.round((w + .4) / .15); i <= n; i++) this.box(x - W - .2 + (w + .4) * i / n, yl + .1, z + .08, .06, .06, .26, { l: TIMBER, c: i % 2 ? 0x7a4a2c : 0x5a3a26, in: 1, bv: .006 });
      this.box(x, yl + .155, z + .1, w + .5, .05, .34, { l: TIMBER, c: 0x4a3426 }); this.box(x, yl + .21, z + .1, w + .58, .06, .4, { l: MUD, c: o.cap || 0x9a8468, bv: .02 });
    }
    pane(x, y, z, w, h, lit) { this.grid(1, 1, (i, j) => [x + (i - .5) * w, y + (j - .5) * h, z, i * w, j * h], { c: 0x141b20, r: .12, e: lit || 0, in: 1, v: .2 }); if (lit) { const p = V3(x, y, z + .7).applyMatrix4(this.m); this.bulbs.push([p.x, p.y, p.z, .28]); } }
    cloth(x, y, z, w, h, c, e) { const n = Math.max(6, Math.round(w / .07)); this.grid(n, 1, (i, j) => [x + (i / n - .5) * w, y - h * (1 - j) - (j ? 0 : (i % 2) * .012), z + Math.sin(i * 1.9) * .013, i / n * w * 2, j * h * 2, .8 + .25 * (i % 2)], { l: CLOTH, c, e: e || 0, in: 1 }); }
    door(x, y, w, h, z, o) { // plank door in a timber frame
      const f = { l: TIMBER, c: o.wood || DARKWOOD, in: 1 }, W = w / 2, L = o.paint ? PWOOD : PLANK;
      for (const s of [-1, 1]) this.box(x + s * (W - .045), y + h / 2, z - .05, .09, h, .14, f); this.box(x, y + h - .05, z - .05, w, .1, .16, f); this.box(x, y + .03, z - .04, w, .06, .22, f);
      if (o.black) for (const s of [-1, 1]) this.box(x + s * (W + .08), y + h / 2, z + .012, .16, h, .05, { l: WHITE, c: BLACK, in: 1, bv: .01 });
      const leaf = (cx, lw) => { this.box(cx, y + h / 2 - .01, z - .13, lw, h - .16, .05, { l: L, c: o.paint || 0x5a4230, in: 1, grain: 1 }); for (const q of [.2, .5, .8]) this.box(cx, y + h * q, z - .1, lw - .04, .1, .03, { l: L, c: o.paint || 0x4a3626, in: 1, grain: 0 }); };
      if (w > 1) for (const s of [-1, 1]) leaf(x + s * ((w - .18) / 4 + .003), (w - .19) / 2); else leaf(x, w - .18);
      this.torus(x + .07, y + h * .47, z - .075, .035, .007, 8, 4, { c: 0x2a2826, r: .5, in: 1 });
      if (o.lintel !== 0) { this.box(x, y + h + .05, z + .05, w + .4, .1, .24, { l: TIMBER, c: 0x4a3426 }); for (let i = 0; i < 7; i++) this.box(x - W - .12 + (w + .24) * i / 6, y + h + .13, z + .07, .07, .06, .26, { l: TIMBER, c: 0x6a4630, in: 1 }); this.box(x, y + h + .19, z + .08, w + .56, .06, .36, { l: TIMBER, c: 0x3f2d20 }); }
    }
    winS(x, y, w, h, z, o) { // window of the plains and the Ghats: bars and plank shutters
      const wood = o.paint || 0x5b422e, f = { l: o.paint ? PWOOD : TIMBER, c: wood, in: 1 };
      for (const s of [-1, 1]) this.box(x + s * (w / 2 - .035), y + h / 2, z - .08, .07, h, .1, f); this.box(x, y + h - .035, z - .08, w - .14, .07, .1, f); this.box(x, y + .035, z - .05, w - .1, .07, .18, f);
      for (let i = 1; i < Math.round(w / .13); i++) this.bar([x - w / 2 + i * .13, y + .05, z - .07], [x - w / 2 + i * .13, y + h - .05, z - .07], .008, .008, 5, { c: 0x2b2a2a, r: .6, in: 1 });
      this.pane(x, y + h / 2, z - .16, w - .1, h - .1, o.lit); if (o.curtain) this.cloth(x, y + h * .62, z - .14, w - .14, h * .55, o.curtain, o.lit ? .3 : 0);
      if (o.shut !== 0) for (const s of [-1, 1]) this.at(x + s * w / 2, y + h / 2, z + .02, () => { this.box(s * w / 4, 0, 0, w / 2 - .02, h - .04, .035, { l: PWOOD, c: wood, grain: 1 }); for (const q of [-.32, .32]) this.box(s * w / 4, q * h, .024, w / 2 - .06, .08, .02, { l: PWOOD, c: wood, grain: 0 }); }, -s * this.r(.2, .7));
      if (o.lintel !== 0) this.box(x, y + h + .07, z + .02, w + .4, .13, .16, { l: TIMBER, c: 0x5b422e });
    }

    /* ---------- loose things ---------- */
    logs(x0, x1, y, z, rows, len) { // firewood stacked with the cut ends towards +z
      const d = .13; for (let r = 0; r < rows; r++) for (let x = x0 + (r % 2) * d / 2; x < x1 - (r % 2) * d / 2; x += d * .98) { if (r === rows - 1 && this.rnd() < .3) continue; const q = d * this.r(.36, .52), tx = this.r(-.05, .05), yy = y + d * (.5 + r * .86); this.bar([x + tx, yy, z - len * this.r(.85, 1.08)], [x - tx, yy + this.r(-.02, .02), z + this.r(-.05, .07)], q, q * .92, 6, { l: BARK, c: this.pick([0x6b5a48, 0x7b6853, 0x584839]), oneEnd: 1, v: .2 }, this.pick([CUT, 0xa97f52, 0xc49e6c, 0x8f7350])); }
    }
    twigs(x0, x1, y, z, h, depth, c) { // dark brushwood layer along a roof edge
      const n = Math.round((x1 - x0) / .16); this.box((x0 + x1) / 2, y + h / 2, z - depth / 2 - .04, x1 - x0, h, depth, { l: THATCH, c: c || 0x4d3325, bv: .03, grain: 2 });
      for (let i = 0; i < n; i++) { const x = lerp(x0, x1, (i + this.rnd()) / n), yy = y + this.r(.03, h); this.bar([x, yy, z - .2], [x + this.r(-.05, .05), yy + this.r(-.03, .04), z + this.r(-.02, .07)], .012, .008, 4, { l: BARK, c: 0x5b3c2a, v: .3 }); }
    }
    cakes(x0, x1, y, z, rows) { // stacked dung cakes
      for (let r = 0; r < rows; r++) for (let x = x0 + .12 + (r % 2) * .1; x < x1 - .1; x += .23) { if (this.rnd() < .12) continue; const q = this.r(.1, .13); this.at(x + this.r(-.02, .02), y + .035 + r * .07, z + this.r(-.03, .03), () => this.lathe(0, 0, 0, [[q, -.03], [q * 1.05, .005], [q * .7, .035], [.005, .04]], 8, { l: DIRT, c: this.pick([0x5c4630, 0x6b5238, 0x4d3b29]), v: .15 }), this.rnd() * 6, this.r(-.08, .08)); }
    }
    turned(x, y, z, s, seg, prof, o, sx, sz) { this.lathe(x, y, z, prof.map(p => [p[0] * s, p[1] * s]), seg, o, sx, sz); }
    pot(x, y, z, s, c) { this.turned(x, y, z, s, 14, [[.08, 0], [.17, .05], [.22, .15], [.19, .26], [.1, .32], [.09, .35], [.125, .385], [.1, .38], [.07, .33]], { l: MUD, c: c || 0x9a5434, r: .8, in: 1 }); }
    drum(x, y, z, c) { this.lathe(x, y, z, [[.28, 0], [.29, .02], [.28, .04], [.28, .28], [.295, .3], [.28, .32], [.28, .56], [.295, .58], [.28, .6], [.28, .84], [.29, .87], [.27, .87], [.26, .85], [.01, .85]], 18, { l: RUST, c, r: .6 }); }
    tyre(x, y, z, R, ry, rx) { this.torus(x, y, z, R * .8, R * .2, 22, 8, { c: 0x1d1c1c, r: .88, v: .25 }, ry, rx); }
    bench(x, y, z, w, ry, c) { this.at(x, y, z, () => { const o = { l: TIMBER, c: c || 0x7a5c40 }; for (const q of [-.09, .09]) this.box(0, .43, q, w, .045, .16, o); for (const s of [-1, 1]) { for (const q of [-1, 1]) this.box(s * (w / 2 - .15), .2, q * .12, .06, .42, .05, o, 0, q * .08); this.box(s * (w / 2 - .15), .14, 0, .04, .04, .24, o); } }, ry); }
    table(x, y, z, w, d) { this.at(x, y, z, () => { const o = { l: TIMBER, c: 0x6e523a }; for (let i = 0; i < 4; i++) this.box(0, .74, (i - 1.5) * d / 4, w, .035, d / 4 - .008, o); for (const s of [-1, 1]) for (const q of [-1, 1]) this.box(s * (w / 2 - .06), .36, q * (d / 2 - .06), .05, .72, .05, o); this.box(0, .66, d / 2 - .05, w - .1, .09, .025, o); }); }
    charpai(x, y, z, ry) { // string cot
      this.at(x, y, z, () => { const o = { l: TIMBER, c: 0x6d4a30 }; for (const s of [-1, 1]) { for (const q of [-1, 1]) this.lathe(s * .9, 0, q * .42, [[.025, 0], [.035, .12], [.028, .2], [.042, .34], [.038, .5], [.02, .52]], 8, o); this.bar([-.9, .4, s * .42], [.9, .4, s * .42], .026, .026, 6, o); this.bar([s * .9, .4, -.42], [s * .9, .4, .42], .026, .026, 6, o); }
        this.grid(8, 4, (i, j) => [(i / 8 - .5) * 1.78, .4 - .07 * Math.sin(i / 8 * Math.PI) * Math.sin(j / 4 * Math.PI), (.5 - j / 4) * .84, i * .35, j * .3], { l: CLOTH, c: 0xc9b48c, two: 1 }); }, ry); }
    chair(x, y, z, ry, c) { this.at(x, y, z, () => { const o = { c, r: .5 }; this.box(0, .42, 0, .42, .03, .42, o); for (const s of [-1, 1]) { this.box(s * .2, .2, .18, .035, .42, .035, o, 0, -.06); this.box(s * .2, .2, -.18, .035, .42, .035, o, 0, .06); this.box(s * .21, .62, 0, .045, .025, .4, o); this.box(s * .21, .52, .17, .03, .2, .03, o); } for (let i = -2; i < 3; i++) this.box(i * .085, .66, -.22, .05, .44, .02, o, 0, -.14); this.box(0, .87, -.25, .44, .05, .025, o, 0, -.14); }, ry); }
    sack(x, y, z, s, c) { this.turned(x, y, z, s, 12, [[.16, 0], [.24, .05], [.27, .22], [.24, .42], [.13, .52], [.06, .55], [.1, .62], [.02, .6]], { l: CLOTH, c }, 1, .75); }
    crate(x, y, z, w, h, d, c) { const o = { l: TIMBER, c: c || 0x9a7a52, in: 1 }; for (let i = 0; i < 3; i++) for (const s of [-1, 1]) { this.box(x, y + h * (i + .5) / 3, z + s * d / 2, w, h / 3 - .02, .016, o); this.box(x + s * w / 2, y + h * (i + .5) / 3, z, .016, h / 3 - .02, d, o); } this.box(x, y + .02, z, w, .02, d, o); }
    gas(x, y, z) { this.lathe(x, y, z, [[.13, 0], [.14, .03], [.15, .06], [.155, .1], [.155, .42], [.12, .5], [.05, .53], [.04, .56], [.09, .57], [.1, .64], [.085, .64], [.03, .6]], 14, { l: RUST, c: 0x9c2f28, r: .6, in: 1 }); }
    kettle(x, y, z) { const o = { c: 0xa8a49c, r: .32, in: 1 }; this.lathe(x, y, z, [[.09, 0], [.12, .03], [.115, .1], [.07, .16], [.03, .175], [.012, .2], [.02, .215], [.004, .225]], 12, o); this.bar([x + .1, y + .07, z], [x + .19, y + .15, z], .02, .01, 6, o); this.torus(x, y + .19, z, .085, .008, 10, 4, { c: 0x2a2624, in: 1 }); }
    jars(x0, x1, y, z, kind) { // goods on a shelf: jars, bottles, boxes
      for (let x = x0; x < x1;) {
        const k = kind === undefined ? this.rnd() : kind; if (this.rnd() < .06) { x += .12; continue; }
        if (k < .3) { const r = this.r(.045, .065); this.lathe(x + r, y, z, [[r, 0], [r, .13], [r * .85, .15], [r * .85, .18], [.004, .18]], 7, { c: this.pick([0xd8b45c, 0xa9552c, 0xe3d6b8, 0x6d3f24, 0x8a9b46]), r: .3, in: 1 }); x += r * 2 + .02; }
        else if (k < .5) { const r = .033; this.lathe(x + r, y, z, [[r, 0], [r, .15], [r * .35, .21], [r * .38, .25], [.004, .255]], 6, { c: this.pick([0x7c2f12, 0xc9731b, 0x2c5a34, 0xb9c7cc]), r: .2, in: 1 }); x += r * 2 + .015; }
        else { const h = this.r(.09, .22), w = this.r(.09, .2); this.box(x + w / 2, y + h / 2, z, w, h, .12, { c: this.pick([0x8f3a2e, 0xb8944a, 0x3f5f82, 0xc9c2b0, 0x54775a, 0x74506a, 0xa5683c, 0xb9a98a]), r: .55, in: 1, bv: .006 }, this.r(-.1, .1)); x += w + .015; }
      }
    }
    packets(x0, x1, y, z) { for (let x = x0; x < x1; x += .16) { const c = this.pick([0x9c3a30, 0xc29c40, 0x3f6690, 0x4f7c55, 0xb56a38, 0x6d4a72, 0xbdb6a4]); for (let k = 0; k < 3; k++) this.box(x, y - .1 - k * .15, z + (k % 2) * .012, .12, .14, .025, { c, r: .35, in: 1, bv: .008, v: .15 }, this.r(-.25, .25), this.r(-.1, .1)); } }
    wire(a, b, sag, n, r, c) { let l = a; for (let k = 1; k <= n; k++) { const t = k / n, q = [lerp(a[0], b[0], t), lerp(a[1], b[1], t) - sag * 4 * t * (1 - t), lerp(a[2], b[2], t)]; this.bar(l, q, r, r, 3, { c, v: 0 }); l = q; } }
    flagLine(a, b, sag, n, size) { // prayer flags on a cord
      const c = V3(b[0] - a[0], 0, b[2] - a[2]).normalize(), px = -c.z, pz = c.x, w = .13 * size, h = .32 * size; this.wire(a, b, sag, 10, .008, 0x5c5348);
      for (let i = 0; i < n; i++) { const t = (i + .5) / n, p = [lerp(a[0], b[0], t), lerp(a[1], b[1], t) - sag * 4 * t * (1 - t), lerp(a[2], b[2], t)], sw = this.r(-.12, .16) * size, tw = this.r(-.35, .35); this.grid(2, 2, (u, v) => { const q = (u - 1) * w, d = 1 - v / 2, k = sw * d * d + Math.sin(u * 1.7 + i) * .025 * d + tw * q * d; return [p[0] + c.x * q + px * k, p[1] - h * d, p[2] + c.z * q + pz * k, u * .3, v * .3]; }, { l: CLOTH, c: FLAGS[i % 5], two: 1, v: .14 }); }
    }
    /* corrugated sheet roof, w wide, from the back edge (y1,z1) down to the front edge (y0,z0) */
    tin(x, w, y1, z1, y0, z0, c) {
      const sheets = Math.max(1, Math.round(w / .85)), sw = w / sheets, n = 28, len = Math.hypot(y1 - y0, z1 - z0); for (let s = 0; s < sheets; s++) { const slip = this.r(-.05, .06), tw = this.r(-.015, .015); this.grid(n, 3, (i, j) => { const t = j / 3, X = x - w / 2 + s * sw + i / n * (sw + .05); return [X, lerp(y0, y1, t) + Math.sin(i / n * TAU * 7) * .015 + (s % 2) * .02 + tw * (i / n - .5) * 2 + .03 * noise(X * 2, t * 3 + this.seed), lerp(z0 + slip, z1, t), X / 1.7, t * len / 1.7]; }, { l: RUST, c: s % 3 === 1 ? 0x97633f : c, r: .62, two: 1, v: .14 }); }
    }
    /* clay tile slope with stepped courses; eave at (y0,z0), ridge at (y1,z1) */
    tiled(x0, x1, y0, z0, y1, z1, c) {
      const len = Math.hypot(y1 - y0, z1 - z0), co = Math.max(3, Math.round(len / .3)), nx = Math.max(2, Math.round((x1 - x0) / .7)), front = z0 > z1, ny = Math.abs(z1 - z0) / len, nz = (front ? 1 : -1) * (y1 - y0) / len, sd = this.rnd() * 9;
      const p = (f, k, up) => { const t = k / co, X = lerp(x0, x1, f), w = (noise(X * 1.1 + sd, t * 4) - .5) * .05 - .03 * Math.sin(f * Math.PI) + up; return [X, lerp(y0, y1, t) + ny * w, lerp(z0, z1, t) + nz * w]; }, F = i => (front ? i : nx - i) / nx;
      for (let k = 0; k < co; k++) { this.grid(nx, 1, (i, j) => { const P = p(F(i), j ? k + 1.08 : k, j ? .004 : .036); return [...P, P[0] / 2.7 + sd, (k + j + .03) / 9, j ? 1 : .96]; }, { l: TILES, c, v: .1 }); this.grid(nx, 1, (i, j) => { const P = p(F(i), k, j ? .036 : -.01); return [...P, P[0] / 2.7 + sd, k / 9 + j * .01, .5]; }, { l: TILES, c, v: .05 }); }
      this.grid(nx, 1, (i, j) => { const P = p(1 - F(i), j * co, -.02); return [...P, P[0], j * len]; }, { l: PLANK, c: 0x4a3524, in: 1 }); // underside
      const tw = .19, r = tw * .42, tilt = (front ? 1 : -1) * Math.atan2(y1 - y0, Math.abs(z1 - z0)), q = front ? 1 : -1; for (let X = x0 + tw / 2; X < x1; X += tw) { const P = p((X - x0) / (x1 - x0), 0, .02); this.at(P[0], P[1], P[2], () => this.grid(5, 1, (i, j) => { const t = Math.PI * (1 - i / 5); return [Math.cos(t) * r * q, Math.sin(t) * r * .7 - .01, (j ? -.26 : .05) * q, i * .03, j * .1]; }, { l: MUD, c, v: .16 }), 0, tilt); } // rounded ends of the lowest course
    }
    ridge(x0, x1, y, z, c) { const n = Math.round((x1 - x0) / .36); for (let i = 0; i < n; i++) { const a = lerp(x0, x1, i / n), b = lerp(x0, x1, (i + 1.12) / n); this.grid(1, 6, (j, k) => { const t = Math.PI * (k / 6 * 1.2 - .1), r = .12 + (j ? 0 : .012); return [j ? b : a, y + Math.sin(t) * r, z + Math.cos(t) * r * 1.15, j * .16, k * .06]; }, { l: MUD, c, v: .14 }); } }
    plinth(L, D, h, o) { this.shell(L, D, -1.7, h, Object.assign({ l: RUBBLE, batter: .03, wavy: .06, corner: .06, shade: (x, y) => y < 0 ? .75 : .95 }, o)); this.box(0, h - .01, -D / 2, L - .02, .06, D - .02, { l: o.top === undefined ? DIRT : o.top, c: o.topc, bv: .03 }); }
  }

  /* ---------- Ladakh and Spiti ---------- */
  const HIM = [{ white: 0xe4ddcf, mud: 0x9b8064, stone: 0x9a8266, ground: 0xa58a6a }, { white: 0xdcdad4, mud: 0x8d7d6e, stone: 0x837a70, ground: 0x8f877d }];
  /* flat roof: joist ends, brushwood edge, mud cap, then the winter fuel stacked on top */
  function roofH(g, L, D, y, K) {
    const n = Math.round(L / .42), bt = .022 * y, l = L - bt * 2, d = D - bt * 2, e = .13;
    for (let i = 0; i <= n; i++) { const x = -l / 2 + .15 + (l - .3) * i / n; g.bar([x, y - .09, -bt - .3], [x + g.r(-.03, .03), y - .09, -bt + g.r(.12, .22)], .055, .05, 7, { l: BARK, c: 0x57432f, oneEnd: 1 }, 0x9a7a55); }
    g.box(0, y + .02, -D / 2, l + .22, .07, d + .22, { l: PLANK, c: 0x4a3828, in: 1 });
    g.twigs(-l / 2 - .1, l / 2 + .1, y + .05, -bt + e, .24, .5); g.ends(L, D, () => g.twigs(-d / 2, d / 2, y + .05, -bt + e, .24, .5)); g.at(0, 0, -D, () => g.twigs(-l / 2 - .1, l / 2 + .1, y + .05, -bt + e, .24, .5), Math.PI);
    g.box(0, y + .33, -D / 2, l + .16, .1, d + .16, { l: MUD, c: K.mud, bv: .045 });
    const t = y + .38, z = -bt - .06; let x = -l / 2 + .1;
    while (x < l / 2 - .5) { const w = Math.min(g.r(1.1, 2.4), l / 2 - .1 - x), k = g.rnd(); if (k < .62) g.logs(x + .05, x + w, t, z, 2 + (g.rnd() * 2.6 | 0), .55); else if (k < .86) g.cakes(x, x + w, t, z - .16, 2 + (g.rnd() * 3 | 0)); x += w + .08; }
    g.ends(L, D, () => { if (g.rnd() < .8) g.logs(-d / 2 + .7, d / 2 - g.r(.4, 2), t, z, 2 + (g.rnd() * 1.6 | 0), .5); });
  }
  function mast(g, x, y, z, h) { // roof-corner prayer mast: pole with a tall banner and a brush top
    g.bar([x, y, z], [x + .04, y + h, z], .035, .022, 7, { l: BARK, c: 0x6b5744 }); g.grid(2, 10, (i, j) => { const t = j / 10; return [x + .05 + i * .14 + .03 * Math.sin(t * 8 + i), y + h * (.25 + .7 * t), z + i * .07 * Math.sin(t * 6 + 1), i * .3, t * 4]; }, { l: CLOTH, c: 0xe6e2d8, two: 1 }); g.lathe(x + .04, y + h, z, [[.02, 0], [.09, .06], [.1, .16], [.03, .26], [.004, .36]], 8, { l: THATCH, c: 0x6b2f22 });
  }
  function ladakhHouse(g, K, o) {
    const L = o.L, D = o.D, two = o.floors > 1, H1 = 2.65, H = two ? 5.3 : 2.9, dx = o.door, p = .18, zz = y => -.022 * y;
    g.plinth(L + .5, D + .4, p, { c: K.stone, topc: K.ground });
    g.at(0, p, -.2, () => {
      const lo = o.lo.map(x => [x, 1, .75, .85]), up = (o.up || []).map(x => [x[0], H1 + .72, x[1], 1.25]), side = two ? [[-.9, H1 + .8, .95, 1.1], [1, 1.1, .7, .8]] : [[.2, 1, .85, .95]];
      g.shell(L, D, 0, H, { l: o.mud ? MUD : WHITE, c: o.mud ? K.mud : K.white, batter: .022, wavy: .07, deep: .24 }, [[dx, 0, 1.05, 1.95], ...lo, ...up], side, side);
      if (two) g.box(0, H1 + .02, zz(H1) - .02, L - .16, .1, .1, { l: TIMBER, c: 0x5a4230 }); // floor beam
      g.door(dx, 0, 1.05, 1.95, -.02, { black: 1, paint: o.paint }); g.box(dx, -.08, .22, 1.5, .16, .42, { l: RUBBLE, c: K.stone, bv: .03 });
      const win = (w, lit) => g.winH(...w, zz(w[1] + .5), { cap: K.mud, curtain: g.pick([0xe8e2d4, 0xc9d6dc, 0xd9b8a4]), lit: g.rnd() < lit ? .85 : 0 });
      lo.forEach(w => win(w, .6)); up.forEach(w => win(w, .75)); g.ends(L, D, () => side.forEach(w => win(w, .5)));
      if (o.balcony) { // timber balcony under the middle window
        const w = o.balcony, y = H1 + .3, z = -.06, dk = { l: TIMBER, c: 0x4a3222 }, rd = { l: TIMBER, c: 0x8a3b2a }; for (let i = 0; i < 5; i++) { g.box(-w / 2 + .1 + (w - .2) * i / 4, y - .07, z + .28, .1, .12, .95, dk); g.box(0, y + .01, z + .12 + i * .15, w, .035, .14, { l: PLANK, c: 0x6c5038, grain: 0 }); }
        g.box(0, y + .62, z + .78, w, .07, .07, dk); g.box(0, y + .12, z + .78, w, .06, .06, dk); for (let i = 0; i <= 14; i++) g.box(-w / 2 + .03 + (w - .06) * i / 14, y + .36, z + .78, i % 7 ? .035 : .07, .52, .04, i % 7 ? rd : dk); for (const s of [-1, 1]) { g.box(s * (w / 2 - .03), y + .62, z + .4, .06, .06, .76, dk); for (let i = 1; i < 5; i++) g.box(s * (w / 2 - .03), y + .36, z + i * .15, .035, .52, .035, rd); }
      }
      roofH(g, L, D, H, K); if (o.mast) { mast(g, L / 2 - .5, H + .3, -.6, 2.3); mast(g, -L / 2 + .5, H + .3, -D + .6, 2.1); g.flagLine([L / 2 - .5, H + 2.2, -.6], [-L / 2 + .5, H + 2, -D + .6], .5, 26, .75); }
      g.bulb(dx + .75, 2.35, .3, 1.1); if (o.props) o.props(g);
    });
  }
  /* open-fronted stall. Only 1.9 m deep so that it also fits against the rock */
  function teaStall(g, K, o) {
    const L = o.L, D = 1.9, p = .12, H = 2.35, wood = { l: TIMBER, c: 0x5b4431 }, pole = { l: BARK, c: 0x6d5742 };
    g.plinth(L + .3, D + .5, p, { c: K.stone, topc: K.ground });
    g.at(0, p, -.2, () => {
      const wall = (x, z, w, d, h) => g.at(x, 0, z, () => g.shell(w, d, 0, h, { l: o.wall, c: o.wc, wavy: .05, batter: .008, corner: .05, in: 1 }));
      wall(0, -D + .3, L, .3, H + .4); wall(-L / 2 + .14, -.12, .28, D - .4, H + .1); wall(L / 2 - .14, -.12, .28, D - .4, H + .1);
      for (const x of o.posts) { g.bar([x, 0, .02], [x + .02, H + .02, .02], .06, .05, 8, pole); g.bar([x, 0, .8], [x + .03, H - .22, .8], .05, .042, 8, pole); }
      g.bar([-L / 2 - .1, H + .06, .02], [L / 2 + .1, H + .06, .02], .055, .055, 7, wood); g.bar([-L / 2 - .1, H - .2, .8], [L / 2 + .1, H - .2, .8], .045, .045, 7, wood);
      for (let i = 0; i <= 5; i++) { const x = -L / 2 + .05 + (L - .1) * i / 5; g.bar([x, H + .5, -D - .05], [x, H - .14, .95], .032, .03, 6, wood); }
      if (o.thatch) thatchSlope(g, L + .5, H + .56, -D - .15, H - .12, 1.05); else { g.tin(0, L + .4, H + .6, -D - .15, H - .06, 1.05, o.tin || 0x8d9298);
        for (let i = 0; i < 7; i++) { const t = g.rnd(); g.at(g.r(-L / 2, L / 2), lerp(H + .6, H, t) + .1, lerp(-D, .9, t), () => g.lathe(0, 0, 0, [[.13, -.06], [.15, 0], [.1, .07], [.01, .09]], 7, { l: RUBBLE, c: K.stone }, 1, .75), g.rnd() * 6); } } // stones holding the roof down
      const cx = -L * .18, cw = L * .5, x0 = cx - cw / 2; g.box(cx, .43, -.35, cw, .86, .5, { l: PWOOD, c: o.cc || 0x3f7f86, in: 1, grain: 1 }); g.box(cx, .885, -.33, cw + .1, .05, .62, { l: PLANK, c: 0x7a5b40, in: 1, grain: 0 }); // counter
      g.jars(cx + .15, cx + cw / 2 - .05, .91, -.42, .1); g.jars(cx + .2, cx + cw / 2, .91, -.24); g.kettle(x0 + .3, 1, -.3); g.box(x0 + .32, .95, -.3, .42, .09, .34, { c: 0x4a4d50, r: .4, in: 1 }); g.gas(cx + cw / 2 + .22, 0, -.45);
      for (let r = 0; r < 3; r++) { const y = 1.02 + r * .42; g.box(0, y, -D + .46, L - .7, .035, .3, { l: PLANK, c: 0x6b4f38, in: 1, grain: 0 }); g.jars(-L / 2 + .45, L / 2 - .45, y + .018, -D + .47); } for (const x of [-L / 2 + .4, 0, L / 2 - .4]) g.box(x, 1.1, -D + .46, .04, 1.9, .3, { l: TIMBER, c: 0x5b4431, in: 1 });
      g.packets(-L / 2 + .5, L * .1, H - .02, -.05); g.crate(L / 2 - .7, 0, -.9, .5, .3, .4); g.crate(L / 2 - .68, .3, -.92, .5, .3, .4, 0x7f8a58); g.sack(L * .16, 0, -1, 1, 0xc7b894); g.sack(L * .16 + .5, 0, -1.05, .9, 0xb9a57e);
      const bw = Math.min(3, L * .72); g.at(0, H + .06, 1.08, () => { g.box(0, 0, -.025, bw + .08, bw / 4 + .06, .03, { l: PWOOD, c: 0x6a5139 }); g.sign(0, 0, 0, bw, bw / 4, o.sign, .12); }, 0, -.08);
      g.bench(L / 2 - 1, 0, .55, 1.5, 0); if (o.table) g.table(L / 2 - 1, 0, .1, 1.2, .55); g.chair(-L / 2 + .55, 0, .5, .5, 0x8d2f2a); g.pot(L / 2 - .32, 0, .9, .9);
      g.bulb(cx + .3, H - .25, -.2, 1.8); g.bulb(L / 2 - .9, H - .45, .5, 1.1); if (o.props) o.props(g);
    });
  }
  function repair(g, K, o) { // puncture and repair shed
    const L = 5.2, D = 1.9, p = .1, H = 2.5, dark = { c: 0x3a3c3e, r: .5, in: 1 }; g.plinth(L + .3, D + .5, p, { c: K.stone, topc: K.ground });
    g.at(0, p, -.2, () => {
      for (const [x, z, w, d, h] of [[0, -D + .3, L, .3, .3], [-L / 2 + .14, -.12, .28, D - .4, .02], [L / 2 - .14, -.12, .28, D - .4, .02], [.75, -.12, .24, D - .4, .02]]) g.at(x, 0, z, () => g.shell(w, d, 0, H + h, { l: o.wall, c: o.wc, wavy: .04, batter: .005, corner: .05, in: 1 }));
      g.box(0, H + .02, -.02, L, .16, .16, { l: TIMBER, c: 0x54402f }); g.tin(0, L + .5, H + .45, -D - .1, H + .05, .85, o.tin || 0x8f8a84); for (const x of [-L / 2 + .2, .75, L / 2 - .2]) g.bar([x, 0, .72], [x, H, .72], .04, .035, 7, { l: BARK, c: 0x6a5441 });
      g.grid(1, 36, (i, j) => [.9 + i * 1.42, 1.15 + j / 36 * 1.3, -.2 + (j % 3 ? .012 : -.008), i * .8, j / 36 * .8], { l: RUST, c: 0x4f7896, in: 1, two: 1 }); g.box(1.61, 1.14, -.19, 1.44, .06, .05, dark); // half-closed shutter
      for (let i = 0; i < 5; i++) { g.tyre(-2.05 + i * .58, H - .42, .76, .29, .1 * (i % 3 - 1), 0); g.tyre(-2.15 + g.r(-.03, .03), .09 + i * .165, .35, .4, 0, Math.PI / 2); } for (let i = 0; i < 3; i++) g.tyre(-1.35 + i * .2, .33, .5 - i * .04, .34, .9, -.18); for (let i = 0; i < 4; i++) g.tyre(-.2 + (i % 2) * .7, .32 + (i >> 1) * .02, -1.32 + (i >> 1) * .12, .32, 0, -.1);
      g.drum(2.2, 0, .4, 0x2f5a78); g.drum(1.55, 0, -1.1, 0x8a4a2c);
      g.at(.15, .42, -.45, () => { g.bar([-.42, 0, 0], [.42, 0, 0], .2, .2, 14, { l: RUST, c: 0xa8432e, r: .5, in: 1 }, 0x7a3325); g.box(-.1, .3, 0, .22, .22, .2, dark); g.torus(.2, .3, .12, .13, .02, 14, 5, dark); for (const x of [-.3, .3]) g.box(x, -.3, 0, .05, .26, .3, dark); }); // air compressor
      g.box(-1.1, .78, -1.15, 1.7, .07, .5, { l: PLANK, c: 0x54402f, in: 1, grain: 0 }); for (const x of [-1.85, -.35]) g.box(x, .38, -1.15, .08, .76, .4, { l: TIMBER, c: 0x54402f, in: 1 }); g.jars(-1.8, -.5, .82, -1.2); g.box(-1.1, 1.62, -1.38, 1.7, .75, .03, { l: PLANK, c: 0x7d6a50, in: 1 });
      for (let i = 0; i < 9; i++) { const x = -1.8 + i * .17, l = .16 + .03 * i, st = { c: 0x9a9da0, r: .35, in: 1, bv: .004 }; g.box(x, 1.85 - l / 2, -1.35, .022, l, .012, st); g.torus(x, 1.86, -1.35, .024, .008, 7, 4, st); } // spanners
      g.at(-.6, H + .36, .95, () => { g.box(0, 0, -.03, 3.1, .82, .04, { l: PWOOD, c: 0x60523f }); g.sign(0, 0, 0, 3, .75, o.sign, .1); }, 0, -.05); for (const x of [-1.9, .7]) g.bar([x, H + .3, .9], [x, H + .15, .3], .02, .02, 5, dark);
      g.box(-.2, .16, .55, .4, .32, .3, { l: TIMBER, c: 0x6b5440 }); g.bulb(-1, H - .2, -.3, 1.8); g.bulb(1.6, H - .3, .4, .9);
    });
  }
  function stupa(g, K, s, y) {
    const w = { l: WHITE, c: K.white, bv: .025 }, gold = { c: 0xc3922f, r: .36 }; for (const [q, h, yy] of [[1.3, .5, .25], [1.5, .1, .55], [1.15, .16, .68], [.98, .16, .84], [.82, .16, 1]]) g.box(0, y + yy * s, 0, q * s, h * s, q * s, w);
    g.turned(0, y + 1.06 * s, 0, s, 20, [[.3, 0], [.36, .1], [.4, .32], [.36, .48], [.2, .58], [.12, .6]], w); g.box(0, y + 1.74 * s, 0, .26 * s, .18 * s, .26 * s, w);
    const pr = []; for (let i = 0; i < 9; i++) { const r = .13 * (1 - i / 11); pr.push([r, i * .075], [r * .8, i * .075 + .045]); } g.turned(0, y + 1.83 * s, 0, s, 12, pr, gold); g.turned(0, y + 2.52 * s, 0, s, 12, [[.03, 0], [.13, .02], [.13, .05], [.02, .07], [.05, .12], [.004, .2]], gold);
  }
  function maniWall(g, K) { // long wall of prayer stones with carved slabs on top and a small stupa at one end
    const L = 8.5, D = 1.3; g.shell(L, D, -1.6, 1.15, { l: RUBBLE, c: K.stone, batter: .05, wavy: .16, corner: .14 }); g.box(0, 1.1, -D / 2, L - .3, .1, D - .32, { l: RUBBLE, c: K.stone, bv: .03 });
    for (let i = 0; i < 44; i++) { const w = g.r(.24, .5), h = g.r(.2, .42); g.at(g.r(-L / 2 + .3, L / 2 - 2), 1.15 + h * .3, -.25 - g.rnd() * .7, () => { g.box(0, 0, 0, w, h, .06, { l: RUBBLE, c: g.pick([K.stone, 0x6f675e, 0x86735c, 0x5e5a56]), bv: .02 }); if (g.rnd() < .7) g.sign(0, 0, .034, w * .86, h * .5, 12); }, g.r(-.35, .35), g.r(-.75, -.25), g.r(-.12, .12)); }
    g.at(L / 2 - .95, 0, -D / 2, () => stupa(g, K, .95, 1.1)); g.flagLine([-L / 2 + .3, 2, -.6], [L / 2 - .95, 3.55, -.65], .25, 24, .8); g.bar([-L / 2 + .3, 1, -.6], [-L / 2 + .3, 2.1, -.6], .03, .025, 6, { l: BARK, c: 0x6b5744 });
  }
  function gompa(g, K) { // small temple: steps, porch with painted pillars, maroon frieze, gilded roof ornaments
    const L = 7.6, D = 5.2, H = 4.1, p = .5, red = 0x6b241c, gold = { c: 0xc3922f, r: .34 }, st = { l: RUBBLE, c: K.stone, bv: .03 }; g.plinth(L + .8, D + 1, p, { c: K.stone, topc: K.ground }); g.box(0, .12, .2, 2.6, .26, .5, st); g.box(0, -.02, .5, 3, .26, .5, st);
    g.at(0, p, -.9, () => {
      const side = [[-1.1, 1.05, .9, 1.3], [1.1, 1.05, .9, 1.3]], fr = [[-2.6, 1.05, 1, 1.35], [2.6, 1.05, 1, 1.35]], e = .07 * H, win = w => g.winH(...w, -.06, { cap: red, curtain: 0xd9a92f, lit: .85 });
      g.shell(L, D, 0, H, { l: WHITE, c: K.white, batter: .035, wavy: .06, deep: .26 }, [[0, 0, 1.5, 2.2], ...fr], side, side); g.door(0, 0, 1.5, 2.2, -.02, { black: 1, paint: 0xa33a26 }); fr.forEach(win); g.ends(L, D, () => side.forEach(win));
      g.box(0, H - .02, -D / 2, L - e + .3, .08, D - e + .3, { l: TIMBER, c: 0x3c281c }); g.box(0, H + .3, -D / 2, L - e + .16, .62, D - e + .16, { l: THATCH, c: red, bv: .03, grain: 2 }); g.box(0, H + .65, -D / 2, L - e + .34, .1, D - e + .34, { l: WHITE, c: K.white, bv: .03 }); g.box(0, H + .73, -D / 2, L - e + .2, .07, D - e + .2, { l: MUD, c: K.mud, bv: .03 });
      for (let i = 0; i < 5; i++) g.at((i - 2) * 1.55, H + .3, -e / 2 + .08, () => g.lathe(0, 0, 0, [[.17, 0], [.16, .02], [.1, .045], [.001, .05]], 14, gold), 0, Math.PI / 2); for (const s of [-1, 1]) g.lathe(s * (L / 2 - .45), H + .75, -.45, [[.16, 0], [.17, .1], [.14, .13], [.17, .16], [.17, .3], [.14, .33], [.17, .36], [.17, .5], [.1, .55], [.03, .6], [.05, .66], [.004, .78]], 16, gold);
      g.at(0, H + .78, -.45, () => { g.torus(0, .42, 0, .3, .035, 20, 6, gold); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 4, c = Math.cos(a) * .3, s = Math.sin(a) * .3; g.bar([c, .42 + s, 0], [-c, .42 - s, 0], .016, .016, 5, gold); } for (const s of [-1, 1]) g.lathe(s * .62, 0, 0, [[.12, 0], [.13, .12], [.07, .26], [.07, .36], [.05, .42], [.004, .45]], 10, gold, 1.4); }); // wheel between two deer, simplified
      for (const s of [-1, 1]) { const x = s * 1.35; g.box(x, .1, .72, .34, .2, .34, st); g.box(x, 1.25, .72, .2, 2.1, .2, { l: PWOOD, c: 0x8c2a1e, bv: .035 }); g.box(x, 2.2, .72, .3, .12, .3, { c: 0xc3922f, r: .5, in: 1 }); g.box(x, 2.38, .72, 1, .2, .24, { l: PWOOD, c: 0x23557a, bv: .05, in: 1, grain: 0 }); }
      g.box(0, 2.56, .72, 3.9, .18, .26, { l: PWOOD, c: 0x8c2a1e, grain: 0 }); g.sign(0, 2.56, .853, 3.9, .17, 13); for (let i = 0; i <= 16; i++) g.box(-1.85 + i * 3.7 / 16, 2.71, .42, .1, .1, 1, { l: TIMBER, c: i % 2 ? 0x2f6b4a : 0x8a4a2c, in: 1 }); g.box(0, 2.8, .4, 4.2, .08, 1.15, { l: TIMBER, c: 0x3c281c }); g.box(0, 2.93, .4, 4.1, .2, 1.1, { l: THATCH, c: red, bv: .03 }); g.box(0, 3.06, .4, 4.25, .08, 1.2, { l: MUD, c: K.mud, bv: .03 }); g.cloth(0, 2.46, .87, 2.4, .32, 0xd9a92f, .1);
      for (const s of [-1, 1]) { for (let i = 0; i < 5; i++) { const x = s * (1.9 + i * .33); g.lathe(x, .42, .12, [[.03, 0], [.12, .02], [.12, .38], [.03, .4]], 10, { c: 0xb0702a, r: .4, in: 1 }); g.bar([x, .34, .12], [x, .9, .12], .012, .012, 4, { c: 0x3a2a1e, in: 1 }); } for (const y of [.32, .88]) g.box(s * 2.56, y, .12, 1.75, .06, .2, { l: TIMBER, c: 0x7a2c20 }); } // prayer wheels
      g.bulb(0, 2.35, .3, 1.6); mast(g, -L / 2 + .6, H + .75, -D + .7, 2.2); mast(g, L / 2 - .6, H + .75, -D + .7, 2.2);
    });
  }
  function gapWood(g) { g.at(0, 0, -.7, () => { g.logs(-.9, .9, -.05, .2, 7, .7); g.box(0, .84, -.12, 2, .03, .9, { l: RUST, c: 0x8d9298 }, 0, .04); g.drum(1.4, 0, -.1, 0x3f6f8f); g.cakes(-.8, .9, .87, -.1, 2); }); }

  /* ---------- Western Ghats ---------- */
  const GH = { stone: 0x7d5138, ground: 0x8a5d3f, tile: 0xa8512f };
  function gable(g, L, D, y, rise, over, c) { // ridge along the road
    const z0 = over, zb = -D - over * .7, zr = -D / 2, x = L / 2 + .45, k = rise / (D / 2) * .8, yr = y + rise, yf = y - over * k, yb = y - over * .7 * k, w = { l: TIMBER, c: 0x54402e, in: 1 }, fa = Math.atan2(yr - yf, z0 - zr), ba = -Math.atan2(yr - yb, zr - zb), fl = Math.hypot(yr - yf, z0 - zr), bl = Math.hypot(yr - yb, zr - zb), n = Math.round(L / .7);
    g.tiled(-x, x, yf, z0, yr, zr, c); g.tiled(-x, x, yb, zb, yr, zr, c); g.ridge(-x - .02, x, yr + .01, zr, c);
    for (let i = 0; i <= n; i++) g.box(-x + .12 + (2 * x - .24) * i / n, (yf + yr) / 2 - .09, (z0 + zr) / 2, .06, .09, fl - .1, w, 0, fa);
    for (const s of [-1, 1]) { const b = { l: PWOOD, c: 0x5d4630, grain: 2 }; g.box(s * (x - .02), (yf + yr) / 2 - .04, (z0 + zr) / 2, .04, .2, fl, b, 0, fa); g.box(s * (x - .02), (yb + yr) / 2 - .04, (zb + zr) / 2, .04, .2, bl, b, 0, ba); }
  }
  function leaves(g, x, y, z) { for (let k = 0; k < 9; k++) { const a = k * 2.4 + x, l = g.r(.25, .45); g.grid(1, 3, (u, v) => { const t = v / 3, w = (u - .5) * .08 * Math.sin(Math.PI * (t * .8 + .2)); return [x + Math.cos(a) * l * t - w * Math.sin(a), y + Math.sin(t * 2) * l * .9, z + Math.sin(a) * l * t + w * Math.cos(a), u, t]; }, { c: g.pick([0x3f6b2c, 0x55803a, 0x6f8f3a]), two: 1, r: .6, v: .2 }); } }
  function ghatHouse(g, o) {
    const L = o.L, D = o.D, two = o.floors > 1, H = two ? 5.2 : 2.8, p = .35, paint = { l: PAINT, c: o.wall }, ver = 1.15, st = { l: LATER, c: GH.stone, bv: .03 };
    g.plinth(L + .3, D + ver + .3, p, { l: LATER, c: GH.stone, topc: 0x8d4a35, top: PAINT }); g.box(o.door, .07, .2, 1.4, .18, .4, st);
    g.at(0, p, -.15 - ver, () => {
      const lo = o.lo.map(x => [x, .85, .95, 1.1]), up = two ? [-L * .3, 0, L * .3].map(x => [x, 3.55, 1, 1.15]) : [], side = two ? [[0, .9, .9, 1.05], [0, 3.55, .9, 1.1]] : [[0, .9, .9, 1.05]];
      g.shell(L, D, 0, H, Object.assign({ batter: 0, wavy: .035, corner: .04, shade: (x, y) => (.55 + .45 * sstep(.1, 1.1, y + noise(x * 1.5, 3) * .5)) * (.93 + .12 * noise(x, y)) }, paint), [[o.door, 0, 1.05, 2], ...lo, ...up], side, side); // damp-stained foot
      const band = w => g.box(0, .2, .005, w + .01, .4, .06, { l: PAINT, c: o.band }); g.ends(L, D, () => band(D)); for (const s of [-1, 1]) { const w = L / 2 + s * -o.door - .55, m = s * (L / 2 - w / 2); g.box(m, .2, .005, w, .4, .06, { l: PAINT, c: o.band }); }
      const win = w => g.winS(...w, 0, { paint: o.trim, lit: g.rnd() < .7 ? .8 : 0, curtain: g.pick([0, 0xd9c7a0, 0x9fb8a0]) }); g.door(o.door, 0, 1.05, 2, 0, { paint: o.trim, wood: 0x5b422e, lintel: 0 }); lo.concat(up).forEach(win); g.ends(L, D, () => side.forEach(win));
      const rise = D * .3; g.ends(L, D, () => g.grid(8, 3, (i, j) => { const t = i / 4 - 1, h = rise * (1 - Math.abs(t)) * j / 3; return [t * D / 2 * .985, H + h - .02, -.02, t * D / 4.6, (H + h) / 2.3, .8]; }, Object.assign({}, paint))); gable(g, L, D, H, rise, .55, GH.tile);
      const vy = 2.55, np = Math.round(L / 1.9); g.tiled(-L / 2 - .3, L / 2 + .3, vy - .42, ver + .28, vy + .1, 0, GH.tile); g.box(0, vy - .47, ver, L + .3, .12, .12, { l: TIMBER, c: 0x54402e, in: 1 }); // verandah
      for (let i = 0; i <= np; i++) { const x = -L / 2 + .1 + (L - .2) * i / np; g.box(x, .08, ver, .26, .3, .26, st); g.lathe(x, .2, ver, [[.075, 0], [.085, .08], [.06, .14], [.055, 1.6], [.085, 1.68], [.06, 1.74], [.09, 1.85]], 10, { l: TIMBER, c: 0x5b3f2a, in: 1 }); }
      g.bench(o.door > 0 ? -1.2 : 1.2, 0, .35, 1.6, 0, 0x6a4a32); for (let i = 0; i < 4; i++) { const x = -L / 2 + .5 + i * .4, z = ver - .1 - (i % 2) * .1; g.pot(x, 0, z, .55); leaves(g, x, .2, z); }
      if (o.sign !== undefined) { g.box(0, 3, .17, 3.1, .82, .04, { l: PWOOD, c: 0x4a4033 }); g.sign(0, 3, .2, 3, .75, o.sign, .1); } g.bulb(o.door + .7, 2, .5, 1.4);
      if (o.dish) g.at(L / 2 - 1, H + 1.1, -.6, () => { g.lathe(0, 0, 0, [[.01, 0], [.18, .03], [.33, .1], [.34, .1]], 16, { c: 0xb9bcbc, r: .5, two: 1 }); g.bar([0, 0, 0], [0, .3, .1], .01, .01, 4, { c: 0x555555 }); g.bar([0, 0, 0], [0, -.6, -.3], .02, .02, 5, { c: 0x555555 }); }, .4, 1);
    });
  }
  function lateriteWall(g) { const L = 6; g.shell(L, .45, -1.6, 1.25, { l: LATER, c: GH.stone, batter: .01, wavy: .05, corner: .03 }); g.box(0, 1.29, -.225, L + .1, .1, .6, { l: LATER, c: 0x6d5a45, bv: .03 }); g.sign(-.6, .75, .035, 2.4, .6, 9); g.drum(L / 2 - .5, 0, .5, 0x3f6f8f); for (let i = 0; i < 12; i++) leaves(g, g.r(-L / 2, L / 2), 1.28, g.r(-.7, -.3)); }

  /* ---------- Thar ---------- */
  const TH = { stone: 0xb98f56, ground: 0xc09a64, sand: 0xc99a58, mud: 0xb78a58, white: 0xe6d8bd };
  function fringe(g, at, n) { // ragged straw ends; at(t) => [x, y, z, outward x, outward z]
    for (let i = 0; i < n; i++) { const p = at(i / n), l = g.r(.12, .3), q = g.r(-.04, .04); g.grid(1, 1, (u, v) => { const s = (u - .5) * (v ? .06 : .015) + (v ? 0 : q), o = v ? 0 : .08; return [p[0] + p[4] * s + p[3] * o, p[1] - (v ? 0 : l), p[2] - p[3] * s + p[4] * o, u * .05, v * .2]; }, { l: THATCH, c: g.pick([0xb39163, 0x9a7a4c, 0xc4a473]), v: .15, two: 1 }); }
  }
  function thatchSlope(g, w, y1, z1, y0, z0) {
    const n = Math.round(w / .4); for (let k = 0; k < 3; k++) { const a = k / 3, b = Math.min(1, a + .42); g.grid(n, 2, (i, j) => { const t = lerp(a, b, j / 2), x = (i / n - .5) * w; return [x, lerp(y0, y1, t) + (j ? .05 : .12) + (noise(x * 3, t * 9 + k) - .5) * .07, lerp(z0, z1, t) + (j ? 0 : (hash(i, k) - .5) * .12), x / 1.5, t * 2.2, j ? 1 : .75]; }, { l: THATCH, c: 0xa9875a, v: .1 }); }
    g.grid(n, 1, (i, j) => [(.5 - i / n) * w, lerp(y0, y1, j) + .02, lerp(z0, z1, j), i * .3, j * 2], { l: THATCH, c: 0x6b5236, in: 1 }); fringe(g, t => [(t - .5) * w, y0 + .12, z0 - .02, 0, 1], Math.round(w * 22));
  }
  const motif = (g, w) => { g.grid(2, 1, (u, v) => [(u - 1) * w, v ? (u === 1 ? w * 2 : .015) : 0, 0, u, v], { l: WHITE, c: TH.white, in: 1 }); g.box(0, -.07, 0, w * 2.05, .026, .012, { l: WHITE, c: TH.white, in: 1, bv: .004 }); }; // white triangle painted on mud
  function hut(g, o) { // round mud hut with a thatched cone
    const R = o.R, H = 1.95, W = Math.PI * R, pos = (a, y, d) => { const r = R - d + (noise(a * 2 + 9, y * 1.2 + R) - .5) * .05, t = Math.PI / 2 - a / R; return [Math.cos(t) * r, y, Math.sin(t) * r]; }; g.at(0, 0, -R - .3, () => {
      g.lathe(0, -1.6, 0, [[R + .32, 0], [R + .28, 1.64], [R + .2, 1.71], [.1, 1.73]], 28, { l: MUD, c: TH.mud });
      g.panel(-W, W, .1, H, [[0, .12, .85, 1.55], [1.75, .95, .42, .42], [-1.75, .95, .42, .42]], pos, { l: MUD, c: o.c, shade: (x, y) => .72 + .28 * sstep(.1, .8, y) }, .22, .45); g.panel(-W, W, .1, .5, [[0, .1, .85, .5]], (a, y, d) => pos(a, y, d - .025), { l: MUD, c: 0x8a4a30, shade: () => .9 }, .03, .45); // red ochre skirt
      for (const a of [1.75, -1.75]) { const p = pos(a, 1.16, .16); g.at(...p, () => g.pane(0, 0, 0, .5, .5, .8), a / R); }
      for (let i = 0; i < 40; i++) { const a = (i / 40 * 2 - 1) * W; if (Math.abs(a) > .6) g.at(...pos(a, .64, -.03), () => motif(g, .11), a / R); }
      g.at(0, .12, R - .04, () => { g.door(0, 0, .85, 1.55, 0, { paint: o.paint, wood: 0x5c4028, lintel: 0 }); const w = { l: WHITE, c: TH.white, bv: .02 }; for (const s of [-1, 1]) g.box(s * .5, .78, .02, .12, 1.65, .1, w); g.box(0, 1.63, .03, 1.12, .12, .1, w); });
      const E = R + .5, y0 = H - .28, top = H + R * .8, T = 5; for (let k = 0; k < T; k++) { const a = k / T, b = Math.min(1, a + .27); g.grid(30, 2, (i, j) => { const t = lerp(a, b, j / 2), an = -i / 30 * TAU, r = Math.max(.03, E * (1 - t)) + (j ? 0 : .06) + (noise(i % 30 * .9, k * 3 + j) - .5) * .1 * (1 - t); return [Math.cos(an) * r, lerp(y0, top, t) - Math.sin(t * Math.PI) * .1 + (j ? .02 : .08) + (hash(i % 30, k + 9) - .5) * .05 * (j ? .3 : 1), Math.sin(an) * r, i / 30 * 8, t * 2.4, j ? 1 : .68]; }, { l: THATCH, c: k % 2 ? 0xa8875a : 0xb39264, v: .06, ring: 1 }); }
      g.grid(30, 1, (i, j) => { const an = i / 30 * TAU, r = j ? .05 : E; return [Math.cos(an) * r, j ? top - .1 : y0 + .02, Math.sin(an) * r, i * .3, j * 2]; }, { l: THATCH, c: 0x5f482f, in: 1 }); fringe(g, t => [Math.cos(t * TAU) * E, y0 + .09, Math.sin(t * TAU) * E, Math.cos(t * TAU), Math.sin(t * TAU)], 190);
      for (let q = 1; q < 4; q++) { const t = q / 4.2, r = E * (1 - t) + .1, y = lerp(y0, top, t) + .03 - Math.sin(t * Math.PI) * .1; for (let i = 0; i < 18; i++) { const a = i / 18 * TAU, b = (i + 1) / 18 * TAU; g.bar([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(b) * r, y, Math.sin(b) * r], .013, .013, 4, { c: 0x6a4e32 }); } } // rope rings
      g.lathe(0, top - .12, 0, [[.2, 0], [.17, .14], [.09, .2], [.11, .3], [.05, .42], [.004, .46]], 12, { l: THATCH, c: 0x8c6b42 }); g.bulb(.75, 1.5, R + .3, .9);
    }); g.pot(-1.1, .05, .05, 1); g.pot(-.72, .05, .2, .8, 0x7d4128); if (o.bed) g.charpai(1.6, .05, .1, .15);
  }
  function sandHouse(g, o) { // honey sandstone with carved brackets, a jharokha balcony and a notched parapet
    const L = o.L, D = o.D, two = o.floors > 1, F = 2.9, H = two ? 5.9 : 3.1, p = .4, st = { l: SAND, c: TH.sand }, cv = { l: SAND, c: 0xb98a4c, bv: .02 }; g.plinth(L + .4, D + .7, p, { l: SAND, c: TH.stone, topc: TH.sand, top: SAND }); g.box(o.door, .1, .2, 1.7, .22, .4, cv); g.box(o.door, -.06, .42, 2, .2, .4, cv);
    const arch = (x, y, w, h) => { // cusped arch in the opening, pilasters, brackets and a sloping stone hood
      for (const s of [-1, 1]) { const X = x + s * (w / 2 + .1); g.box(X, y + h / 2, .05, .16, h + .1, .12, cv); g.box(X, y + .06, .07, .22, .14, .18, cv); g.box(X, y + h - .04, .07, .22, .1, .18, cv); g.box(X, y + h + .24, .15, .09, .16, .26, cv, 0, .5); } g.box(x, y + h + .16, .06, w + .52, .2, .16, cv);
      const n = 14, arc = i => { const t = i / n * 2 - 1; return [x + t * w / 2, y + h - .34 + (1 - Math.pow(Math.abs(t), 1.7)) * .3 - .035 * Math.abs(Math.sin(t * Math.PI * 2.5))]; }; g.grid(n, 1, (i, j) => { const a = arc(i); return [a[0], j ? y + h + .02 : a[1], -.03, a[0] / 2, j * .2]; }, { l: SAND, c: TH.sand, in: 1 }); g.grid(n, 1, (i, j) => { const a = arc(i); return [a[0], a[1], j ? -.03 : -.2, a[0] / 2, j * .1, .55]; }, { l: SAND, c: TH.sand, in: 1 });
      g.box(x, y + h + .34, .22, w + .7, .06, .5, cv, 0, .2);
    };
    const win = (w, lit) => g.winS(...w, 0, { paint: o.paint, lintel: 0, shut: 0, lit: g.rnd() < lit ? .85 : 0 });
    const jharokha = w => { // covered balcony on stepped brackets with a ribbed dome
      const x = w[0], y = F + .5, W = 1.75, dz = .7; for (let i = 0; i < 3; i++) for (const s of [-1, 0, 1]) g.box(x + s * (W / 2 - .15), y - .1 - i * .15, dz * (.5 - i * .14), .14, .14, dz * (1 - i * .28), cv); g.box(x, y + .04, dz / 2, W + .12, .12, dz + .1, cv); g.box(x, y + .4, dz, W, .62, .08, { l: SAND, c: 0xc08f50 }); for (const s of [-1, 1]) g.box(x + s * W / 2, y + .4, dz / 2, .08, .62, dz, { l: SAND, c: 0xc08f50 });
      for (let i = 0; i < 9; i++) g.box(x - W / 2 + .12 + i * (W - .24) / 8, y + .4, dz + .045, .07, .46, .03, { l: SAND, c: 0xa87a42, bv: .015 }); for (const s of [-1, -.34, .34, 1]) g.lathe(x + s * (W / 2 - .05), y + .7, dz - .02, [[.07, 0], [.075, .08], [.045, .14], [.045, .8], [.075, .88], [.085, .98]], 10, { l: SAND, c: 0xc4965a, in: 1 }); g.box(x, y + 1.75, dz / 2, W + .1, .14, dz + .08, cv); g.box(x, y + 1.86, dz / 2 + .06, W + .45, .06, dz + .35, cv);
      const pr = []; for (let i = 0; i <= 6; i++) { const t = i / 6 * Math.PI / 2; pr.push([Math.max(.01, Math.pow(Math.max(0, Math.cos(t)), .8)) * W / 2, Math.sin(t) * .5]); } g.lathe(x, y + 1.88, dz / 2, pr, 20, { l: SAND, c: 0xc79a5c }, 1, dz / W * 1.05); g.lathe(x, y + 2.36, dz / 2, [[.05, 0], [.07, .06], [.03, .1], [.05, .16], [.004, .28]], 8, cv); win(w, 1); };
    g.at(0, p, -.35, () => {
      const lo = o.lo.map(x => [x, .85, .85, 1.2]), up = two ? o.up.map(x => [x, F + .75, .85, 1.35]) : [], side = [[-.9, .9, .8, 1.15], [.9, .9, .8, 1.15]], dr = [o.door, 0, 1.15, 2.1]; if (two) side.push([0, F + .75, .85, 1.3]);
      g.shell(L, D, 0, H, Object.assign({ batter: 0, wavy: .02, corner: .03, deep: .26 }, st), [dr, ...lo, ...up], side, side); arch(...dr); g.door(...dr, 0, { paint: o.paint, wood: 0x4a3422, lintel: 0 });
      lo.forEach(w => { arch(...w); win(w, .7); }); g.ends(L, D, () => side.forEach(w => { arch(...w); win(w, .5); })); if (two) g.box(0, F + .1, .04, L + .16, .14, .2, cv); up.forEach((w, i) => { if (i === o.jh) jharokha(w); else { arch(...w); win(w, .8); } });
      g.box(0, H - .08, -D / 2, L + .18, .14, D + .18, cv); g.box(0, H + .06, -D / 2, L + .36, .12, D + .36, cv); const par = w => { const n = Math.round(w / .5), c = { l: SAND, c: 0xbf9052, bv: .03 }; for (let i = 0; i < n; i++) { const x = -w / 2 + (i + .5) * w / n; g.box(x, H + .34, -.02, w / n * .62, .44, .14, c); g.box(x, H + .6, -.02, w / n * .34, .12, .14, c); } g.box(0, H + .3, -.04, w, .12, .09, cv); }; par(L + .1); g.ends(L, D, () => par(D)); // parapet
      if (o.tank) g.lathe(-L / 4, H + .12, -D * .6, [[.5, 0], [.52, .05], [.5, .1], [.52, .3], [.5, .35], [.52, .55], [.5, .6], [.52, .8], [.45, .95], [.2, 1.05], [.19, 1.12], [.01, 1.13]], 20, { c: 0x1f2022, r: .55 });
      g.bulb(o.door + .85, 2.2, .35, 1.3); if (o.sign !== undefined) { g.box(o.sx, 2.72, .1, 2.5, .6, .04, { l: PWOOD, c: 0x4a4033 }); g.sign(o.sx, 2.72, .125, 2.4, .56, o.sign, .1); }
    });
  }
  function mudHouse(g, o) { // flat-roofed desert mud house with painted patterns
    const L = 6.6, D = 4.4, H = 2.65, p = .22; g.plinth(L + .5, D + .8, p, { l: MUD, c: TH.mud, topc: TH.mud, top: MUD, corner: .15 }); g.at(0, p, -.4, () => {
      const f = [[.3, 0, .95, 1.8], [-2, .9, .6, .65], [2.3, .9, .6, .65]], sd = [[0, 1, .55, .6]], w1 = { l: WHITE, c: TH.white, bv: .02 }; g.shell(L, D, 0, H + .45, { l: MUD, c: o.c, batter: .03, wavy: .12, corner: .22, deep: .26 }, f, sd, sd); g.door(...f[0], -.03, { paint: o.paint, wood: 0x5c4028, lintel: 0 }); const win = w => g.winS(...w, -.04, { lintel: 0, shut: 0, paint: o.paint, lit: .8 }); f.slice(1).forEach(win); g.ends(L, D, () => sd.forEach(win));
      f.forEach(([x, y, w, h]) => { const z = .02 - .03 * y; for (const s of [-1, 1]) g.box(x + s * (w / 2 + .07), y + h / 2, z - .015 * h, .13, h + .1, .07, w1, 0, -.03); g.box(x, y + h + .08, z - .03 * h, w + .4, .14, .09, w1); });
      for (let i = 0; i < 26; i++) { const x = -L / 2 + .35 + i * (L - .7) / 25; if (Math.abs(x - .3) > .75) g.at(x, .5, .04, () => motif(g, .1), 0, -.03); }
      g.box(0, H + .1, -D / 2, L - .5, .12, D - .5, { l: MUD, c: TH.mud }); for (let i = 0; i < 9; i++) g.bar([-L / 2 + .5 + i * .7, H - .12, -.4], [-L / 2 + .5 + i * .7, H - .12, .22], .05, .045, 7, { l: BARK, c: 0x6a5038, oneEnd: 1 }, 0xa07e58); g.cakes(-L / 2 + .4, -.8, H + .45, -.25, 2); g.bulb(1.05, 1.9, .3, 1.1); g.charpai(-1.7, 0, .45, .05); g.pot(1.5, 0, .3, 1.05); g.pot(1.95, 0, .22, .85, 0x7d4128);
    });
  }
  function thornFence(g) { const L = 5; g.shell(L, .4, -1.2, 1.15, { l: MUD, c: TH.mud, batter: .04, wavy: .2, corner: .18 }); for (let i = 0; i < 60; i++) { const x = g.r(-L / 2, L / 2); g.bar([x, 1.05, -.2], [x + g.r(-.5, .5), 1.15 + g.r(.1, .4), -.2 + g.r(-.25, .3)], .012, .004, 4, { l: BARK, c: 0x7a6448, v: .25 }); } g.pot(L / 2 - .3, 0, .35, 1.1); g.pot(L / 2 - .75, 0, .3, .9, 0x7d4128); }

  /* prefabs of each route: name: [length along the road, build]; left, right, lone: the order they are placed in */
  function catalogue(ri) {
    if (ri < 2) {
      const K = HIM[ri], sit = x => g => { g.pot(x, 0, .1, .9); g.bench(x + 1, 0, .22, 1.3, 0); };
      return {
        big: [8.8, g => ladakhHouse(g, K, { L: 8.2, D: 5, floors: 2, door: -2.4, lo: [.2, 2.6], up: [[-2.6, 1.1], [0, 2.1], [2.7, 1.1]], balcony: 2.7, mast: 1, paint: 0x7a3a2a })],
        mid: [7.1, g => ladakhHouse(g, K, { L: 6.5, D: 4.6, floors: 2, door: 1.7, lo: [-1.5], up: [[-1.6, 1.5], [1.5, 1.2]], paint: 0x2f6a70, props: sit(-2.6) })],
        low: [6.8, g => ladakhHouse(g, K, { L: 6.2, D: 4.2, floors: 1, door: 1.5, lo: [-1.8, -.2], paint: 0x3f6f4a, mast: 1, props: sit(-2.4) })],
        mud: [5.8, g => ladakhHouse(g, K, { L: 5.2, D: 4, floors: 1, mud: 1, door: -1.2, lo: [1.2], props: g2 => g2.logs(.3, 2.3, 0, .45, 4, .4) })],
        tea: [5.6, g => teaStall(g, K, { L: 5, wall: RUBBLE, wc: K.stone, posts: [-2.3, 0, 2.3], sign: ri ? 1 : 0, table: 1, props: g2 => g2.flagLine([-2.5, 2.95, .8], [2.5, 2.95, .8], .15, 18, .6) })],
        shop: [4.8, g => teaStall(g, K, { L: 4.2, wall: WHITE, wc: K.white, posts: [-1.95, 1.95], sign: 3, cc: 0xa5553a, tin: 0x8a8f8c })],
        fix: [5.8, g => repair(g, K, { wall: RUBBLE, wc: K.stone, sign: 4 })], mani: [8.8, g => maniWall(g, K)], gompa: [8.8, g => gompa(g, K)], wood: [3.4, g => gapWood(g)],
        left: ['big', 'tea', 'low', 'wood', 'mid', 'gompa', 'mud', 'shop', 'mani'], right: ['shop', 'mid', 'fix', 'mud', 'tea', 'low'], lone: ['mud', 'low', 'tea']
      };
    }
    if (ri === 2) return {
      big: [8.8, g => ghatHouse(g, { L: 7.6, D: 4.2, floors: 2, door: 0, lo: [-2.5, 2.5], wall: 0x8fae9a, band: 0x5b6f63, trim: 0x2f5f58, sign: 6, dish: 1 })],
      blue: [8.6, g => ghatHouse(g, { L: 7.4, D: 4.4, floors: 1, door: 1.2, lo: [-2.3, 2.9], wall: 0x7fa5b5, band: 0x46606c, trim: 0x7a4a2c })],
      cream: [7.6, g => ghatHouse(g, { L: 6.4, D: 4.2, floors: 1, door: -1.4, lo: [1.4], wall: 0xd3bd8c, band: 0x8a4a35, trim: 0x3f6b4a, dish: 1 })],
      tea: [5.6, g => teaStall(g, GH, { L: 5, wall: LATER, wc: GH.stone, posts: [-2.3, 0, 2.3], sign: 0, table: 1, cc: 0x2f6f5a, tin: 0x8c8f8c })], shop: [4.8, g => teaStall(g, GH, { L: 4.2, wall: PAINT, wc: 0xb9785a, posts: [-1.95, 1.95], sign: 2, cc: 0x3a6a92, tin: 0x5f7f9a })],
      fix: [5.8, g => repair(g, GH, { wall: LATER, wc: GH.stone, sign: 5, tin: 0x9a7a62 })], wall: [6.3, g => lateriteWall(g)],
      left: ['blue', 'tea', 'big', 'wall', 'cream', 'fix', 'shop'], right: ['shop', 'cream', 'tea', 'wall', 'big', 'fix'], lone: ['cream', 'blue', 'tea']
    };
    return {
      big: [8, g => sandHouse(g, { L: 7.4, D: 4.8, floors: 2, door: -2, lo: [.4, 2.5], up: [-2, .4, 2.5], jh: 1, paint: 0x2f6a78, tank: 1 })], sand: [6.8, g => sandHouse(g, { L: 6.2, D: 4.4, floors: 1, door: 1.4, lo: [-1.7], paint: 0x3f6f8c, sign: 7, sx: -1.4 })],
      mudh: [7.3, g => mudHouse(g, { c: 0xc29a68, paint: 0x2f7f86 })], hut: [5.6, g => hut(g, { R: 2, c: 0xbe9560, paint: 0x3f7f9c, bed: 1 })], hut2: [4.7, g => hut(g, { R: 1.65, c: 0xb0834f, paint: 0x8a4a2c })],
      tea: [5.6, g => teaStall(g, TH, { L: 5, wall: MUD, wc: TH.mud, posts: [-2.3, 0, 2.3], sign: 1, thatch: 1, cc: 0xa5553a })], shop: [4.8, g => teaStall(g, TH, { L: 4.2, wall: SAND, wc: TH.sand, posts: [-1.95, 1.95], sign: 3, cc: 0x2f6f8c, tin: 0x9a8468 })],
      fix: [5.8, g => repair(g, TH, { wall: SAND, wc: TH.sand, sign: 4, tin: 0x9c7a5c })], wall: [5.3, g => thornFence(g)],
      left: ['hut', 'hut2', 'tea', 'big', 'wall', 'mudh', 'shop', 'sand'], right: ['sand', 'tea', 'hut', 'fix', 'mudh', 'shop', 'hut2'], lone: ['hut', 'mudh', 'tea']
    };
  }

  /* ---------- signs: hand-painted boards, generic words only ---------- */
  function signSheet() {
    return canvasTex(1024, 1024, g => {
      const words = (s, y, size, col, sh) => { g.font = `700 ${size}px "Barlow Condensed","Noto Sans Devanagari",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; if (sh) { g.fillStyle = sh; g.fillText(s, 259, y + 3); } g.fillStyle = col; g.fillText(s, 256, y); };
      const cell = (i, bg, fn) => { g.save(); g.translate((i % 2) * 512, (i >> 1) * 128); g.beginPath(); g.rect(0, 0, 512, 128); g.clip(); g.fillStyle = bg; g.fillRect(0, 0, 512, 128); fn();
        for (let k = 0; k < 170; k++) { g.fillStyle = `rgba(${k % 3 ? '70,52,36' : '225,215,195'},${.05 + .22 * hash(k, i)})`; const r = 1 + hash(k, i + 120) ** 4 * 15; g.beginPath(); g.ellipse(hash(k, i + 40) * 512, hash(k, i + 80) * 128, r, r * (.5 + hash(k, i)), k, 0, TAU); g.fill(); } // flaked paint and dust
        const d = g.createLinearGradient(0, 60, 0, 128); d.addColorStop(0, 'rgba(90,65,40,0)'); d.addColorStop(1, 'rgba(90,65,40,.4)'); g.fillStyle = d; g.fillRect(0, 0, 512, 128); g.restore(); };
      const board = (i, bg, edge, a, as, ac, ash, b, bc) => cell(i, bg, () => { g.strokeStyle = edge; g.lineWidth = 5; g.strokeRect(6, 6, 500, 116); words(a, 48, as, ac, ash); words(b, 100, 27, bc); }), dot = '  \u2022  ';
      board(0, '#e9d9a8', '#a5301f', 'TEA STALL', 66, '#a5301f', '#d8b25a', ['HOT TEA', 'OMELETTE', 'NOODLES'].join(dot), '#28486a'); board(1, '#23557a', '#e8c552', '\u0922\u093e\u092c\u093e  DHABA', 62, '#f3e6bd', '#10273a', ['FRESH FOOD', 'DAL', 'ROTI', 'CHAI'].join(dot), '#e8c552');
      board(2, '#a83a28', '#f1dfae', 'COLD DRINKS & SNACKS', 50, '#f4e7c2', '#4d150d', ['TEA', 'COFFEE', 'BANANA CHIPS'].join(dot), '#f1cf62'); board(3, '#e5dfcf', '#2d6a4a', 'GENERAL STORE', 62, '#2d6a4a', '#c9b98a', ['RATION', 'VEGETABLES', 'WATER'].join(dot), '#9a3324');
      board(4, '#e4b93a', '#1f1d1b', 'PUNCTURE REPAIR', 60, '#a5281b', '#5c3a12', ['TYRE', 'TUBE', 'AIR', '24 HRS'].join(dot), '#1f1d1b'); board(5, '#dfe3de', '#23557a', 'BIKE & AUTO GARAGE', 54, '#23557a', '#b7bfc0', ['PUNCTURE', 'WELDING', 'OIL'].join(dot), '#a5281b');
      board(6, '#f0e4c4', '#7a4a2c', 'HILL VIEW STORES', 56, '#7a2f1f', '#d5bb82', ['SPICES', 'HONEY', 'TEA LEAVES'].join(dot), '#2f5f3a'); board(7, '#7b2f22', '#e9c98a', 'DESERT GUEST HOUSE', 52, '#f3dfb2', '#32100a', ['ROOMS', 'FOOD', 'CAMEL RIDE'].join(dot), '#e9b548'); board(9, '#c9b58d', '#23557a', 'DRIVE SLOW', 62, '#23557a', 0, 'LIFE IS PRECIOUS', '#a5281b');
      cell(12, '#7c7063', () => { g.fillStyle = g.strokeStyle = '#d9cfbd'; for (let r = 0; r < 2; r++) for (let i = 0; i < 9; i++) { const x = 24 + i * 54, y = 18 + r * 54; g.fillRect(x, y, 40, 6); g.fillRect(x + 6 + hash(i, r) * 20, y, 6, 36); g.beginPath(); g.arc(x + 20, y + 24, 10, 0, 4 + hash(r, i) * 2); g.lineWidth = 5; g.stroke(); } }); // carved letters, abstract
      cell(13, '#23557a', () => { for (let i = 0; i < 16; i++) for (const [r, c] of [[14, ['#c23a28', '#e0ae33', '#2f7a4f', '#e9e2cf'][i % 4]], [5, '#e0ae33']]) { g.fillStyle = c; g.beginPath(); g.arc(16 + i * 32, 64, r, 0, TAU); g.fill(); } g.fillStyle = '#e0ae33'; g.fillRect(0, 4, 512, 10); g.fillRect(0, 114, 512, 10); }); // painted frieze
    });
  }

  /* ---------- load: textures and material ---------- */
  const img = src => new Promise((ok, bad) => { const i = Object.assign(new Image(), { crossOrigin: "anonymous" }); i.onload = () => ok(i); i.onerror = () => bad(new Error('missing ' + src)); i.src = src; });
  function arrayTex(sheets, srgb) { // cut four 2x2 sheets into 16 layers of 512 px, bottom row first
    const n = 512, buf = new Uint8Array(n * n * 4 * 16), c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d', { willReadFrequently: true }); g.scale(1, -1);
    sheets.forEach((im, k) => { g.drawImage(im, 0, -1024, 1024, 1024); for (let q = 0; q < 4; q++) buf.set(g.getImageData((q % 2) * n, q < 2 ? n : 0, n, n).data, (k * 4 + q) * n * n * 4); });
    const t = new THREE.DataArrayTexture(buf, n, n, 16); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  }
  async function load() {
    const get = k => Promise.all([0, 1, 2, 3].map(i => img(`assets/buildings_${k}${i}.jpg`))), [c, n] = await Promise.all([get('c'), get('n')]);
    uni.bC.value = arrayTex(c, true); uni.bN.value = arrayTex(n, false); uni.bS.value = signSheet();
    material = new THREE.MeshStandardMaterial({ roughness: .92, envMapIntensity: .6 });
    material.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uni);
      sh.vertexShader = 'attribute vec4 aC;attribute vec4 aB;varying vec2 bU;varying vec4 bV;varying vec3 bG;flat out float bL;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nbU=uv;bV=aC;bL=aB.x;bG=aB.yzw/255.;');
      sh.fragmentShader = 'precision highp sampler2DArray;uniform sampler2DArray bC,bN;uniform sampler2D bS;uniform float bNight,bSnow;varying vec2 bU;varying vec4 bV;varying vec3 bG;flat in float bL;vec3 bTex;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `
          float sg=step(15.5,bL),ly=min(bL,15.); vec3 tx=texture(bC,vec3(bU,ly)).rgb*2.5, sn=texture2D(bS,bU).rgb;
          float big=texture(bC,vec3(bU*.137+.31,11.)).g*2.5, mid=texture(bC,vec3(bU*.43+.17,12.)).g*2.5;
          bTex=mix(tx*mix(1.,big*(.7+.3*mid),.5),sn,sg); diffuseColor.rgb=bTex*bV.rgb*bV.rgb;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=bG.z*mix(1.,clamp(1.25-.3*bTex.g,.6,1.1),.6);')
        .replace('#include <normal_fragment_maps>', `
          #ifdef HL_MIN
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.83,.88),bSnow*bV.a*smoothstep(.55,.8,dot(normal,viewMatrix[1].xyz)));
          #else
          { vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition),face=normal; vec2 s0=dFdx(bU),s1=dFdy(bU); vec3 a1=cross(q1,normal),a0=cross(normal,q0),T=a1*s0.x+a0*s1.x,B=a1*s0.y+a0*s1.y; float dt=max(dot(T,T),dot(B,B)),sc=dt==0.?0.:inversesqrt(dt);
            vec2 nm=(texture(bN,vec3(bU,ly)).xy*2.-1.)*1.15*(1.-sg); normal=normalize(T*sc*nm.x+B*sc*nm.y+face*sqrt(max(.05,1.-dot(nm,nm))));
            float up=inverseTransformDirection(face,viewMatrix).y; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.8,.83,.88),bSnow*bV.a*smoothstep(.55,.8,up+(bTex.g-1.)*.35)); }
          #endif
`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=bNight*(bG.x*vec3(1.,.56,.2)*(.55+.45*bTex)*1.9+diffuseColor.rgb*bG.y*bG.y*vec3(1.,.6,.28)*2.6);');
    };
    material.customProgramCacheKey = () => 'buildings';
  }
  const nightNow = () => { const h = window.highline; if (!h) return 0; return h.world.night !== undefined ? (h.world.night ? 1 : 0) : h.sky && h.sky.T && h.sky.T.dark ? 1 : 0; };
  const refresh = () => { uni.bNight.value = nightNow(); };
  function mesh(geo, own) { const m = new THREE.Mesh(geo, material); m.castShadow = m.receiveShadow = true; m.userData.shared = true; m.userData.own = !!own; m.onBeforeRender = refresh; return m; }

  /* ---------- where villages are ---------- */
  const PERIOD = 780, cats = new Map(), plans = new Map(); let planned = -1;
  const riOf = world => Math.max(0, ROUTES.indexOf(world.route));
  function prefab(ri, name) { const p = cats.get(ri)[name]; if (!p.geo) { const g = new Geo(ri * 100 + name.length * 7 + name.charCodeAt(0)); p[1](g); g.bake(); p.geo = g.build(); p.bulbs = g.bulbs; } return p; }
  /* sites of period k: a village and sometimes a lone hut. items: [prefab, s, side, length] */
  function plan(world, k) {
    const ri = riOf(world), sd = world.route.seed; if (planned !== ri) { plans.clear(); planned = ri; if (!cats.has(ri)) cats.set(ri, catalogue(ri)); } if (k < 0) return []; if (plans.has(k)) return plans.get(k);
    const c = cats.get(ri), items = [], fill = (a, b, list, side, i, gap) => { let s = a, miss = 0; while (s < b && miss < list.length) { const n = list[i++ % list.length], L = c[n][0]; if (s + L > b + 4) { miss++; continue; } items.push([n, s + L / 2, side, L]); s += L + gap(i); } };
    const a = 250 + k * PERIOD + hash(k, sd) * 110, b = a + 68 + hash(k, sd + 1) * 30, list = [{ a, b, items, village: true }];
    fill(a, b, c.left, -1, hash(k, sd + 2) * c.left.length | 0, i => .4 + hash(i, k + 3) * 1.2); fill(a + 5, b - 4, c.right, 1, hash(k, sd + 4) * c.right.length | 0, i => 1.5 + hash(i, k + 5) * 5);
    if (hash(k, sd + 7) < .75) { const s = a + 330 + hash(k, sd + 8) * 170, n = c.lone[hash(k, sd + 9) * c.lone.length | 0], L = c[n][0]; list.push({ a: s - 1, b: s + L + 1, items: [[n, s + L / 2, -1, L]] }); }
    plans.set(k, list); return list;
  }
  const sites = (world, s0, s1) => { const k = Math.floor((s0 - 250) / PERIOD), r = []; for (let q = k - 1; q <= k + 1; q++) for (const v of plan(world, q)) if (v.b + 60 > s0 && v.a - 60 < s1) r.push(v); return r; };
  const IN = -6.35, OUT = -13.7; // terrace edges, in road coordinates

  function place(world, grp, s0, ox, oz) {
    if (!material) return; const ri = riOf(world), s1 = s0 + 60, road = world.road, pt = { x: 0, z: 0 }, K = ri < 2 ? HIM[ri] : ri === 2 ? GH : TH, near = sites(world, s0, s1), lamps = []; uni.bSnow.value = world.route.snow ? 1 : 0; if (!near.length) return;
    for (const v of near) for (const [n, s, side, L] of v.items) if (s > s0 - 9 && s < s1 + 9) {
      const p = prefab(ri, n), m = mesh(p.geo); road.at(s, side < 0 ? -7.45 : 6.55, pt); let y = -1e9; for (const q of [-.45, 0, .45]) y = Math.max(y, road.y(s + q * L));
      m.position.set(pt.x - ox, y + (side < 0 ? .08 : .04), pt.z - oz); m.rotation.y = -side * Math.PI / 2 - road.th(s); m.updateMatrix(); m.matrixAutoUpdate = false;
      for (const b of p.bulbs) { const w = V3(b[0], b[1], b[2]).applyMatrix4(m.matrix); lamps.push([w.x, w.y, w.z, b[3]]); } if (s >= s0 && s < s1) grp.add(m);
    }
    const g = new Geo(s0 + 5), G = (s, u, y) => { road.at(s, u, pt); return [pt.x - ox, y, pt.z - oz]; };
    for (const v of near) { const a = Math.max(s0, v.a - 1.5), b = Math.min(s1, v.b + 1.5); if (a < b) terrace(world, g, a, b, v, G, K); if (v.village) poles(world, g, v, s0, s1, G, ri); }
    if (g.n) { g.bake(lamps); grp.add(mesh(g.build(), true)); }
  }
  /* built-up stone terrace on the river side: kerb, trodden top, battered retaining wall reaching down to the slope */
  function terrace(world, g, a, b, v, G, K) {
    const n = Math.max(1, Math.round((b - a) / 1.5)), S = i => lerp(a, b, i / n), us = [IN, -7.3, -8.6, -10.2, -12, OUT], y = s => world.road.y(s) + .08, stone = () => ({ l: RUBBLE, c: K.stone, v: 0 }), top = (s, u) => y(s) + (noise(s * .9, u * 1.3 + 7) - .5) * .05;
    g.grid(n, 5, (i, j) => { const s = S(i), u = us[j]; return [...G(s, u, top(s, u)), s / 2.5, u / 2.5, .82 + .3 * noise(s * .7, u)]; }, { l: DIRT, c: K.ground, v: 0 });
    g.grid(n, 1, (i, j) => { const s = S(i); return [...G(s, IN + (j ? 0 : .07), j ? top(s, IN) : y(s) - .45), s / 2.2, j * .22, .8]; }, stone()); // kerb
    const foot = s => Math.min(world.ground(s, OUT) - .8, world.ground(s, OUT - 1.2) - .8, y(s) - 1);
    g.grid(n, 5, (i, j) => { const s = S(n - i), t = 1 - j / 5, yy = lerp(y(s) + .02, foot(s), t), d = (y(s) - yy) * .13; return [...G(s, OUT - d - (t > 0 ? (noise(s * .8, yy) - .5) * .16 : 0), yy), -s / 2.2, yy / 2.2, .8 + .3 * noise(s, yy)]; }, stone());
    for (let i = 0; i < n; i++) { const s = (S(i) + S(i + 1)) / 2, h = .32 + .12 * hash(s * 7 | 0, 5); g.box(...G(s, OUT + .15, y(s) + h / 2 - .05), .32, h, (b - a) / n + .05, { l: RUBBLE, c: K.stone, bv: .04, v: .12 }, -world.road.th(s)); } // low back wall
    for (const [s, dir] of [[v.a - 1.5, -1], [v.b + 1.5, 1]]) if (s >= a - .01 && s <= b + .01) g.grid(9, 4, (i, j) => { const u = lerp(OUT - .2, IN, dir < 0 ? i / 9 : 1 - i / 9), lo = Math.min(world.ground(s + dir * .4, u), y(s)) - .7, yy = lerp(lo, top(s, u), j / 4); return [...G(s + dir * (1 - j / 4) * .25, u, yy), u / 2.2, yy / 2.2, .85]; }, stone()); // ends
  }
  /* timber or concrete poles with sagging wires; a pole and the span after it belong to the chunk the pole stands in */
  function poles(world, g, v, s0, s1, G, ri) {
    const step = 26, n = Math.ceil((v.b - v.a + 50) / step), H = 6.6, conc = ri >= 2, steel = { c: 0x4a4642 }, sAt = i => v.a - 27 + i * step;
    const at = (q, y, off) => { const s = sAt(q), P = G(s, q % 2 ? -6.5 : -6.4, world.road.y(s)), t = world.road.th(s), l = (hash(q, v.a | 0) - .5) * .06 * y + off; return [P[0] + Math.cos(t) * l, P[1] + y, P[2] + Math.sin(t) * l]; }; // point on pole q, leaning a little
    for (let i = 0; i <= n; i++) {
      const s = sAt(i); if (s < s0 || s >= s1 || s < 0) continue; const th = world.road.th(s);
      if (conc) g.bar(at(i, -.8, 0), at(i, H, 0), .15, .085, 6, { l: WHITE, c: 0x9b958a }); else g.bar(at(i, -.8, 0), at(i, H, 0), .12, .075, 9, { l: BARK, c: 0x6b5744 }, 0x8c7352);
      g.box(...at(i, H - .35, 0), 1.5, .09, .09, { l: conc ? RUST : TIMBER, c: conc ? 0x6b6660 : 0x5b4836 }, -th); for (const o of [-.5, .5]) g.bar(at(i, H - .95, 0), at(i, H - .38, o), .02, .02, 5, steel);
      for (const o of [-.65, 0, .65]) { g.lathe(...at(i, H - .3, o), [[.02, 0], [.045, .03], [.03, .06], [.05, .09], [.03, .12], [.035, .15], [.004, .17]], 7, { c: 0xd9d4c8, r: .3 }); if (i < n) g.wire(at(i, H - .17, o), at(i + 1, H - .17, o), .55 + .25 * hash(i, o * 10), 14, .011, 0x22201e); }
      const home = v.items.find(it => it[2] < 0 && Math.abs(it[1] - s) < 12); if (home) g.wire(at(i, H - .5, -.1), G(home[1], -8, world.road.y(home[1]) + 2.9), .35, 8, .009, 0x22201e);
      if (i % 2 === 0) { const e = at(i, H - 1.15, .75); g.bar(at(i, H - 1.3, 0), e, .022, .018, 5, steel); g.box(e[0], e[1] - .05, e[2], .34, .08, .16, { c: 0x77746e, r: .5 }, -th); g.box(e[0], e[1] - .1, e[2], .26, .03, .11, { c: 0xfff0d0, e: 1, in: 1 }, -th); g.bulbs.push([e[0], e[1] - .4, e[2], 5]); } // street lamp
    }
  }
  function drop(grp) { grp.traverse(o => { if (o.isMesh && o.userData.own && o.material === material) o.geometry.dispose(); }); }
  /* middle of the first village at or after s */
  function villageNear(world, s) { for (let k = Math.max(0, Math.floor((s - 250) / PERIOD) - 1); ; k++) { const v = plan(world, k)[0], m = (v.a + v.b) / 2; if (m >= s) return m; } }
  /* the village or lone hut that covers s, or null: lets others keep parapets, rocks, posts and people clear */
  function siteAt(world, s, margin) { const m = 1.5 + (margin || 0); for (const v of sites(world, s - 1, s + 1)) if (s > v.a - m && s < v.b + m) return v; return null; }
  return { load, place, drop, villageNear, siteAt, _cats: cats };
})();
