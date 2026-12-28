'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { compute, countTop } = require('../src/renderer/stats');

const T0 = new Date(2026, 9, 5, 9, 15).getTime();
const it = (o) => ({ ext: '.jpg', size: 1000, ...o, meta: { rating: 0, ...o.meta } });

test('compute: đếm máy, tiêu cự, ISO, khẩu độ, sao, nhãn, video, RAW', () => {
  const items = [
    it({ meta: { camera: 'NIKON Z 6', serial: '6001234', focal: '50.0 mm', iso: 400, aperture: 1.8, rating: 5, label: 'Red', dateMs: T0 } }),
    it({ meta: { camera: 'NIKON Z 6', serial: '6001234', focal: '85 mm', iso: 3200, aperture: 1.8, rating: 3, tagged: true, dateMs: T0 + 30 * 60000 } }),
    it({ ext: '.nef', raw: true, size: 30000, meta: { camera: 'Canon EOS R5', focal: '24 mm', iso: 100, aperture: 4, dateMs: T0 + 2 * 3600000 } }),
    it({ ext: '.mp4', video: true, size: 5000, meta: { dateMs: null } }),
  ];
  const s = compute(items);
  assert.deepStrictEqual([s.total, s.photos, s.videos, s.raw, s.jpeg, s.bytes, s.noDate, s.tagged], [4, 3, 1, 1, 2, 37000, 1, 1]);
  assert.deepStrictEqual(s.cameras, [['NIKON Z 6 · …1234', 2], ['Canon EOS R5', 1]]);
  assert.deepStrictEqual(s.focal, [['17–24 mm', 1], ['36–50 mm', 1], ['51–85 mm', 1]]);
  assert.deepStrictEqual(s.iso, [['≤ 200', 1], ['201–400', 1], ['1601–3200', 1]]);
  assert.deepStrictEqual(s.aperture, [['f/1.8', 2], ['f/4', 1]]);
  assert.deepStrictEqual(s.stars, [2, 0, 0, 1, 0, 1]);
  assert.strictEqual(s.labels.Red, 1);
  assert.strictEqual(s.noLabel, 3);
  // theo giờ, có cả giờ trống ở giữa
  assert.deepStrictEqual(s.timeline.map((x) => x[1]), [2, 0, 1]);
  assert.strictEqual(s.timeline.unit, 'giờ');
});

test('countTop: quá nhiều mục thì gộp vào "Khác"', () => {
  const r = countTop(['a', 'a', 'b', 'c', 'd'], 3);
  assert.deepStrictEqual(r, [['a', 2], ['b', 1], ['Khác', 2]]);
});

test('compute: chụp nhiều ngày thì dòng thời gian theo ngày', () => {
  const s = compute([it({ meta: { dateMs: T0 } }), it({ meta: { dateMs: T0 + 5 * 86400000 } })]);
  assert.strictEqual(s.timeline.unit, 'ngày');
  assert.strictEqual(s.timeline.length, 6);
});
