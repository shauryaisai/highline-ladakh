/* Highline: riding model, cameras, controls, sound, menus. */
'use strict';
{
const $ = id => document.getElementById(id), G = 9.81;
const KEY = 'highline-v1';
const store = Object.assign({ route: 0, bike: 0, paint: 0, time: 0, traffic: 0, ride: 0, vol: 70, sens: 100, assist: 1, qual: 0, mph: 0, cam: 0, saved: null, best: {} }, (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })());
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { } };
const TIME = ['day', 'dusk', 'night'], TIMEN = ['Day sky', 'Golden hour', 'Night sky'], TRAF = [['two', 'Two-way'], ['one', 'Same way only'], ['off', 'Off']], RIDES = ['Free ride', 'Checkpoints'], QUAL = ['Auto', 'High', 'Low', 'Very low', 'Extremely low'], ASSIST = ['Off', 'Light', 'Strong'];
for (const [k, n] of [['route', 4], ['bike', BIKES.length], ['paint', PAINTS.length], ['time', 3], ['traffic', 3], ['ride', 2], ['assist', 3], ['qual', 5], ['cam', 3]]) if (!(store[k] >= 0 && store[k] < n)) store[k] = 0;

let renderer, scene, camera, tex, world, sky, bike, traffic, mirrorRT, mirrorCam, mirrorMat, dust, post;
let W = 1, H = 1, state = 'load', pr = 1, slow = 0, frame = 0, clock = 0;
const input = { steer: 0, gas: 0, brake: 0, tSteer: 0, tGas: 0, tBrake: 0 }, keys = {};
const P = { s: 300, u: -1.6, phi: 0, v: 0, lean: 0, k: 0, gear: 1, rpm: .12, dist: 0, base: 0, st: 0, shift: 0, pitch: 0, shake: 0, crash: 0, fall: 0, fv: 0 };
const run = { t: 0, next: 0, n: 0, lamp: false, max: 0 };
const cam = { pos: new THREE.Vector3(), q: new THREE.Quaternion(), yaw: -.42, orbit: 0, intro: 0, drag: null, chase: null, roll: 0 };
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), M = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), pt = { x: 0, z: 0 };

/* ---------- riding model, in road coordinates ---------- */
const GTOP = [52, 82, 110, 136, 160, 185];
function physics(dt) {
  const sp = bike.spec, rt = world.route;
  input.steer = damp(input.steer, input.tSteer, 9, dt); input.gas = damp(input.gas, input.tGas, input.tGas > input.gas ? 7 : 14, dt); input.brake = damp(input.brake, input.tBrake, 12, dt);
  const off = sstep(4.2, 5.2, Math.abs(P.u)), slope = world.road.slope(P.s) * Math.cos(P.phi), grip = (rt.paved ? 1 : rt.snow ? .72 : .84) * (sp.scr && !rt.paved ? sp.grip : 1);
  P.shift = Math.max(0, P.shift - dt);
  const drive = P.shift > 0 ? 0 : Math.min(5.4, sp.power / Math.max(P.v, 6)) * Math.pow(input.gas, 1.25);
  let a = drive - .00093 * (48 / sp.top) ** 3 * P.v * P.v - (P.v > .05 ? .14 + (1 - input.gas) * .5 * Math.min(1, P.v / 4) + off * 1.6 * Math.min(1, P.v / 6) : 0) - G * slope * .55 - 9 * grip * Math.pow(input.brake, 1.3);
  if (P.v < .4 && input.gas < .04) a = Math.min(a, -P.v * 4); // hold still on hills
  P.v = Math.max(0, P.v + a * dt); P.pitch = damp(P.pitch, clamp(-a, -5, 9) * .0062, 7, dt);
  /* bars turn the bike directly when slow; lean limits the turn when fast */
  const sens = store.sens / 100, kMax = 1 / (5.5 + P.v * P.v / (7.4 * grip)); let k = input.steer * sens * kMax;
  const kr = world.road.k(P.s);
  if (store.assist) { const f = store.assist === 2 ? 1 : .62, calm = 1 - .55 * Math.min(1, Math.abs(input.steer) * 1.6); k += (kr * f - P.phi * (store.assist === 2 ? .05 : .022) * calm) * Math.min(1, P.v / 4); }
  k = clamp(k, -kMax * 1.25, kMax * 1.25); P.k = damp(P.k, k, 7, dt);
  const ds = P.v * Math.cos(P.phi) / Math.max(.3, 1 - P.u * kr) * dt; P.s += ds; P.u += P.v * Math.sin(P.phi) * dt; P.phi += P.v * P.k * dt - kr * ds; P.dist += Math.max(0, ds);
  if (Math.abs(P.phi) > 1.15) P.phi = clamp(P.phi, -1.15, 1.15);
  P.lean = damp(P.lean, clamp(Math.atan(P.v * P.v * P.k / G), -.85, .85), 8, dt); P.st = damp(P.st, clamp(P.k * 1.45 + input.steer * .05, -.5, .5), 10, dt);
  /* automatic gearbox */
  const kmh = P.v * 3.6, r = kmh / GTOP[P.gear - 1]; if (P.shift <= 0) { if (P.gear < 6 && r > .56 + .40 * input.gas) { P.gear++; P.shift = .22; } else if (P.gear > 1 && r < .34) { P.gear--; P.shift = .12; } }
  const rt2 = clamp(kmh / GTOP[P.gear - 1], 0, 1.05), want = Math.max(.13 + input.gas * .22 * (1 - Math.min(1, P.v / 4)), rt2) - (P.shift > 0 ? .08 : 0); P.rpm = damp(P.rpm, want, 12, dt);
  P.shake = damp(P.shake, (rt.paved ? .12 : .5) * Math.min(1, P.v / 22) + off * Math.min(1, P.v / 10) * .9, 6, dt); run.max = Math.max(run.max, kmh);
  /* edges */
  const wall = world.wallU(P.s) - 1.05;
  if (P.u > wall) { const hit = P.v * Math.sin(P.phi); P.u = wall; if (hit > 5.2) return crash('You hit the rock face'); if (P.phi > 0) { P.v *= 1 - Math.min(.5, hit * .09); P.phi = -.03; if (hit > .8) { P.shake = 1.6; sound.thud(hit / 5); } } P.v *= 1 - dt * .9; }
  if (P.u < EDGE_L - .15) { P.fall = 1; return crash('You went over the edge'); }
}
function crash(why, vehicle) {
  if (state !== 'ride') return; state = 'crash'; run.hit = vehicle || null; P.crash = 0.0001; run.why = why; const edge = P.fall; P.fall = 0; run.side = edge ? -1 : vehicle ? (Math.sign(vehicle.u - P.u) || 1) : -1;
  Crash.hit(edge ? 0 : Math.min(.13, P.v * .006)); Crash.start({ vehicle, side: run.side, edge }); sound.thud(1.3); $('hud').hidden = true; release();
}
/* the solids and joints live in crash.js; the ride only follows the fallen motorcycle. Returns the slowed-down time step */
function crashStep(dt) {
  P.crash += dt; input.gas = input.brake = 0; P.rpm = damp(P.rpm, .1, 4, dt); const h = Crash.step(dt), S = Crash.S, B = Crash.B; P.s = B.s; P.u = B.u; P.v = S.wheel; P.st = S.steer; P.pitch = P.shake = P.k = 0;
  if (S.done && $('over').hidden) { showOver(run.why, `${(P.dist / 1000).toFixed(2)} km this ride, top speed ${spd(run.max)}.`, 'Get back on'); } return h;
}
function showOver(t, p, b) { $('oT').textContent = t; $('oP').textContent = p; $('oGo').textContent = b; $('over').hidden = false; $('oGo').focus({ preventScroll: true }); }
function stand() { Crash.stop(); Object.assign(head, { x: 0, vx: 0, y: 0, vy: 0, z: 0, vz: 0, yaw: 0, roll: 0, v: 0, a: 0 }); bike.blob.visible = true; Object.assign(P, { u: -1.8, phi: 0, v: 0, lean: 0, k: 0, gear: 1, st: 0, crash: 0, fall: 0, fv: 0, pitch: 0, shake: 0, shift: 0, rpm: .13 }); input.steer = input.gas = input.brake = 0; traffic.clear(P.s, 60); }

