/* World: road maths, scanned ground materials, terrain chunks, props. Units are metres.
   Road coordinates: s = distance along the centre line, u = metres to the right of it.
   Scans (assets/ground_*) are Poly Haven CC0 textures and models. */
'use strict';
/* ---------- routes ----------
   look: scan used for each layer (A main cliff, B second cliff, G loose ground, P packed or paved road, C cover)
   and the average colour that layer should have; slope = [amount, from, to] cover lying on flat faces */
const ROUTES = [
  { name: 'Ladakh', place: 'Indus gorge, 3,500 m', seed: 11, bend: 1, wall: 20, wallVar: 16, river: 13, water: 0x2f8fa3,
    rock: [1.02, .80, .57], rock2: [1.05, .62, .34], ground: [.90, .71, .51], road: [.98, .80, .60], far: [.86, .68, .50],
    range: 0x8d7a6c, haze: 0xb9c4cf, zen: 0x1b4f96, snow: 0, grass: 0, paved: 0, flags: 1, plants: 'scrub', snowline: .55,
    look: { sat: .8, A: 'cliffA', B: 'cliffB', G: 'dirt', P: 'pack', C: 'scree', cA: 0xa98a66, cB: 0x9c7048, cG: 0x988470, cP: 0xb59d80, cC: 0x97897a, slope: [0, .6, .8], stone: 0xd2b594, dry: [.95, .80, .52, .8] } },
  { name: 'Spiti', place: 'Winter road, 3,800 m', seed: 47, bend: 1.15, wall: 24, wallVar: 18, river: 15, water: 0x3f7f98,
    rock: [.74, .74, .78], rock2: [.62, .56, .54], ground: [.72, .70, .70], road: [.70, .66, .63], far: [.80, .82, .88],
    range: 0x8b97a8, haze: 0xc9d6e2, zen: 0x2a62a8, snow: 1, grass: 0, paved: 0, flags: 1, plants: 'scrub', snowline: .15,
    look: { sat: .32, A: 'cliffA', B: 'cliffC', G: 'scree', P: 'pack', C: 'snow', cA: 0x8b8580, cB: 0x857263, cG: 0x7d756f, cP: 0x8f857b, cC: 0xe6ebf2, slope: [1, .5, .74], stone: 0xb0aba8, dry: [.80, .70, .52, .8] } },
  { name: 'Western Ghats', place: 'Monsoon hill road', seed: 83, bend: 1.3, wall: 9, wallVar: 9, river: 14, water: 0x5f8064,
    rock: [.62, .47, .36], rock2: [.70, .38, .24], ground: [.50, .47, .33], road: [.47, .48, .50], far: [.34, .50, .24],
    range: 0x5d7f6a, haze: 0xc3d3d2, zen: 0x5486ad, snow: 0, grass: 1, paved: 1, flags: 0, plants: 'tree', snowline: 9,
    look: { sat: .75, A: 'cliffB', B: 'cliffA', G: 'dirt', P: 'asphalt', C: 'grass', cA: 0x84624b, cB: 0x776a58, cG: 0x7d6248, cP: 0x5b5b5c, cC: 0x65713f, slope: [1, .56, .82], stone: 0x9a8f7e, dry: [1, 1, 1, 0] } },
  { name: 'Thar', place: 'Near Jaisalmer', seed: 131, bend: .6, wall: 5, wallVar: 8, river: 7, water: 0,
    rock: [1.12, .80, .45], rock2: [1.1, .62, .30], ground: [1.10, .84, .53], road: [.56, .54, .52], far: [1.12, .85, .53],
    range: 0xc09a68, haze: 0xe6d3b0, zen: 0x3f7fbe, snow: 0, grass: 0, paved: 1, flags: 0, plants: 'scrub', snowline: 9,
    look: { sat: .85, sand: 1, A: 'cliffA', B: 'cliffB', G: 'dirt', P: 'asphalt', C: 'pack', cA: 0xc79c62, cB: 0xb87f45, cG: 0xb8915f, cP: 0x686462, cC: 0xc9a67a, slope: [1, .62, .86], stone: 0xe0bd88, dry: [.92, .84, .55, .6] } }
];

/* ---------- centre line ---------- */
class Road {
  constructor(route) {
    this.r = route; this.X = [0]; this.Z = [0];
    const p = i => hash(route.seed, i * 13) * TAU;
    // Heading is a bounded sum of sines, so the road never crosses itself.
    this.w = [[.42, 210, p(1)], [.26, 83, p(2)], [.11, 41, p(3)]].map(a => [a[0] * route.bend, a[1], a[2]]);
    this.e = [[9, 300, p(4)], [2.6, 95, p(5)], [.5, 34, p(6)]];
  }
  th(s) { let t = 0; for (const w of this.w) t += w[0] * Math.sin(s / w[1] + w[2]); return t; }
  k(s) { let t = 0; for (const w of this.w) t += w[0] / w[1] * Math.cos(s / w[1] + w[2]); return t; }
  y(s) { let t = 0; for (const w of this.e) t += w[0] * Math.sin(s / w[1] + w[2]); return t; }
  slope(s) { return (this.y(s + .7) - this.y(s - .7)) / 1.4; }
  slowY(s) { const w = this.e[0]; return w[0] * Math.sin(s / w[1] + w[2]); }
  grow(n) { const X = this.X, Z = this.Z; for (let i = X.length; i <= n; i++) { const t = this.th(i - .5); X.push(X[i - 1] + Math.sin(t)); Z.push(Z[i - 1] - Math.cos(t)); } }
  /* world x,z of (s,u): the first 20 m go along the road normal, the rest along world x, so the mesh never folds */
  at(s, u, out) {
    if (s < 0) s = 0;
    const i = Math.floor(s), f = s - i; if (i + 2 >= this.X.length) this.grow(i + 400);
    const t = this.th(s), n = clamp(u, -20, 20), far = u - n;
    out.x = lerp(this.X[i], this.X[i + 1], f) + Math.cos(t) * n + far;
    out.z = lerp(this.Z[i], this.Z[i + 1], f) + Math.sin(t) * n;
    return out;
  }
}

/* ---------- scans ---------- */
const GROUND_TEX = ['cliffA', 'cliffB', 'cliffC', 'dirt', 'scree', 'pack', 'asphalt', 'snow', 'grass', 'stone', 'rocks'];
window.Ground = {
  img: {}, aniso: 8,
  async load(renderer) {
    this.aniso = Math.min(matchMedia('(pointer:coarse)').matches ? 4 : 8, renderer.capabilities.getMaxAnisotropy());
    const files = ['plants', 'tree']; for (const k of GROUND_TEX) files.push(k + '_c', k + '_n');
    const script = new Promise((ok, no) => { const e = document.createElement('script'); e.src = 'assets/ground_models.js'; e.onload = ok; e.onerror = () => no(new Error('ground_models.js did not load')); document.head.appendChild(e); });
    await Promise.all([script, ...files.map(f => new THREE.ImageLoader().loadAsync('assets/ground_' + f + '.webp').then(i => { this.img[f] = i; }))]);
    this.height = {}; for (const k in GROUND_DATA.height) this.height[k] = this.bytes(GROUND_DATA.height[k]);
  },
  bytes(b64) { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < a.length; i++) a[i] = s.charCodeAt(i); return a; },
  texture(name, colour, flip) {
    const t = new THREE.Texture(this.img[name]); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso; t.flipY = flip !== false;
    if (colour) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
  },
  /* unpack a quantised scan: Uint16 positions over [lo,hi], Uint16 uv, Uint16 index, Int8 normals */
  geometry(name) {
    const d = GROUND_DATA.geo[name], b = this.bytes(d.d).buffer, n = d.n, q = new Uint16Array(b, 0, n * 3), P = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) P[i] = lerp(d.lo[i % 3], d.hi[i % 3], q[i] / 65535);
    const g = new THREE.BufferGeometry(), uv = new Float32Array(new Uint16Array(b, n * 6, n * 2)), N = new Float32Array(new Int8Array(b, n * 10 + d.i * 2, n * 3));
    for (let i = 0; i < uv.length; i++) uv[i] /= 65535; for (let i = 0; i < N.length; i++) N[i] /= 127;
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(b, n * 10, d.i), 1)); return g;
  },
  /* multiplier that turns a scan's own average colour into the wanted one */
  tint(name, hex) { const c = new THREE.Color(hex), m = GROUND_DATA.mean[name]; return new THREE.Vector3(c.r / m[0], c.g / m[1], c.b / m[2]); }
};
/* small helper maps: soft noise for blending and a ripple normal for the river (no scan exists for moving water) */
function makeTextures() {
  const Z = 128, B = new Uint8Array(Z * Z * 4);
  for (let j = 0, q = 0; j < Z; j++) for (let i = 0; i < Z; i++, q += 4) for (let k = 0; k < 4; k++) B[q + k] = clamp((fbm(i / Z * 5 + k * 40, j / Z * 5 + k * 17, 5, 5, 5) - .5) * 1.7 + .5, 0, 1) * 255;
  const nz = dataTex(Z, false, B);
  const ripple = bake(256, 5, (x, y) => { const w = noise(x * 5, y * 5, 5, 5) * .3, a = 1 - Math.abs(2 * fbm(x * 7 + w, y * 7 + w, 4, 7, 7) - 1); return [a * a * .8, 0, 0, 0]; });
  ripple.map.dispose(); return { noise: nz, ripple: ripple.normal };
}
/* ---------- terrain ---------- */
const CH = 60, STEP = 1.5, TILE = 6, EDGE_L = -7.2;
/* columns to the left of the road edge (metres out), first for a river gorge, then for open desert */
const LEFT_WET = [0, .5, 1.3, 2.4, 4, 6, 8.5, 11.5, 15, 19, 23, 28, 40, 62, 84, 96, 108], LEFT_DRY = [0, 1.5, 4, 8, 14, 20, 26, 32, 38, 44, 51, 58, 66, 75, 85, 96, 110, 128, 150, 180, 225, 290];
const RIGHT_D = [2.5, 5, 11, 21, 36, 58, 85, 125, 180];
const ROAD_U = [-6.6, -5.8, -5, -4.4, -3.7, -3, -2.3, -1.6, -.8, 0, .8, 1.6, 2.3, 3, 3.7, 4.4, 5, 5.8, 6.6], TALUS = [.3, .62, 1];
const WATER_D = [11, 14, 17, 20, 23, 27, 33, 44, 60, 76, 86, 92, 97, 102, 106], ROWS = CH / STEP + 3;
const CLIFF_STEP = .75, CLIFF_COLS = CH / CLIFF_STEP + 3, HILL_STEP = 3, HILL_COLS = CH / HILL_STEP + 3, HILL_BEDS = 8;
const BED_F = [.02, .16, .40, .68, .98], HILL_F = [0, .5, 1];

/* ---------- shaders ---------- */
const COVER_GLSL = 'float upness(vec3 n){return dot(n,(viewMatrix*vec4(0.,1.,0.,0.)).xyz);}\n';
/* Ground shader. vAw = rock, cover, second cliff scan, wander of the wheel tracks (9 marks the blocky cliff meshes, where
   each face takes its texture from the side it looks to, so ledges and joints never smear). vU = metres across the road / 6. */
const GROUND_HEAD = `varying vec4 vAw;varying float vU;uniform sampler2D uB,uBN,uG,uGN,uP,uPN,uC,uCN,uNz;uniform vec3 tR,tA,tB,tG,tP,tC,uSlope;uniform float uPave,uSat,uSand;vec3 coverTone(vec3 c){return mix(c,vec3(dot(c,vec3(.3,.5,.2)))*vec3(1.02,1.16,.55),uPave*step(tC.r,tC.g*.8)*.65);}vec3 gN,gFace;vec2 gU;float gRough;
  #define TG(t,k,o) textureGrad(t,gU*(k)+(o),gX*(k),gY*(k))
  ` + COVER_GLSL;
