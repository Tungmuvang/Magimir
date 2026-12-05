/**
 * TMV PhotoPick — máy chủ bản quyền + đánh giá (Google Apps Script gắn với một Google Sheet).
 *
 * Cài đặt: xem tmv-photopick/server/HUONG_DAN_DANG_NHAP_GOOGLE.md
 *  - Điền CONFIG bên dưới (hoặc Script properties cùng tên)
 *  - Deploy > Manage deployments > sửa (bút chì) > Version: New version > Deploy
 *    (Execute as "Me", Who has access "Anyone")
 *
 * App gửi:  { action:'register', code, verifier, redirectUri, version, platform, machine }
 *           { action:'review', licenseId, email, stars, text, idea, version, platform }   (từ app)
 *           { action:'review', idToken, stars, text, idea }                              (từ trang web)
 * GET ?action=reviews  -> danh sách đánh giá công khai + điểm trung bình
 */

var CONFIG = {
  GOOGLE_CLIENT_ID: '556488568587-e5jt0lks1eenf9dculkfickqojudl7ql.apps.googleusercontent.com', // OAuth client loại Desktop (app)
  GOOGLE_CLIENT_SECRET: '', // mã bí mật của client Desktop (để trống thì đọc Script properties)
  GOOGLE_WEB_CLIENT_ID: '556488568587-1ittf1auldl34pq2o9ll9r2unj47c638.apps.googleusercontent.com', // OAuth client loại Web application (đăng nhập trên trang web để đánh giá)
};

var SHEET_NAME = 'Khách hàng';
var HEADERS = ['Email', 'Tên', 'Mã bản quyền', 'Ngày cấp', 'Lần đăng nhập gần nhất', 'Số lần đăng nhập', 'Phiên bản', 'Hệ điều hành', 'Mã máy', 'Trạng thái'];
var REVIEW_SHEET = 'Đánh giá';
var REVIEW_HEADERS = ['Thời gian', 'Email', 'Tên', 'Số sao', 'Cảm nhận (công khai)', 'Góp ý (riêng)', 'Nguồn', 'Phiên bản', 'Hiển thị'];

function prop_(k) {
  return CONFIG[k] || PropertiesService.getScriptProperties().getProperty(k) || '';
}

function doGet(e) {
  var action = e && e.parameter && e.parameter.action;
  if (action === 'reviews') return json_(listReviews_());
  return json_({ ok: true, service: 'TMV PhotoPick license' });
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (req.action === 'register') return json_(register_(req));
    if (req.action === 'review') return json_(review_(req));
    return json_({ ok: false, error: 'Yêu cầu không hợp lệ.' });
  } catch (err) {
    return json_({ ok: false, error: 'Lỗi máy chủ: ' + (err && err.message ? err.message : err) });
  }
}

function register_(req) {
  if (!req.code || !req.verifier || !req.redirectUri) return { ok: false, error: 'Thiếu thông tin đăng nhập.' };
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/cb$/.test(req.redirectUri)) return { ok: false, error: 'Địa chỉ trả về không hợp lệ.' };

  var clientId = prop_('GOOGLE_CLIENT_ID');
  var secret = prop_('GOOGLE_CLIENT_SECRET');
  if (!clientId || !secret) return { ok: false, error: 'Máy chủ chưa cấu hình GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.' };

  // Đổi code lấy id_token (gọi thẳng Google qua HTTPS nên thông tin trong token là tin cậy được)
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    payload: {
      code: req.code,
      code_verifier: req.verifier,
      redirect_uri: req.redirectUri,
      client_id: clientId,
      client_secret: secret,
      grant_type: 'authorization_code',
    },
    muteHttpExceptions: true,
  });
  var tok = JSON.parse(res.getContentText() || '{}');
  if (!tok.id_token) return { ok: false, error: 'Google từ chối đăng nhập: ' + (tok.error_description || tok.error || 'không rõ lý do') };

  var p = decodeJwt_(tok.id_token);
  if (p.aud !== clientId) return { ok: false, error: 'Mã đăng nhập không thuộc ứng dụng này.' };
  if (!p.email || p.email_verified === false || p.email_verified === 'false') return { ok: false, error: 'Tài khoản Google chưa xác minh email.' };

  var email = String(p.email).toLowerCase();
  var name = p.name || '';
  var now = new Date();

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet_();
    var data = sh.getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).toLowerCase() === email) {
        var row = i + 1;
        if (String(data[i][9]) === 'Khoá') return { ok: false, error: 'Tài khoản này đã bị khoá. Liên hệ Tùng Mũ Vàng để được hỗ trợ.' };
        sh.getRange(row, 2).setValue(name || data[i][1]);
        sh.getRange(row, 5, 1, 5).setValues([[now, (Number(data[i][5]) || 0) + 1, req.version || '', req.platform || '', req.machine || '']]);
        return { ok: true, license: { id: String(data[i][2]), email: email, name: name || String(data[i][1]), issuedAt: toIso_(data[i][3]), firstTime: false, picture: p.picture || '' } };
      }
    }
    var id = newId_(data);
    sh.appendRow([email, name, id, now, now, 1, req.version || '', req.platform || '', req.machine || '', 'Hoạt động']);
    return { ok: true, license: { id: id, email: email, name: name, issuedAt: now.toISOString(), firstTime: true, picture: p.picture || '' } };
  } finally {
    lock.releaseLock();
  }
}

