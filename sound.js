'use strict';
/* ---------- sound ----------
   Everything is synthesised. At load, a chain of short timers fills plain Float32Arrays
   (engine loops, noise loops, one-shot hits). on() makes the AudioContext and plays them.
   While riding, step() only moves gains, filters and playback rates; it never makes nodes.

   engine loops -> cut -> tone filter -> gate -.
   wind, tyres, gravel, ambience --------------+-> live -.
   horn, chime, crash, clunks ------------------> shots -+-> limiter -> soft clip -> volume
                                     (a little of each goes to the valley echo)          */
const sound = (() => {
  const SR = 32000, TAU = Math.PI * 2, clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x, num = (x, d) => Number.isFinite(x) ? x : d;
  let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }, bi = () => rnd() * 2 - 1;

  /* ----- small DSP kit ----- */
  // Biquad over a whole array. With loop = true it first runs through the end of the array
  // so that its state at sample 0 is the state it will have after wrapping: no seam.
  function filt(x, type, f, q, gainDb = 0, loop = true) {
    const w = TAU * Math.min(f, SR * .47) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, gainDb / 40); let b0, b1, b2, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
    if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; } else if (type === 'hp') { b1 = -1 - c; b0 = b2 = (1 + c) / 2; } else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; } else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
    b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0; const n = x.length, y = new Float32Array(n); let s1 = 0, s2 = 0;
    if (loop) for (let i = Math.max(0, n - 9600); i < n; i++) { const o = b0 * x[i] + s1; s1 = b1 * x[i] - a1 * o + s2; s2 = b2 * x[i] - a2 * o; }
    for (let i = 0; i < n; i++) { const o = b0 * x[i] + s1; s1 = b1 * x[i] - a1 * o + s2; s2 = b2 * x[i] - a2 * o; y[i] = o; } return y;
  }
  // Pipe: a reflection comes back after `d` samples, inverted (r < 0) and dulled.
  function pipe(x, d, r, dull) { const n = x.length, y = new Float32Array(n), line = new Float32Array(d); let p = 0, l = 0; for (let i = -Math.min(n, 9600); i < n; i++) { l += (line[p] - l) * dull; const o = x[i < 0 ? i + n : i] + r * l; line[p] = o; if (++p === d) p = 0; if (i >= 0) y[i] = o; } return y; }
  const add = (a, b, k) => { for (let i = 0; i < a.length; i++) a[i] += b[i] * k; return a; };
  const shape = (a, k) => { for (let i = 0; i < a.length; i++) a[i] = Math.tanh(a[i] * k); return a; };
  const rms = a => { let s = 0; for (const v of a) s += v * v; return Math.sqrt(s / a.length) || 1; };
  const level = (a, r) => { let m = 0; for (const v of a) m += v; m /= a.length; for (let i = 0; i < a.length; i++) a[i] -= m; const k = r / rms(a); for (let i = 0; i < a.length; i++) a[i] *= k; return a; };
  const peak = (a, p) => { let m = 1e-9; for (const v of a) m = Math.max(m, Math.abs(v)); for (let i = 0; i < a.length; i++) a[i] *= p / m; return a; };
  const noise = n => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = bi(); return a; };
  // Fade both ends of a one-shot so that it can never click.
  const ends = (a, i0, o0) => { const n = a.length, i1 = i0 * SR, o1 = o0 * SR; for (let i = 0; i < i1; i++) a[i] *= i / i1; for (let i = 0; i < o1; i++) a[n - 1 - i] *= .5 - .5 * Math.cos(Math.PI * i / o1); return a; };
  // Ringing hit: decaying sine added at sample `at` (wraps round when loop is set).
  function ring(a, at, f, dec, g, loop, ph = 0) { const n = a.length, len = Math.min(n, Math.ceil(dec * 7 * SR)), k = Math.exp(-1 / (dec * SR)), rise = Math.min(24, SR / f / 3); let e = g; at |= 0; for (let i = 0; i < len; i++, e *= k) { let j = at + i; if (j >= n) { if (!loop) return; j %= n; } a[j] += e * Math.min(1, i / rise) * Math.sin(TAU * f * i / SR + ph); } }
  function burst(a, at, dec, g, loop) { const n = a.length, len = Math.min(n, Math.ceil(dec * 7 * SR)), k = Math.exp(-1 / (dec * SR)); let e = g; at |= 0; for (let i = 0; i < len; i++, e *= k) { let j = at + i; if (j >= n) { if (!loop) return; j %= n; } a[j] += e * Math.min(1, i / 8) * bi(); } }

  /* ----- engine: one loop of a 270-degree parallel twin -----
     Two bangs per 720 degrees, 270 and 450 apart. Each is a pressure pulse with gas noise,
     run through an exhaust pipe and silencer, plus intake gulps, valve ticks and gear whine. */
  function engine(rpm, load, secs, o = {}) {
    const T = 120 / rpm * SR, cyc = Math.max(8, Math.round(secs * SR / T)), n = Math.round(cyc * T), per = n / cyc, ex = new Float32Array(n), inn = new Float32Array(n), mech = new Float32Array(n), idle = clamp01((2300 - rpm) / 1000), rough = .05 + idle * .11 + (1 - load) * .07;
    const rise = (load ? .00022 : .0005) * SR, dec = (.0013 + .016 * T / SR) * SR, plen = Math.ceil(dec * 8), hiss = load ? .4 : .22, ilen = per * .22;
    for (let k = 0; k < cyc; k++) for (let c = 0; c < 2; c++) {
      const t0 = (k + (c ? 270 / 720 : 0) + bi() * .004 * (1 + idle * 1.6)) * per + per, amp = (c ? .88 : 1) * (1 + bi() * rough) * (!load && rnd() < .06 ? .45 : 1);
      for (let i = 0, s0 = Math.ceil(t0), f = s0 - t0; i < plen; i++) { const e = (1 - Math.exp(-(i + f) / rise)) * Math.exp(-(i + f) / dec); ex[(s0 + i) % n] += amp * e * (1 + hiss * bi()); }
      if (load) for (let i = 0, s0 = Math.ceil(t0 + per * .5); i < ilen; i++) inn[(s0 + i) % n] += amp * Math.sin(Math.PI * i / ilen) ** 2 * (.6 + .9 * bi());
      for (const v of [.18, .23, .52, .56]) burst(mech, (t0 + (v + bi() * .002) * per) % n, .0011, .5 + rnd() * .5, true);
    }
    let y = pipe(ex, Math.round(.0061 * SR), load ? -.5 : -.62, .5); y = pipe(y, Math.round(.0019 * SR), -.38, .6); y = filt(y, 'hp', 48, .7);
    // Silencer: chambers ring at fixed pitches whatever the revs, which gives the engine its "body"
    const body = add(add(add(filt(y, 'bp', 118, 1.6), filt(y, 'bp', 265, 2.2), .9), filt(y, 'bp', 540, 2.5), .75), filt(y, 'bp', 1250, 2), load ? 1 : .8); y = level(add(body, filt(y, 'lp', 900, .7), .35), .3); y = shape(y, load ? 2.3 : 1.35);
    if (load) add(y, level(add(filt(inn, 'bp', 330, 1.8), filt(inn, 'bp', 820, 1.6), .7), 1), .17);
    const tick = level(add(filt(mech, 'bp', 2700, 3), filt(mech, 'bp', 4600, 4), .7), 1); add(y, tick, idle ? .085 : .04);
    const order = 17 + (rpm > 5000 ? 6 : 0), wk = TAU * order * 2 * cyc / n; for (let i = 0; i < n; i++) y[i] += Math.sin(wk * i) * .008 * (1 - idle); // straight-cut gear whine
    y = filt(y, 'pk', 1050, .5, load ? 8 : 6); y = filt(y, 'pk', 90, .7, -3); y = filt(y, 'hp', 40, .7); // lift the bark: phone speakers play little below 300 Hz
    y = filt(y, 'lp', load ? 6500 : 4200, .7); return level(y, o.rms || .2);
  }

  /* ----- noise loops ----- */
  const stereo = f => { const a = f(0), b = f(1); return [a, b]; };
  const wind = () => stereo(() => { const n = SR * 6, x = noise(n), y = add(filt(filt(x, 'lp', 260, .6), 'hp', 45, .7), filt(x, 'bp', 700, .5), .22), a = rnd() * TAU, b = rnd() * TAU; add(y, filt(x, 'hp', 1800, .6), .035); for (let i = 0; i < n; i++) { const t = i / n * TAU; y[i] *= 1 + .22 * Math.sin(t * 2 + a) + .16 * Math.sin(t * 7 + b) + .1 * Math.sin(t * 31 + a); } return level(y, .2); });
  const roar = () => { const n = SR * 4, x = noise(n), y = add(filt(x, 'bp', 210, .8), filt(x, 'bp', 760, .9), .55); add(y, filt(x, 'hp', 2200, .7), .05); const k = TAU * 212 * 4 / n; for (let i = 0; i < n; i++) y[i] *= 1 + .18 * Math.sin(k * i); return [level(y, .2)]; };
  // Gravel: thousands of tiny stone clicks over a crunch bed, with a few stones hitting the bash plate
  const gravel = () => stereo(() => {
    const n = SR * 5, a = new Float32Array(n), m = new Float32Array(n); for (let i = 0; i < 2600; i++) burst(a, rnd() * n, .0009 + rnd() * .005, rnd() ** 3 * 1.5 + .12, true); let y = add(filt(a, 'bp', 1500, .8), filt(a, 'bp', 3400, 1), .5); add(y, filt(a, 'bp', 420, .9), 1.1); const bed = filt(noise(n), 'bp', 620, .5); add(y, bed, .14);
    level(y, .2); for (let i = 0; i < 26; i++) { const t = rnd() * n, g = .05 + rnd() * .15; ring(m, t, 95 + rnd() * 40, .03, g * 1.8, true); if (i % 3 === 0) { ring(m, t, 780 + rnd() * 900, .012, g * .8, true); ring(m, t, 2100 + rnd() * 900, .008, g * .4, true); } } return level(add(y, m, 1), .2); });
  const river = () => stereo(() => { const n = SR * 7, x = noise(n), y = add(filt(x, 'bp', 480, .5), filt(x, 'bp', 1700, .5), .5), b = new Float32Array(n); for (let i = 0; i < 420; i++) { const at = rnd() * n | 0, f = 350 + rnd() ** 2 * 1500, len = (.012 + rnd() * .04) * SR, g = rnd() ** 2 * .5; let p = 0; for (let j = 0; j < len; j++) { p += TAU * f * (1 + .5 * j / len) / SR; b[(at + j) % n] += Math.sin(p) * g * Math.sin(Math.PI * j / len) ** 2; } } level(y, .15); return level(add(y, b, .3), .2); });
  const village = () => stereo(ch => { // goat bells, sparrows, one far dog, low murmur
    const n = SR * 8, y = new Float32Array(n); for (let i = 0; i < 15; i++) { const f = [620, 745, 880][i % 3], t = (i * .51 + rnd() * .4) / 8 * n, g = (.1 + rnd() * .15) * (i % 2 === ch ? 1 : .35); for (const [r, d, k] of [[1, .22, 1], [2.32, .1, .5], [3.85, .05, .3]]) ring(y, t % n, f * r, d, g * k, true); }
    for (let i = 0; i < 26; i++) { const at = rnd() * n | 0, f = 3000 + rnd() * 1300, len = .07 * SR, g = .05 * rnd(); let p = 0; for (let j = 0; j < len; j++) { p += TAU * (f + 700 * Math.sin(j / len * 9)) / SR; y[(at + j) % n] += Math.sin(p) * g * Math.sin(Math.PI * j / len) ** 2; } }
    const dog = new Float32Array(n); for (const t of [3.1, 3.5, 6.9]) { const at = t * SR | 0, len = .15 * SR; let p = 0; for (let j = 0; j < len; j++) { const u = j / len; p += (430 + 260 * Math.sin(Math.PI * Math.min(1, u * 1.4))) / SR; dog[at + j] += ((p % 1) * 2 - 1 + bi() * .5) * Math.sin(Math.PI * u) ** 1.5 * .5; } } add(y, filt(dog, 'bp', 900, 1.2), .3);
    const mur = filt(filt(noise(n), 'bp', 330, 1.4), 'lp', 900, .7); for (let i = 0; i < n; i++) mur[i] *= .5 + .3 * Math.sin(TAU * 33 * i / n) * Math.sin(TAU * 5 * i / n); add(y, mur, .22); return level(y, .1); });
  const crickets = () => stereo(ch => { const n = SR * 4, y = new Float32Array(n); for (const [f, rate, g] of [[4150, 7, .5], [4620, 5, .35], [3820, 3, .3]]) for (let k = 0; k < rate; k++) for (let c = 0; c < 3; c++) { const at = ((k + .13 * ch + .3 * g) / rate * n + c * .021 * SR) | 0, len = .016 * SR; for (let j = 0; j < len; j++) y[(at + j) % n] += Math.sin(TAU * f * j / SR) * g * Math.sin(Math.PI * j / len) ** 2; } return level(y, .1); });
  // Passing traffic: four-cylinder diesel clatter over tyre noise
  const diesel = () => { const n = SR * 3, x = new Float32Array(n), N = 150; for (let k = 0; k < N; k++) { const t = k / N * n, g = .8 + rnd() * .3; ring(x, t, 88, .012, g, true); burst(x, t, .003, g * .5, true); } const y = add(filt(x, 'lp', 500, .8), filt(x, 'bp', 1500, 1), .5); level(y, .15); return [level(add(y, level(filt(noise(n), 'bp', 640, .5), 1), .13), .2)]; };

  /* ----- one-shots ----- */
  const starter = () => { const n = .8 * SR | 0, y = new Float32Array(n); let p = 0; for (let i = 0; i < n; i++) { const t = i / SR, sp = Math.min(1, t / .07) * (1 - .16 * Math.sin(TAU * 7.5 * t) ** 2) * (t > .62 ? 1 + (t - .62) * 2 : 1); p += 415 * sp / SR; const u = p % 1; y[i] = (Math.sin(TAU * p) * .5 + (u * 2 - 1) * .35 + Math.sin(TAU * p * 2.51) * .25) * (.75 + .25 * Math.cos(TAU * 15 * t)) + bi() * .22; } let z = add(filt(y, 'bp', 900, .7, 0, false), filt(y, 'bp', 2300, 1.4, 0, false), .6); for (let k = 0; k < 9; k++) ring(z, (.05 + k * .066) * SR, 74, .025, .55, false); ring(z, 0, 1500, .006, .5, false); return [peak(ends(z, .001, .16), .5)]; };
  const clunk = () => { const y = new Float32Array(.2 * SR | 0); ring(y, 20, 135, .022, 1); ring(y, 60, 410, .012, .5); ring(y, 20, 1480, .006, .3); ring(y, 380, 230, .02, .45); burst(y, 20, .004, .3); return [peak(ends(filt(y, 'lp', 3200, .7, 0, false), .0005, .06), .5)]; };
  // Overrun pops. Loops all the time at zero gain; step() opens it when the throttle shuts.
  const crackle = () => { const n = SR * 5, x = new Float32Array(n); let t = 0; while (t < 4.96) { const g = .25 + rnd() ** 2 * .9; burst(x, t * SR, .0012 + rnd() * .002, g, true); ring(x, t * SR, 92 + rnd() * 30, .011, g * .7, true); t += rnd() < .45 ? .022 + rnd() * .045 : .09 + rnd() * .3; } let y = pipe(x, Math.round(.0061 * SR), -.45, .5); y = add(add(filt(y, 'bp', 190, 1), filt(y, 'bp', 620, 1.1), .9), filt(y, 'bp', 1700, .9), .8); return [peak(shape(level(y, .3), 1.6), .8)]; };
  const bump = () => { const n = .6 * SR | 0, y = new Float32Array(n), s = noise(n); ring(y, 0, 62, .06, 1.1); ring(y, 60, 118, .035, .7); burst(y, 0, .012, .5); for (let i = 0; i < n; i++) { const t = i / SR; s[i] *= Math.exp(-t * 9) * Math.min(1, t * 60) * (.6 + .4 * Math.sin(t * 190 + 3 * Math.sin(t * 47))); } let z = filt(y, 'lp', 1400, .7, 0, false); add(z, filt(s, 'bp', 1150, .8, 0, false), .8); for (let k = 0; k < 7; k++) ring(z, (.03 + rnd() * .3) * SR, 900 + rnd() * 2400, .006, .1 + rnd() * .1); return [peak(ends(z, .0008, .12), .8)]; };
  const crash = () => stereo(ch => { // body blow, metal, plastic and glass, then parts and stones settling
    const n = 2.6 * SR | 0, lo = new Float32Array(n), hi = new Float32Array(n); for (const [t, g] of [[0, 2.2], [.13, .7], [.34, 1], [.62, .45], [.98, .28]]) { const a = t * SR + ch * 25; ring(lo, a, 54 + rnd() * 12, .07, g); ring(lo, a, 128 + rnd() * 30, .035, g * .7); burst(lo, a, .016, g * .9); for (let k = 0; k < 7; k++) ring(hi, a + rnd() * 400, 480 * 1.37 ** k * (1 + rnd() * .12), .05 / (1 + k * .5), g * .2 * (.4 + rnd())); burst(hi, a, .022, g * .5); }
    for (let k = 0; k < 46; k++) { const t = .03 + rnd() ** 1.8 * .8; ring(hi, t * SR, 3000 + rnd() * 4200, .008 + rnd() * .025, .1 * rnd() * Math.exp(-t)); } for (let k = 0; k < 70; k++) { const t = .15 + rnd() ** 1.4 * 2.2; burst(hi, t * SR, .001 + rnd() * .004, .3 * rnd() * Math.exp(-t * .9)); }
    const s = noise(n); for (let i = 0; i < n; i++) { const t = i / SR; s[i] *= Math.exp(-t * 2.4) * Math.min(1, t * 25) * .5 * (.7 + .3 * Math.sin(t * 60 + 5 * Math.sin(t * 13))); } const y = filt(lo, 'lp', 2400, .7, 0, false); add(y, filt(hi, 'hp', 350, .7, 0, false), .9); add(y, filt(s, 'bp', 1300, .7, 0, false), .8); return peak(shape(ends(y, .0006, .5), .9), .92); });
  // Metal and plastic dragged over the road, played for as long as the fallen bike slides
  const scrape = () => { const n = SR * 3, x = noise(n), y = add(add(filt(x, 'bp', 900, .9), filt(x, 'bp', 2350, 5), .8), filt(x, 'bp', 3700, 7), .5), g = new Float32Array(n); for (let k = 0; k < 90; k++) burst(g, rnd() * n, .006, .8 * rnd(), true); for (let i = 0; i < n; i++) { const t = i / n * TAU; y[i] *= .75 + .15 * Math.sin(t * 19 + 2 * Math.sin(t * 5)) + .1 * Math.sin(t * 47 + 3 * Math.sin(t * 7)); } level(y, .16); return [level(add(y, filt(g, 'bp', 700, .8), .5), .2)]; };

  /* ----- build queue ----- */
  const LOAD = [2000, 3000, 4300, 5900, 7700], COAST = [1250, 2100, 3500, 5600], data = {}, jobs = [];
  for (const r of LOAD) jobs.push(['L' + r, () => [engine(r, 1, 1.7)]]); for (const r of COAST) jobs.push(['C' + r, () => [engine(r, 0, r < 1500 ? 2.6 : 1.7)]]);
  for (const [k, f] of Object.entries({ wind, roar, gravel, crackle, starter, clunk, bump, crash, scrape, river, village, crickets, diesel })) jobs.push([k, f]);
  const total = jobs.length; let done = 0; const build = () => { const j = jobs.shift(); if (!j) return; try { data[j[0]] = j[1](); } catch (e) { /* one missing sound is better than none */ } done++; if (jobs.length) setTimeout(build, 8); else if (S.c) S.wire(); };

  // Harmonics of a disc horn: weak fundamental, strong "bark" around 1.5 to 3 kHz
  const hornWave = (c, f) => { const N = Math.max(4, Math.min(28, Math.floor(7500 / f))), re = new Float32Array(N + 1), im = new Float32Array(N + 1); for (let k = 1; k <= N; k++) { const h = k * f, a = .35 * Math.exp(-h / 900) + .55 * Math.exp(-(((h - 1900) / 900) ** 2)) + .25 * Math.exp(-(((h - 3300) / 700) ** 2)) + .03; re[k] = a * Math.cos(k * k * .9); im[k] = a * Math.sin(k * k * .9); } return c.createPeriodicWave(re, im); };

  const S = {
    /* Call from a click. Safe to call again at any time. */
    on() {
      if (this.c) { this.wake(); return; } const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
      let c; try { c = new A(); } catch (e) { return; } try { this.graph(c); } catch (e) { try { c.close(); } catch (x) { /* already gone */ } return; } this.c = c; this.wake(); if (done === total) this.wire();
      document.addEventListener('visibilitychange', () => { if (document.hidden) { this.out.gain.cancelScheduledValues(c.currentTime); this.out.gain.setTargetAtTime(0, c.currentTime, .015); this.out.gain._v = 0; setTimeout(() => { if (document.hidden && c.suspend) Promise.resolve(c.suspend()).catch(() => { }); }, 120); } else this.wake(); });
      for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, () => this.wake(), { passive: true }); // phones may drop the context after a call
    },
    wake() { const c = this.c; if (c && c.state !== 'running' && c.state !== 'closed' && !document.hidden && c.resume) try { Promise.resolve(c.resume()).catch(() => { }); } catch (e) { /* stays silent */ } },

    graph(c) {
      const g = (v, to) => { const n = c.createGain(); n.gain.value = v; n.gain._v = v; if (to) n.connect(to); return n; }, bq = (type, f, q, to) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };
      this.g = g; this.bq = bq; this.out = g(0, c.destination);
      // Last safety: straight up to .7, then bends so that nothing can pass .95. Input range is +-2.
      const clip = c.createWaveShaper(), N = 2049, cv = new Float32Array(N); for (let i = 0; i < N; i++) { const x = (i / (N - 1) * 2 - 1) * 2, a = Math.abs(x); cv[i] = Math.sign(x) * (a < .7 ? a : .7 + .25 * Math.tanh((a - .7) / .25)); } clip.curve = cv; clip.connect(this.out);
      const comp = c.createDynamicsCompressor(); comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 8; comp.attack.value = .003; comp.release.value = .2;
      const make = g(.4, clip); comp.connect(make); // .5 for the clip input range, the rest to undo the compressor's built-in make-up gain
      this.sum = g(1, bq('highpass', 28, .7, comp)); this.live = g(0, this.sum); this.shots = g(1, this.sum);
      // Valley echo: two far walls
      this.echo = g(1); const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500; this.echo.connect(lp); for (const [t, k, fb] of [[.23, .3, .22], [.41, .2, .18]]) { const d = c.createDelay(1); d.delayTime.value = t; lp.connect(d); d.connect(g(k, this.sum)); const f = g(fb, d); d.connect(f); }
      this.gate = g(0, this.live); this.etone = bq('lowpass', 1500, .6, this.gate); this.gate.connect(g(.16, this.echo)); this.cut = g(1, this.etone); this.shots.connect(g(.3, this.echo));
    },
    buf(k) { const d = data[k]; if (!d) return null; if (d.buf) return d.buf; const b = this.c.createBuffer(d.length, d[0].length, SR); d.forEach((a, i) => b.getChannelData(i).set(a)); data[k] = { buf: b }; return b; },
    loop(k, to, at) { const b = this.buf(k); if (!b) return null; const s = this.c.createBufferSource(); s.buffer = b; s.loop = true; const g = this.g(0, to); s.connect(g); s.playbackRate._v = 1; s.start(at || 0); return { s, g: g.gain, r: s.playbackRate }; },
    // All arrays are ready: start every loop silently
    wire() {
      if (this.ready) return; const t = this.c.currentTime + .03; // the engine loops share one start time, so they stay locked in crank angle
      this.eL = LOAD.map(r => [r, this.loop('L' + r, this.cut, t)]).filter(e => e[1]); this.eC = COAST.map(r => [r, this.loop('C' + r, this.cut, t)]).filter(e => e[1]);
      this.crk = this.loop('crackle', this.gate); this.windF = this.bq('lowpass', 500, .5, this.live); this.wnd = this.loop('wind', this.windF); this.tyre = this.loop('roar', this.live); this.grv = this.loop('gravel', this.live); this.ready = true;
    },
    shot(k, vol, rate = 1, at = 0) { const b = this.buf(k); if (!b) return; const c = this.c, s = c.createBufferSource(), g = this.g(vol, this.shots); s.buffer = b; s.playbackRate.value = rate; s.connect(g); s.onended = () => g.disconnect(); s.start(c.currentTime + at); },
    // Move a parameter smoothly; skip the call when nothing changed
    to(p, v, tc) { if (Math.abs(v - p._v) <= Math.abs(v) * .004 + 1e-5) { if (v !== 0 || p._v === 0) return; } p._v = v; p.setTargetAtTime(v, this.c.currentTime, tc); },
    amb(k, x, to) { let a = this['a_' + k]; if (!a) { if (!(x > 0)) return null; a = this['a_' + k] = this.loop(k, to || this.live); } if (a) this.to(a.g, x > 0 ? x : 0, .35); return a; },

    x: { live: false, clock: 0, off: -99, rpm: .13, gas: 0, v: 0, load: 0, shut: 9, peakGas: 0, blip: 0, flare: 0, last: -9, shake: 0, lope: 0, stall: false, slide: null, brk: 0, catch: 0 },
    crank() { const x = this.x, t = this.c.currentTime, g = this.gate.gain; x.stall = false; this.shot('starter', .42); g.cancelScheduledValues(t); g.setTargetAtTime(0, t, .02); g.setTargetAtTime(1, t + .6, .05); x.flare = .2; x.catch = .6; },

    /* Every frame. Needed: {live, clock, rpm 0..1, gas 0..1, v m/s, shake, vol 0..1}.
       Optional 0..1: brake, river, village, night, near (traffic closeness) with pan -1..1 and heavy (truck). */
    step(o) {
      if (!this.c || !this.ready) return; const x = this.x, t = this.c.currentTime, clock = num(o.clock, 0), dt = Math.min(.1, Math.max(0, clock - x.clock)), v = Math.max(0, num(o.v, 0)), gas = clamp01(num(o.gas, 0)), rpm = Math.min(1.1, Math.max(.05, num(o.rpm, .13))), shake = Math.max(0, Math.min(2, num(o.shake, 0)));
      this.to(this.out.gain, clamp01(num(o.vol, 0)), .05); this.to(this.live.gain, o.live ? 1 : 0, o.live ? .05 : .1);
      if (o.live && !x.live) { // a pause freezes the clock, so coming back from one does not press the starter
        if (clock - x.off > .3 && v < .5 && gas < .05) this.crank(); else if (!x.stall) { x.flare = 0; x.catch = 0; this.gate.gain.cancelScheduledValues(t); this.gate.gain.setTargetAtTime(1, t, .05); } x.rpm = rpm; x.gas = gas; }
      if (!o.live && x.live) x.off = clock; if (!o.live) this.endSlide(); x.live = !!o.live; x.clock = clock; if (!o.live) return;

      /* gear changes and throttle events, read from how the revs move */
      if (dt > 0) {
        const rate = (rpm - x.rpm) / dt;
        if (x.stall) { if (gas > .02 || rpm > x.rpm + .01) this.crank(); }
        else if (t - x.last > .3 && v > 3) {
          if (rate < -1 && gas > .1) { x.last = t; const g = this.cut.gain; g.cancelScheduledValues(t); g.setTargetAtTime(.22, t, .012); g.setTargetAtTime(1, t + .1, .035); this.shot('clunk', .2 + .1 * gas, .95 + Math.random() * .1); x.shut = .5; }
          else if (rate > 1 && x.v < v + 1) { x.last = t; if (gas < .1) x.blip = 1; this.shot('clunk', .16, 1.08 + Math.random() * .1); } }
        x.shut = gas < .08 ? x.shut + dt : 0; if (gas > .3) x.peakGas = Math.min(1, x.peakGas + dt * 2); else x.peakGas *= Math.exp(-dt * .9);
        x.blip *= Math.exp(-dt / .14); if (x.catch > 0) x.catch -= dt; else x.flare *= Math.exp(-dt / .4);
        x.load += (gas - x.load) * (1 - Math.exp(-dt / .055)); x.lope += (Math.random() * 2 - 1 - x.lope) * Math.min(1, dt * 5);
        const dec = (x.v - v) / dt, want = o.brake === undefined ? (gas < .05 && !x.stall ? clamp01((dec - 3.5) / 6) : 0) : clamp01(num(o.brake, 0)); x.brk += (want - x.brk) * Math.min(1, dt * 8);
        if (shake - x.shake > .5 && t - x.last > .15) { x.last = t; this.shot('clunk', Math.min(.3, .2 * (shake - x.shake)), .7); } // suspension taking a hit
        x.shake = shake; x.rpm = rpm; x.gas = gas; x.v = v;
      }

      /* engine */
      const idle = clamp01((.24 - rpm) / .1), rr = rpm + x.flare + x.blip * .05, R = Math.max(850, 1250 + (rr - .13) * 7500) * (1 + idle * (.022 * Math.sin(clock * 5.3) + .03 * x.lope)), ld = clamp01(x.load * .92 + x.flare * 1.6 + x.blip * .5), hi = clamp01((R - 1250) / 6500);
      if (Math.abs(R - (x.R || 0)) > R * .0015) { x.R = R; for (const e of this.eL) e[1].r.setTargetAtTime(R / e[0], t, .022); for (const e of this.eC) e[1].r.setTargetAtTime(R / e[0], t, .022); } // same time and constant for all: phase lock is kept
      const lv = .2 + .5 * Math.sqrt(hi); this.mix(this.eL, R, Math.sqrt(ld) * lv * 1.35); this.mix(this.eC, R, Math.sqrt(1 - ld * .92) * (lv * .72 + .1 * idle));
      this.to(this.etone.frequency, 2300 + hi * 900 + ld * (1700 + 3600 * hi), .04);
      const pops = x.stall ? 0 : clamp01((rpm - .3) * 1.9) * (gas < .08 ? x.peakGas * Math.exp(-x.shut / .9) + .1 : 0) * Math.min(1, x.shut * 14); this.to(this.crk.g, pops * 1.05, pops > (this.crk.g._v || 0) ? .015 : .08);

      /* road and air */
      const rough = clamp01((shake - .13 * Math.min(1, v / 22)) * 1.7), roll = Math.min(1, v / 5), spd = Math.min(1.3, v / 40);
      this.to(this.wnd.g, .03 + .34 * spd * spd, .15); this.to(this.windF.frequency, 380 + 60 * v, .15);
      this.to(this.tyre.g, x.stall ? 0 : roll * (.03 + .15 * spd) * (1 - rough * .3) + x.brk * roll * .1, .08); this.to(this.tyre.r, .55 + v / 36, .1);
      this.to(this.grv.g, x.stall ? 0 : roll * (rough * (.25 + .5 * Math.min(1, spd * 1.5)) + x.brk * rough * .12), .07); this.to(this.grv.r, .72 + v / 55, .1);
      if (x.slide) { x.slide.t += dt; const k = x.slide.t > 5 ? 0 : clamp01(v / 12); this.to(x.slide.g, k * .5, .06); this.to(x.slide.r, .65 + Math.min(.5, v / 60), .1); if (k < .02) this.endSlide(); }

      /* optional places and traffic */
      this.amb('river', .4 * num(o.river, 0)); this.amb('village', .5 * num(o.village, 0)); this.amb('crickets', .22 * num(o.night, 0) * (1 - Math.min(.8, v / 25)));
      if (!this.nearP && o.near > 0 && this.c.createStereoPanner) { this.nearP = this.c.createStereoPanner(); this.nearP.pan._v = 0; this.nearP.connect(this.live); }
      const nr = clamp01(num(o.near, 0)), d = this.amb('diesel', .6 * nr * nr, this.nearP); if (d) { this.to(d.r, o.heavy ? .72 : 1.12, .2); if (this.nearP) this.to(this.nearP.pan, Math.max(-1, Math.min(1, num(o.pan, 0))) * .8, .06); }
    },
    // Cross-fade the two loops nearest to the real revs
    mix(set, R, gain) { const n = set.length; for (let i = 0; i < n; i++) { const r = set[i][0]; let w = 0; if (R <= r) w = i === 0 ? 1 : R > set[i - 1][0] ? Math.log(R / set[i - 1][0]) / Math.log(r / set[i - 1][0]) : 0; else w = i === n - 1 ? 1 : R < set[i + 1][0] ? 1 - Math.log(R / r) / Math.log(set[i + 1][0] / r) : 0; this.to(set[i][1].g, gain * Math.pow(w, .7), .03); } },
    endSlide() { const s = this.x.slide; if (!s) return; this.x.slide = null; const t = this.c.currentTime; s.g.cancelScheduledValues(t); s.g.setTargetAtTime(0, t, .05); s.s.stop(t + .4); },

    /* Horn (low notes) or chime (all notes from 700 Hz up). Small vol also means far away, so duller. */
    tone(fs, d, vol) {
      if (!this.c || !fs || !fs.length || !(vol > 0)) return; const c = this.c, t = c.currentTime + .005; d = Math.max(.12, num(d, .3));
      if (Math.min(...fs) >= 700) { // small bell, one note after the other
        fs.forEach((f, i) => { const at = t + i * .11; for (const [r, k, dec] of [[1, 1, .26], [2, .22, .14], [2.76, .12, .07], [5.4, .04, .025]]) { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f * r; g.gain.setValueAtTime(0, t); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol * 1.5 * k, at + .006); g.gain.setTargetAtTime(0, at + .006, dec); o.connect(g); g.connect(this.shots); o.start(at); o.stop(at + dec * 8); o.onended = () => g.disconnect(); } }); return; }
      const end = t + d, g = c.createGain(), lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = .5; lp.frequency.value = Math.min(9000, 700 + vol * 70000); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * 1.7, t + .022); g.gain.setValueAtTime(vol * 1.7, end - .03); g.gain.setTargetAtTime(0, end - .03, .018); g.connect(lp); lp.connect(this.shots); let left = fs.length;
      this.waves = this.waves || {}; for (const f of fs) { const o = c.createOscillator(); o.setPeriodicWave(this.waves[f] = this.waves[f] || hornWave(c, f)); o.frequency.setValueAtTime(f * .965, t); o.frequency.setTargetAtTime(f, t, .018); o.frequency.setTargetAtTime(f * .97, end - .03, .03); o.connect(g); o.start(t); o.stop(end + .2); o.onended = () => { if (!--left) { g.disconnect(); lp.disconnect(); } }; }
    },

    /* Knock (small p) or full crash (p from 1.1): the engine dies and the bike slides. */
    thud(p) {
      if (!this.c || !this.ready) return; p = Math.max(0, num(p, .5)); const x = this.x, rate = .94 + Math.random() * .12; x.last = this.c.currentTime; if (p < 1.1) { this.shot('bump', Math.min(.75, .25 + p * .5), rate); return; }
      this.shot('crash', Math.min(2.4, 1.7 + (p - 1) * .9), rate); if (x.stall) return; x.stall = true; x.peakGas = 0; const t = this.c.currentTime, g = this.gate.gain; g.cancelScheduledValues(t); g.setTargetAtTime(0, t + .12, .22);
      this.endSlide(); const s = this.loop('scrape', this.shots); if (s) { s.t = 0; x.slide = s; }
    }
  };
  setTimeout(build, 0); return S;
})();
