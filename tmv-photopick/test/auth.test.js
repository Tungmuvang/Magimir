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
function fakeSheet(rows) {
  return {
    appendRow: (r) => rows.push(r.slice()),
    setFrozenRows() {},
    deleteRow: (r) => rows.splice(r - 1, 1),
    getRange: (row, col, nr = 1, nc = 1) => ({
      setFontWeight() {},
      setNumberFormat() {
        return this;
      },
      setValue: (v) => (rows[row - 1][col - 1] = v),
      setValues: (vals) => vals[0].forEach((v, k) => (rows[row - 1][col - 1 + k] = v)),
    }),
    getDataRange: () => ({ getValues: () => rows.map((r) => r.slice()) }),
  };
}

function loadGs({ tokenResponse, tokenInfo = {}, webClientId = '' }) {
  const rows = [];
  const reviewRows = [];
  const noticeRows = [];
  const fetched = [];
  const sheets = {};
  const all = { 'Khách hàng': fakeSheet(rows), 'Đánh giá': fakeSheet(reviewRows), 'Thông báo': fakeSheet(noticeRows) };
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'sec', GOOGLE_WEB_CLIENT_ID: webClientId })[k] }) },
    UrlFetchApp: {
      fetch: (url, opts) => (fetched.push([url, opts]), { getContentText: () => JSON.stringify(url.includes('tokeninfo') ? tokenInfo : tokenResponse) }),
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = all[n]) }) },
    Utilities: {
      base64Decode: (s) => [...Buffer.from(s, 'base64')],
      newBlob: (bytes) => ({ getDataAsString: () => Buffer.from(bytes).toString('utf8') }),
      formatDate: (d, tz, fmt) => (fmt === 'yyyy-MM-dd' ? d.toISOString().slice(0, 10) : 'ID' + d.getTime()),
    },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (s) => ({ setMimeType: () => ({ body: s }) }) },
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'server', 'license.gs'), 'utf8'), ctx);
  // dùng giá trị trong Script properties giả thay cho CONFIG thật
  vm.runInContext("CONFIG.GOOGLE_CLIENT_ID = ''; CONFIG.GOOGLE_CLIENT_SECRET = ''; CONFIG.GOOGLE_WEB_CLIENT_ID = ''; CONFIG.ADMIN_EMAILS = 'boss@gmail.com';", ctx);
  const post = (req) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(req) } }).body);
  const get = (parameter) => JSON.parse(ctx.doGet({ parameter }).body);
  return { post, get, rows, reviewRows, noticeRows, fetched };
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

test('Apps Script: đánh giá từ app (email + mã bản quyền) và từ web (Google ID token)', () => {
  const gs = loadGs({
    tokenResponse: { id_token: jwt({ aud: 'cid', email: 'khach@gmail.com', email_verified: true, name: 'Khách A' }) },
    tokenInfo: { aud: 'webid', email: 'Web@Gmail.com', email_verified: 'true', name: 'Bạn Web' },
    webClientId: 'webid',
  });
  const lic = gs.post(REQ).license;
  // app: sai mã bản quyền -> từ chối
  assert.match(gs.post({ action: 'review', licenseId: 'TMV-SAI', email: lic.email, stars: 5 }).error, /Không tìm thấy/);
  assert.match(gs.post({ action: 'review', stars: 5 }).error, /đăng nhập Google/);
  assert.match(gs.post({ action: 'review', licenseId: lic.id, email: lic.email, stars: 9 }).error, /1 đến 5/);
  let r = gs.post({ action: 'review', licenseId: lic.id, email: 'KHACH@gmail.com', stars: 4, text: 'App nhanh', idea: 'Thêm tính năng X', version: '1.6.3' });
  assert.deepStrictEqual([r.ok, r.updated], [true, false]);
  // gửi lại: cập nhật đúng dòng cũ, không thêm dòng
  r = gs.post({ action: 'review', licenseId: lic.id, email: lic.email, stars: 5, text: 'Rất tốt <b>', idea: 'Ý kiến riêng' });
  assert.deepStrictEqual([r.ok, r.updated], [true, true]);
  assert.strictEqual(gs.reviewRows.length, 2);
  assert.deepStrictEqual([...gs.reviewRows[1].slice(1, 9)], ['khach@gmail.com', 'Khách A', 5, 'Rất tốt <b>', 'Ý kiến riêng', 'App', '', 'Có']);
  // web
  r = gs.post({ action: 'review', idToken: 'tok', stars: 3, text: 'Web hay', idea: 'Riêng web' });
  assert.deepStrictEqual([...gs.reviewRows[2].slice(4, 6)], ['Web hay', 'Riêng web']);
  r = gs.post({ action: 'review', idToken: 'tok', stars: 3, text: '' });
  assert.strictEqual(r.ok, true);
  assert.ok(gs.fetched.some(([u]) => u === 'https://oauth2.googleapis.com/tokeninfo?id_token=tok'));
  assert.strictEqual(gs.reviewRows[2][1], 'web@gmail.com');
  // danh sách công khai: không lộ email, không lộ góp ý; đánh giá không có chữ vẫn tính điểm
  let list = gs.get({ action: 'reviews' });
  assert.deepStrictEqual([list.count, list.avg, list.dist], [2, 4, [0, 0, 1, 0, 1]]);
  assert.strictEqual(list.items.length, 1);
  assert.deepStrictEqual(Object.keys(list.items[0]).sort(), ['date', 'name', 'source', 'stars', 'text']);
  assert.ok(!JSON.stringify(list).includes('@') && !JSON.stringify(list).includes('Ý kiến riêng'));
  // chủ app ẩn một đánh giá
  gs.reviewRows[1][8] = 'Ẩn';
  list = gs.get({ action: 'reviews' });
  assert.strictEqual(list.count, 1);
  // token web sai ứng dụng
  const bad = loadGs({ tokenResponse: {}, tokenInfo: { aud: 'khac', email: 'x@y.z' }, webClientId: 'webid' });
  assert.match(bad.post({ action: 'review', idToken: 't', stars: 5 }).error, /không hợp lệ/);
  assert.match(loadGs({ tokenResponse: {} }).post({ action: 'review', idToken: 't', stars: 5 }).error, /chưa được cấu hình/);
});