const GROUND_MAP = `
  vec2 gX=dFdx(vMapUv),gY=dFdy(vMapUv);gU=vMapUv;
  if(vAw.w>8.){float ux=dFdx(vU),uy=dFdy(vU);vec3 n=abs(cross(vec3(gX,ux),vec3(gY,uy))); // x: joint sides, y: ledges, z: open face
    if(n.y>n.z*1.2&&n.y>n.x){gU.y=vU;gX.y=ux;gY.y=uy;}else if(n.x>n.z*1.2){gU.x=vU;gX.x=ux;gY.x=uy;}}
  float dist=length(vViewPosition),uu=vMapUv.y*${TILE}.;gRough=.95;
  gFace=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));float up=upness(normalize(mix(gFace,vNormal,.6)));
  vec4 nA=texture2D(uNz,vMapUv*.1),nB=texture2D(uNz,vMapUv*.7+.31);
  float rockW=vAw.x*(1.-.55*smoothstep(.72,.92,up)),h=.5,gw=1.;vec3 gc=vec3(0.),gn=vec3(0.,0.,1.),rc=vec3(0.),rn=vec3(0.,0.,1.);
  if(rockW<.97){
    vec3 g1=TG(uG,2.,0.).rgb,g2=TG(uG,.3,.4).rgb;h=clamp(g1.g*tG.g*2.4,0.,1.);
    float a=abs(uu+vAw.w),onRoad=1.-smoothstep(4.3,5.6,abs(uu));
    // two pairs of ruts, worn unevenly, with a fainter older pair wandering across; the lighting sees them as shallow troughs
    float r1=exp(-(a-1.45)*(a-1.45)*5.),r2=exp(-(a-2.95)*(a-2.95)*6.)*.8,old=abs(uu-vAw.w*1.6+.35),r3=exp(-(old-2.15)*(old-2.15)*9.)*.55;
    float worn=onRoad*clamp(.55+(nB.a-.35)*1.3+nA.b*.3,.35,1.15),tr=max(max(r1,r2),r3*nB.g*1.6)*worn;
    float rut=(-10.*(a-1.45)*r1-12.*(a-2.95)*r2)*sign(uu+vAw.w)*worn*(1.-uPave);
    float gR=uPave*(1.-smoothstep(4.0,4.35,abs(uu)+nB.r*1.1-.55));
    float pk=mix(smoothstep(.3,.72,tr*.75+onRoad*.34+(nB.r-.5)*.75+(.5-h)*.55),gR,uPave);
    gc=g1*tG*(.55+.9*g2.g*tG.g*2.);gn=TG(uGN,2.,0.).xyz*2.-1.;gn.xy*=1.15;gc*=.72+.56*smoothstep(.2,.8,nB.a+(nA.r-.5)*.6);
    if(pk>.01){
      vec3 p1=TG(uP,2.5,0.).rgb*tP,p2=TG(uP,.4,.2).rgb*tP,pn=TG(uPN,2.5,0.).xyz*2.-1.;p1*=.45+.55*p2/max(tP*.1,p2+.12)*1.6;
      float lum=dot(p1,vec3(.33));vec3 packed=mix(p1,vec3(lum)*vec3(1.13,1.,.84),.25*(1.-uPave))*(.93+.34*tr*(1.-uPave)+.3*(nA.g-.5));
      if(uPave>.5){ // asphalt: polished wheel lines, patches, dust from the verge, paint
        float patchy=smoothstep(.62,.64,nA.b+nB.b*.12);packed*=1.-.16*tr-.22*patchy+.3*(nB.g-.5);
        packed=mix(packed,tG*.09,smoothstep(3.0,4.3,abs(uu)+nB.g*1.2-.6)*.55);pn.xy*=.55;gRough=.86-.12*tr;
        float ln=smoothstep(.075,.055,abs(uu))*step(fract(vMapUv.x*.6),.42);ln=max(ln,smoothstep(.065,.045,abs(abs(uu)-3.72)));
        packed=mix(packed,vec3(.60,.59,.55),ln*smoothstep(.32,.6,nB.b+.28*TG(uP,2.5,0.).g*tP.g*6.)*.85);
      }else{pn.xy*=.8;packed*=.90+.2*nB.b;}
      gc=mix(gc,packed,pk);gn=mix(gn,pn,pk);
    }
    gn.y+=rut*.15;gc*=1.-.13*abs(rut);
    float cv=max(vAw.y,uSlope.x*smoothstep(uSlope.y,uSlope.z,up)*step(5.,abs(uu)))*(1.-gR);cv=smoothstep(.32,.68,cv+(nB.g-.5)*.7*step(.02,cv)+(h-.5)*.3*step(.02,cv));
    if(cv>.01){vec3 c1=TG(uC,2.,0.).rgb,c2=TG(uC,.3,.6).rgb;gc=mix(gc,coverTone(c1*tC)*(.5+c2.g*tC.g/max(.02,tC.g*.4+c2.g*tC.g)*.9),cv);gn=mix(gn,TG(uCN,2.,0.).xyz*2.-1.,cv);
      if(uSand>.5){ // wind ripples, about 25 cm apart, forking where the wind wavers
        float ph=(vMapUv.y*6.+vMapUv.x*1.8849)*9.+(nB.r+nB.b)*9.+nA.g*20.,rp=cos(ph)*.5+.25*cos(ph*2.+1.),fd=cv*smoothstep(46.,8.,dist)*smoothstep(.25,.6,nA.b+.15);
        gn.y+=rp*.42*fd;gn.x+=rp*.12*fd;gc*=1.+.07*sin(ph)*fd;}}
    if(uSand>.5){ // sand blown over the tarmac in tongues from both sides
      float sd=smoothstep(.46,.72,(abs(uu)-2.5)*.17+nA.r*.62+(nB.g-.5)*.42+(TG(uNz,2.3,0.).r-.5)*.25)*gR;vec3 c1=TG(uC,2.,0.).rgb*tC;gc=mix(gc,c1,sd*.92);gn=mix(gn,vec3(gn.xy*.6,gn.z),sd);gRough=mix(gRough,.97,sd);}
  }
  if(rockW>.03){
    float far=smoothstep(30.,140.,dist);
    float hill=step(vMapUv.y,-40.),ka=mix(.9,.4,hill),kb=mix(.3,.1,hill); // the far mountainside shows the scan at a much larger size
    vec3 a1=TG(map,ka,0.).rgb,a2=TG(map,kb,.37).rgb;rn=TG(normalMap,ka,0.).xyz*2.-1.;far=max(far,hill*smoothstep(.25,.75,nA.g+(nB.g-.5)*.4));
    if(far>.02)rn=mix(rn,TG(normalMap,kb,.37).xyz*2.-1.,far*.8);
    rc=mix(a1,a2,far*.75)*tA;rc*=.55+.9*clamp(a2.g*tA.g*2.2,0.,1.4);
    float b=vAw.z;if(b>.02){vec3 b1=TG(uB,.8,.2).rgb*tB,bn=TG(uBN,.8,.2).xyz*2.-1.;b=smoothstep(.35,.65,b+(nB.r-.5)*.3);rc=mix(rc,b1*(.75+.5*nA.r),b);rn=mix(rn,bn,b);}
    rc=mix(dot(rc,vec3(.3,.5,.2))*tR,rc,uSat);rn.xy*=1.35;
    float cv=uSlope.x*smoothstep(uSlope.y,uSlope.z,up+vAw.y+(nB.g-.5)*.5+(nA.r-.5)*.4+(TG(uNz,2.3,.2).r-.5)*.3-(rc.g/max(.05,tR.g*.25)-1.)*.10);if(cv>.01){vec3 c1=mix(TG(uC,2.,0.).rgb,TG(uC,.3,.6).rgb,far*.85);rc=mix(rc,coverTone(c1*tC)*(.78+.4*nB.b),cv);rn=mix(rn,mix(TG(uCN,2.,0.).xyz*2.-1.,vec3(0.,0.,1.),far),cv);}
    gw=rockW<.97?smoothstep(.38,.62,rockW+(clamp(rc.g*3.,0.,1.)-h)*.35):1.;
  }else gw=0.;
  diffuseColor.rgb=mix(gc,rc,gw);gN=mix(gn,rn,gw);
  gFace=normalize(mix(vNormal,gFace,vAw.x*mix(.72,.18,smoothstep(30.,160.,dist))));`;
/* Phones: the same look from about a third of the texture reads. */
const GROUND_MAP_LITE = `
  #define TL(t,k,o) texture2D(t,gU*(k)+(o))
  gU=vMapUv;
  if(vAw.w>8.){vec2 gX=dFdx(vMapUv),gY=dFdy(vMapUv);float ux=dFdx(vU),uy=dFdy(vU);vec3 n=abs(cross(vec3(gX,ux),vec3(gY,uy)));if(n.y>n.z*1.2&&n.y>n.x)gU.y=vU;else if(n.x>n.z*1.2)gU.x=vU;}
  float dist=length(vViewPosition),uu=vMapUv.y*${TILE}.;gRough=.95;
  gFace=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));float up=upness(normalize(mix(gFace,vNormal,.6)));
  vec4 nB=texture2D(uNz,vMapUv*.7+.31);
  float rockW=vAw.x*(1.-.55*smoothstep(.72,.92,up)),gw=1.;vec3 gc=vec3(0.),gn=vec3(0.,0.,1.),rc=vec3(0.),rn=vec3(0.,0.,1.);
  if(rockW<.62){
    float a=abs(uu+vAw.w),onRoad=1.-smoothstep(4.3,5.6,abs(uu)),r1=exp(-(a-1.45)*(a-1.45)*5.),r2=exp(-(a-2.95)*(a-2.95)*6.)*.8;
    float worn=onRoad*clamp(.7+(nB.a-.35)*1.3,.35,1.15),tr=max(r1,r2)*worn,rut=(-10.*(a-1.45)*r1-12.*(a-2.95)*r2)*sign(uu+vAw.w)*worn*(1.-uPave);
    float gR=uPave*(1.-smoothstep(4.0,4.35,abs(uu)+nB.r*1.1-.55)),pk=mix(smoothstep(.3,.72,tr*.75+onRoad*.34+(nB.r-.5)*.75),gR,uPave);
    if(pk<.98){gc=TL(uG,2.,0.).rgb*tG*(.78+.62*nB.a);}
    if(pk>.02){vec3 p1=TL(uP,2.5,0.).rgb*tP;float l=dot(p1,vec3(.33));
      vec3 packed=mix(p1,vec3(l)*vec3(1.13,1.,.84),.25*(1.-uPave))*(.95+.34*tr*(1.-uPave));
      if(uPave>.5){packed*=1.-.16*tr+.3*(nB.g-.5);packed=mix(packed,tG*.09,smoothstep(3.0,4.3,abs(uu)+nB.g*1.2-.6)*.55);gRough=.86-.12*tr;
        float ln=smoothstep(.075,.055,abs(uu))*step(fract(vMapUv.x*.6),.42);ln=max(ln,smoothstep(.065,.045,abs(abs(uu)-3.72)));packed=mix(packed,vec3(.60,.59,.55),ln*smoothstep(.32,.6,nB.b+.2)*.85);
      }else packed*=.90+.2*nB.b;
      gc=mix(gc,packed,pk);}
    if(dist<45.)gn=TL(uGN,2.,0.).xyz*2.-1.;gn.xy*=1.-.45*gR;
    gn.y+=rut*.15;gc*=1.-.13*abs(rut);
    float cv=max(vAw.y,uSlope.x*smoothstep(uSlope.y,uSlope.z,up)*step(5.,abs(uu)))*(1.-gR);cv=smoothstep(.32,.68,cv+(nB.g-.5)*.7*step(.02,cv));
    if(cv>.01)gc=mix(gc,coverTone(TL(uC,2.,0.).rgb*tC)*1.05,cv);
    if(uSand>.5){float sd=smoothstep(.46,.72,(abs(uu)-2.5)*.17+.31+(nB.g-.5)*.62)*gR;gc=mix(gc,tC*TL(uC,2.,0.).rgb,sd*.92);gRough=mix(gRough,.97,sd);}
  }
  if(rockW>.38){
    float hill=step(vMapUv.y,-40.),far=max(smoothstep(30.,140.,dist),hill),ka=mix(mix(.9,.4,hill),.3,step(.5,far)*(1.-hill));
    rc=TL(map,ka,0.).rgb*tA*1.12;if(dist<120.)rn=TL(normalMap,ka,0.).xyz*2.-1.;
    rc=mix(dot(rc,vec3(.3,.5,.2))*tR,rc,uSat);rn.xy*=1.35;
    float cv=uSlope.x*smoothstep(uSlope.y,uSlope.z,up+vAw.y+(nB.g-.5)*.7-(rc.g/max(.05,tR.g*.25)-1.)*.10);if(cv>.01)rc=mix(rc,coverTone(TL(uC,1.,0.).rgb*tC)*(.78+.4*nB.b),cv);
    gw=smoothstep(.38,.62,rockW);
  }else gw=0.;
  diffuseColor.rgb=mix(gc,rc,gw);gN=mix(gn,rn,gw);
  gFace=normalize(mix(vNormal,gFace,vAw.x*mix(.72,.18,smoothstep(30.,160.,dist))));`;
