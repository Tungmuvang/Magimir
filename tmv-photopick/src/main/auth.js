'use strict';
// Đăng nhập Google + bản quyền vĩnh viễn.
//
// Cách hoạt động (OAuth cho ứng dụng máy tính, PKCE + địa chỉ loopback):
//  1. App mở trình duyệt tới trang đăng nhập Google, Google trả "code" về http://127.0.0.1:<cổng>/cb
//  2. App gửi code (+ code_verifier) tới Apps Script của TMV. Apps Script giữ client secret,
//     đổi code lấy thông tin tài khoản, ghi khách vào Google Sheet và trả về bản quyền.
//  3. App lưu bản quyền vào license.json trong thư mục dữ liệu: các lần sau mở thẳng, chạy offline.
// Không có client secret nào nằm trong app hay trong mã nguồn.
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function makePkce() {
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function buildAuthUrl({ clientId, redirectUri, state, challenge, authUrl = GOOGLE_AUTH_URL }) {
  const u = new URL(authUrl);
  u.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
    prompt: 'select_account',
  }).toString();
  return u.toString();
}

// Đọc kết quả Google trả về loopback: {code} hoặc {error}
function parseCallback(reqUrl, expectedState) {
  const u = new URL(reqUrl, 'http://127.0.0.1');
  const q = u.searchParams;
  if (q.get('state') !== expectedState) return { error: 'Phiên đăng nhập không khớp, vui lòng thử lại.' };
  if (q.get('error')) {
    return { error: q.get('error') === 'access_denied' ? 'Bạn đã huỷ đăng nhập.' : 'Google báo lỗi: ' + q.get('error') };
  }
  if (!q.get('code')) return { error: 'Không nhận được mã đăng nhập từ Google.' };
  return { code: q.get('code') };
}

// Cấu hình: package.json > "tmvAuth": { "googleClientId", "licenseUrl" }.
// Khi chạy thử (chưa đóng gói) có thể ghi đè bằng biến môi trường TMV_AUTH_CONFIG (JSON).
function loadConfig({ pkg, env = process.env, packaged = false } = {}) {
  let cfg = { ...((pkg && pkg.tmvAuth) || {}) };
  if (!packaged && env.TMV_AUTH_CONFIG) {
    try {
      cfg = { ...cfg, ...JSON.parse(env.TMV_AUTH_CONFIG) };
    } catch {
      /* bỏ qua cấu hình hỏng */
    }
  }
  cfg.enabled = !!(cfg.googleClientId && cfg.licenseUrl);
  return cfg;
}

function validLicense(l) {
  return !!(l && typeof l === 'object' && typeof l.email === 'string' && l.email.includes('@') && l.id);
}

function readLicense(dir) {
  try {
    const l = JSON.parse(fs.readFileSync(path.join(dir, 'license.json'), 'utf8'));
    return validLicense(l) ? l : null;
  } catch {
    return null;
  }
}

function writeLicense(dir, license) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'license.json');
  fs.writeFileSync(file + '.tmp', JSON.stringify(license, null, 2));
  fs.renameSync(file + '.tmp', file);
}

function removeLicense(dir) {
  try {
    fs.unlinkSync(path.join(dir, 'license.json'));
  } catch {
    /* chưa có */
  }
}

// Mã máy ẩn danh (không gửi tên máy thật)
function machineId() {
  return crypto.createHash('sha256').update([os.hostname(), os.platform(), os.arch(), os.userInfo().username].join('|')).digest('hex').slice(0, 16);
}

const page = (title, text, ok) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${title}</title>
<style>body{margin:0;height:100vh;display:grid;place-items:center;background:#141416;color:#eee;font:16px system-ui,sans-serif}
div{text-align:center;max-width:440px;padding:32px}b{display:block;font-size:22px;margin-bottom:10px;color:${ok ? '#f5b324' : '#ff6b6b'}}</style></head>
<body><div><b>${title}</b>${text}</div></body></html>`;

// Chờ Google gọi lại loopback. Trả về { redirectUri, wait: Promise<{code}|{error}>, close() }
function startLoopback(state, { timeoutMs = LOGIN_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let done;
    const wait = new Promise((r) => (done = r));
    const server = http.createServer((req, res) => {
      if (!req.url.startsWith('/cb')) {
        res.writeHead(404).end();
        return;
      }
      const r = parseCallback(req.url, state);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
      res.end(
        r.code
          ? page('Đăng nhập thành công', 'Bạn có thể đóng tab này và quay lại TMV PhotoPick.', true)
          : page('Chưa đăng nhập được', r.error + '<br>Quay lại TMV PhotoPick để thử lại.', false)
      );
      finish(r);
    });
    const timer = setTimeout(() => finish({ error: 'Hết thời gian chờ đăng nhập. Vui lòng thử lại.' }), timeoutMs);
    function finish(r) {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections && server.closeAllConnections();
      done(r);
    }
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve({
        redirectUri: `http://127.0.0.1:${server.address().port}/cb`,
        wait,
        close: () => finish({ error: 'cancelled', cancelled: true }),
      });
    });
  });
}

