'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ExifTool } = require('exiftool-vendored');
const { usesSidecar, sidecarPath, extOf } = require('./formats');

// Các trường IPTC/XMP người dùng có thể chỉnh. [thẻ XMP, thẻ IPTC (legacy)]
const IPTC_FIELDS = {
  title: ['XMP-dc:Title', 'IPTC:ObjectName'],
  headline: ['XMP-photoshop:Headline', 'IPTC:Headline'],
  caption: ['XMP-dc:Description', 'IPTC:Caption-Abstract'],
  keywords: ['XMP-dc:Subject', 'IPTC:Keywords'],
  creator: ['XMP-dc:Creator', 'IPTC:By-line'],
  credit: ['XMP-photoshop:Credit', 'IPTC:Credit'],
  copyright: ['XMP-dc:Rights', 'IPTC:CopyrightNotice'],
  source: ['XMP-photoshop:Source', 'IPTC:Source'],
  location: ['XMP-iptcCore:Location', 'IPTC:Sub-location'],
  city: ['XMP-photoshop:City', 'IPTC:City'],
  state: ['XMP-photoshop:State', 'IPTC:Province-State'],
  country: ['XMP-photoshop:Country', 'IPTC:Country-PrimaryLocationName'],
  instructions: ['XMP-photoshop:Instructions', 'IPTC:SpecialInstructions'],
};
const LIST_FIELDS = new Set(['keywords', 'creator']);

// Khi đọc (không có tiền tố nhóm), tên thẻ trả về từ exiftool -j
const READ_KEYS = {
  title: ['Title', 'ObjectName'],
  headline: ['Headline'],
  caption: ['Description', 'Caption-Abstract'],
  keywords: ['Subject', 'Keywords'],
  creator: ['Creator', 'By-line'],
  credit: ['Credit'],
  copyright: ['Rights', 'CopyrightNotice'],
  source: ['Source'],
  location: ['Location', 'Sub-location'],
  city: ['City'],
  state: ['State', 'Province-State'],
  country: ['Country', 'Country-PrimaryLocationName'],
  instructions: ['Instructions', 'SpecialInstructions'],
};

// Định dạng hỗ trợ khối IPTC-IIM truyền thống
const IPTC_IIM_EXT = new Set(['.jpg', '.jpeg', '.jpe', '.tif', '.tiff', '.dng', '.psd']);

const PREVIEW_TAGS = ['JpgFromRaw', 'PreviewImage', 'OtherImage', 'ThumbnailImage'];

const ORIENT_TEXT = {
  'Horizontal (normal)': 1, 'Mirror horizontal': 2, 'Rotate 180': 3, 'Mirror vertical': 4,
  'Mirror horizontal and rotate 270 CW': 5, 'Rotate 90 CW': 6, 'Mirror horizontal and rotate 90 CW': 7, 'Rotate 270 CW': 8,
};

function toStr(v) {
  if (v == null) return '';
  if (Array.isArray(v)) return v.map(toStr).join(', ');
  if (typeof v === 'object' && v.rawValue != null) return String(v.rawValue);
  return String(v).trim();
}

function toList(v) {
  if (v == null || v === '') return [];
  if (Array.isArray(v)) return v.map((x) => toStr(x)).filter(Boolean);
  return [toStr(v)].filter(Boolean);
}

function pick(tags, keys) {
  for (const k of keys) {
    const v = tags[k];
    if (v != null && v !== '' && !(Array.isArray(v) && v.length === 0)) return v;
  }
  return undefined;
}

function dateMs(tags) {
  const d = pick(tags, ['SubSecDateTimeOriginal', 'DateTimeOriginal', 'CreateDate', 'SubSecCreateDate', 'DateCreated']);
  // ngày rỗng "0000:00:00 00:00:00" (hay gặp ở video, máy chưa chỉnh giờ) thì bỏ qua
  const sane = (ms) => (Number.isFinite(ms) && ms > Date.UTC(1971, 0, 1) ? ms : null);
  if (d && typeof d.toMillis === 'function') {
    if (d.year != null && d.year < 1971) return null;
    const ms = sane(d.toMillis());
    if (ms != null) return ms;
  }
  if (typeof d === 'string') {
    const m = d.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
    if (m) return sane(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime());
  }
  return null;
}

