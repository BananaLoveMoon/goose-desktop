'use strict';

/**
 * icons.js
 * 图标提取与缓存（v0.3.0 新增）。
 *
 * 取图顺序：
 *   1. 固定项自带 icon 字段（用户手动指定，最高优先级）
 *   2. 磁盘缓存命中（以 路径 + 修改时间 + 文件大小 的哈希为键）
 *   3. 系统图标提取（Electron app.getFileIcon）
 *   4. 规则别名匹配到的内置矢量图标（返回 builtin 图标名，由渲染层绘制）
 *   5. 全部失败返回空，由渲染层用首字母兜底
 *
 * 同时提供回收站状态探测（空 / 非空），用于 Dock 上回收站图标的双态显示。
 * 全部实现基于 Electron 与 Node 内置能力，不引入任何第三方依赖。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { app } = require('electron');
const rules = require('./rules');

const IS_WIN = process.platform === 'win32';

// 缓存条目上限，超出后按最后访问时间淘汰最旧条目
const CACHE_LIMIT = 300;
// 回收站探测结果缓存时长
const RECYCLE_TTL = 30000;

// ---------- 路径与索引 ----------

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    return true;
  } catch (err) {
    console.error('[icons] 创建目录失败:', dir, err.message);
    return false;
  }
}

function cacheDir() {
  const dir = path.join(app.getPath('userData'), 'icon-cache');
  ensureDir(dir);
  return dir;
}

function indexFile() {
  return path.join(cacheDir(), 'index.json');
}

/** 读取缓存索引：{ 哈希: { file, at } } */
function readIndex() {
  try {
    const file = indexFile();
    if (!fs.existsSync(file)) return {};
    const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch (err) {
    console.error('[icons] 读取缓存索引失败:', err.message);
    return {};
  }
}

function writeIndex(index) {
  try {
    const file = indexFile();
    fs.writeFileSync(file, JSON.stringify(index, null, 2), 'utf8');
  } catch (err) {
    console.error('[icons] 写入缓存索引失败:', err.message);
  }
}

/** 淘汰超出上限的最旧条目（按 at 升序） */
function pruneIndex(index) {
  const keys = Object.keys(index);
  if (keys.length <= CACHE_LIMIT) return index;
  const sorted = keys.sort((a, b) => Number(index[a] && index[a].at) - Number(index[b] && index[b].at));
  const drop = sorted.slice(0, keys.length - CACHE_LIMIT);
  for (const key of drop) {
    const entry = index[key];
    if (entry && entry.file) {
      try { fs.unlinkSync(path.join(cacheDir(), entry.file)); } catch (_) { /* 文件可能已不存在 */ }
    }
    delete index[key];
  }
  return index;
}

// ---------- 键与匹配 ----------

/** 文件签名：路径 + 修改时间 + 大小，任一变化都视为需要重新提取 */
function fileSignature(target) {
  try {
    const st = fs.statSync(target);
    return `${target}|${Math.round(st.mtimeMs)}|${st.size}`;
  } catch (_) {
    return `${target}|0|0`;
  }
}

function cacheKey(target) {
  return crypto.createHash('sha1').update(fileSignature(target)).digest('hex').slice(0, 16);
}

/** 归一化用于别名匹配的字符串：小写、去扩展名、去空白与分隔符 */
function normalizeToken(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\.(exe|lnk|bat|cmd|url)$/i, '')
    .replace(/[\s_\-.]/g, '');
}

/** 收集一个固定项可能用于别名匹配的全部 token */
function pinTokens(pin) {
  const set = new Set();
  const add = (value) => {
    const token = normalizeToken(value);
    if (token) set.add(token);
  };
  if (!pin || typeof pin !== 'object') return set;

  add(pin.matchProcess);
  add(pin.name);
  const target = String(pin.path || '');
  if (target) {
    const base = path.basename(target);
    add(base);
    add(base.replace(/\.[^.]+$/, ''));
    // 目录名也纳入匹配：如 ...\Google\Chrome\Application\chrome.exe
    const parent = path.basename(path.dirname(target));
    add(parent);
  }
  return set;
}

/**
 * 按规则别名表匹配内置图标名。
 * @returns {string|null}
 */
function matchAlias(pin) {
  let aliases = {};
  try {
    aliases = rules.getAliases();
  } catch (err) {
    console.error('[icons] 读取图标别名失败:', err.message);
    return null;
  }
  const tokens = pinTokens(pin);
  if (!tokens.size) return null;

  for (const iconName of Object.keys(aliases)) {
    const words = Array.isArray(aliases[iconName]) ? aliases[iconName] : [aliases[iconName]];
    for (const word of words) {
      if (tokens.has(normalizeToken(word))) return iconName;
    }
  }
  return null;
}

// ---------- 图标提取 ----------

function toDataUrl(buffer) {
  return `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`;
}