/* the triangle's own normal is mixed in on rock so ledges and joints stay crisp */
const FACE_NORMAL = '#include <normal_fragment_begin>\nnormal=normalize(gFace);tbn=getTangentFrame(-vViewPosition,normal,gU);';
const APPLY_NORMAL = 'gN.xy*=normalScale;normal=normalize(tbn*gN);';

/* leaf cards: keep alpha coverage in small mips, light both sides with the crown normal, sway a little */
function leafShader(m, uni, size, sway) {
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uni);
    sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      {float ph=uT*1.7+position.x*.9+position.z*1.3;
      #ifdef USE_INSTANCING
        ph+=instanceMatrix[3][0]*.7+instanceMatrix[3][2];
      #endif
      float k=${sway.toFixed(4)}*max(0.,position.y);transformed.x+=sin(ph)*k;transformed.z+=cos(ph*1.23)*k;}`);
    sh.fragmentShader = 'uniform vec4 uDry;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        {vec2 px=fwidth(vMapUv*${size}.);diffuseColor.a*=1.+max(0.,log2(max(px.x,px.y)))*.28;float l=dot(diffuseColor.rgb,vec3(.3,.5,.2));diffuseColor.rgb=mix(diffuseColor.rgb,vec3(l)*uDry.rgb*2.6,uDry.a);}`)
      .replace('#include <normal_fragment_begin>', 'float faceDirection=1.;vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;');
  };
}
/* Weakest phones: no bump maps, so no fine relief; colour, tracks, paint and snow stay. */
const GROUND_MAP_MIN = GROUND_MAP_LITE.replace(/if\(dist<45\.\)gn=.*?;(?=gn\.xy)/, '').replace(/if\(dist<120\.\)rn=.*?;/, '');
const FACE_NORMAL_MIN = 'float faceDirection=1.;vec3 normal=normalize(gFace);vec3 nonPerturbedNormal=normal;';
class World {
  constructor(scene, tex) {
    this.scene = scene; this.tex = tex; this.chunks = new Map(); this.time = 0; this.slots = {}; this.index = {};
    const v = x => ({ value: x }), white = () => new THREE.Vector3(1, 1, 1);
    this.uni = { uB: v(null), uBN: v(null), uG: v(null), uGN: v(null), uP: v(null), uPN: v(null), uC: v(null), uCN: v(null), uNz: v(tex.noise), tA: v(white()), tB: v(white()), tG: v(white()), tP: v(white()), tC: v(white()), uSlope: v(white()), uPave: v(0), uSat: v(1), uSand: v(0), tR: v(white()) };
    this.wet = { uT: v(0), uNz: this.uni.uNz, uDeep: v(new THREE.Color()), uShal: v(new THREE.Color()) };
    this.leaf = { uT: this.wet.uT, uDry: v(new THREE.Vector4(1, 1, 1, 0)) }; this.treeUni = { uT: this.wet.uT, uDry: v(new THREE.Vector4(1, 1, 1, 0)) };
    this.stoneUni = { uC: this.uni.uC, tC: this.uni.tC, uSlope: v(white()) };
    this.setTextures(ROUTES[0].look);
    this.mat = new THREE.MeshStandardMaterial({ map: this.layer.A, normalMap: this.layer.AN, vertexColors: true, roughness: .95, envMapIntensity: .55 });
    this.mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.uni);
      sh.vertexShader = 'attribute vec4 aw;attribute float au;varying vec4 vAw;varying float vU;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAw=aw;vU=au;');
      sh.fragmentShader = GROUND_HEAD + sh.fragmentShader.replace('#include <map_fragment>', this.min ? GROUND_MAP_MIN : this.simple ? GROUND_MAP_LITE : GROUND_MAP)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gRough;')
        .replace('#include <normal_fragment_begin>', this.min ? FACE_NORMAL_MIN : FACE_NORMAL).replace('#include <normal_fragment_maps>', this.min ? '' : APPLY_NORMAL);
    };
    this.rockMat = new THREE.MeshStandardMaterial({ map: Ground.texture('rocks_c', true, false), normalMap: Ground.texture('rocks_n', false, false), roughness: .93, envMapIntensity: .55 });
    this.rockMat.onBeforeCompile = sh => { // snow, moss or sand settles on the top faces
      Object.assign(sh.uniforms, this.stoneUni);
      sh.fragmentShader = 'uniform sampler2D uC;uniform vec3 tC,uSlope;\n' + COVER_GLSL + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {float cv=uSlope.x*smoothstep(uSlope.y,uSlope.z,upness(normal)+(diffuseColor.g-.25)*.5);diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(uC,vMapUv*3.).rgb*tC,cv);}`);
    };
    this.waterMat = new THREE.MeshStandardMaterial({ normalMap: tex.ripple, roughness: .11, metalness: 0, envMapIntensity: 1 });
    this.waterMat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, this.wet);
      sh.vertexShader = 'attribute float depth;varying float vD;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvD=depth;');
      sh.fragmentShader = 'varying float vD;uniform float uT;uniform sampler2D uNz;uniform vec3 uDeep,uShal;float gFoam,gCalm;\n' + sh.fragmentShader
        .replace('#include <color_fragment>', `
          {vec2 q=vNormalMapUv;float t=uT*.05;vec4 a=texture2D(uNz,q*vec2(2.,1.)+vec2(0.,t)),b=texture2D(uNz,q*vec2(4.,2.)+vec2(.3,t*3.4)),c;
          #ifdef HL_MIN
          c=b.brga;
          #else
          c=texture2D(uNz,q*vec2(7.,3.)+vec2(.1,t*9.));
          #endif

          float edge=1.-smoothstep(.05,.75,vD+(b.r-.5)*.9),fast=smoothstep(.70,.86,a.g*.62+b.g*.42);
          gFoam=clamp(smoothstep(.42,.66,c.r)*fast*.75+edge*smoothstep(.44,.72,c.g*.6+b.g*.4+edge*.04)*smoothstep(-.02,.22,vD),0.,1.);
          vec3 w=mix(uShal,uDeep,smoothstep(0.,1.9,vD+(a.b-.5)*1.3))*(.72+.56*a.r);gCalm=.35+1.3*smoothstep(.3,.7,b.a);diffuseColor.rgb=mix(w,vec3(.86,.92,.93),gFoam*.9);}`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.8,gFoam);')
        .replace('#include <normal_fragment_maps>', `
          {float t=uT*.05;vec3 n1=texture2D(normalMap,vNormalMapUv*vec2(4.,2.)+vec2(0.,t*3.)).xyz*2.-1.,n2=vec3(0.);
          #ifndef HL_MIN
          n2=texture2D(normalMap,vNormalMapUv*vec2(9.,5.)+vec2(.4,t*8.)).xyz*2.-1.;
          #endif

          float k=.62*gCalm/(1.+length(vViewPosition)*.010);normal=normalize(tbn*vec3((n1.xy+n2.xy*.7)*k,1.));}`);
    };
    this.mat.customProgramCacheKey = () => 'ground' + (this.min ? 2 : this.simple ? 1 : 0); this.simple = this.min = false; this.cast = 9; this.fullAhead = 3; this.detail = 1;
    this.geo = this.propGeometry(); this.kits();
    this.gateMade();
  }
  /* only the current route's scans live on the GPU */
  setTextures(k) {
    const old = this.layer, o = this.layer = {};
    for (const n of ['A', 'B', 'G', 'P', 'C']) { o[n] = Ground.texture(k[n] + '_c', true); o[n + 'N'] = Ground.texture(k[n] + '_n', false); this.uni['t' + n].value.copy(Ground.tint(k[n], k['c' + n])); if (n !== 'A') { this.uni['u' + n].value = o[n]; this.uni['u' + n + 'N'].value = o[n + 'N']; } }
    if (this.mat) { this.mat.map = o.A; this.mat.normalMap = o.AN; } if (old) for (const n in old) old[n].dispose();
    this.uni.uSlope.value.set(...k.slope); this.uni.uSat.value = k.sat; this.uni.uSand.value = k.sand || 0; const c = new THREE.Color(k.cA), l = c.r * .3 + c.g * .5 + c.b * .2; this.uni.tR.value.set(c.r / l, c.g / l, c.b / l);
  }
  setRoute(r) {
    for (const c of this.chunks.values()) this.drop(c); this.chunks.clear(); this.here = -1;
    this.route = r; this.road = new Road(r); this.uni.uPave.value = r.paved; this.setTextures(r.look);
    this.left = r.water ? LEFT_WET : LEFT_DRY; this.cols = this.left.length + ROAD_U.length + TALUS.length + RIGHT_D.length; this._row = null;
    this.height = Ground.height[r.look.A];
    // beds of the cutting beside the road: height fractions, joint spacing and depth
    const n = Math.max(3, Math.round((r.wall + r.wallVar * .4) / (r.water && !r.grass ? 3.3 : 2.5))), e = [0]; for (let i = 0; i < n; i++) e.push(e[i] + .4 + 1.5 * hash(i, r.seed + 41) ** 1.3); this.beds = e.map(v => v / e[n]);
    this.lean = r.grass ? .42 : r.water ? .26 : 1.3;
    this.rockMat.color.set(r.look.stone).multiplyScalar(1.35); this.stoneUni.uSlope.value.set(r.snow ? 1 : r.grass ? .8 : 0, .55, .85);
    if (r.water) { this.wet.uDeep.value.set(r.water).multiplyScalar(r.grass ? .4 : .42).lerp(new THREE.Color(0x3f6660), .38); this.wet.uShal.value.set(r.water).multiplyScalar(.95).lerp(new THREE.Color(0x93a899), .52); }
    this.leaf.uDry.value.set(...r.look.dry); this.treeUni.uDry.value.set(1, .95, .6, r.grass ? 0 : .35); this.geo.treeMat.color.setRGB(1.35, 1.5, 1.15); this.geo.scrubMat.color.setRGB(1.25, 1.3, 1.1);
    for (const k in this.slots) for (const m of this.slots[k].mesh) { m.count = 0; m.visible = false; } this.filled = -1e9;
    this.kmTexture(r);
  }
  wallU(s) { return 7.9 + 1.5 * (noise(s / 17, 5) - .3); }
  wallH(s) { const r = this.route; return Math.max(1.5, r.wall + r.wallVar * 2 * (noise(s / 47, r.seed) - .5) + 3 * (noise(s / 9, r.seed + 3) - .5)); }
  lip(s, wh) { return this.wallU(s) + wh * this.lean + (noise(s / 19, 77) - .5) * 4; }
  bump(s, u) { return this.route.paved ? .012 * noise(s * .8, u) : .05 * (noise(s * .55, u * .8 + 50) - .5); }
  wander(s) { return (noise(s / 13, 3) - .5) * .8; }
  /* fills row[] with {u, y (relative to road), v (texture), w (rockiness), c (cover)} for the base surface at s */
  row(s, out) {
    const r = this.route, sd = r.seed, dry = !r.water, L = this.left; let c = 0;
    const put = (u, y, v, w, k) => { const o = out[c++]; o.u = u; o.y = y; o.v = v; o.w = w; o.c = k; };
    const eL = EDGE_L - 1.3 * noise(s / 11, 77), drop = this.road.slowY(s) - r.river - this.road.y(s), shore = (noise(s / 26, 21) - .5) * 13 + (noise(s / 8, 22) - .5) * 5;
    for (let i = L.length - 1; i >= 0; i--) {
      const d = L[i], u = eL - d, n = noise(u / 9 + 31, s / 9) - .5;
      if (dry) { const big = fbm(u / 60 + 50, s / 70 + sd, 3) - .35, w = u / 74 + noise(s / 66, 3) * 1.5 + noise(s / 21, 8) * .16, f = w - Math.floor(w), crest = (f > .3 ? Math.pow((1 - f) / .7, 1.35) : f / .3) * (5 + 11 * noise(s / 90, Math.floor(w) + 20)), y = d < 1 ? -.15 : -Math.min(d * .16, r.river) + sstep(16, 60, d) * (crest + big * 14) + n * .6; put(u, y, u, d < 1 ? 0 : clamp(n * 1.2 - .35, 0, 1), .75); continue; }
      let y, w = 0, k = 0, wet = 9;
      if (d < 25) { // broken bank: benches and small drops down to the river bed
        const t = clamp((d + shore * Math.min(1, d / 14) * (1 - sstep(19, 28, d))) / 25, 0, 1.05), st = (hash(Math.floor(s / 4.5 + i * .37), i + sd) - .5) * 2.6 + n * 3; y = lerp(-.25, drop - 2.4, Math.pow(t, .82)) + (d > 1 && d < 22 ? st * Math.min(1, d / 4) : 0);
        w = d < .4 ? .1 : r.grass ? .35 + n : .82 + n * .5;
      } else { y = drop - 2.4 - Math.sin((d - 25) / 83 * Math.PI) * .6 + Math.max(0, d - 88 - shore * .9) * .15 + n * 1.4; k = r.grass ? .3 : r.snow ? .3 : 1; } if (d > 3) wet = y - drop + .9;
      out[c].wet = wet; put(u, y, -(7.3 + .8 * (d + (d < 25 ? -y : -drop * 1))), w, k);
    }
    for (const u of ROAD_U) { const a = Math.abs(u), sh = sstep(4.2, 6.6, a); put(u, this.bump(s, u) * (1 + sh * 3) + (u > 0 ? sh * .25 : -sh * .12) + sh * .22 * (noise(s * .6, u * 2 + 9) - .4), u, 0, r.grass || dry ? sstep(4.5, 5.6, a + (noise(s / 2.3, u) - .5) * 1.2) * .8 : 0); }
    // scree bank running up under the cliff, then a hidden sheet behind the cliff face, then the top
    const wu = this.wallU(s), wh = this.wallH(s), th = .5 + 2.3 * noise(s / 7, 31) ** 2 * (r.grass ? .6 : 1);
    for (const t of TALUS) put(lerp(6.6, wu + 2.4, t), .3 + th * t * (.7 + .3 * t) + (noise(s * .7, t * 5 + 3) - .5) * .25, 6.6 + t * 2.6, .1, r.snow ? .5 : r.grass || dry ? .5 : 0);
    const lu = this.lip(s, wh);
    for (const d of RIGHT_D) { const u = lu + d, big = fbm(u / 40 + 9, s / 52 + sd, 3) - .3, y = wh + (d < 4 ? -.15 : (d - 3) * (r.grass ? .5 : dry ? .02 : .42) + big * Math.min(d, 90) * (dry ? .28 : .7) + (noise(s / 7, d) - .5) * 1.6); put(u, y, 7.6 + .8 * (wh + d + (y - wh)), dry ? .1 : r.grass ? .25 : clamp(.62 + big, .2, 1), dry ? .8 : 0); }
  }
  /* block of rock at s in bed b: joint spacing w, returns snapped position, protrusion and tones in this._k */
  block(s, b, w, step, sd, grp) {
    const bed = b; b = grp === undefined ? b : grp;
    const x = s / w + hash(b, sd + 6), j0 = Math.floor(x), e = j => j + .4 * (hash(j * 7 + b * 3, sd + 7) - .5); let j = j0; if (x < e(j)) j--; else if (x >= e(j + 1)) j++;
    const off = hash(b, sd + 6), l = (e(j) - off) * w, r = (e(j + 1) - off) * w, k = this._k || (this._k = {}), mid = (l + r) / 2;
    k.s = s - l < step ? l + .03 : r - s < step ? r - .03 : s; k.mid = mid; k.h = hash(j, b + sd); k.t = hash(j + 9, b + sd + 60); k.big = hash(Math.floor(mid / (w * 3) + (b >> 1) * .37), (b >> 1) + sd + 30); k.d = k.s - mid; k.bed = hash(j + 31, bed * 5 + sd); k.gap = Math.min(k.s - l, r - k.s); return k;
  }
  /* point of the cutting at column position s, bed b, fraction f of that bed */
  cliffPoint(s, b, f, o) {
    const r = this.route, gr = Math.floor((b + 1) / 3), k = this.block(s, b, 2.8 + 3.2 * hash(gr, r.seed + 5), CLIFF_STEP, r.seed, gr), e = this.beds, t = lerp(e[b], e[b + 1], f), q = k.s, wh = this.wallH(q), wu = this.wallU(q), soft = r.grass ? .6 : 1;
    const y = t * wh + (noise(q / 21, r.seed + 9) - .5) * 2.4 * Math.sin(t * Math.PI), dep = ((k.h - .5) * 1.5 + (k.big - .5) * 1.5 + (k.bed > .72 ? (k.bed - .5) * 1.5 : (k.bed - .36) * .35)) * soft * Math.min(1, .35 + t * 3) + k.d * (k.t - .5) * .24;
    const cut = (f < .05 ? .06 + .3 * k.bed * k.bed : f > .95 ? .06 : 0) + (k.gap < .05 ? .16 : 0), uvx = q, uvy = 8.4 + y; o.s = q; o.y = y; o.sx = uvx; o.v = uvy;
    o.u = Math.max(y < 2.6 ? Math.max(7.1, wu - .35) : 7.1, wu + y * this.lean + (noise(q / 19, 77) - .5) * 4 * t + (noise(q / 6, y / 4 + 7) - .5) * 1.1 * soft + dep + cut - (this.relief(uvx * .15, uvy * .15) - .5) * .6);
    o.tone = (.80 + .36 * k.t) * (1 - .16 * clamp(dep, -1, 1)) * (f < .05 ? .66 : f > .9 ? 1.05 : 1) * (k.gap < .05 ? .72 : 1); o.b = sstep(.64, .76, noise(k.mid / 14 + 4, y / 10 + 30) + (k.t - .5) * .3); return o;
  }
  /* height of the main cliff scan (64 x 64 copy), so the mesh bulges where the picture does */
  relief(x, y) { const H = this.height; x = (x - Math.floor(x)) * 64; y = (1 - (y - Math.floor(y))) * 64; const a = x | 0, b = y | 0, f = x - a, g = y - b, i = a & 63, j = (b & 63) * 64, i2 = (a + 1) & 63, j2 = ((b + 1) & 63) * 64; return lerp(lerp(H[j + i], H[j + i2], f), lerp(H[j2 + i], H[j2 + i2], f), g) / 255; }
  /* mountainside across the river: strata cliffs separated by scree benches */
  hillPoint(s, b, f, o) {
    const r = this.route, sd = r.seed + 200, k = this.block(s, b, 9 + 15 * hash(b, sd + 5), HILL_STEP, sd), q = k.s, big = .35 + 1.35 * noise(q / 83, sd) , gully = (noise(q / 38, sd + 3) - .5) * 26 + (noise(q / 15, sd + 4) - .5) * 9;
    let y = this.road.slowY(q) - r.river - 3.4, d = 103 + 6 * noise(q / 40, 12); const n = Math.min(b, HILL_BEDS - 1);
    for (let i = 0; i <= n; i++) { const h = (4 + 17 * hash(i, sd + 8) ** 1.5) * big * (.6 + .8 * noise(q / 47 + i * 9, sd)) * (r.grass ? .45 : 1), w = (5 + 9 * hash(i, sd + 9)) * Math.max(.12, 2.6 * noise(q / 44 + i * 7, sd + 2) - .55) * (r.grass ? 1.5 : 1); if (i < n) { y += h + w * .55; d += h * .3 + w; } else { y += h * f; d += h * .3 * f; } }
    y += ((noise(q / 74, sd + 12) - .5) * 26 + (noise(q / 23, b * 1.7 + 5) - .5) * 6) * Math.min(1, (b + f) / 3.5); const chute = Math.pow(1 - Math.abs(2 * noise(q / 29, sd + 14) - 1), 5) * 15; // dipping beds, and gullies that cut through them
    const t = b / HILL_BEDS, dep = ((k.h - .5) * 5 + (k.big - .5) * 6) * (r.grass ? .5 : 1) * (f < 1 ? 1 : .8); d += dep + chute * Math.min(1, .2 + t * 2) + gully * Math.min(1, .15 + t * 1.6); if (b >= HILL_BEDS) { d += f < 1 ? 26 : 95; y += f < 1 ? 5 + 6 * noise(q / 24, sd + 6) : -70; } // rounded crest, then the far side falls away
    o.s = q; o.u = -7.8 - d; o.y = y - this.road.y(q); o.sx = q; o.v = y - 400; o.tone = (.82 + .34 * k.t) * (f === 0 ? .78 : 1); o.b = sstep(.60, .78, noise(k.mid / 60 + 4, y / 22 + 30) + (k.t - .5) * .3); return o;
  }
  /* triangle list for one chunk; the same for every chunk of a route, so it is made once */
  triangles() {
    const r = this.route; if (this.index.r === r) return this.index; const full = [], inner = [], lite = [];
    // rowStep and keep thin out the far version: every rowStep-th row, only the listed columns
    const grid = (o, rows, cols, flip, rowStep, keep) => { for (let i = 1; i < rows - 2; i += rowStep) for (let c = 0; c < keep.length - 1; c++) { const a = o + i * cols + keep[c], b = o + i * cols + keep[c + 1], d = a + rowStep * cols, e = b + rowStep * cols; lite.push(...(flip ? [a, d, b, b, d, e] : [a, b, d, b, e, d])); } for (let i = 0; i < rows - 1; i++) for (let c = 0; c < cols - 1; c++) { const a = o + i * cols + c, b = a + 1, d = a + cols, e = d + 1, t = flip ? [a, d, b, b, d, e] : [a, b, d, b, e, d]; full.push(...t); if (i > 0 && i < rows - 2) inner.push(...t); } };
    const base = ROWS * this.cols, cr = (this.beds.length - 1) * BED_F.length + 2, hr = r.water ? HILL_BEDS * HILL_F.length + 2 : 0; const all = n => Array.from({ length: n }, (_, i) => i), nl = this.left.length;
    grid(0, ROWS, this.cols, false, 2, all(this.cols).filter(c => c < nl || c >= nl + ROAD_U.length || (c - nl) % 3 === 0)); grid(base, CLIFF_COLS, cr, false, 2, all(cr).filter(c => c >= cr - 2 || c % 5 === 0 || c % 5 === 1 || c % 5 === 4)); if (hr) grid(base + CLIFF_COLS * cr, HILL_COLS, hr, true, 1, all(hr));
    return this.index = { r, full: new Uint16Array(full), inner: new Uint16Array(inner), lite: new Uint16Array(lite), base, cr, hr, n: base + CLIFF_COLS * cr + (hr ? HILL_COLS * hr : 0) };
  }
  normals(P, I) {
    const N = new Float32Array(P.length);
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, x1 = P[b] - P[a], y1 = P[b + 1] - P[a + 1], z1 = P[b + 2] - P[a + 2], x2 = P[c] - P[a], y2 = P[c + 1] - P[a + 1], z2 = P[c + 2] - P[a + 2], x = y1 * z2 - z1 * y2, y = z1 * x2 - x1 * z2, z = x1 * y2 - y1 * x2;
      N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z;
    }
    for (let i = 0; i < N.length; i += 3) { const l = 1 / (Math.hypot(N[i], N[i + 1], N[i + 2]) || 1); N[i] *= l; N[i + 1] *= l; N[i + 2] *= l; } return N;
  }
  build(ci) {
    const r = this.route, s0 = ci * CH, T = this.triangles(), COLS = this.cols, n = T.n, g = new THREE.BufferGeometry(), nl = this.left.length;
    const P = new Float32Array(n * 3), UV = new Float32Array(n * 2), C = new Float32Array(n * 3), W = new Float32Array(n * 4), A = new Float32Array(n), o = this.road.at(s0, 0, { x: 0, z: 0 }), ox = o.x, oz = o.z;
    const row = this.rowBuffer(), pt = { x: 0, z: 0 }, k = { s: 0, u: 0, y: 0, sx: 0, v: 0, tone: 1, b: 0 }; let q = 0;
    const put = (s, u, y, sx, v, rock, cover, second, wob, tone, warm) => {
      this.road.at(s, u, pt); P[q * 3] = pt.x - ox; P[q * 3 + 1] = y; P[q * 3 + 2] = pt.z - oz; A[q] = u / TILE; UV[q * 2] = (sx - s0) / TILE; UV[q * 2 + 1] = v / TILE;
      W[q * 4] = rock; W[q * 4 + 1] = cover; W[q * 4 + 2] = second; W[q * 4 + 3] = wob; C[q * 3] = tone * (1 + warm); C[q * 3 + 1] = tone; C[q * 3 + 2] = tone * (1 - warm); q++;
    };
    for (let i = 0; i < ROWS; i++) {
      const s = s0 + (i - 1) * STEP, ry = this.road.y(s), wob = this.wander(s); this.row(s, row);
      for (let c = 0; c < COLS; c++) {
        const a = row[c], onRoad = c >= nl && c < nl + ROAD_U.length; let cover = a.c;
        if (onRoad && r.snow) { const m = Math.abs(a.u + wob), tr = Math.max(Math.exp(-((m - 1.45) ** 2) * 3.2), Math.exp(-((m - 2.95) ** 2) * 5) * .6); cover = clamp(sstep(3.7, 5, Math.abs(a.u)) * .8 + (1 - tr) * .3 + (noise(s / 3, a.u) - .5) * .5, 0, 1); }
        put(s, a.u, ry + a.y, s, a.v, a.w, cover, 0, wob, onRoad ? .92 + .16 * noise(s / 6, a.u / 2 + 7) : (.82 + .34 * noise(s / 15 + 60, a.y / 5 + a.u / 20 + 11)) * (c < nl && r.water ? .52 + .48 * sstep(.1, .9, a.wet) : 1), (noise(s / 23 + 9, a.u / 9 + 40) - .5) * .12);
      }
    }
    const nb = this.beds.length - 1;
    for (let i = 0; i < CLIFF_COLS; i++) {
      const s = s0 + (i - 1) * CLIFF_STEP; let ry = 0;
      for (let b = 0; b < nb; b++) for (const f of BED_F) { this.cliffPoint(s, b, f, k); ry = this.road.y(k.s); if (b === 0 && f === BED_F[0]) k.y = -.35; put(k.s, k.u, ry + k.y, k.sx, k.v, 1, 0, k.b, 9, k.tone * sstep(-2.5, 3, k.y), (noise(k.s / 9, k.y / 6 + 50) - .5) * .14); }
      const wh = this.wallH(k.s), lu = this.lip(k.s, wh); put(k.s, Math.max(k.u + .4, lu + .5), ry + Math.max(k.y, wh) + .08, k.sx, k.v + 1, .85, 0, 0, 9, 1, 0); put(k.s, Math.max(k.u + 1, lu + 3.4), ry + wh - 1, k.sx, k.v + 3.5, .8, 0, 0, 9, 1, 0);
    }
    if (T.hr) for (let i = 0; i < HILL_COLS; i++) { const s = s0 + (i - 1) * HILL_STEP; for (let c = 0; c < T.hr; c++) { const b = Math.floor(c / 3), f = b < HILL_BEDS ? HILL_F[c % 3] : c % 3; this.hillPoint(s, b, f, k); put(k.s, k.u, this.road.y(k.s) + k.y, k.sx, k.v, 1, r.grass ? .3 : 0, k.b, 9, k.tone, (noise(k.s / 60, k.y / 20 + 50) - .5) * .16); } }
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.normals(P, T.full), 3)); g.setAttribute('uv', new THREE.BufferAttribute(UV, 2));
    g.setAttribute('aw', new THREE.BufferAttribute(W, 4)); g.setAttribute('au', new THREE.BufferAttribute(A, 1)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(T.inner, 1)); g.computeBoundingSphere();
    const grp = new THREE.Group(); grp.position.set(ox, 0, oz);
    const m = new THREE.Mesh(g, this.mat); m.receiveShadow = true; m.castShadow = true; grp.add(m);
    if (r.water) grp.add(this.waterStrip(s0, ox, oz, P));
    grp.userData.items = {}; grp.userData.todo = () => { grp.userData.todo = null; this.props(grp, s0, ox, oz); this.dirty = true; }; this.scene.add(grp); this.dirty = true;
    return grp;
  }
  /* river surface; depth at each vertex comes from the terrain heights just built, so foam follows the banks */
  waterStrip(s0, ox, oz, T) {
    const N = CH / STEP / 2, k = WATER_D.length, P = new Float32Array((N + 1) * k * 3), U = new Float32Array((N + 1) * k * 2), D = new Float32Array((N + 1) * k), I = [], pt = { x: 0, z: 0 }, L = LEFT_WET, nl = L.length;
    for (let i = 0, q = 0; i <= N; i++) {
      const s = s0 + i * STEP * 2, y = this.road.slowY(s) - this.route.river - .9, eL = EDGE_L - 1.3 * noise(s / 11, 77), base = (i * 2 + 1) * this.cols;
      for (const d of WATER_D) { let c = 1; while (L[c] < d) c++; const f = (d - L[c - 1]) / (L[c] - L[c - 1]), gy = lerp(T[(base + nl - c) * 3 + 1], T[(base + nl - 1 - c) * 3 + 1], f); this.road.at(s, eL - d, pt); P[q * 3] = pt.x - ox; P[q * 3 + 1] = y; P[q * 3 + 2] = pt.z - oz; U[q * 2] = -d / 60; U[q * 2 + 1] = (s - s0) / 60; D[q++] = y - gy; }
    }
    for (let i = 0; i < N; i++) for (let c = 0; c < k - 1; c++) { const a = i * k + c; I.push(a, a + k, a + 1, a + 1, a + k, a + k + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('depth', new THREE.BufferAttribute(D, 1)); g.setIndex(I); g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.waterMat); m.receiveShadow = true; return m;
  }
  rowBuffer() { return this._row || (this._row = Array.from({ length: this.cols }, () => ({}))); }
  /* height of the drawn surface at (s,u), found by interpolating the same profile the mesh uses */
  ground(s, u) {
    const row = this.rowBuffer(); this.row(s, row);
    for (let c = 0; c < this.cols - 1; c++) if (u >= row[c].u && u <= row[c + 1].u) return this.road.y(s) + lerp(row[c].y, row[c + 1].y, (u - row[c].u) / Math.max(.001, row[c + 1].u - row[c].u));
    return this.road.y(s);
  }
  /* ---------- props ---------- */
  propGeometry() {
    // marker post: chamfered, sloping top, painted black band and a raised amber reflector
    const sh = new THREE.Shape(); sh.moveTo(-.045, -.055); sh.lineTo(.045, -.055); sh.lineTo(.065, -.035); sh.lineTo(.065, .035); sh.lineTo(.045, .055); sh.lineTo(-.045, .055); sh.lineTo(-.065, .035); sh.lineTo(-.065, -.035); sh.closePath();
    const body = new THREE.ExtrudeGeometry(sh, { depth: 1.1, steps: 3, bevelEnabled: true, bevelSize: .008, bevelThickness: .008, bevelSegments: 2 }); body.rotateX(-Math.PI / 2);
    const bp = body.attributes.position, bu = body.attributes.uv; for (let i = 0; i < bp.count; i++) { if (bp.getY(i) > 1) bp.setY(i, bp.getY(i) + bp.getZ(i) * .45); bu.setXY(i, .08 + (bp.getX(i) + bp.getZ(i) * .6 + .1) * 3.4, clamp(bp.getY(i) / 1.14, 0, 1)); }
    const ref = new THREE.BoxGeometry(.055, .15, .02); ref.translate(0, .86, .063); const ref2 = ref.clone(); ref2.rotateY(Math.PI); for (const g of [ref, ref2]) { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, .86 + u.getX(i) * .1, .02 + u.getY(i) * .1); }
    body.computeVertexNormals(); const post = this.join([body, ref, ref2]);
    const postMat = new THREE.MeshStandardMaterial({ roughness: .75, map: canvasTex(128, 512, (g, w, h) => {
      g.fillStyle = '#dcd8cc'; g.fillRect(0, 0, w, h); g.fillStyle = '#1b1c1e'; g.fillRect(0, 48, w, 150);
      for (let i = 0; i < 900; i++) { const x = hash(i, 1) * w, y = hash(i, 2) * h, a = hash(i, 3); g.fillStyle = a > .5 ? `rgba(90,70,48,${.05 + a * .10})` : `rgba(255,250,240,${a * .12})`; g.fillRect(x, y, 1 + hash(i, 4) * 5, 1 + hash(i, 5) * 9); }
      for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(120,108,92,${.35 + hash(i, 8) * .4})`; g.beginPath(); g.ellipse(hash(i, 6) * w, hash(i, 7) * h * .9, 1 + hash(i, 9) * 5, 1 + hash(i, 10) * 8, 0, 0, TAU); g.fill(); } // chipped paint
      const q = g.createLinearGradient(0, h, 0, h * .7); q.addColorStop(0, 'rgba(120,92,60,.85)'); q.addColorStop(1, 'rgba(120,92,60,0)'); g.fillStyle = q; g.fillRect(0, h * .7, w, h * .3);
      g.fillStyle = '#f2a41f'; g.fillRect(w * .84, h * .85, w * .16, h * .15); }) });
    // dry-stone parapet: rounded, slumped courses with a scanned stone face
    const wall = new THREE.BoxGeometry(.56, .86, 2.74, 3, 6, 18), wp = wall.attributes.position, wn = wall.attributes.normal, wu = wall.attributes.uv;
    for (let i = 0; i < wp.count; i++) {
      let x = wp.getX(i), y = wp.getY(i), z = wp.getZ(i); const nx = Math.abs(wn.getX(i)), ny = Math.abs(wn.getY(i)); wu.setXY(i, (nx > .5 ? z : ny > .5 ? z : x) / 1.7 + .3, (ny > .5 ? x : y) / 1.7 + .2);
      x *= 1.12 - y * .3; const end = Math.abs(z) > 1.36 ? 1 : 0, e = noise(z * 2.6 + 8, y * 3.3 + (x > 0 ? 30 : 5)) - .5; x += e * .13 + (Math.abs(y) > .42 ? -Math.sign(x) * .03 : 0); if (y > 0) y += (noise(Math.round(z / .34) * 1.7 + 8, x * 2 + 4) - .5) * .17; z += end * (noise(y * 5 + 3, x * 4 + 3) - .5) * .12; wp.setXYZ(i, x, y, z);
    }
    wall.computeVertexNormals(); wall.translate(0, .33, 0);
    const wallFar = new THREE.BoxGeometry(.6, .86, 2.74, 1, 1, 1), fu = wallFar.attributes.uv; for (let i = 0; i < fu.count; i++) fu.setXY(i, fu.getX(i) * 1.6 + .3, fu.getY(i) * .5 + .2); wallFar.translate(0, .33, 0);
    const wallMat = new THREE.MeshStandardMaterial({ roughness: .95, map: Ground.texture('stone_c', true), normalMap: Ground.texture('stone_n', false), color: new THREE.Color(3.1, 4.5, 7.2) }); wallMat.normalScale.set(1.4, 1.4);
    // plants are crossed photographs of the scans, trees are the scanned trunk with cards rendered from its own crown
    const scrubMat = new THREE.MeshStandardMaterial({ map: Ground.texture('plants', true, false), roughness: 1, side: THREE.DoubleSide, alphaTest: .42 }); leafShader(scrubMat, this.leaf, 1024, .05);
    const treeMat = new THREE.MeshStandardMaterial({ map: Ground.texture('tree', true, false), roughness: 1, side: THREE.DoubleSide, alphaTest: .42, envMapIntensity: .6 }); leafShader(treeMat, this.treeUni, 1024, .004);
    const postFar = new THREE.BoxGeometry(.13, 1.13, .11), pu = postFar.attributes.uv; for (let i = 0; i < pu.count; i++) pu.setX(i, .1 + pu.getX(i) * .6); postFar.translate(0, .565, 0);
    const G = { post, postFar, postMat, wall, wallFar, wallMat, scrubMat, treeMat };
    for (const n of ['rockA', 'rockB', 'rockC', 'rockD', 'rubble', 'stoneA', 'stoneB', 'stoneC', 'stoneD', 'stoneA_l', 'stoneB_l', 'stoneC_l', 'stoneD_l', 'rubble_l', 'tree', 'treeFar', 'treeDist']) G[n] = Ground.geometry(n);
    G.bush = this.cards([0, 1], .95, .66, 4, .10); G.grass = this.cards([2, 3], .62, .46, 4, .12); G.fern = this.cards([4, 4], 1.1, .5, 3, .04, 5); G.shrub = this.cards([6, 6], 1.7, 1.1, 5, .22); G.weed = this.cards([7, 8], .72, .54, 4, .14);
    return G;
  }
  join(list) {
    const P = [], N = [], U = []; for (const g0 of list) { const g = g0.index ? g0.toNonIndexed() : g0; P.push(...g.attributes.position.array); N.push(...g.attributes.normal.array); U.push(...g.attributes.uv.array); }
    const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); o.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); return o;
  }
  /* n upright cards fanned around the stem, using cells of the 3 x 3 plant sheet; `top` adds a flat card seen from above */
  cards(cells, w, h, n, off, top) {
    const P = [], N = [], U = [], I = [], C = 341 / 1024, quad = (pts, cell) => {
      const o = P.length / 3, x = (cell % 3) * C + .004, y = Math.floor(cell / 3) * C + .004, e = C - .008; for (const p of pts) { P.push(...p); const l = Math.hypot(p[0], .55, p[2]); N.push(p[0] / l, .55 / l + .3, p[2] / l); }
      U.push(x, y + e, x + e, y + e, x + e, y, x, y); I.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI + .3, c = Math.cos(a), s = Math.sin(a), k = (i % 2 ? 1 : -1) * off, ox = -s * k, oz = c * k, le = (i % 2 ? 1 : -1) * .1, q = .86 + .28 * hash(i, 7); quad([[-c * w / 2 * q + ox, -.03, -s * w / 2 * q + oz], [c * w / 2 * q + ox, -.03, s * w / 2 * q + oz], [c * w / 2 * q + ox - s * le, h * q, s * w / 2 * q + oz + c * le], [-c * w / 2 * q + ox - s * le, h * q, -s * w / 2 * q + oz + c * le]], cells[i % cells.length]); }
    if (top) quad([[-w / 2, h * .42, w / 2], [w / 2, h * .42, w / 2], [w / 2, h * .42, -w / 2], [-w / 2, h * .42, -w / 2]], top);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I); return g;
  }
  /* Instanced props for the whole road: a few detail tiers per kind, refilled every 15 m of riding. Only the first tier casts
     shadows. tiers = [mesh, used up to this many metres]; seen = [metres, metres per unit of scale] after which it is left out. */
  kind(name) {
    const G = this.geo, plant = seen => ({ mat: G.scrubMat, tiers: [[G[name], 34], [G[name], 1e9]], seen }), letter = name[4];
    if (name === 'tree') return { mat: G.treeMat, tiers: [[G.tree, 48], [G.treeFar, 170], [G.treeDist, 1e9]], seen: [700, 0] };
    if (name === 'post') return { mat: G.postMat, tiers: [[G.post, 40], [G.postFar, 1e9]], seen: [330, 0] };
    if (name === 'wall') return { mat: G.wallMat, tiers: [[G.wall, 40], [G.wallFar, 1e9]], seen: [420, 0] };
    if (name === 'rubble') return { mat: this.rockMat, tiers: [[G.rubble, 26], [G.rubble_l, 1e9]], seen: [35, 110] };
    if (name.startsWith('rock')) return { mat: this.rockMat, tiers: [[G[name], 38], [G['stone' + letter], 95], [G['stone' + letter + '_l'], 1e9]], seen: [120, 260] };
    if (name.startsWith('stone')) return { mat: this.rockMat, tiers: [[G[name], 30], [G[name + '_l'], 1e9]], seen: [60, 330] };
    return plant(name === 'grass' || name === 'weed' ? [50, 95] : [70, 190]);
  }
  slot(name) { if (!this.slots[name]) { const k = this.kind(name); k.mesh = k.tiers.map((t, i) => this.instanced(t[0], k.mat, 64, !i)); k.n = k.tiers.map(() => 0); this.slots[name] = k; } return this.slots[name]; }
  instanced(g, mat, cap, near) { const m = new THREE.InstancedMesh(g, mat, cap); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); m.frustumCulled = false; m.castShadow = near; m.receiveShadow = near; m.count = 0; m.visible = false; this.scene.add(m); return m; }
  /* 1 = full scenery; lower = simpler shapes sooner and fewer small stones, for phones */
  setDetail(simple, detail, min, cast, fullAhead) {
    if (simple !== this.simple || min !== this.min) { this.simple = simple; this.min = min; this.mat.needsUpdate = true; } if (cast !== this.cast || fullAhead !== this.fullAhead) { this.cast = cast; this.fullAhead = fullAhead; this.dirty = true; }
    if (detail !== this.detail) { this.detail = detail; this.dirty = true; } }
  fillSlots(s) {
    const here = Math.floor(s / CH), at = this.chunks.get(here) || this.chunks.values().next().value; if (!at) return;
    const ox = at.position.x, oz = at.position.z, me = this.road.at(s + 6, -1, this._me || (this._me = { x: 0, z: 0 })), th = this.road.th(s), fx = Math.sin(th), fz = -Math.cos(th); this.filled = s;
    for (const c of this.chunks.values()) for (const k in c.userData.items) this.slot(k);
    for (const name in this.slots) {
      const K = this.slots[name], T = K.tiers, n = K.n;
      // tier of one prop, or -1 when it is too small to see or well behind the rider (the mirrors still get the first 45 m)
      const tier = (a, i, dx, dz) => { const x = a[i + 12] + dx, z = a[i + 14] + dz, d0 = Math.hypot(x, z), d = d0 / this.detail; if (d > K.seen[0] + K.seen[1] * Math.hypot(a[i], a[i + 1], a[i + 2]) || (d0 > 45 * this.detail && x * fx + z * fz < -d0 * .25)) return -1; let t = 0; while (d > T[t][1]) t++; return t; };
      n.fill(0); for (const c of this.chunks.values()) { const a = c.userData.items[name]; if (a) for (let i = 0; i < a.length; i += 19) { const t = tier(a, i, c.position.x - me.x, c.position.z - me.z); if (t >= 0) n[t]++; } }
      for (let i = 0; i < T.length; i++) if (n[i] > K.mesh[i].instanceMatrix.count) { const o = K.mesh[i]; this.scene.remove(o); o.dispose(); K.mesh[i] = this.instanced(o.geometry, o.material, Math.ceil(n[i] * 1.4), !i); }
      n.fill(0);
      for (const c of this.chunks.values()) {
        const a = c.userData.items[name]; if (!a) continue; const dx = c.position.x - ox, dz = c.position.z - oz, ex = c.position.x - me.x, ez = c.position.z - me.z;
        for (let i = 0; i < a.length; i += 19) { const t = tier(a, i, ex, ez); if (t < 0) continue; const M = K.mesh[t].instanceMatrix.array, C = K.mesh[t].instanceColor.array, q = n[t]++, m = q * 16; for (let e = 0; e < 16; e++) M[m + e] = a[i + e]; M[m + 12] += dx; M[m + 14] += dz; C[q * 3] = a[i + 16]; C[q * 3 + 1] = a[i + 17]; C[q * 3 + 2] = a[i + 18]; }
      }
      K.mesh.forEach((m, i) => { m.castShadow = !i && this.cast > 0 && (this.cast > 8 || name !== 'rubble'); m.count = n[i]; m.visible = n[i] > 0; m.position.set(ox, 0, oz); if (n[i]) m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; });
    }
    // distant chunks draw a thinned triangle list over the same vertices
    const I = this.triangles(); for (const [k, c] of this.chunks) { c.children[0].castShadow = this.cast > 8 || (k >= here - 1 && k <= here + this.cast); const g = c.children[0].geometry, far = k > here + this.fullAhead || k < here - (this.fullAhead ? 1 : 0), want = far ? I.lite : I.inner; if (g.index.array !== want) c.children[0].geometry = this.withIndex(g, want); }
  }
  /* same vertex buffers, other triangle list */
  withIndex(g, list) { const h = new THREE.BufferGeometry(); for (const k in g.attributes) h.setAttribute(k, g.attributes[k]); h.setIndex(new THREE.BufferAttribute(list, 1)); h.boundingSphere = g.boundingSphere; g.attributes = {}; g.dispose(); return h; } // dispose frees only the old index
  props(grp, s0, ox, oz) {
    const r = this.route, L = {}, pt = { x: 0, z: 0 }, sd = r.seed, M = this._m || (this._m = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), e: new THREE.Euler(), p: new THREE.Vector3(), s: new THREE.Vector3() }), H = (i, k) => hash(s0 * 3 + i, sd + k);
    const put = (k, s, u, y, scale, o = {}) => { if (scale < .62 && /^rock/.test(k)) k = 'stone' + k[4]; // o: yaw, tx, tz tilt, sy height factor, c brightness, w warmth
      this.road.at(s, u, pt); M.e.set(o.tx || 0, o.yaw === undefined ? hash(s * 10 | 0, 2) * TAU : o.yaw, o.tz || 0); M.q.setFromEuler(M.e); M.m.compose(M.p.set(pt.x - ox, y, pt.z - oz), M.q, M.s.set(scale, scale * (o.sy || 1), scale)); const c = o.c || 1, w = o.w || 0; (L[k] || (L[k] = [])).push(...M.m.elements, c * (1 + w), c, c * (1 - w)); };
    const add = (k, s, u, sink, scale, o) => put(k, s, u, this.ground(s, u) - sink, scale, o);
    const kinds = ['rockA', 'rockB', 'rockC', 'rockD'], stone = i => ({ tx: (H(i, 70) - .5) * .5, tz: (H(i, 71) - .5) * .5, sy: .7 + .5 * H(i, 72), c: .78 + .4 * H(i, 73), w: (H(i, 74) - .5) * .16 }), few = r.grass ? .45 : 1;
    // fallen blocks and scree at the foot of the cliff
    for (let i = 0; i < 34 * few; i++) { const z = .10 + .52 * H(i, 1) ** 2.4, s = s0 + H(i, 2) * CH; add(kinds[1 + (H(i, 3) * 3 | 0)], s, Math.max(5.1 + z, this.wallU(s) - 2.1 + H(i, 4) * 1.9), z * .22, z, stone(i)); }
    for (let i = 0; i < 6; i++) if (H(i, 5) > .35 * (1 + r.grass)) { const z = .7 + .9 * H(i, 6), s = s0 + H(i, 7) * CH; add(i % 3 ? 'rockA' : i ? 'rockD' : 'rockB', s, Math.max(5.6 + z, this.wallU(s) + .1 * z), z * .2, z, { ...stone(i + 40), tx: 0, tz: 0, yaw: H(i, 8) * TAU }); }
    for (let i = 0; i < 26 * few; i++) { const s = s0 + H(i, 9) * CH; add('rubble', s, 5.2 + H(i, 10) * 2.1, .02, .45 + .75 * H(i, 11), { c: .8 + .35 * H(i, 12), yaw: H(i, 13) * TAU }); }
    // loose stones on the carriageway and its edges; purely visual, the biggest are a few centimetres
    for (let i = 0; i < (r.paved ? 9 : 34); i++) { const s = s0 + H(i, 14) * CH, e = H(i, 15), u = r.paved ? (e > .5 ? 4.6 + e : -4.4 - e) : [0, 4.1, -4.1, 5, -5, 2.2, -2.2][i % 7] + (e - .5) * .9; add('rubble', s, u, .004, r.paved || Math.abs(u) > 3.9 ? .22 + .3 * e : .10 + .1 * e, { c: .85 + .3 * e, yaw: e * 40 }); }
    // boulders along the lip and down the bank
    for (let i = 0; i < 14 * few; i++) { const z = .12 + .5 * H(i, 16) ** 2; add(kinds[1 + (H(i, 17) * 3 | 0)], s0 + H(i, 18) * CH, -5.7 - z - H(i, 19) * 1.8, z * .25, z, stone(i + 60)); }
    for (let i = 0; i < (r.water ? 9 : 4) * few; i++) { const z = .8 + 1.9 * H(i, 20) ** 1.5; add(kinds[H(i, 21) * 4 | 0], s0 + H(i, 22) * CH, -10.5 - z * .6 - H(i, 23) * (r.water ? 17 : 30), z * .3, z, stone(i + 90)); }
    for (let i = 0; i < 7; i++) add('rubble', s0 + H(i, 24) * CH, -6.1 - H(i, 25) * 2, .02, .6 + .7 * H(i, 26), { c: .85 + .25 * H(i, 27), yaw: H(i, 28) * TAU });
    if (r.water) for (let i = 0; i < 6; i++) { const z = .5 + 1.6 * H(i, 29) ** 2; add(kinds[1 + i % 3], s0 + H(i, 30) * CH, -7.8 - (i % 2 ? 20 + H(i, 31) * 9 : 90 + H(i, 31) * 12), z * .35, z, stone(i + 110)); }
    for (let s = s0 + 10; s < s0 + CH; s += 20) add('post', s, -5.7, .1, 1, { yaw: -this.road.th(s), tz: (hash(s, 3) - .5) * .12, tx: (hash(s, 4) - .5) * .06, c: .9 + .15 * hash(s, 5) });
    if (hash(s0, sd + 9) > .45) { const a = s0 + 4 + hash(s0, 4) * 20, m = 4 + (hash(s0, 5) * 7 | 0); for (let i = 0; i < m; i++) { const s = a + i * 2.7; if (s < s0 + CH && hash(s0 + i, 88) > .12) add('wall', s, -6.6, .05, 1, { yaw: -this.road.th(s) + (i % 2 ? Math.PI : 0), tx: Math.atan(this.road.slope(s)) * (i % 2 ? -1 : 1), c: .9 + .2 * hash(s | 0, 6) }); } }
    // plants
    const verge = (k, n, h, lo, hi, tone) => { for (let i = 0; i < n; i++) { const right = H(i, h) > .55, q = H(i, h + 1); add(k, s0 + H(i, h + 2) * CH, right ? 5.3 + q * 2 : -5.5 - q * q * (r.water ? 7 : 26), .03, lo + (hi - lo) * H(i, h + 3), { c: tone * (.8 + .4 * H(i, h + 4)), w: (H(i, h + 5) - .4) * .2, yaw: H(i, h + 6) * TAU }); } };
    const ledge = (k, n, h, lo, hi, tone) => { const P = this._p || (this._p = {}); for (let i = 0; i < n; i++) { const b = H(i, h) * (this.beds.length - 1) | 0; this.cliffPoint(s0 + H(i, h + 1) * CH, b, .97, P); put(k, P.s, P.u + .25, this.road.y(P.s) + P.y - .12, lo + (hi - lo) * H(i, h + 2), { c: tone * (.8 + .4 * H(i, h + 3)), yaw: H(i, h + 4) * TAU }); } };
    if (r.grass) {
      verge('grass', 80, 130, .8, 1.8, 1.05); verge('fern', 22, 140, .7, 1.4, 1); verge('weed', 26, 150, .8, 1.7, 1); verge('shrub', 7, 160, .9, 1.6, .75);
      ledge('grass', 46, 170, .9, 2, 1.05); ledge('fern', 26, 180, .9, 1.7, 1); ledge('weed', 26, 190, 1, 2.2, 1); ledge('shrub', 8, 200, 1.2, 2.2, .75);
      for (let i = 0; i < 24; i++) { const right = i % 3 === 0, s = s0 + H(i, 210) * CH, z = .34 + .34 * H(i, 211), u = right ? this.lip(s, this.wallH(s)) + 3 + H(i, 212) * 40 : -12 - H(i, 212) * 15; add('tree', s, u, .3, z, { c: .8 + .4 * H(i, 213), w: (H(i, 214) - .5) * .2, yaw: H(i, 215) * TAU, sy: .85 + .3 * H(i, 216) }); }
      const P = {}; for (let i = 0; i < 18; i++) { this.hillPoint(s0 + H(i, 217) * CH, H(i, 218) * 6 | 0, 1, P); put('tree', P.s, P.u - 3, this.road.y(P.s) + P.y, .4 + .35 * H(i, 219), { c: .75 + .4 * H(i, 220), yaw: H(i, 221) * TAU }); }
    } else {
      const k = r.snow ? .5 : 1; verge('bush', 9 * k, 130, .5, 1.25, 1.25); verge('grass', 20 * k, 140, .5, 1.15, 1.15); ledge('grass', 8 * k, 150, .6, 1.2, 1.1); ledge('bush', 5 * k, 160, .5, 1.1, 1.1);
      if (!r.water) { verge('bush', 16, 170, .7, 1.7, 1.2); verge('grass', 26, 180, .6, 1.4, 1.2); for (let i = 0; i < 2; i++) if (H(i, 190) > .35) add('tree', s0 + H(i, 191) * CH, i ? this.wallU(s0) + this.wallH(s0) * 1.3 + 8 + H(i, 192) * 20 : -13 - H(i, 192) * 26, .2, .2 + .1 * H(i, 193), { c: .9, sy: .85, yaw: H(i, 194) * TAU }); }
    }
    grp.userData.items = {}; for (const k in L) grp.userData.items[k] = new Float32Array(L[k]);
    if (window.Buildings) Buildings.place(this, grp, s0, ox, oz); if (window.Life) Life.place(this, grp, s0, ox, oz);
    const ci = Math.round(s0 / CH);
    if (ci % 4 === 1) grp.add(this.milestone(s0 + 31, ox, oz));
    if (r.flags && ci % 9 === 3) grp.add(this.flags(s0 + 24, ox, oz), this.chorten(s0 + 30, ox, oz));
  }
  place(obj, s, u, ox, oz) { const p = this.road.at(s, u, { x: 0, z: 0 }); obj.position.set(p.x - ox, this.ground(s, u), p.z - oz); obj.rotation.y = -this.road.th(s); return obj; }
  /* shapes shared by every milestone, flag line and chorten */
  kits() {
    const K = this.kit = {}, plaster = Ground.texture('scree_n', false); plaster.repeat.set(1, 1);
    // milestone: rounded head, bevelled edge, painted on both faces
    const sh = new THREE.Shape(); sh.moveTo(-.22, -.15); sh.lineTo(.22, -.15); sh.lineTo(.22, .5); sh.absarc(0, .5, .22, 0, Math.PI); sh.lineTo(-.22, -.15);
    K.km = new THREE.ExtrudeGeometry(sh, { depth: .13, bevelEnabled: true, bevelSize: .025, bevelThickness: .025, bevelSegments: 3, curveSegments: 16 }); K.km.translate(0, 0, -.065);
    const p = K.km.attributes.position, uv = K.km.attributes.uv, n = K.km.attributes.normal; for (let i = 0; i < p.count; i++) uv.setXY(i, clamp((p.getX(i) * (n.getZ(i) < -.5 ? -1 : 1) + .25) / .5, .01, .99) * .5, clamp((p.getY(i) + .05) / .80, .01, .99));
    K.kmMat = new THREE.MeshStandardMaterial({ roughness: .85, normalMap: plaster }); K.kmMat.normalScale.set(.25, .25);
    K.digit = Array.from({ length: 10 }, (_, d) => { const g = new THREE.PlaneGeometry(.13, .2), u = g.attributes.uv; for (let i = 0; i < 4; i++) u.setXY(i, .5 + (d % 4 + u.getX(i)) * .125, 1 - (Math.floor(d / 4) + 1 - u.getY(i)) * .25); return g; });
    K.digitMat = new THREE.MeshStandardMaterial({ roughness: .85, alphaTest: .4 });
    // prayer flags: soft cloth with block-printed panels, moved by the wind in the shader
    const cols = ['#2f5fae', '#e9e4d6', '#b93430', '#2f7f4d', '#e0a72f'];
    const cloth = canvasTex(640, 160, (g, w, h) => cols.forEach((c, i) => {
      const x = i * 128; g.fillStyle = c; g.fillRect(x, 0, 128, h); g.globalAlpha = .62; g.strokeStyle = g.fillStyle = i === 1 ? '#3a3f55' : '#1d1a1c'; g.lineWidth = 2; g.strokeRect(x + 11, 14, 106, 132); g.strokeRect(x + 16, 19, 96, 122); g.beginPath(); g.arc(x + 64, 78, 21, 0, TAU); g.stroke(); g.beginPath(); g.arc(x + 64, 78, 8, 0, TAU); g.fill();
      for (let a = 0; a < 8; a++) { g.beginPath(); g.moveTo(x + 64 + Math.cos(a * .785) * 9, 78 + Math.sin(a * .785) * 9); g.lineTo(x + 64 + Math.cos(a * .785) * 21, 78 + Math.sin(a * .785) * 21); g.stroke(); }
      for (let l = 0; l < 14; l++) if (l < 4 || l > 9) for (let k = 0; k < 11; k++) if (hash(l * 20 + k, i) > .2) g.fillRect(x + 21 + k * 8, 25 + l * 8, 2 + hash(k, l + i * 9) * 5, 1 + hash(l, k) * 4);
      g.globalAlpha = .10; for (let k = 0; k < 60; k++) { g.fillStyle = hash(k, 3) > .5 ? '#fff' : '#000'; g.fillRect(x + hash(k, i) * 120, hash(k, i + 7) * h, 1 + hash(k, 9) * 16, 1 + hash(k, 8) * 3); } g.globalAlpha = 1; }));
    const P = [], U = [], S = [], I = [], a = -6.4, b = 8.6, N = 40, hy = t => 6.4 - 1.5 * 4 * t * (1 - t) + 1.6 * t, line = []; for (let i = 0; i <= 40; i++) line.push(new THREE.Vector3(lerp(a, b, i / 40), hy(i / 40), 0));
    for (let i = 1; i < N; i++) { const o = P.length / 3; for (let y = 0; y < 5; y++) for (let x = 0; x < 4; x++) { const t = (i + (x / 3 - .5) * .84) / N, v = y / 4; P.push(lerp(a, b, t), hy(t) - v * .42 - .01, Math.sin(x * 1.4 + i * 2.1 + v * 2) * .05 * v); U.push((i % 5 + x / 3 * .98 + .01) / 5, 1 - v); S.push(v); } for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) { const q = o + y * 4 + x; I.push(q, q + 4, q + 1, q + 1, q + 4, q + 5); } }
    const g = K.flags = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('sway', new THREE.Float32BufferAttribute(S, 1)); g.setIndex(I); g.computeVertexNormals();
    K.flagMat = new THREE.MeshStandardMaterial({ map: cloth, side: THREE.DoubleSide, roughness: .95 }); K.flagMat.onBeforeCompile = s => { s.uniforms.uT = this.wet.uT; s.vertexShader = 'attribute float sway;uniform float uT;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n{float w=sin(uT*4.3+position.x*2.1+position.y*3.)+.5*sin(uT*7.1+position.x*5.3);transformed.z+=(w*.09+.12)*sway;transformed.x+=w*.02*sway;}'); };
    K.rope = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 60, .009, 4); K.ropeMat = new THREE.MeshStandardMaterial({ color: 0x4a4034, roughness: 1 });
    const pole = new THREE.CylinderGeometry(.045, .07, 7, 10, 6), pp = pole.attributes.position; for (let i = 0; i < pp.count; i++) { const y = pp.getY(i); pp.setX(i, pp.getX(i) + Math.sin(y * 1.1) * .03); } pole.computeVertexNormals(); K.pole = pole;
    K.poleMat = new THREE.MeshStandardMaterial({ roughness: .95, map: canvasTex(64, 256, (c, w, h) => { c.fillStyle = '#6d5a45'; c.fillRect(0, 0, w, h); for (let i = 0; i < 220; i++) { c.fillStyle = hash(i, 1) > .5 ? 'rgba(40,30,20,.25)' : 'rgba(190,165,130,.2)'; c.fillRect(hash(i, 2) * w, hash(i, 3) * h, 1 + hash(i, 4) * 2, 10 + hash(i, 5) * 60); } }) });
    // chorten: stepped plinth, bulbous dome, harmika and ringed spire turned on a lathe
    const step = (w, h, y) => { const s = new THREE.Shape(), q = w / 2 - .03; s.moveTo(-q, -q); s.lineTo(q, -q); s.lineTo(q, q); s.lineTo(-q, q); s.closePath(); const e = new THREE.ExtrudeGeometry(s, { depth: h - .06, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 2 }); e.rotateX(-Math.PI / 2); e.translate(0, y + .03, 0); return e; };
    const lathe = pts => new THREE.LatheGeometry(pts.map(q => new THREE.Vector2(q[0], q[1])), 28);
    const white = [step(1.8, .5, -.25), step(1.55, .55, .22), step(1.72, .1, .76), step(1.36, .15, .85), step(1.2, .14, .99), step(1.04, .13, 1.12), lathe([[.40, 1.24], [.46, 1.3], [.56, 1.5], [.585, 1.66], [.54, 1.8], [.40, 1.9], [.0, 1.95]]), step(.4, .26, 1.9), step(.5, .06, 2.14)].map(q => { const u = q.attributes.uv, v = q.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, (v.getX(i) + v.getZ(i) * .7) * .8, v.getY(i) * .8); return q; });
    K.chorten = this.join(white); K.chortenMat = new THREE.MeshStandardMaterial({ roughness: .92, normalMap: plaster, map: canvasTex(256, 256, (c, w, h) => { c.fillStyle = '#e6e0d2'; c.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(${hash(i, 1) > .4 ? '130,104,74' : '255,252,244'},${.03 + hash(i, 2) * .09})`; const x = hash(i, 3) * w; c.fillRect(x, hash(i, 4) * h, 1 + hash(i, 5) * 9, 6 + hash(i, 6) * 60); } }) }); K.chortenMat.map.wrapS = K.chortenMat.map.wrapT = THREE.RepeatWrapping; K.chortenMat.normalScale.set(.35, .35);
    const rings = [[.17, 2.2]]; for (let i = 0; i < 9; i++) { const q = .165 - i * .013, y = 2.22 + i * .075; rings.push([q, y], [q, y + .045], [q - .035, y + .05], [q - .035, y + .072]); } rings.push([.13, 2.9], [.14, 2.92], [.03, 2.96], [.05, 3.02], [.0, 3.1]);
    K.spire = lathe(rings); K.gold = new THREE.MeshStandardMaterial({ color: 0xb98a35, metalness: .75, roughness: .42 });
  }
  /* painted face with the route's town, and the ten figures, on one sheet */
  kmTexture(r) {
    const K = this.kit, dest = { Ladakh: 'LEH', Spiti: 'KAZA', 'Western Ghats': 'MUNNAR', Thar: 'SAM' }[r.name]; if (K.kmMat.map) K.kmMat.map.dispose();
    K.kmMat.map = K.digitMat.map = canvasTex(512, 512, (c, w, h) => {
      c.clearRect(0, 0, w, h); c.fillStyle = '#e3ddcc'; c.fillRect(0, 0, 256, 512); c.fillStyle = '#e2a925'; c.fillRect(0, 0, 256, 205);
      for (let i = 0; i < 420; i++) { c.fillStyle = `rgba(${hash(i, 1) > .5 ? '96,74,50' : '255,250,238'},${.04 + hash(i, 2) * .14})`; c.beginPath(); c.ellipse(hash(i, 3) * 256, hash(i, 4) * 512, 1 + hash(i, 5) * 9, 1 + hash(i, 6) * 12, 0, 0, TAU); c.fill(); }
      const q = c.createLinearGradient(0, 512, 0, 380); q.addColorStop(0, 'rgba(112,84,54,.9)'); q.addColorStop(1, 'rgba(112,84,54,0)'); c.fillStyle = q; c.fillRect(0, 380, 256, 132);
      c.fillStyle = '#1c1b1b'; c.textAlign = 'center'; c.font = '700 62px "Barlow Condensed",sans-serif'; c.fillText(dest, 128, 275); c.font = '700 118px "Barlow Condensed",sans-serif'; for (let d = 0; d < 10; d++) c.fillText(d, 256 + (d % 4) * 64 + 32, Math.floor(d / 4) * 128 + 106); });
    K.kmMat.needsUpdate = K.digitMat.needsUpdate = true;
  }
  shared(parts) { const o = new THREE.Group(); for (const [g, m, cast] of parts) { const x = new THREE.Mesh(g, m); x.userData.shared = true; x.castShadow = cast !== false; x.receiveShadow = true; o.add(x); } return o; }
  milestone(s, ox, oz) {
    const K = this.kit, km = String(Math.max(1, 90 - Math.floor(s / 1000) % 90)), o = this.shared([[K.km, K.kmMat]]);
    [...km].forEach((d, i) => { const m = new THREE.Mesh(K.digit[+d], K.digitMat); m.userData.shared = true; m.position.set((i - (km.length - 1) / 2) * .115, .20, .0935); m.receiveShadow = true; o.add(m); });
    this.place(o, s, -5.35, ox, oz); o.rotation.z = (hash(s, 5) - .5) * .08; return o;
  }
  flags(s, ox, oz) { const K = this.kit, o = this.shared([[K.flags, K.flagMat], [K.pole, K.poleMat], [K.rope, K.ropeMat, false]]); o.children[1].position.set(-6.4, 3, 0); return this.place(o, s, 0, ox, oz); }
  chorten(s, ox, oz) { const K = this.kit; return this.place(this.shared([[K.chorten, K.chortenMat], [K.spire, K.gold]]), s, -7.35, ox, oz); }
  gateMade() {
    const g = this.gate = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: .5, metalness: .4 });
    for (const x of [-5, 5]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(.09, .09, 5.4, 10), m); p.position.set(x, 2.7, 0); g.add(p); }
    const t = canvasTex(1024, 96, (c, w, h) => { c.fillStyle = '#f7a93b'; c.fillRect(0, 0, w, h); c.fillStyle = '#17181c'; for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(20 + i * 34, 0); c.lineTo(38 + i * 34, 0); c.lineTo(18 + i * 34, h); c.lineTo(i * 34, h); c.fill(); c.beginPath(); c.moveTo(w - 200 + i * 34, 0); c.lineTo(w - 182 + i * 34, 0); c.lineTo(w - 202 + i * 34, h); c.lineTo(w - 220 + i * 34, h); c.fill(); } c.font = '700 70px "Barlow Condensed",sans-serif'; c.textAlign = 'center'; c.fillText('CHECKPOINT', w / 2, 72); });
    const b = new THREE.Mesh(new THREE.PlaneGeometry(10, .95), new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .25 })); b.position.y = 4.95; g.add(b); g.visible = false; this.scene.add(g);
  }
  setGate(s) { if (s === null) { this.gate.visible = false; return; } const p = this.road.at(s, 0, { x: 0, z: 0 }); this.gate.position.set(p.x, this.road.y(s), p.z); this.gate.rotation.y = -this.road.th(s); this.gate.visible = true; }
  drop(g) {
    if (window.Buildings && Buildings.drop) Buildings.drop(g); if (window.Life && Life.drop) Life.drop(g);
    this.scene.remove(g); this.dirty = true; const mats = new Set([this.mat, this.rockMat, this.waterMat, ...Object.values(this.geo)]), geos = new Set(Object.values(this.geo));
    g.traverse(o => { if (o.isInstancedMesh) o.dispose(); if (o.userData.shared) return; if (o.geometry && !geos.has(o.geometry)) o.geometry.dispose(); if (o.material && !mats.has(o.material)) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
  }
  /* keeps chunks around s; builds at most `max` per call so frames stay short */
  update(s, dt, max, ahead) {
    this.time += dt; this.wet.uT.value = this.time % 2000;
    const here = Math.floor(s / CH), a = Math.max(0, here - 2), b = here + ahead; let n = 0;
    for (const [k, g] of this.chunks) if (k < a || k > b + 1) { this.drop(g); this.chunks.delete(k); }
    if (max === 1 && this.chunks.has(here + 2)) for (const c of this.chunks.values()) if (c.userData.todo) { c.userData.todo(); if (this.dirty) { this.here = here; this.dirty = false; this.fillSlots(s); } return 0; } // a far piece gets its stones and plants one frame after its ground
    const order = []; for (let k = here; k <= b; k++) order.push(k); for (let k = here - 1; k >= a; k--) order.push(k);
    for (const k of order) if (!this.chunks.has(k) && n < max) { const c = this.build(k); this.chunks.set(k, c); n++; if (max > 1 || k <= here + 2) c.userData.todo(); }
    if (this.dirty || Math.abs(s - this.filled) > 15) { this.here = here; this.dirty = false; this.fillSlots(s); }
    return n;
  }
}