// Gửi code tới Apps Script, nhận bản quyền
async function register({ fetchFn, licenseUrl, code, verifier, redirectUri, info }) {
  let res;
  try {
    res = await fetchFn(licenseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // Apps Script đọc thân dạng text
      body: JSON.stringify({ action: 'register', code, verifier, redirectUri, ...info }),
      redirect: 'follow',
    });
  } catch {
    throw new Error('Không kết nối được máy chủ bản quyền. Kiểm tra mạng rồi thử lại.');
  }
  let data;
  try {
    data = JSON.parse(await res.text());
  } catch {
    throw new Error('Máy chủ bản quyền trả lời không hợp lệ (HTTP ' + res.status + ').');
  }
  if (!data.ok || !validLicense(data.license)) throw new Error(data.error || 'Không cấp được bản quyền.');
  return data.license;
}

// Toàn bộ quá trình đăng nhập. openUrl mở trình duyệt; onWaiting(cancel) cho phép huỷ giữa chừng.
async function login({ config, openUrl, fetchFn, info, onStart }) {
  const { verifier, challenge } = makePkce();
  const state = b64url(crypto.randomBytes(16));
  const lb = await startLoopback(state, { timeoutMs: config.timeoutMs || LOGIN_TIMEOUT_MS });
  if (onStart) onStart(lb.close);
  try {
    await openUrl(buildAuthUrl({ clientId: config.googleClientId, redirectUri: lb.redirectUri, state, challenge, authUrl: config.authUrl }));
  } catch {
    lb.close();
    throw new Error('Không mở được trình duyệt.');
  }
  const r = await lb.wait;
  if (r.cancelled) return null;
  if (r.error) throw new Error(r.error);
  return register({ fetchFn, licenseUrl: config.licenseUrl, code: r.code, verifier, redirectUri: lb.redirectUri, info });
}

// ---- chế độ dùng thử (chưa đăng nhập): chấm sao tối đa GUEST_STAR_LIMIT ảnh ----
const GUEST_STAR_LIMIT = 2000;
// RAW + JPEG cùng tên tính là 1 ảnh -> bỏ phần đuôi
const pathKey = (p) => crypto.createHash('sha1').update(String(p).toLowerCase().replace(/\.[^.\\/]+$/, '')).digest('base64').slice(0, 12);

class GuestQuota {
  constructor(dir, limit = GUEST_STAR_LIMIT) {
    this.file = path.join(dir, 'guest.json');
    this.limit = limit;
    this.keys = new Set();
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(d.starred)) this.keys = new Set(d.starred);
    } catch {
      /* chưa dùng thử */
    }
  }
  get used() {
    return Math.min(this.keys.size, this.limit);
  }
  info() {
    return { used: this.used, limit: this.limit, left: Math.max(0, this.limit - this.keys.size) };
  }
  // số ảnh MỚI (chưa từng chấm) trong danh sách
  newCount(files) {
    return new Set(files.map(pathKey).filter((k) => !this.keys.has(k))).size;
  }
  allows(files) {
    return this.keys.size + this.newCount(files) <= this.limit;
  }
  add(files) {
    for (const f of files) this.keys.add(pathKey(f));
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ starred: [...this.keys] }));
    } catch {
      /* bỏ qua */
    }
  }
}

// Ảnh đại diện Google -> data URL (lưu cùng bản quyền để hiện cả khi offline)
async function fetchAvatar(url, fetchFn) {
  if (typeof url !== 'string' || !/^https:\/\/[a-z0-9-]+\.googleusercontent\.com\//.test(url)) return '';
  try {
    const sized = url.replace(/=s\d+(-c)?$/, '') + '=s128-c';
    const res = await fetchFn(sized);
    if (!res.ok) return '';
    const type = (res.headers.get('content-type') || '').split(';')[0];
    if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 300 * 1024) return '';
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return '';
  }
}

// Gửi đánh giá & góp ý lên máy chủ (xác thực bằng email + mã bản quyền đã cấp)
async function submitReview({ fetchFn, licenseUrl, license, review, info = {} }) {
  if (!validLicense(license)) return { ok: false, needLogin: true, error: 'Đăng nhập Google để gửi đánh giá.' };
  const stars = Math.round(Number(review && review.stars));
  if (!(stars >= 1 && stars <= 5)) return { ok: false, error: 'Hãy chọn từ 1 đến 5 sao.' };
  let res;
  try {
    res = await fetchFn(licenseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'review',
        licenseId: license.id,
        email: license.email,
        stars,
        text: String(review.text || '').slice(0, 1500),
        idea: String(review.idea || '').slice(0, 3000),
        ...info,
      }),
      redirect: 'follow',
    });
  } catch {
    return { ok: false, error: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.' };
  }
  try {
    const data = JSON.parse(await res.text());
    return data.ok ? { ok: true, updated: !!data.updated } : { ok: false, error: data.error || 'Không gửi được đánh giá.' };
  } catch {
    return { ok: false, error: 'Máy chủ trả lời không hợp lệ (HTTP ' + res.status + '). Có thể máy chủ chưa được cập nhật.' };
  }
}

module.exports = {
  submitReview,
  fetchAvatar,
  GUEST_STAR_LIMIT,
  GuestQuota,
  makePkce,
  buildAuthUrl,
  parseCallback,
  loadConfig,
  validLicense,
  readLicense,
  writeLicense,
  removeLicense,
  machineId,
  startLoopback,
  register,
  login,
};
