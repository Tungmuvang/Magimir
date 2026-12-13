'use strict';
/* global FilesetResolver, FaceLandmarker */
// Worker phân tích ảnh (chạy ngoài luồng giao diện):
//  - dHash 64-bit để tìm ảnh trùng / gần giống
//  - độ nét (phương sai Laplacian theo từng ô, lấy ô nét nhất -> chủ thể nét là đủ)
//  - phơi sáng (độ sáng trung bình, % điểm cháy sáng / tối đen)
//  - khuôn mặt + điểm nhắm mắt (MediaPipe, mô hình chạy offline):
//      1. quét cả ảnh và từng vùng nhỏ để tìm mọi khuôn mặt, kể cả mặt nhỏ trong ảnh đông người
//      2. cắt riêng từng mặt ở độ phân giải gốc, đo độ nhắm mắt + độ mở mí mắt + mức cười

// Phiên bản thuật toán nhận diện mắt: tăng số này để app tự phân tích lại các ảnh cũ
const FACE_VERSION = 2;

let modelsPromise = null;

function loadModels() {
  if (modelsPromise) return modelsPromise;
  modelsPromise = (async () => {
    self.exports = {};
    importScripts('vendor/mediapipe/vision_bundle.cjs');
    const mp = self.exports;
    const files = await mp.FilesetResolver.forVisionTasks(new URL('vendor/mediapipe', self.location.href).href);
    const get = async (name) => {
      const res = await fetch('models/' + name);
      if (!res.ok) throw new Error('Thiếu mô hình nhận diện khuôn mặt');
      return new Uint8Array(await res.arrayBuffer());
    };
    // Bộ dò mặt nhanh: quét cả ảnh và từng vùng nhỏ để tìm cả mặt nhỏ trong ảnh đông người
    const detector = await mp.FaceDetector.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: await get('face_detector.tflite'), delegate: 'CPU' },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.75,
      minSuppressionThreshold: 0.3,
    });
    // Đo mắt chi tiết trên ảnh cắt riêng từng khuôn mặt (độ phân giải gốc)
    const landmarker = await mp.FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetBuffer: await get('face_landmarker.task'), delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 3,
      minFaceDetectionConfidence: 0.4,
      minFacePresenceConfidence: 0.4,
      outputFaceBlendshapes: true,
    });
    return { detector, landmarker };
  })();
  modelsPromise.catch(() => (modelsPromise = null));
  return modelsPromise;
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

const MAX_FACES = 30;
const MIN_FACE_PX = 36; // mặt nhỏ hơn (theo pixel ảnh gốc) thì mắt chỉ còn vài điểm ảnh, không đo được
const SCAN_PX = 320; // kích thước vùng quét đưa vào bộ dò

/** Các vị trí cửa sổ trượt dọc một cạnh dài len, cửa sổ dài side, chồng lấn ~40%. */
function steps(len, side) {
  if (side >= len) return [0];
  const n = Math.ceil((len - side) / (side * 0.6)) + 1;
  const out = [];
  for (let i = 0; i < n; i++) out.push(Math.round(((len - side) * i) / (n - 1)));
  return out;
}

/** Tìm khung mặt trên toàn ảnh: quét cả ảnh rồi quét từng vùng nhỏ dần (cho ảnh đông người). */
function scanFaces(det, bmp) {
  const W = bmp.width;
  const H = bmp.height;
  const M = Math.max(W, H);
  const found = [];
  const c = new OffscreenCanvas(SCAN_PX, SCAN_PX);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  for (const frac of [1, 0.5, 0.3, 0.18]) {
    const side = Math.round(frac * M);
    if (frac < 1 && side * 0.12 < MIN_FACE_PX) break; // mặt nhỏ nhất tìm được ở mức này quá bé
    const sw = Math.min(side, W);
    const sh = Math.min(side, H);
    const k = SCAN_PX / Math.max(sw, sh);
    c.width = Math.max(1, Math.round(sw * k));
    c.height = Math.max(1, Math.round(sh * k));
    for (const y of steps(H, sh)) {
      for (const x of steps(W, sw)) {
        ctx.drawImage(bmp, x, y, sw, sh, 0, 0, c.width, c.height);
        const r = det.detect(c);
        for (const d of r.detections || []) {
          const b = d.boundingBox;
          if (!b || b.width <= 0) continue;
          found.push({
            x: x + b.originX / k,
            y: y + b.originY / k,
            w: b.width / k,
            h: b.height / k,
            score: (d.categories && d.categories[0] && d.categories[0].score) || 0,
          });
        }
      }
    }
  }
  // gộp các khung trùng nhau (cùng một mặt thấy ở nhiều vùng)
  found.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const f of found) {
    if (Math.max(f.w, f.h) < MIN_FACE_PX) continue;
    const cx = f.x + f.w / 2;
    const cy = f.y + f.h / 2;
    const dup = keep.some((k2) => {
      const ix = Math.max(0, Math.min(f.x + f.w, k2.x + k2.w) - Math.max(f.x, k2.x));
      const iy = Math.max(0, Math.min(f.y + f.h, k2.y + k2.h) - Math.max(f.y, k2.y));
      const inter = ix * iy;
      const iou = inter / (f.w * f.h + k2.w * k2.h - inter);
      const inside = cx > k2.x && cx < k2.x + k2.w && cy > k2.y && cy < k2.y + k2.h;
      return iou > 0.25 || inside;
    });
    if (!dup) keep.push(f);
  }
  keep.sort((a, b) => b.w * b.h - a.w * a.h);
  return keep.slice(0, MAX_FACES);
}

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
// Điểm lưới mặt (MediaPipe): góc mắt, mí trên, mí dưới
const EYE_R = { a: 33, b: 133, up: [160, 159, 158], dn: [144, 145, 153] };
const EYE_L = { a: 362, b: 263, up: [385, 386, 387], dn: [380, 374, 373] };
/** Độ mở mắt = khoảng cách mí trên-mí dưới / độ rộng mắt (mở ~0.25-0.35, nhắm < 0.1) */
function eyeOpen(pts, e) {
  const w = dist(pts[e.a], pts[e.b]);
  let v = 0;
  for (let i = 0; i < 3; i++) v += dist(pts[e.up[i]], pts[e.dn[i]]);
  return { ear: w ? v / 3 / w : 0, w };
}

