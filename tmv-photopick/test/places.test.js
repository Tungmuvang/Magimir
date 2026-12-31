'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../src/main/places');

test('peekDir: đếm ảnh, video, thư mục con; ảnh đại diện ưu tiên JPG', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'peek-'));
  for (const f of ['B.NEF', 'a.nef', 'c.jpg', 'b.JPG', 'v.mp4', 'note.txt', '.hidden.jpg']) fs.writeFileSync(path.join(d, f), 'x');
  fs.mkdirSync(path.join(d, 'Sub'));
  fs.mkdirSync(path.join(d, '$RECYCLE.BIN'));
  const r = await P.peekDir(d);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.photos, 4);
  assert.strictEqual(r.videos, 1);
  assert.strictEqual(r.dirs, 1);
  assert.strictEqual(path.basename(r.cover), 'b.JPG');
  assert.deepStrictEqual(await P.subdirs(d), ['Sub']);
  const [x, y] = await P.peekDirs([d, path.join(d, 'không có')]);
  assert.strictEqual(x.photos, 4);
  assert.strictEqual(y.ok, false);
});

test('listDrives: có ổ hệ thống, kèm dung lượng', async () => {
  const ds = await P.listDrives();
  assert.ok(ds.length >= 1);
  const sys = ds.find((d) => d.kind === 'system');
  assert.ok(sys, 'phải có ổ hệ thống');
  assert.ok(sys.total > 0 && sys.free >= 0 && sys.free <= sys.total);
});

test('listSpecial: chỉ trả thư mục có thật', async () => {
  const home = os.homedir();
  const r = await P.listSpecial((k) => (k === 'desktop' ? home : path.join(home, 'khong-co-' + k)));
  assert.deepStrictEqual(r.map((x) => x.key), ['desktop']);
});
