// ===================== Arsis Studio: auto edit =====================
// "Smart random" edits. You pick a path (a style of edit), a time range, and press Generate. It looks at your footage and your
// music, then builds a fresh, randomized edit out of the things the editor already has: cuts, speed changes, stutters, zoom
// pulses, effects, transitions, texts, backgrounds, sound hits. Nothing is special: every piece is a normal block on the
// timeline that you can move, change or delete. Remix does it again with a new random seed and replaces what the last run made.
//
// How it stays tidy:
//   - everything it makes carries a small tag ("gen") with the number of the run that made it
//   - the clips it cuts carry the ORIGINAL clip (as text) on the first piece, so Remix can give the clip back before cutting again
//   - the pieces keep the timeline the same length, so the beats stay where they are
//   - the whole run is ONE step of Undo (plus one more if it had to find the beats first)
//
// This file uses the editor's own functions and lists (clips, items, layers, sounds, markers...), so it only works inside
// the editor. It is loaded by renderer.js.

// ---------- the paths ----------
const AUTO_PATHS = [
  { id: 'velocity', name: 'Velocity / Beat Drop', ready: true, bpm: 128, blurb: 'Fast, on the beat: cuts, speed changes, stutters, zoom pulses, snappy transitions, bold text, a bigger moment on the drop.' },
  { id: 'hook', name: 'Hook / Short-Form Clip', ready: true, bpm: 100, blurb: 'A fast hook text right at the start, tight pacing with punch-in zooms, text kept away from the person.' },
  { id: 'clean', name: 'Clean / Editorial', ready: true, bpm: 80, blurb: 'Calm and tidy: a colour, gradient or blur behind the video, slow transitions, soft effects, quiet text.' },
  { id: 'raw', name: 'Raw / Street / Gritty', ready: true, bpm: 100, blurb: 'Rough looks (terminal, sticker, chunky, neon text), VHS and static, uneven punchy cuts and hits, a different stagger every time.' },
  { id: 'story', name: 'Story / Chapter / Vlog', ready: true, bpm: 80, blurb: 'Chapter cards and lower-third titles for each section, smooth transitions and small shifts between sections.' },
  { id: 'spotlight', name: 'Spotlight / Promo / Reveal', ready: true, bpm: 110, blurb: 'A cutout card or title card reveal, a framed clip on a bold colour, and a big title moment with a flash.' },
  { id: 'music', name: 'Music Edit', ready: true, bpm: 120, blurb: 'Picks a groove (four on the floor, half-time, rush or smooth), cuts, stutters and zooms on the beat, a riser and boom on the drop, and small tone and volume tweaks to the music.' },
  { id: 'lyric', name: 'Lyric Video', ready: true, bpm: 100, blurb: 'Lyrics from an .srt file (exact times) or typed in (spread over the beats), with a random text look, motion, placement and dimming, and an optional ARSIS tag.' }
];

const autoState = {
  path: 'velocity',
  mode: 'full',                 // full | duration | range
  dur: '15',                    // 10 | 15 | 30 | custom
  customDur: 12,
  from: '0:00',
  to: '0:20',
  title: '',
  lyrics: '',                   // typed lyrics (one line per row)
  srt: null,                    // { name, cues: [{ start, end, text }] } from a dropped .srt file
  arsisTag: false,
  // the look of the lyric lines (the same for every line of the video)
  lyricStyle: 'modern',         // modern | street | editorial
  lyricFont: '',                // '' = the font of the style, or any font name from the font list
  lyricPos: 'bottom',           // top | middle | bottom | off (off = on the side away from the person)
  lyricAnim: 'glide',           // glide | pop | wave | sweep | fade | swoop | zoom | drop | stretch | unfold | mix
  lyricGrow: 0,                 // 0 = off. Otherwise every word is bigger than the one before it (0.4 a little, 0.8 normal, 1.4 a lot)
  lyricColor: 'white',          // white | flow | roygbiv | bivroyg | bubble
  lyricBg: 'darken',            // darken | vignette | both (nothing else ever goes behind the lyrics)
  lyricSizePct: 100,            // 50 to 150: makes every lyric line smaller or bigger, all together
  busy: false,
  note: '',
  last: null                    // { path, win, title } of the last run: Remix repeats it
};
let autoRunSeq = 0;

// ---------- small helpers ----------
// a seeded random number generator: the same seed gives the same edit
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rPick = (r, list) => list[Math.floor(r() * list.length)];
const rBetween = (r, a, b) => a + (b - a) * r();
const rChance = (r, p) => r() < p;
// a pick where later entries are less likely: weights = [3, 2, 1]
function rWeighted(r, list, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  let x = r() * sum;
  for (let i = 0; i < list.length; i++) { x -= weights[i]; if (x <= 0) return list[i]; }
  return list[list.length - 1];
}

// "1:23", "83" or "1:02.5" -> seconds (NaN when it is not a time)
function autoParseTime(text) {
  const t = String(text || '').trim();
  if (!t) return NaN;
  const parts = t.split(':').map((x) => Number(x));
  if (parts.some((x) => !Number.isFinite(x))) return NaN;
  return parts.reduce((acc, x) => acc * 60 + x, 0);
}

// the part of the timeline the run works on: { t0, t1 } in seconds, or null when the range makes no sense
function autoWindow() {
  const total = totalDur();
  let t0 = 0;
  let t1 = total;
  if (autoState.mode === 'duration') {
    const d = autoState.dur === 'custom' ? Number(autoState.customDur) : Number(autoState.dur);
    t0 = clamp(timelineTime(), 0, Math.max(0, total - 1));
    t1 = Math.min(total, t0 + (d > 0 ? d : 15));
  } else if (autoState.mode === 'range') {
    t0 = autoParseTime(autoState.from);
    t1 = autoParseTime(autoState.to);
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) return null;
    t0 = clamp(t0, 0, total);
    t1 = clamp(t1, 0, total);
  }
  return t1 - t0 >= 1 ? { t0, t1 } : null;
}

// the beats inside the window, from the beat markers (or a steady grid when there are none)
function autoGrid(win, fallbackBpm) {
  const bt = markers.filter((m) => m.kind === 'beat' && m.t >= win.t0 - 1e-6 && m.t <= win.t1 + 1e-6).map((m) => m.t).sort((a, b) => a - b);
  if (bt.length >= 6) {
    const gaps = [];
    for (let i = 1; i < bt.length; i++) gaps.push(bt[i] - bt[i - 1]);
    gaps.sort((a, b) => a - b);
    const g = gaps[gaps.length >> 1];
    return { beats: bt, bpm: g > 0.15 && g < 3 ? 60 / g : fallbackBpm, found: true };
  }
  const beats = [];
  const g = 60 / fallbackBpm;
  for (let t = win.t0; t < win.t1 - 0.05; t += g) beats.push(t);
  return { beats, bpm: fallbackBpm, found: false };
}

// ---------- taking back what an earlier run made ----------
function autoOverlap(a, b, win) { return b > win.t0 && a < win.t1; }

function autoRemoveFrom(list, test) {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i])) list.splice(i, 1);
}

// clips that earlier runs cut: put the original piece back
function autoRestoreCuts(win) {
  let i = 0;
  while (i < clips.length) {
    const g = clips[i].gen && clips[i].gen.group;
    if (!g) { i++; continue; }
    let j = i;
    while (j + 1 < clips.length && clips[j + 1].gen && clips[j + 1].gen.group === g) j++;
    const s = startOf(i);
    const e = startOf(j) + durOf(clips[j]);
    if (autoOverlap(s, e, win) && clips[i].gen.origin) {
      const orig = JSON.parse(clips[i].gen.origin);
      clips.splice(i, j - i + 1, orig);
    } else {
      i = j + 1;
      continue;
    }
    i++;
  }
}

// clips whose look an earlier run changed (background, zoom, shape): put the old look back
function autoRestoreStyle(win) {
  clips.forEach((c, i) => {
    if (!c.genStyle) return;
    const s = startOf(i);
    if (!autoOverlap(s, s + durOf(c), win)) return;
    Object.assign(c, c.genStyle.prev);
    delete c.genStyle;
  });
}

// music files whose tone, volume or fades an earlier run changed: put the old values back
function autoRestoreMusic(win) {
  audios.forEach((a) => {
    if (!a.genAudio) return;
    if (!autoOverlap(a.start, a.start + (a.srcEnd - a.srcStart), win)) return;
    Object.assign(a, a.genAudio.prev);
    delete a.genAudio;
    if (a.slot) setSlotVoice(a.slot, voiceOf(a));
  });
}

function autoClear(win) {
  autoRestoreCuts(win);
  autoRestoreStyle(win);
  autoRestoreMusic(win);
  // transitions an earlier run put on the clips (on the cuts that were already there)
  clips.forEach((c) => { if (c.trans && c.trans.gen) c.trans = null; });
  autoRemoveFrom(items, (x) => x.gen && autoOverlap(x.start, x.end, win));
  autoRemoveFrom(layers, (x) => x.gen && autoOverlap(x.start, x.end, win));
  autoRemoveFrom(sounds, (x) => x.gen && autoOverlap(x.start, x.start + 1, win));
  sel = null;
}

const autoHasGenerated = () => clips.some((c) => c.gen || c.genStyle || (c.trans && c.trans.gen)) || items.some((x) => x.gen) || layers.some((x) => x.gen) || sounds.some((x) => x.gen) || audios.some((a) => a.genAudio);

