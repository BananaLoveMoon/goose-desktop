'use strict';

/**
 * Goose Desktop (鸿毛桌面) - 主进程
 *
 * 窗口协同：
 *   1. introWindow     全屏启动动画（原创鸿毛主题）
 *   2. desktopWindow   全屏桌面层（原创壁纸 / 图标 / 小组件）
 *   3. dockWindow      底部毛玻璃 Dock（多显示器模式下每个显示器一个）
 *   4. settingsWindow  设置面板（普通带边框窗口，与 Dock 同层置顶以便实时预览）
 *
 * 全部为原创实现，不包含任何第三方专有代码或素材。
 */

const { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, shell } = require('electron');
const path = require('path');
const store = require('./store');
const launcher = require('./launcher');
const icons = require('./icons');
const winquery = require('./winquery');
const rules = require('./rules');
const taskbar = require('./taskbar');

let introWindow = null;
let desktopWindow = null;
let dockWindows = [];        // 多显示器：每个显示器一个 Dock 窗口
let settingsWindow = null;
let tray = null;
let runningTimer = null;
let badgeTimer = null;
let hideTimer = null;
let desktopRevealPending = false;
let lastBadges = [];
let taskbarActive = false;   // 系统任务栏是否已被接管（隐藏）

// ---------- 单实例 ----------
// 常驻型桌面应用必须保证只有一个实例：否则用户再次双击桌面图标会拉起第二份进程，
// 两份 Dock 互相覆盖，且退出时无法可靠恢复系统任务栏。
// 拿不到锁时立即退出，并由已运行的实例把桌面层与 Dock 重新唤到前台。
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
}

const DEV = process.argv.includes('--dev');
const PRELOAD = path.join(__dirname, 'preload.js');
const renderer = (name) => path.join(__dirname, '..', 'renderer', name);

function assetFile(name) {
  return path.join(__dirname, '..', 'assets', name);
}

function webPreferences() {
  return {
    preload: PRELOAD,
    contextIsolation: true,
    nodeIntegration: false
  };
}

function primaryBounds() {
  return screen.getPrimaryDisplay().bounds;
}

/** 当前存活的 Dock 窗口列表 */
function liveDocks() {
  return dockWindows.filter((w) => w && !w.isDestroyed());
}

/** 向所有 Dock 广播 */
function broadcastDocks(channel, payload) {
  for (const win of liveDocks()) {
    if (!win.webContents.isDestroyed()) win.webContents.send(channel, payload);
  }
}

/** 统一发送给任意窗口（容错） */
function sendTo(win, channel, payload) {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  win.webContents.send(channel, payload);
}

// ---------- 1. 启动动画窗口 ----------
function createIntroWindow() {
  if (introWindow && !introWindow.isDestroyed()) { introWindow.focus(); return; }
  const { x, y, width, height } = primaryBounds();
  introWindow = new BrowserWindow({
    x, y, width, height,
    frame: false,
    transparent: false,
    backgroundColor: '#070b16',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    hasShadow: false,
    webPreferences: webPreferences()
  });
  introWindow.setAlwaysOnTop(true, 'screen-saver');
  introWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  introWindow.loadFile(renderer('intro.html'));
  introWindow.on('closed', () => { introWindow = null; });
  if (DEV) introWindow.webContents.once('did-finish-load', () => introWindow.webContents.openDevTools({ mode: 'detach' }));
}

// ---------- 2. 桌面层窗口 ----------
function createDesktopWindow() {
  if (desktopWindow && !desktopWindow.isDestroyed()) return desktopWindow;
  const { x, y, width, height } = primaryBounds();
  desktopWindow = new BrowserWindow({
    x, y, width, height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    skipTaskbar: true,
    alwaysOnTop: false,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    webPreferences: webPreferences()
  });
  // 桌面层不置顶：它是"桌面的替代物"，必须待在普通窗口之下，
  // 否则从桌面双击打开的资源管理器 / 浏览器会被这层全屏透明窗完全遮住，
  // 用户看到的现象就是"双击图标没有任何反应"。
  desktopWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  desktopWindow.webContents.once('did-finish-load', () => {
    if (!desktopWindow || desktopWindow.isDestroyed()) return;
    if (!desktopWindow.isVisible()) desktopWindow.showInactive();
    if (desktopRevealPending) {
      desktopWindow.webContents.send('desktop-reveal');
      desktopRevealPending = false;
    }
  });
  desktopWindow.once('ready-to-show', () => {
    if (desktopWindow && !desktopWindow.isDestroyed() && !desktopWindow.isVisible()) desktopWindow.showInactive();
  });
  desktopWindow.loadFile(renderer('desktop.html'));
  desktopWindow.on('closed', () => { desktopWindow = null; });
  return desktopWindow;
}

