// ===================== Arsis Studio: vision =====================
// The AI that finds people, faces and bodies in a picture (Google MediaPipe). It runs on your computer, nothing is sent anywhere.
//   - the engine (JavaScript + WebAssembly) and the models are files in the "vendor" folder (see scripts/setup-vision.js)
//   - main.js hands them to this page through the arsis-vendor:// address
// It loads the models and checks them (selftest). tracking.js uses session() to find people in every picture of a video.

const Vision = (() => {
  const BASE = window.__VISION_BASE__ || 'arsis-vendor://v/';
  const MODEL = {
    segmenter: 'models/selfie_segmenter.tflite',       // who is in front, and who is the background
    pose: 'models/pose_landmarker_lite.task',          // 33 points on a body
    face: 'models/face_landmarker.task'                // 478 points on a face + which way the head is turned
  };
  let libPromise = null;
  let filesetPromise = null;
  const made = {};          // kind -> { task, delegate }
  const lastStamp = {};     // video mode wants every picture to have a later time stamp than the one before

  const now = () => performance.now();

  function lib() {
    if (!libPromise) {
      libPromise = import(BASE + 'mediapipe/vision_bundle.mjs');
      libPromise.catch(() => { libPromise = null; });
    }
    return libPromise;
  }
  function fileset() {
    if (!filesetPromise) {
      filesetPromise = lib().then((m) => m.FilesetResolver.forVisionTasks(BASE + 'mediapipe/wasm'));
      filesetPromise.catch(() => { filesetPromise = null; });
    }
    return filesetPromise;
  }

  // makes one model ready. It tries the graphics card first and falls back to the processor.
  async function make(kind) {
    if (made[kind]) return made[kind];
    const m = await lib();
    const set = await fileset();
    const spec = {
      segmenter: [m.ImageSegmenter, { outputConfidenceMasks: true, outputCategoryMask: false }],
      pose: [m.PoseLandmarker, { numPoses: 1 }],
      face: [m.FaceLandmarker, { numFaces: 1, outputFaceBlendshapes: false, outputFacialTransformationMatrixes: true }]
    }[kind];
    let lastError = null;
    for (const delegate of ['GPU', 'CPU']) {
      try {
        const task = await spec[0].createFromOptions(set, Object.assign({
          baseOptions: { modelAssetPath: BASE + MODEL[kind], delegate },
          runningMode: 'VIDEO'
        }, spec[1]));
        made[kind] = { task, delegate };
        return made[kind];
      } catch (e) {
        lastError = e;
      }
    }
    throw lastError;
  }

  const stamp = (kind) => {
    const t = Math.max(Math.round(now()), (lastStamp[kind] || 0) + 1);
    lastStamp[kind] = t;
    return t;
  };

  // looks at the picture on screen once and says what it found
  function look(kind, task, video) {
    if (kind === 'segmenter') {
      const r = task.segmentForVideo(video, stamp(kind));
      const masks = r.confidenceMasks || [];
      const means = masks.map((mk) => {
        const a = mk.getAsFloat32Array();
        let sum = 0;
        for (let i = 0; i < a.length; i++) sum += a[i];
        return sum / a.length;
      });
      const size = masks[0] ? masks[0].width + 'x' + masks[0].height : '-';
      masks.forEach((mk) => mk.close());
      return masks.length + ' mask(s) ' + size + ', how much of the picture each one covers: ' + means.map((v) => Math.round(v * 100) + '%').join(' / ');
    }
    if (kind === 'pose') {
      const r = task.detectForVideo(video, stamp(kind));
      const n = r.landmarks ? r.landmarks.length : 0;
      return n ? n + ' body found, ' + r.landmarks[0].length + ' points' : 'no body found in this picture';
    }
    const r = task.detectForVideo(video, stamp(kind));
    const n = r.faceLandmarks ? r.faceLandmarks.length : 0;
    return n ? n + ' face found, ' + r.faceLandmarks[0].length + ' points' + (r.facialTransformationMatrixes && r.facialTransformationMatrixes.length ? ', head direction ok' : '') : 'no face found in this picture';
  }

  // the check: does the engine start here, do the models load, how fast is each one on the picture that is on screen
  async function selftest(video) {
    const lines = [];
    let ok = true;
    const log = (s) => { lines.push(s); console.log('[vision] ' + s); };

    if (!video || !video.videoWidth || video.readyState < 2) {
      return { ok: false, lines: ['No picture to look at yet. Open a video and move the white line onto a frame first.'] };
    }
    let t = now();
    try {
      await fileset();
      log('Engine files found (' + Math.round(now() - t) + ' ms)');
    } catch (e) {
      return { ok: false, lines: ['The vision engine could not start: ' + (e && e.message ? e.message : e), 'Run  npm run setup:vision  once, then start the app again.'] };
    }
    for (const kind of ['segmenter', 'pose', 'face']) {
      try {
        t = now();
        const { task, delegate } = await make(kind);
        const loadMs = Math.round(now() - t);
        look(kind, task, video);                           // the first look warms the model up
        t = now();
        const what = look(kind, task, video);
        log(kind + ' [' + delegate + '] loaded in ' + loadMs + ' ms, ' + Math.round(now() - t) + ' ms per picture: ' + what);
      } catch (e) {
        ok = false;
        log(kind + ' FAILED: ' + (e && e.message ? e.message : e));
      }
    }
    if (lines.some((l) => l.includes('Failed to fetch model'))) lines.push('The models are not in the vendor/models folder yet. Run  npm run setup:vision  once (it needs internet), then try again.');
    return { ok, lines };
  }

  // the model gives a big picture of "how sure am I that this pixel is the person" (0 to 1). We keep a small copy of it:
  // each small pixel is the average of 4 big ones.
  function personMask(result, size) {
    const w = (size && size.w) || 192;
    const h = (size && size.h) || 108;
    const masks = result.confidenceMasks || [];
    const out = new Uint8Array(w * h);
    if (masks.length) {
      const mk = masks[0];
      const src = mk.getAsFloat32Array();
      const sw = mk.width;
      const sh = mk.height;
      for (let y = 0; y < h; y++) {
        const y0 = Math.min(sh - 1, Math.floor((y + 0.25) * sh / h));
        const y1 = Math.min(sh - 1, Math.floor((y + 0.75) * sh / h));
        for (let x = 0; x < w; x++) {
          const x0 = Math.min(sw - 1, Math.floor((x + 0.25) * sw / w));
          const x1 = Math.min(sw - 1, Math.floor((x + 0.75) * sw / w));
          const v = (src[y0 * sw + x0] + src[y0 * sw + x1] + src[y1 * sw + x0] + src[y1 * sw + x1]) / 4;
          out[y * w + x] = Math.round(Math.max(0, Math.min(1, v)) * 255);
        }
      }
    }
    masks.forEach((mk) => mk.close());
    return out;
  }

  // starts the models that analysis needs and hands back one function that looks at a picture and says what it found:
  //   run(video) -> { pose: 33 body points or null, face: 478 face points or null }  (each point has x, y from 0 to 1)
  // kinds can include 'segmenter': then run() also gives mask = the outline of the person, shrunk to maskW x maskH
  // (one byte per pixel: 0 = background, 255 = person)
  async function session(kinds, size) {
    const tasks = {};
    const delegates = {};
    for (const k of kinds) {
      const made1 = await make(k);
      tasks[k] = made1.task;
      delegates[k] = made1.delegate;
    }
    const run = (video) => {
      const out = { pose: null, face: null };
      if (tasks.pose) {
        const r = tasks.pose.detectForVideo(video, stamp('pose'));
        out.pose = r.landmarks && r.landmarks.length ? r.landmarks[0] : null;
      }
      if (tasks.face) {
        const r = tasks.face.detectForVideo(video, stamp('face'));
        out.face = r.faceLandmarks && r.faceLandmarks.length ? r.faceLandmarks[0] : null;
      }
      if (tasks.segmenter) out.mask = personMask(tasks.segmenter.segmentForVideo(video, stamp('segmenter')), size);
      return out;
    };
    return { run, delegates };
  }

  function closeAll() {
    Object.keys(made).forEach((k) => { try { made[k].task.close(); } catch (e) { /* already closed */ } delete made[k]; });
  }

  return { BASE, MODEL, make, session, selftest, closeAll };
})();