// ---------- cutting ----------
// Cuts the clips inside the window into pieces. ctx.cutPoints(a, b, grid) says where, ctx.pieceStyle(info) how each piece looks,
// and ctx.cutTransition(info) which transition goes on a cut. The pieces together last exactly as long as the clip did, so
// every beat stays where it was. Each piece takes its source from the ORIGINAL time of its start, so the music (or the clip's own
// sound) stays in step even when a piece is sped up or slowed down.
function autoCutClips(ctx) {
  let i = 0;
  while (i < clips.length) {
    const c = clips[i];
    const cs = startOf(i);
    const ce = cs + durOf(c);
    const a = Math.max(cs, ctx.win.t0);
    const b = Math.min(ce, ctx.win.t1);
    const cuttable = !c.ramp && !c.stut && !c.layout && !c.gen && !c.kept && c.speed > 0 && b - a > 0.6;
    if (!cuttable) { i++; continue; }

    const pts = [a].concat(ctx.cutPoints(a, b)).concat([b]);
    const groupId = ctx.run * 1000 + i;
    const originSeg = copyPiece(c, srcOfTau(c, a - cs), srcOfTau(c, b - cs));
    originSeg.trans = b >= ce - 1e-6 ? c.trans : null;
    const originJSON = JSON.stringify(originSeg);

    const head = a > cs + 0.02 ? [copyPiece(c, c.start, srcOfTau(c, a - cs))] : [];
    const tail = b < ce - 0.02 ? [copyPiece(c, srcOfTau(c, b - cs), c.end)] : [];
    if (tail.length) tail[0].trans = c.trans;
    const mid = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      const tA = pts[k];
      const tB = pts[k + 1];
      const len = tB - tA;
      if (len < 0.05) continue;
      const style = ctx.pieceStyle({ k, count: pts.length - 1, tA, tB, len }) || {};
      let speedP = c.speed * (style.speed || 1);
      let srcA = srcOfTau(c, tA - cs);
      let srcB = srcA + len * speedP;
      if (srcB > c.end + 1e-6) {                              // would run past the end of the clip: use the speed that just fits
        speedP = (c.end - srcA) / len;
        if (speedP < c.speed * 0.5) { speedP = c.speed; srcA = Math.max(c.start, c.end - len * speedP); }
        srcB = srcA + len * speedP;
      }
      const reps = style.stutter && style.stutter >= 2 && len / style.stutter >= 0.06 ? Math.round(style.stutter) : 1;
      for (let q = 0; q < reps; q++) {
        const sl = (len / reps) * speedP;
        const p = copyPiece(c, srcA, Math.min(c.end, srcA + sl), {
          speed: speedP,
          bass: style.bass !== undefined ? style.bass : c.bass,
          treble: style.treble !== undefined ? style.treble : c.treble,
          zoom: style.zoom || c.zoom,
          posX: style.posX !== undefined ? style.posX : c.posX,
          posY: style.posY !== undefined ? style.posY : c.posY,
          gen: { run: ctx.run, group: groupId }
        });
        mid.push({ clip: p, strong: !!style.strong && q === 0, stutter: reps > 1 });
      }
    }
    if (!mid.length) { i++; continue; }
    mid[0].clip.gen.origin = originJSON;
    // the transition that left the clip stays on its last piece
    mid[mid.length - 1].clip.trans = tail.length ? null : (b >= ce - 1e-6 ? c.trans : null);

    // transitions on the cuts between pieces
    for (let k = 0; k + 1 < mid.length; k++) {
      const x = mid[k];
      const y = mid[k + 1];
      if (x.stutter && y.stutter) continue;
      const lenX = durOf(x.clip);
      const lenY = durOf(y.clip);
      const tr = ctx.cutTransition({ k, strong: y.strong, lenX, lenY, count: mid.length });
      if (!tr) continue;
      const dur = Math.min(tr.dur, 0.42 * Math.min(lenX, lenY));
      if (dur < 0.1) continue;
      x.clip.trans = { type: tr.type, dur, gen: ctx.run };
      if (tr.snd) x.clip.trans.snd = tr.snd;
      ctx.report.trans++;
    }
    ctx.report.cuts += mid.length - 1;

    const all = head.concat(mid.map((m) => m.clip), tail);
    clips.splice(i, 1, ...all);
    i += all.length;
  }
}

// ---------- adding blocks (all tagged) ----------
function autoItem(ctx, fx, start, end, amount, p, extra) {
  if (!SHADERS[fx] || end - start < 0.05) return null;
  const it = Object.assign({ kind: 'effect', fx, start, end, amount, gen: ctx.run }, extra || {});
  if (p) it.p = p;
  items.push(it);
  return it;
}

// a sound that goes with a block, when the editor has a suggestion for it
function autoSound(ctx, owner, ownerType, gainLow, gainHigh) {
  const sg = suggestedSound(owner, ownerType);
  if (!sg || !sg.sfx) return null;
  return Object.assign({}, sg, { gain: Math.round(rBetween(ctx.r, gainLow, gainHigh) * 100) / 100 });
}

function autoText(ctx, presetId, text, start, end, over) {
  const L = newTextLayer(presetId, text, start, end);
  Object.assign(L, over || {});
  if (L.sizeMul) { L.size = Math.round(L.size * L.sizeMul * 1000) / 1000; delete L.sizeMul; }   // a bigger text changes the size, not the scale: the scale is left to the fitting
  if (L.upper) L.text = L.text.toUpperCase();
  L.gen = ctx.run;
  fitTextToCanvas(L);
  layers.push(L);
  ctx.report.texts++;
  return L;
}

// the side of the picture that the person is NOT on, at timeline time tt: 'top' or 'bottom', or null when we do not know
function autoSafeSide(tt) {
  try {
    const i = ownerAt(clamp(tt, 0, Math.max(0, totalDur() - 0.001)));
    const c = clips[i];
    const m = c && mediaOf(c);
    if (!m || !m.track || typeof Tracking === 'undefined') return null;
    const a = Tracking.anchor(m.track, 'head', srcTimeOf(i, tt));
    if (!a) return null;
    return a.y < 0.5 ? 'bottom' : 'top';
  } catch (e) {
    return null;
  }
}

// where a text goes: out of the way of the person when we know where they are
function autoTextY(ctx, tt, impact) {
  const side = autoSafeSide(tt);
  if (side === 'top') return rBetween(ctx.r, 0.15, 0.22);
  if (side === 'bottom') return rBetween(ctx.r, 0.78, 0.85);
  if (impact && rChance(ctx.r, 0.55)) return 0.5;
  return rChance(ctx.r, 0.5) ? rBetween(ctx.r, 0.15, 0.22) : rBetween(ctx.r, 0.78, 0.85);
}

// ---------- path: Velocity / Beat Drop ----------
const VELOCITY_WORDS = ['DROP', "LET'S GO", 'NO LIMITS', 'FULL SEND', 'RUN IT', 'HARDER', 'AGAIN', 'SPEED', 'ON FIRE', 'WATCH THIS', 'GO GO GO'];
const VELOCITY_STYLES = ['sticker', 'chunky', 'heavyblock', 'hotred', 'yellowtall', 'outlinetall', 'tallposter', 'retro', 'title'];
const VELOCITY_MOTIONS = ['tp_popletter', 'tp_riseword', 'tp_dropletter', 'pop', 'slam', 'tp_riseletter', 'tp_popword'];
const VELOCITY_COLORS = ['#e11d2e', '#ff2d95', '#ffd23f', '#7c3aed', '#00e5ff', '#111111'];
const VELOCITY_TRANS = ['tr_flashcut', 'tr_whipl', 'tr_whipr', 'tr_flashzoom', 'tr_strobecut', 'tr_zblur', 'tr_rgbsnap', 'tr_glitchjump', 'tr_stretch', 'tr_whipu', 'tr_whipd'];

