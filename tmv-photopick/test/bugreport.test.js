'use strict';
const test = require('node:test');
const assert = require('node:assert');
const BUG = require('../src/main/bugreport');

const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');

test('buildPayload: cần mô tả ít nhất 10 ký tự', () => {
  assert.match(BUG.buildPayload({ text: '  lỗi   ' }).error, /10 ký tự/);
  assert.ok(BUG.buildPayload({ text: 'Lưới ảnh bị trống' }).payload);
});

test('buildPayload: tối đa 3 ảnh, bỏ ảnh hỏng, chặn ảnh quá lớn', () => {
  const img = (n) => ({ name: n, type: 'image/png', data: 'data:image/png;base64,' + png });
  const { payload } = BUG.buildPayload({ text: 'Lưới ảnh bị trống', images: [img('a'), { name: 'x', data: '%%%' }, img('b'), img('c'), img('d')] });
  assert.deepStrictEqual(payload.images.map((i) => i.name), ['a', 'b']); // 3 ảnh đầu, ảnh hỏng bị bỏ
  assert.strictEqual(payload.images[0].data, png);
  const big = BUG.buildPayload({ text: 'Lưới ảnh bị trống', images: [{ name: 'to', data: 'A'.repeat(BUG.MAX_IMAGE_B64 + 4) }] });
  assert.match(big.error, /quá lớn/);
});

test('buildPayload: kèm bản quyền khi đã đăng nhập, thông tin máy khi được phép', () => {
  const opts = { license: { id: 'TMV-AAAA-BBBB-CCCC', email: 'a@b.c' }, version: '1.7.0', platform: 'win32-x64', os: 'Windows 10.0', info: { ramGB: 16 } };
  const a = BUG.buildPayload({ text: 'Lưới ảnh bị trống', contact: ' 0901 ' }, opts).payload;
  assert.strictEqual(a.action, 'bug');
  assert.strictEqual(a.licenseId, 'TMV-AAAA-BBBB-CCCC');
  assert.strictEqual(a.email, 'a@b.c');
  assert.strictEqual(a.contact, '0901');
  assert.deepStrictEqual(a.info, { ramGB: 16 });
  const b = BUG.buildPayload({ text: 'Lưới ảnh bị trống', includeInfo: false }, { ...opts, license: null }).payload;
  assert.strictEqual(b.info, undefined);
  assert.strictEqual(b.licenseId, undefined);
});

test('submit: trả mã báo lỗi hoặc lỗi dễ hiểu', async () => {
  const ok = await BUG.submit({ payload: {}, fetchFn: async () => ({ status: 200, text: async () => '{"ok":true,"id":"BL-1"}' }) });
  assert.deepStrictEqual(ok, { ok: true, id: 'BL-1' });
  const bad = await BUG.submit({ payload: {}, fetchFn: async () => ({ status: 429, text: async () => '{"ok":false,"error":"nhiều quá"}' }) });
  assert.deepStrictEqual(bad, { ok: false, error: 'nhiều quá' });
  const html = await BUG.submit({ payload: {}, fetchFn: async () => ({ status: 502, text: async () => '<html>' }) });
  assert.match(html.error, /HTTP 502/);
  const off = await BUG.submit({ payload: {}, fetchFn: async () => { throw new Error('offline'); } });
  assert.match(off.error, /kết nối/);
});