/** 揭示桌面层（与启动动画淡出交叠，形成无缝过渡） */
function revealDesktop() {
  if (!desktopWindow || desktopWindow.isDestroyed()) createDesktopWindow();
  if (!desktopWindow.isVisible()) desktopWindow.showInactive();
  if (!desktopWindow.webContents.isLoading()) {
    desktopWindow.webContents.send('desktop-reveal');
    desktopRevealPending = false;
  } else {
    desktopRevealPending = true;
  }
}

function finishIntro() {
  if (introWindow && !introWindow.isDestroyed()) introWindow.destroy();
  introWindow = null;
  revealDesktop();
  if (!liveDocks().length) createAllDockWindows();
  startRunningMonitor();
  restartBadgeTimer();
}

function replayIntro() {
  clearInterval(runningTimer);
  clearInterval(badgeTimer);
  badgeTimer = null;
  destroyDocks();
  if (desktopWindow && !desktopWindow.isDestroyed()) desktopWindow.destroy();
  desktopWindow = null;
  desktopRevealPending = false;
  createIntroWindow();
}

function setDesktopVisible(visible) {
  if (visible) {
    if (!desktopWindow || desktopWindow.isDestroyed()) createDesktopWindow();
    revealDesktop();
    if (!liveDocks().length) createAllDockWindows();
  } else if (desktopWindow && !desktopWindow.isDestroyed()) {
    desktopWindow.hide();
  }
  for (const win of liveDocks()) {
    visible ? win.show() : win.hide();
  }
}

function toggleDesktop() {
  const visible = desktopWindow && !desktopWindow.isDestroyed() && desktopWindow.isVisible();
  setDesktopVisible(!visible);
}

/**
 * 让出前台：桌面层隐藏，但保留 Dock。
 * 从桌面图标启动应用后调用 —— 应用窗口直接出现在用户眼前，而不是被桌面层挡住。
 * Dock 是独立置顶小窗，不受影响，随时可以继续从 Dock 启动其它程序。
 */
function stashDesktop() {
  if (desktopWindow && !desktopWindow.isDestroyed()) desktopWindow.hide();
  if (!liveDocks().length) createAllDockWindows();
  for (const win of liveDocks()) {
    if (!win.isVisible()) win.showInactive();
  }
}

// ---------- 3. Dock 窗口（支持多显示器） ----------
/** 计算某个显示器上 Dock 的边界 */
function dockBoundsFor(display, settings) {
  // 接管系统任务栏后，workArea 仍是"扣除任务栏高度"后的区域（Windows 只在任务栏
  // 真正隐藏并触发 APPBAR 状态变化时才会扩展工作区，时机不可靠），
  // 因此接管期间直接使用整块显示器边界，保证 Dock 精确贴在屏幕底边。
  const box = taskbarActive ? display.bounds : display.workArea;
  const { x: wx, y: wy, width: ww, height: wh } = box;
  const dockH = Math.max(24, Number(settings.dockHeight) || 62);
  const wanted = Number(settings.dockWidth) > 0 ? Number(settings.dockWidth) : 1600;
  const winW = Math.min(ww, wanted);
  const winX = wx + Math.round((ww - winW) / 2);
  const winY = settings.position === 'top' ? wy : wy + wh - dockH;
  return { x: winX, y: winY, width: winW, height: dockH };
}

/** 接管状态变化后重排 Dock，使其贴靠正确的屏幕边缘 */
function repositionDocks() {
  const docks = liveDocks();
  if (!docks.length) return;
  const settings = store.getSettings();
  const displays = settings.display === 'all' ? screen.getAllDisplays() : [screen.getPrimaryDisplay()];
  docks.forEach((win, i) => {
    const display = displays[i] || displays[0];
    if (!display) return;
    try { win.setBounds(dockBoundsFor(display, settings)); } catch (_) { /* 窗口可能正在销毁 */ }
  });
}

