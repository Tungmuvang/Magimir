'use strict';
// Lấy lại file vừa chuyển vào Thùng rác (cho Hoàn tác Ctrl+Z).
// - Windows: mỗi file trong <ổ>:\$Recycle.Bin\<SID>\ có cặp $Ixxxx (ghi đường dẫn gốc + giờ xoá) và $Rxxxx (nội dung).
//   Đọc $I để tìm đúng file, chuyển $R về chỗ cũ rồi xoá $I (Explorer làm y như vậy khi bấm Restore).
// - macOS: file nằm trong ~/.Trash (ổ trong) hoặc /Volumes/<ổ>/.Trashes/<uid> (ổ ngoài), có thể bị đổi tên khi trùng.
const fs = require('fs');
const path = require('path');
const os = require('os');

/** Đọc file $I của Thùng rác Windows (bản Vista/7 = 1 và Windows 10/11 = 2). */
function parseRecycleInfo(buf) {
  if (!buf || buf.length < 24) return null;
  const version = buf.readUInt32LE(0);
  const deletedAt = Number((buf.readBigUInt64LE(16) - 116444736000000000n) / 10000n); // FILETIME -> ms
  let p;
  if (version === 2) {
    const n = buf.readUInt32LE(24);
    p = buf.slice(28, 28 + n * 2).toString('utf16le');
  } else if (version === 1) {
    p = buf.slice(24, 24 + 520).toString('utf16le');
  } else return null;
  p = p.replace(/\0.*$/s, '');
  return p ? { path: p, deletedAt } : null;
}

/** Ghi file $I (để test). */
function buildRecycleInfo(p, deletedAtMs, size = 0) {
  const name = Buffer.from(p + '\0', 'utf16le');
  const b = Buffer.alloc(28 + name.length);
  b.writeUInt32LE(2, 0);
  b.writeBigUInt64LE(BigInt(size), 8);
  b.writeBigUInt64LE(BigInt(deletedAtMs) * 10000n + 116444736000000000n, 16);
  b.writeUInt32LE(name.length / 2, 24);
  name.copy(b, 28);
  return b;
}

const exists = (p) => fs.promises.access(p).then(() => true, () => false);

/** Gom file cần lấy lại theo ổ đĩa / thư mục Thùng rác. */
function byKey(files, keyOf) {
  const m = new Map();
  for (const f of files) {
    const k = keyOf(f);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(f);
  }
  return m;
}

/**
 * Windows. binRoot(drive) trả thư mục $Recycle.Bin của ổ (cho phép thay khi test).
 * @returns {Promise<{restored: string[], missing: string[]}>}
 */
async function restoreWindows(files, { binRoot = (drive) => drive + '\\$Recycle.Bin' } = {}) {
  const restored = [];
  const missing = [];
  const groups = byKey(files, (f) => (/^[A-Za-z]:/.test(f) ? f.slice(0, 2).toUpperCase() : ''));
  for (const [drive, list] of groups) {
    const want = new Map(list.map((f) => [f.toLowerCase(), f]));
    const found = new Map(); // đường dẫn gốc (thường) -> { info, iFile, rFile }
    if (drive) {
      const root = binRoot(drive);
      const sids = await fs.promises.readdir(root).catch(() => []);
      for (const sid of sids) {
        const dir = path.join(root, sid);
        const names = await fs.promises.readdir(dir).catch(() => null); // thư mục của người dùng khác: không có quyền
        if (!names) continue;
        for (const n of names) {
          if (!/^\$I/i.test(n)) continue;
          const info = parseRecycleInfo(await fs.promises.readFile(path.join(dir, n)).catch(() => null));
          if (!info) continue;
          const k = info.path.toLowerCase();
          if (!want.has(k)) continue;
          const prev = found.get(k);
          // xoá cùng một file nhiều lần: lấy lần xoá gần nhất
          if (!prev || info.deletedAt > prev.info.deletedAt) found.set(k, { info, iFile: path.join(dir, n), rFile: path.join(dir, '$R' + n.slice(2)) });
        }
      }
    }
    for (const [k, orig] of want) {
      const f = found.get(k);
      if (!f || (await exists(orig)) || !(await exists(f.rFile))) {
        missing.push(orig);
        continue;
      }
      try {
        await fs.promises.mkdir(path.dirname(orig), { recursive: true });
        await fs.promises.rename(f.rFile, orig);
        await fs.promises.unlink(f.iFile).catch(() => {});
        restored.push(orig);
      } catch {
        missing.push(orig);
      }
    }
  }
  return { restored, missing };
}

/** Thùng rác macOS chứa file f: ổ ngoài /Volumes/X/.Trashes/<uid>, còn lại ~/.Trash. */
function macTrashDir(f, { home = os.homedir(), uid = process.getuid ? process.getuid() : 501 } = {}) {
  const m = /^\/Volumes\/[^/]+/.exec(f);
  return m ? path.posix.join(m[0], '.Trashes', String(uid)) : path.join(home, '.Trash'); // /Volumes/... luôn là đường dẫn macOS
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** macOS: tìm theo tên (Finder đổi thành "tên 2.jpg" hoặc "tên 10.23.45.jpg" khi trùng), chọn file vừa chuyển vào gần nhất. */
async function restoreMac(files, opts = {}) {
  const restored = [];
  const missing = [];
  let denied = false;
  const used = new Set();
  for (const orig of files) {
    const dir = macTrashDir(orig, opts);
    const names = await fs.promises.readdir(dir).catch((e) => {
      if (e && (e.code === 'EPERM' || e.code === 'EACCES')) denied = true;
      return [];
    });
    const ext = path.extname(orig);
    const base = path.basename(orig, ext);
    const re = new RegExp('^' + escRe(base) + '( \\d+| \\d{1,2}\\.\\d{2}\\.\\d{2}( [AP]M)?)?' + escRe(ext) + '$', 'i');
    let best = null;
    for (const n of names) {
      const p = path.join(dir, n);
      if (!re.test(n) || used.has(p)) continue;
      const st = await fs.promises.stat(p).catch(() => null);
      if (st && st.isFile() && (!best || st.ctimeMs > best.t)) best = { p, t: st.ctimeMs };
    }
    if (!best || (await exists(orig))) {
      missing.push(orig);
      continue;
    }
    try {
      await fs.promises.rename(best.p, orig);
      used.add(best.p);
      restored.push(orig);
    } catch {
      missing.push(orig);
    }
  }
  return { restored, missing, denied };
}

async function restoreFromTrash(files, platform = process.platform) {
  files = [...new Set(files.filter((f) => typeof f === 'string' && path.isAbsolute(f)))];
  if (!files.length) return { restored: [], missing: [] };
  if (platform === 'win32') return restoreWindows(files);
  if (platform === 'darwin') return restoreMac(files);
  return { restored: [], missing: files };
}

module.exports = { parseRecycleInfo, buildRecycleInfo, restoreWindows, restoreMac, macTrashDir, restoreFromTrash };
