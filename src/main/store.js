'use strict';

/**
 * store.js
 * 负责读写 Goose Desktop 的本地配置（固定项、设置、规则目录）。
 * 配置文件保存在用户数据目录，与程序安装目录分离。
 */

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

// 惰性获取用户数据目录：app 在 whenReady() 之后才完全可用，
// 因此路径在首次读写时才计算，避免模块加载阶段拿到 undefined。
function userDataDir() {
  try {
    return app && app.getPath ? app.getPath('userData') : path.join(process.env.LOCALAPPDATA || process.env.HOME || '.', 'goose-desktop');
  } catch (_) {
    return path.join(process.env.LOCALAPPDATA || process.env.HOME || '.', 'goose-desktop');
  }
}
function pinsPath() { return path.join(userDataDir(), 'pins.json'); }
function settingsPath() { return path.join(userDataDir(), 'settings.json'); }

/**
 * 用户规则覆盖目录（v0.3.0 新增）。
 * 放置 icon-aliases.json / attention-rules.json / activation-rules.json 即可覆盖内置默认规则。
 */
function rulesDir() {
  const dir = path.join(userDataDir(), 'rules');
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    console.error('[store] 创建规则目录失败:', dir, err.message);
  }
  return dir;
}

const DEFAULT_SETTINGS = {
  dockHeight: 62,
  iconSize: 46,
  position: 'bottom',      // bottom | top | left | right
  autoHide: false,
  hideDelay: 400,          // 自动隐藏延迟(ms)
  tooltipDelay: 500,       // 悬停显示名称的延迟(ms)
  magnification: 1.35,     // 悬停放大倍数
  opacity: 0.92,
  theme: 'auto',           // auto | light | dark
  showRunningIndicator: true,
  launchAtStartup: false,
  language: 'zh-CN',

  // ---------- v0.3.0 新增 ----------
  badgeEnabled: true,      // 是否启用未读角标轮询
  badgePollMs: 2500,       // 角标轮询间隔(ms)
  iconCacheEnabled: true,  // 是否启用图标磁盘缓存
  smartActivate: true,     // 智能激活：已在运行则前置窗口而非重复启动
  dockWidth: 0,            // Dock 宽度(px)，0 表示自动
  accentColor: '#7fb2ff',  // 强调色（角标、选中态）
  display: 'primary',      // primary | all —— Dock 在多显示器上的投放策略

  // ---------- v0.4.0 新增 ----------
  // 是否接管系统任务栏（隐藏原生任务栏，由 Dock 取而代之）。
  // 默认关闭：隐藏原生任务栏属于高风险行为，一旦守护进程被强杀 / 恢复失败，
  // 用户会彻底失去 Windows 任务栏（实测需重启 explorer 才能找回）。
  // 需要沉浸式体验时可在设置面板或托盘菜单中手动开启，退出时必定恢复。
  takeoverTaskbar: false,
  // 接管时是否一并隐藏"第三方任务栏替换程序"的窗口。
  // 厂商预装的桌面美化组件会自绘一条伪装成 Windows 任务栏的置顶窗，层级高于普通置顶窗口，
  // Dock 会被它压在下面。只做 ShowWindow 隐藏，不结束进程、不改注册表，
  // 关闭接管或退出应用时按原状恢复显示。
  hideForeignTaskbar: true
};

function readJson(file, fallback) {
  try {
    if (!fs.existsSync(file)) return structuredClone(fallback);
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[store] 读取配置失败:', file, err.message);
    return structuredClone(fallback);
  }
}

function writeJson(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (err) {
    console.error('[store] 保存配置失败:', file, err.message);
    return false;
  }
}

// ---------- 固定项 ----------
/**
 * 首次启动的默认固定项（v0.4.2 新增）。
 * 没有默认项时 Dock 会是空的，用户看不到任何可点的图标，容易误判成"程序没跑起来"。
 * 这里只放 Windows 自带且路径稳定的 shell 项，不猜测用户装了哪些软件。
 */
const DEFAULT_PINS = [
  { id: 'builtin-pc', name: '此电脑', path: 'shell:MyComputerFolder', matchProcess: 'explorer' },
  { id: 'builtin-docs', name: '文档', path: 'shell:Personal', matchProcess: 'explorer' },
  { id: 'builtin-bin', name: '回收站', path: 'shell:RecycleBinFolder', matchProcess: 'explorer' },
  { id: 'builtin-notepad', name: '记事本', path: 'notepad.exe', matchProcess: 'notepad' },
  { id: 'builtin-settings', name: '设置', path: 'ms-settings:', matchProcess: 'SystemSettings' }
];

function getPins() {
  const pins = readJson(pinsPath(), null);
  if (Array.isArray(pins)) return pins;
  // 首次启动（或文件损坏）：落盘一份默认固定项，之后用户改动以文件为准。
  const seed = structuredClone(DEFAULT_PINS);
  try {
    writeJson(pinsPath(), seed);
  } catch (err) {
    console.error('[store] 写入默认固定项失败:', err.message);
  }
  return seed;
}

function setPins(pins) {
  return writeJson(pinsPath(), pins);
}

// ---------- 设置 ----------
function getSettings() {
  const saved = readJson(settingsPath(), {});
  return { ...DEFAULT_SETTINGS, ...saved };
}

function setSettings(settings) {
  return writeJson(settingsPath(), settings);
}

function updateSettings(patch) {
  const next = { ...getSettings(), ...patch };
  setSettings(next);
  return next;
}

/**
 * 恢复默认设置：删除 settings.json 并返回默认值副本。
 * 只处理设置文件，不触碰 pins.json 与用户规则。
 */
function restoreDefaults() {
  try {
    if (fs.existsSync(settingsPath())) fs.unlinkSync(settingsPath());
  } catch (err) {
    console.error('[store] 删除设置文件失败:', err.message);
  }
  return structuredClone(DEFAULT_SETTINGS);
}

module.exports = {
  userDataDir,
  pinsPath,
  settingsPath,
  rulesDir,
  DEFAULT_SETTINGS,
  getPins,
  setPins,
  getSettings,
  setSettings,
  updateSettings,
  restoreDefaults
};
