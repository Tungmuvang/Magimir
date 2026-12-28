'use strict';
// Worker tạo thumbnail: giải mã ảnh ngoài luồng giao diện, thu nhỏ và mã hoá lại JPEG.
// createImageBitmap tự áp dụng EXIF Orientation nên thumbnail luôn đúng chiều.
importScripts('watermark.js');
let logoCache = { key: '', bmp: null };
async function logoFor(key, buf) {
  if (!key || !buf) return null;
  if (logoCache.key !== key) logoCache = { key, bmp: await createImageBitmap(new Blob([buf])) };
  return logoCache.bmp;
}
self.onmessage = async (e) => {
  const { id, url, wm } = e.data;
  const MAX = e.data.max || 400; // cạnh dài tối đa (px)
  const QUALITY = e.data.quality || 0.82;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await res.blob();
    const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    let out;
    // Thu nhỏ 2 bước cho ảnh rất lớn để tránh răng cưa
    let src = bmp;
    if (scale < 0.25) {
      src = await createImageBitmap(bmp, { resizeWidth: w * 2, resizeHeight: h * 2, resizeQuality: 'high' });
      bmp.close();
    }
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, w, h);
    src.close();
    // đóng dấu logo / chữ (chỉ khi xuất JPEG)
    if (wm && wm.on) Watermark.draw(ctx, w, h, wm, await logoFor(e.data.logoKey, e.data.logoBuf));
    out = await canvas.convertToBlob({ type: 'image/jpeg', quality: QUALITY });
    const buf = await out.arrayBuffer();
    self.postMessage({ id, ok: true, buf, w, h }, [buf]);
  } catch (err) {
    self.postMessage({ id, ok: false, error: String(err && err.message ? err.message : err) });
  }
};
