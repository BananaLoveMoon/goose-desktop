'use strict';

/**
 * desktop.js - 原创桌面层交互
 * 壁纸粒子、时钟、桌面图标（双击启动）、小组件、右键菜单、进入/退出动画。
 * 全部代码与视觉资源均为原创，不引用任何商业桌面软件素材。
 */

const api = window.goose;
const $ = (s) => document.querySelector(s);

const body = $('#body');
const iconGrid = $('#iconGrid');
const quickList = $('#quickList');
const ctx = $('#ctx');
const aboutModal = $('#aboutModal');

let pins = [];
let icons = [];
let items = [];
let leaving = false;
let lastLaunchAt = 0;

// ---------- 原创内置图标 ----------
function svgIcon(kind) {
  const base = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#dce8ff"/><stop offset="100%" stop-color="#8ea9dd"/>
    </linearGradient></defs>${inner}</svg>`;
  const shapes = {
    pc: '<rect x="7" y="9" width="50" height="34" rx="4" fill="url(#g)"/><rect x="12" y="14" width="40" height="24" rx="2" fill="#26365c"/><path d="M24 48h16l3 7H21z" fill="#a9c0ea"/>',
    folder: '<path d="M7 18a4 4 0 0 1 4-4h14l5 6h23a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4z" fill="url(#g)"/><path d="M7 26h50v22a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4z" fill="#ffd98a"/>',
    bin: '<rect x="16" y="16" width="32" height="40" rx="4" fill="url(#g)"/><path d="M13 15h38v5H13z" fill="#dce8ff"/><path d="M26 25v22M32 25v22M38 25v22" stroke="#26365c" stroke-width="2.4" stroke-linecap="round"/>',
    net: '<circle cx="32" cy="32" r="23" fill="url(#g)"/><path d="M9 32h46M32 9c9 8 9 38 0 46M32 9c-9 8-9 38 0 46" fill="none" stroke="#26365c" stroke-width="2"/>' 
  };
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(base(shapes[kind] || shapes.folder));
}

function fallbackIcon(name) {
  const letter = (name || '?').trim().charAt(0).toUpperCase();
  let h = 0;
  for (let i = 0; i < (name || '').length; i++) h = (h << 5) - h + name.charCodeAt(i) | 0;
  const hue = Math.abs(h) % 360;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="14" fill="hsl(${hue},48%,52%)"/><text x="32" y="44" font-size="32" font-family="Segoe UI" fill="white" text-anchor="middle">${letter}</text></svg>`
  );
}

const BUILTINS = [
  { name: '此电脑', path: 'shell:MyComputerFolder', icon: svgIcon('pc'), builtin: true },
  { name: '文档', path: 'shell:Personal', icon: svgIcon('folder'), builtin: true },
  { name: '回收站', path: 'shell:RecycleBinFolder', icon: svgIcon('bin'), builtin: true },
  { name: '网络', path: 'shell:NetworkPlacesFolder', icon: svgIcon('net'), builtin: true }
];

/**
 * 解析主进程返回的图标条目。
 * v0.3.0 起主进程返回 { dataUrl, builtin } 结构，旧版本返回纯 dataURL 字符串，
 * 这里统一兼容；都拿不到时返回空串，由调用方回退到内置矢量图标。
 */
function resolveIcon(entry) {
  if (typeof entry === 'string') return entry || '';
  if (entry && typeof entry === 'object' && entry.dataUrl) return entry.dataUrl;
  return '';
}

// ---------- 主题（明 / 暗 / 跟随系统） ----------
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme(mode) {
  const resolved = mode === 'auto'
    ? (darkQuery.matches ? 'dark' : 'light')
    : (mode === 'light' ? 'light' : 'dark');
  document.documentElement.setAttribute('data-theme', resolved);
}

darkQuery.addEventListener('change', () => {
  if ((window.__themeMode || 'auto') === 'auto') applyTheme('auto');
});

