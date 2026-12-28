'use strict';
// Phát video qua giao thức rc://media: trả từng đoạn theo header Range để tua được.
const fs = require('fs');
const { Readable } = require('stream');
const { extOf } = require('./formats');

const VIDEO_MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime' };
/** Đọc một đoạn file theo header Range ("bytes=start-end"). */
function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start;
  let end;
  if (m[1] === '') {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(size - 1, Number(m[2]));
  }
  if (start > end || start >= size) return { invalid: true };
  return { start, end };
}
async function serveRange(file, rangeHeader) {
  const st = await fs.promises.stat(file);
  const type = VIDEO_MIME[extOf(file)] || 'application/octet-stream';
  const base = { 'content-type': type, 'accept-ranges': 'bytes', 'access-control-allow-origin': '*', 'cache-control': 'no-store' };
  const r = parseRange(rangeHeader, st.size);
  if (r && r.invalid) return new Response(null, { status: 416, headers: { ...base, 'content-range': `bytes */${st.size}` } });
  const start = r ? r.start : 0;
  const end = r ? r.end : st.size - 1;
  const stream = Readable.toWeb(fs.createReadStream(file, { start, end }));
  return new Response(stream, {
    status: r ? 206 : 200,
    headers: { ...base, 'content-length': String(end - start + 1), ...(r ? { 'content-range': `bytes ${start}-${end}/${st.size}` } : {}) },
  });
}

module.exports = { parseRange, serveRange, VIDEO_MIME };
