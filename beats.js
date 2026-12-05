// ===================== Arsis Studio: beats =====================
// Finds the tempo of a piece of music and the moment of every beat, so cuts, flashes and sounds can be placed ON the beat.
//
// How it works, in four steps:
//   1. look at the sound in tiny slices (23 milliseconds) and measure how suddenly it gets louder in each slice
//      (a drum hit, a pluck, a clap: "onsets")
//   2. find how often those onsets repeat: that is the tempo
//   3. walk through the song placing beats: each one on a strong onset, about one beat after the last one
//      (it follows a tempo that drifts a little, like a live drummer)
//   4. nudge every beat onto the exact peak of its onset
// Everything here is plain numbers in, plain numbers out. The page decodes the audio and calls analyze().

const Beats = (() => {
  const TARGET_SR = 11025;       // the music is shrunk to this many numbers per second first (drums live in the low part)
  const FRAME = 1024;
  const HOP = 256;               // a new slice every 256 numbers = every 23 milliseconds

  // ---------- small helpers ----------
  function toMono(l, r) {
    if (!r || r === l) return l;
    const n = Math.min(l.length, r.length);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = (l[i] + r[i]) * 0.5;
    return out;
  }
  // shrink by averaging blocks of numbers (that also removes the very high sounds we do not need)
  function shrink(x, sr) {
    const f = Math.max(1, Math.round(sr / TARGET_SR));
    if (f === 1) return { data: x, sr };
    const n = Math.floor(x.length / f);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let k = 0; k < f; k++) s += x[i * f + k];
      out[i] = s / f;
    }
    return { data: out, sr: sr / f };
  }
  // a standard fast Fourier transform (in place, size must be a power of two)
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr; const ti = im[i]; im[i] = im[j]; im[j] = ti; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = i + k + len / 2;
          const xr = re[b] * cr - im[b] * ci;
          const xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi;
          re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = t;
        }
      }
    }
  }

  // ---------- step 1: how suddenly does the sound get louder, slice by slice ----------
  function onsetEnvelope(x) {
    const frames = Math.max(0, Math.floor((x.length - FRAME) / HOP) + 1);
    const env = new Float32Array(frames);
    if (!frames) return env;
    const win = new Float32Array(FRAME);
    for (let i = 0; i < FRAME; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FRAME - 1));
    const re = new Float32Array(FRAME);
    const im = new Float32Array(FRAME);
    const bins = FRAME / 2;
    let prev = new Float32Array(bins);
    for (let f = 0; f < frames; f++) {
      const o = f * HOP;
      for (let i = 0; i < FRAME; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
      fft(re, im);
      const cur = new Float32Array(bins);
      let flux = 0;
      for (let k = 1; k < bins; k++) {
        cur[k] = Math.log(1 + 60 * Math.hypot(re[k], im[k]) / FRAME * 4);
        const d = cur[k] - prev[k];
        if (d > 0) flux += d;                         // only getting LOUDER counts
      }
      env[f] = f === 0 ? 0 : flux;
      prev = cur;
    }
    // take away the slow background level, so only the sudden hits are left, and scale so that "strong" is about 1
    const w = Math.max(3, Math.round(0.4 / (HOP / TARGET_SR)));
    const clean = new Float32Array(frames);
    let run = 0;
    const mean = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += env[i]; return s / Math.max(1, b - a); };
    for (let f = 0; f < frames; f++) {
      const a = Math.max(0, f - w), b = Math.min(frames, f + w + 1);
      const v = env[f] - mean(a, b);
      clean[f] = v > 0 ? v : 0;
      run += clean[f] * clean[f];
    }
    const rms = Math.sqrt(run / frames) || 1;
    for (let f = 0; f < frames; f++) clean[f] /= rms;
    return clean;
  }

  // ---------- step 2: how often do the hits repeat ----------
  // returns { period: the length of one beat in slices (with decimals), clarity: how clearly it repeats (0 to 1) },
  // or period 0 if there is no steady pulse
  function beatPeriod(env, hopSec, lo, hi, centre) {
    const minLag = Math.max(2, Math.floor(60 / hi / hopSec));
    const maxLag = Math.min(env.length - 2, Math.ceil(60 / lo / hopSec));
    if (maxLag <= minLag + 2) return { period: 0, clarity: 0 };
    // (the average level is taken out first, otherwise even noise "repeats": a level that is always above zero matches itself)
    let avg = 0;
    for (let i = 0; i < env.length; i++) avg += env[i];
    avg /= env.length;
    const x = new Float32Array(env.length);
    for (let i = 0; i < env.length; i++) x[i] = env[i] - avg;
    const ac = new Float64Array(maxLag + 2);
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let s = 0;
      for (let i = 0; i + lag < x.length; i++) s += x[i] * x[i + lag];
      ac[lag] = s / (x.length - lag);
    }
    let best = 0, bestScore = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      const bpm = 60 / (lag * hopSec);
      const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / centre) / 0.9, 2));     // people like tempos around 120
      // a real pulse also repeats at 2, 3 and 4 beats away: that tells a beat from a half-beat
      const support = ac[lag] + 0.5 * (ac[lag * 2] || 0) + 0.25 * (ac[lag * 4] || 0);
      const sc = support * prior;
      if (sc > bestScore) { bestScore = sc; best = lag; }
    }
    if (!best || bestScore <= 0) return { period: 0, clarity: 0 };
    // how much of the whole sound's energy comes back when we look one beat later? steady music: a lot. noise: almost none.
    let ac0 = 0;
    for (let i = 0; i < x.length; i++) ac0 += x[i] * x[i];
    ac0 /= x.length;
    const clarity = Math.max(0, Math.min(1, (ac[best] / (ac0 || 1) - 0.06) / 0.34));
    // sharpen: where exactly between two slices is the peak?
    const a = ac[best - 1], b = ac[best], c = ac[best + 1];
    const den = a - 2 * b + c;
    return { period: best + (Math.abs(den) > 1e-12 ? (0.5 * (a - c)) / den : 0), clarity };
  }

  // ---------- step 3: place the beats ----------
  function trackBeats(env, period, tightness) {
    const n = env.length;
    const score = new Float64Array(n);
    const from = new Int32Array(n).fill(-1);
    const lo = Math.max(1, Math.round(period / 2));
    const hi = Math.round(period * 2);
    for (let t = 0; t < n; t++) {
      let best = 0, bp = -1;                                           // starting fresh here is always allowed
      for (let tau = lo; tau <= hi && t - tau >= 0; tau++) {
        const l = Math.log(tau / period);
        const cand = score[t - tau] - tightness * l * l;
        if (cand > best) { best = cand; bp = t - tau; }
      }
      score[t] = env[t] + best;
      from[t] = bp;
    }
    // the last beat is the best-scoring slice near the end
    let end = n - 1, bestEnd = -1;
    for (let t = Math.max(0, n - Math.round(period)); t < n; t++) if (score[t] > bestEnd) { bestEnd = score[t]; end = t; }
    const out = [];
    for (let t = end; t >= 0; t = from[t]) { out.push(t); if (from[t] < 0) break; }
    return out.reverse();
  }

  // ---------- step 4: put each beat on the exact peak of its onset ----------
  function refine(env, frames) {
    return frames.map((f) => {
      let k = f;
      for (let d = -2; d <= 2; d++) if (env[f + d] !== undefined && env[f + d] > env[k]) k = f + d;
      const a = env[k - 1], b = env[k], c = env[k + 1];
      if (a === undefined || c === undefined) return k;
      const den = a - 2 * b + c;
      return k + (Math.abs(den) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0);
    });
  }

  // left / right = the audio (right may be null), sr = numbers per second.
  // returns { bpm, beats: [seconds...], confidence (0 to 1), period (seconds per beat) }. beats is empty when there is no steady pulse.
  function analyze(left, right, sr, opts) {
    const o = Object.assign({ minBpm: 70, maxBpm: 180, centreBpm: 120, tightness: 100 }, opts || {});
    const empty = { bpm: 0, beats: [], confidence: 0, period: 0 };
    if (!left || left.length < sr * 3) return empty;                      // less than 3 seconds: nothing to measure
    const small = shrink(toMono(left, right), sr);
    const env = onsetEnvelope(small.data);
    const hopSec = HOP / small.sr;
    if (env.length < 40) return empty;
    const found = beatPeriod(env, hopSec, o.minBpm, o.maxBpm, o.centreBpm);
    const period = found.period;
    if (!period) return empty;
    const frames = refine(env, trackBeats(env, period, o.tightness));
    const beats = frames.map((f) => (f * HOP + FRAME / 2) / small.sr);       // the middle of the slice, in seconds
    const confidence = found.clarity;
    // the real tempo is the median gap between the beats we placed
    const gaps = [];
    for (let i = 1; i < beats.length; i++) gaps.push(beats[i] - beats[i - 1]);
    gaps.sort((a, b) => a - b);
    const gap = gaps.length ? gaps[gaps.length >> 1] : period * hopSec;
    return { bpm: 60 / gap, beats, confidence, period: gap };
  }

  // every n-th beat (n = 2: every second beat, n = 4: one per bar of four), starting from the first
  function every(beats, n) {
    return n <= 1 ? beats.slice() : beats.filter((b, i) => i % n === 0);
  }

  return { analyze, every, onsetEnvelope, shrink, toMono, TARGET_SR };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Beats;
