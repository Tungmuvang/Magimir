'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const AU = require('../src/main/autoupdate');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tmv-au-'));
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const assets = [
  'TMV-PhotoPick-Setup-1.2.0.exe',
  'TMV-PhotoPick-Portable-1.2.0.exe',
  'TMV-PhotoPick-1.2.0-mac-arm64.dmg',
  'TMV-PhotoPick-1.2.0-mac-arm64.zip',
  'TMV-PhotoPick-1.2.0-mac-x64.zip',
].map((name, i) => ({ name, size: 100 + i, digest: 'sha256:' + 'ab'.repeat(32), browser_download_url: 'https://github.com/dl/' + name }));

test('chọn file tự cài đúng máy, kèm SHA-256', () => {
  const w = AU.pickInstallAsset(assets, 'win32', 'x64');
  assert.strictEqual(w.name, 'TMV-PhotoPick-Setup-1.2.0.exe');
  assert.strictEqual(w.sha256, 'ab'.repeat(32));
  assert.strictEqual(AU.pickInstallAsset(assets, 'darwin', 'arm64').name, 'TMV-PhotoPick-1.2.0-mac-arm64.zip');
  assert.strictEqual(AU.pickInstallAsset(assets, 'darwin', 'x64').name, 'TMV-PhotoPick-1.2.0-mac-x64.zip');
  assert.strictEqual(AU.pickInstallAsset(assets, 'linux', 'x64'), null);
});

test('nhận biết máy có tự cài được không', () => {
  const d = tmp();
  const exe = path.join(d, 'TMV PhotoPick.exe');
  assert.strictEqual(AU.installMode({ platform: 'win32', execPath: exe, env: {} }).mode, null);
  fs.writeFileSync(path.join(d, 'Uninstall TMV PhotoPick.exe'), '');
  assert.strictEqual(AU.installMode({ platform: 'win32', execPath: exe, env: {} }).mode, 'win-nsis');
  assert.strictEqual(AU.installMode({ platform: 'win32', execPath: exe, env: { PORTABLE_EXECUTABLE_FILE: 'x' } }).mode, null);
  assert.strictEqual(AU.installMode({ platform: 'linux', execPath: '/opt/x' }).mode, null);
});

// đường dẫn gói .app chỉ có dạng "/" (macOS) nên phần này không chạy trên Windows
test('nhận biết gói .app trên macOS', { skip: process.platform === 'win32' }, () => {
  const d = tmp();
  const apps = path.join(d, 'Applications');
  const bin = path.join(apps, 'TMV PhotoPick.app', 'Contents', 'MacOS');
  fs.mkdirSync(bin, { recursive: true });
  const m = AU.installMode({ platform: 'darwin', execPath: path.join(bin, 'TMV PhotoPick') });
  assert.strictEqual(m.mode, 'mac-bundle');
  assert.strictEqual(m.bundle, path.join(apps, 'TMV PhotoPick.app'));
  assert.strictEqual(AU.installMode({ platform: 'darwin', execPath: '/private/var/folders/x/AppTranslocation/y/TMV PhotoPick.app/Contents/MacOS/TMV PhotoPick' }).mode, null);
  assert.strictEqual(AU.installMode({ platform: 'darwin', execPath: '/Volumes/TMV PhotoPick/TMV PhotoPick.app/Contents/MacOS/TMV PhotoPick' }).mode, null);
});

function fakeFetch(buf) {
  return async () => new Response(buf, { status: 200, headers: { 'content-length': String(buf.length) } });
}

test('tải file: đúng SHA-256 thì lưu, báo tiến độ', async () => {
  const d = tmp();
  const buf = crypto.randomBytes(300000);
  const seen = [];
  const r = await AU.downloadAsset({
    asset: { url: 'https://x', size: buf.length, sha256: sha(buf) },
    dest: path.join(d, 'a', 'Setup.exe'),
    fetchFn: fakeFetch(buf),
    onProgress: (p) => seen.push(p.received),
  });
  assert.ok(fs.readFileSync(r.file).equals(buf));
  assert.strictEqual(seen[seen.length - 1], buf.length);
  assert.ok(!fs.existsSync(r.file + '.part'));
});

