'use strict';
// Sắp xếp ảnh theo đúng thứ tự chụp, kể cả khi số file của máy ảnh quay vòng (…9998, 9999 → 0001, 0002…).
// Dùng chung cho app (cửa sổ) và tiến trình chính (nhập ảnh từ thẻ nhớ).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SeqOrder = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

  /** Số đếm của máy ảnh trong tên file: DSC_0123.NEF → { n: 123, digits: 4 }. Không có → null */
  function fileNumber(name) {
    const base = String(name || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
    const m = /(\d{3,})(?!.*\d)/.exec(base);
    return m ? { n: Number(m[1]), digits: m[1].length } : null;
  }

  /**
   * Thứ hạng nối tiếp của từng tên file. Các số được xếp trên vòng tròn 0…10^digits; chỗ hở lớn nhất
   * là điểm bắt đầu, nên 9990…9999 đứng trước 0001…0010 khi máy ảnh đã quay vòng.
   * Trả về Map(name → hạng); tên không có số không nằm trong Map.
   */
  function wrapRanks(names) {
    const nums = new Map();
    let digits = 0;
    for (const name of names) {
      const f = fileNumber(name);
      if (!f) continue;
      nums.set(name, f.n);
      digits = Math.max(digits, f.digits);
    }
    const uniq = [...new Set(nums.values())].sort((a, b) => a - b);
    const ranks = new Map();
    if (!uniq.length) return ranks;
    const mod = Math.max(10 ** digits, uniq[uniq.length - 1] + 1);
    // khoảng hở khi đi vòng từ số lớn nhất về số nhỏ nhất
    let bestGap = uniq[0] + mod - uniq[uniq.length - 1];
    let start = 0;
    for (let i = 1; i < uniq.length; i++) {
      const gap = uniq[i] - uniq[i - 1];
      if (gap > bestGap) {
        bestGap = gap;
        start = i;
      }
    }
    const pos = new Map();
    uniq.forEach((n, i) => pos.set(n, (i - start + uniq.length) % uniq.length));
    for (const [name, n] of nums) ranks.set(name, pos.get(n));
    return ranks;
  }

  const TYPE_RANK = (name) => (/\.jpe?g$/i.test(name) ? 0 : /\.(heic|heif|png|tiff?|webp)$/i.test(name) ? 2 : 1);

  /**
   * Sắp xếp theo thứ tự chụp.
   * by: 'shot' (thời gian chụp, trùng giây thì theo số file nối tiếp) | 'number' (chỉ theo số file nối tiếp)
   * getName(it) → tên file, getTime(it) → mili-giây (thời gian chụp, không có thì ngày sửa file)
   */
  function sortShots(items, { by = 'shot', getName = (it) => it.name, getTime = () => 0 } = {}) {
    const ranks = wrapRanks(items.map(getName));
    const rank = (it) => {
      const r = ranks.get(getName(it));
      return r === undefined ? Infinity : r;
    };
    const base = (n) => String(n).replace(/\.[^.]+$/, '');
    const byNumber = (a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra === Infinity ? 1 : rb === Infinity ? -1 : ra - rb;
      const na = getName(a);
      const nb = getName(b);
      return collator.compare(base(na), base(nb)) || TYPE_RANK(na) - TYPE_RANK(nb) || collator.compare(na, nb);
    };
    const cmp = by === 'number' ? byNumber : (a, b) => (getTime(a) || 0) - (getTime(b) || 0) || byNumber(a, b);
    return [...items].sort(cmp);
  }

  return { fileNumber, wrapRanks, sortShots };
});
