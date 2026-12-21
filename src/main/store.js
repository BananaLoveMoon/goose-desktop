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
  display: 'primary'       // primary | all —— Dock 在多显示器上的投放策略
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
function getPins() {
  const pins = readJson(pinsPath(), []);
  return Array.isArray(pins) ? pins : [];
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