function autoBeatEdit(ctx, cfg) {
  const { r, win, grid } = ctx;
  const beats = grid.beats;
  const barLen = 4;
  const dur = win.t1 - win.t0;
  // phrases of one bar (4 beats), each with a role: build, normal, drop or outro
  const phrases = [];
  for (let b = 0; b + 1 < beats.length; b += barLen) {
    const start = beats[b];
    const end = b + barLen < beats.length ? beats[b + barLen] : win.t1;
    if (end - start > 0.4) phrases.push({ start, end, first: b, role: 'normal' });
  }
  if (phrases.length < 2) phrases.push({ start: win.t0, end: win.t1, first: 0, role: 'normal' });
  phrases[0].role = 'build';
  phrases[phrases.length - 1].role = phrases.length > 2 ? 'outro' : 'normal';
  const dropAt = phrases.length >= 3 ? 1 + Math.floor(rBetween(r, phrases.length * 0.3, phrases.length * 0.7)) : -1;
  if (dropAt > 0 && dropAt < phrases.length - 1) phrases[dropAt].role = 'drop';
  const phraseAt = (t) => phrases.find((p) => t >= p.start - 1e-6 && t < p.end - 1e-6) || phrases[phrases.length - 1];
  const dropPhrase = phrases.find((p) => p.role === 'drop');

  // ---- cuts: more often in the drop, rarely while it builds ----
  const cutBeats = [];
  phrases.forEach((p) => {
    const nb = Math.max(1, Math.round((p.end - p.start) / (60 / grid.bpm)));
    const stepList = cfg.steps[p.role] || cfg.steps.normal;
    let k = p.role === 'build' ? 2 : 0;                     // never cut right at the very start
    while (k < nb) {
      const t = beats[Math.min(beats.length - 1, p.first + k)];
      if (t > win.t0 + 0.3 && t < win.t1 - 0.3 && (!cutBeats.length || t - cutBeats[cutBeats.length - 1].t > 0.28)) cutBeats.push({ t, strong: k === 0 });
      k += rPick(r, stepList);
    }
  });
  // the stutter goes on the beat just before the drop (and one more in the drop, sometimes)
  const stutterAt = new Set();
  if (dropPhrase && rChance(r, cfg.stutterBefore)) {
    const before = cutBeats.filter((c) => c.t < dropPhrase.start - 0.2 && c.t > dropPhrase.start - (60 / grid.bpm) * 1.6).pop();
    if (before) stutterAt.add(before.t);
  }
  if (dropPhrase && rChance(r, cfg.stutterIn)) {
    const inDrop = cutBeats.filter((c) => c.t >= dropPhrase.start + 0.4 && c.t < dropPhrase.end - 0.5);
    if (inDrop.length) stutterAt.add(rPick(r, inDrop).t);
  }
  const lastTrans = { type: null };
  let zflipUsed = false;
  autoCutClips(Object.assign(ctx, {
    cutPoints: (a, b) => cutBeats.filter((c) => c.t > a + 0.25 && c.t < b - 0.25).map((c) => c.t),
    pieceStyle: ({ tA, tB, len }) => {
      const ph = phraseAt(tA);
      const strong = cutBeats.some((c) => Math.abs(c.t - tA) < 0.02 && c.strong);
      const zoomList = cfg.zoom[ph.role] || cfg.zoom.normal;
      const zoom = rPick(r, zoomList);
      const style = { zoom, strong, posX: zoom > 1.05 ? rBetween(r, -0.04, 0.04) : 0, posY: zoom > 1.05 ? rBetween(r, -0.04, 0.04) : 0 };
      if (ph.role !== 'drop' && len > 0.45 && rChance(r, cfg.speedChance)) style.speed = rPick(r, cfg.speeds);
      if (cfg.tone) { if (ph.role === 'drop') { style.bass = Math.round(rBetween(r, 2, 5)); style.treble = 1; } else if (ph.role === 'build') { style.bass = 0; style.treble = -2; } }
      if (stutterAt.has(tA) || stutterAt.has(tB - len)) style.stutter = rPick(r, cfg.stutterReps);
      return style;
    },
    cutTransition: ({ strong }) => {
      if (!rChance(r, strong ? cfg.transP[0] : cfg.transP[1])) return null;
      let type = rPick(r, cfg.trans);
      if (cfg.zflip && !zflipUsed && rChance(r, 0.1)) { type = 'tr_zflip'; zflipUsed = true; }
      if (type === lastTrans.type) type = rPick(r, cfg.trans);
      lastTrans.type = type;
      const dur = type === 'tr_zflip' ? 0.45 : rBetween(r, cfg.transDur[0], cfg.transDur[1]);
      const sg = rChance(r, 0.65) ? autoSound(ctx, { type }, 'cut', 0.5, 0.85) : null;
      return { type, dur, snd: sg };
    }
  }));

  // ---- effects ----
  const budget = Math.ceil(dur / 2.5) + 2;
  let made = 0;
  const free = (fx, a, b) => !items.some((x) => x.gen === ctx.run && x.fx === fx && x.end > a && x.start < b);
  const addFx = (fx, a, b, amount, p, snd, extra) => {
    if (made >= budget && !(extra && extra.must)) return null;
    if (!free(fx, a, b)) return null;
    const it = autoItem(ctx, fx, Math.max(win.t0, a), Math.min(win.t1, b), amount, p, extra && extra.fade ? { fadeIn: extra.fade[0], fadeOut: extra.fade[1] } : { fadeIn: 0, fadeOut: 0.08 });
    if (!it) return null;
    made++;
    if (snd) { const sg = autoSound(ctx, it, 'item', 0.5, 0.8); if (sg) it.snd = sg; }
    return it;
  };
  const punch = (a, b, amount) => {
    if (addFx('zoompunch', a, b, amount, { bpm: Math.round(grid.bpm), zoom: Math.round(rBetween(r, 22, 42)), snap: rPick(r, [3, 4, 5]), split: Math.round(rBetween(r, 20, 55)) }, false, { fade: [0, 0.12] })) ctx.report.punches++;
  };
  phrases.forEach((p) => {
    const bl = 60 / grid.bpm;
    if (p.role === 'build') {
      if (rChance(r, 0.65)) punch(p.start, p.end, rBetween(r, 0.45, 0.7));
    } else if (p.role === 'drop') {
      punch(p.start, p.end, 1);
      const flash = rChance(r, 0.5) ? 'camflash' : 'colorflash';
      addFx(flash, p.start, p.start + bl * 0.6, 1, flash === 'colorflash' ? { bpm: Math.round(grid.bpm), snap: 5, color: 80 } : null, true, { must: true });
      if (rChance(r, 0.6)) addFx(rPick(r, ['shake', 'rgbsplit', 'chroma']), p.start + bl * 2, p.start + bl * 2.5, rBetween(r, 0.6, 1), null, true);
    } else {
      if (rChance(r, 0.5)) punch(p.start, p.start + (p.end - p.start) * rPick(r, [0.5, 1]), rBetween(r, 0.5, 0.85));
      if (rChance(r, 0.3)) addFx(rPick(r, ['rgbsplit', 'chroma', 'shake']), p.start, p.start + bl * 0.5, rBetween(r, 0.5, 0.9), null, rChance(r, 0.5));
      if (rChance(r, 0.12)) addFx('strobe', p.start + bl, p.start + bl * 1.4, rBetween(r, 0.5, 0.8), null, false);
    }
  });

  // ---- a riser into the drop and a boom on it ----
  if (cfg.dropSounds && dropPhrase) {
    const riseAt = Math.max(win.t0, dropPhrase.start - (60 / grid.bpm) * 3);
    if (dropPhrase.start - riseAt > 0.6) { const x = makeSound('riser', riseAt); x.gain = Math.round(rBetween(r, 0.5, 0.75) * 100) / 100; x.gen = ctx.run; ctx.report.sounds++; }
    const bm = makeSound('boom', dropPhrase.start); bm.gain = Math.round(rBetween(r, 0.7, 0.95) * 100) / 100; bm.gen = ctx.run; ctx.report.sounds++;
  }

  // ---- text and a cutout accent ----
  const accentPhrase = dropPhrase && rChance(r, cfg.accentChance) ? dropPhrase : null;
  if (accentPhrase) {
    const e = Math.min(accentPhrase.start + Math.min(1.4, (accentPhrase.end - accentPhrase.start) * 0.9), win.t1);
    const word = ctx.title ? ctx.title : rPick(r, cfg.words);
    const L = newCutoutLayer(word, accentPhrase.start, e, { cardColor: rPick(r, VELOCITY_COLORS), size: 0.2, animIn: { type: 'fade', dur: 0.1 }, animOut: { type: 'zoomthrough', dur: 0.6 }, gen: ctx.run });
    fitTextToCanvas(L);
    layers.push(L);
    ctx.report.cutouts++;
  }
  const textCount = clamp(Math.round(dur / cfg.textEvery), 1, 4);
  const spots = phrases.filter((p) => p !== accentPhrase && p.role !== 'outro').sort(() => r() - 0.5).slice(0, textCount).sort((x, y) => x.start - y.start);
  const usedWords = new Set();
  spots.forEach((p, n) => {
    const len = Math.min(rBetween(r, 1.2, 2.4), p.end - p.start + 0.4);
    const s = p.start + 0.02;
    let word = n === 0 && ctx.title ? ctx.title : rPick(r, cfg.words);
    let guard = 0;
    while (usedWords.has(word) && guard++ < 8) word = rPick(r, cfg.words);
    usedWords.add(word);
    const motion = rPick(r, cfg.motions);
    const inAnim = { type: motion, dur: motion.startsWith('tp_') ? rBetween(r, 0.5, 0.9) : 0.35 };
    const L = autoText(ctx, rPick(r, cfg.styles), word, s, Math.min(win.t1, s + len), {
      y: autoTextY(ctx, s, true),
      animIn: inAnim,
      animOut: { type: rPick(r, ['fade', 'fade', 'none']), dur: 0.25 }
    });
    if (rChance(r, 0.55)) { const sg = autoSound(ctx, L, 'layer', 0.45, 0.7); if (sg) L.snd = sg; }
  });
}

// ---------- path configs for the beat edit ----------
const VELOCITY_CFG = {
  steps: { drop: [1, 1, 2], build: [4, 2], outro: [4, 2], normal: [2, 2, 1, 4] },
  zoom: { drop: [1.12, 1.2, 1.28, 1], build: [1, 1, 1.06], outro: [1, 1.06], normal: [1, 1.06, 1.12, 1.2] },
  stutterBefore: 0.85, stutterIn: 0.4, stutterReps: [4, 6],
  speedChance: 0.18, speeds: [0.7, 0.8, 1.25],
  trans: VELOCITY_TRANS, transP: [0.6, 0.22], transDur: [0.16, 0.3], zflip: true,
  accentChance: 0.4, words: VELOCITY_WORDS, styles: VELOCITY_STYLES, motions: VELOCITY_MOTIONS, textEvery: 6,
  tone: false, dropSounds: false
};
function autoBuildVelocity(ctx) { autoBeatEdit(ctx, VELOCITY_CFG); }

// ---------- path: Music Edit ----------
const MUSIC_WORDS = ['TURN IT UP', 'DROP IT', 'FEEL THIS', 'LOUDER', 'ON REPEAT', 'BASS', 'ENERGY', 'ONE MORE TIME'];
const MUSIC_STYLES = ['neon', 'retro', 'sticker', 'chunky', 'heavyblock', 'terminal', 'tallposter'];
const MUSIC_MOTIONS = ['tp_popletter', 'tp_riseletter', 'tp_middleletter', 'pop', 'tp_popword', 'tp_fadeletter'];
// four grooves: the run picks one, so two music edits do not feel the same
const MUSIC_GROOVES = {
  fourfloor: { name: 'four on the floor', steps: { drop: [1, 2], build: [4], outro: [4], normal: [2, 2, 2, 4] }, zoom: { drop: [1.1, 1.18, 1.1], build: [1, 1.05], outro: [1], normal: [1, 1.08, 1] }, stutterBefore: 0.6, stutterIn: 0.2, stutterReps: [4], speedChance: 0.05, speeds: [0.85], trans: ['tr_whipl', 'tr_whipr', 'tr_flashcut', 'tr_zblur'], transP: [0.5, 0.15], transDur: [0.15, 0.25] },
  halftime: { name: 'half-time', steps: { drop: [2, 4], build: [4], outro: [4], normal: [4, 4, 2] }, zoom: { drop: [1.15, 1.25], build: [1, 1.05], outro: [1], normal: [1, 1.1] }, stutterBefore: 0.9, stutterIn: 0.3, stutterReps: [4, 6], speedChance: 0.45, speeds: [0.6, 0.7, 0.75], trans: ['tr_zblur', 'tr_stretch', 'tr_whipu', 'tr_whipd'], transP: [0.5, 0.2], transDur: [0.2, 0.35] },
  rush: { name: 'rush', steps: { drop: [1, 1], build: [2, 1], outro: [2], normal: [1, 2, 1] }, zoom: { drop: [1.18, 1.28, 1.35], build: [1.06, 1.12], outro: [1.06], normal: [1.08, 1.18, 1.25] }, stutterBefore: 0.9, stutterIn: 0.6, stutterReps: [6, 8], speedChance: 0.12, speeds: [1.25, 1.4], trans: ['tr_flashcut', 'tr_strobecut', 'tr_rgbsnap', 'tr_glitchjump', 'tr_flashzoom'], transP: [0.75, 0.4], transDur: [0.12, 0.22] },
  smooth: { name: 'smooth', steps: { drop: [2, 4], build: [4, 8], outro: [8], normal: [4, 4, 8] }, zoom: { drop: [1.08, 1.12], build: [1, 1.04], outro: [1], normal: [1, 1.05] }, stutterBefore: 0.3, stutterIn: 0.1, stutterReps: [4], speedChance: 0.2, speeds: [0.8, 0.9], trans: ['tr_blur', 'tr_fade', 'tr_zblur', 'tr_dip'], transP: [0.6, 0.3], transDur: [0.3, 0.5] }
};

// the music itself: small, tasteful changes to the audio files that play in the window (given back by Remix)
function autoTweakMusic(ctx) {
  const { r, win } = ctx;
  let n = 0;
  audios.forEach((a) => {
    const len = (a.srcEnd - a.srcStart) / 1;
    if (!autoOverlap(a.start, a.start + len, win)) return;
    if (!a.genAudio) a.genAudio = { prev: { volume: a.volume, bass: a.bass, treble: a.treble, pitch: a.pitch, fadeIn: a.fadeIn, fadeOut: a.fadeOut, fade: a.fade } };
    a.bass = Math.round(rBetween(r, 2, 5));
    a.treble = Math.round(rBetween(r, -1, 2));
    a.volume = clamp(Math.round((a.volume || 1) * rBetween(r, 0.96, 1.08) * 100) / 100, 0.3, 1.6);
    if (rChance(r, 0.12)) a.pitch = rChance(r, 0.5) ? 1 : -1;
    if (a.start >= win.t0 - 0.3) a.fadeIn = Math.round(rBetween(r, 0.4, 0.9) * 10) / 10;
    if (a.start + len <= win.t1 + 0.5) a.fadeOut = Math.round(rBetween(r, 1.2, 2.4) * 10) / 10;
    if (a.slot) setSlotVoice(a.slot, voiceOf(a));
    n++;
  });
  return n;
}

function autoBuildMusic(ctx) {
  const key = rPick(ctx.r, Object.keys(MUSIC_GROOVES));
  const g = MUSIC_GROOVES[key];
  const cfg = Object.assign({}, g, {
    zflip: true, accentChance: 0.5, words: MUSIC_WORDS, styles: MUSIC_STYLES, motions: MUSIC_MOTIONS, textEvery: 8,
    tone: true, dropSounds: true
  });
  autoBeatEdit(ctx, cfg);
  const tweaked = autoTweakMusic(ctx);
  ctx.report.notes.unshift(g.name + ' groove');
  if (tweaked) ctx.report.notes.push('music tone and volume nudged');
  if (audios.some((a) => a.genAudio && a.pitch)) ctx.report.notes.push('one-semitone key change on the music');
}

