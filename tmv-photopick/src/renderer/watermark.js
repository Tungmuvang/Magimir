'use strict';
// Đóng dấu logo / chữ lên ảnh khi xuất JPEG. Dùng chung cho worker xuất ảnh, ô xem trước và test.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Watermark = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const POSITIONS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

  /** Chuẩn hoá tuỳ chọn (giá trị lạ -> mặc định). */
  function normalize(wm) {
    wm = wm || {};
    const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
    return {
      on: !!wm.on,
      type: wm.type === 'logo' ? 'logo' : 'text',
      text: String(wm.text || '').slice(0, 200),
      logo: String(wm.logo || ''),
      pos: POSITIONS.includes(wm.pos) ? wm.pos : 'br',
      size: num(wm.size, 3, 80, 20), // % bề ngang ảnh
      opacity: num(wm.opacity, 5, 100, 70), // %
      margin: num(wm.margin, 0, 20, 3), // % cạnh ngắn
      color: wm.color === 'black' ? 'black' : 'white',
    };
  }

  /** Toạ độ góc trên trái của dấu (rộng w, cao h) trên ảnh W×H. */
  function place(W, H, w, h, pos, marginPct) {
    const m = (Math.min(W, H) * marginPct) / 100;
    const col = pos[1] === 'l' ? 0 : pos[1] === 'c' ? 1 : 2;
    const row = pos[0] === 't' ? 0 : pos[0] === 'm' ? 1 : 2;
    const x = col === 0 ? m : col === 1 ? (W - w) / 2 : W - w - m;
    const y = row === 0 ? m : row === 1 ? (H - h) / 2 : H - h - m;
    return { x: Math.round(x), y: Math.round(y) };
  }

  /**
   * Vẽ dấu lên ctx (ảnh đã vẽ sẵn, kích thước W×H). logo: ImageBitmap / ảnh đã tải (khi type = logo).
   * @returns {boolean} đã vẽ hay chưa
   */
  function draw(ctx, W, H, wmIn, logo) {
    const wm = normalize(wmIn);
    if (!wm.on) return false;
    const targetW = (W * wm.size) / 100;
    ctx.save();
    ctx.globalAlpha = wm.opacity / 100;
    try {
      if (wm.type === 'logo') {
        if (!logo || !logo.width) return false;
        let w = targetW;
        let h = (logo.height / logo.width) * w;
        if (h > H * 0.8) { h = H * 0.8; w = (logo.width / logo.height) * h; }
        const p = place(W, H, w, h, wm.pos, wm.margin);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(logo, p.x, p.y, w, h);
        return true;
      }
      const text = wm.text.trim();
      if (!text) return false;
      const font = (px) => `600 ${px}px "Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif`;
      ctx.font = font(100);
      const w100 = ctx.measureText(text).width || 1;
      const px = Math.max(1, Math.min((100 * targetW) / w100, H * 0.5));
      ctx.font = font(px);
      const w = ctx.measureText(text).width;
      const h = px * 1.2;
      const p = place(W, H, w, h, wm.pos, wm.margin);
      ctx.textBaseline = 'middle';
      ctx.shadowColor = wm.color === 'white' ? 'rgba(0,0,0,.45)' : 'rgba(255,255,255,.35)';
      ctx.shadowBlur = px * 0.08;
      ctx.shadowOffsetY = px * 0.03;
      ctx.fillStyle = wm.color === 'white' ? '#fff' : '#000';
      ctx.fillText(text, p.x, p.y + h / 2);
      return true;
    } finally {
      ctx.restore();
    }
  }

  return { POSITIONS, normalize, place, draw };
});
