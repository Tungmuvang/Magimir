'use strict';
const { app, BrowserWindow, ipcMain, dialog, protocol, shell, nativeImage, Menu, net, clipboard, safeStorage, screen, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

const { MetadataService } = require('./metadata');
const { PreviewService } = require('./previews');
const { Settings } = require('./settings');
const { listFolder, transfer, companionsOf, uniqueTarget, pairRawJpeg } = require('./fileops');
const { IngestJob, listVolumes, scanSources } = require('./ingest');
const PLACES = require('./places');
const { parseCodeFile, applyCodes, expand, sanitize } = require('./template');
const { isImage, isRaw, isVideo, isMedia, extOf } = require('./formats');
const { checkForUpdate } = require('./updater');
const NOTICES = require('./notices');
const AU = require('./autoupdate');
const ACR = require('./cameraraw');
const AUTH = require('./auth');
const { serveRange } = require('./media');
const BUG = require('./bugreport');
const FILECLIP = require('./fileclip');
const UNTRASH = require('./untrash');
const GEMINI = require('./gemini');
const ORG = require('./organize');
const CODES = require('./codes-filter');
const { scanRecursive } = require('./fileops');

// Kho GitHub chứa bản phát hành (đổi trong package.json > "tmvUpdateRepo")
const UPDATE_REPO = (() => {
  try {
    return require('../../package.json').tmvUpdateRepo || 'Tungmuvang/Magimir';
  } catch {
    return 'Tungmuvang/Magimir';
  }
})();

const RENDERER_DIR = path.join(__dirname, '..', 'renderer');

// Cho phép WebGL bằng phần mềm khi máy không có GPU phù hợp (cần cho AI nhận diện khuôn mặt)
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

protocol.registerSchemesAsPrivileged([
  { scheme: 'rc', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

let win = null;
let meta = null;
let previews = null;
let settings = null;
let _guestQuota = null;
const guestQuota = () => _guestQuota || (_guestQuota = new AUTH.GuestQuota(app.getPath('userData'), authConfig.guestLimit || AUTH.GUEST_STAR_LIMIT));
const authConfig = AUTH.loadConfig({ pkg: require('../../package.json'), packaged: app.isPackaged });
let codes = new Map();
let watcher = null;
let fsWasMaximized = false; // cửa sổ có đang phóng to trước khi vào toàn màn hình (xem ảnh lớn)
let ingestJob = null;

function loadCodes() {
  codes = new Map();
  const f = settings.get().codeFile;
  if (!f) return 0;
  try {
    codes = parseCodeFile(fs.readFileSync(f, 'utf8'));
  } catch {
    codes = new Map();
  }
  return codes.size;
}

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.cjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.task': 'application/octet-stream', '.tflite': 'application/octet-stream',
};

// Cache kết quả phân tích ảnh (độ nét, trùng lặp, nhắm mắt…) theo khoá thumbnail
const analysisCache = {
  file: null,
  data: {},
  timer: null,
  load(dir) {
    this.file = path.join(dir, 'analysis.json');
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.data = {};
    }
  },
  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 2000);
  },
  flush() {
    clearTimeout(this.timer);
    if (!this.file) return;
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.data));
    } catch (err) {
      console.warn('analysis cache', err.message);
    }
  },
};

