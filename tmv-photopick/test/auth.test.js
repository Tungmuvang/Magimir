'use strict';
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const vm = require('vm');
const AUTH = require('../src/main/auth');

test('PKCE: challenge = base64url(sha256(verifier))', () => {
  const { verifier, challenge } = AUTH.makePkce();
  assert.ok(/^[A-Za-z0-9_-]{43,128}$/.test(verifier));
  const want = crypto.createHash('sha256').update(verifier).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.strictEqual(challenge, want);
});

test('URL đăng nhập Google đủ tham số', () => {
  const u = new URL(AUTH.buildAuthUrl({ clientId: 'cid', redirectUri: 'http://127.0.0.1:5000/cb', state: 'st', challenge: 'ch' }));
  assert.strictEqual(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const q = Object.fromEntries(u.searchParams);
  assert.deepStrictEqual(
    { ...q },
    { client_id: 'cid', redirect_uri: 'http://127.0.0.1:5000/cb', response_type: 'code', scope: 'openid email profile', code_challenge: 'ch', code_challenge_method: 'S256', state: 'st', prompt: 'select_account' }
  );
});

test('đọc kết quả trả về loopback', () => {
  assert.deepStrictEqual(AUTH.parseCallback('/cb?code=abc&state=s1', 's1'), { code: 'abc' });
  assert.ok(AUTH.parseCallback('/cb?code=abc&state=xx', 's1').error.includes('không khớp'));
  assert.ok(AUTH.parseCallback('/cb?error=access_denied&state=s1', 's1').error.includes('huỷ'));
  assert.ok(AUTH.parseCallback('/cb?state=s1', 's1').error);
});

test('cấu hình: chỉ bật khi có đủ client id + licenseUrl; biến môi trường chỉ dùng khi chưa đóng gói', () => {
  assert.strictEqual(AUTH.loadConfig({ pkg: {}, env: {} }).enabled, false);
  assert.strictEqual(AUTH.loadConfig({ pkg: { tmvAuth: { googleClientId: 'a', licenseUrl: '' } }, env: {} }).enabled, false);
  assert.strictEqual(AUTH.loadConfig({ pkg: { tmvAuth: { googleClientId: 'a', licenseUrl: 'https://x' } }, env: {} }).enabled, true);
  const env = { TMV_AUTH_CONFIG: JSON.stringify({ googleClientId: 'b', licenseUrl: 'https://y' }) };
  assert.strictEqual(AUTH.loadConfig({ pkg: {}, env, packaged: false }).googleClientId, 'b');
  assert.strictEqual(AUTH.loadConfig({ pkg: {}, env, packaged: true }).enabled, false);
});

test('lưu / đọc / xoá bản quyền', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lic-'));
  assert.strictEqual(AUTH.readLicense(dir), null);
  AUTH.writeLicense(dir, { id: 'TMV-1', email: 'a@b.com', name: 'Á' });
  assert.deepStrictEqual(AUTH.readLicense(dir), { id: 'TMV-1', email: 'a@b.com', name: 'Á' });
  fs.writeFileSync(path.join(dir, 'license.json'), '{"email":"x"}');
  assert.strictEqual(AUTH.readLicense(dir), null, 'file hỏng = chưa có bản quyền');
  AUTH.removeLicense(dir);
  assert.strictEqual(AUTH.readLicense(dir), null);
});

// Giả lập Google (trang đăng nhập chuyển hướng về loopback) + máy chủ bản quyền
function fakeServers() {
  const seen = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/auth') {
      const back = new URL(u.searchParams.get('redirect_uri'));
      back.searchParams.set('code', 'CODE1');
      back.searchParams.set('state', u.searchParams.get('state'));
      res.writeHead(302, { Location: back.toString() }).end();
      return;
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      seen.push(JSON.parse(body));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, license: { id: 'TMV-AAAA-BBBB-CCCC', email: 'khach@gmail.com', name: 'Khách', issuedAt: '2026-12-04T00:00:00Z', firstTime: true } }));
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, seen, base: 'http://127.0.0.1:' + srv.address().port })));
}

