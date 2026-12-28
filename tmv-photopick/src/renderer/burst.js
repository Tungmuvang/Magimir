'use strict';
// Gom nhóm ảnh chụp liên tiếp (burst): các ảnh cùng máy, chụp cách nhau không quá gapMs.
// Dùng trong cửa sổ app và trong test (node).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Burst = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  /**
   * @param {object[]} items
   * @param {{ gapMs?: number, getTime: (it) => number, camOf?: (it) => string, shotKey?: (it) => string }} opts
   *   shotKey: các file cùng một lần bấm máy (JPG + RAW cùng tên) chỉ tính là 1 ảnh
   * @returns {Map<string, { id: string, size: number }>} path -> nhóm (chỉ nhóm có từ 2 lần bấm máy)
   */
  function groupBursts(items, { gapMs = 1000, getTime, camOf = () => '', shotKey = (it) => it.path }) {
    const byCam = new Map();
    for (const it of items) {
      const t = getTime(it);
      if (!Number.isFinite(t)) continue;
      const c = camOf(it) || '';
      if (!byCam.has(c)) byCam.set(c, []);
      byCam.get(c).push({ it, t });
    }
    const out = new Map();
    for (const list of byCam.values()) {
      list.sort((a, b) => a.t - b.t);
      let run = [];
      const flush = () => {
        const shots = new Set(run.map((x) => shotKey(x.it))).size;
        if (shots > 1) {
          const g = { id: run[0].it.path, size: shots };
          for (const x of run) out.set(x.it.path, g);
        }
        run = [];
      };
      for (const x of list) {
        if (run.length && x.t - run[run.length - 1].t > gapMs) flush();
        run.push(x);
      }
      flush();
    }
    return out;
  }

  /**
   * Thu gọn danh sách đang hiển thị: mỗi nhóm chưa mở chỉ còn 1 ảnh đại diện (ảnh nhiều sao nhất, bằng nhau
   * thì ảnh đứng trước), đặt ở chỗ ảnh đầu tiên của nhóm.
   * @param {object[]} view thứ tự đang hiển thị
   * @param {Map} groups kết quả groupBursts
   * @param {Set<string>} open id các nhóm đang mở
   */
  function collapse(view, groups, open, ratingOf = () => 0) {
    const cover = new Map();
    for (const it of view) {
      const g = groups.get(it.path);
      if (!g || open.has(g.id)) continue;
      const c = cover.get(g.id);
      if (!c || ratingOf(it) > ratingOf(c)) cover.set(g.id, it);
    }
    const done = new Set();
    const out = [];
    for (const it of view) {
      const g = groups.get(it.path);
      if (!g || open.has(g.id)) out.push(it);
      else if (!done.has(g.id)) {
        done.add(g.id);
        out.push(cover.get(g.id));
      }
    }
    return out;
  }

  return { groupBursts, collapse };
});