/** Thời lượng video (giây): exiftool trả số giây, hoặc chuỗi "0:01:23" / "12.5 s". */
function durationOf(tags) {
  const d = tags.Duration != null ? tags.Duration : tags.MediaDuration;
  if (d == null) return null;
  if (typeof d === 'number') return d > 0 ? d : null;
  const str = String(d).trim();
  const hms = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(str);
  if (hms) return Number(hms[1]) * 3600 + Number(hms[2]) * 60 + Number(hms[3]);
  const sec = /^([\d.]+)\s*s/.exec(str);
  return sec ? Number(sec[1]) : null;
}

function orientationOf(tags) {
  const o = tags.Orientation;
  if (typeof o === 'number') return o;
  if (typeof o === 'string') return ORIENT_TEXT[o] || Number(o) || 1;
  return 1;
}

function previewTagOf(tags) {
  let best = null;
  let bestBytes = 0;
  for (const t of PREVIEW_TAGS) {
    const v = tags[t];
    const bytes = v && typeof v === 'object' ? Number(v.bytes) || 0 : 0;
    if (bytes > bestBytes) {
      best = t;
      bestBytes = bytes;
    }
  }
  return best;
}

function labelOf(tags) {
  const l = toStr(tags.Label);
  return l || null;
}

function taggedOf(tags) {
  const t = tags.Tagged;
  if (t === true) return true;
  const s = toStr(t).toLowerCase();
  return s === 'yes' || s === 'true' || s === '1';
}

function readIptc(tags) {
  const out = {};
  for (const [field, keys] of Object.entries(READ_KEYS)) {
    const v = pick(tags, keys);
    out[field] = LIST_FIELDS.has(field) ? toList(v) : toStr(v);
  }
  return out;
}

function summarize(file, tags, side, stat) {
  const s = side || {};
  const has = (k) => s[k] != null && s[k] !== '';
  const iptcMain = readIptc(tags);
  const iptcSide = side ? readIptc(side) : null;
  const iptc = {};
  for (const f of Object.keys(READ_KEYS)) {
    const sv = iptcSide && iptcSide[f];
    const empty = sv == null || sv === '' || (Array.isArray(sv) && sv.length === 0);
    iptc[f] = empty ? iptcMain[f] : sv;
  }
  const w = Number(pick(tags, ['ImageWidth', 'ExifImageWidth', 'RawImageWidth'])) || null;
  const h = Number(pick(tags, ['ImageHeight', 'ExifImageHeight', 'RawImageHeight'])) || null;
  return {
    path: file,
    previewTag: previewTagOf(tags),
    orientation: orientationOf(tags),
    dateMs: dateMs(tags),
    make: toStr(tags.Make),
    camera: toStr(tags.Model),
    lens: toStr(pick(tags, ['LensModel', 'LensID', 'Lens', 'LensType'])),
    serial: toStr(pick(tags, ['SerialNumber', 'InternalSerialNumber'])),
    iso: tags.ISO != null ? Number(tags.ISO) || toStr(tags.ISO) : null,
    shutter: toStr(tags.ExposureTime || tags.ShutterSpeed),
    aperture: tags.FNumber != null ? Number(tags.FNumber) : null,
    focal: toStr(tags.FocalLength),
    expComp: toStr(tags.ExposureCompensation),
    width: w,
    height: h,
    duration: durationOf(tags), // video: số giây
    fileSize: stat ? stat.size : null,
    rating: has('Rating') ? Number(s.Rating) || 0 : Number(tags.Rating) || 0,
    label: has('Label') ? labelOf(s) : labelOf(tags),
    tagged: has('Tagged') ? taggedOf(s) : taggedOf(tags),
    iptc,
  };
}

class MetadataService {
  constructor() {
    const procs = Math.max(2, Math.min(8, os.cpus().length - 1));
    this.et = new ExifTool({ maxProcs: procs, taskTimeoutMillis: 60000, maxTasksPerProcess: 1000 });
    this.cache = new Map(); // path -> summary
    this.chains = new Map(); // path đích ghi -> Promise (tuần tự hoá việc ghi)
    this.forceSidecar = false;
  }

  async end() {
    await this.et.end();
  }

