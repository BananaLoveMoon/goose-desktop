'use strict';

/**
 * taskbar.js
 * 系统任务栏接管（仅 Windows 生效）。
 *
 * 设计思路（通用桌面增强产品的常规做法，与任何具体产品实现无关）：
 *   1. 先用 SHAppBarMessage(ABM_GETSTATE) 记录系统任务栏的原始 AppBar 状态，
 *      保证退出时能原样还原，不改变用户的既有习惯；
 *   2. 用 EnumWindows 找出所有 Shell_TrayWnd / Shell_SecondaryTrayWnd（含多显示器副任务栏），
 *      逐个 ShowWindow(SW_HIDE) 隐藏；
 *   3. 由常驻守护循环周期性复查，资源管理器把任务栏重新拉起时再次隐藏；
 *   4. 应用退出或关闭接管时，恢复显示并写回原始状态。
 *
 * 依赖约束：本项目坚持零运行时依赖，Electron 也没有内置 Win32 绑定，
 * 因此这里用一个常驻 PowerShell 子进程承载 Win32 调用（只启动一次，每 800ms 复查一次），
 * 恢复动作使用一次性 PowerShell 进程执行。
 *
 * 失败策略：非 Windows、PowerShell 不可用、Add-Type 被策略禁止等任何异常，
 * 都只记录状态并静默降级，绝不阻塞应用启动。
 */

const { spawn } = require('child_process');

const IS_WIN = process.platform === 'win32';

/** 当前守护进程与状态 */
let guard = null;
let originState = -1;           // ABM_GETSTATE 原始值，-1 表示未知
let started = false;
let lastError = null;
let hideRounds = 0;
let foreignHidden = false;      // 本次接管是否连带隐藏了第三方任务栏替换程序的窗口

/* ---------------------------------------------------------------- *
 * 承载 Win32 调用的 C# 片段
 * ---------------------------------------------------------------- */