/* ---------- placing things ---------- */
function placeBike() {
  if (Crash.S.on) return Crash.pose();
  const R = world.road; R.at(P.s, P.u, pt); const psi = R.th(P.s) + P.phi, b = bike.root, moving = P.v > .1 ? P.shake * .008 * (noise(clock * 17, 3) - .5) : 0;
  b.position.set(pt.x, R.y(P.s) + world.bump(P.s, P.u) + moving - (P.fall ? P.fall - 1 : 0), pt.z); b.rotation.set(Math.atan(R.slope(P.s) * Math.cos(P.phi)) - P.pitch * .6, -psi, 0, 'YXZ');
  const parked = state === 'garage' || (state === 'intro' && cam.intro < .75); const L = parked ? -.16 : P.lean; bike.body.rotation.z = -L; bike.body.position.y = -Math.abs(Math.sin(L)) * .03 + (P.crash ? .12 * Math.sin(Math.min(1.36, Math.abs(P.lean))) : 0);
}
/* rider's eye: low behind the clocks, looking level up the road. The seat view sits higher and shows more of the motorcycle. */
const EYES = { 0: [0, 1.26, .0, -.15], 2: [0, 1.43, .30, -.25] };
const head = { x: 0, vx: 0, y: 0, vy: 0, z: 0, vz: 0, yaw: 0, roll: 0, v: 0, a: 0 };
/* the head hangs on a soft spring: it sways out of bends, dips forward under brakes and turns to look through the corner */
function headStep(dt) {
  if (!(dt > 0)) return; dt = Math.min(dt, .05); const acc = clamp((P.v - head.v) / dt, -12, 9); head.v = P.v; head.a = damp(head.a, acc, 9, dt);
  const amt = [1, 1, .5][store.cam], road = P.shake + Math.min(1, P.v / 30) * .35, n = (a, f) => (noise(clock * f, a) - .5), q = [['x', clamp(-P.k * P.v * P.v * .0045, -.05, .05) * amt + n(21, 5) * .010 * road], ['y', -Math.abs(head.a) * .0014 + n(22, 11) * .026 * road + Math.sin(clock * 1.7) * .0022], ['z', clamp(head.a * .0065, -.075, .05) * amt]];
  for (const [k, to] of q) { const v = 'v' + k; for (let i = 0; i < 2; i++) { head[v] += ((to - head[k]) * 170 - head[v] * 17) * dt / 2; head[k] += head[v] * dt / 2; } }
  head.yaw = damp(head.yaw, clamp(P.k * 9 + P.st * .22, -.34, .34) * amt, 4.2, dt); head.roll = damp(head.roll, P.lean * .30, 7, dt);
}
/* camera path in bike space for the ride-start swoop: [x,y,z, lookx,looky,lookz] */
const SWOOP = [[2.1, 1.55, 2.6, 0, .62, -.1], [1.55, 1.95, 1.9, -.1, .7, -.7], [.75, 2.0, 1.15, -.1, .8, -1.1], [.12, 1.75, .72, 0, .85, -1.3]];
function spl(a, t) { const n = a.length - 1, x = clamp(t, 0, 1) * n, i = Math.min(n - 1, Math.floor(x)), f = x - i, p = q => a[clamp(q, 0, n)]; return a[0].map((_, c) => { const A = p(i - 1)[c], B = p(i)[c], C = p(i + 1)[c], D = p(i + 2)[c]; return .5 * (2 * B + (C - A) * f + (2 * A - 5 * B + 4 * C - D) * f * f + (3 * B - A - 3 * C + D) * f * f * f); }); }
function introEnd() { const E = W < H ? EYES[2] : EYES[store.cam === 2 ? 2 : 0], z = E[2] + eyeBack(), a = pitchNow(); return [E[0], E[1], z, 0, E[1] + Math.sin(a) * 3, z - Math.cos(a) * 3]; }
function look(from, to, roll) { camera.position.copy(from); M.lookAt(from, to, UP); camera.quaternion.setFromRotationMatrix(M); if (roll) camera.rotateZ(roll); }
function garageEye() { const y = cam.yaw + Math.sin(clock * .12) * .06, r = W / H < 1 ? 7 : 3.35; return [Math.sin(y) * r, (W / H < 1 ? 1.12 : .84) + cam.orbit, Math.cos(y) * r, 0, .64, 0]; }
function cameras(dt) {
  const b = bike.root, portrait = W < H; b.updateMatrixWorld(true);
  let fov = portrait ? 66 : 50; camera.clearViewOffset();
  if (state === 'garage') {
    const e = garageEye(); v1.set(e[0], e[1], e[2]).applyMatrix4(b.matrixWorld); const gy = world.road.y(P.s) + .3; v1.y = Math.max(v1.y, gy); look(v1, v2.set(e[3], e[4], e[5]).applyMatrix4(b.matrixWorld)); fov = 38;
    if (!$('menu').hidden) { if (portrait) camera.setViewOffset(W, H, 0, H * .10, W, H); else camera.setViewOffset(W, H, -$('panel').offsetWidth / 2, 0, W, H); }
    cam.pos.copy(camera.position);
  } else if (state === 'intro') {
    const t = cam.intro, path = [garageEye(), ...SWOOP, introEnd()], c = spl(path, t * t * (3 - 2 * t));
    v1.set(c[0], c[1], c[2]).applyMatrix4(b.matrixWorld); look(v1, v2.set(c[3], c[4], c[5]).applyMatrix4(b.matrixWorld)); fov = lerp(38, fpFov(portrait), sstep(.1, 1, t));
  } else if (Crash.S.on) { fov = Crash.camera(camera, dt, portrait); bike.blob.visible = false; cam.chase = null;
  } else if (store.cam !== 1) {
    headStep(state === 'pause' ? 0 : dt); const E = portrait ? EYES[2] : EYES[store.cam], lean = P.lean, sh = P.shake, n = (a, f) => (noise(clock * f, a) - .5) * sh;
    fov = fpFov(portrait) + Math.min(9, P.v * .22);
    v1.set(E[0] + Math.sin(lean) * E[1] * .87 + head.x, E[1] - (1 - Math.cos(lean)) * 1.1 + head.y - Math.max(0, P.pitch) * .4, E[2] + eyeBack() + head.z - P.pitch * .5).applyMatrix4(b.matrixWorld); camera.position.copy(v1); camera.quaternion.copy(b.quaternion);
    camera.rotateY(-head.yaw); camera.rotateX((portrait ? pitchNow() : E[3]) + clamp(head.a * .0045, -.045, .03) - P.pitch * .3 + n(3, 11) * .006); camera.rotateZ(-lean * .72 + head.roll + n(4, 8) * .008);
  } else {
    fov = portrait ? 68 : 56; bike.blob.visible = !P.fall; const psi = world.road.th(P.s) + P.phi * .6, hx = Math.sin(psi), hz = -Math.cos(psi), back = 3.9 + P.v * .025; world.road.at(P.s - back, clamp(P.u - Math.sin(P.phi) * back * .5, -5.4, 5), pt); v1.set(pt.x, Math.max(world.road.y(P.s - back) + 1.3, world.road.y(P.s) + 1.95), pt.z);
    for (const c of traffic.list) if (Math.abs(P.s - back - c.s) < c.len / 2 + 1.6 && Math.abs(clamp(P.u, -5.4, 5) - c.u) < c.wid / 2 + 1) v1.y = world.road.y(P.s) + 5.2; // rise over anything close behind
    if (P.crash && P.crash < .02) cam.chase = null; if (!cam.chase || cam.chase.distanceTo(v1) > 25) cam.chase = v1.clone(); else { v2.set(hx * P.v * dt, 0, hz * P.v * dt); if (!P.fall) cam.chase.add(v2); cam.chase.lerp(v1, 1 - Math.exp(-5 * dt)); if (P.fall) cam.chase.y = Math.max(cam.chase.y, b.position.y + 2.5, world.road.y(P.s) + 1.2); }
    look(cam.chase, v2.set(b.position.x + hx * 2.2, b.position.y + (P.crash ? .3 : 1.0), b.position.z + hz * 2.2), -P.lean * (P.crash ? 0 : .12));
  }
  if (Math.abs(camera.fov - fov) > .01) { camera.fov = fov; } camera.updateProjectionMatrix();
}
const eyeBack = () => W < H ? .2 : 0; // upright phones: sit further back so both mirrors and hands fit
const pitchNow = () => W < H ? -.09 : EYES[store.cam === 2 ? 2 : 0][3]; // look further up the road on upright phones, so the tank does not fill the screen
const fpFov = portrait => portrait ? 84 : clamp((store.cam === 2 ? 58 : 66) + (1.9 - W / H) * 8, store.cam === 2 ? 54 : 61, 74);
const firstPerson = () => (state === 'ride' || state === 'pause') && store.cam !== 1 && !P.crash;

