'use strict';
/* ---------- sky, sun, haze, shadows, distant ranges ----------
   Pictures (all made by us, clouds cut from CC0 Poly Haven skies):
     sky_day / sky_rain  R = cloud cover, G = cloud brightness (square root coded)
     sky_dusk            colour picture (square root coded)
     Each holds two half panoramas, one above the other: the top one is centred on the sun.
     sky_ridge           R,G = slope of an eroded 3 km mountain tile, B = hollows
     sky_height.png      height of the same tile, 16 bits in R and G */
const TIMES = {
  day: { sun: [-.52, .64, .53], sunC: 0xfff1dc, sunI: 4.5, hemi: .34, env: .66, exp: .80, dark: 0, glow: 0 },
  dusk: { sun: [-.62, .27, -.74], sunC: 0xffbf74, sunI: 4.9, hemi: .5, env: .95, exp: .98, dark: 0, glow: 1 },
  night: { sun: [-.06, .335, -.94], sunC: 0xa9c4f2, sunI: 1.0, hemi: .5, env: .9, exp: 1.25, dark: 1, glow: 0 }
};
/* look of each route: cloud cover, haze strength, sun strength, then the ranges:
   height, rock and valley colour, snow line in metres, snow amount, green cover */
const SKYLOOK = {
  Ladakh: { cover: .95, haze: 1, sun: 1, h: 1, rock: [.30, .225, .135], low: [.40, .31, .195], snow: 215, white: 1, green: 0 },
  Spiti: { cover: .8, haze: 1, sun: .95, h: 1.15, rock: [.30, .285, .285], low: [.46, .44, .43], snow: 20, white: 1, green: 0 },
  'Western Ghats': { cover: 1, haze: 1.15, sun: .9, h: .62, rock: [.10, .15, .055], low: [.13, .20, .07], snow: 9999, white: 0, green: 1, rain: 1 },
  Thar: { cover: .5, haze: 1.25, sun: 1, h: .13, rock: [.60, .44, .27], low: [.66, .50, .32], snow: 9999, white: 0, green: 0 }
};

/* ---------- haze ----------
   three.js fog is one flat colour added after tone mapping. This replaces it for every material: the haze
   takes the colour of the sky behind it, glows towards the sun, lies thicker in the valley and is mixed in
   before tone mapping, so far ground melts into the sky. The values are typed arrays on purpose: three.js
   copies uniforms per material but keeps typed arrays by reference, so one write reaches all materials. */
const HAZE = { hlHor: new Float32Array(3), hlZen: new Float32Array(3), hlGlow: new Float32Array(3), hlSun: new Float32Array(3), hlFog: new Float32Array(4), hlUp: new Float32Array(3), hlDn: new Float32Array(3) };
const HAZE_GLSL = `uniform vec3 hlHor,hlZen,hlGlow,hlSun;
  vec3 hlAir(vec3 r){float s=max(dot(r,hlSun),0.);float s2=s*s,s8=s2*s2;s8*=s8;return mix(hlHor,hlZen,clamp(r.y*1.5,0.,.55))+hlGlow*(s2*.22+s8*.6);}`;
{
  const C = THREE.ShaderChunk;
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vHaze;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vHaze = mvPosition.xyz * mat3( viewMatrix );\n#endif'; // view to world: times the transpose
  C.fog_pars_fragment = `#ifdef USE_FOG
    uniform vec3 fogColor; varying vec3 vHaze; uniform vec4 hlFog; ${HAZE_GLSL}
    vec3 hlHaze( vec3 c ) { float d = length( vHaze ); vec3 r = vHaze / d; float q = d * hlFog.x;
      float f = 1. - exp( - q * q * sqrt( q ) * clamp( exp( - vHaze.y * hlFog.w ), .8, 1.5 ) );
      
      #if defined( USE_COLOR ) && defined( USE_MAP ) // the built ground ends in a fine dither, so new pieces grow in instead of popping up
        if ( d > hlFog.y && fract( 52.98 * fract( dot( gl_FragCoord.xy, vec2( .0671, .00584 ) ) ) ) < ( d - hlFog.y ) / ( hlFog.z - hlFog.y ) ) discard;
      #endif
      return mix( c, hlAir( r ), f ); }
  #endif`;
  C.opaque_fragment += '\n#ifdef USE_FOG\n#define HL_HAZED\ngl_FragColor.rgb = hlHaze( gl_FragColor.rgb );\n#endif';
  C.fog_fragment = '#if defined( USE_FOG ) && ! defined( HL_HAZED )\n gl_FragColor.rgb = hlHaze( gl_FragColor.rgb );\n#endif';
  const put = u => { for (const k in HAZE) u[k] = { value: HAZE[k] }; };
  put(THREE.UniformsLib.fog); for (const k in THREE.ShaderLib) if (THREE.ShaderLib[k].uniforms.fogColor) put(THREE.ShaderLib[k].uniforms);
  // shadows fade out at the rim of the shadow map instead of ending in a line
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(/return shadow;/, 'vec2 rim = min( shadowCoord.xy, 1. - shadowCoord.xy ); return mix( 1., shadow, smoothstep( 0., .1, min( rim.x, rim.y ) ) );');
}

