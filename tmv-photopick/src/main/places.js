'use strict';
// "Máy tính": ổ đĩa (kèm dung lượng trống), thẻ nhớ, thư mục người dùng; đếm ảnh trong thư mục con.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { isMedia, isRaw, isVideo } = require('./formats');

const exists = (p) => fs.promises.access(p).then(() => true, () => false);

async function sizeOf(p) {
  try {
    const s = await fs.promises.statfs(p);
    return { total: s.blocks * s.bsize, free: s.bavail * s.bsize };
  } catch {
    return { total: null, free: null };
  }
}

// Windows: tên ổ (Volume label) và loại ổ (thẻ nhớ / USB / ổ mạng). Đọc 1 lần, nhớ 30 giây.
let winInfo = { at: 0, map: new Map() };
function winDriveInfo() {
  if (Date.now() - winInfo.at < 30000) return Promise.resolve(winInfo.map);
  return new Promise((resolve) => {
    const ps = 'Get-CimInstance Win32_LogicalDisk | ForEach-Object { "$($_.DeviceID)|$($_.DriveType)|$($_.VolumeName)" }';
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + ps], { timeout: 6000, windowsHide: true }, (err, out) => {
      const map = new Map();
      if (!err) for (const line of String(out).split(/\r?\n/)) {
        const [id, type, ...name] = line.split('|');
        if (/^[A-Z]:$/i.test(id || '')) map.set(id.toUpperCase(), { type: Number(type), name: name.join('|').trim() });
      }
      winInfo = { at: Date.now(), map };
      resolve(map);
    });
  });
}

/** Danh sách ổ đĩa: [{ path, label, kind: system|drive|card|external|network, hasDCIM, total, free }] */
async function listDrives(platform = process.platform) {
  const out = [];
  const add = async (p, label, kind) => {
    try {
      const st = await fs.promises.stat(p);
      if (!st.isDirectory()) return;
    } catch {
      return;
    }
    const hasDCIM = await exists(path.join(p, 'DCIM'));
    out.push({ path: p, label, kind: hasDCIM && kind !== 'system' ? 'card' : kind, hasDCIM, ...(await sizeOf(p)) });
  };
  if (platform === 'win32') {
    const info = await winDriveInfo();
    await Promise.all('CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => {
      const i = info.get(l + ':');
      const kind = l === 'C' ? 'system' : i && i.type === 2 ? 'external' : i && i.type === 4 ? 'network' : 'drive';
      const name = (i && i.name) || (l === 'C' ? 'Windows' : kind === 'network' ? 'Ổ mạng' : 'Ổ đĩa');
      return add(`${l}:\\`, `${name} (${l}:)`, kind);
    }));
    out.sort((a, b) => a.path.localeCompare(b.path));
  } else if (platform === 'darwin') {
    await add('/', 'Macintosh HD', 'system');
    const names = await fs.promises.readdir('/Volumes').catch(() => []);
    const rootDev = (await fs.promises.stat('/').catch(() => ({}))).dev;
    for (const n of names) {
      if (n.startsWith('.')) continue;
      const p = path.join('/Volumes', n);
      const st = await fs.promises.stat(p).catch(() => null);
      if (!st || st.dev === rootDev) continue; // "Macintosh HD" trỏ về ổ hệ thống
      await add(p, n, 'external');
    }
  } else {
    await add('/', 'Hệ thống (/)', 'system');
    const user = os.userInfo().username;
    for (const base of [`/media/${user}`, `/run/media/${user}`, '/media', '/mnt']) {
      const names = await fs.promises.readdir(base).catch(() => []);
      for (const n of names) {
        const p = path.join(base, n);
        if (!out.some((d) => d.path === p) && n !== user) await add(p, n, 'external');
      }
    }
  }
  return out;
}

/** Thư mục người dùng có thật trên máy. getPath: app.getPath của Electron. */
async function listSpecial(getPath) {
  const list = [['desktop', 'Desktop'], ['documents', 'Documents'], ['pictures', 'Pictures'], ['downloads', 'Downloads']];
  const out = [];
  for (const [key, name] of list) {
    let p = null;
    try { p = getPath(key); } catch { /* không có */ }
    if (p && (await exists(p))) out.push({ key, name, path: p });
  }
  return out;
}

const SKIP = (n) => n.startsWith('.') || n.startsWith('$') || /^(system volume information|recycler|found\.\d+)$/i.test(n);

/** Tên thư mục con (bỏ thư mục ẩn / hệ thống). */
async function subdirs(dir) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isDirectory() && !SKIP(e.name)).map((e) => e.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

/** Đếm ảnh / video / thư mục con, kèm ảnh đầu tiên để làm hình đại diện (ưu tiên JPG). */
async function peekDir(dir) {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => null);
  if (!entries) return { dir, ok: false };
  let photos = 0, videos = 0, dirs = 0;
  let first = null, firstRaw = null;
  const names = entries.map((e) => e.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const byName = new Map(entries.map((e) => [e.name, e]));
  for (const n of names) {
    const e = byName.get(n);
    if (SKIP(n)) continue;
    if (e.isDirectory()) { dirs++; continue; }
    if (!isMedia(n)) continue;
    if (isVideo(n)) { videos++; continue; }
    photos++;
    if (!first && !isRaw(n)) first = path.join(dir, n);
    if (!firstRaw && isRaw(n)) firstRaw = path.join(dir, n);
  }
  return { dir, ok: true, photos, videos, dirs, cover: first || firstRaw };
}

async function peekDirs(dirs, conc = 8) {
  const list = dirs.slice(0, 400);
  const out = new Array(list.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(conc, list.length) }, async () => {
    while (i < list.length) {
      const k = i++;
      out[k] = await peekDir(list[k]);
    }
  }));
  return out;
}

module.exports = { listDrives, listSpecial, subdirs, peekDir, peekDirs };
