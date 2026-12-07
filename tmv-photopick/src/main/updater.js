'use strict';
// Kiểm tra bản cập nhật mới qua GitHub Releases.
// Bản phát hành được đánh dấu bằng tag "tmv-photopick-vX.Y.Z" (do workflow build tự đăng).

const AU = require('./autoupdate');

const TAG_RE = /^tmv-photopick-v(\d+\.\d+\.\d+)$/;

function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(v || '').replace(/^v/, ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** >0 nếu a mới hơn b, <0 nếu cũ hơn, 0 nếu bằng. */
function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
}

/** Chọn bản phát hành mới nhất (không phải nháp / thử nghiệm) của app từ danh sách release. */
function pickLatest(releases) {
  let best = null;
  for (const r of releases || []) {
    if (!r || r.draft || r.prerelease) continue;
    const m = TAG_RE.exec(r.tag_name || '');
    if (!m) continue;
    if (!best || compareVersions(m[1], best.version) > 0) best = { version: m[1], release: r };
  }
  return best;
}

/** Chọn file tải phù hợp với máy đang chạy; không có thì trả về null (mở trang release). */
function pickAsset(assets, platform, arch) {
  const list = (assets || []).filter((a) => a && a.name && a.browser_download_url);
  const find = (re) => list.find((a) => re.test(a.name));
  let a = null;
  if (platform === 'win32') a = find(/setup.*\.exe$/i) || find(/\.exe$/i);
  else if (platform === 'darwin') {
    const archRe = arch === 'arm64' ? '(arm64|applesilicon)' : '(x64|intel)';
    a = find(new RegExp(archRe + '.*\\.dmg$', 'i')) || find(new RegExp(archRe + '.*\\.zip$', 'i'));
  }
  return a ? { name: a.name, url: a.browser_download_url, size: a.size || 0 } : null;
}

// Danh sách thay đổi do Tùng Mũ Vàng soạn, đặt trên trang web (dùng khi ghi chú trên GitHub để trống)
const CHANGELOG_URL = 'https://photopick.tungmuvang.in/capnhat.json';
const newer = (v, current, latest) => compareVersions(v, current) > 0 && compareVersions(v, latest) <= 0;

/** Ghi chú từ changelog trên web: mọi bản mới hơn bản đang dùng, mới nhất lên đầu. */
function notesFromChangelog(data, current, latest) {
  const list = ((data && data.versions) || [])
    .filter((v) => v && v.version && Array.isArray(v.items) && newer(v.version, current, latest))
    .sort((a, b) => compareVersions(b.version, a.version));
  return list.map((v) => `### Bản ${v.version}\n` + v.items.map((i) => '- ' + String(i)).join('\n')).join('\n\n');
}

/** Ghi chú từ GitHub Releases: gộp nội dung mọi bản mới hơn bản đang dùng. */
function notesFromReleases(releases, current, latest) {
  const list = [];
  for (const r of releases || []) {
    const m = r && !r.draft && !r.prerelease && TAG_RE.exec(r.tag_name || '');
    if (m && newer(m[1], current, latest) && String(r.body || '').trim()) list.push({ v: m[1], body: String(r.body).trim() });
  }
  list.sort((a, b) => compareVersions(b.v, a.v));
  if (list.length === 1) return list[0].body;
  return list.map((x) => `### Bản ${x.v}\n${x.body}`).join('\n\n');
}

// Danh sách bản phát hành lấy qua trang web (worker giữ bản sao của GitHub, làm mới 10 phút/lần).
// GitHub chỉ cho mỗi địa chỉ IP 60 lượt hỏi/giờ (nhiều máy chung một mạng rất dễ bị mã 403),
// nên chỉ hỏi thẳng GitHub khi trang web không trả lời.
const RELEASES_URL = 'https://photopick.tungmuvang.in/api/releases';

async function fetchTimeout(fetchFn, url, opts, ms) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl && setTimeout(() => ctl.abort(), ms);
  try {
    return await fetchFn(url, { ...opts, signal: ctl ? ctl.signal : undefined });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchReleases(fetchFn, repo, releasesUrl) {
  const sources = [
    [releasesUrl, { Accept: 'application/json' }],
    [`https://api.github.com/repos/${repo}/releases?per_page=30`, { Accept: 'application/vnd.github+json', 'User-Agent': 'TMV-PhotoPick-Updater' }],
  ];
  const codes = [];
  for (const [url, headers] of sources) {
    if (!url) continue;
    try {
      const res = await fetchTimeout(fetchFn, url, { headers }, 12000);
      if (!res.ok) {
        codes.push(res.status);
        continue;
      }
      const list = await res.json();
      if (Array.isArray(list)) return list;
      codes.push('dữ liệu lạ');
    } catch {
      codes.push('mạng');
    }
  }
  if (codes.includes(403) || codes.includes(429)) throw new Error('Máy chủ cập nhật đang bận (mã 403). Thử lại sau ít phút.');
  if (codes.every((c) => c === 'mạng')) throw new Error('Không kết nối được máy chủ cập nhật. Kiểm tra mạng rồi thử lại.');
  throw new Error('Máy chủ cập nhật trả về mã ' + codes.filter((c) => c !== 'mạng').join(' / '));
}

async function fetchChangelog(fetchFn, url) {
  try {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl && setTimeout(() => ctl.abort(), 6000);
    const res = await fetchFn(url, { headers: { Accept: 'application/json' }, signal: ctl ? ctl.signal : undefined });
    if (timer) clearTimeout(timer);
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * Hỏi GitHub xem có bản mới hơn currentVersion không.
 * fetchFn: hàm fetch (Electron net.fetch). Trả về null nếu không có bản mới.
 */
async function checkForUpdate({ repo, currentVersion, platform, arch, fetchFn, changelogUrl = CHANGELOG_URL, releasesUrl = RELEASES_URL }) {
  const releases = await fetchReleases(fetchFn, repo, releasesUrl);
  const latest = pickLatest(releases);
  if (!latest || compareVersions(latest.version, currentVersion) <= 0) return null;
  const r = latest.release;
  let notes = changelogUrl ? notesFromChangelog(await fetchChangelog(fetchFn, changelogUrl), currentVersion, latest.version) : '';
  if (!notes) notes = notesFromReleases(releases, currentVersion, latest.version);
  return {
    version: latest.version,
    name: r.name || `TMV PhotoPick ${latest.version}`,
    notes: notes.slice(0, 6000),
    page: r.html_url,
    publishedAt: r.published_at,
    asset: pickAsset(r.assets, platform, arch),
    installAsset: AU.pickInstallAsset(r.assets, platform, arch),
  };
}

module.exports = { compareVersions, pickLatest, pickAsset, checkForUpdate, notesFromChangelog, notesFromReleases, CHANGELOG_URL, RELEASES_URL, TAG_RE };