// ---------- path: Lyric Video ----------
// the lyric lines inside the window as { start, end, text } (timeline seconds): from the .srt file (exact), or the typed lyrics
// spread over the beats
function autoLyricCues(ctx) {
  const { win, grid } = ctx;
  if (autoState.srt && autoState.srt.cues.length) {
    return autoState.srt.cues.filter((c) => c.end > win.t0 && c.start < win.t1).map((c) => ({ start: Math.max(win.t0, c.start), end: Math.min(win.t1, Math.max(c.end, c.start + 0.5)), text: c.text }));
  }
  const lines = (ctx.lyrics || '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const bt = grid.found ? grid.beats : [];
  const dur = win.t1 - win.t0;
  const starts = lines.map((_, i) => (bt.length >= lines.length ? bt[Math.min(bt.length - 1, Math.round((i * bt.length) / lines.length))] : win.t0 + (i * dur) / lines.length));
  return lines.map((text, i) => ({ start: starts[i], end: Math.min(win.t1, (starts[i + 1] !== undefined ? starts[i + 1] - 0.06 : win.t1)), text }));
}

// ---------- the look of the lyric lines ----------
// three core styles. Everything about a style is in this table: font, weight, capitals, spacing and the plain colour.
const LYRIC_STYLES = [
  { id: 'modern', name: 'Modern (smooth sans)', font: 'Outfit', bold: true, upper: false, tracking: 0.01, color: '#ffffff' },
  { id: 'street', name: 'Street (bold rap display)', font: 'Anton', bold: false, upper: true, tracking: 0.03, color: '#ffffff' },
  { id: 'editorial', name: 'Editorial (medieval accent)', font: 'Cinzel', bold: true, upper: false, tracking: 0.06, color: '#f2d9a0' }
];
const LYRIC_BUBBLE_FONT = 'Bowlby One';

// ONE size for the whole video, matched to the shape of the picture: a wide picture, a square one and a tall phone picture
// all get text that is about equally big for their size. It is a fraction of the picture height (like every text size here).
function autoLyricSize() {
  const W = canvas.width;
  const H = canvas.height;
  const wide = clamp((1.78 - W / H) / 1.22, 0, 1);               // 0 for 16:9 or wider, 1 for 9:16
  return Math.round((0.05 * Math.sqrt(W * H) * (1 + 0.3 * wide)) / H * 10000) / 10000;
}

// a line wraps onto more lines at the spaces, to fit inside maxW pixels with this font. Two lines are cut as evenly as possible.
function autoWrapLyric(text, fontCss, spacingPx, maxW) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return t;
  const g = document.createElement('canvas').getContext('2d');
  g.font = fontCss;
  if ('letterSpacing' in g) g.letterSpacing = spacingPx + 'px';
  const wid = (x) => g.measureText(x).width;
  if (wid(t) <= maxW) return t;
  const words = t.split(' ');
  if (words.length === 1) return t;
  // two lines: the cut that makes the longer line as short as possible
  let best = -1;
  let bestW = Infinity;
  for (let i = 1; i < words.length; i++) {
    const w = Math.max(wid(words.slice(0, i).join(' ')), wid(words.slice(i).join(' ')));
    if (w < bestW) { bestW = w; best = i; }
  }
  if (bestW <= maxW) return words.slice(0, best).join(' ') + '\n' + words.slice(best).join(' ');
  // still too wide: fill line after line
  const out = [];
  let cur = '';
  words.forEach((w) => {
    const tryLine = cur ? cur + ' ' + w : w;
    if (cur && wid(tryLine) > maxW) { out.push(cur); cur = w; } else cur = tryLine;
  });
  if (cur) out.push(cur);
  return out.join('\n');
}

// the font of the lyrics and its colour, from the choices on the Auto tab
function autoLyricLook() {
  const st = LYRIC_STYLES.find((x) => x.id === autoState.lyricStyle) || LYRIC_STYLES[0];
  let font = autoState.lyricFont || st.font;
  let bold = autoState.lyricFont ? fontInfo(font).bold !== false : st.bold;
  if (autoState.lyricColor === 'bubble' && !autoState.lyricFont) { font = LYRIC_BUBBLE_FONT; bold = false; }
  return { st, font, bold, upper: st.upper, tracking: st.tracking };
}

// the fonts have to be loaded before the text is measured, or the lines would wrap by the width of a stand-in font
async function autoLoadLyricFont() {
  const look = autoLyricLook();
  try { await Promise.all([document.fonts.load((look.bold ? '700 ' : '400 ') + '40px "' + look.font + '"', 'Abc'), document.fonts.load('400 40px "' + look.font + '"', 'Abc')]); } catch (e) { /* it falls back to a normal font */ }
}

const LYRIC_MOTIONS = {
  glide: { type: 'slideup', dur: 0.5 },
  pop: { type: 'pop', dur: 0.3 },
  wave: { type: 'tp_waveletter', dur: 0.6 },
  sweep: { type: 'slideright', dur: 0.45, glow: true },
  fade: { type: 'fade', dur: 0.5, soft: true },        // fades in softly, stays, fades out softly (no movement)
  swoop: { type: 'tp_swoopword', dur: 0.6 },          // the words fly in from the side, one after the other
  zoom: { type: 'tp_zoomword', dur: 0.55 },           // the words start big and settle down
  drop: { type: 'tp_dropword', dur: 0.7 },            // the words drop in and bounce
  stretch: { type: 'tp_stretchletter', dur: 0.7 },    // the letters shoot up from tall and thin
  unfold: { type: 'tp_unfoldletter', dur: 0.7 }       // the letters open out like folded paper
};

function autoBuildLyric(ctx) {
  const { r, win } = ctx;
  const dur = win.t1 - win.t0;
  const cues = autoLyricCues(ctx);
  if (!cues.length) { ctx.report.notes.push('no lyric lines fall inside this time range'); return; }
  // behind the lyrics: only a darkening, a vignette, or both. Nothing moves, bounces or pulses.
  if (autoState.lyricBg !== 'vignette') {
    const dim = newColorLayer('#000000', win.t0, win.t1, { opacity: 0.45, animIn: { type: 'fade', dur: Math.min(1, dur / 4) }, animOut: { type: 'fade', dur: Math.min(1, dur / 4) } });
    dim.gen = ctx.run;
    layers.push(dim);
    ctx.report.looks = 1;
  }
  if (autoState.lyricBg !== 'darken') {
    const it = autoItem(ctx, 'vignette', win.t0, win.t1, 0.5, null, { fadeIn: 1, fadeOut: 1 });
    if (it) ctx.report.effects++;
  }
  // one look for every line
  const look = autoLyricLook();
  const baseSize = autoLyricSize();
  const size = Math.round(baseSize * (autoState.lyricSizePct / 100) * 10000) / 10000;
  const px = Math.max(8, Math.round(size * canvas.height));
  const fontCss = (look.bold ? '700 ' : '400 ') + px + 'px "' + look.font + '", "Segoe UI", Arial, sans-serif';
  const maxW = canvas.width * 0.82;
  const bubble = autoState.lyricColor === 'bubble';
  const rainbow = autoState.lyricColor === 'flow' || autoState.lyricColor === 'roygbiv' || autoState.lyricColor === 'bivroyg' ? autoState.lyricColor : undefined;
  const motionIds = ['glide', 'pop', 'wave', 'sweep', 'fade', 'swoop', 'zoom', 'drop', 'stretch', 'unfold'];
  const grow = autoState.lyricGrow || 0;
  cues.forEach((c, i) => {
    const next = cues[i + 1];
    const s = Math.max(win.t0, c.start - 0.04);
    let e = Math.min(win.t1, Math.max(c.end, s + 0.6));
    if (next && next.start > s && e > next.start - 0.02) e = Math.max(s + 0.4, next.start - 0.02);
    const shown = look.upper ? c.text.toUpperCase() : c.text;
    const text = autoWrapLyric(shown, fontCss, look.tracking * px, maxW);
    // position: top, middle, bottom, or "off" = the side of the picture the person is not on
    let y = autoState.lyricPos === 'top' ? 0.16 : autoState.lyricPos === 'middle' ? 0.5 : 0.84;
    if (autoState.lyricPos === 'off') y = (autoSafeSide((s + e) / 2) || 'bottom') === 'top' ? 0.16 : 0.84;
    const motionId = autoState.lyricAnim === 'mix' ? rPick(r, motionIds) : autoState.lyricAnim;
    const motion = LYRIC_MOTIONS[motionId] || LYRIC_MOTIONS.glide;
    // words growing bigger needs the words to come in one by one: the plain motions become their word-by-word kind
    let mType = motion.type;
    let mDur = motion.dur;
    if (motion.soft) mDur = clamp((e - s) * 0.35, 0.2, 0.7);          // a soft fade: in and out take the same time
    if (grow > 0 && !motion.soft) {
      mType = { slideup: 'tp_riseword', pop: 'tp_popword', slideright: 'tp_swoopword' }[mType] || mType;
      mDur = clamp((e - s) * 0.6, 0.6, 1.4);
    }
    const over = {
      size, font: look.font, bold: look.bold, italic: false, upper: look.upper, tracking: look.tracking,
      color: look.st.color, fillAlpha: 1, stroke: false, glow: !!motion.glow, bg: false, align: 'center', x: 0.5, y, lineH: 1.12,
      shadow: true, shadowAmt: 0.55, rainbow,
      animIn: { type: mType, dur: mDur },
      animOut: { type: 'fade', dur: motion.soft ? mDur : 0.2 }
    };
    if (grow > 0) over.grow = grow;
    if (bubble) Object.assign(over, { color: '#ffffff', fillAlpha: 0.16, stroke: true, strokeColor: '#ffffff', strokeW: 0.03, shadow: false, glow: true });
    const L = autoText(ctx, 'caption', text, s, e, over);
    // remembered so the size slider can change every lyric line later (and wrap it again)
    L.lyricSrc = shown;
    L.lyricBase = baseSize;
    L.lyricWrapped = L.text;
    ctx.report.lines++;
  });
}

// the Lyric size slider: changes EVERY lyric line already on the timeline in one go (and wraps each one again for its new size).
// A line whose words you edited by hand keeps your words and only gets the new size.
function autoResizeLyrics() {
  const mine = layers.filter((L) => L.lyricSrc);
  if (!mine.length) return 0;
  checkpoint();
  const pct = autoState.lyricSizePct / 100;
  mine.forEach((L) => {
    const size = Math.round(L.lyricBase * pct * 10000) / 10000;
    const px = Math.max(8, Math.round(size * canvas.height));
    const fontCss = (L.bold ? '700 ' : '400 ') + px + 'px "' + L.font + '", "Segoe UI", Arial, sans-serif';
    L.size = size;
    if (L.text === L.lyricWrapped) {
      L.text = autoWrapLyric(L.lyricSrc, fontCss, (L.tracking || 0) * px, canvas.width * 0.82);
      L.lyricWrapped = L.text;
    }
    L.scale = 1;                       // the fitting measures again and only shrinks a line that is still too wide
    fitTextToCanvas(L);
  });
  dirty = true;
  renderTimeline();
  renderInspector();
  return mine.length;
}

