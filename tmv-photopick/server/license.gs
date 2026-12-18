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
 *           { action:'admin', op:'list'|'save'|'delete', idToken, notice }            (trang quản trị /admin)
 *           { action:'bug', text, contact, images:[{name,type,data(base64)}], version, platform, os, info,
 *             licenseId+email (app đã đăng nhập) | idToken (web đã đăng nhập) | không có (khách) }   (báo lỗi)
 *           { action:'admin', op:'bugs'|'bugSave'|'bugDelete'|'bugImage', idToken, ... }  (quản lý báo lỗi /admin)
 *
 * Báo lỗi lưu ở tab "Báo lỗi", ảnh lưu trong thư mục Google Drive "TMV PhotoPick - Báo lỗi", email báo về ADMIN_EMAILS.
 * Lần đầu cập nhật: chọn hàm caiDatBaoLoi > Run > cho phép quyền Drive + Gmail, rồi Deploy bản mới.
 * GET ?action=reviews  -> danh sách đánh giá công khai + điểm trung bình
 * GET ?action=notices  -> thông báo đang bật (app đọc qua photopick.tungmuvang.in/thongbao.json)
 */

var CONFIG = {
  GOOGLE_CLIENT_ID: '556488568587-e5jt0lks1eenf9dculkfickqojudl7ql.apps.googleusercontent.com', // OAuth client loại Desktop (app)
  GOOGLE_CLIENT_SECRET: '', // mã bí mật của client Desktop (để trống thì đọc Script properties)
  ADMIN_EMAILS: 'tungmuvang@gmail.com', // email được vào trang quản trị (nhiều email: cách nhau dấu phẩy)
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
  if (action === 'notices') return json_({ notices: activeNotices_() });
  return json_({ ok: true, service: 'TMV PhotoPick license' });
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (req.action === 'register') return json_(register_(req));
    if (req.action === 'review') return json_(review_(req));
    if (req.action === 'admin') return json_(admin_(req));
    if (req.action === 'bug') return json_(bug_(req));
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

// ---------------- Thông báo (quản trị trên web) ----------------

var NOTICE_SHEET = 'Thông báo';
var NOTICE_FIELDS = ['id', 'title', 'body', 'buttonText', 'buttonUrl', 'from', 'until', 'minVersion', 'maxVersion', 'platforms', 'active', 'updatedAt'];
var NOTICE_HEADERS = ['Mã', 'Tiêu đề', 'Nội dung', 'Chữ trên nút', 'Link nút', 'Từ ngày', 'Đến ngày', 'Từ bản', 'Đến bản', 'Hệ điều hành', 'Đang bật', 'Sửa lúc'];

function noticeSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(NOTICE_SHEET);
  if (!sh) {
    sh = ss.insertSheet(NOTICE_SHEET);
    sh.appendRow(NOTICE_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, NOTICE_HEADERS.length).setFontWeight('bold');
  }
  return sh;
}

function day_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
  var s = String(v || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function readNotices_() {
  var data = noticeSheet_().getDataRange().getValues();
  var out = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    if (!String(r[0]).trim()) continue;
    out.push({
      id: String(r[0]), title: String(r[1]), body: String(r[2]), buttonText: String(r[3]), buttonUrl: String(r[4]),
      from: day_(r[5]), until: day_(r[6]), minVersion: String(r[7]), maxVersion: String(r[8]),
      platforms: String(r[9]), active: r[10] === true || String(r[10]) === 'Có' || String(r[10]).toUpperCase() === 'TRUE',
      updatedAt: toIso_(r[11]), row: i + 1,
    });
  }
  return out;
}

/** Thông báo đang bật, đúng định dạng app đọc (xem src/main/notices.js). */
function activeNotices_() {
  return readNotices_().filter(function (n) { return n.active && n.title; }).reverse().map(function (n) {
    var o = { id: n.id, title: n.title, body: n.body };
    if (n.buttonUrl) o.button = { text: n.buttonText || 'Xem ngay', url: n.buttonUrl };
    if (n.from) o.from = n.from;
    if (n.until) o.until = n.until;
    if (n.minVersion) o.minVersion = n.minVersion;
    if (n.maxVersion) o.maxVersion = n.maxVersion;
    if (n.platforms) o.platforms = n.platforms.split(',').map(function (s) { return s.trim(); }).filter(String);
    return o;
  });
}

/** Người gọi có phải quản trị không (Google ID token từ trang web, email nằm trong ADMIN_EMAILS). */
function adminWho_(req) {
  if (!req.idToken) return { error: 'Cần đăng nhập Google.' };
  var who = reviewer_({ idToken: req.idToken });
  if (who.error) return who;
  var admins = String(prop_('ADMIN_EMAILS')).toLowerCase().split(',').map(function (s) { return s.trim(); });
  if (admins.indexOf(who.email) < 0) return { error: 'Tài khoản ' + who.email + ' không có quyền quản trị.' };
  return who;
}

