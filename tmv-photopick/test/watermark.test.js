'use strict';
const test = require('node:test');
const assert = require('node:assert');
const WM = require('../src/renderer/watermark');

test('place: 9 vị trí, cách mép 3% cạnh ngắn', () => {
  // ảnh 6000×4000, dấu 1200×300, lề 3% của 4000 = 120
  assert.deepStrictEqual(WM.place(6000, 4000, 1200, 300, 'br', 3), { x: 4680, y: 3580 });
  assert.deepStrictEqual(WM.place(6000, 4000, 1200, 300, 'tl', 3), { x: 120, y: 120 });
  assert.deepStrictEqual(WM.place(6000, 4000, 1200, 300, 'mc', 3), { x: 2400, y: 1850 });
  assert.deepStrictEqual(WM.place(6000, 4000, 1200, 300, 'tc', 0), { x: 2400, y: 0 });
});

test('normalize: giá trị lạ về mặc định, giới hạn trong khoảng cho phép', () => {
  const n = WM.normalize({ on: 1, type: 'x', pos: 'zz', size: 999, opacity: -5, color: 'red' });
  assert.deepStrictEqual([n.on, n.type, n.pos, n.size, n.opacity, n.color], [true, 'text', 'br', 80, 5, 'white']);
});

test('draw: chữ rộng đúng % bề ngang ảnh, đặt ở góc dưới phải; tắt thì không vẽ', () => {
  const calls = [];
  const ctx = {
    font: '', save() {}, restore() {},
    measureText(t) { const px = Number(/(\d+(\.\d+)?)px/.exec(this.font)[1]); return { width: t.length * px * 0.5 }; },
    fillText: (t, x, y) => calls.push([t, x, y]),
  };
  assert.strictEqual(WM.draw(ctx, 2000, 1000, { on: false, text: 'a' }), false);
  assert.strictEqual(WM.draw(ctx, 2000, 1000, { on: true, text: '© TMV', size: 25, pos: 'br', margin: 2 }), true);
  // rộng 25% của 2000 = 500 -> px = 200 (5 ký tự × 0.5); lề 20 -> x = 2000 - 500 - 20
  assert.strictEqual(calls[0][1], 1480);
  assert.ok(Math.abs(calls[0][2] - (1000 - 20 - 120)) < 1);
});

test('draw logo: giữ tỉ lệ logo', () => {
  const got = [];
  const ctx = { save() {}, restore() {}, drawImage: (img, x, y, w, h) => got.push([x, y, w, h]) };
  WM.draw(ctx, 3000, 2000, { on: true, type: 'logo', size: 10, pos: 'tl', margin: 0 }, { width: 400, height: 100 });
  assert.deepStrictEqual(got[0], [0, 0, 300, 75]);
});
