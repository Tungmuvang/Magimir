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
const J = { 'content-type': 'application/json; charset=utf-8' };
async function api(request, u) {
  if (u.pathname === '/api/reviews' && request.method === 'GET') {
    try {
      const r = await fetch(LICENSE_URL + '?action=reviews', { redirect: 'follow', cf: { cacheTtl: 60 } });
      return new Response(await r.text(), { headers: { ...J, 'cache-control': 'public, max-age=60' } });
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: 'Không tải được đánh giá.' }), { status: 502, headers: J });
    }
  }
  if (u.pathname === '/api/review' && request.method === 'POST') {
    const text = await request.text();
    if (text.length > 8000) return new Response(JSON.stringify({ ok: false, error: 'Nội dung quá dài.' }), { status: 413, headers: J });
    try {
      const r = await fetch(LICENSE_URL, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: text, redirect: 'follow' });
      return new Response(await r.text(), { headers: { ...J, 'cache-control': 'no-store' } });
    } catch (e) {
      return new Response(JSON.stringify({ ok: false, error: 'Không kết nối được máy chủ.' }), { status: 502, headers: J });
    }
  }
  return new Response(JSON.stringify({ ok: false, error: 'Không tìm thấy.' }), { status: 404, headers: J });
}
export default {
  async fetch(request) {
    const u = new URL(request.url);
    if (u.pathname.startsWith('/api/')) return api(request, u);
    // tên miền cũ (gõ nhầm) -> tên miền mới
    if (u.hostname === 'photopic.tungmuvang.in') return Response.redirect('https://photopick.tungmuvang.in' + u.pathname + u.search, 301);
    let p = decodeURIComponent(u.pathname);
    if (p.endsWith('/')) p += 'index.html';
    // /huongdan -> /huongdan/index.html
    if (!F[p] && F[p + '/index.html']) p += '/index.html';
    if (!F[p]) p = '/index.html';
    return new Response(body(p), { headers: {
      'content-type': F[p][0],
      'cache-control': p.endsWith('.html') ? 'public, max-age=300' : 'public, max-age=604800',
      'x-content-type-options': 'nosniff'
    } });
  }
};
'''

out = sys.argv[1] if len(sys.argv) > 1 else '_worker.js'
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
PKG = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tmv-photopick', 'package.json')
license_url = json.load(open(PKG, encoding='utf-8'))['tmvAuth']['licenseUrl']
open(out, 'w', encoding='utf-8').write(JS % (json.dumps(files), json.dumps(license_url)))
print(out, len(files), 'files')
