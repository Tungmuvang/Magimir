'use strict';
const fs = require('fs');
const path = require('path');
const { COMPANION_EXT, sidecarPath, isImage } = require('./formats');
const { expand, sanitize } = require('./template');

async function exists(p) {
  try {
    await fs.promises.access(p);
    return true;
  } catch {
    return false;
  }
}

/** Các file đi kèm (cùng tên gốc): .xmp, .wav ... */
async function companionsOf(file) {
  const dir = path.dirname(file);
  const base = path.basename(file, path.extname(file));
  const out = [];
  const seen = new Set();
  for (const ext of COMPANION_EXT) {
    const c = path.join(dir, base + ext);
    if (c === file) continue;
    if (await exists(c)) {
      // trên Windows/macOS hệ thống file không phân biệt hoa thường -> tránh trùng
      const real = (await fs.promises.realpath(c)).toLowerCase();
      if (seen.has(real)) continue;
      seen.add(real);
      out.push(c);
    }
  }
  return out;
}

/** Tạo tên file không trùng trong thư mục đích: name.ext, name-1.ext, name-2.ext ... */
async function uniqueTarget(dir, base, ext, reserved) {
  let candidate = path.join(dir, base + ext);
  let i = 1;
  while ((await exists(candidate)) || (reserved && reserved.has(candidate.toLowerCase()))) {
    candidate = path.join(dir, `${base}-${i}${ext}`);
    i++;
  }
  if (reserved) reserved.add(candidate.toLowerCase());
  return candidate;
}

async function copyPreserve(src, dst) {
  await fs.promises.mkdir(path.dirname(dst), { recursive: true });
  await fs.promises.copyFile(src, dst, fs.constants.COPYFILE_EXCL);
  const st = await fs.promises.stat(src);
  await fs.promises.utimes(dst, st.atime, st.mtime).catch(() => {});
  const st2 = await fs.promises.stat(dst);
  if (st2.size !== st.size) throw new Error(`Sai kích thước sau khi copy: ${dst}`);
}

async function movePreserve(src, dst) {
  await fs.promises.mkdir(path.dirname(dst), { recursive: true });
  try {
    if (await exists(dst)) throw new Error(`Đã tồn tại: ${dst}`);
    await fs.promises.rename(src, dst);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    await copyPreserve(src, dst); // khác ổ đĩa -> copy rồi xoá
    await fs.promises.unlink(src);
  }
}

/**
 * Copy / di chuyển / đổi tên hàng loạt.
 * opts: { mode: 'copy'|'move'|'rename', destDir, template, startSeq, infoOf(file) }
 * Trả về [{ from, to, error? }]
 */
async function transfer(files, opts) {
  const { mode, template, infoOf } = opts;
  let seq = Number(opts.startSeq) || 1;
  const reserved = new Set();
  const results = [];
  for (const file of files) {
    try {
      const ext = path.extname(file);
      const destDir = mode === 'rename' ? path.dirname(file) : opts.destDir;
      const info = (infoOf && (await infoOf(file))) || { path: file };
      let base = path.basename(file, ext);
      if (template && template.trim()) base = sanitize(expand(template, { ...info, path: file }, seq, { forFilename: true })) || base;
      seq++;
      let target = path.join(destDir, base + ext);
      if (mode === 'rename' && target === file) {
        results.push({ from: file, to: file });
        continue;
      }
      const partners = (opts.pairs && opts.pairs[file]) || []; // RAW đi kèm JPEG: giữ cùng tên mới
      target = await uniqueTarget(destDir, base, ext, reserved);
      let newBase = path.basename(target, ext);
      for (let n = 1; partners.length && n < 10000; n++) {
        const clash = await Promise.all(partners.map((pp) => exists(path.join(destDir, newBase + path.extname(pp)))));
        if (!clash.some(Boolean)) break;
        reserved.delete(target.toLowerCase());
        target = await uniqueTarget(destDir, `${base}-${n}`, ext, reserved);
        newBase = path.basename(target, ext);
      }
      const comps = await companionsOf(file);
      if (mode === 'copy') await copyPreserve(file, target);
      else await movePreserve(file, target);
      for (const pp of partners) {
        const pTarget = path.join(destDir, newBase + path.extname(pp));
        if (pTarget === pp) continue;
        try {
          if (mode === 'copy') await copyPreserve(pp, pTarget);
          else await movePreserve(pp, pTarget);
        } catch (err) {
          results.push({ from: pp, error: String(err.message || err), partner: true });
        }
      }
      for (const c of comps) {
        const cTarget = path.join(destDir, newBase + path.extname(c));
        try {
          if (mode === 'copy') await copyPreserve(c, cTarget);
          else await movePreserve(c, cTarget);
        } catch {
          /* bỏ qua lỗi file đi kèm */
        }
      }
      results.push({ from: file, to: target });
    } catch (err) {
      results.push({ from: file, error: String(err.message || err) });
    }
  }
  return results;
}

