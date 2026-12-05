// ===================== Arsis Studio: sound in the preview =====================
// Every sound source (the video, each audio overlay) goes through a small chain:
//   source -> pitch (only when it is not 0) -> bass -> treble -> sound effect (reverb, echo...) -> volume -> speakers
// The export uses FFmpeg for the same things. They sound close to the preview, not identical.

const AUDIO_FX = [
  { id: 'none', name: 'None' },
  { id: 'reverb', name: 'Reverb' },
  { id: 'hall', name: 'Big hall' },
  { id: 'echo', name: 'Echo' },
  { id: 'muffled', name: 'Muffled' },
  { id: 'telephone', name: 'Telephone' },
  { id: 'bass', name: 'Bass boost' },
  { id: 'bright', name: 'Bright' },
  { id: 'radio', name: 'Radio' },
  { id: 'megaphone', name: 'Megaphone' },
  { id: 'overdrive', name: 'Overdrive' },
  { id: 'chorus', name: 'Chorus' },
  { id: 'flanger', name: 'Flanger' },
  { id: 'tremolo', name: 'Tremolo' },
  { id: 'vibrato', name: 'Vibrato' },
  { id: 'underwater', name: 'Underwater' },
  { id: 'cave', name: 'Cave' },
  { id: 'stadium', name: 'Stadium' },
  { id: 'robot', name: 'Robot' },
  { id: 'lofi', name: 'Lo-fi' },
  { id: 'ghost', name: 'Ghost' },
  { id: 'haas', name: 'Haas widener' },
  { id: 'doppler', name: 'Doppler pass-by' },
  { id: 'autowah', name: 'Auto-wah' },
  { id: 'bitcrush', name: 'Bitcrusher' },
  { id: 'grit', name: 'Grit (fuzz)' },
  { id: 'ringmod', name: 'Ring modulator' },
  { id: 'gate', name: 'Rhythmic gate' },
  { id: 'grain', name: 'Granular freeze' },
  { id: 'revswell', name: 'Reverse tail / swell' },
  { id: 'electronic', name: 'Electronic' },
  { id: 'autotune', name: 'Auto-tune' }
];

let actx = null;
const irCache = {};

function getAudioCtx() {
  if (!actx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) actx = new AC();
  }
  return actx;
}

// browsers keep sound switched off until you click something, so wake it up on any click or key
function resumeAudio() {
  if (actx && actx.state === 'suspended') actx.resume();
}
window.addEventListener('pointerdown', resumeAudio, true);
window.addEventListener('keydown', resumeAudio, true);

// a reverb is made by playing the sound through a burst of noise that fades out
function impulse(ctx, seconds, decay) {
  const key = seconds + '-' + decay;
  if (irCache[key]) return irCache[key];
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
  }
  irCache[key] = buf;
  return buf;
}

// a waveshaper turns a plain function into a "bend" of the sound (this is how distortion is made)
function curveOf(fn) {
  const n = 2048;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = fn((i * 2) / (n - 1) - 1);
  return c;
}

// a short delay whose time wobbles up and down: this is what makes chorus, flanger and vibrato
function wobbleDelay(ctx, mk, base, depth, rate) {
  const delay = mk(ctx.createDelay(0.5));
  delay.delayTime.value = base;
  const osc = mk(ctx.createOscillator());
  osc.frequency.value = rate;
  const amount = mk(ctx.createGain());
  amount.gain.value = depth;
  osc.connect(amount);
  amount.connect(delay.delayTime);
  osc.start();
  return delay;
}

