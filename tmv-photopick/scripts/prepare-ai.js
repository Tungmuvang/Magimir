'use strict';
// Chuẩn bị mô hình AI phát hiện khuôn mặt / nhắm mắt (MediaPipe Face Landmarker) để chạy offline trong app.
// Chạy tự động sau `npm install` (postinstall).
const fs = require('fs');
const path = require('path');
const https = require('https');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'node_modules', '@mediapipe', 'tasks-vision');
const VENDOR = path.join(ROOT, 'src', 'renderer', 'vendor', 'mediapipe');
const MODELS = path.join(ROOT, 'src', 'renderer', 'models');
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
// Bộ dò mặt nhanh, dùng để quét từng vùng ảnh tìm mặt nhỏ trong ảnh đông người
const DETECTOR_URL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

function download(url, dest, redirects = 5) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(download(res.headers.location, dest, redirects - 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} khi tải ${url}`));
      }
      const tmp = dest + '.part';
      const out = fs.createWriteStream(tmp);
      res.pipe(out);
      out.on('finish', () => out.close(() => { fs.renameSync(tmp, dest); resolve(); }));
      out.on('error', reject);
    }).on('error', reject);
  });
}

async function main() {
  if (!fs.existsSync(SRC)) {
    console.warn('[prepare-ai] chưa có @mediapipe/tasks-vision, bỏ qua');
    return;
  }
  fs.mkdirSync(VENDOR, { recursive: true });
  fs.mkdirSync(MODELS, { recursive: true });
  for (const f of ['vision_bundle.cjs']) fs.copyFileSync(path.join(SRC, f), path.join(VENDOR, f));
  for (const f of fs.readdirSync(path.join(SRC, 'wasm'))) fs.copyFileSync(path.join(SRC, 'wasm', f), path.join(VENDOR, f));
  const model = path.join(MODELS, 'face_landmarker.task');
  if (!fs.existsSync(model) || fs.statSync(model).size < 1_000_000) {
    console.log('[prepare-ai] đang tải mô hình nhận diện khuôn mặt…');
    await download(MODEL_URL, model);
  }
  const detector = path.join(MODELS, 'face_detector.tflite');
  if (!fs.existsSync(detector) || fs.statSync(detector).size < 100_000) {
    console.log('[prepare-ai] đang tải mô hình dò khuôn mặt…');
    await download(DETECTOR_URL, detector);
  }
  console.log('[prepare-ai] xong:', path.relative(ROOT, VENDOR), path.relative(ROOT, model), path.relative(ROOT, detector));
}

main().catch((err) => {
  // Không làm hỏng `npm install`: app vẫn chạy, chỉ thiếu tính năng phát hiện nhắm mắt.
  console.warn('[prepare-ai] lỗi:', err.message);
});