/**
 * Gộp RAW + JPEG cùng tên (cùng thư mục) thành 1 ảnh, như Photo Mechanic.
 * Ảnh hiển thị là JPEG (xem nhanh); file RAW đi kèm nằm ở `pair`.
 * Chỉ gộp khi tên gốc có đúng 1 JPEG và 1 RAW.
 */
function pairRawJpeg(files, isRawFn) {
  const groups = new Map();
  for (const f of files) {
    const p = f.path;
    const key = path.join(path.dirname(p), path.basename(p, path.extname(p))).toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const drop = new Set();
  const out = [];
  for (const f of files) {
    if (drop.has(f)) continue;
    const p = f.path;
    const g = groups.get(path.join(path.dirname(p), path.basename(p, path.extname(p))).toLowerCase());
    const jpgs = g.filter((x) => /\.(jpe?g)$/i.test(x.path));
    const raws = g.filter((x) => isRawFn(x.path));
    if (g.length >= 2 && jpgs.length === 1 && raws.length === 1) {
      const [j, r] = [jpgs[0], raws[0]];
      drop.add(j);
      drop.add(r);
      out.push({ ...j, pair: r.path, pairName: r.name, pairSize: r.size });
      continue;
    }
    out.push(f);
  }
  return out;
}

/** Liệt kê thư mục: các thư mục con + file ảnh. */
async function listFolder(dir) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  const subdirs = [];
  const imgs = [];
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name.startsWith('$')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) subdirs.push(e.name);
    else if ((e.isFile() || e.isSymbolicLink()) && isImage(e.name)) imgs.push(full);
  }
  subdirs.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  const files = [];
  const CONC = 64;
  for (let i = 0; i < imgs.length; i += CONC) {
    const chunk = imgs.slice(i, i + CONC);
    const stats = await Promise.all(chunk.map((f) => fs.promises.stat(f).catch(() => null)));
    chunk.forEach((f, k) => {
      const st = stats[k];
      if (st && st.isFile()) files.push({ path: f, name: path.basename(f), size: st.size, mtimeMs: st.mtimeMs });
    });
  }
  const parent = path.dirname(dir);
  return { dir, parent: parent !== dir ? parent : null, subdirs, files };
}

/** Quét đệ quy (dùng cho nhập ảnh từ thẻ nhớ). */
async function scanRecursive(root, { maxFiles = 100000 } = {}) {
  const out = [];
  const SKIP = new Set(['.trashes', '.spotlight-v100', '.fseventsd', 'system volume information', '$recycle.bin']);
  async function walk(dir, depth) {
    if (depth > 12 || out.length >= maxFiles) return;
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || SKIP.has(e.name.toLowerCase())) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await walk(full, depth + 1);
      else if (e.isFile() && isImage(e.name)) {
        const st = await fs.promises.stat(full).catch(() => null);
        if (st) out.push({ path: full, size: st.size, mtimeMs: st.mtimeMs });
      }
    }
  }
  await walk(root, 0);
  return out;
}

module.exports = { transfer, pairRawJpeg, listFolder, scanRecursive, companionsOf, copyPreserve, uniqueTarget, exists, sidecarPath };