/**
 * 应用系统任务栏接管策略。
 * 开启时隐藏原生任务栏并由 Dock 取而代之；关闭时原样恢复。
 * 任何失败都只记录日志，不影响 Dock 与桌面层正常工作。
 */
async function applyTaskbarTakeover(settings) {
  if (!taskbar.IS_WIN) return { active: false, reason: 'unsupported-platform' };
  const want = settings.takeoverTaskbar !== false;

  if (want && !taskbarActive) {
    try {
      const res = await taskbar.start({ hideForeign: settings.hideForeignTaskbar === true });
      taskbarActive = !!res.ok;
      if (taskbarActive) {
        console.log('[taskbar] 已接管系统任务栏，原始状态 =', res.originState,
          '第三方任务栏一并隐藏 =', settings.hideForeignTaskbar === true);
        repositionDocks();
      }
    } catch (err) {
      taskbarActive = false;
      console.error('[taskbar] 接管失败:', err.message);
    }
  } else if (!want && taskbarActive) {
    try {
      await taskbar.stop({ restore: true });
    } catch (err) {
      console.error('[taskbar] 恢复失败:', err.message);
    }
    taskbarActive = false;
    repositionDocks();
  }
  return { active: taskbarActive };
}

/** 创建单个显示器上的 Dock 窗口 */
function createDockWindow(display, settings) {
  const bounds = dockBoundsFor(display, settings);
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    closable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    hasShadow: false,
    webPreferences: webPreferences()
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(renderer('index.html'));
  win.on('closed', () => { dockWindows = dockWindows.filter((item) => item !== win); });
  win.on('blur', () => {
    if (store.getSettings().autoHide) scheduleHide();
  });
  if (DEV) win.webContents.once('did-finish-load', () => win.webContents.openDevTools({ mode: 'detach' }));

  dockWindows.push(win);
  return win;
}

/** 按设置里的 display 策略创建全部 Dock 窗口 */
function createAllDockWindows() {
  destroyDocks();
  const settings = store.getSettings();
  const displays = settings.display === 'all'
    ? screen.getAllDisplays()
    : [screen.getPrimaryDisplay()];
  for (const display of displays) createDockWindow(display, settings);
  return dockWindows;
}

function destroyDocks() {
  const list = liveDocks();
  dockWindows = [];
  for (const win of list) {
    try { win.destroy(); } catch (_) { /* 已销毁 */ }
  }
}

// ---------- 自动隐藏 ----------
function scheduleHide() {
  clearTimeout(hideTimer);
  const settings = store.getSettings();
  if (!settings.autoHide || !liveDocks().length) return;
  hideTimer = setTimeout(() => {
    broadcastDocks('dock-auto-hide', null);
  }, settings.hideDelay);
}

function cancelHide() {
  clearTimeout(hideTimer);
}

// ---------- 运行中程序指示器 ----------
async function refreshRunning() {
  if (!liveDocks().length) return;
  const pins = store.getPins();
  const running = await launcher.listRunningProcesses();
  const runningSet = new Set(running);
  const flags = pins.map((pin) => {
    const aliases = launcher.buildProcAliases(pin);
    if (aliases.some((name) => runningSet.has(name))) return true;
    return runningSet.has(launcher.resolveMatchName(pin));
  });
  broadcastDocks('running-state', flags);
}

function startRunningMonitor() {
  clearInterval(runningTimer);
  runningTimer = setInterval(refreshRunning, 2000);
  refreshRunning();
}

// ---------- 未读角标 ----------
function normProcName(value) {
  return String(value || '').trim().toLowerCase().replace(/\.exe$/i, '');
}

/** 从窗口标题里抽取第一个数字（如「微信(3)」取 3） */
function extractCount(title) {
  const m = String(title || '').match(/(\d+)/);
  if (!m) return 0;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : 0;
}

/**
 * 计算当前未读角标。
 * 数据来源：系统进程窗口标题，与规则表比对后产出 [{ id, active, count, label }]。
 */