function buildChain(ctx, id) {
  const nodes = [];
  const mk = (n) => { nodes.push(n); return n; };
  const input = mk(ctx.createGain());
  const output = mk(ctx.createGain());
  let reset = null;           // some effects start again from the beginning each time a block starts

  if (id === 'reverb' || id === 'hall') {
    const conv = mk(ctx.createConvolver());
    conv.buffer = id === 'reverb' ? impulse(ctx, 1.4, 3) : impulse(ctx, 3.2, 2.2);
    const dry = mk(ctx.createGain());
    dry.gain.value = 0.75;
    const wet = mk(ctx.createGain());
    wet.gain.value = id === 'reverb' ? 0.55 : 0.7;
    input.connect(dry); dry.connect(output);
    input.connect(conv); conv.connect(wet); wet.connect(output);
  } else if (id === 'echo') {
    const delay = mk(ctx.createDelay(1.0));
    delay.delayTime.value = 0.35;
    const feedback = mk(ctx.createGain());
    feedback.gain.value = 0.45;
    const wet = mk(ctx.createGain());
    wet.gain.value = 0.6;
    input.connect(output);
    input.connect(delay); delay.connect(feedback); feedback.connect(delay);
    delay.connect(wet); wet.connect(output);
  } else if (id === 'muffled') {
    const lp = mk(ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    input.connect(lp); lp.connect(output);
  } else if (id === 'telephone') {
    const hp = mk(ctx.createBiquadFilter());
    hp.type = 'highpass';
    hp.frequency.value = 500;
    const lp = mk(ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.value = 3000;
    input.connect(hp); hp.connect(lp); lp.connect(output);
  } else if (id === 'bass' || id === 'bright') {
    const sh = mk(ctx.createBiquadFilter());
    sh.type = id === 'bass' ? 'lowshelf' : 'highshelf';
    sh.frequency.value = id === 'bass' ? 120 : 4000;
    sh.gain.value = id === 'bass' ? 9 : 8;
    input.connect(sh); sh.connect(output);
  } else if (id === 'radio') {
    const hp = mk(ctx.createBiquadFilter());
    hp.type = 'highpass'; hp.frequency.value = 400;
    const lp = mk(ctx.createBiquadFilter());
    lp.type = 'lowpass'; lp.frequency.value = 3400;
    const comp = mk(ctx.createDynamicsCompressor());
    comp.threshold.value = -28; comp.ratio.value = 6;
    const up = mk(ctx.createGain());
    up.gain.value = 1.6;
    input.connect(hp); hp.connect(lp); lp.connect(comp); comp.connect(up); up.connect(output);
  } else if (id === 'megaphone' || id === 'overdrive') {
    const hp = mk(ctx.createBiquadFilter());
    hp.type = 'highpass'; hp.frequency.value = id === 'megaphone' ? 450 : 20;
    const lp = mk(ctx.createBiquadFilter());
    lp.type = 'lowpass'; lp.frequency.value = id === 'megaphone' ? 3200 : 12000;
    const drive = mk(ctx.createGain());
    drive.gain.value = id === 'megaphone' ? 4 : 6;
    const shaper = mk(ctx.createWaveShaper());
    shaper.curve = curveOf((x) => 1.5 * x - 0.5 * x * x * x);   // rounds off the loud peaks (same curve as the export)
    const down = mk(ctx.createGain());
    down.gain.value = id === 'megaphone' ? 0.55 : 0.18;
    input.connect(hp); hp.connect(lp); lp.connect(drive); drive.connect(shaper); shaper.connect(down); down.connect(output);
  } else if (id === 'chorus' || id === 'flanger') {
    const wet = mk(ctx.createGain());
    wet.gain.value = id === 'chorus' ? 0.8 : 0.9;
    const d = id === 'chorus' ? wobbleDelay(ctx, mk, 0.028, 0.004, 0.8) : wobbleDelay(ctx, mk, 0.004, 0.003, 0.5);
    input.connect(output);
    input.connect(d); d.connect(wet); wet.connect(output);
    if (id === 'flanger') {
      const fb = mk(ctx.createGain());
      fb.gain.value = 0.5;
      d.connect(fb); fb.connect(d);
    }
  } else if (id === 'tremolo') {
    const g = mk(ctx.createGain());
    g.gain.value = 0.6;
    const osc = mk(ctx.createOscillator());
    osc.frequency.value = 7;
    const depth = mk(ctx.createGain());
    depth.gain.value = 0.4;
    osc.connect(depth); depth.connect(g.gain);
    osc.start();
    input.connect(g); g.connect(output);
  } else if (id === 'vibrato') {
    const d = wobbleDelay(ctx, mk, 0.004, 0.003, 6);
    input.connect(d); d.connect(output);
  } else if (id === 'underwater') {
    const lp = mk(ctx.createBiquadFilter());
    lp.type = 'lowpass'; lp.frequency.value = 700;
    const d = wobbleDelay(ctx, mk, 0.006, 0.0035, 4);
    const echo = mk(ctx.createDelay(0.5));
    echo.delayTime.value = 0.06;
    const fb = mk(ctx.createGain());
    fb.gain.value = 0.3;
    const wet = mk(ctx.createGain());
    wet.gain.value = 0.3;
    input.connect(lp); lp.connect(d); d.connect(output);
    d.connect(echo); echo.connect(fb); fb.connect(echo); echo.connect(wet); wet.connect(output);
  } else if (id === 'cave' || id === 'stadium' || id === 'ghost') {
    const conv = mk(ctx.createConvolver());
    conv.buffer = id === 'cave' ? impulse(ctx, 2.4, 1.6) : id === 'stadium' ? impulse(ctx, 4.0, 1.7) : impulse(ctx, 1.8, 2.5);
    const dry = mk(ctx.createGain());
    dry.gain.value = id === 'stadium' ? 0.55 : 0.6;
    const wet = mk(ctx.createGain());
    wet.gain.value = id === 'ghost' ? 0.6 : 0.85;
    let pre = input;
    if (id === 'cave') {
      const dark = mk(ctx.createBiquadFilter());
      dark.type = 'lowpass'; dark.frequency.value = 6000;
      conv.connect(dark); dark.connect(wet);
    } else if (id === 'ghost') {
      const hp = mk(ctx.createBiquadFilter());
      hp.type = 'highpass'; hp.frequency.value = 300;
      const v = wobbleDelay(ctx, mk, 0.004, 0.0025, 3);
      input.connect(hp); hp.connect(v);
      pre = v;
      conv.connect(wet);
    } else {
      conv.connect(wet);
    }
    input.connect(dry); dry.connect(output);
    pre.connect(conv); wet.connect(output);
  } else if (id === 'robot') {
    const ring = mk(ctx.createGain());
    ring.gain.value = 0;
    const osc = mk(ctx.createOscillator());
    osc.frequency.value = 55;
    osc.connect(ring.gain);
    osc.start();
    input.connect(ring); ring.connect(output);
  } else if (id === 'lofi') {
    const hp = mk(ctx.createBiquadFilter());
    hp.type = 'highpass'; hp.frequency.value = 120;
    const lp = mk(ctx.createBiquadFilter());
    lp.type = 'lowpass'; lp.frequency.value = 4500;
    const crush = mk(ctx.createWaveShaper());
    crush.curve = curveOf((x) => Math.round(x * 64) / 64);
    input.connect(crush); crush.connect(hp); hp.connect(lp); lp.connect(output);
  } else if (id === 'electronic') {
    // 8-bit steps, a 220 Hz buzz in the loudness, a slow phaser (a short wobbling delay added to the dry sound)
    const crush = mk(ctx.createWaveShaper());
    crush.curve = curveOf((x) => Math.round(x * 128) / 128);
    const dull = mk(ctx.createBiquadFilter());
    dull.type = 'lowpass'; dull.frequency.value = 9000;
    const am = mk(ctx.createGain());
    am.gain.value = 0.72;
    const osc = mk(ctx.createOscillator());
    osc.frequency.value = 220;
    const depth = mk(ctx.createGain());
    depth.gain.value = 0.28;
    osc.connect(depth); depth.connect(am.gain);
    osc.start();
    const hp = mk(ctx.createBiquadFilter());
    hp.type = 'highpass'; hp.frequency.value = 100;
    const ph = wobbleDelay(ctx, mk, 0.003, 0.002, 0.5);
    const up = mk(ctx.createGain());
    up.gain.value = 1.7;
    input.connect(crush); crush.connect(dull); dull.connect(am); am.connect(hp);
    hp.connect(up);
    up.connect(output);
    hp.connect(ph); ph.connect(up);
  } else if (id === 'autotune') {
    // a fast tiny pitch wobble, a doubled voice, a bright top
    const hp = mk(ctx.createBiquadFilter());
    hp.type = 'highpass'; hp.frequency.value = 100;
    const wob = wobbleDelay(ctx, mk, 0.004, 0.003, 7);
    const dbl = wobbleDelay(ctx, mk, 0.04, 0.003, 0.3);
    const dblGain = mk(ctx.createGain());
    dblGain.gain.value = 0.5;
    const shelf = mk(ctx.createBiquadFilter());
    shelf.type = 'highshelf'; shelf.frequency.value = 4500; shelf.gain.value = 3;
    input.connect(hp); hp.connect(wob);
    wob.connect(shelf);
    wob.connect(dbl); dbl.connect(dblGain); dblGain.connect(shelf);
    shelf.connect(output);
  } else if (id === 'haas') {
    // the right side 22 ms later than the left: the sound feels wider (a mono sound is first copied to both sides)
    input.channelCount = 2;
    input.channelCountMode = 'explicit';
    const split = mk(ctx.createChannelSplitter(2));
    const merge = mk(ctx.createChannelMerger(2));
    const late = mk(ctx.createDelay(0.1));
    late.delayTime.value = 0.022;
    input.connect(split);
    split.connect(merge, 0, 0);
    split.connect(late, 1);
    late.connect(merge, 0, 1);
    merge.connect(output);
  } else if (id === 'gate') {
    // the sound is switched on and off 8 times a second, with soft edges (the same curve as the export)
    const g = mk(ctx.createGain());
    g.gain.value = 0;
    const osc = mk(ctx.createOscillator());
    osc.frequency.value = 8;
    const edge = mk(ctx.createWaveShaper());
    edge.curve = curveOf((x) => Math.max(0, Math.min(1, 2 * x + 0.6)));
    osc.connect(edge); edge.connect(g.gain);
    osc.start();
    input.connect(g); g.connect(output);
  } else if (id === 'bitcrush') {
    // fewer loudness steps (6 bits) and a duller top, like the export. (The export also repeats every 8th sample: that is harder to do live.)
    const crush = mk(ctx.createWaveShaper());
    crush.curve = curveOf((x) => Math.round(x * 32) / 32);
    const lp = mk(ctx.createBiquadFilter());
    lp.type = 'lowpass'; lp.frequency.value = 7000;
    input.connect(crush); crush.connect(lp); lp.connect(output);
  } else if (id === 'grit') {
    const hp = mk(ctx.createBiquadFilter());
    hp.type = 'highpass'; hp.frequency.value = 60;
    const drive = mk(ctx.createGain());
    drive.gain.value = 18;
    const shaper = mk(ctx.createWaveShaper());
    shaper.curve = curveOf((x) => { const v = Math.max(-1, Math.min(1, x + 0.2)); return 1.5 * v - 0.5 * v * v * v; });   // pushed off-centre, then rounded off
    const down = mk(ctx.createGain());
    down.gain.value = 0.12;
    input.connect(drive); drive.connect(shaper); shaper.connect(down); down.connect(hp); hp.connect(output);
  } else if (id === 'ringmod') {
    const ring = mk(ctx.createGain());
    ring.gain.value = 0;
    const osc = mk(ctx.createOscillator());
    osc.frequency.value = 320;
    osc.connect(ring.gain);
    osc.start();
    const up = mk(ctx.createGain());
    up.gain.value = 1.6;
    input.connect(ring); ring.connect(up); up.connect(output);
  } else if (id === 'autowah') {
    // a band-pass filter whose middle swings between 450 and 2100 Hz, 1.5 times a second
    const bp = mk(ctx.createBiquadFilter());
    bp.type = 'bandpass';
    bp.frequency.value = 1275;
    bp.Q.value = 5.5;
    const osc = mk(ctx.createOscillator());
    osc.frequency.value = 1.5;
    const depth = mk(ctx.createGain());
    depth.gain.value = 825;
    osc.connect(depth); depth.connect(bp.frequency);
    osc.start();
    const up = mk(ctx.createGain());
    up.gain.value = 3;
    input.connect(bp); bp.connect(up); up.connect(output);
  } else if (id === 'doppler') {
    // a real doppler: the sound goes through a delay whose time slides back and forth (the pitch goes up while the delay gets shorter,
    // down while it gets longer) and swells and fades once every 3 seconds. It starts again at the start of each block.
    const delay = mk(ctx.createDelay(0.5));
    delay.delayTime.value = 0.12;
    const swing = mk(ctx.createGain());
    swing.gain.value = -0.1;
    swing.connect(delay.delayTime);
    const swell = mk(ctx.createGain());
    swell.gain.value = 0.55;
    const swellDepth = mk(ctx.createGain());
    swellDepth.gain.value = 0.45;
    swellDepth.connect(swell.gain);
    let lfos = [];
    reset = () => {
      lfos.forEach((o) => { try { o.stop(); o.disconnect(); } catch (e) { /* already stopped */ } });
      const a = mk(ctx.createOscillator());
      a.frequency.value = 1 / 3;
      a.connect(swing);
      const b = mk(ctx.createOscillator());
      b.frequency.value = 1 / 3;
      b.connect(swellDepth);
      a.start(); b.start();
      lfos = [a, b];
    };
    reset();
    input.connect(delay); delay.connect(swell); swell.connect(output);
  } else if (id === 'grain') {
    // keeps the first 0.14 s after the block starts and repeats it: two copies, half a grain apart, each faded in and out
    const G = Math.round(ctx.sampleRate * 0.14);
    const H = G >> 1;
    const recL = new Float32Array(G);
    const recR = new Float32Array(G);
    const win = new Float32Array(G);
    for (let i = 0; i < G; i++) { const w = Math.sin(Math.PI * i / G); win[i] = w * w; }
    let pos = 0;
    const sp = mk(ctx.createScriptProcessor(2048, 2, 2));
    sp.onaudioprocess = (e) => {
      const inL = e.inputBuffer.getChannelData(0);
      const inR = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : inL;
      const outL = e.outputBuffer.getChannelData(0);
      const outR = e.outputBuffer.getChannelData(1);
      for (let n = 0; n < inL.length; n++) {
        const i = pos % G;
        if (pos < G) { recL[i] = inL[n]; recR[i] = inR[n]; }        // the first grain is recorded while it plays
        let l = recL[i] * win[i];
        let r = recR[i] * win[i];
        const back = pos - H;
        if (back >= 0) { const j = back % G; l += recL[j] * win[j]; r += recR[j] * win[j]; }
        outL[n] = l;
        outR[n] = r;
        pos++;
      }
    };
    reset = () => { pos = 0; };
    input.connect(sp); sp.connect(output);
  } else if (id === 'revswell') {
    // a tail that swells up (a reverb whose echoes get louder). The export does the real reverse reverb, where the swell comes BEFORE each sound.
    const conv = mk(ctx.createConvolver());
    const len = Math.floor(ctx.sampleRate * 1.5);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(i / len, 2.2) * 0.6;
    }
    conv.buffer = buf;
    const dry = mk(ctx.createGain());
    dry.gain.value = 0.8;
    const wet = mk(ctx.createGain());
    wet.gain.value = 0.7;
    input.connect(dry); dry.connect(output);
    input.connect(conv); conv.connect(wet); wet.connect(output);
  } else {
    input.connect(output);
  }
  return { input, output, nodes, reset };
}

// ---- timed sound effects ----
// Every slot ends in ONE shared bus. The bus has a plain path plus one path per sound effect. While a sound
// effect block is playing, setSfxLevels() fades that effect's path in and the plain path out.
let master = null;
let masterVol = 1;           // the preview volume (0 to 1). It does not change your exported video.

function getMaster() {
  const ctx = getAudioCtx();
  if (!ctx) return null;
  if (master) return master;
  const input = ctx.createGain();
  const out = ctx.createGain();
  out.gain.value = masterVol;
  const bypass = ctx.createGain();
  const fade = ctx.createGain();   // the start / end fades of the whole video
  input.connect(bypass);
  bypass.connect(fade);
  fade.connect(out);
  out.connect(ctx.destination);
  const lanes = {};
  AUDIO_FX.forEach((f) => {
    if (f.id === 'none') return;
    const chain = buildChain(ctx, f.id);
    const level = ctx.createGain();
    level.gain.value = 0;
    chain.output.connect(level);
    level.connect(fade);
    lanes[f.id] = { chain, level, on: false, target: 0, pending: null };
  });
  master = { ctx, input, bypass, lanes, out, fade };
  return master;
}

// 1 = normal, 0 = silent (used for the fade at the start and end of the whole video)
function setFadeGain(v) {
  const m = getMaster();
  if (!m) return;
  if (Math.abs(v - (m.lastFade === undefined ? -1 : m.lastFade)) < 0.002) return;
  m.lastFade = v;
  m.fade.gain.setTargetAtTime(v, m.ctx.currentTime, 0.02);
}

function setMasterVolume(v) {
  masterVol = Math.max(0, Math.min(1, v));
  const m = getMaster();
  if (m) m.out.gain.setTargetAtTime(masterVol, m.ctx.currentTime, 0.02);
}

// levels = { reverb: 0.7, echo: 0.2 ... } (0 to 1, missing = 0)
function setSfxLevels(levels) {
  const m = getMaster();
  if (!m) return;
  const ids = Object.keys(m.lanes);
  let sum = 0;
  ids.forEach((id) => { sum += levels[id] || 0; });
  const norm = sum > 1 ? 1 / sum : 1;
  const t = m.ctx.currentTime;
  const bp = Math.max(0, 1 - sum);
  if (Math.abs(bp - (m.lastBypass === undefined ? -1 : m.lastBypass)) > 0.002) {
    m.bypass.gain.setTargetAtTime(bp, t, 0.02);
    m.lastBypass = bp;
  }
  ids.forEach((id) => {
    const lane = m.lanes[id];
    const v = (levels[id] || 0) * norm;
    lane.target = v;
    if (v > 0.001 && !lane.on) { m.input.connect(lane.chain.input); lane.on = true; if (lane.chain.reset) lane.chain.reset(); }
    if (Math.abs(v - (lane.last === undefined ? -1 : lane.last)) > 0.002) {
      lane.level.gain.setTargetAtTime(v, t, 0.02);
      lane.last = v;
    }
    // an effect that is switched off stops using the computer (a moment later, so it does not click)
    if (v <= 0.001 && lane.on && !lane.pending) {
      lane.pending = setTimeout(() => {
        lane.pending = null;
        if (lane.target <= 0.001 && lane.on) {
          try { m.input.disconnect(lane.chain.input); } catch (e) { /* already disconnected */ }
          lane.on = false;
        }
      }, 200);
    }
  });
}

// ---- pitch (higher / lower without changing the speed) ----
// Done by Signalsmith Stretch (SignalsmithStretch.js, a small open-source library with its own sound engine inside).
// It is loaded the first time something gets a pitch. Until it has loaded (a moment), or if it cannot load, the sound
// plays without the pitch in the preview. The export does the pitch with FFmpeg either way.
const STRETCH_FILE = 'SignalsmithStretch.js';
let pitchState = 'idle';       // idle | loading | ready | failed
function ensurePitch() {
  if (pitchState !== 'idle') return;
  const ctx = getAudioCtx();
  if (!ctx || !ctx.audioWorklet) { pitchState = 'failed'; return; }
  pitchState = 'loading';
  const fail = (e) => {
    pitchState = 'failed';
    console.warn('The preview pitch shifter could not load. The export still has the pitch.', e);
  };
  const tag = document.createElement('script');
  tag.src = STRETCH_FILE;
  tag.onload = () => {
    if (typeof SignalsmithStretch !== 'function') return fail(new Error('SignalsmithStretch is missing'));
    // the sound engine is loaded from the file itself (a blob address would be blocked by the page's security rules)
    SignalsmithStretch.moduleUrl = STRETCH_FILE;
    pitchState = 'ready';
    slotList.forEach(wireSlot);                      // the sounds that already want a pitch get it now
  };
  tag.onerror = () => fail(new Error('could not load ' + STRETCH_FILE));
  document.head.appendChild(tag);
}
// 'ready', 'loading' or 'failed': the editor shows a note next to the Pitch slider when it failed
function pitchPreviewState() { return pitchState; }

// ---- slots ----
// a "slot" = one sound source wired through its own pitch / tone / effect chain and volume knob
const slotList = [];

function makeSlot(el) {
  const ctx = getAudioCtx();
  if (!ctx) return null;
  try {
    const src = ctx.createMediaElementSource(el);
    const gain = ctx.createGain();
    const bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 120;
    bass.gain.value = 0;
    const treble = ctx.createBiquadFilter();
    treble.type = 'highshelf';
    treble.frequency.value = 4000;
    treble.gain.value = 0;
    const m = getMaster();
    gain.connect(m ? m.input : ctx.destination);
    const slot = { src, gain, bass, treble, pitchNode: null, pitchPending: false, pitch: 0, pitchWired: false, chain: null, id: null };
    slotList.push(slot);
    setSlotFx(slot, 'none');
    return slot;
  } catch (e) {
    console.error(e);
    return null;
  }
}

// connects: source -> (pitch) -> bass -> treble -> effect chain. (The effect chain's end is already joined to the volume.)
function wireSlot(slot) {
  const ctx = getAudioCtx();
  if (!slot || !slot.chain || !ctx) return;
  const wantPitch = Math.abs(slot.pitch) > 0.01 && pitchState === 'ready';
  if (wantPitch && !slot.pitchNode) {
    // making the pitch node takes a moment (it is asynchronous). When it is there, this function runs again.
    if (!slot.pitchPending) {
      slot.pitchPending = true;
      SignalsmithStretch(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] })
        .then(async (node) => {
          // a 60 ms block: about 60 ms of delay, no doubled hits (120 ms would be the library's default, too late for the picture)
          await node.configure({ blockMs: 60, intervalMs: 15 });
          slot.pitchNode = node;
          slot.pitchPending = false;
          wireSlot(slot);
        })
        .catch((e) => {
          slot.pitchPending = false;
          pitchState = 'failed';
          console.warn('The preview pitch shifter could not start.', e);
        });
    }
  }
  const withPitch = wantPitch && !!slot.pitchNode;
  [slot.src, slot.pitchNode, slot.bass, slot.treble].forEach((n) => { if (n) { try { n.disconnect(); } catch (e) { /* nothing was joined */ } } });
  let last = slot.src;
  if (withPitch) {
    slot.pitchNode.schedule({ active: true, semitones: slot.pitch, rate: 1 });
    last.connect(slot.pitchNode);
    last = slot.pitchNode;
  } else if (slot.pitchNode) {
    slot.pitchNode.schedule({ active: false });      // a pitch that is off stops using the computer
  }
  last.connect(slot.bass);
  slot.bass.connect(slot.treble);
  slot.treble.connect(slot.chain.input);
  slot.pitchWired = withPitch;
}

