'use strict';
// Lọc ảnh theo danh sách số ảnh khách chọn: dán "12, 45, 0123, 200-205…", tìm file có số đó trong tên.
const path = require('path');

/** Tách danh sách mã từ chữ dán vào. Hỗ trợ khoảng "12-15" (tối đa 500 số). Giữ thứ tự, bỏ trùng. */
function parseCodes(text) {
  const out = [];
  const seen = new Set();
  const add = (n, raw) => {
    const k = String(Number(n));
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ code: k, raw });
  };
  const re = /(\d+)(?:\s*[-–→]\s*(\d+))?/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const a = Number(m[1]);
    const b = m[2] !== undefined ? Number(m[2]) : null;
    if (b !== null && b > a && b - a <= 500) {
      for (let n = a; n <= b; n++) add(n, `${m[1]}-${m[2]}`);
    } else {
      add(a, m[1]);
      if (b !== null) add(b, m[2]);
    }
  }
  return out;
}

/** Số ảnh trong tên file: nhóm số cuối cùng có từ 3 chữ số trở lên (DSC_0123 → 123), không có thì nhóm số cuối. */
function numberInName(name) {
  const base = path.basename(String(name), path.extname(String(name)));
  const runs = base.match(/\d+/g);
  if (!runs) return null;
  const long = runs.filter((r) => r.length >= 3);
  const pick = long.length ? long[long.length - 1] : runs[runs.length - 1];
  return String(Number(pick));
}

/** files: [{ path }] → { found: Map(code → [path]), missing: [code] } */
function matchCodes(codes, files) {
  const found = new Map(codes.map((c) => [c.code, []]));
  for (const f of files) {
    const n = numberInName(f.path || f);
    if (n !== null && found.has(n)) found.get(n).push(f.path || f);
  }
  const missing = codes.filter((c) => !found.get(c.code).length).map((c) => c.code);
  return { found, missing };
}

module.exports = { parseCodes, numberInName, matchCodes };
