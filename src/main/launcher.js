'use strict';

/**
 * launcher.js
 * 负责启动/激活程序、检测运行中进程。
 * 使用 Node 内置能力，不依赖任何第三方代码。
 */

const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const IS_WIN = process.platform === 'win32';

// 进程列表缓存：v0.3.0 起 Dock 每 2 秒轮询一次，tasklist 较重，加 2 秒 TTL 复用
const CACHE_TTL = 2000;
let _cache = { at: 0, list: [] };
let _inflight = null;

/**
 * 启动一个程序。支持 .lnk / .exe / 普通文件 / UWP 协议。
 * @param {string} target 目标路径或命令
 */
function launch(target) {
  return new Promise((resolve, reject) => {
    if (!target) return reject(new Error('空目标'));

    if (IS_WIN) {
      // Windows: 用 explorer.exe 启动，能正确处理 .lnk 和关联文件
      execFile('explorer.exe', [target], { windowsHide: true }, (err) => {
        if (err) return reject(err);
        resolve(true);
      });
    } else if (process.platform === 'darwin') {
      execFile('open', [target], (err) => err ? reject(err) : resolve(true));
    } else {
      execFile('xdg-open', [target], (err) => err ? reject(err) : resolve(true));
    }
  });
}

/**
 * 列出当前运行的进程名（小写）。用于显示"运行中"小圆点。
 * @param {boolean} force 为 true 时跳过缓存强制刷新
 */
async function listRunningProcesses(force) {
  const now = Date.now();
  if (!force && _cache.at && now - _cache.at < CACHE_TTL) return _cache.list;
  if (!force && _inflight) return _inflight;

  _inflight = new Promise((resolve) => {
    const done = (list) => {
      _cache = { at: Date.now(), list };
      _inflight = null;
      resolve(list);
    };
    try {
      if (IS_WIN) {
        execFile('tasklist', ['/FO', 'CSV', '/NH'],
          { windowsHide: true, maxBuffer: 8 * 1024 * 1024, timeout: 5000 }, (err, stdout) => {
            if (err) return done([]);
            const names = new Set();
            for (const line of String(stdout).split(/\r?\n/)) {
              const m = line.match(/^"([^"]+)"/);
              if (m) names.add(m[1].replace(/\.exe$/i, '').toLowerCase());
            }
            done([...names]);
          });
      } else {
        execFile('ps', ['-eo', 'comm='], { maxBuffer: 8 * 1024 * 1024, timeout: 5000 }, (err, stdout) => {
          if (err) return done([]);
          const names = String(stdout).split(/\r?\n/).map(s => path.basename(s.trim()).toLowerCase()).filter(Boolean);
          done([...new Set(names)]);
        });
      }
    } catch (err) {
      console.error('[launcher] 读取进程列表失败:', err.message);
      done([]);
    }
  });
  return _inflight;
}

/**
 * 判断给定进程名（任一命中）是否正在运行。
 * @param {string|string[]} procNames
 * @returns {Promise<boolean>}
 */
async function isRunning(procNames) {
  const list = Array.isArray(procNames) ? procNames : [procNames];
  const want = list
    .map((n) => String(n || '').trim().toLowerCase().replace(/\.exe$/i, ''))
    .filter(Boolean);
  if (!want.length) return false;
  try {
    const running = new Set(await listRunningProcesses());
    return want.some((name) => running.has(name));
  } catch (err) {
    console.error('[launcher] 判断运行状态失败:', err.message);
    return false;
  }
}

/**
 * 从 .lnk 快捷方式里粗略解析出目标 exe 名（用于运行指示匹配）。
 * 只读取二进制中的可见字符串，不执行任何外部代码。
 */
function guessProcessNameFromLnk(lnkPath) {
  try {
    const buf = fs.readFileSync(lnkPath);
    const txt = buf.toString('latin1');
    const matches = txt.match(/[A-Za-z0-9_\- ]+\.exe/gi);
    if (matches && matches.length) {
      // 通常最后一个匹配是目标 exe
      return path.basename(matches[matches.length - 1]).toLowerCase();
    }
  } catch (_) { /* ignore */ }
  return null;
}

/**
 * 推断一个固定项对应的进程名。
 * pin: { path, args, matchProcess }
 */
function resolveMatchName(pin) {
  if (pin.matchProcess) return String(pin.matchProcess).toLowerCase();
  const p = pin.path || '';
  if (/\.lnk$/i.test(p)) {
    const guessed = guessProcessNameFromLnk(p);
    if (guessed) return guessed;
  }
  if (/\.exe$/i.test(p)) return path.basename(p).replace(/\.exe$/i, '').toLowerCase();
  return path.basename(p).toLowerCase();
}

/**
 * 生成一个固定项可能对应的全部进程名别名（v0.3.0 新增）。
 * 用于运行指示、未读角标与智能激活的多路匹配，避免单一推断失准。
 * @param {Object} pin
 * @returns {string[]} 已去重的小写进程名（不含 .exe）
 */
function buildProcAliases(pin) {
  const out = [];
  const add = (value) => {
    const name = String(value || '').trim().toLowerCase().replace(/\.exe$/i, '');
    if (name && out.indexOf(name) === -1) out.push(name);
  };
  if (!pin || typeof pin !== 'object') return out;

  add(pin.matchProcess);
  const p = pin.path || '';
  if (p) {
    add(path.basename(p).replace(/\.(exe|lnk|bat|cmd)$/i, ''));
    if (/\.lnk$/i.test(p)) add(guessProcessNameFromLnk(p));
  }
  // 名称兜底：仅作为弱匹配，命中概率低但成本也低
  add(pin.name);
  return out;
}

module.exports = {
  IS_WIN,
  launch,
  listRunningProcesses,
  isRunning,
  guessProcessNameFromLnk,
  resolveMatchName,
  buildProcAliases
};
