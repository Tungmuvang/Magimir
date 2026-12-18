'use strict';
// Báo lỗi: gửi mô tả + ảnh (đã nén ở giao diện) tới trang web, trang web chuyển tiếp tới Apps Script
// (lưu vào tab "Báo lỗi" của Google Sheet, ảnh vào Google Drive, email báo cho admin).

const BUG_URL = 'https://photopick.tungmuvang.in/api/bug';
const MAX_IMAGES = 3;
const MAX_IMAGE_B64 = 3500000; // khớp BUG_MAX_IMAGE_B64 trong server/license.gs
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Kiểm tra và dựng nội dung gửi đi. Trả về { error } nếu không hợp lệ. */
function buildPayload(report, { license, version, platform, os, info, machine } = {}) {
  const text = String((report && report.text) || '').replace(/\s+$/, '').slice(0, 5000);
  if (text.replace(/\s/g, '').length < 10) return { error: 'Hãy mô tả lỗi rõ hơn (ít nhất 10 ký tự).' };
  const images = [];
  for (const im of (report && Array.isArray(report.images) ? report.images : []).slice(0, MAX_IMAGES)) {
    const data = String((im && im.data) || '').replace(/^data:[^,]*,/, '');
    if (!data || !/^[A-Za-z0-9+/=]+$/.test(data)) continue;
    if (data.length > MAX_IMAGE_B64) return { error: `Ảnh "${(im && im.name) || ''}" quá lớn.` };
    images.push({ name: String(im.name || '').slice(0, 120), type: IMAGE_TYPES.has(im.type) ? im.type : 'image/jpeg', data });
  }
  const payload = {
    action: 'bug',
    source: 'App',
    text,
    contact: String((report && report.contact) || '').trim().slice(0, 200),
    images,
    version: String(version || ''),
    platform: String(platform || ''),
    os: String(os || ''),
    machine: String(machine || '').slice(0, 64),
  };
  if (report && report.includeInfo !== false && info) payload.info = info;
  if (license && license.id && license.email) {
    payload.licenseId = license.id;
    payload.email = license.email;
  }
  return { payload };
}

async function submit({ fetchFn, payload, url = BUG_URL }) {
  let res;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, error: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.' };
  }
  try {
    const data = JSON.parse(await res.text());
    return data.ok ? { ok: true, id: data.id || '' } : { ok: false, error: data.error || 'Không gửi được báo lỗi.' };
  } catch {
    return { ok: false, error: 'Máy chủ trả lời không hợp lệ (HTTP ' + res.status + ').' };
  }
}

module.exports = { BUG_URL, MAX_IMAGES, MAX_IMAGE_B64, buildPayload, submit };