/* dust from the back wheel and from traffic */
function makeDust() {
  const N = 140, g = new THREE.BufferGeometry(); dust = { N, p: new Float32Array(N * 3), a: new Float32Array(N), z: new Float32Array(N), v: Array.from({ length: N }, () => [0, 0, 0]), i: 0, acc: 0 };
  g.setAttribute('position', new THREE.BufferAttribute(dust.p, 3)); g.setAttribute('al', new THREE.BufferAttribute(dust.a, 1)); g.setAttribute('sz', new THREE.BufferAttribute(dust.z, 1));
  dust.m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: new THREE.Color() }, h: { value: 400 } }, vertexShader: 'attribute float al,sz;varying float a;uniform float h;void main(){a=al;vec4 m=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*m;gl_PointSize=min(sz*h/max(.6,-m.z),260.);a*=smoothstep(1.2,4.,-m.z);}', fragmentShader: 'varying float a;uniform vec3 c;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(c,a*smoothstep(.5,.0,d));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}' })); dust.m.frustumCulled = false; scene.add(dust.m);
}
function puff(x, y, z, vx, vz, size) { const i = dust.i = (dust.i + 1) % dust.N; dust.p.set([x, y, z], i * 3); dust.a[i] = .5; dust.z[i] = size; dust.v[i] = [vx + (Math.random() - .5), .5 + Math.random() * .6, vz + (Math.random() - .5)]; }
function dustStep(dt) {
  for (let i = 0; i < dust.N; i++) if (dust.a[i] > 0) { dust.a[i] = Math.max(0, dust.a[i] - dt * .28); dust.z[i] += dt * 1.1; for (let k = 0; k < 3; k++) dust.p[i * 3 + k] += dust.v[i][k] * dt; }
  dust.acc += dt; const wet = world.route.paved; if (dust.acc > .035 && state !== 'pause') { dust.acc = 0; if (state === 'ride' && P.v > 4 && (!wet || Math.abs(P.u) > 4.4) && !P.fall && store.cam === 1) { v1.set(0, .1, .9).applyMatrix4(bike.root.matrixWorld); { const a = P.v / 14; for (let i = 0; i < 2; i++) puff(v1.x + (Math.random() - .5) * .3, v1.y, v1.z + (Math.random() - .5) * .3, 0, 0, .4 + a * .45); } } if (!wet) for (const c of traffic.list) if (c.v > 4 && c !== run.hit && Math.abs(c.s - P.s) < 130 && Math.random() < .5) { world.road.at(c.s - c.dir * c.len * .5, c.u + (Math.random() - .5) * 1.6, pt); puff(pt.x, world.road.y(c.s) + .25, pt.z, 0, 0, .7); } }
  for (const k of ['position', 'al', 'sz']) dust.m.geometry.attributes[k].needsUpdate = true; dust.m.material.uniforms.h.value = H * pr * .9;
}

