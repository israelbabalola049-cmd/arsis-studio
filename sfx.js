// ===================== Arsis Studio: sound effects =====================
// Short "hit" sounds (pop, whoosh, shutter...) made in code, so there is nothing to download and nothing to license.
// The same numbers are used in two places, so what you hear while editing is what ends up in the exported video:
//   - the preview plays each hit through the browser's audio
//   - the export mixes ALL hits into one WAV file (mix + wav below) and hands that file to FFmpeg
//
// A "sound" here is two lists of numbers (left and right, -1 to 1) at 48000 numbers per second.
// Every sound is made the same way each time (the "noise" comes from a fixed seed), so a test can check it exactly.

const SFX = (() => {
  const SR = 48000;

  // what each sound is, and where it likes to sit next to the thing it goes with:
  //   at    which moment of a block it goes with by default: 'start', 'mid' or 'end'
  //   align 'start' = the sound begins at that moment, 'end' = the sound ENDS at that moment (a riser builds up to it)
  //   level how loud it is compared to the others (the peaks are all brought to the same height first)
  const LIST = [
    { id: 'pop', name: 'Pop', dur: 0.22, at: 'start', align: 'start', level: 0.85 },
    { id: 'bounce', name: 'Bounce', dur: 0.7, at: 'start', align: 'start', level: 0.85 },
    { id: 'flash', name: 'Camera flash', dur: 0.55, at: 'start', align: 'end', level: 0.8 },
    { id: 'thud', name: 'Thud', dur: 0.5, at: 'start', align: 'start', level: 0.95 },
    { id: 'snap', name: 'Snap', dur: 0.18, at: 'start', align: 'start', level: 0.8 },
    { id: 'whoosh', name: 'Whoosh', dur: 0.9, at: 'mid', align: 'mid', level: 0.8 },
    { id: 'riser', name: 'Riser', dur: 2.0, at: 'start', align: 'end', level: 0.75 },
    { id: 'zap', name: 'Glitch zap', dur: 0.4, at: 'start', align: 'start', level: 0.6 },
    { id: 'tick', name: 'Click / tick', dur: 0.09, at: 'start', align: 'start', level: 0.7 },
    { id: 'ding', name: 'Ding / chime', dur: 1.5, at: 'start', align: 'start', level: 0.6 },
    { id: 'swooshout', name: 'Swoosh out', dur: 0.6, at: 'end', align: 'start', level: 0.8 },
    { id: 'boom', name: 'Boom / sub hit', dur: 1.7, at: 'start', align: 'start', level: 0.95 },
    { id: 'shutter', name: 'Shutter', dur: 0.24, at: 'start', align: 'start', level: 0.8 },
    { id: 'flipswoosh', name: 'Zoom flip', dur: 0.9, at: 'mid', align: 'mid', level: 0.85 }
  ];
  const BY_ID = {};
  LIST.forEach((s) => { BY_ID[s.id] = s; });

  // ---------- small building blocks ----------
  function makeRng(seed) {                       // the same "random" numbers every time
    let s = seed >>> 0 || 1;
    return () => {
      s ^= s << 13; s >>>= 0;
      s ^= s >>> 17;
      s ^= s << 5; s >>>= 0;
      return (s / 4294967296) * 2 - 1;           // -1 to 1
    };
  }
  const TAU = Math.PI * 2;
  const decay = (t, tau) => Math.exp(-t / tau);

  // a filter that can change while it runs (low-pass, high-pass or band-pass). Change f / q between samples.
  function makeFilter(type) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    return (x, f, q) => {
      const fc = Math.max(20, Math.min(SR * 0.45, f));
      const w = TAU * fc / SR;
      const cw = Math.cos(w);
      const alpha = Math.sin(w) / (2 * Math.max(0.1, q));
      let b0, b1, b2;
      if (type === 'lp') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
      else if (type === 'hp') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
      else { b0 = alpha; b1 = 0; b2 = -alpha; }                   // band-pass
      const a0 = 1 + alpha;
      const a1 = -2 * cw;
      const a2 = 1 - alpha;
      const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      return y;
    };
  }

  // a note whose pitch can slide: add(freqInHz) returns the next sample of a sine
  function makeSine() {
    let ph = 0;
    return (f) => { ph += TAU * f / SR; if (ph > TAU) ph -= TAU; return Math.sin(ph); };
  }
  function makeSaw() {
    let ph = 0;
    return (f) => { ph += f / SR; if (ph >= 1) ph -= 1; return ph * 2 - 1; };
  }

  // brings the loudest point to 1 * level, and fades the very start and end so nothing clicks
  function finish(l, r, level) {
    let peak = 1e-9;
    for (let i = 0; i < l.length; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
    const k = (0.95 * level) / peak;
    const fin = Math.round(SR * 0.0005);
    const fout = Math.round(SR * 0.006);
    for (let i = 0; i < l.length; i++) {
      let g = k;
      if (i < fin) g *= i / fin;
      const left = l.length - 1 - i;
      if (left < fout) g *= left / fout;
      l[i] *= g;
      r[i] *= g;
    }
    return { l, r, sr: SR, dur: l.length / SR };
  }
  const alloc = (sec) => { const n = Math.round(sec * SR); return { n, l: new Float32Array(n), r: new Float32Array(n) }; };

  // ---------- the sounds ----------
  const RECIPES = {
    // a short round "blup": a note that drops fast, plus a tiny click at the start
    pop() {
      const o = alloc(LIST[0].dur), rnd = makeRng(11), sine = makeSine();
      for (let i = 0; i < o.n; i++) {
        const t = i / SR;
        const s = sine(150 + 750 * decay(t, 0.016)) * decay(t, 0.055) + rnd() * decay(t, 0.0015) * 0.25;
        o.l[i] = o.r[i] = s;
      }
      return o;
    },
    // a ball: four bounces that get quieter and closer together
    bounce() {
      const o = alloc(LIST[1].dur), rnd = makeRng(12);
      const hits = [[0, 1], [0.26, 0.6], [0.44, 0.36], [0.56, 0.2], [0.63, 0.1]];
      hits.forEach(([t0, amp]) => {
        const low = makeSine(), mid = makeSine(), lp = makeFilter('lp');
        const i0 = Math.round(t0 * SR);
        for (let i = i0; i < Math.min(o.n, i0 + Math.round(0.22 * SR)); i++) {
          const t = (i - i0) / SR;
          // a deep note, a middle "knock" (so small speakers can play it) and a little muffled noise
          const s = (low(62 + 100 * decay(t, 0.03)) * decay(t, 0.07) + mid(230 + 260 * decay(t, 0.025)) * decay(t, 0.05) * 1.7 + lp(rnd(), 1500, 0.7) * decay(t, 0.012) * 0.5) * amp;
          o.l[i] += s; o.r[i] += s;
        }
      });
      return o;
    },
    // the whine of a flash charging up, then the burst
    flash() {
      const o = alloc(LIST[2].dur), rnd = makeRng(13), sine = makeSine(), bp = makeFilter('bp'), lp = makeFilter('lp');
      const charge = 0.3;
      for (let i = 0; i < o.n; i++) {
        const t = i / SR;
        let s = 0;
        if (t < charge) {
          const k = t / charge;
          s += sine(1800 + 3600 * Math.pow(k, 1.4)) * (0.05 + 0.2 * k);
        } else {
          const u = t - charge;
          s += lp(bp(rnd(), 3800, 0.9), 9000, 0.7) * decay(u, 0.07) * 1.6;
          s += sine(900 * decay(u, 0.02) + 160) * decay(u, 0.05) * 0.7;
        }
        o.l[i] = o.r[i] = s;
      }
      return o;
    },
    // something heavy landing: a low note that falls, with a muffled thump
    thud() {
      const o = alloc(LIST[3].dur), rnd = makeRng(14), low = makeSine(), mid = makeSine(), lp = makeFilter('lp');
      for (let i = 0; i < o.n; i++) {
        const t = i / SR;
        // a deep note, a middle "knock" so small speakers can play it, and a muffled bit of noise for the impact
        const raw = low(48 + 70 * decay(t, 0.06)) * decay(t, 0.14) + mid(190 + 260 * decay(t, 0.025)) * decay(t, 0.06) * 1.8 + lp(rnd(), 1400, 0.7) * decay(t, 0.025) * 1.1;
        o.l[i] = o.r[i] = Math.tanh(raw * 1.6);
      }
      return o;
    },
    // a finger snap: a very short burst of mid-high noise with a little body underneath
    snap() {
      const o = alloc(LIST[4].dur), rnd = makeRng(15), bp = makeFilter('bp'), sine = makeSine();
      for (let i = 0; i < o.n; i++) {
        const t = i / SR;
        const s = bp(rnd(), 3200, 1.2) * decay(t, 0.011) * 1.8 + sine(430 - 120 * Math.min(1, t * 30)) * decay(t, 0.02) * 0.2;
        o.l[i] = o.r[i] = s;
      }
      return o;
    },
    // air passing: noise whose pitch goes up and down once, moving from left to right
    whoosh() {
      const o = alloc(LIST[5].dur), rnd = makeRng(16);
      const bpL = makeFilter('bp'), bpL2 = makeFilter('bp'), lpL = makeFilter('lp');
      const bpR = makeFilter('bp'), bpR2 = makeFilter('bp'), lpR = makeFilter('lp');
      for (let i = 0; i < o.n; i++) {
        const t = i / SR, k = t / LIST[5].dur;
        const shape = Math.pow(Math.sin(Math.PI * k), 1.5);
        const f = 260 + 2300 * Math.pow(Math.sin(Math.PI * k), 1.3);
        const n = rnd();
        const pan = -0.7 + 1.4 * k;
        // two narrow filters in a row, so it sounds like moving air and not like hiss
        o.l[i] = lpL(bpL2(bpL(n, f, 1.8), f, 1.8), 5000, 0.7) * shape * (0.5 - pan * 0.5) * 2;
        o.r[i] = lpR(bpR2(bpR(n * 0.97, f * 1.03, 1.8), f * 1.03, 1.8), 5000, 0.7) * shape * (0.5 + pan * 0.5) * 2;
      }
      return o;
    },
    // a build-up: noise and a rising tone that get louder and higher, then stop dead
    riser() {
      const o = alloc(LIST[6].dur), rnd = makeRng(17), saw = makeSaw();
      const bpL = makeFilter('bp'), bpR = makeFilter('bp'), lpL = makeFilter('lp'), lpR = makeFilter('lp');
      const dur = LIST[6].dur;
      for (let i = 0; i < o.n; i++) {
        const t = i / SR, k = t / dur;
        const amp = Math.pow(k, 2.2);
        const f = 250 * Math.pow(20, k);                       // 250 Hz up to 5000 Hz
        const tone = saw(110 * Math.pow(16, k)) * 0.35;
        o.l[i] = lpL(bpL(rnd(), f, 1.6) * 1.8 + tone, 9000, 0.7) * amp;
        o.r[i] = lpR(bpR(rnd(), f * 1.02, 1.6) * 1.8 + tone * 0.9, 9000, 0.7) * amp;
      }
      return o;
    },
    // a digital glitch: a tone that jumps to a new pitch every 25 ms, squashed to a few levels, with gaps
    zap() {
      const o = alloc(LIST[7].dur), rnd = makeRng(18), lpL = makeFilter('lp'), lpR = makeFilter('lp');
      let f = 400, gate = 1, ph = 0;
      const step = Math.round(0.025 * SR);
      for (let i = 0; i < o.n; i++) {
        if (i % step === 0) {
          f = 150 + (rnd() * 0.5 + 0.5) * 3800;
          gate = rnd() > -0.35 ? 1 : 0;
        }
        ph += f / SR; if (ph >= 1) ph -= 1;
        let s = (ph < 0.5 ? 1 : -1) * gate * 0.6 + rnd() * 0.15 * gate;
        s = Math.round(s * 5) / 5;                              // squash to a few levels
        s *= decay(i / SR, 0.35);
        o.l[i] = lpL(s, 6500, 0.7); o.r[i] = lpR(s * (rnd() > 0 ? 1 : 0.8), 6500, 0.7);
      }
      return o;
    },
    // a small crisp click
    tick() {
      const o = alloc(LIST[8].dur), rnd = makeRng(19), sine = makeSine();
      for (let i = 0; i < o.n; i++) {
        const t = i / SR;
        const s = sine(2400) * decay(t, 0.007) * 0.7 + rnd() * decay(t, 0.0012) * 0.5;
        o.l[i] = o.r[i] = s;
      }
      return o;
    },
    // a bell: several tones that are not exact multiples of each other, each dying away at its own speed
    ding() {
      const o = alloc(LIST[9].dur);
      const f0 = 1046.5;
      const parts = [[1, 1, 0.55], [2.01, 0.5, 0.4], [2.76, 0.32, 0.28], [5.4, 0.14, 0.12], [8.9, 0.06, 0.07]];
      parts.forEach(([ratio, amp, tau], p) => {
        const sine = makeSine();
        for (let i = 0; i < o.n; i++) {
          const t = i / SR;
          const s = sine(f0 * ratio) * amp * decay(t, tau) * (1 - decay(t, 0.002));
          o.l[i] += s * (p % 2 ? 0.8 : 1.0);
          o.r[i] += s * (p % 2 ? 1.0 : 0.8);
        }
      });
      return o;
    },
    // air leaving: the opposite of a whoosh, bright to dark and fading
    swooshout() {
      const o = alloc(LIST[10].dur), rnd = makeRng(21);
      const bpL = makeFilter('bp'), bpL2 = makeFilter('bp'), lpL = makeFilter('lp');
      const bpR = makeFilter('bp'), bpR2 = makeFilter('bp'), lpR = makeFilter('lp');
      for (let i = 0; i < o.n; i++) {
        const t = i / SR;
        const f = 3000 * decay(t, 0.17) + 260;
        const amp = decay(t, 0.2) * (1 - decay(t, 0.01));
        const n = rnd();
        const pan = 0.5 - t * 1.6;
        o.l[i] = lpL(bpL2(bpL(n, f, 1.7), f, 1.7), 5000, 0.7) * amp * (0.5 - pan * 0.5) * 2.2;
        o.r[i] = lpR(bpR2(bpR(n * 0.97, f, 1.7), f, 1.7), 5000, 0.7) * amp * (0.5 + pan * 0.5) * 2.2;
      }
      return o;
    },
    // a deep hit that rumbles on: a sub note that falls, a burst of low noise, and a little crunch
    boom() {
      const o = alloc(LIST[11].dur), rnd = makeRng(22), low = makeSine(), mid = makeSine(), lp = makeFilter('lp');
      for (let i = 0; i < o.n; i++) {
        const t = i / SR;
        // a sub note that falls and rings on, a middle thump and a crunch of noise (so small speakers can play it)
        const raw = low(40 + 80 * decay(t, 0.11)) * decay(t, 0.55) + mid(140 + 200 * decay(t, 0.04)) * decay(t, 0.16) * 2.2 + lp(rnd(), 1000, 0.7) * decay(t, 0.2) * 1.8;
        const s = Math.tanh(raw * 2.0) * 0.85;
        o.l[i] = s; o.r[i] = s;
      }
      return o;
    },
    // a camera shutter: two quick mechanical clacks
    shutter() {
      const o = alloc(LIST[12].dur), rnd = makeRng(23);
      [[0, 1, 2800], [0.09, 0.7, 2100]].forEach(([t0, amp, f]) => {
        const bp = makeFilter('bp'), lp = makeFilter('lp'), sine = makeSine();
        const i0 = Math.round(t0 * SR);
        for (let i = i0; i < Math.min(o.n, i0 + Math.round(0.12 * SR)); i++) {
          const t = (i - i0) / SR;
          const s = (bp(rnd(), f, 2.0) * decay(t, 0.012) * 1.8 + sine(260) * decay(t, 0.02) * 0.35 + lp(rnd(), 800, 0.7) * decay(t, 0.006) * 0.3) * amp;
          o.l[i] += s; o.r[i] += s;
        }
      });
      return o;
    },
    // for the Zoom Out Flip: air sweeping down while the picture zooms out, a soft "thwip" as it flips over (right in the
    // middle), then air sweeping up while the new clip zooms in, ending in a light landing thud
    flipswoosh() {
      const D = LIST[13].dur, o = alloc(D), rnd = makeRng(24), sine = makeSine(), sine2 = makeSine();
      const bpL = makeFilter('bp'), bpL2 = makeFilter('bp'), lpL = makeFilter('lp');
      const bpR = makeFilter('bp'), bpR2 = makeFilter('bp'), lpR = makeFilter('lp');
      const flipBp = makeFilter('bp'), thudLp = makeFilter('lp');
      for (let i = 0; i < o.n; i++) {
        const t = i / SR, k = t / D;
        // zoom out: bright to dark, loudest in the middle of its stretch
        const outK = k / 0.34;
        const a1 = k < 0.34 ? Math.pow(Math.sin(Math.PI * outK), 1.3) : 0;
        const f1 = 2700 - 1900 * outK;
        // zoom in: dark to bright, getting louder until the landing
        const inK = (k - 0.64) / 0.32;
        const a3 = inK > 0 && inK < 1 ? Math.pow(inK, 1.7) : 0;
        const f3 = 500 + 3200 * Math.pow(Math.max(0, inK), 1.2);
        const n = rnd();
        const pan = -0.4 + 0.8 * k;
        const air = (f, a, bp, bp2, lp, gain) => lp(bp2(bp(n, f, 1.7), f, 1.7), 5200, 0.7) * a * gain;
        let l = air(Math.max(300, f1), a1, bpL, bpL2, lpL, 1.7) + (a3 > 0 ? air(f3, a3, bpL, bpL2, lpL, 1.9) : 0);
        let r = air(Math.max(300, f1) * 1.02, a1, bpR, bpR2, lpR, 1.7) + (a3 > 0 ? air(f3 * 1.02, a3, bpR, bpR2, lpR, 1.9) : 0);
        l *= 0.5 - pan * 0.5; r *= 0.5 + pan * 0.5; l *= 2; r *= 2;
        // the thwip at the flip
        const tf = t - 0.5 * D;
        let mid = 0;
        if (tf >= 0) mid = (flipBp(n, 1900, 1.3) * decay(tf, 0.032) * 1.1 + sine(400 - 240 * Math.min(1, tf * 20)) * decay(tf, 0.06) * 0.55);
        // the landing
        const tl = t - 0.93 * D;
        let land = 0;
        if (tl >= 0) land = sine2(125 - 55 * Math.min(1, tl * 24)) * decay(tl, 0.07) * 0.6 + thudLp(n, 600, 0.7) * decay(tl, 0.02) * 0.3;
        o.l[i] = l + mid + land;
        o.r[i] = r + mid + land;
      }
      return o;
    }
  };

  const cache = {};
  // the finished sound for an id: { l, r, sr, dur }. Made once, then remembered.
  function render(id) {
    if (cache[id]) return cache[id];
    const def = BY_ID[id];
    if (!def || !RECIPES[id]) return null;
    const o = RECIPES[id]();
    cache[id] = finish(o.l, o.r, def.level);
    return cache[id];
  }

  // ---------- putting sounds in time ----------
  // hits = [{ time (seconds on the timeline), gain (1 = as made), pitch (1 = as made, 2 = an octave up and twice as fast),
  //           buf: { l, r, sr } }]
  // returns { l, r } = the whole soundtrack of hits, `total` seconds long, at 48000 per second.
  function mix(hits, total, sr) {
    const rate = sr || SR;
    const n = Math.max(1, Math.round(total * rate));
    const l = new Float32Array(n);
    const r = new Float32Array(n);
    hits.forEach((h) => {
      const b = h.buf;
      if (!b || !b.l || !b.l.length) return;
      const step = (h.pitch || 1) * (b.sr / rate);                 // how far to move in the source per output sample
      const gain = h.gain === undefined ? 1 : h.gain;
      const i0 = Math.round(h.time * rate);
      const srcR = b.r && b.r.length ? b.r : b.l;
      for (let i = Math.max(0, i0); i < n; i++) {
        const pos = (i - i0) * step;
        const k = Math.floor(pos);
        if (k >= b.l.length - 1) break;
        const f = pos - k;
        l[i] += (b.l[k] + (b.l[k + 1] - b.l[k]) * f) * gain;
        r[i] += (srcR[k] + (srcR[k + 1] - srcR[k]) * f) * gain;
      }
    });
    // a soft ceiling: many hits at once get squeezed a little instead of breaking up
    const soft = (x) => {
      const a = Math.abs(x);
      return a <= 0.8 ? x : Math.sign(x) * (0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2));
    };
    for (let i = 0; i < n; i++) { l[i] = soft(l[i]); r[i] = soft(r[i]); }
    return { l, r };
  }

  // a standard 16-bit stereo WAV file, as bytes
  function wav(l, r, sr) {
    const rate = sr || SR;
    const n = l.length;
    const bytes = new Uint8Array(44 + n * 4);
    const dv = new DataView(bytes.buffer);
    const text = (o, s) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
    text(0, 'RIFF'); dv.setUint32(4, 36 + n * 4, true); text(8, 'WAVE');
    text(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
    dv.setUint32(24, rate, true); dv.setUint32(28, rate * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true);
    text(36, 'data'); dv.setUint32(40, n * 4, true);
    const toInt = (x) => Math.round(Math.max(-1, Math.min(1, x)) * 32767);
    for (let i = 0; i < n; i++) {
      dv.setInt16(44 + i * 4, toInt(l[i]), true);
      dv.setInt16(46 + i * 4, toInt(r[i]), true);
    }
    return bytes;
  }

  return { SR, LIST, BY_ID, render, mix, wav };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = SFX;
