'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const on = (channel) => (cb) => {
  const fn = (e, payload) => cb(payload);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('rc', {
  platform: process.platform,
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  pickFolder: (opts) => ipcRenderer.invoke('dialog:folder', opts),
  pickFile: (opts) => ipcRenderer.invoke('dialog:file', opts),
  confirm: (opts) => ipcRenderer.invoke('dialog:confirm', opts),
  listFolder: (dir) => ipcRenderer.invoke('folder:list', dir),
  readMeta: (files) => ipcRenderer.invoke('meta:read', files),
  writeMeta: (files, changes) => ipcRenderer.invoke('meta:write', files, changes),
  loadCodes: () => ipcRenderer.invoke('codes:load'),
  codesInfo: () => ipcRenderer.invoke('codes:info'),
  applyCodes: (text) => ipcRenderer.invoke('codes:apply', text),
  saveThumb: (key, data) => ipcRenderer.invoke('thumb:save', key, data),
  clearThumbs: () => ipcRenderer.invoke('thumb:clear'),
  transfer: (files, opts) => ipcRenderer.invoke('files:transfer', files, opts),
  trash: (files) => ipcRenderer.invoke('files:trash', files),
  reveal: (file) => ipcRenderer.invoke('files:reveal', file),
  openInEditor: (files) => ipcRenderer.invoke('files:open-editor', files),
  openInCameraRaw: (files) => ipcRenderer.invoke('files:open-camera-raw', files),
  findPhotoshop: () => ipcRenderer.invoke('photoshop:find'),
  startDrag: (files) => ipcRenderer.send('files:drag', files),
  exportSave: (src, data, opts) => ipcRenderer.invoke('export:save', src, data, opts),
  contextMenu: (ctx) => ipcRenderer.send('context-menu', ctx),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  analysisGet: (keys) => ipcRenderer.invoke('analysis:get', keys),
  analysisPut: (map) => ipcRenderer.invoke('analysis:put', map),
  analysisClear: () => ipcRenderer.invoke('analysis:clear'),
  listVolumes: () => ipcRenderer.invoke('ingest:volumes'),
  scanIngest: (sources) => ipcRenderer.invoke('ingest:scan', sources),
  startIngest: (opts) => ipcRenderer.invoke('ingest:start', opts),
  cancelIngest: () => ipcRenderer.invoke('ingest:cancel'),
  appInfo: () => ipcRenderer.invoke('app:info'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  openUpdate: (url) => ipcRenderer.invoke('update:open', url),
  onUpdateAvailable: on('update-available'),
  updateState: () => ipcRenderer.invoke('update:state'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  cancelUpdate: () => ipcRenderer.invoke('update:cancel'),
  onUpdateProgress: on('update-progress'),
  onUpdateReady: on('update-ready'),
  onUpdateError: on('update-error'),
  pathForFile: (file) => (webUtils && webUtils.getPathForFile ? webUtils.getPathForFile(file) : file.path),
  onMenu: on('menu-command'),
  onFolderChanged: on('folder-changed'),
  onIngestProgress: on('ingest-progress'),
  onMetaProgress: on('meta-progress'),
});
