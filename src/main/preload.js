'use strict';

/**
 * preload.js
 * 在隔离上下文中安全地暴露有限 API 给渲染层。
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('goose', {
  getPins: () => ipcRenderer.invoke('get-pins'),
  setPins: (pins) => ipcRenderer.invoke('set-pins', pins),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('set-settings', patch),
  launch: (target) => ipcRenderer.invoke('launch', target),
  getIcons: (pins) => ipcRenderer.invoke('get-icons', pins),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  cancelHide: () => ipcRenderer.send('cancel-hide'),
  scheduleHide: () => ipcRenderer.send('schedule-hide'),
  quit: () => ipcRenderer.send('quit-app'),
  openConfigDir: () => ipcRenderer.send('open-config-dir'),

  onRunningState: (cb) => ipcRenderer.on('running-state', (_e, flags) => cb(flags)),
  onSettingsChanged: (cb) => ipcRenderer.on('settings-changed', (_e, s) => cb(s)),
  onAutoHide: (cb) => ipcRenderer.on('dock-auto-hide', () => cb())
});
