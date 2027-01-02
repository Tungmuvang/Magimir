'use strict';
// Copy file ảnh vào clipboard của hệ điều hành, để dán (Ctrl/Cmd+V) thẳng vào Explorer / Finder
// như copy file bình thường.
// - Windows: DataObject của .NET qua PowerShell: danh sách file (CF_HDROP) kèm "Preferred DropEffect" = copy,
//   như khi bấm Ctrl+C trong Explorer, để Ctrl+V trong Explorer dán được (thiếu nó chỉ dán được bằng chuột phải).
// - macOS: NSFilenamesPboardType (plist danh sách đường dẫn), Finder dán được.
// - Linux: text/uri-list.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fileUri = (p) => 'file://' + p.split('/').map(encodeURIComponent).join('/');

/** Danh sách file không trùng (Windows/macOS không phân biệt hoa thường). */
function uniqueFiles(files, caseInsensitive) {
  const seen = new Set();
  const out = [];
  for (const f of files) {
    if (!f) continue;
    const k = caseInsensitive ? f.toLowerCase() : f;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(f);
  }
  return out;
}

function macPlist(files) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
    '<plist version="1.0"><array>' + files.map((f) => '<string>' + xmlEsc(f) + '</string>').join('') + '</array></plist>';
}

/** Lệnh PowerShell (dạng -EncodedCommand) đọc danh sách file từ listFile (UTF-8, mỗi dòng 1 file). */
function winScript(listFile) {
  const lit = "'" + String(listFile).replace(/'/g, "''") + "'";
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Windows.Forms',
    `$p = [System.IO.File]::ReadAllLines(${lit}, [System.Text.Encoding]::UTF8) | Where-Object { $_ }`,
    '$sc = New-Object System.Collections.Specialized.StringCollection',
    'foreach ($f in $p) { [void]$sc.Add($f) }',
    '$d = New-Object System.Windows.Forms.DataObject',
    '$d.SetFileDropList($sc)',
    "$d.SetData('Preferred DropEffect', (New-Object System.IO.MemoryStream(,[byte[]](5,0,0,0))))",
    '[System.Windows.Forms.Clipboard]::SetDataObject($d, $true)',
  ].join('; ');
  return Buffer.from(script, 'utf16le').toString('base64');
}

function run(cmd, args, timeout) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, timeout }, (err, stdout, stderr) => (err ? reject(new Error(String(stderr || err.message).trim())) : resolve()));
  });
}

/**
 * @param {string[]} files đường dẫn tuyệt đối
 * @param {{ clipboard, platform?: string }} env
 */
async function copyFiles(files, { clipboard, platform = process.platform }) {
  files = uniqueFiles(files, platform !== 'linux');
  if (!files.length) return { ok: false, error: 'Chưa chọn ảnh nào.' };
  if (platform === 'win32') {
    const listFile = path.join(os.tmpdir(), `tmv-clip-${process.pid}-${Date.now()}.txt`);
    await fs.promises.writeFile(listFile, files.join('\r\n'), 'utf8');
    try {
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', winScript(listFile)], 60000);
    } finally {
      fs.promises.unlink(listFile).catch(() => {});
    }
  } else if (platform === 'darwin') {
    clipboard.clear();
    clipboard.writeBuffer('NSFilenamesPboardType', Buffer.from(macPlist(files), 'utf8'));
  } else {
    const uris = files.map(fileUri);
    clipboard.clear();
    clipboard.writeBuffer('text/uri-list', Buffer.from(uris.join('\r\n') + '\r\n', 'utf8'));
  }
  return { ok: true, count: files.length };
}

module.exports = { copyFiles, macPlist, winScript, uniqueFiles, fileUri };