// ---------- 时钟 ----------
const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
function updateClock() {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const dateStr = `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
  const weekStr = WEEK[d.getDay()];
  $('#clock').textContent = `${hh}:${mm}`;
  $('#date').textContent = `${dateStr} · ${weekStr}`;
  $('#bigTime').textContent = `${hh}:${mm}`;
  $('#bigDate').textContent = `${dateStr} · ${weekStr}`;
  const h = d.getHours();
  $('#greet').textContent = h < 6 ? '夜深了，注意休息' : h < 11 ? '早上好，开始新的一天' : h < 14 ? '中午好，稍作休整' : h < 18 ? '下午好，继续前行' : h < 23 ? '晚上好，辛苦了' : '夜深了，注意休息';
}

// ---------- 桌面图标 ----------
function renderIcons() {
  iconGrid.innerHTML = '';
  items.forEach((item, i) => {
    const el = document.createElement('div');
    el.className = 'icon';
    el.style.animationDelay = (0.25 + i * 0.045) + 's';
    el.dataset.index = String(i);
    const img = document.createElement('img');
    img.src = resolveIcon(icons[i]) || item.icon || fallbackIcon(item.name);
    img.alt = '';
    const label = document.createElement('span');
    label.textContent = item.name || '未命名';
    el.appendChild(img);
    el.appendChild(label);

    el.addEventListener('click', () => {
      document.querySelectorAll('.icon.selected').forEach(n => n.classList.remove('selected'));
      el.classList.add('selected');
    });
    el.addEventListener('dblclick', () => launchItem(i));
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      showMenu(e.clientX, e.clientY);
    });
    iconGrid.appendChild(el);
  });
}

function launchItem(i) {
  const item = items[i];
  if (!item) return;
  const target = item.path || item.command || '';
  if (!target) return;
  if (api && api.launch) api.launch(target);
  // 启动后不再隐藏桌面层：桌面层本身不是置顶窗口，被新开的资源管理器 / 浏览器
  // 自然盖住即可，关掉前台窗口后图标仍在原位。隐藏后再恢复会打断"桌面常驻"的观感。
  const now = Date.now();
  if (now - lastLaunchAt < 400) return;
  lastLaunchAt = now;
  body.classList.add('launching');
  setTimeout(() => body.classList.remove('launching'), 420);
}

function renderQuick() {
  if (!pins.length) {
    quickList.innerHTML = '<div class="quick-empty">暂无固定程序。<br>运行 <b>npm run import:taskbar</b> 可从 Windows 任务栏导入。</div>';
    return;
  }
  quickList.innerHTML = '';
  pins.slice(0, 6).forEach((p) => {
    // 去重后 pins 在 items 中的位置会前移，必须按对象引用回查真实索引，
    // 否则快捷面板会拿到错位的图标、点击后启动错的程序。
    const idx = items.indexOf(p);
    if (idx < 0) return;
    const el = document.createElement('div');
    el.className = 'quick-item';
    const img = document.createElement('img');
    img.src = resolveIcon(icons[idx]) || fallbackIcon(p.name);
    const span = document.createElement('span');
    span.textContent = p.name || '未命名';
    el.appendChild(img);
    el.appendChild(span);
    el.addEventListener('click', () => launchItem(idx));
    quickList.appendChild(el);
  });
}

// ---------- 右键菜单 ----------
function showMenu(x, y) {
  ctx.classList.remove('hidden');
  ctx.style.left = Math.min(x, window.innerWidth - 210) + 'px';
  ctx.style.top = Math.min(y, window.innerHeight - 240) + 'px';
}
function hideMenu() { ctx.classList.add('hidden'); }

document.addEventListener('click', (e) => { if (!ctx.contains(e.target)) hideMenu(); });
document.addEventListener('contextmenu', (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY); });

ctx.addEventListener('click', (e) => {
  const mi = e.target.closest('.menu-item');
  if (!mi) return;
  hideMenu();
  const action = mi.dataset.action;
  if (action === 'refresh') { renderIcons(); renderQuick(); }
  else if (action === 'replay' && api) api.replayIntro();
  else if (action === 'config' && api) api.openConfigDir();
  else if (action === 'settings' && api) api.openSettings();
  else if (action === 'reload-rules' && api) api.reloadRules();
  else if (action === 'about') aboutModal.classList.remove('hidden');
  else if (action === 'back') goBack();
  else if (action === 'quit' && api) api.quit();
});

$('#aboutClose').addEventListener('click', () => aboutModal.classList.add('hidden'));
aboutModal.addEventListener('click', (e) => { if (e.target === aboutModal) aboutModal.classList.add('hidden'); });

function goBack() {
  if (leaving) return;
  leaving = true;
  body.classList.add('leaving');
  setTimeout(() => { if (api && api.hideDesktop) api.hideDesktop(); }, 400);
}

$('#backBtn').addEventListener('click', goBack);
$('#replayBtn').addEventListener('click', () => { if (api) api.replayIntro(); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!aboutModal.classList.contains('hidden')) { aboutModal.classList.add('hidden'); return; }
  if (!ctx.classList.contains('hidden')) { hideMenu(); return; }
  // Esc 不再隐藏整个桌面层：桌面一旦隐起来，用户只能靠托盘或再次双击图标找回，
  // 很容易被误当成"程序没反应"。返回 Windows 桌面仍可通过右上角返回按钮与右键菜单触发。
  if (document.activeElement && typeof document.activeElement.blur === 'function') {
    document.activeElement.blur();
  }
});

// ---------- 壁纸飘羽 ----------
function initDrift() {
  const canvas = $('#drift');
  const c = canvas.getContext('2d');
  let W = 0, H = 0, ps = [];
  function resize() {
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = W; canvas.height = H;
  }
  function make() {
    ps = Array.from({ length: 18 }, (_, i) => ({
      x: Math.random() * W,
      y: Math.random() * H,
      size: 7 + Math.random() * 12,
      a: 0.05 + Math.random() * 0.12,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.006,
      fall: 0.12 + Math.random() * 0.3,
      seed: Math.random() * 100,
      color: i % 3 === 0 ? '#ffd98a' : '#dce8ff'
    }));
  }
  function draw(p) {
    c.save(); c.translate(p.x, p.y); c.rotate(p.angle); c.scale(p.size, p.size);
    c.globalAlpha = p.a;
    c.beginPath();
    c.moveTo(0, -1);
    c.bezierCurveTo(.58, -.62, .6, .36, 0, 1);
    c.bezierCurveTo(-.6, .36, -.58, -.62, 0, -1);
    c.closePath(); c.fillStyle = p.color; c.fill();
    c.beginPath(); c.moveTo(0, -.92); c.lineTo(0, .94);
    c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = .035; c.stroke();
    c.restore();
  }
  function loop(t) {
    c.clearRect(0, 0, W, H);
    for (const p of ps) {
      p.y += p.fall; p.angle += p.spin;
      p.x += Math.sin(t / 2600 + p.seed) * 0.22;
      if (p.y > H + 30) { p.y = -30; p.x = Math.random() * W; }
      draw(p);
    }
    requestAnimationFrame(loop);
  }
  resize(); make(); requestAnimationFrame(loop);
  window.addEventListener('resize', () => { resize(); make(); });
}

// ---------- 初始化 ----------
async function init() {
  updateClock();
  setInterval(updateClock, 1000);
  initDrift();

  // 主题：读取当前设置并在设置变更时实时跟随
  try {
    const current = (api && api.getSettings && await api.getSettings()) || {};
    window.__themeMode = current.theme || 'auto';
  } catch (_) {
    window.__themeMode = 'auto';
  }
  applyTheme(window.__themeMode);

  if (api && api.onSettingsChanged) {
    api.onSettingsChanged((s) => {
      window.__themeMode = (s && s.theme) || 'auto';
      applyTheme(window.__themeMode);
    });
  }

  try {
    pins = (api && await api.getPins()) || [];
  } catch (_) { pins = []; }
  // 内置项与用户固定项会重合：默认固定项里同样有"此电脑 / 文档 / 回收站"，
  // 直接拼接会让桌面上出现两个"此电脑"、两个"文档"（用户实测截图里的第一眼问题）。
  // 按目标路径去重，内置项优先，保留下来的顺序不变。
  const dedupeKey = (it) => String(it.path || it.command || it.name || '').toLowerCase();
  const seenKey = new Set();
  items = [];
  for (const it of [...BUILTINS, ...pins]) {
    const k = dedupeKey(it);
    if (k && seenKey.has(k)) continue;
    if (k) seenKey.add(k);
    items.push(it);
  }

  try {
    icons = (api && await api.getIcons(items)) || [];
  } catch (_) { icons = []; }

  renderIcons();
  renderQuick();

  try {
    const info = api && await api.getSysInfo();
    if (info) {
      $('#sysPlatform').textContent = info.platform || '-';
      $('#sysArch').textContent = info.arch || '-';
      $('#sysRuntime').textContent = info.runtime || '-';
    }
  } catch (_) { /* 忽略 */ }

  if (api && api.onDesktopReveal) {
    api.onDesktopReveal(() => {
      body.classList.remove('pre-reveal', 'leaving');
      leaving = false;
      body.classList.add('revealed');
    });
  }

  // 离场动画是会"停在那儿"的：leaveOut 用 forwards 把 body 的 opacity 停在 0 附近。
  // 一旦桌面层被隐藏后又重新显示（切回桌面、托盘唤回），没有新的 reveal 事件时
  // 这层就永远停在近乎全透明状态 —— 用户看到的就是"桌面一片空白、图标点不到"。
  // 这里补一条自愈：窗口重新可见时无条件退出离场态。
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && leaving) {
      leaving = false;
      body.classList.remove('leaving');
      body.classList.add('revealed');
    }
  });
  window.addEventListener('focus', () => {
    if (leaving) {
      leaving = false;
      body.classList.remove('leaving');
      body.classList.add('revealed');
    }
  });
  // 第三道自愈：有的场景窗口既没隐藏也没拿到焦点（例如被别的应用持续盖着），
  // 上面两个事件都不会来，桌面就停在 leaveOut 的半透明帧上。这里加一条定时检查，
  // 窗口可见却还在离场态就强制复位，保证用户看到的永远是可点的桌面。
  setInterval(() => {
    if (!leaving) return;
    if (document.visibilityState !== 'visible') return;
    if (document.hidden) return;
    leaving = false;
    body.classList.remove('leaving');
    body.classList.add('revealed');
  }, 1000);
}

init();