/* ---------- menus and flow ---------- */
const spd = k => store.mph ? Math.round(k * .6214) + ' mph' : Math.round(k) + ' km/h';
const roundKm = m => store.mph ? (m / 1609.34).toFixed(2) + ' mi' : (m / 1000).toFixed(2) + ' km';
function labels() {
  const r = ROUTES[store.route], sv = store.saved, set = (id, t) => { $(id).lastElementChild.textContent = t; };
  $('rNum').textContent = `Route ${store.route + 1} of ${ROUTES.length}`; $('rName').textContent = r.name; $('rPlace').textContent = r.place; set('traffic', TRAF[store.traffic][1]); $('time').textContent = TIMEN[store.time]; set('ride', RIDES[store.ride]); set('bike', BIKES[store.bike].name); set('paint', PAINTS[store.paint][0]); $('dot').style.background = PAINTS[store.paint][1];
  $('resume').hidden = !sv; if (sv) set('resume', `Resume ${ROUTES[sv.route].name}, ${roundKm(sv.dist)}`); set('assist', ASSIST[store.assist]); set('qual', QUAL[store.qual]); set('units', store.mph ? 'Miles per hour' : 'Kilometres per hour'); $('vol').value = store.vol; $('sens').value = store.sens; $('unit').textContent = store.mph ? 'mph' : 'km/h';
}
const AHEAD = () => L.ahead;
/* without the final pass, the day colours are graded inside the tone curve instead */
function toneFor() { renderer.toneMapping = !L.post && store.time === 0 ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping; }
function loadRoute(s) { toneFor(); traffic.clear(); world.setRoute(ROUTES[store.route]); sky.set(world.route, TIME[store.time], renderer); envLevels(); P.s = s; stand(); world.update(P.s, 0, 99, AHEAD()); dust.m.material.uniforms.c.value.setRGB(...world.route.ground).multiplyScalar(TIME[store.time] === 'night' ? .06 : .8); for (let i = 0; i < dust.N; i++) dust.a[i] = 0; }
function envLevels() { const e = sky.envI; world.mat.envMapIntensity = world.rockMat.envMapIntensity = e * .55; world.geo.treeMat.envMapIntensity = e * .5; world.waterMat.envMapIntensity = e; for (const m of [world.geo.postMat, world.geo.wallMat, world.geo.scrubMat]) m.envMapIntensity = e * .6; }
const spot = () => 240 + Math.floor(Math.random() * 7000);
/* a good place to park: fairly straight and level */
function vista() { let best = 300, sc = 1e9; for (let i = 0; i < 40; i++) { const s = spot(), k = Math.abs(world.road.k(s)) * 90 + Math.abs(world.road.k(s + 50)) * 40 + Math.abs(world.road.slope(s)) * 12; if (k < sc) { sc = k; best = s; } } return best; }
/* the chosen motorcycle replaces whatever stands there: never two at once */
function swapBike() { if (bike.spec === BIKES[store.bike]) return; newBike(); bike.show('garage'); placeBike(); post.cut(); renderer.shadowMap.needsUpdate = true; }
function newBike() { if (bike) { Crash.stop(); for (const o of scene.children.filter(o => o.userData.bike)) scene.remove(o); bike.dispose(); } bike = new Bike(BIKES[store.bike], store.paint); scene.add(bike.root); bike.setLight(!!L.light); Crash.use({ get world() { return world; }, traffic, bike, P, scene, thud: k => sound.thud(k), px: () => H * pr * .9 }); for (const g of bike.glass) g.material = mirrorMat; }
function garage() {
  if (state === 'ride' || state === 'pause' || state === 'crash') keep(); state = 'garage'; stand(); traffic.clear(); world.setGate(null); cam.chase = null; bike.show('garage'); for (const i of ['hud', 'over', 'paused', 'skip', 'unhide', 'settings']) $(i).hidden = true; $('menu').hidden = false; labels();
}
function keep() { if (P.dist > 30) { store.saved = { route: store.route, s: Math.round(P.s), dist: Math.round(P.base + P.dist) }; save(); } }
function begin(resume) { swapBike();
  if (state !== 'garage') return; sound.on(); P.dist = 0; P.base = 0; run.max = 0; run.n = 0; run.lamp = TIME[store.time] !== 'day'; traffic.nearMiss = 0;
  if (resume && store.saved) { const sv = store.saved; if (sv.route !== store.route || Math.abs(sv.s - P.s) > 1) { store.route = sv.route; loadRoute(sv.s); } P.base = sv.dist; }
  traffic.mode = TRAF[store.traffic][0]; traffic.timer = 1.5; run.t = 55; run.next = P.s + 700; world.setGate(store.ride ? run.next : null);
  state = 'intro'; cam.intro = 0; $('menu').hidden = $('unhide').hidden = true; $('skip').hidden = false; $('skip').focus({ preventScroll: true }); cam.shown = false;
}
function ride() { state = 'ride'; $('skip').hidden = true; $('hud').hidden = false; $('goal').hidden = !store.ride; $('bLamp').setAttribute('aria-pressed', run.lamp); bike.show(store.cam === 1 ? 'chase' : 'fp'); release(); if (document.activeElement) document.activeElement.blur(); hud(); if (P.base + P.dist < 1) toast(matchMedia('(pointer:coarse)').matches ? 'Slide gas up to pull away' : 'Hold ↑ to pull away', 3500); }
function pause() { if (state !== 'ride') return; state = 'pause'; release(); keep(); $('pInfo').textContent = `${ROUTES[store.route].name}, ${roundKm(P.base + P.dist)} ridden.`; $('paused').hidden = false; $('go').focus({ preventScroll: true }); }
/* one sheet at a time: settings take the place of the pause sheet, which returns when they close */
function settings(open) { labels(); $('settings').hidden = !open; if (state === 'pause') $('paused').hidden = open; $(open ? 'setDone' : state === 'pause' ? 'go' : 'setBtn').focus({ preventScroll: true }); if (open) $('settings').scrollTop = $('settings').firstElementChild.scrollTop = 0; }
function unpause() { if (state !== 'pause') return; $('paused').hidden = true; state = 'ride'; last = 0; if (document.activeElement) document.activeElement.blur(); }
let toastT = 0; function toast(t, ms) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), ms || 1600); }
const hudOld = {}; const put = (id, v) => { if (hudOld[id] !== v) { hudOld[id] = v; $(id).textContent = v; } };
const shown = {}, fresh = (k, v) => shown[k] !== v && (shown[k] = v, true); // touch the page only when a value really changed: that is slow on phones
function hud() {
  const v = Math.round(P.v * 3.6 * (store.mph ? .6214 : 1)), km = roundKm(P.base + P.dist); if (fresh('v', v)) put('spd', v); if (fresh('g', P.gear)) put('gear', 'A' + P.gear); if (fresh('km', km)) put('km', km);
  const s = Math.round(input.tSteer * 200) / 200; if (fresh('w', W + 'x' + H + turned)) { shown.half = $('steer').offsetWidth / 2 - 40; shown.s = null; }
  if (fresh('s', s)) { const k = $('knob').style, f = $('sfill').style, w = shown.half; k.transform = `translateX(${s * w}px)`; f.width = Math.abs(s) * w + 'px'; f.transform = s < 0 ? 'translateX(-100%)' : ''; k.borderColor = Math.abs(s) > .02 ? '#ffac3c' : '#fff'; $('steer').setAttribute('aria-valuenow', Math.round(s * 100)); }
  for (const [id, q] of [['gas', input.tGas], ['brake', input.tBrake]]) { const n = Math.round(q * 100); if (!fresh(id, n)) continue; const e = $(id), u = e.firstElementChild.style; u.height = n + '%'; u.opacity = n > 1 ? 1 : 0; e.setAttribute('aria-valuenow', n); }
  if (store.ride) { const g = $('goal'), a = Math.max(0, run.t).toFixed(1), b = `${run.n} passed, next in ${Math.max(0, Math.round(run.next - P.s))} m`; if (fresh('t', a)) { g.firstElementChild.textContent = a; g.classList.toggle('low', run.t < 10); } if (fresh('n', b)) g.lastElementChild.textContent = b; }
}
function checkpoints(dt) {
  if (!store.ride) return; if (P.v > .5 || run.n) run.t -= dt; if (P.s >= run.next) { run.n++; const add = Math.max(27, 46 - run.n * 1.5); run.t += add; run.next += 700; world.setGate(run.next); toast(`Checkpoint, +${Math.round(add)} s`); sound.tone([880, 1320], .18, .08); }
  if (run.t <= 0) { const b = store.best[store.route] || 0, rec = run.n > b; if (rec) store.best[store.route] = run.n; save(); state = 'done'; release(); $('hud').hidden = true; showOver('Out of time', `${run.n} checkpoint${run.n === 1 ? '' : 's'} passed in ${roundKm(P.dist)}. ${rec ? 'That is your best on this route.' : `Best on this route: ${b}.`}`, 'Ride again'); }
}

