'use strict';
// Sắp xếp & đổi tên bộ ảnh nhiều máy (cưới, sự kiện):
// mỗi thư mục con là ảnh của 1 máy; chỉnh lệch giờ từng máy, gom ảnh vào thư mục theo ngày chụp,
// tách riêng Nhà Gái, đánh số liên tục theo giờ chụp (đúng cả khi số file quay vòng 9999 → 0001),
// dọn video / file rác / ảnh lẻ, ghi file log và hoàn tác được.
const fs = require('fs');
const path = require('path');
const { isImage, isRaw } = require('./formats');
const { wrapRanks } = require('../renderer/seqorder');

const DIR_LE = 'File_Lẻ';
const DIR_RAC = 'File_Rác';
const DIR_VIDEO = 'File_Video';
const SPECIAL = [DIR_LE, DIR_RAC, DIR_VIDEO];
const VIDEO_EXT = new Set(['.mp4', '.mov', '.avi', '.mts', '.m2ts', '.m4v', '.mxf', '.3gp', '.wmv', '.mkv']);
const COMPANION = new Set(['.xmp', '.wav']);
const JPG_RE = /\.(jpe?g|jpe)$/i;
const IGNORE = new Set(['thumbs.db', 'desktop.ini', '.ds_store']);
const LOG_RE = /^(PhotoPick_SapXep_.*\.txt|File Log Ghi Chép.*\.txt)$/i;

const lower = (p) => p.toLowerCase();
const extOf = (p) => path.extname(p).toLowerCase();
const stem = (p) => path.join(path.dirname(p), path.basename(p, path.extname(p))).toLowerCase();
const pad = (n, d) => String(n).padStart(d, '0');

function kindOf(name) {
  const ext = extOf(name);
  if (JPG_RE.test(name)) return 'jpg';
  if (isRaw(name)) return 'raw';
  if (isImage(name)) return 'img';
  if (VIDEO_EXT.has(ext)) return 'video';
  if (COMPANION.has(ext)) return 'comp';
  return 'junk';
}

/** Quét thư mục tổng: mọi file (đệ quy), bỏ qua 3 thư mục File_Lẻ / File_Rác / File_Video và file ẩn. */
async function scan(base) {
  const files = [];
  const dirs = [];
  async function walk(dir, depth, cam) {
    if (depth > 12) return;
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name.startsWith('$')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth === 0 && SPECIAL.includes(e.name)) continue;
        if (/^system volume information$/i.test(e.name)) continue;
        dirs.push(full);
        await walk(full, depth + 1, depth === 0 ? full : cam);
      } else if (e.isFile()) {
        if (IGNORE.has(e.name.toLowerCase())) continue;
        if (depth === 0 && LOG_RE.test(e.name)) continue;
        const st = await fs.promises.stat(full).catch(() => null);
        if (st) files.push({ path: full, name: e.name, kind: kindOf(e.name), cam, mtimeMs: st.mtimeMs, size: st.size });
      }
    }
  }
  await walk(base, 0, '');
  // thống kê từng thư mục con cấp 1 (mỗi máy ảnh)
  const cams = new Map();
  const camOf = (c) => {
    if (!cams.has(c)) cams.set(c, { path: c, name: c ? path.basename(c) : '(ảnh nằm ngay trong thư mục tổng)', jpg: 0, raw: 0, img: 0, video: 0, other: 0 });
    return cams.get(c);
  };
  for (const f of files) {
    const s = camOf(f.cam);
    if (f.kind === 'jpg' || f.kind === 'raw' || f.kind === 'img' || f.kind === 'video') s[f.kind]++;
    else if (f.kind === 'junk') s.other++;
  }
  const list = [...cams.values()].filter((c) => c.jpg + c.raw + c.img + c.video + c.other > 0);
  list.sort((a, b) => (a.path ? 1 : 0) - (b.path ? 1 : 0) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { base, files, dirs, cams: list };
}

