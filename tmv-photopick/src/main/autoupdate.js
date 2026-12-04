'use strict';
// Tự cập nhật một bấm: tải bản mới về nền, kiểm tra SHA-256, rồi cài khi khởi động lại.
//  - Windows (đã cài bằng Setup.exe): chạy bộ cài mới ở chế độ im lặng (/S) rồi mở lại app.
//  - macOS (app nằm trong thư mục ghi được, ví dụ /Applications): giải nén .zip, thay gói .app bằng script nhỏ.
//  - Còn lại (bản Portable, bản .zip Windows, chạy từ ổ DMG, Linux): mở trình duyệt để tải như cũ.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/** Chọn file dùng để tự cài: Setup.exe cho Windows, .zip đúng chip cho Mac. */
function pickInstallAsset(assets, platform, arch) {
  const list = (assets || []).filter((a) => a && a.name && a.browser_download_url);
  let a = null;
  if (platform === 'win32') a = list.find((x) => /setup.*\.exe$/i.test(x.name));
  else if (platform === 'darwin') {
    const re = arch === 'arm64' ? /(arm64|applesilicon).*\.zip$/i : /(x64|intel).*\.zip$/i;
    a = list.find((x) => re.test(x.name));
  }
  if (!a) return null;
  const m = /^sha256:([0-9a-f]{64})$/i.exec(a.digest || '');
  return { name: a.name, url: a.browser_download_url, size: a.size || 0, sha256: m ? m[1].toLowerCase() : null };
}

/** Đường dẫn gói .app đang chạy (macOS), ví dụ /Applications/TMV PhotoPick.app */
function macBundlePath(execPath) {
  const i = execPath.indexOf('.app/Contents/MacOS/');
  return i < 0 ? null : execPath.slice(0, i + 4);
}

function canWrite(p, fsx = fs) {
  try {
    fsx.accessSync(p, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Máy này có tự cài được không.
 * Trả về { mode: 'win-nsis' | 'mac-bundle' | null, reason }
 */
function installMode({ platform, execPath, env = process.env, productName = 'TMV PhotoPick', fsx = fs }) {
  if (platform === 'win32') {
    if (env.PORTABLE_EXECUTABLE_FILE) return { mode: null, reason: 'Bản Portable: hãy tải bản mới bằng trình duyệt.' };
    const uninstaller = path.join(path.dirname(execPath), `Uninstall ${productName}.exe`);
    if (!fsx.existsSync(uninstaller)) return { mode: null, reason: 'App không được cài bằng bộ cài Setup.' };
    return { mode: 'win-nsis' };
  }
  if (platform === 'darwin') {
    const bundle = macBundlePath(execPath);
    if (!bundle) return { mode: null, reason: 'Không xác định được vị trí app.' };
    if (bundle.includes('/AppTranslocation/') || bundle.startsWith('/Volumes/')) {
      return { mode: null, reason: 'Hãy kéo app vào thư mục Applications để dùng tự cập nhật.' };
    }
    if (!canWrite(path.dirname(bundle), fsx) || !canWrite(bundle, fsx)) {
      return { mode: null, reason: 'Không có quyền ghi vào thư mục chứa app.' };
    }
    return { mode: 'mac-bundle', bundle };
  }
  return { mode: null, reason: 'Hệ điều hành này chưa hỗ trợ tự cập nhật.' };
}

/**
 * Tải file về dest, báo tiến độ, kiểm tra kích thước và SHA-256 (nếu GitHub cung cấp).
 * fetchFn: Electron net.fetch (tự theo chuyển hướng của GitHub).
 */
async function downloadAsset({ asset, dest, fetchFn, onProgress, signal }) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = dest + '.part';
  const res = await fetchFn(asset.url, { signal, headers: { 'User-Agent': 'TMV-PhotoPick-Updater' } });
  if (!res.ok || !res.body) throw new Error('Tải bản cập nhật lỗi: mã ' + res.status);
  const total = asset.size || Number(res.headers.get('content-length')) || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(part);
  let received = 0;
  let lastTick = 0;
  try {
    for await (const chunk of res.body) {
      const buf = Buffer.from(chunk);
      hash.update(buf);
      received += buf.length;
      if (!out.write(buf)) await new Promise((r) => out.once('drain', r));
      const now = Date.now();
      if (onProgress && (now - lastTick > 200 || received === total)) {
        lastTick = now;
        onProgress({ received, total });
      }
    }
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  } catch (err) {
    out.destroy();
    fs.rmSync(part, { force: true });
    throw err;
  }
  if (asset.size && received !== asset.size) {
    fs.rmSync(part, { force: true });
    throw new Error(`File tải về không đủ (${received}/${asset.size} byte)`);
  }
  const digest = hash.digest('hex');
  if (asset.sha256 && digest !== asset.sha256) {
    fs.rmSync(part, { force: true });
    throw new Error('File tải về bị hỏng (sai mã SHA-256)');
  }
  fs.renameSync(part, dest);
  if (onProgress) onProgress({ received, total: total || received });
  return { file: dest, sha256: digest };
}

/** Tham số chạy bộ cài NSIS im lặng; --force-run để mở lại app sau khi cài. */
function winInstallArgs(relaunch) {
  return relaunch ? ['/S', '--updated', '--force-run'] : ['/S', '--updated'];
}

const shq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

/** Script bash thay gói .app trên macOS sau khi app cũ đã thoát. */
function macSwapScript({ pid, bundle, newBundle, relaunch, logFile }) {
  return `#!/bin/bash
# TMV PhotoPick: thay bản cũ bằng bản mới sau khi app thoát
exec >>${shq(logFile)} 2>&1
echo "[$(date)] cập nhật: ${newBundle.replace(/[`$"\\]/g, '')}"
PID=${Number(pid)}
APP=${shq(bundle)}
NEW=${shq(newBundle)}
OLD="$APP.old-update"
for i in $(seq 1 150); do kill -0 "$PID" 2>/dev/null || break; sleep 0.2; done
[ -d "$NEW" ] || { echo "không thấy bản mới"; exit 1; }
rm -rf "$OLD"
if mv "$APP" "$OLD" && mv "$NEW" "$APP"; then
  xattr -cr "$APP" 2>/dev/null || true
  rm -rf "$OLD"
  echo "xong"
else
  echo "lỗi khi thay app, khôi phục bản cũ"
  [ -d "$APP" ] || mv "$OLD" "$APP"
fi
${relaunch ? 'open "$APP"' : ''}
`;
}

/** Tìm gói .app đầu tiên trong thư mục đã giải nén. */
function findBundle(dir, fsx = fs) {
  for (const name of fsx.readdirSync(dir)) {
    if (name.endsWith('.app')) return path.join(dir, name);
  }
  return null;
}

module.exports = { pickInstallAsset, installMode, macBundlePath, downloadAsset, winInstallArgs, macSwapScript, findBundle };
