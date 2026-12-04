'use strict';
// Kiểm tra lại ảnh nghi nhắm mắt bằng Google Gemini (tuỳ chọn, cần mạng + khoá API của người dùng).
// Chỉ gửi ảnh cắt nhỏ từng khuôn mặt (không gửi cả bức ảnh). Khoá lưu trong thư mục dữ liệu,
// mã hoá bằng safeStorage của hệ điều hành khi có thể, và không bao giờ gửi sang giao diện.
const fs = require('fs');
const path = require('path');

const API_BASE = 'https://generativelanguage.googleapis.com';
// Thử lần lượt: bí danh "flash mới nhất" của Google, rồi một tên cố định phòng khi bí danh bị đổi
const MODELS = ['gemini-flash-latest', 'gemini-2.5-flash'];
const ANSWERS = ['open', 'closed', 'unclear'];

const PROMPT = (n) =>
  `You are helping a wedding/event photographer cull photos. You get ${n} face crop(s) cut from ONE photo, in order.
For each face decide the state of the eyes at the moment the photo was taken:
- "closed": the eyes are shut or almost shut because of a blink (a photographer would reject the shot).
- "open": the eyes are open. Also answer "open" when the person is clearly looking down with visible lids by choice, or squinting while laughing/smiling but the eyes are still partly visible.
- "unclear": the eyes cannot be judged (face turned away, covered by hair, hands or sunglasses, too blurry, or not a real face).
Answer with a JSON array of exactly ${n} strings, one per face, in the same order.`;

