const { app, BrowserWindow, ipcMain, dialog, shell, protocol, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
// when the app is packaged, ffmpeg.exe is unpacked next to app.asar (this does nothing while testing with npx electron)
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path.replace('app.asar', 'app.asar.unpacked');
const encode = require('./encode');

// ---- the vision engine ----
// The MediaPipe engine and its models live in the "vendor" folder. The page reads them through arsis-vendor://v/...
// (a normal file:// address cannot be loaded as a module or fetched, this one can). Nothing outside "vendor" is reachable.
protocol.registerSchemesAsPrivileged([
  { scheme: 'arsis-vendor', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }
]);
const VENDOR_DIR = path.join(__dirname, 'vendor');
const VENDOR_MIME = {
  '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm',
  '.json': 'application/json', '.tflite': 'application/octet-stream', '.task': 'application/octet-stream'
};

function serveVendor(request) {
  const refuse = (status) => new Response(status === 404 ? 'Not found' : 'Forbidden', { status });
  try {
    const rel = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, '');
    const file = path.resolve(VENDOR_DIR, rel);
    if (!file.startsWith(VENDOR_DIR + path.sep)) return Promise.resolve(refuse(403));
    return fs.promises.readFile(file).then(
      (data) => new Response(data, {
        headers: {
          'Content-Type': VENDOR_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Access-Control-Allow-Origin': '*'
        }
      }),
      () => refuse(404)
    );
  } catch (e) {
    return Promise.resolve(refuse(404));
  }
}

