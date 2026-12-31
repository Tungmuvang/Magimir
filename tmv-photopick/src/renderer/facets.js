'use strict';
// Bộ lọc kiểu Bridge: liệt kê giá trị có trong thư mục (máy ảnh, ống kính, ISO…) kèm số ảnh,
// chọn nhiều giá trị: cùng nhóm là HOẶC, khác nhóm là VÀ. Dùng trong app và test.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Facets = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const UNKNOWN = '\u0000?'; // giá trị "không rõ" (xếp cuối)
  const LABELS = ['Red', 'Yellow', 'Green', 'Blue', 'Purple'];
  const LABEL_VI = { Red: 'Đỏ', Yellow: 'Vàng', Green: 'Xanh lá', Blue: 'Xanh dương', Purple: 'Tím', none: 'Không nhãn' };
  const TYPE_VI = { jpeg: 'JPEG', raw: 'RAW', video: 'Video', other: 'Định dạng khác' };
  const TYPE_ORDER = ['jpeg', 'raw', 'video', 'other'];
  const pad = (n) => String(n).padStart(2, '0');

  const num = (v) => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v == null ? '' : v).trim().replace(',', '.');
    const fr = /^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/.exec(s);
    if (fr) return Number(fr[2]) ? Number(fr[1]) / Number(fr[2]) : null;
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  };
  /** Tốc độ chụp (giây) -> "1/250 s", "2 s". */
  function fmtShutter(sec) {
    if (!(sec > 0)) return null;
    if (sec >= 0.3) return (Math.round(sec * 10) / 10).toString().replace('.', ',') + ' s';
    return '1/' + Math.round(1 / sec) + ' s';
  }
  const trim1 = (n) => (Math.round(n * 10) / 10).toString().replace('.', ',');

  /** Ảnh dọc / ngang / vuông (tính cả xoay theo EXIF). */
  function orientOf(m) {
    const w = Number(m.width), h = Number(m.height);
    if (!w || !h) return null;
    const o = Number(m.orientation) || 1;
    const rot = o >= 5 && o <= 8;
    const W = rot ? h : w, H = rot ? w : h;
    if (Math.abs(W - H) / Math.max(W, H) < 0.02) return 'square';
    return H > W ? 'portrait' : 'landscape';
  }
  const ORIENT_VI = { portrait: 'Dọc', landscape: 'Ngang', square: 'Vuông' };

  /**
   * Các nhóm lọc. values(it, ctx) trả về mảng giá trị của ảnh trong nhóm;
   * label(v) là chữ hiện ra; order(a, b) xếp các dòng (mặc định: nhiều ảnh trước).
   */
  const GROUPS = [
    { key: 'type', title: 'Loại file', values: (it, ctx) => ctx.typesOf(it), label: (v) => TYPE_VI[v] || v, order: (a, b) => TYPE_ORDER.indexOf(a.v) - TYPE_ORDER.indexOf(b.v) },
    { key: 'rating', title: 'Sao', values: (it) => [Math.max(0, Math.min(5, (it.meta && it.meta.rating) || 0))], label: (v) => (v ? '★'.repeat(v) : 'Chưa có sao'), order: (a, b) => b.v - a.v },
    { key: 'label', title: 'Nhãn màu', values: (it) => [(it.meta && it.meta.label) || 'none'], label: (v) => LABEL_VI[v] || v, order: (a, b) => idxLabel(a.v) - idxLabel(b.v) },
    {
      key: 'date', title: 'Ngày chụp',
      values: (it) => {
        const t = it.meta && it.meta.dateMs;
        if (!Number.isFinite(t)) return [UNKNOWN];
        const d = new Date(t);
        return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`];
      },
      label: (v) => v.split('-').reverse().join('/'),
      order: (a, b) => (a.v < b.v ? -1 : a.v > b.v ? 1 : 0),
    },
    { key: 'camera', title: 'Máy ảnh', values: (it) => [(it.meta && it.meta.camera) || UNKNOWN] },
    { key: 'lens', title: 'Ống kính', values: (it) => [(it.meta && it.meta.lens) || UNKNOWN] },
    {
      key: 'focal', title: 'Tiêu cự',
      values: (it) => { const f = num(it.meta && it.meta.focal); return [f ? Math.round(f) : UNKNOWN]; },
      label: (v) => v + ' mm', order: (a, b) => a.v - b.v,
    },
    {
      key: 'iso', title: 'ISO',
      values: (it) => { const n = num(it.meta && it.meta.iso); return [n ? Math.round(n) : UNKNOWN]; },
      label: (v) => 'ISO ' + v, order: (a, b) => a.v - b.v,
    },
    {
      key: 'aperture', title: 'Khẩu độ',
      values: (it) => { const n = num(it.meta && it.meta.aperture); return [n ? Math.round(n * 10) / 10 : UNKNOWN]; },
      label: (v) => 'f/' + trim1(v), order: (a, b) => a.v - b.v,
    },
    {
      key: 'shutter', title: 'Tốc độ chụp',
      values: (it) => { const s = num(it.meta && it.meta.shutter); return [s > 0 ? Number(s.toPrecision(3)) : UNKNOWN]; },
      label: fmtShutter, order: (a, b) => a.v - b.v,
    },
    { key: 'orient', title: 'Hướng ảnh', values: (it) => [(it.meta && orientOf(it.meta)) || UNKNOWN], label: (v) => ORIENT_VI[v] || v },
    {
      key: 'keyword', title: 'Keywords',
      values: (it) => {
        const k = it.meta && it.meta.iptc && it.meta.iptc.keywords;
        const arr = (Array.isArray(k) ? k : k ? [k] : []).map((x) => String(x).trim()).filter(Boolean);
        return arr.length ? [...new Set(arr)] : [UNKNOWN];
      },
      unknownLabel: 'Không có keyword',
    },
  ];
  const idxLabel = (v) => (v === 'none' ? 99 : LABELS.indexOf(v));
  const BY_KEY = Object.fromEntries(GROUPS.map((g) => [g.key, g]));

  const defaultTypes = (it) => {
    if (it.video) return ['video'];
    if (it.pair) return ['jpeg', 'raw'];
    if (it.raw) return ['raw'];
    return /^\.(jpe?g)$/i.test(it.ext || '') ? ['jpeg'] : ['other'];
  };

  /**
   * Đếm giá trị từng nhóm. Trả về [{ key, title, rows: [{ v, label, n, unknown }] }].
   * Nhóm không có giá trị nào (toàn "không rõ") vẫn trả về để giao diện tự ẩn nếu muốn (rows.known = 0).
   */
  function compute(items, { typesOf = defaultTypes } = {}) {
    const ctx = { typesOf };
    return GROUPS.map((g) => {
      const m = new Map();
      for (const it of items) for (const v of g.values(it, ctx)) m.set(v, (m.get(v) || 0) + 1);
      let rows = [...m].map(([v, n]) => ({ v, n, unknown: v === UNKNOWN, label: v === UNKNOWN ? g.unknownLabel || 'Không rõ' : g.label ? g.label(v) : String(v) }));
      const known = rows.filter((r) => !r.unknown);
      const unk = rows.filter((r) => r.unknown);
      known.sort(g.order || ((a, b) => b.n - a.n || String(a.label).localeCompare(String(b.label), 'vi')));
      rows = known.concat(unk);
      return { key: g.key, title: g.title, rows, known: known.length };
    });
  }

  /** Ảnh có qua bộ lọc không. sel: { key: Set(giá trị) }; nhóm rỗng thì bỏ qua. */
  function matches(it, sel, { typesOf = defaultTypes } = {}) {
    const ctx = { typesOf };
    for (const key of Object.keys(sel)) {
      const set = sel[key];
      if (!set || !set.size) continue;
      const g = BY_KEY[key];
      if (!g) continue;
      if (!g.values(it, ctx).some((v) => set.has(v))) return false;
    }
    return true;
  }

  return { GROUPS: GROUPS.map((g) => ({ key: g.key, title: g.title })), UNKNOWN, compute, matches, fmtShutter, orientOf, num };
});