/* ---------- pictures ---------- */
const SkyKit = window.SkyKit = {
  tex: {}, tile: null,
  async load(renderer) {
    const img = f => new Promise(ok => { const i = Object.assign(new Image(), { crossOrigin: "anonymous" }); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = 'assets/' + f; });
    const [day, rain, dusk, ridge, height] = await Promise.all(['sky_day.jpg', 'sky_rain.jpg', 'sky_dusk.jpg', 'sky_ridge.jpg', 'sky_height.png'].map(img));
    const plain = (r, g, b) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true; return t; };
    const mk = (i, f) => { if (!i) return f; const t = new THREE.Texture(i); t.flipY = false; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
    this.tex = { day: mk(day, plain(0, 150, 150)), rain: mk(rain, plain(90, 140, 140)), dusk: mk(dusk, plain(120, 110, 110)), ridge: mk(ridge, plain(128, 128, 160)) };
    if (ridge) { const t = this.tex.ridge; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); }
    const N = 512, h = this.tile = new Float32Array(N * N); let d = null;
    try { const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(height, 0, 0); d = g.getImageData(0, 0, N, N).data; } catch (e) { }
    for (let i = 0; i < N * N; i++) h[i] = d ? (d[i * 4] * 256 + d[i * 4 + 1]) / 65535 * 428 : 428 * fbm((i % N) / 64, (i / N | 0) / 64, 4, 8, 8) ** 2;
  },
  height(x, z) { // metres, repeats every 3 km
    const N = 512, k = N / 3000; x *= k; z *= k; let i = Math.floor(x), j = Math.floor(z); const u = x - i, v = z - j; i &= 511; j &= 511; const p = (i + 1) & 511, q = ((j + 1) & 511) * N, h = this.tile; j *= N;
    return (h[j + i] * (1 - u) + h[j + p] * u) * (1 - v) + (h[q + i] * (1 - u) + h[q + p] * u) * v;
  }
};