test('tải file: sai SHA-256 hoặc thiếu dữ liệu thì báo lỗi và không giữ file', async () => {
  const d = tmp();
  const buf = crypto.randomBytes(5000);
  const dest = path.join(d, 'Setup.exe');
  await assert.rejects(
    AU.downloadAsset({ asset: { url: 'https://x', size: buf.length, sha256: 'cd'.repeat(32) }, dest, fetchFn: fakeFetch(buf) }),
    /SHA-256/
  );
  assert.ok(!fs.existsSync(dest) && !fs.existsSync(dest + '.part'));
  await assert.rejects(AU.downloadAsset({ asset: { url: 'https://x', size: buf.length + 10 }, dest, fetchFn: fakeFetch(buf) }), /không đủ/);
  await assert.rejects(AU.downloadAsset({ asset: { url: 'https://x' }, dest, fetchFn: async () => new Response('x', { status: 404 }) }), /404/);
});

test('tham số bộ cài Windows im lặng', () => {
  assert.deepStrictEqual(AU.winInstallArgs(true), ['/S', '--updated', '--force-run']);
  assert.deepStrictEqual(AU.winInstallArgs(false), ['/S', '--updated']);
});

test('script macOS thay app cũ bằng app mới rồi mở lại', { skip: process.platform === 'win32' }, () => {
  const d = tmp();
  const app = path.join(d, "Apps", "TMV PhotoPick's.app");
  const neu = path.join(d, 'updates', '1.2.0', 'app', 'TMV PhotoPick.app');
  fs.mkdirSync(app, { recursive: true });
  fs.mkdirSync(neu, { recursive: true });
  fs.writeFileSync(path.join(app, 'version'), 'old');
  fs.writeFileSync(path.join(neu, 'version'), 'new');
  // thay lệnh chỉ có trên macOS bằng lệnh giả ghi log
  const shim = path.join(d, 'bin');
  fs.mkdirSync(shim);
  const calls = path.join(d, 'calls.log');
  for (const c of ['open', 'xattr']) {
    fs.writeFileSync(path.join(shim, c), `#!/bin/bash\necho "${c} $*" >> '${calls}'\n`, { mode: 0o755 });
  }
  const script = path.join(d, 'swap.sh');
  fs.writeFileSync(script, AU.macSwapScript({ pid: 2147483646, bundle: app, newBundle: neu, relaunch: true, logFile: path.join(d, 'u.log') }));
  execFileSync('/bin/bash', [script], { env: { ...process.env, PATH: shim + ':' + process.env.PATH } });
  assert.strictEqual(fs.readFileSync(path.join(app, 'version'), 'utf8'), 'new');
  assert.ok(!fs.existsSync(app + '.old-update'));
  assert.ok(!fs.existsSync(neu));
  const log = fs.readFileSync(calls, 'utf8');
  assert.match(log, /xattr -cr .*TMV PhotoPick's\.app/);
  assert.match(log, /open .*TMV PhotoPick's\.app/);
});

test('script macOS: thiếu bản mới thì giữ nguyên app cũ', { skip: process.platform === 'win32' }, () => {
  const d = tmp();
  const app = path.join(d, 'TMV PhotoPick.app');
  fs.mkdirSync(app);
  fs.writeFileSync(path.join(app, 'version'), 'old');
  const script = path.join(d, 'swap.sh');
  fs.writeFileSync(script, AU.macSwapScript({ pid: 2147483646, bundle: app, newBundle: path.join(d, 'missing.app'), relaunch: false, logFile: path.join(d, 'u.log') }));
  assert.throws(() => execFileSync('/bin/bash', [script]));
  assert.strictEqual(fs.readFileSync(path.join(app, 'version'), 'utf8'), 'old');
});