  async read(file, { fresh = false } = {}) {
    if (!fresh && this.cache.has(file)) return this.cache.get(file);
    const stat = await fs.promises.stat(file);
    const tags = await this.et.read(file);
    let side = null;
    const sc = sidecarPath(file);
    if (usesSidecar(file, this.forceSidecar) && sc !== file && fs.existsSync(sc)) {
      try {
        side = await this.et.read(sc);
      } catch {
        side = null;
      }
    }
    const sum = summarize(file, tags, side, stat);
    this.cache.set(file, sum);
    return sum;
  }

  async readMany(files) {
    return Promise.all(
      files.map((f) =>
        this.read(f).catch((err) => ({ path: f, error: String(err && err.message ? err.message : err) })),
      ),
    );
  }

  invalidate(file) {
    this.cache.delete(file);
  }

  async extractPreview(file, tag) {
    return this.et.extractBinaryTagToBuffer(tag, file);
  }

  /** Chép metadata (EXIF/IPTC/XMP, kể cả sidecar) từ ảnh gốc sang ảnh JPEG đã xuất. */
  async copyMetadata(src, target) {
    const args = ['-overwrite_original', '-m', '-charset', 'iptc=UTF8',
      '-tagsFromFile', src, '-all:all', '--Orientation', '--ThumbnailImage', '--PreviewImage', '--JpgFromRaw', '--OtherImage', '--MakerNotes'];
    const sc = sidecarPath(src);
    if (usesSidecar(src, this.forceSidecar) && sc !== src && fs.existsSync(sc)) args.push('-tagsFromFile', sc, '-xmp:all');
    args.push('-IPTC:CodedCharacterSet=UTF8', '-Orientation#=1');
    await this.et.write(target, {}, { writeArgs: args });
  }

  _serialize(key, fn) {
    const prev = this.chains.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.chains.set(key, next);
    next.finally(() => {
      if (this.chains.get(key) === next) this.chains.delete(key);
    });
    return next;
  }

  /**
   * Ghi metadata. changes: { rating?, label?, tagged?, iptc?: {field: value}, appendKeywords?: bool }
   * Với RAW -> ghi vào sidecar .xmp (tạo mới nếu chưa có). Với JPEG/TIFF/DNG... -> ghi vào file.
   */
  async write(file, changes) {
    const sidecar = usesSidecar(file, this.forceSidecar);
    const target = sidecar ? sidecarPath(file) : file;
    const iim = !sidecar && IPTC_IIM_EXT.has(extOf(file));
    return this._serialize(target, async () => {
      const tags = {};
      if (changes.rating !== undefined) tags['XMP-xmp:Rating'] = Math.max(0, Math.min(5, Number(changes.rating) || 0));
      if (changes.label !== undefined) tags['XMP-xmp:Label'] = changes.label ? String(changes.label) : null;
      if (changes.tagged !== undefined) tags['XMP-photomech:Tagged'] = changes.tagged ? 'Yes' : 'No';

      if (changes.iptc) {
        let current = null;
        if (changes.appendKeywords && changes.iptc.keywords) {
          current = this.cache.get(file) || (await this.read(file).catch(() => null));
        }
        for (const [field, value] of Object.entries(changes.iptc)) {
          const map = IPTC_FIELDS[field];
          if (!map) continue;
          let v = value;
          if (LIST_FIELDS.has(field)) {
            v = toList(Array.isArray(v) ? v : String(v || '').split(/[;,\n]/).map((x) => x.trim()));
            if (field === 'keywords' && changes.appendKeywords && current && current.iptc) {
              const seen = new Set();
              v = [...current.iptc.keywords, ...v].filter((k) => {
                const key = k.toLowerCase();
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
              });
            }
            if (v.length === 0) v = null;
          } else {
            v = v == null || String(v).trim() === '' ? null : String(v);
          }
          tags[map[0]] = v;
          if (iim) tags[map[1]] = v;
        }
        if (iim) tags['IPTC:CodedCharacterSet'] = 'UTF8';
      }
      if (Object.keys(tags).length === 0) return this.cache.get(file);
      // -P: giữ nguyên ngày sửa file (để cache thumbnail không bị huỷ), -m: bỏ qua lỗi nhỏ (vd. vượt độ dài IPTC)
      await this.et.write(target, tags, { writeArgs: ['-overwrite_original', '-P', '-m'] });
      this.invalidate(file);
      return this.read(file, { fresh: true });
    });
  }
}

module.exports = { MetadataService, IPTC_FIELDS, summarize, durationOf, dateMs };
