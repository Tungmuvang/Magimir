'use strict';
// Thống kê bộ ảnh: máy, ống kính, tiêu cự, ISO, khẩu độ, sao, nhãn, giờ chụp. Dùng trong app và test.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PhotoStats = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const FOCAL = [[16, '≤ 16 mm'], [24, '17–24 mm'], [35, '25–35 mm'], [50, '36–50 mm'], [85, '51–85 mm'], [135, '86–135 mm'], [200, '136–200 mm'], [Infinity, '> 200 mm']];
  const ISO = [[200, '≤ 200'], [400, '201–400'], [800, '401–800'], [1600, '801–1600'], [3200, '1601–3200'], [6400, '3201–6400'], [Infinity, '> 6400']];
  const LABELS = ['Red', 'Yellow', 'Green', 'Blue', 'Purple'];

  const num = (v) => {
    const n = parseFloat(String(v == null ? '' : v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };
  const bucket = (v, table) => {
    for (const [max, name] of table) if (v <= max) return name;
    return table[table.length - 1][1];
  };
  /** Đếm rồi xếp giảm dần; quá `top` mục thì gộp phần còn lại vào "Khác". */
  function countTop(values, top = 8) {
    const m = new Map();
    for (const v of values) if (v) m.set(v, (m.get(v) || 0) + 1);
    const arr = [...m].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
    if (arr.length <= top) return arr;
    const rest = arr.slice(top - 1).reduce((s, x) => s + x[1], 0);
    return [...arr.slice(0, top - 1), ['Khác', rest]];
  }
  /** Đếm theo thứ tự cố định của bảng (bỏ nhóm 0). */
  function countOrdered(values, table) {
    const m = new Map(table.map(([, n]) => [n, 0]));
    for (const v of values) m.set(v, (m.get(v) || 0) + 1);
    return [...m].filter((x) => x[1] > 0);
  }
  const pad = (n) => String(n).padStart(2, '0');

  /**
   * @param {object[]} items mục trong lưới ({ meta, size, pairSize, raw, video, pair, ext })
   */
  function compute(items) {
    const shots = items.filter(Boolean);
    const metas = shots.map((it) => it.meta || {});
    const photos = shots.filter((it) => !it.video);
    const times = metas.map((m) => m.dateMs).filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
    const stars = [0, 0, 0, 0, 0, 0];
    const labels = Object.fromEntries(LABELS.map((l) => [l, 0]));
    let noLabel = 0;
    let tagged = 0;
    for (const m of metas) {
      stars[Math.min(5, Math.max(0, m.rating || 0))]++;
      if (m.label && labels[m.label] != null) labels[m.label]++;
      else noLabel++;
      if (m.tagged) tagged++;
    }
    // dòng thời gian: theo giờ (trong 3 ngày), dài hơn thì theo ngày
    const timeline = [];
    if (times.length) {
      const byDay = times[times.length - 1] - times[0] > 3 * 86400000;
      const key = (t) => {
        const d = new Date(t);
        return byDay ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}` : `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}h`;
      };
      const start = new Date(times[0]);
      if (byDay) start.setHours(0, 0, 0, 0);
      else start.setMinutes(0, 0, 0);
      const step = byDay ? 86400000 : 3600000;
      const counts = new Map();
      for (const t of times) counts.set(key(t), (counts.get(key(t)) || 0) + 1);
      for (let t = start.getTime(); t <= times[times.length - 1] && timeline.length < 400; t += step) {
        timeline.push([key(t), counts.get(key(t)) || 0]);
      }
      timeline.unit = byDay ? 'ngày' : 'giờ';
    }
    const camName = (m) => (m.camera ? (m.camera + (m.serial ? ` · …${String(m.serial).slice(-4)}` : '')) : '');
    const pm = photos.map((it) => it.meta || {});
    return {
      total: shots.length,
      photos: photos.length,
      videos: shots.length - photos.length,
      raw: shots.filter((it) => it.raw || it.pair).length,
      jpeg: shots.filter((it) => /^\.(jpe?g)$/i.test(it.ext || '') ).length,
      bytes: shots.reduce((s, it) => s + (it.size || 0) + (it.pairSize || 0), 0),
      first: times[0] || null,
      last: times[times.length - 1] || null,
      noDate: shots.length - times.length,
      cameras: countTop(metas.map(camName)),
      lenses: countTop(pm.map((m) => m.lens)),
      focal: countOrdered(pm.map((m) => num(m.focal)).filter((v) => v != null && v > 0).map((v) => bucket(v, FOCAL)), FOCAL),
      iso: countOrdered(pm.map((m) => num(m.iso)).filter((v) => v != null && v > 0).map((v) => bucket(v, ISO)), ISO),
      aperture: countTop(pm.map((m) => num(m.aperture)).filter((v) => v != null && v > 0).map((v) => 'f/' + (Math.round(v * 10) / 10)), 10),
      stars,
      labels,
      noLabel,
      tagged,
      timeline,
    };
  }

  return { compute, countTop };
});