function admin_(req) {
  var who = adminWho_(req);
  if (who.error) return { ok: false, error: who.error, denied: true };
  if (req.op === 'list') return { ok: true, email: who.email, notices: readNotices_() };
  if (req.op === 'bugs' || req.op === 'bugSave' || req.op === 'bugDelete' || req.op === 'bugImage') return bugAdmin_(req, who);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = noticeSheet_();
    var list = readNotices_();
    if (req.op === 'delete') {
      for (var i = 0; i < list.length; i++) if (list[i].id === req.id) { sh.deleteRow(list[i].row); return { ok: true }; }
      return { ok: false, error: 'Không tìm thấy thông báo.' };
    }
    if (req.op === 'save') {
      var n = req.notice || {};
      var title = String(n.title || '').trim().slice(0, 200);
      if (!title) return { ok: false, error: 'Chưa có tiêu đề.' };
      var url = String(n.buttonUrl || '').trim();
      if (url && !/^https:\/\//.test(url)) return { ok: false, error: 'Link nút phải bắt đầu bằng https://' };
      var id = String(n.id || '').trim() || Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyyMMdd-HHmmss');
      var row = [id, title, String(n.body || '').slice(0, 4000), String(n.buttonText || '').slice(0, 60), url,
        day_(n.from), day_(n.until), String(n.minVersion || '').trim(), String(n.maxVersion || '').trim(),
        String(n.platforms || '').trim(), n.active ? 'Có' : 'Không', new Date()];
      // ngày dạng chữ (không để Sheet tự đổi thành ngày giờ)
      for (var j = 0; j < list.length; j++) {
        if (list[j].id === id) {
          sh.getRange(list[j].row, 1, 1, row.length).setNumberFormat('@').setValues([row]);
          return { ok: true, id: id };
        }
      }
      sh.appendRow(row);
      return { ok: true, id: id };
    }
    return { ok: false, error: 'Yêu cầu không hợp lệ.' };
  } finally {
    lock.releaseLock();
  }
}

// ---------------- Báo lỗi ----------------

var BUG_SHEET = 'Báo lỗi';
var BUG_HEADERS = ['Mã', 'Thời gian', 'Email', 'Tên', 'Liên hệ', 'Nguồn', 'Phiên bản', 'Hệ điều hành', 'Mô tả lỗi', 'Ảnh', 'Thông tin máy', 'Trạng thái', 'Ghi chú của admin'];
var BUG_STATUS = ['Mới', 'Đang xử lý', 'Đã sửa', 'Không sửa'];
var BUG_FOLDER = 'TMV PhotoPick - Báo lỗi';
var BUG_MAX_IMAGES = 3;
var BUG_MAX_IMAGE_B64 = 3500000; // ~2,6 MB mỗi ảnh (app và web đã nén trước khi gửi)

/** Chạy tay MỘT LẦN trong trình soạn Apps Script để cấp quyền Drive + Gmail và tạo tab, thư mục. */
function caiDatBaoLoi() {
  bugSheet_();
  bugFolder_();
  Logger.log('Xong: tab "' + BUG_SHEET + '" và thư mục Drive "' + BUG_FOLDER + '" đã sẵn sàng. Email báo lỗi gửi tới: ' + prop_('ADMIN_EMAILS'));
  MailApp.getRemainingDailyQuota();
}

function bugSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(BUG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(BUG_SHEET);
    sh.appendRow(BUG_HEADERS);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, BUG_HEADERS.length).setFontWeight('bold');
    sh.setColumnWidth(9, 420);
    var rule = SpreadsheetApp.newDataValidation().requireValueInList(BUG_STATUS, true).build();
    sh.getRange(2, 12, 2000, 1).setDataValidation(rule);
  }
  return sh;
}