async function computeBadges() {
  if (!winquery.IS_WIN) return [];
  const settings = store.getSettings();
  if (!settings.badgeEnabled) return [];

  const conf = rules.getAttentionRules();
  if (!conf.enabled || !conf.rules.length) return [];

  const rows = await winquery.listProcessWindowTitles();
  if (!rows.length) return [];

  const result = [];
  for (const rule of conf.rules) {
    const procs = rule.processes.map(normProcName);
    const ignore = rule.ignoreTitles.map((t) => t.toLowerCase());
    const keywords = rule.titleKeywords.map((k) => k.toLowerCase()).filter(Boolean);

    let hit = 0;
    let count = 0;
    for (const row of rows) {
      if (procs.indexOf(normProcName(row.proc)) === -1) continue;
      const title = String(row.title || '');
      const lower = title.toLowerCase();
      if (!title || lower === 'n/a') continue;
      if (ignore.indexOf(lower) !== -1) continue;
      if (keywords.length && !keywords.some((k) => lower.indexOf(k) !== -1)) continue;
      hit += 1;
      const num = extractCount(title);
      if (num > count) count = num;
    }

    if (hit > 0) {
      result.push({
        id: rule.id,
        active: true,
        count: count > 0 ? count : hit,
        label: rule.label || rule.id,
        // 一并下发进程名，便于渲染层把角标映射到对应的固定项
        processes: procs
      });
    }
  }
  return result;
}

async function refreshBadges() {
  try {
    const list = await computeBadges();
    lastBadges = list;
    broadcastDocks('badge-state', list);
    sendTo(desktopWindow, 'badge-state', list);
  } catch (err) {
    console.error('[badge] 计算未读角标失败:', err.message);
  }
}

/** 按设置启动 / 重启 / 停止角标轮询 */
function restartBadgeTimer() {
  clearInterval(badgeTimer);
  badgeTimer = null;

  const settings = store.getSettings();
  if (!settings.badgeEnabled || !liveDocks().length) {
    lastBadges = [];
    broadcastDocks('badge-state', []);
    sendTo(desktopWindow, 'badge-state', []);
    return;
  }

  const interval = Math.max(1000, Number(settings.badgePollMs) || 2500);
  badgeTimer = setInterval(refreshBadges, interval);
  refreshBadges();
}

// ---------- 4. 设置窗口 ----------
function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.show();
    settingsWindow.focus();
    return settingsWindow;
  }

  const settings = store.getSettings();
  settingsWindow = new BrowserWindow({
    width: 720,
    height: 560,
    minWidth: 640,
    minHeight: 480,
    title: 'Goose Desktop 设置',
    autoHideMenuBar: true,
    show: false,
    backgroundColor: settings.theme === 'light' ? '#f5f7fb' : '#141a26',
    webPreferences: webPreferences()
  });
  // 桌面层与 Dock 都是置顶窗口，设置面板同样置于 screen-saver 层级才能显示在其上方
  settingsWindow.setAlwaysOnTop(true, 'screen-saver');
  settingsWindow.loadFile(renderer('settings.html'));
  settingsWindow.once('ready-to-show', () => {
    if (!settingsWindow || settingsWindow.isDestroyed()) return;
    settingsWindow.show();
    settingsWindow.focus();
  });
  settingsWindow.on('closed', () => { settingsWindow = null; });
  return settingsWindow;
}

// ---------- 智能激活 ----------
/** 取该固定项适用的激活策略 */
function activationRuleFor(pin) {
  const conf = rules.getActivationRules();
  const defaults = conf.defaults;
  const tokens = new Set(launcher.buildProcAliases(pin).map(normProcName));

  let matched = null;
  for (const rule of conf.rules) {
    if (rule.processes.some((name) => tokens.has(normProcName(name)))) { matched = rule; break; }
  }

  return {
    suppressDuplicateLaunch: matched && typeof matched.suppressDuplicateLaunch === 'boolean'
      ? matched.suppressDuplicateLaunch
      : defaults.suppressDuplicateLaunch,
    activateExisting: matched && typeof matched.activateExisting === 'boolean'
      ? matched.activateExisting
      : defaults.activateExisting
  };
}

/**
 * 智能激活：程序已在运行则前置其窗口，否则启动。
 * 任何分支都不抛出异常，直接返回结构化结果给渲染层。
 */
