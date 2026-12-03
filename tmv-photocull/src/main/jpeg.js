'use strict';
// Tiện ích JPEG nhỏ gọn, không phụ thuộc thư viện ngoài.
//
// Ảnh preview nhúng trong file RAW thường KHÔNG mang thông tin xoay (Orientation)
// -> ảnh dọc sẽ hiển thị nằm ngang. Ta bỏ segment EXIF (APP1) cũ của preview và chèn
// một segment EXIF tối giản chứa đúng Orientation của file RAW. Khi đó Chromium tự
// xoay ảnh đúng chiều cả trong <img> lẫn createImageBitmap().

function isJpeg(buf) {
  return buf && buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8;
}

function buildOrientationApp1(orientation) {
  const tiff = Buffer.alloc(8 + 2 + 12 + 4);
  tiff.write('MM', 0, 'ascii');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4); // offset IFD0
  tiff.writeUInt16BE(1, 8); // 1 entry
  tiff.writeUInt16BE(0x0112, 10); // Orientation
  tiff.writeUInt16BE(3, 12); // SHORT
  tiff.writeUInt32BE(1, 14); // count
  tiff.writeUInt16BE(orientation, 18); // value (left-justified)
  tiff.writeUInt16BE(0, 20);
  tiff.writeUInt32BE(0, 22); // next IFD
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
  const header = Buffer.alloc(4);
  header[0] = 0xff;
  header[1] = 0xe1;
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

/**
 * Trả về JPEG mới với Orientation = `orientation` (1..8).
 * Mọi segment APP1 (EXIF/XMP) của ảnh preview bị loại bỏ.
 */
function setJpegOrientation(buf, orientation) {
  if (!isJpeg(buf)) return buf;
  const o = Number(orientation);
  const parts = [buf.subarray(0, 2)];
  if (o >= 1 && o <= 8) parts.push(buildOrientationApp1(o));
  let pos = 2;
  while (pos + 4 <= buf.length) {
    if (buf[pos] !== 0xff) break; // dữ liệu lạ -> giữ nguyên phần còn lại
    const marker = buf[pos + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0xff) {
      // marker không có độ dài
      if (marker === 0xff) { pos += 1; continue; }
      parts.push(buf.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }
    if (marker === 0xda) break; // Start Of Scan -> phần còn lại là dữ liệu ảnh
    const len = buf.readUInt16BE(pos + 2);
    const end = pos + 2 + len;
    if (end > buf.length) break;
    if (marker !== 0xe1) parts.push(buf.subarray(pos, end));
    pos = end;
  }
  parts.push(buf.subarray(pos));
  return Buffer.concat(parts);
}

/** Đọc Orientation trong EXIF của JPEG (trả về 1 nếu không có). */
function readJpegOrientation(buf) {
  if (!isJpeg(buf)) return 1;
  let pos = 2;
  while (pos + 4 <= buf.length && buf[pos] === 0xff) {
    const marker = buf[pos + 1];
    if (marker === 0xda) break;
    const len = buf.readUInt16BE(pos + 2);
    if (marker === 0xe1 && buf.toString('binary', pos + 4, pos + 10) === 'Exif\0\0') {
      const t = pos + 10;
      const le = buf.toString('ascii', t, t + 2) === 'II';
      const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
      const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
      const ifd = t + u32(t + 4);
      const n = u16(ifd);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12;
        if (u16(e) === 0x0112) return u16(e + 8);
      }
      return 1;
    }
    pos += 2 + len;
  }
  return 1;
}

module.exports = { setJpegOrientation, readJpegOrientation, isJpeg };
