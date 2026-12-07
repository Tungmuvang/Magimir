'use strict';
// Thông báo từ Tùng Mũ Vàng: app đọc file thongbao.json trên trang web, hiện mỗi thông báo một lần cho mỗi người dùng.
//
// Định dạng web/photopick/thongbao.json:
// { "notices": [ {
//     "id": "2026-12-08-ten-ngan",            bắt buộc, không trùng; đổi id = gửi lại cho mọi người
//     "title": "Tiêu đề",                     bắt buộc
//     "body": "Nội dung, **in đậm**, - gạch đầu dòng",
//     "button": { "text": "Xem ngay", "url": "https://..." },   tuỳ chọn
//     "from": "2026-12-08", "until": "2026-12-31",                tuỳ chọn: chỉ hiện trong khoảng ngày này
//     "minVersion": "1.6.0", "maxVersion": "1.6.5",               tuỳ chọn: chỉ gửi cho các bản trong khoảng này
//     "platforms": ["win32", "darwin"]                            tuỳ chọn: chỉ Windows (win32) / chỉ Mac (darwin)
// } ] }

const { compareVersions } = require('./updater');

const NOTICE_URL = 'https://photopick.tungmuvang.in/thongbao.json';

function dayStart(s) {
  const t = Date.parse(String(s || '').slice(0, 10) + 'T00:00:00');
  return Number.isNaN(t) ? null : t;
}

/** Thông báo đầu tiên chưa xem và đúng đối tượng; không có thì null. */
function pickNotice(data, { version, platform, seen = [], now = Date.now() }) {
  const list = (data && Array.isArray(data.notices) && data.notices) || [];
  for (const n of list) {
    if (!n || typeof n.id !== 'string' || !n.id || !n.title) continue;
    if (seen.includes(n.id)) continue;
    const from = n.from ? dayStart(n.from) : null;
    const until = n.until ? dayStart(n.until) : null;
    if (from != null && now < from) continue;
    if (until != null && now >= until + 24 * 3600 * 1000) continue; // hết ngày "until"
    if (n.minVersion && compareVersions(version, n.minVersion) < 0) continue;
    if (n.maxVersion && compareVersions(version, n.maxVersion) > 0) continue;
    if (Array.isArray(n.platforms) && n.platforms.length && !n.platforms.includes(platform)) continue;
    const button = n.button && typeof n.button.url === 'string' && /^https:\/\//.test(n.button.url) ? { text: String(n.button.text || 'Xem ngay'), url: n.button.url } : null;
    return { id: n.id, title: String(n.title).slice(0, 200), body: String(n.body || '').slice(0, 4000), button };
  }
  return null;
}

async function fetchNotice({ fetchFn, version, platform, seen, url = NOTICE_URL }) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), 10000);
  try {
    const res = await fetchFn(url + '?t=' + Date.now(), { headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined });
    if (!res.ok) return null;
    return pickNotice(await res.json(), { version, platform, seen });
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

module.exports = { pickNotice, fetchNotice, NOTICE_URL };
