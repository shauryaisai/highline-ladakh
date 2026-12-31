/* People and animals beside the road.
   The figures (shape, texture, bone weights) are baked by assets/life_make.py into assets/life_data.js.
   Every kind is drawn by at most two shared InstancedMeshes, a near and a far one, refilled each frame from the
   figures that stand close to the rider. Legs, arms, heads and tails move in the vertex shader. */
'use strict';
window.Life = (() => {
  let SEE = 270, NEAR = 30; const BACK = -45, MOVE = 95, CAP = 14, DIR = 'assets/life_data.js';
  const kinds = {}, groups = new Map(), time = { value: 0 };
  let root = null, blobs = null, birds = null, ready = false;

  /* ---------- unpacking ---------- */
  /* zlib stream to bytes; small and synchronous, so old browsers work too */
  function inflate(src, size) {
    const out = new Uint8Array(size); let ip = 2, op = 0, bits = 0, n = 0;
    const take = k => { while (n < k) { bits |= src[ip++] << n; n += 8; } const v = bits & ((1 << k) - 1); bits >>>= k; n -= k; return v; };
    const tree = L => { const c = new Uint16Array(16), o = new Uint16Array(16), s = new Uint16Array(L.length); for (const l of L) c[l]++; c[0] = 0; for (let i = 1; i < 16; i++) o[i] = o[i - 1] + c[i - 1]; L.forEach((l, i) => { if (l) s[o[l]++] = i; }); return { c, s }; };
    const sym = t => { let code = 0, first = 0, at = 0; for (let l = 1; l < 16; l++) { code |= take(1); const c = t.c[l]; if (code - c < first) return t.s[at + code - first]; at += c; first = (first + c) << 1; code <<= 1; } throw new Error('life_data is damaged'); };
    const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], LX = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
    const DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], OR = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    for (let last = 0; !last;) {
      last = take(1); const type = take(2);
      if (!type) { bits = n = 0; const len = src[ip] | src[ip + 1] << 8; ip += 4; out.set(src.subarray(ip, ip + len), op); ip += len; op += len; continue; }
      let lt, dt;
      if (type === 1) { lt = tree(Array.from({ length: 288 }, (_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)); dt = tree(Array(30).fill(5)); }
      else {
        const hl = take(5) + 257, hd = take(5) + 1, hc = take(4) + 4, cl = Array(19).fill(0); for (let i = 0; i < hc; i++) cl[OR[i]] = take(3);
        const ct = tree(cl), L = []; while (L.length < hl + hd) { const s = sym(ct); if (s < 16) L.push(s); else { const v = s === 16 ? L[L.length - 1] : 0; let r = s === 16 ? 3 + take(2) : s === 17 ? 3 + take(3) : 11 + take(7); while (r--) L.push(v); } }
        lt = tree(L.slice(0, hl)); dt = tree(L.slice(hl));
      }
      for (;;) { const s = sym(lt); if (s < 256) out[op++] = s; else if (s === 256) break; else { let len = LB[s - 257] + take(LX[s - 257]); const d = sym(dt), dist = DB[d] + take(d < 2 ? 0 : (d >> 1) - 1); while (len--) { out[op] = out[op - dist]; op++; } } }
    }
    return out;
  }
  function unpack(d) {
    const bin = atob(d.geo), src = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) src[i] = bin.charCodeAt(i);
    const nv = d.v, raw = inflate(src, (nv * 5 + d.t + d.l) * 2 + nv * 10); let at = 0;
    const words = (rows, cols) => { const n = rows * cols, o = new Uint16Array(n); for (let c = 0, q = 0; c < cols; c++) { let v = 0; for (let r = 0; r < rows; r++, q++) { const z = (raw[at + q] | raw[at + n + q] << 8); v = v + (z >> 1 ^ -(z & 1)) | 0; o[r * cols + c] = v; } } at += n * 2; return o; };
    const bytes = (rows, cols, o, full) => { for (let c = 0; c < cols; c++) { let v = 0; for (let r = 0; r < rows; r++) { v = (v + raw[at++]) & 255; o[r * 4 + c] = (v << 24 >> 24) * 127 / full; } } return o; };
    const q = words(nv, 3), uv = words(nv, 2), idx = new Uint16Array(d.t); for (let i = 0, top = 0; i < d.t; i++) { const x = top - (raw[at + i] | raw[at + d.t + i] << 8); idx[i] = x; if (x >= top) top = x + 1; } at += d.t * 2;
    const far = words(d.l, 1), P = new Float32Array(nv * 3), U = new Float32Array(nv * 2), k = d.sz / 4095;
    for (let i = 0; i < nv * 3; i++) P[i] = q[i] * k + d.lo[i % 3]; for (let i = 0; i < nv * 2; i++) U[i] = uv[i] / 2047;
    const N = new Int8Array(nv * 4), W = new Int8Array(nv * 4), S = new Int8Array(nv * 4); bytes(nv, 3, N, 40); bytes(nv, 4, W, 31); bytes(nv, 3, S, 31);
    const mk = ix => { const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setAttribute('normal', nor); g.setAttribute('uv', tex); g.setAttribute('aW', wgt); g.setAttribute('aS', sid); g.setIndex(new THREE.BufferAttribute(ix, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 4); return g; };
    const pos = new THREE.BufferAttribute(P, 3), nor = new THREE.BufferAttribute(N, 4, true), tex = new THREE.BufferAttribute(U, 2), wgt = new THREE.BufferAttribute(W, 4, true), sid = new THREE.BufferAttribute(S, 4, true);
    return [mk(idx), mk(far)];
  }

  /* ---------- movement in the vertex shader ---------- */
  const HEAD = `
    attribute vec4 aW,aS; attribute vec4 iA; attribute float iB;
    uniform vec4 uHip,uKnee,uArm,uNeck; uniform float uT;
    void lRot(inout vec2 p,inout vec2 n,vec2 c,float a){float s=sin(a),k=cos(a);mat2 m=mat2(k,s,-s,k);p=m*(p-c)+c;n=m*n;}
    /* aW: head, leg, shin, arm or tail; aS: side, hind leg, bare skin; iA: step phase, walk, head yaw, head pitch; iB: random */
    void lifePose(inout vec3 p,inout vec3 n){
      float sd=aS.x,hi=aS.y,ph=iA.x+hi*3.14159,act=uArm.w,ph2=ph+(sd<0.?3.14159:0.);
      vec2 kn=mix(uKnee.xy,uKnee.zw,hi),hp=vec2(uHip.x,mix(uHip.y,uHip.z,hi));
      lRot(p.yz,n.yz,kn,-aW.z*iA.y*uHip.w*(.12+1.45*max(0.,cos(ph2))));
      lRot(p.yz,n.yz,hp,aW.y*iA.y*uHip.w*sin(ph)*sd);
      if(act>3.5&&act<4.5){ float w=aW.w; lRot(p.xy,n.xy,vec2(0.,uNeck.z),w*w*(.42*sin(uT*2.1+iB*30.)*smoothstep(-.3,.5,sin(uT*.37+iB*50.))+.06*sin(uT*.9+iB*9.))); }
      else if(act>.5&&act<1.5) lRot(p.xy,n.xy,uArm.xy,aW.w*(.12+.38*sin(uT*7.+iB*20.)*smoothstep(-.6,.1,sin(uT*.8+iB*11.))));
      else if(act>2.5&&act<3.5) lRot(p.yz,n.yz,uArm.xy,aW.w*.95*smoothstep(.55,.9,sin(uT*.5+iB*40.)));
      else lRot(p.yz,n.yz,uArm.xy,aW.w*(-uArm.z*iA.y*sin(ph)*sd+.025*sin(uT*1.1+iB*17.)));
      lRot(p.yz,n.yz,uNeck.xy,aW.x*(iA.w+.02*sin(uT*.8+iB*31.)));
      { vec2 q=p.zx,m=n.zx; lRot(q,m,vec2(uNeck.y,0.),aW.x*iA.z); p.zx=q; n.zx=m; }
      p.x+=sin(uT*.6+iB*25.)*.007*max(0.,p.y-.3)*(act<2.5?1.:.2);
      p.y+=iA.y*.016*abs(cos(ph))*step(act,3.);
    }
  `;
  let weave = null; // fine grain shared by cloth, wool and fur; it fades out with distance through its mipmaps
  const makeWeave = () => { const n = 128, b = new Uint8Array(n * n * 4); for (let y = 0, q = 0; y < n; y++) for (let x = 0; x < n; x++, q += 4) for (let c = 0; c < 4; c++) b[q + c] = 255 * clamp(.5 + .9 * (noise(x / 2 + c * 64, y / 2, 64, 64) - .5) + .5 * (noise(x / 6.4, y / 6.4 + c * 20, 20, 20) - .5), 0, 1); return dataTex(n, false, b); };
  const pose = u => sh => {
    Object.assign(sh.uniforms, u);
    if (u.uW) sh.fragmentShader = 'uniform sampler2D uW;varying float vHd;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nvec4 wv=texture2D(uW,vMapUv*22.)-.5;float wk=1.-.65*vHd;diffuseColor.rgb*=1.+wv.a*.30*wk;').replace('#include <color_fragment>', 'diffuseColor.rgb*=mix(vColor,vec3(1.),vHd);')
      .replace('#include <normal_fragment_maps>', 'normal=normalize(normal+wv.xyz*.55*wk);');
    sh.vertexShader = (u.uW ? 'varying float vHd;' : '') + HEAD + sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvec3 lP=position,lN=normal.xyz;lifePose(lP,lN);' + (u.uW ? 'vHd=uArm.w<3.5?max(aW.x,aS.z):0.;' : ''))
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=lN;').replace('#include <begin_vertex>', 'vec3 transformed=lP;');
  };
  function kind(name) {
    const k = kinds[name]; if (!k || k.mesh) return k; const d = k.d, m = d.meta, a = v => v || [0, 0];
    const person = m.kind !== 'animal', u = { uT: time, uHip: { value: new THREE.Vector4(m.hip[0], m.hip[1], m.hip[2] || 0, m.amp || 0) }, uKnee: { value: new THREE.Vector4(m.knee[0], m.knee[1], m.knee[2] || 0, m.knee[3] || 0) }, uArm: { value: new THREE.Vector4(a(m.sh)[0], a(m.sh)[1], m.arm || 0, m.act) }, uNeck: { value: new THREE.Vector4(m.neck[0], m.neck[1], a(m.tail)[0], a(m.tail)[1]) } };
    const t = new THREE.Texture(k.img); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; t.needsUpdate = true;
    const mt = new THREE.MeshStandardMaterial({ map: t, roughness: .9, metalness: 0 }); mt.onBeforeCompile = pose(Object.assign({ uW: { value: weave } }, u)); mt.customProgramCacheKey = () => 'life';
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); dm.onBeforeCompile = pose(u); dm.customProgramCacheKey = () => 'lifeDepth';
    k.mat = mt; k.person = person; k.mesh = unpack(d).map(g => {
      g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(CAP), 1).setUsage(THREE.DynamicDrawUsage));
      const o = new THREE.InstancedMesh(g, mt, CAP); o.instanceMatrix.setUsage(THREE.DynamicDrawUsage); o.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3).fill(1), 3); o.instanceColor.setUsage(THREE.DynamicDrawUsage);
      o.customDepthMaterial = dm; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.count = 0; o.visible = false; root.add(o); return o;
    }); d.geo = d.tex = null; return k;
  }

  /* ---------- soaring birds ---------- */
  function birdGeometry() { // body and wings are smooth lofts, feather fingers at the wing tips
    const P = [], I = [], sheet = (nu, nv, f, flip) => { const b = P.length / 3; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) P.push(...f(i / nu, j / nv)); for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = b + i * (nv + 1) + j, c = a + nv + 1; flip ? I.push(a, c, a + 1, a + 1, c, c + 1) : I.push(a, a + 1, c, a + 1, c + 1, c); } };
    const R = t => .001 + .13 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.02 + .02) ** .8), .8);
    sheet(18, 14, (t, a) => { const r = R(t), w = 1 + 1.2 * sstep(.75, 1, t), h = 1 - .8 * sstep(.7, 1, t); return [Math.cos(a * TAU) * r * w, Math.sin(a * TAU) * r * h, -.52 + t * 1.1]; });
    const chord = x => (.42 - .12 * x + .10 * Math.sin(x * 3)) * (1 - .25 * sstep(.7, 1, x)), lead = x => -.22 - .16 * Math.sin(x * 2.6) + .16 * x * x, lift = x => .10 * x + .10 * x * x;
    for (const s of [-1, 1]) {
      sheet(16, 10, (x, v) => { const c = chord(x * .72), a = v * TAU, th = .030 * (1 - x * .7); return [s * (.05 + x * .80), lift(x * .72) + Math.sin(a) * th * (Math.cos(a) * -.4 + .6), lead(x * .72) + c * (.5 + .5 * Math.cos(a))]; }, s < 0);
      for (let f = 0; f < 6; f++) sheet(7, 6, (t, v) => { const a = v * TAU, w = .036 * Math.sqrt(1 - t * t * .96), sp = -.5 + f * .27, l = .50 - .05 * Math.abs(f - 1.6), x = .80 + t * l * Math.cos(sp) + .02, z = lead(.72) + .03 + f * .056 + t * l * Math.sin(sp) * .8; return [s * x, lift(.72) + .13 * t * t + .05 * t + Math.sin(a) * .007, z + Math.cos(a) * w]; }, s < 0);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
  }
  function makeBirds() {
    const m = new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: .9, side: THREE.DoubleSide });
    m.onBeforeCompile = sh => { sh.uniforms.uT = time; sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=position; float bq=instanceMatrix[3][0]*.07; transformed.y+=abs(position.x)*abs(position.x)*.16*(sin(uT*7.+bq)*smoothstep(.75,.95,sin(uT*.31+bq*3.))+.25*sin(uT*.7+bq));'); };
    birds = new THREE.InstancedMesh(birdGeometry(), m, 6); birds.instanceMatrix.setUsage(THREE.DynamicDrawUsage); birds.frustumCulled = false; root.add(birds);
  }
  function makeBlobs() { // soft contact shadow under every figure
    const t = canvasTex(64, 64, (c, w) => { const g = c.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(.45, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, w, w); });
    const g = new THREE.PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2);
    blobs = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ map: t, color: 0x0c0906, transparent: true, opacity: .5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 48); blobs.instanceMatrix.setUsage(THREE.DynamicDrawUsage); blobs.frustumCulled = false; blobs.renderOrder = 1; blobs.count = 0; root.add(blobs);
  }

  /* ---------- who stands where ---------- */
  const SET = [
    { men: ['ladakhi_man'], women: ['ladakhi_woman'], herder: 'shepherd', sit: ['sit_ladakhi'], cook: 'ladakhi_woman', child: 'child', big: 'yak', extra: ['monk', 'monk', 'trekker'], goats: 1 },
    { men: ['winter_man'], women: ['winter_woman'], herder: 'shepherd', sit: ['sit_ladakhi'], cook: 'winter_woman', child: 'child', big: 'yak', extra: ['monk', 'trekker', 'winter_man'], goats: 1 },
    { men: ['lungi_man'], women: ['sari_woman'], herder: 'lungi_man', sit: ['sit_lungi'], cook: 'lungi_man', child: 'child_plain', big: 'cow', extra: ['trekker', 'sari_woman'], goats: 0, dog: 1 },
    { men: ['thar_man'], women: ['thar_woman'], herder: 'thar_man', sit: ['sit_thar'], cook: 'thar_man', child: 'child_plain', big: 'camel', extra: ['thar_woman', 'thar_woman'], goats: 1 }
  ];
  const LEN = { goat: .55, cow: 1.1, yak: 1.25, camel: 1.5, dog: .5, tea_stall: .95 }, WID = { goat: .2, cow: .35, yak: .4, camel: .4, dog: .15, tea_stall: .45 };
  const shade = (i, c) => { const w = hash(i, c + 9), v = .52 + .48 * w; return w < .2 ? [.34, .28, .25] : [v, v * (.90 + .1 * hash(i, 3)), v * (.80 + .2 * hash(i, 4))]; }; // coat colours of goats
  /* yaw: 0 along the road, positive turns towards the rock wall; face(u, k): towards the road, and with k > 0 also towards riders coming up */
  function plan(world, s0) {
    const R = SET[Math.max(0, ROUTES.indexOf(world.route))], sd = world.route.seed + 400, c = Math.round(s0 / 60), h = i => hash(c * 31 + i, sd), out = [];
    const put = (k, s, u, yaw, o) => out.push(Object.assign({ k, s, u, yaw, seed: hash(out.length * 7 + c * 53, sd + 5) }, o)), toRoad = u => u > 0 ? -Math.PI / 2 : Math.PI / 2, face = (u, k) => toRoad(u) * (1 + k);
    const pick = (a, i) => a[h(i) * a.length | 0], walk = (k, s, side, dir, o) => put(k, s, side * 5.38, dir > 0 ? 0 : Math.PI, Object.assign({ walk: dir, sp: 1.02 + .25 * h(out.length + 60) }, o));
    const site = window.Buildings && Buildings.siteAt ? Buildings.siteAt(world, s0 + 30, 34) : null;
    if (site && site.village) { // a few people along the houses
      const m = (site.a + site.b) / 2, z = Math.round(m), H = i => hash(z + i, sd), flip = H(1) < .5 ? 1 : -1, L = -5.65, G = 5.45, all = [];
      const at = (k, s, u, yaw, o) => all.push(Object.assign({ k, s, u, yaw, seed: hash(all.length * 7 + z, sd + 5) }, o)), go = (k, s, side, dir) => at(k, s, side * 5.38, dir > 0 ? 0 : Math.PI, { walk: dir, sp: 1.02 + .25 * H(all.length + 60) });
      for (const it of site.items) if (it[0] === 'tea' || it[0] === 'shop') { const d = it[2], u = d < 0 ? -5.85 : 5.5; at(R.sit[0], it[1] - .85, u, face(u, -.5), { still: 1 }); if (it[0] === 'tea') at(R.sit[0], it[1] + .85, u, face(u, .5), { still: 1 }); if (it[0] === 'tea') at(R.cook, it[1] + 2.1, u, face(u, .3)); }
      at(R.child, m - 8.4, L, face(L, .35)); at(R.women[0], m - 7.5, L - .15, face(L, .2)); at(R.men[0], m - 1, G, face(G, -.6)); at(R.women[0], m - .1, G + .05, face(G, .75)); // two people talking
      go(R.extra[0], m + 6, flip, -1); go(R.men[0], m + 13, -flip, -1); go(R.women[0], m - 26, flip, 1); go(R.extra[1], m + 31, flip, -1);
      at(R.big, m + 5, -5.72, 2.95, { graze: 1, size: .95 }); at(R.men[0], m + 7.4, -5.6, face(-1, .4)); if (R.goats) for (let i = 0; i < 4; i++) at('goat', m + 9.5 + i * 1.5, G + .35 * H(30 + i), H(40 + i) * TAU, { graze: H(50 + i) < .6, col: shade(i, z), size: i === 3 ? .62 : .9 }); if (R.dog) { at('dog', m - 4, L, 1.2); at('dog', m + 11, G, 2.6); }
      at(R.child, m + 20, G, face(G, .35)); at(R.women[0], m + 25, L, face(L, .3)); at(R.herder, m - 20, G, face(G, .3));
      return all.filter(f => f.s >= s0 && f.s < s0 + 60 && f.s > site.a - 12 && f.s < site.b + 12);
    }
    if (site || c % 2 === 0 || h(11) > .52 || s0 < 60) return out; // about one group in 250 m
    const s = s0 + 16 + h(12) * 26, side = h(13) < .5 ? -1 : 1, t = h(14), dir = h(15) < .5 ? 1 : -1, tint = i => shade(i, c);
    if (t < .24 && R.goats) { // goats with their herder
      const n = 5 + (h(16) * 4 | 0); put(R.herder, s, side * 5.55, face(side, .2), { still: 1 });
      for (let i = 0; i < n; i++) put('goat', s + (i % 2 ? 1 : -1) * (1.5 + (i >> 1) * 1.25 + h(20 + i) * .5), side * (5.45 + 1.25 * h(30 + i)), h(40 + i) * TAU, { graze: h(50 + i) < .7, col: tint(i), size: i > n - 3 && n > 5 ? .62 : .88 + .2 * h(70 + i) });
    } else if (t < .44) { // big animals
      put(R.big, s, side * 6.0, (h(17) < .5 ? 0 : Math.PI) + (h(18) - .5) * .5, { graze: h(19) < .7, size: .95 + .1 * h(20) }); if (h(21) < .6) put(R.big, s + 3.6 + h(22), side * 6.1, (h(23) < .5 ? 0 : Math.PI) + (h(24) - .5) * .5, { graze: h(25) < .6, size: .82 + .1 * h(26), col: R.big === 'yak' ? [1.25, 1.05, .9] : [.85, .72, .6] });
      put(pick(R.men, 27), s - 2.6, side * 5.6, face(side, .3)); if (R.dog) put('dog', s - 4, side * 5.7, h(28) * 6);
    } else if (t < .60) { // tea stall
      const S = 6.35 * side, f = toRoad(side); put('tea_stall', s, S, f, { still: 1 }); put(R.cook, s + 1.45, side * 6.3, face(side, .3)); put(R.sit[0], s - 2.0, side * 5.85, face(side, .5), { still: 1 }); put(R.sit[0], s - 3.35, side * 5.95, face(side, -.4), { still: 1 }); if (R.dog) put('dog', s + 3, side * 5.8, h(29) * 6);
    } else if (t < .74) { put(R.child, s, side * 5.6, face(side, .4)); put(R.women[0], s + 1.0, side * 5.85, face(side, .25)); }
    else if (t < .88) { walk(pick(R.extra, 30), s, side, dir); if (h(31) < .55) walk(R.extra[0], s + 1.35, side, dir); }
    else { walk(R.men[0], s, side, dir); walk(R.women[0], s + 1.5, side, dir); }
    return out;
  }
  function place(world, grp, s0) { if (!ready) return; const items = plan(world, s0); if (items.length) groups.set(grp, { world, items, set: false }); }
  function drop(grp) { groups.delete(grp); }

  /* Fits a group to what else stands there: rocks, posts, parapets and milestones of the finished chunks */
  const M = new THREE.Matrix4(), M2 = new THREE.Matrix4(), v = new THREE.Vector3(), v2 = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), pt = { x: 0, z: 0 };
  function obstacles(world, s) {
    const L = []; for (let c = Math.floor((s - 25) / 60); c <= Math.floor((s + 25) / 60); c++) { const g = world.chunks.get(c); if (!g) continue; g.updateMatrixWorld(true);
      g.traverse(o => { if (!o.isMesh || !o.castShadow || o.material === world.mat) return; const G = o.geometry; if (!G.boundingBox) G.computeBoundingBox(); const b = G.boundingBox, sz = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
        for (let i = 0, n = o.isInstancedMesh ? o.count : 1; i < n; i++) { M.copy(o.matrixWorld); if (o.isInstancedMesh) { o.getMatrixAt(i, M2); M.multiply(M2); } const k = M.getMaxScaleOnAxis(); if (sz * k > 5 || (b.max.y - b.min.y) * k < .16) continue; L.push([M.clone().invert(), b, k]); } }); }
    return L;
  }
  function clear(L, x, y, z) { let d = 9; for (const [im, b, k] of L) { v.set(x, y, z).applyMatrix4(im); const dx = Math.max(b.min.x - v.x, 0, v.x - b.max.x), dz = Math.max(b.min.z - v.z, 0, v.z - b.max.z); d = Math.min(d, Math.hypot(dx, dz) * k); } return d; }
  function settle(g) {
    const w = g.world, L = obstacles(w, g.items[0].s), at = (s, u) => { w.road.at(s, u, pt); return clear(L, pt.x, w.road.y(s), pt.z); }; g.set = true;
    for (const f of g.items) {
      if (f.walk) { let a = f.s, b = f.s; if (at(f.s, f.u) < .24) for (let k = 1; k < 12; k++) { if (at(f.s + k * .5, f.u) >= .24) { f.s += k * .5; break; } } a = b = f.s; while (a > f.s - 16 && a > 8 && at(a - .4, f.u) > .22) a -= .4; while (b < f.s + 16 && at(b + .4, f.u) > .22) b += .4; f.a = a; f.b = b; if (b - a < 4) { f.walk = 0; f.yaw += f.u > 0 ? 1.2 : -1.2; } }
      else { const r = WID[f.k] || .28, len = LEN[f.k] || 0; let best = -9, bs = f.s, bu = f.u;
        for (let k = 0; k < 15; k++) { const ds = (k % 2 ? 1 : -1) * (k + 1 >> 1) * .35, s = f.s + ds, u = clamp(f.u + (k % 3 - 1) * .12 * (k > 0), -6.6, 6.8); let c = at(s, u) - r; if (len) c = Math.min(c, at(s + len * Math.cos(f.yaw) * .8, u + len * Math.sin(f.yaw) * .8) - r, at(s - len * Math.cos(f.yaw) * .8, u - len * Math.sin(f.yaw) * .8) - r); for (const o of g.items) if (o !== f && o.done) { const lo = (LEN[o.k] || .3) + (len || .3); c = Math.min(c, Math.max(Math.abs(o.s - s) - lo * .72, Math.abs(o.u - u) - .6)); } c = Math.min(c, .12) - Math.abs(ds) * .02; if (c > best) { best = c; bs = s; bu = u; } }
        f.s = bs; f.u = bu; }
      f.done = true; stand(w, f);
    }
  }
  function stand(w, f) { // world position, and pitch for animals on a slope
    w.road.at(f.s, f.u, pt); f.x = pt.x; f.z = pt.z; f.y = w.ground(f.s, f.u) - .015; const th = -w.road.th(f.s); f.dir = th - f.yaw; f.tilt = 0;
    const l = LEN[f.k]; if (l) { const c = Math.cos(f.yaw) * l * .6, n = Math.sin(f.yaw) * l * .6, a = w.ground(f.s + c, f.u + n), b = w.ground(f.s - c, f.u - n); f.y = (a + b) / 2 - .015; f.tilt = Math.atan((a - b) / (l * 1.2)); }
  }

  /* ---------- each frame ---------- */
  const DYE = [[1, 1, 1], [1.3, .92, .68], [.72, .92, .8], [1.25, 1.12, 1], [.85, .72, .8]]; // clothes only: the head keeps its own colours
  const YAW = { thar_woman: .2, tea_stall: 0, goat: .8, cow: .7, yak: .55, camel: .7, dog: .9 }, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), col = new THREE.Color(), scl = new THREE.Vector3(), list = [];
  function update(dt, P, world, clock) {
    if (!ready) return; if (!root.parent) world.scene.add(root); time.value = clock % 3600;
    const env = world.geo.postMat.envMapIntensity * 1.25; world.road.at(P.s, P.u, pt); const px = pt.x, pz = pt.z; list.length = 0;
    for (const n in kinds) if (kinds[n].mesh) for (const o of kinds[n].mesh) o.count = 0;
    for (const g of groups.values()) { if (g.world !== world) continue; const d0 = g.items[0].s - P.s; if (d0 > SEE + 20 || d0 < BACK - 30) continue; if (!g.set) settle(g); for (const f of g.items) { f.d = f.s - P.s; if (f.d < SEE && f.d > BACK) list.push(f); } }
    list.sort((a, b) => Math.abs(a.d) - Math.abs(b.d)); let nb = 0;
    for (const f of list) {
      const k = kind(f.k); if (!k) continue; const near = Math.abs(f.d) < NEAR ? 0 : 1, o = k.mesh[near], i = o.count; if (i >= CAP) continue;
      if (Math.abs(f.d) < MOVE) move(world, f, k, dt, px, pz, clock);
      e.set(f.tilt || 0, f.dir, 0); q.setFromEuler(e); const z = f.size || 1; M.compose(v.set(f.x, f.y, f.z), q, scl.set(z, z, z)); o.setMatrixAt(i, M); const c = f.col; if (c) col.setRGB(c[0], c[1], c[2]); else { const t = !k.person || f.k === 'monk' || f.k === 'tea_stall' ? DYE[0] : DYE[f.seed * 997 % DYE.length | 0]; col.setRGB(t[0], t[1], t[2]); } o.setColorAt(i, col);
      const A = o.geometry.attributes; A.iA.setXYZW(i, f.ph || 0, f.go || 0, f.look || 0, f.nod || 0); A.iB.setX(i, f.seed); o.count++;
      if (nb < 48) { const l = LEN[f.k], wd = WID[f.k]; M.compose(v.set(f.x, f.y + .03, f.z), q, scl.set((l ? wd * 3.2 : .85) * z, 1, (l ? l * 2.1 : .85) * z)); blobs.setMatrixAt(nb++, M); }
    }
    blobs.count = nb; blobs.visible = nb > 0; blobs.instanceMatrix.needsUpdate = true;
    for (const n in kinds) { const k = kinds[n]; if (!k.mesh) continue; k.mat.envMapIntensity = env; k.mesh.forEach((o, i) => { o.visible = o.count > 0; if (!o.visible) return; o.castShadow = !i; o.instanceMatrix.needsUpdate = o.instanceColor.needsUpdate = o.geometry.attributes.iA.needsUpdate = o.geometry.attributes.iB.needsUpdate = true; }); }
    fly(world, P, clock);
  }
  function move(world, f, k, dt, px, pz, clock) {
    if (f.walk) { // walk to the end of the free stretch, turn, walk back
      if (f.ph === undefined) f.ph = f.seed * TAU; const want = f.walk > 0 ? 0 : Math.PI, turn = wrap(want - f.yaw), sp = f.sp * (Math.abs(turn) > .3 ? .15 : 1); f.yaw += clamp(turn, -1, 1) * Math.min(1, dt * 3.2); f.go = damp(f.go === undefined ? 1 : f.go, sp > .5 ? 1 : .35, 5, dt);
      f.s += f.walk * sp * dt; if (f.s > f.b) f.walk = -1; if (f.s < f.a) f.walk = 1; f.ph = (f.ph + sp * dt * 4.6) % TAU; stand(world, f);
    }
    const dx = px - f.x, dz = pz - f.z, d = Math.hypot(dx, dz), max = YAW[f.k] === undefined ? 1.05 : YAW[f.k], rel = wrap(Math.atan2(-dx, -dz) - f.dir), near = d < 34 && Math.abs(rel) < 2.3; let look = near ? clamp(rel, -max, max) : .5 * max * Math.sin(clock * .23 + f.seed * 40) * (k.person ? 1 : .5), nod = 0;
    if (f.graze) { const g = sstep(-.55, -.2, Math.sin(clock * .21 + f.seed * 60)); if (!(near && f.seed > .55)) { nod = -k.d.meta.graze * g; look *= 1 - g * .8; } }
    f.look = damp(f.look === undefined ? look : f.look, look, 3, dt); f.nod = damp(f.nod === undefined ? nod : f.nod, nod, 1.6, dt);
  }
  function fly(world, P, clock) { // a loose circle of birds every 600 m, out over the valley
    const c = Math.round((P.s + 120) / 600), s = Math.max(60, c * 600 + 200 * (hash(c, 3) - .5)), n = world.route.name === 'Western Ghats' ? 6 : 4; world.road.at(s, -45, pt); const y = world.road.y(s) + 34 + 16 * hash(c, 7);
    for (let i = 0; i < n; i++) { const r = 16 + 7 * i + 4 * Math.sin(clock * .05 + i), a = clock * (4.2 / r) * (i % 3 ? 1 : -1) + i * 1.9, w = i % 3 ? 1 : -1; e.set(.03, -a + (w > 0 ? Math.PI : 0), w * .32); q.setFromEuler(e); const z = 1.15 + .3 * hash(i, c); M.compose(v.set(pt.x + Math.cos(a) * r, y + i * 3.1 + 2 * Math.sin(clock * .13 + i * 2), pt.z + Math.sin(a) * r), q, scl.set(z, z, z)); birds.setMatrixAt(i, M); }
    birds.count = n; birds.instanceMatrix.needsUpdate = true;
  }

  /* ---------- start ---------- */
  async function load() {
    if (!window.LIFE_DATA) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = DIR; s.onload = ok; s.onerror = () => bad(new Error('missing ' + DIR)); document.head.appendChild(s); });
    root = new THREE.Group(); weave = makeWeave(); makeBlobs(); makeBirds();
    await Promise.all(Object.keys(LIFE_DATA).map(n => new Promise((ok, bad) => { const d = LIFE_DATA[n], i = Object.assign(new Image(), { crossOrigin: "anonymous" }); i.onload = () => { kinds[n] = { d, img: i }; ok(); }; i.onerror = () => bad(new Error('texture of ' + n)); i.src = 'data:image/webp;base64,' + d.tex; })));
    window.LIFE_DATA = null; ready = true;
  }
  return { load, place, drop, update, reach(see, near) { SEE = see; NEAR = near; }, _kinds: kinds, _kind: kind, _groups: groups, _plan: plan, _put(f) { return f; } };
})();
