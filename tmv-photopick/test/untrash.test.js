'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('../src/main/untrash');

test('parseRecycleInfo đọc được file $I (Windows 10/11)', () => {
  const t = Date.UTC(2026, 11, 28, 3, 4, 5);
  const info = U.parseRecycleInfo(U.buildRecycleInfo('D:\\Ảnh cưới\\TMV_0001.JPG', t, 1234));
  assert.deepStrictEqual(info, { path: 'D:\\Ảnh cưới\\TMV_0001.JPG', deletedAt: t });
  assert.strictEqual(U.parseRecycleInfo(Buffer.alloc(4)), null);
});

test('restoreWindows: lấy đúng file (lần xoá gần nhất), xoá $I, bỏ qua file đã có ở chỗ cũ', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-'));
  const sid = path.join(tmp, 'bin', 'S-1-5-21-1');
  fs.mkdirSync(sid, { recursive: true });
  // dùng đường dẫn kiểu Windows nhưng đặt trong thư mục tạm: thay ổ "Z:" bằng tmp
  const orig = 'Z:' + path.join(tmp, 'anh', 'A.JPG');
  const put = (id, p, t, body) => {
    fs.writeFileSync(path.join(sid, '$I' + id + '.JPG'), U.buildRecycleInfo(p, t));
    fs.writeFileSync(path.join(sid, '$R' + id + '.JPG'), body);
  };
  put('OLD111', orig, 1000, 'cu');
  put('NEW222', orig, 2000, 'moi');
  // rename trên Linux cần đường dẫn thật: bọc fs.promises để bỏ "Z:"
  const real = (p) => (p.startsWith('Z:') ? p.slice(2) : p);
  const saved = { rename: fs.promises.rename, mkdir: fs.promises.mkdir, access: fs.promises.access };
  fs.promises.rename = (a, b) => saved.rename(real(a), real(b));
  fs.promises.mkdir = (a, o) => saved.mkdir(real(a), o);
  fs.promises.access = (a, m) => saved.access(real(a), m);
  try {
    const r = await U.restoreWindows([orig, 'Z:' + path.join(tmp, 'anh', 'khong-co.JPG')], { binRoot: () => path.join(tmp, 'bin') });
    assert.deepStrictEqual(r.restored, [orig]);
    assert.strictEqual(r.missing.length, 1);
    assert.strictEqual(fs.readFileSync(real(orig), 'utf8'), 'moi');
    assert.ok(!fs.existsSync(path.join(sid, '$INEW222.JPG')));
    assert.ok(fs.existsSync(path.join(sid, '$ROLD111.JPG')));
    // chạy lại: file đã có ở chỗ cũ thì không đè
    const r2 = await U.restoreWindows([orig], { binRoot: () => path.join(tmp, 'bin') });
    assert.deepStrictEqual(r2.restored, []);
  } finally {
    Object.assign(fs.promises, saved);
  }
});

test('restoreMac: tìm cả tên bị Finder đổi khi trùng, lấy file mới nhất', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
  const trash = path.join(home, '.Trash');
  fs.mkdirSync(trash);
  fs.mkdirSync(path.join(home, 'Anh'));
  fs.writeFileSync(path.join(trash, 'B.NEF'), 'cu');
  await new Promise((r) => setTimeout(r, 30));
  fs.writeFileSync(path.join(trash, 'B 10.23.45.NEF'), 'moi');
  fs.writeFileSync(path.join(trash, 'Bxyz.NEF'), 'khac');
  const orig = path.join(home, 'Anh', 'B.NEF');
  const r = await U.restoreMac([orig, path.join(home, 'Anh', 'C.jpg')], { home });
  assert.deepStrictEqual(r.restored, [orig]);
  assert.strictEqual(fs.readFileSync(orig, 'utf8'), 'moi');
  assert.strictEqual(U.macTrashDir('/Volumes/THE NHO/DCIM/a.jpg', { uid: 501 }), '/Volumes/THE NHO/.Trashes/501');
});

// Chạy thật trên Windows (máy build của GitHub): xoá vào Thùng rác như Explorer rồi lấy lại
test('restoreWindows lấy lại file từ Thùng rác thật', { skip: process.platform !== 'win32' }, async (t) => {
  const { execFileSync } = require('child_process');
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'Ảnh cưới '))); // tên dài, không dạng RUNNER~1
  const f = path.join(dir, 'TMV_0001.JPG');
  fs.writeFileSync(f, 'anh that');
  const ps = `Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($env:TMV_F, 'OnlyErrorDialogs', 'SendToRecycleBin')`;
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { env: { ...process.env, TMV_F: f } });
  } catch (e) {
    t.skip('máy này không chuyển vào Thùng rác được');
    return;
  }
  if (fs.existsSync(f)) return t.skip('file không được chuyển vào Thùng rác');
  const r = await U.restoreFromTrash([f], 'win32');
  assert.deepStrictEqual(r.restored, [f]);
  assert.strictEqual(fs.readFileSync(f, 'utf8'), 'anh that');
});
