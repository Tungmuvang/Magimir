'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const org = require('../src/main/organize');
const { parseCodes, numberInName, matchCodes } = require('../src/main/codes-filter');

function mk(base, rel, content = 'x', mtime) {
  const f = path.join(base, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
  if (mtime) fs.utimesSync(f, mtime / 1000, mtime / 1000);
  return f;
}
const T = (h, m, s = 0, day = 11) => new Date(2026, 11, day, h, m, s).getTime();
const tree = (d) => {
  const out = [];
  (function walk(x) {
    for (const e of fs.readdirSync(x, { withFileTypes: true })) {
      const p = path.join(x, e.name);
      if (e.isDirectory()) walk(p);
      else out.push(path.relative(d, p).split(path.sep).join('/'));
    }
  })(d);
  return out.sort();
};

test('sắp xếp nhiều máy: lệch giờ, Nhà Gái trước, quay vòng 9999 → 0001, dọn file, hoàn tác', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tmv-org-'));
  const dates = new Map();
  const shot = (rel, t) => {
    const j = mk(d, rel + '.JPG', rel, t);
    mk(d, rel + '.NEF', 'raw' + rel, t);
    dates.set(j, t);
  };
  // máy A (giờ đúng), số quay vòng
  shot('MayA/DSC_9998', T(10, 0));
  shot('MayA/DSC_9999', T(10, 0)); // cùng giây với 9998
  shot('MayA/DSC_0001', T(10, 0)); // cùng giây: quay vòng vẫn đứng sau 9999
  mk(d, 'MayA/DSC_0001.xmp', 'xmp');
  // máy B chạy nhanh 30 phút → chỉnh -30
  shot('MayB/IMG_0100', T(10, 31)); // thật ra 10:01
  shot('MayB/IMG_0101', T(10, 45)); // thật ra 10:15
  // máy nhà gái, ngày hôm trước
  shot('NhaGai/C_0005', T(18, 0, 0, 10));
  // file lẻ, video, rác
  mk(d, 'MayA/DSC_0002.JPG', 'only jpg', T(11, 0));
  mk(d, 'MayB/clip.MP4', 'video');
  mk(d, 'MayB/note.txt', 'junk');

  const s = await org.scan(d);
  assert.deepStrictEqual(s.cams.map((c) => c.name), ['MayA', 'MayB', 'NhaGai']);
  const camA = path.join(d, 'MayA');
  const camB = path.join(d, 'MayB');
  const camG = path.join(d, 'NhaGai');
  const p = org.plan(s, { prefix: 'CAN', startSeq: 1, offsets: { [camB]: -30 }, bride: { [camG]: true } }, dates);
  assert.deepStrictEqual(
    p.units.map((u) => `${u.newBase}<${u.main.name}`),
    ['CAN_0001<C_0005.JPG', 'CAN_0002<DSC_9998.JPG', 'CAN_0003<DSC_9999.JPG', 'CAN_0004<DSC_0001.JPG', 'CAN_0005<IMG_0100.JPG', 'CAN_0006<IMG_0101.JPG']
  );
  assert.strictEqual(p.stats.loose, 1);
  assert.strictEqual(p.stats.video, 1);
  assert.strictEqual(p.stats.junk, 1);

  const shifted = [];
  const r = await org.execute(p, { shiftDates: async (f, min) => shifted.push([path.basename(f), min]) });
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual(shifted.map((x) => x.join(':')).sort(), ['IMG_0100.JPG:-30', 'IMG_0100.NEF:-30', 'IMG_0101.JPG:-30', 'IMG_0101.NEF:-30']);
  const after = tree(d).filter((f) => !f.startsWith('PhotoPick_SapXep_'));
  assert.deepStrictEqual(after, [
    '2026-12-10 Nhà Gái/CAN_0001.JPG', '2026-12-10 Nhà Gái/CAN_0001.NEF',
    '2026-12-11/CAN_0002.JPG', '2026-12-11/CAN_0002.NEF', '2026-12-11/CAN_0003.JPG', '2026-12-11/CAN_0003.NEF',
    '2026-12-11/CAN_0004.JPG', '2026-12-11/CAN_0004.NEF', '2026-12-11/CAN_0004.xmp',
    '2026-12-11/CAN_0005.JPG', '2026-12-11/CAN_0005.NEF', '2026-12-11/CAN_0006.JPG', '2026-12-11/CAN_0006.NEF',
    'File_Lẻ/DSC_0002.JPG', 'File_Rác/note.txt', 'File_Video/clip.MP4',
  ]);
  assert.strictEqual(fs.readFileSync(path.join(d, '2026-12-11/CAN_0004.JPG'), 'utf8'), 'MayA/DSC_0001');
  assert.ok(!fs.existsSync(camA) && !fs.existsSync(camB), 'thư mục máy cũ rỗng đã được dọn');
  assert.ok(r.logFile && fs.existsSync(r.logFile));
  // đổi tên thư mục ngày
  const rn = await org.renameFolders([{ from: path.join(d, '2026-12-11'), name: 'Lễ Thành Hôn' }], r.journal);
  assert.ok(!rn[0].error);
  assert.ok(fs.existsSync(path.join(d, 'Lễ Thành Hôn/CAN_0002.JPG')));

  // chạy lại lần 2 trên chính kết quả (đánh số lại từ 101) không bị lỗi trùng tên
  // hoàn tác về như ban đầu
  fs.unlinkSync(r.logFile);
  const back = [];
  const u = await org.undo(r.journal, { shiftDates: async (f, min) => back.push(min) });
  assert.deepStrictEqual(u.errors, []);
  assert.deepStrictEqual(back, [30, 30, 30, 30]);
  assert.deepStrictEqual(tree(d), [
    'MayA/DSC_0001.JPG', 'MayA/DSC_0001.NEF', 'MayA/DSC_0001.xmp', 'MayA/DSC_0002.JPG', 'MayA/DSC_9998.JPG', 'MayA/DSC_9998.NEF',
    'MayA/DSC_9999.JPG', 'MayA/DSC_9999.NEF', 'MayB/IMG_0100.JPG', 'MayB/IMG_0100.NEF', 'MayB/IMG_0101.JPG', 'MayB/IMG_0101.NEF',
    'MayB/clip.MP4', 'MayB/note.txt', 'NhaGai/C_0005.JPG', 'NhaGai/C_0005.NEF',
  ]);
  assert.ok(!fs.existsSync(path.join(d, '2026-12-11')));
  assert.ok(!fs.existsSync(path.join(d, 'File_Video')));
  fs.rmSync(d, { recursive: true, force: true });
});

