// ================= Arsis Studio v0.5 =================
// effects.js = the shaders | audio.js = sound effects in the preview | this file = the editor

// ---------- grab the page elements ----------
const $ = (id) => document.getElementById(id);
const videoA = $('video');
const videoB = $('video2');
const canvas = $('stage');
const emptyMsg = $('empty');
const fileInput = $('fileInput');
const audioInput = $('audioInput');
const openBtn = $('openBtn');
const exportBtn = $('exportBtn');
const undoBtn = $('undoBtn');
const ratioSelect = $('ratio');
const mediaStrip = $('mediaStrip');
const mediaCount = $('mediaCount');
const redoBtn = $('redoBtn');
const fileName = $('fileName');
const playBtn = $('playBtn');
const splitBtn = $('splitBtn');
const deleteBtn = $('deleteBtn');
const zoomSlider = $('zoom');
const timeNow = $('timeNow');
const timeTotal = $('timeTotal');
const tracksWrap = $('tracksWrap');
const tracks = $('tracks');
const playhead = $('playhead');
const rowVideo = $('rowVideo');
const rowFx = $('rowFx');
// (if an older index.html is still in the folder, these two pieces do not exist yet, so they are made here.
// The app must never stop drawing because one piece of the page is missing.)
const rowSfx = $('rowSfx') || (() => {
  const r = document.createElement('div');
  r.id = 'rowSfx';
  r.className = 'row row-sfx';
  r.dataset.label = 'Sound effects';
  rowFx.after(r);
  return r;
})();
function needRow(id, label, cls) {
  let r = $(id);
  if (!r) {
    r = document.createElement('div');
    r.id = id;
    r.className = 'row ' + cls;
    r.dataset.label = label;
    rowSfx.after(r);
  }
  return r;
}
const rowSounds = needRow('rowSounds', 'Sound effects', 'row-sounds');
const rowMarks = $('rowMarks');
const markLines = $('markLines');
const snapGuide = $('snapGuide');
const markBtn = $('markBtn');
const snapBtn = $('snapBtn');
const zoomSel = $('zoomSel');                 // the zoom of the picture in the player (top bar)
let frameZoom = 'fit';                        // 'fit', or a number: 1 = the picture at its real size
const framePan = { x: 0, y: 0 };             // how far the zoomed picture is moved from the middle, in screen pixels
const rowText = needRow('rowText', 'Text', 'row-text');
const rowLayers = needRow('rowLayers', 'Overlays and backgrounds', 'row-layers');
const perfEl = $('perf') || (() => {
  const p = document.createElement('div');
  p.id = 'perf';
  p.className = 'perf';
  p.hidden = true;
  p.style.cssText = 'position:absolute;left:10px;top:10px;z-index:5;padding:5px 9px;border-radius:7px;background:rgba(8,8,10,.78);color:#ececf1;font-size:11.5px;pointer-events:none';
  const wrap = document.querySelector('.stage-wrap');
  if (wrap) wrap.appendChild(p);
  return p;
})();
const rowAudio = $('rowAudio');
const libraryBody = $('libraryBody');
const inspector = $('inspector');
const centerCol = $('centerCol');
const leftBody = $('leftBody');
const leftPanel = $('leftPanel');
const splitter = $('splitter');
const toastEl = $('toast');
const overlay = $('overlay');
const overlayTitle = $('overlayTitle');
const overlayMsg = $('overlayMsg');
const trackDialog = $('trackDialog');
const trackTitle = $('trackTitle');
const trackBar = $('trackBar');
const trackMsg = $('trackMsg');
const trackCancel = $('trackCancel');
const introDialog = $('introDialog');
const introHead = $('introHead');
const introBlurb = $('introBlurb');
const introText1 = $('introTitleInput');
const introSub1 = $('introSubInput');
const introSubRow = $('introSubRow');
const introColor = $('introColor');
const introColorRow = $('introColorRow');
const introGo = $('introGo');
const introCancel = $('introCancel');
const exportBar = $('exportBar');
const cancelBtn = $('cancelBtn');
const showBtn = $('showBtn');
const closeBtn = $('closeBtn');

// ---------- the two video players ----------
// Only one video can show one moment at a time. To blend two clips during a transition we need
// two: "video" plays the clip you are in, "other" gets the next clip ready. When a clip ends
// they swap roles.
const vids = [videoA, videoB];
let video = videoA;
let other = videoB;
const slots = [null, null];                       // the sound chain of each player
const slotOf = (el) => slots[vids.indexOf(el)];

// ---------- the project (everything you build lives in these lists) ----------
// media  = the videos you added (the list on the right). Each: id, name, url, path, duration, width, height
// clips  = the video track. Each clip is a piece of one of those videos:
//          mid = which video, start/end = seconds in that ORIGINAL video, speed, volume, afx = sound effect,
//          trans = the transition at the END of this clip (into the next one), or null,
//          fit = 'fit' (whole picture, blurred sides) or 'fill' (crop to fill), zoom, posX, posY = reframing,
//          cropL / cropR / cropT / cropB = how much of each side of the picture is cut away (0 to 0.9)
// items  = effects and filters. Each has start/end in TIMELINE seconds, fx = which one, amount
// audios = audio overlays (music etc). start = where it begins on the timeline,
//          srcStart/srcEnd = which part of the audio file plays
const MIN_LEN = 0.3;
const media = [];
const mediaById = new Map();
let mediaSeq = 0;
let clips = [];
let items = [];
let audios = [];
let sfx = [];
let markers = [];                // timeline markers: { id, t, label, kind: 'manual' | 'beat', src }
let markerSeq = 0;
let snapOn = true;               // blocks stick to markers, cuts and the white line when dragged close to them
let sounds = [];                 // sound effects (hits) you placed on the Sound effects row: { id, sfx, start, gain, pitch }
let soundSeq = 0;
const userSounds = new Map();    // sounds you added from your own files: id -> { id, name, l, r, sr }
let layers = [];           // text, pictures and videos laid over the clips (or behind them): { id, kind, below, start, end, x, y, scale, rot, opacity, ... }
let layerSeq = 0;
// how the WHOLE video starts and ends
let project = { intro: { type: 'none', dur: 0.8 }, outro: { type: 'none', dur: 0.8 }, fadeSound: true, tag: { on: false, corner: 'br', word: 'lyrics', mark: 'TM', color: '#ffffff', size: 1, opacity: 0.9 } };
const layerFiles = new Map(); // pictures / videos that layers use: key -> { key, name, url, kind, w, h, duration, img, tex }
const layerRt = new Map();    // layer id -> its own video player and texture
const layerRect = new Map();  // where each layer was drawn last (so it can be clicked and dragged on the preview)
const textCache = new Map();  // finished text pictures, so they are not redrawn every frame
let frameBg = null;           // the background for the frame being drawn: { tex, aspect } or null
let frameFlow = null;         // optical flow for the frame being drawn: { tex, w, h } or null (see flow.js)
let frameBlend = null;        // smooth slow-motion for the frame being drawn: { cur, prev, w } or null
let frameTT = 0;              // timeline time of the frame being drawn
let frameView = null;         // how the main clip sits on the canvas in the frame being drawn (pinned stickers read it)
let frameMedia = null;        // the video file that clip comes from (it holds the tracking result)
let frameSrc = 0;             // the time inside that file
let skipLayers = false;       // the small effect previews do not get overlays
const busyMarks = [];      // what the app was just doing, so a slow frame can be traced to its cause (Ctrl+Shift+P)
function mark(what) {
  busyMarks.push({ what, t: performance.now() });
  if (busyMarks.length > 30) busyMarks.shift();
}             // timed sound effects: { fx, start, end, amount, fadeIn, fadeOut }
let ratio = '9:16';         // the shape of the final video
let fitSeconds = 8;         // how many seconds fit across the timeline at zoom 1

let sel = null;        // what is selected: { type: 'clip' | 'item' | 'audio' | 'cut', ref: the object }
let curIdx = 0;        // which clip the white line is in
let pxPerSec = 100;    // how many pixels one second takes on the timeline
let dirty = true;      // "something changed, redraw the picture"
let scrubbing = false;
let exporting = false;
let cancelRequested = false;
// two panels: the RIGHT one holds what you add (effects, filters, transitions, text),
// the LEFT one holds settings of the selected thing, overlays and audio
const LEFT_TABS = ['settings', 'overlay', 'audio'];
let activeRight = 'effect';
let activeLeft = 'settings';
const libQueries = { effect: '', filter: '', transition: '', text: '' };   // what is typed in each search box
let thumbTiles = [];       // the preview tiles currently on screen
let thumbTimer = null;
let objectUrl = null;
let toastTimer = null;
let prepared = -1;         // which clip is parked in the spare player, ready to come in
let incomingOn = false;    // is the spare player running yet?
let incomingSynced = false; // has the spare player been lined up with the white line yet?
let incomingPos = 0;        // where the spare player started in its video
let playing = false;       // the timeline is playing (the player itself also "pauses" when it reaches the end of its file, that is NOT the user pressing pause)

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// ---------- speed: steady, or a smooth ramp ----------
// c.speed is the normal speed of a clip. c.ramp (optional) makes the speed change smoothly over a stretch of the
// ORIGINAL video:  { type, depth, a, b }   a..b = where in the original video (seconds) it happens, depth = how slow it gets
// (0.25 = four times slower). Because a and b are positions in the original video, splitting or trimming a clip
// never changes how the ramp looks.
const RAMP_TYPES = [
  { id: 'dip', name: 'Slow dip (normal, slow, normal)' },
  { id: 'in', name: 'Slow down (normal, then slow)' },
  { id: 'out', name: 'Speed up (slow, then normal)' },
  { id: 'pulse', name: 'Pulse (two slow dips)' }
];
function rampMult(r, s) {
  const u = clamp((s - r.a) / Math.max(1e-6, r.b - r.a), 0, 1);
  const e = u * u * (3 - 2 * u);
  const d = clamp(r.depth, 0.05, 16);
  switch (r.type) {
    case 'in': return 1 - (1 - d) * e;
    case 'out': return d + (1 - d) * e;
    case 'pulse': return 1 - (1 - d) * Math.pow(Math.sin(2 * Math.PI * u), 2);
    default: return 1 - (1 - d) * Math.pow(Math.sin(Math.PI * u), 2);
  }
}
const sameRamp = (a, b) => (!a && !b) || (!!a && !!b && a.type === b.type && a.depth === b.depth && a.a === b.a && a.b === b.b);
const mapCache = new WeakMap();
function clipMapOf(c) {
  const r = c.ramp;
  if (!r) return null;
  const key = [c.start, c.end, c.speed, r.type, r.depth, r.a, r.b].join('|');
  let m = mapCache.get(c);
  if (m && m.key === key) return m;
  const N = 120;
  const xs = new Array(N + 1);
  const ts = new Array(N + 1);
  ts[0] = 0;
  for (let k = 0; k <= N; k++) xs[k] = c.start + ((c.end - c.start) * k) / N;
  for (let k = 1; k <= N; k++) {
    const v0 = c.speed * rampMult(r, xs[k - 1]);
    const v1 = c.speed * rampMult(r, xs[k]);
    ts[k] = ts[k - 1] + (xs[k] - xs[k - 1]) * 0.5 * (1 / v0 + 1 / v1);
  }
  m = { key, xs, ts, dur: ts[N], v0: c.speed * rampMult(r, c.start), v1: c.speed * rampMult(r, c.end) };
  mapCache.set(c, m);
  return m;
}
// how fast the clip plays at a point of the original video
const speedAt = (c, s) => c.speed * (c.ramp ? rampMult(c.ramp, s) : 1);
// timeline seconds since the start of the clip  <->  seconds in the original video (both can go outside the clip)
function tauOfSrc(c, s) {
  const m = clipMapOf(c);
  if (!m) return (s - c.start) / c.speed;
  if (s <= c.start) return (s - c.start) / m.v0;
  if (s >= c.end) return m.dur + (s - c.end) / m.v1;
  let lo = 0;
  let hi = m.xs.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (m.xs[mid] <= s) lo = mid; else hi = mid; }
  return m.ts[lo] + ((s - m.xs[lo]) / (m.xs[hi] - m.xs[lo])) * (m.ts[hi] - m.ts[lo]);
}
function srcOfTau(c, tau) {
  const m = clipMapOf(c);
  if (!m) return c.start + tau * c.speed;
  if (tau <= 0) return c.start + tau * m.v0;
  if (tau >= m.dur) return c.end + (tau - m.dur) * m.v1;
  let lo = 0;
  let hi = m.ts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (m.ts[mid] <= tau) lo = mid; else hi = mid; }
  return m.xs[lo] + ((tau - m.ts[lo]) / (m.ts[hi] - m.ts[lo])) * (m.xs[hi] - m.xs[lo]);
}
const durOf = (c) => { const m = clipMapOf(c); return m ? m.dur : (c.end - c.start) / c.speed; };          // how long a clip lasts on the timeline
const audioLen = (a) => a.srcEnd - a.srcStart;
const mediaOf = (c) => mediaById.get(c.mid);

// ---------- canvas shape ----------
const RATIOS = [
  { id: '9:16', name: '9:16  TikTok, Reels' },
  { id: '4:5', name: '4:5  Instagram' },
  { id: '1:1', name: '1:1  Square' },
  { id: '16:9', name: '16:9  YouTube' },
  { id: 'original', name: 'Original' }
];

// the pixel size of the video for a chosen shape (maxLong = the longer side)
function outSize(maxLong) {
  let w;
  let hh;
  if (ratio === 'original') {
    const m = clips.length ? mediaOf(clips[0]) : null;
    const mw = m ? m.width : 1280;
    const mh = m ? m.height : 720;
    const sc = Math.min(1, maxLong / Math.max(mw, mh));
    w = mw * sc;
    hh = mh * sc;
  } else {
    const [a, b] = ratio.split(':').map(Number);
    const asp = a / b;
    if (asp >= 1) { w = maxLong; hh = maxLong / asp; } else { hh = maxLong; w = maxLong * asp; }
  }
  return { w: Math.max(2, Math.round(w / 2) * 2), h: Math.max(2, Math.round(hh / 2) * 2) };
}
const canvasAspect = () => { const sz = outSize(1280); return sz.w / sz.h; };

function applyCanvasSize() {
  const sz = outSize(1280);
  canvas.width = sz.w;
  canvas.height = sz.h;
  dirty = true;
  applyFrameZoom();
  // the cells of a layout were fitted to the old canvas shape
  clips.forEach((c) => { if (c.layout && clips.indexOf(c) >= 0) syncLayoutCells(c); });
}

// a video whose shape matches the canvas should fill it; otherwise show the whole picture
function autoFit(m) {
  const ma = m.width / m.height;
  return Math.abs(canvasAspect() / ma - 1) < 0.06 ? 'fill' : 'fit';
}

function newClip(m) {
  return {
    mid: m.id, start: 0, end: m.duration, speed: 1, volume: 1, afx: 'none', trans: null,
    zoom: 1, posX: 0, posY: 0, fit: autoFit(m), fitAuto: true,
    cropL: 0, cropR: 0, cropT: 0, cropB: 0
  };
}

// the shapes a clip or an overlay can be cut to (the number is what the shaders get: see shapeAlpha in effects.js)
const SHAPES = [
  { id: 'rect', name: 'Rectangle' },
  { id: 'circle', name: 'Circle / oval' },
  { id: 'squircle', name: 'Squircle' },
  { id: 'diamond', name: 'Diamond' },
  { id: 'hexagon', name: 'Hexagon' }
];
const shapeIndex = (id) => Math.max(0, SHAPES.findIndex((x) => x.id === id));

// '#rrggbb' -> [red, green, blue] from 0 to 1
function hexRgb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  return m ? [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255] : [0, 0, 0];
}

// how much of one side of a picture is cut away (0 = nothing, 0.9 = almost all of it)
function cropPart(v) {
  return Math.max(0, Math.min(0.9, Number(v) || 0));
}

// how a clip is placed on the canvas (read by the "base" shader)
// ---------- layouts: split screens and grids ----------
// A layout puts the clip in the first cell and videos from the media list in the other cells. The clip is placed by its
// view (zoom, position, crop: see layoutView), the other cells are ordinary video layers (c.layout.cells = their ids).
// Cells are rectangles [x, y, w, h] of the canvas, as fractions, y counting from the top. The first cell is the clip.
const LAYOUTS = [
  { id: 'splitlr', name: 'Split left / right', cells: [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]] },
  { id: 'splittb', name: 'Split top / bottom', cells: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]] },
  { id: 'side', name: 'Big + side video', cells: [[0, 0, 0.7, 1], [0.7, 0, 0.3, 1]] },
  { id: 'stackr', name: 'Big + stack on the right', cells: [[0, 0, 0.66, 1], [0.66, 0, 0.34, 0.5], [0.66, 0.5, 0.34, 0.5]] },
  { id: 'stackb', name: 'Big + stack below', cells: [[0, 0, 1, 0.64], [0, 0.64, 0.5, 0.36], [0.5, 0.64, 0.5, 0.36]] },
  { id: 'strip', name: 'Big + strip of 3', cells: [[0, 0, 1, 0.7], [0, 0.7, 1 / 3, 0.3], [1 / 3, 0.7, 1 / 3, 0.3], [2 / 3, 0.7, 1 / 3, 0.3]] },
  { id: 'grid22', name: 'Grid 2 x 2', cells: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]] },
  { id: 'grid32', name: 'Grid 3 x 2', cells: [[0, 0, 1 / 3, 0.5], [1 / 3, 0, 1 / 3, 0.5], [2 / 3, 0, 1 / 3, 0.5], [0, 0.5, 1 / 3, 0.5], [1 / 3, 0.5, 1 / 3, 0.5], [2 / 3, 0.5, 1 / 3, 0.5]] }
];
// how much bigger than the picture a shape must be to cover all of it (the corners of a circle are cut off, and so on)
const SHAPE_COVER = { rect: 1, circle: 1.4143, squircle: 1.19, diamond: 2, hexagon: 1.5 };

// Opening motions: the clip fills the whole picture, then zooms out into its cell while the other cells come in.
// hold = seconds at full size, dur = how long the zoom-out takes, ease, enter = how the other cells come in
// (pop, fade, slide from the edge, none), wait = seconds between one cell and the next, order, from = how much bigger
// than the picture it starts (1 = just fills it, 1.45 = a tight close-up)
const LAYOUT_MOTIONS = [
  { id: 'zoomout', name: 'Zoom out reveal', hold: 1.2, dur: 0.9, ease: 'inout', enter: 'pop', wait: 0.15, order: 'forward', from: 1 },
  { id: 'slidein', name: 'Zoom out, cells slide in', hold: 1, dur: 0.8, ease: 'out', enter: 'slide', wait: 0.12, order: 'forward', from: 1 },
  { id: 'bounce', name: 'Bouncy zoom out', hold: 1, dur: 0.8, ease: 'back', enter: 'pop', wait: 0.1, order: 'forward', from: 1 },
  { id: 'pullback', name: 'Slow pull-back', hold: 0.6, dur: 1.8, ease: 'inout', enter: 'fade', wait: 0.3, order: 'forward', from: 1.45 },
  { id: 'snap', name: 'Quick snap', hold: 0.8, dur: 0.3, ease: 'out', enter: 'pop', wait: 0, order: 'forward', from: 1 },
  { id: 'cascade', name: 'One by one', hold: 1, dur: 0.8, ease: 'out', enter: 'fade', wait: 0.4, order: 'forward', from: 1 }
];
const LAYOUT_ENTERS = [{ id: 'pop', name: 'Pop in' }, { id: 'fade', name: 'Fade in' }, { id: 'slide', name: 'Slide in from the edge' }, { id: 'none', name: 'Just appear' }];
const LAYOUT_ORDERS = [{ id: 'forward', name: 'In cell order' }, { id: 'backward', name: 'Last cell first' }, { id: 'random', name: 'Random' }];

// a cell as a middle point and a size (fractions of the canvas, y from the top), with half the gap taken off every side
function cellRect(r, gap) {
  const gx = (gap || 0) / 2;
  const gy = gx * (canvas.width / canvas.height);
  return { cx: r[0] + r[2] / 2, cy: r[1] + r[3] / 2, w: Math.max(0.04, r[2] - 2 * gx), h: Math.max(0.04, r[3] - 2 * gy) };
}

// the clip's view (zoom, position, crop) that puts its picture exactly in a rectangle: filling it (the extra is cropped away)
// or fitting inside it. aspect = shape of the whole video picture.
function rectView(aspect, rect, fill) {
  const ca = canvas.width / canvas.height;
  const wa = (rect.w * ca) / rect.h;
  let kw = 1;
  let kh = 1;
  if (fill) { if (wa > aspect) kh = aspect / wa; else kw = wa / aspect; }
  const vidA = (aspect * kw) / kh;
  const hp = fill ? rect.h : Math.min(rect.h, (rect.w * ca) / vidA);
  const contain = Math.min(1, ca / vidA);
  return { zoom: hp / contain, posX: (rect.cx - 0.5) * 2, posY: 1 - 2 * rect.cy, crop: [(1 - kw) / 2, (1 - kw) / 2, (1 - kh) / 2, (1 - kh) / 2] };
}

// a clip that has a layout: its view comes from its cell (and from the opening motion, when there is one)
function layoutView(v, c, tt) {
  const lay = c.layout;
  const def = lay && LAYOUTS.find((l) => l.id === lay.preset);
  if (!def) return;
  const slot = cellRect(def.cells[0], lay.gap);
  let rect = slot;
  let round = lay.round || 0;
  const m = lay.motion;
  if (m && tt !== undefined) {
    const i = clips.indexOf(c);
    const t0 = i >= 0 ? startOf(i) : 0;
    const u = clamp((tt - t0 - m.hold) / Math.max(0.05, m.dur), 0, 1);
    const e = (EASE_FN[m.ease] || EASE_FN.inout)(u);
    const f = (SHAPE_COVER[lay.shape || 'rect'] || 1) * (m.from || 1);
    rect = { cx: 0.5 + (slot.cx - 0.5) * e, cy: 0.5 + (slot.cy - 0.5) * e, w: f + (slot.w - f) * e, h: f + (slot.h - f) * e };
    round = (lay.round || 0) * clamp(e, 0, 1);
  }
  const rv = rectView(v.aspect, rect, lay.fill !== 'fit');
  v.zoom = rv.zoom;
  v.posX = rv.posX;
  v.posY = rv.posY;
  v.crop = rv.crop;
  v.fit = 1;
  v.shape = shapeIndex(lay.shape);
  v.round = clamp(round, 0, 1);
}

function viewOf(c, el, tt) {
  const v = {
    aspect: (el.videoWidth || 16) / (el.videoHeight || 9),
    zoom: c.zoom, posX: c.posX, posY: c.posY, fit: c.fit === 'fit' ? 1 : 0,
    crop: [cropPart(c.cropL), cropPart(c.cropR), cropPart(c.cropT), cropPart(c.cropB)],
    opacity: c.opacity === undefined ? 1 : c.opacity,
    bgMode: c.bgMode === 'color' ? 1 : c.bgMode === 'gradient' ? 2 : 0,
    bgCol1: hexRgb(c.bgColor || '#000000'),
    bgCol2: hexRgb(c.bgColor2 || '#2b2f66'),
    bgAngle: c.bgAngle === undefined ? 90 : c.bgAngle,
    shape: shapeIndex(c.shape),
    round: clamp(c.round || 0, 0, 1)
  };
  if (tt !== undefined) followView(v, c, el, tt);
  if (c.layout) layoutView(v, c, tt);
  return v;
}

const layoutOf = (c) => (c.layout ? LAYOUTS.find((l) => l.id === c.layout.preset) : null);

// a media item as something a layer can play
function layerFileOfMedia(m) {
  const key = 'm' + m.id;
  if (!layerFiles.has(key)) layerFiles.set(key, { key, name: m.name, url: m.url, kind: 'video', w: m.width, h: m.height, duration: m.duration, tex: null, img: null });
  return layerFiles.get(key);
}

function removeLayerNow(L) {
  const rt = layerRt.get(L.id);
  if (rt && rt.el) rt.el.pause();
  const i = layers.indexOf(L);
  if (i >= 0) layers.splice(i, 1);
  if (sel && sel.ref === L) sel = null;
}

// take away the cells that belong to a clip's layout
function removeLayoutCells(c) {
  if (!c.layout) return;
  (c.layout.cells || []).forEach((id) => { const L = layers.find((x) => x.id === id); if (L) removeLayerNow(L); });
  c.layout.cells = [];
}

// how a cell video comes in
function cellEnter(kind, rect) {
  if (kind === 'fade') return { type: 'fade', dur: 0.45 };
  if (kind === 'none') return { type: 'none', dur: 0.3 };
  if (kind === 'slide') {
    if (Math.abs(rect.cy - 0.5) < 0.12) return { type: rect.cx > 0.5 ? 'slideleft' : 'slideright', dur: 0.5 };
    return { type: rect.cy < 0.5 ? 'sweepdown' : 'sweepup', dur: 0.5 };
  }
  return { type: 'pop', dur: 0.35 };
}

// a cell video fills its rectangle (cropping the extra) or fits inside it
function fitCell(L, f, rect, fill) {
  const W = canvas.width;
  const H = canvas.height;
  const aspect = f.w / f.h;
  const tw = rect.w * W;
  const th = rect.h * H;
  const wa = tw / th;
  let kw = 1;
  let kh = 1;
  let bw;
  if (fill) {
    if (wa > aspect) kh = aspect / wa; else kw = wa / aspect;
    bw = tw / kw;
  } else {
    bw = Math.min(tw, th * aspect);
  }
  L.x = rect.cx;
  L.y = rect.cy;
  L.scale = bw / (W * 0.5);
  L.cropL = L.cropR = (1 - kw) / 2;
  L.cropT = L.cropB = (1 - kh) / 2;
}

// puts every cell video where it belongs (and makes or takes away cells to match the layout), with the right timing.
// Moving a cell by hand is undone by this: it is what "Re-arrange" does, and it runs when a layout setting changes.
function syncLayoutCells(c) {
  const lay = c.layout;
  const def = layoutOf(c);
  const ci = clips.indexOf(c);
  if (!lay || !def || ci < 0) return;
  const t0 = startOf(ci);
  const t1 = t0 + durOf(c);
  const own = media.findIndex((x) => x.id === c.mid);
  let cells = (lay.cells || []).map((id) => layers.find((L) => L.id === id)).filter(Boolean);
  while (cells.length > def.cells.length - 1) removeLayerNow(cells.pop());
  while (cells.length < def.cells.length - 1) {
    const slot = cells.length + 1;
    let mid = lay.media[slot - 1];
    if (!mid || !mediaById.get(mid)) {
      const pick = media[(Math.max(0, own) + slot) % media.length];
      mid = pick.id;
      lay.media[slot - 1] = mid;
    }
    const f = layerFileOfMedia(mediaById.get(mid));
    const L = {
      id: ++layerSeq, kind: 'video', file: f.key, below: false, start: t0, end: t1,
      x: 0.5, y: 0.5, scale: 1, rot: 0, opacity: 1, loop: true, speed: 1, srcStart: 0,
      animIn: { type: 'none', dur: 0.3 }, animOut: { type: 'none', dur: 0.25 }
    };
    layers.push(L);
    cells.push(L);
  }
  lay.cells = cells.map((L) => L.id);
  const m = lay.motion;
  const ranks = unitRanks(cells.length, m ? m.order : lay.order, lay.id);
  cells.forEach((L, k) => {
    const slot = k + 1;
    const mid = lay.media[slot - 1];
    if (mid && mediaById.get(mid)) { const nf = layerFileOfMedia(mediaById.get(mid)); L.file = nf.key; }
    const f = layerFiles.get(L.file);
    const rect = cellRect(def.cells[slot], lay.gap);
    if (f) fitCell(L, f, rect, lay.fill !== 'fit');
    L.shape = lay.shape || 'rect';
    L.round = lay.round || 0;
    L.cell = { layout: lay.id, slot };
    const wait = m ? m.wait : lay.stagger || 0;
    L.start = Math.min(t0 + (m ? m.hold + m.dur * 0.25 : 0) + ranks[k] * wait, Math.max(t0, t1 - 0.3));
    L.end = t1;
    L.animIn = cellEnter(m ? m.enter : wait > 0 ? 'pop' : 'none', rect);
    L.animOut = { type: 'none', dur: 0.25 };
  });
  dirty = true;
  renderTimeline();
}

function createLayout(c, presetId) {
  checkpoint();
  if (!c.layout) {
    c.layout = { id: ++layerSeq, preset: presetId, gap: 0.02, round: 0.05, shape: 'rect', fill: 'fill', stagger: 0, order: 'forward', cells: [], media: [], motion: null };
    // a plain colour behind the cells looks better than a blurred copy of the clip
    if (!c.bgMode || c.bgMode === 'blur') { c.bgMode = 'color'; c.bgColor = '#0b0b10'; }
  } else {
    c.layout.preset = presetId;
  }
  syncLayoutCells(c);
}

function removeLayout(c) {
  if (!c.layout) return;
  checkpoint();
  removeLayoutCells(c);
  c.layout = null;
  dirty = true;
  renderTimeline();
}

function setLayoutMotion(c, id) {
  const lay = c.layout;
  const def = LAYOUT_MOTIONS.find((m) => m.id === id);
  lay.motion = def ? Object.assign({}, def) : null;
  syncLayoutCells(c);
}

// the layout settings of a clip (in the clip's settings, under the heading Layout)
function addLayoutControls(c) {
  addTitle('Layout');
  const lay = c.layout;
  addSelect('Arrange', [{ id: 'none', name: 'None (one picture)' }].concat(LAYOUTS.map((l) => ({ id: l.id, name: l.name + ' (' + l.cells.length + ')' }))), lay ? lay.preset : 'none', (id) => {
    if (id === 'none') removeLayout(c); else createLayout(c, id);
    renderInspector();
  });
  if (!lay) {
    addHint('Split screens and grids. This clip fills the first cell, and videos from your media list fill the others.');
    return;
  }
  const def = layoutOf(c);
  const mediaOpts = media.map((m) => ({ id: String(m.id), name: m.name }));
  for (let i = 1; i < def.cells.length; i++) {
    addSelect('Cell ' + (i + 1) + ' video', mediaOpts, String(lay.media[i - 1] || ''), (id) => {
      checkpoint();
      lay.media[i - 1] = Number(id);
      syncLayoutCells(c);
    });
  }
  const re = () => syncLayoutCells(c);
  addSlider('Gap', 0, 10, 0.5, Math.round(lay.gap * 200) / 2, (v) => v + '%', (v) => { lay.gap = v / 100; re(); });
  addSelect('Cell shape', SHAPES, lay.shape || 'rect', (id) => { lay.shape = id; re(); renderInspector(); });
  addSlider('Round corners', 0, 100, 1, Math.round((lay.round || 0) * 100), (v) => (v >= 100 ? 'pill' : v + '%'), (v) => { lay.round = v / 100; re(); });
  addSelect('Pictures', [{ id: 'fill', name: 'Fill the cell (crop the extra)' }, { id: 'fit', name: 'Fit inside the cell' }], lay.fill || 'fill', (id) => { lay.fill = id; re(); });
  addSelect('Opening motion', [{ id: 'none', name: 'None (all cells from the start)' }].concat(LAYOUT_MOTIONS.map((m) => ({ id: m.id, name: m.name }))), lay.motion ? lay.motion.id : 'none', (id) => { checkpoint(); setLayoutMotion(c, id); renderInspector(); });
  const m = lay.motion;
  if (m) {
    const set = (key, v) => { m[key] = v; re(); };
    addSlider('First cell alone for', 0, 5, 0.1, m.hold, (v) => v.toFixed(1) + 's', (v) => set('hold', v));
    addSlider('Zoom-out takes', 0.2, 3, 0.05, m.dur, (v) => v.toFixed(2) + 's', (v) => set('dur', v));
    addSlider('Start size', 100, 200, 5, Math.round((m.from || 1) * 100), (v) => v + '%', (v) => set('from', v / 100));
    addSelect('Easing', TEXT_EASES, m.ease, (id) => set('ease', id));
    addSelect('Other cells', LAYOUT_ENTERS, m.enter, (id) => set('enter', id));
    addSlider('Wait between cells', 0, 1.5, 0.05, m.wait, (v) => v.toFixed(2) + 's', (v) => set('wait', v));
    addSelect('Order', LAYOUT_ORDERS, m.order, (id) => set('order', id));
  } else {
    addSlider('Wait between cells', 0, 1.5, 0.05, lay.stagger || 0, (v) => (v === 0 ? 'all together' : v.toFixed(2) + 's'), (v) => { lay.stagger = v; re(); });
    addSelect('Order', LAYOUT_ORDERS, lay.order || 'forward', (id) => { lay.order = id; re(); });
  }
  addToggle('Light preview (smoother while playing)', lightPreview, (v) => { lightPreview = v; dirty = true; });
  addButton('Rearrange', 'btn btn-secondary', () => { checkpoint(); syncLayoutCells(c); });
  addButton('Remove layout', 'btn btn-danger', () => { removeLayout(c); renderInspector(); });
  addHint('Changing a setting here puts every cell back in its place. After that you can still drag or retime any cell on its own (click it on the preview or the timeline). Only this clip\'s sound plays. The other cells are silent. Light preview only changes the preview, never the export.');
}

// the numbers the clip shader works with, worked out the same way it does (see the "base" shader in effects.js)
function viewMath(v) {
  const W = canvas.width;
  const H = canvas.height;
  const ca = W / H;
  const kw = Math.max(0.04, 1 - v.crop[0] - v.crop[1]);
  const kh = Math.max(0.04, 1 - v.crop[2] - v.crop[3]);
  const vidA = (v.aspect * kw) / kh;                              // the shape of the part of the picture that stays
  const cover = Math.max(1, ca / vidA);
  const contain = Math.min(1, ca / vidA);
  const s = (cover + (contain - cover) * v.fit) * v.zoom;
  return { W, H, ca, kw, kh, vidA, s };
}

// Follow zoom: while a Follow zoom block is playing, the clip is zoomed in and the picture glides to keep the person
// in the middle. Works by changing the clip's zoom and position, so it exports exactly like the preview.
function followView(v, c, el, tt) {
  const it = items.find((x) => x.fx === 'follow' && tt >= x.start && tt < x.end);
  if (!it) return;
  const env = envelopeOf(it, tt);
  if (env <= 0.001) return;
  const m = mediaOf(c);
  if (!m || !m.track) return;
  const p = it.p || {};
  const frozen = items.find((x) => x.fx === 'hold' && tt >= x.start && tt < x.end);
  const rec = frozen ? held.get(frozen) : null;
  const a = Tracking.anchor(m.track, it.target || 'body', rec && rec.ready ? rec.src : el.currentTime, p.smooth === undefined ? 0.6 : p.smooth);
  if (!a) return;
  const zoom = c.zoom * (1 + ((p.zoom === undefined ? 135 : p.zoom) / 100 - 1) * env);
  const k = viewMath(Object.assign({}, v, { zoom }));
  // where the person is, as a spot on the part of the picture that stays (0 to 1, y counts from the bottom)
  let ux = (a.x - v.crop[0]) / k.kw;
  let uy = (1 - a.y - v.crop[3]) / k.kh;
  // never move past the edge of the picture (no black), unless the picture is smaller than the canvas anyway
  const hx = k.ca / (k.s * k.vidA) / 2;
  const hy = 1 / k.s / 2;
  ux = hx >= 0.5 ? 0.5 : clamp(ux, hx, 1 - hx);
  uy = hy >= 0.5 ? 0.5 : clamp(uy, hy, 1 - hy);
  const px = (0.5 - ux) * 2 * k.s * k.vidA / k.ca;
  const py = (0.5 - uy) * 2 * k.s;
  v.zoom = zoom;
  v.posX = c.posX + (px - c.posX) * env;
  v.posY = c.posY + (py - c.posY) * env;
}

// ---------- the outline of the person (the "mask") ----------
// The analysed outline is a small picture per moment. For the frame being drawn we mix the two nearest ones into one
// and keep it in a texture, so effects and stickers can use it.
const maskState = { tex: null, m: null, key: '', buf: null, w: 0, h: 0 };
let maskReady = false;            // is there an outline for the frame being drawn?
let sceneTex = null;              // a copy of the picture, kept while stickers go behind the person
let sceneW = 0;
let sceneH = 0;

function uploadMask(m, t) {
  const mk = m && m.mask;
  if (!mk) return false;
  const st = maskState;
  const swap = m.maskSwap ? 1 : 0;
  const pos = Math.max(0, Math.min(mk.n - 1, t / mk.step));
  const key = Math.floor(pos) + ':' + Math.round((pos - Math.floor(pos)) * 8) + ':' + swap;
  if (st.m === m && st.key === key && st.tex) return true;       // the same picture as last time
  if (!st.tex) st.tex = makeTexture();
  if (!st.buf || st.w !== mk.w || st.h !== mk.h) { st.buf = new Uint8Array(mk.w * mk.h); st.w = mk.w; st.h = mk.h; }
  Tracking.maskAt(mk, t, st.buf, swap);
  gl.activeTexture(gl.TEXTURE5);
  gl.bindTexture(gl.TEXTURE_2D, st.tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, mk.w, mk.h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, st.buf);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.activeTexture(gl.TEXTURE0);
  st.m = m;
  st.key = key;
  return true;
}

// does anything in the frame being drawn need the outline?
function frameNeedsMask(passes, tt) {
  if (passes.some((p) => p.region && p.region !== 'all')) return true;
  return layers.some((L) => !L.below && L.pin && L.pin.behind && tt >= L.start && tt < L.end);
}

// sets the uniforms every outline shader needs (the clip's zoom, position, fit and crop, and the outline texture)
function setMaskUniforms(g, view, mode) {
  gl.uniform1f(g.uVidAspect, view.aspect);
  gl.uniform1f(g.uZoom, view.zoom);
  gl.uniform2f(g.uPos, view.posX, view.posY);
  gl.uniform1f(g.uFit, view.fit);
  gl.uniform4f(g.uCrop, view.crop ? view.crop[0] : 0, view.crop ? view.crop[1] : 0, view.crop ? view.crop[2] : 0, view.crop ? view.crop[3] : 0);
  gl.uniform1f(g.uMaskMode, mode);
  gl.uniform1f(g.uShape, view.shape || 0);
  gl.uniform1f(g.uRound, view.round || 0);
  gl.uniform1i(g.uMask, 5);
  gl.activeTexture(gl.TEXTURE5);
  gl.bindTexture(gl.TEXTURE_2D, maskState.tex);
  gl.activeTexture(gl.TEXTURE0);
}

// a spot on the video picture (x and y from 0 to 1, y from the top) -> where it is on the canvas, in pixels.
// pxPerWidth = how many canvas pixels the whole width of the video picture takes up.
function mapVideoPoint(v, x, y) {
  const k = viewMath(v);
  const ux = (x - v.crop[0]) / k.kw;
  const uy = (1 - y - v.crop[3]) / k.kh;
  const vx = (ux - 0.5) * k.s * k.vidA / k.ca + 0.5 + v.posX * 0.5;
  const vy = (uy - 0.5) * k.s + 0.5 + v.posY * 0.5;
  return { x: vx * k.W, y: (1 - vy) * k.H, pxPerWidth: (k.W * k.s * v.aspect) / (k.ca * k.kh) };
}

// make a video player hold the file a clip comes from
function setSource(el, m) {
  if (!m || el.dataset.mid === String(m.id)) return;
  el.dataset.mid = String(m.id);
  el.src = m.url;
}

// ---------- where everything sits on the timeline ----------
// A transition makes two clips OVERLAP: the next clip starts a little before this one ends, and
// for that moment both are on screen, blended. effTrans = how long that overlap really is
// (never more than half of either clip, so two transitions on one clip never collide).
// two neighbouring clips that are just the two halves of one split (same file, the second starts exactly where
// the first ends, same speed). The video simply continues, so there is nothing to swap.
function contiguous(i) {
  const a = clips[i];
  const b = clips[i + 1];
  return !!a && !!b && a.mid === b.mid && a.speed === b.speed && sameRamp(a.ramp, b.ramp) && Math.abs(b.start - a.end) < 0.002;
}

// HOW A TRANSITION GETS ITS FOOTAGE (this is how Final Cut Pro and Premiere do it too)
// A transition blends the end of one clip with the start of the next, so for its whole length BOTH clips have to be
// playing. Where does the extra footage come from?
//   1. From the parts of the clips that are not used. If you trimmed a clip, or split a longer video and took a piece
//      out, there is footage "around the cut" that is not on the timeline. The transition uses that, centred on the
//      cut, so nothing overlaps and the video does NOT get shorter. (Two halves of ONE split video always have it.)
//   2. If there is not enough spare footage (clips you have not trimmed), the two clips overlap by what is missing.
//      The video gets that much shorter. This is what Final Cut calls a "full overlap", and what apps like InShot do.
// cutInfo(i) works out, for the cut after clip i:
//   d  = how long the transition really is   (never more than half of a clip's footage on each side of the cut)
//   xa = seconds of spare footage used AFTER the end of clip i
//   xb = seconds of spare footage used BEFORE the start of clip i+1
//   r  = how much the two clips have to overlap (0 when there is enough spare footage)
function cutInfo(i) {
  const a = clips[i];
  const b = clips[i + 1];
  if (!a || !b || !a.trans) return null;
  const durA = durOf(a);
  const durB = durOf(b);
  const hA = Math.max(0, tauOfSrc(a, mediaOf(a).duration) - durOf(a));   // spare footage after the end of A
  const hB = Math.max(0, -tauOfSrc(b, 0));                          // spare footage before the start of B
  const make = (d) => {
    let xa = Math.min(hA, d / 2);
    let xb = Math.min(hB, d / 2);
    let rem = d - xa - xb;
    if (rem > 0) { const ea = Math.min(hA - xa, rem); xa += ea; rem -= ea; }
    if (rem > 0) { const eb = Math.min(hB - xb, rem); xb += eb; rem -= eb; }
    return { d, xa, xb, r: Math.max(0, rem) };
  };
  const fits = (n) => n.r + n.xb <= durA / 2 + 1e-9 && n.r + n.xa <= durB / 2 + 1e-9;
  const want = Math.min(a.trans.dur, durA, durB);
  let info = make(want);
  if (!fits(info)) {
    let lo = 0;
    let hi = want;
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) / 2;
      if (fits(make(mid))) lo = mid; else hi = mid;
    }
    info = make(lo);
  }
  if (info.d < 0.05) return null;
  info.same = contiguous(i);
  return info;
}

// how much the clips overlap at the cut after clip i (0 when the transition has enough spare footage)
function effTrans(i) {
  const n = cutInfo(i);
  return n ? n.r : 0;
}

// the transition of cut i on the timeline: W0 = where it starts, W1 = where it ends
function cutWin(i, starts) {
  const n = cutInfo(i);
  if (!n) return null;
  const s = starts || clipStarts();
  const Ts = s[i + 1];                          // where clip i+1 starts
  const Te = s[i] + durOf(clips[i]);            // where clip i ends
  return Object.assign({}, n, { Ts, Te, W0: Ts - n.xb, W1: Te + n.xa });
}

// where on the timeline the transition of cut i happens
function transSpan(i) {
  const w = cutWin(i);
  if (w) return { start: w.W0, end: w.W1 };
  const T = startOf(i + 1);
  return { start: T, end: T };
}

function clipStarts() {
  const s = [];
  let t = 0;
  for (let i = 0; i < clips.length; i++) {
    s.push(t);
    t += durOf(clips[i]) - effTrans(i);
  }
  return s;
}
const startOf = (i) => clipStarts()[i];

function totalDur() {
  if (!clips.length) return 0;
  const s = clipStarts();
  const last = clips.length - 1;
  return s[last] + durOf(clips[last]);
}

// the clip that "owns" timeline time tt = the first clip that has not ended yet
function ownerAt(tt) {
  const s = clipStarts();
  for (let i = 0; i < clips.length - 1; i++) {
    const n = cutInfo(i);
    // a clip stays the main one until the end of its transition (it plays on into its spare footage)
    const swap = s[i] + durOf(clips[i]) + (n && !n.same ? n.xa : 0);
    if (tt < swap) return i;
  }
  return clips.length - 1;
}

// where in the ORIGINAL video clip i is at timeline time tt
function srcTimeOf(i, tt) {
  const c = clips[i];
  return clamp(srcOfTau(c, tt - startOf(i)), 0, mediaOf(c).duration);   // can go beyond the clip into its spare footage
}

// the transition happening at timeline time tt (or null): p goes 0 -> 1 from the old clip to the new one
function transitionAt(tt) {
  if (clips.length < 2) return null;
  const s = clipStarts();
  const i = ownerAt(tt);
  // (on a split the transition is centred on the cut, so it can also reach into the clip after the cut)
  for (const k of [i, i - 1]) {
    if (k < 0 || k >= clips.length - 1) continue;
    const w = cutWin(k, s);
    if (w && tt >= w.W0 && tt <= w.W1) {
      return { i: k, type: clips[k].trans.type, p: clamp((tt - w.W0) / w.d, 0, 1), d: w.d, same: w.same, bg: clips[k].trans.bg, bgColor: clips[k].trans.bgColor };
    }
  }
  return null;
}

function h(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2800);
}

// ---------- small icons ----------
const ICON_PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/></svg>';
function setPlayUI(playing) {
  playBtn.innerHTML = (playing ? ICON_PAUSE : ICON_PLAY) + '<span>' + (playing ? 'Pause' : 'Play') + '</span>';
}

// sliders show how full they are (the silver part)
function paintRange(input) {
  const min = Number(input.min);
  const max = Number(input.max);
  const pct = max > min ? ((Number(input.value) - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fill', pct + '%');
}

// ---------- WebGL setup ----------
// no antialias = we only draw flat pictures
const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
if (!gl) fileName.textContent = 'WebGL is not available on this laptop';

// draws one rectangle covering the whole canvas and tells the shader which spot each pixel reads
const VERTEX_SRC = `
  attribute vec2 aPos;
  varying vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

function compile(type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.error('Shader problem in "' + label + '":', gl.getShaderInfoLog(shader));
  }
  return shader;
}

function buildProgram(fragSrc, label) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SRC, label));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragSrc, label));
  gl.bindAttribLocation(program, 0, 'aPos');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error('Link problem in "' + label + '":', gl.getProgramInfoLog(program));
  }
  const loc = (n) => gl.getUniformLocation(program, n);
  return {
    program,
    uTex: loc('uTex'), uTex2: loc('uTex2'), uTime: loc('uTime'), uLen: loc('uLen'),
    uAmount: loc('uAmount'), uDir: loc('uDir'), uP: loc('uP'), uRes: loc('uRes'),
    uVidAspect: loc('uVidAspect'), uZoom: loc('uZoom'), uPos: loc('uPos'), uFit: loc('uFit'), uCrop: loc('uCrop'), uNeedBg: loc('uNeedBg'),
    uOpacity: loc('uOpacity'), uBgOn: loc('uBgOn'), uBgAspect: loc('uBgAspect'), uBg: loc('uBg'),
    uPrev: loc('uPrev'), uBlendOn: loc('uBlendOn'), uBlend: loc('uBlend'),
    uMask: loc('uMask'), uMaskMode: loc('uMaskMode'),
    uFlow: loc('uFlow'), uFlowOn: loc('uFlowOn'), uFlowSize: loc('uFlowSize'),
    uBgMode: loc('uBgMode'), uBgCol1: loc('uBgCol1'), uBgCol2: loc('uBgCol2'), uBgAngle: loc('uBgAngle'),
    uBehind: loc('uBehind'), uBehindOn: loc('uBehindOn'), uShape: loc('uShape'), uRound: loc('uRound')
  };
}

function makeTexture() {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}

// Auto edit lives in its own file; it adds its own tab when it has loaded
(function loadAutoFile() {
  const tag = document.createElement('script');
  tag.src = 'auto.js';
  document.head.appendChild(tag);
})();

// the caption and lyric line editor lives in its own file
(function loadLinesFile() {
  const tag = document.createElement('script');
  tag.src = 'lines.js';
  document.head.appendChild(tag);
})();

// optical flow lives in its own file; it starts working as soon as that file has loaded
(function loadFlowFile() {
  const tag = document.createElement('script');
  tag.src = 'flow.js';
  tag.onload = () => { if (typeof OpticalFlow !== 'undefined') OpticalFlow.init(gl, compile); };
  document.head.appendChild(tag);
})();

let videoTex = null;           // where each frame of the playing clip is copied to
let videoTex2 = null;          // where each frame of the incoming clip is copied to (transitions)
let lightPreview = false;      // layouts: the other cells update every second picture while playing (the export is never affected)
let frameTick = 0;
let cutoutGpu = null;          // the program that draws a cutout card (a colour card with letters punched out of it)
let layerGpu = null;           // the little program that draws text / pictures / videos on top
let thumbBTex = null;          // a plain grey picture, used as "the next clip" in transition previews
const fboTex = [null, null, null];   // 3 spare pictures: effects are stacked on them, and a transition needs two at once
const fbo = [null, null, null];
let layerTargetFbo = null;   // where drawLayers puts the text and overlays: null = the screen. An effect that also hits the text draws them into a spare picture first.
let fboW = 0;
let fboH = 0;
// text, pictures and videos the user put BEHIND the video are drawn here first (see-through where there is nothing)
let behindTex = null;
let behindFbo = null;
let frameBehind = null;       // for the frame being drawn: that picture, or null when nothing is behind the video

function setupGL() {
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  Object.keys(SHADERS).forEach((id) => {
    SHADERS[id].gpu = buildProgram(SHADER_HEAD + SHADERS[id].body, id);
  });

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  videoTex = makeTexture();
  videoTex2 = makeTexture();

  // 8x8 diagonal gradient, dark grey to silver
  thumbBTex = makeTexture();
  const g = new Uint8Array(8 * 8 * 4);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const v = 70 + Math.round((150 * (x + (7 - y))) / 14);
      const i = (y * 8 + x) * 4;
      g[i] = v; g[i + 1] = v; g[i + 2] = v + 6; g[i + 3] = 255;
    }
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 8, 8, 0, gl.RGBA, gl.UNSIGNED_BYTE, g);
  layerGpu = buildLayerProgram();
  if (typeof OpticalFlow !== 'undefined') OpticalFlow.init(gl, compile);
  cutoutGpu = null;                    // made when a cutout card is first drawn
}
if (gl) setupGL();

function ensureFbos(w, hh) {
  if (fbo[0] && fboW === w && fboH === hh) return;
  for (let k = 0; k < 3; k++) {
    if (!fboTex[k]) {
      fboTex[k] = makeTexture();
      fbo[k] = gl.createFramebuffer();
    }
    gl.bindTexture(gl.TEXTURE_2D, fboTex[k]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, hh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[k]);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex[k], 0);
    // clearing makes the graphics driver create the picture now, not at the moment an effect first needs it
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  if (!behindTex) { behindTex = makeTexture(); behindFbo = gl.createFramebuffer(); }
  gl.bindTexture(gl.TEXTURE_2D, behindTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, hh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, behindFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, behindTex, 0);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  fboW = w;
  fboH = hh;
}

// ---------- warm-up: no pause the first time an effect shows up ----------
// The graphics driver only finishes building a shader the FIRST time it is drawn with, and that takes a moment,
// so the first time an effect / filter / transition appeared the preview paused. So right after the app opens,
// every shader is drawn once in secret (a few per frame, so the app stays responsive).
// By the time you add an effect it is already built.
const warmQueue = gl ? Object.keys(SHADERS) : [];
function warmUpStep() {
  if (!gl || !warmQueue.length) return;
  if (!exporting) {
    ensureFbos(canvas.width, canvas.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo[0]);
    gl.viewport(0, 0, 64, 64);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, thumbBTex);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, thumbBTex);
    for (let n = 0; n < 3 && warmQueue.length; n++) {
      const warmFx = SHADERS[warmQueue.shift()];
      const g = warmFx.gpu;
      gl.useProgram(g.program);
      gl.uniform1i(g.uTex, 0);
      gl.uniform1i(g.uTex2, 1);
      gl.uniform1f(g.uTime, 0.5);
      gl.uniform1f(g.uLen, 1);
      gl.uniform1f(g.uAmount, 0.5);
      gl.uniform1f(g.uDir, 1);
      gl.uniform4fv(g.uP, paramVec(warmFx, null));
      gl.uniform2f(g.uRes, 64, 64);
      gl.uniform1f(g.uVidAspect, 1.7778);
      gl.uniform1f(g.uZoom, 1);
      gl.uniform2f(g.uPos, 0, 0);
      gl.uniform1f(g.uFit, 0);
      gl.uniform1f(g.uNeedBg, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  requestAnimationFrame(warmUpStep);
}
if (gl) requestAnimationFrame(warmUpStep);

// copies the current picture of a video player into a texture.
// (This has to stay a full texImage2D every frame. A cheaper "overwrite" version made the graphics driver
// reject the copy on some laptops, which left the preview blank.)
function uploadVideo(tex, el) {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
}

// if the graphics card / driver resets (it can happen) the picture used to stay blank for good.
// Now the app builds all its graphics again by itself.
if (gl) {
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    toast('The graphics were reset. Recovering...');
  });
  canvas.addEventListener('webglcontextrestored', () => {
    setupGL();
    for (let k = 0; k < 3; k++) { fboTex[k] = null; fbo[k] = null; }
    fboW = 0;
    fboH = 0;
    textCache.clear();
    layerFiles.forEach((f) => { f.tex = null; });
    layerRt.forEach((r) => { r.tex = null; r.ready = false; });
    warmQueue.length = 0;
    dirty = true;
    toast('Graphics recovered');
  });
}


// ================= text, pictures and videos on top of (or behind) the clips =================
const LAYER_FONT_GROUPS = [
  { name: 'On every computer', fonts: [
    { id: 'Arial Black' }, { id: 'Impact' }, { id: 'Segoe UI' }, { id: 'Bahnschrift' }, { id: 'Trebuchet MS' },
    { id: 'Georgia' }, { id: 'Times New Roman' }, { id: 'Courier New' }, { id: 'Segoe Script' }, { id: 'Verdana' }
  ] },
  { name: 'Magazine and editorial', fonts: [
    { id: 'Playfair Display', italic: true }, { id: 'DM Serif Display', bold: false, italic: true }, { id: 'Abril Fatface', bold: false },
    { id: 'Bodoni Moda', italic: true }, { id: 'Cormorant Garamond', italic: true }, { id: 'Fraunces', italic: true },
    { id: 'Gloock', bold: false }, { id: 'Italiana', bold: false }, { id: 'Cinzel' },
    { id: 'Prata', bold: false }, { id: 'Yeseva One', bold: false }, { id: 'Young Serif', bold: false },
    { id: 'Rozha One', bold: false }, { id: 'Libre Caslon Display', bold: false }
  ] },
  { name: 'Modern and clean', fonts: [
    { id: 'Montserrat', italic: true }, { id: 'Syne' }, { id: 'Unbounded' },
    { id: 'Space Grotesk' }, { id: 'Sora' }, { id: 'Outfit' },
    { id: 'Bricolage Grotesque' }, { id: 'DM Sans', italic: true }, { id: 'Archivo', italic: true }
  ] },
  { name: 'Bold and cover art', fonts: [
    { id: 'Bebas Neue', bold: false }, { id: 'Anton', bold: false }, { id: 'Oswald' },
    { id: 'League Gothic', bold: false }, { id: 'Archivo Black', bold: false }, { id: 'Big Shoulders Display' },
    { id: 'Dela Gothic One', bold: false }, { id: 'Bowlby One', bold: false }, { id: 'Alfa Slab One', bold: false },
    { id: 'Staatliches', bold: false }
  ] },
  { name: 'Script and brush', fonts: [
    { id: 'Pacifico', bold: false }, { id: 'Permanent Marker', bold: false }, { id: 'Caveat' },
    { id: 'Dancing Script' }, { id: 'Great Vibes', bold: false }, { id: 'Sacramento', bold: false },
    { id: 'Yellowtail', bold: false }, { id: 'Kaushan Script', bold: false }, { id: 'Satisfy', bold: false },
    { id: 'Rock Salt', bold: false }, { id: 'Allura', bold: false }, { id: 'Homemade Apple', bold: false }
  ] },
  { name: 'Retro and fun', fonts: [
    { id: 'Monoton', bold: false }, { id: 'Limelight', bold: false }, { id: 'Righteous', bold: false },
    { id: 'Bungee', bold: false }, { id: 'Bungee Shade', bold: false }, { id: 'Rubik Glitch', bold: false },
    { id: 'Rubik Mono One', bold: false }, { id: 'Press Start 2P', bold: false }, { id: 'Orbitron' },
    { id: 'Audiowide', bold: false }, { id: 'Lobster', bold: false }, { id: 'Shrikhand', bold: false },
    { id: 'Faster One', bold: false }, { id: 'Major Mono Display', bold: false }, { id: 'Zen Dots', bold: false }
  ] },
];
const LAYER_FONTS = LAYER_FONT_GROUPS.reduce((a, g) => a.concat(g.fonts.map((f) => ({ id: f.id, name: f.id }))), []);
const fontInfo = (id) => { for (const g of LAYER_FONT_GROUPS) { const f = g.fonts.find((x) => x.id === id); if (f) return f; } return {}; };

const LAYER_ANIMS = [
  { id: 'none', name: 'None' },
  { id: 'fade', name: 'Fade' },
  { id: 'pop', name: 'Pop' },
  { id: 'zoom', name: 'Zoom' },
  { id: 'slideup', name: 'Slide up' },
  { id: 'slidedown', name: 'Slide down' },
  { id: 'slideleft', name: 'Slide left' },
  { id: 'slideright', name: 'Slide right' },
  { id: 'drop', name: 'Drop and bounce' },
  { id: 'shake', name: 'Shake' },
  { id: 'slam', name: 'Slam (big to normal)' },
  { id: 'swing', name: 'Swing (a tag swinging in)' },
  { id: 'bounce', name: 'Bounce (hops in)' },
  { id: 'sweepup', name: 'Sweep up (across the picture)' },
  { id: 'sweepdown', name: 'Sweep down (across the picture)' },
  { id: 'type', name: 'Typewriter (text only)' },
  { id: 'words', name: 'Word by word (text only)' },
  { id: 'lines', name: 'Line by line (text only)' }
];
// these only make sense for text, so pictures and videos do not get them
const TEXT_ONLY_ANIMS = ['type', 'words', 'lines'];

function buildLayerProgram() {
  const vs = `
    attribute vec2 aPos;
    uniform vec2 uPx;       // the canvas size in pixels
    uniform vec2 uCenter;   // where the middle of the layer is (-1 to 1)
    uniform vec2 uHalf;     // half the size of the part that is shown, in pixels
    uniform vec2 uShift;    // moves the shown part when the picture is cropped (pixels, before turning)
    uniform vec4 uCrop;     // how much is cut away: left, right, top, bottom (0 to 1)
    uniform float uRot;
    varying vec2 vUv;
    varying vec2 vPos;
    void main() {
      vec2 p = aPos * uHalf + uShift;
      float c = cos(uRot);
      float s = sin(uRot);
      p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
      gl_Position = vec4(uCenter + p / (uPx * 0.5), 0.0, 1.0);
      vec2 keep = max(vec2(0.05), vec2(1.0 - uCrop.x - uCrop.y, 1.0 - uCrop.z - uCrop.w));
      vUv = vec2(uCrop.x, uCrop.w) + (aPos * 0.5 + 0.5) * keep;
      vPos = aPos;
    }`;
  const fs = `
    precision highp float;
    varying vec2 vUv;
    varying vec2 vPos;
    uniform sampler2D uTex;
    uniform float uOpacity;
    uniform vec2 uBox;      // half size of the shown part, in pixels
    uniform float uRad;     // how round the corners are, in pixels (0 = square). Only for the rectangle shape.
    uniform float uShape;   // 0 rectangle, 1 circle / oval, 2 squircle, 3 diamond, 4 hexagon
    uniform float uHue;     // turns every colour around the colour wheel by this many radians (the flowing rainbow text)
    ${SHAPE_FN_GLSL}
    const mat3 YIQ_FROM_RGB = mat3(0.299, 0.596, 0.211, 0.587, -0.274, -0.523, 0.114, -0.322, 0.312);
    const mat3 RGB_FROM_YIQ = mat3(1.0, 1.0, 1.0, 0.956, -0.272, -1.106, 0.621, -0.647, 1.703);
    void main() {
      float a = 1.0;
      if (uShape > 0.5 || uRad > 0.5) a = shapeAlpha(vPos, uBox, uShape, uRad);
      vec4 c = texture2D(uTex, vUv);
      if (abs(uHue) > 0.0001) {
        vec3 y = YIQ_FROM_RGB * c.rgb;
        float s = sin(uHue);
        float k = cos(uHue);
        y.yz = vec2(y.y * k - y.z * s, y.y * s + y.z * k);
        c.rgb = RGB_FROM_YIQ * y;
      }
      gl_FragColor = c * (a * uOpacity);
    }`;
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vs, 'layer'));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs, 'layer'));
  gl.bindAttribLocation(program, 0, 'aPos');
  gl.linkProgram(program);
  const loc = (n) => gl.getUniformLocation(program, n);
  return {
    program, uTex: loc('uTex'), uPx: loc('uPx'), uCenter: loc('uCenter'), uHalf: loc('uHalf'), uRot: loc('uRot'), uOpacity: loc('uOpacity'),
    uShift: loc('uShift'), uCrop: loc('uCrop'), uBox: loc('uBox'), uRad: loc('uRad'), uShape: loc('uShape'), uHue: loc('uHue')
  };
}

// ---------- cutout card: a card over the whole picture with the letters punched out ----------
// The text picture is only used for its shape (its alpha). Where the letters are, the video shows through. Everywhere else
// the card covers it. Optional: an outline on the card around the letters, and a soft shadow just inside the letters
// (the card's edge casting a shadow on the video), so the letters stay readable on busy footage.
function buildCutoutProgram() {
  const vs = `
    attribute vec2 aPos;
    void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;
  const fs = `
    precision highp float;
    uniform sampler2D uTex;     // the letters: their shape is in the alpha
    uniform vec2 uPx;           // the canvas size in pixels
    uniform vec2 uMid;          // the middle of the text, in pixels from the bottom-left corner
    uniform vec2 uSize;         // the size of the text picture on the canvas, in pixels
    uniform float uRot;         // turned counter-clockwise, in radians
    uniform vec3 uCol1;
    uniform vec3 uCol2;
    uniform float uGrad;        // 0 = one colour, 1 = a gradient
    uniform float uAngle;       // the direction of the gradient in degrees (90 = top to bottom)
    uniform float uOpacity;     // how solid the card is
    uniform float uOutW;        // outline width in pixels (0 = none)
    uniform vec3 uOutCol;
    uniform float uShadow;      // 0 to 1
    uniform float uShadowR;     // how soft the shadow is, in pixels
    float holeAt(vec2 frag) {
      vec2 d = frag - uMid;
      float c = cos(uRot);
      float s = sin(uRot);
      vec2 uv = vec2(c * d.x + s * d.y, -s * d.x + c * d.y) / uSize + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
      return texture2D(uTex, uv).a;
    }
    void main() {
      vec2 f = gl_FragCoord.xy;
      float m = holeAt(f);
      vec2 pc = (f / uPx - 0.5) * vec2(uPx.x / uPx.y, 1.0);
      float ang = radians(uAngle);
      vec2 dir = vec2(cos(ang), -sin(ang));
      float reach = 0.5 * (abs(dir.x) * uPx.x / uPx.y + abs(dir.y));
      float gt = clamp(dot(pc, dir) / reach * 0.5 + 0.5, 0.0, 1.0);
      vec3 card = mix(uCol1, uCol2, uGrad * gt);
      float a = (1.0 - m) * uOpacity;
      vec3 rgb = card * a;
      float alpha = a;
      if (uOutW > 0.5) {
        // the outline: the hole grown by the outline width, minus the hole = a ring just outside the letters
        float grown = m;
        for (int i = 0; i < 16; i++) {
          float t = 6.2831853 * floor(float(i) * 0.5) / 8.0;
          float r = mod(float(i), 2.0) < 0.5 ? uOutW : uOutW * 0.5;
          grown = max(grown, holeAt(f + vec2(cos(t), sin(t)) * r));
        }
        float ra = clamp(grown - m, 0.0, 1.0) * uOpacity;
        rgb = uOutCol * ra + rgb * (1.0 - ra);
        alpha = ra + alpha * (1.0 - ra);
      }
      if (uShadow > 0.001 && m > 0.001) {
        // the shadow inside the letters: dark where the card is just above (light comes from the top)
        float seen = 0.0;
        vec2 base = f + vec2(0.0, uShadowR * 0.6);
        for (int i = 0; i < 8; i++) {
          float t = 6.2831853 * float(i) / 8.0;
          seen += holeAt(base + vec2(cos(t), sin(t)) * uShadowR);
        }
        seen = (seen + holeAt(base)) / 9.0;
        float sh = m * (1.0 - seen) * uShadow * 0.75;
        alpha = clamp(alpha + sh * (1.0 - alpha), 0.0, 1.0);
      }
      gl_FragColor = vec4(rgb, alpha);
    }`;
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vs, 'cutout'));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fs, 'cutout'));
  gl.bindAttribLocation(program, 0, 'aPos');
  gl.linkProgram(program);
  const loc = (n) => gl.getUniformLocation(program, n);
  const out = { program };
  ['uTex', 'uPx', 'uMid', 'uSize', 'uRot', 'uCol1', 'uCol2', 'uGrad', 'uAngle', 'uOpacity', 'uOutW', 'uOutCol', 'uShadow', 'uShadowR'].forEach((n) => { out[n] = loc(n); });
  return out;
}

// the letters of a cutout card only matter by their shape, so they are drawn plain white
const cutoutMaskOf = (L) => Object.assign({}, L, { stroke: false, shadow: false, glow: false, bg: false, color: '#ffffff', fillAlpha: 1, cutout: false });

const easeOutBackJS = (x) => { const y = x - 1; return 1 + 2.70158 * y * y * y + 1.70158 * y * y; };
function easeOutBounceJS(x) {
  const n = 7.5625;
  const d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) { const t = x - 1.5 / d; return n * t * t + 0.75; }
  if (x < 2.5 / d) { const t = x - 2.25 / d; return n * t * t + 0.9375; }
  const t = x - 2.625 / d;
  return n * t * t + 0.984375;
}

// ---------- text motion presets: every letter / word / line moves by itself, one after the other ----------
// A preset says WHAT is split up (unit: letter, word or line), where each piece starts (from: opacity o, sideways dx in
// widths of the piece, up/down dy in heights of the piece (positive = from below), size sc, height sy), how it eases,
// and how much of the time is spent on the stagger (stagger: 0 = all pieces at once, 0.8 = a long wave).
// The user can change break-into, stagger, easing and order on top of this (they are kept on animIn / animOut).
const TEXT_EASES = [
  { id: 'out', name: 'Smooth stop' },
  { id: 'inout', name: 'Smooth start and stop' },
  { id: 'back', name: 'Overshoot' },
  { id: 'bounce', name: 'Bounce' },
  { id: 'linear', name: 'Even' }
];
const EASE_FN = {
  out: (k) => 1 - Math.pow(1 - k, 3),
  inout: (k) => k * k * (3 - 2 * k),
  back: (k) => easeOutBackJS(k),
  bounce: (k) => easeOutBounceJS(k),
  linear: (k) => k
};
const TEXT_ORDERS = [
  { id: 'forward', name: 'First to last' },
  { id: 'backward', name: 'Last to first' },
  { id: 'center', name: 'From the middle out' },
  { id: 'random', name: 'Random' }
];
const TEXT_UNITS = [
  { id: 'default', name: 'As the preset says' },
  { id: 'letter', name: 'Letters' },
  { id: 'word', name: 'Words' },
  { id: 'line', name: 'Lines' }
];
const TEXT_MOTIONS = [
  { id: 'tp_riseword', name: 'Rise, word by word', unit: 'word', from: { o: 0, dy: 0.7 }, ease: 'out', stagger: 0.6, order: 'forward' },
  { id: 'tp_riseletter', name: 'Rise, letter by letter', unit: 'letter', from: { o: 0, dy: 0.6 }, ease: 'out', stagger: 0.7, order: 'forward' },
  { id: 'tp_popword', name: 'Pop, word by word', unit: 'word', from: { o: 0, sc: 0.3 }, ease: 'back', stagger: 0.55, order: 'forward' },
  { id: 'tp_popletter', name: 'Pop, letter by letter', unit: 'letter', from: { o: 0, sc: 0.3 }, ease: 'back', stagger: 0.65, order: 'forward' },
  { id: 'tp_dropletter', name: 'Drop and bounce, letter by letter', unit: 'letter', from: { o: 0, dy: -1.4 }, ease: 'bounce', stagger: 0.6, order: 'forward' },
  { id: 'tp_fadeword', name: 'Fade, word by word', unit: 'word', from: { o: 0 }, ease: 'inout', stagger: 0.5, order: 'forward' },
  { id: 'tp_fadeletter', name: 'Fade, letter by letter', unit: 'letter', from: { o: 0 }, ease: 'inout', stagger: 0.8, order: 'forward' },
  { id: 'tp_slideline', name: 'Slide in, line by line', unit: 'line', from: { o: 0, dx: -0.5 }, ease: 'out', stagger: 0.5, order: 'forward' },
  { id: 'tp_unfoldword', name: 'Unfold, word by word', unit: 'word', from: { o: 0, sy: 0.05 }, ease: 'back', stagger: 0.55, order: 'forward' },
  { id: 'tp_middleletter', name: 'Letters from the middle', unit: 'letter', from: { o: 0, sc: 0.2 }, ease: 'back', stagger: 0.65, order: 'center' },
  // the letters rise in one by one, then keep waving gently for as long as the text is on screen
  { id: 'tp_waveletter', name: 'Wave, letter by letter (keeps waving)', unit: 'letter', from: { o: 0, dy: 0.5 }, ease: 'out', stagger: 0.7, order: 'forward', wave: true },
  // more ways in
  { id: 'tp_swoopword', name: 'Swoop in from the side, word by word', unit: 'word', from: { o: 0, dx: -1.3 }, ease: 'out', stagger: 0.55, order: 'forward' },
  { id: 'tp_zoomword', name: 'Zoom down, word by word', unit: 'word', from: { o: 0, sc: 2.4 }, ease: 'out', stagger: 0.55, order: 'forward' },
  { id: 'tp_dropword', name: 'Drop in and bounce, word by word', unit: 'word', from: { o: 0, dy: -1.3 }, ease: 'bounce', stagger: 0.55, order: 'forward' },
  { id: 'tp_stretchletter', name: 'Stretch up, letter by letter', unit: 'letter', from: { o: 0, sy: 2.6, sc: 0.7 }, ease: 'back', stagger: 0.65, order: 'forward' },
  { id: 'tp_unfoldletter', name: 'Unfold, letter by letter', unit: 'letter', from: { o: 0, sy: 0.05 }, ease: 'back', stagger: 0.65, order: 'forward' },
  { id: 'tp_sliderightline', name: 'Slide in from the right, line by line', unit: 'line', from: { o: 0, dx: 0.6 }, ease: 'out', stagger: 0.5, order: 'forward' }
];
const MOTION_BY_ID = {};
TEXT_MOTIONS.forEach((m) => { MOTION_BY_ID[m.id] = m; });

// the order the pieces go in: rank[i] = when piece i goes (0 = first)
function unitRanks(n, order, seed) {
  const idx = Array.from({ length: n }, (_, i) => i);
  if (order === 'backward') idx.reverse();
  else if (order === 'center') idx.sort((a, b) => Math.abs(a - (n - 1) / 2) - Math.abs(b - (n - 1) / 2) || a - b);
  else if (order === 'random') {
    let x = (seed >>> 0) || 1;
    const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = idx[i]; idx[i] = idx[j]; idx[j] = t; }
  }
  const rank = new Array(n);
  idx.forEach((piece, r) => { rank[piece] = r; });
  return rank;
}

// where each letter / word / line of a text sits, measured the same way textTexture draws it. Each piece comes back as
//   { s: its text, cx, cy: where its middle is, from the middle of the whole text picture (in the unstretched size) }
// and w0, hh0 = the size of the whole text picture (unstretched).
const unitLayoutCache = new Map();
function textUnitLayout(L, kind) {
  const H = canvas.height;
  let txt = L.text || '';
  if (L.upper) txt = txt.toUpperCase();
  if (!txt.trim()) return null;
  const key = [kind, txt, L.font, L.size, L.bold, L.italic, L.tracking, L.lineH, L.align, L.stroke, L.strokeW, L.shadow, L.shadowAmt, L.glow, H].join('|');
  const hit = unitLayoutCache.get(key);
  if (hit) return hit;
  const px = Math.max(8, Math.round(L.size * H));
  const c2 = document.createElement('canvas');
  const g2 = c2.getContext('2d');
  const bold = L.bold && fontInfo(L.font).bold !== false;
  g2.font = (L.italic ? 'italic ' : '') + (bold ? '700 ' : '400 ') + px + 'px "' + L.font + '", "Segoe UI", Arial, sans-serif';
  const hasSpacing = 'letterSpacing' in g2;
  const track = hasSpacing ? (L.tracking || 0) * px : 0;
  if (hasSpacing) g2.letterSpacing = track + 'px';
  g2.textBaseline = 'middle';
  const lines = txt.split('\n');
  const metrics = lines.map((ln) => g2.measureText(ln));
  const widths = metrics.map((m) => m.width);
  const reach = Math.max(0, ...metrics.map((m) => Math.max(m.actualBoundingBoxAscent || 0, m.actualBoundingBoxDescent || 0)));
  const lineH = px * (L.lineH || 1.22);
  const strokeW = L.stroke ? Math.max(1, px * L.strokeW) : 0;
  const sh = L.shadow ? (L.shadowAmt === undefined ? 1 : L.shadowAmt) : 0;
  const fx = sh > 0 || L.glow ? px * 0.3 : 0;
  const margin = px * 0.08;
  const pad = margin + strokeW / 2 + fx;
  const extra = Math.max(0, Math.ceil(reach + 2 - margin - lineH / 2));
  const w0 = Math.ceil(Math.max(px * 0.5, ...widths) + pad * 2);
  const hh0 = Math.ceil(lines.length * lineH + pad * 2 + extra * 2);
  const nudge = L.align === 'center' ? ((L.tracking || 0) * px) / 2 : 0;
  const tx = (L.align === 'left' ? pad : L.align === 'right' ? w0 - pad : w0 / 2) + nudge;
  const units = [];
  lines.forEach((ln, i) => {
    const left = L.align === 'left' ? tx : L.align === 'right' ? tx - widths[i] : tx - widths[i] / 2;
    const cy = pad + extra + lineH * (i + 0.5) - hh0 / 2;
    const span = (a, b) => {                                   // the visible part of ln.slice(a, b), as left and right edges
      const x0 = left + (a === 0 ? 0 : g2.measureText(ln.slice(0, a)).width);
      const x1 = left + g2.measureText(ln.slice(0, b)).width - track;      // (the letter spacing after the last letter is not visible)
      return [x0, x1];
    };
    if (kind === 'line') {
      if (ln.trim()) { const [x0, x1] = span(0, ln.length); units.push({ s: ln, cx: (x0 + x1) / 2 - w0 / 2, cy }); }
    } else if (kind === 'word') {
      const re = /\S+/g;
      let m;
      while ((m = re.exec(ln))) { const [x0, x1] = span(m.index, m.index + m[0].length); units.push({ s: m[0], cx: (x0 + x1) / 2 - w0 / 2, cy }); }
    } else {
      for (let j = 0; j < ln.length; j++) {
        if (/\s/.test(ln[j])) continue;
        const [x0, x1] = span(j, j + 1);
        units.push({ s: ln[j], cx: (x0 + x1) / 2 - w0 / 2, cy });
      }
    }
  });
  const out = { units, w0, hh0 };
  unitLayoutCache.set(key, out);
  if (unitLayoutCache.size > 60) unitLayoutCache.delete(unitLayoutCache.keys().next().value);
  return out;
}

// WORDS GROW BIGGER. L.grow = 0 to 1.5: every word is bigger than the one before it. The middle word keeps the normal size, so
// the line is about as wide as it would be without growing. Returns where every word sits (from the middle of the whole text).
const growCache = new Map();
function growLayout(L) {
  const H = canvas.height;
  let txt = L.text || '';
  if (L.upper) txt = txt.toUpperCase();
  if (!txt.trim()) return null;
  const key = [txt, L.font, L.size, L.bold, L.italic, L.tracking, L.lineH, L.align, L.grow, H].join('|');
  const hit = growCache.get(key);
  if (hit) return hit;
  const px = Math.max(8, Math.round(L.size * H));
  const g2 = document.createElement('canvas').getContext('2d');
  const bold = L.bold && fontInfo(L.font).bold !== false;
  const hasSpacing = 'letterSpacing' in g2;
  const fontAt = (k) => (L.italic ? 'italic ' : '') + (bold ? '700 ' : '400 ') + Math.max(6, px * k) + 'px \"' + L.font + '\", \"Segoe UI\", Arial, sans-serif';
  const track = hasSpacing ? (L.tracking || 0) * px : 0;
  const lines = txt.split('\n');
  const n = lines.reduce((a, ln) => a + (ln.match(/\S+/g) || []).length, 0);
  if (!n) return null;
  const mean = 1 + L.grow / 2;
  let wi = 0;
  let letters = 0;
  const rows = lines.map((ln) => {
    const words = [];
    const re = /\S+/g;
    let m;
    while ((m = re.exec(ln))) {
      const f = (1 + L.grow * (n > 1 ? wi / (n - 1) : 0)) / mean;
      wi++;
      g2.font = fontAt(f);
      if (hasSpacing) g2.letterSpacing = track * f + 'px';
      words.push({ s: m[0], f, w: g2.measureText(m[0]).width - track * f, off: letters });
      letters += m[0].length;
    }
    // the gaps between the words
    words.forEach((w, i) => {
      if (!i) { w.gap = 0; return; }
      const k = (words[i - 1].f + w.f) / 2;
      g2.font = fontAt(k);
      if (hasSpacing) g2.letterSpacing = track * k + 'px';
      w.gap = g2.measureText(' ').width;
    });
    const lw = words.reduce((a, w) => a + w.w + w.gap, 0);
    return { words, lw, maxF: Math.max(1, ...words.map((w) => w.f)) };
  });
  const maxLW = Math.max(px, ...rows.map((rw) => rw.lw));
  const lineH = px * (L.lineH || 1.22);
  const hh0 = rows.reduce((a, rw) => a + lineH * rw.maxF, 0);
  const units = [];
  let y = -hh0 / 2;
  rows.forEach((rw) => {
    const lh = lineH * rw.maxF;
    let x = L.align === 'left' ? -maxLW / 2 : L.align === 'right' ? maxLW / 2 - rw.lw : -rw.lw / 2;
    rw.words.forEach((w) => {
      x += w.gap;
      // the words sit on one line: a smaller word is moved down a little so the bottoms of the letters line up
      units.push({ s: w.s, f: w.f, off: w.off, cx: x + w.w / 2, cy: y + lh / 2 + 0.33 * px * (rw.maxF - w.f) });
      x += w.w;
    });
    y += lh;
  });
  const out = { units, w0: maxLW + px * 0.6, hh0: hh0 + px * 0.3, letters };
  growCache.set(key, out);
  if (growCache.size > 60) growCache.delete(growCache.keys().next().value);
  return out;
}

// the state of every piece for the motions that are running now: [{ s, cx, cy, o, dx, dy, sc, sy }]
function motionUnits(L, st) {
  let list = null;
  st.motion.forEach((mo) => {
    const def = mo.def;
    let kind = mo.anim.unit && mo.anim.unit !== 'default' ? mo.anim.unit : def.unit;
    if (L.grow > 0) kind = 'word';                       // words grow bigger: the pieces are always the words
    const lay = textUnitLayout(L, kind);
    if (!lay || !lay.units.length) return;
    if (!list) list = lay.units.map((u) => ({ s: u.s, cx: u.cx, cy: u.cy, o: 1, dx: 0, dy: 0, sc: 1, sy: 1 }));
    if (list.length !== lay.units.length) return;                  // in and out split the text differently: the first one wins
    const n = lay.units.length;
    const ranks = unitRanks(n, mo.anim.order || def.order, (L.id * 2654435761) ^ (L.text || '').length);
    const sFrac = clamp(mo.anim.stagger !== undefined ? mo.anim.stagger : def.stagger, 0, 0.9);
    const ease = EASE_FN[mo.anim.ease || def.ease] || EASE_FN.out;
    list.forEach((u, i) => {
      const r = mo.isIn ? ranks[i] : n - 1 - ranks[i];             // leaving: the first piece goes first
      const delay = n > 1 ? (r / (n - 1)) * sFrac : 0;
      const e = ease(clamp((mo.k - delay) / (1 - sFrac), 0, 1));
      const f = def.from;
      u.o *= clamp((f.o === undefined ? 1 : f.o) + (1 - (f.o === undefined ? 1 : f.o)) * e, 0, 1);
      u.dx += (f.dx || 0) * (1 - e);
      u.dy += (f.dy || 0) * (1 - e);
      u.sc *= (f.sc === undefined ? 1 : f.sc) + (1 - (f.sc === undefined ? 1 : f.sc)) * e;
      u.sy *= (f.sy === undefined ? 1 : f.sy) + (1 - (f.sy === undefined ? 1 : f.sy)) * e;
    });
  });
  // a wave motion keeps going after the letters have arrived: every letter bobs a little, a bit later than the one before
  if (list && st.motion.some((mo) => mo.def.wave)) list.forEach((u, i) => { u.dy += 0.1 * Math.sin((st.t || 0) * 4.4 - i * 0.55); });
  return list;
}

// what a layer looks like at timeline time tt (how it moves in and out)
// how many characters of the text are showing when a text animation is k of the way in (0 to 1).
//   type = one letter at a time, words = one word at a time, lines = one line at a time
function revealChars(L, mode, k) {
  const text = L.text || '';
  if (mode === 'type') return Math.ceil(k * text.length);
  const ends = [];
  const re = mode === 'words' ? /\S+/g : /[^\n]+/g;
  let m;
  while ((m = re.exec(text))) ends.push(m.index + m[0].length);
  if (!ends.length) return Infinity;
  const n = Math.ceil(k * ends.length);
  return n <= 0 ? 0 : ends[n - 1];
}

// the pieces a text is shown in: for 'words' the end of every word, for 'lines' the end of every line
function unitEnds(L, mode) {
  const text = L.text || '';
  const ends = [];
  const re = mode === 'words' ? /\S+/g : /[^\n]+/g;
  let m;
  while ((m = re.exec(text))) ends.push(m.index + m[0].length);
  return ends;
}

// WORD TIMING. L.wordTiming = { mode, span, step }
//   quick   all the words come in during "Coming in takes" (the old behaviour)
//   spread  the words are spread evenly over the first part of the block (span = 0.1 to 1 of its length)
//   step    one word every "step" seconds
//   beat    the first word at the start, then one word on each beat marker (Markers > Find beats)
// returns the moment each word (or line) appears, in timeline seconds
function unitTimes(L, mode, count) {
  const wt = L.wordTiming || {};
  const t0 = L.start;
  const len = Math.max(0.1, L.end - L.start);
  const times = [];
  if (wt.mode === 'step') {
    const step = clamp(wt.step || 0.35, 0.05, 3);
    for (let i = 0; i < count; i++) times.push(t0 + i * step);
  } else if (wt.mode === 'beat') {
    const bt = markers.filter((m) => m.kind === 'beat' && m.t > t0 + 0.02 && m.t < L.end).map((m) => m.t).sort((a, b) => a - b);
    if (bt.length >= 1) {
      const gaps = [];
      for (let i = 1; i < bt.length; i++) gaps.push(bt[i] - bt[i - 1]);
      gaps.sort((a, b) => a - b);
      const gap = gaps.length ? gaps[gaps.length >> 1] : 0.5;
      const all = [t0].concat(bt);
      for (let i = 0; i < count; i++) times.push(i < all.length ? all[i] : all[all.length - 1] + (i - all.length + 1) * gap);
    } else {
      for (let i = 0; i < count; i++) times.push(t0 + (len * clamp(wt.span || 0.7, 0.1, 1) * i) / Math.max(1, count));
    }
  } else {
    const span = len * clamp(wt.span || 0.7, 0.1, 1);
    for (let i = 0; i < count; i++) times.push(t0 + (span * i) / Math.max(1, count));
  }
  return times;
}

// how many characters show at time tt when the words (or lines) have their own timing
function revealTimed(L, mode, tt) {
  const ends = unitEnds(L, mode);
  if (!ends.length) return Infinity;
  const times = unitTimes(L, mode, ends.length);
  let n = 0;
  for (let i = 0; i < times.length; i++) if (tt >= times[i] - 1e-6) n = i + 1;
  return n <= 0 ? 0 : ends[n - 1];
}

function layerState(L, tt) {
  const st = { o: 1, sc: 1, dx: 0, dy: 0, rot: 0, chars: Infinity, t: tt - L.start };
  const part = (anim, k, isIn) => {
    const keepWaving = isIn && k >= 1 && anim && MOTION_BY_ID[anim.type] && MOTION_BY_ID[anim.type].wave;
    if (!anim || anim.type === 'none' || (k >= 1 && !keepWaving)) return;
    const e = k * k * (3 - 2 * k);
    const dir = isIn ? 1 : -1;
    if (MOTION_BY_ID[anim.type]) {
      // a text motion moves each letter / word / line by itself (drawOne does that). A text on a box just fades.
      if (L.kind === 'text' && !L.bg && !L.cutout) (st.motion = st.motion || []).push({ def: MOTION_BY_ID[anim.type], anim, k, isIn });
      else st.o *= k;
      return;
    }
    switch (anim.type) {
      case 'fade': st.o *= k; break;
      case 'pop': st.sc *= Math.max(0, easeOutBackJS(k)); st.o *= clamp(k * 3, 0, 1); break;
      case 'zoom': st.sc *= 0.5 + 0.5 * e; st.o *= k; break;
      case 'slideup': st.dy += dir * (1 - e) * 0.08; st.o *= k; break;
      case 'slidedown': st.dy -= dir * (1 - e) * 0.08; st.o *= k; break;
      case 'slideleft': st.dx += dir * (1 - e) * 0.08; st.o *= k; break;
      case 'slideright': st.dx -= dir * (1 - e) * 0.08; st.o *= k; break;
      case 'drop': st.dy -= dir * (1 - easeOutBounceJS(k)) * 0.18; st.o *= clamp(k * 4, 0, 1); break;
      case 'shake': { const amp = 1 - k; st.dx += Math.sin(tt * 70) * 0.012 * amp; st.rot += Math.sin(tt * 53) * 3 * amp; st.o *= clamp(k * 4, 0, 1); break; }
      case 'slam': st.sc *= 1 + 0.9 * Math.pow(1 - k, 3); st.o *= clamp(k * 6, 0, 1); break;
      // a tag that swings in from the side of its top corner and settles
      case 'swing': st.rot += dir * (1 - easeOutBackJS(k)) * 22; st.dy += dir * (1 - e) * 0.03; st.o *= clamp(k * 4, 0, 1); break;
      // grows in with a few small bounces
      case 'bounce': st.sc *= Math.max(0, easeOutBounceJS(k)); st.o *= clamp(k * 6, 0, 1); break;
      // travels all the way across the picture (comes in from below / leaves at the top, or the other way round)
      // for a cutout card: the letters grow until they fill the whole picture (the card is gone), or the other way round
      case 'zoomthrough': st.sc *= Math.exp(Math.log(70) * (1 - e)); st.o *= clamp(k / 0.2, 0, 1); break;
      case 'sweepup': st.dy += dir * (1 - e) * 1.1; break;
      case 'sweepdown': st.dy -= dir * (1 - e) * 1.1; break;
      case 'type':
      case 'words':
      case 'lines':
        if (isIn) st.chars = revealChars(L, anim.type, k);
        else st.o *= k;
        break;
      default: break;
    }
  };
  const dIn = L.animIn && L.animIn.type !== 'none' ? Math.max(0.05, L.animIn.dur) : 0;
  const dOut = L.animOut && L.animOut.type !== 'none' ? Math.max(0.05, L.animOut.dur) : 0;
  part(L.animIn, dIn ? clamp((tt - L.start) / dIn, 0, 1) : 1, true);
  part(L.animOut, dOut ? clamp((L.end - tt) / dOut, 0, 1) : 1, false);
  // words / lines with their own timing
  if (L.kind === 'text' && L.animIn && (L.animIn.type === 'words' || L.animIn.type === 'lines') && L.wordTiming && L.wordTiming.mode && L.wordTiming.mode !== 'quick') {
    st.chars = revealTimed(L, L.animIn.type, tt);
  }
  // a gentle loop while it is on screen (badges): pulse = breathes, float = drifts up and down, wiggle = tilts a little
  if (L.idle && L.idle !== 'none') {
    const ph = (tt - L.start) * Math.PI * 2;
    if (L.idle === 'pulse') st.sc *= 1 + 0.045 * Math.sin(ph * 0.9);
    else if (L.idle === 'float') st.dy += 0.006 * Math.sin(ph * 0.55);
    else if (L.idle === 'wiggle') st.rot += 2.2 * Math.sin(ph * 0.8);
  }
  return st;
}

// RAINBOW TEXT. L.rainbow = 'flow' (a smooth rainbow over the letters, which then slowly travels through them),
// 'roygbiv' or 'bivroyg' (every letter takes the next colour of that order, so neighbours always follow each other)
const RAINBOW_SEQ = ['#ff3b30', '#ff9500', '#ffd60a', '#34c759', '#0a84ff', '#5e5ce6', '#bf5af2'];      // red orange yellow green blue indigo violet
const RAINBOW_ORDERS = { roygbiv: [0, 1, 2, 3, 4, 5, 6], bivroyg: [4, 5, 6, 0, 1, 2, 3] };
function hslHex(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = (n) => { const k = (n + h / 30) % 12; const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(v * 255).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4);
}
function rainbowColor(mode, idx, total) {
  const order = RAINBOW_ORDERS[mode];
  if (order) return RAINBOW_SEQ[order[idx % 7]];
  return hslHex((idx / Math.max(1, total - 1)) * 300, 1, 0.62);
}

function cssRgba(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  const v = m ? parseInt(m[1], 16) : 0;
  return 'rgba(' + ((v >> 16) & 255) + ',' + ((v >> 8) & 255) + ',' + (v & 255) + ',' + a + ')';
}

// draws the text of a layer into a small picture and turns it into a texture (cached)

// fonts that are not loaded yet are loaded in the background, and the text is redrawn when they arrive
const fontAsked = new Set();
function ensureFont(L) {
  const spec = (L.bold && fontInfo(L.font).bold !== false ? '700 ' : '400 ') + (L.italic ? 'italic ' : '') + '40px "' + L.font + '"';
  if (!document.fonts || !document.fonts.load || fontAsked.has(spec)) return;
  fontAsked.add(spec);
  document.fonts.load(spec, 'Aa').then(() => { clearTextCache(); dirty = true; }).catch(() => {});
}

// a flat colour is a tiny 2 x 2 picture of that colour, stretched over the box (made once per colour)
const colorTexCache = new Map();
function colorTexture(color) {
  const key = String(color || '#000000');
  let tex = colorTexCache.get(key);
  if (tex) return tex;
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 2;
  const g2 = c.getContext('2d');
  g2.fillStyle = key;
  g2.fillRect(0, 0, 2, 2);
  tex = makeTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  colorTexCache.set(key, tex);
  return tex;
}

function clearTextCache() {
  textCache.forEach((t) => { try { gl.deleteTexture(t.tex); } catch (e) { /* gone */ } });
  textCache.clear();
  if (tagTex) { try { gl.deleteTexture(tagTex.tex); } catch (e) { /* gone */ } tagTex = null; }
}

// draws the text of a layer into a small picture and turns it into a texture (cached)
function textTexture(L, chars) {
  const H = canvas.height;
  let txt = L.text || '';
  if (L.upper) txt = txt.toUpperCase();
  // chars = how many letters are showing (a text animation reveals them). The whole text is always laid out, so
  // the words that are already showing do not move around while the rest of the text arrives.
  const visible = chars === Infinity ? txt.length : Math.min(chars, txt.length);
  if (!txt.length || visible <= 0) return null;
  ensureFont(L);
  const sx = Math.max(0.3, Math.min(3, L.stretchX || 1));     // stretch the text wider / narrower
  const sy = Math.max(0.3, Math.min(3, L.stretchY || 1));     // stretch the text taller / shorter
  const key = [txt, visible, sx, sy, L.font, L.size, L.bold, L.italic, L.color, L.fillAlpha, L.stroke, L.strokeColor, L.strokeAlpha, L.strokeW, L.shadow, L.shadowAmt, L.glow, L.bg, L.bgColor, L.bgAlpha, L.bgRound, L.bgBorderW, L.bgBorderColor, L.rainbow, L.colorOffset, L.colorTotal, L.align, L.tracking, L.lineH, H].join('|');
  const hit = textCache.get(key);
  if (hit) return hit;

  const px = Math.max(8, Math.round(L.size * H));
  const c2 = document.createElement('canvas');
  const g2 = c2.getContext('2d');
  const bold = L.bold && fontInfo(L.font).bold !== false;
  const font = (L.italic ? 'italic ' : '') + (bold ? '700 ' : '400 ') + px + 'px "' + L.font + '", "Segoe UI", Arial, sans-serif';
  const track = (L.tracking || 0) * px;                       // extra space between letters
  const setup = (g) => { g.font = font; if ('letterSpacing' in g) g.letterSpacing = track + 'px'; };
  setup(g2);
  g2.textBaseline = 'middle';
  const lines = txt.split('\n');
  const metrics = lines.map((ln) => g2.measureText(ln));
  const widths = metrics.map((m) => m.width);
  // how far the letters really reach above and below the middle of their line. Tall fonts (Anton, League Gothic...)
  // reach further than the line is high, and the picture would cut their tops off
  const reach = Math.max(0, ...metrics.map((m) => Math.max(m.actualBoundingBoxAscent || 0, m.actualBoundingBoxDescent || 0)));
  const lineH = px * (L.lineH || 1.22);
  const strokeW = L.stroke ? Math.max(1, px * L.strokeW) : 0;
  const sh = L.shadow ? (L.shadowAmt === undefined ? 1 : L.shadowAmt) : 0;
  const fx = sh > 0 || L.glow ? px * 0.3 : 0;
  const margin = L.bg ? px * 0.35 : px * 0.08;
  const pad = margin + strokeW / 2 + fx;
  const extra = Math.max(0, Math.ceil(reach + 2 - margin - lineH / 2));   // room to add so tall letters fit
  // w and hh = the size of the text before it is stretched. The picture is drawn at the stretched size, so
  // stretched letters stay sharp (they are drawn big, not blown up afterwards).
  const w = Math.ceil(Math.max(px * 0.5, ...widths) + pad * 2);
  const hh = Math.ceil(lines.length * lineH + pad * 2 + extra * 2);
  const wantW = w * sx;
  const wantH = hh * sy;
  const shrink = Math.min(1, 4096 / wantW, 4096 / wantH);     // a graphics card cannot make a picture bigger than this
  c2.width = Math.max(1, Math.ceil(wantW * shrink));
  c2.height = Math.max(1, Math.ceil(wantH * shrink));
  setup(g2);
  g2.scale(c2.width / w, c2.height / hh);
  g2.textBaseline = 'middle';
  g2.lineJoin = 'round';
  g2.textAlign = L.align === 'left' ? 'left' : L.align === 'right' ? 'right' : 'center';
  if (L.bg) {
    const inset = fx * 0.6 + (L.bgBorderW > 0 ? Math.max(1, px * L.bgBorderW) / 2 : 0);
    // bgRound: 0 = square, 1 = a full pill. Without it the box keeps its old slightly rounded corners.
    const r = L.bgRound === undefined ? px * 0.25 : Math.max(0, Math.min((hh - 2 * inset) / 2, (w - 2 * inset) / 2) * clamp(L.bgRound, 0, 1));
    g2.fillStyle = cssRgba(L.bgColor, L.bgAlpha);
    g2.beginPath();
    g2.moveTo(inset + r, inset);
    g2.arcTo(w - inset, inset, w - inset, hh - inset, r);
    g2.arcTo(w - inset, hh - inset, inset, hh - inset, r);
    g2.arcTo(inset, hh - inset, inset, inset, r);
    g2.arcTo(inset, inset, w - inset, inset, r);
    g2.closePath();
    g2.fill();
    if (L.bgBorderW > 0) { g2.lineWidth = Math.max(1, px * L.bgBorderW); g2.strokeStyle = L.bgBorderColor || '#ffffff'; g2.stroke(); }
  }
  // letter spacing adds a gap after the last letter too, so centred text is nudged back by half of it
  const nudge = L.align === 'center' ? track / 2 : 0;
  const tx = (L.align === 'left' ? pad : L.align === 'right' ? w - pad : w / 2) + nudge;
  const fillCss = cssRgba(L.color, L.fillAlpha === undefined ? 1 : L.fillAlpha);
  const alignNow = g2.textAlign;
  let used = 0;                                                // letters before this line (a line break counts as one)
  // rainbow: how many letters (not spaces) come before every line, so the colours run on from line to line
  const letterStart = [];
  let letterCount = 0;
  lines.forEach((ln) => { letterStart.push((L.colorOffset || 0) + letterCount); letterCount += ln.replace(/\s/g, '').length; });
  const letterTotal = L.colorTotal || letterCount;
  lines.forEach((ln, i) => {
    const ty = pad + extra + lineH * (i + 0.5);
    const show = Math.max(0, Math.min(ln.length, visible - used));
    used += ln.length + 1;
    if (show <= 0) return;
    // a line that is only partly showing is drawn from its left edge, so the part that shows sits exactly where it
    // will be when the whole line is there
    let part = ln;
    let ax = tx;
    g2.textAlign = alignNow;
    if (show < ln.length) {
      part = ln.slice(0, show);
      ax = L.align === 'left' ? tx : L.align === 'right' ? tx - widths[i] : tx - widths[i] / 2;
      g2.textAlign = 'left';
    }
    if (L.rainbow) {
      // every letter on its own, from the left edge of the line, in its own colour
      const left = L.align === 'left' ? tx : L.align === 'right' ? tx - widths[i] : tx - widths[i] / 2;
      g2.textAlign = 'left';
      let idx = letterStart[i];
      for (let k = 0; k < part.length; k++) {
        const ch = part[k];
        if (/\s/.test(ch)) continue;
        const lx = left + g2.measureText(ln.slice(0, k)).width;
        const col = rainbowColor(L.rainbow, idx++, letterTotal);
        if (strokeW) { g2.lineWidth = strokeW; g2.strokeStyle = cssRgba(L.strokeColor, L.strokeAlpha === undefined ? 1 : L.strokeAlpha); g2.strokeText(ch, lx, ty); }
        if (L.glow) { g2.shadowColor = col; g2.shadowBlur = px * 0.5; g2.fillStyle = cssRgba(col, L.fillAlpha === undefined ? 1 : L.fillAlpha); g2.fillText(ch, lx, ty); }
        if (sh > 0) { g2.shadowColor = 'rgba(0,0,0,' + (0.65 * sh) + ')'; g2.shadowBlur = px * 0.14; g2.shadowOffsetY = px * 0.06; } else { g2.shadowColor = 'transparent'; g2.shadowBlur = 0; g2.shadowOffsetY = 0; }
        g2.fillStyle = cssRgba(col, L.fillAlpha === undefined ? 1 : L.fillAlpha);
        g2.fillText(ch, lx, ty);
        g2.shadowColor = 'transparent';
        g2.shadowBlur = 0;
        g2.shadowOffsetY = 0;
      }
      return;
    }
    if (strokeW) { g2.lineWidth = strokeW; g2.strokeStyle = cssRgba(L.strokeColor, L.strokeAlpha === undefined ? 1 : L.strokeAlpha); g2.strokeText(part, ax, ty); }
    if (L.glow) { g2.shadowColor = L.color; g2.shadowBlur = px * 0.5; g2.fillStyle = fillCss; g2.fillText(part, ax, ty); }
    if (sh > 0) { g2.shadowColor = 'rgba(0,0,0,' + (0.65 * sh) + ')'; g2.shadowBlur = px * 0.14; g2.shadowOffsetY = px * 0.06; } else { g2.shadowColor = 'transparent'; g2.shadowBlur = 0; g2.shadowOffsetY = 0; }
    g2.fillStyle = fillCss;
    g2.fillText(part, ax, ty);
    g2.shadowColor = 'transparent';
    g2.shadowBlur = 0;
    g2.shadowOffsetY = 0;
  });
  g2.textAlign = alignNow;

  const tex = makeTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c2);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  const t = { tex, w: wantW, h: wantH };
  textCache.set(key, t);
  if (textCache.size > 400) {          // forget the oldest ones so memory does not grow forever
    const oldest = textCache.keys().next().value;
    gl.deleteTexture(textCache.get(oldest).tex);
    textCache.delete(oldest);
  }
  return t;
}

// a picture file as a texture
function fileTexture(f) {
  if (f.tex || !f.img || !f.img.complete || !f.img.naturalWidth) return f.tex || null;
  f.tex = makeTexture();
  gl.bindTexture(gl.TEXTURE_2D, f.tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.img);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  return f.tex;
}

// each video layer has its own hidden player and texture
function layerRtOf(L, f) {
  let rt = layerRt.get(L.id);
  if (!rt) { rt = { el: null, tex: null, ready: false }; layerRt.set(L.id, rt); }
  if (!rt.el) {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = f.url;
    rt.el = v;
  }
  if (!rt.tex) { rt.tex = makeTexture(); rt.ready = false; }
  return rt;
}

// where in its video a layer should be at timeline time tt (it loops if the layer is longer than the video)
function layerVideoTime(L, f, tt) {
  const t = (L.srcStart || 0) + (tt - L.start) * (L.speed || 1);
  if (!f.duration) return Math.max(0, t);
  return L.loop === false ? Math.min(Math.max(0, t), f.duration - 0.05) : ((t % f.duration) + f.duration) % f.duration;
}

// keeps the videos of the layers in step with the white line. exact (exporting) = wait for every frame to be in place
function syncLayerVideos(tt, isPlaying, seeks) {
  for (const L of layers) {
    if (L.kind !== 'video') continue;
    const f = layerFiles.get(L.file);
    if (!f) continue;
    const rt = layerRtOf(L, f);
    const active = tt >= L.start && tt < L.end;
    if (!active) { if (!rt.el.paused) rt.el.pause(); continue; }
    const want = layerVideoTime(L, f, tt);
    if (seeks) {
      seeks.push(seekEl(rt.el, want));
    } else if (isPlaying) {
      if (rt.el.paused) rt.el.play().catch(() => {});
      if (Math.abs(rt.el.currentTime - want) > 0.3) rt.el.currentTime = want;
    } else {
      if (!rt.el.paused) rt.el.pause();
      if (Math.abs(rt.el.currentTime - want) > 0.04) rt.el.currentTime = want;
    }
  }
}

// copies the current picture of every active video layer into its texture, and finds the background for this frame
function uploadLayers(tt) {
  frameBg = null;
  for (const L of layers) {
    if (L.kind !== 'video' || tt < L.start || tt >= L.end) continue;
    if (lightPreview && playing && !exporting && L.cell && (frameTick & 1)) continue;
    const f = layerFiles.get(L.file);
    const rt = f ? layerRt.get(L.id) : null;
    if (rt && rt.el && rt.el.readyState >= 2 && !rt.el.seeking && rt.el.videoWidth) { uploadVideo(rt.tex, rt.el); rt.ready = true; }
  }
  for (let i = layers.length - 1; i >= 0; i--) {
    const L = layers[i];
    if (!L.below || tt < L.start || tt >= L.end) continue;
    const f = layerFiles.get(L.file);
    if (!f) continue;
    if (L.kind === 'image') {
      const tex = fileTexture(f);
      if (tex) { frameBg = { tex, aspect: f.w / f.h }; break; }
    } else if (L.kind === 'video') {
      const rt = layerRt.get(L.id);
      if (rt && rt.ready) { frameBg = { tex: rt.tex, aspect: (rt.el.videoWidth || 16) / (rt.el.videoHeight || 9) }; break; }
    }
  }
}

// draws all the layers that go ON TOP of the picture (text, stickers, picture-in-picture videos).
// pass = 'behind' draws the ones the user put BEHIND the video instead: into a spare see-through picture, which is
// handed back (or null when there is nothing behind the video at this moment).
// ---------- the ARSIS tag ----------
// A small mark in a corner of the WHOLE video (any kind of video, not only lyrics). The R is turned around to face left,
// there is a small mark after the name (copyright by default), and a small lowercase italic word under it (default: lyrics).
// It is drawn last, over everything, in the preview and in the export. Settings live in project.tag (Whole video panel).
let tagTex = null;
let tagFontsAsked = false;
function tagPicture(t, H) {
  const px = Math.max(14, Math.round(H * 0.045));            // the size of the big letters
  const pad = Math.round(px * 0.25);
  const word = (t.word || '').trim();
  const mark = t.mark ? 'TM' : '';          // the mark is always TM (older projects with a different mark show TM too)
  const big = '700 ' + px + 'px "Outfit", "Segoe UI", Arial, sans-serif';
  const small = 'italic 400 ' + Math.round(px * 0.46) + 'px "Playfair Display", "Outfit", Georgia, serif';
  const markFont = '600 ' + Math.round(px * 0.3) + 'px "Outfit", "Segoe UI", Arial, sans-serif';
  const m = document.createElement('canvas').getContext('2d');
  m.font = big;
  const letters = ['A', 'R', 'S', 'I', 'S'];
  const track = px * 0.1;
  const widths = letters.map((ch) => m.measureText(ch).width);
  const lettersW = widths.reduce((a, b) => a + b, 0) + track * (letters.length - 1);
  m.font = markFont;
  const markW = mark ? m.measureText(mark).width + px * 0.06 : 0;
  m.font = small;
  const wordW = word ? m.measureText(word).width : 0;
  const w = Math.ceil(Math.max(lettersW + markW, wordW) + pad * 2);
  const wordH = word ? Math.round(px * 0.55) : 0;
  const h = Math.ceil(px * 0.95 + wordH + pad * 2);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g2 = c.getContext('2d');
  g2.fillStyle = t.color || '#ffffff';
  g2.shadowColor = 'rgba(0,0,0,0.45)';
  g2.shadowBlur = px * 0.14;
  g2.shadowOffsetY = px * 0.04;
  g2.textBaseline = 'alphabetic';
  const base = pad + px * 0.76;
  g2.font = big;
  let x = pad;
  letters.forEach((ch, i) => {
    if (ch === 'R') {
      // the R faces left: draw it mirrored, in the same space
      g2.save();
      g2.translate(x + widths[i], 0);
      g2.scale(-1, 1);
      g2.fillText(ch, 0, base);
      g2.restore();
    } else {
      g2.fillText(ch, x, base);
    }
    x += widths[i] + track;
  });
  if (mark) {
    g2.font = markFont;
    g2.fillText(mark, pad + lettersW + px * 0.06, base - px * 0.43);   // up near the top of the letters
  }
  if (word) {
    g2.font = small;
    g2.textAlign = 'right';
    g2.fillText(word, pad + lettersW, base + px * 0.42);               // lines up with the end of ARSIS
  }
  const tex = makeTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  return { tex, w, h };
}

function drawTag() {
  const t = project.tag;
  if (!t || !t.on || !layerGpu) return;
  try {
    if (!tagFontsAsked && document.fonts && document.fonts.load) {
      tagFontsAsked = true;
      Promise.all([document.fonts.load('700 40px "Outfit"', 'ARSIS'), document.fonts.load('italic 40px "Playfair Display"', 'lyrics'), document.fonts.load('600 40px \"Outfit\"', 'TM')])
        .then(() => { if (tagTex) { try { gl.deleteTexture(tagTex.tex); } catch (e) { /* gone */ } tagTex = null; } dirty = true; }).catch(() => {});
    }
    const W = canvas.width;
    const H = canvas.height;
    const key = [t.word, t.mark, t.color, H].join('|');
    if (!tagTex || tagTex.key !== key) {
      if (tagTex) { try { gl.deleteTexture(tagTex.tex); } catch (e) { /* gone */ } }
      tagTex = Object.assign(tagPicture(t, H), { key });
    }
    const k = clamp(t.size === undefined ? 1 : t.size, 0.3, 3);
    const bw = tagTex.w * k;
    const bh = tagTex.h * k;
    const margin = H * 0.025;
    const left = t.corner === 'tl' || t.corner === 'bl';
    const top = t.corner === 'tl' || t.corner === 'tr';
    const cx = left ? margin + bw / 2 : W - margin - bw / 2;
    const cy = top ? margin + bh / 2 : H - margin - bh / 2;
    const g = layerGpu;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(g.program);
    gl.uniform1i(g.uTex, 0);
    gl.uniform2f(g.uPx, W, H);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tagTex.tex);
    gl.uniform2f(g.uCenter, (cx / W) * 2 - 1, 1 - (cy / H) * 2);
    gl.uniform2f(g.uHalf, bw / 2, bh / 2);
    gl.uniform2f(g.uShift, 0, 0);
    gl.uniform4f(g.uCrop, 0, 0, 0, 0);
    gl.uniform2f(g.uBox, bw / 2, bh / 2);
    gl.uniform1f(g.uRad, 0);
    gl.uniform1f(g.uShape, 0);
    gl.uniform1f(g.uRot, 0);
    gl.uniform1f(g.uHue, 0);
    gl.uniform1f(g.uOpacity, clamp(t.opacity === undefined ? 0.9 : t.opacity, 0, 1));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  } catch (e) { /* the tag must never stop the picture */ }
}

// the ARSIS tag button under the video: turns the tag on or off, and opens its settings
function syncTagBtn() {
  const b = document.getElementById('tagBtn');
  if (!b) return;
  const on = !!(project.tag && project.tag.on);
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
}
(() => {
  const b = document.getElementById('tagBtn');
  if (!b) return;
  b.addEventListener('click', () => {
    checkpoint();
    if (!project.tag) project.tag = { on: false, corner: 'br', word: 'lyrics', mark: 'TM', color: '#ffffff', size: 1, opacity: 0.9 };
    project.tag.on = !project.tag.on;
    activeLeft = 'settings';           // the settings are in the Settings tab; with nothing selected they show the whole video
    syncTabs();
    select(null);
  });
  syncTagBtn();
})();

function drawLayers(tt, pass) {
  if (!layerGpu) return null;
  const behindPass = pass === 'behind';
  const act = layers.filter((L) => !L.below && !!L.behind === behindPass && tt >= L.start && tt < L.end);
  if (!act.length) return null;
  const W = canvas.width;
  const H = canvas.height;
  gl.bindFramebuffer(gl.FRAMEBUFFER, behindPass ? behindFbo : layerTargetFbo);
  gl.viewport(0, 0, W, H);
  if (behindPass) {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const g = layerGpu;
  const useLayerProgram = () => {
    gl.useProgram(g.program);
    gl.uniform1i(g.uTex, 0);
    gl.uniform2f(g.uPx, W, H);
  };
  useLayerProgram();
  const drawOne = (L) => {
    try {
      const st = layerState(L, tt);
      gl.uniform1f(g.uHue, L.kind === 'text' && L.rainbow === 'flow' ? (tt - L.start) * (L.rainbowSpeed === undefined ? 0.25 : L.rainbowSpeed) * 6.2831853 : 0);
      let tex = null;
      let bw = 0;
      let bh = 0;
      if (L.kind === 'text') {
        const t = textTexture(L.cutout ? cutoutMaskOf(L) : L, L.cutout ? Infinity : st.chars);
        if (!t) return;
        tex = t.tex; bw = t.w * L.scale * st.sc; bh = t.h * L.scale * st.sc;
      } else if (L.kind === 'color') {
        // a flat colour box (a title card, a cinema bar). cw and ch = its width and height as part of the canvas
        tex = colorTexture(L.color);
        bw = W * (L.cw === undefined ? 1 : L.cw) * L.scale * st.sc;
        bh = H * (L.ch === undefined ? 1 : L.ch) * L.scale * st.sc;
      } else {
        const f = layerFiles.get(L.file);
        if (!f) return;
        let nw = f.w;
        let nh = f.h;
        if (L.kind === 'image') tex = fileTexture(f);
        else { const rt = layerRt.get(L.id); if (rt && rt.ready) { tex = rt.tex; nw = rt.el.videoWidth || f.w; nh = rt.el.videoHeight || f.h; } }
        if (!tex || !nw || !nh) return;
        bw = W * 0.5 * L.scale * st.sc;
        bh = bw * (nh / nw);
      }
      let cx = (L.x + st.dx) * W;
      let cy = (L.y + st.dy) * H;
      let rot = ((L.rot || 0) + st.rot) * Math.PI / 180;
      // sticking to a person: the middle, size and tilt come from where that part of the person is in the picture
      let pinInfo = null;
      const pin = L.pin && L.pin.to ? L.pin : null;
      if (pin && frameView && frameMedia && frameMedia.track) {
        const a = Tracking.anchor(frameMedia.track, pin.to, frameSrc, 0.12);
        if (!a) return;                                   // the person is not in the picture right now: hide it
        const pt = mapVideoPoint(frameView, a.x, a.y);
        const size = a.size * pt.pxPerWidth;                // how wide that part of the person is, in canvas pixels
        const turn = pin.rot === false ? 0 : a.angle;       // clockwise on screen
        const ox = (pin.ox || 0) * size;
        const oy = (pin.oy || 0) * size;                    // positive = down
        const kc = Math.cos(a.angle);
        const ks = Math.sin(a.angle);
        const moveX = pin.rot === false ? ox : ox * kc - oy * ks;
        const moveY = pin.rot === false ? oy : ox * ks + oy * kc;
        cx = pt.x + moveX + st.dx * W;
        cy = pt.y + moveY + st.dy * H;
        rot = ((L.rot || 0) + st.rot) * Math.PI / 180 - turn;
        if (pin.size !== false && L.kind !== 'text' && bw > 0) {
          const ratio = bh / bw;
          bw = size * (pin.width || 1) * L.scale * st.sc;
          bh = bw * ratio;
        }
        pinInfo = { size, angle: pin.rot === false ? 0 : a.angle };
      }
      // crop: the box shrinks to the part that stays, and that part stays where it was on the picture
      let cl = 0, cr = 0, ct = 0, cb = 0, round = 0;
      if (L.kind !== 'text') {
        cl = cropPart(L.cropL); cr = cropPart(L.cropR); ct = cropPart(L.cropT); cb = cropPart(L.cropB);
        round = clamp(L.round || 0, 0, 1);
      }
      const keepW = Math.max(0.05, 1 - cl - cr);
      const keepH = Math.max(0.05, 1 - ct - cb);
      const shownW = bw * keepW;
      const shownH = bh * keepH;
      const shiftX = ((cl - cr) / 2) * bw;       // sideways, in the layer's own direction
      const shiftY = ((cb - ct) / 2) * bh;       // up (positive) or down, in the layer's own direction
      const turnC = Math.cos(rot);
      const turnS = Math.sin(rot);
      layerRect.set(L.id, {
        cx: cx + (turnC * shiftX - turnS * shiftY),
        cy: cy - (turnS * shiftX + turnC * shiftY),
        w: shownW, h: shownH, rot, pin: pinInfo
      });
      const opacity = clamp((L.opacity === undefined ? 1 : L.opacity) * st.o, 0, 1);
      if (opacity <= 0.002) return;
      if (L.kind === 'text' && L.cutout) {
        // the card covers the whole picture; the letters are holes in it
        if (!cutoutGpu) cutoutGpu = buildCutoutProgram();
        const cg = cutoutGpu;
        const c1 = hexRgb(L.cardColor || '#111111');
        const c2 = hexRgb(L.cardColor2 || '#3b2a8a');
        const oc = hexRgb(L.cutOutlineColor || '#ffffff');
        gl.useProgram(cg.program);
        gl.uniform1i(cg.uTex, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform2f(cg.uPx, W, H);
        gl.uniform2f(cg.uMid, cx, H - cy);
        gl.uniform2f(cg.uSize, Math.max(1, bw), Math.max(1, bh));
        gl.uniform1f(cg.uRot, rot);
        gl.uniform3f(cg.uCol1, c1[0], c1[1], c1[2]);
        gl.uniform3f(cg.uCol2, c2[0], c2[1], c2[2]);
        gl.uniform1f(cg.uGrad, L.cardGradient ? 1 : 0);
        gl.uniform1f(cg.uAngle, L.cardAngle === undefined ? 90 : L.cardAngle);
        gl.uniform1f(cg.uOpacity, opacity);
        gl.uniform1f(cg.uOutW, L.cutOutline ? Math.min(40, Math.max(1, (L.cutOutlineW === undefined ? 0.3 : L.cutOutlineW) * H * 0.02)) : 0);
        gl.uniform3f(cg.uOutCol, oc[0], oc[1], oc[2]);
        gl.uniform1f(cg.uShadow, L.cutShadow || 0);
        gl.uniform1f(cg.uShadowR, H * 0.012);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        useLayerProgram();
        return;
      }
      if (L.kind === 'text' && L.grow > 0 && !L.bg) {
        // words grow bigger: every word is its own small picture, a bit bigger than the one before it
        const lay = growLayout(L);
        if (lay && lay.units.length) {
          const pieces = st.motion ? motionUnits(L, st) : null;
          const ends = unitEnds(L, 'words');
          const sxk = clamp(L.stretchX || 1, 0.3, 3);
          const syk = clamp(L.stretchY || 1, 0.3, 3);
          let sizeK = L.scale * st.sc;
          const wide = lay.w0 * sxk * sizeK;
          if (wide > W * 0.94) sizeK *= (W * 0.94) / wide;                // never wider than the picture
          gl.activeTexture(gl.TEXTURE0);
          gl.uniform2f(g.uShift, 0, 0);
          gl.uniform4f(g.uCrop, 0, 0, 0, 0);
          gl.uniform1f(g.uRad, 0);
          gl.uniform1f(g.uShape, 0);
          gl.uniform1f(g.uRot, rot);
          const cr = Math.cos(rot);
          const sr = Math.sin(rot);
          lay.units.forEach((u, i) => {
            if (st.chars !== Infinity && ends[i] > st.chars) return;       // this word has not come in yet
            const mp = pieces && pieces.length === lay.units.length ? pieces[i] : null;
            const o = opacity * (mp ? mp.o : 1);
            if (o <= 0.002) return;
            const ut = textTexture(Object.assign({}, L, { text: u.s, size: L.size * u.f, align: 'center', bg: false, grow: 0, colorOffset: u.off, colorTotal: lay.letters }), Infinity);
            if (!ut) return;
            const bwU = ut.w * sizeK * (mp ? mp.sc : 1);
            const bhU = ut.h * sizeK * (mp ? mp.sc * mp.sy : 1);
            const lx = u.cx * sxk * sizeK + (mp ? mp.dx * ut.w * sizeK : 0);
            const ly = u.cy * syk * sizeK + (mp ? mp.dy * ut.h * sizeK : 0);
            const X = cx + lx * cr + ly * sr;
            const Y = cy - lx * sr + ly * cr;
            gl.bindTexture(gl.TEXTURE_2D, ut.tex);
            gl.uniform2f(g.uCenter, (X / W) * 2 - 1, 1 - (Y / H) * 2);
            gl.uniform2f(g.uHalf, bwU / 2, bhU / 2);
            gl.uniform2f(g.uBox, bwU / 2, bhU / 2);
            gl.uniform1f(g.uOpacity, o);
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          });
          return;
        }
      }
      if (L.kind === 'text' && st.motion) {
        // each letter / word / line is its own small picture, placed where it sits in the whole text, with its own movement
        const pieces = motionUnits(L, st);
        if (pieces) {
          gl.activeTexture(gl.TEXTURE0);
          const lay = textUnitLayout(L, st.motion[0].anim.unit && st.motion[0].anim.unit !== 'default' ? st.motion[0].anim.unit : st.motion[0].def.unit);
          const whole = textTexture(L, Infinity);
          if (lay && whole) {
            const kx = (whole.w / lay.w0) * L.scale * st.sc;
            const ky = (whole.h / lay.hh0) * L.scale * st.sc;
            const sizeK = L.scale * st.sc;
            gl.uniform2f(g.uShift, 0, 0);
            gl.uniform4f(g.uCrop, 0, 0, 0, 0);
            gl.uniform1f(g.uRad, 0);
            gl.uniform1f(g.uShape, 0);
            gl.uniform1f(g.uRot, rot);
            const cr = Math.cos(rot);
            const sr = Math.sin(rot);
            let acc = 0;
            const totalLetters = (L.text || '').replace(/\s/g, '').length;
            pieces.forEach((u) => {
              const off = acc;
              acc += u.s.replace(/\s/g, '').length;
              const o = opacity * u.o;
              if (o <= 0.002) return;
              const ut = textTexture(Object.assign({}, L, { text: u.s, align: 'center', bg: false, colorOffset: off, colorTotal: totalLetters }), Infinity);
              if (!ut) return;
              const bwU = ut.w * sizeK * u.sc;
              const bhU = ut.h * sizeK * u.sc * u.sy;
              const lx = u.cx * kx + u.dx * ut.w * sizeK;
              const ly = u.cy * ky + u.dy * ut.h * sizeK;
              const X = cx + lx * cr + ly * sr;
              const Y = cy - lx * sr + ly * cr;
              gl.bindTexture(gl.TEXTURE_2D, ut.tex);
              gl.uniform2f(g.uCenter, (X / W) * 2 - 1, 1 - (Y / H) * 2);
              gl.uniform2f(g.uHalf, bwU / 2, bhU / 2);
              gl.uniform2f(g.uBox, bwU / 2, bhU / 2);
              gl.uniform1f(g.uOpacity, o);
              gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
            });
            return;
          }
        }
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform2f(g.uCenter, (cx / W) * 2 - 1, 1 - (cy / H) * 2);
      gl.uniform2f(g.uHalf, shownW / 2, shownH / 2);
      gl.uniform2f(g.uShift, shiftX, shiftY);
      gl.uniform4f(g.uCrop, cl, cr, ct, cb);
      gl.uniform2f(g.uBox, shownW / 2, shownH / 2);
      gl.uniform1f(g.uRad, round * Math.min(shownW, shownH) / 2);
      gl.uniform1f(g.uShape, L.kind === 'text' || L.kind === 'color' ? 0 : shapeIndex(L.shape));
      gl.uniform1f(g.uRot, rot);
      gl.uniform1f(g.uOpacity, opacity);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    } catch (e) { /* one broken layer must never stop the picture */ }
  };

  // stickers set to go BEHIND the person: draw them first, then put the person back on top of them
  const behind = !behindPass && maskReady && frameView ? act.filter((L) => L.pin && L.pin.behind) : [];
  if (behind.length) {
    // keep a copy of the picture as it is now (the person is in it), draw the stickers, then draw the copy back
    // over them, only where the person is
    if (!sceneTex || sceneW !== W || sceneH !== H) {
      if (sceneTex) gl.deleteTexture(sceneTex);
      sceneTex = makeTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, sceneTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      sceneW = W;
      sceneH = H;
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, W, H);
    behind.forEach(drawOne);
    const rg = SHADERS.maskrestore.gpu;
    gl.useProgram(rg.program);
    gl.uniform1i(rg.uTex, 0);
    gl.uniform2f(rg.uRes, W, H);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    setMaskUniforms(rg, frameView, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    useLayerProgram();
  }
  act.forEach((L) => { if (!behind.includes(L)) drawOne(L); });
  gl.disable(gl.BLEND);
  if (behindPass) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return behindTex;
  }
  return null;
}

// Draws one frame, as a chain of steps. Each step draws into one of the 3 spare pictures and the next
// step reads it; the very last step draws on the screen.
//   1. "base":  the playing clip is fitted onto the canvas (fill / fit / zoom / move)
//   2. during a transition: the incoming clip is fitted too, then the two are blended
//   3. every effect and filter, one after the other
//  passes = the effects, trans = the transition happening now (or null),
//  viewA / viewB = how the playing / incoming clip sits on the canvas
function renderFrame(passes, trans, viewA, viewB) {
  const w = canvas.width;
  const hh = canvas.height;
  ensureFbos(w, hh);

  // anything the user put BEHIND the video is drawn first, into its own picture; the clip is drawn over it
  frameTick += 1;
  frameBehind = !skipLayers && layerGpu ? drawLayers(frameTT, 'behind') : null;

  // a freeze frame: the held picture replaces the live one (the person-tracking and the outline freeze with it)
  prepareHolds(frameTT);
  const holdNow = !trans ? activeHold(frameTT) : null;
  if (holdNow) frameSrc = holdNow.src;

  // the clip that is playing
  gl.activeTexture(gl.TEXTURE0);
  if (!holdNow) uploadVideo(videoTex, video);

  // optical flow for smooth slow-motion: measured once for each pair of video pictures
  frameFlow = null;
  if (frameBlend && !trans && typeof OpticalFlow !== 'undefined' && OpticalFlow.supported && video.videoWidth) {
    const fc = clips[ownerAt(clamp(frameTT, 0, Math.max(0, totalDur() - 0.001)))];
    if (fc && fc.flow) frameFlow = OpticalFlow.compute(frameBlend.prev, frameBlend.cur, video.videoWidth / video.videoHeight, frameBlend.key);
  }

  // the clip that is coming in (only during a transition)
  let useB = false;
  if (trans) {
    if (trans.tex) {
      useB = true;
    } else if (trans.same && viewB) {
      useB = true;                      // both sides come from the same video picture (a split)
    } else if (viewB && other.readyState >= 2 && !other.seeking && other.videoWidth) {
      gl.activeTexture(gl.TEXTURE1);
      uploadVideo(videoTex2, other);
      gl.activeTexture(gl.TEXTURE0);
      useB = true;
    }
  }
  const tr = useB ? trans : null;
  // which player's picture is the leaving clip (A) and which is the coming one (B)
  const texOf = (which) => (which === 'A' && holdNow && !tr ? holdNow.tex : which === 'A' && frameBlend && !tr ? frameBlend.cur : which === 'A' || (tr && tr.same) ? videoTex : videoTex2);

  const steps = [{ kind: 'base', which: 'A' }];
  if (useB) {
    if (!trans.tex) steps.push({ kind: 'base', which: 'B' });
    steps.push({ kind: 'trans' });
  }
  // an outline is needed for effects limited to the person, and for stickers that go behind the person
  maskReady = frameNeedsMask(passes, frameTT) && !!frameView && uploadMask(frameMedia, frameSrc);
  // effects set to also hit the lyrics / text / overlays run AFTER those are drawn onto the picture
  const textFx = skipLayers ? [] : passes.filter((p) => p.withText);
  const mainFx = textFx.length ? passes.filter((p) => !p.withText) : passes;
  mainFx.forEach((p) => {
    steps.push({ kind: 'fx', p });
    // an effect limited to the person: after it, mix the picture from before and after through the outline
    if (maskReady && p.region && p.region !== 'all') steps.push({ kind: 'mix', p });
  });

  let aIdx = -1;   // which spare picture holds the main picture so far
  let bIdx = -1;   // which spare picture holds the incoming clip (already fitted to the canvas)
  const runSteps = (list, toScreen) => list.forEach((st, k) => {
    const last = toScreen && k === list.length - 1;
    let ti = -1;
    if (!last) {
      for (let i = 0; i < 3; i++) {
        if (i !== aIdx && i !== bIdx) { ti = i; break; }
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, last ? null : fbo[ti]);
    gl.viewport(0, 0, w, hh);

    let shader;
    let amount = 0;
    let time = 0;
    let dir = 1;
    let pr = null;
    let view = null;
    gl.activeTexture(gl.TEXTURE0);
    if (st.kind === 'base') {
      gl.bindTexture(gl.TEXTURE_2D, texOf(st.which));
      shader = SHADERS.base;
      view = st.which === 'A' ? viewA : viewB;
    } else if (st.kind === 'trans') {
      gl.bindTexture(gl.TEXTURE_2D, fboTex[aIdx]);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, trans.tex ? trans.tex : fboTex[bIdx]);
      gl.activeTexture(gl.TEXTURE0);
      shader = SHADERS[trans.type] || SHADERS.none;
      amount = trans.p;
    } else if (st.kind === 'mix') {
      gl.bindTexture(gl.TEXTURE_2D, fboTex[st.prev]);            // before the effect
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, fboTex[aIdx]);               // after the effect
      gl.activeTexture(gl.TEXTURE0);
      shader = SHADERS.maskmix;
    } else {
      gl.bindTexture(gl.TEXTURE_2D, fboTex[aIdx]);
      shader = SHADERS[st.p.fx] || SHADERS.none;
      amount = st.p.amount;
      time = st.p.time;
      dir = st.p.dir;
      pr = st.p.pr;
    }

    const g = shader.gpu;
    gl.useProgram(g.program);
    gl.uniform1i(g.uTex, 0);
    gl.uniform1i(g.uTex2, 1);
    gl.uniform1f(g.uTime, time % 1000);
    gl.uniform1f(g.uLen, st.kind === 'fx' ? (st.p.len || 0) : 0);
    gl.uniform1f(g.uAmount, amount);
    gl.uniform1f(g.uDir, dir);
    gl.uniform4fv(g.uP, paramVec(shader, pr));
    if (st.kind === 'trans' && shader.backdrop) {
      // what a transition like Zoom Out Flip floats over: the colour the user chose, or (w = 0) a blurred copy of the clips
      const bc = hexRgb(trans.bgColor || '#000000');
      gl.uniform4f(g.uP, bc[0], bc[1], bc[2], trans.bg === 'blur' ? 0 : 1);
    }
    gl.uniform2f(g.uRes, w, hh);
    if (view) {
      gl.uniform1f(g.uVidAspect, view.aspect);
      gl.uniform1f(g.uZoom, view.zoom);
      gl.uniform2f(g.uPos, view.posX, view.posY);
      gl.uniform1f(g.uFit, view.fit);
      gl.uniform4f(g.uCrop, view.crop ? view.crop[0] : 0, view.crop ? view.crop[1] : 0, view.crop ? view.crop[2] : 0, view.crop ? view.crop[3] : 0);
      gl.uniform1f(g.uNeedBg, view.fit === 1 || Math.abs(view.posX) + Math.abs(view.posY) > 0.001 || view.zoom < 1 || (view.shape || 0) > 0 || (view.round || 0) > 0.001 ? 1 : 0);
      gl.uniform1f(g.uBgMode, view.bgMode || 0);
      const bc1 = view.bgCol1 || [0, 0, 0];
      const bc2 = view.bgCol2 || [0.17, 0.18, 0.4];
      gl.uniform3f(g.uBgCol1, bc1[0], bc1[1], bc1[2]);
      gl.uniform3f(g.uBgCol2, bc2[0], bc2[1], bc2[2]);
      gl.uniform1f(g.uBgAngle, view.bgAngle === undefined ? 90 : view.bgAngle);
      gl.uniform1f(g.uShape, view.shape || 0);
      gl.uniform1f(g.uRound, view.round || 0);
      const bhl = frameBehind;
      gl.uniform1f(g.uBehindOn, bhl ? 1 : 0);
      gl.uniform1i(g.uBehind, bhl ? 6 : 0);
      if (bhl) {
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, bhl);
        gl.activeTexture(gl.TEXTURE0);
      }
      gl.uniform1f(g.uOpacity, view.opacity === undefined ? 1 : view.opacity);
      const bgl = frameBg;
      gl.uniform1f(g.uBgOn, bgl ? 1 : 0);
      const fbl = st.which === 'A' ? frameBlend : null;
      gl.uniform1f(g.uBlendOn, fbl ? 1 : 0);
      if (fbl) {
        gl.uniform1f(g.uBlend, fbl.w);
        gl.uniform1i(g.uPrev, 4);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, fbl.prev);
        gl.activeTexture(gl.TEXTURE0);
      } else {
        gl.uniform1i(g.uPrev, 0);
      }
      const ffl = fbl ? frameFlow : null;
      gl.uniform1f(g.uFlowOn, ffl ? 1 : 0);
      gl.uniform1i(g.uFlow, ffl ? 7 : 0);
      if (ffl) {
        gl.uniform2f(g.uFlowSize, ffl.w, ffl.h);
        gl.activeTexture(gl.TEXTURE7);
        gl.bindTexture(gl.TEXTURE_2D, ffl.tex);
        gl.activeTexture(gl.TEXTURE0);
      }
      if (!bgl) gl.uniform1i(g.uBg, 0);
      if (bgl) {
        gl.uniform1f(g.uBgAspect, bgl.aspect);
        gl.uniform1i(g.uBg, 3);
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, bgl.tex);
        gl.activeTexture(gl.TEXTURE0);
      }
    }
    if (st.kind === 'mix') setMaskUniforms(g, viewA, st.p.region === 'subject' ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (st.kind === 'base') {
      if (st.which === 'A') aIdx = ti; else bIdx = ti;
    } else if (st.kind === 'trans') {
      aIdx = ti;
      bIdx = -1;
    } else if (st.kind === 'mix') {
      aIdx = ti;
      bIdx = -1;
    } else {
      const next = list[k + 1];
      if (next && next.kind === 'mix' && next.p === st.p) {
        next.prev = aIdx;            // keep the picture from before this effect: the mix step needs it
        bIdx = aIdx;
      }
      aIdx = ti;
    }
  });
  runSteps(steps, !textFx.length);
  if (textFx.length) {
    // the lyrics, text and overlays go onto the picture, then the effects run over all of it
    bIdx = -1;
    layerTargetFbo = fbo[aIdx];
    try { drawLayers(frameTT); } finally { layerTargetFbo = null; }
    const steps2 = [];
    textFx.forEach((p) => {
      steps2.push({ kind: 'fx', p });
      if (maskReady && p.region && p.region !== 'all') steps2.push({ kind: 'mix', p });
    });
    runSteps(steps2, true);
    drawTag();
    updateHandles();
  } else if (!skipLayers) {
    drawLayers(frameTT);
    drawTag();
    updateHandles();
  }
}

// ---------- smooth slow-motion: blend each frame with the one before it ----------
// A video at 30 frames a second slowed down to 0.25x would show every picture for 4+ screen frames and then jump.
// Instead we remember the previous picture and slide from it to the new one while the next one has not arrived.
function watchFrames(el) {
  if (!el.requestVideoFrameCallback || el.__watched) return;
  el.__watched = true;
  const tick = (now, meta) => { el.__vn = meta.presentedFrames; el.__vt = meta.mediaTime; el.requestVideoFrameCallback(tick); };
  el.requestVideoFrameCallback(tick);
}
const blendState = { el: null, n: -1, curT: 0, prevT: null, tex: [null, null], idx: 0 };
function updateBlend(el, T) {
  if (!el.requestVideoFrameCallback || el.__vn === undefined) return null;
  const st = blendState;
  if (!st.tex[0]) { st.tex[0] = makeTexture(); st.tex[1] = makeTexture(); }
  if (st.el !== el) { st.el = el; st.n = -1; st.prevT = null; }
  if (el.__vn !== st.n) {
    st.idx ^= 1;                                  // the older picture is replaced by the newest one
    uploadVideo(st.tex[st.idx], el);
    st.prevT = st.n >= 0 ? st.curT : null;
    st.curT = el.__vt;
    st.n = el.__vn;
  }
  if (st.prevT === null) return null;
  const fd = st.curT - st.prevT;                  // time between the two pictures
  if (!(fd > 0.004 && fd < 0.2)) return null;     // after a jump (seek) the two pictures are unrelated: no blend
  return { cur: st.tex[st.idx], prev: st.tex[st.idx ^ 1], w: clamp((T - st.curT) / fd, 0, 1), key: 'p' + st.n };
}
const slowEnough = (c, s) => c.blend !== false && speedAt(c, s) < 0.92;

// the different ways an effect / filter / sound effect can fade in and out
const FADE_CURVES = [
  { id: 'smooth', name: 'Smooth' },
  { id: 'linear', name: 'Linear (even)' },
  { id: 'snappy', name: 'Snappy (fast start, soft landing)' },
  { id: 'build', name: 'Slow build (then fast)' },
  { id: 'pop', name: 'Pop (overshoots, then settles)' },
  { id: 'stutter', name: 'Stutter (in steps)' }
];

// x goes 0 to 1 while the fade happens, the result is how strong the effect is (main.js has the same shapes for export)
function curveShape(id, x) {
  switch (id) {
    case 'linear': return x;
    case 'snappy': return 1 - Math.pow(1 - x, 3);
    case 'build': return x * x * x;
    case 'pop': { const y = x - 1; return 1 + 2.70158 * y * y * y + 1.70158 * y * y; }
    case 'stutter': return Math.floor(x * 5) / 5;
    default: return x * x * (3 - 2 * x);
  }
}

// how strong an effect / filter / sound effect is at timeline time tt, 0 to 1.
// It fades in over fadeIn seconds after its start and out over fadeOut seconds before its end, in the chosen style.
// Effects and filters now ease in and out on their own. If you never touched the Fade sliders the fade is
// half a second (never more than 40% of the effect's length, so short ones still reach full strength).
// Setting a slider to 0 makes it switch on / off instantly again.
function autoFade(it) { return Math.min(0.5, (it.end - it.start) * 0.4); }
function fadeInOf(it) { return it.fadeIn === undefined ? autoFade(it) : it.fadeIn; }
function fadeOutOf(it) { return it.fadeOut === undefined ? autoFade(it) : it.fadeOut; }

function envelopeOf(it, tt) {
  const fi = fadeInOf(it);
  const fo = fadeOutOf(it);
  const a = fi > 0 ? (tt - it.start) / fi : 1;
  const b = fo > 0 ? (it.end - tt) / fo : 1;
  const x = clamp(Math.min(a, b), 0, 1);
  return clamp(it.amount * curveShape(it.curve, x), 0, 1);
}

// every effect/filter that applies at timeline time tt, in the order they are drawn
// the settings of an effect (see "params" in effects.js) as the 4 numbers the shader gets; what is not set uses the default
function paramVec(shader, p) {
  const out = [0, 0, 0, 0];
  ((shader && shader.params) || []).slice(0, 4).forEach((d, i) => {
    const v = p && p[d.id] !== undefined ? p[d.id] : d.def;
    out[i] = v * (d.scale || 1);
  });
  return out;
}

function buildPasses(tt) {
  const list = [];
  ['effect', 'filter'].forEach((kind) => {
    items.forEach((it) => {
      if (it.kind === kind && it.fx !== 'follow' && it.fx !== 'hold' && tt >= it.start && tt < it.end) {
        const amount = envelopeOf(it, tt);
        if (amount > 0.001) list.push({ fx: it.fx, amount, time: tt - it.start, len: it.end - it.start, dir: 1, pr: it.p, region: it.region || 'all', withText: !!it.withText });
      }
    });
  });
  // the start and the end of the WHOLE video come last, over everything
  const total = totalDur();
  const io = (cfg, k) => {
    if (!cfg || cfg.type === 'none' || !SHADERS[cfg.type] || !(cfg.dur > 0)) return;
    const x = clamp(k, 0, 1);
    const amount = x * x * (3 - 2 * x);
    if (amount > 0.001) list.push({ fx: cfg.type, amount, time: tt, dir: 1 });
  };
  io(project.intro, 1 - tt / Math.max(0.05, project.intro.dur));
  io(project.outro, 1 - (total - tt) / Math.max(0.05, project.outro.dur));
  return list;
}

// how loud the whole video is at timeline time tt, because of the start / end fades (1 = normal)
function projectSoundGain(tt) {
  if (!project.fadeSound) return 1;
  const total = totalDur();
  let g = 1;
  if (project.intro.type !== 'none' && project.intro.dur > 0) g *= clamp(tt / project.intro.dur, 0, 1);
  if (project.outro.type !== 'none' && project.outro.dur > 0) g *= clamp((total - tt) / project.outro.dur, 0, 1);
  return g;
}

// ---------- undo / redo ----------
// Before anything changes, the project is saved as a snapshot. Undo goes back to the last snapshot.
const undoStack = [];
const redoStack = [];
const audioReg = new Map();   // every audio file ever added, so undo can bring a removed one back
let audioSeq = 0;

function snapshot() {
  return JSON.stringify({
    ratio,
    clips,
    items,
    sfx,
    sounds,
    markers,
    layers,
    project,
    audios: audios.map((a) => ({
      id: a.id, start: a.start, srcStart: a.srcStart, srcEnd: a.srcEnd, volume: a.volume, fade: a.fade, afx: a.afx,
      fadeIn: a.fadeIn, fadeOut: a.fadeOut, mute: a.mute, pitch: a.pitch, bass: a.bass, treble: a.treble, genAudio: a.genAudio
    }))
  });
}

function checkpoint() {
  if (exporting || !clips.length) return;
  const s = snapshot();
  if (undoStack[undoStack.length - 1] === s) return;
  undoStack.push(s);
  if (undoStack.length > 150) undoStack.shift();
  redoStack.length = 0;
  syncButtons();
}

function restore(str) {
  const s = JSON.parse(str);
  ratio = s.ratio;
  ratioSelect.value = ratio;
  clips = s.clips;
  items = s.items;
  sfx = s.sfx || [];
  sounds = s.sounds || [];
  markers = s.markers || [];
  layers = s.layers || [];
  layerRt.forEach((rt, id) => { if (!layers.some((L) => L.id === id) && rt.el) rt.el.pause(); });
  project = s.project || { intro: { type: 'none', dur: 0.8 }, outro: { type: 'none', dur: 0.8 }, fadeSound: true, tag: { on: false, corner: 'br', word: 'lyrics', mark: 'TM', color: '#ffffff', size: 1, opacity: 0.9 } };
  audioReg.forEach((a) => a.el.pause());
  audios = s.audios.map((p) => {
    const a = audioReg.get(p.id);
    Object.assign(a, p);
    if (p.genAudio === undefined) delete a.genAudio;          // a snapshot from before Auto edit touched this music
    if (a.slot) { setSlotFx(a.slot, a.afx); setSlotVoice(a.slot, voiceOf(a)); }
    return a;
  });
  sel = null;
  resetIncoming();
  curIdx = clamp(curIdx, 0, clips.length - 1);
  applyCanvasSize();
  enterClip(curIdx);
  const c = clips[curIdx];
  video.currentTime = clamp(video.currentTime, c.start, c.end);
  renderTimeline();
  renderInspector();
  renderLibrary();
  syncButtons();
}

function undo() {
  if (exporting || !clips.length) return;
  const now = snapshot();
  let prev = null;
  while (undoStack.length) {
    const s = undoStack.pop();
    if (s !== now) { prev = s; break; }   // skip steps that changed nothing
  }
  if (!prev) return syncButtons();
  redoStack.push(now);
  restore(prev);
}

function redo() {
  if (exporting || !clips.length) return;
  const now = snapshot();
  let next = null;
  while (redoStack.length) {
    const s = redoStack.pop();
    if (s !== now) { next = s; break; }
  }
  if (!next) return syncButtons();
  undoStack.push(now);
  restore(next);
}

undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);

// ---------- the white line (playhead) and the two players ----------
function timelineTime() {
  if (!clips.length) return 0;
  const c = clips[curIdx];
  // (the main player can be past the end of its clip: it is playing on into its spare footage during a transition)
  return startOf(curIdx) + Math.max(0, tauOfSrc(c, video.currentTime));
}

// how loud a clip is (a muted clip is silent, but keeps its volume setting for when you un-mute it)
const clipVol = (c) => (c.mute ? 0 : c.volume);

// the preview side of Pitch / Bass / Treble: the same three numbers are sent to FFmpeg when you export
const voiceOf = (o) => ({ pitch: o.pitch || 0, bass: o.bass || 0, treble: o.treble || 0 });

// the playing clip's sound (the spare player is kept silent until a transition brings it in)
function applyClipAudio(c) {
  const s = slotOf(video);
  if (s) {
    setSlotFx(s, c.afx);
    setSlotVoice(s, voiceOf(c));
    s.gain.gain.value = clipVol(c);
  } else {
    video.volume = clamp(clipVol(c), 0, 1);
  }
  const o = slotOf(other);
  if (o) o.gain.gain.value = 0;
  else other.volume = 0;
}

function enterClip(i) {
  curIdx = i;
  const c = clips[i];
  setSource(video, mediaOf(c));
  video.playbackRate = clamp(speedAt(c, c.start), 0.0625, 16);
  applyClipAudio(c);
}

function resetIncoming() {
  prepared = -1;
  incomingOn = false;
  incomingSynced = false;
  other.pause();
  const s = slotOf(other);
  if (s) s.gain.gain.value = 0;
}

function seekTimeline(tt) {
  if (!clips.length) return;
  tt = clamp(tt, 0, Math.max(0, totalDur() - 0.001));
  const i = ownerAt(tt);
  if (i !== curIdx) enterClip(i);
  resetIncoming();
  video.currentTime = srcTimeOf(i, tt);
  if (playing && video.paused) video.play().catch(() => {});
  dirty = true;
}

// While paused, if the white line is inside a transition, park the spare player on the incoming clip.
function ensureIncoming(tr, tt) {
  // paused (or scrubbing) inside a transition: the next clip shows the frame that belongs to this moment
  const j = tr.i + 1;
  setSource(other, mediaOf(clips[j]));
  other.pause();
  const want = srcTimeOf(j, tt);
  if (other.seeking) return;
  if (Math.abs(other.currentTime - want) > 0.03) other.currentTime = want;
  prepared = j;
  const sl = slotOf(other);
  if (sl) { setSlotFx(sl, clips[j].afx); setSlotVoice(sl, voiceOf(clips[j])); }
}

// ---------- playback ----------
// how early the next clip starts warming up before it is needed (it runs silently, hidden, to catch up)
const prerollOf = (j) => Math.min(0.12, clips[j].start / clips[j].speed);

function prepareIncoming(j) {
  mark('preloading next clip');
  const c = clips[j];
  const n = cutInfo(j - 1);
  const xb = n && !n.same ? n.xb : 0;
  // where the next clip has to be when the transition starts (inside its spare footage), minus a short run-up
  // so it is already moving when it is needed
  const pos = Math.max(0, srcOfTau(c, -xb));
  const lead = Math.min(0.12, pos / speedAt(c, pos));
  incomingPos = Math.max(0, srcOfTau(c, -xb - lead));
  setSource(other, mediaOf(c));
  other.pause();
  other.playbackRate = clamp(speedAt(c, incomingPos), 0.0625, 16);
  other.currentTime = incomingPos;
  const s = slotOf(other);
  if (s) { setSlotFx(s, c.afx); setSlotVoice(s, voiceOf(c)); s.gain.gain.value = 0; } else other.volume = 0;
  prepared = j;
  incomingOn = false;
  incomingSynced = false;
}

function startIncoming(j, tt) {
  const c = clips[j];
  const want = srcTimeOf(j, tt);
  if (Math.abs(other.currentTime - want) > 0.08) other.currentTime = want;   // we jumped into the middle of a transition
  other.playbackRate = clamp(speedAt(c, want), 0.0625, 16);
  other.play().catch(() => {});
  incomingOn = true;
}

// the clip has ended: the spare player (already playing the next clip) becomes the main one
function swapToNext() {
  mark('clip swap');
  const j = curIdx + 1;
  if (prepared !== j) prepareIncoming(j);
  if (!incomingOn) startIncoming(j, timelineTime());
  const old = video;
  video = other;
  other = old;
  old.pause();
  prepared = -1;
  incomingOn = false;
  incomingSynced = false;
  curIdx = j;
  video.playbackRate = clamp(speedAt(clips[j], video.currentTime), 0.0625, 16);
  applyClipAudio(clips[j]);
  if (video.paused) video.play().catch(() => {});
  dirty = true;
}

// runs every frame while playing: warms up the next clip, brings it in, swaps when the clip ends
// two neighbouring clips that are just the two halves of one split (same file, the second starts exactly
// where the first ends, same speed, no transition between them) can play as one: no swap needed
function isSeamless(i) {
  const a = clips[i];
  const b = clips[i + 1];
  return !!b && contiguous(i);
}

// a clip with a speed ramp changes its playback speed all the time while it plays
function updateRampRate() {
  const c = clips[curIdx];
  if (c && c.ramp) video.playbackRate = clamp(speedAt(c, video.currentTime), 0.0625, 16);
  const nx = incomingOn && prepared >= 0 ? clips[prepared] : null;
  if (nx && nx.ramp) other.playbackRate = clamp(speedAt(nx, other.currentTime), 0.0625, 16);
}

function advancePlayback() {
  // a split in the middle of ONE video file: nothing to swap or preload, the same player just keeps going
  while (curIdx < clips.length - 1 && isSeamless(curIdx) && video.currentTime >= clips[curIdx].end - 0.002) {
    curIdx += 1;
    mark('crossed a split');
    applyClipAudio(clips[curIdx]);
    dirty = true;
  }
  const i = curIdx;
  const c = clips[i];
  if (i < clips.length - 1 && isSeamless(i)) return;
  if (i >= clips.length - 1) {
    if (video.currentTime >= c.end - 0.001) { playing = false; video.pause(); }
    return;
  }
  const tt = timelineTime();
  const nxt = clips[i + 1];
  const n = cutInfo(i);                               // null when this cut has no transition
  const s = clipStarts();
  const Ts = s[i + 1];                                // where the next clip starts on the timeline
  const winStart = Ts - (n ? n.xb : 0);               // where the transition starts (or the cut itself)
  const xa = n ? n.xa : 0;                            // how far this clip plays on past its end, into its spare footage
  const pos = Math.max(0, srcOfTau(nxt, -(n ? n.xb : 0)));
  const lead = Math.min(0.12, pos / speedAt(nxt, pos));       // the next clip starts a moment early so it is already moving

  // a clip from ANOTHER file needs longer to load, so it starts warming up earlier
  const ahead = mediaOf(nxt).id === mediaOf(c).id ? 0.7 : 2.0;
  if (prepared !== i + 1 && tt >= winStart - lead - ahead) prepareIncoming(i + 1);
  if (prepared === i + 1 && !incomingOn && tt >= winStart - lead) startIncoming(i + 1, tt);
  if (incomingOn) {
    // line it up with the white line: once right after it starts moving (still hidden), then only if it drifts a lot
    const want = srcTimeOf(i + 1, tt);
    const diff = Math.abs(other.currentTime - want);
    if (!incomingSynced) {
      // wait until it is really moving (a video needs a few frames to get going), then line it up once
      if (other.currentTime > incomingPos + 0.002 || tt - winStart > 0.3) {
        if (diff > 0.02) other.currentTime = want;
        incomingSynced = true;
      }
    } else if (diff > 0.25) {
      other.currentTime = want;
    }
  }
  // the clip that is leaving plays on into its spare footage until the transition is over, then the next one takes over
  const realLen = isFinite(video.duration) && video.duration > 0 ? video.duration : mediaOf(c).duration;
  const target = Math.min(srcOfTau(c, durOf(c) + xa), realLen - 0.03);
  if (video.currentTime >= target - 0.001 || video.ended) swapToNext();
}

// the timed sound effects that are active at timeline time tt (setSfxLevels is in audio.js)
function updateSfxPreview(tt) {
  const levels = {};
  sfx.forEach((x) => {
    if (tt >= x.start && tt < x.end) levels[x.fx] = Math.max(levels[x.fx] || 0, envelopeOf(x, tt));
  });
  setSfxLevels(levels);
}

// sound during a transition: the old clip fades out while the new one fades in
function updateClipAudio(tr) {
  const c = clips[curIdx];
  let gMain = clipVol(c);
  let gOther = 0;
  if (tr && !tr.same && curIdx === tr.i) {
    // equal-power crossfade: the clip that is leaving fades out while the next one fades in
    gMain = clipVol(c) * Math.cos(tr.p * Math.PI / 2);
    gOther = clipVol(clips[tr.i + 1]) * Math.sin(tr.p * Math.PI / 2);
  }
  const sm = slotOf(video);
  const so = slotOf(other);
  if (sm) sm.gain.gain.value = gMain; else video.volume = clamp(gMain, 0, 1);
  if (so) so.gain.gain.value = gOther; else other.volume = clamp(gOther, 0, 1);
}

// ---------- selection ----------
function select(type, ref) {
  sel = ref ? { type, ref } : null;
  dirty = true;
  renderTimeline();
  renderInspector();
  syncButtons();
  if (ref && activeLeft !== 'settings') { activeLeft = 'settings'; syncTabs(); }
}
const isSel = (type, ref) => !!sel && sel.type === type && sel.ref === ref;

function syncButtons() {
  const has = clips.length > 0 && !exporting;
  playBtn.disabled = !has;
  splitBtn.disabled = !has;
  exportBtn.disabled = !has;
  openBtn.disabled = exporting;
  deleteBtn.disabled = !has || !sel || (sel.type === 'clip' && clips.length < 2);
  undoBtn.disabled = !has || undoStack.length === 0;
  redoBtn.disabled = !has || redoStack.length === 0;
  if (markBtn) markBtn.disabled = !has;
}

// ---------- drawing the timeline ----------
function packLanes(list, endOf) {
  // when blocks overlap in time, put them on separate lines
  const sorted = list.slice().sort((a, b) => a.start - b.start);
  const ends = [];
  const lane = new Map();
  sorted.forEach((o) => {
    let l = ends.findIndex((e) => e <= o.start + 1e-6);
    if (l < 0) { l = ends.length; ends.push(0); }
    ends[l] = endOf(o);
    lane.set(o, l);
  });
  return { lane, count: ends.length };
}

function makeBlock(cls, left, width, top, height, name, sub, selected) {
  const el = h('div', 'block ' + cls + (selected ? ' selected' : ''));
  el.style.left = left + 'px';
  el.style.width = Math.max(4, width) + 'px';
  el.style.top = top + 'px';
  el.style.height = height + 'px';
  const label = h('div', 'blk-label');
  label.appendChild(h('span', 'blk-name', name));
  if (sub) label.appendChild(h('span', 'blk-sub', sub));
  el.appendChild(label);
  return el;
}

function addHandles(el, onLeft, onRight) {
  const l = h('div', 'handle left');
  const r = h('div', 'handle right');
  l.addEventListener('pointerdown', onLeft);
  r.addEventListener('pointerdown', onRight);
  el.appendChild(l);
  el.appendChild(r);
}

// shows the fade in / fade out of a block as a soft dark ramp on its edges
function addRamps(el, it) {
  const len = it.end - it.start;
  const fi = Math.min(fadeInOf(it), len);
  const fo = Math.min(fadeOutOf(it), len);
  if (fi > 0) {
    const r = h('div', 'ramp ramp-in');
    r.style.width = fi * pxPerSec + 'px';
    el.appendChild(r);
  }
  if (fo > 0) {
    const r = h('div', 'ramp ramp-out');
    r.style.width = fo * pxPerSec + 'px';
    el.appendChild(r);
  }
}

const sfxName = (id) => (AUDIO_FX.find((f) => f.id === id) || { name: id }).name;

function fmtSpeed(s) { return (Math.round(s * 100) / 100) + 'x'; }

function renderTimeline() {
  if (playing) mark('timeline redraw');
  const total = totalDur();
  tracks.style.width = Math.max(tracksWrap.clientWidth - 2, total * pxPerSec + 80) + 'px';
  rowVideo.replaceChildren();
  rowFx.replaceChildren();
  rowSfx.replaceChildren();
  rowSounds.replaceChildren();
  drawMarkers();
  rowText.replaceChildren();
  rowLayers.replaceChildren();
  rowAudio.replaceChildren();

  // --- video clips (they overlap where a transition is) + the markers on the cuts ---
  const starts = clipStarts();
  clips.forEach((c, i) => {
    // where two clips overlap, each block stops halfway through the overlap, so they never look stacked on each other
    const rPrev = i > 0 ? effTrans(i - 1) : 0;
    const rNext = effTrans(i);
    const el = makeBlock('clip', (starts[i] + rPrev / 2) * pxPerSec, (durOf(c) - rPrev / 2 - rNext / 2) * pxPerSec, 7, 50, (i + 1) + '. ' + mediaOf(c).name,
      c.ramp ? 'ramp' : c.speed !== 1 ? fmtSpeed(c.speed) : '', isSel('clip', c));
    el.dataset.ci = i;
    el.addEventListener('pointerdown', (e) => { select('clip', c); startReorder(e, c); }); // the click also moves the white line (see below)
    addHandles(el, (e) => trimClip(e, c, 'left'), (e) => trimClip(e, c, 'right'));
    rowVideo.appendChild(el);
  });
  clips.forEach((c, i) => {
    if (i === clips.length - 1) return;
    const sp = transSpan(i);
    const d = sp.end - sp.start;
    const w = d > 0 ? Math.max(22, d * pxPerSec) : 16;
    const x0 = sp.start * pxPerSec;                    // where the transition starts
    const cut = h('div', 'cut' + (d > 0 ? ' has-trans' : '') + (isSel('cut', c) ? ' selected' : ''),
      d > 0 ? SHADERS[c.trans.type].name : '');
    cut.style.left = (d > 0 ? x0 : x0 - w / 2) + 'px';
    cut.style.width = w + 'px';
    cut.title = 'Transition';
    cut.addEventListener('pointerdown', (e) => { e.stopPropagation(); select('cut', c); });
    rowVideo.appendChild(cut);
  });

  // --- effects and filters ---
  const fxPack = packLanes(items, (o) => o.end);
  rowFx.style.height = Math.max(40, fxPack.count * 30 + 10) + 'px';
  items.forEach((it) => {
    const lane = fxPack.lane.get(it);
    const el = makeBlock('fx-' + it.kind, it.start * pxPerSec, (it.end - it.start) * pxPerSec,
      5 + lane * 30, 26, fxDef(it.fx).name, '', isSel('item', it));
    addRamps(el, it);
    el.addEventListener('pointerdown', (e) => dragItem(e, it, 'move'));
    addHandles(el, (e) => dragItem(e, it, 'left'), (e) => dragItem(e, it, 'right'));
    rowFx.appendChild(el);
  });

  // --- timed sound effects ---
  const sxPack = packLanes(sfx, (o) => o.end);
  rowSfx.style.height = Math.max(40, sxPack.count * 30 + 10) + 'px';
  sfx.forEach((x) => {
    const lane = sxPack.lane.get(x);
    const el = makeBlock('fx-sfx', x.start * pxPerSec, (x.end - x.start) * pxPerSec,
      5 + lane * 30, 26, sfxName(x.fx), '', isSel('sfx', x));
    addRamps(el, x);
    el.addEventListener('pointerdown', (e) => dragItem(e, x, 'move', 'sfx'));
    addHandles(el, (e) => dragItem(e, x, 'left', 'sfx'), (e) => dragItem(e, x, 'right', 'sfx'));
    rowSfx.appendChild(el);
  });

  // --- sound effects (the hits): the ones you placed, and the ones that go with a block (a small tab, click it to open the block) ---
  const hits = collectHits();
  const minSec = 46 / pxPerSec;                  // a block is never too narrow to read
  const spans = hits.map((hh) => ({ start: Math.max(0, hh.time), end: Math.max(0, hh.time) + Math.max(hh.len, minSec) }));
  const hp = packLanes(spans, (o) => o.end);
  rowSounds.style.height = Math.max(40, hp.count * 30 + 10) + 'px';
  hits.forEach((hh, i) => {
    const lane = hp.lane.get(spans[i]);
    const sp = spans[i];
    const el = makeBlock('fx-sound' + (hh.paired ? ' paired' : ''), sp.start * pxPerSec, (sp.end - sp.start) * pxPerSec, 5 + lane * 30, 26,
      (hh.paired ? '\u266a ' : '') + soundName(hh.sfx), '', isSel(hh.ownerType, hh.owner));
    el.title = hh.paired ? 'Goes with a block. Click to open that block.' : 'Drag to move it';
    if (hh.paired) el.addEventListener('pointerdown', (e) => { e.stopPropagation(); select(hh.ownerType, hh.owner); });
    else el.addEventListener('pointerdown', (e) => dragSound(e, hh.owner));
    rowSounds.appendChild(el);
  });

  // --- text, pictures and videos laid over (or behind) the clips ---
  [[layers.filter((L) => L.kind === 'text'), rowText, 'layer-text'], [layers.filter((L) => L.kind !== 'text'), rowLayers, 'layer-media']].forEach(([list, row, cls]) => {
    const pk = packLanes(list, (o) => o.end);
    row.style.height = Math.max(40, pk.count * 30 + 10) + 'px';
    list.forEach((L) => {
      const lane = pk.lane.get(L);
      const f = L.file ? layerFiles.get(L.file) : null;
      const label = L.kind === 'text' ? (L.cutout ? 'Cutout: ' : L.behind ? 'Behind: ' : '') + (L.text || 'Text').replace(/\s+/g, ' ').slice(0, 24) : (L.below ? 'Background: ' : L.behind ? 'Behind: ' : L.cell ? 'Cell ' + (L.cell.slot + 1) + ': ' : '') + (L.kind === 'color' ? 'Colour card' : f ? f.name : 'Layer');
      const el = makeBlock(L.below ? 'layer-bg' : cls, L.start * pxPerSec, (L.end - L.start) * pxPerSec, 5 + lane * 30, 26, label, '', isSel('layer', L));
      el.addEventListener('pointerdown', (e) => dragItem(e, L, 'move', 'layer'));
      addHandles(el, (e) => dragItem(e, L, 'left', 'layer'), (e) => dragItem(e, L, 'right', 'layer'));
      row.appendChild(el);
    });
  });

  // --- audio overlays ---
  const auPack = packLanes(audios, (o) => o.start + audioLen(o));
  rowAudio.style.height = Math.max(40, auPack.count * 30 + 10) + 'px';
  audios.forEach((a) => {
    const lane = auPack.lane.get(a);
    const el = makeBlock('au', a.start * pxPerSec, audioLen(a) * pxPerSec, 5 + lane * 30, 26, a.name, '', isSel('audio', a));
    el.addEventListener('pointerdown', (e) => dragAudio(e, a, 'move'));
    addHandles(el, (e) => dragAudio(e, a, 'left'), (e) => dragAudio(e, a, 'right'));
    rowAudio.appendChild(el);
  });

  dirty = true;
}

function formatTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return m + ':' + s;
}

function updateTimeUI(tt) {
  timeNow.textContent = formatTime(tt);
  timeTotal.textContent = formatTime(totalDur());
  const px = tt * pxPerSec;
  playhead.style.transform = 'translateX(' + px + 'px)';
  // while playing, keep the white line in view
  if (playing && (px > tracksWrap.scrollLeft + tracksWrap.clientWidth - 30 || px < tracksWrap.scrollLeft)) {
    tracksWrap.scrollLeft = Math.max(0, px - 60);
  }
}

function updateScale() {
  pxPerSec = ((tracksWrap.clientWidth - 24) / fitSeconds) * Number(zoomSlider.value);
}

// ---------- dragging things on the timeline ----------
function dragX(e, onMove, onEnd) {
  e.stopPropagation();
  e.preventDefault();
  checkpoint();                    // so undo can bring things back to how they were before the drag
  const x0 = e.clientX;
  const move = (ev) => onMove((ev.clientX - x0) / pxPerSec);
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    showSnap(null);
    if (onEnd) onEnd();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

// trim a clip: drag its left or right edge
function trimClip(e, c, side) {
  e.stopPropagation();
  if (exporting) return;
  playing = false;
  video.pause();
  select('clip', c);
  enterClip(clips.indexOf(c));
  resetIncoming();
  const original = side === 'left' ? c.start : c.end;
  dragX(e, (dt) => {
    const sp = speedAt(c, original);
    const minSrc = MIN_LEN * sp;
    if (side === 'left') c.start = clamp(original + dt * sp, 0, c.end - minSrc);
    else c.end = clamp(original + dt * sp, c.start + minSrc, mediaOf(c).duration);
    video.currentTime = side === 'left' ? c.start : Math.max(c.start, c.end - 0.05); // show the frame at the edge
    renderTimeline();
  }, renderInspector);
}

// move an effect/filter, or drag its edges to change how long it lasts
function dragItem(e, it, mode, type) {
  e.stopPropagation();
  if (exporting) return;
  select(type || 'item', it);
  const s0 = it.start;
  const e0 = it.end;
  const len = e0 - s0;
  const total = totalDur();
  dragX(e, (dt) => {
    if (mode === 'move') {
      it.start = clamp(snapMove(clamp(s0 + dt, 0, Math.max(0, total - len)), len), 0, Math.max(0, total - len));
      it.end = it.start + len;
    } else if (mode === 'left') {
      it.start = clamp(snapEdge(s0 + dt), 0, e0 - 0.2);
    } else {
      it.end = clamp(snapEdge(e0 + dt), s0 + 0.2, Math.max(total, s0 + 0.2));
    }
    renderTimeline();
  }, renderInspector);
}

// move an audio block, or drag its edges to cut the audio shorter / longer
function dragAudio(e, a, mode) {
  e.stopPropagation();
  if (exporting) return;
  select('audio', a);
  const st0 = a.start;
  const ss0 = a.srcStart;
  const se0 = a.srcEnd;
  dragX(e, (dt) => {
    if (mode === 'move') {
      a.start = Math.max(0, snapMove(Math.max(0, st0 + dt), se0 - ss0));
    } else if (mode === 'left') {
      const d = clamp(snapEdge(st0 + dt) - st0, Math.max(-ss0, -st0), (se0 - ss0) - MIN_LEN);
      a.srcStart = ss0 + d;
      a.start = st0 + d;
    } else {
      a.srcEnd = clamp(se0 + dt, ss0 + MIN_LEN, a.duration);
    }
    renderTimeline();
  }, renderInspector);
}

// click or drag on the empty timeline to move the white line
function scrubTo(clientX) {
  const rect = tracks.getBoundingClientRect();
  seekTimeline((clientX - rect.left) / pxPerSec);
}
tracks.addEventListener('pointerdown', (e) => {
  if (!clips.length || exporting) return;
  scrubbing = true;
  scrubTo(e.clientX);
});
window.addEventListener('pointermove', (e) => { if (scrubbing) scrubTo(e.clientX); });
window.addEventListener('pointerup', () => { scrubbing = false; });

// ---------- the settings panel (changes with what you selected) ----------
function addTitle(text) { inspector.appendChild(h('div', 'insp-title', text)); }
function addHint() { /* long explanations are not shown any more */ }
function addNote(text) { inspector.appendChild(h('div', 'insp-note', text)); }

function addSlider(label, min, max, step, value, fmt, onInput, onDone) {
  const stepper = /^(Volume|Intensity|Level|Bass|Treble|Pitch|Length)/i.test(label);   // these get [-] and [+] buttons
  const row = h('div', 'insp-row' + (stepper ? ' has-step' : ''));
  const input = document.createElement('input');
  input.type = 'range';
  input.min = min;
  input.max = max;
  input.step = step;
  input.value = value;
  paintRange(input);
  const val = h('span', 'time', fmt(Number(value)));
  input.addEventListener('pointerdown', checkpoint);   // one undo step per drag of the slider
  input.addEventListener('keydown', checkpoint);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    val.textContent = fmt(v);
    paintRange(input);
    onInput(v);
  });
  if (onDone) input.addEventListener('change', onDone);
  row.appendChild(h('label', '', label));
  if (stepper) {
    // one click moves by about a twentieth of the range (a whole multiple of the slider's own step)
    const inc = Math.max(Number(step), Math.round(((max - min) / 20) / step) * step);
    const nudge = (dir) => {
      checkpoint();
      const v = clamp(Math.round((Number(input.value) + dir * inc) / step) * step, min, max);
      input.value = v;
      input.dispatchEvent(new Event('input'));
      if (onDone) onDone();
    };
    const wrapStep = h('div', 'step-wrap');
    const minus = h('button', 'step-btn', '−');
    const plus = h('button', 'step-btn', '+');
    minus.type = plus.type = 'button';
    minus.title = 'Less';
    plus.title = 'More';
    minus.addEventListener('click', () => nudge(-1));
    plus.addEventListener('click', () => nudge(1));
    wrapStep.appendChild(minus);
    wrapStep.appendChild(input);
    wrapStep.appendChild(plus);
    row.appendChild(wrapStep);
  } else {
    row.appendChild(input);
  }
  row.appendChild(val);
  inspector.appendChild(row);
}

// a row of preset chips (one of them is lit)
function addChips(label, options, currentId, onPick) {
  const row = h('div', 'insp-row');
  row.appendChild(h('label', '', label));
  const box = h('div', 'chip-row');
  options.forEach((o) => {
    const c = h('button', 'chip' + (o.id === currentId ? ' active' : ''), o.name);
    c.type = 'button';
    c.addEventListener('click', () => { checkpoint(); onPick(o.id); renderInspector(); });
    box.appendChild(c);
  });
  row.appendChild(box);
  inspector.appendChild(row);
}

// four sliders that cut away the left, right, top and bottom of a picture. Opposite sides can never meet: together they
// leave at least 10% of the picture. When a slider is let go the list is drawn again, so every slider's limit is right.
function addCropSliders(obj) {
  const sides = [['cropL', 'cropR', 'Crop left'], ['cropR', 'cropL', 'Crop right'], ['cropT', 'cropB', 'Crop top'], ['cropB', 'cropT', 'Crop bottom']];
  sides.forEach(([key, other, label]) => {
    const room = Math.max(0, Math.round((0.9 - cropPart(obj[other])) * 100));
    addSlider(label, 0, Math.max(1, room), 1, Math.min(room, Math.round(cropPart(obj[key]) * 100)), (v) => v + '%', (v) => {
      obj[key] = Math.min(v / 100, 0.9 - cropPart(obj[other]));
      dirty = true;
    }, () => renderInspector());
  });
}

function addSelect(label, options, value, onChange) {
  const row = h('div', 'insp-row');
  const s = document.createElement('select');
  s.className = 'insp-select';
  options.forEach((o) => {
    const op = document.createElement('option');
    op.value = o.id;
    op.textContent = o.name;
    s.appendChild(op);
  });
  s.value = value;
  s.addEventListener('change', () => { checkpoint(); onChange(s.value); });
  row.appendChild(h('label', '', label));
  row.appendChild(s);
  inspector.appendChild(row);
}

function addButton(text, cls, onClick) {
  const b = h('button', cls, text);
  b.addEventListener('click', onClick);
  inspector.appendChild(b);
}


function addColor(label, value, onInput) {
  const row = h('div', 'insp-row');
  const input = document.createElement('input');
  input.type = 'color';
  input.value = value;
  input.className = 'insp-color';
  input.addEventListener('pointerdown', checkpoint);
  input.addEventListener('input', () => onInput(input.value));
  row.appendChild(h('label', '', label));
  row.appendChild(input);
  inspector.appendChild(row);
}

function addToggle(label, value, onChange) {
  const row = h('div', 'insp-row');
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = !!value;
  input.className = 'insp-check';
  input.addEventListener('change', () => { checkpoint(); onChange(input.checked); });
  row.appendChild(h('label', '', label));
  row.appendChild(input);
  inspector.appendChild(row);
}

// the extra settings of a text motion (Comes in with: "Text: Rise, word by word" and so on): which pieces move,
// how long the wave of movement is, how they ease, and in what order. which = 'animIn' or 'animOut'
function addMotionControls(L, which) {
  const a = L[which];
  const def = a && MOTION_BY_ID[a.type];
  if (!def) return;
  const label = which === 'animIn' ? 'in' : 'out';
  const set = (key, v) => { L[which] = Object.assign({}, L[which], { [key]: v }); dirty = true; };
  addSelect('Break into (' + label + ')', TEXT_UNITS, a.unit || 'default', (id) => { set('unit', id === 'default' ? undefined : id); });
  addSlider('Wave (' + label + ')', 0, 90, 1, Math.round((a.stagger !== undefined ? a.stagger : def.stagger) * 100), (v) => (v === 0 ? 'all at once' : v + '%'), (v) => set('stagger', v / 100));
  addSelect('Easing (' + label + ')', TEXT_EASES, a.ease || def.ease, (id) => set('ease', id));
  addSelect('Order (' + label + ')', TEXT_ORDERS, a.order || def.order, (id) => set('order', id));
  if (L.bg) addNote('Letter motion is off while the text sits on a box.');
}

// Pitch + tone controls, shared by video clips and audio files. obj = the clip or audio file (it keeps pitch, bass, treble),
// apply() = tells the preview sound to pick the new numbers up.
const TONE_PRESETS = [
  { id: 'flat', name: 'Flat (no change)', bass: 0, treble: 0 },
  { id: 'warm', name: 'Warm', bass: 4, treble: -2 },
  { id: 'bright', name: 'Bright', bass: -1, treble: 5 },
  { id: 'voice', name: 'Voice boost', bass: -3, treble: 4 },
  { id: 'bassboost', name: 'Bass boost', bass: 8, treble: 0 }
];
function addVoiceControls(obj, apply) {
  const sign = (v) => (v > 0 ? '+' : '') + v;
  addTitle('Pitch and tone');
  addSlider('Pitch', -12, 12, 0.5, obj.pitch || 0, (v) => sign(v) + ' semitones', (v) => { obj.pitch = v; apply(); });
  if (pitchPreviewState() === 'failed') addNote('The preview cannot play pitch here. The export still has it.');
  const now = TONE_PRESETS.find((t) => t.bass === (obj.bass || 0) && t.treble === (obj.treble || 0));
  addSelect('Tone', TONE_PRESETS.concat(now ? [] : [{ id: 'custom', name: 'Custom' }]), now ? now.id : 'custom', (id) => {
    const t = TONE_PRESETS.find((x) => x.id === id);
    if (!t) return;
    obj.bass = t.bass;
    obj.treble = t.treble;
    apply();
    renderInspector();
  });
  addSlider('Bass', -12, 12, 1, obj.bass || 0, (v) => sign(v) + ' dB', (v) => { obj.bass = v; apply(); }, () => renderInspector());
  addSlider('Treble', -12, 12, 1, obj.treble || 0, (v) => sign(v) + ' dB', (v) => { obj.treble = v; apply(); }, () => renderInspector());
  if (obj.pitch || obj.bass || obj.treble) {
    addButton('Reset voice', 'btn btn-secondary', () => {
      checkpoint();
      obj.pitch = 0;
      obj.bass = 0;
      obj.treble = 0;
      apply();
      renderInspector();
    });
  }
}

function addTextArea(label, value, onInput) {
  inspector.appendChild(h('div', 'insp-note', label));
  const t = document.createElement('textarea');
  t.className = 'insp-text';
  t.value = value;
  t.rows = 3;
  t.addEventListener('focus', checkpoint);
  t.addEventListener('input', () => onInput(t.value));
  inspector.appendChild(t);
}

// how the WHOLE video starts and ends
function inspectProject() {
  addTitle('Whole video');
  addHint('How the whole video begins and ends. Click any block on the timeline to edit it instead.');
  const opts = [{ id: 'none', name: 'None' }].concat(LIBRARY.inout.map((x) => ({ id: x.id, name: x.name })));
  addSelect('Start', opts, project.intro.type, (id) => { project.intro.type = id; dirty = true; });
  addSlider('Start length', 0.2, 3, 0.1, project.intro.dur, (v) => v.toFixed(1) + 's', (v) => { project.intro.dur = v; dirty = true; });
  addSelect('End', opts, project.outro.type, (id) => { project.outro.type = id; dirty = true; });
  addSlider('End length', 0.2, 3, 0.1, project.outro.dur, (v) => v.toFixed(1) + 's', (v) => { project.outro.dur = v; dirty = true; });
  addToggle('Fade the sound too', project.fadeSound, (v) => { project.fadeSound = v; });
  addHint('Fade, blur, zoom, flash, glitch or spin: pick one for the start and one for the end, and how long it lasts.');
  // the ARSIS tag
  if (!project.tag) project.tag = { on: false, corner: 'br', word: 'lyrics', mark: 'TM', color: '#ffffff', size: 1, opacity: 0.9 };
  const tg = project.tag;
  addTitle('ARSIS tag');
  addToggle('Show the ARSIS tag', tg.on, (v) => { tg.on = v; dirty = true; renderInspector(); });
  if (tg.on) {
    addSelect('Corner', [{ id: 'tl', name: 'Top left' }, { id: 'tr', name: 'Top right' }, { id: 'bl', name: 'Bottom left' }, { id: 'br', name: 'Bottom right' }], tg.corner || 'br', (id) => { tg.corner = id; dirty = true; });
    addSelect('Mark after ARSIS', [{ id: 'TM', name: 'TM' }, { id: 'none', name: 'None' }], tg.mark === '' ? 'none' : 'TM', (id) => { tg.mark = id === 'none' ? '' : 'TM'; dirty = true; });
    addTextArea('Small word under it', tg.word === undefined ? 'lyrics' : tg.word, (v) => { tg.word = v.replace(/\n/g, ' '); dirty = true; });
    addSlider('Size', 40, 250, 10, Math.round((tg.size === undefined ? 1 : tg.size) * 100), (v) => v + '%', (v) => { tg.size = v / 100; dirty = true; });
    addSlider('Opacity', 20, 100, 5, Math.round((tg.opacity === undefined ? 0.9 : tg.opacity) * 100), (v) => v + '%', (v) => { tg.opacity = v / 100; dirty = true; });
    addColor('Colour', tg.color || '#ffffff', (v) => { tg.color = v; dirty = true; });
  }
  addHint('A small ARSIS mark in a corner of the whole video, with the R turned to face left. Clear the small word to hide it. It is drawn over everything, in the preview and in the export.');
}


// a scrollable list of fonts, each shown in its own font
function addFontPicker(L) {
  inspector.appendChild(h('div', 'insp-note', 'Font: ' + L.font));
  const box = h('div', 'font-picker');
  LAYER_FONT_GROUPS.forEach((g) => {
    box.appendChild(h('div', 'font-group', g.name));
    g.fonts.forEach((f) => {
      const b = h('button', 'font-item' + (f.id === L.font ? ' active' : ''), f.id);
      b.style.fontFamily = '"' + f.id + '", "Segoe UI", sans-serif';
      b.addEventListener('click', () => {
        checkpoint();
        L.font = f.id;
        if (f.bold === false) L.bold = false;
        dirty = true;
        renderInspector();
      });
      box.appendChild(b);
    });
  });
  inspector.appendChild(box);
}

function inspectLayer(L) {
  const f = L.file ? layerFiles.get(L.file) : null;
  if (L.kind === 'text') {
    addTitle(L.cutout ? 'Cutout card' : 'Text');
    if (L.cutout) addHint('The card covers the whole picture. The letters are holes in it, so your video plays inside them. Bold, wide fonts work best.');
    addTextArea('What it says (Enter = new line)', L.text, (v) => { L.text = v; dirty = true; renderTimeline(); });
    addFontPicker(L);
    addSlider('Size', 2, L.cutout ? 60 : 20, 0.5, Math.round(L.size * 200) / 2, (v) => v + '%', (v) => { L.size = v / 100; dirty = true; });
    addSlider('Stretch height', 30, 300, 5, Math.round((L.stretchY || 1) * 100), (v) => v + '%', (v) => { L.stretchY = v / 100; dirty = true; });
    addSlider('Stretch width', 30, 300, 5, Math.round((L.stretchX || 1) * 100), (v) => v + '%', (v) => { L.stretchX = v / 100; dirty = true; });
    if (L.cutout) {
      addColor('Card colour', L.cardColor || '#111111', (v) => { L.cardColor = v; dirty = true; });
      addToggle('Gradient card', !!L.cardGradient, (v) => { L.cardGradient = v; dirty = true; renderInspector(); });
      if (L.cardGradient) {
        addColor('Second colour', L.cardColor2 || '#3b2a8a', (v) => { L.cardColor2 = v; dirty = true; });
        addSlider('Gradient angle', 0, 360, 5, L.cardAngle === undefined ? 90 : L.cardAngle, (v) => v + '\u00b0', (v) => { L.cardAngle = v; dirty = true; });
      }
    } else {
      addColor('Colour', L.color, (v) => { L.color = v; dirty = true; });
      addSlider('Text opacity', 0, 100, 1, Math.round((L.fillAlpha === undefined ? 1 : L.fillAlpha) * 100), (v) => v + '%', (v) => { L.fillAlpha = v / 100; dirty = true; });
      addSelect('Rainbow', [{ id: 'none', name: 'Off (one colour)' }, { id: 'flow', name: 'Flowing rainbow (moves through the letters)' }, { id: 'roygbiv', name: 'Letter by letter: red, orange, yellow, green, blue, indigo, violet' }, { id: 'bivroyg', name: 'Letter by letter: blue, indigo, violet, red, orange, yellow, green' }], L.rainbow || 'none', (id) => { L.rainbow = id === 'none' ? undefined : id; dirty = true; renderInspector(); });
      if (L.rainbow === 'flow') addSlider('Rainbow speed', 0, 100, 5, Math.round((L.rainbowSpeed === undefined ? 0.25 : L.rainbowSpeed) * 100), (v) => (v === 0 ? 'still' : v + '%'), (v) => { L.rainbowSpeed = v / 100; dirty = true; });
    }
    addToggle('Bold', L.bold, (v) => { L.bold = v; dirty = true; });
    addToggle('CAPITALS', L.upper, (v) => { L.upper = v; dirty = true; });
    addSlider('Letter spacing', -5, 60, 1, Math.round((L.tracking || 0) * 100), (v) => v + '%', (v) => { L.tracking = v / 100; dirty = true; });
    addSlider('Line spacing', 70, 200, 5, Math.round((L.lineH || 1.22) * 100), (v) => v + '%', (v) => { L.lineH = v / 100; dirty = true; });
    if (L.cutout) {
      addToggle('Outline around the letters', !!L.cutOutline, (v) => { L.cutOutline = v; dirty = true; renderInspector(); });
      if (L.cutOutline) {
        addColor('Outline colour', L.cutOutlineColor || '#ffffff', (v) => { L.cutOutlineColor = v; dirty = true; });
        addSlider('Outline width', 5, 100, 1, Math.round((L.cutOutlineW === undefined ? 0.3 : L.cutOutlineW) * 100), (v) => v + '%', (v) => { L.cutOutlineW = v / 100; dirty = true; });
      }
      addSlider('Shadow inside the letters', 0, 100, 5, Math.round((L.cutShadow || 0) * 100), (v) => (v === 0 ? 'off' : v + '%'), (v) => { L.cutShadow = v / 100; dirty = true; });
    } else {
      addToggle('Outline', L.stroke, (v) => { L.stroke = v; dirty = true; });
      addColor('Outline colour', L.strokeColor, (v) => { L.strokeColor = v; dirty = true; });
      addSlider('Outline width', 2, 30, 1, Math.round(L.strokeW * 100), (v) => v + '%', (v) => { L.strokeW = v / 100; dirty = true; });
      addSlider('Outline opacity', 0, 100, 1, Math.round((L.strokeAlpha === undefined ? 1 : L.strokeAlpha) * 100), (v) => v + '%', (v) => { L.strokeAlpha = v / 100; dirty = true; });
      addToggle('Shadow', L.shadow, (v) => { L.shadow = v; dirty = true; });
      addSlider('Shadow strength', 10, 100, 5, Math.round((L.shadowAmt === undefined ? 1 : L.shadowAmt) * 100), (v) => v + '%', (v) => { L.shadowAmt = v / 100; dirty = true; });
      addToggle('Glow', L.glow, (v) => { L.glow = v; dirty = true; });
      addToggle('Box behind', L.bg, (v) => { L.bg = v; dirty = true; });
      addColor('Box colour', L.bgColor, (v) => { L.bgColor = v; dirty = true; });
      addSlider('Box opacity', 0, 100, 5, Math.round(L.bgAlpha * 100), (v) => v + '%', (v) => { L.bgAlpha = v / 100; dirty = true; });
      addSlider('Box roundness', 0, 100, 5, Math.round((L.bgRound === undefined ? 0.25 : L.bgRound) * 100), (v) => (v >= 100 ? 'pill' : v + '%'), (v) => { L.bgRound = v / 100; dirty = true; });
      addSlider('Box border', 0, 15, 1, Math.round((L.bgBorderW || 0) * 100), (v) => (v === 0 ? 'off' : v + '%'), (v) => { L.bgBorderW = v / 100; dirty = true; });
      if (L.bgBorderW > 0) addColor('Border colour', L.bgBorderColor || '#ffffff', (v) => { L.bgBorderColor = v; dirty = true; });
    }
    addSelect('Align', [{ id: 'center', name: 'Centre' }, { id: 'left', name: 'Left' }, { id: 'right', name: 'Right' }], L.align, (id) => { L.align = id; dirty = true; });
  } else {
    if (L.kind === 'color') {
      addTitle('Colour card');
      addHint('A flat block of colour. Select it on the timeline to change it. Use Width and Height to make it a bar or a full card.');
    } else {
      addTitle(L.below ? 'Background' : L.kind === 'video' ? 'Video overlay' : 'Picture overlay');
      addHint((f ? f.name : '') + (L.below ? '. It fills the whole frame behind your clips. Use Frame: Fit on a clip to let it show around the video.' : '. Drag it on the preview to move it.'));
    }
  }
  if (!L.below) {
    if (!(L.pin && L.pin.to)) {
      addSlider('Left / right', 0, 100, 1, Math.round(L.x * 100), (v) => v, (v) => { L.x = v / 100; dirty = true; });
      addSlider('Up / down', 0, 100, 1, Math.round(L.y * 100), (v) => v, (v) => { L.y = v / 100; dirty = true; });
    }
    if (L.kind === 'color') {
      addColor('Colour', L.color, (v) => { L.color = v; dirty = true; });
      addSlider('Width', 5, 100, 1, Math.round((L.cw === undefined ? 1 : L.cw) * 100), (v) => v + '%', (v) => { L.cw = v / 100; dirty = true; });
      addSlider('Height', 2, 100, 1, Math.round((L.ch === undefined ? 1 : L.ch) * 100), (v) => v + '%', (v) => { L.ch = v / 100; dirty = true; });
    } else {
      addSlider('Size', 5, 600, 1, Math.round(L.scale * 100), (v) => v + '%', (v) => { L.scale = v / 100; dirty = true; });
    }
    addSlider('Rotate', -180, 180, 1, Math.round(L.rot || 0), (v) => v + '\u00b0', (v) => { L.rot = v; dirty = true; });
    if (!L.cutout) addToggle('Behind the video', !!L.behind, (v) => { L.behind = v; dirty = true; renderTimeline(); renderInspector(); });
    if (L.behind && !L.cutout) addHint('The video covers it. Make the video smaller (or move it) in the clip settings, and this shows around it.');
    if (L.kind !== 'text' && L.kind !== 'color') {
      addCropSliders(L);
      addSelect('Shape', SHAPES, L.shape || 'rect', (id) => {
        L.shape = id;
        dirty = true;
        renderInspector();
      });
      if (!L.shape || L.shape === 'rect') addSlider('Round corners', 0, 100, 1, Math.round((L.round || 0) * 100), (v) => (v >= 100 ? 'circle' : v + '%'), (v) => { L.round = v / 100; dirty = true; });
    }
    addSlider(L.cutout ? 'Card opacity' : L.kind === 'text' ? 'Everything opacity' : 'Opacity', 0, 100, 1, Math.round((L.opacity === undefined ? 1 : L.opacity) * 100), (v) => v + '%', (v) => { L.opacity = v / 100; dirty = true; });
    const motions = TEXT_MOTIONS.map((m) => ({ id: m.id, name: 'Text: ' + m.name }));
    const zoomThrough = { id: 'zoomthrough', name: 'Zoom through (letters grow, card vanishes)' };
    let anims = L.kind === 'text' ? LAYER_ANIMS.concat(motions) : LAYER_ANIMS.filter((a) => !TEXT_ONLY_ANIMS.includes(a.id));
    let outAnims = L.kind === 'text' ? LAYER_ANIMS.filter((a) => !TEXT_ONLY_ANIMS.includes(a.id)).concat(motions) : anims.filter((a) => !TEXT_ONLY_ANIMS.includes(a.id));
    if (L.cutout) {
      // a cutout card can fade, pop or zoom through; letter-by-letter motions need a normal text
      anims = LAYER_ANIMS.filter((a) => !TEXT_ONLY_ANIMS.includes(a.id)).concat([zoomThrough]);
      outAnims = anims;
    }
    if (L.kind === 'text' && !L.cutout && !L.bg) {
      addSlider('Words grow bigger', 0, 150, 10, Math.round((L.grow || 0) * 100), (v) => (v ? v + '%' : 'off'), (v) => { L.grow = v / 100; dirty = true; });
      addHint('Each word is bigger than the one before it. It looks best with a word-by-word way of coming in. Not for text on a box.');
    }
    // keep the extra settings (break into, stagger...) when only the time changes; a new type starts from its own defaults
    addSelect('Comes in with', anims, (L.animIn || { type: 'none' }).type, (id) => { L.animIn = { type: id, dur: (L.animIn || {}).dur || 0.35 }; dirty = true; renderInspector(); });
    addSlider('Coming in takes', 0.1, 2, 0.05, (L.animIn || {}).dur || 0.35, (v) => v.toFixed(2) + 's', (v) => { L.animIn = Object.assign({}, L.animIn || { type: 'none' }, { dur: v }); dirty = true; });
    addMotionControls(L, 'animIn');
    if (L.kind === 'text' && !L.cutout && L.animIn && (L.animIn.type === 'words' || L.animIn.type === 'lines')) {
      const unit = L.animIn.type === 'words' ? 'word' : 'line';
      const wt = L.wordTiming || { mode: 'quick' };
      addSelect('Timing of each ' + unit, [
        { id: 'quick', name: 'Quick (all within Coming in takes)' },
        { id: 'spread', name: 'Spread over the block' },
        { id: 'step', name: 'Fixed time per ' + unit },
        { id: 'beat', name: 'On the beats' }
      ], wt.mode || 'quick', (id) => { L.wordTiming = Object.assign({}, L.wordTiming || {}, { mode: id }); dirty = true; renderInspector(); });
      if (wt.mode === 'spread' || wt.mode === 'beat') addSlider('All in by', 10, 100, 5, Math.round((wt.span || 0.7) * 100), (v) => v + '% of the block', (v) => { L.wordTiming = Object.assign({}, L.wordTiming || {}, { span: v / 100 }); dirty = true; });
      if (wt.mode === 'step') addSlider('Time per ' + unit, 0.05, 2, 0.05, wt.step || 0.35, (v) => v.toFixed(2) + 's', (v) => { L.wordTiming = Object.assign({}, L.wordTiming || {}, { step: v }); dirty = true; });
      if (wt.mode === 'beat') addHint('The first ' + unit + ' shows at the start, then one on each beat in this block. Use Find beats (Markers) first. Without beats it spreads them evenly.');
      else if (wt.mode && wt.mode !== 'quick') addHint('The last ' + unit + ' stays until the block ends. Drag the end of the block to give them more or less time.');
    }
    addSelect('Goes out with', outAnims, (L.animOut || { type: 'none' }).type, (id) => { L.animOut = { type: id, dur: (L.animOut || {}).dur || 0.25 }; dirty = true; renderInspector(); });
    addSlider('Going out takes', 0.1, 2, 0.05, (L.animOut || {}).dur || 0.25, (v) => v.toFixed(2) + 's', (v) => { L.animOut = Object.assign({}, L.animOut || { type: 'none' }, { dur: v }); dirty = true; });
    addMotionControls(L, 'animOut');
    if (L.kind === 'text' && !L.cutout) addSelect('Keeps moving', [{ id: 'none', name: 'No (stays still)' }, { id: 'pulse', name: 'Pulse (breathes)' }, { id: 'float', name: 'Float (drifts up and down)' }, { id: 'wiggle', name: 'Wiggle (tilts a little)' }], L.idle || 'none', (id) => { L.idle = id; dirty = true; });
  }
  if (!L.below && L.kind !== 'color' && !L.cutout) addPinControls(L);
  if (L.kind === 'video' && f && f.duration) addSlider('Starts at (in the video)', 0, Math.max(0.1, Math.round(f.duration * 10) / 10), 0.1, L.srcStart || 0, (v) => v.toFixed(1) + 's', (v) => { L.srcStart = v; dirty = true; });
  if (L.kind === 'video') addToggle('Loop if shorter', L.loop !== false, (v) => { L.loop = v; dirty = true; });
  if (!L.below && L.kind !== 'color') addSoundPair(L, 'layer');
  if (!L.below) {
    addButton('Duplicate', 'btn btn-secondary', () => {
      checkpoint();
      const copy = JSON.parse(JSON.stringify(L));
      copy.id = ++layerSeq;
      copy.start = Math.min(L.end, Math.max(0, totalDur() - 0.5));
      copy.end = Math.min(totalDur(), copy.start + (L.end - L.start));
      layers.push(copy);
      select('layer', copy);
    });
  }
  addButton('Remove', 'btn btn-danger', deleteSelected);
}

function renderInspector() {
  syncTagBtn();
  if (playing) mark('inspector redraw');
  inspector.replaceChildren();
  if (!sel) {
    inspectProject();
    return;
  }
  const { type, ref } = sel;

  if (type === 'clip') {
    const c = ref;
    addTitle('Clip ' + (clips.indexOf(c) + 1) + ': ' + mediaOf(c).name);
    if (c.stut) {
      const st = c.stut;
      let timer = null;
      // sliders re-make the repeats after a short pause (without redrawing this panel, so the slider keeps working)
      const remake = (redraw) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          const first = rebuildStutter(st);
          if (!first) return;
          const ci = clips.indexOf(first);
          enterClip(ci);
          seekTimeline(startOf(ci) + 0.001);
          dirty = true;
          if (redraw) select('clip', first);
          else { sel = { type: 'clip', ref: first }; renderTimeline(); syncButtons(); }
        }, redraw ? 0 : 140);
      };
      addTitle('Stutter');
      addSelect('Match the beat', [{ id: '0', name: 'Off (use the length)' }, { id: '1', name: 'Quarter beat' }, { id: '0.5', name: 'Eighth beat' }, { id: '0.25', name: 'Sixteenth beat' }], String(st.note), (id) => { st.note = Number(id); remake(true); });
      if (st.note > 0) addSlider('Music tempo', 60, 200, 1, st.bpm, (v) => v + ' BPM', (v) => { st.bpm = v; remake(false); });
      else addSlider('Repeat length', 0.03, 1, 0.01, st.interval, (v) => v.toFixed(2) + 's', (v) => { st.interval = v; remake(false); });
      addSlider('Repeats', 2, 16, 1, st.repeats, (v) => v + 'x', (v) => { st.repeats = v; remake(false); });
      addButton('Snap to beats', 'btn btn-secondary', () => {
        checkpoint();
        const first = syncStutterToBeats(st);
        if (!first) { toast('Not enough beats found yet. Use Find beats in the Markers tab first.'); return; }
        const ci = clips.indexOf(first);
        enterClip(ci);
        seekTimeline(startOf(ci) + 0.001);
        dirty = true;
        select('clip', first);
        toast('Stutter synced to the beat (' + Math.round(st.bpm) + ' BPM).');
      });
      addHint('The same short moment plays again and again, then the clip carries on. Every repeat also repeats its sound. "Sync to the beats I found" moves the start onto the nearest beat and uses the real tempo of the music there.');
    }
    addLayoutControls(c);
    if (!c.layout) {
    addSelect('Fit', [{ id: 'fit', name: 'Fit (whole picture, with a background)' }, { id: 'fill', name: 'Fill (crop to fill)' }], c.fit, (id) => {
      c.fit = id;
      c.fitAuto = false;
      dirty = true;
    });
    addCropSliders(c);
    addSlider('Scale', 10, 400, 1, Math.round(c.zoom * 100), (v) => v + '%', (v) => { c.zoom = v / 100; dirty = true; });
    addSlider('Move left/right', -100, 100, 1, Math.round(c.posX * 100), (v) => v, (v) => { c.posX = v / 100; dirty = true; });
    addSlider('Move up/down', -100, 100, 1, Math.round(c.posY * 100), (v) => v, (v) => { c.posY = v / 100; dirty = true; });
    addHint('You can also drag the video on the preview to move it, and drag the round handle on its corner to make it bigger or smaller.');
    }
    addTitle('Background and shape');
    addSelect('Behind the video', [{ id: 'blur', name: 'Blurred picture' }, { id: 'color', name: 'Colour' }, { id: 'gradient', name: 'Gradient' }], c.bgMode || 'blur', (id) => {
      c.bgMode = id;
      dirty = true;
      renderInspector();
    });
    if (c.bgMode === 'color') addColor('Colour', c.bgColor || '#000000', (v) => { c.bgColor = v; dirty = true; });
    if (c.bgMode === 'gradient') {
      addColor('Colour 1', c.bgColor || '#000000', (v) => { c.bgColor = v; dirty = true; });
      addColor('Colour 2', c.bgColor2 || '#2b2f66', (v) => { c.bgColor2 = v; dirty = true; });
      addSlider('Angle', 0, 360, 5, c.bgAngle === undefined ? 90 : c.bgAngle, (v) => v + '\u00b0', (v) => { c.bgAngle = v; dirty = true; });
    }
    addHint('This shows around the video when it is smaller, moved or cut to a shape. Text and pictures set to "Behind the video" sit on top of it. A background picture or video from the timeline covers it.');
    if (!c.layout) {
      addSelect('Shape', SHAPES, c.shape || 'rect', (id) => {
        c.shape = id;
        dirty = true;
        renderInspector();
      });
      if (!c.shape || c.shape === 'rect') addSlider('Round corners', 0, 100, 1, Math.round((c.round || 0) * 100), (v) => (v >= 100 ? 'pill' : v + '%'), (v) => { c.round = v / 100; dirty = true; });
    }
    addSlider('Speed', 0.1, 16, 0.05, c.speed, (v) => v.toFixed(2) + 'x', (v) => {
      c.speed = v;
      if (c === clips[curIdx]) video.playbackRate = clamp(speedAt(c, video.currentTime), 0.0625, 16);
      renderTimeline();
    });
    addToggle('Smooth slow-motion', c.blend !== false, (v) => { c.blend = v; dirty = true; renderInspector(); });
    if (c.blend !== false) {
      addToggle('Optical flow (sharper smooth slow-motion)', !!c.flow, (v) => { c.flow = v; dirty = true; });
      if (typeof OpticalFlow !== 'undefined' && !OpticalFlow.supported) addNote('Smooth slow motion is not supported on this graphics card.');
    }
    addHint('When the clip plays slower than normal, the frames in between are blended so slow-motion looks smooth instead of choppy.');
    addSelect('Speed ramp', [{ id: 'none', name: 'None (steady speed)' }].concat(RAMP_TYPES), c.ramp ? c.ramp.type : 'none', (id) => { setRamp(c, id); });
    if (c.ramp) {
      if (c.ramp.depth > 1) addSlider('How fast it gets', 100, 1600, 50, Math.round(c.ramp.depth * 100), (v) => v + '% speed', (v) => { c.ramp.depth = v / 100; renderTimeline(); });
      else addSlider('How slow it gets', 10, 100, 5, Math.round(c.ramp.depth * 100), (v) => v + '% speed', (v) => { c.ramp.depth = v / 100; renderTimeline(); });
      addSlider('Ramp starts', 0, 100, 1, rampPct(c, c.ramp.a), (v) => v + '%', (v) => { c.ramp.a = c.start + ((c.end - c.start) * v) / 100; if (c.ramp.b <= c.ramp.a + 0.05) c.ramp.b = c.ramp.a + 0.05; renderTimeline(); });
      addSlider('Ramp ends', 0, 100, 1, rampPct(c, c.ramp.b), (v) => v + '%', (v) => { c.ramp.b = c.start + ((c.end - c.start) * v) / 100; if (c.ramp.a >= c.ramp.b - 0.05) c.ramp.a = c.ramp.b - 0.05; renderTimeline(); });
      addHint('The speed eases smoothly in and out instead of jumping. Start and end are places in the clip.');
    }
    addSlider('Opacity', 0, 100, 1, Math.round((c.opacity === undefined ? 1 : c.opacity) * 100), (v) => v + '%', (v) => { c.opacity = v / 100; dirty = true; });
    addSlider('Volume', 0, 200, 5, Math.round(c.volume * 100), (v) => v + '%', (v) => {
      c.volume = v / 100;
      if (c === clips[curIdx]) applyClipAudio(c);
    });
    addToggle('Mute this clip', !!c.mute, (v) => {
      c.mute = v;
      if (c === clips[curIdx]) applyClipAudio(c);
    });
    addVoiceControls(c, () => { if (c === clips[curIdx]) applyClipAudio(c); });
    const mt = mediaOf(c);
    addTitle('Tracking');
    addNote(mt.track ? 'Person found in ' + Math.round(mt.track.coverage * 100) + '% of the video.' : 'Not tracked yet.');
    addButton(mt.track ? 'Track again' : 'Track subject', 'btn btn-secondary', async () => {
      if (mt.track) delete mt.track;
      await ensureTrack(mt);
    });
    addTitle('Cutout');
    addNote(mt.mask ? 'Cutout ready.' : 'No cutout yet.');
    addButton(mt.mask ? 'Cut out again' : 'Cut out subject', 'btn btn-secondary', async () => {
      if (mt.mask) delete mt.mask;
      await ensureMask(mt);
    });
    if (mt.mask) addToggle('Swap person and background', !!mt.maskSwap, (v) => { mt.maskSwap = v; dirty = true; });
    addButton('Balance volume', 'btn btn-secondary', matchVolumes);
    addHint('Measures how loud each clip is and sets their volumes so none is louder than the others.');
    addHint('Fill + Scale + Move lets you choose which part of the picture stays in the frame. Slowing a clip down also slows its sound. Sound effects (reverb, echo...) are in the Audio tab: they go on the timeline and you choose how long they last.');
    addHint('You can also drag a clip on the timeline to a new place.');
  } else if (type === 'item') {
    const it = ref;
    addTitle(fxDef(it.fx).name + (it.kind === 'filter' ? ' (filter)' : ' (effect)'));
    const isHold = it.fx === 'hold';
    if (!isHold) {
      addSlider('Intensity', 0, 100, 1, Math.round(it.amount * 100), (v) => v + '%', (v) => {
        it.amount = v / 100;
        dirty = true;
      });
    }
    if (it.fx !== 'follow' && !isHold) {
      addSelect('Applies to', [{ id: 'all', name: 'The whole picture' }, { id: 'subject', name: 'Only the person' }, { id: 'background', name: 'Everything except the person' }], it.region || 'all', async (id) => {
        it.region = id;
        dirty = true;
        if (id !== 'all') { const mm = mediaAtTime(it.start); if (mm) await ensureAnalysis(mm, { mask: true }); }
        renderInspector();
      });
      const mm0 = it.region && it.region !== 'all' ? mediaAtTime(it.start) : null;
      if (mm0 && !mm0.mask) addNote('No cutout yet, so this shows on the whole picture.');
      // the lyrics, text and overlays are drawn on top of the video, so normally an effect does not touch them
      addToggle('Also apply to the lyrics and text', !!it.withText, (v) => { it.withText = v; dirty = true; });
      addHint('Off: only the video gets this effect. On: the lyrics, text and overlays on top of the video get it too.');
    }
    if (it.fx === 'follow') addSelect('Follow the', [{ id: 'body', name: 'Whole person' }, { id: 'head', name: 'Head' }], it.target || 'body', (id) => { it.target = id; dirty = true; });
    // the effect's own settings (for example the BPM of a Zoom Punch)
    (fxDef(it.fx).params || []).forEach((d) => {
      const cur = it.p && it.p[d.id] !== undefined ? it.p[d.id] : d.def;
      addSlider(d.name, d.min, d.max, d.step, cur, (v) => (Number.isInteger(v) ? v : v.toFixed(1)) + (d.unit || ''), (v) => {
        if (!it.p) it.p = {};
        it.p[d.id] = v;
        dirty = true;
      });
    });
    addSlider('Duration', 0.2, Math.max(10, totalDur()), 0.1, it.end - it.start, (v) => v.toFixed(1) + 's', (v) => {
      it.end = it.start + v;
      renderTimeline();
    });
    if (!isHold) {
      addSlider('Fade in', 0, Math.max(0.1, it.end - it.start), 0.05, fadeInOf(it), (v) => v.toFixed(2) + 's', (v) => {
        it.fadeIn = v;
        renderTimeline();
      });
      addSlider('Fade out', 0, Math.max(0.1, it.end - it.start), 0.05, fadeOutOf(it), (v) => v.toFixed(2) + 's', (v) => {
        it.fadeOut = v;
        renderTimeline();
      });
      addSelect('Fade style', FADE_CURVES, it.curve || 'smooth', (id) => { it.curve = id; dirty = true; });
    }
    addHint('Fade in / fade out ease the ' + (it.kind === 'filter' ? 'filter' : 'effect') + ' in and out instead of switching it on and off. Fade style is the shape of that fade.');
    if (fxDef(it.fx).hint) addHint(fxDef(it.fx).hint);
    addSoundPair(it, 'item');
    addButton('Remove', 'btn btn-danger', deleteSelected);
  } else if (type === 'cut') {
    const c = ref;
    addTitle('Transition');
    addSelect('Type', [{ id: 'none', name: 'None (hard cut)' }].concat(LIBRARY.transition), c.trans ? c.trans.type : 'none', (id) => {
      c.trans = id === 'none' ? null : newTrans(c.trans, id);
      renderTimeline();
      renderInspector();
    });
    if (c.trans) {
      addSlider('Duration', 0.2, 4, 0.05, c.trans.dur, (v) => v.toFixed(2) + 's', (v) => {
        c.trans.dur = v;
        renderTimeline();
      });
      if (SHADERS[c.trans.type] && SHADERS[c.trans.type].backdrop) {
        addSelect('Behind the card', [{ id: 'color', name: 'A colour (black to start)' }, { id: 'blur', name: 'Blurred picture' }], c.trans.bg || 'color', (id) => {
          c.trans.bg = id;
          dirty = true;
          renderInspector();
        });
        if ((c.trans.bg || 'color') === 'color') addColor('Colour', c.trans.bgColor || '#000000', (v) => { c.trans.bgColor = v; dirty = true; });
      }
      const w = cutWin(clips.indexOf(c));
      let msg = '';
      if (!w) msg = 'Too short to see.';
      else if (!w.same && w.r > 0.01) msg = 'Overlaps by ' + w.r.toFixed(2) + ' s, so the video gets that much shorter.';
      if (w && w.d < c.trans.dur - 0.01) msg += (msg ? ' ' : '') + 'Limited to ' + w.d.toFixed(2) + ' s by the clip length.';
      if (msg) addNote(msg);
      addSoundPair(c, 'cut', c.trans);
    }
  } else if (type === 'audio') {
    const a = ref;
    addTitle(a.name);
    addSlider('Volume', 0, 200, 5, Math.round(a.volume * 100), (v) => v + '%', (v) => { a.volume = v / 100; });
    addToggle('Mute this audio', !!a.mute, (v) => { a.mute = v; });
    addVoiceControls(a, () => { if (a.slot) setSlotVoice(a.slot, voiceOf(a)); });
    addSlider('Length', 0.5, Math.max(0.5, a.duration - a.srcStart), 0.1, audioLen(a), (v) => v.toFixed(1) + 's', (v) => {
      a.srcEnd = Math.min(a.duration, a.srcStart + v);
      renderTimeline();
    });
    addSlider('Fade in', 0, 5, 0.1, ovFadeIn(a), (v) => v.toFixed(1) + 's', (v) => { a.fadeIn = v; });
    addSlider('Fade out', 0, 5, 0.1, ovFadeOut(a), (v) => v.toFixed(1) + 's', (v) => { a.fadeOut = v; });
    addButton('Remove', 'btn btn-danger', deleteSelected);
  } else if (type === 'layer') {
    inspectLayer(ref);
  } else if (type === 'marker') {
    const m = ref;
    addTitle(m.kind === 'beat' ? 'Beat marker' : 'Marker');
    addSlider('Time', 0, Math.max(1, totalDur()), 0.01, m.t, (v) => v.toFixed(2) + 's', (v) => { m.t = v; drawMarkers(); });
    if (m.kind !== 'beat') {
      const row = h('div', 'insp-row');
      row.appendChild(h('label', '', 'Name'));
      const inp = h('input');
      inp.type = 'text';
      inp.maxLength = 24;
      inp.value = m.label || '';
      inp.className = 'insp-text';
      inp.addEventListener('input', () => { m.label = inp.value; drawMarkers(); });
      row.appendChild(inp);
      inspector.appendChild(row);
    }
    addButton('Go to marker', 'btn btn-secondary', () => seekTimeline(m.t));
    if (m.kind === 'beat') addButton('Keep marker', 'btn btn-secondary', () => { checkpoint(); m.kind = 'manual'; delete m.src; renderTimeline(); renderInspector(); });
    addButton('Remove', 'btn btn-danger', deleteSelected);
  } else if (type === 'sound') {
    const x = ref;
    addTitle('Sound effect: ' + soundName(x.sfx));
    addSlider('Volume', 0, 200, 1, Math.round((x.gain === undefined ? 1 : x.gain) * 100), (v) => v + '%', (v) => { x.gain = v / 100; });
    addSlider('Pitch', 50, 200, 1, Math.round((x.pitch || 1) * 100), (v) => v + '%', (v) => { x.pitch = v / 100; renderTimeline(); });
    addSlider('Starts at', 0, Math.max(1, totalDur()), 0.01, x.start, (v) => v.toFixed(2) + 's', (v) => { x.start = v; renderTimeline(); });
    addButton('Preview', 'btn btn-secondary', () => auditionSound(x.sfx, x.gain, x.pitch || 1));
    addHint('Drag the block on the Sound effects row to move it. A higher pitch also makes the sound shorter.');
    addButton('Duplicate', 'btn btn-secondary', () => {
      checkpoint();
      const copy = makeSound(x.sfx, x.start + 0.5);
      copy.gain = x.gain;
      copy.pitch = x.pitch;
      select('sound', copy);
    });
    addButton('Remove', 'btn btn-danger', deleteSelected);
  } else if (type === 'sfx') {
    const x = ref;
    addTitle('Audio filter: ' + sfxName(x.fx));
    addSlider('Intensity', 0, 100, 1, Math.round(x.amount * 100), (v) => v + '%', (v) => { x.amount = v / 100; });
    addSlider('Length', 0.2, Math.max(10, totalDur()), 0.1, x.end - x.start, (v) => v.toFixed(1) + 's', (v) => {
      x.end = x.start + v;
      renderTimeline();
    });
    // how softly the filter eases in and out
    const fin = fadeInOf(x);
    const fout = fadeOutOf(x);
    const fadeNow = fin <= 0.02 && fout <= 0.02 ? 'none' : Math.abs(fin - 0.3) < 0.08 && Math.abs(fout - 0.3) < 0.08 ? 'soft' : Math.abs(fin - 1) < 0.15 && Math.abs(fout - 1) < 0.15 ? 'long' : '';
    addChips('Fade', [{ id: 'none', name: 'Instant' }, { id: 'soft', name: 'Soft' }, { id: 'long', name: 'Long' }], fadeNow, (id) => {
      const half = Math.max(0, (x.end - x.start) / 2);
      const v = Math.min(id === 'none' ? 0 : id === 'soft' ? 0.3 : 1, half);
      x.fadeIn = v;
      x.fadeOut = v;
      renderTimeline();
    });
    addButton('Remove', 'btn btn-danger', deleteSelected);
  }
}

// ---------- the library (what you can add) ----------
const groupIndex = (id) => EFFECT_GROUPS.findIndex((g) => g.id === id);


const TEXT_PRESETS = [
  { id: 'title', name: 'Title', style: { size: 0.085, font: 'Arial Black', bold: true, color: '#ffffff', stroke: true, strokeColor: '#000000', strokeW: 0.1, shadow: true, y: 0.45 } },
  { id: 'caption', name: 'Caption', style: { size: 0.05, font: 'Segoe UI', bold: true, color: '#ffffff', stroke: true, strokeColor: '#000000', strokeW: 0.14, shadow: false, y: 0.82 } },
  { id: 'box', name: 'On a box', style: { size: 0.05, font: 'Segoe UI', bold: true, color: '#ffffff', stroke: false, shadow: false, bg: true, bgColor: '#000000', bgAlpha: 0.65, y: 0.8 } },
  { id: 'neon', name: 'Neon', style: { size: 0.07, font: 'Segoe UI', bold: true, color: '#4df3ff', stroke: false, shadow: false, glow: true, y: 0.5 } },
  { id: 'meme', name: 'Meme', style: { size: 0.085, font: 'Impact', bold: false, color: '#ffffff', stroke: true, strokeColor: '#000000', strokeW: 0.16, shadow: false, y: 0.12, upper: true } },
  { id: 'hand', name: 'Handwritten', style: { size: 0.07, font: 'Segoe Script', bold: false, color: '#fff3b0', stroke: false, shadow: true, y: 0.5 } },
  { id: 'magazine', name: 'Magazine', style: { size: 0.1, font: 'Playfair Display', bold: true, italic: true, color: '#ffffff', stroke: false, shadow: true, shadowAmt: 0.6, y: 0.45, tracking: -0.01, lineH: 1.0 } },
  { id: 'cover', name: 'Cover title', style: { size: 0.14, font: 'Bebas Neue', bold: false, color: '#ffffff', stroke: false, shadow: false, y: 0.4, tracking: 0.04, lineH: 0.95, upper: true } },
  { id: 'editorial', name: 'Editorial', style: { size: 0.075, font: 'DM Serif Display', bold: false, color: '#f5efe6', stroke: false, shadow: true, shadowAmt: 0.5, y: 0.5, tracking: 0.0 } },
  { id: 'luxe', name: 'Luxe', style: { size: 0.06, font: 'Cinzel', bold: true, color: '#f2d9a0', stroke: false, shadow: true, shadowAmt: 0.6, y: 0.5, tracking: 0.18, upper: true } },
  { id: 'brush', name: 'Brush', style: { size: 0.1, font: 'Permanent Marker', bold: false, color: '#ffe14d', stroke: true, strokeColor: '#000000', strokeW: 0.08, shadow: true, y: 0.5 } },
  { id: 'retro', name: 'Retro neon', style: { size: 0.1, font: 'Monoton', bold: false, color: '#ff5fd2', stroke: false, shadow: false, glow: true, y: 0.5 } },
  { id: 'wide', name: 'Wide modern', style: { size: 0.055, font: 'Unbounded', bold: true, color: '#ffffff', stroke: false, shadow: false, y: 0.5, tracking: 0.04, upper: true } },
  { id: 'type', name: 'Typewriter', style: { size: 0.045, font: 'Courier New', bold: true, color: '#e6ffe6', stroke: false, shadow: false, bg: true, bgColor: '#000000', bgAlpha: 0.7, y: 0.78, animIn: { type: 'type', dur: 1.2 } } },

  // ---- tall poster styles: stretched, tight type. `sample` is the text a new block starts with ----
  { id: 'tallposter', name: 'Tall poster', sample: 'HOW ARE YOU?', style: { size: 0.11, font: 'Anton', bold: false, color: '#ffffff', stroke: false, shadow: false, y: 0.5, tracking: -0.01, lineH: 0.95, upper: true, stretchY: 1.6, animIn: { type: 'words', dur: 0.9 } } },
  { id: 'skyscraper', name: 'Skyscraper', sample: 'TALL', style: { size: 0.15, font: 'League Gothic', bold: false, color: '#ffffff', stroke: false, shadow: false, y: 0.5, lineH: 0.9, upper: true, stretchY: 2, animIn: { type: 'slam', dur: 0.4 } } },
  { id: 'stacked', name: 'Stacked words', sample: 'MAKE\nSOME\nNOISE', style: { size: 0.15, font: 'Bebas Neue', bold: false, color: '#ffffff', stroke: false, shadow: false, y: 0.5, tracking: 0.01, lineH: 0.82, upper: true, stretchY: 1.25, animIn: { type: 'lines', dur: 1 } } },
  { id: 'widesquash', name: 'Wide squash', sample: 'BIG NIGHT', style: { size: 0.1, font: 'Anton', bold: false, color: '#ffffff', stroke: false, shadow: false, y: 0.5, lineH: 1, upper: true, stretchX: 1.6, stretchY: 0.75, animIn: { type: 'slam', dur: 0.4 } } },
  { id: 'outlinetall', name: 'Outline tall', sample: 'OUTLINE', style: { size: 0.15, font: 'League Gothic', bold: false, color: '#ffffff', fillAlpha: 0, stroke: true, strokeColor: '#ffffff', strokeW: 0.025, shadow: false, y: 0.5, lineH: 0.9, upper: true, stretchY: 1.7, animIn: { type: 'fade', dur: 0.5 } } },
  { id: 'hotred', name: 'Hot red', sample: 'HOT TAKE', style: { size: 0.13, font: 'Anton', bold: false, color: '#ff2d2d', stroke: false, shadow: true, shadowAmt: 0.7, y: 0.5, lineH: 0.95, upper: true, stretchY: 1.4, animIn: { type: 'drop', dur: 0.6 } } },
  { id: 'yellowtall', name: 'Yellow tall', sample: 'WATCH THIS', style: { size: 0.13, font: 'Bebas Neue', bold: false, color: '#ffe14d', stroke: true, strokeColor: '#000000', strokeW: 0.09, shadow: false, y: 0.5, tracking: 0.02, lineH: 0.9, upper: true, stretchY: 1.4, animIn: { type: 'words', dur: 0.8 } } },
  { id: 'tallserif', name: 'Tall serif', sample: 'The Night', style: { size: 0.11, font: 'Abril Fatface', bold: false, color: '#f5efe6', stroke: false, shadow: true, shadowAmt: 0.5, y: 0.5, lineH: 1, stretchY: 1.4, animIn: { type: 'fade', dur: 0.6 } } },
  { id: 'heavyblock', name: 'Heavy block', sample: 'HEAVY', style: { size: 0.1, font: 'Archivo Black', bold: false, color: '#ffffff', stroke: false, shadow: false, y: 0.5, lineH: 0.95, upper: true, stretchY: 1.3, animIn: { type: 'slam', dur: 0.4 } } },
  { id: 'liveposter', name: 'Live poster', sample: 'LIVE TONIGHT', style: { size: 0.13, font: 'Staatliches', bold: false, color: '#ffffff', stroke: false, shadow: false, y: 0.5, tracking: 0.02, lineH: 0.92, upper: true, stretchY: 1.6, animIn: { type: 'words', dur: 0.9 } } },

  // ---- more looks ----
  { id: 'sticker', name: 'Pink sticker', sample: 'NEW DROP', style: { size: 0.09, font: 'Bowlby One', bold: false, color: '#ffffff', stroke: true, strokeColor: '#ff2d95', strokeW: 0.16, shadow: true, shadowAmt: 0.8, y: 0.5, lineH: 1, upper: true, animIn: { type: 'pop', dur: 0.35 } } },
  { id: 'goldscript', name: 'Gold script', sample: 'Golden Hour', style: { size: 0.11, font: 'Great Vibes', bold: false, color: '#f2c96b', stroke: false, shadow: true, shadowAmt: 0.6, y: 0.5, animIn: { type: 'tp_fadeletter', dur: 1.1 } } },
  { id: 'terminal', name: 'Terminal', sample: 'SYSTEM ONLINE', style: { size: 0.05, font: 'Courier New', bold: true, color: '#39ff14', stroke: false, shadow: false, glow: true, y: 0.5, tracking: 0.06, upper: true, animIn: { type: 'type', dur: 1.2 } } },
  { id: 'pill', name: 'Pill label', sample: 'SUBSCRIBE', style: { size: 0.045, font: 'Outfit', bold: true, color: '#ffffff', stroke: false, shadow: false, bg: true, bgColor: '#6d28d9', bgAlpha: 1, y: 0.82, tracking: 0.08, upper: true, animIn: { type: 'slideup', dur: 0.4 } } },
  { id: 'chunky', name: 'Chunky yellow', sample: 'LEVEL UP', style: { size: 0.1, font: 'Dela Gothic One', bold: false, color: '#ffd23f', stroke: true, strokeColor: '#3b1d00', strokeW: 0.14, shadow: true, shadowAmt: 1, y: 0.5, upper: true, animIn: { type: 'tp_popletter', dur: 0.9 } } },
  { id: 'whisper', name: 'Soft whisper', sample: 'a quiet moment', style: { size: 0.065, font: 'Cormorant Garamond', bold: false, italic: true, color: '#ffffff', stroke: false, shadow: true, shadowAmt: 0.4, y: 0.5, tracking: 0.04, animIn: { type: 'fade', dur: 1 }, animOut: { type: 'fade', dur: 0.8 } } }
];

// badges: small pill tags and callouts that animate in and out (they are normal text layers with a box, so everything
// in Settings still works on them). badge: true keeps them out of the plain Text list.
const BADGE_PRESETS = [
  { id: 'bd_pill', name: 'Pill tag', badge: true, sample: 'NEW', style: { size: 0.04, font: 'Outfit', bold: true, color: '#ffffff', stroke: false, shadow: false, bg: true, bgColor: '#6d28d9', bgAlpha: 1, bgRound: 1, y: 0.2, tracking: 0.1, upper: true, animIn: { type: 'bounce', dur: 0.45 }, animOut: { type: 'zoom', dur: 0.25 } } },
  { id: 'bd_live', name: 'Live badge', badge: true, sample: 'LIVE', style: { size: 0.036, font: 'Outfit', bold: true, color: '#ffffff', stroke: false, shadow: false, bg: true, bgColor: '#e11d48', bgAlpha: 1, bgRound: 1, y: 0.12, tracking: 0.14, upper: true, idle: 'pulse', animIn: { type: 'pop', dur: 0.3 }, animOut: { type: 'fade', dur: 0.25 } } },
  { id: 'bd_outline', name: 'Outline tag', badge: true, sample: 'EXCLUSIVE', style: { size: 0.034, font: 'Sora', bold: true, color: '#ffffff', stroke: false, shadow: false, bg: true, bgColor: '#000000', bgAlpha: 0.25, bgRound: 1, bgBorderW: 0.05, bgBorderColor: '#ffffff', y: 0.2, tracking: 0.16, upper: true, animIn: { type: 'slideright', dur: 0.4 }, animOut: { type: 'slideleft', dur: 0.3 } } },
  { id: 'bd_sale', name: 'Sale callout', badge: true, sample: '50% OFF', style: { size: 0.06, font: 'Archivo Black', bold: false, color: '#1a1a1a', stroke: false, shadow: true, shadowAmt: 0.4, bg: true, bgColor: '#ffd23f', bgAlpha: 1, bgRound: 0.35, y: 0.3, upper: true, idle: 'wiggle', animIn: { type: 'swing', dur: 0.5 }, animOut: { type: 'zoom', dur: 0.25 } } },
  { id: 'bd_glass', name: 'Glass tag', badge: true, sample: 'VERIFIED', style: { size: 0.034, font: 'DM Sans', bold: true, color: '#ffffff', stroke: false, shadow: false, bg: true, bgColor: '#0b0b10', bgAlpha: 0.55, bgRound: 1, bgBorderW: 0.035, bgBorderColor: '#ffffff', y: 0.2, tracking: 0.12, upper: true, idle: 'float', animIn: { type: 'slideup', dur: 0.45 }, animOut: { type: 'fade', dur: 0.3 } } },
  { id: 'bd_name', name: 'Name tag', badge: true, sample: 'Harper', style: { size: 0.045, font: 'Outfit', bold: true, color: '#14141a', stroke: false, shadow: true, shadowAmt: 0.3, bg: true, bgColor: '#ffffff', bgAlpha: 1, bgRound: 0.3, y: 0.82, animIn: { type: 'slideright', dur: 0.4 }, animOut: { type: 'fade', dur: 0.3 } } }
];
BADGE_PRESETS.forEach((p) => TEXT_PRESETS.push(p));
// two lyric-friendly looks
TEXT_PRESETS.push(
  { id: 'rainbowtext', name: 'Rainbow text', sample: 'Rainbow', style: { size: 0.09, font: 'Outfit', bold: true, color: '#ffffff', rainbow: 'flow', stroke: false, shadow: true, shadowAmt: 0.5, y: 0.5, animIn: { type: 'pop', dur: 0.35 }, animOut: { type: 'fade', dur: 0.25 } } },
  { id: 'bubbletext', name: 'Bubble (clear outline)', sample: 'bubble', style: { size: 0.11, font: 'Bowlby One', bold: false, color: '#ffffff', fillAlpha: 0.16, stroke: true, strokeColor: '#ffffff', strokeW: 0.03, shadow: false, glow: true, y: 0.5, tracking: 0.02, animIn: { type: 'pop', dur: 0.35 }, animOut: { type: 'fade', dur: 0.25 } } }
);

function newTextLayer(presetId, text, start, end) {
  const p = TEXT_PRESETS.find((x) => x.id === presetId) || TEXT_PRESETS[0];
  const st = p.style;
  return Object.assign({
    id: ++layerSeq, kind: 'text', below: false, start, end,
    text: st.upper ? text.toUpperCase() : text,
    font: 'Arial Black', size: 0.07, bold: true, italic: false, color: '#ffffff',
    stroke: true, strokeColor: '#000000', strokeW: 0.12, shadow: true, glow: false,
    bg: false, bgColor: '#000000', bgAlpha: 0.6, align: 'center',
    x: 0.5, y: 0.5, scale: 1, rot: 0, opacity: 1,
    animIn: { type: 'pop', dur: 0.3 }, animOut: { type: 'fade', dur: 0.25 }
  }, st);
}

// a cutout card: a card over the whole picture with the words punched out of it (the video plays inside the letters)
function newCutoutLayer(text, start, end, over) {
  return Object.assign(newTextLayer('title', text, start, end), {
    cutout: true, font: 'Arial Black', bold: true, size: 0.2, upper: true, text: text.toUpperCase(),
    stroke: false, shadow: false, glow: false, bg: false, color: '#ffffff', tracking: 0, lineH: 1,
    cardColor: '#111111', cardColor2: '#3b2a8a', cardGradient: false, cardAngle: 90,
    cutOutline: false, cutOutlineColor: '#ffffff', cutOutlineW: 0.3, cutShadow: 0,
    animIn: { type: 'fade', dur: 0.4 }, animOut: { type: 'zoomthrough', dur: 1 }
  }, over || {});
}

function addCutoutLayer() {
  if (exporting || !clips.length) return toast('Open a video first');
  checkpoint();
  const total = totalDur();
  const start = Math.min(timelineTime(), Math.max(0, total - 0.5));
  const L = newCutoutLayer('VIDEO', start, Math.min(total, start + 4));
  layers.push(L);
  select('layer', L);
  fitTextToCanvas(L);
}

function addTextLayer(presetId) {
  if (exporting || !clips.length) return toast('Open a video first');
  checkpoint();
  const total = totalDur();
  const start = Math.min(timelineTime(), Math.max(0, total - 0.5));
  const preset = TEXT_PRESETS.find((x) => x.id === presetId);
  const L = newTextLayer(presetId, (preset && preset.sample) || 'Your text', start, Math.min(total, start + (preset && preset.badge ? 2.5 : 3)));
  layers.push(L);
  select('layer', L);
  fitTextToCanvas(L);
}

// a new text block that is wider than the picture (easy to happen on a tall 9:16 canvas) is made smaller so it fits.
// It only shrinks, and only right after it was added: the Size slider is yours after that.
function fitTextToCanvas(L) {
  const run = () => {
    if (!layers.includes(L) || L.scale !== 1) return;
    const t = textTexture(L, Infinity);
    if (!t) return;
    const room = canvas.width * 0.92;
    if (t.w <= room) return;
    L.scale = Math.max(0.1, Math.floor((room / t.w) * 20) / 20);
    dirty = true;
    if (sel && sel.ref === L) renderInspector();
  };
  const spec = (L.bold && fontInfo(L.font).bold !== false ? '700 ' : '400 ') + (L.italic ? 'italic ' : '') + '40px "' + L.font + '"';
  if (document.fonts && document.fonts.load) document.fonts.load(spec, 'Aa').then(run, run);
  else run();
}

// ---------- intro templates ----------
// An intro is a few normal blocks (text, and flat colour cards or bars) put on the timeline already timed, at the white
// line. After that every block is yours: change the words, the font, the timing, or delete one.

// a flat colour box: a full title card, or a thin bar (cw / ch = its width / height as part of the canvas)
function newColorLayer(color, start, end, over) {
  return Object.assign({
    id: ++layerSeq, kind: 'color', below: false, start, end,
    color, cw: 1, ch: 1, x: 0.5, y: 0.5, scale: 1, rot: 0, opacity: 1,
    animIn: { type: 'none', dur: 0.3 }, animOut: { type: 'none', dur: 0.3 }
  }, over || {});
}

// a text block in one of the text styles, with a few things changed
function introText(presetId, text, start, end, over) {
  const L = Object.assign(newTextLayer(presetId, text, start, end), over || {});
  if (L.upper) L.text = L.text.toUpperCase();
  return L;
}

// the small line under a title
function introSub(text, start, end, y, over) {
  return introText('yellowtall', text, start, end, Object.assign({
    font: 'Bebas Neue', bold: false, size: 0.034, color: '#ffffff', stroke: false, shadow: false,
    tracking: 0.3, stretchX: 1, stretchY: 1, upper: true, lineH: 1.1, y,
    animIn: { type: 'fade', dur: 0.5 }, animOut: { type: 'fade', dur: 0.35 }
  }, over || {}));
}

// white text on a dark colour, dark text on a light one
function readableOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lum = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
  return lum > 0.6 ? '#111111' : '#ffffff';
}

const INTRO_TEMPLATES = [
  {
    id: 'slam', name: 'Slam title', length: 3.2, hasSub: true, sample: 'HOW ARE YOU?',
    blurb: 'Tall words hit one after another, hold, then fade. A small line can sit under it.',
    build: ({ s, len, title, sub }) => {
      const e = s + len;
      const out = [introText('tallposter', title, s, e, { y: sub ? 0.45 : 0.5, animIn: { type: 'words', dur: clamp(len * 0.32, 0.5, 1.1) }, animOut: { type: 'fade', dur: 0.4 } })];
      if (sub) out.push(introSub(sub, s + len * 0.3, e, 0.62));
      return out;
    }
  },
  {
    id: 'stack', name: 'Poster stack', length: 3.4, hasSub: true, sample: 'MAKE SOME NOISE',
    blurb: 'Each word on its own line, big and tight. The lines come in one by one.',
    build: ({ s, len, title, sub }) => {
      const e = s + len;
      const words = title.split(/\s+/).filter(Boolean);
      const lines = words.length <= 4 ? words : words.reduce((acc, w, i) => { if (i % 2 === 0) acc.push(w); else acc[acc.length - 1] += ' ' + w; return acc; }, []);
      const out = [introText('stacked', lines.join('\n'), s, e, { y: sub ? 0.45 : 0.5, animIn: { type: 'lines', dur: clamp(len * 0.4, 0.6, 1.4) }, animOut: { type: 'fade', dur: 0.4 } })];
      if (sub) out.push(introSub(sub, s + len * 0.4, e, 0.8));
      return out;
    }
  },
  {
    id: 'card', name: 'Colour card reveal', length: 3, hasSub: true, hasColor: true, sample: 'THE NIGHT',
    blurb: 'A flat colour covers your video with the title on it, then the card sweeps away.',
    build: ({ s, len, title, sub, color }) => {
      const e = s + len;
      const ink = readableOn(color);
      const out = [
        newColorLayer(color, s, e, { animOut: { type: 'sweepup', dur: 0.55 } }),
        // the words leave together with the card, so it looks like one piece sweeping away
        introText('skyscraper', title, s + 0.2, e, { color: ink, y: sub ? 0.45 : 0.5, animIn: { type: 'slam', dur: 0.45 }, animOut: { type: 'sweepup', dur: 0.55 } })
      ];
      if (sub) out.push(introSub(sub, s + 0.7, e, 0.62, { color: ink, animOut: { type: 'sweepup', dur: 0.55 } }));
      return out;
    }
  },
  {
    id: 'cinema', name: 'Cinematic', length: 4, hasSub: true, sample: 'A SHORT FILM',
    blurb: 'Black bars slide in top and bottom, and a small spaced-out title fades in between.',
    build: ({ s, len, title, sub }) => {
      const e = s + len;
      const bar = (y, inType, outType) => newColorLayer('#000000', s, e, { ch: 0.14, y, animIn: { type: inType, dur: 0.5 }, animOut: { type: outType, dur: 0.5 } });
      const out = [
        bar(0.07, 'sweepdown', 'sweepup'),
        bar(0.93, 'sweepup', 'sweepdown'),
        introText('yellowtall', title, s + 0.5, e - 0.2, {
          font: 'Bebas Neue', bold: false, size: 0.045, color: '#ffffff', stroke: false, shadow: false, tracking: 0.35,
          stretchX: 1, stretchY: 1, upper: true, y: sub ? 0.48 : 0.5, animIn: { type: 'fade', dur: 0.9 }, animOut: { type: 'fade', dur: 0.5 }
        })
      ];
      if (sub) out.push(introSub(sub, s + 1.2, e - 0.2, 0.55, { size: 0.026, tracking: 0.4, animOut: { type: 'fade', dur: 0.5 } }));
      return out;
    }
  },
  {
    id: 'name', name: 'Name and line', length: 3.2, hasSub: true, sample: 'ARSIS',
    blurb: 'A big name slams in, with a small line sliding up under it.',
    build: ({ s, len, title, sub }) => {
      const e = s + len;
      const out = [introText('tallposter', title, s, e, { y: sub ? 0.45 : 0.5, stretchY: 1.3, animIn: { type: 'slam', dur: 0.45 }, animOut: { type: 'fade', dur: 0.4 } })];
      if (sub) out.push(introSub(sub, s + len * 0.3, e, 0.6, { color: '#ffe14d', animIn: { type: 'slideup', dur: 0.5 } }));
      return out;
    }
  },
  {
    id: 'hot', name: 'Hot open', length: 3, hasSub: true, sample: 'HOT TAKE',
    blurb: 'Tall red words come in one by one, then shake away.',
    build: ({ s, len, title, sub }) => {
      const e = s + len;
      const out = [introText('hotred', title, s, e, { y: sub ? 0.45 : 0.5, animIn: { type: 'words', dur: clamp(len * 0.3, 0.5, 1) }, animOut: { type: 'shake', dur: 0.45 } })];
      if (sub) out.push(introSub(sub, s + len * 0.3, e, 0.62, { animOut: { type: 'shake', dur: 0.45 } }));
      return out;
    }
  },
  {
    id: 'cutout', name: 'Video in the letters', length: 3.6, hasSub: true, hasColor: true, sample: 'VIDEO',
    blurb: 'A colour card covers the picture with your title punched out of it, so the video plays inside the letters. At the end the letters zoom through the screen.',
    build: ({ s, len, title, sub, color }) => {
      const e = s + len;
      const ink = readableOn(color);
      const out = [newCutoutLayer(title, s, e, { cardColor: color, size: 0.2, animIn: { type: 'fade', dur: 0.4 }, animOut: { type: 'zoomthrough', dur: 1 } })];
      if (sub) out.push(introSub(sub, s + 0.5, e - 1.1, 0.7, { color: ink, animOut: { type: 'fade', dur: 0.3 } }));
      return out;
    }
  },
  {
    id: 'curtain', name: 'Split curtain', length: 3.2, hasSub: true, hasColor: true, sample: 'OPENING NIGHT',
    blurb: 'Two halves of a colour card meet with your title on the seam, then slide apart: one goes up, one goes down.',
    build: ({ s, len, title, sub, color }) => {
      const e = s + len;
      const ink = readableOn(color);
      const half = (x, inType, outType) => newColorLayer(color, s, e, { cw: 0.5, x, animIn: { type: inType, dur: 0.5 }, animOut: { type: outType, dur: 0.6 } });
      const out = [
        half(0.25, 'sweepup', 'sweepup'),
        half(0.75, 'sweepdown', 'sweepdown'),
        introText('tallposter', title, s + 0.4, e - 0.5, { color: ink, y: sub ? 0.45 : 0.5, animIn: { type: 'tp_riseword', dur: 0.8 }, animOut: { type: 'fade', dur: 0.3 } })
      ];
      if (sub) out.push(introSub(sub, s + 0.9, e - 0.5, 0.62, { color: ink, animOut: { type: 'fade', dur: 0.3 } }));
      return out;
    }
  },
  {
    id: 'lower', name: 'Lower third', length: 4, hasSub: true, hasColor: true, sample: 'JANE DOE',
    blurb: 'A name tag in the lower part of the picture: a colour bar with a name on it, and a small line under it.',
    build: ({ s, len, title, sub, color }) => {
      const e = s + len;
      const ink = readableOn(color);
      const out = [
        newColorLayer(color, s, e, { cw: 0.74, ch: 0.09, x: 0.43, y: 0.8, animIn: { type: 'slideleft', dur: 0.45 }, animOut: { type: 'fade', dur: 0.4 } }),
        introText('heavyblock', title, s + 0.2, e, { color: ink, size: 0.045, stretchY: 1, x: 0.43, y: 0.8, animIn: { type: 'tp_riseletter', dur: 0.7 }, animOut: { type: 'fade', dur: 0.35 } })
      ];
      if (sub) out.push(introSub(sub, s + 0.5, e, 0.875, { x: 0.43, animOut: { type: 'fade', dur: 0.35 } }));
      return out;
    }
  },
  {
    id: 'neonsign', name: 'Neon sign', length: 3.4, hasSub: true, sample: 'OPEN LATE',
    blurb: 'The picture dims and a glowing neon title pops on, letter by letter.',
    build: ({ s, len, title, sub }) => {
      const e = s + len;
      const out = [
        newColorLayer('#000000', s, e, { opacity: 0.55, animIn: { type: 'fade', dur: 0.4 }, animOut: { type: 'fade', dur: 0.4 } }),
        introText('retro', title, s + 0.2, e, { size: 0.1, y: sub ? 0.46 : 0.5, animIn: { type: 'tp_popletter', dur: clamp(len * 0.3, 0.6, 1.1) }, animOut: { type: 'fade', dur: 0.35 } })
      ];
      if (sub) out.push(introSub(sub, s + 0.9, e, 0.6, { color: '#4df3ff', glow: true, animOut: { type: 'fade', dur: 0.35 } }));
      return out;
    }
  },
  {
    id: 'kinetic', name: 'Kinetic words', length: 3.2, hasSub: true, sample: 'NEVER STOP MOVING',
    blurb: 'Tall words rise into place one after another, hold, then fade away one after another.',
    build: ({ s, len, title, sub }) => {
      const e = s + len;
      const out = [introText('tallposter', title, s, e, { y: sub ? 0.45 : 0.5, animIn: { type: 'tp_riseword', dur: clamp(len * 0.35, 0.6, 1.2) }, animOut: { type: 'tp_fadeword', dur: 0.6 } })];
      if (sub) out.push(introSub(sub, s + len * 0.35, e, 0.62));
      return out;
    }
  },
  {
    id: 'chapter', name: 'Chapter card', length: 3.6, hasSub: true, hasColor: true, sample: 'THE BEGINNING',
    blurb: 'A full colour card with a small label above a big title that rises in letter by letter, then the card sweeps away.',
    build: ({ s, len, title, sub, color }) => {
      const e = s + len;
      const ink = readableOn(color);
      const out = [
        newColorLayer(color, s, e, { animIn: { type: 'fade', dur: 0.3 }, animOut: { type: 'sweepup', dur: 0.55 } }),
        introText('tallposter', title, s + 0.3, e, { color: ink, y: sub ? 0.52 : 0.5, animIn: { type: 'tp_riseletter', dur: clamp(len * 0.3, 0.6, 1.1) }, animOut: { type: 'sweepup', dur: 0.55 } })
      ];
      if (sub) out.push(introSub(sub, s + 0.5, e, 0.4, { color: ink, animOut: { type: 'sweepup', dur: 0.55 } }));
      return out;
    }
  }
];

// puts an intro on the timeline at the white line
function addIntro(tpl, o) {
  if (exporting || !clips.length) return toast('Open a video first');
  const total = totalDur();
  const s = Math.min(timelineTime(), Math.max(0, total - 1));
  const len = Math.min(tpl.length, total - s);
  if (len < 1) return toast('There is not enough video after the white line for an intro. Move the white line earlier.');
  checkpoint();
  const made = tpl.build({ s, len, title: o.title, sub: o.sub, color: o.color });
  made.forEach((L) => layers.push(L));
  select('layer', made.find((L) => L.kind === 'text') || made[0]);
  made.filter((L) => L.kind === 'text').forEach(fitTextToCanvas);
  toast('Intro added. Click any part of it on the timeline to change it.');
}

// the small window that asks for the words
let introPick = null;
let introLast = { sub: '', color: '#e11d2e' };
function openIntro(tpl) {
  if (exporting || !clips.length) return toast('Open a video first');
  introPick = tpl;
  introHead.textContent = tpl.name;
  introBlurb.textContent = tpl.blurb;
  introText1.value = tpl.sample;
  introSub1.value = introLast.sub;
  introColor.value = introLast.color;
  introSubRow.hidden = !tpl.hasSub;
  introColorRow.hidden = !tpl.hasColor;
  introDialog.hidden = false;
  introText1.focus();
  introText1.select();
}
function closeIntro() {
  introDialog.hidden = true;
  introPick = null;
}
function confirmIntro() {
  if (!introPick) return;
  const tpl = introPick;
  const o = {
    title: introText1.value.trim() || tpl.sample,
    sub: tpl.hasSub ? introSub1.value.trim() : '',
    color: introColor.value
  };
  introLast = { sub: o.sub, color: o.color };
  closeIntro();
  addIntro(tpl, o);
}
introGo.addEventListener('click', confirmIntro);
introCancel.addEventListener('click', closeIntro);
introDialog.addEventListener('pointerdown', (e) => { if (e.target === introDialog) closeIntro(); });
[introText1, introSub1].forEach((el) => el.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); confirmIntro(); }
}));
window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && !introDialog.hidden) closeIntro(); });


// ---------- tracking: finding the person in a video, stickers that follow them, Follow zoom ----------
// A video is analysed ONCE (tracking.js). The result is kept on the video (m.track) and used by pinned layers and Follow zoom.
let trackJob = null;

trackCancel.addEventListener('click', () => {
  if (trackJob && trackJob.state === 'running') {
    trackJob.cancel = true;
    trackCancel.disabled = true;
    trackMsg.textContent = 'Stopping...';
  } else {
    trackDialog.hidden = true;
    trackJob = null;
  }
});

// finds the people in the video m, and / or their outline (unless that was done already). need = { points, mask }.
// One pass over the video does both. Resolves true when everything asked for is there afterwards.
async function ensureAnalysis(m, need) {
  if (!m) return false;
  const wantPoints = !!need.points && !m.track;
  const wantMask = !!need.mask && !m.mask;
  if (!wantPoints && !wantMask) return true;
  if (trackJob) { toast('A video is being analysed. Wait for it to finish.'); return false; }
  const job = { cancel: false, state: 'running' };
  trackJob = job;
  trackTitle.textContent = wantPoints && wantMask ? 'Tracking and cutting out the person' : wantMask ? 'Cutting out the person' : 'Tracking the person';
  trackBar.hidden = false;
  trackBar.value = 0;
  trackMsg.textContent = m.name + '\nGetting ready...';
  trackCancel.textContent = 'Cancel';
  trackCancel.disabled = false;
  trackDialog.hidden = false;
  const t0 = performance.now();
  try {
    const res = await Tracking.analyze(m, {
      fps: 10,
      points: wantPoints,
      mask: wantMask,
      cancelled: () => job.cancel,
      onProgress: (p) => {
        trackBar.value = p * 100;
        const left = p > 0.03 ? ((performance.now() - t0) / p) * (1 - p) / 1000 : 0;
        trackMsg.textContent = m.name + '\n' + Math.round(p * 100) + '%' + (left > 1 ? ', about ' + Math.ceil(left) + ' seconds left' : '');
      }
    });
    if (!res) { trackDialog.hidden = true; trackJob = null; return false; }      // cancelled
    if (res.track) m.track = res.track;
    if (res.mask) m.mask = res.mask;
    trackDialog.hidden = true;
    trackJob = null;
    const said = [];
    if (res.track) said.push(res.track.coverage < 0.05 ? 'No person found in this video.' : 'Found a person in ' + Math.round(res.track.coverage * 100) + '% of the video.');
    if (res.mask) said.push(res.mask.coverage < 0.01 ? 'No person cutout found.' : 'Cutout ready: the person fills about ' + Math.round(res.mask.coverage * 100) + '% of the picture.');
    toast(said.join(' '));
    renderInspector();
    dirty = true;
    return true;
  } catch (e) {
    job.state = 'failed';
    trackTitle.textContent = 'Could not track the subject';
    trackBar.hidden = true;
    trackMsg.textContent = String(e && e.message ? e.message : e) + '\n\nRun  npm run setup:vision  once (it needs internet), then start the app again.';
    trackCancel.textContent = 'Close';
    trackCancel.disabled = false;
    return false;
  }
}
async function ensureTrack(m) { return (await ensureAnalysis(m, { points: true })) ? m.track : null; }
async function ensureMask(m) { return (await ensureAnalysis(m, { mask: true })) ? m.mask : null; }

// the video file that the clip at timeline time tt comes from
function mediaAtTime(tt) {
  if (!clips.length) return null;
  return mediaOf(clips[ownerAt(clamp(tt, 0, Math.max(0, totalDur() - 0.001)))] || clips[0]);
}

// adds a sticker (wings, halo...) that follows the person, for as long as the clip under the white line lasts
async function addSticker(st) {
  if (exporting) return;
  if (!clips.length) return toast('Open a video first');
  const m = mediaAtTime(timelineTime());
  if (m && !(await ensureAnalysis(m, { points: true, mask: !!st.pin.behind }))) return;
  const file = new File([stickerSvg(st)], st.name + '.svg', { type: 'image/svg+xml' });
  const L = await addLayerFromFile(file, false);
  if (!L) return;
  const i = ownerAt(timelineTime());
  const s0 = startOf(i);
  L.start = s0;
  L.end = Math.min(totalDur(), s0 + durOf(clips[i]));
  L.pin = Object.assign({}, st.pin);
  L.animIn = { type: 'fade', dur: 0.25 };
  L.animOut = { type: 'fade', dur: 0.25 };
  dirty = true;
  renderInspector();
}

// the settings that make any text, picture or video follow a person
function addPinControls(L) {
  const pin = L.pin && L.pin.to ? L.pin : null;
  addTitle('Follow a person');
  addSelect('Stick to', [{ id: 'off', name: 'Nothing (stays where it is)' }, { id: 'head', name: 'The head' }, { id: 'shoulders', name: 'The shoulders' }, { id: 'body', name: 'The body' }], pin ? pin.to : 'off', (id) => {
    checkpoint();
    if (id === 'off') {
      delete L.pin;
    } else {
      L.pin = Object.assign({ ox: 0, oy: id === 'head' ? -1 : 0, width: 1, rot: true, size: L.kind !== 'text' }, L.pin || {}, { to: id });
      const m = mediaAtTime(L.start);
      if (m && !m.track) ensureTrack(m);
    }
    dirty = true;
    renderInspector();
  });
  if (!pin) return;
  if (L.kind !== 'text') {
    addToggle('Grow and shrink with the person', pin.size !== false, (v) => { pin.size = v; dirty = true; renderInspector(); });
    if (pin.size !== false) addSlider('Width', 0.2, 8, 0.05, pin.width || 1, (v) => v.toFixed(2) + 'x', (v) => { pin.width = v; dirty = true; });
  }
  addSlider('Left / right', -300, 300, 5, Math.round((pin.ox || 0) * 100), (v) => v + '%', (v) => { pin.ox = v / 100; dirty = true; });
  addSlider('Up / down', -300, 300, 5, Math.round((pin.oy || 0) * 100), (v) => v + '%', (v) => { pin.oy = v / 100; dirty = true; });
  addToggle('Turn with the person', pin.rot !== false, (v) => { pin.rot = v; dirty = true; });
  addToggle('Behind the person', !!pin.behind, async (v) => {
    pin.behind = v;
    dirty = true;
    if (v) { const mm = mediaAtTime(L.start); if (mm) await ensureAnalysis(mm, { mask: true }); }
    renderInspector();
  });
  const m = mediaAtTime(L.start);
  addNote(m && m.track ? 'Person found in ' + Math.round(m.track.coverage * 100) + '% of the video.' + (pin.behind && !m.mask ? ' No cutout yet.' : '') : 'Not tracked yet. Use "Track subject" in the clip settings.');
}

// ---- Follow zoom ----
const CAMERA_FX = [{ id: 'follow', group: 'camera', camera: true, name: 'Follow zoom', tag: '1.35x' }];

async function addFollow() {
  if (!clips.length || exporting) return toast('Open a video first');
  const m = mediaAtTime(timelineTime());
  if (m && !m.track) { const tr = await ensureTrack(m); if (!tr) return; }
  checkpoint();
  const total = totalDur();
  let start = timelineTime();
  let end = Math.min(total, start + 4);
  if (end - start < 1) { start = Math.max(0, total - 4); end = total; }
  const it = { kind: 'effect', fx: 'follow', start, end, amount: 1, fadeIn: 0.4, fadeOut: 0.4, target: 'body', p: { zoom: 135, smooth: 0.6 } };
  items.push(it);
  select('item', it);
}

// before an export: every video that stickers or Follow zoom need must have been analysed
async function ensureTracksForExport() {
  const needPoints = items.some((x) => x.fx === 'follow') || layers.some((L) => L.pin && L.pin.to);
  const needMask = items.some((x) => x.region && x.region !== 'all') || layers.some((L) => L.pin && L.pin.behind);
  if (!needPoints && !needMask) return true;
  for (const c of clips) {
    const m = mediaOf(c);
    if (m && !(await ensureAnalysis(m, { points: needPoints, mask: needMask }))) return false;
  }
  return true;
}


// ---------- freeze frame (hold) ----------
// A Freeze frame block holds the picture still for as long as the block lasts. The picture it shows is the clip's frame
// at the START of the block. The clip keeps playing underneath (its sound too), the held picture just covers it. The
// frame is read by a spare video player, so it is exact in the preview and in the export.
const HOLD_DEF = {
  name: 'Freeze frame',
  params: [],
  hint: 'Holds the picture still, as it is at the start of this block, for as long as the block lasts. The clip keeps playing underneath, and so does its sound. Drag the end of the block (it snaps to markers) to choose how long to hold.'
};
const holdVideo = document.createElement('video');
holdVideo.muted = true;
holdVideo.playsInline = true;
holdVideo.preload = 'auto';
const held = new Map();          // freeze block -> { tex, key, src, ready, promise }
let holdLoaded = -1;             // which video file the spare player has open
let holdQueue = Promise.resolve();

// where a freeze block takes its picture from: the video file and the time in it
function holdSource(it) {
  if (!clips.length) return null;
  const i = ownerAt(clamp(it.start, 0, Math.max(0, totalDur() - 0.001)));
  const c = clips[i];
  if (!c) return null;
  return { mid: c.mid, src: srcTimeOf(i, clamp(it.start, 0, totalDur())), media: mediaOf(c) };
}

// makes sure the frame for this freeze block is loaded (several calls wait in line for the one spare player)
function captureHeld(it) {
  const info = holdSource(it);
  if (!info || !info.media) return Promise.resolve(null);
  const key = info.mid + ':' + info.src.toFixed(3);
  let rec = held.get(it);
  if (rec && rec.key === key) return rec.promise || Promise.resolve(rec);
  if (!rec) { rec = { tex: makeTexture(), ready: false }; held.set(it, rec); }
  rec.key = key;
  rec.ready = false;
  rec.src = info.src;
  const mine = rec;
  rec.promise = holdQueue = holdQueue.then(async () => {
    if (mine.key !== key) return mine;                       // moved again while waiting
    try {
      if (holdLoaded !== info.mid) {
        holdVideo.src = info.media.url;
        await new Promise((resolve, reject) => {
          holdVideo.addEventListener('loadeddata', resolve, { once: true });
          holdVideo.addEventListener('error', () => reject(new Error('open')), { once: true });
        });
        holdLoaded = info.mid;
      }
      await new Promise((resolve) => {
        const done = () => { clearTimeout(timer); holdVideo.removeEventListener('seeked', done); resolve(); };
        const timer = setTimeout(done, 4000);
        holdVideo.addEventListener('seeked', done);
        holdVideo.currentTime = info.src;
      });
      if (mine.key === key) {
        gl.activeTexture(gl.TEXTURE0);
        uploadVideo(mine.tex, holdVideo);
        mine.ready = true;
        dirty = true;
      }
    } catch (e) {
      holdLoaded = -1;
    }
    return mine;
  });
  return rec.promise;
}

// the freeze block that holds the picture at timeline time tt (with its picture ready), or null
function activeHold(tt) {
  for (const it of items) {
    if (it.fx !== 'hold' || tt < it.start || tt >= it.end) continue;
    const rec = held.get(it);
    const info = holdSource(it);
    if (rec && rec.ready && info && rec.key === info.mid + ':' + info.src.toFixed(3)) return rec;
    captureHeld(it);                                          // not ready: show the live picture, and load this one
    return null;
  }
  return null;
}
// get the picture of every freeze block ready a little before it starts
function prepareHolds(tt) {
  for (const [it, rec] of held) {                              // forget the pictures of blocks that are gone (after an undo, a delete...)
    if (!items.includes(it)) { gl.deleteTexture(rec.tex); held.delete(it); }
  }
  items.forEach((it) => { if (it.fx === 'hold' && tt >= it.start - 0.7 && tt < it.end) captureHeld(it); });
}

function addHold() {
  if (!clips.length || exporting) return toast('Open a video first');
  checkpoint();
  const total = totalDur();
  let start = timelineTime();
  let end = Math.min(total, start + 0.8);
  if (end - start < 0.2) { start = Math.max(0, total - 0.8); end = total; }
  const it = { kind: 'effect', fx: 'hold', start, end, amount: 1, fadeIn: 0, fadeOut: 0 };
  items.push(it);
  select('item', it);
  captureHeld(it);
}

// ---------- markers and snapping ----------
// A marker is a flag on the timeline: "something happens HERE" (a beat, a drop, a word). Blocks you drag snap to markers,
// to the cuts between clips, and to the white line, so things can be placed exactly on a beat.
function drawMarkers() {
  if (!rowMarks) return;
  rowMarks.replaceChildren();
  markLines.replaceChildren();
  markers.forEach((m) => {
    const x = m.t * pxPerSec;
    const line = h('div', 'mk-line' + (m.kind === 'beat' ? ' beat' : ''));
    line.style.left = x + 'px';
    markLines.appendChild(line);
    const flag = h('div', 'mk' + (m.kind === 'beat' ? ' beat' : '') + (isSel('marker', m) ? ' sel' : ''), m.kind === 'beat' ? '' : (m.label || ''));
    flag.style.left = x + 'px';
    flag.title = (m.kind === 'beat' ? 'Beat' : 'Marker') + (m.label ? ': ' + m.label : '') + ' at ' + m.t.toFixed(2) + ' s. Drag to move it, click to open it.';
    flag.addEventListener('pointerdown', (e) => dragMarker(e, m));
    rowMarks.appendChild(flag);
  });
}

// the nearest marker / cut / white line / start / end within a few pixels of time t, or t itself
const SNAP_PX = 9;
function snapPoints() {
  const pts = markers.map((m) => m.t);
  const starts = clipStarts();
  starts.forEach((st) => pts.push(st));
  pts.push(totalDur(), timelineTime());
  return pts;
}
function snapT(t, pts) {
  if (!snapOn) return t;
  const lim = SNAP_PX / pxPerSec;
  let best = t, bd = lim;
  (pts || snapPoints()).forEach((p) => { const d = Math.abs(p - t); if (d < bd) { bd = d; best = p; } });
  return best;
}
function showSnap(t) {
  if (!snapGuide) return;
  if (t === null) { snapGuide.hidden = true; return; }
  snapGuide.style.left = t * pxPerSec + 'px';
  snapGuide.hidden = false;
}
// a block that moves as a whole: snap its start OR its end, whichever is closer to something
function snapMove(start, len) {
  if (!snapOn) return start;
  const pts = snapPoints();
  const a = snapT(start, pts) - start;
  const b = snapT(start + len, pts) - (start + len);
  let d = 0;
  if (a !== 0 && (b === 0 || Math.abs(a) <= Math.abs(b))) d = a; else if (b !== 0) d = b;
  showSnap(d === 0 ? null : (Math.abs(d) === Math.abs(a) && a !== 0 ? start + a : start + len + b));
  return start + d;
}
function snapEdge(t) {
  const r = snapT(t);
  showSnap(r !== t ? r : null);
  return r;
}

function addMarker(t, label) {
  if (!clips.length || exporting) return null;
  checkpoint();
  const m = { id: ++markerSeq, t: clamp(t, 0, totalDur()), label: label || '', kind: 'manual' };
  markers.push(m);
  markers.sort((a, b) => a.t - b.t);
  select('marker', m);
  return m;
}
function addMarkerHere() {
  if (!clips.length || exporting) return;
  const t = timelineTime();
  const near = markers.find((m) => Math.abs(m.t - t) < 0.04);
  if (near) { select('marker', near); return; }                     // already one here: open it
  addMarker(t, '');
}
function dragMarker(e, m) {
  e.stopPropagation();
  if (exporting) return;
  select('marker', m);
  const t0 = m.t;
  const total = totalDur();
  dragX(e, (dt) => {
    m.t = clamp(t0 + dt, 0, total);
    drawMarkers();
  }, () => { markers.sort((a, b) => a.t - b.t); renderInspector(); });
}
// jump the white line to the previous / next marker
function gotoMarker(dir) {
  if (!markers.length) return;
  const t = timelineTime();
  const sorted = markers.slice().sort((a, b) => a.t - b.t);
  const next = dir > 0 ? sorted.find((m) => m.t > t + 0.02) : sorted.slice().reverse().find((m) => m.t < t - 0.02);
  if (next) seekTimeline(next.t);
}
function setSnap(on) {
  snapOn = on;
  if (snapBtn) { snapBtn.classList.toggle('on', on); snapBtn.setAttribute('aria-pressed', String(on)); }
  if (!on) showSnap(null);
}
if (markBtn) markBtn.addEventListener('click', addMarkerHere);
if (snapBtn) snapBtn.addEventListener('click', () => setSnap(!snapOn));


// ---------- beats: find the beat of the music and put a marker on every beat ----------
let beatSource = '';          // which sound to listen to: 'a:<audio id>' (an audio block) or 'm:<video id>' (the sound of a video)
let beatEvery = 1;            // a marker on every beat, every 2nd beat, or every 4th beat (one per bar)
let beatBusy = false;
let beatNote = '';            // what the last search found, shown under the button

function beatSources() {
  const list = audios.map((a) => ({ key: 'a:' + a.id, name: a.name }));
  const seen = new Set();
  clips.forEach((c) => {
    const m = mediaOf(c);
    if (m && !seen.has(m.id)) { seen.add(m.id); list.push({ key: 'm:' + m.id, name: 'Sound of ' + m.name }); }
  });
  return list;
}

async function findBeats() {
  if (beatBusy || exporting) return;
  const list = beatSources();
  const src = list.find((x) => x.key === beatSource) || list[0];
  if (!src) return toast('Add some music or a video first');
  const isAudio = src.key.startsWith('a:');
  const id = Number(src.key.slice(2));
  const block = isAudio ? audios.find((a) => a.id === id) : null;
  const med = isAudio ? null : mediaById.get(id);
  const file = isAudio ? block && block.file : med && med.file;
  const ctx = getAudioCtx();
  if (!file || !ctx) return toast('That sound cannot be read here');
  beatBusy = true;
  beatNote = 'Listening to "' + src.name + '"...';
  renderLibrary();
  try {
    const ab = await ctx.decodeAudioData(await file.arrayBuffer());
    const res = Beats.analyze(Float32Array.from(ab.getChannelData(0)), ab.numberOfChannels > 1 ? Float32Array.from(ab.getChannelData(1)) : null, ab.sampleRate);
    if (!res.beats.length || res.confidence < 0.2) {
      beatNote = 'No steady beat found in "' + src.name + '". It may have no drums, or a very loose tempo.';
      return;
    }
    // the beats are times inside the file. Turn them into times on the timeline.
    let inFile;
    if (isAudio) inFile = res.beats.filter((b) => b >= block.srcStart && b <= block.srcEnd);
    else inFile = res.beats;
    const picks = Beats.every(inFile, beatEvery);
    const times = [];
    if (isAudio) {
      picks.forEach((b) => times.push(block.start + (b - block.srcStart)));
    } else {
      clips.forEach((c, i) => {
        if (c.mid !== med.id) return;
        picks.forEach((b) => { if (b >= c.start && b <= c.end) times.push(startOf(i) + tauOfSrc(c, b)); });
      });
    }
    const total = totalDur();
    const keep = times.filter((t) => t >= 0 && t <= total).sort((a, b) => a - b);
    checkpoint();
    markers = markers.filter((m) => !(m.kind === 'beat' && m.src === src.key));
    keep.forEach((t) => {
      if (!markers.some((m) => Math.abs(m.t - t) < 0.02)) markers.push({ id: ++markerSeq, t, label: '', kind: 'beat', src: src.key });
    });
    markers.sort((a, b) => a.t - b.t);
    beatNote = 'Found ' + res.bpm.toFixed(1) + ' beats per minute' + (res.confidence < 0.5 ? ' (not very sure)' : '') + ', with ' + keep.length + ' markers on the timeline. Blocks you drag now snap to them.';
    renderTimeline();
  } catch (e) {
    beatNote = 'That sound could not be read.';
  } finally {
    beatBusy = false;
    renderLibrary();
  }
}

function clearBeatMarkers() {
  if (!markers.some((m) => m.kind === 'beat')) return toast('There are no beat markers');
  checkpoint();
  markers = markers.filter((m) => m.kind !== 'beat');
  beatNote = '';
  renderTimeline();
  renderLibrary();
}

// a labelled drop-down for the side panels
function libSelect(label, options, value, onChange) {
  const row = h('div', 'lib-row');
  row.appendChild(h('label', '', label));
  const sel0 = document.createElement('select');
  options.forEach((o) => {
    const op = document.createElement('option');
    op.value = o.id;
    op.textContent = o.name;
    if (o.id === value) op.selected = true;
    sel0.appendChild(op);
  });
  sel0.addEventListener('change', () => onChange(sel0.value));
  row.appendChild(sel0);
  return row;
}

// ---------- sound effects: short "hit" sounds (pop, whoosh, shutter...) ----------
// sfx.js makes the sounds. A hit is either one you placed on the Sound effects row ("free"), or one that goes WITH a block
// (an effect, a transition, a text or picture): it is stored on that block (block.snd) and follows it when it moves.
// Nothing here is stored as a time that can go out of date: collectHits() works out when every hit plays, every time.

const soundName = (id) => {
  if (SFX.BY_ID[id]) return SFX.BY_ID[id].name;
  const u = userSounds.get(id);
  return u ? u.name : 'Sound';
};
// the finished sound { l, r, sr } for a built-in id or one of your own files
function soundBuf(id) { return SFX.BY_ID[id] ? SFX.render(id) : userSounds.get(id) || null; }
function soundLen(id, pitch) {
  const b = soundBuf(id);
  return b ? b.l.length / b.sr / (pitch || 1) : 0.3;
}

// every hit in the project with the moment it plays: [{ sfx, time, len, gain, pitch, owner, ownerType, paired }]
function collectHits() {
  const hits = [];
  sounds.forEach((x) => {
    hits.push({ sfx: x.sfx, time: x.start, len: soundLen(x.sfx, x.pitch), gain: x.gain === undefined ? 1 : x.gain, pitch: x.pitch || 1, owner: x, ownerType: 'sound', paired: false });
  });
  const pair = (snd, a, b, owner, ownerType) => {
    if (!snd || !snd.sfx || !soundBuf(snd.sfx)) return;
    const def = SFX.BY_ID[snd.sfx];
    const at = snd.at || (def ? def.at : 'start');
    const cue = at === 'start' ? a : at === 'end' ? b : (a + b) / 2;           // the moment of the block it goes with
    const len = soundLen(snd.sfx, snd.pitch);
    const align = def ? def.align : 'start';                                   // does the sound begin, end or sit around that moment?
    hits.push({
      sfx: snd.sfx, time: cue + (snd.off || 0) - (align === 'end' ? len : align === 'mid' ? len / 2 : 0), len,
      gain: snd.gain === undefined ? 1 : snd.gain, pitch: snd.pitch || 1, owner, ownerType, paired: true
    });
  };
  items.forEach((it) => pair(it.snd, it.start, it.end, it, 'item'));
  layers.forEach((L) => { if (!L.below) pair(L.snd, L.start, L.end, L, 'layer'); });
  clips.forEach((c, i) => {
    if (i < clips.length - 1 && c.trans && c.trans.snd) { const sp = transSpan(i); pair(c.trans.snd, sp.start, sp.end, c, 'cut'); }
  });
  return hits;
}

// ---- playing them in the preview ----
const soundRt = { on: false, base: 0, tt0: 0, expected: 0, done: new Set(), nodes: new Set(), bufs: new Map() };

function webBuf(ctx, id) {
  let ab = soundRt.bufs.get(id);
  if (ab) return ab;
  const b = soundBuf(id);
  if (!b) return null;
  ab = ctx.createBuffer(2, b.l.length, b.sr);
  ab.copyToChannel(b.l, 0);
  ab.copyToChannel(b.r && b.r.length ? b.r : b.l, 1);
  soundRt.bufs.set(id, ab);
  return ab;
}

// starts one hit at audio-clock time `when`; `skip` = seconds of the sound that already went by
function startHit(hit, when, skip) {
  const ctx = getAudioCtx();
  if (!ctx) return null;
  const ab = webBuf(ctx, hit.sfx);
  if (!ab) return null;
  const src = ctx.createBufferSource();
  src.buffer = ab;
  src.playbackRate.value = hit.pitch || 1;
  const g = ctx.createGain();
  g.gain.value = hit.gain === undefined ? 1 : hit.gain;
  src.connect(g);
  const m = getMaster();
  g.connect(m ? m.fade : ctx.destination);                   // through the preview volume and the project fade
  src.onended = () => { try { g.disconnect(); } catch (e) { /* already gone */ } soundRt.nodes.delete(src); };
  soundRt.nodes.add(src);
  src.start(Math.max(when, ctx.currentTime), Math.max(0, skip || 0));
  return src;
}

function stopSounds() {
  soundRt.nodes.forEach((n) => { try { n.stop(); } catch (e) { /* already stopped */ } });
  soundRt.nodes.clear();
  soundRt.done.clear();
  soundRt.on = false;
}

// called every frame with the timeline time. While playing, it starts every hit a little before its moment.
function syncSounds(tt, isPlaying) {
  const rt = soundRt;
  if (!isPlaying) { if (rt.on) stopSounds(); return; }
  const ctx = getAudioCtx();
  if (!ctx) return;
  if (!rt.on || Math.abs(tt - rt.expected) > 0.3) {            // just started, or the white line jumped
    stopSounds();
    rt.on = true;
    rt.base = ctx.currentTime;
    rt.tt0 = tt;
  }
  rt.expected = tt;
  collectHits().forEach((hit, i) => {
    if (hit.time + hit.len <= tt - 0.02 || hit.time > tt + 0.4) return;
    const key = i + ':' + Math.round(hit.time * 1000) + ':' + hit.sfx;
    if (rt.done.has(key)) return;
    rt.done.add(key);
    if (hit.time < tt - 0.02) startHit(hit, ctx.currentTime, (tt - hit.time) * hit.pitch);    // already under way: join in the middle
    else startHit(hit, rt.base + (hit.time - rt.tt0), 0);
  });
}

// hear a sound right now (the picker and the settings use it)
function auditionSound(id, gain, pitch) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  resumeAudio();
  startHit({ sfx: id, gain: gain === undefined ? 1 : gain, pitch: pitch || 1 }, ctx.currentTime, 0);
}

// ---- adding and moving them ----
function makeSound(sfxId, start) {
  const total = totalDur();
  const x = { id: ++soundSeq, sfx: sfxId, start: clamp(start, 0, Math.max(0, total - 0.05)), gain: 1, pitch: 1 };
  sounds.push(x);
  return x;
}
function addSound(sfxId) {
  if (!clips.length || exporting) return toast('Open a video first');
  checkpoint();
  const def = SFX.BY_ID[sfxId];
  let start = timelineTime();
  if (def && def.align === 'end') start = Math.max(0, start - soundLen(sfxId, 1));      // a riser builds up TO the white line
  const x = makeSound(sfxId, start);
  select('sound', x);
  auditionSound(sfxId, 1, 1);
}
function dragSound(e, x) {
  e.stopPropagation();
  if (exporting) return;
  select('sound', x);
  const s0 = x.start;
  const total = totalDur();
  dragX(e, (dt) => {
    x.start = clamp(snapMove(s0 + dt, Math.max(0.05, soundLen(x.sfx, x.pitch))), 0, Math.max(0, total - 0.05));
    renderTimeline();
  }, renderInspector);
}

// a sound from one of your own files (mp3, wav...), kept for this session
async function addUserSoundFile(file) {
  if (!file || !file.type.startsWith('audio/')) return toast('That file is not audio');
  const ctx = getAudioCtx();
  if (!ctx) return toast('Sound is not available here');
  try {
    const ab = await ctx.decodeAudioData(await file.arrayBuffer());
    const id = 'u' + (++soundSeq);
    userSounds.set(id, {
      id, name: file.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'My sound',
      l: Float32Array.from(ab.getChannelData(0)), r: ab.numberOfChannels > 1 ? Float32Array.from(ab.getChannelData(1)) : null, sr: ab.sampleRate
    });
    renderLibrary();
    toast('Added "' + userSounds.get(id).name + '" to your sounds. Click it to place it.');
  } catch (err) {
    toast('That audio file could not be read.');
  }
}

// ---- what sound usually goes with what ----
const SUGGEST_FX = {
  camflash: 'shutter', colorflash: 'shutter', zoompunch: 'boom', snapzoom: 'boom', shake: 'thud', heartbeat: 'thud', handheld: null,
  rgbsplit: 'zap', chroma: 'zap', slicecut: 'zap', displace: 'zap', tear: 'zap', smear: 'zap', rgbjump: 'zap', lipglitch: 'zap', ghostjump: 'zap',
  static: 'zap', flicker: 'zap', pixelate: 'zap', mosaicpulse: 'tick', scanjump: 'zap', strobe: 'tick',
  whip: 'whoosh', zoomblur: 'whoosh', spin: 'whoosh', lensflare: 'ding', sparkle: 'ding', glow: 'ding'
};
const SUGGEST_TRANS = { tr_flash: 'shutter', tr_flashcut: 'shutter', tr_strobecut: 'zap', tr_flashzoom: 'boom', tr_zflip: 'flipswoosh', tr_whipl: 'whoosh', tr_whipr: 'whoosh', tr_whipu: 'whoosh', tr_whipd: 'whoosh', tr_glitch: 'zap', tr_glitchjump: 'zap', tr_rgbsnap: 'zap', tr_datamosh: 'zap', tr_stutter: 'zap', tr_tear: 'zap',
  tr_bounce: 'bounce', tr_shake: 'thud', tr_dip: 'boom', tr_burn: 'boom', tr_leak: 'whoosh' };
const SUGGEST_ANIM = { pop: 'pop', zoom: 'pop', drop: 'bounce', shake: 'thud', slam: 'thud', slideup: 'whoosh', slidedown: 'whoosh', slideleft: 'whoosh',
  slideright: 'whoosh', sweepup: 'whoosh', sweepdown: 'whoosh', type: 'tick', words: 'tick', lines: 'tick' };
TEXT_MOTIONS.forEach((m) => { SUGGEST_ANIM[m.id] = m.unit === 'line' ? 'whoosh' : 'tick'; });

// the sound that suits a block, or null. ownerType: 'item' | 'layer' | 'cut'
function suggestedSound(owner, ownerType) {
  if (ownerType === 'item') { const s0 = SUGGEST_FX[owner.fx]; return s0 ? { sfx: s0, at: 'start' } : null; }
  if (ownerType === 'cut') return { sfx: SUGGEST_TRANS[owner.type] || 'whoosh', at: 'mid' };
  const a = owner.animIn && owner.animIn.type;
  return a && SUGGEST_ANIM[a] ? { sfx: SUGGEST_ANIM[a], at: 'start' } : { sfx: 'pop', at: 'start' };
}

// the "Sound with it" settings on an effect, a transition, a text or a picture
function addSoundPair(owner, ownerType, snd0) {
  const holder = snd0 || owner;                    // where .snd is stored (a transition keeps it on c.trans)
  addTitle('Sound with it');
  const sg = suggestedSound(snd0 ? Object.assign({ type: snd0.type }, snd0) : owner, ownerType);
  const opts = [{ id: 'none', name: 'No sound' }];
  if (sg) opts.push({ id: '__suggest', name: 'Suggested: ' + soundName(sg.sfx) });
  SFX.LIST.forEach((d) => opts.push({ id: d.id, name: d.name }));
  userSounds.forEach((u) => opts.push({ id: u.id, name: u.name + ' (mine)' }));
  addSelect('Sound', opts, holder.snd ? holder.snd.sfx : 'none', (id) => {
    checkpoint();
    if (id === 'none') {
      delete holder.snd;
    } else {
      const pick = id === '__suggest' ? sg.sfx : id;
      const keep = holder.snd && holder.snd.sfx === pick ? holder.snd : {};
      holder.snd = Object.assign({ sfx: pick, gain: 1, pitch: 1, off: 0 }, keep);
      if (id === '__suggest' && sg.at) holder.snd.at = sg.at;
      auditionSound(pick, holder.snd.gain, holder.snd.pitch);
    }
    renderTimeline();
    renderInspector();
  });
  const sn = holder.snd;
  if (!sn) return;
  const def = SFX.BY_ID[sn.sfx];
  addSlider('Sound volume', 0, 200, 1, Math.round((sn.gain === undefined ? 1 : sn.gain) * 100), (v) => v + '%', (v) => { sn.gain = v / 100; });
  addSlider('Sound pitch', 50, 200, 1, Math.round((sn.pitch || 1) * 100), (v) => v + '%', (v) => { sn.pitch = v / 100; renderTimeline(); });
  addSlider('Sound earlier / later', -1, 1, 0.01, sn.off || 0, (v) => (v > 0 ? '+' : '') + v.toFixed(2) + 's', (v) => { sn.off = v; renderTimeline(); });
  addSelect('Sound plays at', [{ id: 'start', name: 'The start of it' }, { id: 'mid', name: 'The middle of it' }, { id: 'end', name: 'The end of it' }], sn.at || (def ? def.at : 'start'), (id) => { sn.at = id; renderTimeline(); });
  addButton('Preview', 'btn btn-secondary', () => auditionSound(sn.sfx, sn.gain, sn.pitch || 1));
}

// ---- the picker: a tile for every sound, with its shape drawn from the real sound ----
function waveTile(id, label, mine) {
  const tile = h('div', 'snd-tile' + (mine ? ' mine' : ''));
  const add = h('button', 'snd-main');
  const cv = document.createElement('canvas');
  cv.width = 120;
  cv.height = 30;
  const b = soundBuf(id);
  if (b) {
    const g2 = cv.getContext('2d');
    g2.fillStyle = 'rgba(210, 212, 222, 0.85)';
    const step = Math.max(1, Math.floor(b.l.length / cv.width));
    for (let x = 0; x < cv.width; x++) {
      let peak = 0;
      for (let i = x * step; i < Math.min(b.l.length, (x + 1) * step); i += 7) peak = Math.max(peak, Math.abs(b.l[i]));
      const hh = Math.max(1, peak * 28);
      g2.fillRect(x, 15 - hh / 2, 1, hh);
    }
  }
  add.appendChild(cv);
  add.appendChild(h('span', 'snd-name', label));
  add.title = 'Hear it and add it at the white line';
  add.addEventListener('click', () => addSound(id));
  const play = h('button', 'snd-play', '\u25b6');
  play.title = 'Hear it (does not add it)';
  play.addEventListener('click', (e) => { e.stopPropagation(); auditionSound(id, 1, 1); });
  tile.appendChild(add);
  tile.appendChild(play);
  return tile;
}

// ---- bundles: a visual and its sound, added together in one click ----
// (every step shares one undo: the first checkpoint covers everything that follows)
function bundleItem(kind, fxId, dur, snd) {
  const it = addItem(kind, fxId);
  if (!it) return null;
  it.end = Math.min(totalDur(), it.start + dur);
  if (snd) it.snd = Object.assign({ gain: 1, pitch: 1, off: 0 }, snd);
  return it;
}
const SOUND_BUNDLES = [
  { id: 'cam', name: 'Camera flash', blurb: 'A white flash with the shutter sound.', run: () => bundleItem('effect', 'camflash', 0.5, { sfx: 'shutter', at: 'start' }) },
  { id: 'punch', name: 'Zoom punch', blurb: 'The picture punches in, with a deep boom.', run: () => bundleItem('effect', 'zoompunch', 0.8, { sfx: 'boom', at: 'start' }) },
  { id: 'glitch', name: 'Glitch hit', blurb: 'A digital glitch with a zap.', run: () => bundleItem('effect', 'slicecut', 0.4, { sfx: 'zap', at: 'start' }) },
  { id: 'shake', name: 'Shake and thud', blurb: 'The picture shakes as something lands.', run: () => bundleItem('effect', 'shake', 0.5, { sfx: 'thud', at: 'start' }) },
  { id: 'whip', name: 'Whip pan', blurb: 'A fast whip with a whoosh.', run: () => bundleItem('effect', 'whip', 0.5, { sfx: 'whoosh', at: 'mid' }) },
  {
    id: 'title', name: 'Title hit', blurb: 'A riser that builds up to the white line, then a boom.',
    run: () => { const t = timelineTime(); makeSound('riser', Math.max(0, t - SFX.BY_ID.riser.dur)); const x = makeSound('boom', t); return x; }
  },
  {
    id: 'cuts', name: 'Sounds on every cut', blurb: 'A whoosh on every transition and a pop on every hard cut.',
    run: () => {
      if (clips.length < 2) { toast('There are no cuts yet. Split the clip first.'); return null; }
      const starts = clipStarts();
      for (let i = 0; i < clips.length - 1; i++) {
        const c = clips[i];
        if (c.trans) c.trans.snd = Object.assign({ gain: 1, pitch: 1, off: 0 }, { sfx: SUGGEST_TRANS[c.trans.type] || 'whoosh', at: 'mid' });
        else makeSound('pop', starts[i + 1]);
      }
      return true;
    }
  }
];
function runBundle(b) {
  if (!clips.length || exporting) return toast('Open a video first');
  checkpoint();
  const made = b.run();
  if (made && made.kind) select('item', made);
  else if (made && made.sfx) select('sound', made);
  renderTimeline();
  renderInspector();
  const first = collectHits().find((hh) => hh.owner === made) || collectHits()[0];
  if (first) auditionSound(first.sfx, first.gain, first.pitch);
}

// ---- before an export: mix every hit into ONE sound file for FFmpeg ----
async function buildSoundTrack(seconds) {
  const hits = collectHits().map((hh) => ({ time: hh.time, gain: hh.gain, pitch: hh.pitch, buf: soundBuf(hh.sfx) })).filter((hh) => hh.buf);
  if (!hits.length) return null;
  const m = SFX.mix(hits, seconds, SFX.SR);
  const res = await window.arsis.saveSoundTrack(SFX.wav(m.l, m.r, SFX.SR));
  if (!res || res.error) throw new Error(res && res.error ? res.error : 'The sound track could not be saved');
  return res.path;
}

const soundInput = $('soundInput') || (() => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'audio/*'; i.hidden = true; document.body.appendChild(i); return i; })();
soundInput.addEventListener('change', () => {
  const f = soundInput.files[0];
  soundInput.value = '';
  addUserSoundFile(f);
});

// reads .srt / .vtt subtitles into { start, end, text } lines
function parseSubtitles(text) {
  const out = [];
  const num = (h2, m2, s2, ms) => (h2 ? parseInt(h2, 10) : 0) * 3600 + parseInt(m2, 10) * 60 + parseInt(s2, 10) + parseInt(String(ms).padEnd(3, '0').slice(0, 3), 10) / 1000;
  text.replace(/\r/g, '').split(/\n\s*\n/).forEach((block) => {
    const lines = block.split('\n').filter((l) => l.trim().length);
    const ti = lines.findIndex((l) => l.indexOf('-->') >= 0);
    if (ti < 0) return;
    const m = lines[ti].match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)\s*-->\s*(?:(\d+):)?(\d+):(\d+)[.,](\d+)/);
    if (!m) return;
    const body = lines.slice(ti + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (!body) return;
    out.push({ start: num(m[1], m[2], m[3], m[4]), end: num(m[5], m[6], m[7], m[8]), text: body });
  });
  return out;
}

function addCaptionLayers(list) {
  if (!list.length) return toast('No captions found');
  checkpoint();
  const total = totalDur();
  list.forEach((c) => {
    if (c.start >= total) return;
    const L = newTextLayer('caption', c.text, Math.max(0, c.start), Math.min(total, Math.max(c.end, c.start + 0.3)));
    L.animIn = { type: 'pop', dur: 0.15 };
    L.animOut = { type: 'none', dur: 0.1 };
    L.capLine = true;
    layers.push(L);
  });
  select('layer', layers[layers.length - 1]);
  toast(list.length + ' captions added');
}

// one caption per line, shared over the whole video (longer lines stay longer)
function captionsFromScript(script) {
  const lines = script.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return toast('Type or paste your captions first, one per line');
  const total = totalDur();
  const weights = lines.map((l) => l.length + 8);
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = 0;
  const list = lines.map((l, i) => {
    const d = (total * weights[i]) / sum;
    const c = { start: t, end: t + d - 0.04, text: l };
    t += d;
    return c;
  });
  addCaptionLayers(list);
}

let pendingLayerBelow = false;
let overlayBelow = false;         // the Above video / Below video switch in the Overlay tab
async function addLayerFromFile(file, below) {
  if (exporting) return;
  if (!clips.length) return toast('Open a video first');
  const isImg = file.type.startsWith('image/');
  const isVid = file.type.startsWith('video/');
  if (!isImg && !isVid) return toast('That file is not a picture or a video');
  const url = URL.createObjectURL(file);
  const key = 'f' + (++layerSeq);
  const f = { key, name: file.name, url, kind: isImg ? 'image' : 'video', w: 0, h: 0, duration: 0, tex: null, img: null };
  try {
    if (isImg) {
      const img = new Image();
      img.src = url;
      await img.decode();
      f.img = img; f.w = img.naturalWidth; f.h = img.naturalHeight;
    } else {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.src = url;
      await new Promise((resolve, reject) => {
        v.addEventListener('loadedmetadata', resolve, { once: true });
        v.addEventListener('error', () => reject(new Error('cannot play')), { once: true });
      });
      f.w = v.videoWidth; f.h = v.videoHeight; f.duration = v.duration;
    }
  } catch (e) {
    return toast('Could not open ' + file.name);
  }
  layerFiles.set(key, f);
  checkpoint();
  const total = totalDur();
  const start = below ? 0 : Math.min(timelineTime(), Math.max(0, total - 0.5));
  const len = below ? total : (isVid ? Math.max(1, Math.min(f.duration, total - start)) : Math.min(3, total - start));
  const L = {
    id: ++layerSeq, kind: f.kind, file: key, below, start, end: Math.min(total, start + len),
    x: 0.5, y: 0.5, scale: 1, rot: 0, opacity: 1, loop: true, speed: 1,
    animIn: { type: below ? 'none' : 'pop', dur: 0.3 }, animOut: { type: below ? 'none' : 'fade', dur: 0.25 }
  };
  if (!below && f.w && f.h) {
    // a tall picture would stick out of the canvas at the normal size: start smaller so all of it is on screen
    const hFrac = 0.5 * (canvas.width / canvas.height) * (f.h / f.w);
    if (hFrac > 0.8) L.scale = Math.max(0.1, Math.floor((0.8 / hFrac) * 20) / 20);
  }
  layers.push(L);
  select('layer', L);
  return L;
}

// measures every clip's loudness (FFmpeg, in the main process) and sets their volumes so none is louder than the others
async function matchVolumes() {
  if (!(window.arsis && window.arsis.loudness)) return toast('Matching volumes needs the desktop app');
  if (!clips.length || exporting) return;
  toast('Measuring how loud each clip is...');
  const lufs = [];
  for (const c of clips) {
    const m = mediaOf(c);
    if (!m.path) { lufs.push(null); continue; }
    let r = null;
    try { r = await window.arsis.loudness({ path: m.path, start: c.start, dur: Math.max(0.2, c.end - c.start) }); } catch (e) { r = null; }
    lufs.push(r && r.ok ? r.lufs : null);
  }
  const good = lufs.filter((v) => v !== null && isFinite(v) && v > -70);
  if (!good.length) return toast('Could not measure the sound of these clips. Do they have any sound?');
  const target = good.reduce((a, b) => a + b, 0) / good.length;
  checkpoint();
  const notes = [];
  clips.forEach((c, i) => {
    const v = lufs[i];
    if (v === null || !isFinite(v) || v <= -70) return;
    c.volume = clamp(Math.round(Math.pow(10, (target - v) / 20) * 100) / 100, 0.1, 1.5);
    notes.push((i + 1) + ': ' + (target - v >= 0 ? '+' : '') + (target - v).toFixed(1) + ' dB');
  });
  if (clips[curIdx]) applyClipAudio(clips[curIdx]);
  renderInspector();
  toast('Volumes matched (' + notes.join(', ') + ')');
}

const rampPct = (c, s2) => Math.round(clamp((s2 - c.start) / Math.max(1e-6, c.end - c.start), 0, 1) * 100);

function setRamp(c, id) {
  if (id === 'none') delete c.ramp;
  else c.ramp = { type: id, depth: c.ramp ? c.ramp.depth : 0.4, a: c.ramp ? c.ramp.a : c.start, b: c.ramp ? c.ramp.b : c.end };
  if (c === clips[curIdx]) video.playbackRate = clamp(speedAt(c, video.currentTime), 0.0625, 16);
  renderTimeline();
  renderInspector();
}

// ---------- Time effects: Slow-mo and Timelapse, two effects in the Effects list ----------
// Like any effect: click it and it goes in at the white line. It changes the speed of the next TIME_LEN seconds of
// footage (the clip is cut into before / middle / after, and only the middle piece changes speed).
// Afterwards the Speed slider in Settings changes how fast or slow it is.
// Follow zoom is an effect block that has no picture shader: it moves the clip's zoom and position (see followView)
// how long a new transition of this type lasts (the quick ones, like Flash Cut, are short)
const defaultTransDur = (type) => (SHADERS[type] && SHADERS[type].defDur) || DEFAULTS.transition.dur;
// a transition block of this type; the sound and the "behind the card" choice carry over from the one it replaces
function newTrans(old, type) {
  const t = { type, dur: nextTransDur(old, type), snd: old ? old.snd : undefined };
  if (old && old.bg) t.bg = old.bg;
  if (old && old.bgColor) t.bgColor = old.bgColor;
  return t;
}

function nextTransDur(old, newType) {
  if (!old) return defaultTransDur(newType);
  return old.dur === defaultTransDur(old.type) ? defaultTransDur(newType) : old.dur;
}

const FOLLOW_DEF = {
  name: 'Follow zoom',
  params: [
    { id: 'zoom', name: 'Zoom', min: 100, max: 250, step: 5, def: 135, unit: '%' },
    { id: 'smooth', name: 'Smoothness', min: 0.1, max: 2, step: 0.1, def: 0.6, unit: ' s' }
  ],
  hint: 'The picture zooms in and follows the person. It needs the video to be analysed once (Settings of the clip, "Track subject"). A bigger Smoothness makes the camera glide more slowly.'
};
const fxDef = (id) => SHADERS[id] || (id === 'follow' ? FOLLOW_DEF : id === 'hold' ? HOLD_DEF : { name: id, params: [] });

const HOLD_TILE = { id: 'hold', group: 'time', hold: true, name: 'Freeze frame', tag: '0.8s' };
const TIME_FX = [
  { id: 'slowmo', group: 'time', time: true, name: 'Slow-mo', tag: '0.5x', speed: 0.5 },
  { id: 'timelapse', group: 'time', time: true, name: 'Timelapse', tag: '4x', speed: 4, mute: true },
  { id: 'stutter', group: 'time', time: true, name: 'Stutter', tag: 'x4', stutter: true },
  HOLD_TILE
];
const TIME_LEN = 2;

function addTimeEffect(fx) {
  if (!clips.length || exporting) return toast('Open a video first');
  checkpoint();
  let idx = curIdx;
  let c = clips[idx];
  let s0 = clamp(video.currentTime, c.start, c.end);
  let s1 = Math.min(c.end, s0 + TIME_LEN);
  if (s0 - c.start < 0.15) s0 = c.start;      // too close to an edge for a piece of its own
  if (c.end - s1 < 0.15) s1 = c.end;
  let restructured = false;
  if (s0 > c.start || s1 < c.end) {
    const orig = c;
    const piece = (a, b) => {
      const p = Object.assign({}, orig, { start: a, end: b, trans: null });
      if (orig.ramp) p.ramp = Object.assign({}, orig.ramp);   // every piece gets its own copy of the ramp
      return p;
    };
    const list = [];
    if (s0 > orig.start) list.push(piece(orig.start, s0));
    const mid = piece(s0, s1);
    list.push(mid);
    if (s1 < orig.end) list.push(piece(s1, orig.end));
    list[list.length - 1].trans = orig.trans;                 // the transition after the clip stays after the last piece
    clips.splice(idx, 1, ...list);
    idx = clips.indexOf(mid);
    c = mid;
    restructured = true;
  }
  delete c.ramp;
  c.speed = fx.speed;
  c.blend = true;
  if (fx.mute) c.volume = 0;                  // a timelapse is silent (raise Volume in Settings to hear it)
  if (restructured) {
    resetIncoming();
    enterClip(idx);
    seekTimeline(startOf(idx) + 0.001);
  } else {
    video.playbackRate = clamp(speedAt(c, video.currentTime), 0.0625, 16);
    applyClipAudio(c);
  }
  dirty = true;
  select('clip', c);
  toast(fx.name + ' added');
}

// ---------- Stutter: the same short moment, repeated ----------
// The clip is cut into: what comes before, the repeats (the same short piece again and again), and what comes after.
// All the repeats remember the same settings. When you change a setting in Settings, the repeats are made again.
//   interval  how long the repeated piece is, in seconds
//   repeats   how many times it plays
//   note      0 = use the interval; otherwise the piece is this part of a beat (1 = a quarter note, 0.5, 0.25), so it fits the music
//   bpm       the beats per minute of the music
const STUTTER_DEFAULT = { interval: 0.15, repeats: 4, note: 0, bpm: 120 };
let stutterSeq = 0;

function copyPiece(orig, a, b, extra) {
  const p = Object.assign({}, orig, { start: a, end: b, trans: null }, extra || {});
  delete p.stutTail;
  if (!extra || !extra.stut) delete p.stut;
  if (orig.ramp) p.ramp = Object.assign({}, orig.ramp);
  return p;
}

// What the beat finder (Markers) put on the timeline near time tt: { snap: the time of the nearest beat, bpm: the tempo from
// the spacing of the beats around it }, or null when there are not enough beats. The tempo comes from the real beats, so it follows
// a song that speeds up and slows down a little.
function beatInfoAt(tt) {
  const bt = markers.filter((m) => m.kind === 'beat').map((m) => m.t).sort((a, b) => a - b);
  if (bt.length < 3) return null;
  let bi = 0;
  bt.forEach((t, i) => { if (Math.abs(t - tt) < Math.abs(bt[bi] - tt)) bi = i; });
  const gaps = [];
  for (let i = Math.max(1, bi - 4); i <= Math.min(bt.length - 1, bi + 4); i++) gaps.push(bt[i] - bt[i - 1]);
  gaps.sort((a, b) => a - b);
  const g = gaps[gaps.length >> 1];
  return { snap: bt[bi], bpm: g > 0.2 && g < 2 ? 60 / g : 0 };
}

function stutterLength(st, room) {
  const len = st.note > 0 ? (60 / Math.max(20, st.bpm)) * st.note : st.interval;
  return clamp(len, 0.03, Math.max(0.03, room));
}

function addStutter() {
  if (!clips.length || exporting) return toast('Open a video first');
  const orig = clips[curIdx];
  let s0 = clamp(video.currentTime, orig.start, orig.end);
  // with beats found: start on the nearest beat and repeat in steps of the real tempo
  const bi = beatInfoAt(timelineTime());
  const onBeat = bi && bi.bpm && Math.abs(bi.snap - timelineTime()) < 0.35;
  if (onBeat) s0 = clamp(s0 + (bi.snap - timelineTime()) * (orig.speed || 1), orig.start, orig.end);
  if (s0 - orig.start < 0.15) s0 = orig.start;
  if (orig.end - s0 < 0.06) return toast('Too close to the end of the clip. Move the white line earlier.');
  checkpoint();
  const st = Object.assign({ gid: Date.now() * 100 + (++stutterSeq % 100), s0, limit: orig.end }, STUTTER_DEFAULT);
  if (onBeat) { st.bpm = bi.bpm; st.note = 0.5; }
  st.interval = Math.min(STUTTER_DEFAULT.interval, orig.end - s0);
  const len = stutterLength(st, orig.end - s0);

  const list = [];
  if (s0 > orig.start + 0.001) list.push(copyPiece(orig, orig.start, s0));
  const reps = [];
  for (let k = 0; k < st.repeats; k++) reps.push(copyPiece(orig, s0, s0 + len, { stut: Object.assign({}, st) }));
  list.push(...reps);
  if (s0 + len < orig.end - 0.03) {
    const tail = copyPiece(orig, s0 + len, orig.end);
    tail.stutTail = st.gid;
    list.push(tail);
  }
  list[list.length - 1].trans = orig.trans;                  // the transition after the clip stays after the last piece
  clips.splice(curIdx, 1, ...list);
  resetIncoming();
  const first = clips.indexOf(reps[0]);
  enterClip(first);
  seekTimeline(startOf(first) + 0.001);
  dirty = true;
  select('clip', reps[0]);
  toast(onBeat ? 'Stutter added on the beat (' + Math.round(st.bpm) + ' BPM). Change it in Settings.' : 'Stutter added. Tip: use Find beats first (Markers) to lock it to the music. Change it in Settings.');
}

// move a stutter to the nearest beat and use the tempo of the real beats around it; returns the first piece, or null when
// there are not enough beats
function syncStutterToBeats(st) {
  const idxs = [];
  clips.forEach((c, i) => { if (c.stut && c.stut.gid === st.gid) idxs.push(i); });
  if (!idxs.length) return null;
  const at = startOf(idxs[0]);
  const bi = beatInfoAt(at);
  if (!bi || !bi.bpm) return null;
  const head = clips[idxs[0] - 1];
  const base = clips[idxs[0]];
  // move the start to the beat: the clip before it gets longer or shorter by the same amount
  if (Math.abs(bi.snap - at) < 0.35 && head && head.mid === base.mid && Math.abs(head.end - st.s0) < 0.002) {
    const d = (bi.snap - at) * (head.speed || 1);
    const nd = clamp(d, -(head.end - head.start - 0.05), Math.max(0, st.limit - st.s0 - 0.06));
    head.end += nd;
    st.s0 += nd;
    clips.forEach((c) => { if (c.stut && c.stut.gid === st.gid) c.stut.s0 = st.s0; });
  }
  st.bpm = bi.bpm;
  if (!(st.note > 0)) st.note = 0.5;
  clips.forEach((c) => { if (c.stut && c.stut.gid === st.gid) { c.stut.bpm = st.bpm; c.stut.note = st.note; } });
  return rebuildStutter(st);
}

// makes the repeats again after a setting changed; returns the first new piece
function rebuildStutter(st) {
  const idxs = [];
  clips.forEach((c, i) => { if (c.stut && c.stut.gid === st.gid) idxs.push(i); });
  if (!idxs.length) return null;
  const first = idxs[0];
  const count = idxs.length;
  const base = clips[first];
  const tail = clips[first + count] && clips[first + count].stutTail === st.gid ? clips[first + count] : null;
  const room = (tail ? tail.end - 0.03 : st.limit) - st.s0;
  const len = stutterLength(st, room);
  const lastTrans = clips[first + count - 1].trans;
  const pieces = [];
  for (let k = 0; k < st.repeats; k++) pieces.push(copyPiece(base, st.s0, st.s0 + len, { stut: Object.assign({}, st) }));
  pieces[pieces.length - 1].trans = tail ? null : lastTrans;
  clips.splice(first, count, ...pieces);
  if (tail) tail.start = st.s0 + len;
  resetIncoming();
  return pieces[0];
}

// the picture on a Time tile (there is no shader to preview, so it shows the speed)
function drawTimeTile(cv, fx) {
  const g = cv.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, cv.height);
  grad.addColorStop(0, '#26262d');
  grad.addColorStop(1, '#16161a');
  g.fillStyle = grad;
  g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = '#f4f4f6';
  g.font = '600 ' + Math.round(Math.min(cv.height * 0.42, cv.width * 0.22)) + 'px Consolas, "Cascadia Mono", monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(fx.tag, cv.width / 2, cv.height / 2);
}

// which tab is lit in each panel, and which of the left panel's two views (settings or list) is showing
function syncTabs() {
  document.querySelectorAll('.tab').forEach((t) => {
    const mine = LEFT_TABS.includes(t.dataset.tab) ? activeLeft : activeRight;
    t.classList.toggle('active', t.dataset.tab === mine);
  });
  if (leftPanel) leftPanel.dataset.view = activeLeft;
}

// draws one tab's content into one panel body
// ---------- the Text tab: search + filter pills, then Intros / Text / Badges / Captions, as visual previews in a 2-column grid ----------
// the style families the text styles are grouped in (a style that is in none of them goes to the last group)
const TEXT_GROUPS = [
  { name: 'Bold & poster', ids: ['heavyblock', 'tallposter', 'skyscraper', 'stacked', 'widesquash', 'outlinetall', 'hotred', 'yellowtall', 'chunky', 'liveposter'] },
  { name: 'Neon & glow', ids: ['neon', 'retro', 'rainbowtext', 'bubbletext'] },
  { name: 'Editorial & script', ids: ['title', 'caption', 'box', 'magazine', 'cover', 'editorial', 'luxe', 'brush', 'wide', 'tallserif', 'goldscript', 'whisper'] },
  { name: 'Fun & utility', ids: ['meme', 'hand', 'type', 'terminal', 'pill', 'sticker'] }
];
// the word shown in a preview when the style has no sample text of its own
const SWATCH_WORDS = { title: 'Title', caption: 'Caption', box: 'On a box', neon: 'Neon', meme: 'MEME', hand: 'Hello', magazine: 'Vogue', cover: 'COVER', editorial: 'Editorial', luxe: 'Luxe', brush: 'Brush', retro: 'Retro', wide: 'WIDE', type: 'Typed' };
const textFilters = [{ id: 'all', name: 'All' }, { id: 'intros', name: 'Intros' }, { id: 'text', name: 'Text' }, { id: 'badges', name: 'Badges' }, { id: 'captions', name: 'Captions' }];
let textFilter = 'all';

function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return hex || 'transparent';
  const n = parseInt(m[1], 16);
  return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
}

// a small live sample of a text style: the same font, weight, colour, outline, glow, rainbow, box and shape
function swatchOfStyle(p) {
  const st = p.style;
  const raw = (p.sample || SWATCH_WORDS[p.id] || 'Abc').split('\n');
  const lines = raw.map((x) => (st.upper ? x.toUpperCase() : x));
  const longest = Math.max(...lines.map((x) => x.length));
  const sx = clamp(st.stretchX || 1, 0.5, 2);
  const sy = clamp(st.stretchY || 1, 0.5, 2.2);
  const lh = st.lineH || 1.1;
  const track = st.tracking || 0;
  let fs = lines.length > 1 ? 16 : longest <= 5 ? 28 : longest <= 8 ? 23 : longest <= 12 ? 18 : 14;
  fs = Math.min(fs, 54 / (lh * sy * lines.length));
  // how wide a letter is, as a share of the font size (wide display fonts are wider than narrow poster fonts)
  const wide = /Archivo Black|Dela Gothic|Bowlby|Unbounded|Monoton|Abril|Alfa Slab|Audiowide/i.test(st.font);
  const narrow = /Anton|Bebas|League Gothic|Staatliches|Oswald/i.test(st.font);
  const glyph = (wide ? 0.78 : narrow ? 0.46 : 0.6) * (st.bold ? 1.06 : 1);
  fs = Math.min(fs, 112 / (longest * (glyph * sx + track) + (st.bg ? 1.9 : 0)));
  const css = [];
  css.push('font-family:"' + st.font + '","Segoe UI",sans-serif');
  css.push('font-size:' + fs.toFixed(1) + 'px');
  css.push('font-weight:' + (st.bold ? 700 : 400));
  if (st.italic) css.push('font-style:italic');
  css.push('line-height:' + lh);
  if (track) css.push('letter-spacing:' + track + 'em');
  if (sx !== 1 || sy !== 1) css.push('transform:scale(' + sx + ',' + sy + ')');
  const fillA = st.fillAlpha === undefined ? 1 : st.fillAlpha;
  const shadows = [];
  if (st.rainbow) {
    css.push('background:linear-gradient(90deg,#ff3b3b,#ff9f1c,#ffe14d,#3be37a,#3b9bff,#8b5cf6,#ff3bd0)');
    css.push('-webkit-background-clip:text');
    css.push('background-clip:text');
    css.push('color:transparent');
  } else {
    css.push('color:' + (fillA < 1 ? hexA(st.color, fillA) : st.color));
  }
  if (st.stroke) {
    css.push('-webkit-text-stroke:' + Math.max(1, (st.strokeW || 0.1) * fs * 0.9).toFixed(1) + 'px ' + (st.strokeColor || '#000'));
    css.push('paint-order:stroke fill');
  }
  if (st.glow) { const g = st.rainbow ? '#ffffff' : (st.color || '#fff'); shadows.push('0 0 6px ' + g, '0 0 16px ' + hexA(g, 0.8)); }
  if (st.shadow) shadows.push('0 2px 6px rgba(0,0,0,' + (0.5 + 0.4 * (st.shadowAmt === undefined ? 0.6 : st.shadowAmt)).toFixed(2) + ')');
  if (shadows.length) css.push('text-shadow:' + shadows.join(','));
  if (st.bg) {
    const round = st.bgRound === undefined ? 0.12 : st.bgRound;
    css.push('background:' + hexA(st.bgColor, st.bgAlpha === undefined ? 1 : st.bgAlpha));
    css.push('padding:0.3em 0.75em');
    css.push('border-radius:' + (round >= 0.99 ? '999px' : (round * 0.9).toFixed(2) + 'em'));
    if (st.bgBorderW) css.push('border:1.5px solid ' + (st.bgBorderColor || '#fff'));
  }
  const view = h('div', 'sw-view');
  const t = h('span', 'sw-text');
  t.style.cssText = css.join(';');
  t.textContent = lines.join('\n');
  view.appendChild(t);
  return view;
}

// the intro templates are drawn as small still pictures of how they look
function swatchOfIntro(id) {
  const view = h('div', 'sw-view');
  const html = {
    slam: '<div class="isw isw-slam"><b>SLAM</b><i></i></div>',
    stack: '<div class="isw isw-stack"><b>MAKE</b><b>SOME</b><b>NOISE</b></div>',
    card: '<div class="isw isw-card"><b>THE NIGHT</b><em></em></div>',
    cinema: '<div class="isw isw-cinema"><u></u><b>A SHORT FILM</b><u></u></div>',
    name: '<div class="isw isw-name"><b>NAME</b><i></i><span>small line</span></div>',
    hot: '<div class="isw isw-hot"><b>HOT</b><b>OPEN</b></div>',
    cutout: '<div class="isw isw-cutout"><b>VIDEO</b></div>',
    curtain: '<div class="isw isw-curtain"><s></s><b>OPEN</b><s></s></div>',
    lower: '<div class="isw isw-lower"><div><b>Harper</b><i></i><span>Creator</span></div></div>'
  }[id] || '<div class="isw"></div>';
  view.innerHTML = html;
  return view;
}

function swatchOfCutout() {
  const view = h('div', 'sw-view');
  view.innerHTML = '<div class="isw isw-cutout"><b>ABC</b></div>';
  return view;
}

function swTile(view, name, onClick) {
  const b = h('button', 'sw-tile');
  b.appendChild(view);
  b.appendChild(h('span', 'sw-name', name));
  b.title = name;
  b.addEventListener('click', onClick);
  return b;
}

function renderTextTab(body) {
  const query = (libQueries.text || '').trim().toLowerCase();
  const matches = (name) => !query || name.toLowerCase().includes(query);

  // search + the filter pills
  const box = document.createElement('input');
  box.type = 'search';
  box.id = 'libSearch';
  box.className = 'lib-search';
  box.placeholder = 'Search styles';
  box.autocomplete = 'off';
  box.spellcheck = false;
  box.value = libQueries.text || '';
  let searchTimer = 0;
  box.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      libQueries.text = box.value;
      const pos = box.selectionStart;
      renderLibrary();
      const again = document.getElementById('libSearch');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { /* not a text box */ } }
    }, 120);
  });
  body.appendChild(box);
  const pills = h('div', 'chips tx-pills');
  textFilters.forEach((f) => {
    const c = h('button', 'chip' + (f.id === textFilter ? ' active' : ''), f.name);
    c.addEventListener('click', () => { textFilter = f.id; renderLibrary(); });
    pills.appendChild(c);
  });
  body.appendChild(pills);

  const show = (section) => textFilter === 'all' || textFilter === section;
  let anything = false;
  const section = (title, tiles, sub) => {
    if (!tiles.length) return;
    anything = true;
    body.appendChild(h('div', sub ? 'tx-sub' : 'tx-head', title));
    const grid = h('div', 'sw-grid');
    tiles.forEach((t) => grid.appendChild(t));
    body.appendChild(grid);
  };

  // 1. Intros
  if (show('intros')) {
    section('Intros', INTRO_TEMPLATES.filter((tpl) => matches(tpl.name)).map((tpl) => swTile(swatchOfIntro(tpl.id), tpl.name, () => openIntro(tpl))));
  }

  // 2. Text, in style families
  if (show('text')) {
    const textPresets = TEXT_PRESETS.filter((p) => !p.badge);
    const used = new Set();
    let first = true;
    TEXT_GROUPS.forEach((g, gi) => {
      const ids = g.ids.slice();
      if (gi === TEXT_GROUPS.length - 1) textPresets.forEach((p) => { if (!TEXT_GROUPS.some((x) => x.ids.includes(p.id))) ids.push(p.id); });
      const tiles = ids.map((id) => textPresets.find((p) => p.id === id)).filter((p) => p && !used.has(p.id) && matches(p.name))
        .map((p) => { used.add(p.id); return swTile(swatchOfStyle(p), p.name, () => addTextLayer(p.id)); });
      if (tiles.length && first) { body.appendChild(h('div', 'tx-head', 'Text')); first = false; anything = true; }
      if (tiles.length) {
        body.appendChild(h('div', 'tx-sub', g.name));
        const grid = h('div', 'sw-grid');
        tiles.forEach((t) => grid.appendChild(t));
        body.appendChild(grid);
      }
    });
  }

  // 3. Badges, with the cutout card next to them
  if (show('badges')) {
    const tiles = BADGE_PRESETS.filter((p) => matches(p.name)).map((p) => swTile(swatchOfStyle(p), p.name, () => addTextLayer(p.id)));
    if (matches('Add cutout card')) tiles.push(swTile(swatchOfCutout(), 'Add cutout card', addCutoutLayer));
    section('Badges & cutout card', tiles);
  }

  // 4. Captions: its own block at the bottom
  if (show('captions') && !query) {
    anything = true;
    if (textFilter === 'all') body.appendChild(h('hr', 'tx-divider'));
    body.appendChild(h('div', 'tx-head', 'Captions'));
    const mk = h('button', 'btn btn-primary', 'Make captions');
    mk.addEventListener('click', () => { if (typeof LineEditor !== 'undefined') LineEditor.open('captions'); });
    body.appendChild(mk);
    const ld = h('button', 'btn btn-secondary', 'Load .srt / .vtt');
    ld.addEventListener('click', () => srtInput.click());
    body.appendChild(ld);
  }
  if (!anything) body.appendChild(h('div', 'insp-note', 'Nothing matches.'));
}

function renderTab(activeTab, libraryBody) {
  libraryBody.replaceChildren();

  // Auto edit lives in its own file (auto.js)
  if (activeTab === 'auto') {
    if (typeof renderAutoTab === 'function') renderAutoTab(libraryBody);
    return;
  }

  if (activeTab === 'text') { renderTextTab(libraryBody); return; }

  if (activeTab === 'overlay') {
    // the title, and on the same line (far right) a switch like the one for light and dark mode on a phone:
    // ON = the picture or video goes in front of your video, OFF = it goes behind it
    const head = h('div', 'ov-head');
    head.appendChild(h('div', 'insp-title', 'Pictures and videos'));
    const ctl = h('div', 'ov-ctl');
    const word = h('span', 'ov-state');
    const sw = h('button', 'ios-switch');
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.appendChild(h('span', 'ios-knob'));
    const sync = () => {
      const on = !overlayBelow;
      sw.setAttribute('aria-checked', on ? 'true' : 'false');
      sw.dataset.state = on ? 'on' : 'off';
      sw.title = on ? 'On: the picture or video goes in front of your video' : 'Off: the picture or video goes behind your video';
      word.textContent = on ? 'In front' : 'Behind';
    };
    sw.addEventListener('click', () => { overlayBelow = !overlayBelow; sync(); });
    sync();
    ctl.appendChild(word);
    ctl.appendChild(sw);
    head.appendChild(ctl);
    libraryBody.appendChild(head);
    const a = h('button', 'btn btn-primary ov-add', 'Add picture or video');
    a.addEventListener('click', () => { pendingLayerBelow = overlayBelow; layerInput.click(); });
    libraryBody.appendChild(a);
    libraryBody.appendChild(h('div', 'insp-title ov-title', 'AR stickers'));
    libraryBody.appendChild(h('div', 'insp-hint', 'Wings, a halo, a crown... that follow a person in your video. The first time, the video is analysed to find the person (about as long as the video itself).'));
    const stickerGrid = h('div', 'sticker-grid');
    AR_STICKERS.forEach((st) => {
      const b3 = h('button', 'sticker-btn');
      b3.title = st.name;
      const img = document.createElement('img');
      img.src = stickerUrl(st);
      img.alt = st.name;
      b3.appendChild(img);
      b3.appendChild(h('span', 'sticker-name', st.name));
      b3.addEventListener('click', () => addSticker(st));
      stickerGrid.appendChild(b3);
    });
    libraryBody.appendChild(stickerGrid);
    return;
  }

  if (activeTab === 'audio') {
    // 1. the one upload button
    const b = h('button', 'btn btn-primary', 'Add audio file');
    b.addEventListener('click', () => audioInput.click());
    libraryBody.appendChild(b);
    // 2. audio filters: compact cards. Click one to put it at the white line; its settings (intensity, length, fade) show once it is selected.
    libraryBody.appendChild(h('div', 'insp-title ov-title', 'Audio filters'));
    const fxGrid = h('div', 'fx-grid');
    AUDIO_FX.filter((f) => f.id !== 'none').forEach((f) => {
      const card = h('button', 'fx-card');
      card.type = 'button';
      card.title = 'Add ' + f.name + ' at the white line';
      card.appendChild(h('span', '', f.name));
      card.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>');
      card.addEventListener('click', () => addSfx(f.id));
      fxGrid.appendChild(card);
    });
    libraryBody.appendChild(fxGrid);
    // 3. sound effects (short hit sounds)
    libraryBody.appendChild(h('div', 'insp-title ov-title', 'Sound effects'));
    const sndGrid = h('div', 'snd-grid');
    SFX.LIST.forEach((d) => sndGrid.appendChild(waveTile(d.id, d.name, false)));
    userSounds.forEach((u) => sndGrid.appendChild(waveTile(u.id, u.name, true)));
    libraryBody.appendChild(sndGrid);
    libraryBody.appendChild(h('div', 'insp-title ov-title', 'Bundles'));
    libraryBody.appendChild(h('div', 'insp-hint', 'A visual and its sound together, added at the white line in one click.'));
    const bundles = h('div', 'intro-list');
    SOUND_BUNDLES.forEach((bd) => {
      const b3 = h('button', 'intro-btn');
      b3.appendChild(h('span', 'intro-name', bd.name));
      b3.appendChild(h('span', 'intro-blurb', bd.blurb));
      b3.addEventListener('click', () => runBundle(bd));
      bundles.appendChild(b3);
    });
    libraryBody.appendChild(bundles);
    libraryBody.appendChild(h('div', 'insp-title ov-title', 'Beats'));
    libraryBody.appendChild(h('div', 'insp-hint', 'Finds the beat of a piece of music and puts a marker on it. Then blocks you drag snap to the beat, so cuts, flashes and sounds land exactly on it.'));
    const srcs = beatSources();
    if (!srcs.length) {
      libraryBody.appendChild(h('div', 'insp-note', 'Add some music or a video first.'));
    } else {
      if (!srcs.some((x) => x.key === beatSource)) beatSource = srcs[0].key;
      libraryBody.appendChild(libSelect('Listen to', srcs.map((x) => ({ id: x.key, name: x.name })), beatSource, (v) => { beatSource = v; }));
      libraryBody.appendChild(libSelect('Marker on', [{ id: '1', name: 'Every beat' }, { id: '2', name: 'Every 2nd beat' }, { id: '4', name: 'Every 4th beat (a bar)' }], String(beatEvery), (v) => { beatEvery = Number(v); }));
      const fb = h('button', 'btn btn-secondary', beatBusy ? 'Detecting...' : 'Detect beats');
      fb.disabled = beatBusy;
      fb.addEventListener('click', findBeats);
      libraryBody.appendChild(fb);
      if (markers.some((m) => m.kind === 'beat')) {
        const cb = h('button', 'btn btn-ghost', 'Clear beats');
        cb.addEventListener('click', clearBeatMarkers);
        libraryBody.appendChild(cb);
      }
      if (beatNote) libraryBody.appendChild(h('div', 'insp-note', beatNote));
    }
    return;
  }

  // Effects, Filters and Transitions: a search box on top (it looks through every effect by name)
  let list = LIBRARY[activeTab];
  if (activeTab === 'effect') list = TIME_FX.concat(CAMERA_FX, list.slice().sort((a, b) => groupIndex(a.group) - groupIndex(b.group)));
  if (activeTab === 'effect' || activeTab === 'filter' || activeTab === 'transition') {
    const box = document.createElement('input');
    box.type = 'search';
    box.id = 'libSearch';
    box.className = 'lib-search';
    box.placeholder = 'Search ' + (activeTab === 'effect' ? 'effects' : activeTab === 'filter' ? 'filters' : 'transitions');
    box.autocomplete = 'off';
    box.spellcheck = false;
    box.value = libQueries[activeTab] || '';
    let searchTimer = 0;
    box.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        libQueries[activeTab] = box.value;
        const pos = box.selectionStart;
        renderLibrary();
        const again = document.getElementById('libSearch');
        if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { /* not a text box */ } }
      }, 140);
    });
    libraryBody.appendChild(box);
    const query = (libQueries[activeTab] || '').trim().toLowerCase();
    if (query) list = list.filter((fx) => fx.name.toLowerCase().includes(query));
    if (!list.length) libraryBody.appendChild(h('div', 'insp-note', 'Nothing matches.'));
  }

  // one tile per effect: a small preview of YOUR video with that effect on it, and its name
  const grid = h('div', 'tile-grid' + (canvas.height > canvas.width ? ' portrait' : ''));
  list.forEach((fx) => {
    const tile = h('button', 'tile');
    const cv = document.createElement('canvas');
    cv.className = 'thumb';
    cv.width = 120;
    cv.height = Math.max(40, Math.round((120 * canvas.height) / canvas.width));
    tile.appendChild(cv);
    tile.appendChild(h('span', 'tile-name', fx.name));
    tile.addEventListener('click', () => {
      if (fx.stutter) addStutter();
      else if (fx.hold) addHold();
      else if (fx.camera) addFollow();
      else if (fx.time) addTimeEffect(fx);
      else if (activeTab === 'transition') applyTransition(fx.id);
      else addItem(activeTab, fx.id);
    });
    grid.appendChild(tile);
    if (fx.time || fx.camera || fx.hold) drawTimeTile(cv, fx);
    else thumbTiles.push({ fx, cv });
  });
  libraryBody.appendChild(grid);

  if (activeTab === 'transition') {
    libraryBody.appendChild(h('div', 'insp-hint', 'Click a transition to put it on the selected cut (or the cut nearest to the white line). Split a clip first if you only have one. The two clips blend into each other.'));
  } else {
    libraryBody.appendChild(h('div', 'insp-hint', 'Click to add it at the white line. You can add the same one as many times as you want.' + (activeTab === 'effect' ? ' Slow-mo and Timelapse change the speed of the next 2 seconds of the clip. Stutter repeats a short moment. Change them in Settings.' : '')));
  }
}

// the left panel (overlay / audio / clips; Settings is drawn by renderInspector)
function renderLeft() {
  if (activeLeft === 'settings') leftBody.replaceChildren();
  else renderTab(activeLeft, leftBody);
}

// both panels
function renderLibrary() {
  if (playing) mark('library redraw');
  thumbTiles = [];
  renderTab(activeRight, libraryBody);
  renderLeft();
  syncTabs();
  drawThumbs();
}

// draws every preview tile: the current frame of your video with that one effect applied
// (a transition tile shows your frame half-way into a plain grey picture).
// The tiles are small, so the canvas is made small while they are drawn (much cheaper), then put back.
function drawThumbs() {
  skipLayers = true;
  const bgSave = frameBg;
  frameBg = null;
  try { drawThumbsInner(); } finally { skipLayers = false; frameBg = bgSave; }
}

function drawThumbsInner() {
  if (!thumbTiles.length) return;
  // Drawing all the tiles resizes the picture and draws every effect once. That takes a moment, so it must
  // never happen while the video plays (it used to, when the Effects tab was open).
  if (playing) { mark('tile previews skipped'); return; }
  mark('tile previews');
  const ready = !!gl && clips.length > 0 && !exporting && video.readyState >= 2 && !!video.videoWidth;
  if (!ready) {
    thumbTiles.forEach(({ cv }) => {
      const c2 = cv.getContext('2d');
      if (!c2) return;
      c2.fillStyle = '#18181c';
      c2.fillRect(0, 0, cv.width, cv.height);
    });
    return;
  }

  const prevW = canvas.width;
  const prevH = canvas.height;
  canvas.width = 160;
  canvas.height = Math.max(2, Math.round((160 * prevH) / prevW));
  try {
    const vw = viewOf(clips[curIdx], video);
    thumbTiles.forEach(({ fx, cv }) => {
      const c2 = cv.getContext('2d');
      if (!c2) return;
      if (fx.kind === 'transition') {
        renderFrame([], { type: fx.id, p: 0.5, tex: thumbBTex }, vw, null);
      } else {
        const amount = fx.kind === 'filter' ? 1 : 0.8;
        const time = fx.thumbTime !== undefined ? fx.thumbTime : 0.4;
        renderFrame([{ fx: fx.id, amount, time, len: 1, dir: 1 }], null, vw, null);
      }
      c2.drawImage(canvas, 0, 0, cv.width, cv.height);
    });
  } finally {
    canvas.width = prevW;
    canvas.height = prevH;
    dirty = true; // the big preview was used for the tiles, so draw the real picture back
  }
}

// after you jump to another moment, refresh the tiles (a moment later, so dragging stays smooth)
function scheduleThumbs() {
  if (!thumbTiles.length || exporting || playing) return;
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(drawThumbs, 250);
}

document.querySelectorAll('.tab').forEach((t) => {
  t.addEventListener('click', () => {
    if (LEFT_TABS.includes(t.dataset.tab)) { activeLeft = t.dataset.tab; renderLeft(); syncTabs(); }
    else {
      activeRight = t.dataset.tab; renderLibrary();
      if (!sides.left.open) { sides.left.open = true; applySides(true); }      // the tab bar stays on top when the panel is folded: choosing a tab opens it
    }
  });
});

function addItem(kind, fxId) {
  if (!clips.length || exporting) return toast('Open a video first');
  checkpoint();
  const d = DEFAULTS[kind];
  const total = totalDur();
  let start = timelineTime();
  let end = start + d.dur;
  if (end > total) { end = total; start = Math.max(0, total - d.dur); }
  const it = { kind, fx: fxId, start, end, amount: d.amount };
  const own = SHADERS[fxId] && SHADERS[fxId].defaults;     // an effect can start with its own fades (see "defaults" in effects.js)
  if (own) Object.assign(it, own);
  items.push(it);
  select('item', it);
  return it;
}

function addSfx(fxId) {
  if (!clips.length || exporting) return toast('Open a video first');
  checkpoint();
  const total = totalDur();
  const dur = Math.min(3, total);
  let start = timelineTime();
  let end = start + dur;
  if (end > total) { end = total; start = Math.max(0, total - dur); }
  const x = { fx: fxId, start, end, amount: 1, fadeIn: 0.3, fadeOut: 0.3 };
  sfx.push(x);
  select('sfx', x);
}

function applyTransition(type) {
  if (!clips.length || exporting) return toast('Open a video first');
  if (clips.length < 2) return toast('Split the clip first. A transition goes on the cut between two clips.');
  let c = null;
  if (sel && sel.type === 'cut') {
    c = sel.ref;
  } else {
    // the cut closest to the white line
    const tt = timelineTime();
    const starts = clipStarts();
    let best = 1e9;
    for (let i = 0; i < clips.length - 1; i++) {
      const sp = transSpan(i);
      const centre = (sp.start + sp.end) / 2;
      if (Math.abs(centre - tt) < best) { best = Math.abs(centre - tt); c = clips[i]; }
    }
  }
  checkpoint();
  c.trans = newTrans(c.trans, type);
  select('cut', c);
}

// ---------- audio overlays ----------
function addAudioFile(file) {
  if (exporting) return;
  if (!file || !file.type.startsWith('audio/')) return toast('That file is not audio');
  if (!clips.length) return toast('Open a video first');

  let path = null;
  try { path = window.arsis.getPathForFile(file) || null; } catch (e) { path = null; }
  if (!path) return toast(window.arsis ? 'Could not find that file on your disk, so it cannot be exported' : 'Audio overlays need the desktop app (run npm start). A browser cannot give the app the file location.');

  const el = new Audio();
  el.preload = 'auto';
  el.src = URL.createObjectURL(file);
  el.addEventListener('loadedmetadata', () => {
    if (!isFinite(el.duration)) return toast('Could not read the length of that audio');
    checkpoint();
    const a = {
      id: ++audioSeq, name: file.name, path, file, el, slot: makeSlot(el),
      duration: el.duration, srcStart: 0, srcEnd: el.duration,
      start: timelineTime(), volume: 1, fade: 0, fadeIn: 0, fadeOut: 0, mute: false, pitch: 0, bass: 0, treble: 0, afx: 'none'
    };
    audioReg.set(a.id, a);
    audios.push(a);
    select('audio', a);
  }, { once: true });
}

const layerInput = $('layerInput') || (() => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*,video/*'; i.hidden = true; document.body.appendChild(i); return i; })();
const srtInput = $('srtInput') || (() => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.srt,.vtt,text/plain'; i.hidden = true; document.body.appendChild(i); return i; })();
layerInput.addEventListener('change', () => {
  const f = layerInput.files[0];
  layerInput.value = '';
  if (f) addLayerFromFile(f, pendingLayerBelow);
});
srtInput.addEventListener('change', async () => {
  const f = srtInput.files[0];
  srtInput.value = '';
  if (!f) return;
  const cues = parseSubtitles(await f.text());
  if (!cues.length) return toast('No captions found');
  if (typeof LineEditor !== 'undefined') {
    const tt = totalDur();
    LineEditor.open('captions', cues.filter((c) => !tt || c.start < tt).map((c) => ({ id: 0, start: Math.max(0, c.start), end: tt ? Math.min(tt, Math.max(c.end, c.start + 0.3)) : c.end, text: c.text, layer: null, orig: c.text })));
  } else addCaptionLayers(cues);
});

audioInput.addEventListener('change', () => {
  addAudioFile(audioInput.files[0]);
  audioInput.value = '';
});

// the fade at the start and at the end of an audio file (older files only have one number, "fade", for both)
const ovFadeIn = (a) => (a.fadeIn !== undefined ? a.fadeIn : a.fade) || 0;
const ovFadeOut = (a) => (a.fadeOut !== undefined ? a.fadeOut : a.fade) || 0;

// keeps the audio overlays in step with the white line while the video plays
function syncAudio(tt, playing) {
  audios.forEach((a) => {
    const len = audioLen(a);
    const inside = playing && tt >= a.start && tt < a.start + len;
    if (inside) {
      const want = a.srcStart + (tt - a.start);
      if (a.el.paused) {
        a.el.currentTime = want;
        a.el.play().catch(() => {});
      } else if (Math.abs(a.el.currentTime - want) > 0.2) {
        a.el.currentTime = want;
      }
      let g = a.mute ? 0 : a.volume;
      const fi = ovFadeIn(a);
      const fo = ovFadeOut(a);
      if (fi > 0) g *= Math.min(1, (tt - a.start) / fi);
      if (fo > 0) g *= Math.min(1, (a.start + len - tt) / fo);
      g = clamp(g, 0, 2);
      if (a.slot) a.slot.gain.gain.value = g;
      else a.el.volume = clamp(g, 0, 1);
    } else if (!a.el.paused) {
      a.el.pause();
    }
  });
}

// ---------- your videos (the media list) ----------
function drawCover(ctx2, src, dw, dh) {
  const sc = Math.max(dw / src.width, dh / src.height);
  const w2 = src.width * sc;
  const h2 = src.height * sc;
  ctx2.drawImage(src, (dw - w2) / 2, (dh - h2) / 2, w2, h2);
}

function fmtDur(sec) {
  const m = Math.floor(sec / 60);
  return m + ':' + String(Math.floor(sec % 60)).padStart(2, '0');
}

function renderMedia() {
  mediaStrip.replaceChildren();
  mediaCount.textContent = media.length
    ? media.length + (media.length === 1 ? ' video' : ' videos') + ', click one to add it'
    : 'no videos yet';
  if (!media.length) {
    mediaStrip.appendChild(h('div', 'media-empty', 'Add videos with the button at the top, or drop them here.'));
    return;
  }
  media.forEach((m) => {
    const card = h('div', 'media-card');
    card.title = m.name + ' (' + m.width + 'x' + m.height + '). Click to add it to the end of the timeline.';
    const cv = document.createElement('canvas');
    cv.className = 'media-thumb';
    cv.width = 192;
    cv.height = 104;
    const c2 = cv.getContext('2d');
    if (c2) {
      c2.fillStyle = '#000';
      c2.fillRect(0, 0, cv.width, cv.height);
      if (m.thumb) drawCover(c2, m.thumb, cv.width, cv.height);
    }
    const rm = h('button', 'media-remove', '\u00d7');
    rm.title = 'Remove from the list';
    rm.addEventListener('click', (e) => { e.stopPropagation(); removeMedia(m); });
    card.appendChild(cv);
    card.appendChild(rm);
    card.appendChild(h('span', 'media-name', m.name));
    card.appendChild(h('span', 'media-dur', fmtDur(m.duration)));
    card.addEventListener('click', () => addClipFromMedia(m));
    mediaStrip.appendChild(card);
  });
}

function removeMedia(m) {
  if (clips.some((c) => c.mid === m.id)) return toast('That video is used on the timeline. Delete its clips first.');
  media.splice(media.indexOf(m), 1);
  mediaById.delete(m.id);
  URL.revokeObjectURL(m.url);
  renderMedia();
  fileName.textContent = media.length ? media.length + (media.length === 1 ? ' video' : ' videos') : 'No video loaded';
  fileName.title = media.length === 1 ? media[0].name : '';
}

// reads a video file: its length, its size and a small picture for the list
async function readMedia(file) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.playsInline = true;
  v.src = url;
  await new Promise((resolve, reject) => {
    v.addEventListener('loadedmetadata', resolve, { once: true });
    v.addEventListener('error', () => reject(new Error('cannot play')), { once: true });
  });
  let path = null;
  try { path = (window.arsis && window.arsis.getPathForFile(file)) || null; } catch (e) { path = null; }
  const m = {
    id: ++mediaSeq, name: file.name, url, path, file,
    duration: v.duration, width: v.videoWidth, height: v.videoHeight, thumb: null
  };
  try {
    v.currentTime = Math.min(1, v.duration * 0.1);
    await new Promise((resolve) => {
      v.addEventListener('seeked', resolve, { once: true });
      setTimeout(resolve, 3000);
    });
    const tc = document.createElement('canvas');
    tc.width = 192;
    tc.height = Math.max(2, Math.round((192 * m.height) / m.width));
    tc.getContext('2d').drawImage(v, 0, 0, tc.width, tc.height);
    m.thumb = tc;
  } catch (e) { /* no picture, the card stays black */ }
  v.removeAttribute('src');
  v.load();
  return m;
}

async function importFiles(files) {
  if (exporting) return;
  const vids2 = files.filter((f) => f.type.startsWith('video/'));
  files.filter((f) => f.type.startsWith('audio/')).forEach(addAudioFile);
  if (!vids2.length) {
    if (!files.some((f) => f.type.startsWith('audio/'))) toast('Those files are not videos');
    return;
  }
  for (const f of vids2) {
    try {
      const m = await readMedia(f);
      media.push(m);
      mediaById.set(m.id, m);
      renderMedia();
      if (!clips.length) addClipFromMedia(m);   // the first video goes straight on the timeline
    } catch (e) {
      toast('Could not open ' + f.name + '. This browser cannot play that format.');
    }
  }
  fileName.textContent = media.length === 1 ? media[0].name : media.length + ' videos';
  fileName.title = media.length === 1 ? media[0].name : '';
}

// put a video on the timeline (at the end)
function addClipFromMedia(m) {
  if (exporting) return;
  const wasEmpty = clips.length === 0;
  if (!wasEmpty) checkpoint();
  const c = newClip(m);
  clips.push(c);
  if (wasEmpty) {
    curIdx = 0;
    fitSeconds = Math.max(8, durOf(c));
    undoStack.length = 0;
    redoStack.length = 0;
    ratio = 'original';                 // the first video sets the canvas: it starts in the video's own shape
    ratioSelect.value = ratio;
    if (c.fitAuto) c.fit = autoFit(mediaOf(c));
    applyCanvasSize();
    updateScale();
    enterClip(0);
    emptyMsg.hidden = true;
  } else {
    seekTimeline(startOf(clips.length - 1));
  }
  select('clip', c);
  renderLibrary();
}

// events from both players (only the one that is currently playing the clip matters for the buttons)
vids.forEach((el) => {
  el.addEventListener('seeked', () => { if (el === video) mark('video seeked'); dirty = true; scheduleThumbs(); });
  el.addEventListener('loadeddata', () => { dirty = true; if (el === video) renderLibrary(); });
  el.addEventListener('play', () => { if (el === video) setPlayUI(true); });
  el.addEventListener('pause', () => {
    if (el !== video) return;
    // the browser also "pauses" a player when it reaches the end of its video file. While the timeline
    // is playing and another clip follows, that is not a real pause: advancePlayback() swaps to the next clip.
    if (playing && video.ended && curIdx < clips.length - 1) return;
    playing = false;
    setPlayUI(false);
    setSfxLevels({});
    layerRt.forEach((rt) => { if (rt.el && !rt.el.paused) rt.el.pause(); });
    other.pause();
    incomingOn = false;
    syncAudio(timelineTime(), false);
    syncSounds(0, false);
    dirty = true;
    scheduleThumbs();
  });
  el.addEventListener('ended', () => { if (el === video && !playing) setPlayUI(false); });
});

openBtn.addEventListener('click', () => fileInput.click());
{
  // the Media section can be folded away, and has its own Add button
  const mb = $('mediaBar');
  const mt = $('mediaToggle');
  const ma = $('mediaAddBtn');
  if (mt && mb) mt.addEventListener('click', () => mb.classList.toggle('collapsed'));
  if (ma) ma.addEventListener('click', () => fileInput.click());
}
fileInput.addEventListener('change', () => { importFiles(Array.from(fileInput.files)); fileInput.value = ''; });

window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  importFiles(Array.from(e.dataTransfer.files));
});

window.addEventListener('resize', () => {
  if (!clips.length) return;
  updateScale();
  renderTimeline();
});
zoomSlider.addEventListener('input', () => {
  paintRange(zoomSlider);
  if (!clips.length) return;
  updateScale();
  renderTimeline();
});

// ---------- canvas shape ----------
RATIOS.forEach((r) => {
  const op = document.createElement('option');
  op.value = r.id;
  op.textContent = r.name;
  ratioSelect.appendChild(op);
});
ratioSelect.value = ratio;
ratioSelect.addEventListener('change', () => {
  checkpoint();
  ratio = ratioSelect.value;
  clips.forEach((c) => { if (c.fitAuto) c.fit = autoFit(mediaOf(c)); });
  applyCanvasSize();
  renderTimeline();
  renderInspector();
  renderLibrary();
});

// ---------- play, pause ----------
function togglePlay() {
  if (!clips.length || exporting) return;
  if (!playing) {
    if (timelineTime() >= totalDur() - 0.05) seekTimeline(0);
    clearTimeout(thumbTimer);   // a tile redraw that was waiting must not start during playback
    playing = true;
    video.play().catch(() => { playing = false; setPlayUI(false); });
  } else {
    playing = false;
    video.pause();
  }
}
playBtn.addEventListener('click', togglePlay);

// ---------- split + delete ----------
function splitAtPlayhead() {
  if (!clips.length || exporting) return;
  const c = clips[curIdx];
  const t = video.currentTime;
  if (tauOfSrc(c, t) < MIN_LEN || durOf(c) - tauOfSrc(c, t) < MIN_LEN) return; // too close to an edge

  checkpoint();
  const right = Object.assign({}, c, { start: t });
  if (c.layout) {
    // the layout stays with the first half; its cells stop where the clip is cut
    const cut = timelineTime();
    (c.layout.cells || []).forEach((id) => { const L = layers.find((x) => x.id === id); if (L) L.end = Math.min(L.end, cut); });
    right.layout = null;
    right.bgMode = c.bgMode;
  }
  c.end = t;
  c.trans = null;
  clips.splice(curIdx + 1, 0, right);
  curIdx += 1;
  resetIncoming();
  select('clip', right);
}

function deleteSelected() {
  if (!sel || exporting) return;
  const { type, ref } = sel;
  if (type === 'clip' && clips.length < 2) return toast('You need at least one clip');
  checkpoint();

  if (type === 'clip') {
    removeLayoutCells(ref);
    const i = clips.indexOf(ref);
    const wasCurrent = i === curIdx;
    clips.splice(i, 1);
    if (i < curIdx) curIdx -= 1;
    curIdx = clamp(curIdx, 0, clips.length - 1);
    resetIncoming();
    if (wasCurrent) {
      enterClip(curIdx);
      video.currentTime = clips[curIdx].start;
    }
    sel = null;
  } else if (type === 'item') {
    items.splice(items.indexOf(ref), 1);
    sel = null;
  } else if (type === 'layer') {
    const rt = layerRt.get(ref.id);
    if (rt && rt.el) rt.el.pause();
    layers.splice(layers.indexOf(ref), 1);
    sel = null;
  } else if (type === 'sfx') {
    sfx.splice(sfx.indexOf(ref), 1);
    sel = null;
  } else if (type === 'sound') {
    sounds.splice(sounds.indexOf(ref), 1);
    sel = null;
  } else if (type === 'marker') {
    markers.splice(markers.indexOf(ref), 1);
    sel = null;
  } else if (type === 'audio') {
    ref.el.pause();
    audios.splice(audios.indexOf(ref), 1);
    sel = null;
  } else if (type === 'cut') {
    ref.trans = null;
  }
  renderTimeline();
  renderInspector();
  syncButtons();
}

splitBtn.addEventListener('click', splitAtPlayhead);
deleteBtn.addEventListener('click', deleteSelected);

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'TEXTAREA' || (e.target.tagName === 'INPUT' && (e.target.type === 'text' || e.target.type === 'color'))) return;
  if (e.altKey && (e.code === 'ArrowLeft' || e.code === 'ArrowRight') && sel && sel.type === 'clip') {
    e.preventDefault();
    const i0 = clips.indexOf(sel.ref);
    moveClip(i0, i0 + (e.code === 'ArrowLeft' ? -1 : 1));
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.altKey) {
    if (e.code === 'KeyP' && e.shiftKey) {
      e.preventDefault();
      perfEl.hidden = !perfEl.hidden;
      hitches.length = 0;
      showPerf();
    } else if (e.code === 'KeyV' && e.shiftKey) {
      e.preventDefault();
      runVisionTest();
    } else if (e.code === 'KeyB') {
      e.preventDefault();
      const sd = e.shiftKey ? sides.right : sides.left;
      sd.open = !sd.open;
      applySides(true);
    } else if (e.code === 'KeyZ' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (e.code === 'KeyY' || (e.code === 'KeyZ' && e.shiftKey)) { e.preventDefault(); redo(); }
    return;
  }
  if (e.altKey) return;
  if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
    e.preventDefault();
    togglePlay();
  } else if (e.code === 'KeyS') {
    splitAtPlayhead();
  } else if (e.code === 'KeyM') {
    addMarkerHere();
  } else if (e.code === 'KeyN') {
    setSnap(!snapOn);
  } else if (e.code === 'BracketLeft') {
    gotoMarker(-1);
  } else if (e.code === 'BracketRight') {
    gotoMarker(1);
  } else if (e.code === 'Delete' || e.code === 'Backspace') {
    deleteSelected();
  }
});

// ---------- the bar between the player and the timeline ----------
const DEFAULT_PLAYER_PCT = 60;
function setPlayerPct(p) {
  const v = clamp(p, 30, 78);
  centerCol.style.setProperty('--player-pct', v + '%');
  dirty = true;
}
splitter.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  splitter.classList.add('dragging');
  const rect = centerCol.getBoundingClientRect();
  const move = (ev) => setPlayerPct(((ev.clientY - rect.top) / rect.height) * 100);
  const up = () => {
    splitter.classList.remove('dragging');
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
});
splitter.addEventListener('dblclick', () => setPlayerPct(DEFAULT_PLAYER_PCT));

// ---------- vision check (Ctrl+Shift+V): does the AI engine work on this computer? ----------
let visionBusy = false;
async function runVisionTest() {
  if (visionBusy) return;
  if (!clips.length) return toast('Open a video first, then press Ctrl+Shift+V');
  visionBusy = true;
  if (playing) togglePlay();
  showOverlay('Vision check', 'Loading the engine and the models... the first time this can take a few seconds.', 'error');
  try {
    const r = await Vision.selftest(video);
    showOverlay(r.ok ? 'Vision check: all good' : 'Vision check: problem found', r.lines.join('\n'), 'error');
  } catch (e) {
    showOverlay('Vision check: problem found', String(e && e.message ? e.message : e), 'error');
  }
  visionBusy = false;
}

// ---------- side panels: drag the edge to change the width, fold them away, remembered next time ----------
const SIDE_MIN = 250;
const SIDE_MAX = 480;
const SIDE_DEFAULT = 316;
const CENTER_MIN = 460;      // the player and timeline never get narrower than this
const workspaceEl = $('workspace');
const sides = {
  left: { w: SIDE_DEFAULT, open: true, btn: $('toggleLeft'), bar: $('resizeLeft') },
  right: { w: SIDE_DEFAULT, open: true, btn: $('toggleRight'), bar: $('resizeRight') }
};
try {
  const saved = JSON.parse(localStorage.getItem('arsis.panels') || 'null');
  if (saved) ['left', 'right'].forEach((k) => {
    if (saved[k]) { sides[k].w = clamp(Number(saved[k].w) || SIDE_DEFAULT, SIDE_MIN, SIDE_MAX); sides[k].open = saved[k].open !== false; }
  });
} catch (e) { /* no saved layout: use the defaults */ }

function applySides(animate) {
  workspaceEl.classList.toggle('no-anim', !animate);
  ['left', 'right'].forEach((k) => {
    const sd = sides[k];
    workspaceEl.style.setProperty(k === 'left' ? '--lw' : '--rw', (sd.open ? sd.w : 0) + 'px');
    workspaceEl.style.setProperty(k === 'left' ? '--lwf' : '--rwf', sd.w + 'px');   // the width the content keeps while the panel slides shut
    workspaceEl.classList.toggle(k + '-closed', !sd.open);
    sd.btn.classList.toggle('on', sd.open);
    sd.btn.setAttribute('aria-pressed', sd.open ? 'true' : 'false');
  });
  try {
    localStorage.setItem('arsis.panels', JSON.stringify({ left: { w: sides.left.w, open: sides.left.open }, right: { w: sides.right.w, open: sides.right.open } }));
  } catch (e) { /* storage not available: fine */ }
}
// the timeline has to be re-measured whenever the centre changes size
let sideResizeQueued = false;
new ResizeObserver(() => {
  if (sideResizeQueued) return;
  sideResizeQueued = true;
  requestAnimationFrame(() => { sideResizeQueued = false; window.dispatchEvent(new Event('resize')); });
}).observe(centerCol);

['left', 'right'].forEach((k) => {
  const sd = sides[k];
  const other = sides[k === 'left' ? 'right' : 'left'];
  const flip = () => { sd.open = !sd.open; applySides(true); };

  // One drag routine for both handles on a panel's edge:
  //  - the grip: press and let go = fold / unfold the panel; press and move = change the width
  //  - the thin edge line: a press there is always a drag
  function beginResize(e, el, clickAction) {
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    const rect = workspaceEl.getBoundingClientRect();
    const startX = e.clientX;
    const edgeNow = k === 'left' ? rect.left + (sd.open ? sd.w : 0) : rect.right - (sd.open ? sd.w : 0);
    const grab = clickAction ? e.clientX - edgeNow : 0;      // where on the grip it was taken, so the panel edge does not jump to the pointer
    let dragging = false;
    const startDrag = () => {
      dragging = true;
      sd.bar.classList.add('dragging');
      sd.btn.classList.add('dragging');
      document.body.classList.add('resizing');
    };
    if (!clickAction) startDrag();
    const move = (ev) => {
      if (!dragging) { if (Math.abs(ev.clientX - startX) < 4) return; startDrag(); }
      const edge = ev.clientX - grab;
      const raw = k === 'left' ? edge - rect.left : rect.right - edge;
      const room = rect.width - CENTER_MIN - (other.open ? other.w : 0);
      if (raw < SIDE_MIN * 0.7) { sd.open = false; }               // pulled in past the smallest width the content can have: it folds away (it is never squeezed)
      else { sd.open = true; sd.w = clamp(raw, SIDE_MIN, Math.max(SIDE_MIN, Math.min(SIDE_MAX, room))); }
      applySides(false);
    };
    const end = (ev) => {
      sd.bar.classList.remove('dragging');
      sd.btn.classList.remove('dragging');
      document.body.classList.remove('resizing');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      if (ev.type === 'pointerup' && !dragging && clickAction) clickAction();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  sd.btn.addEventListener('pointerdown', (e) => { if (e.button === 0) beginResize(e, sd.btn, flip); });
  sd.btn.addEventListener('click', (e) => { if (e.detail === 0) flip(); });          // the keyboard (Enter / Space); a mouse click is handled above
  sd.btn.addEventListener('dblclick', () => { sd.w = SIDE_DEFAULT; sd.open = true; applySides(true); });
  sd.bar.addEventListener('dblclick', () => { sd.w = SIDE_DEFAULT; sd.open = true; applySides(true); });
  sd.bar.addEventListener('pointerdown', (e) => { if (e.button === 0) beginResize(e, sd.bar, null); });
});
applySides(false);

// ---------- the draw loop (runs ~60 times per second) ----------
// ---------- slow-frame monitor (Ctrl+Shift+P shows / hides it on the preview) ----------
let lastFrameAt = 0;
const hitches = [];
function showPerf() {
  if (!perfEl || perfEl.hidden) return;
  const last = hitches[hitches.length - 1];
  perfEl.textContent = last
    ? 'slow frames: ' + hitches.length + '   last: ' + last.ms + 'ms at ' + last.at + 's (' + (last.fx.length ? last.fx.join(', ') : 'no effect') + ')' +
      (last.near.length ? '   around: ' + last.near.join(', ') : '   around: nothing else running')
    : 'no slow frames yet. Press play.';
}
function noteHitch(ms) {
  const tt = timelineTime();
  const now = performance.now();
  const names = buildPasses(tt).map((p) => SHADERS[p.fx].name);
  const near = [...new Set(busyMarks.filter((m) => now - m.t < ms + 80).map((m) => m.what))];
  hitches.push({ ms: Math.round(ms), at: Math.round(tt * 100) / 100, fx: names, near });
  if (hitches.length > 50) hitches.shift();
  console.warn('slow frame', Math.round(ms) + 'ms at ' + tt.toFixed(2) + 's', names.join(', '), near.join(', '));
  showPerf();
}

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  if (playing && lastFrameAt && now - lastFrameAt > 45 && clips.length) {
    try { noteHitch(now - lastFrameAt); } catch (e) { /* the monitor must never stop the picture */ }
  }
  lastFrameAt = playing ? now : 0;
  if (!gl || gl.isContextLost() || exporting || !clips.length || video.readyState < 2 || !video.videoWidth) return;

  if (playing) { updateRampRate(); advancePlayback(); }

  const tt = timelineTime();
  let tr = transitionAt(tt);
  // Once the next clip has taken over (curIdx moved on) the transition is finished, even if the clock says a few
  // frames are left. Otherwise the clip that already ended gets drawn as the "incoming" one: a flash of the old video.
  if (tr && !tr.same && curIdx !== tr.i) tr = null;
  const trOther = tr && !tr.same ? tr : null;   // only two DIFFERENT videos need the second player and a sound crossfade

  if (playing) {
    syncAudio(tt, true);
    syncSounds(tt, true);
    updateClipAudio(trOther);
    updateSfxPreview(tt);
    setFadeGain(projectSoundGain(tt));
  } else if (trOther) {
    ensureIncoming(trOther, tt);
  }

  // when paused, only redraw if something changed (saves battery)
  if (!playing && !dirty) return;
  dirty = false;

  let viewA = viewOf(clips[curIdx], video, tt);
  let viewB = null;
  if (tr && tr.same) {
    viewA = viewOf(clips[tr.i], video, tt);
    viewB = viewOf(clips[tr.i + 1], video, tt);
  } else if (tr) {
    viewA = viewOf(clips[tr.i], video, tt);
    viewB = viewOf(clips[tr.i + 1], other, tt);
  }
  frameView = viewA;
  frameMedia = mediaOf(clips[tr ? tr.i : curIdx]);
  frameSrc = video.currentTime;
  frameTT = tt;
  frameBlend = null;
  if (playing && !tr && slowEnough(clips[curIdx], video.currentTime)) {
    try { frameBlend = updateBlend(video, video.currentTime); } catch (e) { frameBlend = null; }
  }
  try { syncLayerVideos(tt, playing, null); uploadLayers(tt); } catch (e) { frameBg = null; }
  renderFrame(buildPasses(tt), tr, viewA, viewB);
  updateTimeUI(tt);
}

// ---------- start ----------
slots[0] = makeSlot(videoA);
slots[1] = makeSlot(videoB);
if (slots[1]) slots[1].gain.gain.value = 0;
setPlayUI(false);
// ---------- zoom of the picture in the player ----------
// Fit: the whole picture fits the player (as always). 100% / 75% / 50%: the picture at that share of its real size. A picture bigger
// than the player is moved with the scroll wheel (Shift for sideways) or by holding the middle mouse button and dragging.
function applyFrameZoom() {
  const wrap = canvas.parentElement;
  if (!wrap) return;
  const zoomed = frameZoom !== 'fit';
  wrap.classList.toggle('zoomed', zoomed);
  if (!zoomed) {
    canvas.style.width = canvas.style.height = canvas.style.left = canvas.style.top = canvas.style.transform = '';
    framePan.x = framePan.y = 0;
  } else {
    const w = canvas.width * frameZoom;
    const hh = canvas.height * frameZoom;
    const room = wrap.getBoundingClientRect();
    // a picture bigger than the player can be moved until its edge is reached (a little past it); a smaller one stays in the middle
    const lim = (size, space) => (size > space ? (size - space) / 2 + 40 : 0);
    framePan.x = clamp(framePan.x, -lim(w, room.width), lim(w, room.width));
    framePan.y = clamp(framePan.y, -lim(hh, room.height), lim(hh, room.height));
    canvas.style.width = w + 'px';
    canvas.style.height = hh + 'px';
    canvas.style.left = 'calc(50% + ' + framePan.x + 'px)';
    canvas.style.top = 'calc(50% + ' + framePan.y + 'px)';
    canvas.style.transform = 'translate(-50%, -50%)';
  }
  if (typeof updateHandles === 'function') updateHandles();
}
if (zoomSel) {
  zoomSel.addEventListener('change', () => {
    frameZoom = zoomSel.value === 'fit' ? 'fit' : Number(zoomSel.value);
    framePan.x = framePan.y = 0;
    applyFrameZoom();
    zoomSel.blur();
  });
}
(() => {
  const wrap = canvas.parentElement;
  if (!wrap) return;
  wrap.addEventListener('wheel', (e) => {
    if (frameZoom === 'fit') return;
    e.preventDefault();
    framePan.x -= e.shiftKey ? e.deltaY : e.deltaX;
    framePan.y -= e.shiftKey ? 0 : e.deltaY;
    applyFrameZoom();
  }, { passive: false });
  wrap.addEventListener('pointerdown', (e) => {
    if (e.button !== 1 || frameZoom === 'fit') return;
    e.preventDefault();
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const px = framePan.x;
    const py = framePan.y;
    wrap.setPointerCapture(e.pointerId);
    const move = (ev) => { framePan.x = px + ev.clientX - sx; framePan.y = py + ev.clientY - sy; applyFrameZoom(); };
    const up = () => { wrap.removeEventListener('pointermove', move); wrap.removeEventListener('pointerup', up); };
    wrap.addEventListener('pointermove', move);
    wrap.addEventListener('pointerup', up);
  }, true);
  new ResizeObserver(() => { if (frameZoom !== 'fit') applyFrameZoom(); }).observe(wrap);
})();

// ---------- drag text, stickers and overlays on the preview ----------
// where the picture really is on the screen (the canvas may be shown with empty bars around it)
function pictureRect() {
  const r = canvas.getBoundingClientRect();
  const ca = canvas.width / canvas.height;
  let w = r.width;
  let hgt = r.height;
  if (w / hgt > ca) w = hgt * ca; else hgt = w / ca;
  return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - hgt) / 2, width: w, height: hgt };
}

// where the selected clip sits on the canvas, in canvas pixels: { cx, cy, w, h } (the middle and the size), or null
function clipRect(c) {
  if (!c || !frameView || c !== clips[curIdx]) return null;
  const k = viewMath(frameView);
  return {
    cx: (0.5 + frameView.posX * 0.5) * k.W,
    cy: (1 - (0.5 + frameView.posY * 0.5)) * k.H,
    w: (k.s * k.vidA / k.ca) * k.W,
    h: k.s * k.H
  };
}

// The preview is a canvas: whatever is selected can be dragged, and a round handle on its corner makes it bigger or smaller.
// Order of what a press can grab: overlays on top of the video, then the selected clip, then overlays behind the video.
function hitLayer(L, px, py) {
  const rc = layerRect.get(L.id);
  if (!rc) return null;
  const dx = px - rc.cx;
  const dy = py - rc.cy;
  const cs = Math.cos(rc.rot);
  const sn = Math.sin(rc.rot);
  const lx = dx * cs - dy * sn;
  const ly = dx * sn + dy * cs;
  return Math.abs(lx) > rc.w / 2 || Math.abs(ly) > rc.h / 2 ? null : rc;
}

function startLayerDrag(e, L, rc, pr) {
  e.preventDefault();
  select('layer', L);
  checkpoint();
  const x0 = L.x;
  const y0 = L.y;
  const sx = e.clientX;
  const sy = e.clientY;
  const pinNow = rc.pin && L.pin && L.pin.to ? rc.pin : null;      // sticking to a person: dragging moves it on the person
  const ox0 = L.pin ? L.pin.ox || 0 : 0;
  const oy0 = L.pin ? L.pin.oy || 0 : 0;
  const move = (ev) => {
    if (pinNow) {
      const dxp = ((ev.clientX - sx) / pr.width) * canvas.width;
      const dyp = ((ev.clientY - sy) / pr.height) * canvas.height;
      const c0 = Math.cos(-pinNow.angle);
      const s0 = Math.sin(-pinNow.angle);
      L.pin.ox = ox0 + (dxp * c0 - dyp * s0) / pinNow.size;       // undo the person's tilt, then count in widths of the part
      L.pin.oy = oy0 + (dxp * s0 + dyp * c0) / pinNow.size;
    } else {
      L.x = clamp(x0 + (ev.clientX - sx) / pr.width, 0, 1);
      L.y = clamp(y0 + (ev.clientY - sy) / pr.height, 0, 1);
    }
    dirty = true;
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    renderInspector();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

// the main video: drag to move (it sticks to the middle when it gets close). A plain click does not move it.
function startClipDrag(e, c, pr) {
  e.preventDefault();
  const x0 = c.posX;
  const y0 = c.posY;
  const sx = e.clientX;
  const sy = e.clientY;
  let began = false;
  const move = (ev) => {
    const dx = ev.clientX - sx;
    const dy = ev.clientY - sy;
    if (!began) {
      if (Math.abs(dx) + Math.abs(dy) < 4) return;
      began = true;
      checkpoint();
    }
    let nx = clamp(x0 + (dx / pr.width) * 2, -1, 1);
    let ny = clamp(y0 - (dy / pr.height) * 2, -1, 1);
    if (Math.abs(nx) < 0.03) nx = 0;
    if (Math.abs(ny) < 0.03) ny = 0;
    c.posX = nx;
    c.posY = ny;
    dirty = true;
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    if (began) renderInspector();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

canvas.addEventListener('pointerdown', (e) => {
  if (exporting || e.button !== 0 || !clips.length) return;
  const pr = pictureRect();
  const px = ((e.clientX - pr.left) / pr.width) * canvas.width;
  const py = ((e.clientY - pr.top) / pr.height) * canvas.height;
  const tt = timelineTime();
  const live = layers.filter((L) => !L.below && tt >= L.start && tt < L.end && L.kind !== 'color');
  // 1. overlays on top of the video (the top one first)
  const front = live.filter((L) => !L.behind).reverse();
  for (const L of front) {
    const rc = hitLayer(L, px, py);
    if (rc) return startLayerDrag(e, L, rc, pr);
  }
  // 2. the selected clip
  if (sel && sel.type === 'clip') {
    const r = sel.ref.layout ? null : clipRect(sel.ref);
    if (r && Math.abs(px - r.cx) <= r.w / 2 && Math.abs(py - r.cy) <= r.h / 2) return startClipDrag(e, sel.ref, pr);
  }
  // 3. overlays behind the video
  const back = live.filter((L) => L.behind).reverse();
  for (const L of back) {
    const rc = hitLayer(L, px, py);
    if (rc) return startLayerDrag(e, L, rc, pr);
  }
});

// ---- the outline and the round handle on the selected item (they are not part of the picture, so they are never exported) ----
let handleBox = null;
let handleDot = null;
function ensureHandles() {
  if (handleBox) return true;
  const wrap = document.querySelector('.stage-wrap');
  if (!wrap) return false;
  handleBox = document.createElement('div');
  handleBox.style.cssText = 'position:absolute;left:0;top:0;box-sizing:border-box;border:1px dashed rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.45);pointer-events:none;z-index:4;display:none';
  handleDot = document.createElement('div');
  handleDot.title = 'Drag to make it bigger or smaller';
  handleDot.style.cssText = 'position:absolute;left:0;top:0;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;background:#fff;border:2px solid #7c5cff;box-shadow:0 1px 5px rgba(0,0,0,.6);cursor:nwse-resize;z-index:6;display:none;touch-action:none';
  handleDot.addEventListener('pointerdown', startResize);
  wrap.appendChild(handleBox);
  wrap.appendChild(handleDot);
  return true;
}

// what the outline should wrap right now: { cx, cy, w, h, rot } in canvas pixels, plus what dragging the handle changes
function handleTarget() {
  if (!sel || exporting || playing || !frameView) return null;
  if (sel.type === 'layer') {
    const L = sel.ref;
    const tt = frameTT;
    if (!L || L.below || L.kind === 'color' || tt < L.start || tt >= L.end) return null;
    const rc = layerRect.get(L.id);
    return rc ? { cx: rc.cx, cy: rc.cy, w: rc.w, h: rc.h, rot: rc.rot, kind: 'layer', ref: L } : null;
  }
  if (sel.type === 'clip') {
    if (sel.ref.layout) return null;
    const r = clipRect(sel.ref);
    return r ? { cx: r.cx, cy: r.cy, w: r.w, h: r.h, rot: 0, kind: 'clip', ref: sel.ref } : null;
  }
  return null;
}

function updateHandles() {
  if (!ensureHandles()) return;
  const t = handleTarget();
  if (!t) {
    handleBox.style.display = 'none';
    handleDot.style.display = 'none';
    return;
  }
  const wrap = handleBox.parentElement.getBoundingClientRect();
  const pr = pictureRect();
  const kx = pr.width / canvas.width;
  const ky = pr.height / canvas.height;
  const ox = pr.left - wrap.left;
  const oy = pr.top - wrap.top;
  const cx = ox + t.cx * kx;
  const cy = oy + t.cy * ky;
  const w = t.w * kx;
  const hgt = t.h * ky;
  handleBox.style.display = 'block';
  handleBox.style.width = Math.max(4, w) + 'px';
  handleBox.style.height = Math.max(4, hgt) + 'px';
  handleBox.style.left = (cx - w / 2) + 'px';
  handleBox.style.top = (cy - hgt / 2) + 'px';
  handleBox.style.transformOrigin = '50% 50%';
  handleBox.style.transform = 'rotate(' + (-t.rot) + 'rad)';
  // the handle sits on the bottom-right corner (turned with the item), but never leaves the picture
  const a = w / 2;
  const b = hgt / 2;
  const cs = Math.cos(t.rot);
  const sn = Math.sin(t.rot);
  let hx = cx + a * cs + b * sn;
  let hy = cy - a * sn + b * cs;
  hx = clamp(hx, ox + 12, ox + pr.width - 12);
  hy = clamp(hy, oy + 12, oy + pr.height - 12);
  handleDot.style.display = 'block';
  handleDot.style.left = hx + 'px';
  handleDot.style.top = hy + 'px';
}

// dragging the round handle: the item grows and shrinks around its middle, in step with how far the pointer is from it
function startResize(e) {
  const t = handleTarget();
  if (!t || e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const pr = pictureRect();
  const mx = pr.left + (t.cx / canvas.width) * pr.width;
  const my = pr.top + (t.cy / canvas.height) * pr.height;
  const d0 = Math.max(12, Math.hypot(e.clientX - mx, e.clientY - my));
  const start = t.kind === 'clip' ? t.ref.zoom : t.ref.scale;
  checkpoint();
  const move = (ev) => {
    const f = Math.hypot(ev.clientX - mx, ev.clientY - my) / d0;
    if (t.kind === 'clip') t.ref.zoom = clamp(Math.round(start * f * 100) / 100, 0.1, 4);
    else t.ref.scale = clamp(Math.round(start * f * 100) / 100, 0.05, 6);
    dirty = true;
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    renderInspector();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

// ---------- rearranging clips ----------
// Press a clip and drag it sideways: it lifts up and a white line shows where it will land.
let reorder = null;
let dropEl = null;

function startReorder(e, c) {
  if (exporting || clips.length < 2 || e.button !== 0) return;
  reorder = { c, x0: e.clientX, on: false, to: clips.indexOf(c) };
}

window.addEventListener('pointermove', (e) => {
  if (!reorder) return;
  const dx = e.clientX - reorder.x0;
  if (!reorder.on) {
    if (Math.abs(dx) < 8) return;           // a small wobble is still just a click
    reorder.on = true;
    scrubbing = false;                       // the white line stops following the mouse
    document.body.classList.add('reordering');
  }
  const from = clips.indexOf(reorder.c);
  if (from < 0) return;
  const blk = rowVideo.querySelector('.block[data-ci="' + from + '"]');
  if (blk) { blk.style.transform = 'translateX(' + dx + 'px)'; blk.classList.add('dragging'); }

  // where would it land? compare the middle of the dragged clip with the middle of every other clip
  const starts = clipStarts();
  const mid = (starts[from] + durOf(reorder.c) / 2) * pxPerSec + dx;
  let to = 0;
  clips.forEach((o, k) => { if (k !== from && (starts[k] + durOf(o) / 2) * pxPerSec < mid) to += 1; });
  reorder.to = to;
  const others = clips.filter((_, k) => k !== from);
  let x;
  if (to < others.length) {
    x = starts[clips.indexOf(others[to])] * pxPerSec;
  } else {
    const lastO = others[others.length - 1];
    x = (starts[clips.indexOf(lastO)] + durOf(lastO)) * pxPerSec;
  }
  if (!dropEl || !dropEl.isConnected) { dropEl = h('div', 'drop-mark'); rowVideo.appendChild(dropEl); }
  dropEl.style.left = (x - 1) + 'px';
});

function endReorder() {
  if (!reorder) return;
  const r = reorder;
  reorder = null;
  document.body.classList.remove('reordering');
  if (dropEl) { dropEl.remove(); dropEl = null; }
  if (r.on) moveClip(clips.indexOf(r.c), r.to);
}
window.addEventListener('pointerup', endReorder);
window.addEventListener('pointercancel', endReorder);

// moves the clip at position `from` to position `to`
function moveClip(from, to) {
  if (exporting || from < 0 || to < 0 || to >= clips.length) { renderTimeline(); return; }
  if (from === to) { renderTimeline(); return; }
  checkpoint();
  playing = false;
  video.pause();
  const moved = clips[from];
  // a transition belongs to a cut, and the cuts around this clip are changing, so they start fresh
  const oldPrev = clips[from - 1];
  moved.trans = null;
  if (oldPrev) oldPrev.trans = null;
  clips.splice(from, 1);
  clips.splice(to, 0, moved);
  const newPrev = clips[to - 1];
  if (newPrev) newPrev.trans = null;
  resetIncoming();
  curIdx = -1;                      // the player loads the right clip again
  seekTimeline(startOf(to) + 0.001);
  select('clip', moved);
  toast('Clip moved');
}

// ---------- preview volume ----------
const muteBtn = $('muteBtn');
const volSlider = $('volSlider');
if (muteBtn && volSlider) {
  let previewVol = 1;
  let muted = false;
  const applyVolume = () => {
    setMasterVolume(muted ? 0 : previewVol);
    $('vol').classList.toggle('muted', muted || previewVol === 0);
  };
  volSlider.addEventListener('input', () => {
    previewVol = +volSlider.value;
    muted = false;
    paintRange(volSlider);
    applyVolume();
  });
  muteBtn.addEventListener('click', () => {
    muted = !muted;
    if (!muted && previewVol === 0) { previewVol = 0.8; volSlider.value = 0.8; paintRange(volSlider); }
    applyVolume();
  });
  paintRange(volSlider);
}

paintRange(zoomSlider);
vids.forEach(watchFrames);
applyCanvasSize();
renderMedia();
renderLibrary();
renderInspector();
syncButtons();
requestAnimationFrame(frame);

// ================= EXPORT =================
// For every frame of the final video:
//   1) jump the players to that moment (two of them if a transition is happening)
//   2) draw it with the blend and all the effects     3) read the pixels     4) send them to FFmpeg
// Slower than playing the video, but every frame comes out exact.
// FFmpeg also builds the sound: your clips (with speed, sound effects and crossfades) mixed with the audio overlays.

function seekEl(el, t) {
  return new Promise((resolve) => {
    const target = Math.max(0, Math.min(t, (el.duration || t + 1) - 0.001));
    const t0 = Date.now();
    el.currentTime = target;
    (function poll() {
      if (el.readyState >= 2 && !el.seeking && Math.abs(el.currentTime - target) < 0.05) return resolve();
      if (Date.now() - t0 > 8000) return resolve();   // never get stuck
      setTimeout(poll, 4);
    })();
  });
}

function showOverlay(title, msg, mode) {
  overlayTitle.textContent = title;
  overlayMsg.textContent = msg;
  cancelBtn.hidden = mode !== 'working';
  cancelBtn.disabled = false;
  cancelBtn.textContent = 'Cancel';
  showBtn.hidden = mode !== 'done';
  closeBtn.hidden = mode === 'working';
  exportBar.hidden = mode === 'error';
  overlay.hidden = false;
}

// ---------- the export window: quality, size and frame rate ----------
// (keep these numbers the same as in encode.js: the most data per second a video of this quality may use)
const EXPORT_BITS_PER_PIXEL = { small: 0.07, balanced: 0.12, high: 0.2 };
const EXPORT_DEFAULT = { quality: 'balanced', long: 1920, fps: 30 };
const exportDialog = $('exportDialog');
let exportPrefs = Object.assign({}, EXPORT_DEFAULT);
try { exportPrefs = Object.assign(exportPrefs, JSON.parse(localStorage.getItem('arsis.export') || '{}')); } catch (e) { /* defaults */ }
let exportAsk = null;      // the promise that is waiting for the OK of the export window

function exportInfoText() {
  const sz = outSize(exportPrefs.long);
  const secs = totalDur();
  const kbps = (sz.w * sz.h * exportPrefs.fps * EXPORT_BITS_PER_PIXEL[exportPrefs.quality]) / 1000;
  const mb = (kbps * secs) / 8 / 1024;
  const calm = Math.max(0.1, mb * 0.45);
  return sz.w + ' x ' + sz.h + ', ' + exportPrefs.fps + ' frames per second. The file is at most about ' + Math.ceil(mb) + ' MB, usually less' +
    (mb > 10 ? ' (around ' + Math.ceil(calm) + ' MB for calm footage)' : '') + '.' +
    (exportPrefs.fps === 60 ? ' 60 fps takes twice as long to make.' : '');
}
function syncExportDialog() {
  [['expQuality', 'quality'], ['expSize', 'long'], ['expFps', 'fps']].forEach(([id, key]) => {
    $(id).querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', Number(b.dataset.v) === exportPrefs[key] || b.dataset.v === exportPrefs[key]));
  });
  $('expInfo').textContent = exportInfoText();
}
[['expQuality', 'quality', false], ['expSize', 'long', true], ['expFps', 'fps', true]].forEach(([id, key, numeric]) => {
  $(id).addEventListener('click', (e) => {
    const b = e.target.closest('.seg-btn');
    if (!b) return;
    exportPrefs[key] = numeric ? Number(b.dataset.v) : b.dataset.v;
    syncExportDialog();
  });
});
function closeExportDialog(result) {
  exportDialog.hidden = true;
  if (exportAsk) { const r = exportAsk; exportAsk = null; r(result); }
}
$('expCancel').addEventListener('click', () => closeExportDialog(null));
$('expGo').addEventListener('click', () => {
  try { localStorage.setItem('arsis.export', JSON.stringify(exportPrefs)); } catch (e) { /* not saved: fine */ }
  closeExportDialog(Object.assign({}, exportPrefs));
});
exportDialog.addEventListener('pointerdown', (e) => { if (e.target === exportDialog) closeExportDialog(null); });
window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && !exportDialog.hidden) closeExportDialog(null); });
function askExportSettings() {
  syncExportDialog();
  exportDialog.hidden = false;
  return new Promise((resolve) => { exportAsk = resolve; });
}

async function exportVideo(cfg) {
  if (!clips.length || exporting) return;
  cfg = cfg || exportPrefs;
  if (!window.arsis || !window.arsis.exportStart) {
    return showOverlay('Export needs the desktop app', 'This page is open in a browser, and a browser cannot make the MP4 file.\n\nClose it, open a terminal in the Arsis Studio folder and run:  npm start', 'error');
  }
  // stickers and Follow zoom need the video to have been analysed: do it now if it was not done yet
  if (!(await ensureTracksForExport())) return;
  for (const it of items) if (it.fx === 'hold') await captureHeld(it);          // the frames that freeze blocks hold
  layerRt.forEach((rt) => { if (rt.el) rt.el.pause(); });
  playing = false;
  video.pause();
  resetIncoming();
  syncAudio(0, false);
  syncSounds(0, false);

  const fps = cfg.fps;

  // export size = the shape you chose, up to the size picked in the export window (always even numbers, MP4 needs that)
  const size = outSize(cfg.long);
  const w = size.w;
  const hgt = size.h;

  // every video file the clips use, and which one each clip comes from
  const usedIds = Array.from(new Set(clips.map((c) => c.mid)));

  const total = totalDur();
  const totalFrames = Math.max(1, Math.round(total * fps));

  // do two clips sound the same (pitch, bass, treble)? Then two halves of a split can be sent as one piece
  const sameVoice = (x, y) => (x.pitch || 0) === (y.pitch || 0) && (x.bass || 0) === (y.bass || 0) && (x.treble || 0) === (y.treble || 0);

  // pieces that are just the two halves of one split (same file, same speed and volume, no transition)
  // are sent as ONE piece, so the sound has no seam where you split
  // The sound follows the picture: a clip that plays on into its spare footage during a transition, and the next clip
  // that starts early in its spare footage, are sent a little longer and crossfade (the preview does the same).
  const audioClips = [];
  clips.forEach((c, i) => {
    const p = i > 0 ? clips[i - 1] : null;
    const prevN = i > 0 ? cutInfo(i - 1) : null;
    const nextN = cutInfo(i);
    const extStart = prevN && !prevN.same ? c.start - srcOfTau(c, -prevN.xb) : 0;
    const extEnd = nextN && !nextN.same ? srcOfTau(c, durOf(c) + nextN.xa) - c.end : 0;
    const xfade = nextN && !nextN.same ? nextN.d : 0;
    const last = audioClips[audioClips.length - 1];
    if (last && p && !c.ramp && !p.ramp && contiguous(i - 1) && clipVol(p) === clipVol(c) && p.afx === c.afx && sameVoice(p, c)) {
      last.end = c.end + extEnd;
      last.xfade = xfade;
    } else {
      const entry = { si: usedIds.indexOf(c.mid), start: c.start - extStart, end: c.end + extEnd, speed: c.speed, volume: clipVol(c), afx: c.afx, xfade, pitch: clamp(c.pitch || 0, -12, 12), bass: clamp(c.bass || 0, -12, 12), treble: clamp(c.treble || 0, -12, 12) };
      if (c.ramp) {
        // the sound follows the ramp: little pieces (about a quarter of a second of the video), each at the speed it has there
        const n = clamp(Math.ceil((entry.end - entry.start) / 0.25), 1, 80);
        entry.segments = [];
        for (let k = 0; k < n; k++) {
          const s0 = entry.start + ((entry.end - entry.start) * k) / n;
          const s1 = entry.start + ((entry.end - entry.start) * (k + 1)) / n;
          // the speed that makes this piece last exactly as long as it does on the timeline.
          // (FFmpeg's slow-down loses a little length on every short piece, so that is made up for)
          const want = Math.max(1e-6, tauOfSrc(c, s1) - tauOfSrc(c, s0));
          let sp = (s1 - s0) / want;
          for (let it = 0; it < 3; it++) sp = (s1 - s0) / (want + (sp < 1 ? 0.088 * Math.pow(1 - sp, 2) : 0));
          entry.segments.push({ start: s0, end: s1, speed: clamp(sp, 0.1, 16) });
        }
        entry.total = tauOfSrc(c, entry.end) - tauOfSrc(c, entry.start);   // the exact length the sound must have
      }
      audioClips.push(entry);
    }
  });

  // every sound effect, mixed into one file that FFmpeg adds to the video's sound
  let soundPath = null;
  try {
    soundPath = await buildSoundTrack(totalFrames / fps);
  } catch (err) {
    showOverlay('Could not prepare the sound effects', String(err && err.message ? err.message : err), 'error');
    return;
  }
  let started;
  try {
    started = await window.arsis.exportStart({
    width: w,
    height: hgt,
    fps,
    quality: cfg.quality,
    duration: totalFrames / fps,
    sources: usedIds.map((id) => ({ path: mediaById.get(id).path })),
    clips: audioClips,
    fadeIn: project.fadeSound && project.intro.type !== 'none' ? project.intro.dur : 0,
    fadeOut: project.fadeSound && project.outro.type !== 'none' ? project.outro.dur : 0,
    sfx: sfx.map((x) => ({ fx: x.fx, start: x.start, end: x.end, amount: x.amount, fadeIn: fadeInOf(x), fadeOut: fadeOutOf(x), curve: x.curve || 'smooth' })),
    overlays: audios.map((a) => ({
      path: a.path, srcStart: a.srcStart, srcEnd: a.srcEnd, start: a.start, volume: a.mute ? 0 : a.volume, fade: a.fade || 0, afx: a.afx,
      fadeIn: ovFadeIn(a), fadeOut: ovFadeOut(a), pitch: clamp(a.pitch || 0, -12, 12), bass: clamp(a.bass || 0, -12, 12), treble: clamp(a.treble || 0, -12, 12)
    })).concat(soundPath ? [{ path: soundPath, srcStart: 0, srcEnd: totalFrames / fps, start: 0, volume: 1, fade: 0, fadeIn: 0, fadeOut: 0, pitch: 0, bass: 0, treble: 0, afx: 'none' }] : [])
    });
  } catch (err) {
    showOverlay('Could not start the export', String(err && err.message ? err.message : err), 'error');
    return;
  }
  if (started.canceled) return;
  if (started.error) {
    showOverlay('Could not start the export', started.error, 'error');
    return;
  }

  exporting = true;
  cancelRequested = false;
  syncButtons();

  const savedTime = video.currentTime;
  const savedIdx = curIdx;

  exportBar.value = 0;
  const savingTo = 'Saving to: ' + started.file + '\n';
  showOverlay('Exporting', savingTo + 'Starting...', 'working');

  // draw at the export size
  canvas.width = w;
  canvas.height = hgt;
  const pixels = new Uint8Array(w * hgt * 4);

  // the frame rate of every video, so slow-motion can blend neighbouring frames of the file too
  const fpsOfMedia = new Map();
  for (const c of clips) {
    const m = mediaOf(c);
    if (fpsOfMedia.has(m.id)) continue;
    let f = 0;
    if (m.path && window.arsis && window.arsis.fps) { try { f = await window.arsis.fps(m.path); } catch (e) { f = 0; } }
    fpsOfMedia.set(m.id, f);
  }

  let finishCalled = false;
  let pendingSend = null;                 // the frame that is on its way to FFmpeg while the next one is being made
  const startedAt = performance.now();
  let lastShown = 0;
  try {
    for (let k = 0; k < totalFrames; k++) {
      if (cancelRequested) throw new Error('cancelled');

      const t = Math.min(k / fps, Math.max(0, total - 0.0005));
      const i = ownerAt(t);
      const tr = transitionAt(t);

      // the playing clip, and (during a transition) the clip coming in. Each loads its own file if needed.
      setSource(video, mediaOf(clips[i]));
      let mainT = srcTimeOf(i, t);
      let blendW = null;
      let kf = 0;
      const fpsV = fpsOfMedia.get(mediaOf(clips[i]).id) || 0;
      if (!tr && fpsV > 0 && slowEnough(clips[i], mainT)) {
        kf = Math.floor(mainT * fpsV + 1e-6);          // the picture of the file that covers this moment...
        blendW = clamp(mainT * fpsV - kf, 0, 1);       // ...and how far we are towards the next one
        mainT = (kf + 0.3) / fpsV;
      }
      const seeks = [seekEl(video, mainT)];
      if (blendW !== null) {
        setSource(other, mediaOf(clips[i]));
        seeks.push(seekEl(other, Math.max(0, (kf - 1 + 0.3) / fpsV)));
      }
      if (tr && !tr.same) {
        setSource(other, mediaOf(clips[tr.i + 1]));
        seeks.push(seekEl(other, srcTimeOf(tr.i + 1, t)));
      }
      await Promise.all(seeks);

      frameBlend = null;
      if (blendW !== null) {
        gl.activeTexture(gl.TEXTURE1);
        uploadVideo(videoTex2, other);
        gl.activeTexture(gl.TEXTURE0);
        frameBlend = { cur: videoTex, prev: videoTex2, w: blendW, key: 'x' + mediaOf(clips[i]).id + ':' + kf };
      }
      const vA = viewOf(clips[tr && tr.same ? tr.i : i], video, t);
      const vB = tr ? viewOf(clips[tr.i + 1], tr.same ? video : other, t) : null;
      frameView = vA;
      frameMedia = mediaOf(clips[tr && tr.same ? tr.i : i]);
      frameSrc = video.currentTime;
      frameTT = t;
      const layerSeeks = [];
      syncLayerVideos(t, false, layerSeeks);
      await Promise.all(layerSeeks);
      uploadLayers(t);
      renderFrame(buildPasses(t), tr, vA, vB);
      gl.readPixels(0, 0, w, hgt, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      // The frame is copied the moment it is sent, so the next frame can be drawn into the same array while this one
      // travels to FFmpeg. We only wait for the PREVIOUS frame to have arrived (that keeps the order and the speed in balance).
      if (pendingSend) await pendingSend;
      pendingSend = window.arsis.exportFrame(pixels);
      pendingSend.catch(() => {});

      const nowMs = performance.now();
      if (nowMs - lastShown > 250 || k === totalFrames - 1) {
        lastShown = nowMs;
        exportBar.value = ((k + 1) / totalFrames) * 100;
        const rate = ((k + 1) / Math.max(1, nowMs - startedAt)) * 1000;       // frames per second of work
        const left = Math.max(0, Math.round((totalFrames - k - 1) / Math.max(0.01, rate)));
        overlayMsg.textContent = savingTo + 'Frame ' + (k + 1) + ' of ' + totalFrames + ' (' + rate.toFixed(1) + ' per second). About ' +
          (left >= 60 ? Math.floor(left / 60) + ' min ' + (left % 60) + ' s' : left + ' s') + ' left. Keep this window open.';
      }
    }
    if (pendingSend) await pendingSend;

    frameBlend = null;
    overlayMsg.textContent = savingTo + 'Finishing the file...';
    finishCalled = true;
    const result = await window.arsis.exportFinish();
    if (!result.ok) throw new Error(result.error || 'FFmpeg failed');

    const took = Math.round((performance.now() - startedAt) / 1000);
    showOverlay('Done', result.file + (result.size ? '\n' + (result.size / 1048576).toFixed(1) + ' MB, made in ' + (took >= 60 ? Math.floor(took / 60) + ' min ' + (took % 60) + ' s' : took + ' s') : ''), 'done');
    showBtn.onclick = () => window.arsis.showInFolder(result.file);
  } catch (err) {
    if (cancelRequested) {
      await window.arsis.exportCancel();
      overlay.hidden = true;
    } else {
      let detail = String(err && err.message ? err.message : err);
      if (!finishCalled) {
        try {
          const r = await window.arsis.exportFinish();
          if (r && !r.ok && r.error) detail = r.error;
        } catch (e) { /* keep the first error */ }
      }
      showOverlay('Export failed', detail, 'error');
    }
  } finally {
    // back to the normal preview
    applyCanvasSize();
    exporting = false;
    resetIncoming();
    enterClip(savedIdx);
    video.currentTime = savedTime;
    syncButtons();
    renderTimeline();
  }
}

exportBtn.addEventListener('click', async () => {
  if (!clips.length || exporting) return;
  if (!window.arsis || !window.arsis.exportStart) return showOverlay('Export needs the desktop app', 'This page is open in a browser, and a browser cannot make the MP4 file.\n\nClose it, open a terminal in the Arsis Studio folder and run:  npm start', 'error');
  const cfg = await askExportSettings();
  if (cfg) exportVideo(cfg);
});

cancelBtn.addEventListener('click', () => {
  cancelRequested = true;
  cancelBtn.disabled = true;
  cancelBtn.textContent = 'Cancelling...';
});
closeBtn.addEventListener('click', () => { overlay.hidden = true; });