async function activatePin(pin) {
  if (!pin || typeof pin !== 'object') return { ok: false, error: '空目标' };
  const target = pin.path || pin.command || '';
  if (!target) return { ok: false, error: '空目标' };

  try {
    const settings = store.getSettings();
    if (settings.smartActivate) {
      const policy = activationRuleFor(pin);
      if (policy.suppressDuplicateLaunch) {
        const aliases = launcher.buildProcAliases(pin);
        const running = await launcher.isRunning(aliases);
        if (running) {
          const activated = await winquery.activateWindowByProcess(aliases);
          if (activated) return { ok: true, activated: true };
          // 前置失败时继续走启动分支，避免"点了没反应"
        }
      }
    }
    await launcher.launch(target);
    return { ok: true, activated: false };
  } catch (err) {
    console.error('[activate] 激活失败:', err.message);
    return { ok: false, error: err.message };
  }
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('get-pins', () => store.getPins());
  ipcMain.handle('set-pins', (_e, pins) => {
    store.setPins(pins);
    refreshRunning();
    refreshBadges();
    return true;
  });
  ipcMain.handle('get-settings', () => store.getSettings());

  ipcMain.handle('set-settings', (_e, patch) => {
    const prev = store.getSettings();
    const next = store.updateSettings(patch || {});

    if (prev.badgeEnabled !== next.badgeEnabled || prev.badgePollMs !== next.badgePollMs) {
      restartBadgeTimer();
    }
    if (prev.iconCacheEnabled !== next.iconCacheEnabled && !next.iconCacheEnabled) {
      icons.clearCache();
    }
    // 任务栏接管开关变化：立即生效，不需要重启应用
    if (prev.takeoverTaskbar !== next.takeoverTaskbar) {
      applyTaskbarTakeover(next).catch((err) => console.error('[taskbar] 切换接管失败:', err.message));
    } else if (prev.hideForeignTaskbar !== next.hideForeignTaskbar && next.takeoverTaskbar !== false) {
      // 第三方任务栏隐藏策略变化：先撤掉当前接管再按新策略重来，保证"隐藏/恢复"成对生效
      (async () => {
        try {
          if (taskbarActive) await taskbar.stop({ restore: true });
          taskbarActive = false;
          await applyTaskbarTakeover(next);
        } catch (err) {
          console.error('[taskbar] 重设第三方任务栏策略失败:', err.message);
        }
      })();
    }
    applySettings(next);
    return next;
  });

  ipcMain.handle('restore-default-settings', () => {
    const defaults = store.restoreDefaults();
    applySettings(defaults);
    restartBadgeTimer();
    applyTaskbarTakeover(defaults).catch((err) => console.error('[taskbar] 恢复默认接管失败:', err.message));
    return defaults;
  });

  // 系统任务栏接管状态
  ipcMain.handle('get-taskbar-status', () => ({
    ...taskbar.status(),
    takeover: store.getSettings().takeoverTaskbar !== false,
    active: taskbarActive
  }));

  ipcMain.handle('set-taskbar-takeover', async (_e, enabled) => {
    const next = store.updateSettings({ takeoverTaskbar: !!enabled });
    await applyTaskbarTakeover(next);
    return {
      ...taskbar.status(),
      takeover: !!enabled,
      active: taskbarActive
    };
  });

  ipcMain.handle('launch', async (_e, target) => {
    try {
      await launcher.launch(target);
      console.log('[launch] ok:', target);
      return { ok: true };
    } catch (err) {
      console.error('[launch] failed:', target, err && err.message);
      return { ok: false, error: err.message };
    }
  });

  // 智能激活
  ipcMain.handle('activate', (_e, pin) => activatePin(pin));

  // 图标：返回 [{ dataUrl, builtin }]，渲染层兼容旧字符串格式
  ipcMain.handle('get-icons', async (_e, pinList) => {
    const settings = store.getSettings();
    const pins = Array.isArray(pinList) ? pinList : store.getPins();
    const options = { cacheEnabled: settings.iconCacheEnabled !== false };
    return Promise.all(pins.map(async (pin) => {
      try {
        return await icons.getIconForPin(pin, options);
      } catch (err) {
        console.error('[icons] 提取失败:', err.message);
        return { dataUrl: '', builtin: null };
      }
    }));
  });

  // 未读角标
  ipcMain.handle('get-badges', async () => {
    try {
      return await computeBadges();
    } catch (err) {
      console.error('[badge] 获取角标失败:', err.message);
      return lastBadges;
    }
  });

  // 回收站状态
  ipcMain.handle('get-recycle-state', async () => {
    try {
      return await icons.getRecycleBinState();
    } catch (err) {
      console.error('[icons] 回收站状态读取失败:', err.message);
      return 'empty';
    }
  });

  ipcMain.handle('get-sys-info', () => ({
    platform: process.platform === 'win32' ? 'Windows' : process.platform,
    arch: process.arch,
    runtime: 'Electron ' + process.versions.electron
  }));

  ipcMain.on('open-external', (_e, url) => shell.openExternal(url));
  ipcMain.on('cancel-hide', () => cancelHide());
  ipcMain.on('schedule-hide', () => scheduleHide());
  ipcMain.on('quit-app', () => app.quit());
  ipcMain.on('open-config-dir', () => shell.openPath(app.getPath('userData')));

  // 规则目录与重载
  ipcMain.on('open-rules-dir', () => {
    try {
      shell.openPath(store.rulesDir());
    } catch (err) {
      console.error('[rules] 打开规则目录失败:', err.message);
    }
  });
  ipcMain.on('reload-rules', () => {
    rules.reloadRules();
    winquery.clearCache();
    refreshRunning();
    restartBadgeTimer();
    broadcastDocks('rules-reloaded', null);
    sendTo(desktopWindow, 'rules-reloaded', null);
    sendTo(settingsWindow, 'rules-reloaded', null);
  });

  // 设置面板
  ipcMain.on('open-settings', () => openSettingsWindow());

  // 启动动画时间轴
  ipcMain.on('intro-ready', () => { createDesktopWindow(); });
  ipcMain.on('intro-reveal', () => { revealDesktop(); });
  ipcMain.on('intro-finished', () => { finishIntro(); });

  // 桌面层控制
  ipcMain.on('hide-desktop', () => setDesktopVisible(false));
  ipcMain.on('stash-desktop', () => stashDesktop());
  ipcMain.on('replay-intro', () => replayIntro());
}

