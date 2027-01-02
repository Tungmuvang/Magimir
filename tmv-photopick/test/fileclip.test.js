'use strict';
const test = require('node:test');
const assert = require('node:assert');
const FC = require('../src/main/fileclip');

test('winScript: đọc danh sách file UTF-8, ghi danh sách file kèm Preferred DropEffect, đường dẫn có dấu nháy vẫn an toàn', () => {
  const script = Buffer.from(FC.winScript("C:\\Users\\O'Neil\\AppData\\Local\\Temp\\tmv-clip.txt"), 'base64').toString('utf16le');
  assert.match(script, /\$d\.SetFileDropList\(\$sc\)/);
  assert.match(script, /SetData\('Preferred DropEffect'/);
  assert.match(script, /SetDataObject\(\$d, \$true\)/);
  assert.match(script, /ReadAllLines\('C:\\Users\\O''Neil\\AppData\\Local\\Temp\\tmv-clip\.txt', \[System\.Text\.Encoding\]::UTF8\)/);
});

test('macPlist: danh sách đường dẫn, ký tự đặc biệt được thoát', () => {
  const x = FC.macPlist(['/Users/a/Ảnh cưới/A&B <1>.jpg', '/Users/a/b.NEF']);
  assert.match(x, /<array><string>\/Users\/a\/Ảnh cưới\/A&amp;B &lt;1&gt;\.jpg<\/string><string>\/Users\/a\/b\.NEF<\/string><\/array>/);
});

test('uniqueFiles: bỏ file trùng, không phân biệt hoa thường trên Windows/macOS', () => {
  assert.deepStrictEqual(FC.uniqueFiles(['C:\\a.JPG', 'c:\\A.jpg', '', 'C:\\a.xmp'], true), ['C:\\a.JPG', 'C:\\a.xmp']);
  assert.deepStrictEqual(FC.uniqueFiles(['/a.JPG', '/a.jpg'], false), ['/a.JPG', '/a.jpg']);
});

test('copyFiles: macOS ghi NSFilenamesPboardType, chưa chọn ảnh thì báo', async () => {
  const writes = [];
  const clipboard = { clear() { writes.length = 0; }, writeBuffer: (fmt, buf) => writes.push([fmt, buf.toString('utf8')]) };
  assert.strictEqual((await FC.copyFiles([], { clipboard, platform: 'darwin' })).ok, false);
  const r = await FC.copyFiles(['/x/1.jpg', '/x/1.JPG', '/x/2.jpg'], { clipboard, platform: 'darwin' });
  assert.deepStrictEqual(r, { ok: true, count: 2 });
  assert.strictEqual(writes[0][0], 'NSFilenamesPboardType');
  assert.match(writes[0][1], /<string>\/x\/2\.jpg<\/string>/);
});

// Chạy thật trên Windows (máy build của GitHub): copy rồi đọc lại danh sách file như Explorer
test('copyFiles trên Windows: Explorer đọc được danh sách file', { skip: process.platform !== 'win32' }, async (t) => {
  const fs = require('fs'), os = require('os'), path = require('path');
  const { execFileSync } = require('child_process');
  const ps = (cmd) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', cmd], { encoding: 'utf8' });
  try { ps("Set-Clipboard -Value 'tmv'"); } catch (e) { t.skip('máy này không có clipboard'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Ảnh cưới '));
  const files = ['TMV_0001.JPG', "O'Neil 2.NEF"].map((n) => path.join(dir, n));
  for (const f of files) fs.writeFileSync(f, 'x');
  const r = await FC.copyFiles(files, { clipboard: null, platform: 'win32' });
  assert.deepStrictEqual(r, { ok: true, count: 2 });
  const out = ps('[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }');
  const got = out.split(/\r?\n/).filter(Boolean).map((s) => path.basename(s.trim())).sort();
  assert.deepStrictEqual(got, ['O\'Neil 2.NEF', 'TMV_0001.JPG']);
  // Explorer dùng định dạng này để biết là copy (Ctrl+V dán được)
  const eff = ps("Add-Type -AssemblyName System.Windows.Forms; $m = [System.Windows.Forms.Clipboard]::GetData('Preferred DropEffect'); $m.ReadByte()").trim();
  assert.strictEqual(eff, '5');
});
