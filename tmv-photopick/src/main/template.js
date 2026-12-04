'use strict';
const path = require('path');

const pad = (n, w = 2) => String(n).padStart(w, '0');

/**
 * Chuẩn hoá thông tin dùng cho biến mẫu.
 * info: { path, date (Date|null), camera, make, lens, iso, rating, serial, seq }
 */
function tokenValues(info, seq) {
  const d = info.date instanceof Date && !isNaN(info.date) ? info.date : new Date(info.mtimeMs || Date.now());
  const ext = path.extname(info.path || '');
  return {
    name: path.basename(info.path || '', ext),
    ext: ext.replace('.', '').toLowerCase(),
    EXT: ext.replace('.', '').toUpperCase(),
    folder: path.basename(path.dirname(info.path || '')),
    YYYY: String(d.getFullYear()),
    YY: String(d.getFullYear()).slice(-2),
    MM: pad(d.getMonth() + 1),
    DD: pad(d.getDate()),
    hh: pad(d.getHours()),
    mm: pad(d.getMinutes()),
    ss: pad(d.getSeconds()),
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`,
    camera: info.camera || '',
    make: info.make || '',
    lens: info.lens || '',
    iso: info.iso != null ? String(info.iso) : '',
    rating: info.rating != null ? String(info.rating) : '0',
    serial: info.serial || '',
    seq: seq,
  };
}

/**
 * Thay biến trong chuỗi mẫu. Hỗ trợ {seq}, {seq:4} (độ dài đệm số 0) và các biến ở tokenValues.
 * Biến không tồn tại được giữ nguyên để người dùng dễ nhận ra lỗi gõ.
 */
function expand(template, info, seq = 1, { forFilename = false } = {}) {
  const v = tokenValues(info, seq);
  return String(template || '').replace(/\{([A-Za-z]+)(?::(\d+))?\}/g, (m, key, width) => {
    if (!(key in v)) return m;
    let val = v[key];
    if (key === 'seq') val = width ? pad(seq, Number(width)) : String(seq);
    val = String(val);
    return forFilename ? sanitize(val) : val;
  });
}

/** Loại bỏ ký tự không hợp lệ trong tên file trên Windows/macOS. */
function sanitize(s) {
  return String(s).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim();
}

/**
 * Tạo đường dẫn tương đối cho thư mục từ mẫu, vd "{YYYY}/{date}".
 * Dấu / hoặc \ trong mẫu được giữ làm phân cách thư mục.
 */
function expandDir(template, info, seq = 1) {
  const segs = String(template || '').split(/[\\/]+/).filter(Boolean);
  return segs.map((s) => sanitize(expand(s, info, seq, { forFilename: true })) || '_').join(path.sep);
}

// ------------------------- Code Replacement -------------------------
/**
 * Đọc file code replacement dạng text, mỗi dòng: CODE<TAB>giá trị 1<TAB>giá trị 2...
 * Dòng trống hoặc bắt đầu bằng # bị bỏ qua.
 */
function parseCodeFile(text) {
  const map = new Map();
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/^﻿/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const cols = line.split('\t');
    if (cols.length < 2) continue;
    const code = cols[0].trim();
    if (!code) continue;
    map.set(code, cols.slice(1).map((c) => c.trim()));
  }
  return map;
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Thay \code\ bằng cột 1, \code#2\ bằng cột 2 ... Không phân biệt hoa thường nếu không khớp chính xác.
 */
function applyCodes(text, codes, delim = '\\') {
  if (!text || !codes || codes.size === 0) return text;
  const d = escapeRe(delim || '\\');
  const re = new RegExp(`${d}([^${d}\\s]+?)${d}`, 'g');
  let lower = null;
  return String(text).replace(re, (m, body) => {
    let code = body;
    let col = 1;
    const hash = body.lastIndexOf('#');
    if (hash > 0 && /^\d+$/.test(body.slice(hash + 1))) {
      code = body.slice(0, hash);
      col = Number(body.slice(hash + 1));
    }
    let vals = codes.get(code);
    if (!vals) {
      if (!lower) {
        lower = new Map();
        for (const [k, v] of codes) lower.set(k.toLowerCase(), v);
      }
      vals = lower.get(code.toLowerCase());
    }
    if (!vals) return m;
    const val = vals[col - 1];
    return val == null || val === '' ? m : val;
  });
}

module.exports = { expand, expandDir, sanitize, parseCodeFile, applyCodes, tokenValues };
