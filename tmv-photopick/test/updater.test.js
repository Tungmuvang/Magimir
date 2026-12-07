'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { compareVersions, pickLatest, pickAsset, checkForUpdate } = require('../src/main/updater');

const rel = (tag, extra = {}) => ({ tag_name: tag, html_url: 'https://github.com/x/y/releases/tag/' + tag, body: 'notes', assets: [], ...extra });

test('so sánh phiên bản', () => {
  assert.ok(compareVersions('1.0.10', '1.0.9') > 0);
  assert.ok(compareVersions('1.2.0', '1.10.0') < 0);
  assert.strictEqual(compareVersions('v2.0.0', '2.0.0'), 0);
});

test('chọn bản mới nhất, bỏ qua nháp/thử nghiệm và tag lạ', () => {
  const best = pickLatest([
    rel('tmv-photopick-v1.1.0'),
    rel('tmv-photopick-v1.3.0', { draft: true }),
    rel('tmv-photopick-v1.2.0', { prerelease: true }),
    rel('other-v9.0.0'),
    rel('tmv-photopick-v1.1.5'),
  ]);
  assert.strictEqual(best.version, '1.1.5');
});

test('chọn file tải đúng máy', () => {
  const assets = [
    'TMV-PhotoPick-Setup-1.1.0.exe',
    'TMV-PhotoPick-Portable-1.1.0.exe',
    'TMV-PhotoPick-1.1.0-mac-arm64.dmg',
    'TMV-PhotoPick-1.1.0-mac-x64.dmg',
    'TMV-PhotoPick-1.1.0-mac-arm64.zip',
  ].map((name) => ({ name, browser_download_url: 'https://github.com/dl/' + name }));
  assert.strictEqual(pickAsset(assets, 'win32', 'x64').name, 'TMV-PhotoPick-Setup-1.1.0.exe');
  assert.strictEqual(pickAsset(assets, 'darwin', 'arm64').name, 'TMV-PhotoPick-1.1.0-mac-arm64.dmg');
  assert.strictEqual(pickAsset(assets, 'darwin', 'x64').name, 'TMV-PhotoPick-1.1.0-mac-x64.dmg');
  assert.strictEqual(pickAsset(assets, 'linux', 'x64'), null);
});

test('checkForUpdate chỉ báo khi có bản mới hơn', async () => {
  const fetchFn = async () => ({ ok: true, json: async () => [rel('tmv-photopick-v1.2.0')] });
  const u = await checkForUpdate({ repo: 'x/y', currentVersion: '1.0.0', platform: 'win32', arch: 'x64', fetchFn });
  assert.strictEqual(u.version, '1.2.0');
  assert.strictEqual(await checkForUpdate({ repo: 'x/y', currentVersion: '1.2.0', platform: 'win32', arch: 'x64', fetchFn }), null);
  await assert.rejects(checkForUpdate({ repo: 'x/y', currentVersion: '1.0.0', fetchFn: async () => ({ ok: false, status: 404 }) }));
});

test('ghi chú cập nhật: gộp mọi bản mới hơn bản đang dùng, ưu tiên changelog trên web', async () => {
  const U = require('../src/main/updater');
  const rel = (v, body) => ({ tag_name: 'tmv-photopick-v' + v, body, html_url: 'h', assets: [] });
  const releases = [rel('1.6.2', 'B162'), rel('1.6.1', ''), rel('1.6.0', 'B160'), rel('1.5.1', 'B151')];
  assert.strictEqual(U.notesFromReleases(releases, '1.6.0', '1.6.2'), 'B162');
  assert.strictEqual(U.notesFromReleases(releases, '1.5.1', '1.6.2'), '### Bản 1.6.2\nB162\n\n### Bản 1.6.0\nB160');
  const log = { versions: [{ version: '1.6.2', items: ['A', 'B'] }, { version: '1.6.1', items: ['C'] }, { version: '1.6.0', items: ['D'] }] };
  assert.strictEqual(U.notesFromChangelog(log, '1.6.0', '1.6.2'), '### Bản 1.6.2\n- A\n- B\n\n### Bản 1.6.1\n- C');
  const fetchFn = async (url) => ({ ok: true, status: 200, json: async () => (url === U.CHANGELOG_URL ? log : releases) });
  const u = await U.checkForUpdate({ repo: 'o/r', currentVersion: '1.6.1', platform: 'win32', arch: 'x64', fetchFn });
  assert.strictEqual(u.version, '1.6.2');
  assert.strictEqual(u.notes, '### Bản 1.6.2\n- A\n- B');
  // web lỗi -> dùng ghi chú GitHub
  const f2 = async (url) => (url === U.CHANGELOG_URL ? { ok: false, status: 404 } : { ok: true, status: 200, json: async () => releases });
  assert.strictEqual((await U.checkForUpdate({ repo: 'o/r', currentVersion: '1.6.1', platform: 'win32', arch: 'x64', fetchFn: f2 })).notes, 'B162');
});

test('danh sách bản phát hành: ưu tiên trang web, GitHub dự phòng, báo lỗi dễ hiểu', async () => {
  const U = require('../src/main/updater');
  const rels = [{ tag_name: 'tmv-photopick-v2.0.0', html_url: 'h', assets: [] }];
  const asked = [];
  const viaWeb = async (url) => (asked.push(url), url === U.RELEASES_URL ? { ok: true, status: 200, json: async () => rels } : { ok: false, status: 404 });
  assert.strictEqual((await U.checkForUpdate({ repo: 'o/r', currentVersion: '1.0.0', fetchFn: viaWeb, changelogUrl: '' })).version, '2.0.0');
  assert.deepStrictEqual(asked, [U.RELEASES_URL]); // không hỏi GitHub
  // web lỗi -> hỏi GitHub
  const viaGh = async (url) => (url === U.RELEASES_URL ? { ok: false, status: 502 } : { ok: true, status: 200, json: async () => rels });
  assert.strictEqual((await U.checkForUpdate({ repo: 'o/r', currentVersion: '1.0.0', fetchFn: viaGh, changelogUrl: '' })).version, '2.0.0');
  // cả hai lỗi
  const limited = async (url) => (url === U.RELEASES_URL ? { ok: false, status: 502 } : { ok: false, status: 403 });
  await assert.rejects(U.checkForUpdate({ repo: 'o/r', currentVersion: '1.0.0', fetchFn: limited }), /bận/);
  const offline = async () => { throw new Error('ENOTFOUND'); };
  await assert.rejects(U.checkForUpdate({ repo: 'o/r', currentVersion: '1.0.0', fetchFn: offline }), /Kiểm tra mạng/);
});