test('đăng nhập trọn vẹn: trình duyệt → loopback → máy chủ bản quyền', async () => {
  const { srv, seen, base } = await fakeServers();
  try {
    const license = await AUTH.login({
      config: { googleClientId: 'cid', licenseUrl: base + '/lic', authUrl: base + '/auth' },
      openUrl: async (url) => {
        await fetch(url); // "trình duyệt" mở trang đăng nhập rồi theo chuyển hướng về app
      },
      fetchFn: fetch,
      info: { version: '1.3.0', platform: 'win32-x64', machine: 'm1' },
    });
    assert.strictEqual(license.email, 'khach@gmail.com');
    assert.strictEqual(seen.length, 1);
    assert.strictEqual(seen[0].code, 'CODE1');
    assert.strictEqual(seen[0].action, 'register');
    assert.ok(/^http:\/\/127\.0\.0\.1:\d+\/cb$/.test(seen[0].redirectUri));
    assert.ok(seen[0].verifier.length >= 43);
    assert.strictEqual(seen[0].version, '1.3.0');
  } finally {
    srv.close();
  }
});

test('huỷ đăng nhập giữa chừng trả về null', async () => {
  let cancel;
  const p = AUTH.login({
    config: { googleClientId: 'cid', licenseUrl: 'http://127.0.0.1:9/x' },
    openUrl: async () => setTimeout(() => cancel(), 20),
    fetchFn: fetch,
    info: {},
    onStart: (c) => (cancel = c),
  });
  assert.strictEqual(await p, null);
});

test('máy chủ báo lỗi → thông báo rõ ràng', async () => {
  const fetchFn = async () => ({ status: 200, text: async () => JSON.stringify({ ok: false, error: 'Tài khoản này đã bị khoá.' }) });
  await assert.rejects(AUTH.register({ fetchFn, licenseUrl: 'x', code: 'c', verifier: 'v', redirectUri: 'r', info: {} }), /bị khoá/);
  const bad = async () => ({ status: 500, text: async () => '<html>' });
  await assert.rejects(AUTH.register({ fetchFn: bad, licenseUrl: 'x', code: 'c', verifier: 'v', redirectUri: 'r', info: {} }), /HTTP 500/);
  const down = async () => {
    throw new Error('ECONNREFUSED');
  };
  await assert.rejects(AUTH.register({ fetchFn: down, licenseUrl: 'x', code: 'c', verifier: 'v', redirectUri: 'r', info: {} }), /Kiểm tra mạng/);
});

// ---- Apps Script (server/license.gs) chạy với Google Sheet giả ----
function loadGs({ tokenResponse }) {
  const rows = [];
  const fetched = [];
  const sheet = {
    appendRow: (r) => rows.push(r.slice()),
    setFrozenRows() {},
    getRange: (row, col, nr = 1, nc = 1) => ({
      setFontWeight() {},
      setValue: (v) => (rows[row - 1][col - 1] = v),
      setValues: (vals) => vals[0].forEach((v, k) => (rows[row - 1][col - 1 + k] = v)),
    }),
    getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }),
  };
  let created = false;
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'sec' })[k] }) },
    UrlFetchApp: { fetch: (url, opts) => (fetched.push([url, opts]), { getContentText: () => JSON.stringify(tokenResponse) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: () => (created ? sheet : null), insertSheet: () => ((created = true), sheet) }) },
    Utilities: {
      base64Decode: (s) => [...Buffer.from(s, 'base64')],
      newBlob: (bytes) => ({ getDataAsString: () => Buffer.from(bytes).toString('utf8') }),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => ({ body: s }) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'server', 'license.gs'), 'utf8'), ctx);
  const post = (req) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(req) } }).body);
  return { post, rows, fetched };
}

const jwt = (payload) => 'h.' + Buffer.from(JSON.stringify(payload)).toString('base64url') + '.s';
const REQ = { action: 'register', code: 'c', verifier: 'v', redirectUri: 'http://127.0.0.1:5123/cb', version: '1.3.0', platform: 'darwin-arm64', machine: 'm' };

