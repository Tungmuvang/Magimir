'use strict';
/* global FilesetResolver, FaceLandmarker */
// Worker phân tích ảnh (chạy ngoài luồng giao diện):
//  - dHash 64-bit để tìm ảnh trùng / gần giống
//  - độ nét (phương sai Laplacian theo từng ô, lấy ô nét nhất -> chủ thể nét là đủ)
//  - phơi sáng (độ sáng trung bình, % điểm cháy sáng / tối đen)
//  - khuôn mặt + điểm nhắm mắt (MediaPipe Face Landmarker, mô hình chạy offline)

let landmarkerPromise = null;

function loadLandmarker() {
  if (landmarkerPromise) return landmarkerPromise;
  landmarkerPromise = (async () => {
    self.exports = {};
    importScripts('vendor/mediapipe/vision_bundle.cjs');
    const mp = self.exports;
    const files = await mp.FilesetResolver.forVisionTasks(new URL('vendor/mediapipe', self.location.href).href);
    const res = await fetch('models/face_landmarker.task');
    if (!res.ok) throw new Error('Thiếu mô hình nhận diện khuôn mặt');
    const model = new Uint8Array(await res.arrayBuffer());
    return mp.FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 6,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      outputFaceBlendshapes: true,
    });
  })();
  landmarkerPromise.catch(() => (landmarkerPromise = null));
  return landmarkerPromise;
}

function grayOf(ctx, w, h) {
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  return g;
}

function dhash(bmp) {
  const c = new OffscreenCanvas(9, 8);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, 9, 8);
  const g = grayOf(ctx, 9, 8);
  let hex = '';
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (g[y * 9 + x] > g[y * 9 + x + 1] ? 1 : 0);
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/** Độ nét: chia ảnh 4x4 ô, tính phương sai Laplacian mỗi ô. */
function sharpness(g, w, h) {
  const T = 4;
  const sums = new Float64Array(T * T);
  const sq = new Float64Array(T * T);
  const cnt = new Uint32Array(T * T);
  let gs = 0;
  let gq = 0;
  let gn = 0;
  for (let y = 1; y < h - 1; y++) {
    const ty = Math.min(T - 1, Math.floor((y * T) / h));
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = g[i - w] + g[i + w] + g[i - 1] + g[i + 1] - 4 * g[i];
      const t = ty * T + Math.min(T - 1, Math.floor((x * T) / w));
      sums[t] += lap;
      sq[t] += lap * lap;
      cnt[t]++;
      gs += lap;
      gq += lap * lap;
      gn++;
    }
  }
  const vars = [];
  for (let t = 0; t < T * T; t++) {
    if (!cnt[t]) continue;
    const m = sums[t] / cnt[t];
    vars.push(sq[t] / cnt[t] - m * m);
  }
  vars.sort((a, b) => b - a);
  const gm = gs / gn;
  return {
    sharp: Math.round(vars[0] || 0), // ô nét nhất
    sharp2: Math.round(vars[1] || 0), // ô nét nhì (chống nhiễu)
    sharpAll: Math.round(gq / gn - gm * gm),
  };
}

function exposure(g) {
  let sum = 0;
  let hi = 0;
  let lo = 0;
  for (let i = 0; i < g.length; i++) {
    const v = g[i];
    sum += v;
    if (v >= 250) hi++;
    else if (v <= 10) lo++;
  }
  return { mean: Math.round(sum / g.length), hi: +(hi / g.length).toFixed(3), lo: +(lo / g.length).toFixed(3) };
}

function blendScore(cats, name) {
  const c = cats.find((x) => x.categoryName === name);
  return c ? c.score : 0;
}

async function faces(bmp) {
  const lm = await loadLandmarker();
  const MAX = 1280;
  const s = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * s);
  const h = Math.round(bmp.height * s);
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const r = lm.detect(c);
  const out = [];
  (r.faceLandmarks || []).forEach((pts, i) => {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const p of pts) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
    const cats = (r.faceBlendshapes && r.faceBlendshapes[i] && r.faceBlendshapes[i].categories) || [];
    out.push({
      l: +blendScore(cats, 'eyeBlinkLeft').toFixed(3),
      r: +blendScore(cats, 'eyeBlinkRight').toFixed(3),
      size: +Math.max(x1 - x0, y1 - y0).toFixed(3), // kích thước mặt so với ảnh
    });
  });
  return out;
}

self.onmessage = async (e) => {
  const { id, url, wantFaces } = e.data;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const bmp = await createImageBitmap(await res.blob(), { imageOrientation: 'from-image' });
    const s = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
    const w = Math.max(16, Math.round(bmp.width * s));
    const h = Math.max(16, Math.round(bmp.height * s));
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(bmp, 0, 0, w, h);
    const g = grayOf(ctx, w, h);
    const out = { v: 1, hash: dhash(bmp), ...sharpness(g, w, h), ...exposure(g), w: bmp.width, h: bmp.height };
    if (wantFaces) {
      try {
        out.faces = await faces(bmp);
      } catch (err) {
        out.faceError = String(err && err.message ? err.message : err);
      }
    }
    bmp.close();
    self.postMessage({ id, ok: true, result: out });
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message ? err.message : err) });
  }
};
