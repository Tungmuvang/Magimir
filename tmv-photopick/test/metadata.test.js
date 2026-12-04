'use strict';
// Kiểm tra đọc/ghi metadata thật qua ExifTool (cần perl trên macOS/Linux).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { MetadataService } = require('../src/main/metadata');
const { exiftool } = require('exiftool-vendored');

// JPEG 1x1 hợp lệ
const TINY_JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
  'base64',
);

test('ghi & đọc rating, label, tag, IPTC tiếng Việt; RAW dùng sidecar', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tmv-photopick-'));
  const jpg = path.join(dir, 'a.jpg');
  fs.writeFileSync(jpg, TINY_JPEG);
  const raw = path.join(dir, 'b.nef');
  fs.writeFileSync(raw, TINY_JPEG); // nội dung không quan trọng: metadata nằm ở sidecar
  const meta = new MetadataService();
  t.after(async () => {
    await meta.end();
    await exiftool.end();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  let s = await meta.write(jpg, {
    rating: 4, label: 'Green', tagged: true,
    iptc: { caption: 'Trận chung kết ở Mỹ Đình', keywords: 'bóng đá, Việt Nam', creator: 'Tùng' },
  });
  assert.strictEqual(s.rating, 4);
  assert.strictEqual(s.label, 'Green');
  assert.strictEqual(s.tagged, true);
  assert.strictEqual(s.iptc.caption, 'Trận chung kết ở Mỹ Đình');
  assert.deepStrictEqual(s.iptc.keywords, ['bóng đá', 'Việt Nam']);

  s = await meta.write(jpg, { iptc: { keywords: 'V-League, bóng đá' }, appendKeywords: true });
  assert.deepStrictEqual(s.iptc.keywords, ['bóng đá', 'Việt Nam', 'V-League']);

  s = await meta.write(jpg, { label: null, tagged: false, iptc: { caption: '' } });
  assert.strictEqual(s.label, null);
  assert.strictEqual(s.tagged, false);
  assert.strictEqual(s.iptc.caption, '');

  await meta.write(raw, { rating: 2, iptc: { headline: 'Tiêu đề' } }).catch(() => {});
  assert.ok(fs.existsSync(path.join(dir, 'b.xmp')), 'tạo sidecar .xmp');
  const side = await exiftool.read(path.join(dir, 'b.xmp'));
  assert.strictEqual(side.Rating, 2);
  assert.strictEqual(side.Headline, 'Tiêu đề');
});
