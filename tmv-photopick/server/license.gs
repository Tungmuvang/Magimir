/**
 * TMV PhotoPick — máy chủ bản quyền (Google Apps Script gắn với một Google Sheet).
 *
 * Cài đặt: xem tmv-photopick/server/HUONG_DAN_DANG_NHAP_GOOGLE.md
 *  - Script properties: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
 *  - Deploy > New deployment > Web app: Execute as "Me", Who has access "Anyone"
 *
 * App gửi: { action:'register', code, verifier, redirectUri, version, platform, machine }
 * Trả về:  { ok:true, license:{ id, email, name, issuedAt, firstTime, picture } } hoặc { ok:false, error }
 */

var SHEET_NAME = 'Khách hàng';
var HEADERS = ['Email', 'Tên', 'Mã bản quyền', 'Ngày cấp', 'Lần đăng nhập gần nhất', 'Số lần đăng nhập', 'Phiên bản', 'Hệ điều hành', 'Mã máy', 'Trạng thái'];

function doGet() {
  return json_({ ok: true, service: 'TMV PhotoPick license' });
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (req.action === 'register') return json_(register_(req));
    return json_({ ok: false, error: 'Yêu cầu không hợp lệ.' });
  } catch (err) {
    return json_({ ok: false, error: 'Lỗi máy chủ: ' + (err && err.message ? err.message : err) });
  }
}

function register_(req) {
  if (!req.code || !req.verifier || !req.redirectUri) return { ok: false, error: 'Thiếu thông tin đăng nhập.' };
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/cb$/.test(req.redirectUri)) return { ok: false, error: 'Địa chỉ trả về không hợp lệ.' };

  var props = PropertiesService.getScriptProperties();
  var clientId = props.getProperty('GOOGLE_CLIENT_ID');
  var secret = props.getProperty('GOOGLE_CLIENT_SECRET');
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
