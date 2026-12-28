'use strict';
const path = require('path');

// Định dạng Chromium tự giải mã được -> hiển thị trực tiếp file gốc.
const BROWSER_EXT = new Set(['.jpg', '.jpeg', '.jpe', '.png', '.webp', '.gif', '.bmp', '.avif']);

// RAW phổ biến -> lấy ảnh JPEG preview nhúng sẵn, metadata ghi ra sidecar .xmp
const RAW_EXT = new Set([
  '.3fr', '.ari', '.arw', '.srf', '.sr2', '.bay', '.braw', '.cri', '.crw', '.cr2', '.cr3', '.cap', '.iiq', '.eip',
  '.dcs', '.dcr', '.drf', '.k25', '.kdc', '.erf', '.fff', '.gpr', '.mef', '.mdc', '.mos', '.mrw', '.nef', '.nrw',
  '.orf', '.ori', '.pef', '.ptx', '.pxn', '.r3d', '.raf', '.raw', '.rw2', '.rwl', '.rwz', '.srw', '.x3f',
]);

// Định dạng khác vẫn hỗ trợ (cần trích preview / dùng bộ giải mã của hệ điều hành)
const OTHER_EXT = new Set(['.dng', '.tif', '.tiff', '.heic', '.heif', '.hif', '.psd', '.jxl']);

// Video Chromium phát được (H.264 / HEVC tuỳ máy): hiện trong lưới và phát trong ảnh lớn
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v']);

// Các định dạng mà metadata được ghi thẳng vào file (không dùng sidecar)
const EMBED_EXT = new Set(['.jpg', '.jpeg', '.jpe', '.tif', '.tiff', '.png', '.dng', '.webp', '.psd', '.heic', '.heif', '.hif', '.jxl', '.avif']);

// File "đi kèm" ảnh khi copy / đổi tên (cùng tên gốc)
const COMPANION_EXT = ['.xmp', '.XMP', '.wav', '.WAV'];

function extOf(p) {
  return path.extname(p).toLowerCase();
}

function isImage(p) {
  const e = extOf(p);
  return BROWSER_EXT.has(e) || RAW_EXT.has(e) || OTHER_EXT.has(e);
}

function isVideo(p) {
  return VIDEO_EXT.has(extOf(p));
}

/** Ảnh hoặc video hiển thị được trong lưới. */
function isMedia(p) {
  return isImage(p) || isVideo(p);
}

function isRaw(p) {
  return RAW_EXT.has(extOf(p));
}

function isBrowserDecodable(p) {
  return BROWSER_EXT.has(extOf(p));
}

function usesSidecar(p, forceSidecarForAll = false) {
  if (forceSidecarForAll) return true;
  return !EMBED_EXT.has(extOf(p));
}

function sidecarPath(p) {
  const dir = path.dirname(p);
  const base = path.basename(p, path.extname(p));
  return path.join(dir, base + '.xmp');
}

module.exports = {
  BROWSER_EXT, RAW_EXT, OTHER_EXT, COMPANION_EXT, VIDEO_EXT,
  extOf, isImage, isVideo, isMedia, isRaw, isBrowserDecodable, usesSidecar, sidecarPath,
};