/** 从磁盘缓存读取图标，命中返回 dataURL，未命中返回 null */
function readCachedIcon(key) {
  try {
    const index = readIndex();
    const entry = index[key];
    if (!entry || !entry.file) return null;
    const file = path.join(cacheDir(), entry.file);
    if (!fs.existsSync(file)) {
      delete index[key];
      writeIndex(index);
      return null;
    }
    const buf = fs.readFileSync(file);
    if (!buf || !buf.length) return null;
    // 刷新最后访问时间（用于 LRU 淘汰）
    entry.at = Date.now();
    index[key] = entry;
    writeIndex(index);
    return toDataUrl(buf);
  } catch (err) {
    console.error('[icons] 读取图标缓存失败:', err.message);
    return null;
  }
}

/** 把提取到的 PNG 写入缓存 */
function writeCachedIcon(key, buffer) {
  try {
    const dir = cacheDir();
    const fileName = `${key}.png`;
    fs.writeFileSync(path.join(dir, fileName), buffer);
    const index = readIndex();
    index[key] = { file: fileName, at: Date.now() };
    pruneIndex(index);
    writeIndex(index);
    return true;
  } catch (err) {
    console.error('[icons] 写入图标缓存失败:', err.message);
    return false;
  }
}

/**
 * 提取单个固定项的图标。
 * @param {Object} pin 固定项 { name, path, icon, matchProcess }
 * @param {Object} [options] { cacheEnabled?: boolean }
 * @returns {Promise<{dataUrl: string, builtin: string|null}>}
 *   渲染层约定：dataUrl 非空时优先使用；否则若 builtin 有值则绘制内置图标；两者皆空用首字母。
 */
async function getIconForPin(pin, options) {
  const opts = options || {};
  const cacheEnabled = opts.cacheEnabled !== false;
  const empty = { dataUrl: '', builtin: null };

  if (!pin || typeof pin !== 'object') return empty;

  // 1. 用户手动指定
  if (pin.icon && typeof pin.icon === 'string') {
    return { dataUrl: pin.icon, builtin: null };
  }

  const target = String(pin.path || '');
  const isFile = !!target;

  // 2. 磁盘缓存
  const key = isFile ? cacheKey(target) : null;
  if (cacheEnabled && key) {
    const cached = readCachedIcon(key);
    if (cached) return { dataUrl: cached, builtin: null };
  }

  // 3. 系统图标
  if (isFile && app && app.getFileIcon) {
    try {
      const image = await app.getFileIcon(target, { size: 'large' });
      if (image && !image.isEmpty()) {
        const png = image.toPNG();
        if (png && png.length) {
          if (cacheEnabled && key) writeCachedIcon(key, png);
          return { dataUrl: toDataUrl(png), builtin: null };
        }
      }
    } catch (err) {
      // 单条失败不影响整批，继续走别名与首字母兜底
      console.error('[icons] 系统图标提取失败:', target, err.message);
    }
  }

  // 4. 别名 -> 内置矢量图标
  const alias = matchAlias(pin);
  if (alias) return { dataUrl: '', builtin: alias };

  // 5. 交由渲染层首字母兜底
  return empty;
}

/** 清空图标缓存目录与索引 */
function clearCache() {
  try {
    const dir = cacheDir();
    for (const name of fs.readdirSync(dir)) {
      try { fs.unlinkSync(path.join(dir, name)); } catch (_) { /* ignore */ }
    }
    return true;
  } catch (err) {
    console.error('[icons] 清空图标缓存失败:', err.message);
    return false;
  }
}

// ---------- 回收站状态 ----------

let recycleCache = { at: 0, state: 'empty' };

function queryRecycleBinCount() {
  return new Promise((resolve) => {
    try {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command',
          '(New-Object -ComObject Shell.Application).NameSpace(10).Items().Count'],
        { windowsHide: true, timeout: 3000 },
        (err, stdout) => {
          if (err) return resolve(-1);
          const count = parseInt(String(stdout || '').trim(), 10);
          resolve(Number.isFinite(count) ? count : -1);
        }
      );
    } catch (err) {
      console.error('[icons] 回收站探测失败:', err.message);
      resolve(-1);
    }
  });
}

/**
 * 回收站是否为空（30 秒缓存）。
 * @returns {Promise<'empty'|'full'>}
 */
async function getRecycleBinState() {
  if (!IS_WIN) return 'empty';
  const now = Date.now();
  if (recycleCache.at && now - recycleCache.at < RECYCLE_TTL) return recycleCache.state;

  const count = await queryRecycleBinCount();
  // count < 0 表示探测失败，按空处理，避免误报"满"
  const state = count > 0 ? 'full' : 'empty';
  recycleCache = { at: now, state };
  return state;
}

module.exports = {
  CACHE_LIMIT,
  getIconForPin,
  matchAlias,
  clearCache,
  cacheDir,
  getRecycleBinState,
  normalizeToken
};