class Sky {
  constructor(scene, renderer) {
    this.scene = scene; this.pm = new THREE.PMREMGenerator(renderer);
    const c = () => ({ value: new THREE.Color() });
    this.u = { zen: c(), hor: c(), sunC: c(), gnd: c(), sun: { value: new THREE.Vector3() }, dark: { value: 0 }, t: { value: 0 }, pic: { value: null }, photo: { value: 0 }, cover: { value: 1 }, cloudC: c(), calm: { value: 0 }, sunAz: { value: 0 } };
    for (const k in HAZE) this.u[k] = { value: HAZE[k] };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide, depthWrite: false, fog: false,
      // drawn at the far plane after everything solid, so only visible sky costs anything
      vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z=gl_Position.w*.999999;}',
      fragmentShader: `varying vec3 d;uniform vec3 zen,hor,sunC,sun,gnd,cloudC;uniform float dark,photo,cover,calm,sunAz;uniform sampler2D pic;${HAZE_GLSL}
        float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
        float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        vec3 h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
        vec3 stars(vec3 v,float N,float keep,float size){ // one star at a random spot in some cells of a grid
          vec3 c=floor(v*N),r=h3(c+7.);if(r.x>keep)return vec3(0.);
          vec3 q=h3(c+31.),p=normalize((c+.25+.5*q)/N);float m=h3(c+77.).x;m=m*m*m;m*=m;
          float e=length(p-v)/(size*(.75+.8*m));
          return mix(vec3(1.,.82,.66),vec3(.72,.84,1.),q.x)*exp(-e*e*2.2)*(.07+1.6*m);}
        void main(){
          vec3 v=normalize(d);float y=max(v.y,0.),el=asin(clamp(v.y,0.,1.))/1.5708;
          float az=fract((atan(v.x,-v.z)-sunAz)/6.283185+.25),half2=step(.5,az),t=1.-el*(1.7-.7*el);
          vec2 q=vec2((4.+(az-half2*.5)*2.*2040.)/2048.,(1.+t*510.+half2*512.)/1024.);
          vec3 tx=texture2D(pic,q).rgb;
          float sd=max(dot(v,sun),0.);
          vec3 air=hlAir(v),c;float thick=0.;
          if(photo>.5){ // golden hour: the picture itself, warmed towards the horizon
            c=tx*tx;c=max(mix(vec3(dot(c,vec3(.3,.5,.2))),c,1.45),0.)*1.3*mix(vec3(1.),cloudC,.6);thick=clamp((tx.r-tx.b)*3.+.5,0.,1.);
          }else{
            c=mix(hor,zen,1.-exp(-y*4.2));c+=hlGlow*(sd*sd*.16+pow(sd,12.)*.35);
            // finer edges than the picture has
            #ifdef HL_MIN
            float w=.5;
            #else
            float w=n(vec2(az*900.,el*450.))*.6+n(vec2(az*2100.,el*1050.))*.4;
            #endif
            thick=clamp(tx.r+(w-.5)*.28*tx.r*(1.-tx.r)*4.,0.,1.)*cover;
            float lm=tx.g*tx.g*1.6;c=mix(c,mix(vec3(.30,.36,.47),vec3(1.62,1.56,1.46),smoothstep(.12,.85,lm))*(.94+.12*w)*cloudC,thick);
          }
          if(dark>.5){
            vec3 mwN=vec3(.80,.45,.30);float b=dot(v,normalize(mwN));vec2 g=vec2(atan(v.y,v.x-v.z)*3.,b*5.);
            float f=n(g*2.+3.)*.5+n(g*5.3)*.3+n(g*12.)*.2,band=exp(-b*b*26.),rift=smoothstep(.42,.72,n(g*vec2(1.7,4.)+9.)*.6+f*.4)*exp(-b*b*160.);
            vec3 st=stars(v,30.,.07,.0013)*1.7+stars(v,85.,.07+band*.2,.0008)*.8+stars(v,160.,.20+band*.5,.0007)*.5;
            st+=mix(vec3(.030,.040,.075),vec3(.085,.070,.075),f)*band*(.5+2.6*f*f)*(1.-.8*rift);
            c+=st*(1.-thick)*smoothstep(.0,.22,v.y)*(1.-calm);
            // moon with seas, a soft edge and a halo in the haze
            vec3 mx=normalize(cross(vec3(0.,1.,0.),sun)),my=cross(sun,mx);vec2 m=vec2(dot(v,mx),dot(v,my))/.0135;float r=length(m);
            if(sd>.9){float sea=n(m*1.5+4.)*.6+n(m*3.7+1.)*.4;c+=vec3(1.,.96,.88)*(1.25-.75*smoothstep(.42,.7,sea))*smoothstep(1.04,.96,r)*(1.-.75*thick)*(1.-calm*.7)*1.15;}
            c+=vec3(.30,.36,.46)*(exp(-r*.55)*.30+pow(sd,60.)*.05);
          }else c+=sunC*(smoothstep(.99985,.99993,sd)*14.+pow(sd,900.)*3.+pow(sd,90.)*.35)*(1.-.75*thick*(1.-photo));
          c=mix(c,air,exp(-y*mix(15.,9.,photo)));
          if(calm>.5){float l=dot(c,vec3(.3,.5,.2));c=mix(c,vec3(l),.5);if(v.y<0.)c=mix(c,gnd,smoothstep(0.,-.1,v.y));}
          c*=1.+(h(gl_FragCoord.xy)-.5)*.018; // hides colour steps
          gl_FragColor=vec4(min(c,vec3(14.)),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const mk = () => new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 20), this.mat);
    this.dome = mk(); this.dome.renderOrder = 3; this.dome.frustumCulled = false; scene.add(this.dome);
    this.envScene = new THREE.Scene(); this.envScene.add(mk());
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048);
    const s = this.sun.shadow; s.camera.near = 1; s.camera.far = 320; s.bias = -.00025; s.normalBias = .035; this.box = 0;
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x806040, .5); scene.add(this.sun, this.sun.target, this.hemi);
    scene.fog = new THREE.Fog(0xffffff, 90, 600); this.ranges = new THREE.Group(); scene.add(this.ranges); this.rangeMaterial();
    this.ax = new THREE.Vector3(); this.ay = new THREE.Vector3(); this.fw = new THREE.Vector3(); this.pt = new THREE.Vector3();
  }
  set(route, time, renderer) {
    const T = TIMES[time], u = this.u, K = SKYLOOK[route.name] || SKYLOOK.Ladakh; this.T = T; this.look = K;
    const zen = u.zen.value, hor = u.hor.value, gnd = u.gnd.value, col = (a, b, c) => new THREE.Color(a, b, c);
    zen.set(route.zen); hor.set(route.haze); u.sunC.value.set(T.sunC); u.cloudC.value.setRGB(1, 1, 1); u.photo.value = T.glow; u.cover.value = K.cover;
    if (T.glow) { zen.setRGB(.09, .16, .30); hor.setRGB(.47, .37, .30); u.cloudC.value.setRGB(1.6, 1.08, .66); }
    else if (T.dark) { zen.setRGB(.0028, .007, .022); hor.setRGB(.017, .033, .068); u.cloudC.value.setRGB(.05, .068, .105); u.cover.value = K.cover * .4; }
    else { zen.multiply(col(.72, .86, 1.0)); hor.multiply(col(.70, .88, 1.08)); if (K.rain) { zen.lerp(col(.16, .30, .46), .8); hor.lerp(col(.56, .68, .76), .7); } }
    u.pic.value = SkyKit.tex[T.glow ? 'dusk' : K.rain ? 'rain' : 'day'];
    const S = u.sun.value.set(...T.sun).normalize(); u.sunAz.value = Math.atan2(S.x, -S.z); u.dark.value = T.dark;
    // haze shared by every material
    const glow = T.dark ? col(.018, .025, .040) : T.glow ? col(.85, .43, .12) : col(.42, .36, .27);
    HAZE.hlHor.set([hor.r, hor.g, hor.b]); HAZE.hlGlow.set([glow.r, glow.g, glow.b]); HAZE.hlSun.set([S.x, S.y, S.z]);
    const hz = hor.clone().lerp(zen, T.dark ? .3 : T.glow ? .5 : .45); HAZE.hlZen.set([hz.r, hz.g, hz.b]); this.reach(600);
    this.scene.fog.color.copy(hor);
    // light: the ground throws warm light back up
    this.sun.color.set(T.sunC); this.sun.intensity = T.sunI * (T.dark ? 1 : K.sun);
    const lit = this.sun.intensity * S.y / Math.PI + (T.dark ? .05 : .3); gnd.setRGB(...route.ground).multiplyScalar(.42).multiply(this.sun.color.clone().lerp(col(1, 1, 1), .4)).multiplyScalar(lit);
    this.hemi.intensity = T.hemi; this.hemi.color.copy(hor).lerp(zen, .35).multiplyScalar(T.dark ? 9 : 1.2); this.hemi.groundColor.copy(gnd).multiplyScalar(T.dark ? 3 : 1.5);
    renderer.toneMappingExposure = T.exp;
    u.calm.value = 1; if (this.env) this.env.dispose(); this.env = this.pm.fromScene(this.envScene, 0, 1, 3000); this.average(renderer, zen, hor, gnd); u.calm.value = 0; this.scene.environment = this.env.texture; this.envI = T.env;
    this.buildRanges(route, T);
  }
  /* the sky's mean light from above and from below, for the lighter shading */
  average(renderer, zen, hor, gnd) {
    const rt = this.avg || (this.avg = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType })), c = this.avgCam || (this.avgCam = new THREE.PerspectiveCamera(125, 1, 1, 3000)), px = new Uint16Array(1024), old = renderer.getRenderTarget();
    [[HAZE.hlUp, 1, hor.clone().lerp(zen, .45)], [HAZE.hlDn, -1, gnd]].forEach(([out, up, spare]) => {
      c.rotation.x = up * Math.PI / 2; c.updateMatrixWorld(); renderer.setRenderTarget(rt); renderer.render(this.envScene, c); px.fill(0); const s = [0, 0, 0];
      try { renderer.readRenderTargetPixels(rt, 0, 0, 16, 16, px); for (let i = 0; i < 1024; i += 4) for (let k = 0; k < 3; k++) s[k] += THREE.DataUtils.fromHalfFloat(px[i + k]) / 256; } catch (e) { /* use the plain colours */ }
      out.set(s[0] + s[1] + s[2] > 0 && s.every(Number.isFinite) ? s : [spare.r, spare.g, spare.b]); });
    renderer.setRenderTarget(old);
  }
  /* lighter: a quarter of the triangles in the far ranges, nearer end of the built ground, shorter shader for the clouds */
  setDetail(end, coarse, min) { this.far = end; if (coarse !== this.coarse) { this.coarse = coarse; for (const m of this.ranges.children) m.geometry.setIndex(this.rangeIndex[coarse ? 1 : 0]); } if (min !== !!this.mat.defines.HL_MIN) { this.mat.defines = min ? { HL_MIN: 1 } : {}; this.mat.needsUpdate = true; } }
  /* `end` is where the built ground stops, in metres */
  reach(end) { this.end = end; HAZE.hlFog.set([this.look.haze / (end * 1.03), end * .94, end * .985, .0035]); this.scene.fog.near = end * .15; this.scene.fog.far = end; }

  /* ---------- distant ranges: a ring of real, eroded relief around the rider ---------- */
  rangeMaterial() {
    this.ru = { tile: { value: null }, off: { value: new THREE.Vector2() }, rock: { value: new THREE.Color() }, low: { value: new THREE.Color() }, snow: { value: new THREE.Vector3() }, light: { value: new THREE.Color() }, amb: { value: new THREE.Color() }, bounce: { value: new THREE.Color() }, thin: { value: new THREE.Vector2() } };
    for (const k in HAZE) this.ru[k] = { value: HAZE[k] };
    this.rangeMat = new THREE.ShaderMaterial({ uniforms: this.ru, fog: false,
      vertexShader: 'attribute vec2 k;varying vec3 p;varying vec2 vk;varying vec3 ray;void main(){p=position;vk=k;vec4 w=modelMatrix*vec4(position,1.);ray=w.xyz-cameraPosition;gl_Position=projectionMatrix*viewMatrix*w;}',
      fragmentShader: `varying vec3 p,ray;varying vec2 vk;uniform sampler2D tile;uniform vec2 off,thin;uniform vec3 rock,low,snow,light,amb,bounce;${HAZE_GLSL}
        void main(){
          vec2 q=(p.xz+off)/3000.;vec3 a=texture2D(tile,q).rgb,b=texture2D(tile,q.yx*5.3+.31).rgb;
          vec2 g=((a.xy-.5)*4.+(b.yx-.5)*1.5)*vk.x;vec3 n=normalize(vec3(-g.x,1.,-g.y));
          float cav=a.b*1.25*(.7+.5*b.b),high=p.y;
          // rock beds, scree in the hollows, snow on the gentler high ground
          float bed=texture2D(tile,vec2(high*.0031+a.b*.05,q.x*.6+q.y*.4)).b;
          vec3 c=mix(low,rock,smoothstep(.25,.75,length(g)*.55+b.b*.35));c*=(.80+.36*bed*(1.-snow.z*.6))*(.60+.8*b.b);
          float s=smoothstep(snow.x-70.,snow.x+110.,high+(b.b-.5)*170.+(a.b-.5)*-120.)*smoothstep(.36,.60,n.y+(b.b-.5)*.25)*snow.y;
          c=mix(c,vec3(.86,.89,.94),s);
          c*=.92;vec3 l=light*max(dot(n,hlSun),0.)*vk.y+mix(bounce,amb,n.y*.5+.5);
          c*=l*mix(1.,cav,.75);
          // air: blue scatters first, and the valley floor is thickest
          float d=length(ray);vec3 r=ray/d;float x=d*thin.x*mix(.55,1.,exp(-max(high,0.)*.006))+3.*exp(-max(high+75.,0.)*thin.y);
          c=mix(hlAir(r),c,exp(-x*vec3(.82,1.,1.28)));
          gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
  }
  buildRanges(route, T) {
    this.ranges.children.slice().forEach(m => { m.geometry.dispose(); this.ranges.remove(m); });
    const K = this.look, u = this.ru, S = this.u.sun.value, ox = route.seed * 311 % 3000, oz = route.seed * 173 % 3000;
    u.tile.value = SkyKit.tex.ridge; u.off.value.set(ox, oz); u.rock.value.setRGB(...K.rock); u.low.value.setRGB(...K.low); u.snow.value.set(K.snow, K.white, K.green);
    u.light.value.copy(this.sun.color).multiplyScalar(this.sun.intensity / Math.PI); const h = this.u.hor.value.clone().lerp(this.u.zen.value, .4); u.amb.value.copy(h).multiplyScalar(T.dark ? 1.5 : .75); u.bounce.value.copy(this.u.gnd.value).multiplyScalar(.7);
    u.thin.value.set(K.haze * (T.dark ? .00034 : .00046), .015);
    const SEC = 8, A = 144, R = 46, r0 = 640, r1 = 3300, NA = SEC * A, V = new Float32Array((NA + 1) * (R + 1) * 3), KK = new Float32Array((NA + 1) * (R + 1) * 2);
    // the relief grows with distance; low gaps open the view in places
    const grow = (r, w) => K.h * (.34 + 1.15 * sstep(750, 2900, r)) * w, foot = r => -115 + 75 * sstep(800, 3200, r) * (K.h > .3 ? 1 : .8), wide = new Float32Array(NA + 1);
    for (let i = 0; i <= NA; i++) wide[i] = .72 + .62 * noise(i / NA * 14, route.seed, 14);
    const W = (x, z) => { const f = (Math.atan2(x, -z) / TAU + 1) % 1 * NA; return wide[f | 0]; };
    for (let i = 0, q = 0; i <= NA; i++) {
      const a = i / NA * TAU, sx = Math.sin(a), sz = -Math.cos(a);
      for (let j = 0; j <= R; j++, q++) {
        const r = r0 + (r1 - r0) * Math.pow(j / R, 1.25), x = sx * r, z = sz * r, g = grow(r, wide[i]), y = foot(r) + SkyKit.height(x + ox, z + oz) * g;
        V[q * 3] = x; V[q * 3 + 1] = y; V[q * 3 + 2] = z; KK[q * 2] = g;
        // does another ridge stand between this point and the sun?
        let lit = 1; const sh = Math.hypot(S.x, S.z), dx = S.x / sh, dz = S.z / sh, up = S.y / sh;
        for (let m = 0, d = 24; m < 11 && lit > 0; m++, d *= 1.38) { const px = x + dx * d, pz = z + dz * d, pr = Math.hypot(px, pz); if (pr < r0) break; const over = foot(pr) + SkyKit.height(px + ox, pz + oz) * grow(pr, W(px, pz)) - (y + 4 + up * d); if (over > 0) lit = Math.min(lit, 1 - over / (d * .06 + 5)); }
        KK[q * 2 + 1] = Math.max(0, lit);
      }
    }
    const n = R + 1; this.rangeIndex = this.rangeIndex || [1, 2].map(k => { const I = []; for (let i = 0; i < A; i += k) for (let j = 0; j < R; j += k) { const p = i * n + j, q = p + n * k; I.push(p, q, p + k, p + k, q, q + k); } return new THREE.BufferAttribute(new Uint16Array(I), 1); });
    for (let s = 0; s < SEC; s++) { // eight sectors, so most are culled
      const f = s * A * n, t = (s + 1) * A * n + n, g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(V.slice(f * 3, t * 3), 3)); g.setAttribute('k', new THREE.BufferAttribute(KK.slice(f * 2, t * 2), 2)); g.setIndex(this.rangeIndex[this.coarse ? 1 : 0]);
      const m = new THREE.Mesh(g, this.rangeMat); m.renderOrder = 2; this.ranges.add(m);
    }
  }
  follow(cam, focus, dt) {
    this.u.t.value += dt; this.dome.position.copy(cam); this.ranges.position.set(cam.x, focus.y - 12, cam.z);
    const hl = window.highline, sh = this.sun.shadow, near = hl && hl.state === 'garage', end = this.far || 600; if (this.end !== end) this.reach(end);
    // the shadow box looks ahead of the camera; close and fine in the garage
    const half = near ? 13 : 28; if (half !== this.box) { this.box = half; const c = sh.camera; c.left = c.bottom = -half; c.right = c.top = half; c.updateProjectionMatrix(); }
    this.pt.copy(focus); if (hl && !near) { hl.camera.getWorldDirection(this.fw); this.fw.y = 0; this.pt.addScaledVector(this.fw.normalize(), 17); }
    // move in whole texels along the axes of the shadow map so edges do not swim
    const k = 2 * half / sh.mapSize.x, d = this.u.sun.value, X = this.ax.set(0, 1, 0).cross(d).normalize(), Y = this.ay.crossVectors(d, X), px = this.pt.dot(X), py = this.pt.dot(Y);
    this.pt.addScaledVector(X, Math.round(px / k) * k - px).addScaledVector(Y, Math.round(py / k) * k - py);
    this.sun.target.position.copy(this.pt); this.sun.position.copy(this.pt).addScaledVector(d, 150);
  }
}