function buildRequest(crops) {
  return {
    contents: [
      {
        role: 'user',
        parts: [
          { text: PROMPT(crops.length) },
          ...crops.map((c) => ({ inlineData: { mimeType: 'image/jpeg', data: Buffer.from(c).toString('base64') } })),
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: { type: 'ARRAY', items: { type: 'STRING', enum: ANSWERS } },
    },
  };
}

/** Đọc câu trả lời của Gemini -> mảng n phần tử 'open' | 'closed' | 'unclear' */
function parseAnswer(data, n) {
  const parts = (data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  const text = parts.map((p) => p.text || '').join('').trim();
  let arr;
  try {
    arr = JSON.parse(text.replace(/^```(json)?\s*|\s*```$/g, ''));
  } catch {
    throw new Error('Gemini trả lời không đúng định dạng.');
  }
  if (!Array.isArray(arr)) throw new Error('Gemini trả lời không đúng định dạng.');
  const out = [];
  for (let i = 0; i < n; i++) {
    const v = String(arr[i] || '').toLowerCase();
    out.push(ANSWERS.includes(v) ? v : 'unclear');
  }
  return out;
}

/** Lỗi từ API -> { code, error, retryMs } với code: key | quota | daily | model | net | server */
function parseError(status, data) {
  const e = (data && data.error) || {};
  const msg = String(e.message || '');
  const details = Array.isArray(e.details) ? e.details : [];
  if (status === 400 && /api key|API_KEY/i.test(msg + JSON.stringify(details))) return { code: 'key', error: 'Khoá Gemini không hợp lệ. Kiểm tra lại khoá trong mục Gemini.' };
  if (status === 401 || status === 403) return { code: 'key', error: 'Khoá Gemini không có quyền dùng API này (' + (msg || status) + ').' };
  if (status === 404) return { code: 'model', error: 'Không tìm thấy mô hình Gemini.' };
  if (status === 429) {
    const daily = details.some((d) => Array.isArray(d.violations) && d.violations.some((v) => /PerDay/i.test(String(v.quotaId || ''))));
    const retry = details.find((d) => d.retryDelay);
    const retryMs = retry ? Math.ceil(parseFloat(retry.retryDelay) * 1000) : 30000;
    if (daily) return { code: 'daily', error: 'Đã hết lượt Gemini miễn phí hôm nay. Ngày mai dùng tiếp được.' };
    return { code: 'quota', error: 'Đang chạm giới hạn số lượt mỗi phút của Gemini.', retryMs };
  }
  return { code: 'server', error: 'Gemini báo lỗi ' + status + (msg ? ': ' + msg : '') };
}

async function call({ fetchFn, base, model, key, body }) {
  let res;
  try {
    res = await fetchFn(`${base}/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
    });
  } catch {
    return { err: { code: 'net', error: 'Không kết nối được Gemini. Kiểm tra mạng.' } };
  }
  let data = null;
  try {
    data = JSON.parse(await res.text());
  } catch {
    /* thân không phải JSON */
  }
  if (!res.ok) return { err: parseError(res.status, data) };
  return { data };
}

/**
 * Hỏi Gemini về các khuôn mặt (JPEG) của MỘT bức ảnh.
 * Trả về { ok:true, eyes:[...], model } hoặc { ok:false, code, error, retryMs }.
 */
async function checkFaces({ key, crops, fetchFn, base = API_BASE, models = MODELS, state = {} }) {
  if (!key) return { ok: false, code: 'key', error: 'Chưa nhập khoá Gemini.' };
  if (!crops || !crops.length) return { ok: true, eyes: [], model: '' };
  const body = buildRequest(crops);
  // nhớ mô hình đã chạy được để lần sau gọi thẳng
  const order = state.model ? [state.model, ...models.filter((m) => m !== state.model)] : models;
  let last = null;
  for (const model of order) {
    const r = await call({ fetchFn, base, model, key, body });
    if (r.err) {
      last = r.err;
      if (r.err.code === 'model') continue;
      return { ok: false, ...r.err };
    }
    try {
      const eyes = parseAnswer(r.data, crops.length);
      state.model = model;
      return { ok: true, eyes, model };
    } catch (err) {
      return { ok: false, code: 'server', error: err.message };
    }
  }
  return { ok: false, ...(last || { code: 'model', error: 'Không tìm thấy mô hình Gemini.' }) };
}

/** Kiểm tra khoá bằng cách liệt kê mô hình (không tốn lượt tạo nội dung). */
async function testKey({ key, fetchFn, base = API_BASE }) {
  let res;
  try {
    res = await fetchFn(`${base}/v1beta/models?pageSize=1`, { headers: { 'x-goog-api-key': key } });
  } catch {
    return { ok: false, code: 'net', error: 'Không kết nối được Gemini. Kiểm tra mạng.' };
  }
  if (res.ok) return { ok: true };
  let data = null;
  try {
    data = JSON.parse(await res.text());
  } catch {
    /* bỏ qua */
  }
  const e = parseError(res.status, data);
  return { ok: false, ...(e.code === 'server' && res.status === 400 ? { code: 'key', error: 'Khoá Gemini không hợp lệ.' } : e) };
}

// ---- lưu khoá ----
class KeyStore {
  constructor(dir, safeStorage) {
    this.file = path.join(dir, 'gemini.json');
    this.safe = safeStorage;
  }
  _canEncrypt() {
    try {
      return !!(this.safe && this.safe.isEncryptionAvailable());
    } catch {
      return false;
    }
  }
  get() {
    try {
      const d = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (d.enc) return this.safe.decryptString(Buffer.from(d.enc, 'base64'));
      return d.key || '';
    } catch {
      return '';
    }
  }
  set(key) {
    key = String(key || '').trim();
    if (!key) {
      try {
        fs.unlinkSync(this.file);
      } catch {
        /* chưa có */
      }
      return;
    }
    const d = this._canEncrypt() ? { enc: this.safe.encryptString(key).toString('base64') } : { key };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(d), { mode: 0o600 });
  }
  status() {
    const k = this.get();
    return { hasKey: !!k, hint: k ? '…' + k.slice(-4) : '' };
  }
}

module.exports = { API_BASE, MODELS, PROMPT, buildRequest, parseAnswer, parseError, checkFaces, testKey, KeyStore };