/* ---------- controls ---------- */
const ptr = {}; function release() { for (const k in ptr) delete ptr[k]; for (const k in keys) delete keys[k]; input.tSteer = input.tGas = input.tBrake = 0; if (!$('hud').hidden) hud(); }
function pad(id, on, off) {
  const e = $(id); const mv = v => { if (ptr[id] === v.pointerId) on(v, box(e)); }, up = v => { if (ptr[id] === v.pointerId) { delete ptr[id]; off(); } };
  e.addEventListener('pointerdown', v => { if (state !== 'ride' || ptr[id] !== undefined) return; v.preventDefault(); ptr[id] = v.pointerId; try { e.setPointerCapture(v.pointerId); } catch (x) { } on(v, box(e)); });
  e.addEventListener('pointermove', mv); e.addEventListener('pointerup', up); e.addEventListener('pointercancel', up); e.addEventListener('lostpointercapture', up);
}
pad('steer', (v, r) => { const x = clamp((px(v) - r.left - r.width / 2) / (r.width / 2 - 40), -1, 1); input.tSteer = Math.sign(x) * Math.pow(Math.abs(x), 1.25); }, () => { input.tSteer = 0; });
const lever = (v, r) => clamp((r.bottom - py(v) - 8) / (r.height - 26), 0, 1);
pad('gas', (v, r) => { input.tGas = lever(v, r); }, () => { input.tGas = 0; }); pad('brake', (v, r) => { input.tBrake = lever(v, r); }, () => { input.tBrake = 0; });
const MAP = { ArrowUp: 'g', KeyW: 'g', ArrowDown: 'b', KeyS: 'b', Space: 'b', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r' };
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (state === 'ride' && MAP[e.code]) { keys[MAP[e.code]] = 1; e.preventDefault(); return; } if (e.repeat) return;
  if (e.code === 'KeyP' || e.code === 'Escape') { if (!$('settings').hidden) settings(false); else if (state === 'ride') pause(); else if (state === 'pause') unpause(); }
  else if (state === 'ride') { if (e.code === 'KeyC') swapCam(); if (e.code === 'KeyH') horn(); if (e.code === 'KeyL') lampT(); }
});
addEventListener('keyup', e => { if (MAP[e.code]) delete keys[MAP[e.code]]; });
function keyInput(dt) { // keys ramp up, so taps stay gentle
  const to = (v, t, up, dn) => v < t ? Math.min(t, v + up * dt) : Math.max(t, v - dn * dt);
  if (ptr.gas === undefined) input.tGas = to(input.tGas, keys.g ? 1 : 0, 1.5, 5); if (ptr.brake === undefined) input.tBrake = to(input.tBrake, keys.b ? 1 : 0, 2.4, 7); if (ptr.steer === undefined) input.tSteer = to(input.tSteer, (keys.r ? 1 : 0) - (keys.l ? 1 : 0), 2.4, 2.4);
  const g = navigator.getGamepads ? [...navigator.getGamepads()].find(x => x && x.mapping === 'standard') : null; if (g) { const x = g.axes[0], t = g.buttons[7].value, b = g.buttons[6].value; if (Math.abs(x) > .08) input.tSteer = x; if (t > .03) input.tGas = t; if (b > .03) input.tBrake = b; }
}
const horn = () => sound.tone([392, 494], .4, .12), lampT = () => { run.lamp = !run.lamp; $('bLamp').setAttribute('aria-pressed', run.lamp); }, swapCam = () => { store.cam = [2, 0, 1][store.cam]; /* rider's eye, seat, chase */ cam.chase = null; bike.show(store.cam === 1 ? 'chase' : 'fp'); save(); };
const click = (id, f) => $(id).addEventListener('click', f), cyc = (k, n, d) => { store[k] = (store[k] + (d || 1) + n) % n; save(); labels(); };
click('bHorn', horn); click('bLamp', lampT); click('bCam', swapCam); click('bPause', pause); click('go', unpause); click('pGar', garage); click('oGar', garage);
click('start', () => begin(false)); if (matchMedia('(pointer:coarse)').matches) $('start').addEventListener('click', () => { const d = document.documentElement; try { const p = d.requestFullscreen && d.requestFullscreen(); if (p) p.then(() => screen.orientation.lock('landscape')).catch(() => { }); } catch (e) { } }); // where allowed: full screen, landscape
 click('resume', () => begin(true)); click('skip', () => { if (state === 'intro') cam.intro = 1; });
