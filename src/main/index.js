'use strict';

/**
 * Goose Desktop (鸿毛桌面) - 主进程
 *
 * 三窗口协同：
 *   1. introWindow   全屏启动动画（原创鸿毛主题）
 *   2. desktopWindow 全屏桌面层（原创壁纸 / 图标 / 小组件）
 *   3. dockWindow    底部毛玻璃 Dock
 *
 * 全部为原创实现，不包含任何第三方专有代码或素材。
 */

const { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const launcher = require('./launcher');

let introWindow = null;
let desktopWindow = null;
let dockWindow = null;
let tray = null;
let runningTimer = null;
let hideTimer = null;
let desktopRevealPending = false;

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
    alwaysOnTop: true,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    webPreferences: webPreferences()
  });
  desktopWindow.setAlwaysOnTop(true, 'floating');
  desktopWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  desktopWindow.webContents.once('did-finish-load', () => {
    if (desktopWindow.isDestroyed()) return;
    if (!desktopWindow.isVisible()) desktopWindow.showInactive();
    if (desktopRevealPending) {
      desktopWindow.webContents.send('desktop-reveal');
      desktopRevealPending = false;
    }
  });
  desktopWindow.once('ready-to-show', () => {
    if (!desktopWindow.isDestroyed() && !desktopWindow.isVisible()) desktopWindow.showInactive();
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
  if (!dockWindow || dockWindow.isDestroyed()) createDockWindow();
  startRunningMonitor();
}

function replayIntro() {
  clearInterval(runningTimer);
  if (dockWindow && !dockWindow.isDestroyed()) dockWindow.destroy();
  dockWindow = null;
  if (desktopWindow && !desktopWindow.isDestroyed()) desktopWindow.destroy();
  desktopWindow = null;
  desktopRevealPending = false;
  createIntroWindow();
}

function setDesktopVisible(visible) {
  if (visible) {
    if (!desktopWindow || desktopWindow.isDestroyed()) createDesktopWindow();
    revealDesktop();
  } else if (desktopWindow && !desktopWindow.isDestroyed()) {
    desktopWindow.hide();
  }
  if (dockWindow && !dockWindow.isDestroyed()) {
    visible ? dockWindow.show() : dockWindow.hide();
  }
}

function toggleDesktop() {
  const visible = desktopWindow && !desktopWindow.isDestroyed() && desktopWindow.isVisible();
  setDesktopVisible(!visible);
}

// ---------- 3. Dock 窗口 ----------
function createDockWindow() {
  const settings = store.getSettings();
  const display = screen.getPrimaryDisplay();
  const { width: sw } = display.workAreaSize;
  const { x: wx, y: wy, width: ww, height: wh } = display.workArea;

  const dockH = settings.dockHeight;
  const winW = Math.min(sw, 1600);
  const winX = wx + Math.round((ww - winW) / 2);

  let winY;
  switch (settings.position) {
    case 'top': winY = wy; break;
    case 'bottom':
    default: winY = wy + wh - dockH; break;
  }

  dockWindow = new BrowserWindow({
    width: winW,
    height: dockH,
    x: winX,
    y: winY,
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

  dockWindow.setAlwaysOnTop(true, 'screen-saver');
  dockWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  dockWindow.loadFile(renderer('index.html'));
  dockWindow.on('closed', () => { dockWindow = null; });

  if (DEV) dockWindow.webContents.once('did-finish-load', () => dockWindow.webContents.openDevTools({ mode: 'detach' }));

  dockWindow.on('blur', () => {
    if (settings.autoHide) scheduleHide();
  });
}

// ---------- 自动隐藏 ----------
function scheduleHide() {
  clearTimeout(hideTimer);
  const settings = store.getSettings();
  if (!settings.autoHide || !dockWindow) return;
  hideTimer = setTimeout(() => {
    if (dockWindow && !dockWindow.isDestroyed()) {
      dockWindow.webContents.send('dock-auto-hide');
    }
  }, settings.hideDelay);
}

function cancelHide() {
  clearTimeout(hideTimer);
}

// ---------- 运行中程序指示器 ----------
async function refreshRunning() {
  if (!dockWindow || dockWindow.isDestroyed()) return;
  const pins = store.getPins();
  const running = await launcher.listRunningProcesses();
  const runningSet = new Set(running);
  const flags = pins.map(pin => runningSet.has(launcher.resolveMatchName(pin)));
  dockWindow.webContents.send('running-state', flags);
}

function startRunningMonitor() {
  clearInterval(runningTimer);
  runningTimer = setInterval(refreshRunning, 1500);
  refreshRunning();
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('get-pins', () => store.getPins());
  ipcMain.handle('set-pins', (_e, pins) => {
    store.setPins(pins);
    refreshRunning();
    return true;
  });
  ipcMain.handle('get-settings', () => store.getSettings());
  ipcMain.handle('set-settings', (_e, patch) => {
    const next = store.updateSettings(patch);
    applySettings(next);
    return next;
  });
  ipcMain.handle('launch', async (_e, target) => {
    try {
      await launcher.launch(target);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('get-icons', async (_e, pins) => {
    const result = [];
    for (const pin of pins) {
      let dataUrl = pin.icon || '';
      try {
        if (pin.path && fs.existsSync(pin.path)) {
          const icon = await app.getFileIcon(pin.path, { size: 'large' });
          if (icon && !icon.isEmpty()) dataUrl = icon.toDataURL();
        }
      } catch (_) { /* 保留默认图标 */ }
      result.push(dataUrl);
    }
    return result;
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

  // 启动动画时间轴
  ipcMain.on('intro-ready', () => { createDesktopWindow(); });
  ipcMain.on('intro-reveal', () => { revealDesktop(); });
  ipcMain.on('intro-finished', () => { finishIntro(); });

  // 桌面层控制
  ipcMain.on('hide-desktop', () => setDesktopVisible(false));
  ipcMain.on('replay-intro', () => replayIntro());
}

function applySettings(settings) {
  if (!dockWindow || dockWindow.isDestroyed()) return;
  dockWindow.webContents.send('settings-changed', settings);
  const display = screen.getPrimaryDisplay();
  const { width: ww, height: wh, x: wx, y: wy } = display.workArea;
  const winW = dockWindow.getBounds().width;
  let winY = settings.position === 'top' ? wy : wy + wh - settings.dockHeight;
  const winX = wx + Math.round((ww - winW) / 2);
  dockWindow.setBounds({ x: winX, y: winY, width: winW, height: settings.dockHeight });
}

// ---------- 托盘 ----------
function createTray() {
  try {
    let icon = nativeImage.createFromPath(assetFile('goose.png'));
    if (icon.isEmpty()) icon = nativeImage.createEmpty();
    tray = new Tray(icon);
    tray.setToolTip('Goose Desktop · 鸿毛桌面');
    const menu = Menu.buildFromTemplate([
      { label: '显示 / 隐藏鸿毛桌面', click: () => toggleDesktop() },
      { label: '重播启动动画', click: () => replayIntro() },
      { type: 'separator' },
      { label: '打开配置目录', click: () => shell.openPath(app.getPath('userData')) },
      { label: '重载桌面与 Dock', click: () => {
        if (desktopWindow && !desktopWindow.isDestroyed()) desktopWindow.reload();
        if (dockWindow && !dockWindow.isDestroyed()) dockWindow.reload();
      }},
      { type: 'separator' },
      { label: '退出 Goose Desktop', click: () => app.quit() }
    ]);
    tray.setContextMenu(menu);
  } catch (err) {
    console.error('[tray] 创建托盘失败:', err.message);
  }
}

// ---------- 应用生命周期 ----------
app.whenReady().then(() => {
  app.setAppUserModelId('com.goosedesktop.app');
  registerIpc();
  createTray();
  createIntroWindow();   // 双击 exe 先看到全屏启动动画
});

app.on('window-all-closed', () => {
  // 常驻应用，关闭窗口不退出
});

app.on('activate', () => {
  if (!introWindow && !desktopWindow && !dockWindow) createIntroWindow();
});

app.on('before-quit', () => {
  clearInterval(runningTimer);
  clearTimeout(hideTimer);
});