// ---------- path: Clean / Editorial ----------
const CLEAN_WORDS = ['Slow down', 'Made quiet', 'Soft light', 'Simple things', 'Still here', 'A quiet moment', 'Take your time'];
const CLEAN_STYLES = ['whisper', 'luxe', 'editorial', 'goldscript'];
const CLEAN_TRANS = ['tr_fade', 'tr_dip', 'tr_blur', 'tr_leak', 'tr_fade'];
const CLEAN_LOOKS = [
  { name: 'charcoal', c1: '#0f0f12', c2: '#2a2a33' },
  { name: 'sand', c1: '#e9e1d6', c2: '#cbbfae' },
  { name: 'forest', c1: '#1c2b2d', c2: '#0d1517' },
  { name: 'plum', c1: '#2b1f2e', c2: '#120d14' },
  { name: 'slate', c1: '#1b2430', c2: '#3b4a5f' }
];

function autoBuildClean(ctx) {
  const { r, win, grid } = ctx;
  const dur = win.t1 - win.t0;
  // ---- one calm look for the whole run ----
  const mode = rWeighted(r, ['color', 'gradient', 'blur'], [3, 3, 2]);
  const look = rPick(r, CLEAN_LOOKS);
  const framed = rChance(r, 0.65);
  const zoom = Math.round(rBetween(r, 0.88, 0.95) * 100) / 100;
  const round = Math.round(rBetween(r, 0.03, 0.08) * 100) / 100;
  const angle = Math.round(rBetween(r, 60, 120));

  // ---- a few long pieces, with soft transitions on the cuts ----
  const beats = grid.beats;
  const cuts = [];
  let last = win.t0;
  beats.forEach((t) => {
    if (t - last >= (cuts.length ? rBetween(r, 3.2, 6) : rBetween(r, 3.5, 6)) && t < win.t1 - 2) { cuts.push(t); last = t; }
  });
  autoCutClips(Object.assign(ctx, {
    cutPoints: (a, b) => cuts.filter((t) => t > a + 1.5 && t < b - 1.5),
    pieceStyle: () => ({ zoom: 1, posX: 0, posY: 0 }),
    cutTransition: ({ lenX, lenY }) => {
      if (!rChance(r, 0.8)) return null;
      return { type: rPick(r, CLEAN_TRANS), dur: rBetween(r, 0.55, 1.0), snd: null };
    }
  }));

  // ---- the look: background, frame ----
  clips.forEach((c, i) => {
    const s = startOf(i);
    if (!autoOverlap(s, s + durOf(c), win)) return;
    if (c.layout) return;
    if (!c.genStyle) c.genStyle = { prev: { zoom: c.zoom, posX: c.posX, posY: c.posY, bgMode: c.bgMode, bgColor: c.bgColor, bgColor2: c.bgColor2, bgAngle: c.bgAngle, shape: c.shape, round: c.round, fit: c.fit, fitAuto: c.fitAuto } };
    c.bgMode = mode;
    c.bgColor = look.c1;
    c.bgColor2 = look.c2;
    c.bgAngle = angle;
    if (framed) { c.zoom = zoom; c.posX = 0; c.posY = 0; c.shape = 'rect'; c.round = round; }
    ctx.report.looks = 1;
  });

  // ---- soft effects ----
  const soft = (fx, a, b, amount, fade) => { const it = autoItem(ctx, fx, Math.max(win.t0, a), Math.min(win.t1, b), amount, null, { fadeIn: fade, fadeOut: fade }); if (it) ctx.report.effects++; return it; };
  if (rChance(r, 0.9)) soft('vignette', win.t0, win.t1, Math.round(rBetween(r, 0.3, 0.55) * 100) / 100, Math.min(1.2, dur / 4));
  if (rChance(r, 0.7)) soft('grain', win.t0, win.t1, Math.round(rBetween(r, 0.15, 0.3) * 100) / 100, Math.min(1, dur / 4));
  if (rChance(r, 0.45)) { const a = win.t0 + dur * rBetween(r, 0.1, 0.5); soft(rPick(r, ['softfocus', 'bloom']), a, Math.min(win.t1, a + rBetween(r, 3, 6)), Math.round(rBetween(r, 0.15, 0.3) * 100) / 100, 0.8); }
  const edges = [win.t0].concat(cuts, [win.t1]);
  for (let k = 0; k + 1 < edges.length; k++) {
    if (edges[k + 1] - edges[k] >= 3 && rChance(r, 0.6)) soft('pushin', edges[k], edges[k + 1], Math.round(rBetween(r, 0.4, 0.7) * 100) / 100, 0.6);
  }

  // ---- one or two quiet texts ----
  const count = dur > 20 ? 2 : 1;
  const used = new Set();
  for (let n = 0; n < count; n++) {
    const s = win.t0 + dur * (n === 0 ? rBetween(r, 0.06, 0.18) : rBetween(r, 0.5, 0.7));
    const len = rBetween(r, 3, 4.5);
    let word = n === 0 && ctx.title ? ctx.title : rPick(r, CLEAN_WORDS);
    let guard = 0;
    while (used.has(word) && guard++ < 8) word = rPick(r, CLEAN_WORDS);
    used.add(word);
    const motion = rPick(r, ['fade', 'tp_fadeword', 'tp_riseword', 'fade']);
    const inAnim = { type: motion, dur: motion === 'fade' ? 0.9 : 1.1 };
    if (motion.startsWith('tp_')) { inAnim.ease = 'inout'; inAnim.stagger = 0.5; }
    autoText(ctx, rPick(r, CLEAN_STYLES), word, s, Math.min(win.t1, s + len), {
      y: dur > 0 ? (autoSafeSide(s) === 'top' ? 0.2 : 0.8) : 0.8,
      animIn: inAnim,
      animOut: { type: 'fade', dur: 0.7 }
    });
  }
}

// ---------- shared: a framed look (a colour or gradient behind a smaller, rounded clip) ----------
function autoApplyLook(ctx, look) {
  clips.forEach((c, i) => {
    const s0 = startOf(i);
    if (!autoOverlap(s0, s0 + durOf(c), ctx.win) || c.layout) return;
    if (!c.genStyle) c.genStyle = { prev: { zoom: c.zoom, posX: c.posX, posY: c.posY, bgMode: c.bgMode, bgColor: c.bgColor, bgColor2: c.bgColor2, bgAngle: c.bgAngle, shape: c.shape, round: c.round, fit: c.fit, fitAuto: c.fitAuto } };
    c.bgMode = look.mode;
    c.bgColor = look.c1;
    c.bgColor2 = look.c2;
    c.bgAngle = look.angle;
    if (look.framed) { c.zoom = look.zoom; c.posX = 0; c.posY = 0; c.shape = 'rect'; c.round = look.round; }
    ctx.report.looks = 1;
  });
}

// the nearest beat to a time (or the time itself when there are no beats)
function autoSnap(grid, t) {
  if (!grid.found || !grid.beats.length) return t;
  let best = grid.beats[0];
  grid.beats.forEach((b) => { if (Math.abs(b - t) < Math.abs(best - t)) best = b; });
  return best;
}

// cut times: steps of random size (min..max seconds), snapped to the beats when they are known
function autoSteppedCuts(ctx, first, min, max, lead) {
  const out = [];
  let t = ctx.win.t0 + first;
  while (t < ctx.win.t1 - (lead || 1)) {
    const c = autoSnap(ctx.grid, t);
    if (c > ctx.win.t0 + 0.6 && c < ctx.win.t1 - 0.6 && (!out.length || c - out[out.length - 1] > 0.7)) out.push(c);
    t += ctx.r() * (max - min) + min;
  }
  return out;
}

// ---------- path: Hook / Short-Form ----------
const HOOK_WORDS = ['WAIT FOR IT', 'WATCH THIS', 'STOP SCROLLING', 'NOBODY TELLS YOU THIS', 'THIS CHANGES EVERYTHING', 'YOU NEED TO SEE THIS', 'WAIT FOR THE END', 'TRY THIS'];
const HOOK_AFTER = ['FOLLOW FOR MORE', 'PART 2', 'SAVE THIS', 'SEND THIS', 'WATCH TILL THE END'];
const HOOK_STYLES = ['sticker', 'chunky', 'yellowtall', 'heavyblock', 'hotred', 'title', 'outlinetall'];
const HOOK_MOTIONS = ['tp_popword', 'tp_riseword', 'slam', 'pop', 'tp_popletter'];

function autoBuildHook(ctx) {
  const { r, win, grid } = ctx;
  const dur = win.t1 - win.t0;
  const cuts = autoSteppedCuts(ctx, rBetween(r, 1.5, 2.3), 1.2, 2.6, 1);
  autoCutClips(Object.assign(ctx, {
    cutPoints: (a, b) => cuts.filter((t) => t > a + 0.4 && t < b - 0.4),
    // punch-ins: every other piece is closer
    pieceStyle: ({ k }) => (k % 2 === 1 || rChance(r, 0.25)
      ? { zoom: rPick(r, [1.1, 1.16, 1.22, 1.3]), posX: rBetween(r, -0.04, 0.04), posY: rBetween(r, -0.04, 0.04), strong: true }
      : { zoom: 1, posX: 0, posY: 0 }),
    cutTransition: () => {
      if (!rChance(r, 0.15)) return null;
      const type = rPick(r, ['tr_flashcut', 'tr_whipl', 'tr_whipr', 'tr_zblur']);
      return { type, dur: 0.18, snd: rChance(r, 0.6) ? autoSound(ctx, { type }, 'cut', 0.5, 0.8) : null };
    }
  }));
  // a quick push at the very start, so the first second is not still
  if (rChance(r, 0.7)) {
    const it = autoItem(ctx, 'zoompunch', win.t0, Math.min(win.t1, win.t0 + 1.6), Math.round(rBetween(r, 0.5, 0.8) * 100) / 100,
      { bpm: Math.round(grid.bpm), zoom: Math.round(rBetween(r, 20, 36)), snap: 4, split: 30 }, { fadeIn: 0, fadeOut: 0.15 });
    if (it) ctx.report.punches++;
  }
  // the hook: big, bold, in the first two seconds, out of the person's way
  const hookLen = Math.min(rBetween(r, 1.8, 2.6), dur * 0.5);
  const motion = rPick(r, HOOK_MOTIONS);
  const L = autoText(ctx, rPick(r, HOOK_STYLES), ctx.title || rPick(r, HOOK_WORDS), win.t0 + 0.08, win.t0 + 0.08 + hookLen, {
    y: autoTextY(ctx, win.t0 + 0.3, false),
    animIn: { type: motion, dur: motion.startsWith('tp_') ? rBetween(r, 0.4, 0.7) : 0.3 },
    animOut: { type: rPick(r, ['fade', 'none']), dur: 0.2 }
  });
  const sg = autoSound(ctx, L, 'layer', 0.55, 0.85);
  if (sg) L.snd = sg;
  // sometimes a small line later (a call to action)
  if (dur > 8 && rChance(r, 0.6)) {
    const s = win.t0 + dur * rBetween(r, 0.55, 0.8);
    autoText(ctx, 'caption', rPick(r, HOOK_AFTER), s, Math.min(win.t1, s + rBetween(r, 1.4, 2.0)), {
      y: autoTextY(ctx, s, false),
      animIn: { type: 'pop', dur: 0.3 },
      animOut: { type: 'fade', dur: 0.25 }
    });
  }
}

