'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pairRawJpeg, transfer } = require('../src/main/fileops');
const { isRaw } = require('../src/main/formats');

const F = (p, size = 1) => ({ path: p, name: path.basename(p), size });

test('gộp RAW + JPEG cùng tên, giữ nguyên ảnh lẻ', () => {
  const d = path.join('/x', 'shoot');
  const files = [
    F(path.join(d, 'DSC_0001.NEF'), 30),
    F(path.join(d, 'DSC_0001.JPG'), 5),
    F(path.join(d, 'DSC_0002.JPG')),
    F(path.join(d, 'DSC_0003.CR3')),
    F(path.join(d, 'dsc_0004.jpg')),
    F(path.join(d, 'DSC_0004.ARW')),
    F(path.join(d, 'IMG_5.HEIC')),
    F(path.join(d, 'IMG_5.JPG')),
  ];
  const out = pairRawJpeg(files, isRaw);
  assert.deepStrictEqual(
    out.map((f) => [f.name, f.pairName || null]),
    [
      ['DSC_0001.JPG', 'DSC_0001.NEF'],
      ['DSC_0002.JPG', null],
      ['DSC_0003.CR3', null],
      ['dsc_0004.jpg', 'DSC_0004.ARW'],
      ['IMG_5.HEIC', null],
      ['IMG_5.JPG', null],
    ]
  );
  assert.strictEqual(out[0].pair, path.join(d, 'DSC_0001.NEF'));
  assert.strictEqual(out[0].pairSize, 30);
});

test('không gộp khi trùng tên ở thư mục khác hoặc có 2 JPEG', () => {
  const out = pairRawJpeg([F('/a/1.NEF'), F('/b/1.JPG'), F('/c/2.NEF'), F('/c/2.JPG'), F('/c/2.jpeg')], isRaw);
  assert.strictEqual(out.length, 5);
  assert.ok(out.every((f) => !f.pair));
});

test('copy / đổi tên: RAW đi cùng JPEG, cùng tên mới, kể cả .xmp', async () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'pair-src-'));
  const dst = fs.mkdtempSync(path.join(os.tmpdir(), 'pair-dst-'));
  for (const n of ['A1.JPG', 'A1.NEF', 'A1.xmp', 'B2.JPG']) fs.writeFileSync(path.join(src, n), n);
  fs.writeFileSync(path.join(dst, 'cuoi-1.NEF'), 'đã có'); // tên mới của RAW đã bị chiếm -> đổi sang tên khác cho cả cặp
  const res = await transfer([path.join(src, 'A1.JPG'), path.join(src, 'B2.JPG')], {
    mode: 'copy',
    destDir: dst,
    template: 'cuoi-{seq}',
    startSeq: 1,
    pairs: { [path.join(src, 'A1.JPG')]: [path.join(src, 'A1.NEF')] },
  });
  assert.ok(res.every((r) => !r.error), JSON.stringify(res));
  const names = fs.readdirSync(dst).sort();
  assert.deepStrictEqual(names, ['cuoi-1-1.JPG', 'cuoi-1-1.NEF', 'cuoi-1-1.xmp', 'cuoi-1.NEF', 'cuoi-2.JPG']);
  assert.strictEqual(fs.readFileSync(path.join(dst, 'cuoi-1-1.NEF'), 'utf8'), 'A1.NEF');

  const rn = await transfer([path.join(src, 'A1.JPG')], { mode: 'rename', template: 'X_{seq}', startSeq: 7, pairs: { [path.join(src, 'A1.JPG')]: [path.join(src, 'A1.NEF')] } });
  assert.ok(rn.every((r) => !r.error), JSON.stringify(rn));
  assert.deepStrictEqual(fs.readdirSync(src).sort(), ['B2.JPG', 'X_7.JPG', 'X_7.NEF', 'X_7.xmp']);
});
