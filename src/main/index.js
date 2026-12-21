'use strict';

/**
 * Goose Desktop (鸿毛桌面) - 主进程
 * 创建一个置顶、透明、可自动隐藏的 Dock 窗口。
 * 全部为原创实现，不包含任何第三方专有代码。
 */

const { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const store = require('./store');
const launcher = require('./launcher');

let dockWindow = null;
let tray = null;
let runningTimer = null;
let hideTimer = null;

const DEV = process.argv.includes('--dev');

function assetFile(name) {
  return path.join(__dirname, '..', 'assets', name);
}

// ---------- 创建 Dock 窗口 ----------
function createDockWindow() {
  const settings = store.getSettings();
  const display = screen.getPrimaryDisplay();
  const { width: sw, height: sh } = display.workAreaSize;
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
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // 置于最上层（screen-saver 级别，强于普通窗口）
  dockWindow.setAlwaysOnTop(true, 'screen-saver');
  dockWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  dockWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  dockWindow.on('closed', () => { dockWindow = null; });

  if (DEV) dockWindow.webContents.openDevTools({ mode: 'detach' });

  // 鼠标离开 Dock 时自动隐藏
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
    // 用 Electron 内置 API 提取文件图标，生成 dataURL 传给渲染层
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
  ipcMain.on('open-external', (_e, url) => shell.openExternal(url));
  ipcMain.on('cancel-hide', () => cancelHide());
  ipcMain.on('schedule-hide', () => scheduleHide());
  ipcMain.on('quit-app', () => app.quit());
  ipcMain.on('open-config-dir', () => shell.openPath(app.getPath('userData')));
}

function applySettings(settings) {
  if (!dockWindow || dockWindow.isDestroyed()) return;
  dockWindow.webContents.send('settings-changed', settings);
  // 位置变化时重建窗口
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
      { label: '显示 / 隐藏 Dock', click: () => {
        if (!dockWindow) return;
        dockWindow.isVisible() ? dockWindow.hide() : dockWindow.show();
      }},
      { label: '打开配置目录', click: () => shell.openPath(app.getPath('userData')) },
      { label: '重载 Dock', click: () => { if (dockWindow) dockWindow.reload(); } },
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
  createDockWindow();
  createTray();
  startRunningMonitor();
});

app.on('window-all-closed', () => {
  // Dock 是常驻应用，关闭窗口不退出
});

app.on('activate', () => {
  if (!dockWindow) createDockWindow();
});

app.on('before-quit', () => {
  clearInterval(runningTimer);
  clearTimeout(hideTimer);
});
