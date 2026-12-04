'use strict';
// "Mở bằng Camera Raw" giống Adobe Bridge.
//  - RAW / DNG: mở thẳng bằng Photoshop -> Photoshop tự bật Camera Raw (nhiều ảnh thì có dải ảnh bên trái).
//  - JPEG / TIFF / HEIC / PNG…: Photoshop mặc định mở thẳng vào tài liệu, nên app tạo một script .jsx nhỏ
//    bảo Photoshop "mở bằng Camera Raw"; nếu không được thì mở ảnh rồi chạy Bộ lọc Camera Raw.

const fs = require('fs');
const path = require('path');
const { RAW_EXT, extOf } = require('./formats');

const ACR_DIRECT = new Set([...RAW_EXT, '.dng']);

/** Tách ảnh: RAW/DNG (Photoshop tự mở Camera Raw) và ảnh thường (cần script). */
function splitForCameraRaw(files) {
  const raw = [];
  const other = [];
  for (const f of files || []) (ACR_DIRECT.has(extOf(f)) ? raw : other).push(f);
  return { raw, other };
}

/** Số phiên bản trong tên thư mục: "Adobe Photoshop 2025" -> 2025, "Adobe Photoshop CC 2019" -> 2019, "CS6" -> 6 */
function psRank(name) {
  const y = /(20\d\d)/.exec(name);
  if (y) return Number(y[1]);
  const cs = /CS(\d+)/i.exec(name);
  return cs ? Number(cs[1]) : 1;
}

function safeList(dir, fsx) {
  try {
    return fsx.readdirSync(dir);
  } catch {
    return [];
  }
}

/** Tìm Photoshop mới nhất đã cài. Trả về đường dẫn Photoshop.exe (Windows) / gói .app (macOS) hoặc null. */
function findPhotoshop({ platform = process.platform, env = process.env, fsx = fs } = {}) {
  const found = [];
  if (platform === 'win32') {
    const roots = [env.ProgramFiles, env.ProgramW6432, 'C:\\Program Files'].filter(Boolean);
    for (const root of [...new Set(roots)]) {
      const adobe = path.win32.join(root, 'Adobe');
      for (const name of safeList(adobe, fsx)) {
        if (!/^Adobe Photoshop/i.test(name)) continue;
        const exe = path.win32.join(adobe, name, 'Photoshop.exe');
        if (fsx.existsSync(exe)) found.push({ p: exe, rank: psRank(name) });
      }
    }
  } else if (platform === 'darwin') {
    for (const root of ['/Applications', path.posix.join(env.HOME || '', 'Applications')]) {
      for (const name of safeList(root, fsx)) {
        if (!/^Adobe Photoshop/i.test(name)) continue;
        const full = path.posix.join(root, name);
        if (name.endsWith('.app')) {
          found.push({ p: full, rank: psRank(name) });
          continue;
        }
        for (const inner of safeList(full, fsx)) {
          if (/^Adobe Photoshop.*\.app$/i.test(inner)) found.push({ p: path.posix.join(full, inner), rank: psRank(inner) });
        }
      }
    }
  }
  found.sort((a, b) => b.rank - a.rank);
  return found.length ? found[0].p : null;
}

/** Đường dẫn có phải Photoshop không (dùng lại "Ứng dụng chỉnh sửa" nếu người dùng đã chọn Photoshop). */
function isPhotoshopPath(p) {
  return !!p && /photoshop/i.test(path.basename(p.replace(/[\\/]+$/, '')));
}

/** Chuỗi JS an toàn cho ExtendScript (ký tự ngoài ASCII viết dạng \uXXXX để không lỗi mã hoá). */
function jsxString(s) {
  return JSON.stringify(String(s)).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
}

/** Script Photoshop mở từng ảnh thường trong Camera Raw. */
function buildJsx(files) {
  return `// TMV PhotoPick: open images in Camera Raw
#target photoshop
app.bringToFront();
(function () {
  var files = [${files.map(jsxString).join(', ')}];
  var c = charIDToTypeID, s = stringIDToTypeID;
  for (var i = 0; i < files.length; i++) {
    var f = new File(files[i]);
    if (!f.exists) continue;
    try {
      var d = new ActionDescriptor();
      d.putPath(c('null'), f);
      d.putClass(c('As  '), s('Adobe Camera Raw'));
      executeAction(c('Opn '), d, DialogModes.ALL);
    } catch (e) {
      if (e.number === 8007) return; // user pressed Cancel
      try {
        app.open(f);
        executeAction(s('Adobe Camera Raw Filter'), undefined, DialogModes.ALL);
      } catch (e2) {
        if (e2.number === 8007) return;
      }
    }
  }
})();
`;
}

/**
 * Lệnh cần chạy để mở ảnh bằng Camera Raw.
 * Trả về danh sách { cmd, args } (chưa chạy) để dễ kiểm thử.
 */
function cameraRawCommands({ platform, photoshop, files, jsxFile }) {
  const { raw, other } = splitForCameraRaw(files);
  const out = [];
  const run = (args) => (platform === 'darwin' ? { cmd: 'open', args: ['-a', photoshop, ...args] } : { cmd: photoshop, args });
  if (raw.length) out.push(run(raw));
  if (other.length && jsxFile) out.push(run([jsxFile]));
  return out;
}

module.exports = { splitForCameraRaw, findPhotoshop, isPhotoshopPath, buildJsx, jsxString, cameraRawCommands, psRank };