// ---------------- Đánh giá & góp ý ----------------

/** Ai đang gửi đánh giá: app (email + mã bản quyền khớp Sheet) hoặc web (Google ID token). */
function reviewer_(req) {
  if (req.idToken) {
    var webId = prop_('GOOGLE_WEB_CLIENT_ID');
    if (!webId) return { error: 'Trang web chưa được cấu hình đăng nhập Google.' };
    var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(req.idToken), { muteHttpExceptions: true });
    var p = JSON.parse(res.getContentText() || '{}');
    if (p.aud !== webId || !p.email) return { error: 'Phiên đăng nhập Google không hợp lệ, vui lòng đăng nhập lại.' };
    if (p.email_verified === false || p.email_verified === 'false') return { error: 'Tài khoản Google chưa xác minh email.' };
    return { email: String(p.email).toLowerCase(), name: p.name || String(p.email).split('@')[0], source: 'Web' };
  }
  if (req.licenseId && req.email) {
    var email = String(req.email).toLowerCase();
    var data = sheet_().getDataRange().getValues();
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][0]).toLowerCase() === email && String(data[i][2]) === String(req.licenseId)) {
        if (String(data[i][9]) === 'Khoá') return { error: 'Tài khoản này đã bị khoá.' };
        return { email: email, name: String(data[i][1]) || email.split('@')[0], source: 'App' };
      }
    }
    return { error: 'Không tìm thấy bản quyền của tài khoản này.' };
  }
  return { error: 'Bạn cần đăng nhập Google để đánh giá.' };
}

function review_(req) {
  var who = reviewer_(req);
  if (who.error) return { ok: false, error: who.error };
  var stars = Math.round(Number(req.stars));
  if (!(stars >= 1 && stars <= 5)) return { ok: false, error: 'Hãy chọn từ 1 đến 5 sao.' };
  var text = String(req.text || '').replace(/\s+$/, '').slice(0, 1500);
  var idea = String(req.idea || '').replace(/\s+$/, '').slice(0, 3000);
  var now = new Date();
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = reviewSheet_();
    var data = sh.getDataRange().getValues();
    var values = [now, who.email, who.name, stars, text, idea, who.source, String(req.version || ''), 'Có'];
    for (var i = 1; i < data.length; i++) {
      if (String(data[i][1]).toLowerCase() === who.email) {
        values[8] = data[i][8] || 'Có'; // giữ nguyên lựa chọn ẩn/hiện của bạn
        sh.getRange(i + 1, 1, 1, values.length).setValues([values]);
        clearReviewCache_();
        return { ok: true, updated: true, review: { name: who.name, stars: stars, text: text } };
      }
    }
    sh.appendRow(values);
    clearReviewCache_();
    return { ok: true, updated: false, review: { name: who.name, stars: stars, text: text } };
  } finally {
    lock.releaseLock();
  }
}

/** Đánh giá công khai: chỉ tên, số sao, cảm nhận, ngày (không lộ email, không lộ góp ý riêng). Cột Hiển thị = "Ẩn" để ẩn. */
function listReviews_() {
  var cache = typeof CacheService !== 'undefined' ? CacheService.getScriptCache() : null;
  var hit = cache && cache.get('reviews');
  if (hit) return JSON.parse(hit);
  var data = reviewSheet_().getDataRange().getValues();
  var dist = [0, 0, 0, 0, 0];
  var sum = 0;
  var items = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    var stars = Number(r[3]);
    if (!(stars >= 1 && stars <= 5) || String(r[8]) === 'Ẩn') continue;
    dist[stars - 1]++;
    sum += stars;
    if (String(r[4]).trim()) items.push({ name: String(r[2]), stars: stars, text: String(r[4]), date: toIso_(r[0]), source: String(r[6]) });
  }
  items.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  var count = dist[0] + dist[1] + dist[2] + dist[3] + dist[4];
  var out = { ok: true, count: count, avg: count ? Math.round((sum / count) * 10) / 10 : 0, dist: dist, items: items.slice(0, 60) };
  if (cache) cache.put('reviews', JSON.stringify(out), 120);
  return out;
}

function clearReviewCache_() {
  if (typeof CacheService !== 'undefined') CacheService.getScriptCache().remove('reviews');
}

function reviewSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(REVIEW_SHEET);
  if (!sh) {
    sh = ss.insertSheet(REVIEW_SHEET);
    sh.appendRow(REVIEW_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, REVIEW_HEADERS.length).setFontWeight('bold');
  }
  return sh;
}

// ---------------- chung ----------------

function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  }
  return sh;
}

// Mã bản quyền dạng TMV-XXXX-XXXX-XXXX (không trùng)
function newId_(data) {
  var used = {};
  for (var i = 1; i < data.length; i++) used[data[i][2]] = true;
  var abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    var s = 'TMV';
    for (var g = 0; g < 3; g++) {
      s += '-';
      for (var k = 0; k < 4; k++) s += abc.charAt(Math.floor(Math.random() * abc.length));
    }
    if (!used[s]) return s;
  }
}

function decodeJwt_(t) {
  var part = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  while (part.length % 4) part += '=';
  return JSON.parse(Utilities.newBlob(Utilities.base64Decode(part)).getDataAsString('UTF-8'));
}

function toIso_(v) {
  return v instanceof Date ? v.toISOString() : String(v || '');
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