// ---------- path: Raw / Street / Gritty ----------
const RAW_WORDS = ['NO CAP', 'STREETS', 'RAW', 'UNFILTERED', 'ONE TAKE', 'REAL ONE', 'LATE NIGHT', 'NO RULES', 'DAY ONE'];
const RAW_STYLES = ['terminal', 'sticker', 'chunky', 'retro'];
const RAW_MOTIONS = ['tp_riseletter', 'tp_popletter', 'tp_dropletter', 'tp_fadeletter', 'tp_riseword', 'tp_middleletter', 'tp_popword'];
const RAW_ORDERS = ['forward', 'backward', 'center', 'random'];
const RAW_EASES = ['out', 'back', 'bounce', 'inout'];
const RAW_TRANS = ['tr_glitchjump', 'tr_stutter', 'tr_datamosh', 'tr_rgbsnap', 'tr_strobecut', 'tr_noise'];

function autoBuildRaw(ctx) {
  const { r, win, grid } = ctx;
  const dur = win.t1 - win.t0;
  // uneven cuts: one beat, two beats, three beats... never a steady rhythm
  const cuts = [];
  const bl = 60 / grid.bpm;
  let t = win.t0 + bl * rPick(r, [1, 2, 3]);
  while (t < win.t1 - 0.6) {
    const c = autoSnap(grid, t);
    if (c > win.t0 + 0.5 && c < win.t1 - 0.5 && (!cuts.length || c - cuts[cuts.length - 1] > 0.3)) cuts.push(c);
    t += bl * rPick(r, [1, 1, 2, 3]);
  }
  autoCutClips(Object.assign(ctx, {
    cutPoints: (a, b) => cuts.filter((x) => x > a + 0.25 && x < b - 0.25),
    pieceStyle: ({ len }) => {
      const st = { zoom: rPick(r, [1, 1, 1.08, 1.15]), strong: rChance(r, 0.4) };
      if (st.zoom > 1) { st.posX = rBetween(r, -0.05, 0.05); st.posY = rBetween(r, -0.05, 0.05); }
      if (len > 0.4 && rChance(r, 0.22)) st.speed = rPick(r, [0.75, 1.3]);
      return st;
    },
    cutTransition: ({ strong }) => {
      if (!rChance(r, strong ? 0.45 : 0.2)) return null;
      const type = rPick(r, RAW_TRANS);
      return { type, dur: rBetween(r, 0.12, 0.25), snd: rChance(r, 0.8) ? autoSound(ctx, { type }, 'cut', 0.55, 0.9) : null };
    }
  }));
  // rough texture all the way through, plus camera wobble
  const tex = (fx, amount, fade) => { const it = autoItem(ctx, fx, win.t0, win.t1, amount, null, { fadeIn: fade, fadeOut: fade }); if (it) ctx.report.effects++; };
  if (rChance(r, 0.85)) tex(rPick(r, ['vhs', 'filmdust', 'crt']), Math.round(rBetween(r, 0.3, 0.55) * 100) / 100, Math.min(0.8, dur / 5));
  if (rChance(r, 0.7)) tex('grain', Math.round(rBetween(r, 0.2, 0.35) * 100) / 100, 0.5);
  if (rChance(r, 0.55)) tex('handheld', Math.round(rBetween(r, 0.3, 0.5) * 100) / 100, 0.6);
  // short glitchy hits on some beats
  const hits = clamp(Math.round(dur / 3), 2, 8);
  const hitBeats = grid.beats.filter((b) => b > win.t0 + 0.4 && b < win.t1 - 0.4).sort(() => r() - 0.5).slice(0, hits);
  hitBeats.forEach((b) => {
    const fx = rPick(r, ['static', 'rgbsplit', 'slicecut', 'displace', 'chroma']);
    if (items.some((x) => x.gen === ctx.run && x.fx === fx && x.end > b - 0.3 && x.start < b + 0.3)) return;
    const it = autoItem(ctx, fx, b, Math.min(win.t1, b + rBetween(r, 0.12, 0.3)), Math.round(rBetween(r, 0.6, 1) * 100) / 100, null, { fadeIn: 0, fadeOut: 0.05 });
    if (it) { ctx.report.effects++; if (rChance(r, 0.7)) { const sg = autoSound(ctx, it, 'item', 0.5, 0.85); if (sg) it.snd = sg; } }
  });
  // rough text with a different stagger every time
  const count = clamp(Math.round(dur / 5), 1, 4);
  const spots = hitBeats.length >= count ? hitBeats.slice(0, count) : grid.beats.filter((b) => b < win.t1 - 1.2).slice(0, count);
  const used = new Set();
  spots.sort((a, b) => a - b).forEach((b, n) => {
    let word = n === 0 && ctx.title ? ctx.title : rPick(r, RAW_WORDS);
    let guard = 0;
    while (used.has(word) && guard++ < 8) word = rPick(r, RAW_WORDS);
    used.add(word);
    const motion = rPick(r, RAW_MOTIONS);
    const L = autoText(ctx, rPick(r, RAW_STYLES), word, b, Math.min(win.t1, b + rBetween(r, 1.0, 2.0)), {
      y: autoTextY(ctx, b, true),
      animIn: { type: motion, dur: rBetween(r, 0.5, 0.95), order: rPick(r, RAW_ORDERS), stagger: Math.round(rBetween(r, 0.3, 0.8) * 100) / 100, ease: rPick(r, RAW_EASES) },
      animOut: { type: rPick(r, ['fade', 'none', 'tp_fadeletter']), dur: 0.25 }
    });
    const sg = autoSound(ctx, L, 'layer', 0.5, 0.8);
    if (sg && rChance(r, 0.8)) L.snd = sg;
  });
}

// ---------- path: Story / Chapter / Vlog ----------
const STORY_TITLES = ['The Beginning', 'On the Road', 'Golden Hour', 'Later That Day', 'The Plan', 'Coffee First', 'Back Home', 'The Long Way'];
const STORY_NAMES = ['MY WEEK', 'A DAY IN THE LIFE', 'THE TRIP', 'BEHIND THE SCENES'];
const STORY_NUMBERS = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX'];
const STORY_TRANS = ['tr_fade', 'tr_dip', 'tr_blur', 'tr_leak', 'tr_over'];

// an intro template's blocks, tagged as made by this run
function autoTemplate(ctx, id, args) {
  const tpl = INTRO_TEMPLATES.find((x) => x.id === id);
  if (!tpl) return [];
  const made = tpl.build(args);
  made.forEach((L) => { L.gen = ctx.run; layers.push(L); });
  made.filter((L) => L.kind === 'text').forEach(fitTextToCanvas);
  ctx.report.texts += made.filter((L) => L.kind === 'text').length ? 1 : 0;
  return made;
}

function autoBuildStory(ctx) {
  const { r, win, grid } = ctx;
  const dur = win.t1 - win.t0;
  // sections of about 8 to 14 seconds
  const n = Math.max(1, Math.round(dur / rBetween(r, 8, 12)));
  const bounds = [];
  for (let k = 1; k < n; k++) bounds.push(autoSnap(grid, win.t0 + (dur * k) / n + rBetween(r, -0.08, 0.08) * (dur / n)));
  const starts = [win.t0].concat(bounds);
  const sectionOf = (t) => { let k = 0; starts.forEach((s0, i) => { if (t >= s0 - 1e-6) k = i; }); return k; };
  const look = rPick(r, CLEAN_LOOKS);
  autoCutClips(Object.assign(ctx, {
    cutPoints: (a, b) => bounds.filter((t) => t > a + 1 && t < b - 1),
    // a small shift between sections: a little closer, then a little wider
    pieceStyle: ({ tA }) => ({ zoom: sectionOf(tA) % 2 === 1 ? Math.round(rBetween(r, 1.04, 1.08) * 100) / 100 : 1, posX: 0, posY: 0 }),
    cutTransition: () => (rChance(r, 0.9) ? { type: rPick(r, STORY_TRANS), dur: rBetween(r, 0.6, 1.0), snd: null } : null)
  }));
  if (rChance(r, 0.5)) { const it = autoItem(ctx, 'vignette', win.t0, win.t1, Math.round(rBetween(r, 0.25, 0.45) * 100) / 100, null, { fadeIn: 1, fadeOut: 1 }); if (it) ctx.report.effects++; }
  // a slow push-in in some sections
  starts.forEach((s0, k) => {
    const e0 = k + 1 < starts.length ? starts[k + 1] : win.t1;
    if (e0 - s0 >= 4 && rChance(r, 0.55)) { const it = autoItem(ctx, 'pushin', s0, e0, Math.round(rBetween(r, 0.3, 0.5) * 100) / 100, null, { fadeIn: 0.6, fadeOut: 0.6 }); if (it) ctx.report.effects++; }
  });
  // titles: a name tag at the start, then a chapter card or a name tag for every new section
  starts.forEach((s0, k) => {
    const room = (k + 1 < starts.length ? starts[k + 1] : win.t1) - s0;
    if (room < 3) return;
    const color = k === 0 ? look.c1 : rPick(r, CLEAN_LOOKS).c1;
    if (k === 0) {
      autoTemplate(ctx, 'lower', { s: s0 + 0.4, len: Math.min(4, room - 0.5), title: ctx.title || rPick(r, STORY_NAMES), sub: '', color: rPick(r, ['#e11d2e', '#7c3aed', '#00a6a6', '#ffd23f']) });
    } else if (rChance(r, 0.6) && room >= 3.2) {
      const chapterColor = rPick(r, CLEAN_LOOKS).c1;
      autoTemplate(ctx, 'chapter', { s: s0 + 0.2, len: Math.min(2.6, room - 0.4), title: rPick(r, STORY_TITLES), sub: 'CHAPTER ' + (STORY_NUMBERS[k] || String(k + 1)), color: chapterColor });
    } else {
      autoTemplate(ctx, 'lower', { s: s0 + 0.3, len: Math.min(3.4, room - 0.4), title: rPick(r, STORY_TITLES), sub: '', color: rPick(r, ['#e11d2e', '#7c3aed', '#00a6a6', '#ffd23f']) });
    }
    void color;
  });
}