// ---------- 设置应用 ----------
function applySettings(settings) {
  // 1. 开机自启（仅 Windows / macOS 生效，失败只记日志）
  try {
    app.setLoginItemSettings({ openAtLogin: !!settings.launchAtStartup });
  } catch (err) {
    console.error('[settings] 设置开机自启失败:', err.message);
  }

  // 2. Dock 几何与显示器布局
  const docks = liveDocks();
  if (docks.length) {
    const displays = settings.display === 'all' ? screen.getAllDisplays() : [screen.getPrimaryDisplay()];
    if (docks.length !== displays.length) {
      createAllDockWindows();
    } else {
      docks.forEach((win, i) => {
        const display = displays[i];
        if (!display) return;
        try { win.setBounds(dockBoundsFor(display, settings)); } catch (_) { /* 窗口可能正在销毁 */ }
      });
    }
  }

  // 3. 三端广播，保证 Dock / 桌面层 / 设置面板同步
  broadcastDocks('settings-changed', settings);
  sendTo(desktopWindow, 'settings-changed', settings);
  sendTo(settingsWindow, 'settings-changed', settings);
}

// ---------- 托盘 ----------
/** 构建托盘菜单（每次重建，保证复选框状态与配置一致） */
function buildTrayMenu() {
  const settings = store.getSettings();
  return Menu.buildFromTemplate([
    {
      label: '接管系统任务栏',
      type: 'checkbox',
      checked: settings.takeoverTaskbar !== false,
      enabled: taskbar.IS_WIN,
      click: (item) => {
        store.updateSettings({ takeoverTaskbar: item.checked });
        const next = store.getSettings();
        applyTaskbarTakeover(next)
          .then(() => {
            sendTo(settingsWindow, 'settings-changed', next);
            broadcastDocks('settings-changed', next);
            refreshTrayMenu();
          })
          .catch((err) => console.error('[taskbar] 托盘切换失败:', err.message));
      }
    },
    { type: 'separator' },
    { label: '显示 / 隐藏鸿毛桌面', click: () => toggleDesktop() },
    { label: '重播启动动画', click: () => replayIntro() },
    { label: '设置…', click: () => openSettingsWindow() },
    { type: 'separator' },
    { label: '打开规则目录', click: () => {
      try { shell.openPath(store.rulesDir()); } catch (err) { console.error('[rules] 打开规则目录失败:', err.message); }
    }},
    { label: '重载规则', click: () => {
      rules.reloadRules();
      winquery.clearCache();
      refreshRunning();
      restartBadgeTimer();
      broadcastDocks('rules-reloaded', null);
      sendTo(desktopWindow, 'rules-reloaded', null);
      sendTo(settingsWindow, 'rules-reloaded', null);
    }},
    { label: '打开配置目录', click: () => shell.openPath(app.getPath('userData')) },
    { label: '重载桌面与 Dock', click: () => {
      if (desktopWindow && !desktopWindow.isDestroyed()) desktopWindow.reload();
      for (const win of liveDocks()) win.reload();
    }},
    { type: 'separator' },
    { label: '退出 Goose Desktop', click: () => app.quit() }
  ]);
}

