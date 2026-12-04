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