const CS_SOURCE = `
using System;
using System.Runtime.InteropServices;
using System.Text;

public class GooseTaskbarNative {
  [StructLayout(LayoutKind.Sequential)]
  public struct APPBARDATA {
    public int cbSize;
    public IntPtr hWnd;
    public uint uCallbackMessage;
    public uint uEdge;
    public int left;
    public int top;
    public int right;
    public int bottom;
    public IntPtr lParam;
  }

  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

  [DllImport("shell32.dll")]
  public static extern IntPtr SHAppBarMessage(int dwMessage, ref APPBARDATA pData);

  private const int ABM_GETSTATE = 0x00000004;
  private const int ABM_SETSTATE = 0x0000000A;
  private const int SW_HIDE = 0;
  private const int SW_SHOW = 5;

  private static int _count = 0;
  private static bool _foreign = false;

  /** 是否处理"第三方任务栏替换程序"的窗口（如厂商预装的任务栏美化组件） */
  public static void SetForeign(bool value) { _foreign = value; }

  private static bool IsBarClass(string cls) {
    return cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd";
  }

  /**
   * 识别第三方任务栏替换程序的宿主窗口。
   *
   * 这类程序（厂商预装的桌面美化组件）自己不画系统任务栏，而是用独立进程铺一条
   * "看起来像 Windows 任务栏"的置顶窗，并把真正的 Shell_TrayWnd 藏起来。
   * 它的窗口层比普通置顶窗更高，我方 Dock 抢不到它上面，只能同样把它藏起来，
   * 否则用户永远只能看到它那条假任务栏。
   *
   * 只在类名/标题命中已知特征时处理，绝不做宽泛的 "taskbar" 模糊匹配，避免误伤其它软件。
   */
  private static bool IsForeignBar(string cls, string title) {
    string c = (cls ?? "").ToLowerInvariant();
    string t = (title ?? "").ToLowerInvariant();
    if (c.Contains("magictaskbar-ui")) return true;
    if (c.StartsWith("magictaskbar.")) return true;
    if (t == "magictopbar" || t == "magicdock") return true;
    return false;
  }

  private static bool HideCallback(IntPtr hWnd, IntPtr lParam) {
    StringBuilder sb = new StringBuilder(256);
    GetClassName(hWnd, sb, 256);
    string cls = sb.ToString();
    bool bar = IsBarClass(cls);
    bool foreign = false;
    if (!bar && _foreign) {
      StringBuilder tb = new StringBuilder(512);
      GetWindowText(hWnd, tb, 512);
      foreign = IsForeignBar(cls, tb.ToString());
    }
    if (bar || foreign) {
      if (!bar && !IsWindowVisible(hWnd)) return true; // 本来就没显示，不动它
      ShowWindow(hWnd, SW_HIDE);
      _count++;
    }
    return true;
  }

  private static bool ShowCallback(IntPtr hWnd, IntPtr lParam) {
    StringBuilder sb = new StringBuilder(256);
    GetClassName(hWnd, sb, 256);
    string cls = sb.ToString();
    bool bar = IsBarClass(cls);
    bool foreign = false;
    if (!bar && _foreign) {
      StringBuilder tb = new StringBuilder(512);
      GetWindowText(hWnd, tb, 512);
      foreign = IsForeignBar(cls, tb.ToString());
    }
    if (bar || foreign) {
      ShowWindow(hWnd, SW_SHOW);
      _count++;
    }
    return true;
  }

  public static int HideAllBars() {
    _count = 0;
    EnumWindows(HideCallback, IntPtr.Zero);
    return _count;
  }

  public static int ShowAllBars() {
    _count = 0;
    EnumWindows(ShowCallback, IntPtr.Zero);
    return _count;
  }

  public static bool AnyBarVisible() {
    IntPtr h = FindWindow("Shell_TrayWnd", null);
    if (h == IntPtr.Zero) return false;
    return IsWindowVisible(h);
  }

  public static int GetState() {
    APPBARDATA d = new APPBARDATA();
    d.cbSize = Marshal.SizeOf(typeof(APPBARDATA));
    return (int)SHAppBarMessage(ABM_GETSTATE, ref d);
  }

  public static void SetState(int s) {
    APPBARDATA d = new APPBARDATA();
    d.cbSize = Marshal.SizeOf(typeof(APPBARDATA));
    d.lParam = (IntPtr)s;
    SHAppBarMessage(ABM_SETSTATE, ref d);
  }
}
`;

/** 把 C# 源码转成 PowerShell 的 Add-Type 调用（单引号 here-string，避免变量展开） */
function addTypeBlock() {
  return `Add-Type -TypeDefinition @'\n${CS_SOURCE}\n'@`;
}

/**
 * 常驻守护脚本：记录原始状态，然后周期性隐藏任务栏。
 * 守护进程同时盯着父进程（Goose 主进程）的存活状态：父进程被强杀或崩溃时，
 * 它会在退出前把任务栏恢复回来，避免用户永久失去原生任务栏。
 * @param {string} stopFile 哨兵文件路径，出现即优雅退出
 * @param {number} parentPid 主进程 PID
 * @param {boolean} hideForeign 是否连同第三方任务栏替换程序的窗口一起隐藏
 */
function buildGuardScript(stopFile, parentPid, hideForeign) {
  return `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  ${addTypeBlock()}
} catch {
  Write-Output ('GOOSE_ERROR=' + $_.Exception.Message)
  exit 11
}
[GooseTaskbarNative]::SetForeign($${hideForeign ? 'true' : 'false'})
try {
  $origin = [GooseTaskbarNative]::GetState()
  Write-Output ('GOOSE_ORIGIN=' + $origin)
} catch {
  Write-Output ('GOOSE_ERROR=' + $_.Exception.Message)
}
$stopFile = '${stopFile.replace(/'/g, "''")}'
$parentPid = ${Number.isFinite(parentPid) && parentPid > 0 ? parentPid : 0}
$round = 0
while ($true) {
  if ($stopFile -ne '' -and (Test-Path -LiteralPath $stopFile)) { break }
  if ($parentPid -gt 0 -and -not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }
  $n = [GooseTaskbarNative]::HideAllBars()
  $round++
  if ($round % 20 -eq 1) { Write-Output ('GOOSE_ROUND=' + $round + ' bars=' + $n) }
  Start-Sleep -Milliseconds 800
}
try { $r = [GooseTaskbarNative]::ShowAllBars() } catch { $r = -1 }
if ($origin -ge 0) { try { [GooseTaskbarNative]::SetState($origin) } catch { } }
Write-Output ('GOOSE_STOP=1 restored=' + $r)
`;
}

