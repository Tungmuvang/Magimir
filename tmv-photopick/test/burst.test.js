'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { groupBursts, collapse } = require('../src/renderer/burst');

const mk = (name, t, cam = 'Z6', rating = 0) => ({ path: '/a/' + name, t, cam, rating });
const opts = { gapMs: 1000, getTime: (it) => it.t, camOf: (it) => it.cam };

test('groupBursts: ảnh cách nhau ≤ 1 giây cùng máy là một nhóm; ảnh lẻ không có nhóm', () => {
  const items = [mk('1', 0), mk('2', 300), mk('3', 900), mk('4', 5000), mk('5', 9000), mk('6', 9500), mk('7', 9600, 'R5')];
  const g = groupBursts(items, opts);
  assert.strictEqual(g.get('/a/1').size, 3);
  assert.strictEqual(g.get('/a/3').id, '/a/1');
  assert.ok(!g.has('/a/4'));
  assert.strictEqual(g.get('/a/6').size, 2);
  assert.ok(!g.has('/a/7'), 'máy khác không gộp');
});

test('collapse: mỗi nhóm còn ảnh nhiều sao nhất, đặt ở chỗ ảnh đầu nhóm; nhóm đang mở giữ nguyên', () => {
  const items = [mk('1', 0), mk('2', 300, 'Z6', 4), mk('3', 900), mk('4', 5000), mk('5', 9000), mk('6', 9500)];
  const g = groupBursts(items, opts);
  const names = (l) => l.map((it) => it.path.slice(3)).join(',');
  assert.strictEqual(names(collapse(items, g, new Set(), (it) => it.rating)), '2,4,5');
  assert.strictEqual(names(collapse(items, g, new Set(['/a/5']), (it) => it.rating)), '2,4,5,6');
});

test('groupBursts: JPG + RAW cùng tên không tính là chụp liên tiếp', () => {
  const items = [mk('A.JPG', 0), mk('A.NEF', 0), mk('B.JPG', 400), mk('B.NEF', 400), mk('C.JPG', 8000), mk('C.NEF', 8000)];
  const g = groupBursts(items, { ...opts, shotKey: (it) => it.path.replace(/\.\w+$/, '') });
  assert.strictEqual(g.get('/a/A.JPG').size, 2);
  assert.strictEqual(g.get('/a/B.NEF').id, g.get('/a/A.JPG').id);
  assert.ok(!g.has('/a/C.JPG'));
});