/** Cắt riêng một khuôn mặt từ ảnh gốc rồi đo mắt chi tiết. */
function measureFace(lm, bmp, box, crop) {
  const side = Math.max(box.w, box.h) * 2;
  const sx = box.x + box.w / 2 - side / 2;
  const sy = box.y + box.h / 2 - side / 2;
  const ctx = crop.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, crop.width, crop.height);
  // phần nằm ngoài ảnh để đen
  const x0 = Math.max(0, sx);
  const y0 = Math.max(0, sy);
  const x1 = Math.min(bmp.width, sx + side);
  const y1 = Math.min(bmp.height, sy + side);
  const k = crop.width / side;
  ctx.drawImage(bmp, x0, y0, x1 - x0, y1 - y0, (x0 - sx) * k, (y0 - sy) * k, (x1 - x0) * k, (y1 - y0) * k);
  const r = lm.detect(crop);
  const all = r.faceLandmarks || [];
  if (!all.length) return null;
  // chọn mặt gần tâm ảnh cắt nhất (ảnh cắt có thể dính mặt người bên cạnh)
  let best = -1;
  let bd = 1e9;
  all.forEach((pts, i) => {
    const d = Math.hypot(pts[1].x - 0.5, pts[1].y - 0.5);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  if (bd > 0.25) return null;
  const pts = all[best];
  const cats = (r.faceBlendshapes && r.faceBlendshapes[best] && r.faceBlendshapes[best].categories) || [];
  const R = eyeOpen(pts, EYE_R);
  const L = eyeOpen(pts, EYE_L);
  const faceW = dist(pts[234], pts[454]) || 1;
  return {
    l: +blendScore(cats, 'eyeBlinkLeft').toFixed(3),
    r: +blendScore(cats, 'eyeBlinkRight').toFixed(3),
    el: +L.ear.toFixed(3), // độ mở mắt trái (theo hình học)
    er: +R.ear.toFixed(3),
    wl: +(L.w / faceW).toFixed(3), // độ rộng mắt so với mặt: nhỏ = mặt quay nghiêng, mắt bị che
    wr: +(R.w / faceW).toFixed(3),
    sq: +((blendScore(cats, 'eyeSquintLeft') + blendScore(cats, 'eyeSquintRight')) / 2).toFixed(3),
    sm: +((blendScore(cats, 'mouthSmileLeft') + blendScore(cats, 'mouthSmileRight')) / 2).toFixed(3),
    dn: +((blendScore(cats, 'eyeLookDownLeft') + blendScore(cats, 'eyeLookDownRight')) / 2).toFixed(3),
  };
}

async function faces(bmp) {
  const { detector, landmarker } = await loadModels();
  const M = Math.max(bmp.width, bmp.height);
  const boxes = scanFaces(detector, bmp);
  const crop = new OffscreenCanvas(384, 384);
  const out = [];
  for (const b of boxes) {
    const m = measureFace(landmarker, bmp, b, crop);
    if (!m) continue;
    out.push({
      ...m,
      size: +(Math.max(b.w, b.h) / M).toFixed(3), // kích thước mặt so với ảnh
      px: Math.round(Math.max(b.w, b.h)), // kích thước mặt theo pixel ảnh gốc
      sc: +b.score.toFixed(2), // độ tin cậy của bộ dò mặt
      box: [b.x / bmp.width, b.y / bmp.height, b.w / bmp.width, b.h / bmp.height].map((v) => +v.toFixed(4)),
    });
  }
  return out;
}

/** Cắt ảnh khuôn mặt (JPEG nhỏ) để gửi kiểm tra online. boxes: [[x,y,w,h] theo tỉ lệ ảnh] */
async function faceCrops(bmp, boxes, px = 256) {
  const out = [];
  const c = new OffscreenCanvas(px, px);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  for (const [bx, by, bw, bh] of boxes) {
    const x = bx * bmp.width;
    const y = by * bmp.height;
    const side = Math.max(bw * bmp.width, bh * bmp.height) * 1.5;
    const sx = Math.max(0, x + (bw * bmp.width) / 2 - side / 2);
    const sy = Math.max(0, y + (bh * bmp.height) / 2 - side / 2);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, px, px);
    ctx.drawImage(bmp, sx, sy, Math.min(side, bmp.width - sx), Math.min(side, bmp.height - sy), 0, 0, (Math.min(side, bmp.width - sx) * px) / side, (Math.min(side, bmp.height - sy) * px) / side);
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    out.push(new Uint8Array(await blob.arrayBuffer()));
  }
  return out;
}

self.onmessage = async (e) => {
  const { id, url, wantFaces, crops } = e.data;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const bmp = await createImageBitmap(await res.blob(), { imageOrientation: 'from-image' });
    if (crops) {
      const jpegs = await faceCrops(bmp, crops);
      bmp.close();
      self.postMessage({ id, ok: true, crops: jpegs }, jpegs.map((j) => j.buffer));
      return;
    }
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
        out.fv = FACE_VERSION;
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
