// Run once:  npm install   and then   npm run setup:vision
// It fills the "vendor" folder with what the vision features need:
//   vendor/mediapipe/   the engine (copied from node_modules, nothing to download)
//   vendor/models/      the AI models (downloaded once, about 15 MB in total)
// After that the app works offline.

const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');

const root = path.join(__dirname, '..');
const pkgDir = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision');
const vendor = path.join(root, 'vendor');

const MODELS = [
  ['selfie_segmenter.tflite', 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite'],
  ['pose_landmarker_lite.task', 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task'],
  ['face_landmarker.task', 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task']
];

function copyEngine() {
  if (!fs.existsSync(pkgDir)) {
    console.error('Missing @mediapipe/tasks-vision. Run:  npm install @mediapipe/tasks-vision');
    process.exit(1);
  }
  const dest = path.join(vendor, 'mediapipe');
  fs.mkdirSync(path.join(dest, 'wasm'), { recursive: true });
  fs.copyFileSync(path.join(pkgDir, 'vision_bundle.mjs'), path.join(dest, 'vision_bundle.mjs'));
  let n = 1;
  for (const f of fs.readdirSync(path.join(pkgDir, 'wasm'))) {
    fs.copyFileSync(path.join(pkgDir, 'wasm', f), path.join(dest, 'wasm', f));
    n++;
  }
  console.log('Engine: ' + n + ' files copied to vendor/mediapipe');
}

async function download(name, url) {
  const file = path.join(vendor, 'models', name);
  if (fs.existsSync(file) && fs.statSync(file).size > 0) {
    console.log('Model ' + name + ': already there');
    return true;
  }
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(file + '.part'));
    fs.renameSync(file + '.part', file);
    console.log('Model ' + name + ': downloaded (' + Math.round(fs.statSync(file).size / 1024) + ' KB)');
    return true;
  } catch (e) {
    console.error('Model ' + name + ': FAILED (' + e.message + ')');
    console.error('  You can download it by hand from ' + url + '\n  and put it in vendor/models/');
    return false;
  }
}

(async () => {
  copyEngine();
  let allOk = true;
  for (const [name, url] of MODELS) allOk = (await download(name, url)) && allOk;
  console.log(allOk ? '\nDone. Start the app and press Ctrl+Shift+V with a video open to test it.' : '\nSome models are missing, see above.');
  process.exit(allOk ? 0 : 1);
})();
