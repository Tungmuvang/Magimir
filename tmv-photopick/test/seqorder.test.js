'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fileNumber, wrapRanks, sortShots } = require('../src/renderer/seqorder');
const { transfer } = require('../src/main/fileops');

test('lấy số file của máy ảnh trong tên', () => {
  assert.deepStrictEqual(fileNumber('DSC_0123.NEF'), { n: 123, digits: 4 });
  assert.deepStrictEqual(fileNumber('/a/100CANON/IMG_9999.JPG'), { n: 9999, digits: 4 });
  assert.strictEqual(fileNumber('anh-cuoi.jpg'), null);
});

test('số file quay vòng 9999 → 0001 vẫn nối tiếp', () => {
  const names = ['IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_9998.JPG', 'IMG_9999.JPG', 'IMG_0003.JPG'];
  const r = wrapRanks(names);
  assert.deepStrictEqual(
    [...names].sort((a, b) => r.get(a) - r.get(b)),
    ['IMG_9998.JPG', 'IMG_9999.JPG', 'IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_0003.JPG']
  );
  // không quay vòng (chỉ thiếu vài số ở giữa) thì giữ thứ tự bình thường
  const n2 = ['DSC_0001.JPG', 'DSC_0500.JPG', 'DSC_0800.JPG', 'DSC_0900.JPG'];
  const r2 = wrapRanks(n2);
  assert.deepStrictEqual([...n2].sort((a, b) => r2.get(a) - r2.get(b)), n2);
});

test('sắp theo thời gian chụp, trùng giây thì theo số nối tiếp, JPG trước RAW', () => {
  const it = (name, t) => ({ name, t });
  const items = [it('IMG_0001.CR3', 10), it('IMG_0001.JPG', 10), it('IMG_9999.JPG', 10), it('IMG_0002.JPG', 11), it('IMG_9998.JPG', 9)];
  const out = sortShots(items, { getTime: (x) => x.t }).map((x) => x.name);
  assert.deepStrictEqual(out, ['IMG_9998.JPG', 'IMG_9999.JPG', 'IMG_0001.JPG', 'IMG_0001.CR3', 'IMG_0002.JPG']);
  const byNum = sortShots(items, { by: 'number' }).map((x) => x.name);
  assert.deepStrictEqual(byNum, ['IMG_9998.JPG', 'IMG_9999.JPG', 'IMG_0001.JPG', 'IMG_0001.CR3', 'IMG_0002.JPG']);
});

test('đổi tên lại theo thứ tự khác không bị thêm đuôi -1', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tmv-rn-'));
  for (const n of ['0001', '0002', '0003']) {
    fs.writeFileSync(path.join(d, n + '.jpg'), n);
    fs.writeFileSync(path.join(d, n + '.xmp'), 'x' + n);
  }
  // đảo ngược: 0003 → 0001, 0002 → 0002, 0001 → 0003
  const files = ['0003', '0002', '0001'].map((n) => path.join(d, n + '.jpg'));
  const res = await transfer(files, { mode: 'rename', template: '{seq:4}', startSeq: 1 });
  assert.ok(res.every((r) => !r.error), JSON.stringify(res));
  assert.deepStrictEqual(fs.readdirSync(d).sort(), ['0001.jpg', '0001.xmp', '0002.jpg', '0002.xmp', '0003.jpg', '0003.xmp']);
  assert.strictEqual(fs.readFileSync(path.join(d, '0001.jpg'), 'utf8'), '0003');
  assert.strictEqual(fs.readFileSync(path.join(d, '0001.xmp'), 'utf8'), 'x0003');
  assert.strictEqual(fs.readFileSync(path.join(d, '0003.jpg'), 'utf8'), '0001');
  fs.rmSync(d, { recursive: true, force: true });
});
