'use strict';

/**
 * preload.js
 * 在隔离上下文中安全地暴露有限 API 给渲染层（Dock / 启动动画 / 桌面层 / 设置面板共用）。
 * 所有 IPC 通道名在此集中声明，渲染层无法直接触碰 Node 与 ipcRenderer。
 */

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('goose', {
  // ---------- 配置与启动 ----------
  getPins: () => ipcRenderer.invoke('get-pins'),
  setPins: (pins) => ipcRenderer.invoke('set-pins', pins),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('set-settings', patch),
  launch: (target) => ipcRenderer.invoke('launch', target),
  /** 智能激活：已在运行则前置窗口，否则启动。返回 { ok, activated, error? } */
  activate: (pin) => ipcRenderer.invoke('activate', pin),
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

  // ---------- 未读角标 ----------
  /** 主动拉取一次当前角标状态，返回 [{ id, active, count, label }] */
  getBadges: () => ipcRenderer.invoke('get-badges'),
  /** 订阅角标推送（主进程轮询后广播） */
  onBadgeState: (cb) => ipcRenderer.on('badge-state', (_e, list) => cb(list)),

  // ---------- 回收站 ----------
  /** 返回 'empty' | 'full' */
  getRecycleState: () => ipcRenderer.invoke('get-recycle-state'),

  // ---------- 规则 ----------
  openRulesDir: () => ipcRenderer.send('open-rules-dir'),
  reloadRules: () => ipcRenderer.send('reload-rules'),
  onRulesReloaded: (cb) => ipcRenderer.on('rules-reloaded', () => cb()),

  // ---------- 设置面板 ----------
  openSettings: () => ipcRenderer.send('open-settings'),
  /** 恢复默认设置，返回默认值对象 */
  restoreDefaults: () => ipcRenderer.invoke('restore-default-settings'),

  // ---------- 系统任务栏接管 ----------
  /** 查询接管状态：{ supported, active, takeover, originState, rounds, error } */
  getTaskbarStatus: () => ipcRenderer.invoke('get-taskbar-status'),
  /** 切换接管开关，立即生效，返回最新状态 */
  setTaskbarTakeover: (enabled) => ipcRenderer.invoke('set-taskbar-takeover', enabled),

  // ---------- 启动动画 ----------
  introReady: () => ipcRenderer.send('intro-ready'),
  introReveal: () => ipcRenderer.send('intro-reveal'),
  introFinished: () => ipcRenderer.send('intro-finished'),

  // ---------- 桌面层 ----------
  onDesktopReveal: (cb) => ipcRenderer.on('desktop-reveal', () => cb()),
  hideDesktop: () => ipcRenderer.send('hide-desktop'),
  stashDesktop: () => ipcRenderer.send('stash-desktop'),
  replayIntro: () => ipcRenderer.send('replay-intro')
});
