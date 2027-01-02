'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  recent: [],
  lastDir: '',
  thumbSize: 180,
  theme: 'dark', // dark | black | gold | navy | gray | light
  accent: '', // màu nhấn riêng (#rrggbb), rỗng = theo giao diện
  autoNext: false, // tự chuyển ảnh sau khi chấm sao/tag (mặc định: đứng yên)
  burstOn: false,
  favorites: [], // thư mục ghim ở tab Yêu thích
  leftTab: 'fav', // fav | tree
  showFolders: true, // hiện thư mục con trong lưới
  facetsClosed: ['shutter', 'orient', 'keyword'], // gom ảnh chụp liên tiếp (phím B)
  burstGap: 1000, // ms giữa 2 ảnh cùng loạt
  slideSec: 3, // trình chiếu: số giây mỗi ảnh
  loupeHist: false, // hiện histogram trong ảnh lớn (phím H)
  reviewed: null, // đã đánh giá app: { stars, text, idea, version, at }
  loupeWheel: 'zoom', // con lăn chuột trong ảnh lớn: zoom | nav (chuyển ảnh)
  showSplash: true, // hiệu ứng khởi động
  toolbarPos: 'top', // vị trí thanh công cụ: top | bottom | left | right
  toolbarStyle: 'full', // full: biểu tượng + chữ | compact: chỉ biểu tượng
  fileView: 'all', // all: JPG + RAW tách riêng (JPG trước) | pair: gộp RAW + JPG cùng tên | raw | jpeg | other
  autoUpdateCheck: true, // tự kiểm tra bản mới
  seenNotices: [], // id các thông báo đã xem
  skipVersion: '', // bản mà người dùng bấm Không hiện lại
  updatePromptShown: '', // bản đã hiện thông báo giữa màn hình (lần sau hiện thanh nhỏ phía dưới)
  lastUpdateCheck: 0,
  sort: 'date',
  showInfoPanel: true,
  forceSidecar: false,
  confirmTrash: true, // hỏi trước khi chuyển ảnh vào Thùng rác
  trashSound: true, // tiếng ném giấy vào sọt rác khi xoá
  codeFile: '',
  codeDelim: '\\',
  editorPath: '',
  photoshopPath: '', // rỗng = tự tìm Photoshop (dùng cho Mở bằng Camera Raw)
  templates: {},
  ingest: {
    dest: '',
    backup: '',
    folderTemplate: '{YYYY}/{date}',
    renameTemplate: '',
    startSeq: 1,
    skipDuplicates: true,
    lowercaseExt: false,
    template: '',
    openAfter: true,
  },
};

class Settings {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    this.data = structuredClone(DEFAULTS);
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...this.data, ...saved, ingest: { ...DEFAULTS.ingest, ...(saved.ingest || {}) } };
    } catch {
      /* lần đầu chạy */
    }
    this._timer = null;
  }

  get() {
    return this.data;
  }

  set(patch) {
    for (const [k, v] of Object.entries(patch || {})) {
      if (k === 'ingest') this.data.ingest = { ...this.data.ingest, ...v };
      else this.data[k] = v;
    }
    this.save();
    return this.data;
  }

  addRecent(dir) {
    this.data.recent = [dir, ...this.data.recent.filter((d) => d !== dir)].slice(0, 15);
    this.data.lastDir = dir;
    this.save();
  }

  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 300);
  }

  flush() {
    clearTimeout(this._timer);
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch (err) {
      console.error('Không lưu được cài đặt', err);
    }
  }
}

module.exports = { Settings, DEFAULTS };
