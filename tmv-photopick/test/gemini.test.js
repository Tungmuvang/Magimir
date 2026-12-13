'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const G = require('../src/main/gemini');

const reply = (status, obj) => ({ ok: status < 300, status, text: async () => JSON.stringify(obj) });
const answer = (arr) => reply(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(arr) }] } }] });
const crops = [Buffer.from('a'), Buffer.from('b')];

test('Gemini: gửi ảnh mặt dạng JPEG base64, khoá ở header, nhận kết quả từng mặt', async () => {
  let seen;
  const fetchFn = async (url, opts) => ((seen = { url, opts }), answer(['closed', 'open']));
  const r = await G.checkFaces({ key: 'K1', crops, fetchFn });
  assert.deepStrictEqual(r, { ok: true, eyes: ['closed', 'open'], model: G.MODELS[0] });
  assert.strictEqual(seen.url, `${G.API_BASE}/v1beta/models/${G.MODELS[0]}:generateContent`);
  assert.strictEqual(seen.opts.headers['x-goog-api-key'], 'K1');
  assert.ok(!seen.url.includes('K1'), 'khoá không nằm trong URL');
  const body = JSON.parse(seen.opts.body);
  const parts = body.contents[0].parts;
  assert.strictEqual(parts.length, 3);
  assert.match(parts[0].text, /2 face crop/);
  assert.deepStrictEqual(parts[1].inlineData, { mimeType: 'image/jpeg', data: Buffer.from('a').toString('base64') });
  assert.strictEqual(body.generationConfig.responseMimeType, 'application/json');
});

test('Gemini: câu trả lời thiếu / lạ -> "unclear"; không phải JSON -> lỗi', () => {
  const p = (text, n) => G.parseAnswer({ candidates: [{ content: { parts: [{ text }] } }] }, n);
  assert.deepStrictEqual(p('["CLOSED","maybe"]', 3), ['closed', 'unclear', 'unclear']);
  assert.deepStrictEqual(p('```json\n["open"]\n```', 1), ['open']);
  assert.throws(() => p('xin chào', 1), /định dạng/);
});

test('Gemini: mô hình không tồn tại thì thử mô hình kế tiếp và nhớ lại', async () => {
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(url);
    return url.includes(G.MODELS[0]) ? reply(404, { error: { message: 'not found' } }) : answer(['open', 'open']);
  };
  const state = {};
  const r = await G.checkFaces({ key: 'K', crops, fetchFn, state });
  assert.strictEqual(r.model, G.MODELS[1]);
  assert.strictEqual(state.model, G.MODELS[1]);
  asked.length = 0;
  await G.checkFaces({ key: 'K', crops, fetchFn, state });
  assert.strictEqual(asked.length, 1);
  assert.ok(asked[0].includes(G.MODELS[1]));
});

test('Gemini: phân loại lỗi khoá sai, giới hạn mỗi phút, hết lượt trong ngày, mất mạng', async () => {
  const run = (res) => G.checkFaces({ key: 'K', crops, fetchFn: async () => res });
  let r = await run(reply(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }));
  assert.strictEqual(r.code, 'key');
  r = await run(reply(429, { error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '17s' }] } }));
  assert.deepStrictEqual([r.ok, r.code, r.retryMs], [false, 'quota', 17000]);
  r = await run(reply(429, { error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }, { retryDelay: '3s' }] } }));
  assert.strictEqual(r.code, 'daily');
  r = await G.checkFaces({ key: 'K', crops, fetchFn: async () => { throw new Error('offline'); } });
  assert.strictEqual(r.code, 'net');
  r = await G.checkFaces({ key: '', crops, fetchFn: async () => answer([]) });
  assert.strictEqual(r.code, 'key');
});

test('Gemini: kiểm tra khoá', async () => {
  assert.deepStrictEqual(await G.testKey({ key: 'K', fetchFn: async () => reply(200, { models: [] }) }), { ok: true });
  const bad = await G.testKey({ key: 'K', fetchFn: async () => reply(400, { error: { message: 'API key not valid' } }) });
  assert.strictEqual(bad.code, 'key');
});

test('Gemini: lưu khoá (mã hoá khi hệ điều hành hỗ trợ), gỡ khoá', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gem-'));
  const safe = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from('x' + s),
    decryptString: (b) => b.toString().slice(1),
  };
  const ks = new G.KeyStore(dir, safe);
  assert.deepStrictEqual(ks.status(), { hasKey: false, hint: '' });
  ks.set('  AIzaSECRET1234 ');
  assert.ok(!fs.readFileSync(path.join(dir, 'gemini.json'), 'utf8').includes('AIzaSECRET1234'));
  assert.strictEqual(ks.get(), 'AIzaSECRET1234');
  assert.deepStrictEqual(ks.status(), { hasKey: true, hint: '…1234' });
  ks.set('');
  assert.strictEqual(ks.get(), '');
  const plain = new G.KeyStore(dir, null);
  plain.set('K9');
  assert.strictEqual(plain.get(), 'K9');
});
