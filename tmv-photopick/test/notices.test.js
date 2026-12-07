'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { pickNotice, fetchNotice } = require('../src/main/notices');

const NOW = Date.parse('2026-12-10T12:00:00');
const base = { version: '1.6.5', platform: 'win32', now: NOW };

test('thông báo: chọn đúng đối tượng, mỗi id chỉ một lần', () => {
  const data = {
    notices: [
      { id: 'cu', title: 'Hết hạn', until: '2026-12-09' },
      { id: 'sau', title: 'Chưa tới', from: '2026-12-11' },
      { id: 'mac', title: 'Chỉ Mac', platforms: ['darwin'] },
      { id: 'banmoi', title: 'Bản mới thì thôi', maxVersion: '1.6.4' },
      { id: 'a', title: 'Cập nhật ngay', body: 'Nội dung', button: { text: 'Tải', url: 'https://photopick.tungmuvang.in' }, until: '2026-12-10' },
      { id: 'b', title: 'Thứ hai' },
    ],
  };
  assert.deepStrictEqual(pickNotice(data, base), { id: 'a', title: 'Cập nhật ngay', body: 'Nội dung', button: { text: 'Tải', url: 'https://photopick.tungmuvang.in' } });
  assert.strictEqual(pickNotice(data, { ...base, seen: ['a'] }).id, 'b');
  assert.strictEqual(pickNotice(data, { ...base, seen: ['a', 'b'] }), null);
  assert.strictEqual(pickNotice(data, { ...base, platform: 'darwin' }).id, 'mac');
  assert.strictEqual(pickNotice(data, { ...base, version: '1.6.0' }).id, 'banmoi');
  // nút với link không phải https thì bỏ nút
  assert.strictEqual(pickNotice({ notices: [{ id: 'x', title: 't', button: { url: 'file:///etc' } }] }, base).button, null);
  assert.strictEqual(pickNotice(null, base), null);
});

test('thông báo: mạng lỗi / file lỗi thì im lặng', async () => {
  assert.strictEqual(await fetchNotice({ fetchFn: async () => { throw new Error('x'); }, version: '1.6.5', platform: 'win32', seen: [] }), null);
  assert.strictEqual(await fetchNotice({ fetchFn: async () => ({ ok: false, status: 404 }), version: '1.6.5', platform: 'win32', seen: [] }), null);
  const ok = await fetchNotice({ fetchFn: async () => ({ ok: true, json: async () => ({ notices: [{ id: 'z', title: 'Xin chào' }] }) }), version: '1.6.5', platform: 'win32', seen: [] });
  assert.strictEqual(ok.id, 'z');
});