/** 一次性恢复脚本：显示所有任务栏并写回原始 AppBar 状态 */
function buildRestoreScript(state, hideForeign) {
  const safeState = Number.isFinite(state) && state >= 0 ? state : -1;
  const setState = safeState >= 0
    ? `try { [GooseTaskbarNative]::SetState(${safeState}) } catch { }`
    : '';
  return `
$ErrorActionPreference = 'SilentlyContinue'
try {
  ${addTypeBlock()}
} catch {
  exit 11
}
[GooseTaskbarNative]::SetForeign($${hideForeign ? 'true' : 'false'})
try { $n = [GooseTaskbarNative]::ShowAllBars() } catch { $n = -1 }
${setState}
Write-Output ('GOOSE_RESTORED=' + $n)
`;
}

/** 把脚本编码成 -EncodedCommand 需要的 UTF-16LE Base64 */
function encodeCommand(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function spawnPowerShell(script, extraArgs) {
  const args = [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-WindowStyle', 'Hidden',
    '-EncodedCommand', encodeCommand(script)
  ];
  return spawn('powershell.exe', args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...(extraArgs || {})
  });
}

/** 判断 stderr 输出是否为 PowerShell 的 CLIXML 噪声（非真实错误） */
function isNoiseError(text) {
  if (!text) return true;
  const t = text.trim();
  if (!t) return true;
  if (t.startsWith('#< CLIXML')) return true;
  if (t.startsWith('<Objs')) return true;
  return false;
}

/** 一次性执行脚本，收集输出（带超时） */
function runOnce(script, timeoutMs) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawnPowerShell(script);
    } catch (err) {
      return resolve({ ok: false, error: err.message, out: '' });
    }
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      try { child.kill(); } catch (_) { /* ignore */ }
    }, timeoutMs || 15000);
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ ok: false, error: e.message, out });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, code, out, error: err.trim() || null });
    });
  });
}

/**
 * 启动任务栏接管。
 * @param {Object} options
 * @param {string} [options.stopFile] 用于通知守护进程退出的哨兵文件路径
 * @returns {Promise<{ok:boolean, reason?:string, originState?:number}>}
 */
