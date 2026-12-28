#!/usr/bin/env python3
"""Đóng gói web/photopick thành một file _worker.js (nhúng HTML + ảnh) để đưa lên Cloudflare Pages.

Dùng: python3 web/build-worker.py out/_worker.js
Rồi gửi lên: POST /accounts/{id}/pages/projects/tmv-photopick/deployments
  với manifest={} , branch=main , và file _worker.js (type application/javascript+module).
"""
import base64, json, os, sys

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'photopick')
TYPES = {'.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.jpg': 'image/jpeg',
         '.png': 'image/png', '.json': 'application/json; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml'}

files = {}
for root, _, names in os.walk(SRC):
    for n in names:
        full = os.path.join(root, n)
        p = '/' + os.path.relpath(full, SRC).replace(os.sep, '/')
        files[p] = [TYPES.get(os.path.splitext(n)[1].lower(), 'application/octet-stream'),
                    base64.b64encode(open(full, 'rb').read()).decode()]

JS = '''// TMV PhotoPick website: toàn bộ file nhúng trong worker
const F = %s;
const cache = {};
function body(p) {
  if (!cache[p]) { const b = atob(F[p][1]); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); cache[p] = u; }
  return cache[p];
}
// Máy chủ bản quyền + đánh giá (Google Apps Script), cùng địa chỉ với tmvAuth.licenseUrl của app
const LICENSE_URL = %s;
const UPDATE_REPO = %s;
const J = { 'content-type': 'application/json; charset=utf-8' };
async function api(request, u) {
  if (u.pathname === '/api/reviews' && request.method === 'GET') {
    try {
      const r = await fetch(LICENSE_URL + '?action=reviews', { redirect: 'follow' });
      return new Response(await r.text(), { headers: { ...J, 'cache-control': 'no-store' } });
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: 'Không tải được đánh giá.' }), { status: 502, headers: J });
    }
  }
  // gửi đánh giá (/api/review) và quản trị thông báo (/api/admin): chuyển nguyên yêu cầu tới Apps Script
  if ((u.pathname === '/api/review' || u.pathname === '/api/admin') && request.method === 'POST') {
    const text = await request.text();
    if (text.length > 12000) return new Response(JSON.stringify({ ok: false, error: 'Nội dung quá dài.' }), { status: 413, headers: J });
    try {
      const r = await fetch(LICENSE_URL, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: text, redirect: 'follow' });
      const out = await r.text();
      // admin vừa sửa thông báo: bỏ bản lưu tạm để app nhận ngay
      if (u.pathname === '/api/admin' && typeof caches !== 'undefined') await caches.default.delete(NOTICE_KEY);
      return new Response(out, { headers: { ...J, 'cache-control': 'no-store' } });
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: 'Không kết nối được máy chủ.' }), { status: 502, headers: J });
    }
  }
  // báo lỗi từ app và từ trang /baoloi: có ảnh nên cho tối đa 9 MB; mỗi IP tối đa 12 lần / giờ
  if (u.pathname === '/api/bug' && request.method === 'POST') {
    const text = await request.text();
    if (text.length > 9 * 1024 * 1024) return new Response(JSON.stringify({ ok: false, error: 'Ảnh đính kèm quá lớn.' }), { status: 413, headers: J });
    let req;
    try { req = JSON.parse(text); } catch (e) { req = null; }
    if (!req || req.action !== 'bug') return new Response(JSON.stringify({ ok: false, error: 'Yêu cầu không hợp lệ.' }), { status: 400, headers: J });
    if (req.website) return new Response(JSON.stringify({ ok: true, id: 'BL-0' }), { headers: J }); // ô bẫy chống spam
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const ip = request.headers.get('cf-connecting-ip') || 'x';
    const rk = 'https://photopick.tungmuvang.in/__rl/bug/' + encodeURIComponent(ip) + '/' + Math.floor(Date.now() / 3600000);
    const hit = cache ? await cache.match(rk) : null;
    const n = hit ? Number(await hit.text()) || 0 : 0;
    if (n >= 12) return new Response(JSON.stringify({ ok: false, error: 'Bạn đã gửi nhiều báo lỗi trong 1 giờ qua, vui lòng thử lại sau.' }), { status: 429, headers: J });
    if (cache) await cache.put(rk, new Response(String(n + 1), { headers: { 'cache-control': 'max-age=3600' } }));
    try {
      const r = await fetch(LICENSE_URL, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: text, redirect: 'follow' });
      const out = await r.text();
      let j;
      try { j = JSON.parse(out); } catch (e) { return new Response(JSON.stringify({ ok: false, error: 'Máy chủ báo lỗi chưa sẵn sàng (cần cập nhật Apps Script).' }), { status: 502, headers: J }); }
      // Apps Script bản cũ chưa có phần báo lỗi: trả câu dễ hiểu thay cho "Yêu cầu không hợp lệ."
      if (j && j.ok === false && j.error === 'Yêu cầu không hợp lệ.') return new Response(JSON.stringify({ ok: false, error: 'Máy chủ báo lỗi chưa được cập nhật. Bạn nhắn Tùng Mũ Vàng qua Facebook giúp mình nhé.' }), { status: 503, headers: J });
      return new Response(out, { headers: { ...J, 'cache-control': 'no-store' } });
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: 'Không kết nối được máy chủ.' }), { status: 502, headers: J });
    }
  }
  if (u.pathname === '/api/releases' && request.method === 'GET') return releases();
  return new Response(JSON.stringify({ ok: false, error: 'Không tìm thấy.' }), { status: 404, headers: J });
}
// Thông báo cho app (/thongbao.json): lấy từ sheet "Thông báo" (trang /admin), lưu tạm 2 phút.
// Máy chủ lỗi thì trả bản đã lưu, không có thì trả file thongbao.json nhúng sẵn.
const NOTICE_KEY = 'https://photopick.tungmuvang.in/__cache/notices';
async function notices() {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const hit = cache ? await cache.match(NOTICE_KEY) : null;
  const at = hit ? Number(hit.headers.get('x-at') || 0) : 0;
  const out = (text) => new Response(text, { headers: { ...J, 'cache-control': 'no-cache' } });
  if (hit && Date.now() - at < 2 * 60 * 1000) return out(await hit.text());
  try {
    const r = await fetch(LICENSE_URL + '?action=notices', { redirect: 'follow' });
    const data = r.ok ? await r.json() : null;
    if (data && Array.isArray(data.notices)) {
      const text = JSON.stringify({ notices: data.notices });
      if (cache) await cache.put(NOTICE_KEY, new Response(text, { headers: { ...J, 'x-at': String(Date.now()), 'cache-control': 'public, max-age=2592000' } }));
      return out(text);
    }
  } catch (e) {}
  if (hit) return out(await hit.text());
  return out(new TextDecoder().decode(body('/thongbao.json')));
}

// Bản sao danh sách phát hành trên GitHub cho app kiểm tra cập nhật.
// GitHub giới hạn 60 lượt/giờ cho mỗi IP: worker chỉ hỏi GitHub 10 phút/lần, GitHub lỗi thì trả bản đã lưu.
const REL_KEY = 'https://photopick.tungmuvang.in/__cache/releases';
const REL_FRESH_MS = 10 * 60 * 1000;
async function releases() {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const hit = cache ? await cache.match(REL_KEY) : null;
  const at = hit ? Number(hit.headers.get('x-at') || 0) : 0;
  const out = (text) => new Response(text, { headers: { ...J, 'cache-control': 'public, max-age=300' } });
  if (hit && Date.now() - at < REL_FRESH_MS) return out(await hit.text());
  try {
    const r = await fetch('https://api.github.com/repos/' + UPDATE_REPO + '/releases?per_page=30', {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'TMV-PhotoPick-Website' },
    });
    if (r.ok) {
      const list = (await r.json()).map((x) => ({
        tag_name: x.tag_name, name: x.name, draft: x.draft, prerelease: x.prerelease, html_url: x.html_url,
        published_at: x.published_at, body: x.body,
        assets: (x.assets || []).map((a) => ({ name: a.name, browser_download_url: a.browser_download_url, size: a.size, digest: a.digest })),
      }));
      const text = JSON.stringify(list);
      if (cache) await cache.put(REL_KEY, new Response(text, { headers: { ...J, 'x-at': String(Date.now()), 'cache-control': 'public, max-age=2592000' } }));
      return out(text);
    }
  } catch (e) {}
  if (hit) return out(await hit.text());
  return new Response(JSON.stringify({ ok: false, error: 'GitHub không trả lời.' }), { status: 502, headers: J });
}
export default {
  async fetch(request) {
    const u = new URL(request.url);
    if (u.pathname.startsWith('/api/')) return api(request, u);
    if (u.pathname === '/thongbao.json') return notices();
    // tên miền cũ (gõ nhầm) -> tên miền mới
    if (u.hostname === 'photopic.tungmuvang.in') return Response.redirect('https://photopick.tungmuvang.in' + u.pathname + u.search, 301);
    let p = decodeURIComponent(u.pathname);
    if (p.endsWith('/')) p += 'index.html';
    // /huongdan -> /huongdan/index.html
    if (!F[p] && F[p + '/index.html']) p += '/index.html';
    if (!F[p]) p = '/index.html';
    return new Response(body(p), { headers: {
      'content-type': F[p][0],
      'cache-control': p.endsWith('.html') ? 'public, max-age=300' : p.endsWith('.json') ? 'no-cache' : 'public, max-age=604800',
      'x-content-type-options': 'nosniff'
    } });
  }
};
'''

out = sys.argv[1] if len(sys.argv) > 1 else '_worker.js'
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
PKG = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tmv-photopick', 'package.json')
pkg = json.load(open(PKG, encoding='utf-8'))
open(out, 'w', encoding='utf-8').write(JS % (json.dumps(files), json.dumps(pkg['tmvAuth']['licenseUrl']), json.dumps(pkg['tmvUpdateRepo'])))
print(out, len(files), 'files')
