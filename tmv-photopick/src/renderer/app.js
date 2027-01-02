'use strict';
/* global rc */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const isMac = rc.platform === 'darwin';
  if (isMac) document.body.classList.add('mac');

  // ------------------------- Hiệu ứng khởi động -------------------------
  // Ảnh bay vào, xếp hàng, chấm sao rồi hiện logo (~3 giây). Bấm chuột / phím bất kỳ để bỏ qua.
  (function runSplash() {
    const sp = document.getElementById('splash');
    if (!sp) return;
    let off = false;
    try {
      off = localStorage.getItem('tmv.splash') === '0';
    } catch {
      /* bỏ qua */
    }
    if (off || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      sp.remove();
      return;
    }
    const stage = document.getElementById('sp-stage');
    const PAL = [
      ['#f7b267', '#f4845f', '#fff3c4', '#5b3a29'], ['#9bd1e5', '#d6eff6', '#fff8d6', '#3d6b4f'], ['#2b2d42', '#8d99ae', '#edf2f4', '#1b1c2b'],
      ['#ffcad4', '#f4acb7', '#fff0f3', '#9d8189'], ['#a8dadc', '#f1faee', '#ffd166', '#457b9d'], ['#ffb4a2', '#e5989b', '#ffe8d6', '#6d6875'],
      ['#caf0f8', '#90e0ef', '#ffffff', '#0077b6'], ['#f9c74f', '#f8961e', '#fff1c1', '#577590'], ['#d8e2dc', '#ffe5d9', '#fff', '#9d8189'],
      ['#cdb4db', '#ffc8dd', '#fff', '#6a4c93'], ['#e9edc9', '#ccd5ae', '#fefae0', '#606c38'], ['#264653', '#2a9d8f', '#e9c46a', '#1d3557'],
      ['#ffddd2', '#e29578', '#fff', '#006d77'], ['#bde0fe', '#a2d2ff', '#fff', '#3a5a40'], ['#fec89a', '#ffd7ba', '#fff', '#7f5539'],
    ];
    const COLS = 5, ROWS = 3, W = 104, H = 72, GAP = 14;
    const tiles = [];
    for (let i = 0; i < COLS * ROWS; i++) {
      const p = PAL[i % PAL.length];
      const el = document.createElement('div');
      el.className = 'sp-tile';
      el.style.background = `linear-gradient(180deg, ${p[0]}, ${p[1]})`;
      el.innerHTML = `<span class="sun" style="background:${p[2]}"></span><span class="mt" style="background:${p[3]}"></span><span class="st"></span>`;
      const c = i % COLS, r = Math.floor(i / COLS);
      const x = c * (W + GAP) - (COLS * W + (COLS - 1) * GAP) / 2;
      const y = r * (H + GAP) - (ROWS * H + (ROWS - 1) * GAP) / 2;
      const a = Math.random() * Math.PI * 2, d = 650 + Math.random() * 450;
      el.style.transform = `translate(${x + Math.cos(a) * d}px, ${y + Math.sin(a) * d}px) rotate(${Math.random() * 120 - 60}deg) scale(.6)`;
      el.style.transitionDelay = `${i * 55}ms`;
      el.dataset.to = `translate(${x}px, ${y}px) rotate(0deg) scale(1)`;
      stage.appendChild(el);
      tiles.push(el);
    }
    const timers = [];
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    let gone = false;
    const finish = () => {
      if (gone) return;
      gone = true;
      timers.forEach(clearTimeout);
      sp.classList.add('out');
      setTimeout(() => sp.remove(), 480);
      removeEventListener('keydown', finish, true);
    };
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        sp.classList.add('run');
        tiles.forEach((el) => {
          el.style.opacity = '1';
          el.style.transform = el.dataset.to;
        });
      })
    );
    // chấm sao lần lượt như đang chọn ảnh
    const order = [2, 6, 8, 12, 0, 10, 4, 13];
    order.forEach((n, k) =>
      later(1350 + k * 110, () => {
        const el = tiles[n];
        const stars = k < 3 ? 5 : k < 6 ? 4 : 3;
        el.querySelector('.st').textContent = '★'.repeat(stars) + '☆'.repeat(5 - stars);
        el.classList.add('rated');
        if (k < 3) el.classList.add('pick');
      })
    );
    later(2050, () => sp.classList.add('brand'));
    later(3150, finish);
    sp.addEventListener('click', finish);
    addEventListener('keydown', finish, true);
  })();

  const PC = '::pc'; // vị trí ảo "Máy tính" (ổ đĩa, thư mục người dùng)
  const LABELS = ['Red', 'Yellow', 'Green', 'Blue', 'Purple'];
  const LABEL_VI = { Red: 'Đỏ', Yellow: 'Vàng', Green: 'Xanh lá', Blue: 'Xanh dương', Purple: 'Tím' };
  const IPTC_KEYS = ['headline', 'caption', 'keywords', 'title', 'creator', 'credit', 'copyright', 'source', 'location', 'city', 'state', 'country', 'instructions'];
  const LIST_KEYS = new Set(['keywords', 'creator']);

  // ----------------------------- State -----------------------------
  const S = {
    settings: null,
    dir: null,
    listing: null,
    items: [], // tất cả ảnh trong thư mục
    byPath: new Map(),
    view: [], // sau lọc + sắp xếp
    viewIndex: new Map(), // path -> index trong view
    selected: new Set(),
    focus: -1,
    anchor: -1,
    filter: { tag: 'all', stars: new Set(), starsOn: false, labels: new Set(), labelsOn: false, type: '', q: '', ai: '', facets: {} },
    tabs: [],
    tab: -1,
    sort: 'date',
    cellW: 180,
    cellH: 224,
    cols: 1,
    metaLoading: false,
    loadToken: 0,
    iptcDirty: new Set(),
    loupeOpen: false,
    compareOpen: false,
    bursts: new Map(), // path -> { id, size }
    burstOpen: new Set(), // các loạt đang mở
  };

  // ----------------------------- Helpers -----------------------------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const fmtDate = (ms) => {
    if (!ms) return '';
    const d = new Date(ms);
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };
  const fmtSize = (b) => {
    if (b == null) return '';
    if (b < 1024) return b + ' B';
    if (b < 1024 ** 2) return (b / 1024).toFixed(0) + ' KB';
    if (b < 1024 ** 3) return (b / 1024 ** 2).toFixed(1) + ' MB';
    return (b / 1024 ** 3).toFixed(2) + ' GB';
  };
  const basename = (p) => p.split(/[\\/]/).pop();
  const previewUrl = (p) => `rc://preview/?p=${encodeURIComponent(p)}`;
  const typeOf = (it) => (it.video ? 'video' : it.raw ? 'raw' : /^\.(jpe?g)$/.test(it.ext) ? 'jpeg' : 'other');
  const mediaUrl = (p) => `rc://media/?p=${encodeURIComponent(p)}`;
  const fmtDur = (sec) => { sec = Math.round(sec || 0); const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), x = sec % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  // RAW + JPEG gộp: mọi thao tác áp dụng cho cả 2 file
  const withPairs = (list) => list.flatMap((it) => (it.pair ? [it.path, it.pair] : [it.path]));
  // mở chỉnh sửa / Camera Raw: ưu tiên file RAW
  const editPath = (it) => it.pair || it.path;

  let toastTimer = null;
  function toast(msg, { error = false, ms = 2600 } = {}) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.toggle('error', error);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), ms);
  }
  // Hiện to ở giữa phía dưới màn hình để biết vừa chấm sao / gắn nhãn / tag
  let markTimer = null;
  function flashMark(changes, count) {
    const el = $('#mark-flash');
    let html = '';
    if (changes.rating !== undefined) {
      const n = changes.rating;
      html = n
        ? `<span class="mf-stars">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span><span class="mf-text">${n} sao</span>`
        : `<span class="mf-stars"><span class="off">★★★★★</span></span><span class="mf-text">Đã xoá sao</span>`;
    } else if (changes.label !== undefined) {
      html = changes.label
        ? `<span class="dot lab-${changes.label}"></span><span class="mf-text">Nhãn ${LABEL_VI[changes.label] || changes.label}</span>`
        : `<span class="mf-text">Đã bỏ nhãn màu</span>`;
    } else if (changes.tagged !== undefined) {
      html = changes.tagged ? `<span class="mf-tag">✓</span><span class="mf-text">Đã tag</span>` : `<span class="mf-text">Đã bỏ tag</span>`;
    } else return;
    if (count > 1) html += `<span class="mf-count">${count} ảnh</span>`;
    el.innerHTML = html;
    el.hidden = false;
    el.classList.remove('show');
    void el.offsetWidth; // chạy lại hiệu ứng
    el.classList.add('show');
    clearTimeout(markTimer);
    markTimer = setTimeout(() => (el.hidden = true), 1400);
  }

  function status(msg) {
    $('#st-msg').textContent = msg || '';
  }

  // ------------------------- Thumbnail workers -------------------------
  // Thumbnail video: mở bằng thẻ <video>, tua tới ~10% (tối đa giây thứ 1), vẽ khung hình ra JPEG.
  function videoThumb(it) {
    return new Promise((resolve) => {
      const v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      v.crossOrigin = 'anonymous';
      let done = false;
      const end = (r) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        v.removeAttribute('src');
        v.load();
        resolve(r);
      };
      const t = setTimeout(() => end({ ok: false, error: 'Video mở quá lâu' }), 20000);
      v.onerror = () => end({ ok: false, error: 'Máy chưa phát được định dạng video này' });
      v.onloadedmetadata = () => {
        const cur = S.byPath.get(it.path) || it;
        it.duration = cur.duration = v.duration;
        v.currentTime = Math.min(1, (v.duration || 0) * 0.1);
      };
      v.onseeked = () => {
        try {
          const k = Math.min(1, 400 / Math.max(v.videoWidth, v.videoHeight));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(v.videoWidth * k));
          c.height = Math.max(1, Math.round(v.videoHeight * k));
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          c.toBlob((b) => (b ? b.arrayBuffer().then((buf) => end({ ok: true, buf })) : end({ ok: false, error: 'Không vẽ được khung hình' })), 'image/jpeg', 0.82);
        } catch (err) {
          end({ ok: false, error: String(err.message || err) });
        }
      };
      v.src = mediaUrl(it.path);
    });
  }

  const Thumbs = (() => {
    const N = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 1));
    const TIMEOUT = 25000; // một ảnh quá 25 giây (ổ chậm, file bị khoá, exiftool treo…) thì bỏ worker đó, thử lại
    const idle = [];
    const queue = []; // items
    const queued = new Set();
    const busy = new Set(); // path đang tạo thumbnail
    let nextId = 1;
    const pending = new Map(); // id -> { done, w, timer, path }
    function spawn() {
      const w = new Worker('thumbworker.js');
      w.onmessage = (e) => finish(e.data.id, e.data);
      w.onerror = () => {
        // worker hỏng: trả lỗi cho việc đang làm, thay worker mới
        for (const [id, p] of pending) if (p.w === w) finish(id, { ok: false, error: 'Lỗi tạo thumbnail', retry: true }, true);
      };
      idle.push(w);
      return w;
    }
    function finish(id, data, killed = false) {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      clearTimeout(p.timer);
      busy.delete(p.path);
      if (killed) {
        p.w.terminate();
        spawn();
      } else idle.push(p.w);
      p.done(data);
      pump();
    }
    for (let i = 0; i < N; i++) spawn();
    function pickNext() {
      // ưu tiên ảnh đang hiển thị trên màn hình
      let best = -1;
      for (let i = 0; i < queue.length; i++) {
        if (visibleSet.has(queue[i].path)) {
          best = i;
          break;
        }
      }
      if (best < 0) best = 0;
      return queue.splice(best, 1)[0];
    }
    function pump() {
      while (idle.length && queue.length) {
        const it = pickNext();
        queued.delete(it.path);
        if (it.thumbUrl || it.thumbError) continue;
        if (busy.has(it.path)) continue;
        const w = idle.pop();
        const id = nextId++;
        const token = S.loadToken;
        busy.add(it.path);
        const done = (res) => {
          if (token !== S.loadToken) return;
          const cur = S.byPath.get(it.path) || it; // thư mục được làm mới trong lúc chờ: cập nhật ảnh đang hiển thị
          if (res.ok) {
            const blob = new Blob([res.buf], { type: 'image/jpeg' });
            const url = URL.createObjectURL(blob);
            it.thumbUrl = url;
            if (cur !== it && cur.thumbKey === it.thumbKey && !cur.thumbUrl) cur.thumbUrl = url;
            // file vừa chép xong vài giây (có thể chưa ghi hết) thì không lưu cache
            if (Date.now() - (it.mtimeMs || 0) > 5000) rc.saveThumb(it.thumbKey, res.buf).catch(() => {});
          } else if (res.retry && !it.thumbRetried) {
            it.thumbRetried = true;
            Thumbs.request(it);
          } else {
            it.thumbError = res.error || 'Không đọc được ảnh';
          }
          updateCell(cur);
          updateProgress();
        };
        const timer = setTimeout(() => finish(id, { ok: false, error: 'Quá thời gian tạo thumbnail', retry: true }, true), TIMEOUT);
        pending.set(id, { done, w, timer, path: it.path });
        if (it.video) videoThumb(it).then((r) => finish(id, r), (err) => finish(id, { ok: false, error: String(err.message || err) }));
        else w.postMessage({ id, url: previewUrl(it.path) });
      }
      updateProgress();
    }
    return {
      request(it) {
        if (it.thumbUrl || it.thumbError || queued.has(it.path) || busy.has(it.path)) return;
        queued.add(it.path);
        queue.push(it);
        pump();
      },
      clear() {
        queue.length = 0;
        queued.clear();
      },
      get pending() {
        return queue.length + pending.size;
      },
      has(path) {
        return queued.has(path) || busy.has(path);
      },
    };
  })();

  // ------------------------- Folder loading -------------------------
  async function loadFolder(dir, { keepSelection = false } = {}) {
    let listing;
    try {
      listing = await rc.listFolder(dir);
    } catch (err) {
      // có thể là đường dẫn tới một file -> mở thư mục chứa nó
      const parent = dir.replace(/[\\/][^\\/]+$/, '');
      if (parent && parent !== dir) {
        try {
          listing = await rc.listFolder(parent);
          if (!/\.[A-Za-z0-9]{2,5}$/.test(dir)) toast('Không còn thư mục ' + basename(dir) + ', đã mở thư mục chứa nó', { ms: 5000 });
        } catch {
          /* bỏ qua */
        }
      }
      if (!listing) {
        toast('Không mở được thư mục: ' + dir, { error: true });
        return false;
      }
    }
    const sameDir = S.dir === listing.dir;
    const prevItems = sameDir ? S.byPath : new Map();
    if (!sameDir) {
      S.loadToken++;
      Thumbs.clear();
      for (const it of S.items) if (it.thumbUrl && it.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(it.thumbUrl);
      clearCells();
      $('#gridwrap').scrollTop = 0;
      S.filter.facets = {};
    }
    S.dir = listing.dir;
    S.listing = listing;
    const items = listing.files.map((f) => {
      const old = prevItems.get(f.path);
      if (old && old.mtimeMs === f.mtimeMs && old.size === f.size) return old;
      return { ...f, meta: old ? old.meta : null, thumbUrl: f.hasThumb ? `rc://thumb/${f.thumbKey}.jpg` : null };
    });
    S.items = items;
    S.byPath = new Map(items.map((i) => [i.path, i]));
    if (!sameDir) S.settings = await rc.getSettings(); // cập nhật danh sách "Gần đây"
    if (!sameDir || !keepSelection) {
      S.selected.clear();
      S.focus = -1;
      S.anchor = -1;
    } else {
      for (const p of [...S.selected]) if (!S.byPath.has(p)) S.selected.delete(p);
    }
    renderSidebar();
    if (!sameDir) renderVolumes();
    renderFolders();
    applyView({ keepFocus: sameDir });
    $('#empty').hidden = true;
    $('#nofiles').hidden = items.length > 0;
    document.title = `TMV PhotoPick — ${listing.dir}`;
    if (!sameDir && S.view.length) setFocus(0, { select: true });
    loadMeta();
    loadAnalysisCache();
    return true;
  }


  // ------------------------- Tab thư mục (giống Chrome) -------------------------
  // Mỗi tab là một thư mục, có lịch sử Quay lại / Tới riêng. Đóng hết tab -> về trang chủ app.
  const sameDir = (a, b) => !!a && !!b && (isWinPath(a) ? a.toLowerCase() === b.toLowerCase() : a === b);
  function isWinPath(d) { return /^[A-Za-z]:[\\/]/.test(d) || d.startsWith('\\\\'); }
  function saveTabView() {
    const t = S.tabs[S.tab];
    if (!t || !S.dir) return;
    t.scroll = gridwrap.scrollTop;
    const it = S.view[S.focus];
    t.focusPath = it ? it.path : '';
  }
  function restoreTabView(t) {
    if (!t) return;
    if (t.focusPath) {
      const i = S.view.findIndex((x) => x.path === t.focusPath);
      if (i >= 0) setFocus(i, { select: true });
    }
    if (t.scroll != null) requestAnimationFrame(() => { gridwrap.scrollTop = t.scroll; });
  }
  /**
   * Mở thư mục. opts.newTab: mở tab mới; opts.tabIndex: chuyển sang tab đó; opts.history: đi bằng nút Quay lại / Tới.
   * Thư mục đã mở ở tab khác thì chuyển sang tab đó.
   */
  async function openFolder(dir, opts = {}) {
    if (!dir) return false;
    const prev = S.dir;
    if (opts.keepSelection && sameDir(dir, prev)) return loadFolder(dir, opts);
    if (opts.tabIndex == null && !opts.newTab && !opts.history) {
      const j = S.tabs.findIndex((t) => sameDir(t.dir, dir));
      if (j >= 0 && j !== S.tab) return switchTab(j);
    }
    saveTabView();
    if (S.loupeOpen && !sameDir(dir, prev)) closeLoupe();
    const ok = dir === PC ? (resetToPC(), true) : await loadFolder(dir, opts);
    if (!ok) return false;
    const d = dir === PC ? PC : S.dir;
    let t;
    if (opts.tabIndex != null && S.tabs[opts.tabIndex]) {
      S.tab = opts.tabIndex;
      t = S.tabs[S.tab];
      t.dir = d;
      restoreTabView(t);
    } else if (opts.newTab || S.tab < 0 || !S.tabs[S.tab]) {
      t = { dir: d, back: [], fwd: [] };
      S.tabs.splice(S.tab + 1, 0, t);
      S.tab = S.tab + 1;
    } else {
      t = S.tabs[S.tab];
      if (!sameDir(t.dir, d)) {
        if (!opts.history) {
          t.back.push(t.dir);
          if (t.back.length > 50) t.back.shift();
          t.fwd = [];
        }
        t.dir = d;
      }
    }
    renderTabs();
    saveTabs();
    return true;
  }
  function switchTab(i) {
    const t = S.tabs[i];
    if (!t) return false;
    if (i === S.tab && sameDir(t.dir, S.dir)) return true;
    saveTabView();
    return openFolder(t.dir, { tabIndex: i });
  }
  function closeTab(i = S.tab) {
    if (!S.tabs[i]) return;
    if (i === S.tab) saveTabView();
    const wasActive = i === S.tab || S.tab < 0;
    S.tabs.splice(i, 1);
    if (wasActive) {
      S.tab = -1;
      activateFrom(Math.min(i, S.tabs.length - 1));
    } else if (i < S.tab) S.tab--;
    renderTabs();
    saveTabs();
  }
  /** Mở tab thứ i; thư mục không mở được (ổ cứng ngoài đã rút, thư mục bị xoá) thì bỏ tab đó, thử tab khác. */
  async function activateFrom(i) {
    while (S.tabs.length) {
      i = Math.min(Math.max(0, i), S.tabs.length - 1);
      if (await openFolder(S.tabs[i].dir, { tabIndex: i })) return true;
      S.tabs.splice(i, 1);
      renderTabs();
      saveTabs();
    }
    S.tab = -1;
    goHome();
    return false;
  }
  /** Màn hình "Máy tính": bỏ thư mục đang mở, hiện ổ đĩa / thư mục người dùng. */
  function resetToPC() {
    if (S.loupeOpen) closeLoupe();
    S.loadToken++;
    Thumbs.clear();
    for (const it of S.items) if (it.thumbUrl && it.thumbUrl.startsWith('blob:')) URL.revokeObjectURL(it.thumbUrl);
    clearCells();
    S.dir = null;
    S.listing = null;
    S.items = [];
    S.byPath = new Map();
    S.selected.clear();
    S.focus = -1;
    S.anchor = -1;
    S.filter.facets = {};
    gridwrap.scrollTop = 0;
    renderFolders();
    applyView();
    $('#empty').hidden = false;
    $('#nofiles').hidden = true;
    document.title = 'TMV PhotoPick';
    renderSidebar();
    renderVolumes();
    renderInfo();
    updateCount();
    rc.closeFolder().catch(() => {});
  }
  function goHome() {
    resetToPC();
    renderTabs();
  }
  function saveTabs() {
    rc.setSettings({ tabs: S.tabs.map((t) => t.dir), activeTab: S.tab }).then((x) => (S.settings = x)).catch(() => {});
  }
  function tabName(d) { return d === PC ? 'Máy tính' : basename(d) || d; }
  function renderTabs() {
    $('#tabs').innerHTML = S.tabs.map((t, i) =>
      `<div class="tab${i === S.tab ? ' on' : ''}" role="tab" aria-selected="${i === S.tab}" data-i="${i}" title="${esc(t.dir)}">${icon(t.dir === PC ? 'i-pc' : i === S.tab ? 'i-folder-open' : 'i-folder')}<span class="nm">${esc(tabName(t.dir))}</span><button class="x" data-close="${i}" title="Đóng tab (Ctrl/Cmd+W)">×</button></div>`).join('');
    const t = S.tabs[S.tab];
    $('#nav-back').disabled = !(t && t.back.length);
    $('#nav-fwd').disabled = !(t && t.fwd.length);
    $('#nav-up').disabled = !parentOf(curDir());
    renderCrumbs();
  }
  function navHistory(dir) {
    const t = S.tabs[S.tab];
    if (!t) return;
    const from = dir < 0 ? t.back : t.fwd, to = dir < 0 ? t.fwd : t.back;
    if (!from.length) return;
    const target = from.pop();
    to.push(t.dir);
    openFolder(target, { history: true }).then((ok) => {
      if (!ok) { from.push(target); to.pop(); renderTabs(); }
    });
  }
  $('#nav-back').onclick = () => navHistory(-1);
  $('#nav-fwd').onclick = () => navHistory(1);
  $('#nav-up').onclick = () => { const p = parentOf(curDir()); if (p) openFolder(p); };
  async function pickNewTab() {
    const p = await rc.pickFolder({ title: 'Mở thư mục trong tab mới', defaultPath: S.dir || S.settings.lastDir || undefined });
    if (p) openFolder(p, { newTab: true });
  }
  $('#tab-new').onclick = pickNewTab;
  // bấm chọn tab, nút giữa / × để đóng, kéo để đổi thứ tự
  $('#tabs').addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
  $('#tabs').addEventListener('auxclick', (e) => {
    const tab = e.target.closest('.tab');
    if (tab && e.button === 1) closeTab(Number(tab.dataset.i));
  });
  $('#tabs').addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const x = e.target.closest('[data-close]');
    if (x) return;
    const tab = e.target.closest('.tab');
    if (!tab) return;
    const i0 = Number(tab.dataset.i);
    const x0 = e.clientX;
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 6) return;
      moved = true;
      tab.classList.add('dragging');
      tab.style.transform = `translateX(${ev.clientX - x0}px)`;
    };
    const up = (ev) => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      if (!moved) return switchTab(i0);
      // vị trí mới: số tab có tâm nằm bên trái con trỏ
      const others = [...$$('#tabs .tab')].filter((el) => el !== tab);
      let j = others.filter((el) => { const r = el.getBoundingClientRect(); return r.left + r.width / 2 < ev.clientX; }).length;
      const cur = S.tabs[S.tab];
      const [t] = S.tabs.splice(i0, 1);
      S.tabs.splice(j, 0, t);
      S.tab = S.tabs.indexOf(cur);
      renderTabs();
      saveTabs();
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  });
  $('#tabs').addEventListener('click', (e) => {
    const x = e.target.closest('[data-close]');
    if (x) { e.stopPropagation(); closeTab(Number(x.dataset.close)); }
  });
  $('#tabs').addEventListener('dblclick', (e) => { if (!e.target.closest('.tab')) pickNewTab(); });
  $('#tabbar').addEventListener('dblclick', (e) => { if (e.target === $('#tabbar')) pickNewTab(); });

  // thanh địa chỉ: dán đường dẫn rồi Enter
  const addr = $('#addr');
  addr.addEventListener('focus', () => addr.select());
  addr.addEventListener('keydown', async (e) => {
    if (e.key === 'Escape') { addr.value = S.dir || ''; gridwrap.focus(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    let v = addr.value.trim().replace(/^["']+|["']+$/g, '').trim();
    if (/^file:\/\//i.test(v)) { try { v = decodeURIComponent(new URL(v).pathname).replace(/^\/([A-Za-z]:)/, '$1'); } catch (x) {} }
    if (!v) return;
    if (/^[A-Za-z]:$/.test(v)) v += '\\';
    const ok = await openFolder(v, { newTab: e.altKey || (isMac ? e.metaKey : e.ctrlKey) });
    if (ok) gridwrap.focus();
    else addr.select();
  });
  addr.addEventListener('blur', () => { addr.value = S.dir || ''; });

  // lọc sao / nhãn màu: chọn nhiều mức cùng lúc (như Photo Mechanic, Bridge)
  function renderFilterChips() {
    const f = S.filter;
    $$('#fs-chips button').forEach((b) => b.classList.toggle('on', f.stars.has(Number(b.dataset.v))));
    $$('#fl-chips button').forEach((b) => b.classList.toggle('on', f.labels.has(b.dataset.v)));
    $('#fs-on').checked = f.starsOn;
    $('#fl-on').checked = f.labelsOn;
    $('#fg-stars').classList.toggle('off', !f.starsOn);
    $('#fg-labels').classList.toggle('off', !f.labelsOn);
  }
  function chipClick(set, key, onKey) {
    return (e) => {
      const b = e.target.closest('button[data-v]');
      if (!b) return;
      const v = key === 'stars' ? Number(b.dataset.v) : b.dataset.v;
      const f = S.filter;
      if (f[set].has(v)) f[set].delete(v); else f[set].add(v);
      f[onKey] = f[set].size > 0;
      renderFilterChips();
      applyView();
    };
  }
  $('#fs-chips').addEventListener('click', chipClick('stars', 'stars', 'starsOn'));
  $('#fl-chips').addEventListener('click', chipClick('labels', 'labels', 'labelsOn'));
  $('#fs-on').onchange = (e) => { S.filter.starsOn = e.target.checked && S.filter.stars.size > 0; if (e.target.checked && !S.filter.stars.size) e.target.checked = false; renderFilterChips(); applyView(); };
  $('#fl-on').onchange = (e) => { S.filter.labelsOn = e.target.checked && S.filter.labels.size > 0; if (e.target.checked && !S.filter.labels.size) e.target.checked = false; renderFilterChips(); applyView(); };

  async function loadMeta() {
    const token = S.loadToken;
    const todo = S.items.filter((i) => !i.meta);
    if (!todo.length) return;
    S.metaLoading = true;
    // ưu tiên ảnh đang hiển thị
    todo.sort((a, b) => Number(visibleSet.has(b.path)) - Number(visibleSet.has(a.path)));
    const CHUNK = 32;
    let done = 0;
    for (let i = 0; i < todo.length; i += CHUNK) {
      const chunk = todo.slice(i, i + CHUNK);
      const res = await rc.readMeta(withPairs(chunk)).catch(() => []);
      if (token !== S.loadToken) {
        S.metaLoading = false;
        return;
      }
      const byFile = new Map(res.filter(Boolean).map((m) => [m.path, m]));
      for (const it of chunk) {
        const m = byFile.get(it.path);
        if (!m) continue;
        // RAW + JPEG: JPEG chưa có sao/nhãn/tag thì lấy từ file RAW (.xmp)
        const r = it.pair && byFile.get(it.pair);
        if (r) {
          if (!m.rating && r.rating) m.rating = r.rating;
          if (!m.label && r.label) m.label = r.label;
          if (!m.tagged && r.tagged) m.tagged = r.tagged;
        }
        it.meta = m;
        updateCell(it);
      }
      done += chunk.length;
      $('#st-progress').textContent = `Đang đọc metadata ${done}/${todo.length}…`;
      scheduleFacets(600);
      if (S.focus >= 0 && chunk.some((c) => c === S.view[S.focus])) renderInfo();
    }
    S.metaLoading = false;
    updateProgress();
    applyView({ keepFocus: true });
    if (S.focus >= 0) {
      scrollIntoView(S.focus);
      render();
    }
    renderInfo();
  }

  // ------------------------- Filter & sort -------------------------
  function passes(it) {
    const f = S.filter;
    const m = it.meta || {};
    if (f.tag === 'tagged' && !m.tagged) return false;
    if (f.tag === 'untagged' && m.tagged) return false;
    if (f.starsOn && f.stars.size && !f.stars.has(m.rating || 0)) return false; // chọn được nhiều mức sao cùng lúc
    if (f.labelsOn && f.labels.size && !f.labels.has(m.label || 'none')) return false;
    if (f.type && typeOf(it) !== f.type && !(it.pair && f.type === 'raw')) return false;
    if (!Facets.matches(it, f.facets, { typesOf })) return false; // máy ảnh, ống kính, ISO…
    if (f.ai) {
      const fl = it.flags;
      if (!fl) return false;
      if (f.ai === 'bad' && !fl.bad) return false;
      if (f.ai === 'good' && fl.bad) return false;
      if (f.ai === 'dup' && !fl.group) return false;
      if (f.ai === 'best' && !fl.best) return false;
      if (f.ai === 'blur' && !fl.blur) return false;
      if (f.ai === 'exposure' && !(fl.dark || fl.bright)) return false;
      if (f.ai === 'eyes' && !fl.eyes) return false;
    }
    if (f.q) {
      const q = f.q.toLowerCase();
      const iptc = m.iptc || {};
      const hay = [it.name, iptc.caption, iptc.headline, iptc.title, ...(iptc.keywords || [])].join('\n').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  const baseOf = (n) => n.replace(/\.[^.]+$/, '');
  const extRank = (it) => ({ jpeg: 0, raw: 1 })[typeOf(it)] ?? 2;
  const shotTime = (it) => (it.meta && it.meta.dateMs) || it.mtimeMs;
  function comparator(sort) {
    const d = shotTime;
    // cùng tên gốc: JPG đứng trước RAW
    const byName = (a, b) => collator.compare(baseOf(a.name), baseOf(b.name)) || extRank(a) - extRank(b) || collator.compare(a.name, b.name);
    switch (sort) {
      case 'date-desc': return (a, b) => d(b) - d(a) || byName(a, b);
      case 'name': return byName;
      case 'rating': return (a, b) => ((b.meta && b.meta.rating) || 0) - ((a.meta && a.meta.rating) || 0) || d(a) - d(b) || byName(a, b);
      case 'mtime': return (a, b) => a.mtimeMs - b.mtimeMs || byName(a, b);
      case 'size': return (a, b) => b.size - a.size || byName(a, b);
      default: return (a, b) => d(a) - d(b) || byName(a, b);
    }
  }
  function applyView({ keepFocus = true } = {}) {
    const focusPath = keepFocus && S.focus >= 0 && S.view[S.focus] ? S.view[S.focus].path : null;
    let view = S.items.filter(passes);
    if (S.sort === 'date' || S.sort === 'date-desc' || S.sort === 'seq') {
      // theo thứ tự chụp; trùng giây thì theo số file nối tiếp (xử lý máy ảnh quay vòng 9999 → 0001)
      view = SeqOrder.sortShots(view, { by: S.sort === 'seq' ? 'number' : 'shot', getTime: shotTime });
      if (S.sort === 'date-desc') view.reverse();
    } else view.sort(comparator(S.sort));
    // gom ảnh chụp liên tiếp: mỗi loạt chưa mở chỉ hiện 1 ảnh
    if (S.settings && S.settings.burstOn) {
      S.bursts = Burst.groupBursts(view, {
        gapMs: Number(S.settings.burstGap) || 1000,
        getTime: (it) => (it.meta && it.meta.dateMs) || NaN, // chỉ dùng giờ chụp thật trong EXIF
        camOf: (it) => (it.meta && (it.meta.serial || it.meta.camera)) || '',
        shotKey: (it) => it.path.slice(0, it.path.length - (it.ext || '').length).toLowerCase(),
      });
      view = Burst.collapse(view, S.bursts, S.burstOpen, (it) => (it.meta && it.meta.rating) || 0);
    } else S.bursts = new Map();
    S.view = view;
    S.viewIndex = new Map(view.map((it, i) => [it.path, i]));
    // bỏ chọn những ảnh bị ẩn bởi bộ lọc
    for (const p of [...S.selected]) if (!S.viewIndex.has(p)) S.selected.delete(p);
    S.focus = focusPath && S.viewIndex.has(focusPath) ? S.viewIndex.get(focusPath) : Math.min(S.focus, view.length - 1);
    layout();
    renderInfo();
    updateCount();
    scheduleFacets();
  }

  // ------------------------- Grid (virtualized) -------------------------
  const gridwrap = $('#gridwrap');
  const grid = $('#grid');
  const cells = new Map(); // path -> element
  let visibleSet = new Set();
  const GAP = 8;

  function clearCells() {
    for (const el of cells.values()) el.remove();
    cells.clear();
  }

  function layout() {
    const W = gridwrap.clientWidth - GAP;
    S.cellW = Number(S.settings ? S.settings.thumbSize : 180) || 180;
    S.cellH = S.cellW + 40;
    S.cols = Math.max(1, Math.floor(W / (S.cellW + GAP)));
    // giãn ô để lấp đầy bề ngang
    const extra = Math.floor((W - S.cols * (S.cellW + GAP)) / S.cols);
    S.cellW += extra;
    S.cellH = Math.round(S.cellW * 0.82) + 40;
    const rows = Math.ceil(S.view.length / S.cols);
    grid.style.height = rows * (S.cellH + GAP) + GAP + 'px';
    sizeFolders();
    for (const el of cells.values()) el.remove();
    cells.clear();
    render();
  }

  function render() {
    const top = Math.max(0, gridwrap.scrollTop - grid.offsetTop); // trừ phần thư mục con phía trên
    const h = gridwrap.clientHeight;
    const rowH = S.cellH + GAP;
    const firstRow = Math.max(0, Math.floor(top / rowH) - 2);
    const lastRow = Math.ceil((top + h) / rowH) + 2;
    const start = firstRow * S.cols;
    const end = Math.min(S.view.length, (lastRow + 1) * S.cols);
    const want = new Set();
    for (let i = start; i < end; i++) want.add(S.view[i].path);
    for (const [p, el] of cells) {
      if (!want.has(p)) {
        el.remove();
        cells.delete(p);
      }
    }
    // tập ảnh đang thực sự hiện trên màn hình (cho hàng đợi ưu tiên)
    const vs = new Set();
    const vStart = Math.floor(top / rowH) * S.cols;
    const vEnd = Math.min(S.view.length, Math.ceil((top + h) / rowH) * S.cols);
    for (let i = vStart; i < vEnd; i++) vs.add(S.view[i].path);
    visibleSet = vs;

    for (let i = start; i < end; i++) {
      const it = S.view[i];
      let el = cells.get(it.path);
      if (!el) {
        el = makeCell(it);
        cells.set(it.path, el);
        grid.appendChild(el);
      }
      const r = Math.floor(i / S.cols);
      const c = i % S.cols;
      el.style.transform = `translate(${GAP + c * (S.cellW + GAP)}px, ${GAP + r * rowH}px)`;
      el.style.width = S.cellW + 'px';
      el.style.height = S.cellH + 'px';
      el.dataset.index = i;
      el.classList.toggle('sel', S.selected.has(it.path));
      el.classList.toggle('focus', i === S.focus);
      if (!it.thumbUrl && !it.thumbError) Thumbs.request(it);
    }
    // nạp sẵn thumbnail phía dưới trong nền
    const ahead = Math.min(S.view.length, end + S.cols * 6);
    for (let i = end; i < ahead; i++) {
      const it = S.view[i];
      if (!it.thumbUrl && !it.thumbError) Thumbs.request(it);
    }
  }

  setInterval(() => {
    if (document.hidden || !cells.size) return;
    const now = Date.now();
    for (const [p, el] of cells) {
      const it = S.byPath.get(p);
      if (!it || it.thumbError) continue;
      const img = el.querySelector('img');
      if (!it.thumbUrl) {
        if (!Thumbs.has(p)) Thumbs.request(it);
      } else if (img && img.getAttribute('src') !== it.thumbUrl) {
        fillCell(el, it);
      } else if (img && img.classList.contains('loading')) {
        if (img.complete && img.naturalWidth) img.classList.remove('loading');
        else if (!img._since) img._since = now;
        else if (now - img._since > 8000) {
          img._since = now;
          img.removeAttribute('src');
          fillCell(el, it); // nạp lại; lỗi thì onerror sẽ tạo lại thumbnail
        }
      }
    }
  }, 2000);

  function starsHtml(n, { clickable = false } = {}) {
    let s = '';
    for (let i = 1; i <= 5; i++) s += `<span data-star="${i}" class="${i <= n ? 'on' : ''}">${i <= n ? '★' : '☆'}</span>`;
    return clickable ? s : s;
  }

  function makeCell(it) {
    const el = document.createElement('div');
    el.className = 'cell';
    el.draggable = true;
    el.dataset.path = it.path;
    el.innerHTML = `<div class="imgbox"><img class="loading" alt=""><div class="tagbox" title="Tag (T)">✓</div><div class="burst" hidden></div><div class="vdur" hidden></div></div>
      <div class="meta"><div class="row1"><span class="fname"></span><span class="badge"></span></div>
      <div class="row2"><span class="stars"></span><span class="chips"></span></div></div><div class="labelbar"></div>`;
    const img = $('img', el);
    img.onload = () => img.classList.remove('loading');
    img.onerror = () => {
      const cur = S.byPath.get(it.path) || it;
      if (cur.thumbUrl && !cur.thumbError && !cur.thumbReloaded) {
        // cache hỏng hoặc ảnh tạm đã bị thu hồi -> tạo lại một lần
        cur.thumbReloaded = true;
        cur.thumbUrl = null;
        Thumbs.request(cur);
      }
    };
    fillCell(el, it);
    return el;
  }

  function fillCell(el, it) {
    const m = it.meta || {};
    $('.fname', el).textContent = it.name;
    const badge = $('.badge', el);
    if (it.pair) {
      badge.textContent = it.pairName.slice(it.pairName.lastIndexOf('.') + 1).toUpperCase() + '+JPG';
      badge.className = 'badge raw pair';
      badge.title = `${it.name} + ${it.pairName}`;
    } else {
      badge.textContent = it.ext.replace('.', '').toUpperCase();
      badge.className = 'badge' + (it.raw ? ' raw' : '');
      badge.title = '';
    }
    $('.stars', el).innerHTML = starsHtml(m.rating || 0);
    $('.tagbox', el).classList.toggle('on', !!m.tagged);
    $('.labelbar', el).className = 'labelbar' + (m.label ? ' lab-' + m.label : '');
    const bg = S.bursts.get(it.path);
    const bEl = $('.burst', el);
    const bOpen = !!bg && S.burstOpen.has(bg.id);
    bEl.hidden = !bg || (bOpen && bg.id !== it.path && !isBurstHead(it, bg));
    if (bg) {
      bEl.textContent = bOpen ? `▾ ${bg.size}` : `▣ ${bg.size}`;
      bEl.title = bOpen ? `Loạt ${bg.size} ảnh chụp liên tiếp. Bấm để thu gọn` : `${bg.size} ảnh chụp liên tiếp. Bấm để xem cả loạt`;
      bEl.classList.toggle('open', bOpen);
    }
    el.classList.toggle('in-burst', bOpen);
    el.classList.toggle('is-video', !!it.video);
    const vd = $('.vdur', el);
    vd.hidden = !it.video;
    if (it.video) vd.textContent = it.duration || m.duration ? fmtDur(it.duration || m.duration) : 'VIDEO';
    $('.chips', el).innerHTML = chipsHtml(it.flags);
    el.classList.toggle('flag-bad', !!(it.flags && it.flags.bad));
    const img = $('img', el);
    const box = $('.imgbox', el);
    const errEl = $('.err', box);
    if (it.thumbError) {
      img.hidden = true;
      if (!errEl) box.insertAdjacentHTML('beforeend', `<div class="err">⚠ ${esc(it.thumbError).slice(0, 80)}</div>`);
    } else if (it.thumbUrl && img.getAttribute('src') !== it.thumbUrl) {
      img.hidden = false;
      img.classList.add('loading');
      img.src = it.thumbUrl;
    }
  }

  function updateCell(it) {
    const el = cells.get(it.path);
    if (el) fillCell(el, it);
  }

  function refreshSelectionClasses() {
    for (const [p, el] of cells) {
      const i = Number(el.dataset.index);
      el.classList.toggle('sel', S.selected.has(p));
      el.classList.toggle('focus', i === S.focus);
    }
  }

  let raf = 0;
  gridwrap.addEventListener('scroll', () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      render();
    });
  });
  new ResizeObserver(() => layout()).observe(gridwrap);

  function scrollIntoView(i) {
    const rowH = S.cellH + GAP;
    const r = Math.floor(i / S.cols);
    const y = grid.offsetTop + r * rowH;
    if (y < gridwrap.scrollTop) gridwrap.scrollTop = y;
    else if (y + rowH + GAP > gridwrap.scrollTop + gridwrap.clientHeight) gridwrap.scrollTop = y + rowH + GAP - gridwrap.clientHeight;
  }

  // ------------------------- Selection -------------------------
  function setFocus(i, { select = true, extend = false, toggle = false } = {}) {
    if (!S.view.length) return;
    i = Math.max(0, Math.min(S.view.length - 1, i));
    const it = S.view[i];
    if (extend && S.anchor >= 0) {
      S.selected.clear();
      const [a, b] = S.anchor < i ? [S.anchor, i] : [i, S.anchor];
      for (let k = a; k <= b; k++) S.selected.add(S.view[k].path);
    } else if (toggle) {
      if (S.selected.has(it.path)) S.selected.delete(it.path);
      else S.selected.add(it.path);
      S.anchor = i;
    } else if (select) {
      S.selected.clear();
      S.selected.add(it.path);
      S.anchor = i;
    }
    S.focus = i;
    scrollIntoView(i);
    render();
    refreshSelectionClasses();
    renderInfo();
    updateCount();
    if (S.loupeOpen) showLoupe();
  }

  /** Ảnh mục tiêu của thao tác: ảnh đang chọn, hoặc ảnh đang focus. */
  function targets() {
    if (S.selected.size) return S.view.filter((it) => S.selected.has(it.path));
    return S.focus >= 0 ? [S.view[S.focus]] : [];
  }

  // ảnh đầu tiên (trong thứ tự đang hiển thị) của một loạt đang mở: nơi đặt nút thu gọn
  function isBurstHead(it, g) {
    const i = S.viewIndex.get(it.path);
    if (i == null) return false;
    const prev = S.view[i - 1];
    return !prev || (S.bursts.get(prev.path) || {}).id !== g.id;
  }
  function toggleBurst(it) {
    const g = it && S.bursts.get(it.path);
    if (!g) return;
    if (S.burstOpen.has(g.id)) S.burstOpen.delete(g.id);
    else S.burstOpen.add(g.id);
    // giữ con trỏ ở ảnh vừa bấm (thu gọn thì về ảnh đại diện)
    applyView({ keepFocus: true });
    if (!S.viewIndex.has(it.path)) {
      const cover = S.view.find((x) => (S.bursts.get(x.path) || {}).id === g.id);
      if (cover) setFocus(S.viewIndex.get(cover.path));
    }
  }
  function setBurstMode(on) {
    S.burstOpen.clear();
    rc.setSettings({ burstOn: on }).then((st) => {
      S.settings = st;
      renderBurstUi();
      applyView({ keepFocus: true });
      if (on) {
        const groups = new Set([...S.bursts.values()].map((g) => g.id)).size;
        toast(groups ? `Đã gom ${groups} loạt ảnh chụp liên tiếp. Bấm số ▣ trên ảnh để xem cả loạt, nhấn B để bỏ gom.` : 'Không có ảnh nào chụp liên tiếp (theo giờ chụp trong EXIF).', { ms: 4500 });
      }
    });
  }
  function renderBurstUi() {
    const on = !!(S.settings && S.settings.burstOn);
    $('#btn-burst').classList.toggle('on', on);
    $('#burst-gap').hidden = !on;
    $('#burst-gap').value = String((S.settings && S.settings.burstGap) || 1000);
  }
  $('#btn-burst').onclick = () => setBurstMode(!S.settings.burstOn);
  $('#burst-gap').onchange = async (e) => {
    S.settings = await rc.setSettings({ burstGap: Number(e.target.value) });
    S.burstOpen.clear();
    applyView({ keepFocus: true });
  };

  grid.addEventListener('mousedown', (e) => {
    const el = e.target.closest('.cell');
    if (!el) return;
    const i = Number(el.dataset.index);
    if (e.target.closest('.burst') && e.button === 0) {
      e.preventDefault();
      e.stopPropagation();
      toggleBurst(S.view[i]);
      return;
    }
    if (e.target.closest('.tagbox')) {
      const it = S.view[i];
      const willTag = !(it.meta && it.meta.tagged);
      const list = S.selected.has(it.path) ? targets() : [it];
      writeMeta(list, { tagged: willTag });
      e.preventDefault();
      return;
    }
    const star = e.target.closest('[data-star]');
    if (star && S.selected.has(S.view[i].path)) {
      const n = Number(star.dataset.star);
      const it = S.view[i];
      writeMeta(targets(), { rating: it.meta && it.meta.rating === n ? 0 : n }, { flash: true });
      e.preventDefault();
      return;
    }
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (e.button === 2 && S.selected.has(S.view[i].path)) return;
    if (e.shiftKey) setFocus(i, { extend: true });
    else if (mod) setFocus(i, { toggle: true });
    else if (!(S.selected.has(S.view[i].path) && S.selected.size > 1)) setFocus(i);
    else {
      S.focus = i;
      refreshSelectionClasses();
      renderInfo();
    }
    gridwrap.focus();
  });
  grid.addEventListener('click', (e) => {
    const el = e.target.closest('.cell');
    if (!el || e.shiftKey || e.metaKey || e.ctrlKey || e.target.closest('.tagbox,[data-star]')) return;
    const i = Number(el.dataset.index);
    if (S.selected.size > 1 && S.selected.has(S.view[i].path)) setFocus(i);
  });
  grid.addEventListener('dblclick', (e) => {
    if (e.target.closest('.cell')) openLoupe();
  });
  gridwrap.addEventListener('mousedown', (e) => {
    if (e.target === gridwrap || e.target === grid) {
      S.selected.clear();
      refreshSelectionClasses();
      renderInfo();
      updateCount();
    }
  });
  grid.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.cell');
    if (!el) return;
    e.preventDefault();
    const i = Number(el.dataset.index);
    if (!S.selected.has(S.view[i].path)) setFocus(i);
    const list = targets();
    rc.contextMenu({ count: list.length, tagged: list.length > 0 && list.every((it) => it.meta && it.meta.tagged) });
  });
  grid.addEventListener('dragstart', (e) => {
    const el = e.target.closest('.cell');
    if (!el) return;
    e.preventDefault();
    const p = el.dataset.path;
    const files = withPairs(S.selected.has(p) ? targets() : [S.byPath.get(p)].filter(Boolean));
    rc.startDrag(files);
  });

  // ------------------------- Metadata writes -------------------------
  // ------------------------- Hoàn tác (Ctrl/Cmd+Z) -------------------------
  // Nhớ 50 thao tác gần nhất: chấm sao, nhãn màu, tag, chuyển vào Thùng rác.
  const UNDO = [];
  function pushUndo(rec) {
    UNDO.push({ ...rec, dir: S.dir });
    if (UNDO.length > 50) UNDO.shift();
  }
  const FIELD_NAMES = { rating: 'sao', label: 'nhãn màu', tagged: 'tag' };
  async function undoLast() {
    const rec = UNDO.pop();
    if (!rec) return toast('Không còn thao tác nào để hoàn tác');
    if (rec.type === 'meta') {
      if (rec.dir !== S.dir) {
        UNDO.push(rec);
        return toast('Thao tác gần nhất ở thư mục khác. Mở lại thư mục đó để hoàn tác.', { ms: 4000 });
      }
      let n = 0;
      for (const field of rec.fields) {
        const groups = new Map();
        for (const x of rec.items) {
          const it = S.byPath.get(x.path);
          if (!it) continue;
          const v = x.prev[field];
          if (!groups.has(v)) groups.set(v, []);
          groups.get(v).push(it);
        }
        for (const [v, list] of groups) {
          await writeMeta(list, { [field]: v }, { undo: false });
          n = Math.max(n, list.length);
        }
      }
      toast(`Đã hoàn tác ${rec.fields.map((f) => FIELD_NAMES[f]).join(', ')} của ${n} ảnh`);
    } else if (rec.type === 'trash') {
      toast('Đang lấy ảnh lại từ Thùng rác…');
      const r = await rc.untrash(rec.files);
      const back = (r.restored || []).filter((p) => rec.main.includes(p)).length;
      if (!r.ok || !back) {
        const why = r.denied ? ' (macOS chưa cho app đọc Thùng rác: mở Thùng rác, chuột phải ảnh → Đặt lại)' : ' Bạn mở Thùng rác rồi chọn Khôi phục / Đặt lại nhé.';
        return toast('Không lấy lại được ảnh từ Thùng rác.' + why, { error: true, ms: 8000 });
      }
      if (S.dir && rec.dir === S.dir) await openFolder(S.dir, { keepSelection: true });
      const miss = rec.main.length - back;
      toast(`Đã lấy lại ${back} ảnh từ Thùng rác${miss ? `, còn ${miss} ảnh chưa lấy lại được (mở Thùng rác để khôi phục)` : ''}`, { ms: 5000 });
    }
  }

  async function writeMeta(list, changes, { advance = false, flash = false, undo = true } = {}) {
    list = list.filter(Boolean);
    if (!list.length) return;
    const before = list.map((it) => [it, it.meta && { ...it.meta }]);
    if (flash) flashMark(changes, list.length);
    // cập nhật lạc quan để giao diện phản hồi tức thì
    for (const it of list) {
      it.meta = it.meta || { rating: 0, label: null, tagged: false, iptc: {} };
      if (changes.rating !== undefined) it.meta.rating = changes.rating;
      if (changes.label !== undefined) it.meta.label = changes.label;
      if (changes.tagged !== undefined) it.meta.tagged = changes.tagged;
      updateCell(it);
    }
    renderInfo({ keepForm: true });
    updateCount();
    scheduleFacets(300);
    if (S.loupeOpen) updateLoupeBar();
    if (S.compareOpen) renderCompare();
    if (advance && S.settings.autoNext && list.length === 1 && S.focus < S.view.length - 1) setFocus(S.focus + 1);
    const res = await rc.writeMeta(withPairs(list), changes);
    if (res.some((r) => r && r.guestLimit)) {
      for (const [it, m] of before) {
        it.meta = m;
        updateCell(it);
      }
      renderInfo({ keepForm: true });
      if (S.loupeOpen) updateLoupeBar();
      if (S.compareOpen) renderCompare();
      await refreshGuest();
      setLocked(true, { limit: true });
      return res;
    }
    if (undo) {
      const fields = ['rating', 'label', 'tagged'].filter((k) => changes[k] !== undefined);
      const empty = { rating: 0, label: null, tagged: false };
      if (fields.length) pushUndo({ type: 'meta', fields, items: before.map(([it, m]) => ({ path: it.path, prev: { ...empty, ...(m || {}) } })) });
    }
    if (isGuest() && changes.rating > 0) {
      const prevLeft = AUTH.guest.left;
      await refreshGuest();
      const left = AUTH.guest.left;
      if (left <= 100 && prevLeft > 100) toast(`Bản dùng thử còn chấm sao được ${left} ảnh. Đăng nhập Google để dùng không giới hạn (Trợ giúp → Thông tin bản quyền).`, { ms: 7000 });
    }
    const errs = res.filter((r) => r && r.error);
    for (const r of res) {
      if (!r || r.error) continue;
      const it = S.byPath.get(r.path);
      if (it) {
        it.meta = r;
        updateCell(it);
      }
    }
    if (errs.length) toast(`Lỗi ghi metadata ${errs.length} ảnh: ${errs[0].error}`, { error: true, ms: 6000 });
    // nếu đang lọc theo thuộc tính vừa đổi thì cập nhật lại danh sách
    const f = S.filter;
    if ((f.tag !== 'all' && changes.tagged !== undefined) || (f.starsOn && changes.rating !== undefined) || (f.labelsOn && changes.label !== undefined)) {
      // giữ ảnh hiện tại cho tới khi rời đi: chỉ cập nhật khi không ở chế độ loupe
      if (!S.loupeOpen) applyView({ keepFocus: true });
    }
    updateCount();
    return res;
  }

  function rate(n) {
    writeMeta(targets(), { rating: n }, { flash: true, advance: true });
  }
  function toggleTag() {
    const list = targets();
    if (!list.length) return;
    const allTagged = list.every((i) => i.meta && i.meta.tagged);
    writeMeta(list, { tagged: !allTagged }, { flash: true, advance: true });
  }
  function toggleLabel(label) {
    const list = targets();
    if (!list.length) return;
    const all = list.every((i) => i.meta && i.meta.label === label);
    writeMeta(list, { label: all ? null : label }, { flash: true, advance: true });
  }

  // ------------------------- Info panel -------------------------
  function renderInfo({ keepForm = false } = {}) {
    const it = S.focus >= 0 ? S.view[S.focus] : null;
    const m = (it && it.meta) || {};
    $('#info-name').textContent = it ? it.name : '—';
    $('#q-stars').innerHTML = it ? starsHtml(m.rating || 0) : '';
    $('#q-labels').innerHTML = it ? LABELS.map((l) => `<span class="dot lab-${l} ${m.label === l ? 'on' : ''}" data-label="${l}" title="${LABEL_VI[l]}"></span>`).join('') : '';
    const tb = $('#q-tag');
    tb.hidden = !it;
    tb.classList.toggle('on', !!m.tagged);
    const rows = [];
    if (it) {
      const add = (k, v) => v && rows.push(`<dt>${k}</dt><dd>${esc(v)}</dd>`);
      add('Ngày chụp', fmtDate(m.dateMs));
      add('Máy ảnh', [m.make && !(m.camera || '').toLowerCase().startsWith((m.make || '').toLowerCase().split(' ')[0]) ? m.make : '', m.camera].filter(Boolean).join(' '));
      add('Ống kính', m.lens);
      const exp = [m.shutter && `${m.shutter}s`, m.aperture && `f/${m.aperture}`, m.iso && `ISO ${m.iso}`, m.focal, m.expComp && m.expComp !== '0' ? `${m.expComp} EV` : ''].filter(Boolean).join('  ·  ');
      add('Phơi sáng', exp);
      add('Kích thước', m.width && m.height ? `${m.width} × ${m.height}` : '');
      add('Dung lượng', it.pair ? `${fmtSize(it.size)} + ${fmtSize(it.pairSize)} (RAW)` : fmtSize(it.size));
      if (it.pair) add('File RAW kèm theo', it.pairName);
      add('Serial', m.serial);
      if (it.ai) add('Phân tích', describeAi(it));
      add('Đường dẫn', it.path);
      if (m.error) add('Lỗi', m.error);
    }
    $('#exif').innerHTML = rows.join('');
    if (!keepForm) fillIptcForm();
  }

  function fillIptcForm() {
    const list = targets();
    const form = $('#iptc');
    S.iptcDirty.clear();
    $('#sel-count').textContent = list.length > 1 ? `${list.length} ảnh` : '';
    for (const key of IPTC_KEYS) {
      const el = form.elements[key];
      el.classList.remove('dirty');
      if (!list.length) {
        el.value = '';
        el.placeholder = '';
        el.disabled = true;
        continue;
      }
      el.disabled = false;
      const vals = list.map((it) => {
        const v = it.meta && it.meta.iptc ? it.meta.iptc[key] : '';
        return Array.isArray(v) ? v.join(', ') : v || '';
      });
      const same = vals.every((v) => v === vals[0]);
      el.value = same ? vals[0] : '';
      el.placeholder = same ? '' : '(nhiều giá trị khác nhau)';
    }
    $('#iptc-save').disabled = true;
  }

  $('#iptc').addEventListener('input', (e) => {
    const name = e.target.name;
    if (!name) return;
    S.iptcDirty.add(name);
    e.target.classList.add('dirty');
    $('#iptc-save').disabled = false;
  });
  // Code replacement ngay khi rời khỏi ô nhập
  $('#iptc').addEventListener('focusout', async (e) => {
    const el = e.target;
    if (!el.name || !/\\|\{/.test(el.value)) return;
    const v = await rc.applyCodes(el.value);
    if (v !== el.value) {
      el.value = v;
      S.iptcDirty.add(el.name);
      el.classList.add('dirty');
      $('#iptc-save').disabled = false;
    }
  });
  $('#iptc').addEventListener('submit', (e) => {
    e.preventDefault();
    saveIptc();
  });
  $('#iptc-revert').onclick = () => fillIptcForm();

  async function saveIptc() {
    const list = targets();
    if (!list.length || !S.iptcDirty.size) return;
    const form = $('#iptc');
    const iptc = {};
    for (const k of S.iptcDirty) iptc[k] = form.elements[k].value;
    const appendKeywords = $('#kw-append').checked;
    status(`Đang ghi metadata cho ${list.length} ảnh…`);
    const res = await writeMeta(list, { iptc, appendKeywords });
    status('');
    if (res && !res.some((r) => r && r.error)) toast(`Đã lưu metadata cho ${list.length} ảnh`);
    fillIptcForm();
  }

  $('#q-stars').addEventListener('click', (e) => {
    const s = e.target.closest('[data-star]');
    if (!s) return;
    const n = Number(s.dataset.star);
    const it = S.view[S.focus];
    writeMeta(targets(), { rating: it && it.meta && it.meta.rating === n ? 0 : n }, { flash: true });
  });
  $('#q-labels').addEventListener('click', (e) => {
    const d = e.target.closest('[data-label]');
    if (d) toggleLabel(d.dataset.label);
  });
  $('#q-tag').onclick = () => toggleTag();

  // ------------------------- Templates -------------------------
  function templates() {
    return S.settings.templates || {};
  }
  function renderTemplateSelects() {
    const names = Object.keys(templates()).sort(collator.compare);
    const opts = names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    $('#tpl-select').innerHTML = `<option value="">— Mẫu (template) —</option>${opts}`;
    $('#ing-tpl').innerHTML = `<option value="">— Không —</option>${opts}`;
    $('#ap-tpl').innerHTML = opts;
  }
  $('#tpl-load').onclick = () => {
    const t = templates()[$('#tpl-select').value];
    if (!t) return toast('Chọn một mẫu trước');
    const form = $('#iptc');
    for (const k of IPTC_KEYS) {
      if (t[k] == null || t[k] === '') continue;
      form.elements[k].value = t[k];
      form.elements[k].classList.add('dirty');
      S.iptcDirty.add(k);
    }
    $('#iptc-save').disabled = false;
  };
  $('#tpl-save').onclick = async () => {
    const name = await askName('Tên mẫu', $('#tpl-select').value || '');
    if (!name) return;
    const form = $('#iptc');
    const t = {};
    for (const k of IPTC_KEYS) t[k] = form.elements[k].value;
    const all = { ...templates(), [name]: t };
    S.settings = await rc.setSettings({ templates: all });
    renderTemplateSelects();
    $('#tpl-select').value = name;
    toast(`Đã lưu mẫu "${name}"`);
  };
  $('#tpl-del').onclick = async () => {
    const name = $('#tpl-select').value;
    if (!name) return;
    const r = await rc.confirm({ message: `Xoá mẫu "${name}"?`, buttons: ['Xoá', 'Huỷ'] });
    if (r !== 0) return;
    const all = { ...templates() };
    delete all[name];
    S.settings = await rc.setSettings({ templates: all });
    renderTemplateSelects();
  };

  function askName(title, value) {
    return new Promise((resolve) => {
      const d = document.createElement('dialog');
      d.className = 'dlg';
      d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><input id="nm" style="width:100%" value="${esc(value)}"><div class="dlg-actions"><button value="cancel" class="btn">Huỷ</button><button value="ok" class="btn primary">OK</button></div></form>`;
      document.body.appendChild(d);
      d.addEventListener('close', () => {
        const v = d.returnValue === 'ok' ? $('#nm', d).value.trim() : '';
        d.remove();
        resolve(v);
      });
      d.showModal();
      $('#nm', d).select();
    });
  }

  async function applyTemplateDialog() {
    const list = targets();
    if (!list.length) return toast('Chưa chọn ảnh nào');
    if (!Object.keys(templates()).length) return toast('Chưa có mẫu nào. Điền form IPTC rồi bấm "Lưu mẫu".');
    const d = $('#dlg-apply');
    $('#ap-desc').textContent = `Áp dụng cho ${list.length} ảnh đã chọn.`;
    if ($('#tpl-select').value) $('#ap-tpl').value = $('#tpl-select').value;
    d.returnValue = '';
    d.showModal();
    await new Promise((r) => d.addEventListener('close', r, { once: true }));
    if (d.returnValue !== 'ok') return;
    const t = templates()[$('#ap-tpl').value];
    if (!t) return;
    const iptc = {};
    for (const k of IPTC_KEYS) {
      if ($('#ap-skip-empty').checked && (t[k] == null || t[k] === '')) continue;
      iptc[k] = t[k] || '';
    }
    status(`Đang áp dụng mẫu cho ${list.length} ảnh…`);
    await writeMeta(list, { iptc, appendKeywords: $('#ap-append').checked });
    status('');
    toast(`Đã áp dụng mẫu cho ${list.length} ảnh`);
    fillIptcForm();
  }

  // ------------------------- Thống kê bộ ảnh -------------------------
  const fmtBytes = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : (b / 1048576).toFixed(b >= 104857600 ? 0 : 1) + ' MB');
  function statsScope() {
    const v = $('#st-scope').value;
    if (v === 'view') return S.view;
    if (v === 'sel') return S.view.filter((it) => S.selected.has(it.path));
    return S.items;
  }
  /** Danh sách thanh ngang: tên | thanh | số lượng (phần trăm ở tooltip). */
  function barList(title, rows, { total, color, empty = 'Không có dữ liệu' } = {}) {
    const max = Math.max(1, ...rows.map((r) => r[1]));
    const sum = total || rows.reduce((s, r) => s + r[1], 0) || 1;
    const body = rows.length
      ? rows.map(([name, n, c]) => {
        const pct = Math.round((100 * n) / sum);
        return `<div class="st-row" title="${esc(name)}: ${n} ảnh (${pct}%)"><span class="st-name">${c ? `<i class="st-sw" style="background:${c}"></i>` : ''}${esc(name)}</span><span class="st-track"><span class="st-bar" style="width:${(100 * n) / max}%;${color || c ? `background:${c || color}` : ''}"></span></span><span class="st-n">${n}</span></div>`;
      }).join('')
      : `<div class="muted small">${empty}</div>`;
    return `<section class="st-card"><h3>${title}</h3>${body}</section>`;
  }
  function renderStats() {
    const list = statsScope();
    const s = PhotoStats.compute(list);
    const box = $('#st-body');
    if (!s.total) {
      box.innerHTML = '<p class="muted">Không có ảnh nào trong phạm vi này.</p>';
      return;
    }
    const dt = (t) => new Date(t).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    const span = s.first && s.last ? Math.max(0, s.last - s.first) : 0;
    const spanTxt = span >= 86400000 ? `${Math.round(span / 86400000 * 10) / 10} ngày` : `${Math.floor(span / 3600000)} giờ ${Math.round((span % 3600000) / 60000)} phút`;
    const tile = (label, value, sub = '') => `<div class="st-tile"><div class="st-tl">${label}</div><div class="st-tv">${value}</div>${sub ? `<div class="st-ts">${sub}</div>` : ''}</div>`;
    const loading = S.metaLoading ? '<p class="muted small">Đang đọc thông tin ảnh, số liệu sẽ đầy đủ sau ít giây…</p>' : '';
    const LAB_C = { Red: '#e5484d', Yellow: '#e2b93b', Green: '#46a758', Blue: '#3e8ef7', Purple: '#8e4ec6' };
    const tl = s.timeline || [];
    const tlMax = Math.max(1, ...tl.map((x) => x[1]));
    const timeline = tl.length > 1
      ? `<section class="st-card st-wide"><h3>Số ảnh theo ${tl.unit}</h3><div class="st-tl-bars">${tl.map(([k, n]) => `<div class="st-col" title="${esc(k)}: ${n} ảnh"><span style="height:${(100 * n) / tlMax}%"></span></div>`).join('')}</div><div class="st-tl-axis"><span>${esc(tl[0][0])}</span><span>${esc(tl[tl.length - 1][0])}</span></div></section>`
      : '';
    box.innerHTML = `${loading}
      <div class="st-tiles">
        ${tile('Tổng số', s.total.toLocaleString('vi-VN'), [s.photos && `${s.photos} ảnh`, s.videos && `${s.videos} video`].filter(Boolean).join(' · '))}
        ${tile('Dung lượng', fmtBytes(s.bytes), [s.raw && `${s.raw} RAW`, s.jpeg && `${s.jpeg} JPG`].filter(Boolean).join(' · '))}
        ${tile('Thời gian chụp', s.first ? spanTxt : '—', s.first ? `${dt(s.first)} → ${dt(s.last)}` : 'Ảnh chưa có giờ chụp')}
        ${tile('Đã chọn', `${s.tagged} tag`, `${s.total - s.stars[0]} ảnh có sao`)}
      </div>
      ${timeline}
      <div class="st-grid">
        ${barList('Sao', [5, 4, 3, 2, 1, 0].map((r) => [r ? '★'.repeat(r) : 'Chưa có sao', s.stars[r]]).filter((r) => r[1]), { total: s.total })}
        ${barList('Nhãn màu', [...Object.entries(s.labels).map(([k, n]) => [LABEL_VI[k] || k, n, LAB_C[k]]), ['Không nhãn', s.noLabel, '#5c5f66']].filter((r) => r[1]), { total: s.total })}
        ${barList('Máy ảnh', s.cameras, { total: s.total })}
        ${barList('Ống kính', s.lenses, { total: s.photos })}
        ${barList('Tiêu cự', s.focal, { total: s.photos })}
        ${barList('ISO', s.iso, { total: s.photos })}
        ${barList('Khẩu độ', s.aperture, { total: s.photos })}
      </div>`;
  }
  function openStats() {
    const d = $('#dlg-stats');
    if (!S.items.length) return toast('Mở một thư mục ảnh trước đã');
    $('#st-scope').value = S.selected.size > 1 ? 'sel' : S.view.length < S.items.length ? 'view' : 'all';
    $('#st-scope option[value="sel"]').disabled = S.selected.size < 2;
    $('#st-title').textContent = 'Thống kê bộ ảnh · ' + basename(S.dir || '');
    renderStats();
    if (!d.open) d.showModal();
  }
  $('#st-scope').onchange = renderStats;

  // ------------------------- Copy file / tên ảnh -------------------------
  async function copyFilesToClipboard(list) {
    if (!list.length) return toast('Chưa chọn ảnh nào');
    const files = withPairs(list);
    if (files.length > 300) toast(`Đang copy ${files.length} file…`);
    const r = await rc.copyFilesToClipboard(files);
    if (!r || !r.ok) return toast('Không copy được: ' + ((r && r.error) || 'lỗi không rõ'), { error: true, ms: 6000 });
    const extra = r.count - list.length;
    toast(`Đã copy ${list.length} ảnh${extra > 0 ? ` (+${extra} file RAW / .xmp đi kèm)` : ''}. Sang ${isMac ? 'Finder' : 'Explorer'}, mở thư mục rồi nhấn ${isMac ? 'Cmd' : 'Ctrl'}+V để dán.`, { ms: 5000 });
  }
  /** Copy tên ảnh (không đuôi), ví dụ "TMV00012, TMV00015" để gửi khách hoặc dán vào bộ lọc Lightroom. */
  function copyNames(list) {
    if (!list.length) return toast('Chưa chọn ảnh nào');
    const names = [...new Set(list.map((it) => it.name.replace(/\.[^.]+$/, '')))];
    rc.copyText(names.join(', ')).then(() => toast(`Đã copy tên ${names.length} ảnh: ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''}`, { ms: 4000 }));
  }

  // ------------------------- Loupe -------------------------
  const lp = { zoom: false, scale: 0, token: 0 };
  function openLoupe() {
    if (S.focus < 0) return;
    S.loupeOpen = true;
    AN.hist = !!S.settings.loupeHist;
    $('#loupe').hidden = false;
    rc.loupeFullscreen && rc.loupeFullscreen(true); // ẩn thanh tiêu đề (nút thoát) để khỏi bấm nhầm
    showLoupe();
  }
  function stopLoupeVideo() {
    const vid = $('#lp-video');
    vid.pause();
    vid.removeAttribute('src');
    vid.dataset.path = '';
    vid.load();
    vid.hidden = true;
  }
  function closeLoupe() {
    if (SL.on) stopSlideshow({ close: false });
    stopLoupeVideo();
    S.loupeOpen = false;
    $('#loupe').hidden = true;
    rc.loupeFullscreen && rc.loupeFullscreen(false);
    setZoom(false);
    applyView({ keepFocus: true });
    gridwrap.focus();
  }
  function updateLoupeBar() {
    const it = S.view[S.focus];
    if (!it) return;
    const m = it.meta || {};
    $('#lp-name').textContent = it.name;
    $('#lp-stars').innerHTML = starsHtml(m.rating || 0);
    $('#lp-label').innerHTML = m.label ? `<span class="dot lab-${m.label}"></span> ${LABEL_VI[m.label] || m.label}` : '';
    $('#lp-tag').textContent = m.tagged ? '✓ TAGGED' : '';
    $('#lp-exif').textContent = [m.shutter && `${m.shutter}s`, m.aperture && `f/${m.aperture}`, m.iso && `ISO ${m.iso}`, m.focal, fmtDate(m.dateMs)].filter(Boolean).join('   ');
    $('#lp-pos').textContent = `${S.focus + 1} / ${S.view.length}`;
  }
  // Ảnh lớn đã tải + giải mã sẵn (ảnh đang xem và các ảnh kế bên): chuyển ảnh là hiện ngay.
  // Giữ dạng blob URL vì rc://preview không được trình duyệt cache.
  const LP_CACHE = new Map(); // path -> { url, img, done, ready }
  const LP_CACHE_MAX = 6;
  function loupePreload(p) {
    let e = LP_CACHE.get(p);
    if (e) {
      LP_CACHE.delete(p); // đưa lên mới nhất
      LP_CACHE.set(p, e);
      return e;
    }
    e = { url: '', img: null, done: false };
    e.ready = fetch(previewUrl(p))
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.blob();
      })
      .then((b) => {
        e.url = URL.createObjectURL(b);
        e.img = new Image();
        e.img.src = e.url;
        return e.img.decode().catch(() => {});
      })
      .then(() => {
        e.done = true;
        return e;
      });
    e.ready.catch(() => {
      if (LP_CACHE.get(p) === e) LP_CACHE.delete(p);
    });
    LP_CACHE.set(p, e);
    while (LP_CACHE.size > LP_CACHE_MAX) {
      const [k, old] = LP_CACHE.entries().next().value;
      LP_CACHE.delete(k);
      if (old.url && $('#lp-img').src !== old.url) URL.revokeObjectURL(old.url);
    }
    return e;
  }
  function showLoupe() {
    const it = S.view[S.focus];
    if (!it) return closeLoupe();
    updateLoupeBar();
    setZoom(false);
    const img = $('#lp-img');
    const vid = $('#lp-video');
    $('#loupe').classList.toggle('is-video', !!it.video);
    if (it.video) {
      ++lp.token;
      img.hidden = true;
      $('#lp-spin').hidden = true;
      $('#lp-clip').hidden = true;
      vid.hidden = false;
      if (vid.dataset.path !== it.path) {
        vid.dataset.path = it.path;
        vid.src = mediaUrl(it.path);
      }
      // trình chiếu: không tự phát (để chiếu tiếp), còn lại phát luôn
      if (!SL.on) vid.play().catch(() => {});
      return;
    }
    if (!vid.hidden) stopLoupeVideo();
    img.hidden = false;
    const token = ++lp.token;
    const e = loupePreload(it.path);
    const put = () => {
      if (token !== lp.token) return;
      img.classList.remove('thumb');
      img.src = e.url;
      $('#lp-spin').hidden = true;
      refreshAnalysis();
    };
    if (AN.clip) $('#lp-clip').hidden = true; // ảnh mới: ẩn lớp tô của ảnh cũ cho tới khi tính xong
    if (e.done) put();
    else {
      // chưa có ảnh lớn: hiện thumbnail phóng vừa màn hình, rồi thay bằng ảnh lớn
      if (it.thumbUrl) {
        img.classList.add('thumb');
        img.src = it.thumbUrl;
      }
      $('#lp-spin').hidden = false;
      e.ready.then(put, () => {
        if (token !== lp.token) return;
        $('#lp-spin').hidden = true;
        toast('Không tải được ảnh preview', { error: true });
      });
    }
    // tải trước ảnh kế bên (sau ảnh đang xem)
    e.ready.catch(() => {}).then(() => {
      if (token !== lp.token) return;
      for (const k of [S.focus + 1, S.focus - 1, S.focus + 2]) {
        const n = S.view[k];
        if (n && !n.video) loupePreload(n.path);
      }
    });
  }
  // ---- Trình chiếu toàn màn hình (Ctrl/Cmd+Shift+P) ----
  // Chạy trên màn ảnh lớn: tự chuyển ảnh, vẫn chấm sao / nhãn / tag được trong lúc chiếu.
  // Đang chọn nhiều ảnh thì chỉ chiếu các ảnh đó.
  const SL = { on: false, paused: false, timer: 0, paths: null, hudTimer: 0 };
  const slideSec = () => Math.min(30, Math.max(1, Number(S.settings.slideSec) || 3));
  function slideList() {
    return SL.paths ? SL.paths.filter((p) => S.viewIndex.has(p)) : S.view.map((it) => it.path);
  }
  function slideHud(extra = '') {
    const hud = $('#lp-slide-hud');
    const it = S.view[S.focus];
    if (!it) return;
    const list = slideList();
    const pos = list.indexOf(it.path) + 1;
    const m = it.meta || {};
    const stars = m.rating ? `<span class="st">${'★'.repeat(m.rating)}</span> · ` : '';
    hud.innerHTML = `${SL.paused ? '⏸ Tạm dừng' : '▶ Đang chiếu'} · ${pos}/${list.length} · ${stars}${slideSec()} giây/ảnh${extra ? ' · ' + extra : ''} · <b>Space</b> dừng/chạy · <b>+/−</b> nhanh/chậm · <b>Esc</b> thoát`;
    hud.hidden = false;
    hud.classList.remove('fade');
    clearTimeout(SL.hudTimer);
    if (!SL.paused) SL.hudTimer = setTimeout(() => hud.classList.add('fade'), 2200);
  }
  function slideSchedule() {
    clearTimeout(SL.timer);
    const bar = $('#lp-slide-bar');
    bar.classList.remove('run');
    if (!SL.on || SL.paused) return;
    void bar.offsetWidth; // chạy lại thanh tiến trình
    $('div', bar).style.animationDuration = slideSec() + 's';
    bar.classList.add('run');
    SL.timer = setTimeout(() => slideStep(1, true), slideSec() * 1000);
  }
  function slideStep(dir, auto = false) {
    const list = slideList();
    const cur = S.view[S.focus];
    let k = cur ? list.indexOf(cur.path) : -1;
    k += dir;
    if (k >= list.length) {
      if (auto) {
        SL.paused = true;
        slideSchedule();
        slideHud('Hết ảnh, nhấn Space để chiếu lại từ đầu');
        return;
      }
      k = list.length - 1;
    }
    if (k < 0) k = 0;
    const p = list[k];
    if (p != null && S.viewIndex.has(p)) setFocus(S.viewIndex.get(p), { select: !SL.paths });
    slideSchedule();
    slideHud();
  }
  function startSlideshow() {
    if (!S.view.length) return toast('Chưa có ảnh để trình chiếu');
    const sel = S.selected.size > 1 ? S.view.filter((it) => S.selected.has(it.path)).map((it) => it.path) : null;
    SL.paths = sel;
    SL.on = true;
    SL.paused = false;
    if (S.compareOpen) closeCompare();
    // bắt đầu từ ảnh đang chọn (trong danh sách chiếu), không thì từ ảnh đầu
    const cur = S.view[S.focus];
    const list = slideList();
    const start = !sel && cur && list.includes(cur.path) ? cur.path : list[0];
    setFocus(S.viewIndex.get(start), { select: !sel });
    if (lp.zoom) setZoom(false);
    $('#loupe').classList.add('slideshow');
    $('#lp-slide-bar').hidden = false;
    if (!S.loupeOpen) openLoupe();
    else showLoupe();
    slideSchedule();
    slideHud();
  }
  function stopSlideshow({ close = true } = {}) {
    SL.on = false;
    clearTimeout(SL.timer);
    clearTimeout(SL.hudTimer);
    $('#loupe').classList.remove('slideshow');
    $('#lp-slide-hud').hidden = true;
    $('#lp-slide-bar').hidden = true;
    $('#lp-slide-bar').classList.remove('run');
    if (close && S.loupeOpen) closeLoupe();
  }
  function setSlideSec(v) {
    v = Math.min(30, Math.max(1, v));
    S.settings.slideSec = v;
    rc.setSettings({ slideSec: v }).then((st) => (S.settings = st));
    slideSchedule();
    slideHud();
  }
  /** Phím trong lúc trình chiếu. Trả về true nếu đã xử lý. */
  function slideKey(e) {
    switch (e.key) {
      case 'Escape': stopSlideshow(); return true;
      case ' ': case 'k': case 'K': {
        const list = slideList();
        const cur = S.view[S.focus];
        if (SL.paused && cur && list.indexOf(cur.path) === list.length - 1) setFocus(S.viewIndex.get(list[0]), { select: !SL.paths }); // hết ảnh: chiếu lại
        SL.paused = !SL.paused;
        slideSchedule();
        slideHud();
        return true;
      }
      case 'ArrowRight': case 'ArrowDown': case 'PageDown': slideStep(1); return true;
      case 'ArrowLeft': case 'ArrowUp': case 'PageUp': slideStep(-1); return true;
      case '+': case '=': setSlideSec(slideSec() - 1); return true; // nhanh hơn
      case '-': case '_': setSlideSec(slideSec() + 1); return true; // chậm hơn
      default:
        if (handleRatingKeys(e, () => [S.view[S.focus]].filter(Boolean))) {
          setTimeout(() => slideHud(), 0);
          slideSchedule(); // chấm xong thì xem thêm trọn một lượt
          return true;
        }
        return false;
    }
  }
  $('#lp-stage').addEventListener('mousemove', () => SL.on && slideHud());

  // ---- Histogram + cảnh báo cháy sáng / quá tối (H, J) ----
  // Tính trên ảnh đã thu nhỏ (cạnh dài ≤ 1200px) nên nhanh; kết quả nhớ theo ảnh.
  const AN = { hist: false, clip: false, cache: new Map(), raf: 0 };
  async function analyzeImage(p, url) {
    let a = AN.cache.get(p);
    if (a) return a;
    const blob = await (await fetch(url || previewUrl(p))).blob();
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k));
    const cv = new OffscreenCanvas(w, h);
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close && bmp.close();
    const id = ctx.getImageData(0, 0, w, h);
    const d = id.data;
    const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256);
    const mask = new ImageData(w, h);
    const md = mask.data;
    let hi = 0, lo = 0;
    for (let i = 0; i < d.length; i += 4) {
      const R = d[i], G = d[i + 1], B = d[i + 2];
      r[R]++; g[G]++; b[B]++;
      l[(R * 54 + G * 183 + B * 19) >> 8]++;
      const mx = R > G ? (R > B ? R : B) : G > B ? G : B;
      if (mx >= 253) { md[i] = 255; md[i + 1] = 30; md[i + 2] = 30; md[i + 3] = 230; hi++; }
      else if (mx <= 3) { md[i] = 30; md[i + 1] = 110; md[i + 2] = 255; md[i + 3] = 230; lo++; }
    }
    const n = w * h;
    a = { w, h, r, g, b, l, mask, hiPct: (100 * hi) / n, loPct: (100 * lo) / n };
    AN.cache.set(p, a);
    if (AN.cache.size > 12) AN.cache.delete(AN.cache.keys().next().value);
    return a;
  }
  function drawHistogram(a) {
    const c = $('#lp-hist-c');
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 96);
    if (!a) return;
    // bỏ 2 cột đầu/cuối khi tìm đỉnh để cột cháy không đè bẹp phần còn lại
    let peak = 1;
    for (const arr of [a.r, a.g, a.b]) for (let i = 2; i < 254; i++) if (arr[i] > peak) peak = arr[i];
    const draw = (arr, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, 96);
      for (let i = 0; i < 256; i++) ctx.lineTo(i, 96 - Math.min(96, (arr[i] / peak) * 92));
      ctx.lineTo(255, 96);
      ctx.closePath();
      ctx.fill();
    };
    ctx.globalCompositeOperation = 'lighter';
    draw(a.r, 'rgba(230,60,60,.75)');
    draw(a.g, 'rgba(60,200,80,.75)');
    draw(a.b, 'rgba(70,110,255,.75)');
    ctx.globalCompositeOperation = 'source-over';
    const fmt = (v) => (v > 0 && v < 0.1 ? '<0.1' : v.toFixed(v < 10 ? 1 : 0));
    $('#lh-hi').textContent = `◼ Cháy ${fmt(a.hiPct)}%`;
    $('#lh-lo').textContent = `◼ Tối ${fmt(a.loPct)}%`;
    $('#lh-hi').classList.toggle('warn', a.hiPct >= 1);
    $('#lh-lo').classList.toggle('warn', a.loPct >= 1);
  }
  // lớp tô màu nằm đúng trên ảnh (kể cả khi zoom / kéo)
  function syncClipRect() {
    const cv = $('#lp-clip');
    const img = $('#lp-img');
    const stage = $('#lp-stage');
    if (!AN.clip || !S.loupeOpen || cv.hidden) { AN.raf = 0; return; }
    if (img.naturalWidth) {
      const ir = img.getBoundingClientRect(), sr = stage.getBoundingClientRect();
      // object-fit: contain -> vùng ảnh thật bên trong khung img
      const k = Math.min(ir.width / img.naturalWidth, ir.height / img.naturalHeight);
      const w = img.naturalWidth * k, h = img.naturalHeight * k;
      const x = ir.left - sr.left + (ir.width - w) / 2, y = ir.top - sr.top + (ir.height - h) / 2;
      const st = cv.style;
      const v = `${x}px,${y}px,${w}px,${h}px`;
      if (cv.dataset.r !== v) { cv.dataset.r = v; st.transform = `translate(${x}px, ${y}px)`; st.width = w + 'px'; st.height = h + 'px'; }
    }
    AN.raf = requestAnimationFrame(syncClipRect);
  }
  async function refreshAnalysis() {
    $('#lp-hist').hidden = !AN.hist;
    $('#lp-btn-hist').classList.toggle('on', AN.hist);
    $('#lp-btn-clip').classList.toggle('on', AN.clip);
    const cv = $('#lp-clip');
    if (!AN.hist && !AN.clip) { cv.hidden = true; return; }
    const it = S.view[S.focus];
    if (!it || !S.loupeOpen) return;
    if (it.video) {
      cv.hidden = true;
      if (AN.hist) drawHistogram(null);
      return;
    }
    const p = it.path;
    const e = LP_CACHE.get(p);
    let a;
    try {
      if (e && !e.done) await e.ready.catch(() => {});
      a = await analyzeImage(p, e && e.url);
    } catch (err) {
      cv.hidden = true;
      if (AN.hist) drawHistogram(null);
      return;
    }
    const cur = S.view[S.focus];
    if (!cur || cur.path !== p || !S.loupeOpen) return; // đã chuyển ảnh khác
    if (AN.hist) drawHistogram(a);
    if (AN.clip) {
      cv.width = a.w;
      cv.height = a.h;
      cv.getContext('2d').putImageData(a.mask, 0, 0);
      cv.dataset.r = '';
      cv.hidden = false;
      if (!AN.raf) AN.raf = requestAnimationFrame(syncClipRect);
    } else cv.hidden = true;
  }
  function toggleHist() {
    AN.hist = !AN.hist;
    rc.setSettings({ loupeHist: AN.hist }).then((st) => (S.settings = st));
    refreshAnalysis();
  }
  function toggleClip() {
    AN.clip = !AN.clip;
    if (AN.clip) toast('Đỏ = cháy sáng (mất chi tiết), xanh = quá tối. Nhấn J để tắt.', { ms: 3000 });
    refreshAnalysis();
  }
  $('#lp-btn-hist').onclick = toggleHist;
  $('#lp-btn-clip').onclick = toggleClip;

  // ---- Zoom trong ảnh lớn ----
  // lp.scale: tỉ lệ so với kích thước thật của ảnh (1 = 100%). Không zoom = vừa màn hình.
  const ZOOM_MAX = 4;
  function fitScale() {
    const stage = $('#lp-stage');
    const img = $('#lp-img');
    if (!img.naturalWidth) return 1;
    return Math.min(stage.clientWidth / img.naturalWidth, stage.clientHeight / img.naturalHeight, 1);
  }
  function showZoomLevel() {
    const el = $('#lp-zoom');
    if (!el) return;
    el.textContent = lp.zoom ? Math.round(lp.scale * 100) + '%' : '';
    el.classList.remove('flash');
    void el.offsetWidth;
    if (lp.zoom) el.classList.add('flash');
  }
  /** Zoom tới tỉ lệ scale, giữ nguyên điểm ảnh nằm dưới (cx, cy) (toạ độ màn hình). */
  function zoomTo(scale, cx, cy) {
    const stage = $('#lp-stage');
    const img = $('#lp-img');
    if (!img.naturalWidth) return;
    const fit = fitScale();
    scale = Math.min(ZOOM_MAX, scale);
    if (scale <= fit * 1.02) return setZoom(false);
    const sr = stage.getBoundingClientRect();
    if (cx == null) {
      cx = sr.left + sr.width / 2;
      cy = sr.top + sr.height / 2;
    }
    img.classList.remove('thumb');
    // điểm (theo pixel ảnh thật) đang nằm dưới con trỏ
    const r = img.getBoundingClientRect();
    const cur = r.width / img.naturalWidth || fit;
    const ax = Math.min(img.naturalWidth, Math.max(0, (cx - r.left) / cur));
    const ay = Math.min(img.naturalHeight, Math.max(0, (cy - r.top) / cur));
    lp.zoom = true;
    lp.scale = scale;
    stage.classList.add('zoom');
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    const ml = Math.max(0, (stage.clientWidth - w) / 2);
    const mt = Math.max(0, (stage.clientHeight - h) / 2);
    img.style.width = w + 'px';
    img.style.height = h + 'px';
    img.style.margin = `${mt}px 0 0 ${ml}px`;
    stage.scrollLeft = ax * scale + ml - (cx - sr.left);
    stage.scrollTop = ay * scale + mt - (cy - sr.top);
    showZoomLevel();
  }
  function setZoom(on, ev) {
    const stage = $('#lp-stage');
    const img = $('#lp-img');
    if (!on) {
      if (!lp.zoom) return;
      lp.zoom = false;
      lp.scale = 0;
      stage.classList.remove('zoom');
      img.style.width = img.style.height = img.style.margin = '';
      showZoomLevel();
      return;
    }
    zoomTo(1, ev && ev.clientX, ev && ev.clientY); // 100%
  }
  // ảnh nhỏ (thumbnail) được thay bằng ảnh lớn khi đang zoom: giữ nguyên kích thước hiển thị
  $('#lp-img').addEventListener('load', () => {
    const img = $('#lp-img');
    if (lp.zoom && img.naturalWidth) lp.scale = parseFloat(img.style.width) / img.naturalWidth;
  });
  {
    const stage = $('#lp-stage');
    let pan = null;
    stage.addEventListener('mousedown', (e) => {
      // nút giữa (bấm con lăn): vừa màn hình <-> 100% tại vị trí con trỏ
      if (e.button === 1) {
        e.preventDefault();
        setZoom(!lp.zoom, e);
        return;
      }
      if (e.button === 0 && lp.zoom) {
        pan = { x: e.clientX, y: e.clientY, sl: stage.scrollLeft, st: stage.scrollTop, moved: false };
        stage.classList.add('panning');
      }
    });
    stage.addEventListener('auxclick', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (!pan) return;
      const dx = e.clientX - pan.x;
      const dy = e.clientY - pan.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) pan.moved = true;
      stage.scrollLeft = pan.sl - dx;
      stage.scrollTop = pan.st - dy;
    });
    window.addEventListener('mouseup', () => {
      stage.classList.remove('panning');
      setTimeout(() => (pan = null), 0);
    });
    stage.addEventListener('click', (e) => {
      if (e.button !== 0 || (pan && pan.moved)) return;
      setZoom(!lp.zoom, e);
    });
    // Con lăn chuột: phóng to / thu nhỏ quanh con trỏ (mặc định), hoặc chuyển ảnh (tuỳ chọn trong Cài đặt)
    let navLock = 0;
    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const nav = S.settings && S.settings.loupeWheel === 'nav';
      if (nav && !e.ctrlKey && !lp.zoom) {
        if (Math.abs(e.deltaY) < 10 || Date.now() < navLock) return;
        navLock = Date.now() + 120;
        setFocus(S.focus + (e.deltaY > 0 ? 1 : -1));
        return;
      }
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; // chuột cũ báo theo dòng
      const factor = Math.exp(-Math.max(-300, Math.min(300, dy)) * 0.0022);
      const base = lp.zoom ? lp.scale : fitScale();
      zoomTo(base * factor, e.clientX, e.clientY);
    }, { passive: false });
    window.addEventListener('resize', () => lp.zoom && zoomTo(lp.scale));
  }
  $('#lp-close').onclick = closeLoupe;
  $('#lp-prev').onclick = () => setFocus(S.focus - 1);
  $('#lp-next').onclick = () => setFocus(S.focus + 1);

  // ------------------------- Compare -------------------------
  // views[i] = { z, x, y }: z = phóng to so với vừa khung, x/y = độ dịch tính theo tỉ lệ khung (để các ảnh khớp nhau)
  const cmp = { list: [], active: 0, views: [], sync: true };
  const CMP_MAX = 16;
  function cmpPaneView(i) {
    return cmp.views[i] || (cmp.views[i] = { z: 1, x: 0, y: 0 });
  }
  function clampView(v) {
    v.z = Math.min(CMP_MAX, Math.max(1, v.z));
    const lim = (v.z - 1) / 2; // không kéo ảnh ra khỏi khung
    v.x = Math.min(lim, Math.max(-lim, v.x));
    v.y = Math.min(lim, Math.max(-lim, v.y));
    return v;
  }
  function applyCmpViews() {
    $$('#cmp-grid .cmp-pane').forEach((pane, i) => {
      const v = cmpPaneView(i);
      const wrap = $('.imgwrap', pane);
      $('img', pane).style.transform = `translate(${v.x * wrap.clientWidth}px, ${v.y * wrap.clientHeight}px) scale(${v.z})`;
      pane.classList.toggle('zoomed', v.z > 1.001);
    });
    const v = cmpPaneView(cmp.active);
    $('#cmp-zoom').textContent = v.z > 1.001 ? `${Math.round(v.z * 100)}% khung` : 'Vừa khung';
  }
  /** Đổi view của 1 ảnh (hoặc tất cả khi bật đồng bộ). */
  function setCmpView(i, fn) {
    const idx = cmp.sync ? cmp.list.map((_, k) => k) : [i];
    for (const k of idx) cmp.views[k] = clampView(fn({ ...cmpPaneView(k) }));
    applyCmpViews();
  }
  /** Zoom giữ nguyên điểm dưới con trỏ (dx, dy tính theo tỉ lệ khung, tâm khung = 0). */
  function zoomCmpAt(i, z2, dx = 0, dy = 0) {
    setCmpView(i, (v) => {
      const z = Math.min(CMP_MAX, Math.max(1, z2));
      const k = z / v.z;
      return { z, x: dx - k * (dx - v.x), y: dy - k * (dy - v.y) };
    });
  }
  /** Mức 100% điểm ảnh của ảnh đang chọn (ít nhất gấp đôi). */
  function cmp100(i) {
    const pane = $$('#cmp-grid .cmp-pane')[i];
    const img = pane && $('img', pane);
    const wrap = pane && $('.imgwrap', pane);
    if (!img || !img.naturalWidth || !wrap.clientWidth) return 2;
    const fit = Math.min(wrap.clientWidth / img.naturalWidth, wrap.clientHeight / img.naturalHeight);
    return Math.max(2, Math.min(CMP_MAX, 1 / fit));
  }
  function toggleCmpZoom(i, dx = 0, dy = 0) {
    if (cmpPaneView(i).z > 1.001) setCmpView(i, () => ({ z: 1, x: 0, y: 0 }));
    else zoomCmpAt(i, cmp100(i), dx, dy);
  }
  const paneOf = (e) => {
    const pane = e.target.closest('.cmp-pane');
    const wrap = pane && $('.imgwrap', pane);
    if (!wrap || !wrap.contains(e.target)) return null;
    const r = wrap.getBoundingClientRect();
    return { i: Number(pane.dataset.i), r, dx: (e.clientX - r.left) / r.width - 0.5, dy: (e.clientY - r.top) / r.height - 0.5 };
  };
  $('#cmp-grid').addEventListener('wheel', (e) => {
    const p = paneOf(e);
    if (!p) return;
    e.preventDefault();
    const v = cmpPaneView(p.i);
    zoomCmpAt(p.i, v.z * Math.pow(1.0015, -e.deltaY), p.dx, p.dy);
  }, { passive: false });
  $('#cmp-grid').addEventListener('dblclick', (e) => {
    const p = paneOf(e);
    if (p) toggleCmpZoom(p.i, p.dx, p.dy);
  });
  $('#cmp-grid').addEventListener('mousedown', (e) => {
    const p = paneOf(e);
    if (!p || e.button !== 0 || cmpPaneView(p.i).z <= 1.001) return;
    e.preventDefault();
    const wrap = $('.imgwrap', $$('#cmp-grid .cmp-pane')[p.i]);
    wrap.classList.add('drag');
    let lx = e.clientX, ly = e.clientY;
    const move = (ev) => {
      const ddx = (ev.clientX - lx) / p.r.width, ddy = (ev.clientY - ly) / p.r.height;
      lx = ev.clientX; ly = ev.clientY;
      setCmpView(p.i, (v) => ({ ...v, x: v.x + ddx, y: v.y + ddy }));
    };
    const up = () => { wrap.classList.remove('drag'); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
  $('#cmp-sync').onchange = (e) => {
    cmp.sync = e.target.checked;
    if (cmp.sync) { // bật lại: mọi ảnh theo ảnh đang chọn
      const v = { ...cmpPaneView(cmp.active) };
      cmp.views = cmp.list.map(() => ({ ...v }));
      applyCmpViews();
    }
  };
  $('#cmp-fit').onclick = () => { cmp.views = []; applyCmpViews(); };
  window.addEventListener('resize', () => S.compareOpen && applyCmpViews());
  function openCompare() {
    let list = targets().filter((it) => !it.video);
    if (list.length < 2) {
      // không chọn đủ -> so sánh ảnh hiện tại với ảnh kế tiếp
      const a = S.view[S.focus];
      const b = S.view[S.focus + 1];
      list = [a, b].filter((it) => it && !it.video);
    }
    if (list.length < 2) return toast('Chọn 2–4 ảnh để so sánh');
    cmp.list = list.slice(0, 4);
    cmp.active = 0;
    cmp.views = [];
    S.compareOpen = true;
    $('#compare').hidden = false;
    renderCompare(true);
  }
  function closeCompare() {
    S.compareOpen = false;
    $('#compare').hidden = true;
    applyView({ keepFocus: true });
    gridwrap.focus();
  }
  function renderCompare(full = false) {
    const g = $('#cmp-grid');
    const n = cmp.list.length;
    g.style.gridTemplateColumns = `repeat(${n <= 2 ? n : 2}, 1fr)`;
    g.style.gridTemplateRows = n <= 2 ? '1fr' : '1fr 1fr';
    if (full) {
      g.innerHTML = cmp.list.map((it, i) => `<div class="cmp-pane" data-i="${i}"><div class="imgwrap"><img src="${previewUrl(it.path)}" alt="" draggable="false"></div><div class="cap"></div></div>`).join('');
      requestAnimationFrame(applyCmpViews);
    }
    $$('.cmp-pane', g).forEach((pane, i) => {
      const it = cmp.list[i];
      const m = it.meta || {};
      pane.classList.toggle('active', i === cmp.active);
      $('.cap', pane).innerHTML = `<b>${esc(it.name)}</b><span class="stars">${starsHtml(m.rating || 0)}</span>${m.label ? `<span class="dot lab-${m.label}"></span>` : ''}${m.tagged ? '<span class="lp-tag">✓</span>' : ''}`;
    });
    if (!full) applyCmpViews();
  }
  $('#cmp-grid').addEventListener('click', (e) => {
    const p = e.target.closest('.cmp-pane');
    if (!p) return;
    cmp.active = Number(p.dataset.i);
    renderCompare();
  });
  $('#cmp-close').onclick = closeCompare;

  // ------------------------- Keyboard -------------------------
  function handleRatingKeys(e, list) {
    const k = e.key;
    if (/^[0-5]$/.test(k)) {
      writeMeta(list(), { rating: Number(k) }, { flash: true, advance: !S.compareOpen });
      return true;
    }
    const labelKeys = { 6: 'Red', 7: 'Yellow', 8: 'Green', 9: 'Blue', p: 'Purple', P: 'Purple' };
    if (labelKeys[k]) {
      const l = list();
      const all = l.every((i) => i.meta && i.meta.label === labelKeys[k]);
      writeMeta(l, { label: all ? null : labelKeys[k] }, { flash: true, advance: !S.compareOpen });
      return true;
    }
    if (k === 't' || k === 'T') {
      const l = list();
      const all = l.every((i) => i.meta && i.meta.tagged);
      writeMeta(l, { tagged: !all }, { flash: true, advance: !S.compareOpen });
      return true;
    }
    return false;
  }

  // chọn ảnh hàng loạt (dùng chung cho phím tắt và menu)
  function selectPaths(paths) {
    S.selected = new Set(paths);
    refreshSelectionClasses();
    renderInfo();
    updateCount();
  }
  const selectAllView = () => selectPaths(S.view.map((it) => it.path));
  const selectNone = () => selectPaths([]);
  const selectTagged = () => selectPaths(S.view.filter((i) => i.meta && i.meta.tagged).map((i) => i.path));
  // ô gõ chữ thật sự (không tính thanh trượt, ô tick, nút chọn)
  const isTextField = (el) =>
    !!(el && el.matches && el.matches('input, textarea, [contenteditable="true"]') && !el.matches('[type=range], [type=checkbox], [type=radio], [type=button], [type=color]'));

  document.addEventListener('keydown', (e) => {
    const inField = e.target.matches('input, textarea, select') && !e.target.matches('[type=range], [type=checkbox]');
    const mod = isMac ? e.metaKey : e.ctrlKey;
    if (mod && !e.shiftKey && (e.key === 's' || e.key === 'S')) {
      e.preventDefault();
      saveIptc();
      return;
    }
    if ($$('dialog[open]').length) return;
    if (e.altKey && !mod && !inField && !S.loupeOpen && ['ArrowLeft', 'ArrowRight', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      if (e.key === 'ArrowUp') $('#nav-up').click(); else navHistory(e.key === 'ArrowLeft' ? -1 : 1);
      return;
    }
    // Ctrl/Cmd+A, Ctrl/Cmd+D, Ctrl/Cmd+Shift+T xử lý ngay tại đây: trên Windows, Chromium tự dùng
    // Ctrl+A để bôi đen chữ trên trang nên phím tắt của menu không chạy tới.
    if (mod && !e.altKey && !isTextField(e.target)) {
      const k = e.key.toLowerCase();
      if (k === 'a' && !e.shiftKey) {
        e.preventDefault();
        selectAllView();
        return;
      }
      if (k === 'd' && !e.shiftKey) {
        e.preventDefault();
        selectNone();
        return;
      }
      if (k === 't' && e.shiftKey) {
        e.preventDefault();
        selectTagged();
        return;
      }
    }
    if (inField) {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    if (mod || e.altKey) return;

    if (S.compareOpen) {
      if (e.key === 'Escape' || e.key === 'c' || e.key === 'C') closeCompare();
      else if (e.key === 'ArrowRight') { cmp.active = (cmp.active + 1) % cmp.list.length; renderCompare(); }
      else if (e.key === 'ArrowLeft') { cmp.active = (cmp.active - 1 + cmp.list.length) % cmp.list.length; renderCompare(); }
      else if (e.key === 'z' || e.key === 'Z') toggleCmpZoom(cmp.active);
      else if (e.key === '+' || e.key === '=') zoomCmpAt(cmp.active, cmpPaneView(cmp.active).z * 1.25);
      else if (e.key === '-' || e.key === '_') zoomCmpAt(cmp.active, cmpPaneView(cmp.active).z / 1.25);
      else if (!handleRatingKeys(e, () => [cmp.list[cmp.active]])) return;
      e.preventDefault();
      return;
    }

    if (S.loupeOpen && SL.on) {
      if (slideKey(e)) e.preventDefault();
      return;
    }
    if (S.loupeOpen) {
      switch (e.key) {
        case 'Escape': case ' ': case 'Enter': closeLoupe(); break;
        case 'ArrowRight': case 'ArrowDown': case 'PageDown': setFocus(S.focus + 1); break;
        case 'ArrowLeft': case 'ArrowUp': case 'PageUp': setFocus(S.focus - 1); break;
        case 'Home': setFocus(0); break;
        case 'End': setFocus(S.view.length - 1); break;
        case 'z': case 'Z': setZoom(!lp.zoom); break;
        case 'h': case 'H': toggleHist(); break;
        case 'j': case 'J': toggleClip(); break;
        case '+': case '=': zoomTo((lp.zoom ? lp.scale : fitScale()) * 1.25); break;
        case '-': case '_': if (lp.zoom) zoomTo(lp.scale / 1.25); break;
        case 'Delete': case 'Backspace': trashSelected(); break;
        default:
          if (!handleRatingKeys(e, () => [S.view[S.focus]].filter(Boolean))) return;
      }
      e.preventDefault();
      return;
    }

    const n = S.view.length;
    if (!n) return;
    const cur = S.focus < 0 ? 0 : S.focus;
    const ext = e.shiftKey;
    const rowsPerPage = Math.max(1, Math.floor(gridwrap.clientHeight / (S.cellH + GAP)));
    switch (e.key) {
      case 'ArrowRight': setFocus(S.focus < 0 ? 0 : cur + 1, { extend: ext }); break;
      case 'ArrowLeft': setFocus(cur - 1, { extend: ext }); break;
      case 'ArrowDown': setFocus(Math.min(n - 1, cur + S.cols), { extend: ext }); break;
      case 'ArrowUp': setFocus(Math.max(0, cur - S.cols), { extend: ext }); break;
      case 'PageDown': setFocus(Math.min(n - 1, cur + S.cols * rowsPerPage), { extend: ext }); break;
      case 'PageUp': setFocus(Math.max(0, cur - S.cols * rowsPerPage), { extend: ext }); break;
      case 'Home': setFocus(0, { extend: ext }); break;
      case 'End': setFocus(n - 1, { extend: ext }); break;
      case ' ': case 'Enter': openLoupe(); break;
      case 'c': case 'C': openCompare(); break;
      case 'b': case 'B': setBurstMode(!S.settings.burstOn); break;
      case 'Delete': case 'Backspace': trashSelected(); break;
      case 'Escape':
        S.selected.clear();
        refreshSelectionClasses();
        renderInfo();
        updateCount();
        break;
      default:
        if (!handleRatingKeys(e, targets)) return;
    }
    e.preventDefault();
  });

  // ------------------------- File operations -------------------------
  // Tiếng vò giấy rồi rơi "bịch" vào sọt rác, tạo bằng Web Audio (không cần file âm thanh)
  let audioCtx = null;
  function playTrashSound() {
    try {
      audioCtx = audioCtx || new AudioContext();
      const ac = audioCtx;
      if (ac.state === 'suspended') ac.resume();
      const t0 = ac.currentTime + 0.01;
      const out = ac.createGain();
      out.gain.value = 0.55;
      out.connect(ac.destination);
      const noise = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.5), ac.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      // vò giấy: vài tiếng sột soạt ngắn
      [0, 0.045, 0.085, 0.14, 0.2].forEach((dt, i) => {
        const src = ac.createBufferSource();
        src.buffer = noise;
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2200 + i * 450;
        bp.Q.value = 0.9;
        const g = ac.createGain();
        const t = t0 + dt;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.5 - i * 0.05, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.05 + i * 0.01);
        src.connect(bp).connect(g).connect(out);
        src.start(t, Math.random() * 0.3, 0.1);
      });
      // rơi vào sọt: tiếng "bịch" trầm + tiếng vỏ sọt rung
      const tl = t0 + 0.3;
      const o = ac.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(150, tl);
      o.frequency.exponentialRampToValueAtTime(55, tl + 0.16);
      const og = ac.createGain();
      og.gain.setValueAtTime(0, tl);
      og.gain.linearRampToValueAtTime(0.9, tl + 0.006);
      og.gain.exponentialRampToValueAtTime(0.001, tl + 0.22);
      o.connect(og).connect(out);
      o.start(tl);
      o.stop(tl + 0.25);
      const src = ac.createBufferSource();
      src.buffer = noise;
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900;
      const ng = ac.createGain();
      ng.gain.setValueAtTime(0, tl);
      ng.gain.linearRampToValueAtTime(0.35, tl + 0.004);
      ng.gain.exponentialRampToValueAtTime(0.001, tl + 0.12);
      src.connect(lp).connect(ng).connect(out);
      src.start(tl, 0, 0.15);
    } catch {
      /* máy không có âm thanh: bỏ qua */
    }
  }
  async function trashSelected() {
    const list = targets();
    if (!list.length) return;
    if (S.settings.confirmTrash !== false) {
      const r = await rc.confirm({
        message: list.length === 1 ? `Xoá "${list[0].name}"?` : `Xoá ${list.length} ảnh?`,
        detail: `Ảnh (kèm file RAW / .xmp đi kèm) được chuyển vào Thùng rác. Lỡ tay thì nhấn ${isMac ? 'Cmd' : 'Ctrl'}+Z để lấy lại.`,
        buttons: ['Xoá', 'Huỷ'],
        checkboxLabel: 'Không hỏi lại, lần sau bấm Delete là xoá luôn',
      });
      if (r.response !== 0) return;
      if (r.checked) {
        S.settings = await rc.setSettings({ confirmTrash: false });
        const c = $('#set-confirm-trash');
        if (c) c.checked = false;
        toast('Lần sau bấm Delete là xoá luôn. Muốn hỏi lại: Cài đặt → Chọn ảnh & metadata.', { ms: 4500 });
      }
    }
    const focusPath = S.view[Math.min(S.view.length - 1, S.focus + 1)];
    const res = await rc.trash(withPairs(list));
    const okRes = res.filter((x) => x.ok);
    if (okRes.length && S.settings.trashSound !== false) playTrashSound();
    if (okRes.length) pushUndo({ type: 'trash', main: okRes.map((x) => x.path), files: okRes.flatMap((x) => [x.path, ...(x.companions || [])]) });
    const errs = res.filter((x) => x.error);
    if (errs.length) toast(`Không xoá được ${errs.length} file: ${errs[0].error}`, { error: true });
    removeItems(res.filter((x) => x.ok).map((x) => x.path), focusPath && focusPath.path);
  }

  function removeItems(paths, nextFocusPath) {
    const set = new Set(paths);
    S.items = S.items.filter((i) => !set.has(i.path));
    for (const p of paths) {
      S.byPath.delete(p);
      S.selected.delete(p);
    }
    applyView({ keepFocus: false });
    let idx = nextFocusPath && S.viewIndex.has(nextFocusPath) ? S.viewIndex.get(nextFocusPath) : Math.min(S.focus, S.view.length - 1);
    if (S.view.length) setFocus(Math.max(0, idx));
    else if (S.loupeOpen) closeLoupe();
    $('#nofiles').hidden = S.items.length > 0 || !S.dir;
  }

  function previewName(template, it, seq) {
    if (!template.trim()) return it.name;
    const m = (it && it.meta) || {};
    const d = new Date(m.dateMs || it.mtimeMs);
    const ext = it.ext;
    const base = it.name.slice(0, it.name.length - ext.length);
    const v = {
      name: base, ext: ext.slice(1), EXT: ext.slice(1).toUpperCase(), folder: basename(S.dir || ''),
      YYYY: d.getFullYear(), YY: String(d.getFullYear()).slice(-2), MM: pad(d.getMonth() + 1), DD: pad(d.getDate()),
      hh: pad(d.getHours()), mm: pad(d.getMinutes()), ss: pad(d.getSeconds()),
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`,
      camera: m.camera || '', make: m.make || '', lens: m.lens || '', iso: m.iso || '', serial: m.serial || '', rating: m.rating || 0,
    };
    const out = template.replace(/\{([A-Za-z]+)(?::(\d+))?\}/g, (mm, k, w) => (k === 'seq' ? (w ? pad(seq, Number(w)) : String(seq)) : k in v ? String(v[k]) : mm));
    return out.replace(/[<>:"/\\|?*]/g, '_') + ext;
  }

  // Thứ tự đánh số {seq} khi copy / di chuyển / đổi tên
  function orderForSeq(list, order) {
    if (order === 'view') return list;
    if (order === 'name') return [...list].sort((a, b) => collator.compare(a.name, b.name));
    return SeqOrder.sortShots(list, { by: order === 'number' ? 'number' : 'shot', getTime: shotTime });
  }
  async function transferDialog(mode) {
    const list = targets();
    if (!list.length) return toast('Chưa chọn ảnh nào');
    const d = $('#dlg-transfer');
    const titles = { copy: 'Copy ảnh tới thư mục khác', move: 'Di chuyển ảnh', rename: 'Đổi tên hàng loạt' };
    $('#tr-title').textContent = titles[mode];
    $('#tr-desc').textContent = `${list.length} ảnh đã chọn (kèm file .xmp/.wav đi kèm).`;
    $('#tr-dest-row').hidden = mode === 'rename';
    const key = 'transfer_' + mode;
    const saved = S.settings[key] || {};
    $('#tr-dest').value = saved.dest || '';
    $('#tr-template').value = saved.template || (mode === 'rename' ? 'TMV_{seq:4}' : '');
    $('#tr-seq').value = saved.seq || 1;
    $('#tr-order').value = saved.order || 'shot';
    const ordered = () => orderForSeq(list, $('#tr-order').value);
    const upd = () => {
      const tpl = $('#tr-template').value;
      const start = Number($('#tr-seq').value) || 1;
      const l = ordered();
      const ex = esc(previewName(tpl, l[0], start));
      let html = `Ví dụ: <b>${esc(l[0].name)}</b> → <b>${ex}</b>`;
      if (l.length > 1) {
        const last = l[l.length - 1];
        html += `<br>…<br>Ảnh cuối: <b>${esc(last.name)}</b> → <b>${esc(previewName(tpl, last, start + l.length - 1))}</b>`;
      }
      $('#tr-example').innerHTML = html;
    };
    upd();
    $('#tr-template').oninput = upd;
    $('#tr-seq').oninput = upd;
    $('#tr-order').onchange = upd;
    $('#tr-pick').onclick = async () => {
      const p = await rc.pickFolder({ title: 'Chọn thư mục đích', defaultPath: $('#tr-dest').value || S.dir });
      if (p) $('#tr-dest').value = p;
    };
    d.returnValue = '';
    d.showModal();
    await new Promise((r) => d.addEventListener('close', r, { once: true }));
    if (d.returnValue !== 'ok') return;
    const dest = $('#tr-dest').value;
    if (mode !== 'rename' && !dest) return toast('Chưa chọn thư mục đích', { error: true });
    const template = $('#tr-template').value;
    const startSeq = Number($('#tr-seq').value) || 1;
    const order = $('#tr-order').value;
    S.settings = await rc.setSettings({ [key]: { dest, template, seq: startSeq, order } });
    const run = ordered();
    status('Đang xử lý…');
    const pairs = {};
    for (const it of run) if (it.pair) pairs[it.path] = [it.pair];
    const res = await rc.transfer(run.map((i) => i.path), { mode, destDir: dest, template, startSeq, pairs });
    status('');
    const errs = res.filter((r) => r.error);
    const ok = res.filter((r) => !r.error);
    if (errs.length) toast(`${errs.length} file lỗi: ${errs[0].error}`, { error: true, ms: 6000 });
    else toast(`Xong: ${ok.length} ảnh`);
    if (mode !== 'rename') maybeAskReview(ok.length);
    if (mode === 'move') removeItems(ok.map((r) => r.from));
    if (mode === 'rename') await openFolder(S.dir, { keepSelection: false });
  }



  // ------------------------- Phân tích tự động -------------------------
  const SENS = {
    low: { blur: 50, rel: 0.15, dark: 30, lo: 0.6, hi: 0.35, eye: 0.62, eye2: 0.7, ham: 4, dupSec: 30 },
    mid: { blur: 110, rel: 0.25, dark: 45, lo: 0.45, hi: 0.2, eye: 0.5, eye2: 0.58, ham: 7, dupSec: 60 },
    high: { blur: 220, rel: 0.35, dark: 60, lo: 0.3, hi: 0.12, eye: 0.42, eye2: 0.46, ham: 10, dupSec: 180 },
  };
  const FACE_V = 2; // khớp FACE_VERSION trong analyzeworker.js
  const AI = { running: false, cancel: false, workers: [], checks: { dup: true, blur: true, exp: true, eyes: true } };

  function popcount32(n) {
    n -= (n >>> 1) & 0x55555555;
    n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
    return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }
  function hamming(a, b) {
    if (!a || !b) return 64;
    return popcount32(parseInt(a.slice(0, 8), 16) ^ parseInt(b.slice(0, 8), 16)) + popcount32(parseInt(a.slice(8), 16) ^ parseInt(b.slice(8), 16));
  }
  /**
   * Điểm nhắm mắt của một khuôn mặt (0..1). Kết hợp điểm "chớp mắt" của AI với độ mở mí mắt đo bằng hình học,
   * bỏ qua mắt bị che khi mặt quay nghiêng, và trừ điểm khi người đó đang nhìn xuống hoặc cười híp mắt.
   */
  function eyeClosedScore(f) {
    if (f.el === undefined) return Math.min(f.l, f.r); // kết quả phân tích bản cũ
    const one = (blink, ear) => 0.5 * blink + 0.5 * Math.min(1, Math.max(0, (0.22 - ear) / 0.16));
    const L = one(f.l, f.el);
    const R = one(f.r, f.er);
    const wmax = Math.max(f.wl, f.wr);
    let s = f.wl < wmax * 0.55 ? R : f.wr < wmax * 0.55 ? L : Math.min(L, R);
    if (f.dn > 0.45) s -= 0.15; // đang nhìn xuống: mí mắt hạ nhưng không phải nhắm
    if (f.sm > 0.6 && f.sq > 0.35) s -= 0.1; // cười híp mắt
    return s;
  }
  // mặt đủ lớn để xét mắt
  const faceCounts = (f) => (f.px ? f.px >= 40 && f.size >= 0.02 : f.size >= 0.04);
  function faceClosed(f, th) {
    return faceCounts(f) && eyeClosedScore(f) >= (f.el === undefined ? th.eye : th.eye2);
  }
  // ảnh "nghi nhắm mắt" để gửi Gemini xem lại: có mặt gần ngưỡng hoặc vượt ngưỡng
  function eyeSuspect(a, th) {
    return !!(a.faces && a.fv >= FACE_V && a.faces.some((f) => faceCounts(f) && eyeClosedScore(f) >= th.eye2 - 0.15));
  }
  function closedFaces(a, th) {
    // đã có kết quả Gemini thì tin Gemini
    if (a.gem && Array.isArray(a.gem.eyes)) return a.gem.eyes.filter((e) => e === 'closed').length;
    return (a.faces || []).filter((f) => faceClosed(f, th)).length;
  }

  /** Gắn cờ cho từng ảnh dựa trên kết quả phân tích + độ nhạy + các mục người dùng bật. */
  function classifyAll() {
    const th = SENS[S.settings.aiSens || 'mid'] || SENS.mid;
    const ck = S.settings.aiChecks || AI.checks;
    const withAi = S.items.filter((i) => i.ai);
    const sharps = withAi.map((i) => i.ai.sharp).sort((a, b) => a - b);
    const median = sharps.length ? sharps[Math.floor(sharps.length / 2)] : 0;
    for (const it of S.items) {
      const a = it.ai;
      if (!a) {
        it.flags = null;
        continue;
      }
      const f = {};
      const dark = a.mean < th.dark || a.lo > th.lo;
      if (ck.exp) {
        f.dark = dark;
        f.bright = a.hi > th.hi || a.mean > 225;
      }
      // ảnh tối tự nhiên có ít chi tiết -> chỉ so ngưỡng tuyệt đối, không so với các ảnh khác
      if (ck.blur) f.blur = a.sharp < th.blur || (!dark && withAi.length >= 6 && a.sharp < median * th.rel && a.sharp < th.blur * 3);
      if (ck.eyes && a.faces) {
        f.eyesN = closedFaces(a, th);
        f.eyes = f.eyesN > 0;
        f.gem = !!a.gem;
      }
      it.flags = f;
    }
    // ---- Nhóm ảnh trùng / gần giống (theo thời gian chụp + dHash) ----
    if (ck.dup) {
      const order = withAi.slice().sort((x, y) => ((x.meta && x.meta.dateMs) || x.mtimeMs) - ((y.meta && y.meta.dateMs) || y.mtimeMs));
      const parent = new Map(order.map((i) => [i.path, i.path]));
      const find = (p) => {
        while (parent.get(p) !== p) {
          parent.set(p, parent.get(parent.get(p)));
          p = parent.get(p);
        }
        return p;
      };
      const union = (a, b) => parent.set(find(a), find(b));
      const t = (i) => (i.meta && i.meta.dateMs) || null;
      for (let i = 0; i < order.length; i++) {
        for (let j = i + 1; j < Math.min(order.length, i + 15); j++) {
          const ti = t(order[i]);
          const tj = t(order[j]);
          if (ti && tj && tj - ti > th.dupSec * 1000) break;
          if (hamming(order[i].ai.hash, order[j].ai.hash) <= th.ham) union(order[i].path, order[j].path);
        }
      }
      // ảnh giống hệt nhau (copy) dù chụp ở thời điểm khác
      const exact = new Map();
      for (const it of order) {
        const k = it.ai.hash + '|' + it.ai.w + 'x' + it.ai.h;
        if (exact.has(k) && hamming(it.ai.hash, exact.get(k).ai.hash) === 0) union(it.path, exact.get(k).path);
        else exact.set(k, it);
      }
      const groups = new Map();
      for (const it of order) {
        const r = find(it.path);
        if (!groups.has(r)) groups.set(r, []);
        groups.get(r).push(it);
      }
      let gid = 0;
      for (const g of groups.values()) {
        if (g.length < 2) continue;
        gid++;
        const score = (it) => {
          const f = it.flags;
          const a = it.ai;
          // nét hơn thì tốt hơn, nhưng trừ điểm theo mức cháy sáng / tối đen / lệch sáng
          let sc = Math.log(1 + a.sharp) - 6 * a.hi - 3 * a.lo - Math.abs(a.mean - 120) / 80;
          if (a.faces) sc -= 3 * closedFaces(a, th);
          if (f.blur) sc -= 1;
          if (it.meta && it.meta.rating) sc += it.meta.rating; // ưu tiên ảnh bạn đã chấm sao
          if (it.meta && it.meta.tagged) sc += 5;
          return sc;
        };
        const best = g.reduce((b, x) => (score(x) > score(b) ? x : b), g[0]);
        for (const it of g) {
          it.flags.group = gid;
          it.flags.groupSize = g.length;
          it.flags.best = it === best;
          it.flags.dup = it !== best;
        }
      }
    }
    for (const it of S.items) {
      const f = it.flags;
      if (f) f.bad = !!(f.blur || f.dark || f.bright || f.eyes || f.dup);
    }
  }

  function chipsHtml(f) {
    if (!f) return '';
    const c = [];
    if (f.best) c.push(`<span class="chip best" title="Tấm đẹp nhất trong nhóm ${f.groupSize} ảnh giống nhau">★ ĐẸP NHẤT</span>`);
    if (f.dup) c.push(`<span class="chip dup" title="Giống ${f.groupSize - 1} ảnh khác">TRÙNG</span>`);
    if (f.blur) c.push('<span class="chip bad">MỜ</span>');
    if (f.dark) c.push('<span class="chip bad">TỐI</span>');
    if (f.bright) c.push('<span class="chip bad">CHÁY</span>');
    if (f.eyes) c.push(`<span class="chip eyes"${f.gem ? ' title="Gemini đã xác nhận"' : ''}>NHẮM MẮT${f.gem ? ' ✓' : ''}</span>`);
    return c.join('');
  }

  function describeAi(it) {
    const a = it.ai;
    const f = it.flags || {};
    const parts = [];
    parts.push(`Độ nét ${a.sharp}${f.blur ? ' (mờ)' : ''}`);
    parts.push(`sáng ${Math.round((a.mean / 255) * 100)}%${f.dark ? ' (tối)' : f.bright ? ' (cháy sáng)' : ''}`);
    if (a.faces) parts.push(`${a.faces.length} khuôn mặt${f.eyesN ? `, ${f.eyesN} nhắm mắt` : ''}${a.gem ? ' (Gemini đã xem lại)' : ''}`);
    if (f.group) parts.push(`nhóm ${f.groupSize} ảnh giống nhau${f.best ? ' (đẹp nhất)' : ''}`);
    return parts.join(' · ');
  }

  async function loadAnalysisCache() {
    const token = S.loadToken;
    const keys = S.items.map((i) => i.thumbKey);
    if (!keys.length) return;
    const map = await rc.analysisGet(keys).catch(() => ({}));
    if (token !== S.loadToken) return;
    let n = 0;
    for (const it of S.items) {
      if (map[it.thumbKey]) {
        it.ai = map[it.thumbKey];
        n++;
      }
    }
    if (n) {
      // chờ metadata (ngày chụp) để nhóm ảnh trùng chính xác
      const wait = () => (S.metaLoading ? setTimeout(wait, 300) : refreshAi());
      wait();
    }
  }

  function refreshAi() {
    classifyAll();
    for (const it of S.items) updateCell(it);
    applyView({ keepFocus: true });
    renderAiSummary();
  }

  function aiWorkers(n) {
    while (AI.workers.length < n) AI.workers.push(new Worker('analyzeworker.js'));
    return AI.workers.slice(0, n);
  }
  function analyzeWith(w, it, wantFaces) {
    return new Promise((resolve) => {
      const id = Math.random();
      const fn = (e) => {
        if (e.data.id !== id) return;
        w.removeEventListener('message', fn);
        resolve(e.data);
      };
      w.addEventListener('message', fn);
      w.postMessage({ id, url: previewUrl(it.path), wantFaces });
    });
  }

  function openAiDialog() {
    if (!S.items.length) return toast('Mở một thư mục ảnh trước');
    const d = $('#dlg-ai');
    const ck = S.settings.aiChecks || AI.checks;
    $('#ai-dup').checked = ck.dup !== false;
    $('#ai-blur').checked = ck.blur !== false;
    $('#ai-exp').checked = ck.exp !== false;
    $('#ai-eyes').checked = ck.eyes !== false;
    $('#ai-sens').value = S.settings.aiSens || 'mid';
    const done = S.items.filter((i) => i.ai).length;
    $('#ai-desc').textContent = `${S.items.length} ảnh trong thư mục${done ? `, đã phân tích ${done}` : ''}.`;
    $('#ai-start').textContent = done === S.items.length ? 'Áp dụng lại' : done ? 'Phân tích tiếp' : 'Bắt đầu phân tích';
    renderAiSummary();
    refreshGem();
    if (!d.open) d.showModal();
  }

  async function saveAiOptions() {
    const aiChecks = { dup: $('#ai-dup').checked, blur: $('#ai-blur').checked, exp: $('#ai-exp').checked, eyes: $('#ai-eyes').checked };
    S.settings = await rc.setSettings({ aiChecks, aiSens: $('#ai-sens').value });
  }
  ['#ai-dup', '#ai-blur', '#ai-exp', '#ai-eyes', '#ai-sens'].forEach((sel) => {
    $(sel).addEventListener('change', async () => {
      await saveAiOptions();
      if (S.items.some((i) => i.ai)) refreshAi();
    });
  });
  $('#ai-close').onclick = () => {
    if (AI.running) AI.cancel = true;
    $('#dlg-ai').close();
  };

  $('#ai-start').onclick = async () => {
    if (AI.running) return;
    await saveAiOptions();
    const wantFaces = $('#ai-eyes').checked;
    // ảnh đang hiển thị được phân tích trước
    const todo = S.view.concat(S.items.filter((i) => !S.viewIndex.has(i.path)))
      .filter((i) => !i.video)
      .filter((i) => !i.ai || (wantFaces && ((!i.ai.faces && !i.ai.faceError) || (i.ai.faces && !(i.ai.fv >= FACE_V)))));
    if (!todo.length) {
      refreshAi();
      return;
    }
    AI.running = true;
    AI.cancel = false;
    const token = S.loadToken;
    $('#ai-start').disabled = true;
    $('#ai-close').textContent = 'Chạy nền';
    $('#ai-progress').hidden = false;
    const bar = $('#ai-bar');
    bar.max = todo.length;
    bar.value = 0;
    const started = performance.now();
    let next = 0;
    let done = 0;
    let faceErr = null;
    let pending = {};
    const flush = () => {
      if (Object.keys(pending).length) rc.analysisPut(pending);
      pending = {};
    };
    const n = Math.max(1, Math.min(wantFaces ? 3 : 4, (navigator.hardwareConcurrency || 4) - 1));
    async function loop(w) {
      while (!AI.cancel && next < todo.length && token === S.loadToken) {
        const it = todo[next++];
        const r = await analyzeWith(w, it, wantFaces);
        if (token !== S.loadToken) return;
        if (r.ok) {
          it.ai = r.result;
          if (r.result.faceError) faceErr = r.result.faceError;
          pending[it.thumbKey] = r.result;
          if (Object.keys(pending).length >= 25) flush();
        }
        done++;
        bar.value = done;
        const eta = ((performance.now() - started) / done) * (todo.length - done);
        const msg = `Đang phân tích ${done}/${todo.length} ảnh · còn khoảng ${Math.ceil(eta / 1000)} giây`;
        $('#ai-text').textContent = msg;
        $('#st-progress').textContent = '✨ ' + msg;
      }
    }
    await Promise.all(aiWorkers(n).map(loop));
    flush();
    AI.running = false;
    $('#ai-start').disabled = false;
    $('#ai-close').textContent = 'Đóng';
    $('#st-progress').textContent = '';
    if (token !== S.loadToken) return;
    $('#ai-text').textContent = `${AI.cancel ? 'Đã dừng' : 'Xong'}: ${done} ảnh trong ${((performance.now() - started) / 1000).toFixed(1)} giây.`;
    if (faceErr) toast('Không chạy được AI nhận diện khuôn mặt: ' + faceErr, { error: true, ms: 7000 });
    refreshAi();
    if (!$('#dlg-ai').open) toast('✨ Phân tích xong. Chọn bộ lọc "⚠ Ảnh nên bỏ" để xem.', { ms: 5000 });
    openAiDialog();
  };

  // ---- Kiểm tra lại bằng Gemini ----
  const GEM = { running: false, cancel: false, status: { hasKey: false } };
  function gemCandidates() {
    const th = SENS[S.settings.aiSens || 'mid'] || SENS.mid;
    return S.items.filter((i) => i.ai && !i.ai.gem && eyeSuspect(i.ai, th));
  }
  function renderGem() {
    const st = GEM.status;
    const el = $('#gem-status');
    el.className = 'muted small';
    el.textContent = st.hasKey ? `Đã lưu khoá ${st.hint}. Xoá ô trên rồi bấm Lưu khoá để gỡ.` : 'Chưa có khoá.';
    if (st.hasKey) el.classList.add('ok');
    if (GEM.running) return;
    const n = gemCandidates().length;
    const checked = S.items.filter((i) => i.ai && i.ai.gem).length;
    $('#gem-run').disabled = !st.hasKey || !n;
    $('#gem-run').textContent = n ? `Kiểm tra lại ${n} ảnh nghi nhắm mắt` : 'Kiểm tra lại';
    $('#gem-text').textContent = !S.items.some((i) => i.ai && i.ai.fv >= FACE_V)
      ? 'Chạy phân tích (có mục Nhắm mắt) trước.'
      : n ? '' : checked ? `Đã xem lại ${checked} ảnh.` : 'Không có ảnh nghi nhắm mắt.';
  }
  async function refreshGem() {
    GEM.status = await rc.geminiStatus().catch(() => ({ hasKey: false }));
    renderGem();
  }
  $('#gem-save').onclick = async () => {
    const btn = $('#gem-save');
    btn.disabled = true;
    $('#gem-status').textContent = 'Đang kiểm tra khoá…';
    const r = await rc.geminiSetKey($('#gem-key').value);
    btn.disabled = false;
    GEM.status = r;
    renderGem();
    if (!r.ok) {
      $('#gem-status').className = 'muted small err';
      $('#gem-status').textContent = r.error;
    } else {
      $('#gem-key').value = '';
      toast(r.hasKey ? 'Đã lưu khoá Gemini' : 'Đã gỡ khoá Gemini');
    }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function cropFaces(w, it, boxes) {
    return new Promise((resolve) => {
      const id = Math.random();
      const fn = (e) => {
        if (e.data.id !== id) return;
        w.removeEventListener('message', fn);
        resolve(e.data);
      };
      w.addEventListener('message', fn);
      w.postMessage({ id, url: previewUrl(it.path), crops: boxes });
    });
  }
  $('#gem-run').onclick = async () => {
    if (GEM.running) {
      GEM.cancel = true;
      return;
    }
    const todo = gemCandidates();
    if (!todo.length) return;
    if (!S.settings.geminiConsent) {
      const r = await rc.confirm({
        message: 'Gửi ảnh khuôn mặt lên Google Gemini?',
        detail: `App sẽ gửi ảnh cắt nhỏ các khuôn mặt trong ${todo.length} ảnh nghi nhắm mắt lên máy chủ Google để AI xem lại. Với khoá miễn phí, Google có thể dùng dữ liệu gửi lên để cải thiện sản phẩm của họ. Không gửi cả bức ảnh, không gửi tên file hay thông tin khác.`,
        buttons: ['Đồng ý gửi', 'Huỷ'],
      });
      if (r !== 0) return;
      S.settings = await rc.setSettings({ geminiConsent: true });
    }
    GEM.running = true;
    GEM.cancel = false;
    const token = S.loadToken;
    const th = SENS[S.settings.aiSens || 'mid'] || SENS.mid;
    const [w] = aiWorkers(1);
    $('#gem-run').textContent = 'Dừng';
    let done = 0;
    let changed = 0;
    let stop = '';
    for (const it of todo) {
      if (GEM.cancel || token !== S.loadToken) break;
      $('#gem-text').textContent = `Đang hỏi Gemini ${done + 1}/${todo.length}…`;
      $('#st-progress').textContent = `🌐 Gemini ${done + 1}/${todo.length}`;
      // gửi tối đa 12 mặt lớn nhất đủ điều kiện xét mắt
      const faces = it.ai.faces.filter(faceCounts).slice(0, 12);
      const cr = await cropFaces(w, it, faces.map((f) => f.box));
      if (!cr.ok) {
        done++;
        continue;
      }
      let r;
      for (;;) {
        r = await rc.geminiCheck(cr.crops);
        if (r.ok || r.code !== 'quota' || GEM.cancel) break;
        // chạm giới hạn mỗi phút: chờ rồi thử lại
        for (let s = Math.ceil((r.retryMs || 30000) / 1000); s > 0 && !GEM.cancel; s--) {
          $('#gem-text').textContent = `Gemini giới hạn số lượt mỗi phút, thử lại sau ${s} giây…`;
          await sleep(1000);
        }
      }
      if (!r.ok) {
        stop = r.error;
        break;
      }
      const before = closedFaces(it.ai, th);
      it.ai.gem = { eyes: r.eyes, model: r.model, at: Date.now() };
      if (closedFaces(it.ai, th) !== before) changed++;
      rc.analysisPut({ [it.thumbKey]: it.ai });
      done++;
    }
    GEM.running = false;
    $('#st-progress').textContent = '';
    if (token !== S.loadToken) return;
    refreshAi();
    renderGem();
    $('#gem-text').textContent = stop || `${GEM.cancel ? 'Đã dừng' : 'Xong'}: Gemini đã xem lại ${done} ảnh, ${changed} ảnh đổi kết quả.`;
    if (stop) $('#gem-text').classList.add('err');
    else $('#gem-text').classList.remove('err');
  };

  function renderAiSummary() {
    renderGem();
    const box = $('#ai-summary');
    const its = S.items.filter((i) => i.flags);
    if (!its.length) {
      box.hidden = true;
      return;
    }
    const cnt = (fn) => its.filter(fn).length;
    const groups = new Set(its.filter((i) => i.flags.group).map((i) => i.flags.group)).size;
    const rows = [
      ['bad', cnt((i) => i.flags.bad), '⚠ Ảnh nên bỏ (tổng)'],
      ['dup', cnt((i) => i.flags.dup), `Ảnh trùng / giống nhau (${groups} nhóm, đã giữ lại tấm đẹp nhất)`],
      ['blur', cnt((i) => i.flags.blur), 'Ảnh mờ / rung'],
      ['exposure', cnt((i) => i.flags.dark || i.flags.bright), 'Quá tối / cháy sáng'],
      ['eyes', cnt((i) => i.flags.eyes), 'Nhắm mắt'],
      ['good', cnt((i) => !i.flags.bad), '✓ Ảnh đạt'],
    ];
    box.innerHTML = rows.map(([k, n, l]) => `<div class="row"><span class="n">${n}</span><span class="l">${l}</span><button type="button" class="mini" data-ai-filter="${k}">Xem</button></div>`).join('')
      + `<div class="actions">
        <button type="button" class="btn" data-ai-act="select-bad">Chọn ảnh nên bỏ</button>
        <button type="button" class="btn" data-ai-act="red-bad">Gắn nhãn Đỏ cho ảnh nên bỏ</button>
        <button type="button" class="btn" data-ai-act="tag-good">Tag ảnh đạt</button>
      </div>`;
    box.hidden = false;
  }
  $('#ai-summary').addEventListener('click', async (e) => {
    const fb = e.target.closest('[data-ai-filter]');
    if (fb) {
      S.filter.ai = fb.dataset.aiFilter;
      $('#f-ai').value = S.filter.ai;
      applyView({ keepFocus: false });
      if (S.view.length) setFocus(0);
      $('#dlg-ai').close();
      return;
    }
    const act = e.target.closest('[data-ai-act]');
    if (!act) return;
    const bad = S.items.filter((i) => i.flags && i.flags.bad);
    const good = S.items.filter((i) => i.flags && !i.flags.bad);
    if (act.dataset.aiAct === 'select-bad') {
      S.filter.ai = 'bad';
      $('#f-ai').value = 'bad';
      applyView({ keepFocus: false });
      S.selected = new Set(bad.map((i) => i.path));
      refreshSelectionClasses();
      renderInfo();
      updateCount();
      $('#dlg-ai').close();
      toast(`Đã chọn ${bad.length} ảnh nên bỏ: nhấn Delete để chuyển vào Thùng rác, hoặc Ctrl/Cmd+Shift+M để chuyển sang thư mục khác`, { ms: 7000 });
    } else if (act.dataset.aiAct === 'red-bad') {
      await writeMeta(bad, { label: 'Red' });
      toast(`Đã gắn nhãn Đỏ cho ${bad.length} ảnh`);
    } else if (act.dataset.aiAct === 'tag-good') {
      await writeMeta(good, { tagged: true });
      toast(`Đã tag ${good.length} ảnh đạt`);
    }
  });
  // Bấm "Phân tích": luôn hiện cảnh báo toàn màn hình trước, bấm Đồng ý mới mở hộp phân tích
  function warnThenOpenAi() {
    if (!S.items.length) return toast('Mở một thư mục ảnh trước');
    const w = $('#dlg-ai-warn');
    if (w.open) return;
    w.onclose = () => { if (w.returnValue === 'ok') openAiDialog(); };
    w.returnValue = '';
    w.showModal();
    $('#ai-warn-ok').focus();
  }
  $('#btn-ai').onclick = warnThenOpenAi;

  // ------------------------- Xuất JPEG -------------------------
  const EX = { running: false, cancel: false, workers: [] };
  function exportWorker() {
    if (!EX.workers.length) {
      const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) >> 1));
      for (let i = 0; i < n; i++) EX.workers.push(new Worker('thumbworker.js'));
    }
    return EX.workers;
  }
  function encodeWith(w, url, max, quality, wm = null) {
    return new Promise((resolve) => {
      const id = Math.random();
      const fn = (e) => {
        if (e.data.id !== id) return;
        w.removeEventListener('message', fn);
        resolve(e.data);
      };
      w.addEventListener('message', fn);
      const msg = { id, url, max, quality };
      if (wm) Object.assign(msg, { wm, logoKey: WMUI.logoKey, logoBuf: wm.type === 'logo' ? WMUI.logoBuf : null });
      w.postMessage(msg);
    });
  }
  // ---- Đóng dấu logo / chữ khi xuất JPEG (tuỳ chọn được nhớ làm mẫu cho lần sau) ----
  const WMUI = { wm: Watermark.normalize({}), logoBuf: null, logoKey: '', logoBmp: null, prevImg: null };
  async function loadLogo(p, data) {
    WMUI.logoBuf = null;
    WMUI.logoBmp = null;
    WMUI.logoKey = '';
    if (!p) return;
    const buf = data || (await rc.readLogo(p));
    if (!buf) return toast('Không đọc được file logo: ' + p, { error: true });
    WMUI.logoBuf = buf.buffer ? buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) : buf;
    WMUI.logoKey = p + '|' + WMUI.logoBuf.byteLength;
    try {
      WMUI.logoBmp = await createImageBitmap(new Blob([WMUI.logoBuf]));
    } catch {
      WMUI.logoBmp = null;
    }
  }
  function drawWmPreview() {
    const c = $('#wm-preview');
    const ctx = c.getContext('2d');
    const img = WMUI.prevImg;
    let W = 320;
    let H = 213;
    if (img && img.naturalWidth) {
      const k = Math.min(320 / img.naturalWidth, 240 / img.naturalHeight);
      W = Math.round(img.naturalWidth * k);
      H = Math.round(img.naturalHeight * k);
    }
    // vẽ gấp đôi để chữ nhỏ vẫn nét
    c.width = W * 2;
    c.height = H * 2;
    c.style.width = W + 'px';
    c.style.height = H + 'px';
    if (img && img.naturalWidth) ctx.drawImage(img, 0, 0, W * 2, H * 2);
    else {
      ctx.fillStyle = '#556';
      ctx.fillRect(0, 0, W * 2, H * 2);
    }
    Watermark.draw(ctx, W * 2, H * 2, WMUI.wm, WMUI.logoBmp);
  }
  function renderWmUi() {
    const wm = WMUI.wm;
    $('#wm-on').checked = wm.on;
    $('#wm-opts').hidden = !wm.on;
    $$('#wm-type button').forEach((b) => b.classList.toggle('on', b.dataset.v === wm.type));
    $('#wm-text-row').hidden = wm.type !== 'text';
    $('#wm-logo-row').hidden = wm.type !== 'logo';
    if (document.activeElement !== $('#wm-text')) $('#wm-text').value = wm.text;
    $('#wm-logo').value = wm.logo;
    $('#wm-size').value = wm.size;
    $('#wm-size-val').textContent = `(${wm.size}% bề ngang ảnh)`;
    $('#wm-op').value = wm.opacity;
    $('#wm-op-val').textContent = `(${wm.opacity}%)`;
    $('#wm-color').value = wm.color;
    $('#wm-color').disabled = wm.type !== 'text';
    $$('#wm-pos button').forEach((b) => b.classList.toggle('on', b.dataset.v === wm.pos));
    if (wm.on) drawWmPreview();
  }
  function setWm(patch) {
    WMUI.wm = Watermark.normalize({ ...WMUI.wm, ...patch });
    renderWmUi();
  }
  const WM_POS_NAMES = { tl: 'Trên trái', tc: 'Trên giữa', tr: 'Trên phải', ml: 'Giữa trái', mc: 'Chính giữa', mr: 'Giữa phải', bl: 'Dưới trái', bc: 'Dưới giữa', br: 'Dưới phải' };
  $('#wm-pos').innerHTML = Watermark.POSITIONS.map((p) => `<button type="button" data-v="${p}" title="${WM_POS_NAMES[p]}"></button>`).join('');
  $('#wm-pos').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) setWm({ pos: b.dataset.v });
  };
  $('#wm-type').onclick = (e) => {
    const b = e.target.closest('button');
    if (b) setWm({ type: b.dataset.v });
  };
  $('#wm-on').onchange = (e) => setWm({ on: e.target.checked });
  $('#wm-text').oninput = (e) => setWm({ text: e.target.value });
  $('#wm-size').oninput = (e) => setWm({ size: Number(e.target.value) });
  $('#wm-op').oninput = (e) => setWm({ opacity: Number(e.target.value) });
  $('#wm-color').onchange = (e) => setWm({ color: e.target.value });
  $('#wm-logo-pick').onclick = async () => {
    const r = await rc.pickLogo();
    if (!r) return;
    if (r.error) return toast(r.error, { error: true });
    await loadLogo(r.path, r.data);
    setWm({ logo: r.path, type: 'logo' });
  };
  async function setupWatermarkUi(saved, first) {
    WMUI.wm = Watermark.normalize({ text: '© Tùng Mũ Vàng', ...(saved || {}) });
    if (WMUI.wm.logo && WMUI.logoKey.split('|')[0] !== WMUI.wm.logo) await loadLogo(WMUI.wm.logo);
    WMUI.prevImg = null;
    renderWmUi();
    if (first) {
      const img = new Image();
      img.onload = () => {
        WMUI.prevImg = img;
        if (WMUI.wm.on) drawWmPreview();
      };
      img.src = first.thumbUrl || previewUrl(first.path);
    }
  }

  async function exportDialog() {
    const all = targets();
    const list = all.filter((it) => !it.video);
    if (!list.length) return toast(all.length ? 'Video không xuất thành JPEG được. Hãy chọn ảnh.' : 'Chưa chọn ảnh nào');
    if (list.length < all.length) toast(`Bỏ qua ${all.length - list.length} video (chỉ xuất ảnh)`);
    const d = $('#dlg-export');
    const saved = S.settings.export || {};
    $('#ex-desc').textContent = `${list.length} ảnh sẽ được xuất thành JPEG.`;
    $('#ex-dest').value = saved.dest || '';
    $('#ex-size').value = String(saved.size || 2048);
    $('#ex-quality').value = saved.quality || 85;
    $('#ex-q-val').textContent = `(${$('#ex-quality').value})`;
    $('#ex-template').value = saved.template || '';
    $('#ex-seq').value = saved.seq || 1;
    $('#ex-meta').checked = saved.keepMeta !== false;
    await setupWatermarkUi(saved.wm, list[0]);
    $('#ex-progress').hidden = true;
    $('#ex-start').disabled = false;
    $('#ex-quality').oninput = () => ($('#ex-q-val').textContent = `(${$('#ex-quality').value})`);
    $('#ex-pick').onclick = async () => {
      const p = await rc.pickFolder({ title: 'Chọn thư mục xuất ảnh', defaultPath: $('#ex-dest').value || S.dir });
      if (p) $('#ex-dest').value = p;
    };
    $('#ex-cancel').onclick = () => {
      if (EX.running) EX.cancel = true;
      else d.close();
    };
    $('#ex-start').onclick = async () => {
      const opts = {
        dest: $('#ex-dest').value,
        size: Number($('#ex-size').value),
        quality: Number($('#ex-quality').value),
        template: $('#ex-template').value,
        seq: Number($('#ex-seq').value) || 1,
        keepMeta: $('#ex-meta').checked,
        wm: { ...WMUI.wm },
      };
      if (!opts.dest) return toast('Chưa chọn thư mục đích', { error: true });
      if (opts.wm.on && opts.wm.type === 'logo' && !WMUI.logoBuf) return toast('Chưa chọn logo để đóng dấu', { error: true });
      if (opts.wm.on && opts.wm.type === 'text' && !opts.wm.text.trim()) return toast('Chưa nhập chữ để đóng dấu', { error: true });
      S.settings = await rc.setSettings({ export: opts });
      EX.running = true;
      EX.cancel = false;
      $('#ex-start').disabled = true;
      $('#ex-progress').hidden = false;
      const bar = $('#ex-bar');
      bar.max = list.length;
      bar.value = 0;
      const workers = exportWorker();
      let next = 0;
      let done = 0;
      const errors = [];
      let saveChain = Promise.resolve();
      const outputs = new Array(list.length);
      async function loop(w) {
        while (!EX.cancel && next < list.length) {
          const idx = next++;
          const it = list[idx];
          const r = await encodeWith(w, previewUrl(it.path), opts.size, opts.quality / 100, opts.wm.on ? opts.wm : null);
          // lưu tuần tự để đặt tên file không trùng
          saveChain = saveChain.then(async () => {
            if (!r.ok) {
              errors.push(`${it.name}: ${r.error}`);
            } else {
              try {
                outputs[idx] = await rc.exportSave(it.path, r.buf, { destDir: opts.dest, template: opts.template, seq: opts.seq + idx, keepMeta: opts.keepMeta });
              } catch (err) {
                errors.push(`${it.name}: ${err.message}`);
              }
            }
            done++;
            bar.value = done;
            $('#ex-text').textContent = `${done}/${list.length} — ${it.name}`;
          });
        }
      }
      await Promise.all(workers.map(loop));
      await saveChain;
      EX.running = false;
      $('#ex-start').disabled = false;
      const ok = outputs.filter(Boolean);
      $('#ex-text').textContent = `${EX.cancel ? 'Đã huỷ. ' : 'Xong! '}Đã xuất ${ok.length} ảnh${errors.length ? `, lỗi ${errors.length}` : ''}.`;
      if (errors.length) toast(errors[0], { error: true, ms: 6000 });
      if (ok.length && !EX.cancel) {
        d.close();
        toast(`Đã xuất ${ok.length} ảnh JPEG`);
        rc.reveal(ok[0]);
        maybeAskReview(ok.length);
      }
    };
    d.addEventListener('cancel', (e) => { if (EX.running) e.preventDefault(); }, { once: true });
    d.showModal();
  }

  /** Thư mục cha chung sâu nhất của danh sách file. */
  function commonDir(files) {
    const split = (p) => p.split(/[\\/]/).slice(0, -1);
    let parts = split(files[0]);
    for (const f of files.slice(1)) {
      const q = split(f);
      let i = 0;
      while (i < parts.length && i < q.length && parts[i] === q[i]) i++;
      parts = parts.slice(0, i);
    }
    const sep = files[0].includes('\\') ? '\\' : '/';
    return parts.join(sep) || sep;
  }

  async function openCameraRaw() {
    const list = targets();
    if (!list.length) return;
    const r = await rc.openInCameraRaw(list.map(editPath));
    if (!r.ok) {
      toast(r.error, { error: true, ms: 5000 });
      if (r.notFound) openSettings('apps');
      return;
    }
    toast(list.length > 1 ? `Đang mở ${list.length} ảnh bằng Camera Raw…` : 'Đang mở bằng Camera Raw…');
  }

  async function editInApp() {
    const list = targets();
    if (!list.length) return;
    await rc.openInEditor(list.map(editPath));
  }

  // ------------------------- Ingest -------------------------
  const ING = { sources: [], running: false };
  async function openIngest() {
    const d = $('#dlg-ingest');
    const s = S.settings.ingest;
    $('#ing-dest').value = s.dest || '';
    $('#ing-backup').value = s.backup || '';
    $('#ing-folder').value = s.folderTemplate || '';
    $('#ing-rename').value = s.renameTemplate || '';
    $('#ing-seq').value = s.startSeq || 1;
    $('#ing-skip').checked = s.skipDuplicates !== false;
    $('#ing-lower').checked = !!s.lowercaseExt;
    $('#ing-open').checked = s.openAfter !== false;
    renderTemplateSelects();
    $('#ing-tpl').value = s.template || '';
    $('#ing-progress').hidden = true;
    $('#ing-start').disabled = false;
    $('#ing-cancel').textContent = 'Đóng';
    const vols = await rc.listVolumes().catch(() => []);
    const cards = vols.filter((v) => v.hasDCIM);
    if (!ING.sources.length || !ING.sources.some((x) => x.checked)) {
      ING.sources = cards.map((v) => ({ path: v.path, label: v.label, dcim: true, checked: true }));
    }
    // thêm các thẻ mới cắm vào
    for (const v of cards) if (!ING.sources.some((x) => x.path === v.path)) ING.sources.push({ path: v.path, label: v.label, dcim: true, checked: true });
    renderSources();
    updateIngestExample();
    d.showModal();
  }
  function renderSources() {
    const ul = $('#ing-sources');
    if (!ING.sources.length) {
      ul.innerHTML = '<li class="muted">Không thấy thẻ nhớ nào. Bấm "Thêm thư mục nguồn…".</li>';
    } else {
      ul.innerHTML = ING.sources.map((s, i) => `<li><input type="checkbox" data-i="${i}" ${s.checked ? 'checked' : ''}><span class="p">${esc(s.path)}</span>${s.dcim ? '<span class="tag">THẺ NHỚ</span>' : ''}<button type="button" class="mini" data-rm="${i}">✕</button></li>`).join('');
    }
    scanIngest();
  }
  $('#ing-sources').addEventListener('change', (e) => {
    const i = e.target.dataset.i;
    if (i != null) {
      ING.sources[i].checked = e.target.checked;
      scanIngest();
    }
  });
  $('#ing-sources').addEventListener('click', (e) => {
    const i = e.target.dataset.rm;
    if (i != null) {
      ING.sources.splice(Number(i), 1);
      renderSources();
    }
  });
  $('#ing-add-src').onclick = async () => {
    const ps = await rc.pickFolder({ title: 'Chọn thư mục nguồn', multi: true });
    if (!ps) return;
    for (const p of ps) if (!ING.sources.some((s) => s.path === p)) ING.sources.push({ path: p, label: p, checked: true });
    renderSources();
  };
  let scanTok = 0;
  async function scanIngest() {
    const tok = ++scanTok;
    const srcs = ING.sources.filter((s) => s.checked).map((s) => s.path);
    if (!srcs.length) {
      $('#ing-scan').textContent = '';
      return;
    }
    $('#ing-scan').textContent = 'Đang quét…';
    const r = await rc.scanIngest(srcs).catch(() => null);
    if (tok !== scanTok) return;
    $('#ing-scan').textContent = r ? `Tìm thấy ${r.count} ảnh (${fmtSize(r.bytes)})` : 'Lỗi khi quét nguồn';
  }
  $$('[data-pick]').forEach((b) => {
    b.onclick = async () => {
      const id = b.dataset.pick;
      const p = await rc.pickFolder({ title: 'Chọn thư mục', defaultPath: $('#' + id).value || undefined });
      if (p) $('#' + id).value = p;
    };
  });
  $('#ing-backup-clear').onclick = () => ($('#ing-backup').value = '');
  function updateIngestExample() {
    const fake = { name: 'IMG_0001.CR3', ext: '.cr3', mtimeMs: Date.now(), meta: { dateMs: Date.now(), camera: 'Canon EOS R6' } };
    const folder = $('#ing-folder').value
      .split(/[\\/]+/).filter(Boolean)
      .map((seg) => previewName(seg, { ...fake, name: 'x', ext: '' }, 1)).join('/');
    const nm = previewName($('#ing-rename').value, fake, Number($('#ing-seq').value) || 1);
    $('#ing-example').textContent = (folder ? folder + '/' : '') + nm;
  }
  ['#ing-folder', '#ing-rename', '#ing-seq'].forEach((s) => $(s).addEventListener('input', updateIngestExample));
  $('#ing-cancel').onclick = async () => {
    if (ING.running) {
      await rc.cancelIngest();
      $('#ing-text').textContent = 'Đang huỷ…';
    } else $('#dlg-ingest').close();
  };
  $('#dlg-ingest').addEventListener('cancel', (e) => {
    if (ING.running) e.preventDefault();
  });
  $('#ing-start').onclick = async () => {
    const sources = ING.sources.filter((s) => s.checked).map((s) => s.path);
    const dest = $('#ing-dest').value;
    if (!sources.length) return toast('Chưa chọn nguồn', { error: true });
    if (!dest) return toast('Chưa chọn thư mục đích', { error: true });
    const tplName = $('#ing-tpl').value;
    const ing = {
      dest,
      backup: $('#ing-backup').value,
      folderTemplate: $('#ing-folder').value,
      renameTemplate: $('#ing-rename').value,
      startSeq: Number($('#ing-seq').value) || 1,
      skipDuplicates: $('#ing-skip').checked,
      lowercaseExt: $('#ing-lower').checked,
      template: tplName,
      openAfter: $('#ing-open').checked,
    };
    S.settings = await rc.setSettings({ ingest: ing });
    let iptc = null;
    if (tplName && templates()[tplName]) {
      iptc = {};
      const t = templates()[tplName];
      for (const k of IPTC_KEYS) if (t[k]) iptc[k] = t[k];
    }
    ING.running = true;
    $('#ing-start').disabled = true;
    $('#ing-cancel').textContent = 'Huỷ nhập';
    $('#ing-progress').hidden = false;
    try {
      const res = await rc.startIngest({ ...ing, sources, iptc });
      const msg = `${res.cancelled ? 'Đã huỷ. ' : 'Hoàn tất! '}Đã copy ${res.copied} ảnh, bỏ qua ${res.skipped}, lỗi ${res.errors.length} — ${(res.elapsedMs / 1000).toFixed(1)} giây`;
      $('#ing-text').textContent = msg;
      if (res.errors.length) toast(`Lỗi: ${res.errors[0].file}: ${res.errors[0].error}`, { error: true, ms: 8000 });
      if (res.copied && !res.cancelled) {
        // cập nhật số thứ tự cho lần nhập sau
        if (ing.renameTemplate.includes('{seq')) {
          S.settings = await rc.setSettings({ ingest: { startSeq: res.nextSeq } });
          $('#ing-seq').value = res.nextSeq;
        }
        if (ing.openAfter && res.destFiles.length) {
          await openFolder(commonDir(res.destFiles), { newTab: !!S.dir });
          $('#dlg-ingest').close();
          toast(msg, { ms: 5000 });
        }
      }
    } catch (err) {
      toast('Nhập ảnh thất bại: ' + err.message, { error: true });
    } finally {
      ING.running = false;
      $('#ing-start').disabled = false;
      $('#ing-cancel').textContent = 'Đóng';
    }
  };
  rc.onIngestProgress((p) => {
    const bar = $('#ing-bar');
    if (p.phase === 'scan') {
      $('#ing-text').textContent = 'Đang quét thẻ nhớ…';
      bar.removeAttribute('value');
    } else if (p.phase === 'read') {
      $('#ing-text').textContent = `Đang đọc ngày chụp ${p.done}/${p.total}…`;
      bar.max = p.total || 1;
      bar.value = 0;
    } else if (p.phase === 'copy') {
      bar.max = p.total || 1;
      bar.value = p.done;
      const speed = p.elapsedMs ? p.bytes / (p.elapsedMs / 1000) : 0;
      $('#ing-text').textContent = `${p.done}/${p.total} — ${p.current} · đã copy ${p.copied}, bỏ qua ${p.skipped}${p.errors ? `, lỗi ${p.errors}` : ''} · ${fmtSize(speed)}/s`;
    }
  });

  // ------------------------- Sidebar -------------------------
  const icon = (id) => `<svg class="ic"><use href="#${id}"/></svg>`;
  /** Tách đường dẫn thành các cấp: [{ name, path }] (Windows: E:\\ ; Mac: /) */
  function pathParts(dir) {
    const win = /^[A-Za-z]:[\\/]/.test(dir) || dir.startsWith('\\\\');
    const sep = win ? '\\' : '/';
    const parts = dir.split(/[\\/]+/).filter(Boolean);
    const out = [];
    let acc = '';
    parts.forEach((p, i) => {
      if (i === 0) acc = win ? (dir.startsWith('\\\\') ? '\\\\' + p : p + sep) : '/' + p;
      else acc = acc.replace(/[\\/]$/, '') + sep + p;
      out.push({ name: i === 0 && win ? p.toUpperCase() : p, path: acc });
    });
    if (!win) out.unshift({ name: '/', path: '/' });
    return out;
  }
  function renderSidebar() {
    markPC();
    renderFav();
    if (!$('#dtree').hidden) revealInTree(); else renderTree();
    renderCrumbs();
    renderFacets();
  }
  function renderVolumes() { refreshPlaces(); }
  // ===================== Duyệt thư mục kiểu Bridge =====================
  // "Máy tính" (ổ đĩa, thẻ nhớ, thư mục người dùng), tab Yêu thích / Thư mục, thanh đường dẫn bấm được,
  // thư mục con hiện trong lưới, bộ lọc theo máy ảnh / ống kính / ISO…
  const PLACES = { drives: [], special: [], home: '', at: 0 };
  const dirKey = (d) => (!d ? '' : (isWinPath(d) ? String(d).toLowerCase() : String(d)).replace(/[\\/]+$/, '') || '/');
  const joinDir = (dir, name) => dir.replace(/[\\/]+$/, '') + (dir.includes('\\') || isWinPath(dir) ? '\\' : '/') + name;
  const fmtGB = (b) => (b == null ? '' : b >= 1e12 ? (b / 1e12).toFixed(b >= 1e13 ? 0 : 1).replace('.', ',') + ' TB' : Math.round(b / 1e9) + ' GB');
  const curDir = () => S.dir || PC; // chưa mở thư mục nào = màn hình Máy tính
  const isPC = () => !S.dir;
  function parentOf(dir) {
    if (!dir || dir === PC) return null;
    const parts = pathParts(dir);
    return parts.length > 1 ? parts[parts.length - 2].path : PC;
  }
  function driveOf(dir) {
    const k = dirKey(dir);
    let best = null;
    for (const d of PLACES.drives) {
      const dk = dirKey(d.path);
      if ((k === dk || k.startsWith(dk === '/' ? '/' : dk + (isWinPath(d.path) ? '\\' : '/'))) && (!best || dk.length > dirKey(best.path).length)) best = d;
    }
    return best;
  }
  const DRIVE_ICON = { system: 'i-drive', drive: 'i-drive', external: 'i-drive', network: 'i-drive', card: 'i-card' };
  async function refreshPlaces(force) {
    if (force || Date.now() - PLACES.at > 15000) {
      const r = await rc.listPlaces().catch(() => null);
      if (r) Object.assign(PLACES, r, { at: Date.now() });
    }
    renderFav();
    renderTree();
    renderCrumbs();
    if (isPC()) renderPlaces();
  }
  function markPC() {
    const pc = isPC();
    if (document.body.classList.contains('pcview') !== pc) { document.body.classList.toggle('pcview', pc); layout(); }
  }
  $('#btn-refresh-places').onclick = () => { TREE.kids.clear(); refreshPlaces(true); };

  // ---- tab Yêu thích / Thư mục ----
  function setLeftTab(t) {
    $$('#side-top .stabs [data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    $('#fav').hidden = t !== 'fav';
    $('#dtree').hidden = t !== 'tree';
    if (S.settings && S.settings.leftTab !== t) rc.setSettings({ leftTab: t }).then((x) => (S.settings = x));
    if (t === 'tree') revealInTree();
  }
  $$('#side-top .stabs [data-t]').forEach((b) => (b.onclick = () => setLeftTab(b.dataset.t)));
  const row = (o) => `<div class="srow${o.cur ? ' cur' : ''}${o.cls ? ' ' + o.cls : ''}" data-dir="${esc(o.dir)}" title="${esc(o.title || o.dir)}" style="--d:${o.d || 0}">${o.tw != null ? o.tw : ''}${icon(o.icon)}<span class="nm">${esc(o.name)}</span>${o.extra || ''}</div>`;
  function renderFav() {
    const cur = dirKey(curDir() || PC);
    const favs = (S.settings && S.settings.favorites) || [];
    const recent = ((S.settings && S.settings.recent) || []).slice(0, 8);
    let h = row({ dir: PC, name: 'Máy tính', icon: 'i-pc', cur: cur === dirKey(PC) });
    for (const sp of PLACES.special) h += row({ dir: sp.path, name: sp.name, icon: 'i-folder', cur: cur === dirKey(sp.path) });
    h += '<div class="shead">Ổ đĩa &amp; thẻ nhớ</div>';
    for (const d of PLACES.drives) {
      const used = d.total ? 1 - d.free / d.total : 0;
      h += row({ dir: d.path, name: d.label, icon: DRIVE_ICON[d.kind] || 'i-drive', cls: d.kind === 'card' ? 'card' : '', cur: cur === dirKey(d.path),
        title: d.total ? `${d.path} · trống ${fmtGB(d.free)} / ${fmtGB(d.total)}` : d.path,
        extra: d.total ? `<span class="cap${used > 0.9 ? ' warn' : ''}"><i style="width:${Math.round(used * 100)}%"></i></span>` : '' });
    }
    if (!PLACES.drives.length) h += '<div class="shint">Đang đọc ổ đĩa…</div>';
    h += '<div class="shead">Thư mục ghim</div>';
    for (const f of favs) h += row({ dir: f, name: basename(f) || f, icon: 'i-star', cls: 'fav', cur: cur === dirKey(f), extra: `<button class="unpin" data-unpin="${esc(f)}" title="Bỏ ghim">×</button>` });
    h += `<div class="shint drop-fav">${favs.length ? 'Kéo thêm thư mục vào đây để ghim' : 'Kéo thư mục vào đây, hoặc bấm ☆ trên thanh đường dẫn để ghim'}</div>`;
    if (recent.length) {
      h += '<div class="shead">Gần đây</div>';
      for (const r of recent) h += row({ dir: r, name: basename(r) || r, icon: 'i-clock', cur: cur === dirKey(r) });
    }
    $('#fav').innerHTML = h;
    renderPin();
  }
  async function setFavorites(list) {
    const seen = new Set();
    const favs = list.filter((d) => d && d !== PC && !seen.has(dirKey(d)) && seen.add(dirKey(d))).slice(0, 40);
    S.settings = await rc.setSettings({ favorites: favs });
    renderFav();
  }
  const isFav = (d) => ((S.settings && S.settings.favorites) || []).some((f) => dirKey(f) === dirKey(d));
  function renderPin() {
    const d = S.dir;
    const b = $('#btn-pin');
    b.hidden = !d;
    b.classList.toggle('on', !!d && isFav(d));
    b.title = d && isFav(d) ? 'Bỏ ghim thư mục này khỏi Yêu thích' : 'Ghim thư mục này vào Yêu thích';
  }
  $('#btn-pin').onclick = () => {
    if (!S.dir) return;
    const favs = (S.settings.favorites || []).slice();
    if (isFav(S.dir)) setFavorites(favs.filter((f) => dirKey(f) !== dirKey(S.dir))).then(() => toast('Đã bỏ ghim ' + basename(S.dir)));
    else setFavorites(favs.concat(S.dir)).then(() => toast('Đã ghim ' + basename(S.dir) + ' vào Yêu thích'));
  };

  // ---- cây thư mục ----
  const TREE = { open: new Set(), kids: new Map(), loading: new Set(), reveal: false };
  async function loadKids(dir) {
    const k = dirKey(dir);
    if (TREE.kids.has(k) || TREE.loading.has(k)) return;
    TREE.loading.add(k);
    const names = await rc.listSubdirs(dir).catch(() => []);
    TREE.loading.delete(k);
    TREE.kids.set(k, names.map((n) => joinDir(dir, n)));
    renderTree();
  }
  function treeRoots() {
    const roots = PLACES.drives.map((d) => ({ dir: d.path, name: d.label, icon: DRIVE_ICON[d.kind] || 'i-drive' }));
    for (const sp of PLACES.special) roots.push({ dir: sp.path, name: sp.name, icon: 'i-folder' });
    return roots;
  }
  function renderTree() {
    const el = $('#dtree');
    if (el.hidden && !el.innerHTML) { /* vẫn vẽ để sẵn khi mở tab */ }
    const cur = dirKey(S.dir || '');
    let h = '';
    const walk = (dir, name, ic, d) => {
      const k = dirKey(dir);
      const open = TREE.open.has(k);
      const kids = TREE.kids.get(k);
      const tw = `<span class="tw" data-tw="${esc(dir)}">${kids && !kids.length ? '' : open ? '▾' : '▸'}</span>`;
      h += row({ dir, name, icon: k === cur ? 'i-folder-open' : ic, cur: k === cur, d, tw });
      if (!open) return;
      if (!kids) { h += `<div class="shint" style="--d:${d + 1}">…</div>`; loadKids(dir); return; }
      for (const c of kids) walk(c, basename(c), 'i-folder', d + 1);
    };
    for (const r of treeRoots()) walk(r.dir, r.name, r.icon, 0);
    el.innerHTML = h || '<div class="shint">Đang đọc ổ đĩa…</div>';
    if (TREE.reveal && !el.hidden) {
      const c = el.querySelector('.srow.cur');
      if (c) { TREE.reveal = false; c.scrollIntoView({ block: 'center' }); }
    }
  }
  /** Mở sẵn các cấp cha của thư mục đang xem trong cây. */
  function revealInTree() {
    if (!S.dir) return renderTree();
    const drive = driveOf(S.dir);
    const sp = PLACES.special.find((x) => dirKey(S.dir).startsWith(dirKey(x.path)));
    const root = sp || drive;
    if (root) for (const p of pathParts(S.dir)) if (dirKey(p.path).length >= dirKey(root.path).length && dirKey(p.path) !== dirKey(S.dir)) TREE.open.add(dirKey(p.path));
    TREE.reveal = true;
    renderTree();
  }

  // ---- bấm trong thanh bên ----
  $('#sidebar').addEventListener('click', (e) => {
    const un = e.target.closest('[data-unpin]');
    if (un) { e.stopPropagation(); setFavorites((S.settings.favorites || []).filter((f) => f !== un.dataset.unpin)); return; }
    const tw = e.target.closest('[data-tw]');
    if (tw) {
      const k = dirKey(tw.dataset.tw);
      if (TREE.open.has(k)) TREE.open.delete(k); else TREE.open.add(k);
      renderTree();
      return;
    }
    const r = e.target.closest('.srow[data-dir]');
    if (r) openFolder(r.dataset.dir, { newTab: isMac ? e.metaKey : e.ctrlKey });
  });
  $('#sidebar').addEventListener('dblclick', (e) => {
    const r = e.target.closest('#dtree .srow[data-dir]');
    if (r && !e.target.closest('[data-tw]')) { const k = dirKey(r.dataset.dir); TREE.open.add(k); renderTree(); }
  });
  $('#sidebar').addEventListener('auxclick', (e) => {
    const r = e.target.closest('.srow[data-dir]');
    if (r && e.button === 1) openFolder(r.dataset.dir, { newTab: true });
  });
  // kéo thư mục (từ lưới hoặc từ Explorer / Finder) thả vào tab Yêu thích để ghim
  const favBox = $('#fav');
  favBox.addEventListener('dragover', (e) => {
    const t = Array.from(e.dataTransfer.types);
    if (t.includes('text/x-tmv-dir') || t.includes('Files')) { e.preventDefault(); e.stopPropagation(); favBox.classList.add('drop'); }
  });
  favBox.addEventListener('dragleave', () => favBox.classList.remove('drop'));
  favBox.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    favBox.classList.remove('drop');
    document.body.classList.remove('dragging');
    let d = e.dataTransfer.getData('text/x-tmv-dir');
    if (!d && e.dataTransfer.files[0]) d = rc.pathForFile(e.dataTransfer.files[0]);
    if (d) setFavorites((S.settings.favorites || []).concat(d)).then(() => toast('Đã ghim ' + (basename(d) || d)));
  });

  // ---- kéo đổi chiều cao khung Yêu thích / Bộ lọc ----
  (() => {
    const top = $('#side-top'), split = $('#side-split');
    const setH = (h, save) => {
      const max = $('#sidebar').clientHeight - 140;
      h = Math.round(Math.max(120, Math.min(max, h)));
      top.style.flexBasis = h + 'px';
      if (save) localStorage.setItem('tmv.sideTopH', String(h));
    };
    const saved = Number(localStorage.getItem('tmv.sideTopH'));
    if (saved) setH(saved);
    split.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const y0 = e.clientY, h0 = top.getBoundingClientRect().height;
      split.setPointerCapture(e.pointerId);
      document.body.classList.add('pane-dragging-v');
      const move = (ev) => setH(h0 + ev.clientY - y0);
      const up = () => {
        split.removeEventListener('pointermove', move);
        split.removeEventListener('pointerup', up);
        document.body.classList.remove('pane-dragging-v');
        setH(top.getBoundingClientRect().height, true);
      };
      split.addEventListener('pointermove', move);
      split.addEventListener('pointerup', up);
    });
    split.addEventListener('dblclick', () => { top.style.flexBasis = ''; localStorage.removeItem('tmv.sideTopH'); });
  })();

  // ---- thanh đường dẫn: Máy tính › Ổ › thư mục… ----
  function renderCrumbs() {
    const d = curDir();
    const segs = [{ name: 'Máy tính', path: PC, icon: 'i-pc' }];
    if (d && d !== PC) {
      const drive = driveOf(d);
      const parts = pathParts(d);
      parts.forEach((p, i) => {
        let name = p.name;
        let ic = 'i-folder';
        if (drive && dirKey(p.path) === dirKey(drive.path)) { name = drive.label; ic = DRIVE_ICON[drive.kind] || 'i-drive'; }
        else if (drive && dirKey(p.path).length < dirKey(drive.path).length) return; // phần trước ổ (/Volumes, /media/…)
        else if (i === 0 && !drive) ic = 'i-drive';
        segs.push({ name, path: p.path, icon: ic });
      });
    }
    $('#crumbs').innerHTML = segs.map((s, i) => {
      const last = i === segs.length - 1;
      return `<button type="button" class="cseg${last ? ' last' : ''}" data-dir="${esc(s.path)}" title="${esc(s.path === PC ? 'Máy tính' : s.path)}">${icon(s.icon)}<span>${esc(s.name)}</span></button><button type="button" class="carr" data-sub="${esc(s.path)}" title="Thư mục con">›</button>`;
    }).join('');
    if (document.activeElement !== $('#addr')) $('#addr').value = d && d !== PC ? d : '';
    // quá dài: cuộn về cuối để luôn thấy thư mục hiện tại
    requestAnimationFrame(() => { const c = $('#crumbs'); c.scrollLeft = c.scrollWidth; });
  }
  let crumbPop = null;
  function closeCrumbPop() { if (crumbPop) { crumbPop.remove(); crumbPop = null; $$('#crumbs .open').forEach((x) => x.classList.remove('open')); } }
  async function openCrumbPop(btn) {
    const base = btn.dataset.sub;
    if (crumbPop && crumbPop.dataset.base === base) return closeCrumbPop();
    closeCrumbPop();
    let list;
    if (base === PC) list = PLACES.drives.map((d) => ({ dir: d.path, name: d.label, icon: DRIVE_ICON[d.kind] || 'i-drive' })).concat(PLACES.special.map((s) => ({ dir: s.path, name: s.name, icon: 'i-folder' })));
    else list = (await rc.listSubdirs(base).catch(() => [])).map((n) => ({ dir: joinDir(base, n), name: n, icon: 'i-folder' }));
    const cur = dirKey(curDir() || '');
    const pop = document.createElement('div');
    pop.className = 'crumb-pop';
    pop.dataset.base = base;
    pop.innerHTML = list.length
      ? list.map((x) => `<div class="srow${cur === dirKey(x.dir) || cur.startsWith(dirKey(x.dir) + (isWinPath(x.dir) ? '\\' : '/')) ? ' cur' : ''}" data-dir="${esc(x.dir)}" title="${esc(x.dir)}">${icon(x.icon)}<span class="nm">${esc(x.name)}</span></div>`).join('')
      : '<div class="shint">Không có thư mục con</div>';
    document.body.appendChild(pop);
    const r = btn.getBoundingClientRect();
    pop.style.left = Math.min(r.left, innerWidth - pop.offsetWidth - 8) + 'px';
    pop.style.top = r.bottom + 4 + 'px';
    pop.style.maxHeight = innerHeight - r.bottom - 20 + 'px';
    btn.classList.add('open');
    crumbPop = pop;
    const c = pop.querySelector('.cur');
    if (c) c.scrollIntoView({ block: 'nearest' });
    pop.addEventListener('click', (e) => {
      const x = e.target.closest('[data-dir]');
      if (!x) return;
      closeCrumbPop();
      openFolder(x.dataset.dir, { newTab: isMac ? e.metaKey : e.ctrlKey });
    });
  }
  document.addEventListener('mousedown', (e) => { if (crumbPop && !e.target.closest('.crumb-pop, .carr')) closeCrumbPop(); }, true);
  addEventListener('keydown', (e) => { if (crumbPop && e.key === 'Escape') { e.stopPropagation(); closeCrumbPop(); } }, true);
  addEventListener('resize', closeCrumbPop);
  $('#crumbs').addEventListener('click', (e) => {
    const a = e.target.closest('.carr');
    if (a) return openCrumbPop(a);
    const s = e.target.closest('.cseg');
    if (s) { closeCrumbPop(); if (!s.classList.contains('last')) openFolder(s.dataset.dir, { newTab: isMac ? e.metaKey : e.ctrlKey }); return; }
    $('#addr').focus(); // bấm chỗ trống: gõ / dán đường dẫn
  });
  $('#crumbs').addEventListener('auxclick', (e) => {
    const s = e.target.closest('.cseg');
    if (s && e.button === 1) openFolder(s.dataset.dir, { newTab: true });
  });
  $('#addr').addEventListener('focus', () => $('#addrwrap').classList.add('editing'));
  $('#addr').addEventListener('blur', () => $('#addrwrap').classList.remove('editing'));

  // ---- màn hình Máy tính ----
  const peekCache = new Map(); // dirKey -> kết quả đếm
  async function peekAll(dirs, done) {
    const todo = dirs.filter((d) => !peekCache.has(dirKey(d)));
    if (todo.length) {
      const res = await rc.peekDirs(todo).catch(() => []);
      for (const r of res) if (r) peekCache.set(dirKey(r.dir), r);
    }
    done();
  }
  function coverHtml(p) {
    if (!p || !p.cover) return '';
    return `<img class="fcover" loading="lazy" src="${esc(p.coverUrl || previewUrl(p.cover))}" alt="">`;
  }
  function peekText(p) {
    if (!p) return '';
    if (!p.ok) return 'Không mở được';
    const a = [];
    if (p.photos) a.push(p.photos + ' ảnh');
    if (p.videos) a.push(p.videos + ' video');
    if (p.dirs) a.push(p.dirs + ' thư mục');
    return a.join(' · ') || 'Trống';
  }
  function folderTile(dir, name, sub) {
    const p = peekCache.get(dirKey(dir));
    return `<div class="ftile" data-dir="${esc(dir)}" draggable="true" title="${esc(dir)}\nNhấp đúp để mở"><div class="fimg"><div class="fico">${coverHtml(p)}</div></div><div class="fmeta"><div class="fname">${esc(name)}</div><div class="fsub">${esc(sub != null ? sub : peekText(p))}</div></div></div>`;
  }
  function renderPlaces() {
    const box = $('#places');
    let h = '<div class="psec">Ổ đĩa &amp; thẻ nhớ</div><div class="pgrid">';
    for (const d of PLACES.drives) {
      const used = d.total ? 1 - d.free / d.total : 0;
      h += `<div class="ftile drive kind-${esc(d.kind)}" data-dir="${esc(d.path)}" title="${esc(d.path)}\nNhấp đúp để mở"><div class="fimg"><div class="dico">${icon(DRIVE_ICON[d.kind] || 'i-drive')}</div></div><div class="fmeta"><div class="fname">${esc(d.label)}</div><div class="fsub">${d.total ? `Trống ${fmtGB(d.free)} / ${fmtGB(d.total)}` : esc(d.path)}</div>${d.total ? `<div class="cap big${used > 0.9 ? ' warn' : ''}"><i style="width:${Math.round(used * 100)}%"></i></div>` : ''}${d.kind === 'card' ? '<button class="btn primary mini-ingest" data-ingest="1">⤓ Nhập ảnh</button>' : ''}</div></div>`;
    }
    if (!PLACES.drives.length) h += '<div class="shint">Đang đọc ổ đĩa…</div>';
    h += '</div>';
    const favs = (S.settings && S.settings.favorites) || [];
    const recent = ((S.settings && S.settings.recent) || []).slice(0, 12);
    const groups = [['Thư mục người dùng', PLACES.special.map((s) => [s.path, s.name])], ['Thư mục ghim', favs.map((f) => [f, basename(f) || f])], ['Mở gần đây', recent.map((r) => [r, basename(r) || r])]];
    for (const [title, list] of groups) {
      if (!list.length) continue;
      h += `<div class="psec">${title}</div><div class="pgrid">` + list.map(([d, n]) => folderTile(d, n)).join('') + '</div>';
    }
    box.innerHTML = h;
    const all = [...PLACES.special.map((s) => s.path), ...favs, ...recent];
    peekAll(all, () => { if (isPC()) box.querySelectorAll('.ftile[data-dir]:not(.drive)').forEach((el) => {
      const p = peekCache.get(dirKey(el.dataset.dir));
      if (!p) return;
      el.querySelector('.fsub').textContent = peekText(p);
      const ic = el.querySelector('.fico');
      if (!ic.firstChild && p.cover) ic.innerHTML = coverHtml(p);
    }); });
  }

  // ---- thư mục con trong lưới ----
  function renderFolders() {
    const box = $('#folders');
    const l = S.listing;
    const subs = l && S.dir ? l.subdirs : [];
    box.hidden = !subs.length;
    if (!subs.length) { box.innerHTML = ''; return; }
    const dirs = subs.map((n) => joinDir(l.dir, n));
    box.innerHTML = dirs.map((d, i) => folderTile(d, subs[i])).join('');
    sizeFolders();
    const token = S.loadToken;
    peekAll(dirs, () => {
      if (token !== S.loadToken) return;
      box.querySelectorAll('.ftile').forEach((el) => {
        const p = peekCache.get(dirKey(el.dataset.dir));
        if (!p) return;
        el.querySelector('.fsub').textContent = peekText(p);
        const ic = el.querySelector('.fico');
        if (!ic.firstChild && p.cover) ic.innerHTML = coverHtml(p);
      });
    });
  }
  function sizeFolders() {
    const box = $('#folders');
    if (box.hidden) return;
    box.style.setProperty('--fw', S.cellW + 'px');
    box.style.setProperty('--fh', S.cellH + 'px');
    box.style.setProperty('--gap', GAP + 'px');
  }
  function tileHandlers(box) {
    box.addEventListener('click', (e) => {
      if (e.target.closest('[data-ingest]')) { openIngest(); return; }
      const t = e.target.closest('.ftile');
      $$('.ftile.sel').forEach((x) => x !== t && x.classList.remove('sel'));
      if (t) t.classList.add('sel');
    });
    box.addEventListener('dblclick', (e) => {
      const t = e.target.closest('.ftile[data-dir]');
      if (t) openFolder(t.dataset.dir, { newTab: isMac ? e.metaKey : e.ctrlKey });
    });
    box.addEventListener('auxclick', (e) => {
      const t = e.target.closest('.ftile[data-dir]');
      if (t && e.button === 1) openFolder(t.dataset.dir, { newTab: true });
    });
    box.addEventListener('dragstart', (e) => {
      const t = e.target.closest('.ftile[data-dir]');
      if (!t) return;
      e.stopPropagation();
      e.dataTransfer.setData('text/x-tmv-dir', t.dataset.dir);
      e.dataTransfer.effectAllowed = 'link';
    });
  }
  for (const b of [$('#folders'), $('#places')]) b.addEventListener('error', (e) => { if (e.target.matches && e.target.matches('img.fcover')) e.target.remove(); }, true);
  tileHandlers($('#folders'));
  tileHandlers($('#places'));

  // ---- bộ lọc ----
  let FACETS = [];
  let facetTimer = 0;
  const facetsClosed = () => new Set((S.settings && S.settings.facetsClosed) || []);
  const typesOf = (it) => (it.pair ? ['jpeg', 'raw'] : [typeOf(it)]);
  function facetSel(key) {
    const f = S.filter;
    if (key === 'rating') return f.starsOn ? f.stars : new Set();
    if (key === 'label') return f.labelsOn ? f.labels : new Set();
    return f.facets[key] || new Set();
  }
  function anyFacet() {
    const f = S.filter;
    return (f.starsOn && f.stars.size > 0) || (f.labelsOn && f.labels.size > 0) || Object.values(f.facets).some((s) => s.size);
  }
  function scheduleFacets(ms = 120) {
    if (facetTimer) return; // gom nhiều lần gọi liền nhau thành 1 lần vẽ
    facetTimer = setTimeout(() => { facetTimer = 0; renderFacets(); }, ms);
  }
  const FACET_MAX = 10;
  const facetMore = new Set();
  function renderFacets() {
    const box = $('#facets');
    $('#facet-clear').hidden = !anyFacet();
    if (!S.items.length) {
      FACETS = [];
      box.innerHTML = `<div class="shint pad">${isPC() ? 'Mở một thư mục ảnh để lọc theo máy ảnh, ống kính, ISO, ngày chụp…' : 'Thư mục này không có ảnh'}</div>`;
      return;
    }
    FACETS = Facets.compute(S.items, { typesOf });
    const closed = facetsClosed();
    const LABEL_COLOR = { Red: 'var(--red)', Yellow: 'var(--yellow)', Green: 'var(--green)', Blue: 'var(--blue)', Purple: 'var(--purple)' };
    let h = '';
    FACETS.forEach((g, gi) => {
      if (!g.known && g.key !== 'rating' && g.key !== 'label') return; // cả thư mục không có thông tin này
      const sel = facetSel(g.key);
      const isClosed = closed.has(g.key);
      h += `<div class="fgp${isClosed ? ' closed' : ''}" data-g="${g.key}"><div class="fgh" data-fold="${g.key}"><span class="chev">▾</span>${esc(g.title)}${sel.size ? `<b class="fcount">${sel.size}</b>` : ''}</div>`;
      if (!isClosed) {
        const rows = facetMore.has(g.key) ? g.rows : g.rows.slice(0, FACET_MAX);
        rows.forEach((r) => {
          const ri = g.rows.indexOf(r);
          const sw = g.key === 'label' && LABEL_COLOR[r.v] ? `<i class="fsw" style="background:${LABEL_COLOR[r.v]}"></i>` : '';
          const lbl = g.key === 'rating' && r.v ? `<span class="fstar">${esc(r.label)}</span>` : esc(r.label);
          h += `<label class="frow${sel.has(r.v) ? ' on' : ''}${r.unknown ? ' unk' : ''}" title="${esc(r.label)}: ${r.n} ảnh"><input type="checkbox" data-gi="${gi}" data-ri="${ri}"${sel.has(r.v) ? ' checked' : ''}>${sw}<span class="fl">${lbl}</span><span class="fn">${r.n}</span></label>`;
        });
        if (g.rows.length > FACET_MAX) h += `<button type="button" class="fmore" data-more="${g.key}">${facetMore.has(g.key) ? 'Thu gọn' : `Hiện thêm ${g.rows.length - FACET_MAX}…`}</button>`;
      }
      h += '</div>';
    });
    if (S.metaLoading) h += '<div class="shint pad">Đang đọc thông tin ảnh…</div>';
    const st = box.scrollTop;
    box.innerHTML = h;
    box.scrollTop = st;
  }
  $('#facets').addEventListener('change', (e) => {
    const cb = e.target.closest('input[data-gi]');
    if (!cb) return;
    const g = FACETS[Number(cb.dataset.gi)];
    const r = g && g.rows[Number(cb.dataset.ri)];
    if (!r) return;
    const f = S.filter;
    if (g.key === 'rating' || g.key === 'label') {
      const set = g.key === 'rating' ? f.stars : f.labels;
      const on = g.key === 'rating' ? 'starsOn' : 'labelsOn';
      if (!f[on]) set.clear();
      if (cb.checked) set.add(r.v); else set.delete(r.v);
      f[on] = set.size > 0;
      renderFilterChips();
    } else {
      const set = f.facets[g.key] || (f.facets[g.key] = new Set());
      if (cb.checked) set.add(r.v); else set.delete(r.v);
    }
    applyView();
    renderFacets();
  });
  $('#facets').addEventListener('click', (e) => {
    const more = e.target.closest('[data-more]');
    if (more) { const k = more.dataset.more; if (facetMore.has(k)) facetMore.delete(k); else facetMore.add(k); renderFacets(); return; }
    const fold = e.target.closest('[data-fold]');
    if (!fold) return;
    const closed = facetsClosed();
    const k = fold.dataset.fold;
    if (closed.has(k)) closed.delete(k); else closed.add(k);
    S.settings.facetsClosed = [...closed];
    rc.setSettings({ facetsClosed: [...closed] }).then((x) => (S.settings = x));
    renderFacets();
  });
  function clearFacets() {
    const f = S.filter;
    f.facets = {};
    f.stars.clear();
    f.labels.clear();
    f.starsOn = f.labelsOn = false;
    renderFilterChips();
    applyView();
    renderFacets();
  }
  $('#facet-clear').onclick = clearFacets;

  // ------------------------- Toolbar -------------------------
  async function pickAndOpen() {
    const p = await rc.pickFolder({ title: 'Mở thư mục ảnh', defaultPath: S.dir || S.settings.lastDir || undefined });
    if (p) openFolder(p);
  }
  $('#btn-open').onclick = pickAndOpen;
  $('#btn-open2').onclick = pickAndOpen;
  $('#btn-ingest').onclick = openIngest;
  $('#btn-ingest2').onclick = openIngest;
  $('#btn-info').onclick = toggleInfo;
  $('#btn-help').onclick = () => $('#dlg-help').showModal();
  $('#btn-settings').onclick = () => openSettings();
  $('#btn-account').onclick = () => openSettings('account');

  // ------------------------- Kéo đổi độ rộng thanh bên -------------------------
  const PANE = { sidebar: { def: 220, min: 160, max: 520 }, info: { def: 320, min: 260, max: 620 } };
  function setPaneWidth(name, w, save) {
    const p = PANE[name], el = $('#' + name);
    if (!p || !el) return;
    w = Math.round(Math.min(p.max, Math.max(p.min, w)));
    el.style.width = w + 'px';
    if (save) {
      try {
        const all = JSON.parse(localStorage.getItem('tmv.paneW') || '{}');
        all[name] = w;
        localStorage.setItem('tmv.paneW', JSON.stringify(all));
      } catch (e) {}
    }
  }
  try {
    const saved = JSON.parse(localStorage.getItem('tmv.paneW') || '{}');
    for (const k of Object.keys(PANE)) if (saved[k]) setPaneWidth(k, saved[k]);
  } catch (e) {}
  $$('.pane-resizer').forEach((h) => {
    const name = h.dataset.pane;
    h.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const el = $('#' + name), x0 = e.clientX, w0 = el.getBoundingClientRect().width;
      h.setPointerCapture(e.pointerId);
      h.classList.add('drag');
      document.body.classList.add('pane-dragging');
      const move = (ev) => setPaneWidth(name, w0 + (name === 'info' ? x0 - ev.clientX : ev.clientX - x0));
      const up = () => {
        h.removeEventListener('pointermove', move);
        h.removeEventListener('pointerup', up);
        h.removeEventListener('pointercancel', up);
        h.classList.remove('drag');
        document.body.classList.remove('pane-dragging');
        setPaneWidth(name, el.getBoundingClientRect().width, true);
      };
      h.addEventListener('pointermove', move);
      h.addEventListener('pointerup', up);
      h.addEventListener('pointercancel', up);
    });
    h.addEventListener('dblclick', () => setPaneWidth(name, PANE[name].def, true));
  });

  function toggleInfo() {
    const hide = !document.body.classList.contains('no-info');
    document.body.classList.toggle('no-info', hide);
    rc.setSettings({ showInfoPanel: !hide }).then((s) => (S.settings = s));
    layout();
  }

  $$('#f-tag button').forEach((b) => {
    b.onclick = () => {
      $$('#f-tag button').forEach((x) => x.classList.toggle('on', x === b));
      S.filter.tag = b.dataset.v;
      applyView();
    };
  });
  $('#f-ai').onchange = (e) => {
    S.filter.ai = e.target.value;
    if (S.filter.ai && !S.items.some((i) => i.flags)) {
      toast('Chưa phân tích thư mục này: bấm ✨ Phân tích trước');
    }
    applyView();
  };
  // Loại file: Tất cả (tách riêng) / RAW + JPG gộp chung / Chỉ RAW / Chỉ JPG / Khác
  $('#f-type').onchange = async (e) => {
    const v = e.target.value;
    const wasPair = S.settings.fileView === 'pair';
    S.settings = await rc.setSettings({ fileView: v || 'all' });
    S.filter.type = v === 'pair' ? '' : v;
    if (wasPair !== (v === 'pair') && S.dir) {
      const dir = S.dir;
      S.dir = null; // mở lại thư mục để gộp / tách RAW + JPG
      await openFolder(dir);
    } else applyView();
  };
  let qTimer = null;
  $('#f-search').oninput = (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      S.filter.q = e.target.value.trim();
      applyView();
    }, 200);
  };
  $('#sort').onchange = (e) => {
    S.sort = e.target.value;
    rc.setSettings({ sort: S.sort }).then((s) => (S.settings = s));
    applyView();
  };
  $('#thumb-size').oninput = (e) => {
    S.settings.thumbSize = Number(e.target.value);
    layout();
    if (S.focus >= 0) scrollIntoView(S.focus);
  };
  $('#thumb-size').onchange = (e) => rc.setSettings({ thumbSize: Number(e.target.value) }).then((s) => (S.settings = s));

  function updateCount() {
    const total = S.items.length;
    const shown = S.view.length;
    const tagged = S.items.filter((i) => i.meta && i.meta.tagged).length;
    const nf = S.dir && S.listing ? S.listing.subdirs.length : 0;
    $('#st-count').textContent = total
      ? `${nf ? nf + ' thư mục · ' : ''}${shown === total ? total : `${shown}/${total}`} ảnh · ${S.selected.size} đã chọn · ${tagged} đã tag`
      : nf ? `${nf} thư mục` : '';
  }
  function updateProgress() {
    if (S.metaLoading) return;
    const p = Thumbs.pending;
    $('#st-progress').textContent = p ? `Đang tạo thumbnail… còn ${p}` : '';
  }

  // ------------------------- Settings -------------------------
  // ------------------------- Giao diện màu -------------------------
  const THEMES = [
    { id: 'dark', name: 'Tối (mặc định)', sw: ['#1b1c1f', '#2c2e33', '#f0a030'] },
    { id: 'black', name: 'Đen tuyền', sw: ['#000000', '#18181a', '#f0a030'] },
    { id: 'gold', name: 'Mũ Vàng', sw: ['#17130b', '#2d2516', '#ffc21a'] },
    { id: 'navy', name: 'Xanh đêm', sw: ['#0f1724', '#1d2b43', '#4fb3ff'] },
    { id: 'gray', name: 'Xám trung tính', sw: ['#6b6b6b', '#5e5e5e', '#f0a030'] },
    { id: 'light', name: 'Sáng', sw: ['#f3f3f5', '#ffffff', '#e08a00'] },
  ];
  const ACCENTS = ['#f0a030', '#ffc21a', '#e5484d', '#46a758', '#3d8bfd', '#8e4ec6', '#ff6eb4', '#14b8a6'];
  function applyTheme(theme, accent) {
    const root = document.documentElement;
    if (!theme || theme === 'dark') delete root.dataset.theme;
    else root.dataset.theme = theme;
    if (accent) {
      root.style.setProperty('--accent', accent);
      const n = parseInt(accent.slice(1), 16);
      const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
      root.style.setProperty('--on-accent', lum > 0.55 ? '#1b1300' : '#ffffff');
    } else {
      root.style.removeProperty('--accent');
      root.style.removeProperty('--on-accent');
    }
    try {
      localStorage.setItem('tmv-theme', JSON.stringify({ theme, accent }));
    } catch {}
  }
  try {
    const t = JSON.parse(localStorage.getItem('tmv-theme') || 'null');
    if (t) applyTheme(t.theme, t.accent); // áp ngay khi mở để không bị nháy màu
  } catch {}
  function renderThemeSettings() {
    const s = S.settings;
    const cur = s.theme || 'dark';
    $('#set-themes').innerHTML = THEMES.map(
      (t) => `<button type="button" class="theme-opt ${t.id === cur ? 'on' : ''}" data-theme="${t.id}"><div class="sw">${t.sw.map((c) => `<i style="background:${c}"></i>`).join('')}</div><div class="nm">${t.name}</div></button>`
    ).join('');
    const acc = s.accent || '';
    $('#set-accents').innerHTML =
      '<span class="muted small">Màu nhấn:</span>' +
      `<button type="button" class="btn small ${acc ? '' : 'on'}" data-accent="">Theo giao diện</button>` +
      ACCENTS.map((c) => `<button type="button" class="ac ${acc === c ? 'on' : ''}" data-accent="${c}" style="background:${c}" title="${c}"></button>`).join('') +
      `<input type="color" id="set-accent-custom" value="${acc || '#f0a030'}" title="Chọn màu khác">`;
  }
  async function saveTheme(patch) {
    S.settings = await rc.setSettings(patch);
    applyTheme(S.settings.theme, S.settings.accent);
    renderThemeSettings();
  }
  $('#set-themes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme]');
    if (b) saveTheme({ theme: b.dataset.theme });
  });
  $('#set-accents').addEventListener('click', (e) => {
    const b = e.target.closest('[data-accent]');
    if (b) saveTheme({ accent: b.dataset.accent });
  });
  $('#set-accents').addEventListener('change', (e) => {
    if (e.target.id === 'set-accent-custom') saveTheme({ accent: e.target.value });
  });

  // ------------------------- Sắp xếp & đổi tên bộ ảnh nhiều máy -------------------------
  const ORGUI = { step: 'setup', cams: [], result: null, running: false };
  const orgDlg = () => $('#dlg-org');
  function orgStep(step) {
    ORGUI.step = step;
    $$('#dlg-org [data-step]').forEach((el) => (el.hidden = el.dataset.step !== step));
    const next = $('#org-next');
    $('#org-back').hidden = step !== 'preview';
    $('#org-cancel').hidden = step === 'run' || step === 'done';
    next.hidden = step === 'run';
    next.textContent = step === 'setup' ? 'Xem trước ›' : step === 'preview' ? 'Bắt đầu sắp xếp' : 'Xong';
    $('#org-undo').hidden = step !== 'done';
    $('#org-log').hidden = step !== 'done' || !(ORGUI.result && ORGUI.result.logFile);
  }
  function orgNameExample() {
    let p = $('#org-prefix').value.trim();
    if (p && !/[_\-\s.]$/.test(p)) p += '_';
    const d = Number($('#org-digits').value) || 4;
    const n = Math.max(0, Number($('#org-start').value) || 1);
    $('#org-name-ex').innerHTML = `Ảnh sẽ có tên: <b>${esc(p + String(n).padStart(d, '0'))}</b>, <b>${esc(p + String(n + 1).padStart(d, '0'))}</b>…`;
  }
  async function orgLoadBase(base) {
    $('#org-base').value = base;
    $('#org-cams').innerHTML = '<tr><td colspan="6" class="muted">Đang quét…</td></tr>';
    try {
      const r = await rc.orgScan(base);
      ORGUI.cams = r.cams;
      $('#org-cams').innerHTML = r.cams.length
        ? r.cams
            .map(
              (c, i) =>
                `<tr><td class="nm" title="${esc(c.path || base)}">📁 ${esc(c.name)}</td><td class="n">${c.jpg}</td><td class="n">${c.raw + c.img}</td><td class="n">${c.video}</td>` +
                `<td><input type="number" step="1" value="0" data-off="${i}"></td><td><label class="check"><input type="checkbox" data-bride="${i}"> Nhà Gái</label></td></tr>`
            )
            .join('')
        : '<tr><td colspan="6" class="muted">Không thấy ảnh nào trong thư mục này.</td></tr>';
    } catch (err) {
      $('#org-cams').innerHTML = `<tr><td colspan="6" class="muted">Lỗi: ${esc(err.message || err)}</td></tr>`;
    }
  }
  function orgOpts() {
    const offsets = {};
    const bride = {};
    ORGUI.cams.forEach((c, i) => {
      const off = Math.round(Number($(`[data-off="${i}"]`).value) || 0);
      if (off) offsets[c.path] = off;
      if ($(`[data-bride="${i}"]`).checked) bride[c.path] = true;
    });
    return {
      prefix: $('#org-prefix').value,
      startSeq: Number($('#org-start').value) || 1,
      digits: Number($('#org-digits').value) || 4,
      offsets,
      bride,
      byDate: $('#org-bydate').checked,
      requirePair: $('#org-pair').checked,
      sortJunk: $('#org-junk').checked,
      writeShift: $('#org-writeshift').checked,
      brideSuffix: ' ' + ($('#org-bride').value.trim() || 'Nhà Gái'),
    };
  }
  async function openOrganize() {
    const d = orgDlg();
    if (d.open) return;
    const saved = S.settings.organize || {};
    $('#org-prefix').value = saved.prefix || 'TMV';
    $('#org-digits').value = String(saved.digits || 4);
    $('#org-start').value = 1;
    $('#org-bydate').checked = saved.byDate !== false;
    $('#org-pair').checked = saved.requirePair !== false;
    $('#org-junk').checked = saved.sortJunk !== false;
    $('#org-writeshift').checked = saved.writeShift !== false;
    $('#org-bride').value = saved.bride || 'Nhà Gái';
    ORGUI.result = null;
    ORGUI.cams = [];
    orgStep('setup');
    orgNameExample();
    d.showModal();
    if (S.dir) await orgLoadBase(S.dir);
    else $('#org-cams').innerHTML = '<tr><td colspan="6" class="muted">Bấm Chọn… để chọn thư mục tổng.</td></tr>';
  }
  $('#org-prefix').oninput = orgNameExample;
  $('#org-start').oninput = orgNameExample;
  $('#org-digits').onchange = orgNameExample;
  $('#org-pick').onclick = async () => {
    const p = await rc.pickFolder({ title: 'Chọn thư mục tổng (mỗi thư mục con là 1 máy ảnh)', defaultPath: $('#org-base').value || S.dir });
    if (p) await orgLoadBase(p);
  };
  $('#org-cancel').onclick = () => orgDlg().close();
  $('#org-back').onclick = () => orgStep('setup');
  orgDlg().addEventListener('cancel', (e) => {
    if (ORGUI.running) e.preventDefault();
  });
  rc.onOrgProgress((p) => {
    if (!orgDlg().open) return;
    const names = { read: 'Đang đọc giờ chụp', shift: 'Đang chỉnh lệch giờ', move: 'Đang chuyển ảnh', rename: 'Đang đặt tên', extra: 'Đang dọn video / file rác / ảnh lẻ', undo: 'Đang hoàn tác', done: 'Xong' };
    $('#org-bar').value = p.total ? p.done / p.total : 0;
    $('#org-ptext').textContent = `${names[p.phase] || ''} ${p.total ? `${p.done}/${p.total}` : ''} ${p.file ? '· ' + p.file : ''}`;
  });
  function orgRow(r) {
    return `<div class="r"><span>${esc(r.from)}</span><b>→</b><span>${esc(r.to)}${r.n > 1 ? ` <span class="muted">+${r.n - 1}</span>` : ''}${r.off ? ` <span class="muted">(${r.off > 0 ? '+' : ''}${r.off}′)</span>` : ''}</span></div>`;
  }
  $('#org-next').onclick = async () => {
    if (ORGUI.step === 'setup') {
      if (!$('#org-base').value) return toast('Chưa chọn thư mục tổng', { error: true });
      if (!$('#org-prefix').value.trim()) {
        $('#org-prefix').focus();
        return toast('Nhập tên ảnh (tiền tố), ví dụ TMV hoặc tên cô dâu chú rể', { error: true });
      }
      const opts = orgOpts();
      S.settings = await rc.setSettings({ organize: { prefix: opts.prefix.trim(), digits: opts.digits, byDate: opts.byDate, requirePair: opts.requirePair, sortJunk: opts.sortJunk, writeShift: opts.writeShift, bride: $('#org-bride').value.trim() } });
      orgStep('run');
      let pv;
      try {
        pv = await rc.orgPlan(opts);
      } catch (err) {
        orgStep('setup');
        return toast('Lỗi: ' + (err.message || err), { error: true, ms: 6000 });
      }
      const s = pv.stats;
      const k = (n, t, cls = '') => `<div class="k ${cls}"><b>${n}</b>${t}</div>`;
      $('#org-summary').innerHTML =
        k(s.units, 'ảnh sẽ đặt tên') +
        k(s.pairs, 'cặp JPG + RAW') +
        (s.shifted ? k(s.shifted, 'ảnh chỉnh lệch giờ') : '') +
        (s.loose ? k(s.loose, 'file lẻ → File_Lẻ', 'warn') : '') +
        (s.video ? k(s.video, 'video → File_Video') : '') +
        (s.junk ? k(s.junk, 'file khác → File_Rác') : '') +
        (s.noDate ? k(s.noDate, 'ảnh không có giờ chụp (dùng ngày sửa file)', 'warn') : '');
      $('#org-prev').innerHTML =
        (pv.folders.length && pv.folders[0].name
          ? '<h4>Thư mục theo ngày</h4>' + pv.folders.map((f) => `<div class="f"><span>📁 ${esc(f.name)}</span><span class="muted">${f.count} ảnh · ${esc(f.first)} … ${esc(f.last)}</span></div>`).join('')
          : '') +
        '<h4>Xem trước tên mới</h4>' +
        pv.head.map(orgRow).join('') +
        (pv.tail.length ? '<div class="muted">…</div>' + pv.tail.map(orgRow).join('') : '');
      orgStep(s.units ? 'preview' : 'setup');
      if (!s.units) toast('Không có ảnh nào để đặt tên. Kiểm tra lại thư mục hoặc bỏ tích "Chỉ đặt tên ảnh có đủ cặp".', { error: true, ms: 7000 });
    } else if (ORGUI.step === 'preview') {
      ORGUI.running = true;
      orgStep('run');
      try {
        const r = await rc.orgRun();
        ORGUI.result = r;
        $('#org-result').innerHTML =
          `<p><b>✓ Đã sắp xếp xong.</b> ${r.errorCount ? `<span style="color:#ff6b6b">${r.errorCount} file lỗi (xem file log).</span>` : 'Không có lỗi.'}</p>` +
          (r.errors.length ? `<div class="muted small">${r.errors.slice(0, 5).map((e) => esc(e.file + ': ' + e.error)).join('<br>')}</div>` : '');
        $('#org-folders').innerHTML = r.folders.length
          ? '<div class="field-title">Đặt tên lại thư mục <span class="muted small">(vd. "Lễ Vu Quy", "Lễ Thành Hôn"; để nguyên nếu không cần)</span></div>' +
            r.folders.map((f, i) => `<div class="fr"><span title="${esc(f)}">📁 ${esc(f.split(/[\\/]/).pop())}</span><input data-fold="${i}" value="${esc(f.split(/[\\/]/).pop())}"><span></span></div>`).join('')
          : '';
        orgStep('done');
      } catch (err) {
        orgStep('preview');
        toast('Lỗi: ' + (err.message || err), { error: true, ms: 7000 });
      } finally {
        ORGUI.running = false;
      }
    } else if (ORGUI.step === 'done') {
      const r = ORGUI.result;
      const list = r.folders.map((f, i) => ({ from: f, name: $(`[data-fold="${i}"]`).value })).filter((x) => x.name.trim() && x.name.trim() !== x.from.split(/[\\/]/).pop());
      if (list.length) {
        const res = await rc.orgRenameFolders(list);
        const bad = res.filter((x) => x.error);
        if (bad.length) toast(`Không đổi được tên ${bad.length} thư mục: ${bad[0].error}`, { error: true, ms: 6000 });
      }
      orgDlg().close();
      toast('Đã sắp xếp xong. Muốn trả lại như cũ: menu Tệp → Hoàn tác lần sắp xếp gần nhất.', { ms: 6000 });
      S.dir = null;
      await openFolder(r.base);
    }
  };
  $('#org-log').onclick = () => ORGUI.result && ORGUI.result.logFile && rc.reveal(ORGUI.result.logFile);
  async function organizeUndo({ fromDialog = false } = {}) {
    const info = await rc.orgUndoInfo();
    if (!info) return toast('Không có lần sắp xếp nào để hoàn tác');
    const when = new Date(info.at).toLocaleString('vi-VN');
    if (!confirm(`Hoàn tác lần sắp xếp lúc ${when}?\n\n${info.base}\n\nẢnh sẽ được trả về tên và thư mục cũ, giờ chụp được chỉnh lại như trước.`)) return;
    if (fromDialog) orgStep('run');
    const r = await rc.orgUndo();
    if (fromDialog) orgDlg().close();
    if (!r.ok) return toast(r.error, { error: true });
    toast(r.errors ? `Đã hoàn tác, ${r.errors} bước lỗi` : 'Đã hoàn tác: ảnh đã về như cũ', { error: !!r.errors, ms: 6000 });
    S.dir = null;
    await openFolder(r.base);
  }
  $('#org-undo').onclick = () => organizeUndo({ fromDialog: true });
  $('#btn-organize').onclick = openOrganize;
  for (const id of ['#dlg-org', '#dlg-codes']) $(id + ' form').addEventListener('submit', (e) => e.preventDefault());

  // ------------------------- Lọc ảnh theo số khách chọn -------------------------
  const CD = { result: null };
  function cdFiles() {
    return CD.result ? CD.result.codes.flatMap((c) => c.files) : [];
  }
  function cdButtons() {
    const n = cdFiles().length;
    $('#cd-copy').disabled = !n;
    $('#cd-move').disabled = !n;
    const inGrid = n && S.dir && cdFiles().some((f) => S.byPath.has(f) || S.items.some((it) => it.pair === f));
    $('#cd-select').disabled = !inGrid;
  }
  async function cdLoadRoot(root) {
    $('#cd-root').value = root;
    CD.result = null;
    cdButtons();
    const subs = await rc.codesSubdirs(root).catch(() => []);
    $('#cd-subs-wrap').hidden = !subs.length;
    $('#cd-subs').innerHTML = subs.map((s) => `<label class="check"><input type="checkbox" data-sub="${esc(s)}" checked> ${esc(s)}</label>`).join('');
  }
  async function openCodeFilter() {
    const d = $('#dlg-codes');
    if (d.open) return;
    d.showModal();
    if (S.dir && $('#cd-root').value !== S.dir) await cdLoadRoot(S.dir);
    $('#cd-text').focus();
  }
  $('#cd-pick').onclick = async () => {
    const p = await rc.pickFolder({ title: 'Chọn thư mục ảnh', defaultPath: $('#cd-root').value || S.dir });
    if (p) await cdLoadRoot(p);
  };
  $('#cd-close').onclick = () => $('#dlg-codes').close();
  $('#cd-check').onclick = async () => {
    const root = $('#cd-root').value;
    const text = $('#cd-text').value;
    if (!root) return toast('Chưa chọn thư mục ảnh', { error: true });
    if (!/\d/.test(text)) return toast('Chưa dán số ảnh nào', { error: true });
    $('#cd-result').innerHTML = 'Đang tìm…';
    const boxes = $$('#cd-subs [data-sub]');
    const subdirs = boxes.length ? boxes.filter((b) => b.checked).map((b) => b.dataset.sub) : null;
    const r = await rc.codesScan({ root, subdirs, text });
    CD.result = r;
    const found = r.codes.filter((c) => c.files.length);
    const nFiles = found.reduce((n, c) => n + c.files.length, 0);
    const base = (f) => f.split(/[\\/]/).pop();
    $('#cd-result').innerHTML =
      `<div class="sum">Tìm thấy <b>${found.length}/${r.codes.length}</b> số · ${nFiles} file (đã quét ${r.scanned} ảnh)</div>` +
      (r.missing.length
        ? `<div class="miss"><b style="color:#ff6b6b">Không tìm thấy ${r.missing.length} số:</b><br>${r.missing.map((m) => `<span class="chip-m">${esc(m)}</span>`).join('')} <button type="button" class="mini" id="cd-copymiss">Copy danh sách thiếu</button></div>`
        : '<div class="miss" style="color:#5fd38d">✓ Tìm thấy đủ tất cả các số.</div>') +
      found.map((c) => `<div class="ok"><b>${esc(c.code)}</b><span>${c.files.map((f) => esc(base(f))).join(', ')}</span></div>`).join('');
    const cm = $('#cd-copymiss');
    if (cm) cm.onclick = () => rc.copyText(r.missing.join(', ')).then(() => toast('Đã copy danh sách số không tìm thấy'));
    cdButtons();
  };
  $('#cd-select').onclick = () => {
    const want = new Set(cdFiles());
    const paths = S.items.filter((it) => want.has(it.path) || (it.pair && want.has(it.pair))).map((it) => it.path);
    // bỏ bộ lọc đang ẩn ảnh để thấy hết ảnh được chọn
    const hidden = paths.filter((p) => !S.viewIndex.has(p)).length;
    selectPaths(paths.filter((p) => S.viewIndex.has(p)));
    $('#dlg-codes').close();
    toast(`Đã chọn ${paths.length - hidden} ảnh trong lưới${hidden ? ` (${hidden} ảnh đang bị bộ lọc ẩn)` : ''}. Bấm T để tag, 1–5 chấm sao, Ctrl/Cmd+Shift+S để xuất.`, { ms: 7000 });
  };
  async function cdTransfer(mode) {
    const files = [...new Set(cdFiles())];
    if (!files.length) return;
    const root = $('#cd-root').value;
    const dest = await rc.pickFolder({ title: mode === 'copy' ? 'Copy ảnh khách chọn tới thư mục' : 'Di chuyển ảnh khách chọn tới thư mục', defaultPath: root });
    if (!dest) return;
    if (mode === 'move' && !confirm(`Di chuyển ${files.length} file sang:\n${dest}?`)) return;
    status('Đang xử lý…');
    const res = await rc.transfer(files, { mode, destDir: dest });
    status('');
    const errs = res.filter((r) => r.error);
    toast(errs.length ? `${errs.length} file lỗi: ${errs[0].error}` : `Đã ${mode === 'copy' ? 'copy' : 'di chuyển'} ${res.length} file tới ${dest}`, { error: !!errs.length, ms: 6000 });
    if (mode === 'move') {
      CD.result = null;
      cdButtons();
      if (S.dir) await openFolder(S.dir, { keepSelection: false });
    }
  }
  $('#cd-copy').onclick = () => cdTransfer('copy');
  $('#cd-move').onclick = () => cdTransfer('move');
  $('#btn-codes').onclick = openCodeFilter;

  // ------------------------- Bố cục thanh công cụ -------------------------
  const TB_POS = ['top', 'bottom', 'left', 'right'];
  function applyToolbarLayout() {
    const s = S.settings || {};
    const pos = TB_POS.includes(s.toolbarPos) ? s.toolbarPos : 'top';
    const b = document.body.classList;
    for (const p of TB_POS) b.toggle('tb-' + p, p === pos);
    b.toggle('tb-v', pos === 'left' || pos === 'right');
    b.toggle('tb-compact', s.toolbarStyle === 'compact');
    $$('#set-tbpos .tb-opt').forEach((x) => x.classList.toggle('on', x.dataset.pos === pos));
    $('#set-tbstyle').value = s.toolbarStyle === 'compact' ? 'compact' : 'full';
    try {
      localStorage.setItem('tmv-toolbar', JSON.stringify({ toolbarPos: pos, toolbarStyle: s.toolbarStyle }));
    } catch {}
  }
  try {
    const t = JSON.parse(localStorage.getItem('tmv-toolbar') || 'null');
    if (t) {
      S.settings = { ...(S.settings || {}), ...t };
      applyToolbarLayout(); // áp ngay khi mở để không bị nhảy bố cục
    }
  } catch {}
  async function saveToolbar(patch) {
    S.settings = await rc.setSettings(patch);
    applyToolbarLayout();
  }
  $('#set-tbpos').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pos]');
    if (b) saveToolbar({ toolbarPos: b.dataset.pos });
  });
  $('#set-tbstyle').onchange = (e) => saveToolbar({ toolbarStyle: e.target.value });

  // ------------------------- Báo lỗi -------------------------
  const BUG = { images: [], sending: false };
  const BUG_MAX = 3;
  // nén ảnh: cạnh dài tối đa 1600 px, JPEG 82% (đủ nhìn rõ lỗi, gửi nhanh)
  async function bugCompress(blob, name) {
    const bmp = await createImageBitmap(blob);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * k)), Math.max(1, Math.round(bmp.height * k)));
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const out = await c.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    const data = await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result).replace(/^data:[^,]*,/, ''));
      fr.onerror = rej;
      fr.readAsDataURL(out);
    });
    return { name: String(name || 'anh.jpg').replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg', data };
  }
  function renderBugImages() {
    $('#bug-imgs').innerHTML = BUG.images.map((im, i) =>
      `<div class="bi" title="${esc(im.name)}"><img src="data:${im.type};base64,${im.data}" alt=""><button type="button" data-rm="${i}" title="Bỏ ảnh này">×</button></div>`).join('');
    const full = BUG.images.length >= BUG_MAX;
    $('#bug-shot').disabled = full;
    $('#bug-pick').disabled = full;
  }
  async function bugAddBlobs(list) {
    for (const f of list) {
      if (BUG.images.length >= BUG_MAX) {
        toast(`Tối đa ${BUG_MAX} ảnh`);
        break;
      }
      if (!f || !/^image\//.test(f.type)) continue;
      try {
        BUG.images.push(await bugCompress(f, f.name));
      } catch {
        toast('Không đọc được ảnh ' + (f.name || ''), { error: true });
      }
    }
    renderBugImages();
  }
  function openBugReport() {
    const d = $('#dlg-bug');
    if (d.open) return;
    BUG.images = [];
    renderBugImages();
    $('#bug-err').textContent = '';
    $('#bug-send').disabled = false;
    $('#bug-send').textContent = 'Gửi báo lỗi';
    if (!$('#bug-contact').value && AUTH.license) $('#bug-contact').value = AUTH.license.email;
    d.showModal();
    $('#bug-text').focus();
  }
  $('#btn-bug').onclick = openBugReport;
  $('#bug-cancel').onclick = () => $('#dlg-bug').close();
  $('#bug-pick').onclick = () => $('#bug-file').click();
  $('#bug-file').onchange = async (e) => {
    await bugAddBlobs([...e.target.files]);
    e.target.value = '';
  };
  $('#bug-shot').onclick = async () => {
    // ẩn hộp báo lỗi một chút để chụp đúng màn hình đang gặp lỗi
    const d = $('#dlg-bug');
    d.style.visibility = 'hidden';
    await new Promise((r) => setTimeout(r, 180));
    const shot = await rc.bugCapture().catch(() => null);
    d.style.visibility = '';
    if (!shot) return toast('Không chụp được màn hình', { error: true });
    if (BUG.images.length < BUG_MAX) BUG.images.push(shot);
    renderBugImages();
  };
  $('#bug-imgs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-rm]');
    if (!b) return;
    BUG.images.splice(Number(b.dataset.rm), 1);
    renderBugImages();
  });
  $('#dlg-bug').addEventListener('paste', (e) => {
    const files = [...((e.clipboardData && e.clipboardData.files) || [])].filter((f) => /^image\//.test(f.type));
    if (files.length) {
      e.preventDefault();
      bugAddBlobs(files);
    }
  });
  $('#dlg-bug').addEventListener('dragover', (e) => {
    if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) {
      e.preventDefault();
      e.stopPropagation();
      $('#dlg-bug').classList.add('drop');
    }
  });
  $('#dlg-bug').addEventListener('dragleave', () => $('#dlg-bug').classList.remove('drop'));
  $('#dlg-bug').addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    $('#dlg-bug').classList.remove('drop');
    bugAddBlobs([...e.dataTransfer.files]);
  });
  $('#bug-text').addEventListener('input', () => { $('#bug-err').textContent = ''; });
  $('#bug-send').onclick = async () => {
    if (BUG.sending) return;
    const text = $('#bug-text').value;
    if (text.replace(/\s/g, '').length < 10) {
      $('#bug-err').textContent = 'Hãy mô tả lỗi rõ hơn (ít nhất 10 ký tự).';
      $('#bug-text').focus();
      return;
    }
    BUG.sending = true;
    $('#bug-err').textContent = '';
    $('#bug-send').disabled = true;
    $('#bug-send').textContent = BUG.images.length ? 'Đang gửi ảnh…' : 'Đang gửi…';
    const r = await rc.bugSubmit({ text, contact: $('#bug-contact').value, images: BUG.images, includeInfo: $('#bug-info').checked })
      .catch((err) => ({ ok: false, error: String(err.message || err) }));
    BUG.sending = false;
    $('#bug-send').disabled = false;
    $('#bug-send').textContent = 'Gửi báo lỗi';
    if (!r.ok) {
      $('#bug-err').textContent = r.error || 'Không gửi được báo lỗi.';
      return;
    }
    $('#dlg-bug').close();
    $('#bug-text').value = '';
    BUG.images = [];
    toast(`✅ Đã gửi báo lỗi${r.id ? ' ' + r.id : ''}. Cảm ơn bạn, mình sẽ xem và phản hồi sớm!`, { ms: 6000 });
  };

  // ------------------------- Đánh giá & góp ý -------------------------
  // Xong một bộ ảnh (xuất JPEG / copy / di chuyển từ MIN ảnh trở lên) mà chưa đánh giá: mời đánh giá.
  // Mỗi lần mở app hỏi tối đa 1 lần; đã đánh giá thì không hỏi nữa.
  const RV = { stars: 0, askedThisSession: false, MIN: 10 };
  const RV_HINT = ['Chọn số sao', 'Tệ', 'Chưa tốt', 'Tạm được', 'Tốt', 'Tuyệt vời!'];
  function setRvStars(n) {
    RV.stars = n;
    $$('#rv-stars button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) <= n));
    $('#rv-hint').textContent = RV_HINT[n] || RV_HINT[0];
  }
  $$('#rv-stars button').forEach((b) => {
    b.onclick = () => {
      setRvStars(Number(b.dataset.v));
      $('#rv-err').textContent = '';
    };
    b.onmouseenter = () => $$('#rv-stars button').forEach((x) => x.classList.toggle('on', Number(x.dataset.v) <= Number(b.dataset.v)));
  });
  $('#rv-stars').onmouseleave = () => setRvStars(RV.stars);
  function openReview({ auto = false } = {}) {
    if (!AUTH.license) {
      toast('Đăng nhập Google (miễn phí) để gửi đánh giá', { ms: 4000 });
      openSettings('account');
      return;
    }
    const d = $('#dlg-review');
    if (d.open || $$('dialog[open]').length) return;
    const prev = S.settings.reviewed;
    $('#rv-sub').textContent = auto
      ? 'Vừa xong một bộ ảnh! Dành 30 giây đánh giá để Tùng Mũ Vàng làm app tốt hơn nhé.'
      : prev
        ? 'Bạn đã đánh giá rồi. Sửa lại nếu muốn, đánh giá mới sẽ thay đánh giá cũ.'
        : 'Đánh giá và góp ý giúp Tùng Mũ Vàng làm app tốt hơn.';
    setRvStars(prev ? prev.stars : 0);
    $('#rv-text').value = prev ? prev.text || '' : '';
    $('#rv-err').textContent = '';
    $('#rv-send').disabled = false;
    $('#rv-send').textContent = prev ? 'Cập nhật đánh giá' : 'Gửi đánh giá';
    d.showModal();
  }
  function maybeAskReview(count) {
    if (RV.askedThisSession || count < RV.MIN || !AUTH.license || (S.settings && S.settings.reviewed)) return;
    RV.askedThisSession = true;
    setTimeout(() => openReview({ auto: true }), 1500);
  }
  $('#rv-later').onclick = () => $('#dlg-review').close();
  $('#rv-send').onclick = async () => {
    if (!RV.stars) {
      $('#rv-err').textContent = 'Hãy chọn số sao (bấm vào ngôi sao).';
      return;
    }
    const btn = $('#rv-send');
    btn.disabled = true;
    btn.textContent = 'Đang gửi…';
    $('#rv-err').textContent = '';
    const r = await rc.submitReview({ stars: RV.stars, text: $('#rv-text').value.trim() });
    btn.disabled = false;
    if (!r.ok) {
      btn.textContent = 'Gửi lại';
      $('#rv-err').textContent = r.error || 'Không gửi được đánh giá.';
      return;
    }
    S.settings = await rc.getSettings();
    $('#dlg-review').close();
    toast(r.updated ? 'Đã cập nhật đánh giá. Cảm ơn bạn!' : '💛 Cảm ơn bạn đã đánh giá TMV PhotoPick!', { ms: 4000 });
  };
  $('#about-review').onclick = (e) => {
    e.preventDefault();
    $('#dlg-settings').close();
    openReview();
  };

  // ------------------------- Thông báo & tự cập nhật -------------------------
  let pendingUpdate = null;
  let updState = {};
  const mb = (b) => (b / 1048576).toFixed(b > 104857600 ? 0 : 1) + ' MB';
  // Ghi chú cập nhật (markdown đơn giản: tiêu đề #, gạch đầu dòng -, *, chữ đậm **...**) -> HTML an toàn
  function notesHtml(md) {
    const text = String(md || '').replace(/\r/g, '').trim();
    if (!text) return '';
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
    let html = '';
    let inList = false;
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      const li = /^[-*•]\s+(.*)$/.exec(line);
      if (li) {
        if (!inList) html += '<ul>';
        inList = true;
        html += `<li>${inline(li[1])}</li>`;
        continue;
      }
      if (inList) html += '</ul>';
      inList = false;
      const h = /^#{1,6}\s+(.*)$/.exec(line);
      if (h) html += `<h4>${inline(h[1])}</h4>`;
      else if (line) html += `<p>${inline(line)}</p>`;
    }
    if (inList) html += '</ul>';
    return html;
  }
  function renderUpdateCard() {
    const u = pendingUpdate;
    if (!u) return;
    const st = updState || {};
    const mine = st.version === u.version;
    const status = mine ? st.status : 'idle';
    const card = $('#update-card');
    $('#uc-version').textContent = 'TMV PhotoPick ' + u.version;
    $('#uc-notes').innerHTML = status === 'ready' ? '' : notesHtml(u.notes);
    $('#uc-progress').hidden = status !== 'downloading';
    card.classList.toggle('ready', status === 'ready');
    const get = $('#uc-get');
    const later = $('#uc-later');
    const skip = $('#uc-skip');
    get.hidden = false;
    skip.hidden = false;
    later.textContent = 'Để sau';
    skip.textContent = 'Bỏ qua bản này';
    card.classList.toggle('dl', status === 'downloading');
    $('#uc-badge').textContent = status === 'ready' ? '✅ ĐÃ TẢI XONG' : status === 'downloading' ? '⬇ ĐANG TẢI' : '🎉 CÓ BẢN MỚI';
    let head = 'Có bản mới:';
    let sub = st.current ? `Bạn đang dùng bản ${st.current}` : '';
    if (status === 'ready') {
      head = 'Đã tải xong bản mới:';
      get.textContent = 'Khởi động lại để cập nhật';
      sub = `Bấm "${later.textContent}" thì bản mới sẽ tự cài khi bạn tắt app.`;
      skip.hidden = !card.classList.contains('bottom');
    } else if (status === 'downloading') {
      head = 'Đang tải bản mới:';
      get.hidden = true;
      later.textContent = 'Ẩn';
      skip.textContent = 'Huỷ, không hiện lại';
      const total = st.total || 0;
      $('#uc-bar').value = total ? st.received / total : 0;
      $('#uc-ptext').textContent = total ? `${mb(st.received)} / ${mb(total)} · ${Math.floor((100 * st.received) / total)}%` : mb(st.received || 0);
    } else if (status === 'error') {
      get.textContent = 'Tải bằng trình duyệt';
      sub = 'Tự tải bị lỗi: ' + (st.error || '') + '.';
    } else if (st.canAuto) {
      get.textContent = 'Cập nhật ngay';
    } else {
      get.textContent = u.asset ? 'Tải về' : 'Xem bản mới';
      if (st.autoReason) sub = (sub ? sub + ' · ' : '') + st.autoReason;
    }
    $('#uc-head').textContent = head;
    $('#uc-sub').textContent = sub;
  }
  async function refreshUpdateState() {
    const [st, info] = await Promise.all([rc.updateState(), rc.appInfo()]);
    updState = { ...st, current: info.version };
    renderUpdateCard();
  }
  // Mỗi lần mở app mà còn bản cũ: hiện giữa màn hình kèm nội dung cập nhật, người dùng xem rồi mới bấm tải.
  // Đã bấm Bỏ qua thì trong lần mở app đó, lần kiểm tra định kỳ sau chỉ hiện thanh nhỏ phía dưới.
  let updateDismissed = false;
  function setUpdateMode(mode) {
    const card = $('#update-card');
    card.classList.toggle('center', mode === 'center');
    card.classList.toggle('bottom', mode !== 'center');
  }
  function hideUpdate() {
    $('#update-card').hidden = true;
    $('#update-backdrop').hidden = true;
  }
  function revealUpdate() {
    $('#update-card').hidden = false;
    $('#update-backdrop').hidden = !$('#update-card').classList.contains('center');
  }
  let updateWhileLocked = null;
  async function showUpdate(u, { manual = false } = {}) {
    if (!u) return;
    if (document.body.classList.contains('locked')) {
      updateWhileLocked = u; // hiện sau khi đăng nhập xong
      return;
    }
    pendingUpdate = u;
    markUpdateButton();
    // luôn hiện giữa màn hình; đã bấm "Để sau" thì trong lần mở app này chỉ báo bằng chấm trên nút cập nhật
    if (!manual && updateDismissed) return;
    setUpdateMode('center');
    await refreshUpdateState();
    revealUpdate();
  }
  rc.onUpdateAvailable(showUpdate);
  rc.onUpdateProgress((p) => {
    Object.assign(updState, { status: 'downloading', version: p.version, received: p.received, total: p.total });
    renderUpdateCard();
  });
  rc.onUpdateReady(async (p) => {
    Object.assign(updState, { status: 'ready', version: p.version });
    if (!pendingUpdate || pendingUpdate.version !== p.version) pendingUpdate = { version: p.version };
    renderUpdateCard();
    revealUpdate(); // tải xong thì hiện lại dù trước đó bấm "Ẩn"
  });
  rc.onUpdateError((p) => {
    Object.assign(updState, { status: 'error', version: p.version, error: p.error });
    if (pendingUpdate) {
      pendingUpdate.page = pendingUpdate.page || p.page;
      pendingUpdate.asset = pendingUpdate.asset || p.asset;
    }
    renderUpdateCard();
    revealUpdate();
  });
  $('#uc-get').onclick = async () => {
    const u = pendingUpdate;
    if (!u) return;
    const status = updState.version === u.version ? updState.status : 'idle';
    if (status === 'ready') {
      const r = await rc.installUpdate();
      if (r && r.ok) toast('Đang cập nhật… App sẽ tự mở lại sau ít giây.', { ms: 8000 });
      else toast('Không cài được bản mới: ' + ((r && r.error) || ''), { error: true, ms: 7000 });
      return;
    }
    if (status !== 'error' && updState.canAuto) {
      await rc.checkUpdate(); // kiểm tra lại và bắt đầu tải
      await refreshUpdateState();
      return;
    }
    rc.openUpdate(u.asset ? u.asset.url : u.page);
    hideUpdate();
    toast('Đang tải bản mới bằng trình duyệt. Tải xong, mở file để cài đè lên bản cũ (dữ liệu và cài đặt được giữ nguyên).', { ms: 8000 });
  };
  $('#uc-later').onclick = () => {
    updateDismissed = true;
    hideUpdate();
    if (updState.status === 'ready') toast('Bản mới sẽ được cài khi bạn tắt app.', { ms: 5000 });
    else if (updState.status === 'downloading') toast('Đang tải bản mới ở nền. Tải xong sẽ báo bạn.', { ms: 4000 });
  };
  $('#uc-skip').onclick = async () => {
    if (!pendingUpdate) return;
    if (['downloading', 'ready'].includes(updState.status)) await rc.cancelUpdate();
    updState = { ...updState, status: 'idle' };
    S.settings = await rc.setSettings({ skipVersion: pendingUpdate.version });
    hideUpdate();
    $('#btn-update').classList.remove('has');
    $('#btn-update .dot').hidden = true;
    toast(`Sẽ không nhắc bản ${pendingUpdate.version} nữa. Muốn cập nhật: menu Trợ giúp → Kiểm tra cập nhật.`, { ms: 6000 });
  };
  function markUpdateButton() {
    const b = $('#btn-update');
    const has = !!pendingUpdate;
    b.classList.toggle('has', has);
    $('.dot', b).hidden = !has;
    b.title = has ? `Có bản mới ${pendingUpdate.version}: bấm để xem và cập nhật` : 'Kiểm tra bản cập nhật';
  }
  $('#btn-update').onclick = () => {
    if (pendingUpdate) {
      setUpdateMode('center');
      renderUpdateCard();
      revealUpdate();
    } else manualUpdateCheck();
  };
  async function manualUpdateCheck() {
    const msg = $('#set-update-msg');
    if (msg) msg.textContent = 'Đang kiểm tra…';
    const btn = $('#btn-update');
    btn.classList.add('busy');
    const r = await rc.checkUpdate({ download: false }).catch((e) => ({ ok: false, error: e.message })).finally(() => btn.classList.remove('busy'));
    let text;
    if (!r.ok) text = 'Không kiểm tra được bản cập nhật: ' + r.error;
    else if (r.update) {
      if ($('#dlg-settings').open) $('#dlg-settings').close();
      await showUpdate(r.update, { manual: true });
      text = `Có bản mới ${r.update.version}! Xem nội dung cập nhật rồi bấm Cập nhật ngay.`;
    } else text = `Bạn đang dùng bản mới nhất (${r.current}).`;
    if (msg) msg.textContent = text;
    if (!r.ok || !r.update) showUpToDate(r);
  }
  // kết quả kiểm tra hiện giữa màn hình (trước đây là dòng chữ nhỏ ở góc dưới)
  function showUpToDate(r) {
    const d = $('#dlg-uptodate');
    const err = !r.ok;
    $('#utd-ic').textContent = err ? '!' : '✓';
    $('#utd-ic').classList.toggle('err', err);
    $('#utd-title').textContent = err ? 'Chưa kiểm tra được bản cập nhật' : 'Bạn đang dùng bản mới nhất';
    $('#utd-ver').innerHTML = err ? '' : `TMV PhotoPick <b>${esc(r.current || '')}</b>`;
    $('#utd-sub').textContent = err
      ? `${r.error || 'Lỗi không rõ'}. Kiểm tra kết nối mạng rồi bấm Thử lại.`
      : 'App tự kiểm tra bản mới mỗi lần mở. Khi có bản mới, thông báo sẽ hiện giữa màn hình.';
    $('#utd-retry').hidden = !err;
    if (!d.open) d.showModal();
  }
  $('#utd-retry').onclick = () => { $('#dlg-uptodate').close(); manualUpdateCheck(); };
  $('#set-update-check').onclick = manualUpdateCheck;
  $('#set-update-auto').onchange = async (e) => (S.settings = await rc.setSettings({ autoUpdateCheck: e.target.checked }));

  function showSetTab(name) {
    S.setTab = name;
    $$('.set-nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    $$('.set-body section').forEach((sec) => (sec.hidden = sec.dataset.pane !== name));
    if (name === 'account') renderAccount();
  }
  $$('.set-nav button').forEach((b) => (b.onclick = () => showSetTab(b.dataset.tab)));

  async function openSettings(tab) {
    const d = $('#dlg-settings');
    const s = S.settings;
    showSetTab(typeof tab === 'string' ? tab : S.setTab || 'account');
    $('#set-splash').checked = s.showSplash !== false;
    $('#set-editor').value = s.editorPath || '';
    showPhotoshop();
    $('#set-codes').value = s.codeFile ? `${s.codeFile}` : '';
    $('#set-delim').value = s.codeDelim || '\\';
    $('#set-auto').checked = !!s.autoNext;
    $('#set-wheel').value = s.loupeWheel === 'nav' ? 'nav' : 'zoom';
    $('#set-sidecar').checked = !!s.forceSidecar;
    $('#set-confirm-trash').checked = s.confirmTrash !== false;
    $('#set-trash-sound').checked = s.trashSound !== false;
    renderThemeSettings();
    $('#set-update-auto').checked = s.autoUpdateCheck !== false;
    $('#set-update-msg').textContent = '';
    const info = await rc.appInfo();
    const ci = await rc.codesInfo();
    $('#set-cache').textContent = `Phiên bản ${info.version} · ${ci.count} code đã nạp`;
    d.showModal();
  }
  $('#set-editor-pick').onclick = async () => {
    const p = await rc.pickFile({ title: 'Chọn ứng dụng chỉnh sửa ảnh', filters: isMac ? [{ name: 'Ứng dụng', extensions: ['app'] }] : [{ name: 'Ứng dụng', extensions: ['exe'] }] });
    if (p) {
      $('#set-editor').value = p;
      S.settings = await rc.setSettings({ editorPath: p });
    }
  };
  async function showPhotoshop() {
    const r = await rc.findPhotoshop();
    $('#set-ps').value = r.path && !r.auto ? r.path : '';
    $('#set-ps').placeholder = r.path ? 'Tự tìm thấy: ' + r.path : 'Chưa tìm thấy Photoshop – bấm Chọn…';
  }
  $('#set-ps-pick').onclick = async () => {
    const p = await rc.pickFile({ title: 'Chọn Adobe Photoshop', filters: isMac ? [{ name: 'Ứng dụng', extensions: ['app'] }] : [{ name: 'Photoshop', extensions: ['exe'] }] });
    if (p) {
      S.settings = await rc.setSettings({ photoshopPath: p });
      showPhotoshop();
    }
  };
  $('#set-ps-clear').onclick = async () => {
    S.settings = await rc.setSettings({ photoshopPath: '' });
    showPhotoshop();
  };
  $('#set-editor-clear').onclick = async () => {
    $('#set-editor').value = '';
    S.settings = await rc.setSettings({ editorPath: '' });
  };
  $('#set-codes-pick').onclick = async () => {
    const r = await rc.loadCodes();
    if (r) {
      $('#set-codes').value = r.file;
      S.settings = await rc.getSettings();
      toast(`Đã nạp ${r.count} code`);
    }
  };
  $('#set-delim').onchange = async (e) => (S.settings = await rc.setSettings({ codeDelim: e.target.value || '\\' }));
  $('#set-auto').onchange = async (e) => (S.settings = await rc.setSettings({ autoNext: e.target.checked }));
  $('#set-wheel').onchange = async (e) => (S.settings = await rc.setSettings({ loupeWheel: e.target.value }));
  $('#set-splash').onchange = async (e) => {
    S.settings = await rc.setSettings({ showSplash: e.target.checked });
    try {
      localStorage.setItem('tmv.splash', e.target.checked ? '1' : '0');
    } catch {
      /* bỏ qua */
    }
  };
  $('#set-confirm-trash').onchange = async (e) => {
    S.settings = await rc.setSettings({ confirmTrash: e.target.checked });
  };
  $('#set-trash-sound').onchange = async (e) => {
    S.settings = await rc.setSettings({ trashSound: e.target.checked });
    if (e.target.checked) playTrashSound();
  };
  $('#set-sidecar').onchange = async (e) => {
    S.settings = await rc.setSettings({ forceSidecar: e.target.checked });
    for (const it of S.items) it.meta = null;
    loadMeta();
  };
  $('#set-clear-cache').onclick = async () => {
    await rc.clearThumbs();
    toast('Đã xoá cache thumbnail');
  };

  // ------------------------- Thông báo từ Tùng Mũ Vàng -------------------------
  function showNotice(n) {
    // đang mở hộp thoại khác / bảng cập nhật giữa màn hình: đợi người dùng xong rồi mới hiện
    const busy = $$('dialog[open]').length || ($('#update-card') && !$('#update-card').hidden && !$('#update-card').classList.contains('bottom'));
    if (busy) return setTimeout(() => showNotice(n), 3000);
    const d = $('#dlg-notice');
    $('#nt-title').textContent = n.title;
    $('#nt-body').innerHTML = notesHtml(n.body);
    const b = $('#nt-btn');
    b.hidden = !n.button;
    if (n.button) {
      b.textContent = n.button.text;
      b.onclick = () => {
        rc.openUpdate(n.button.url);
        d.close();
      };
    }
    $('#nt-close').onclick = () => d.close();
    d.addEventListener('close', () => rc.noticeSeen(n.id), { once: true });
    d.showModal();
  }
  rc.onNotice(showNotice);

  // ------------------------- Bản quyền Tùng Mũ Vàng -------------------------
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('[data-link]');
    if (!a) return;
    e.preventDefault();
    rc.openUpdate(a.dataset.link);
  });
  $$('[data-year]').forEach((el) => (el.textContent = new Date().getFullYear()));
  rc.appInfo().then((info) => $$('[data-app-ver]').forEach((el) => (el.textContent = info.version)));

  // ------------------------- Sản phẩm khác của Tùng Mũ Vàng -------------------------
  const PROMOS = [
    { id: 'magimir', img: 'promo/magimir.png', title: 'MagiMir', text: 'Phần mềm chỉnh ảnh không giới hạn.', cta: 'Tìm hiểu MagiMir →', url: 'https://buymagimir.tungmuvang.in/' },
    { id: 'tmv3d', img: 'promo/in3d.png', title: 'TMV IN3D', text: 'Phụ kiện máy ảnh cho thợ ảnh.', cta: 'Xem cửa hàng →', url: 'https://tmv3d.tungmuvang.in/' },
    { id: 'fotox', img: 'promo/fotox.png', wide: true, title: 'Fotox', text: 'Panel chỉnh ảnh từ Tùng Mũ Vàng.', cta: 'Tìm hiểu Fotox →', url: 'https://fotox.tungmuvang.in/' },
  ];
  const promoHtml = (p) =>
    `<div class="promo" data-link="${p.url}" title="${esc(p.url)}"><span class="ad">QC</span>${p.img ? `<span class="pi img${p.wide ? ' wide' : ''}"><img src="${p.img}" alt=""></span>` : `<span class="pi" style="background:${p.bg}">${p.icon}</span>`}<div><b>${esc(p.title)}</b><p>${esc(p.text)}</p><span class="cta">${esc(p.cta)}</span></div></div>`;
  $$('[data-promos="all"]').forEach((el) => (el.innerHTML = PROMOS.map(promoHtml).join('')));
  let promoIdx = Math.floor(Math.random() * PROMOS.length);
  const rotatePromo = () => {
    $('#side-promo').innerHTML = promoHtml(PROMOS[promoIdx++ % PROMOS.length]);
  };
  rotatePromo();
  setInterval(rotatePromo, 20000);

  // ------------------------- Tài khoản -------------------------
  // Ảnh đại diện: ảnh Google nếu có, không thì icon tự tạo (chữ viết tắt + màu riêng theo email)
  function avatarHtml(lic) {
    if (lic && typeof lic.avatar === 'string' && lic.avatar.startsWith('data:image/')) return `<img src="${lic.avatar}" alt="">`;
    const name = ((lic && (lic.name || lic.email.split('@')[0])) || '?').trim();
    const words = name.split(/\s+/).filter(Boolean);
    const ini = (words.length > 1 ? words[0][0] + words[words.length - 1][0] : name.slice(0, 2)).toUpperCase();
    let hsh = 0;
    for (const c of (lic && lic.email) || name) hsh = (hsh * 31 + c.charCodeAt(0)) >>> 0;
    const hue = hsh % 360;
    return `<span class="av-gen" style="background:linear-gradient(135deg,hsl(${hue} 70% 55%),hsl(${(hue + 40) % 360} 75% 42%))">${esc(ini)}</span>`;
  }
  function updateAccountButton() {
    const b = $('#btn-account');
    const lic = AUTH.license;
    b.classList.toggle('on', !!lic);
    b.classList.toggle('guest', !lic && AUTH.required);
    b.hidden = !AUTH.required && !lic;
    if (lic) {
      const name = lic.name || lic.email.split('@')[0];
      $('#acc-av').innerHTML = avatarHtml(lic);
      $('#acc-label').textContent = name;
      b.title = `${name} · ${lic.email} · Bản quyền vĩnh viễn`;
    } else {
      $('#acc-av').textContent = '!';
      $('#acc-label').textContent = 'Dùng thử';
      b.title = 'Chưa đăng nhập · bấm để xem';
    }
  }

  async function renderAccount() {
    await refreshGuest();
    updateAccountButton();
    const box = $('#acc-box');
    const lic = AUTH.license;
    if (!AUTH.required && !lic) {
      box.innerHTML = '<p class="muted">Bản này không cần đăng nhập.</p>';
      return;
    }
    if (lic) {
      const name = lic.name || lic.email.split('@')[0];
      const d = new Date(lic.issuedAt || lic.savedAt || Date.now());
      box.innerHTML = `<div class="acc-card">
        <div class="acc-head"><div class="cert-avatar">${avatarHtml(lic)}</div>
          <div><div class="cert-name">${esc(name)}</div><div class="muted">${esc(lic.email)}</div></div></div>
        <dl class="cert-grid">
          <dt>Trạng thái</dt><dd><b>✓ Đã kích hoạt</b></dd>
          <dt>Mã bản quyền</dt><dd>${esc(lic.id)}</dd>
          <dt>Ngày cấp</dt><dd>${isNaN(d) ? '' : d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}</dd>
          <dt>Thời hạn</dt><dd><b>Vĩnh viễn</b></dd>
          <dt>Phí</dt><dd>Miễn phí từ Tùng Mũ Vàng</dd>
          <dt>Giới hạn</dt><dd>Không giới hạn số ảnh</dd>
        </dl>
        <div class="acc-actions"><button type="button" class="btn" id="acc-cert">Xem chứng nhận</button><button type="button" class="btn" id="acc-copy">Copy mã bản quyền</button>${lic.avatar ? '' : '<button type="button" class="btn" id="acc-pic">Lấy ảnh đại diện Google</button>'}<button type="button" class="btn link" id="acc-out">Đăng xuất</button></div>
      </div>
      <p class="acc-note">Bản quyền đã lưu trên máy này, app mở thẳng và dùng được cả khi không có mạng.</p>`;
      $('#acc-cert').onclick = () => {
        $('#dlg-settings').close();
        showLicense(lic);
      };
      $('#acc-copy').onclick = () => rc.copyText(lic.id).then(() => toast('Đã copy mã bản quyền'));
      if ($('#acc-pic'))
        $('#acc-pic').onclick = async () => {
          $('#acc-pic').disabled = true;
          $('#acc-pic').textContent = 'Đang chờ đăng nhập trên trình duyệt…';
          const r = await rc.login();
          if (r.ok) {
            AUTH.license = r.license;
            toast(r.license.avatar ? 'Đã cập nhật ảnh đại diện' : 'Tài khoản Google này chưa có ảnh đại diện');
          } else if (!r.cancelled) toast(r.error || 'Không lấy được ảnh đại diện', { error: true });
          renderAccount();
        };
      $('#acc-out').onclick = () => $('#lic-logout').onclick();
    } else {
      const g = AUTH.guest;
      const pct = Math.min(100, Math.round((g.used / g.limit) * 100));
      box.innerHTML = `<div class="acc-card">
        <div class="acc-head"><div class="cert-avatar" style="background:var(--bg3);color:#f5b324">!</div>
          <div><div class="cert-name">Đang dùng thử</div><div class="muted">Chưa đăng nhập tài khoản Google</div></div></div>
        <div class="muted small">Đã chấm sao <b style="color:var(--fg)">${g.used.toLocaleString('vi-VN')}</b> / ${g.limit.toLocaleString('vi-VN')} ảnh</div>
        <div class="acc-meter"><i style="width:${pct}%"></i></div>
        <p class="acc-note">Đăng nhập Google một lần để nhận <b>bản quyền vĩnh viễn miễn phí</b>, chấm sao không giới hạn.</p>
        <div class="acc-actions"><button type="button" class="btn primary" id="acc-login">Đăng nhập bằng Google</button></div>
      </div>`;
      $('#acc-login').onclick = () => {
        $('#dlg-settings').close();
        setLocked(true);
      };
    }
  }

  // ------------------------- Đăng nhập / bản quyền -------------------------
  const AUTH = { required: false, license: null, guest: { used: 0, limit: 2000, left: 2000 } };
  const locked = () => document.body.classList.contains('locked');
  const isGuest = () => AUTH.required && !AUTH.license;

  function setLocked(on, { limit = false } = {}) {
    document.body.classList.toggle('locked', on);
    $('#login-screen').hidden = !on;
    if (on) {
      const g = AUTH.guest;
      $('#login-limit').hidden = !limit;
      $('#login-limit-n').textContent = g.limit.toLocaleString('vi-VN');
      $('#login-later').textContent = limit ? 'Để sau (chưa chấm sao thêm được)' : 'Để sau, dùng thử trước';
      $('#login-guest').textContent = limit
        ? ''
        : `Dùng thử: chấm sao tối đa ${g.limit.toLocaleString('vi-VN')} ảnh` + (g.used ? ` · đã dùng ${g.used.toLocaleString('vi-VN')}` : '');
      $('#login-error').hidden = true;
      $('#login-go').disabled = false;
      $('#login-wait').hidden = true;
      $('#login-go').focus();
    }
  }
  $('#login-later').onclick = () => {
    rc.cancelLogin();
    setLocked(false);
    gridwrap.focus();
  };

  async function refreshGuest() {
    try {
      const st = await rc.authStatus();
      AUTH.license = st.license;
      if (st.guest) AUTH.guest = st.guest;
    } catch {
      /* bỏ qua */
    }
  }

  function showLicense(lic, { first = false } = {}) {
    if (!lic) {
      if (AUTH.required) setLocked(true);
      else toast('Bản này không cần đăng nhập');
      return;
    }
    const name = lic.name || lic.email.split('@')[0];
    $('#lic-avatar').innerHTML = avatarHtml(lic);
    $('#lic-name').textContent = name;
    $('#lic-email').textContent = lic.email;
    $('#lic-id').textContent = lic.id;
    const d = new Date(lic.issuedAt || lic.savedAt || Date.now());
    $('#lic-date').textContent = isNaN(d) ? '' : d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    $('#lic-thanks').hidden = !first;
    $('#lic-ok').textContent = first ? 'Bắt đầu sử dụng' : 'Đóng';
    $('#lic-logout').hidden = first;
    $('#dlg-license').showModal();
    $('#lic-ok').focus();
  }
  $('#lic-ok').onclick = () => $('#dlg-license').close();
  $('#dlg-license').addEventListener('close', () => gridwrap.focus());
  $('#lic-logout').onclick = async () => {
    const r = await rc.confirm({ message: 'Đăng xuất khỏi TMV PhotoPick?', detail: 'Bạn cần đăng nhập Google lại để tiếp tục dùng app.', buttons: ['Đăng xuất', 'Huỷ'] });
    if (r !== 0) return;
    const st = await rc.logout();
    AUTH.license = st.license;
    if ($('#dlg-settings').open) $('#dlg-settings').close();
    updateAccountButton();
    $('#dlg-license').close();
    if (AUTH.required && !AUTH.license) setLocked(true);
  };

  $('#login-go').onclick = async () => {
    $('#login-error').hidden = true;
    $('#login-go').disabled = true;
    $('#login-wait').hidden = false;
    const r = await rc.login();
    $('#login-wait').hidden = true;
    $('#login-go').disabled = false;
    if (r.ok) {
      AUTH.license = r.license;
      setLocked(false);
      updateAccountButton();
      showLicense(r.license, { first: true });
      if (updateWhileLocked) {
        const u = updateWhileLocked;
        updateWhileLocked = null;
        $('#dlg-license').addEventListener('close', () => showUpdate(u), { once: true });
      }
    } else if (!r.cancelled) {
      $('#login-error').textContent = r.error || 'Đăng nhập không thành công, vui lòng thử lại.';
      $('#login-error').hidden = false;
    }
  };
  $('#login-cancel').onclick = () => rc.cancelLogin();

  // khi đang khoá: chặn mọi phím tắt của app
  document.addEventListener(
    'keydown',
    (e) => {
      if (!locked()) return;
      if (e.target.closest && e.target.closest('#login-screen') && (e.key === 'Enter' || e.key === ' ' || e.key === 'Tab')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true
  );

  async function checkAuth() {
    try {
      const st = await rc.authStatus();
      AUTH.required = st.required;
      AUTH.license = st.license;
      if (st.guest) AUTH.guest = st.guest;
    } catch {
      AUTH.required = false;
    }
    setLocked(AUTH.required && !AUTH.license);
    updateAccountButton();
    return !locked();
  }

  // ------------------------- Menu commands -------------------------
  rc.onMenu((id) => {
    if (locked()) return;
    if (id === 'license') {
      if (!$$('dialog[open]').length) showLicense(AUTH.license);
      return;
    }
    if ($$('dialog[open]').length && id !== 'selectAll') return;
    const active = document.activeElement;
    switch (id) {
      case 'open': pickAndOpen(); break;
      case 'openNewTab': pickNewTab(); break;
      case 'closeTab': if ($$('dialog[open]').length) break; if (S.loupeOpen) closeLoupe(); else if (S.tab >= 0) closeTab(); break;
      case 'nextTab': if (!$$('dialog[open]').length && S.tabs.length > 1) switchTab((S.tab + 1) % S.tabs.length); break;
      case 'prevTab': if (!$$('dialog[open]').length && S.tabs.length > 1) switchTab((S.tab - 1 + S.tabs.length) % S.tabs.length); break;
      case 'focusAddr': $('#addr').focus(); break;
      case 'ingest': openIngest(); break;
      case 'refresh': if (S.dir) openFolder(S.dir, { keepSelection: true }); break;
      case 'settings': openSettings(); break;
      case 'help': $('#dlg-help').showModal(); break;
      case 'check-update': manualUpdateCheck(); break;
      case 'organize': openOrganize(); break;
      case 'organizeUndo': organizeUndo(); break;
      case 'codeFilter': openCodeFilter(); break;
      case 'tb-top': case 'tb-bottom': case 'tb-left': case 'tb-right': saveToolbar({ toolbarPos: id.slice(3) }); break;
      case 'tb-compact': saveToolbar({ toolbarStyle: S.settings.toolbarStyle === 'compact' ? 'full' : 'compact' }); break;
      case 'review': openReview(); break;
      case 'bugReport': openBugReport(); break;
      case 'selectAll':
        if (isTextField(active)) active.select();
        else if (!$$('dialog[open]').length) selectAllView();
        break;
      case 'deselect':
        selectNone();
        break;
      case 'selectTagged':
        selectTagged();
        break;
      case 'copyTo': transferDialog('copy'); break;
      case 'moveTo': transferDialog('move'); break;
      case 'rename': transferDialog('rename'); break;
      case 'editIn': editInApp(); break;
      case 'cameraRaw': openCameraRaw(); break;
      case 'reveal': if (S.focus >= 0) rc.reveal(S.view[S.focus].path); break;
      case 'applyTemplate': applyTemplateDialog(); break;
      case 'loadCodes': rc.loadCodes().then((r) => r && toast(`Đã nạp ${r.count} code`)); break;
      case 'loupe': openLoupe(); break;
      case 'compare': openCompare(); break;
      case 'slideshow': startSlideshow(); break;
      case 'stats': openStats(); break;
      case 'toggleInfo': toggleInfo(); break;
      case 'analyze': warnThenOpenAi(); break;
      case 'export': exportDialog(); break;
      case 'tag': toggleTag(); break;
      case 'trash': trashSelected(); break;
      case 'editUndo': {
        const a = document.activeElement;
        if ((a && isTextField(a)) || $$('dialog[open]').length) break;
        undoLast();
        break;
      }
      case 'editCopy': {
        // menu Sửa → Sao chép: chỉ copy file khi không gõ chữ, không bôi đen chữ, không mở hộp thoại
        const a = document.activeElement;
        const sel = String(window.getSelection ? window.getSelection() : '');
        if ((a && isTextField(a)) || sel || $$('dialog[open]').length) break;
        copyFilesToClipboard(S.loupeOpen && S.view[S.focus] ? [S.view[S.focus]] : targets());
        break;
      }
      case 'copyFiles': copyFilesToClipboard(targets()); break;
      case 'copyNames': copyNames(targets()); break;
      case 'copyPath': {
        const list = targets();
        if (list.length) rc.copyText(withPairs(list).join('\n')).then(() => toast('Đã copy đường dẫn'));
        break;
      }
      default:
        if (id.startsWith('rate:')) writeMeta(targets(), { rating: Number(id.slice(5)) });
        else if (id.startsWith('label:')) writeMeta(targets(), { label: id.slice(6) || null });
    }
  });

  // Theo dõi thư mục: ảnh mới (vd. chụp tethering) tự hiện ra
  rc.onFolderChanged((dir) => {
    if (dir === S.dir && !S.loupeOpen) openFolder(S.dir, { keepSelection: true });
  });

  // ------------------------- Drag & drop folder -------------------------
  document.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
      e.preventDefault();
      document.body.classList.add('dragging');
    }
  });
  document.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) document.body.classList.remove('dragging');
  });
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    document.body.classList.remove('dragging');
    const f = e.dataTransfer.files[0];
    if (!f) return;
    const p = rc.pathForFile(f);
    if (p) openFolder(p);
  });

  // ------------------------- Init -------------------------
  (async () => {
    S.settings = await rc.getSettings();
    renderBurstUi();
    applyTheme(S.settings.theme, S.settings.accent);
    applyToolbarLayout();
    S.sort = S.settings.sort || 'date';
    $('#sort').value = S.sort;
    {
      const fv = ['pair', 'raw', 'jpeg', 'other'].includes(S.settings.fileView) ? S.settings.fileView : '';
      $('#f-type').value = fv;
      S.filter.type = fv === 'pair' ? '' : fv;
    }
    $('#thumb-size').value = S.settings.thumbSize || 180;
    if (S.settings.showInfoPanel === false) document.body.classList.add('no-info');
    renderTemplateSelects();
    setLeftTab(S.settings.leftTab === 'tree' ? 'tree' : 'fav');
    renderSidebar();
    refreshPlaces(true);
    renderInfo();
    layout();
    const unlocked = await checkAuth();
    renderFilterChips();
    renderTabs();
    // mở lại các tab lần trước (giống Chrome); bản cũ chỉ có lastDir
    const savedTabs = Array.isArray(S.settings.tabs) ? S.settings.tabs.filter((d) => typeof d === 'string' && d) : null;
    if (savedTabs && savedTabs.length) {
      S.tabs = savedTabs.map((d) => ({ dir: d, back: [], fwd: [] }));
      const i = Math.min(Math.max(0, Number(S.settings.activeTab) || 0), S.tabs.length - 1);
      renderTabs();
      activateFrom(i);
    } else if (S.settings.lastDir) openFolder(S.settings.lastDir);
    if (unlocked) gridwrap.focus();
  })();
})();