click('oGo', () => { $('over').hidden = true; if (state === 'done') { stand(); P.dist = P.base = 0; run.t = 55; run.n = 0; run.next = P.s + 700; world.setGate(run.next); } else stand(); cam.chase = null; ride(); });
const busy = f => { $('flash').style.opacity = .85; setTimeout(() => { if (state === 'garage') f(); $('flash').style.opacity = 0; }, 40); };
const route = d => { cyc('route', ROUTES.length, d); busy(() => { loadRoute(300); const s = vista(); loadAt(s); }); }; function loadAt(s) { P.s = s; stand(); world.update(P.s, 0, 99, AHEAD()); }
click('rPrev', () => route(-1)); click('rNext', () => route(1)); click('traffic', () => cyc('traffic', 3)); click('newStart', () => busy(() => loadAt(vista()))); click('time', () => { cyc('time', 3); busy(() => { toneFor(); sky.set(world.route, TIME[store.time], renderer); envLevels(); dust.m.material.uniforms.c.value.setRGB(...world.route.ground).multiplyScalar(store.time === 2 ? .06 : .8); }); });
click('ride', () => cyc('ride', 2)); click('bike', () => { cyc('bike', BIKES.length); busy(swapBike); }); click('paint', () => { cyc('paint', PAINTS.length); bike.setPaint(store.paint); });
click('hide', () => { $('menu').hidden = true; $('unhide').hidden = false; }); click('unhide', () => { $('menu').hidden = false; $('unhide').hidden = true; });
click('setBtn', () => settings(true)); click('pSet', () => settings(true)); click('setDone', () => settings(false)); click('assist', () => cyc('assist', 3)); click('units', () => cyc('mph', 2)); click('qual', () => { cyc('qual', 5); if (store.qual === 0) { store.level = 2; store.res = 0; save(); } quality(); });
for (const k of ['vol', 'sens']) $(k).addEventListener('input', () => { store[k] = +$(k).value; save(); });
$('view').addEventListener('pointerdown', e => { if (state === 'garage') cam.drag = [px(e), py(e), cam.yaw, cam.orbit]; else if (state === 'intro') cam.intro = 1; }); addEventListener('pointermove', e => { if (cam.drag) { cam.yaw = cam.drag[2] - (px(e) - cam.drag[0]) * .007; cam.orbit = clamp(cam.drag[3] + (py(e) - cam.drag[1]) * .006, -.5, 1.6); } }); for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { cam.drag = null; });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); }); addEventListener('pagehide', () => { if (state === 'ride' || state === 'pause') keep(); }); addEventListener('blur', () => { for (const k in keys) delete keys[k]; }); addEventListener('contextmenu', e => e.preventDefault());

/* ---------- drawing ---------- */
/* Levels: 0 computer, 1 strong phone, 2 normal phone, 3 low, 4 very low, 5 extremely low. Auto starts phones at 2 and steps down by itself when frames are slow.
   pr: pixels drawn per screen point, every/mirror: frames between two shadow or mirror pictures (every 0: no shadows), lite: see lite.js,
   cast: ground pieces ahead that throw shadows (0: the plants and stones do not either), full: finely built pieces ahead, end: metres of built ground, life: how far people and animals are drawn */