// ---- the launch intro ----
// The intro is its own small see-through window (splash.html), drawn by its own process. That way the app loading behind it
// (which keeps the page busy for a moment) can never make the picture show up late. The app window opens hidden, loads in the
// background, and is shown once (a) the intro has been up for INTRO_HOLD_MS and (b) the app has drawn its first picture.
// Then the intro fades away on top of the app, and its window closes.
const INTRO_HOLD_MS = 2000;       // the R has finished flipping at 1.3 s; the intro stays at least this long

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 920,
    minWidth: 1000,
    minHeight: 760,
    backgroundColor: '#08080a',
    title: 'Arsis Studio',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#08080a', symbolColor: '#d4d5db', height: 56 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  let appLoaded = false;
  const loadApp = () => {
    if (appLoaded) return;
    appLoaded = true;
    win.loadFile(path.join(__dirname, 'index.html'));
  };

  // the intro window: exactly on top of where the app window will open
  let splash = null;
  try {
    splash = new BrowserWindow({
      ...win.getBounds(),
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      show: false,
      title: 'Arsis Studio',
      webPreferences: {
        preload: path.join(__dirname, 'splash-preload.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });
  } catch (e) {
    splash = null;                   // no intro window: the app just opens
  }

  let appReady = false;              // the app window has drawn its first picture
  let holdDone = false;              // the intro has been up long enough (or was skipped)
  let quick = false;                 // skipped with a click or a key: fade away fast
  let leaving = false;

  const closeSplash = () => { if (splash && !splash.isDestroyed()) splash.close(); };
  const reveal = () => {
    if (leaving || !appReady || !holdDone || win.isDestroyed()) return;
    leaving = true;
    win.show();
    if (!splash || splash.isDestroyed()) return;
    splash.setIgnoreMouseEvents(true);                         // the app can be used while the intro fades
    splash.webContents.send('intro:leave', quick);
    setTimeout(closeSplash, quick ? 450 : 1000);
  };

  win.once('ready-to-show', () => { appReady = true; reveal(); });
  setTimeout(() => { appReady = true; reveal(); }, 12000);     // safety: never stay hidden

  if (!splash) { holdDone = true; loadApp(); return; }

  splash.webContents.ipc.once('intro:ready', () => {           // the intro page has its picture ready
    if (splash.isDestroyed()) return;
    splash.show();
    splash.webContents.send('intro:start');
    loadApp();                                                  // the app starts loading only now, so it cannot slow the intro's first moment
    setTimeout(() => { holdDone = true; reveal(); }, INTRO_HOLD_MS);
  });
  splash.webContents.ipc.on('intro:skip', () => { quick = true; holdDone = true; reveal(); });
  splash.on('closed', () => { quick = true; holdDone = true; loadApp(); reveal(); });
  setTimeout(() => {                                            // safety: the intro never got ready, so drop it
    if (!appLoaded) { holdDone = true; loadApp(); closeSplash(); }
  }, 4000);

  splash.loadFile(path.join(__dirname, 'splash.html'));
}

app.whenReady().then(() => {
  protocol.handle('arsis-vendor', serveVendor);
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  cleanTempAudio();
  if (job && !job.closed) job.proc.kill();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------------------------------------------------------------
// EXPORT
// How it works:
//   1) the app window draws every frame (with the effects) and sends it here as raw pixels
//   2) we push those pixels into FFmpeg, which builds the MP4
//   3) FFmpeg also builds the sound: your clips (cut, sped up or slowed down, with sound effects)
//      mixed together with the audio overlays
// ---------------------------------------------------------------

let job = null; // the export that is running right now (only one at a time)

// the sound effects, written the way FFmpeg understands them
// distortion: the sound is pushed harder (g), bent by a smooth curve that rounds off the loud peaks, and brought
// back down (lvl) so it does not get louder than the original. Same curve as the preview.
const softClip = (ch, g, lvl) => {
  const v = `clip(val(${ch})*${g}\\,-1\\,1)`;
  return `(1.5*${v}-0.5*${v}*${v}*${v})*${lvl}`;
};

// ---- the newer sound effects ----
// a comma inside an expression has to be written \, for FFmpeg (that is what the JS string '\\,' is), and a semicolon \;
const cm = '\\,';
const gateOpen = `clip(2*sin(2*PI*8*t)+0.6${cm}0${cm}1)`;                       // rhythmic gate: 8 pulses a second, with soft edges
const gritClip = (ch) => {                                                        // grit: pushed very hard, a little off-centre, then rounded off
  const v = `clip(val(${ch})*18+0.2${cm}-1${cm}1)`;
  return `(1.5*${v}-0.5*${v}*${v}*${v})*0.12`;
};
// auto-wah: a band-pass filter (a "state variable filter") whose centre swings between 450 and 2100 Hz, 1.5 times a second
const wahCentre = '(450+1650*(0.5+0.5*sin(2*PI*1.5*t)))';
const wahChannel = (ch) => `st(2${cm}2*sin(PI*${wahCentre}/44100))\\;st(0${cm}ld(0)+ld(2)*ld(1))\\;st(3${cm}val(${ch})-ld(0)-0.18*ld(1))\\;st(1${cm}ld(1)+ld(2)*ld(3))\\;ld(1)*2.2`;

const AUDIO_FX = {
  none: '',
  reverb: 'aecho=0.8:0.85:40|70|120:0.35|0.25|0.18',
  hall: 'aecho=0.8:0.88:80|160|300|450:0.45|0.35|0.25|0.18',
  echo: 'aecho=0.8:0.9:350:0.5',
  muffled: 'lowpass=f=500',
  telephone: 'highpass=f=500,lowpass=f=3000',
  bass: 'bass=g=9:f=120',
  bright: 'treble=g=8:f=4000',
  radio: 'highpass=f=400,lowpass=f=3400,acompressor=threshold=0.08:ratio=6:attack=5:release=60:makeup=2',
  megaphone: 'highpass=f=450,lowpass=f=3200,aeval=' + softClip(0, 4, 0.55) + '|' + softClip(1, 4, 0.55),
  overdrive: 'aeval=' + softClip(0, 6, 0.18) + '|' + softClip(1, 6, 0.18),
  chorus: 'chorus=0.7:0.9:55:0.4:0.25:2',
  flanger: 'flanger=delay=5:depth=4:speed=0.5',
  tremolo: 'tremolo=f=7:d=0.8',
  vibrato: 'vibrato=f=6:d=0.5',
  underwater: 'lowpass=f=700,vibrato=f=4:d=0.35,aecho=0.8:0.8:60:0.3',
  cave: 'aecho=0.8:0.9:180|360|540:0.5|0.35|0.22,lowpass=f=6000',
  stadium: 'aecho=0.8:0.9:120|240|480|720:0.5|0.4|0.3|0.2',
  robot: 'aeval=val(0)*sin(2*PI*55*t)|val(1)*sin(2*PI*55*t)',
  lofi: 'acrusher=bits=8:mode=lin:mix=0.9,lowpass=f=4500,highpass=f=120',
  ghost: 'highpass=f=300,vibrato=f=3:d=0.4,aecho=0.8:0.88:70|140|250:0.5|0.4|0.3',
  // the newer ones
  haas: 'aformat=channel_layouts=stereo,adelay=0|22',                             // one side 22 ms later: the sound feels wider
  gate: `aformat=channel_layouts=stereo,aeval=val(0)*${gateOpen}|val(1)*${gateOpen}`,
  bitcrush: 'acrusher=bits=6:mode=lin:samples=8:aa=0:mix=1',
  grit: `aformat=channel_layouts=stereo,aeval=${gritClip(0)}|${gritClip(1)},highpass=f=60`,
  ringmod: 'aformat=channel_layouts=stereo,aeval=val(0)*sin(2*PI*320*t)|val(1)*sin(2*PI*320*t),volume=1.6',
  autowah: `aformat=channel_layouts=stereo,aeval=${wahChannel(0)}|${wahChannel(1)}`,
  // reverse reverb: the echoes come BEFORE each sound and swell up into it. (reverse, add echoes, reverse back, cut the 0.48 s the echoes added)
  revswell: 'areverse,aecho=0.8:0.88:60|120|200|320|480:0.6|0.5|0.4|0.3|0.2,areverse,asetpts=N/SR/TB,atrim=start=0.48,asetpts=PTS-STARTPTS',
  // electronic: crunchy 8-bit steps, a 220 Hz buzz in the loudness, a slow phaser
  electronic: 'aformat=channel_layouts=stereo,acrusher=bits=8:mode=lin:samples=3:aa=1:mix=0.8,aeval=val(0)*(0.72+0.28*sin(2*PI*220*t))|val(1)*(0.72+0.28*sin(2*PI*220*t)),aphaser=in_gain=0.7:out_gain=0.8:delay=3:decay=0.4:speed=0.5,highpass=f=100,volume=1.7',
  // auto-tune: the hard, robotic, doubled vocal sound (fast tiny pitch wobble, a doubled voice, a bright top). It does not snap to a musical key.
  autotune: 'aformat=channel_layouts=stereo,highpass=f=100,vibrato=f=7:d=0.25,chorus=0.7:0.9:38|55:0.4|0.3:0.25|0.4:0.3|0.2,treble=g=3:f=4500',
  // these two are built for each block in addSfxToGraph (they need to know where the block starts and ends)
  doppler: '',
  grain: ''
};

const n3 = (v) => Number(v).toFixed(3);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

// FFmpeg can only change speed by 0.5x to 2x per step, so bigger changes are chained
// pitch (semitones), bass and treble (dB) as FFmpeg filters. The same numbers drive the preview in audio.js.
//   pitch: the sound is played at a different sample rate (higher / lower AND faster / slower), turned back to 44100,
//          then atempo puts the length back. The result is a different pitch at the same speed.
//   bass / treble: shelf filters (the same shape as the preview), at 120 Hz and 4000 Hz.
function voiceFilters(v) {
  const f = [];
  const lim = (x) => Math.max(-12, Math.min(12, isNum(x) ? x : 0));
  const pitch = lim(v.pitch);
  const bass = lim(v.bass);
  const treble = lim(v.treble);
  if (Math.abs(pitch) > 0.01) {
    const rate = Math.round(44100 * Math.pow(2, pitch / 12));
    const tempo = Math.max(0.5, Math.min(2, 44100 / rate));
    f.push('aresample=44100', `asetrate=${rate}`, 'aresample=44100', `atempo=${tempo.toFixed(5)}`);
  }
  if (Math.abs(bass) > 0.01) f.push(`bass=g=${n3(bass)}:f=120:t=s:w=1`);
  if (Math.abs(treble) > 0.01) f.push(`treble=g=${n3(treble)}:f=4000:t=s:w=1`);
  return f;
}

function atempoChain(speed) {
  const parts = [];
  let s = speed;
  while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; }
  while (s > 2) { parts.push('atempo=2'); s /= 2; }
  if (Math.abs(s - 1) > 0.001) parts.push('atempo=' + s.toFixed(4));
  return parts;
}

// does FFmpeg start at all? (Windows refuses to run a file it thinks is infected. The app used to fail without a word)
function ffmpegCheck() {
  return new Promise((resolve) => {
    let p;
    try {
      p = spawn(ffmpegPath, ['-version']);
    } catch (e) {
      return resolve({ ok: false, why: e });
    }
    let out = '';
    p.stdout.on('data', (d) => { out += d.toString(); });
    p.on('error', (e) => resolve({ ok: false, why: e }));
    p.on('close', (code) => resolve(code === 0 && /ffmpeg version/i.test(out) ? { ok: true } : { ok: false, why: new Error('FFmpeg stopped with code ' + code) }));
  });
}

// the message the person sees when FFmpeg cannot start
function ffmpegProblem(why) {
  const code = why && why.code ? ' (' + why.code + ')' : '';
  return 'FFmpeg could not start' + code + '. On this computer that usually means Windows blocked ffmpeg.exe because it thinks the file is infected.\n\n' +
    'Fix: close Arsis Studio, double-click restore-ffmpeg.bat in the Arsis Studio folder, then start the app and export again.\n\n' +
    'The file: ' + ffmpegPath;
}

// asks FFmpeg to describe the file, then looks for an "Audio:" line
function hasAudio(file) {
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-i', file]);
    let text = '';
    p.stderr.on('data', (d) => { text += d.toString(); });
    p.on('close', () => resolve(/Stream #.*Audio:/.test(text)));
    p.on('error', () => resolve(false));
  });
}

// timed sound effects: for each one the sound is split in two, one copy gets the effect, and a
// volume curve crosses between the plain copy and the effect copy (eased in and out like the preview)
//SFXGRAPH-START
const FADE_CURVES = ['smooth', 'linear', 'snappy', 'build', 'pop', 'stutter'];

function curveExpr(id, X) {
  switch (id) {
    case 'linear': return X;
    case 'snappy': return `(1-pow(1-${X},3))`;
    case 'build': return `(${X}*${X}*${X})`;
    case 'pop': return `(1+2.70158*pow(${X}-1,3)+1.70158*pow(${X}-1,2))`;
    case 'stutter': return `(floor(${X}*5)/5)`;
    default: return `(${X}*${X}*(3-2*${X}))`;
  }
}

function sfxEnvelope(x) {
  const S = n3(x.start);
  const E = n3(x.end);
  const parts = [];
  if (x.fadeIn > 0.001) parts.push(`(t-${S})/${n3(x.fadeIn)}`);
  if (x.fadeOut > 0.001) parts.push(`(${E}-t)/${n3(x.fadeOut)}`);
  const ramp = parts.length === 0 ? '1' : parts.length === 1 ? parts[0] : `min(${parts[0]},${parts[1]})`;
  const X = `clip(${ramp},0,1)`;
  return `clip(${n3(x.amount)}*between(t,${S},${E})*${curveExpr(x.curve, X)},0,1)`;
}

// DOPPLER PASS-BY. The block is cut into little pieces (a tenth of a second each). Every piece gets its own pitch and
// loudness: the pitch swings up and down by about 3 semitones and the sound swells and fades, once every 3 seconds, starting at the
// block's start. (FFmpeg cannot bend a pitch smoothly, so this is many small steps. The preview does it smoothly.)
const DOPPLER_PERIOD = 3;
const DOPPLER_SWING = 0.2094;      // how far the pitch goes from normal (0.2094 = about 3.3 semitones)
function dopplerGraph(graph, k, S, E) {
  const dur = Math.max(0.1, E - S);
  const w = Math.max(0.1, dur / 100);
  const count = Math.max(1, Math.floor(dur / w + 1e-6));      // the last piece takes what is left over
  const names = [];
  // every piece reads from its own copy of the sound (a label can only be used once)
  const outs = Array.from({ length: count }, (_, i) => `[sp${k}_${i}]`).join('');
  graph.push(`[sw${k}]${count > 1 ? 'asplit=' + count : 'anull'}${outs}`);
  for (let i = 0; i < count; i++) {
    const a = S + i * w;
    const len = i === count - 1 ? E - a : w;
    const mid = (i + 0.5) * w;
    const phase = (2 * Math.PI * mid) / DOPPLER_PERIOD;
    const ratio = 1 + DOPPLER_SWING * Math.cos(phase);
    const loud = 0.55 + 0.45 * Math.sin(phase);
    const rate = Math.round(44100 * ratio);
    const tempo = Math.max(0.5, Math.min(2, 44100 / rate));
    const fade = Math.min(0.006, len / 4);
    graph.push(`[sp${k}_${i}]atrim=start=${n3(a)}:end=${n3(a + len)},asetpts=PTS-STARTPTS,aresample=44100,asetrate=${rate},aresample=44100,atempo=${tempo.toFixed(5)},` +
      `apad=pad_len=5292,atrim=end=${n3(len)},asetpts=PTS-STARTPTS,volume=${n3(loud)},afade=t=in:d=${n3(fade)},afade=t=out:st=${n3(len - fade)}:d=${n3(fade)}[dp${k}_${i}]`);
    names.push(`[dp${k}_${i}]`);
  }
  return `${names.join('')}concat=n=${names.length}:v=0:a=1`;
}

// GRANULAR FREEZE. The first 0.14 s of the sound at the start of the block is kept and repeated for the whole block. Two copies,
// half a grain apart, each faded in and out (sin squared), add up to an even, sustained sound.
const GRAIN = 0.14;
function grainGraph(graph, k, S, E) {
  const size = Math.round(44100 * GRAIN);
  const half = GRAIN / 2;
  const win = (shift) => `pow(sin(PI*mod(t-${n3(shift)}${cm}${GRAIN})/${GRAIN})${cm}2)`;
  const w1 = win(0);
  const w2 = win(half);
  graph.push(`[sw${k}]atrim=start=${n3(S)}:duration=${GRAIN},asetpts=PTS-STARTPTS,aformat=sample_rates=44100:channel_layouts=stereo,aloop=loop=-1:size=${size}:start=0,` +
    `atrim=duration=${n3(E - S + 0.3)},asetpts=PTS-STARTPTS,asplit=2[ga${k}][gb${k}]`);
  graph.push(`[ga${k}]aeval=val(0)*${w1}|val(1)*${w1}[gaw${k}]`);
  graph.push(`[gb${k}]adelay=${Math.round(half * 1000)}|${Math.round(half * 1000)},aeval=val(0)*${w2}|val(1)*${w2}[gbw${k}]`);
  return `[gaw${k}][gbw${k}]amix=inputs=2:duration=longest:dropout_transition=0,volume=2`;
}

function addSfxToGraph(graph, label, sfx) {
  let cur = label;
  sfx.forEach((x, k) => {
    const env = sfxEnvelope(x);
    graph.push(`[${cur}]asplit=2[sd${k}][sw${k}]`);
    graph.push(`[sd${k}]volume='1-(${env})':eval=frame[sdv${k}]`);
    if (x.fx === 'doppler' || x.fx === 'grain') {
      // these two are made for the block only, then pushed to where the block starts
      const head = x.fx === 'doppler' ? dopplerGraph(graph, k, x.start, x.end) : grainGraph(graph, k, x.start, x.end);
      const ms = Math.max(0, Math.round(x.start * 1000));
      // apad: after the block the effect copy goes on as silence, so the plain sound is mixed at the same level as before and after
      graph.push(`${head},adelay=${ms}|${ms},volume='${env}':eval=frame,apad[swv${k}]`);
    } else {
      graph.push(`[sw${k}]${AUDIO_FX[x.fx]},volume='${env}':eval=frame[swv${k}]`);
    }
    // (the reverse swell only produces its sound once it has seen the whole stream, so the mix has to wait for it: 'longest')
    graph.push(`[sdv${k}][swv${k}]amix=inputs=2:duration=${x.fx === 'revswell' ? 'longest' : 'first'}:dropout_transition=0,volume=2[sx${k}]`);
    cur = `sx${k}`;
  });
  return cur;
}
//SFXGRAPH-END

function checkOptions(o) {
  if (!o || !isNum(o.width) || !isNum(o.height) || !isNum(o.fps) || !isNum(o.duration)) return 'Bad export settings';
  if (o.width < 16 || o.height < 16 || o.width > 8192 || o.height > 8192 || o.width % 2 || o.height % 2) return 'The video size is not valid';
  if (o.fps < 1 || o.fps > 120) return 'The frame rate is not valid';
  if (o.quality !== undefined && typeof o.quality !== 'string') return 'Bad quality setting';
  if (!Array.isArray(o.clips) || o.clips.length === 0 || o.clips.length > 500) return 'Bad clip list';
  if (!Array.isArray(o.sources) || o.sources.length === 0 || o.sources.length > 100) return 'Bad source list';
  const sourcesOk = o.sources.every((s) => s && (s.path === null || typeof s.path === 'string'));
  if (!sourcesOk) return 'Bad source settings';
  const clipsOk = o.clips.every((c) =>
    Number.isInteger(c.si) && c.si >= 0 && c.si < o.sources.length &&
    isNum(c.start) && isNum(c.end) && isNum(c.speed) && c.speed > 0 &&
    (c.segments === undefined || (isNum(c.total) && Array.isArray(c.segments) && c.segments.length <= 80 && c.segments.every((g) => isNum(g.start) && isNum(g.end) && isNum(g.speed) && g.speed > 0))) && isNum(c.volume) && isNum(c.xfade) && c.xfade >= 0 &&
    (c.fin === undefined || isNum(c.fin)) && (c.fout === undefined || isNum(c.fout)) &&
    (c.pitch === undefined || isNum(c.pitch)) && (c.bass === undefined || isNum(c.bass)) && (c.treble === undefined || isNum(c.treble)) &&
    Object.prototype.hasOwnProperty.call(AUDIO_FX, c.afx));
  if (!clipsOk) return 'Bad clip settings';
  const overlays = Array.isArray(o.overlays) ? o.overlays : [];
  if (overlays.length > 20) return 'Too many audio overlays';
  const overlaysOk = overlays.every((a) =>
    typeof a.path === 'string' && a.path.length > 0 &&
    isNum(a.srcStart) && isNum(a.srcEnd) && isNum(a.start) && isNum(a.volume) && isNum(a.fade) &&
    (a.fadeIn === undefined || isNum(a.fadeIn)) && (a.fadeOut === undefined || isNum(a.fadeOut)) &&
    (a.pitch === undefined || isNum(a.pitch)) && (a.bass === undefined || isNum(a.bass)) && (a.treble === undefined || isNum(a.treble)) &&
    Object.prototype.hasOwnProperty.call(AUDIO_FX, a.afx));
  if (!overlaysOk) return 'Bad audio overlay settings';
  const sfx = Array.isArray(o.sfx) ? o.sfx : [];
  if (sfx.length > 30) return 'Too many sound effects';
  const sfxOk = sfx.every((x) =>
    typeof x.fx === 'string' && x.fx !== 'none' && Object.prototype.hasOwnProperty.call(AUDIO_FX, x.fx) &&
    isNum(x.start) && isNum(x.end) && x.end > x.start && isNum(x.amount) && x.amount >= 0 && isNum(x.fadeIn) && isNum(x.fadeOut) &&
    (x.curve === undefined || FADE_CURVES.includes(x.curve)));
  if (!sfxOk) return 'Bad sound effect settings';
  return null;
}

// how loud a part of a video is (in LUFS), so the renderer can match the volume of different clips
// the frame rate of a video (used to blend frames for smooth slow-motion when exporting)
ipcMain.handle('media:fps', (event, p) => new Promise((resolve) => {
  if (typeof p !== 'string') return resolve(0);
  const pr = spawn(ffmpegPath, ['-hide_banner', '-i', p]);
  let t = '';
  pr.stderr.on('data', (d) => { t += d.toString(); });
  pr.on('error', () => resolve(0));
  pr.on('close', () => {
    const mm = t.match(/Video:[^\n]*?(\d+(?:\.\d+)?)\s*fps/);
    resolve(mm ? parseFloat(mm[1]) : 0);
  });
}));

ipcMain.handle('audio:loudness', (event, req) => new Promise((resolve) => {
  if (!req || typeof req.path !== 'string' || !isNum(req.start) || !isNum(req.dur)) return resolve({ ok: false });
  const args = ['-hide_banner', '-nostats', '-ss', String(Math.max(0, req.start)), '-t', String(Math.max(0.1, req.dur)), '-i', req.path, '-vn',
    '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'];
  const p = spawn(ffmpegPath, args);
  let err = '';
  p.stderr.on('data', (d) => { err += d.toString(); });
  p.on('error', () => resolve({ ok: false }));
  p.on('close', () => {
    const j = err.match(/\{[^{}]*"input_i"[^{}]*\}/);
    if (!j) return resolve({ ok: false });
    try {
      const v = parseFloat(JSON.parse(j[0]).input_i);
      resolve(isFinite(v) ? { ok: true, lufs: v } : { ok: false });
    } catch (e) { resolve({ ok: false }); }
  });
}));

ipcMain.handle('export:start', async (event, opts) => {
  try {
    return await startExport(event, opts);
  } catch (e) {
    // anything that goes wrong while starting is shown in the app, it must never fail without a word
    return { error: /spawn|EACCES|EPERM|UNKNOWN|ENOENT/.test(String(e && (e.code || e.message))) ? ffmpegProblem(e) : 'The export could not start: ' + (e && e.message ? e.message : e) };
  }
});

async function startExport(event, opts) {
  if (job && !job.closed) return { error: 'An export is already running' };

  const check = await ffmpegCheck();
  if (!check.ok) return { error: ffmpegProblem(check.why) };

  const problem = checkOptions(opts);
  if (problem) return { error: problem };

  const { width, height, fps, duration, clips, sources } = opts;
  const overlays = Array.isArray(opts.overlays) ? opts.overlays : [];
  const sfxList = Array.isArray(opts.sfx) ? opts.sfx : [];

  const win = BrowserWindow.fromWebContents(event.sender);
  const pick = await dialog.showSaveDialog(win, {
    title: 'Export video',
    defaultPath: path.join(app.getPath('videos'), 'arsis-export.mp4'),
    filters: [{ name: 'MP4 video', extensions: ['mp4'] }]
  });
  if (pick.canceled || !pick.filePath) return { canceled: true };

  // which of the video files have sound? (a file without sound gets silence for its clips)
  const srcInfo = [];
  for (const sr of sources) {
    const audio = typeof sr.path === 'string' && sr.path ? await hasAudio(sr.path) : false;
    srcInfo.push({ path: sr.path, audio, input: -1 });
  }
  const anyClipAudio = srcInfo.some((sr) => sr.audio);

  // input 0 = the raw frames coming from the app window
  const args = [
    '-y',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', 'pipe:0'
  ];
  let nextInput = 1;

  // video: the frames arrive upside down (that's how WebGL reads pixels), so flip them back
  const graph = [`[0:v]${encode.VIDEO_FILTER}[v]`];
  const labels = []; // the finished sound streams that will be mixed

  // every stream ends with the same format so they can be glued / mixed together
  const sameFormat = 'aformat=sample_rates=44100:channel_layouts=stereo';

  // the sound of the clips: cut every clip out of ITS file, change its speed, add its effect,
  // then glue them in order. A clip whose file has no sound gets silence of the same length.
  if (anyClipAudio) {
    srcInfo.forEach((sr) => {
      if (sr.audio) {
        args.push('-i', sr.path);
        sr.input = nextInput++;
      }
    });
    clips.forEach((c, i) => {
      const sr = srcInfo[c.si];
      if (sr && sr.audio) {
        const f = [`atrim=start=${n3(c.start)}:end=${n3(c.end)}`, 'asetpts=PTS-STARTPTS'];
        let head = null;
        if (c.segments && c.segments.length) {
          // a clip with a speed ramp: every little piece is cut out and sped up / slowed down on its own, then glued together
          const names = [];
          c.segments.forEach((g, k) => {
            const fs = [`atrim=start=${n3(g.start)}:end=${n3(g.end)}`, 'asetpts=PTS-STARTPTS'];
            atempoChain(g.speed).forEach((t) => fs.push(t));
            fs.push(sameFormat);
            graph.push(`[${sr.input}:a]${fs.join(',')}[c${i}s${k}]`);
            names.push(`[c${i}s${k}]`);
          });
          head = `${names.join('')}concat=n=${names.length}:v=0:a=1`;
          f.length = 0;
        } else {
          atempoChain(c.speed).forEach((t) => f.push(t));
        }
        // the glued pieces are made exactly as long as the picture (a short silence at the end, or a tiny trim)
        // (plain apad + atrim, not apad=whole_dur: the FFmpeg that is packed with the app is too old to know whole_dur)
        if (head) f.unshift('apad', `atrim=end=${n3(c.total)}`, 'asetpts=PTS-STARTPTS');
        voiceFilters(c).forEach((t) => f.push(t));
        if (isNum(c.pitch) && Math.abs(c.pitch) > 0.01) {
          // pitch changes the length by a few milliseconds: make the sound exactly as long as the picture, so many clips never drift
          const exact = head ? c.total : Math.max(0.05, (c.end - c.start) / c.speed);
          f.push('apad', `atrim=end=${n3(exact)}`, 'asetpts=PTS-STARTPTS');
        }
        if (AUDIO_FX[c.afx]) f.push(AUDIO_FX[c.afx]);
        f.push(`volume=${n3(c.volume)}`);
        // a short fade out / in around a cut between two different videos
        const clipLen = Math.max(0.05, (c.end - c.start) / c.speed);
        if (c.fin > 0.01) f.push(`afade=t=in:st=0:d=${n3(Math.min(c.fin, clipLen))}`);
        if (c.fout > 0.01) f.push(`afade=t=out:st=${n3(Math.max(0, clipLen - Math.min(c.fout, clipLen)))}:d=${n3(Math.min(c.fout, clipLen))}`);
        f.push(sameFormat);
        if (head) graph.push(`${head},${f.join(',')}[c${i}]`);
        else graph.push(`[${sr.input}:a]${f.join(',')}[c${i}]`);
      } else {
        const len = Math.max(0.05, (c.end - c.start) / c.speed);
        graph.push(`anullsrc=r=44100:cl=stereo,atrim=duration=${n3(len)},asetpts=PTS-STARTPTS,${sameFormat}[c${i}]`);
      }
    });
    // join the clips one after the other. Where a transition overlaps two clips, their sound
    // crossfades too (acrossfade); on a hard cut they are simply placed one after the other (concat)
    let joined = 'c0';
    for (let i = 0; i < clips.length - 1; i++) {
      const out = `x${i}`;
      const d = clips[i].xfade;
      if (d > 0.01) graph.push(`[${joined}][c${i + 1}]acrossfade=d=${n3(d)}:c1=qsin:c2=qsin[${out}]`);
      else graph.push(`[${joined}][c${i + 1}]concat=n=2:v=0:a=1[${out}]`);
      joined = out;
    }
    labels.push(joined);
  }

  // the audio overlays: cut to length, effect, volume, fade, then pushed to where they start
  overlays.forEach((a, j) => {
    args.push('-i', a.path);
    const idx = nextInput++;
    const len = Math.max(0.1, a.srcEnd - a.srcStart);
    const f = [`atrim=start=${n3(a.srcStart)}:end=${n3(a.srcEnd)}`, 'asetpts=PTS-STARTPTS'];
    voiceFilters(a).forEach((t) => f.push(t));
    if (AUDIO_FX[a.afx]) f.push(AUDIO_FX[a.afx]);
    f.push(`volume=${n3(a.volume)}`);
    // the fade in and the fade out are separate (an older request only has one number, "fade", for both)
    const fadeInLen = Math.min(isNum(a.fadeIn) ? a.fadeIn : a.fade, len);
    const fadeOutLen = Math.min(isNum(a.fadeOut) ? a.fadeOut : a.fade, len);
    if (fadeInLen > 0.05) f.push(`afade=t=in:st=0:d=${n3(fadeInLen)}`);
    if (fadeOutLen > 0.05) f.push(`afade=t=out:st=${n3(len - fadeOutLen)}:d=${n3(fadeOutLen)}`);
    f.push(sameFormat);
    const delay = Math.max(0, Math.round(a.start * 1000));
    if (delay > 0) f.push(`adelay=${delay}|${delay}`);
    graph.push(`[${idx}:a]${f.join(',')}[o${j}]`);
    labels.push(`o${j}`);
  });

  // one sound stream = use it as it is. Several = pad each with silence (so they all last as long as the video)
  // and mix them. amix turns each stream down by the number of streams, so turn the result back up.
  let soundLabel = null;
  if (labels.length === 1) {
    soundLabel = labels[0];
  } else if (labels.length > 1) {
    const padded = labels.map((l, k) => {
      graph.push(`[${l}]apad[p${k}]`);
      return `[p${k}]`;
    });
    graph.push(`${padded.join('')}amix=inputs=${labels.length}:duration=first:dropout_transition=0,volume=${labels.length}[mix]`);
    soundLabel = 'mix';
  }
  if (soundLabel && sfxList.length) soundLabel = addSfxToGraph(graph, soundLabel, sfxList);
  // the fade of the sound at the start and at the end of the whole video
  const fadeInD = isNum(opts.fadeIn) ? Math.max(0, Math.min(opts.fadeIn, duration)) : 0;
  const fadeOutD = isNum(opts.fadeOut) ? Math.max(0, Math.min(opts.fadeOut, duration)) : 0;
  if (soundLabel && (fadeInD > 0.01 || fadeOutD > 0.01)) {
    const ff = [];
    if (fadeInD > 0.01) ff.push(`afade=t=in:st=0:d=${n3(fadeInD)}`);
    if (fadeOutD > 0.01) ff.push(`afade=t=out:st=${n3(Math.max(0, duration - fadeOutD))}:d=${n3(fadeOutD)}`);
    graph.push(`[${soundLabel}]${ff.join(',')}[sfade]`);
    soundLabel = 'sfade';
  }

  args.push('-filter_complex', graph.join(';'), '-map', '[v]');
  if (soundLabel) args.push('-map', `[${soundLabel}]`, '-c:a', 'aac', '-b:a', '192k');
  args.push(
    ...encode.videoArgs({ width, height, fps, quality: opts.quality }),
    '-t', n3(duration),
    pick.filePath
  );

  const proc = spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] });
  // keep the computer awake while it works (a laptop that falls asleep halfway ruins the export)
  const blocker = powerSaveBlocker.start('prevent-app-suspension');
  const current = { proc, file: pick.filePath, err: '', closed: false };

  current.finished = new Promise((resolve) => {
    const release = () => { try { if (powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker); } catch (e) { /* ignore */ } };
    proc.on('close', (code) => { release(); cleanTempAudio(); current.closed = true; resolve(code); });
    proc.on('error', (e) => { release(); current.err += String(e); current.closed = true; resolve(-1); });
  });
  proc.stderr.on('data', (d) => { current.err = (current.err + d.toString()).slice(-4000); });
  proc.stdin.on('error', () => {}); // if FFmpeg stops early, don't crash the app

  job = current;
  return { ok: true, file: pick.filePath, audio: labels.length > 0 };
}

// one video frame (raw pixels) from the app window
ipcMain.handle('export:frame', (event, bytes) => {
  return new Promise((resolve, reject) => {
    if (!job || job.closed) return reject(new Error('The export stopped'));
    const buf = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const ok = job.proc.stdin.write(buf);
    if (ok) return resolve();

    // FFmpeg is busy, wait until it can take more (or until it stops)
    const current = job;
    const done = () => {
      current.proc.stdin.off('drain', done);
      current.proc.off('close', done);
      resolve();
    };
    current.proc.stdin.once('drain', done);
    current.proc.once('close', done);
  });
});

// all frames sent: close the pipe and wait for FFmpeg to finish the file
ipcMain.handle('export:finish', async () => {
  if (!job) return { ok: false, error: 'No export is running' };
  const current = job;
  try { current.proc.stdin.end(); } catch (e) { /* already closed */ }
  const code = await current.finished;
  job = null;
  if (code === 0) {
    let size = 0;
    try { size = fs.statSync(current.file).size; } catch (e) { /* ignore */ }
    return { ok: true, file: current.file, size };
  }
  return { ok: false, error: current.err.slice(-1500) || 'FFmpeg failed' };
});

// stop the export and delete the half-made file
// ---- the soundtrack of sound effects ----
// The page mixes every sound effect into ONE WAV file and gives the bytes to us. We keep it in the temp folder just
// long enough for FFmpeg to read it, and delete it when the export is over.
const tempAudio = new Set();
function cleanTempAudio() {
  tempAudio.forEach((f) => { fs.promises.unlink(f).catch(() => {}); });
  tempAudio.clear();
}
ipcMain.handle('export:tempAudio', async (event, bytes) => {
  try {
    if (!bytes || typeof bytes.byteLength !== 'number' || bytes.byteLength < 44 || bytes.byteLength > 400 * 1024 * 1024) {
      return { error: 'The sound track is not valid' };
    }
    const buf = Buffer.from(bytes.buffer ? bytes.buffer : bytes, bytes.buffer ? bytes.byteOffset : 0, bytes.byteLength);
    if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return { error: 'The sound track is not a WAV file' };
    cleanTempAudio();
    const file = path.join(os.tmpdir(), 'arsis-sounds-' + process.pid + '-' + Date.now() + '.wav');
    await fs.promises.writeFile(file, buf);
    tempAudio.add(file);
    return { path: file };
  } catch (e) {
    return { error: 'Could not save the sound track: ' + (e && e.message ? e.message : e) };
  }
});

ipcMain.handle('export:cancel', async () => {
  if (!job) return { ok: true };
  const current = job;
  job = null;
  try { current.proc.kill(); } catch (e) { /* ignore */ }
  await current.finished;
  fs.promises.unlink(current.file).catch(() => {});
  return { ok: true };
});

ipcMain.handle('export:show', (event, file) => {
  if (typeof file === 'string' && file) shell.showItemInFolder(file);
});