async function start(options) {
  if (!IS_WIN) return { ok: false, reason: 'unsupported-platform' };
  if (started && guard && !guard.killed) return { ok: true, reused: true, originState };

  const stopFile = (options && options.stopFile) || '';
  const hideForeign = !!(options && options.hideForeign);
  started = true;
  lastError = null;
  foreignHidden = hideForeign;

  let child;
  try {
    child = spawnPowerShell(buildGuardScript(stopFile, process.pid, hideForeign));
  } catch (err) {
    started = false;
    lastError = err.message;
    console.error('[taskbar] 启动守护进程失败:', err.message);
    return { ok: false, reason: err.message };
  }

  guard = child;

  child.stdout.on('data', (d) => {
    const text = d.toString('utf8');
    for (const line of text.split(/\r?\n/)) {
      if (line.startsWith('GOOSE_ORIGIN=')) {
        const v = Number(line.slice('GOOSE_ORIGIN='.length));
        if (Number.isFinite(v)) originState = v;
        console.log('[taskbar] 原始 AppBar 状态:', originState);
      } else if (line.startsWith('GOOSE_ROUND=')) {
        hideRounds += 1;
      } else if (line.startsWith('GOOSE_ERROR=')) {
        lastError = line.slice('GOOSE_ERROR='.length);
        console.error('[taskbar] 原生调用失败:', lastError);
      }
    }
  });

  child.stderr.on('data', (d) => {
    const text = d.toString('utf8');
    if (!isNoiseError(text)) lastError = text.trim().split(/\r?\n/)[0];
  });

  child.on('error', (err) => {
    lastError = err.message;
    console.error('[taskbar] 守护进程错误:', err.message);
    guard = null;
    started = false;
  });

  child.on('exit', (code) => {
    if (code !== 0 && code !== null) {
      console.warn('[taskbar] 守护进程退出，code =', code);
    }
    guard = null;
  });

  // 首次隐藏立即执行一次，避免等待守护循环第一个周期
  const first = await runOnce(`
$ErrorActionPreference = 'SilentlyContinue'
try { ${addTypeBlock()} } catch { exit 11 }
[GooseTaskbarNative]::SetForeign($${hideForeign ? 'true' : 'false'})
try { $n = [GooseTaskbarNative]::HideAllBars() } catch { $n = -1 }
Write-Output ('GOOSE_HIDE=' + $n)
`, 12000);

  if (originState < 0) {
    const m = /GOOSE_ORIGIN=(-?\d+)/.exec(first.out);
    if (m) originState = Number(m[1]);
  }

  const okFirst = first.ok && /GOOSE_HIDE=[0-9]/.test(first.out);
  if (!okFirst) {
    lastError = lastError || first.error || '原生调用未返回预期结果';
    console.warn('[taskbar] 首轮隐藏未成功，守护进程继续重试:', lastError);
  }

  return { ok: true, originState, firstPass: okFirst, error: lastError };
}

/**
 * 停止接管并恢复系统任务栏。
 * @param {Object} [options]
 * @param {boolean} [options.restore=true] 是否恢复任务栏显示
 */
async function stop(options) {
  const restore = !options || options.restore !== false;

  if (guard) {
    try { guard.kill(); } catch (_) { /* ignore */ }
    guard = null;
  }
  started = false;

  if (!IS_WIN || !restore) return { ok: true, restored: false };

  const res = await runOnce(buildRestoreScript(originState, foreignHidden), 12000);
  const restored = /GOOSE_RESTORED=/.test(res.out);
  if (!restored) {
    console.warn('[taskbar] 恢复任务栏未返回预期结果:', res.error || res.out);
  }
  return { ok: restored, originState, output: res.out.trim() };
}

/**
 * 以"分离进程"方式恢复系统任务栏，用于应用退出阶段。
 *
 * 退出时主进程可能立刻被销毁，异步的 stop() 没机会跑完，用户就会永久失去原生任务栏。
 * 这里把恢复脚本交给一个独立、与父进程脱钩的 PowerShell 执行，主进程可以立即退出，
 * 恢复动作在后台继续完成。
 * @param {Object} [options]
 * @param {boolean} [options.restore=true] 是否恢复任务栏显示
 */
function stopDetached(options) {
  const restore = !options || options.restore !== false;

  if (guard) {
    try { guard.kill(); } catch (_) { /* 守护进程可能已退出 */ }
    guard = null;
  }
  started = false;

  if (!IS_WIN || !restore) return;

  try {
    const child = spawn('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy', 'Bypass',
      '-WindowStyle', 'Hidden',
      '-EncodedCommand', encodeCommand(buildRestoreScript(originState, foreignHidden))
    ], {
      detached: true,
      windowsHide: true,
      stdio: 'ignore'
    });
    child.unref();
  } catch (err) {
    console.error('[taskbar] 分离式恢复进程启动失败:', err.message);
  }
}

/** 当前接管状态（供 IPC / 设置面板展示） */
function status() {
  return {
    supported: IS_WIN,
    active: !!(guard && !guard.killed),
    originState,
    rounds: hideRounds,
    foreignHidden,
    error: lastError
  };
}

module.exports = {
  IS_WIN,
  start,
  stop,
  stopDetached,
  status
};