const TIERS = [
  { pr: 1.6, post: 4, shadow: 2048, every: 1, mirror: 2, detail: 1, ahead: 10, lite: 0, cast: 9, full: 3, end: 600, life: [270, 30] },
  { pr: 1.35, post: 2, shadow: 1024, every: 1, mirror: 3, detail: .6, ahead: 7, simple: true, lite: 1, cast: 2, full: 1, end: 440, life: [270, 30] },
  { pr: 1.2, post: 0, shadow: 1024, every: 2, mirror: 4, detail: .42, ahead: 7, simple: true, lite: 2, cast: 2, full: 1, end: 440, life: [220, 22], coarse: true },
  { pr: .95, post: 0, shadow: 512, every: 3, mirror: 9, detail: .26, ahead: 6, simple: true, lite: 2, cast: 1, full: 1, end: 380, life: [160, 14], coarse: true, light: true },
  { pr: .75, post: 0, shadow: 512, every: 4, mirror: 18, bare: true, detail: .17, ahead: 5, simple: true, lite: 3, cast: 0, full: 0, end: 320, life: [120, 8], coarse: true, light: true },
  { pr: .55, post: 0, shadow: 512, every: 0, mirror: 45, bare: true, detail: .1, ahead: 4, simple: true, lite: 3, cast: 0, full: 0, end: 262, life: [80, 0], coarse: true, light: true }];
const phone = matchMedia('(pointer:coarse)').matches; let tier = 0, L = TIERS[0];
function quality(keep) {
  if (!keep) tier = store.qual === 1 ? (phone ? 1 : 0) : store.qual > 1 ? store.qual + 1 : phone ? clamp(store.level || 2, 2, 4) : 0;
  L = TIERS[tier]; const cap = Math.min(devicePixelRatio || 1, store.qual === 1 ? 2 : L.pr, phone && store.qual === 0 && store.res || 9); pr = keep ? Math.min(pr, cap) : cap; slow = 0; renderer.setPixelRatio(pr); renderer.setSize(W, H, false);
  post.samples = L.post; if (post.rt) { post.rt.depthTexture.dispose(); post.rt.dispose(); post.rt = null; } post.cut(); world.setDetail(!!L.simple, L.detail, L.lite > 2, L.cast, L.full); sky.setDetail(L.end, !!L.coarse, L.lite > 2); Lite.set(L.lite); Life.reach(...L.life); if (bike) bike.setLight(!!L.light); sky.sun.castShadow = L.every > 0; mirrorRT.setSize(L.simple ? 256 : 512, L.simple ? 112 : 224);
  renderer.shadowMap.type = L.simple ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap; toneFor(); const sh = L.shadow; if (sky.sun.shadow.mapSize.x !== sh) { sky.sun.shadow.mapSize.set(sh, sh); if (sky.sun.shadow.map) { sky.sun.shadow.map.dispose(); sky.sun.shadow.map = null; } } }
let turned = false; // true while an upright phone shows the game sideways
function layout() {
  const w = Math.max(1, innerWidth), h = Math.max(1, innerHeight), c = document.body.classList, st = document.documentElement.style;
  turned = h > w && matchMedia('(pointer:coarse)').matches; W = turned ? h : w; H = turned ? w : h;
  st.setProperty('--vw', W / 100 + 'px'); st.setProperty('--vh', H / 100 + 'px'); c.toggle('rot', turned); c.toggle('short', H <= 430); c.toggle('mid', W <= 1000 && W >= H); c.toggle('tall', W < H);
}
/* pointer position and element box in the game's own (possibly turned) axes */
const px = v => turned ? v.clientY : v.clientX, py = v => turned ? innerWidth - v.clientX : v.clientY;
function box(e) { const r = e.getBoundingClientRect(); return turned ? { left: r.top, bottom: innerWidth - r.left, width: r.height, height: r.width } : r; }
function resize() { layout(); camera.aspect = W / H; renderer.setPixelRatio(pr); renderer.setSize(W, H, false); }
function mirrors() { // one rear view shared by both mirrors; never in the same frame as the shadows
  if (!(firstPerson() || state === 'intro' || state === 'garage') || frame % L.mirror !== 1 % L.mirror) return; const hid = []; if (L.simple) for (const n in world.slots) if (n !== 'tree') for (const m of world.slots[n].mesh) if (m.visible) { m.visible = false; hid.push(m); }
  if (L.bare) { const drop = o => { if (o.visible && !o.isLight) { o.visible = false; hid.push(o); } }; for (const c of world.chunks.values()) c.children.forEach((o, i) => i && drop(o)); for (const c of traffic.list) if (c.s > P.s || c.s < P.s - 60) drop(c.g); } // weak phones: sky, ground and the vehicles behind
  const b = bike.root, vis = b.visible, sa = renderer.shadowMap.autoUpdate; b.visible = false; renderer.shadowMap.autoUpdate = false; mirrorCam.position.set(0, 1.35, .6).applyMatrix4(b.matrixWorld); mirrorCam.quaternion.copy(b.quaternion); mirrorCam.rotateY(Math.PI); mirrorCam.rotateX(-.03);
  sky.dome.position.copy(mirrorCam.position); renderer.setRenderTarget(mirrorRT); renderer.render(scene, mirrorCam); renderer.setRenderTarget(null); sky.dome.position.copy(camera.position); b.visible = vis; renderer.shadowMap.autoUpdate = sa; for (const m of hid) m.visible = true;
}
const near = { near: 0, pan: 0, heavy: false };
function nearest() { // closest vehicle, for the sound of traffic going by
  near.near = 0; for (const c of traffic.list) { const d = Math.abs(c.s - P.s), n = 1 - d / 60; if (n > near.near) { near.near = n; near.pan = clamp((c.u - P.u) / 5, -1, 1) * sstep(40, 5, d); near.heavy = c.kind === 'truck' || c.kind === 'bus'; } } return near;
}
function step(dt) { // one simulation frame
  lastDt = dt;
  if (state !== 'pause') clock += dt;
  if (state === 'intro') { cam.intro = Math.min(1, cam.intro + dt / 4.6); if (cam.intro > .72 && !cam.shown) { cam.shown = true; bike.show('fp'); } if (cam.intro >= 1) { if (!cam.shown) bike.show('fp'); ride(); } }
  if (state === 'ride') { keyInput(dt); const n = Math.max(1, Math.ceil(dt / .009)), h = dt / n; for (let i = 0; i < n && state === 'ride'; i++) physics(h); if (state === 'ride') { const c = traffic.update(dt, P, 1); if (c) { c.v0 = 0; crash(`You hit ${/^[aeiou]/.test(c.kind) ? 'an' : 'a'} ${c.kind}`, c); } else checkpoints(dt); } if (state === 'ride') hud(); }
  else if (state === 'crash') { const h = crashStep(dt); traffic.update(h, P, .001); }
  world.update(P.s, state === 'pause' ? 0 : dt, 1, AHEAD()); if (state !== 'pause' && Life.update) Life.update(dt, P, world, clock); placeBike();
  if (state !== 'pause') bike.update({ v: P.v, rpm: state === 'garage' || (state === 'intro' && cam.intro < .6) ? 0 : P.rpm, steer: state === 'garage' ? -.32 : state === 'intro' ? lerp(-.32, 0, sstep(.3, .8, cam.intro)) : P.st, brake: input.brake, lamp: state === 'garage' ? store.time > 0 : run.lamp && state !== 'crash', night: store.time === 2 }, dt);
  cameras(dt); if (state !== 'pause') dustStep(state === 'crash' ? dt * Crash.S.slow : dt); sky.follow(camera.position, bike.root.position, dt); sound.step({ live: state === 'ride' || state === 'crash' || (state === 'intro' && cam.intro > .6), clock, rpm: P.rpm, gas: input.gas, v: state === 'crash' ? Crash.S.rub : P.v, shake: P.shake, vol: store.vol / 100, brake: input.brake, night: store.time === 2 ? 1 : 0, river: world.route.water ? sstep(3, -6, P.u) * .5 + .15 : 0, ...nearest() });
}
let lastDt = 1 / 60;
function draw() { // Low graphics skips the final pass
  renderer.info.autoReset = false; renderer.info.reset(); // count every pass of the frame
  mirrors(); renderer.shadowMap.autoUpdate = L.every === 1; if (L.every > 1 && frame % L.every === 0) renderer.shadowMap.needsUpdate = true;
  if (!L.post) renderer.render(scene, camera);
  else { const mode = state + store.cam; if (mode !== draw.mode) { draw.mode = mode; post.cut(); } post.render(renderer, scene, camera, { dt: lastDt, blur: state === 'ride' ? .75 : 0, chase: store.cam === 1, time: store.time }); }
  frame++; if (frame % 20 === 7 && state === 'ride') Crash.idle();
}
let last = 0, manual = false;
function loop(t) { requestAnimationFrame(loop); if (manual || (last && t - last < 10)) return; const dt = last ? Math.min(.066, (t - last) / 1000) : 1 / 60, raw = t - last; last = t; if (dt <= 0) return; step(dt); draw(); if (store.qual === 0 && frame > 60 && raw < 400) { slow = damp(slow, raw > 45 ? 2.4 : raw > 25 ? 1 : raw < 18 ? -.2 : .2, .6, dt); if (slow > .7) { slow = 0; if (tier < 4) { tier++; if (phone) { store.level = tier; save(); } quality(true); } else if (pr > .62) { pr = Math.max(.62, pr * .85); if (phone) { store.res = pr; save(); } resize(); } } } }