test('submitReview: gửi kèm mã bản quyền, báo lỗi rõ ràng', async () => {
  const lic = { id: 'TMV-A', email: 'a@b.c' };
  let sent;
  const fetchFn = async (url, o) => ((sent = JSON.parse(o.body)), { status: 200, text: async () => '{"ok":true,"updated":true}' });
  assert.deepStrictEqual(await AUTH.submitReview({ fetchFn, licenseUrl: 'u', license: lic, review: { stars: 4.6, text: 'hay' }, info: { version: '1.6.3' } }), { ok: true, updated: true });
  assert.deepStrictEqual([sent.action, sent.licenseId, sent.email, sent.stars, sent.version], ['review', 'TMV-A', 'a@b.c', 5, '1.6.3']);
  assert.strictEqual((await AUTH.submitReview({ fetchFn, licenseUrl: 'u', license: null, review: { stars: 5 } })).needLogin, true);
  assert.match((await AUTH.submitReview({ fetchFn, licenseUrl: 'u', license: lic, review: { stars: 0 } })).error, /1 đến 5/);
  const html = async () => ({ status: 200, text: async () => '<html>' });
  assert.match((await AUTH.submitReview({ fetchFn: html, licenseUrl: 'u', license: lic, review: { stars: 5 } })).error, /chưa được cập nhật/);
  const down = async () => { throw new Error('x'); };
  assert.match((await AUTH.submitReview({ fetchFn: down, licenseUrl: 'u', license: lic, review: { stars: 5 } })).error, /mạng/);
});

test('Apps Script: quản trị thông báo chỉ cho email admin', () => {
  const mk = (email) => loadGs({ tokenResponse: {}, tokenInfo: { aud: 'webid', email, email_verified: 'true', name: 'X' }, webClientId: 'webid' });
  const kh = mk('khach@gmail.com');
  const denied = kh.post({ action: 'admin', op: 'list', idToken: 't' });
  assert.strictEqual(denied.denied, true);
  assert.match(denied.error, /không có quyền/);
  assert.strictEqual(kh.post({ action: 'admin', op: 'list' }).denied, true);

  const ad = mk('Boss@Gmail.com');
  assert.deepStrictEqual([...ad.post({ action: 'admin', op: 'list', idToken: 't' }).notices], []);
  assert.match(ad.post({ action: 'admin', op: 'save', idToken: 't', notice: { title: '' } }).error, /tiêu đề/);
  assert.match(ad.post({ action: 'admin', op: 'save', idToken: 't', notice: { title: 'a', buttonUrl: 'http://x' } }).error, /https/);
  const s1 = ad.post({ action: 'admin', op: 'save', idToken: 't', notice: { id: 'n1', title: 'Có bản mới', body: 'Nội dung', buttonText: 'Tải', buttonUrl: 'https://photopick.tungmuvang.in', until: '2026-12-31', maxVersion: '1.6.5', platforms: 'win32', active: true } });
  assert.strictEqual(s1.ok, true);
  ad.post({ action: 'admin', op: 'save', idToken: 't', notice: { id: 'n2', title: 'Đang tắt', active: false } });
  // app đọc: chỉ thông báo đang bật, đúng định dạng
  let pub = ad.get({ action: 'notices' }).notices;
  assert.strictEqual(pub.length, 1);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(pub[0])), { id: 'n1', title: 'Có bản mới', body: 'Nội dung', button: { text: 'Tải', url: 'https://photopick.tungmuvang.in' }, until: '2026-12-31', maxVersion: '1.6.5', platforms: ['win32'] });
  // sửa: giữ nguyên dòng
  ad.post({ action: 'admin', op: 'save', idToken: 't', notice: { id: 'n1', title: 'Có bản mới!', active: true } });
  assert.strictEqual(ad.noticeRows.length, 3);
  assert.strictEqual(ad.get({ action: 'notices' }).notices[0].title, 'Có bản mới!');
  // xoá
  assert.strictEqual(ad.post({ action: 'admin', op: 'delete', idToken: 't', id: 'n2' }).ok, true);
  assert.strictEqual(ad.noticeRows.length, 2);
});