function bugFolder_() {
  var it = DriveApp.getFoldersByName(BUG_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(BUG_FOLDER);
}

/** Người gửi báo lỗi: đã đăng nhập (app hoặc web) thì lấy email, không thì là khách. */
function bugReporter_(req) {
  if (req.idToken || (req.licenseId && req.email)) {
    var who = reviewer_(req);
    if (!who.error) return who;
  }
  return { email: '', name: 'Khách', source: req.source === 'Web' ? 'Web' : 'App' };
}

function bug_(req) {
  var text = String(req.text || '').replace(/\s+$/, '').slice(0, 5000);
  if (text.replace(/\s/g, '').length < 10) return { ok: false, error: 'Hãy mô tả lỗi rõ hơn (ít nhất 10 ký tự).' };
  var who = bugReporter_(req);
  var contact = String(req.contact || '').trim().slice(0, 200);
  // chống gửi dồn: mỗi người (email hoặc mã máy / liên hệ) tối đa 10 báo lỗi mỗi giờ
  var cache = CacheService.getScriptCache();
  var rk = 'bug:' + (who.email || String(req.machine || contact || 'khach')).toLowerCase().slice(0, 120);
  var n = Number(cache.get(rk) || 0);
  if (n >= 10) return { ok: false, error: 'Bạn đã gửi nhiều báo lỗi trong 1 giờ qua, vui lòng thử lại sau.' };
  cache.put(rk, String(n + 1), 3600);

  var id = 'BL-' + Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyMMdd-HHmmss') + '-' + Math.floor(Math.random() * 90 + 10);
  var links = [];
  var imgs = Array.isArray(req.images) ? req.images.slice(0, BUG_MAX_IMAGES) : [];
  if (imgs.length) {
    var folder = bugFolder_();
    for (var i = 0; i < imgs.length; i++) {
      var im = imgs[i] || {};
      var data = String(im.data || '').replace(/^data:[^,]*,/, '');
      if (!data || data.length > BUG_MAX_IMAGE_B64) continue;
      var type = /^image\/(jpeg|png|webp)$/.test(im.type) ? im.type : 'image/jpeg';
      var ext = type === 'image/png' ? '.png' : type === 'image/webp' ? '.webp' : '.jpg';
      try {
        var blob = Utilities.newBlob(Utilities.base64Decode(data), type, id + '-' + (i + 1) + ext);
        var file = folder.createFile(blob);
        file.setDescription(String(im.name || '').slice(0, 200));
        links.push(file.getUrl());
      } catch (err) {
        /* ảnh hỏng: bỏ qua, vẫn lưu báo lỗi */
      }
    }
  }
  var os = String(req.os || req.platform || '').slice(0, 120);
  var info = req.info ? String(typeof req.info === 'string' ? req.info : JSON.stringify(req.info)).slice(0, 2000) : '';
  var row = [id, new Date(), who.email, who.name, contact, who.source, String(req.version || '').slice(0, 80), os, text, links.join('\n'), info, 'Mới', ''];
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    bugSheet_().appendRow(row);
  } finally {
    lock.releaseLock();
  }
  try {
    var admins = String(prop_('ADMIN_EMAILS')).split(',').map(function (s) { return s.trim(); }).filter(String);
    if (admins.length) {
      MailApp.sendEmail({
        to: admins.join(','),
        subject: '[PhotoPick] Báo lỗi ' + id + ' · ' + (who.email || contact || 'Khách') + ' · ' + who.source,
        body: text + '\n\n— Người gửi: ' + (who.name || '') + ' ' + (who.email || '') + (contact ? '\n— Liên hệ: ' + contact : '') +
          '\n— Phiên bản: ' + row[6] + ' · ' + os + (links.length ? '\n— Ảnh:\n' + links.join('\n') : '') +
          '\n\nXem và cập nhật trạng thái: https://photopick.tungmuvang.in/admin',
      });
    }
  } catch (err) {
    /* chưa cấp quyền Gmail hoặc hết hạn mức: bỏ qua */
  }
  return { ok: true, id: id, images: links.length };
}

function readBugs_() {
  var data = bugSheet_().getDataRange().getValues();
  var out = [];
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    if (!String(r[0]).trim()) continue;
    var imgs = String(r[9] || '').split(/\s+/).filter(String).map(function (u) {
      var m = u.match(/\/d\/([A-Za-z0-9_-]+)/) || u.match(/[?&]id=([A-Za-z0-9_-]+)/);
      return { url: u, id: m ? m[1] : '' };
    });
    out.push({ id: String(r[0]), at: toIso_(r[1]), email: String(r[2]), name: String(r[3]), contact: String(r[4]), source: String(r[5]),
      version: String(r[6]), os: String(r[7]), text: String(r[8]), images: imgs, info: String(r[10]), status: String(r[11] || 'Mới'),
      note: String(r[12] || ''), row: i + 1 });
  }
  return out;
}

function bugAdmin_(req, who) {
  if (req.op === 'bugs') {
    var list = readBugs_().reverse().slice(0, 300);
    return { ok: true, email: who.email, bugs: list, statuses: BUG_STATUS };
  }
  if (req.op === 'bugImage') {
    // chỉ trả ảnh nằm trong thư mục báo lỗi
    var fid = String(req.fileId || '');
    if (!/^[A-Za-z0-9_-]{10,}$/.test(fid)) return { ok: false, error: 'Mã ảnh không hợp lệ.' };
    var file = DriveApp.getFileById(fid);
    var parents = file.getParents();
    var okFolder = false;
    while (parents.hasNext()) if (parents.next().getName() === BUG_FOLDER) okFolder = true;
    if (!okFolder) return { ok: false, error: 'Ảnh không thuộc thư mục báo lỗi.' };
    var b = file.getBlob();
    return { ok: true, type: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) };
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = bugSheet_();
    var bugs = readBugs_();
    for (var i = 0; i < bugs.length; i++) {
      if (bugs[i].id !== req.id) continue;
      if (req.op === 'bugDelete') {
        sh.deleteRow(bugs[i].row);
        return { ok: true };
      }
      var st = BUG_STATUS.indexOf(req.status) >= 0 ? req.status : bugs[i].status;
      sh.getRange(bugs[i].row, 12, 1, 2).setValues([[st, String(req.note || '').slice(0, 2000)]]);
      return { ok: true };
    }
    return { ok: false, error: 'Không tìm thấy báo lỗi ' + req.id };
  } finally {
    lock.releaseLock();
  }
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
