'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { isBrowserDecodable } = require('./formats');
const { setJpegOrientation } = require('./jpeg');

/**
 * Cung cấp ảnh preview cỡ lớn cho file RAW / TIFF / HEIC: trích ảnh JPEG nhúng sẵn
 * (nhanh hơn rất nhiều so với giải mã RAW), có cache LRU trong RAM.
 * Đồng thời quản lý cache thumbnail trên đĩa.
 */
class PreviewService {
  constructor({ meta, cacheDir, nativeImage }) {
    this.meta = meta;
    this.nativeImage = nativeImage;
    this.cacheDir = cacheDir;
    this.thumbDir = path.join(cacheDir, 'thumbs');
    fs.mkdirSync(this.thumbDir, { recursive: true });
    this.lru = new Map();
    this.maxEntries = 48;
    this.inflight = new Map();
  }

  thumbKey(file, mtimeMs, size) {
    // mtime làm tròn giây: exiftool -P chỉ giữ độ chính xác tới giây.
    // Thêm dung lượng: file đang chép dở (Windows giữ nguyên giờ sửa của file gốc) không dùng nhầm thumbnail cũ.
    const s = size == null ? '' : `|${size}`;
    return crypto.createHash('sha1').update(`${file}|${Math.floor((mtimeMs || 0) / 1000)}${s}`).digest('hex');
  }

  thumbPath(key) {
    if (!/^[a-f0-9]{40}$/.test(key)) throw new Error('bad key');
    return path.join(this.thumbDir, key.slice(0, 2), key + '.jpg');
  }

  hasThumb(key) {
    return fs.existsSync(this.thumbPath(key));
  }

  async saveThumb(key, buf) {
    const p = this.thumbPath(key);
    await fs.promises.mkdir(path.dirname(p), { recursive: true });
    await fs.promises.writeFile(p, buf);
  }

  /** Xoá bớt thumbnail cũ nếu cache vượt quá giới hạn (mặc định 2 GB). */
  async prune(maxBytes = 2 * 1024 ** 3) {
    const files = [];
    let total = 0;
    for (const sub of await fs.promises.readdir(this.thumbDir).catch(() => [])) {
      const d = path.join(this.thumbDir, sub);
      for (const f of await fs.promises.readdir(d).catch(() => [])) {
        const p = path.join(d, f);
        const st = await fs.promises.stat(p).catch(() => null);
        if (st) {
          files.push({ p, size: st.size, t: st.atimeMs || st.mtimeMs });
          total += st.size;
        }
      }
    }
    if (total <= maxBytes) return { total, removed: 0 };
    files.sort((a, b) => a.t - b.t);
    let removed = 0;
    for (const f of files) {
      if (total <= maxBytes * 0.8) break;
      await fs.promises.unlink(f.p).catch(() => {});
      total -= f.size;
      removed++;
    }
    return { total, removed };
  }

  async clearThumbs() {
    await fs.promises.rm(this.thumbDir, { recursive: true, force: true });
    fs.mkdirSync(this.thumbDir, { recursive: true });
  }

  /** null => trình duyệt tự đọc file gốc được. Ngược lại trả về Buffer JPEG. */
  async getPreview(file) {
    if (isBrowserDecodable(file)) return null;
    if (this.lru.has(file)) {
      const b = this.lru.get(file);
      this.lru.delete(file);
      this.lru.set(file, b);
      return b;
    }
    if (this.inflight.has(file)) return this.inflight.get(file);
    const job = this._extract(file).finally(() => this.inflight.delete(file));
    this.inflight.set(file, job);
    const buf = await job;
    this.lru.set(file, buf);
    while (this.lru.size > this.maxEntries) this.lru.delete(this.lru.keys().next().value);
    return buf;
  }

  async _extract(file) {
    const info = await this.meta.read(file);
    if (info.previewTag) {
      try {
        const raw = await this.meta.extractPreview(file, info.previewTag);
        return setJpegOrientation(raw, info.orientation || 1);
      } catch {
        /* thử cách khác bên dưới */
      }
    }
    // Dự phòng: dùng bộ giải mã của hệ điều hành (macOS/Windows đọc được TIFF, HEIC...)
    const ni = this.nativeImage;
    if (ni) {
      let img = ni.createFromPath(file);
      if (img.isEmpty() && typeof ni.createThumbnailFromPath === 'function' && process.platform !== 'linux') {
        img = await ni.createThumbnailFromPath(file, { width: 2048, height: 2048 }).catch(() => img);
      }
      if (!img.isEmpty()) return img.toJPEG(90);
    }
    throw new Error('Không tìm thấy ảnh preview trong file: ' + path.basename(file));
  }
}

module.exports = { PreviewService };