// ---------- path: Spotlight / Promo / Reveal ----------
const SPOT_WORDS = ['NEW', 'OUT NOW', 'THE REVEAL', 'COMING SOON', 'MEET IT', 'INTRODUCING'];
const SPOT_COLORS = ['#e11d2e', '#7c3aed', '#ffd23f', '#00e5ff', '#ff2d95', '#111111'];
const SPOT_STYLES = ['chunky', 'sticker', 'heavyblock', 'yellowtall', 'hotred'];
const SPOT_TRANS = ['tr_flashzoom', 'tr_zflip', 'tr_zblur', 'tr_flashcut', 'tr_whipu'];

function autoBuildSpotlight(ctx) {
  const { r, win, grid } = ctx;
  const dur = win.t1 - win.t0;
  const c1 = rPick(r, SPOT_COLORS);
  const c2 = rPick(r, SPOT_COLORS.filter((c) => c !== c1));
  autoApplyLook(ctx, { mode: rChance(r, 0.5) ? 'gradient' : 'color', c1, c2, angle: Math.round(rBetween(r, 45, 135)), framed: true, zoom: Math.round(rBetween(r, 0.9, 0.95) * 100) / 100, round: Math.round(rBetween(r, 0.04, 0.1) * 100) / 100 });
  const cuts = autoSteppedCuts(ctx, rBetween(r, 3.2, 4.5), 3, 5, 2);
  autoCutClips(Object.assign(ctx, {
    cutPoints: (a, b) => cuts.filter((t) => t > a + 1.5 && t < b - 1.5),
    pieceStyle: () => ({ zoom: 1, posX: 0, posY: 0 }),
    cutTransition: () => {
      if (!rChance(r, 0.65)) return null;
      const type = rPick(r, SPOT_TRANS);
      return { type, dur: type === 'tr_zflip' ? 0.45 : rBetween(r, 0.25, 0.4), snd: rChance(r, 0.7) ? autoSound(ctx, { type }, 'cut', 0.55, 0.85) : null };
    }
  }));
  // the reveal at the start: letters cut out of a card, or a title card that sweeps away
  const word = ctx.title || rPick(r, SPOT_WORDS);
  const introLen = Math.min(rBetween(r, 2.4, 3.2), dur * 0.4);
  if (rChance(r, 0.7)) {
    const L = newCutoutLayer(word, win.t0, win.t0 + introLen, {
      cardColor: c1, cardGradient: rChance(r, 0.5), cardColor2: c2, size: 0.22,
      animIn: { type: 'fade', dur: 0.2 }, animOut: { type: 'zoomthrough', dur: 0.85 }, gen: ctx.run
    });
    fitTextToCanvas(L);
    layers.push(L);
    ctx.report.cutouts++;
  } else {
    const card = newColorLayer(c1, win.t0, win.t0 + introLen, { animIn: { type: 'fade', dur: 0.2 }, animOut: { type: 'sweepup', dur: 0.55 } });
    card.gen = ctx.run;
    layers.push(card);
    autoText(ctx, 'tallposter', word, win.t0 + 0.2, win.t0 + introLen, {
      color: readableOn(c1), y: 0.5, animIn: { type: 'tp_popword', dur: 0.6 }, animOut: { type: 'sweepup', dur: 0.55 }
    });
  }
  // a big title moment in the middle: flash, punch and a bold title
  if (dur > introLen + 3) {
    const s = win.t0 + introLen + (dur - introLen) * rBetween(r, 0.25, 0.55);
    const bl = 60 / grid.bpm;
    const flash = autoItem(ctx, 'camflash', s, Math.min(win.t1, s + bl * 0.6), 1, null, { fadeIn: 0, fadeOut: 0.08 });
    if (flash) { ctx.report.effects++; const sg = autoSound(ctx, flash, 'item', 0.6, 0.85); if (sg) flash.snd = sg; }
    const punch = autoItem(ctx, 'zoompunch', s, Math.min(win.t1, s + 1.2), 0.8, { bpm: Math.round(grid.bpm), zoom: 32, snap: 4, split: 40 }, { fadeIn: 0, fadeOut: 0.1 });
    if (punch) ctx.report.punches++;
    const motion = rPick(r, ['tp_popword', 'slam', 'tp_popletter', 'tp_riseword']);
    const L = autoText(ctx, rPick(r, SPOT_STYLES), rPick(r, SPOT_WORDS), s + 0.05, Math.min(win.t1, s + rBetween(r, 1.8, 2.6)), {
      y: autoTextY(ctx, s, true),
      animIn: { type: motion, dur: motion.startsWith('tp_') ? 0.6 : 0.3 },
      animOut: { type: 'fade', dur: 0.3 }
    });
    const sg = autoSound(ctx, L, 'layer', 0.55, 0.85);
    if (sg) L.snd = sg;
  }
  if (rChance(r, 0.7)) { const it = autoItem(ctx, 'vignette', win.t0, win.t1, Math.round(rBetween(r, 0.3, 0.5) * 100) / 100, null, { fadeIn: 1, fadeOut: 1 }); if (it) ctx.report.effects++; }
  if (rChance(r, 0.4)) { const it = autoItem(ctx, 'glow', win.t0, win.t1, Math.round(rBetween(r, 0.15, 0.25) * 100) / 100, null, { fadeIn: 1, fadeOut: 1 }); if (it) ctx.report.effects++; }
}

// ---------- keeping what you like ----------
// Takes the "made by Auto edit" tag off the selected block, so Remix leaves it alone.
// For a clip this keeps all the pieces of that cut together (they are one decision).
function autoKeepSelected() {
  if (!sel) return toast('Click a block you like first (on the timeline), then press Keep.');
  const r = sel.ref;
  const g = sel.type === 'clip' ? r.gen && r.gen.group : null;
  const generated = sel.type === 'clip' ? !!g || !!r.genStyle : sel.type === 'cut' ? !!(r.trans && r.trans.gen) : !!(r && r.gen);
  if (!generated) return toast('That block was not made by Auto edit.');
  checkpoint();
  if (sel.type === 'clip') {
    clips.forEach((c) => { if (g && c.gen && c.gen.group === g) { delete c.gen; c.kept = true; } });
    delete r.genStyle;
  } else if (sel.type === 'cut') {
    delete r.trans.gen;
  } else {
    delete r.gen;
  }
  renderTimeline();
  renderInspector();
  toast('Kept. Remix will leave it alone.');
}

// ---------- running it ----------
const AUTO_BUILDERS = { velocity: autoBuildVelocity, clean: autoBuildClean, hook: autoBuildHook, raw: autoBuildRaw, story: autoBuildStory, spotlight: autoBuildSpotlight, music: autoBuildMusic, lyric: autoBuildLyric };

// The ARSIS tag: switches on the tag of the whole video (the ARSIS tag button in the top bar, drawn by renderer.js) and
// picks a corner. The Lyric Video path adds the small word "lyrics". Other paths keep the small word as it is
// (empty if it was still the default), so a word you typed yourself is never replaced.
function autoApplyTag(ctx) {
  if (!autoState.arsisTag) return;
  if (!project.tag) project.tag = { on: false, corner: 'br', word: 'lyrics', mark: 'TM', color: '#ffffff', size: 1, opacity: 0.9 };
  const t = project.tag;
  t.on = true;
  t.corner = rPick(ctx.r, ['tl', 'tr', 'bl', 'br']);
  if (ctx.path.id === 'lyric') t.word = 'lyrics';
  else if (t.word === 'lyrics') t.word = '';
  ctx.report.notes.push('ARSIS tag');
}

async function autoRun(remix) {
  if (autoState.busy || exporting) return;
  if (!clips.length) return toast('Open a video first');
  const pathId = remix && autoState.last ? autoState.last.path : autoState.path;
  const path = AUTO_PATHS.find((p) => p.id === pathId);
  if (!path || !path.ready || !AUTO_BUILDERS[path.id]) return toast(((path && path.name) || 'That path') + ' is coming in the next step.');
  let win = remix && autoState.last ? autoState.last.win : autoWindow();
  if (!win) { autoState.note = 'The time range is not right. Use mm:ss (like 0:15) and at least one second.'; renderLibrary(); return; }
  if (path.id === 'lyric' && !(autoState.srt && autoState.srt.cues.length) && !autoState.lyrics.trim()) { autoState.note = 'Press Make lyrics (or choose an .srt file) before you press Generate.'; renderLibrary(); return; }
  const title = (remix && autoState.last ? autoState.last.title : autoState.title).trim();
  autoState.busy = true;
  autoState.note = 'Working...';
  renderLibrary();
  try {
    // the beats: use the markers if there are some, otherwise listen for them once
    let grid = autoGrid(win, path.bpm);
    if (!grid.found && beatSources().length) {
      autoState.note = 'Listening for the beat...';
      renderLibrary();
      await findBeats();
      grid = autoGrid(win, path.bpm);
    }
    if (path.id === 'lyric') await autoLoadLyricFont();
    const playhead = timelineTime();
    checkpoint();
    autoClear(win);
    const total = totalDur();
    win = { t0: Math.min(win.t0, Math.max(0, total - 1)), t1: Math.min(win.t1, total) };
    grid = autoGrid(win, path.bpm);
    const seed = (Date.now() + (++autoRunSeq) * 7919) % 2147483647;
    const ctx = { r: mulberry32(seed), run: seed, win, grid, title, path, lyrics: autoState.lyrics, report: { cuts: 0, trans: 0, punches: 0, texts: 0, cutouts: 0, effects: 0, looks: 0, sounds: 0, lines: 0, notes: [] } };
    AUTO_BUILDERS[path.id](ctx);
    autoApplyTag(ctx);

    // the cuts must not have changed the length (a transition that ate into the clips would move every beat)
    if (Math.abs(totalDur() - total) > 0.05) {
      let removed = 0;
      clips.forEach((c) => { if (c.trans && c.trans.gen === ctx.run) { c.trans = null; removed++; } });
      ctx.report.trans -= removed;
      ctx.report.notes.push('transitions left out (they would have moved the beats)');
    }
    resetIncoming();
    curIdx = clamp(curIdx, 0, clips.length - 1);
    autoState.last = { path: path.id, win: { t0: win.t0, t1: win.t1 }, title };
    const rp = ctx.report;
    const parts = [grid.found ? Math.round(grid.bpm) + ' BPM from your beats' : 'no beats found, used a steady ' + path.bpm + ' BPM grid'];
    if (path.id !== 'lyric') parts.push(rp.cuts + ' cuts', rp.trans + ' transitions');
    if (rp.lines) parts.push(rp.lines + ' lyric lines');
    if (rp.sounds) parts.push('a riser and a boom on the drop');
    if (rp.punches) parts.push(rp.punches + ' zoom pulses');
    if (rp.effects) parts.push(rp.effects + ' soft effects');
    if (rp.looks) parts.push('a new background');
    if (rp.texts - rp.lines > 0) parts.push((rp.texts - rp.lines) + ' text' + (rp.texts - rp.lines > 1 ? 's' : ''));
    if (rp.cutouts) parts.push('a cutout accent');
    autoState.note = path.name + ': ' + parts.concat(rp.notes).join(', ') + '. (seed ' + seed + ')';
    dirty = true;
    renderTimeline();
    renderInspector();
    seekTimeline(clamp(win.t0 + 0.001, 0, Math.max(0, totalDur() - 0.01)));
    void playhead;
  } catch (e) {
    console.error(e);
    autoState.note = 'Something went wrong while building the edit. Undo (Ctrl+Z) puts everything back.';
  } finally {
    autoState.busy = false;
    renderLibrary();
  }
}

