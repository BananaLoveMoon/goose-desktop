'use strict';

/**
 * winquery.js
 * Windows 窗口查询能力：取进程 + 窗口标题、按进程名前置窗口。
 *
 * 实现手段全部为系统内置命令行（tasklist / PowerShell + WScript.Shell），
 * 不引入任何第三方模块，也不加载任何原生扩展。
 * 非 Windows 平台下所有导出函数安全降级为空结果 / false，保证跨平台不崩溃。
 */

const { execFile } = require('child_process');

const IS_WIN = process.platform === 'win32';

// 窗口标题列表节流缓存：tasklist /V 较重，2.5 秒内复用同一份结果
const CACHE_TTL = 2500;
let titleCache = { at: 0, list: [] };
let titleInflight = null;

// 进程 PID 列表缓存（激活窗口时使用），1000ms 内复用
const PID_TTL = 1000;
let pidCache = { at: 0, list: [] };

// ---------- 基础工具 ----------

/** 归一化进程名：小写 + 去掉 .exe */
function normProcName(value) {
  return String(value || '').trim().toLowerCase().replace(/\.exe$/i, '');
}

/** 把字符串或数组归一化为进程名数组 */
function toProcList(input) {
  const raw = Array.isArray(input) ? input : [input];
  const out = [];
  for (const item of raw) {
    const name = normProcName(item);
    if (name && out.indexOf(name) === -1) out.push(name);
  }
  return out;
}

/**
 * 解析 CSV 单体行：正确处理双引号包裹与转义（"" 表示一个引号）。
 * tasklist 的输出虽然简单，但窗口标题里常含逗号与引号，必须逐字符解析。
 */
function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuote = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuote = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

/**
 * 解析 `tasklist /V /FO CSV /NH` 输出。
 * 列序为：映像名称, PID, 会话名, 会话#, 内存使用, 状态, 用户名, CPU 时间, 窗口标题
 * 这里只取第一列（进程名）与最后一列（窗口标题）。
 */
function parseTasklistVerbose(stdout) {
  const rows = [];
  const text = String(stdout || '');
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    if (cols.length < 2) continue;
    const proc = normProcName(cols[0]);
    if (!proc) continue;
    const title = String(cols[cols.length - 1] || '').trim();
    rows.push({ proc, title });
  }
  return rows;
}

// ---------- 窗口标题列表 ----------

/**
 * 列出带窗口标题的进程（进程名 + 窗口标题）。
 * 2.5 秒内重复调用直接返回缓存，避免高频轮询把 CPU 打满。
 * @returns {Promise<Array<{proc: string, title: string}>>}
 */
function listProcessWindowTitles() {
  if (!IS_WIN) return Promise.resolve([]);

  const now = Date.now();
  if (titleCache.at && now - titleCache.at < CACHE_TTL) return Promise.resolve(titleCache.list);
  if (titleInflight) return titleInflight;

  titleInflight = new Promise((resolve) => {
    try {
      execFile(
        'tasklist',
        ['/V', '/FO', 'CSV', '/NH'],
        { windowsHide: true, timeout: 5000, maxBuffer: 16 * 1024 * 1024 },
        (err, stdout) => {
          const list = err ? [] : parseTasklistVerbose(stdout);
          titleCache = { at: Date.now(), list };
          titleInflight = null;
          resolve(list);
        }
      );
    } catch (err) {
      console.error('[winquery] 读取窗口标题失败:', err.message);
      titleCache = { at: Date.now(), list: [] };
      titleInflight = null;
      resolve([]);
    }
  });
  return titleInflight;
}

// ---------- 进程 PID ----------

/**
 * 按进程名查 PID 列表（1 秒缓存）。
 * @param {string|string[]} procNames
 * @returns {Promise<number[]>}
 */
function listPidsByName(procNames) {
  if (!IS_WIN) return Promise.resolve([]);
  const want = toProcList(procNames);
  if (!want.length) return Promise.resolve([]);

  const now = Date.now();
  if (pidCache.at && now - pidCache.at < PID_TTL) {
    return Promise.resolve(pidCache.list.filter((item) => want.indexOf(item.proc) !== -1).map((item) => item.pid));
  }

  return new Promise((resolve) => {
    try {
      execFile(
        'tasklist',
        ['/FO', 'CSV', '/NH'],
        { windowsHide: true, timeout: 5000, maxBuffer: 16 * 1024 * 1024 },
        (err, stdout) => {
          if (err) return resolve([]);
          const all = [];
          for (const line of String(stdout).split(/\r?\n/)) {
            if (!line.trim()) continue;
            const cols = parseCsvLine(line);
            if (cols.length < 2) continue;
            const proc = normProcName(cols[0]);
            const pid = parseInt(cols[1], 10);
            if (!proc || !Number.isFinite(pid)) continue;
            all.push({ proc, pid });
          }
          pidCache = { at: Date.now(), list: all };
          resolve(all.filter((item) => want.indexOf(item.proc) !== -1).map((item) => item.pid));
        }
      );
    } catch (err) {
      console.error('[winquery] 读取进程 PID 失败:', err.message);
      resolve([]);
    }
  });
}

// ---------- 前置窗口 ----------

/**
 * 用 WScript.Shell 的 AppActivate 激活指定 PID 的主窗口。
 * @param {number} pid
 * @returns {Promise<boolean>}
 */
function appActivatePid(pid) {
  return new Promise((resolve) => {
    const value = Number(pid);
    if (!Number.isFinite(value)) return resolve(false);
    const script = `$ws = New-Object -ComObject WScript.Shell; $ws.AppActivate(${Math.trunc(value)})`;
    try {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', script],
        { windowsHide: true, timeout: 5000 },
        (err, stdout) => {
          if (err) return resolve(false);
          resolve(/true/i.test(String(stdout || '')));
        }
      );
    } catch (err) {
      console.error('[winquery] 激活窗口失败:', err.message);
      resolve(false);
    }
  });
}

/**
 * 按进程名前置已运行程序的窗口。
 * 逐个 PID 尝试 AppActivate，任一成功即返回 true；全部失败返回 false（不抛错）。
 * @param {string|string[]} procNames
 * @returns {Promise<boolean>}
 */
async function activateWindowByProcess(procNames) {
  if (!IS_WIN) return false;
  try {
    const pids = await listPidsByName(procNames);
    for (const pid of pids) {
      // eslint-disable-next-line no-await-in-loop
      const ok = await appActivatePid(pid);
      if (ok) return true;
    }
    return false;
  } catch (err) {
    console.error('[winquery] 前置窗口异常:', err.message);
    return false;
  }
}

/** 清空内部缓存（重载规则 / 手动刷新时调用） */
function clearCache() {
  titleCache = { at: 0, list: [] };
  pidCache = { at: 0, list: [] };
  titleInflight = null;
}

module.exports = {
  IS_WIN,
  listProcessWindowTitles,
  listPidsByName,
  activateWindowByProcess,
  clearCache,
  parseCsvLine,
  parseTasklistVerbose,
  normProcName
};
