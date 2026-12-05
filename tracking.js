// ===================== Arsis Studio: tracking =====================
// Finds the person in every picture of a video ONCE (it takes a while), keeps the result, and then answers one question
// very fast: "where is the head / the shoulders / the body at this moment?"
//
//   - the answer is stored against the time inside the ORIGINAL video file, like the speed ramps are. So cutting,
//     moving or slowing down a clip never breaks it.
//   - the positions are smoothed, so a sticker or the camera does not shake.
//   - everything is measured on the video picture: x and y go from 0 to 1 (y counts from the top), sizes are in
//     "video widths" (1 = as wide as the whole video picture), angles are in radians (positive = turned clockwise).
//
// The first version follows one person per picture (the clearest one the model finds).

const Tracking = (() => {
  // the few face points we keep (of 478): top of the forehead, chin, cheeks, outer corners of the eyes
  const FACE = { top: 0, chin: 1, cheekA: 2, cheekB: 3, eyeA: 4, eyeB: 5 };
  const FACE_IDX = [10, 152, 234, 454, 33, 263];
  // the body points we keep (of 33): the nose, both ears, both shoulders, both hips
  const POSE = { nose: 0, earA: 1, earB: 2, shoulderA: 3, shoulderB: 4, hipA: 5, hipB: 6 };
  const POSE_IDX = [0, 7, 8, 11, 12, 23, 24];
  const KINDS = ['head', 'shoulders', 'body'];
  const VISIBLE = 0.45;        // how sure the model must be that a body point is really in the picture

  // ---------- turning the raw points of one picture into the three anchors ----------
  // every anchor = { x, y, size, angle }  (or null when that part of the person was not found)
  function angleOf(ax, ay, bx, by, aspect) {
    // from the point that is more to the left to the one more to the right, in real (not stretched) distances
    if (bx < ax) { const tx = ax; ax = bx; bx = tx; const ty = ay; ay = by; by = ty; }
    return Math.atan2((by - ay) / aspect, bx - ax);
  }
  const dist = (ax, ay, bx, by, aspect) => Math.hypot(bx - ax, (by - ay) / aspect);

  // fp = face points  [x,y] x6   (or null),  pp = body points [x,y,visible] x7 (or null)
  function anchorsOf(fp, pp, aspect) {
    const out = { head: null, shoulders: null, body: null };
    const vis = (i) => pp && pp[i * 3 + 2] >= VISIBLE;
    const px = (i) => pp[i * 3];
    const py = (i) => pp[i * 3 + 1];

    if (fp) {
      const fx = (i) => fp[i * 2];
      const fy = (i) => fp[i * 2 + 1];
      const size = dist(fx(FACE.cheekA), fy(FACE.cheekA), fx(FACE.cheekB), fy(FACE.cheekB), aspect);
      if (size > 0.004) {
        out.head = {
          x: (fx(FACE.top) + fx(FACE.chin)) / 2,
          y: (fy(FACE.top) + fy(FACE.chin)) / 2,
          size,
          angle: angleOf(fx(FACE.eyeA), fy(FACE.eyeA), fx(FACE.eyeB), fy(FACE.eyeB), aspect)
        };
      }
    }
    if (!out.head && pp && vis(POSE.earA) && vis(POSE.earB)) {
      // no face found (turned away, far away): the ears still tell where the head is
      const size = dist(px(POSE.earA), py(POSE.earA), px(POSE.earB), py(POSE.earB), aspect) * 1.15;
      if (size > 0.004) {
        out.head = {
          x: (px(POSE.earA) + px(POSE.earB)) / 2,
          y: (py(POSE.earA) + py(POSE.earB)) / 2,
          size,
          angle: angleOf(px(POSE.earA), py(POSE.earA), px(POSE.earB), py(POSE.earB), aspect)
        };
      }
    }
    if (pp && vis(POSE.shoulderA) && vis(POSE.shoulderB)) {
      const size = dist(px(POSE.shoulderA), py(POSE.shoulderA), px(POSE.shoulderB), py(POSE.shoulderB), aspect);
      if (size > 0.004) {
        out.shoulders = {
          x: (px(POSE.shoulderA) + px(POSE.shoulderB)) / 2,
          y: (py(POSE.shoulderA) + py(POSE.shoulderB)) / 2,
          size,
          angle: angleOf(px(POSE.shoulderA), py(POSE.shoulderA), px(POSE.shoulderB), py(POSE.shoulderB), aspect)
        };
      }
    }
    // the body = the middle of the trunk (shoulders and hips). Without hips, a bit below the shoulders.
    if (out.shoulders) {
      const s = out.shoulders;
      let x = s.x;
      let y = s.y + (s.size * aspect) * 0.55;
      if (vis(POSE.hipA) && vis(POSE.hipB)) {
        x = (s.x + (px(POSE.hipA) + px(POSE.hipB)) / 2) / 2;
        y = (s.y + (py(POSE.hipA) + py(POSE.hipB)) / 2) / 2;
      }
      out.body = { x, y, size: s.size, angle: s.angle };
    } else if (out.head) {
      const h = out.head;
      out.body = { x: h.x, y: h.y + (h.size * aspect) * 1.1, size: h.size * 1.7, angle: h.angle };
    }
    return out;
  }

  // ---------- a track = everything found in one video ----------
  // rawAnchors: per kind, a Float32Array(n * 5): x, y, size, angle, found (0 or 1)
  function makeTrack({ fps, duration, aspect, faces, poses }) {
    const n = Math.max(1, faces.length);
    const raw = {};
    KINDS.forEach((k) => { raw[k] = new Float32Array(n * 5); });
    let found = 0;
    for (let i = 0; i < n; i++) {
      const a = anchorsOf(faces[i], poses[i], aspect);
      let any = false;
      KINDS.forEach((k) => {
        const v = a[k];
        if (v) { raw[k].set([v.x, v.y, v.size, v.angle, 1], i * 5); any = true; }
      });
      if (any) found++;
    }
    return { fps, step: 1 / fps, duration, aspect, n, raw, smooth: {}, found, coverage: found / n };
  }

  // a gentle average over the neighbouring pictures (a bell curve of sigma seconds). It fills small holes too.
  function smoothed(track, kind, sigma) {
    const key = kind + '@' + sigma.toFixed(2);
    if (track.smooth[key]) return track.smooth[key];
    const raw = track.raw[kind];
    const n = track.n;
    const out = new Float32Array(n * 5);
    const sg = Math.max(0.02, sigma) / track.step;              // sigma measured in pictures
    const reach = Math.max(1, Math.ceil(sg * 2.5));
    for (let i = 0; i < n; i++) {
      let w = 0, sx = 0, sy = 0, ss = 0, sc = 0, sn = 0;
      for (let j = Math.max(0, i - reach); j <= Math.min(n - 1, i + reach); j++) {
        if (!raw[j * 5 + 4]) continue;
        const d = (j - i) / sg;
        const wt = Math.exp(-0.5 * d * d);
        w += wt;
        sx += wt * raw[j * 5];
        sy += wt * raw[j * 5 + 1];
        ss += wt * raw[j * 5 + 2];
        sc += wt * Math.cos(raw[j * 5 + 3]);
        sn += wt * Math.sin(raw[j * 5 + 3]);
      }
      // too little around this picture to trust it = "not found" here
      if (w > 0.25) out.set([sx / w, sy / w, ss / w, Math.atan2(sn, sc), 1], i * 5);
    }
    track.smooth[key] = out;
    return out;
  }

  // where is this part of the person at time t (seconds in the original video)? null = not found there
  function anchor(track, kind, t, sigma) {
    if (!track || !track.raw[kind]) return null;
    const a = smoothed(track, kind, sigma === undefined ? 0.12 : sigma);
    const pos = t / track.step;
    const i0 = Math.max(0, Math.min(track.n - 1, Math.floor(pos)));
    const i1 = Math.min(track.n - 1, i0 + 1);
    const f = Math.max(0, Math.min(1, pos - i0));
    const f0 = a[i0 * 5 + 4];
    const f1 = a[i1 * 5 + 4];
    if (!f0 && !f1) return null;
    if (!f0 || !f1) {                      // one side missing: use the one we have
      const i = f0 ? i0 : i1;
      return { x: a[i * 5], y: a[i * 5 + 1], size: a[i * 5 + 2], angle: a[i * 5 + 3] };
    }
    let da = a[i1 * 5 + 3] - a[i0 * 5 + 3];
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    return {
      x: a[i0 * 5] + (a[i1 * 5] - a[i0 * 5]) * f,
      y: a[i0 * 5 + 1] + (a[i1 * 5 + 1] - a[i0 * 5 + 1]) * f,
      size: a[i0 * 5 + 2] + (a[i1 * 5 + 2] - a[i0 * 5 + 2]) * f,
      angle: a[i0 * 5 + 3] + da * f
    };
  }

  // ---------- looking at a whole video ----------
  function seekTo(v, t) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (done) return; done = true; v.removeEventListener('seeked', finish); clearTimeout(timer); resolve(); };
      const timer = setTimeout(finish, 5000);                 // a picture that never arrives must not freeze everything
      v.addEventListener('seeked', finish);
      v.currentTime = t;
    });
  }

  // the outline of the person, one small picture per analysed moment (one byte per pixel, 255 = person).
  // A light blur over time (each picture mixed with its two neighbours) stops the edge from flickering.
  function makeMask({ fps, w, h, frames }) {
    const n = frames.length;
    const size = w * h;
    const data = new Uint8Array(n * size);
    frames.forEach((f, i) => data.set(f, i * size));
    if (n > 2) {
      const prev = new Uint8Array(size);
      prev.set(data.subarray(0, size));
      for (let i = 1; i < n - 1; i++) {
        const cur = data.subarray(i * size, (i + 1) * size);
        const mine = Uint8Array.from(cur);
        const next = data.subarray((i + 1) * size, (i + 2) * size);
        for (let k = 0; k < size; k++) cur[k] = (prev[k] + 2 * mine[k] + next[k]) >> 2;
        prev.set(mine);
      }
    }
    let sum = 0;
    for (let k = 0; k < data.length; k += 7) sum += data[k];
    return { fps, step: 1 / fps, n, w, h, data, coverage: sum / ((data.length / 7) * 255) };
  }

  // m = a video from the media list ({ url, duration }).
  // o = { fps, points: find body + face points, mask: find the outline, onProgress(0..1), cancelled() }
  // returns { track, mask } with only the parts that were asked for, or null when it was cancelled
  async function analyze(m, o) {
    const opts = Object.assign({ fps: 10, points: true, mask: false, maskWidth: 192, onProgress: () => {}, cancelled: () => false }, o || {});
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.src = m.url;
    await new Promise((resolve, reject) => {
      v.addEventListener('loadeddata', resolve, { once: true });
      v.addEventListener('error', () => reject(new Error('The video could not be opened for analysis')), { once: true });
    });
    const duration = v.duration || m.duration;
    const aspect = (v.videoWidth || 16) / (v.videoHeight || 9);
    const mw = opts.maskWidth;
    const mh = Math.max(16, Math.round(mw / aspect));
    const kinds = [];
    if (opts.points) kinds.push('pose', 'face');
    if (opts.mask) kinds.push('segmenter');
    const sess = await Vision.session(kinds, { w: mw, h: mh });
    const n = Math.max(1, Math.floor(duration * opts.fps) + 1);
    const faces = [];
    const poses = [];
    const frames = [];
    for (let i = 0; i < n; i++) {
      if (opts.cancelled()) { v.removeAttribute('src'); v.load(); return null; }
      await seekTo(v, Math.min(duration - 0.001, i / opts.fps));
      let r = { pose: null, face: null, mask: null };
      try { r = sess.run(v); } catch (e) { /* a picture the models cannot read counts as "nobody found" */ }
      if (opts.points) {
        faces.push(r.face ? FACE_IDX.flatMap((k) => [r.face[k].x, r.face[k].y]) : null);
        poses.push(r.pose ? POSE_IDX.flatMap((k) => [r.pose[k].x, r.pose[k].y, r.pose[k].visibility === undefined ? 1 : r.pose[k].visibility]) : null);
      }
      if (opts.mask) frames.push(r.mask || new Uint8Array(mw * mh));
      opts.onProgress((i + 1) / n);
      if (i % 4 === 3) await new Promise((resolve) => setTimeout(resolve, 0));    // let the page breathe
    }
    v.removeAttribute('src');
    v.load();
    const out = {};
    if (opts.points) out.track = makeTrack({ fps: opts.fps, duration, aspect, faces, poses });
    if (opts.mask) out.mask = makeMask({ fps: opts.fps, w: mw, h: mh, frames });
    return out;
  }

  // the outline at time t (seconds in the original video) as ONE small picture (mixed from the two nearest ones).
  // `into` is a reusable array of w * h bytes. swap = 1 turns person and background around.
  function maskAt(mask, t, into, swap) {
    const pos = Math.max(0, Math.min(mask.n - 1, t / mask.step));
    const i0 = Math.floor(pos);
    const i1 = Math.min(mask.n - 1, i0 + 1);
    const f = pos - i0;
    const size = mask.w * mask.h;
    const a = mask.data.subarray(i0 * size, (i0 + 1) * size);
    const b = mask.data.subarray(i1 * size, (i1 + 1) * size);
    const f256 = Math.round(f * 256);
    for (let k = 0; k < size; k++) {
      const v = (a[k] * (256 - f256) + b[k] * f256) >> 8;
      into[k] = swap ? 255 - v : v;
    }
    return into;
  }

  return { analyze, makeTrack, makeMask, maskAt, anchor, anchorsOf, smoothed, KINDS };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Tracking;