// ---------- the Auto edit tab ----------
function autoInput(label, value, placeholder, onInput) {
  const row = h('div', 'lib-row');
  row.appendChild(h('label', '', label));
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.value = value;
  inp.placeholder = placeholder || '';
  inp.addEventListener('input', () => onInput(inp.value));
  row.appendChild(inp);
  return row;
}

// Lyric Video extras: an .srt file (exact times), or typed lyrics
function autoLyricExtras(body) {
  body.appendChild(h('div', 'insp-title', 'Lyrics'));
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.srt,.vtt,text/plain';
  file.hidden = true;
  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    file.value = '';
    if (!f) return;
    try {
      const cues = parseSubtitles(await f.text());
      if (!cues.length) { autoState.note = 'No lyric lines found in that file.'; renderLibrary(); return; }
      autoState.srt = { name: f.name, cues };
      autoState.note = f.name + ': ' + cues.length + ' lines with exact times.';
    } catch (e) {
      autoState.note = 'That file could not be read.';
    }
    renderLibrary();
  });
  // a styled "Choose file" button with the name of the file next to it (the real input is hidden)
  const pick = h('div', 'file-pick');
  const chooseBtn = h('button', 'file-pick-btn', 'Choose file');
  chooseBtn.type = 'button';
  chooseBtn.addEventListener('click', () => file.click());
  pick.appendChild(chooseBtn);
  pick.appendChild(h('span', 'file-pick-name' + (autoState.srt ? ' has-file' : ''), autoState.srt ? autoState.srt.name : 'No file chosen'));
  pick.appendChild(file);
  body.appendChild(pick);
  if (autoState.srt) {
    body.appendChild(h('div', 'insp-note', autoState.srt.name + ' (' + autoState.srt.cues.length + ' lines)'));
    const clear = h('button', 'btn btn-secondary', 'Remove file');
    clear.addEventListener('click', () => { autoState.srt = null; renderLibrary(); });
    body.appendChild(clear);
  }
  // the lines are typed, pasted and timed in the editor that opens over the timeline
  const hasLines = !!(autoState.srt && autoState.srt.cues.length) || layers.some((L) => L.lyricSrc);
  const makeBtn = h('button', 'btn btn-primary', hasLines ? 'Edit lyrics' : 'Make lyrics');
  makeBtn.type = 'button';
  makeBtn.addEventListener('click', () => { if (typeof LineEditor !== 'undefined') LineEditor.open('lyrics'); });
  body.appendChild(makeBtn);
  body.appendChild(h('div', 'insp-title', 'Lyric look'));
  body.appendChild(h('div', 'insp-hint', 'The same font and size for every line. A long line wraps onto a second line instead of shrinking.'));
  body.appendChild(libSelect('Style', LYRIC_STYLES.map((x) => ({ id: x.id, name: x.name })), autoState.lyricStyle, (v) => { autoState.lyricStyle = v; }));
  body.appendChild(libSelect('Font', [{ id: '', name: 'The font of the style' }].concat(LAYER_FONTS), autoState.lyricFont, (v) => { autoState.lyricFont = v; }));
  body.appendChild(libSelect('Position', [{ id: 'top', name: 'Top' }, { id: 'middle', name: 'Middle' }, { id: 'bottom', name: 'Bottom' }, { id: 'off', name: 'Off (away from the person)' }], autoState.lyricPos, (v) => { autoState.lyricPos = v; }));
  body.appendChild(libSelect('Motion', [{ id: 'glide', name: 'Glide (slides up softly)' }, { id: 'pop', name: 'Pop' }, { id: 'wave', name: 'Wave (letters rise, then wave)' }, { id: 'sweep', name: 'Sweep and glow' }, { id: 'fade', name: 'Fade in-out (soft)' }, { id: 'swoop', name: 'Swoop (words fly in from the side)' }, { id: 'zoom', name: 'Zoom down (words start big)' }, { id: 'drop', name: 'Drop (words drop and bounce)' }, { id: 'stretch', name: 'Stretch (letters shoot up)' }, { id: 'unfold', name: 'Unfold (letters open out)' }, { id: 'mix', name: 'Mix (one of these per line)' }], autoState.lyricAnim, (v) => { autoState.lyricAnim = v; }));
  body.appendChild(libSelect('Words grow bigger', [{ id: '0', name: 'Off' }, { id: '0.4', name: 'A little' }, { id: '0.8', name: 'Normal' }, { id: '1.4', name: 'A lot' }], String(autoState.lyricGrow), (v) => { autoState.lyricGrow = Number(v); }));
  body.appendChild(h('div', 'insp-hint', 'Each word is bigger than the one before it, and the words come in one by one. It applies to the next Generate.'));
  body.appendChild(libSelect('Colour', [{ id: 'white', name: 'Plain (the style colour)' }, { id: 'flow', name: 'Rainbow, flowing' }, { id: 'roygbiv', name: 'Rainbow, red to violet' }, { id: 'bivroyg', name: 'Rainbow, blue to green' }, { id: 'bubble', name: 'Bubble (clear, outlined)' }], autoState.lyricColor, (v) => { autoState.lyricColor = v; }));
  // Lyric size: one slider for every line (new ones from Generate, and the ones already on the timeline)
  const sizeRow = h('div', 'lib-row');
  sizeRow.appendChild(h('label', '', 'Lyric size'));
  const sizeInp = document.createElement('input');
  sizeInp.type = 'range';
  sizeInp.min = '50';
  sizeInp.max = '150';
  sizeInp.step = '5';
  sizeInp.value = String(autoState.lyricSizePct);
  const sizeVal = h('span', '', autoState.lyricSizePct + '%');
  sizeInp.addEventListener('input', () => { autoState.lyricSizePct = Number(sizeInp.value); sizeVal.textContent = autoState.lyricSizePct + '%'; });
  sizeInp.addEventListener('change', () => {
    const n = autoResizeLyrics();
    if (n) toast('All ' + n + ' lyric lines are now ' + autoState.lyricSizePct + '%');
  });
  sizeRow.appendChild(sizeInp);
  sizeRow.appendChild(sizeVal);
  body.appendChild(sizeRow);
  body.appendChild(h('div', 'insp-hint', 'Makes every lyric line smaller or bigger together, also the ones already on the timeline.'));
  body.appendChild(libSelect('Behind the lyrics', [{ id: 'darken', name: 'Darken' }, { id: 'vignette', name: 'Vignette' }, { id: 'both', name: 'Darken and vignette' }], autoState.lyricBg, (v) => { autoState.lyricBg = v; }));
}

function renderAutoTab(body) {
  body.appendChild(h('div', 'insp-title', 'Auto edit'));
  body.appendChild(h('div', 'insp-hint', 'Pick a path and press Generate. It builds a fresh edit out of normal blocks (cuts, effects, transitions, text), different every time. Remix rolls the dice again and replaces what the last run made.'));
  body.appendChild(libSelect('Path', AUTO_PATHS.map((p) => ({ id: p.id, name: p.name + (p.ready ? '' : ' (next)') })), autoState.path, (v) => { autoState.path = v; renderLibrary(); }));
  const path = AUTO_PATHS.find((p) => p.id === autoState.path);
  if (path) body.appendChild(h('div', 'insp-hint', path.blurb));

  body.appendChild(libSelect('Time', [{ id: 'full', name: 'The whole video' }, { id: 'duration', name: 'A length, from the white line' }, { id: 'range', name: 'From - to' }], autoState.mode, (v) => { autoState.mode = v; renderLibrary(); }));
  if (autoState.mode === 'duration') {
    body.appendChild(libSelect('Length', [{ id: '10', name: '10 seconds' }, { id: '15', name: '15 seconds' }, { id: '30', name: '30 seconds' }, { id: 'custom', name: 'Custom' }], autoState.dur, (v) => { autoState.dur = v; renderLibrary(); }));
    if (autoState.dur === 'custom') body.appendChild(autoInput('Seconds', String(autoState.customDur), '12', (v) => { autoState.customDur = Number(v) || 0; }));
  } else if (autoState.mode === 'range') {
    body.appendChild(autoInput('From', autoState.from, '0:00', (v) => { autoState.from = v; }));
    body.appendChild(autoInput('To', autoState.to, '0:20', (v) => { autoState.to = v; }));
  }
  if (autoState.path === 'lyric') autoLyricExtras(body);
  else body.appendChild(autoInput('Title (optional)', autoState.title, 'a word or two', (v) => { autoState.title = v; }));
  // the ARSIS tag works with every path
  const tagRow = h('div', 'lib-row');
  const tagBox = document.createElement('input');
  tagBox.type = 'checkbox';
  tagBox.checked = autoState.arsisTag;
  tagBox.addEventListener('change', () => { autoState.arsisTag = tagBox.checked; });
  tagRow.appendChild(h('label', '', 'ARSIS tag in a corner'));
  tagRow.appendChild(tagBox);
  body.appendChild(tagRow);

  const go = h('button', 'btn btn-primary', autoState.busy ? 'Working...' : 'Generate');
  go.disabled = autoState.busy || !path || !path.ready;
  go.addEventListener('click', () => autoRun(false));
  body.appendChild(go);
  const rm = h('button', 'btn btn-secondary', 'Remix');
  rm.disabled = autoState.busy || !autoState.last || !autoHasGenerated();
  rm.addEventListener('click', () => autoRun(true));
  body.appendChild(rm);
  const keep = h('button', 'btn btn-secondary', 'Keep block');
  keep.addEventListener('click', autoKeepSelected);
  body.appendChild(keep);
  if (autoState.note) body.appendChild(h('div', 'insp-note', autoState.note));
  body.appendChild(h('div', 'insp-hint', 'Everything it makes is a normal block. Move it, change it or delete it like any other. One Undo takes the whole run back.'));
}

// the tab button: added here so the page does not have to know about this file
(function addAutoTab() {
  if (typeof LEFT_TABS === 'undefined' || LEFT_TABS.includes('auto')) return;
  const tabs = document.querySelector('#leftPanel .tabs');
  if (!tabs) return;
  LEFT_TABS.push('auto');
  const b = document.createElement('button');
  b.className = 'tab';
  b.dataset.tab = 'auto';
  b.title = 'Auto edit: build a random edit from your footage';
  b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M5 17l.8 2.2L8 20l-2.2.8L5 23l-.8-2.2L2 20l2.2-.8z"/></svg><span>Auto</span>';
  b.addEventListener('click', () => { activeLeft = 'auto'; renderLeft(); syncTabs(); });
  tabs.appendChild(b);
})();
