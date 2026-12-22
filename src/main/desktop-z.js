/**
 * 桌面层窗口的 z 序归位。
 *
 * 桌面层是"替代系统壁纸"的全屏窗口，它必须待在所有应用窗口之下、但在真正的
 * 桌面壁纸窗口(Progman)之上。BrowserWindow 的 alwaysOnTop=false 只保证"不是置顶窗"，
 * 并不保证它沉到已经打开的应用窗口之下——实测只要它显示过一次，之后打开的资源管理器、
 * 浏览器就全被这层吃掉：用户看不到、点不到，整个屏幕只剩壁纸和图标。
 *
 * 系统没有"置底但仍可交互"的直接 API，只能用 SetWindowPos 把窗口插到 Progman 之后。
 * Progman 是所有窗口的最底层，插在它上面就是贴着壁纸、压在所有应用之下。
 *
 * 这里按窗口句柄操作（不按标题找窗口），避免中文标题在不同代码页下匹配不到。
 */
const { spawn } = require('child_process');

const PS_TEMPLATE = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class GooseZOrder {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
  [DllImport("user32.dll")]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter,
    int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);
}
"@
$desktop = [IntPtr]::new(__HWND__)
if ($desktop -eq [IntPtr]::Zero) { Write-Output 'GOOSE_Z=NOHWND'; exit 0 }
if (-not [GooseZOrder]::IsWindowVisible($desktop)) { Write-Output 'GOOSE_Z=HIDDEN'; exit 0 }
$progman = [GooseZOrder]::FindWindow('Progman', $null)
if ($progman -eq [IntPtr]::Zero) { Write-Output 'GOOSE_Z=NOPROGMAN'; exit 0 }
$ok = [GooseZOrder]::SetWindowPos($desktop, $progman, 0, 0, 0, 0, 0x13)
Write-Output ('GOOSE_Z=' + $(if ($ok) { 'OK' } else { 'FAIL' }))
`;

/**
 * 把桌面层压到所有应用窗口之下（贴着 Progman）。
 * @param {number} hwnd 桌面层窗口的原生句柄（十进制）
 * @returns {Promise<string>} 执行结果标记
 */
function sinkDesktopBelowApps(hwnd) {
  const h = Number(hwnd) || 0;
  if (!h) return Promise.resolve('NO_HWND');
  const ps = PS_TEMPLATE.replace('__HWND__', String(h));
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy', 'Bypass',
        '-WindowStyle', 'Hidden',
        '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')
      ], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (err) {
      return resolve('SPAWN_FAIL:' + err.message);
    }
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    const timer = setTimeout(() => {
      try { child.kill(); } catch (_) { /* 忽略 */ }
      resolve('TIMEOUT');
    }, 8000);
    child.on('close', () => {
      clearTimeout(timer);
      const m = /GOOSE_Z=(\S+)/.exec(out);
      resolve(m ? m[1] : 'NO_OUTPUT');
    });
    child.on('error', (err) => { clearTimeout(timer); resolve('ERROR:' + err.message); });
  });
}

module.exports = { sinkDesktopBelowApps };