/** 重建并应用托盘菜单 */
function refreshTrayMenu() {
  if (!tray) return;
  try { tray.setContextMenu(buildTrayMenu()); } catch (err) { console.error('[tray] 刷新菜单失败:', err.message); }
}

function createTray() {
  try {
    let icon = nativeImage.createFromPath(assetFile('goose.png'));
    if (icon.isEmpty()) icon = nativeImage.createEmpty();
    tray = new Tray(icon);
    tray.setToolTip('Goose Desktop · 鸿毛桌面');
    tray.setContextMenu(buildTrayMenu());
  } catch (err) {
    console.error('[tray] 创建托盘失败:', err.message);
  }
}

// ---------- 应用生命周期 ----------
app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;   // 第二实例已在顶部 quit，这里不再重复建窗

  app.setAppUserModelId('com.goosedesktop.app');

  // 规则模板落地（只补缺失文件，不覆盖用户已修改内容）
  try { rules.syncUserRulesTemplate(); } catch (err) { console.error('[rules] 初始化失败:', err.message); }

  registerIpc();
  createTray();

  // 先接管系统任务栏，再创建任何窗口：
  // 顺序颠倒会让原生任务栏在启动动画期间闪一下，接管后 Dock 也是一次性贴到正确位置。
  try {
    await applyTaskbarTakeover(store.getSettings());
  } catch (err) {
    console.error('[taskbar] 初始化接管失败:', err.message);
  }

  // 开机自启与配置文件保持一致
  try {
    app.setLoginItemSettings({ openAtLogin: !!store.getSettings().launchAtStartup });
  } catch (err) {
    console.error('[settings] 初始化开机自启失败:', err.message);
  }

  createIntroWindow();   // 双击 exe 先看到全屏启动动画

  // 显示器插拔 / 分辨率变化时重建 Dock，避免窗口落在错误的屏幕区域
  // 注意：screen 模块必须在 ready 之后才能访问
  screen.on('display-added', () => { if (liveDocks().length) createAllDockWindows(); });
  screen.on('display-removed', () => { if (liveDocks().length) createAllDockWindows(); });
  screen.on('display-metrics-changed', () => { if (liveDocks().length) applySettings(store.getSettings()); });
});

app.on('window-all-closed', () => {
  // 常驻应用，关闭窗口不退出
});

/**
 * 第二实例唤起：用户再次双击桌面图标 / 开始菜单项时，
 * 把已运行实例的桌面层与 Dock 重新显示并置顶。
 * 这解决了"桌面被隐藏后再双击图标没有任何反应"的问题。
 */
app.on('second-instance', () => {
  if (introWindow && !introWindow.isDestroyed()) {
    if (!introWindow.isVisible()) introWindow.show();
    introWindow.focus();
    return;
  }
  setDesktopVisible(true);
  const docks = liveDocks();
  for (const win of docks) {
    try {
      win.show();
      win.moveTop();
    } catch (_) { /* 窗口可能正在销毁 */ }
  }
  if (desktopWindow && !desktopWindow.isDestroyed()) {
    try { desktopWindow.moveTop(); } catch (_) { /* ignore */ }
  }
  console.log('[instance] 已通过第二实例唤起鸿毛桌面');
});

app.on('activate', () => {
  if (!introWindow && !desktopWindow && !liveDocks().length) createIntroWindow();
});

app.on('before-quit', () => {
  clearInterval(runningTimer);
  clearInterval(badgeTimer);
  clearTimeout(hideTimer);
  runningTimer = null;
  badgeTimer = null;

  // 退出前必须把系统任务栏还回去，否则用户会失去原生任务栏。
  // 用独立进程执行恢复，避免主进程退出打断异步调用。
  if (taskbarActive) {
    try { taskbar.stopDetached(); } catch (err) { console.error('[taskbar] 退出恢复失败:', err.message); }
    taskbarActive = false;
  }
});

// 说明：显示器插拔 / 分辨率变化的事件监听已注册在 app.whenReady() 内，
// 因为这些事件依赖 ready 之后才可访问的 screen 模块。
