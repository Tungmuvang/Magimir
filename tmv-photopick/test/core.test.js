'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { expand, expandDir, parseCodeFile, applyCodes, sanitize } = require('../src/main/template');
const { setJpegOrientation, readJpegOrientation } = require('../src/main/jpeg');
const { isRaw, isImage, usesSidecar, sidecarPath } = require('../src/main/formats');

const info = {
  path: path.join('card', 'DCIM', 'IMG_0042.CR3'),
  date: new Date(2026, 10, 5, 9, 7, 3),
  camera: 'Canon EOS R6',
  iso: 800,
};

test('expand: biến ngày giờ, tên gốc, số thứ tự', () => {
  assert.strictEqual(expand('{date}_{seq:4}', info, 7), '2026-11-05_0007');
  assert.strictEqual(expand('{YYYY}{MM}{DD}-{hh}{mm}{ss}', info, 1), '20261105-090703');
  assert.strictEqual(expand('{name}_{camera}_{iso}', info, 1), 'IMG_0042_Canon EOS R6_800');
  assert.strictEqual(expand('{unknown}-{seq}', info, 3), '{unknown}-3');
});

test('expandDir: tạo thư mục con, loại ký tự không hợp lệ', () => {
  assert.strictEqual(expandDir('{YYYY}/{date}', info, 1), ['2026', '2026-11-05'].join(path.sep));
  assert.strictEqual(sanitize('a:b?c'), 'a_b_c');
});

test('code replacement', () => {
  const codes = parseCodeFile('# comment\n23\tNguyễn Văn A\tTiền đạo\nhn\tHà Nội\n\nbad-line\n');
  assert.strictEqual(codes.size, 2);
  assert.strictEqual(applyCodes('\\23\\ ghi bàn tại \\hn\\', codes), 'Nguyễn Văn A ghi bàn tại Hà Nội');
  assert.strictEqual(applyCodes('\\23#2\\ \\23\\', codes), 'Tiền đạo Nguyễn Văn A');
  assert.strictEqual(applyCodes('\\HN\\', codes), 'Hà Nội');
  assert.strictEqual(applyCodes('\\zz\\ giữ nguyên', codes), '\\zz\\ giữ nguyên');
  assert.strictEqual(applyCodes('#23# ghi bàn', codes, '#'), 'Nguyễn Văn A ghi bàn');
});

test('JPEG orientation: chèn và đọc lại', () => {
  // JPEG tối giản: SOI, APP0, APP1 (EXIF giả), SOS..., EOI
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46]);
  const app1 = Buffer.from([0xff, 0xe1, 0x00, 0x04, 0x00, 0x00]);
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0x33, 0xff, 0xd9]);
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), app0, app1, sos]);
  const out = setJpegOrientation(jpg, 6);
  assert.strictEqual(readJpegOrientation(out), 6);
  assert.ok(out.includes(app0), 'giữ lại APP0');
  assert.ok(!out.includes(app1), 'bỏ APP1 cũ');
  assert.ok(out.subarray(out.length - sos.length).equals(sos), 'giữ nguyên dữ liệu ảnh');
  assert.strictEqual(readJpegOrientation(setJpegOrientation(jpg, 1)), 1);
});

test('formats', () => {
  assert.ok(isRaw('a.NEF') && isRaw('b.cr3') && isRaw('c.ARW') && isRaw('d.raf'));
  assert.ok(!isRaw('a.jpg') && isImage('a.jpg') && isImage('x.dng') && !isImage('x.txt'));
  assert.ok(usesSidecar('a.cr2') && !usesSidecar('a.jpg') && usesSidecar('a.jpg', true));
  assert.strictEqual(sidecarPath(path.join('d', 'A.CR2')), path.join('d', 'A.xmp'));
});