function setSlotFx(slot, id) {
  if (!slot || slot.id === id) return;
  const ctx = getAudioCtx();
  if (slot.chain) {
    slot.src.disconnect();
    slot.chain.nodes.forEach((n) => { try { n.disconnect(); } catch (e) { /* ignore */ } });
  }
  slot.chain = buildChain(ctx, id);
  slot.chain.output.connect(slot.gain);
  slot.id = id;
  wireSlot(slot);
}

// v = anything with pitch (semitones, -12 to 12), bass and treble (dB, -12 to 12). Missing = 0.
function setSlotVoice(slot, v) {
  if (!slot) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  const num = (x, lim) => Math.max(-lim, Math.min(lim, Number(x) || 0));
  const t = ctx.currentTime;
  slot.bass.gain.setTargetAtTime(num(v && v.bass, 12), t, 0.02);
  slot.treble.gain.setTargetAtTime(num(v && v.treble, 12), t, 0.02);
  slot.pitch = num(v && v.pitch, 12);
  if (Math.abs(slot.pitch) > 0.01) ensurePitch();
  const want = Math.abs(slot.pitch) > 0.01 && pitchState === 'ready';
  if (want !== slot.pitchWired) wireSlot(slot);
  else if (slot.pitchNode && slot.pitchWired) slot.pitchNode.schedule({ active: true, semitones: slot.pitch, rate: 1 });
}
