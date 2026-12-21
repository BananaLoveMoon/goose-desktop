'use strict';

/**
 * launcher.js
 * 负责启动/激活程序、提取图标、检测运行中进程。
 * 使用 Node 内置能力，不依赖任何第三方代码。
 */

const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const IS_WIN = process.platform === 'win32';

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
 */
async function listRunningProcesses() {
  return new Promise((resolve) => {
    if (IS_WIN) {
      execFile('tasklist', ['/FO', 'CSV', '/NH'],
        { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
          if (err) return resolve([]);
          const names = new Set();
          for (const line of stdout.split(/\r?\n/)) {
            const m = line.match(/^"([^"]+)"/);
            if (m) names.add(m[1].replace(/\.exe$/i, '').toLowerCase());
          }
          resolve([...names]);
        });
    } else {
      execFile('ps', ['-eo', 'comm='], { maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
        if (err) return resolve([]);
        const names = stdout.split(/\r?\n/).map(s => path.basename(s.trim()).toLowerCase()).filter(Boolean);
        resolve([...new Set(names)]);
      });
    }
  });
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

module.exports = {
  IS_WIN,
  launch,
  listRunningProcesses,
  guessProcessNameFromLnk,
  resolveMatchName
};
