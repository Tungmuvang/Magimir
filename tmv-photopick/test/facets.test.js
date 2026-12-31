'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Facets = require('../src/renderer/facets');

const mk = (name, meta, extra = {}) => ({ name, ext: '.' + name.split('.').pop().toLowerCase(), meta, ...extra });
const items = [
  mk('a.jpg', { camera: 'NIKON Z 6', lens: '50mm f/1.8', focal: '50.0 mm', iso: 800, aperture: 1.8, shutter: '1/250', dateMs: new Date(2026, 9, 5, 9).getTime(), rating: 5, label: 'Red', width: 6000, height: 4000, orientation: 6, iptc: { keywords: ['cô dâu', 'hoa'] } }),
  mk('b.jpg', { camera: 'NIKON Z 6', lens: '85mm f/1.8', focal: '85 mm', iso: 200, aperture: 1.8, shutter: 0.004, dateMs: new Date(2026, 9, 5, 10).getTime(), rating: 4, width: 6000, height: 4000, iptc: { keywords: ['cô dâu'] } }),
  mk('c.nef', { camera: 'Canon EOS R5', focal: '35', iso: '3200', aperture: 2.8, shutter: '2', dateMs: new Date(2026, 9, 4, 18).getTime(), rating: 0, width: 4000, height: 6000, iptc: {} }, { raw: true }),
  mk('d.mp4', {}, { video: true }),
];
const group = (gs, k) => gs.find((g) => g.key === k);

test('compute: đếm giá trị từng nhóm, "không rõ" xếp cuối', () => {
  const gs = Facets.compute(items);
  assert.deepStrictEqual(group(gs, 'type').rows.map((r) => [r.v, r.n]), [['jpeg', 2], ['raw', 1], ['video', 1]]);
  assert.deepStrictEqual(group(gs, 'camera').rows.map((r) => [r.label, r.n]), [['NIKON Z 6', 2], ['Canon EOS R5', 1], ['Không rõ', 1]]);
  assert.deepStrictEqual(group(gs, 'focal').rows.map((r) => r.label), ['35 mm', '50 mm', '85 mm', 'Không rõ']);
  assert.deepStrictEqual(group(gs, 'iso').rows.map((r) => r.label), ['ISO 200', 'ISO 800', 'ISO 3200', 'Không rõ']);
  assert.deepStrictEqual(group(gs, 'aperture').rows.map((r) => [r.label, r.n]), [['f/1,8', 2], ['f/2,8', 1], ['Không rõ', 1]]);
  assert.deepStrictEqual(group(gs, 'shutter').rows.map((r) => r.label), ['1/250 s', '2 s', 'Không rõ']);
  assert.deepStrictEqual(group(gs, 'date').rows.map((r) => r.label), ['04/10/2026', '05/10/2026', 'Không rõ']);
  assert.deepStrictEqual(group(gs, 'rating').rows.map((r) => r.v), [5, 4, 0]);
  assert.deepStrictEqual(group(gs, 'label').rows.map((r) => r.label), ['Đỏ', 'Không nhãn']);
  // ảnh a xoay 90° (orientation 6) nên là ảnh dọc
  assert.deepStrictEqual(group(gs, 'orient').rows.map((r) => [r.label, r.n]), [['Dọc', 2], ['Ngang', 1], ['Không rõ', 1]]);
  assert.deepStrictEqual(group(gs, 'keyword').rows.map((r) => [r.label, r.n]), [['cô dâu', 2], ['hoa', 1], ['Không có keyword', 2]]);
});

test('matches: cùng nhóm là HOẶC, khác nhóm là VÀ', () => {
  const pass = (sel) => items.filter((it) => Facets.matches(it, sel)).map((it) => it.name);
  assert.deepStrictEqual(pass({}), ['a.jpg', 'b.jpg', 'c.nef', 'd.mp4']);
  assert.deepStrictEqual(pass({ camera: new Set(['NIKON Z 6']) }), ['a.jpg', 'b.jpg']);
  assert.deepStrictEqual(pass({ iso: new Set([200, 3200]) }), ['b.jpg', 'c.nef']);
  assert.deepStrictEqual(pass({ camera: new Set(['NIKON Z 6']), iso: new Set([200, 3200]) }), ['b.jpg']);
  assert.deepStrictEqual(pass({ camera: new Set([Facets.UNKNOWN]) }), ['d.mp4']);
  assert.deepStrictEqual(pass({ keyword: new Set(['hoa']) }), ['a.jpg']);
  assert.deepStrictEqual(pass({ type: new Set(['raw']) }), ['c.nef']);
  // RAW + JPG gộp chung: thuộc cả hai loại
  assert.ok(Facets.matches(mk('p.jpg', {}, { pair: 'p.nef' }), { type: new Set(['raw']) }));
});

test('fmtShutter và num', () => {
  assert.strictEqual(Facets.fmtShutter(1 / 4000), '1/4000 s');
  assert.strictEqual(Facets.fmtShutter(0.5), '0,5 s');
  assert.strictEqual(Facets.fmtShutter(30), '30 s');
  assert.strictEqual(Facets.num('1/125'), 0.008);
  assert.strictEqual(Facets.num('50.0 mm'), 50);
  assert.strictEqual(Facets.num(''), null);
});
