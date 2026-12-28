'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseRange, serveRange } = require('../src/main/media');
const { durationOf } = require('../src/main/metadata');
const { isVideo, isMedia, isImage } = require('../src/main/formats');

test('parseRange: các dạng Range trình phát video hay gửi', () => {
  assert.deepStrictEqual(parseRange('bytes=0-', 1000), { start: 0, end: 999 });
  assert.deepStrictEqual(parseRange('bytes=100-199', 1000), { start: 100, end: 199 });
  assert.deepStrictEqual(parseRange('bytes=900-5000', 1000), { start: 900, end: 999 });
  assert.deepStrictEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 });
  assert.deepStrictEqual(parseRange('bytes=1000-', 1000), { invalid: true });
  assert.strictEqual(parseRange(null, 1000), null);
  assert.strictEqual(parseRange('items=0-1', 1000), null);
});

test('serveRange: trả đúng đoạn file với mã 206', async () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vid-')), 'clip.mp4');
  fs.writeFileSync(f, Buffer.from('0123456789'));
  const r = await serveRange(f, 'bytes=2-5');
  assert.strictEqual(r.status, 206);
  assert.strictEqual(r.headers.get('content-range'), 'bytes 2-5/10');
  assert.strictEqual(r.headers.get('content-type'), 'video/mp4');
  assert.strictEqual(await r.text(), '2345');
  const all = await serveRange(f, null);
  assert.strictEqual(all.status, 200);
  assert.strictEqual(await all.text(), '0123456789');
  assert.strictEqual((await serveRange(f, 'bytes=50-')).status, 416);
});

test('durationOf và nhận biết file video', () => {
  assert.strictEqual(durationOf({ Duration: 12.5 }), 12.5);
  assert.strictEqual(durationOf({ Duration: '0:01:23' }), 83);
  assert.strictEqual(durationOf({ Duration: '7.2 s' }), 7.2);
  assert.strictEqual(durationOf({}), null);
  assert.ok(isVideo('/a/C0001.MP4') && isVideo('x.mov') && !isImage('x.mov') && isMedia('x.MOV') && isMedia('a.NEF'));
});

test('dateMs: ngày rỗng 0000:00:00 của video không thành năm 1899', () => {
  const { dateMs } = require('../src/main/metadata');
  assert.strictEqual(dateMs({ CreateDate: '0000:00:00 00:00:00' }), null);
  assert.strictEqual(dateMs({ DateTimeOriginal: '2026:10:05 10:00:00' }), new Date(2026, 9, 5, 10, 0, 0).getTime());
});