function registerProtocol() {
  protocol.handle('rc', async (req) => {
    const u = new URL(req.url);
    try {
      if (u.host === 'app') {
        const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '') || 'index.html';
        const full = path.normalize(path.join(RENDERER_DIR, rel));
        if (!full.startsWith(RENDERER_DIR)) return new Response('forbidden', { status: 403 });
        const body = await fs.promises.readFile(full);
        return new Response(body, { headers: { 'content-type': MIME[path.extname(full)] || 'application/octet-stream' } });
      }
      if (u.host === 'thumb') {
        const key = u.pathname.replace(/^\/+/, '').replace(/\.jpg$/, '');
        const p = previews.thumbPath(key);
        const body = await fs.promises.readFile(p);
        return new Response(body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'max-age=31536000' } });
      }
      // video: trả từng đoạn (Range) để tua được, cho phép vẽ khung hình làm thumbnail
      if (u.host === 'media') {
        const file = u.searchParams.get('p');
        if (!file || !isVideo(file)) return new Response('bad', { status: 400 });
        return await serveRange(file, req.headers.get('range'));
      }
      if (u.host === 'preview') {
        const file = u.searchParams.get('p');
        if (!file || !isImage(file)) return new Response('bad', { status: 400 });
        const buf = await previews.getPreview(file);
        if (buf == null) return net.fetch(pathToFileURL(file).toString());
        return new Response(buf, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' } });
      }
    } catch (err) {
      return new Response(String(err && err.message), { status: 404 });
    }
    return new Response('not found', { status: 404 });
  });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function buildMenu() {
  const cmd = (id) => () => send('menu-command', id);
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac
      ? [{ label: app.name, submenu: [
        { role: 'about', label: 'Giới thiệu TMV PhotoPick' },
        { type: 'separator' },
        { label: 'Cài đặt…', accelerator: 'Cmd+,', click: cmd('settings') },
        { type: 'separator' },
        { role: 'hide', label: 'Ẩn TMV PhotoPick' }, { role: 'hideOthers' }, { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: 'Thoát TMV PhotoPick' },
      ] }]
      : []),
    { label: 'Tệp', submenu: [
      { label: 'Mở thư mục…', accelerator: 'CmdOrCtrl+O', click: cmd('open') },
      { label: 'Mở thư mục trong tab mới…', accelerator: 'CmdOrCtrl+N', click: cmd('openNewTab') },
      { label: 'Đóng tab', accelerator: 'CmdOrCtrl+W', click: cmd('closeTab') },
      { label: 'Tab sau', accelerator: 'Ctrl+Tab', click: cmd('nextTab') },
      { label: 'Tab trước', accelerator: 'Ctrl+Shift+Tab', click: cmd('prevTab') },
      { label: 'Nhập đường dẫn thư mục', accelerator: 'CmdOrCtrl+L', click: cmd('focusAddr') },
      { label: 'Nhập ảnh từ thẻ nhớ (Ingest)…', accelerator: 'CmdOrCtrl+G', click: cmd('ingest') },
      { label: 'Làm mới thư mục', accelerator: 'F5', click: cmd('refresh') },
      { type: 'separator' },
      { label: 'Copy ảnh đã chọn tới…', accelerator: 'CmdOrCtrl+Shift+Y', click: cmd('copyTo') },
      { label: 'Di chuyển ảnh đã chọn tới…', accelerator: 'CmdOrCtrl+Shift+M', click: cmd('moveTo') },
      { label: 'Đổi tên hàng loạt…', accelerator: 'CmdOrCtrl+Shift+R', click: cmd('rename') },
      { type: 'separator' },
      { label: 'Sắp xếp & đổi tên bộ ảnh nhiều máy…', accelerator: 'CmdOrCtrl+Shift+O', click: cmd('organize') },
      { label: 'Hoàn tác lần sắp xếp gần nhất', click: cmd('organizeUndo') },
      { label: 'Lọc ảnh theo số khách chọn…', accelerator: 'CmdOrCtrl+Shift+L', click: cmd('codeFilter') },
      { type: 'separator' },
      { label: 'Xuất JPEG (thu nhỏ để gửi)…', accelerator: 'CmdOrCtrl+Shift+S', click: cmd('export') },
      { label: 'Mở bằng ứng dụng chỉnh sửa', accelerator: 'CmdOrCtrl+E', click: cmd('editIn') },
      { label: 'Mở bằng Camera Raw', accelerator: 'CmdOrCtrl+R', click: cmd('cameraRaw') },
      { label: isMac ? 'Hiện trong Finder' : 'Hiện trong Explorer', accelerator: 'CmdOrCtrl+Shift+E', click: cmd('reveal') },
      { type: 'separator' },
      ...(isMac ? [] : [{ label: 'Cài đặt…', accelerator: 'Ctrl+,', click: cmd('settings') }, { type: 'separator' }, { role: 'quit', label: 'Thoát' }]),
    ] },
    { label: 'Sửa', submenu: [
      // Ctrl/Cmd+Z: đang gõ chữ thì hoàn tác chữ; còn lại hoàn tác thao tác trên ảnh (sao, nhãn, tag, xoá)
      { label: 'Hoàn tác', accelerator: 'CmdOrCtrl+Z', click: () => { if (win) { win.webContents.undo(); send('menu-command', 'editUndo'); } } },
      { role: 'redo', label: 'Làm lại' }, { type: 'separator' },
      { role: 'cut', label: 'Cắt' },
      // Ctrl/Cmd+C: đang gõ chữ thì copy chữ; đang ở lưới ảnh thì copy file ảnh để dán vào Explorer / Finder
      { label: 'Sao chép', accelerator: 'CmdOrCtrl+C', click: () => { if (win) { win.webContents.copy(); send('menu-command', 'editCopy'); } } },
      { role: 'paste', label: 'Dán' },
      { type: 'separator' },
      { label: 'Chọn tất cả', accelerator: 'CmdOrCtrl+A', click: cmd('selectAll') },
      { label: 'Bỏ chọn', accelerator: 'CmdOrCtrl+D', click: cmd('deselect') },
      { label: 'Chọn ảnh đã tag', accelerator: 'CmdOrCtrl+Shift+T', click: cmd('selectTagged') },
    ] },
    { label: 'Metadata', submenu: [
      { label: 'Áp dụng mẫu IPTC cho ảnh đã chọn…', accelerator: 'CmdOrCtrl+T', click: cmd('applyTemplate') },
      { label: 'Tải file Code Replacement…', click: cmd('loadCodes') },
      { type: 'separator' },
      { label: '✨ Phân tích ảnh trùng, mờ, nhắm mắt…', accelerator: 'CmdOrCtrl+J', click: cmd('analyze') },
    ] },
    { label: 'Xem', submenu: [
      { label: 'Xem ảnh lớn (Loupe)', click: cmd('loupe') },
      { label: 'So sánh ảnh đã chọn', click: cmd('compare') },
      { label: 'Trình chiếu toàn màn hình', accelerator: 'CmdOrCtrl+Shift+P', click: cmd('slideshow') },
      { label: 'Thống kê bộ ảnh…', accelerator: 'CmdOrCtrl+Shift+K', click: cmd('stats') },
      { label: 'Ẩn/hiện bảng thông tin', accelerator: 'CmdOrCtrl+I', click: cmd('toggleInfo') },
      { label: 'Vị trí thanh công cụ', submenu: [
        { label: 'Phía trên', click: cmd('tb-top') },
        { label: 'Phía dưới', click: cmd('tb-bottom') },
        { label: 'Bên trái', click: cmd('tb-left') },
        { label: 'Bên phải', click: cmd('tb-right') },
        { type: 'separator' },
        { label: 'Gọn / đầy đủ (chỉ biểu tượng)', click: cmd('tb-compact') },
      ] },
      { type: 'separator' },
      { role: 'togglefullscreen', label: 'Toàn màn hình' },
      { role: 'toggleDevTools', label: 'Công cụ nhà phát triển' },
    ] },
    {
      label: 'Trợ giúp',
      submenu: [
        { label: 'Hướng dẫn sử dụng', click: () => shell.openExternal('https://photopick.tungmuvang.in/huongdan') },
        { label: 'Phím tắt', accelerator: 'F1', click: cmd('help') },
        { label: 'Kiểm tra cập nhật…', click: cmd('check-update') },
        { label: 'Đánh giá & góp ý…', click: cmd('review') },
        { label: '🐞 Báo lỗi…', click: cmd('bugReport') },
        { type: 'separator' },
        { label: 'Thông tin bản quyền', click: cmd('license') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Nhớ kích thước, vị trí cửa sổ và trạng thái phóng to cho lần mở sau.
// Chỉ dùng lại vị trí cũ nếu cửa sổ còn nằm trong một màn hình đang cắm (tháo màn hình phụ thì về giữa màn hình chính).
function savedBounds() {
  const ws = settings.get().windowState;
  if (!ws || !(ws.width >= 900 && ws.height >= 600)) return { width: 1440, height: 900, maximized: false };
  const b = { width: Math.round(ws.width), height: Math.round(ws.height), maximized: !!ws.maximized };
  if (Number.isFinite(ws.x) && Number.isFinite(ws.y)) {
    const visible = screen.getAllDisplays().some(({ workArea: a }) =>
      ws.x + 120 > a.x && ws.x + 120 < a.x + a.width && ws.y + 20 >= a.y && ws.y + 20 < a.y + a.height);
    if (visible) Object.assign(b, { x: Math.round(ws.x), y: Math.round(ws.y) });
  }
  return b;
}

// Thanh tiêu đề Windows theo màu giao diện app: Windows chỉ cho chọn tối / sáng.
const THEME_BG = { dark: '#1b1c1f', black: '#000000', gold: '#17130b', navy: '#0f1724', gray: '#6b6b6b', light: '#f3f3f5' };
function syncNativeTheme(theme) {
  nativeTheme.themeSource = theme === 'light' ? 'light' : 'dark';
  if (win && !win.isDestroyed()) win.setBackgroundColor(THEME_BG[theme] || THEME_BG.dark);
}

function createWindow() {
  const wb = savedBounds();
  const theme0 = settings.get().theme;
  nativeTheme.themeSource = theme0 === 'light' ? 'light' : 'dark';
  win = new BrowserWindow({
    width: wb.width,
    height: wb.height,
    ...(wb.x != null ? { x: wb.x, y: wb.y } : {}),
    minWidth: 900,
    minHeight: 600,
    backgroundColor: THEME_BG[theme0] || THEME_BG.dark,
    title: 'TMV PhotoPick',
    autoHideMenuBar: process.platform !== 'darwin',
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset' } : {}),
    icon: path.join(RENDERER_DIR, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (wb.maximized) win.maximize();
  win.on('close', () => {
    try {
      const n = win.getNormalBounds();
      // đang toàn màn hình (xem ảnh lớn): nhớ trạng thái phóng to trước đó
      const maximized = win.isFullScreen() ? !!fsWasMaximized : win.isMaximized();
      settings.set({ windowState: { x: n.x, y: n.y, width: n.width, height: n.height, maximized } });
      settings.flush();
    } catch {
      /* bỏ qua */
    }
  });
  win.loadURL('rc://app/index.html');
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.on('closed', () => {
    win = null;
  });
}

function watchFolder(dir) {
  if (watcher) {
    watcher.close();
    watcher = null;
  }
  if (!dir) return;
  let timer = null;
  // dấu vân tay thư mục: tên + dung lượng + giờ sửa của ảnh/.xmp. Windows báo sự kiện cả khi file chỉ được ĐỌC
  // (đổi giờ truy cập) -> nếu không so sánh thì app tự làm mới liên tục khi đang tạo thumbnail.
  const signature = async () => {
    const names = await fs.promises.readdir(dir).catch(() => []);
    const parts = [];
    for (const n of names.sort()) {
      if (!isMedia(n) && !n.toLowerCase().endsWith('.xmp')) continue;
      const st = await fs.promises.stat(path.join(dir, n)).catch(() => null);
      if (st && st.isFile()) parts.push(`${n}|${st.size}|${Math.floor(st.mtimeMs)}`);
    }
    return parts.join('\n');
  };
  let lastSig = null;
  signature().then((s) => { if (lastSig === null) lastSig = s; });
  try {
    watcher = fs.watch(dir, { persistent: false }, (evt, name) => {
      if (name && !isMedia(String(name)) && !String(name).toLowerCase().endsWith('.xmp')) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const s = await signature();
        if (s === lastSig) return;
        lastSig = s;
        send('folder-changed', dir);
      }, 700);
    });
    watcher.on('error', () => {});
  } catch {
    watcher = null;
  }
}

async function infoOf(file) {
  const s = await meta.read(file).catch(() => null);
  const st = await fs.promises.stat(file).catch(() => null);
  return {
    path: file,
    mtimeMs: st ? st.mtimeMs : Date.now(),
    date: s && s.dateMs ? new Date(s.dateMs) : null,
    camera: s && s.camera, make: s && s.make, lens: s && s.lens, iso: s && s.iso, serial: s && s.serial, rating: s && s.rating,
  };
}

/** Thay code replacement + biến {…} trong các trường chữ IPTC cho từng ảnh. */
async function resolveIptc(iptc, file, seq) {
  if (!iptc) return iptc;
  const out = {};
  const delim = settings.get().codeDelim || '\\';
  const info = /\{[A-Za-z]+(?::\d+)?\}/.test(JSON.stringify(iptc)) ? await infoOf(file) : null;
  for (const [k, v] of Object.entries(iptc)) {
    if (typeof v !== 'string') {
      out[k] = v;
      continue;
    }
    let s = applyCodes(v, codes, delim);
    if (info) s = expand(s, info, seq);
    out[k] = s;
  }
  return out;
}

function registerIpc() {
  ipcMain.handle('settings:get', () => settings.get());
  ipcMain.handle('settings:set', (e, patch) => {
    const before = settings.get().codeFile;
    const s = settings.set(patch);
    if ('forceSidecar' in (patch || {})) {
      meta.forceSidecar = !!s.forceSidecar;
      meta.cache.clear();
    }
    if (s.codeFile !== before) loadCodes();
    if ('theme' in (patch || {})) syncNativeTheme(s.theme);
    return s;
  });

  ipcMain.handle('dialog:folder', async (e, opts = {}) => {
    const r = await dialog.showOpenDialog(win, {
      title: opts.title || 'Chọn thư mục',
      defaultPath: opts.defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory', ...(opts.multi ? ['multiSelections'] : [])],
    });
    if (r.canceled) return null;
    return opts.multi ? r.filePaths : r.filePaths[0];
  });
  ipcMain.handle('dialog:file', async (e, opts = {}) => {
    const r = await dialog.showOpenDialog(win, { title: opts.title, properties: ['openFile'], filters: opts.filters });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:confirm', async (e, { message, detail, buttons, checkboxLabel }) => {
    const r = await dialog.showMessageBox(win, {
      type: 'question', message, detail, buttons: buttons || ['OK', 'Huỷ'], defaultId: 0, cancelId: (buttons || [0, 1]).length - 1,
      noLink: true, ...(checkboxLabel ? { checkboxLabel, checkboxChecked: false } : {}),
    });
    return checkboxLabel ? { response: r.response, checked: r.checkboxChecked } : r.response;
  });

  // đóng hết tab -> về trang chủ: thôi theo dõi thư mục, lần mở app sau không tự mở lại
  ipcMain.handle('folder:close', () => {
    watchFolder(null);
    settings.set({ lastDir: '' });
    return true;
  });

  ipcMain.handle('folder:list', async (e, dir) => {
    const res = await listFolder(dir);
    settings.addRecent(dir);
    watchFolder(dir);
    res.files = res.files.map((f) => {
      const key = previews.thumbKey(f.path, f.mtimeMs, f.size);
      return { ...f, ext: extOf(f.path), raw: isRaw(f.path), video: isVideo(f.path), thumbKey: key, hasThumb: previews.hasThumb(key) };
    });
    if (settings.get().fileView === 'pair') res.files = pairRawJpeg(res.files, isRaw);
    return res;
  });

  ipcMain.handle('places:list', async () => ({
    drives: await PLACES.listDrives(),
    special: await PLACES.listSpecial((k) => app.getPath(k)),
    home: app.getPath('home'),
  }));
  ipcMain.handle('places:subdirs', (e, dir) => PLACES.subdirs(String(dir || '')));
  ipcMain.handle('places:peek', async (e, dirs) => {
    const res = await PLACES.peekDirs(Array.isArray(dirs) ? dirs.map(String) : []);
    for (const r of res) {
      if (!r || !r.cover) continue;
      try {
        const st = await fs.promises.stat(r.cover);
        const key = previews.thumbKey(r.cover, st.mtimeMs, st.size);
        if (previews.hasThumb(key)) r.coverUrl = `rc://thumb/${key}.jpg`;
      } catch { /* bỏ qua */ }
    }
    return res;
  });

  ipcMain.handle('meta:read', async (e, files) => meta.readMany(files));
  ipcMain.handle('meta:write', async (e, files, changes) => {
    // dùng thử chưa đăng nhập: giới hạn số ảnh được chấm sao
    const guestRating = authConfig.enabled && changes && changes.rating > 0 && !AUTH.readLicense(app.getPath('userData'));
    if (guestRating && !guestQuota().allows(files)) {
      const q = guestQuota().info();
      return files.map((p) => ({ path: p, error: `Bản dùng thử chỉ chấm sao được ${q.limit} ảnh.`, guestLimit: true }));
    }
    const out = await writeMetaFiles(files, changes);
    if (guestRating) guestQuota().add(out.filter((r) => r && !r.error).map((r) => r.path));
    return out;
  });

  async function writeMetaFiles(files, changes) {
    const out = [];
    let seq = 1;
    // giới hạn song song để không làm nghẽn exiftool
    const CONC = 8;
    for (let i = 0; i < files.length; i += CONC) {
      const chunk = files.slice(i, i + CONC);
      const res = await Promise.all(chunk.map(async (f) => {
        const c = { ...changes };
        if (changes.iptc) c.iptc = await resolveIptc(changes.iptc, f, seq++);
        return meta.write(f, c).catch((err) => ({ path: f, error: String(err.message || err) }));
      }));
      out.push(...res);
      send('meta-progress', { done: Math.min(i + CONC, files.length), total: files.length });
    }
    return out;
  }
  ipcMain.handle('codes:load', async () => {
    const f = await dialog.showOpenDialog(win, { title: 'Chọn file Code Replacement (.txt, phân tách bằng Tab)', properties: ['openFile'], filters: [{ name: 'Text', extensions: ['txt', 'tsv', 'csv'] }] });
    if (f.canceled) return null;
    settings.set({ codeFile: f.filePaths[0] });
    return { file: f.filePaths[0], count: loadCodes() };
  });
  ipcMain.handle('codes:info', () => ({ file: settings.get().codeFile, count: codes.size }));
  ipcMain.handle('codes:apply', (e, text) => applyCodes(text, codes, settings.get().codeDelim || '\\'));

  ipcMain.handle('thumb:save', async (e, key, data) => {
    await previews.saveThumb(key, Buffer.from(data));
    return true;
  });
  ipcMain.handle('thumb:clear', async () => previews.clearThumbs());

  ipcMain.handle('files:transfer', async (e, files, opts) => {
    const res = await transfer(files, { ...opts, infoOf });
    for (const r of res) meta.invalidate(r.from);
    return res;
  });
  ipcMain.handle('files:trash', async (e, files) => {
    const res = [];
    for (const f of files) {
      try {
        const companions = [];
        for (const c of await companionsOf(f)) await shell.trashItem(c).then(() => companions.push(c), () => {});
        await shell.trashItem(f);
        meta.invalidate(f);
        res.push({ path: f, ok: true, companions });
      } catch (err) {
        res.push({ path: f, error: String(err.message || err) });
      }
    }
    return res;
  });
  ipcMain.handle('files:reveal', (e, file) => shell.showItemInFolder(file));
  ipcMain.handle('photoshop:find', () => {
    const s = settings.get();
    if (s.photoshopPath) return { path: s.photoshopPath, auto: false };
    const p = ACR.findPhotoshop() || (ACR.isPhotoshopPath(s.editorPath) ? s.editorPath : null);
    return { path: p, auto: true };
  });
  ipcMain.handle('files:open-camera-raw', async (e, files) => {
    files = (files || []).filter((f) => typeof f === 'string' && path.isAbsolute(f)).slice(0, 200);
    if (!files.length) return { ok: false, error: 'Chưa chọn ảnh' };
    const s = settings.get();
    const ps = (s.photoshopPath && fs.existsSync(s.photoshopPath) && s.photoshopPath) ||
      ACR.findPhotoshop() || (ACR.isPhotoshopPath(s.editorPath) && fs.existsSync(s.editorPath) ? s.editorPath : null);
    if (!ps) return { ok: false, notFound: true, error: 'Không tìm thấy Photoshop. Vào Cài đặt để chọn Photoshop.' };
    const { raw, other } = ACR.splitForCameraRaw(files);
    let jsxFile = null;
    if (other.length) {
      const dir = path.join(app.getPath('temp'), 'tmv-photopick');
      fs.mkdirSync(dir, { recursive: true });
      jsxFile = path.join(dir, `camera-raw-${Date.now()}.jsx`);
      fs.writeFileSync(jsxFile, '\ufeff' + ACR.buildJsx(other), 'utf8');
    }
    try {
      for (const c of ACR.cameraRawCommands({ platform: process.platform, photoshop: ps, files, jsxFile })) {
        spawn(c.cmd, c.args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
      }
    } catch (err) {
      return { ok: false, error: 'Không mở được Photoshop: ' + err.message };
    }
    return { ok: true, photoshop: ps, raw: raw.length, other: other.length };
  });
  ipcMain.handle('files:open-editor', async (e, files) => {
    const editor = settings.get().editorPath;
    if (!editor) {
      for (const f of files.slice(0, 20)) await shell.openPath(f);
      return { usedDefault: true };
    }
    if (process.platform === 'darwin') spawn('open', ['-a', editor, ...files], { detached: true, stdio: 'ignore' }).unref();
    else spawn(editor, files, { detached: true, stdio: 'ignore' }).unref();
    return { usedDefault: false };
  });
  ipcMain.on('files:drag', (e, files) => {
    if (!files || !files.length) return;
    let icon = nativeImage.createFromPath(path.join(RENDERER_DIR, 'drag.png'));
    if (icon.isEmpty()) icon = nativeImage.createEmpty();
    e.sender.startDrag({ files, file: files[0], icon });
  });

  ipcMain.handle('export:save', async (e, src, data, opts) => {
    await fs.promises.mkdir(opts.destDir, { recursive: true });
    let base = path.basename(src, path.extname(src));
    if (opts.template && opts.template.trim()) {
      base = sanitize(expand(opts.template, await infoOf(src), opts.seq || 1, { forFilename: true })) || base;
    }
    const target = await uniqueTarget(opts.destDir, base, '.jpg');
    await fs.promises.writeFile(target, Buffer.from(data));
    if (opts.keepMeta) {
      await meta.copyMetadata(src, target).catch((err) => console.warn('copyMetadata', err.message));
    }
    return target;
  });

  ipcMain.on('context-menu', (e, ctx) => {
    const cmd = (id) => () => send('menu-command', id);
    const isMac = process.platform === 'darwin';
    const n = ctx.count || 0;
    const stars = [0, 1, 2, 3, 4, 5].map((r) => ({ label: r ? '★'.repeat(r) : 'Xoá sao', click: cmd('rate:' + r) }));
    const labels = [['Red', 'Đỏ'], ['Yellow', 'Vàng'], ['Green', 'Xanh lá'], ['Blue', 'Xanh dương'], ['Purple', 'Tím']]
      .map(([v, l]) => ({ label: l, click: cmd('label:' + v) }));
    labels.push({ type: 'separator' }, { label: 'Bỏ nhãn', click: cmd('label:') });
    const tpl = [
      { label: 'Xem ảnh lớn', click: cmd('loupe') },
      { label: 'So sánh ảnh đã chọn', enabled: n >= 2, click: cmd('compare') },
      { label: n > 1 ? `Trình chiếu ${n} ảnh đã chọn` : 'Trình chiếu từ ảnh này', click: cmd('slideshow') },
      { type: 'separator' },
      { label: ctx.tagged ? 'Bỏ tag' : 'Tag', click: cmd('tag') },
      { label: 'Chấm sao', submenu: stars },
      { label: 'Nhãn màu', submenu: labels },
      { label: 'Áp dụng mẫu IPTC…', click: cmd('applyTemplate') },
      { type: 'separator' },
      { label: n > 1 ? `Copy ${n} ảnh (dán vào thư mục bằng ${isMac ? 'Cmd' : 'Ctrl'}+V)` : `Copy ảnh (dán vào thư mục bằng ${isMac ? 'Cmd' : 'Ctrl'}+V)`, accelerator: 'CmdOrCtrl+C', click: cmd('copyFiles') },
      { label: 'Copy tên ảnh', click: cmd('copyNames') },
      { type: 'separator' },
      { label: 'Xuất JPEG…', click: cmd('export') },
      { label: 'Copy tới…', click: cmd('copyTo') },
      { label: 'Di chuyển tới…', click: cmd('moveTo') },
      { label: 'Đổi tên…', click: cmd('rename') },
      { type: 'separator' },
      { label: 'Mở bằng Camera Raw…', accelerator: 'CmdOrCtrl+R', click: cmd('cameraRaw') },
      { label: 'Mở bằng ứng dụng chỉnh sửa', accelerator: 'CmdOrCtrl+E', click: cmd('editIn') },
      { label: isMac ? 'Hiện trong Finder' : 'Hiện trong Explorer', click: cmd('reveal') },
      { label: 'Copy đường dẫn file', click: cmd('copyPath') },
      { type: 'separator' },
      { label: n > 1 ? `Chuyển ${n} ảnh vào Thùng rác` : 'Chuyển vào Thùng rác', click: cmd('trash') },
    ];
    Menu.buildFromTemplate(tpl).popup({ window: BrowserWindow.fromWebContents(e.sender) });
  });
  ipcMain.handle('clipboard:write', (e, text) => clipboard.writeText(String(text)));
  // Copy file (kèm RAW cùng tên và .xmp, giống "Copy tới…") để dán thẳng vào Explorer / Finder
  // Logo đóng dấu khi xuất JPEG
  const LOGO_EXT = /\.(png|jpe?g|webp)$/i;
  async function readLogo(p) {
    if (typeof p !== 'string' || !LOGO_EXT.test(p)) return null;
    const st = await fs.promises.stat(p).catch(() => null);
    if (!st || !st.isFile() || st.size > 20 * 1024 * 1024) return null;
    return fs.promises.readFile(p);
  }
  ipcMain.handle('watermark:pickLogo', async (e) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), {
      title: 'Chọn logo đóng dấu (PNG nền trong suốt là đẹp nhất)',
      properties: ['openFile'],
      filters: [{ name: 'Ảnh logo', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (r.canceled || !r.filePaths[0]) return null;
    const data = await readLogo(r.filePaths[0]);
    return data ? { path: r.filePaths[0], data } : { path: r.filePaths[0], error: 'File logo không đọc được hoặc lớn hơn 20 MB.' };
  });
  ipcMain.handle('watermark:readLogo', (e, p) => readLogo(p).catch(() => null));
  // Hoàn tác xoá: lấy file từ Thùng rác về chỗ cũ
  ipcMain.handle('files:untrash', async (e, files) => {
    try {
      const r = await UNTRASH.restoreFromTrash(Array.isArray(files) ? files : []);
      for (const f of r.restored) meta.invalidate(f);
      return { ok: true, ...r };
    } catch (err) {
      return { ok: false, error: err.message, restored: [], missing: files };
    }
  });
  ipcMain.handle('clipboard:files', async (e, files) => {
    try {
      const all = [];
      for (const f of Array.isArray(files) ? files : []) {
        if (typeof f !== 'string' || !path.isAbsolute(f)) continue;
        all.push(f, ...(await companionsOf(f)));
      }
      return await FILECLIP.copyFiles(all, { clipboard });
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('analysis:get', (e, keys) => {
    const out = {};
    for (const k of keys) if (analysisCache.data[k]) out[k] = analysisCache.data[k];
    return out;
  });
  ipcMain.handle('analysis:put', (e, map) => {
    Object.assign(analysisCache.data, map);
    analysisCache.save();
    return true;
  });
  ipcMain.handle('analysis:clear', () => {
    analysisCache.data = {};
    analysisCache.flush();
    return true;
  });

  ipcMain.handle('ingest:volumes', () => listVolumes());
  ipcMain.handle('ingest:scan', async (e, sources) => {
    const files = await scanSources(sources);
    return { count: files.length, bytes: files.reduce((s, f) => s + f.size, 0) };
  });
  ipcMain.handle('ingest:start', async (e, opts) => {
    if (ingestJob) throw new Error('Đang có một phiên nhập ảnh chạy');
    ingestJob = new IngestJob({ meta, onProgress: (p) => send('ingest-progress', p) });
    try {
      const iptc = opts.iptc && Object.keys(opts.iptc).length ? opts.iptc : null;
      const resolved = iptc ? { ...iptc } : null;
      if (resolved) for (const k of Object.keys(resolved)) if (typeof resolved[k] === 'string') resolved[k] = applyCodes(resolved[k], codes, settings.get().codeDelim || '\\');
      return await ingestJob.run({ ...opts, iptc: resolved });
    } finally {
      ingestJob = null;
    }
  });
  ipcMain.handle('ingest:cancel', () => {
    if (ingestJob) ingestJob.cancel();
    return true;
  });

  // ---- đăng nhập Google / bản quyền ----
  let loginCancel = null;
  const authStatus = () => ({ required: authConfig.enabled, license: AUTH.readLicense(app.getPath('userData')), guest: guestQuota().info() });
  ipcMain.handle('auth:status', () => authStatus());
  ipcMain.handle('auth:login', async () => {
    if (!authConfig.enabled) return { ok: false, error: 'Chưa cấu hình đăng nhập.' };
    if (loginCancel) loginCancel();
    try {
      const license = await AUTH.login({
        config: authConfig,
        openUrl: (url) => shell.openExternal(url),
        fetchFn: (url, opts) => net.fetch(url, opts),
        info: { version: app.getVersion(), platform: process.platform + '-' + process.arch, machine: AUTH.machineId() },
        onStart: (cancel) => (loginCancel = cancel),
      });
      if (!license) return { ok: false, cancelled: true };
      license.savedAt = new Date().toISOString();
      license.avatar = await AUTH.fetchAvatar(license.picture, (url) => net.fetch(url));
      AUTH.writeLicense(app.getPath('userData'), license);
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
      return { ok: true, license };
    } catch (err) {
      return { ok: false, error: err.message };
    } finally {
      loginCancel = null;
    }
  });
  ipcMain.handle('auth:cancel', () => {
    if (loginCancel) loginCancel();
    return true;
  });
  ipcMain.handle('auth:logout', () => {
    AUTH.removeLicense(app.getPath('userData'));
    return authStatus();
  });

  ipcMain.handle('notice:seen', (_e, id) => {
    const seen = (settings.get().seenNotices || []).filter((x) => x !== id);
    seen.push(String(id).slice(0, 120));
    settings.set({ seenNotices: seen.slice(-100) });
    return true;
  });

  // ---- Đánh giá & góp ý ----
  ipcMain.handle('review:submit', async (_e, review) => {
    if (!authConfig.licenseUrl) return { ok: false, error: 'Chưa cấu hình máy chủ.' };
    const r = await AUTH.submitReview({
      fetchFn: (url, opts) => net.fetch(url, opts),
      licenseUrl: authConfig.licenseUrl,
      license: AUTH.readLicense(app.getPath('userData')),
      review,
      info: { version: app.getVersion(), platform: `${process.platform}-${process.arch}` },
    });
    if (r.ok) {
      settings.set({ reviewed: { stars: Math.round(review.stars), text: String(review.text || ''), idea: String(review.idea || ''), version: app.getVersion(), at: Date.now() } });
    }
    return r;
  });

  // ---- Báo lỗi ----
  // Chụp màn hình cửa sổ app (để đính kèm vào báo lỗi), thu nhỏ còn cạnh dài 1600 px
  // Xem ảnh lớn: trên Windows/Linux chuyển cửa sổ sang toàn màn hình để ẩn nút ✕ thoát app
  // (nằm ngay trên nút đóng ảnh, dễ bấm nhầm). Chỉ thoát toàn màn hình nếu chính app đã bật.
  let loupeFs = false;
  ipcMain.on('loupe:fullscreen', (e, on) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w || w.isDestroyed() || process.platform === 'darwin') return;
    if (on && !w.isFullScreen()) { loupeFs = true; fsWasMaximized = w.isMaximized(); w.setFullScreen(true); }
    else if (!on && loupeFs) { loupeFs = false; if (w.isFullScreen()) w.setFullScreen(false); }
  });

  ipcMain.handle('bug:capture', async () => {
    if (!win || win.isDestroyed()) return null;
    let img = await win.webContents.capturePage();
    const { width, height } = img.getSize();
    const k = Math.min(1, 1600 / Math.max(width, height));
    if (k < 1) img = img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'good' });
    return { name: 'chup-man-hinh-app.jpg', type: 'image/jpeg', data: img.toJPEG(82).toString('base64') };
  });
  ipcMain.handle('bug:submit', async (_e, report) => {
    const os = require('os');
    const disp = require('electron').screen.getPrimaryDisplay();
    const s = settings.get();
    const info = {
      app: app.getVersion(), electron: process.versions.electron, os: `${os.type()} ${os.release()} ${process.arch}`,
      cpu: (os.cpus()[0] || {}).model || '', cores: os.cpus().length, ramGB: Math.round(os.totalmem() / 1073741824),
      screen: `${disp.size.width}x${disp.size.height}@${disp.scaleFactor}`, lang: app.getLocale(),
      fileView: s.fileView, toolbar: `${s.toolbarPos}/${s.toolbarStyle}`, theme: s.theme,
    };
    const built = BUG.buildPayload(report, {
      license: AUTH.readLicense(app.getPath('userData')),
      version: app.getVersion(),
      platform: `${process.platform}-${process.arch}`,
      os: `${process.platform === 'darwin' ? 'macOS' : process.platform === 'win32' ? 'Windows' : process.platform} ${os.release()}`,
      info,
      machine: AUTH.machineId(),
    });
    if (built.error) return { ok: false, error: built.error };
    return BUG.submit({ fetchFn: (url, opts) => net.fetch(url, opts), payload: built.payload });
  });

  // ---- Sắp xếp & đổi tên bộ ảnh nhiều máy ----
  const ORG_STATE = { scan: null, plan: null, busy: false };
  const undoFile = () => path.join(app.getPath('userData'), 'organize-undo.json');
  const saveUndo = (data) => fs.promises.writeFile(undoFile(), JSON.stringify(data)).catch(() => {});
  const loadUndo = async () => {
    try {
      return JSON.parse(await fs.promises.readFile(undoFile(), 'utf8'));
    } catch {
      return null;
    }
  };
  // ghi giờ đã chỉnh vào file (JPG và RAW): -AllDates+=0:0:0 h:m:0
  const shiftDates = async (file, min) => {
    const a = Math.abs(min);
    const arg = `-AllDates${min > 0 ? '+=' : '-='}0:0:0 ${Math.floor(a / 60)}:${a % 60}:0`;
    await meta.et.write(file, {}, { writeArgs: [arg, '-overwrite_original', '-P', '-m'] });
    meta.invalidate(file);
  };
  ipcMain.handle('organize:scan', async (_e, base) => {
    ORG_STATE.scan = await ORG.scan(base);
    ORG_STATE.plan = null;
    const s = ORG_STATE.scan;
    return { base, cams: s.cams, total: s.files.length };
  });
  ipcMain.handle('organize:plan', async (_e, opts) => {
    const s = ORG_STATE.scan;
    if (!s) throw new Error('Chưa quét thư mục');
    const { units } = ORG.groupUnits(s.files, { requirePair: opts.requirePair !== false });
    const mains = units.map((u) => u.main.path);
    const dates = new Map();
    for (let i = 0; i < mains.length; i += 100) {
      const chunk = mains.slice(i, i + 100);
      const res = await meta.readMany(chunk);
      res.forEach((r, k) => r && Number.isFinite(r.dateMs) && dates.set(chunk[k], r.dateMs));
      send('organize-progress', { phase: 'read', done: Math.min(i + 100, mains.length), total: mains.length });
    }
    const p = ORG.plan(s, opts, dates);
    p.writeShift = opts.writeShift !== false;
    ORG_STATE.plan = p;
    const rel = (f) => path.relative(s.base, f);
    const sample = (list) => list.map((u) => ({ from: rel(u.main.path), to: rel(path.join(u.destDir, u.newBase + path.extname(u.main.path))), n: u.members.length, off: u.offset }));
    return {
      stats: p.stats,
      folders: p.perFolder.map((f) => ({ name: f.name, count: f.count, first: f.first, last: f.last })),
      head: sample(p.units.slice(0, 6)),
      tail: p.units.length > 6 ? sample(p.units.slice(-3)) : [],
    };
  });
  ipcMain.handle('organize:run', async () => {
    const p = ORG_STATE.plan;
    if (!p) throw new Error('Chưa có kế hoạch');
    if (ORG_STATE.busy) throw new Error('Đang chạy');
    ORG_STATE.busy = true;
    try {
      const r = await ORG.execute(p, { shiftDates: p.writeShift ? shiftDates : null, onProgress: (x) => send('organize-progress', x) });
      for (const u of p.units) for (const m of u.members) meta.invalidate(m.path);
      await saveUndo({ base: r.base, at: Date.now(), journal: r.journal });
      ORG_STATE.plan = null;
      ORG_STATE.scan = null;
      return { errors: r.errors.slice(0, 50), errorCount: r.errors.length, logFile: r.logFile, folders: r.folders, base: r.base };
    } finally {
      ORG_STATE.busy = false;
    }
  });
  ipcMain.handle('organize:renameFolders', async (_e, list) => {
    const u = await loadUndo();
    const journal = (u && u.journal) || [];
    const res = await ORG.renameFolders(list, journal);
    if (u) await saveUndo({ ...u, journal });
    return res;
  });
  ipcMain.handle('organize:undoInfo', async () => {
    const u = await loadUndo();
    return u ? { base: u.base, at: u.at, steps: u.journal.length } : null;
  });
  ipcMain.handle('organize:undo', async () => {
    const u = await loadUndo();
    if (!u) return { ok: false, error: 'Không có lần sắp xếp nào để hoàn tác' };
    const r = await ORG.undo(u.journal, { shiftDates, onProgress: (x) => send('organize-progress', x) });
    await fs.promises.unlink(undoFile()).catch(() => {});
    return { ok: true, base: u.base, errors: r.errors.length };
  });

  // ---- Lọc ảnh theo số khách chọn ----
  ipcMain.handle('codes:subdirs', async (_e, root) => (await listFolder(root)).subdirs);
  ipcMain.handle('codes:scan', async (_e, { root, subdirs, text }) => {
    const codes = CODES.parseCodes(text);
    const files = [];
    if (Array.isArray(subdirs)) {
      files.push(...(await listFolder(root)).files.map((f) => f.path));
      for (const sd of subdirs) files.push(...(await scanRecursive(path.join(root, sd))).map((f) => f.path));
    } else files.push(...(await scanRecursive(root)).map((f) => f.path));
    const r = CODES.matchCodes(codes, files);
    return { codes: codes.map((c) => ({ code: c.code, raw: c.raw, files: r.found.get(c.code) })), missing: r.missing, scanned: files.length };
  });

  // ---- Kiểm tra nhắm mắt bằng Gemini (tuỳ chọn) ----
  const geminiKeys = new GEMINI.KeyStore(app.getPath('userData'), safeStorage);
  // khi chạy thử (chưa đóng gói) có thể trỏ sang máy chủ giả: TMV_GEMINI_BASE=http://127.0.0.1:port
  const geminiBase = (!app.isPackaged && process.env.TMV_GEMINI_BASE) || GEMINI.API_BASE;
  const geminiState = {};
  const geminiFetch = (url, opts) => net.fetch(url, opts);
  ipcMain.handle('gemini:status', () => geminiKeys.status());
  ipcMain.handle('gemini:setKey', async (_e, key) => {
    key = String(key || '').trim();
    if (key) {
      const t = await GEMINI.testKey({ key, fetchFn: geminiFetch, base: geminiBase });
      if (!t.ok) return { ...t, ...geminiKeys.status() };
    }
    geminiKeys.set(key);
    return { ok: true, ...geminiKeys.status() };
  });
  ipcMain.handle('gemini:check', (_e, crops) =>
    GEMINI.checkFaces({ key: geminiKeys.get(), crops: (crops || []).slice(0, 16), fetchFn: geminiFetch, base: geminiBase, state: geminiState })
  );

  ipcMain.handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, cacheDir: previews.cacheDir }));
  ipcMain.handle('update:check', async (_e, opts) => {
    const r = await runUpdateCheck();
    // bấm "Cập nhật ngay" trên bảng cập nhật: bắt đầu tải. Chỉ kiểm tra (download:false): không tải.
    if (r.ok && r.update && !(opts && opts.download === false)) startUpdateDownload(r.update);
    return r;
  });
  ipcMain.handle('update:state', () => publicUpdateState());
  ipcMain.handle('update:install', () => installUpdate({ relaunch: true }));
  ipcMain.handle('update:cancel', () => cancelUpdate());
  ipcMain.handle('update:open', (_e, url) => {
    // chỉ mở link tải từ GitHub, trang của Tùng Mũ Vàng (mọi tên miền con tungmuvang.in), Facebook, email liên hệ
    // và trang lấy khoá Gemini
    const u = String(url);
    if (
      /^https:\/\/(github\.com|objects\.githubusercontent\.com|([a-z0-9-]+\.)*tungmuvang\.in)(\/|$)/.test(u) ||
      /^https:\/\/www\.facebook\.com\/(TungMuVang|Tungmuvang2|share\/g\/[A-Za-z0-9]+)\/?$/.test(u) ||
      u === 'mailto:tungmuvang@gmail.com' ||
      u === 'https://aistudio.google.com/apikey'
    )
      return shell.openExternal(u);
  });
}

// ------------------------- Cập nhật -------------------------
async function runUpdateCheck() {
  try {
    const update = await checkForUpdate({
      repo: UPDATE_REPO,
      currentVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      fetchFn: (url, opts) => net.fetch(url, opts),
    });
    settings.set({ lastUpdateCheck: Date.now() });
    return { ok: true, current: app.getVersion(), update };
  } catch (err) {
    return { ok: false, current: app.getVersion(), error: String(err && err.message ? err.message : err) };
  }
}

function scheduleUpdateCheck(first = true) {
  const s = settings.get();
  if (s.autoUpdateCheck === false) return;
  const SIX_HOURS = 6 * 3600 * 1000;
  // mỗi lần mở app đều kiểm tra (sau vài giây), sau đó cứ 6 tiếng kiểm tra lại
  const wait = first ? 4000 : SIX_HOURS;
  setTimeout(async () => {
    if (settings.get().autoUpdateCheck !== false) {
      const r = await runUpdateCheck();
      // chỉ báo cho người dùng; tải về khi họ đã xem nội dung cập nhật và bấm "Cập nhật ngay"
      if (r.ok && r.update && r.update.version !== settings.get().skipVersion) send('update-available', { ...publicUpdateState(), ...r.update });
    }
    scheduleUpdateCheck(false); // app để mở lâu ngày vẫn được báo
  }, wait);
}

// ---- Thông báo từ Tùng Mũ Vàng (web/photopick/thongbao.json) ----
function scheduleNoticeCheck(first = true) {
  setTimeout(async () => {
    try {
      const n = await NOTICES.fetchNotice({
        fetchFn: (url, opts) => net.fetch(url, opts),
        version: app.getVersion(),
        platform: process.platform,
        seen: settings.get().seenNotices || [],
        // chạy thử (chưa đóng gói): TMV_NOTICE_URL=http://127.0.0.1:port/thongbao.json
        url: (!app.isPackaged && process.env.TMV_NOTICE_URL) || NOTICES.NOTICE_URL,
      });
      if (n) send('notice', n);
    } catch {
      /* không có mạng: lần sau */
    }
    scheduleNoticeCheck(false);
  }, first ? 8000 : 3 * 3600 * 1000);
}

// ---- Tự tải & cài bản mới ----
// status: idle | downloading | ready | error | installing
const upd = { status: 'idle', version: null, received: 0, total: 0, error: null, file: null, bundle: null, abort: null };

function updateCaps() {
  return AU.installMode({ platform: process.platform, execPath: process.execPath, productName: app.getName() });
}

function publicUpdateState() {
  const caps = updateCaps();
  return {
    canAuto: !!caps.mode,
    autoReason: caps.reason || '',
    status: upd.status,
    version: upd.version,
    received: upd.received,
    total: upd.total,
    error: upd.error,
  };
}

function updatesDir() {
  return path.join(app.getPath('userData'), 'updates');
}

/** Xoá các bản tải dở hoặc bản cũ còn sót lại. */
function cleanUpdatesDir() {
  try {
    fs.rmSync(updatesDir(), { recursive: true, force: true });
  } catch {
    /* bỏ qua */
  }
}

function runQuiet(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: 'ignore' });
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} thoát với mã ${code}`))));
  });
}

async function startUpdateDownload(update) {
  const caps = updateCaps();
  if (!caps.mode || !update || !update.installAsset) return false;
  if (upd.version === update.version && ['downloading', 'ready', 'installing'].includes(upd.status)) return true;
  if (upd.abort) upd.abort.abort();
  cleanUpdatesDir();
  const asset = update.installAsset;
  const dir = path.join(updatesDir(), update.version);
  Object.assign(upd, { status: 'downloading', version: update.version, received: 0, total: asset.size, error: null, file: null, bundle: null });
  const ac = new AbortController();
  upd.abort = ac;
  try {
    const { file } = await AU.downloadAsset({
      asset,
      dest: path.join(dir, asset.name),
      fetchFn: (url, opts) => net.fetch(url, opts),
      signal: ac.signal,
      onProgress: ({ received, total }) => {
        upd.received = received;
        upd.total = total;
        send('update-progress', { version: update.version, received, total });
      },
    });
    if (caps.mode === 'mac-bundle') {
      // giải nén sẵn để lúc khởi động lại chỉ cần thay app (ditto giữ nguyên symlink của framework)
      const out = path.join(dir, 'app');
      fs.mkdirSync(out, { recursive: true });
      await runQuiet('/usr/bin/ditto', ['-x', '-k', file, out]);
      const bundle = AU.findBundle(out);
      if (!bundle) throw new Error('Không tìm thấy app trong file tải về');
      upd.bundle = bundle;
      fs.rmSync(file, { force: true });
    }
    upd.file = file;
    upd.status = 'ready';
    upd.abort = null;
    send('update-ready', { version: update.version });
    return true;
  } catch (err) {
    upd.abort = null;
    if (ac.signal.aborted) {
      upd.status = 'idle';
      return false;
    }
    upd.status = 'error';
    upd.error = String(err && err.message ? err.message : err);
    send('update-error', { version: update.version, error: upd.error, page: update.page, asset: update.asset });
    return false;
  }
}

function cancelUpdate() {
  if (upd.abort) upd.abort.abort();
  upd.abort = null;
  Object.assign(upd, { status: 'idle', version: null, file: null, bundle: null, error: null });
  cleanUpdatesDir();
  return true;
}

/** Chạy bộ cài / script thay app. relaunch=true: mở lại app sau khi cài. */
function launchInstaller(relaunch) {
  const caps = updateCaps();
  if (caps.mode === 'win-nsis' && upd.file) {
    const p = spawn(upd.file, AU.winInstallArgs(relaunch), { detached: true, stdio: 'ignore' });
    p.on('error', () => shell.openPath(upd.file)); // dự phòng: mở bộ cài bình thường
    p.unref();
    return true;
  }
  if (caps.mode === 'mac-bundle' && upd.bundle) {
    const script = path.join(updatesDir(), 'swap.sh');
    fs.writeFileSync(
      script,
      AU.macSwapScript({ pid: process.pid, bundle: caps.bundle, newBundle: upd.bundle, relaunch, logFile: path.join(app.getPath('userData'), 'update.log') }),
      { mode: 0o755 }
    );
    spawn('/bin/bash', [script], { detached: true, stdio: 'ignore' }).unref();
    return true;
  }
  return false;
}

function installUpdate({ relaunch }) {
  if (upd.status !== 'ready') return { ok: false, error: 'Bản cập nhật chưa tải xong' };
  if (!launchInstaller(relaunch)) return { ok: false, error: 'Không chạy được bộ cài' };
  upd.status = 'installing';
  setTimeout(() => app.quit(), 300);
  return { ok: true };
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(() => {
    const userData = app.getPath('userData');
    settings = new Settings(userData);
    analysisCache.load(userData);
    app.setAboutPanelOptions({
      applicationName: 'TMV PhotoPick',
      applicationVersion: app.getVersion(),
      copyright: `© ${new Date().getFullYear()} Tùng Mũ Vàng. Bản quyền thuộc về Tùng Mũ Vàng.`,
      credits: 'Xem, lọc và gắn metadata ảnh siêu nhanh. Sử dụng ExifTool của Phil Harvey.',
      iconPath: path.join(RENDERER_DIR, 'icon.png'),
    });
    meta = new MetadataService();
    meta.forceSidecar = !!settings.get().forceSidecar;
    previews = new PreviewService({ meta, cacheDir: path.join(userData, 'cache'), nativeImage });
    loadCodes();
    registerProtocol();
    registerIpc();
    buildMenu();
    createWindow();
    setTimeout(() => previews.prune().catch(() => {}), 15000);
    cleanUpdatesDir();
    scheduleUpdateCheck();
    scheduleNoticeCheck();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  let ending = false;
  app.on('before-quit', (e) => {
    if (ending || !meta) return;
    e.preventDefault();
    ending = true;
    // đã tải xong bản mới mà người dùng chọn "Để sau": cài luôn khi tắt app (không mở lại)
    if (upd.status === 'ready') {
      try {
        if (launchInstaller(false)) upd.status = 'installing';
      } catch {
        /* lần sau thử lại */
      }
    }
    settings.flush();
    analysisCache.flush();
    Promise.race([meta.end(), new Promise((r) => setTimeout(r, 2000))]).finally(() => app.quit());
  });
}
