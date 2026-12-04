'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ACR = require('../src/main/cameraraw');

test('tách RAW/DNG và ảnh thường', () => {
  const r = ACR.splitForCameraRaw(['/a/1.NEF', '/a/2.jpg', '/a/3.dng', '/a/4.CR3', '/a/5.tif', '/a/6.HEIC']);
  assert.deepStrictEqual(r.raw, ['/a/1.NEF', '/a/3.dng', '/a/4.CR3']);
  assert.deepStrictEqual(r.other, ['/a/2.jpg', '/a/5.tif', '/a/6.HEIC']);
});

// fs giả: chỉ có những đường dẫn được liệt kê
function fakeFs(paths) {
  const set = new Set(paths);
  return {
    existsSync: (p) => set.has(p),
    readdirSync: (dir) => {
      const pre = dir.replace(/[\\/]$/, '') + (dir.includes('\\') ? '\\' : '/');
      const names = new Set();
      for (const p of set) if (p.startsWith(pre)) names.add(p.slice(pre.length).split(/[\\/]/)[0]);
      if (!names.size) throw new Error('ENOENT');
      return [...names];
    },
  };
}

test('tìm Photoshop mới nhất trên Windows', () => {
  const fsx = fakeFs([
    'C:\\Program Files\\Adobe\\Adobe Photoshop 2023\\Photoshop.exe',
    'C:\\Program Files\\Adobe\\Adobe Photoshop 2025\\Photoshop.exe',
    'C:\\Program Files\\Adobe\\Adobe Photoshop 2026\\readme.txt', // gỡ dở, không có exe
    'C:\\Program Files\\Adobe\\Adobe Lightroom Classic\\Lightroom.exe',
  ]);
  assert.strictEqual(
    ACR.findPhotoshop({ platform: 'win32', env: { ProgramFiles: 'C:\\Program Files' }, fsx }),
    'C:\\Program Files\\Adobe\\Adobe Photoshop 2025\\Photoshop.exe'
  );
  assert.strictEqual(ACR.findPhotoshop({ platform: 'win32', env: {}, fsx: fakeFs([]) }), null);
});

test('tìm Photoshop mới nhất trên macOS', () => {
  const fsx = fakeFs([
    '/Applications/Adobe Photoshop 2024/Adobe Photoshop 2024.app/Contents/Info.plist',
    '/Applications/Adobe Photoshop 2025/Adobe Photoshop 2025.app/Contents/Info.plist',
    '/Applications/Adobe Photoshop 2025/Uninstall.app/x',
  ]);
  assert.strictEqual(
    ACR.findPhotoshop({ platform: 'darwin', env: { HOME: '/Users/a' }, fsx }),
    '/Applications/Adobe Photoshop 2025/Adobe Photoshop 2025.app'
  );
});

test('nhận ra Photoshop trong ô Ứng dụng chỉnh sửa', () => {
  assert.ok(ACR.isPhotoshopPath('C:\\Program Files\\Adobe\\Adobe Photoshop 2025\\Photoshop.exe'));
  assert.ok(ACR.isPhotoshopPath('/Applications/Adobe Photoshop 2025/Adobe Photoshop 2025.app/'));
  assert.ok(!ACR.isPhotoshopPath('C:\\Program Files\\GIMP\\gimp.exe'));
  assert.ok(!ACR.isPhotoshopPath(''));
});

test('lệnh mở: RAW mở thẳng, ảnh thường chạy script', () => {
  const files = ['/p/a.NEF', '/p/b.jpg'];
  assert.deepStrictEqual(
    ACR.cameraRawCommands({ platform: 'darwin', photoshop: '/Applications/PS.app', files, jsxFile: '/t/x.jsx' }),
    [{ cmd: 'open', args: ['-a', '/Applications/PS.app', '/p/a.NEF'] }, { cmd: 'open', args: ['-a', '/Applications/PS.app', '/t/x.jsx'] }]
  );
  assert.deepStrictEqual(
    ACR.cameraRawCommands({ platform: 'win32', photoshop: 'C:\\PS\\Photoshop.exe', files: ['C:\\a.cr3'], jsxFile: null }),
    [{ cmd: 'C:\\PS\\Photoshop.exe', args: ['C:\\a.cr3'] }]
  );
});

test('script JSX: đường dẫn tiếng Việt / ký tự đặc biệt được giữ đúng, cú pháp hợp lệ', () => {
  const p = 'C:\\Ảnh cưới\\"Hà" Nội\\ảnh 01.jpg';
  const jsx = ACR.buildJsx([p, '/Users/a/Ảnh/b.tif']);
  assert.ok(/^[\x00-\x7f]*$/.test(jsx), 'script chỉ gồm ký tự ASCII');
  // bỏ chỉ thị #target rồi chạy thử với Photoshop giả để kiểm tra cú pháp + đường dẫn
  const opened = [];
  const sandbox = {
    app: { bringToFront() {}, open: () => {} },
    charIDToTypeID: (x) => x, stringIDToTypeID: (x) => x,
    DialogModes: { ALL: 'ALL' },
    File: function (f) { this.path = f; this.exists = true; },
    ActionDescriptor: function () { this.d = {}; this.putPath = (k, v) => { this.d[k] = v.path; }; this.putClass = (k, v) => { this.d[k] = v; }; },
    executeAction: (id, d) => { opened.push([id, d.d.null, d.d['As  ']]); },
  };
  new Function(...Object.keys(sandbox), jsx.replace('#target photoshop', ''))(...Object.values(sandbox));
  assert.deepStrictEqual(opened, [['Opn ', p, 'Adobe Camera Raw'], ['Opn ', '/Users/a/Ảnh/b.tif', 'Adobe Camera Raw']]);
});

test('psRank đọc đúng năm / CS', () => {
  assert.strictEqual(ACR.psRank('Adobe Photoshop 2025'), 2025);
  assert.strictEqual(ACR.psRank('Adobe Photoshop CC 2019'), 2019);
  assert.ok(ACR.psRank('Adobe Photoshop CS6') < ACR.psRank('Adobe Photoshop CC 2015'));
  void fs; void os; void path;
});