/** Gom file cùng tên gốc (cùng thư mục) thành 1 ảnh: JPG + RAW (+ .xmp, .wav). */
function groupUnits(files, { requirePair }) {
  const groups = new Map();
  for (const f of files) {
    if (!['jpg', 'raw', 'img', 'comp'].includes(f.kind)) continue;
    const k = stem(f.path);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(f);
  }
  const units = [];
  const loose = [];
  for (const g of groups.values()) {
    const jpgs = g.filter((f) => f.kind === 'jpg');
    const raws = g.filter((f) => f.kind === 'raw');
    const imgs = g.filter((f) => f.kind === 'img');
    const comps = g.filter((f) => f.kind === 'comp');
    const pics = [...jpgs, ...raws, ...imgs];
    if (!pics.length) {
      loose.push(...comps); // .xmp / .wav không có ảnh đi kèm
      continue;
    }
    const isPair = jpgs.length === 1 && raws.length === 1 && imgs.length === 0;
    const single = pics.length === 1;
    if (isPair || (!requirePair && single)) {
      const main = jpgs[0] || pics[0];
      units.push({ main, members: [...pics, ...comps], cam: main.cam, pair: isPair });
    } else loose.push(...g);
  }
  return { units, loose };
}

/** Ngày (theo giờ máy tính) dạng YYYY-MM-DD */
function dayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`;
}

function normPrefix(prefix) {
  const p = String(prefix || '').trim().replace(/[\\/:*?"<>|]/g, '');
  return p && !/[_\-\s.]$/.test(p) ? p + '_' : p;
}

/**
 * Lập kế hoạch (chưa đụng tới file).
 * opts: { prefix, startSeq, digits, offsets: {camPath: phút}, bride: {camPath: true}, requirePair, sortJunk,
 *         byDate, brideSuffix }
 * dates: Map(đường dẫn ảnh chính → mili-giây giờ chụp) (không có thì dùng ngày sửa file)
 */
function plan(scanned, opts, dates) {
  const base = scanned.base;
  const prefix = normPrefix(opts.prefix);
  const digits = Math.max(1, Math.min(8, Number(opts.digits) || 4));
  let seq = Math.max(0, Number(opts.startSeq) || 1);
  const offsets = opts.offsets || {};
  const bride = opts.bride || {};
  const brideSuffix = opts.brideSuffix || ' Nhà Gái';
  const byDate = opts.byDate !== false;
  const { units, loose } = groupUnits(scanned.files, { requirePair: opts.requirePair !== false });

  const ranks = new Map(); // theo từng máy: số file nối tiếp (xử lý quay vòng)
  const byCam = new Map();
  for (const u of units) {
    if (!byCam.has(u.cam)) byCam.set(u.cam, []);
    byCam.get(u.cam).push(u.main.name);
  }
  for (const [cam, names] of byCam) {
    const r = wrapRanks(names);
    for (const [n, v] of r) ranks.set(cam + '\n' + n, v);
  }
  for (const u of units) {
    const off = Number(offsets[u.cam]) || 0;
    const t = dates && dates.get(u.main.path);
    u.time = (Number.isFinite(t) ? t : u.main.mtimeMs) + off * 60000;
    u.offset = off;
    u.bride = !!bride[u.cam];
    u.day = dayKey(u.time);
    u.rank = ranks.get(u.cam + '\n' + u.main.name);
    if (u.rank === undefined) u.rank = Infinity;
  }
  const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  units.sort(
    (a, b) =>
      (byDate ? a.day.localeCompare(b.day) : 0) ||
      (byDate ? (b.bride ? 1 : 0) - (a.bride ? 1 : 0) : 0) || // trong cùng ngày: Nhà Gái trước
      a.time - b.time ||
      coll.compare(a.cam, b.cam) ||
      (a.rank === b.rank ? 0 : a.rank === Infinity ? 1 : b.rank === Infinity ? -1 : a.rank - b.rank) ||
      coll.compare(a.main.name, b.main.name)
  );
  const folders = [];
  for (const u of units) {
    u.destDir = byDate ? path.join(base, u.day + (u.bride ? brideSuffix : '')) : path.dirname(u.main.path);
    if (byDate && !folders.includes(u.destDir)) folders.push(u.destDir);
    u.newBase = prefix + pad(seq, digits);
    seq++;
  }
  const extra = []; // video / rác / lẻ
  if (opts.sortJunk !== false) {
    for (const f of scanned.files) {
      if (f.kind === 'video') extra.push({ from: f.path, dir: path.join(base, DIR_VIDEO) });
      else if (f.kind === 'junk') extra.push({ from: f.path, dir: path.join(base, DIR_RAC) });
    }
    for (const f of loose) extra.push({ from: f.path, dir: path.join(base, DIR_LE) });
  }
  const stats = {
    units: units.length,
    pairs: units.filter((u) => u.pair).length,
    files: units.reduce((n, u) => n + u.members.length, 0),
    video: extra.filter((x) => x.dir.endsWith(DIR_VIDEO)).length,
    junk: extra.filter((x) => x.dir.endsWith(DIR_RAC)).length,
    loose: extra.filter((x) => x.dir.endsWith(DIR_LE)).length,
    shifted: units.filter((u) => u.offset).length,
    noDate: units.filter((u) => !(dates && Number.isFinite(dates.get(u.main.path)))).length,
  };
  const perFolder = new Map();
  for (const u of units) {
    const k = byDate ? u.destDir : '';
    if (!perFolder.has(k)) perFolder.set(k, { dir: k, name: k ? path.basename(k) : '', count: 0, first: u.newBase, last: u.newBase, firstFrom: u.main.name });
    const p = perFolder.get(k);
    p.count++;
    p.last = u.newBase;
  }
  return { base, dirs: scanned.dirs, prefix, digits, units, extra, folders, stats, perFolder: [...perFolder.values()], unitsLoose: loose.length };
}

async function exists(p) {
  try {
    await fs.promises.lstat(p);
    return true;
  } catch {
    return false;
  }
}

async function moveFile(from, to) {
  await fs.promises.mkdir(path.dirname(to), { recursive: true });
  if (await exists(to)) throw new Error('Đã tồn tại: ' + to);
  try {
    await fs.promises.rename(from, to);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
    const st = await fs.promises.stat(from);
    await fs.promises.utimes(to, st.atime, st.mtime).catch(() => {});
    await fs.promises.unlink(from);
  }
}

async function freeName(dir, name, reserved) {
  const ext = path.extname(name);
  const b = path.basename(name, ext);
  let cand = path.join(dir, name);
  for (let i = 1; (await exists(cand)) || reserved.has(lower(cand)); i++) cand = path.join(dir, `${b}_${i}${ext}`);
  reserved.add(lower(cand));
  return cand;
}

/** Xoá thư mục rỗng còn lại (từ dưới lên), trừ thư mục tổng, thư mục đích và 3 thư mục đặc biệt. */
async function removeEmptyDirs(dirs, keep, journal) {
  const sorted = [...dirs].sort((a, b) => b.length - a.length);
  for (const d of sorted) {
    if (keep.has(lower(d))) continue;
    try {
      const left = (await fs.promises.readdir(d)).filter((n) => !IGNORE.has(n.toLowerCase()));
      if (left.length) continue;
      for (const n of await fs.promises.readdir(d)) await fs.promises.unlink(path.join(d, n)).catch(() => {});
      await fs.promises.rmdir(d);
      journal.push({ t: 'rmdir', dir: d });
    } catch {
      /* bỏ qua */
    }
  }
}

/**
 * Thực hiện kế hoạch.
 * hooks: { shiftDates(files, minutes) → Promise, onProgress({phase, done, total, file}) }
 * Trả về { journal, errors, log }
 */
async function execute(p, hooks = {}) {
  const prog = hooks.onProgress || (() => {});
  const journal = [];
  const errors = [];
  const log = [];
  const L = (s) => log.push(s);
  const stamp = Date.now().toString(36);
  L(`TMV PhotoPick · Sắp xếp & đổi tên bộ ảnh`);
  L(`Thư mục tổng: ${p.base}`);
  L(`Bắt đầu: ${new Date().toLocaleString('vi-VN')}`);
  L('');

  // 0. chỉnh lệch giờ: ghi giờ mới vào cả JPG và RAW
  const shiftGroups = new Map();
  for (const u of p.units) {
    if (!u.offset) continue;
    const files = u.members.filter((m) => m.kind !== 'comp').map((m) => m.path);
    if (!shiftGroups.has(u.offset)) shiftGroups.set(u.offset, []);
    shiftGroups.get(u.offset).push(...files);
  }
  if (shiftGroups.size && hooks.shiftDates) {
    const total = [...shiftGroups.values()].reduce((n, l) => n + l.length, 0);
    let done = 0;
    for (const [min, files] of shiftGroups) {
      L(`Chỉnh giờ ${min > 0 ? '+' : ''}${min} phút cho ${files.length} file`);
      for (const f of files) {
        prog({ phase: 'shift', done, total, file: path.basename(f) });
        try {
          await hooks.shiftDates(f, min);
          journal.push({ t: 'shift', file: f, min });
        } catch (err) {
          errors.push({ file: f, error: 'Không chỉnh được giờ: ' + (err.message || err) });
        }
        done++;
      }
    }
  }

  // 1. chuyển hết ảnh sang tên tạm trong thư mục đích
  const total = p.units.length;
  const created = new Set();
  const mkdir = async (d) => {
    if (created.has(lower(d))) return;
    if (!(await exists(d))) {
      await fs.promises.mkdir(d, { recursive: true });
      journal.push({ t: 'mkdir', dir: d });
    }
    created.add(lower(d));
  };
  let i = 0;
  for (const u of p.units) {
    prog({ phase: 'move', done: i, total, file: u.main.name });
    u.tmp = path.join(u.destDir, `.tmvorg-${stamp}-${i}`);
    i++;
    const done = [];
    try {
      await mkdir(u.destDir);
      for (const m of u.members) {
        const to = u.tmp + path.extname(m.path);
        await moveFile(m.path, to);
        done.push([m.path, to]);
      }
    } catch (err) {
      for (const [a, b] of done.reverse()) await moveFile(b, a).catch(() => {});
      u.failed = true;
      errors.push({ file: u.main.path, error: String(err.message || err) });
    }
  }
  // 2. đặt tên mới
  const reserved = new Set();
  i = 0;
  for (const u of p.units) {
    prog({ phase: 'rename', done: i++, total, file: u.main.name });
    if (u.failed) continue;
    let nb = u.newBase;
    for (let n = 1; n < 10000; n++) {
      const clash = await Promise.all(
        u.members.map(async (m) => {
          const t = path.join(u.destDir, nb + path.extname(m.path));
          return reserved.has(lower(t)) || (await exists(t));
        })
      );
      if (!clash.some(Boolean)) break;
      nb = `${u.newBase}_${n}`;
    }
    u.finalBase = nb;
    for (const m of u.members) {
      const from = u.tmp + path.extname(m.path);
      const to = path.join(u.destDir, nb + path.extname(m.path));
      reserved.add(lower(to));
      try {
        await moveFile(from, to);
        journal.push({ t: 'move', from: m.path, to });
      } catch (err) {
        await moveFile(from, m.path).catch(() => {});
        errors.push({ file: m.path, error: String(err.message || err) });
      }
    }
    L(`${path.relative(p.base, u.main.path)}  →  ${path.relative(p.base, path.join(u.destDir, nb + path.extname(u.main.path)))}${u.members.length > 1 ? `  (+${u.members.length - 1} file kèm)` : ''}${u.offset ? `  [giờ ${u.offset > 0 ? '+' : ''}${u.offset} phút]` : ''}`);
  }
  // 3. video / rác / lẻ
  const extraTotal = p.extra.length;
  i = 0;
  for (const x of p.extra) {
    prog({ phase: 'extra', done: i++, total: extraTotal, file: path.basename(x.from) });
    try {
      await mkdir(x.dir);
      const to = await freeName(x.dir, path.basename(x.from), reserved);
      await moveFile(x.from, to);
      journal.push({ t: 'move', from: x.from, to });
      L(`${path.relative(p.base, x.from)}  →  ${path.relative(p.base, to)}`);
    } catch (err) {
      errors.push({ file: x.from, error: String(err.message || err) });
    }
  }
  // 4. dọn thư mục rỗng
  const keep = new Set([lower(p.base), ...p.folders.map(lower), ...SPECIAL.map((s) => lower(path.join(p.base, s)))]);
  await removeEmptyDirs(p.dirs || [], keep, journal);

  L('');
  L('================ TỔNG KẾT ================');
  L(`Ảnh đã đặt tên: ${p.units.filter((u) => !u.failed).length} (${p.stats.pairs} cặp JPG + RAW)`);
  if (p.units.length) L(`Tên: ${p.units[0].finalBase || p.units[0].newBase} … ${p.units[p.units.length - 1].finalBase || p.units[p.units.length - 1].newBase}`);
  for (const f of p.perFolder) if (f.name) L(`  ${f.name}: ${f.count} ảnh (${f.first} … ${f.last})`);
  L(`Video → ${DIR_VIDEO}: ${p.stats.video} · File rác → ${DIR_RAC}: ${p.stats.junk} · Ảnh lẻ → ${DIR_LE}: ${p.stats.loose}`);
  if (p.stats.shifted) L(`Ảnh đã chỉnh lệch giờ: ${p.stats.shifted}`);
  L(`Lỗi: ${errors.length}`);
  for (const e of errors) L(`  ✗ ${e.file}: ${e.error}`);
  L(`Kết thúc: ${new Date().toLocaleString('vi-VN')}`);
  let logFile = null;
  try {
    const d = new Date();
    logFile = path.join(p.base, `PhotoPick_SapXep_${d.getFullYear()}${pad(d.getMonth() + 1, 2)}${pad(d.getDate(), 2)}_${pad(d.getHours(), 2)}${pad(d.getMinutes(), 2)}${pad(d.getSeconds(), 2)}.txt`);
    await fs.promises.writeFile(logFile, '﻿' + log.join('\r\n'), 'utf8');
  } catch {
    logFile = null;
  }
  prog({ phase: 'done', done: total, total });
  return { journal, errors, logFile, base: p.base, folders: p.folders.filter((d) => created.has(lower(d))) };
}

/** Đổi tên các thư mục ngày vừa tạo: [{ from, name }] */
async function renameFolders(list, journal) {
  const out = [];
  for (const { from, name } of list) {
    const clean = String(name || '').trim().replace(/[\\/:*?"<>|]/g, '');
    if (!clean || clean === path.basename(from)) {
      out.push({ from, to: from });
      continue;
    }
    const to = path.join(path.dirname(from), clean);
    try {
      if (await exists(to)) throw new Error('Đã có thư mục tên này');
      await fs.promises.rename(from, to);
      journal.push({ t: 'move', from, to });
      out.push({ from, to });
    } catch (err) {
      out.push({ from, to: from, error: String(err.message || err) });
    }
  }
  return out;
}

/** Hoàn tác: làm ngược từng bước. hooks.shiftDates(file, -phút) */
async function undo(journal, hooks = {}) {
  const errors = [];
  const prog = hooks.onProgress || (() => {});
  const steps = [...journal].reverse();
  let i = 0;
  for (const s of steps) {
    prog({ phase: 'undo', done: i++, total: steps.length });
    try {
      if (s.t === 'move') {
        if (await exists(s.to)) await moveFile(s.to, s.from);
      } else if (s.t === 'mkdir') {
        await fs.promises.rmdir(s.dir).catch(() => {});
      } else if (s.t === 'rmdir') {
        await fs.promises.mkdir(s.dir, { recursive: true });
      } else if (s.t === 'shift' && hooks.shiftDates) {
        await hooks.shiftDates(s.file, -s.min);
      }
    } catch (err) {
      errors.push({ step: s, error: String(err.message || err) });
    }
  }
  return { errors };
}

module.exports = { scan, plan, execute, renameFolders, undo, groupUnits, normPrefix, dayKey, SPECIAL, DIR_LE, DIR_RAC, DIR_VIDEO };