test('chạy lại trên thư mục đã sắp xếp: đánh số lại không bị thêm đuôi', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tmv-org2-'));
  const dates = new Map();
  for (const [n, t] of [['CAN_0001', T(9, 2)], ['CAN_0002', T(9, 1)]]) {
    dates.set(mk(d, `2026-12-11/${n}.JPG`, n, t), t);
    mk(d, `2026-12-11/${n}.CR3`, n, t);
  }
  const s = await org.scan(d);
  const p = org.plan(s, { prefix: 'CAN_', startSeq: 1 }, dates);
  const r = await org.execute(p, {});
  assert.deepStrictEqual(r.errors, []);
  assert.deepStrictEqual(tree(d).filter((f) => !f.startsWith('PhotoPick_')), ['2026-12-11/CAN_0001.CR3', '2026-12-11/CAN_0001.JPG', '2026-12-11/CAN_0002.CR3', '2026-12-11/CAN_0002.JPG']);
  // ảnh chụp lúc 9:01 (tên cũ CAN_0002) giờ là CAN_0001
  assert.strictEqual(fs.readFileSync(path.join(d, '2026-12-11/CAN_0001.JPG'), 'utf8'), 'CAN_0002');
  fs.rmSync(d, { recursive: true, force: true });
});

test('không bắt buộc đủ cặp: ảnh chỉ có JPG vẫn được đặt tên', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tmv-org3-'));
  const dates = new Map([[mk(d, 'A/X_0001.JPG', '1', T(8, 0)), T(8, 0)]]);
  const s = await org.scan(d);
  const p = org.plan(s, { prefix: 'TMV', requirePair: false, byDate: false }, dates);
  assert.strictEqual(p.units.length, 1);
  assert.strictEqual(p.units[0].newBase, 'TMV_0001');
  assert.strictEqual(p.units[0].destDir, path.join(d, 'A'));
  fs.rmSync(d, { recursive: true, force: true });
});

test('lọc theo mã số khách chọn', () => {
  const codes = parseCodes('Khách chọn: 12, 0045\n200-203; 12 và 999');
  assert.deepStrictEqual(codes.map((c) => c.code), ['12', '45', '200', '201', '202', '203', '999']);
  assert.strictEqual(numberInName('CAN_0012.JPG'), '12');
  assert.strictEqual(numberInName('2026-12-11_0045.NEF'), '45');
  assert.strictEqual(numberInName('IMG_0201-1.jpg'), '201');
  assert.strictEqual(numberInName('anh 7.jpg'), '7');
  const files = ['/a/CAN_0012.JPG', '/a/CAN_0012.NEF', '/a/CAN_0045.JPG', '/b/2026-12-11_0200.jpg', '/a/CAN_1200.JPG'];
  const r = matchCodes(codes, files);
  assert.deepStrictEqual(r.found.get('12'), ['/a/CAN_0012.JPG', '/a/CAN_0012.NEF']);
  assert.deepStrictEqual(r.found.get('200'), ['/b/2026-12-11_0200.jpg']);
  assert.deepStrictEqual(r.missing, ['201', '202', '203', '999']);
});
