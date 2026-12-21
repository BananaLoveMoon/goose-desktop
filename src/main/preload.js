'use strict';

/**
 * preload.js
 * 在隔离上下文中安全地暴露有限 API 给渲染层（Dock / 启动动画 / 桌面层共用）。
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('goose', {
  // ---------- 配置与启动 ----------
  getPins: () => ipcRenderer.invoke('get-pins'),
  setPins: (pins) => ipcRenderer.invoke('set-pins', pins),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('set-settings', patch),
  launch: (target) => ipcRenderer.invoke('launch', target),
  getIcons: (pins) => ipcRenderer.invoke('get-icons', pins),
  getSysInfo: () => ipcRenderer.invoke('get-sys-info'),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  openConfigDir: () => ipcRenderer.send('open-config-dir'),
  quit: () => ipcRenderer.send('quit-app'),

  // ---------- Dock ----------
  cancelHide: () => ipcRenderer.send('cancel-hide'),
  scheduleHide: () => ipcRenderer.send('schedule-hide'),
  onRunningState: (cb) => ipcRenderer.on('running-state', (_e, flags) => cb(flags)),
  onSettingsChanged: (cb) => ipcRenderer.on('settings-changed', (_e, s) => cb(s)),
  onAutoHide: (cb) => ipcRenderer.on('dock-auto-hide', () => cb()),

  // ---------- 启动动画 ----------
  introReady: () => ipcRenderer.send('intro-ready'),
  introReveal: () => ipcRenderer.send('intro-reveal'),
  introFinished: () => ipcRenderer.send('intro-finished'),

  // ---------- 桌面层 ----------
  onDesktopReveal: (cb) => ipcRenderer.on('desktop-reveal', () => cb()),
  hideDesktop: () => ipcRenderer.send('hide-desktop'),
  replayIntro: () => ipcRenderer.send('replay-intro')
});