test('Apps Script: khách mới được cấp mã, lần sau giữ nguyên mã và tăng số lần đăng nhập', () => {
  const gs = loadGs({ tokenResponse: { id_token: jwt({ aud: 'cid', email: 'Khach@Gmail.com', email_verified: true, name: 'Nguyễn Văn Á' }) } });
  const a = gs.post(REQ);
  assert.strictEqual(a.ok, true);
  assert.strictEqual(a.license.email, 'khach@gmail.com');
  assert.strictEqual(a.license.name, 'Nguyễn Văn Á');
  assert.strictEqual(a.license.firstTime, true);
  assert.ok(/^TMV(-[A-Z2-9]{4}){3}$/.test(a.license.id));
  assert.strictEqual(gs.rows.length, 2, 'dòng tiêu đề + 1 khách');
  assert.strictEqual(gs.rows[0][0], 'Email');
  const [url, opts] = gs.fetched[0];
  assert.strictEqual(url, 'https://oauth2.googleapis.com/token');
  assert.strictEqual(opts.payload.client_secret, 'sec');
  assert.strictEqual(opts.payload.code_verifier, 'v');

  const b = gs.post(REQ);
  assert.strictEqual(b.license.id, a.license.id);
  assert.strictEqual(b.license.firstTime, false);
  assert.strictEqual(gs.rows.length, 2);
  assert.strictEqual(gs.rows[1][5], 2);
});

test('Apps Script: từ chối token sai ứng dụng, tài khoản bị khoá, redirect lạ', () => {
  assert.match(loadGs({ tokenResponse: { id_token: jwt({ aud: 'khac', email: 'a@b.c' }) } }).post(REQ).error, /không thuộc/);
  assert.match(loadGs({ tokenResponse: { error: 'invalid_grant' } }).post(REQ).error, /invalid_grant/);
  assert.match(loadGs({ tokenResponse: {} }).post({ ...REQ, redirectUri: 'https://evil.com/cb' }).error, /không hợp lệ/);
  const gs = loadGs({ tokenResponse: { id_token: jwt({ aud: 'cid', email: 'a@b.c', email_verified: true }) } });
  gs.post(REQ);
  gs.rows[1][9] = 'Khoá';
  assert.match(gs.post(REQ).error, /bị khoá/);
});

test('dùng thử: tối đa N ảnh được chấm sao, chấm lại ảnh cũ không tính thêm, lưu qua lần mở sau', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guest-'));
  const q = new AUTH.GuestQuota(dir, 3);
  assert.deepStrictEqual(q.info(), { used: 0, limit: 3, left: 3 });
  assert.ok(q.allows(['/a', '/b']));
  q.add(['/a', '/b']);
  assert.ok(q.allows(['/a', '/B', '/c']), 'ảnh đã chấm + 1 ảnh mới vẫn trong hạn');
  assert.ok(!q.allows(['/c', '/d']));
  q.add(['/c']);
  assert.ok(!q.allows(['/d']));
  assert.ok(q.allows(['/a']), 'chấm lại ảnh cũ vẫn được');
  const q2 = new AUTH.GuestQuota(dir, 3);
  assert.deepStrictEqual(q2.info(), { used: 3, limit: 3, left: 0 });
  assert.strictEqual(AUTH.GUEST_STAR_LIMIT, 2000);
});

test('ảnh đại diện Google: chỉ tải từ googleusercontent, lưu dạng data URL, bỏ qua lỗi', async () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  let asked = '';
  const ok = async (url) => ((asked = url), { ok: true, headers: { get: () => 'image/png' }, arrayBuffer: async () => png });
  const a = await AUTH.fetchAvatar('https://lh3.googleusercontent.com/a/ABC=s96-c', ok);
  assert.strictEqual(a, 'data:image/png;base64,' + png.toString('base64'));
  assert.strictEqual(asked, 'https://lh3.googleusercontent.com/a/ABC=s128-c');
  assert.strictEqual(await AUTH.fetchAvatar('https://evil.com/x.png', ok), '');
  assert.strictEqual(await AUTH.fetchAvatar('', ok), '');
  assert.strictEqual(await AUTH.fetchAvatar('https://lh3.googleusercontent.com/a/X', async () => ({ ok: true, headers: { get: () => 'text/html' }, arrayBuffer: async () => png })), '');
  assert.strictEqual(await AUTH.fetchAvatar('https://lh3.googleusercontent.com/a/X', async () => { throw new Error('offline'); }), '');
});

test('Apps Script trả về link ảnh đại diện', () => {
  const gs = loadGs({ tokenResponse: { id_token: jwt({ aud: 'cid', email: 'a@b.c', email_verified: true, name: 'A', picture: 'https://lh3.googleusercontent.com/a/P=s96-c' }) } });
  assert.strictEqual(gs.post(REQ).license.picture, 'https://lh3.googleusercontent.com/a/P=s96-c');
  assert.strictEqual(gs.post(REQ).license.picture, 'https://lh3.googleusercontent.com/a/P=s96-c');
});
