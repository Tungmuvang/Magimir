'use strict';
const { sortShots } = require('../renderer/seqorder');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanRecursive, companionsOf, copyPreserve, exists } = require('./fileops');
const { expand, expandDir, sanitize } = require('./template');

/** Tìm ổ đĩa / thẻ nhớ đang gắn vào máy. Ổ có thư mục DCIM được đánh dấu là thẻ máy ảnh. */
async function listVolumes() {
  const vols = [];
  const add = async (p, label) => {
    try {
      const st = await fs.promises.stat(p);
      if (!st.isDirectory()) return;
      const hasDCIM = await exists(path.join(p, 'DCIM'));
      vols.push({ path: p, label: label || p, hasDCIM });
    } catch {
      /* ổ không truy cập được */
    }
  };
  if (process.platform === 'win32') {
    const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    await Promise.all(letters.map((l) => add(`${l}:\\`, `${l}:`)));
    vols.sort((a, b) => a.path.localeCompare(b.path));
  } else if (process.platform === 'darwin') {
    const names = await fs.promises.readdir('/Volumes').catch(() => []);
    for (const n of names) if (!n.startsWith('.') && n !== 'Macintosh HD') await add(path.join('/Volumes', n), n);
  } else {
    const user = os.userInfo().username;
    for (const base of [`/media/${user}`, `/run/media/${user}`, '/media', '/mnt']) {
      const names = await fs.promises.readdir(base).catch(() => []);
      for (const n of names) await add(path.join(base, n), n);
    }
  }
  return vols.sort((a, b) => Number(b.hasDCIM) - Number(a.hasDCIM));
}

/** Nguồn nhập: nếu thư mục có DCIM thì chỉ quét DCIM (bỏ qua file rác hệ thống). */
async function scanSources(sources) {
  const all = [];
  const seen = new Set();
  for (const src of sources) {
    const dcim = path.join(src, 'DCIM');
    const root = (await exists(dcim)) ? dcim : src;
    for (const f of await scanRecursive(root)) {
      if (seen.has(f.path)) continue;
      seen.add(f.path);
      all.push(f);
    }
  }
  return all;
}

class IngestJob {
  constructor({ meta, onProgress }) {
    this.meta = meta;
    this.onProgress = onProgress || (() => {});
    this.cancelled = false;
  }

  cancel() {
    this.cancelled = true;
  }

  /**
   * opts: {
   *   sources: [thư mục], files?: [đường dẫn] (nếu chỉ nhập một phần),
   *   dest, backup?, folderTemplate, renameTemplate, startSeq,
   *   skipDuplicates (bool), iptc? (object áp dụng lúc nhập), onlyNewerThanMs?
   * }
   */
  async run(opts) {
    const started = Date.now();
    this.onProgress({ phase: 'scan', done: 0, total: 0 });
    let items = opts.files && opts.files.length
      ? await Promise.all(opts.files.map(async (p) => ({ path: p, ...(await fs.promises.stat(p).then((s) => ({ size: s.size, mtimeMs: s.mtimeMs }))) })))
      : await scanSources(opts.sources || []);
    if (opts.onlyNewerThanMs) items = items.filter((i) => i.mtimeMs >= opts.onlyNewerThanMs);

    // Đọc ngày chụp để đặt tên thư mục / số thứ tự theo thời gian chụp
    const total = items.length;
    let readDone = 0;
    const infos = new Map();
    const CHUNK = 24;
    for (let i = 0; i < items.length; i += CHUNK) {
      if (this.cancelled) break;
      const chunk = items.slice(i, i + CHUNK);
      const sums = await this.meta.readMany(chunk.map((c) => c.path));
      sums.forEach((s, k) => {
        const it = chunk[k];
        infos.set(it.path, {
          path: it.path,
          mtimeMs: it.mtimeMs,
          date: new Date(s && s.dateMs ? s.dateMs : it.mtimeMs),
          camera: s && s.camera,
          make: s && s.make,
          lens: s && s.lens,
          iso: s && s.iso,
          serial: s && s.serial,
          rating: s && s.rating,
        });
      });
      readDone += chunk.length;
      this.onProgress({ phase: 'read', done: readDone, total });
    }
    // theo thời gian chụp; trùng giây thì theo số file nối tiếp (thẻ nhớ quay vòng 9999 → 0001 vẫn đúng thứ tự)
    const sorted = sortShots(items, { getName: (it) => it.path, getTime: (it) => infos.get(it.path).date.getTime() });
    items.splice(0, items.length, ...sorted);

    let seq = Number(opts.startSeq) || 1;
    let copied = 0;
    let skipped = 0;
    let bytes = 0;
    const errors = [];
    const destFiles = [];
    const reserved = new Set();
    const totalBytes = items.reduce((s, i) => s + (i.size || 0), 0);

    for (let idx = 0; idx < items.length; idx++) {
      if (this.cancelled) break;
      const it = items[idx];
      const info = infos.get(it.path);
      const ext = path.extname(it.path);
      const extLower = ext.toLowerCase();
      const rel = opts.folderTemplate ? expandDir(opts.folderTemplate, info, seq) : '';
      let base = path.basename(it.path, ext);
      if (opts.renameTemplate && opts.renameTemplate.trim()) {
        base = sanitize(expand(opts.renameTemplate, info, seq, { forFilename: true })) || base;
      }
      seq++;
      const outExt = opts.lowercaseExt ? extLower : ext;
      try {
        const targets = [path.join(opts.dest, rel)];
        if (opts.backup) targets.push(path.join(opts.backup, rel));
        let primaryTarget = null;
        let didCopy = false;
        for (let t = 0; t < targets.length; t++) {
          const dir = targets[t];
          let target = path.join(dir, base + outExt);
          if (await exists(target)) {
            const st = await fs.promises.stat(target);
            if (opts.skipDuplicates !== false && st.size === it.size) {
              if (t === 0) primaryTarget = null;
              continue; // đã nhập trước đó -> bỏ qua
            }
            let n = 1;
            while ((await exists(target)) || reserved.has(target.toLowerCase())) {
              target = path.join(dir, `${base}-${n}${outExt}`);
              n++;
            }
          }
          reserved.add(target.toLowerCase());
          await copyPreserve(it.path, target);
          didCopy = true;
          const newBase = path.basename(target, outExt);
          for (const c of await companionsOf(it.path)) {
            await copyPreserve(c, path.join(dir, newBase + path.extname(c).toLowerCase())).catch(() => {});
          }
          if (opts.iptc && Object.keys(opts.iptc).length) {
            await this.meta.write(target, { iptc: opts.iptc }).catch((e) => errors.push({ file: target, error: String(e.message || e) }));
          }
          if (t === 0) primaryTarget = target;
        }
        if (didCopy) {
          copied++;
          bytes += it.size || 0;
          if (primaryTarget) destFiles.push(primaryTarget);
        } else skipped++;
      } catch (err) {
        errors.push({ file: it.path, error: String(err.message || err) });
      }
      this.onProgress({
        phase: 'copy', done: idx + 1, total, copied, skipped, errors: errors.length, bytes, totalBytes,
        current: path.basename(it.path), elapsedMs: Date.now() - started,
      });
    }
    const result = {
      phase: 'done', cancelled: this.cancelled, total, copied, skipped, errors, bytes,
      dest: opts.dest, nextSeq: seq, elapsedMs: Date.now() - started, destFiles,
    };
    this.onProgress(result);
    return result;
  }
}

module.exports = { IngestJob, listVolumes, scanSources };