/* ---------- start-up ---------- */
const tick = () => new Promise(r => setTimeout(r, 20)), bar = (n, t) => { $('load').querySelector('i').style.width = n + '%'; $('loadT').textContent = t; };
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) {
  float g=dot(color,vec3(.25,.62,.13)),b=smoothstep(.0,.35,(max(color.b,color.g)-color.r)/max(g,.02));color=mix(vec3(g),color,mix(.76,.62,b))*vec3(.95,.915,.86);
  color=mix(color,color*color*1.55/(color+.32),.24);return ACESFilmicToneMapping(color);}`);
async function boot() {
  layout();
  try { await Promise.race([document.fonts.load('700 40px "Barlow Condensed"'), new Promise(r => setTimeout(r, 1800))]); } catch (e) { }
  renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: !(phone && store.qual > 2), powerPreference: 'high-performance' }); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.setOpaqueSort((a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id); /* nearest first, so hidden pixels are never shaded */ renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene = new THREE.Scene(); camera = new THREE.PerspectiveCamera(50, 1, .06, 4000); bar(15, 'Weathering the rock'); await tick(); await Promise.all([window.Ground, window.Buildings, window.Life, window.Auto, window.SkyKit, window.TrafficKit, window.BikeKit].map(m => m && m.load && m.load(renderer))); tex = makeTextures(); bar(55, 'Cutting the road'); await tick();
  world = new World(scene, tex); sky = new Sky(scene, renderer); mirrorRT = new THREE.WebGLRenderTarget(512, 224, { type: THREE.HalfFloatType }); mirrorCam = new THREE.PerspectiveCamera(34, 512 / 224, .5, 4000); mirrorMat = new THREE.MeshBasicMaterial({ map: mirrorRT.texture, color: 0xdfe6ee }); makeDust();
  post = new Post(); traffic = new Traffic(scene, world); traffic.onNear = () => toast('Close pass'); traffic.onHonk = (d, k) => sound.tone(k === 'car' ? [440, 554] : [233, 277, 349], .5, .05 * (1 - d / 60) + .02);
  newBike(); quality(); resize(); addEventListener('resize', resize); loadRoute(300); const s = vista(); P.s = s; bar(80, 'Rolling out the bike'); await tick(); loadAt(s); garage(); step(1 / 60); Crash.warm(renderer, scene, camera); renderer.compile(scene, camera); draw(); $('load').hidden = true; requestAnimationFrame(loop);
  window.highline = { EYES, get tier() { return tier; }, P, input, run, store, cam, traffic, world, get bike() { return bike; }, get state() { return state; }, renderer, camera, scene, sky, step, draw, begin, ride, garage, loadAt, loadRoute, labels, manual(v) { manual = v; last = 0; } }; // for testing from the console
}
boot().catch(e => { console.error(e); $('loadT').textContent = /WebGL/i.test(e.message) ? 'This browser has 3D graphics turned off. Try another browser.' : 'The game could not start: ' + e.message; });
}
