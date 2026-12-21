'use strict';

/**
 * dock.js - 渲染层交互
 * 功能：渲染图标、悬停放大（邻近联动）、悬停名称提示、运行指示、未读角标、
 *       智能激活、回收站双态、右键菜单。
 * 全部原创实现。
 */

const $ = (sel) => document.querySelector(sel);

const itemsEl = $('#items');
const dockEl = $('#dock');
const tooltipEl = $('#tooltip');
const ctxMenu = $('#context-menu');

let pins = [];
let settings = {};
let icons = [];
let runningFlags = [];
let badges = [];
let recycleState = 'empty';
let hoverTimer = null;
let hideTimer = null;
let ctxTargetIndex = -1;

/* ---------- 内置矢量图标 ----------
 * 用规则表里的图标名作为键，渲染层自绘，避免依赖任何第三方图标资源。
 * 统一 24×24 视框、纯线条风格，颜色由 currentColor 决定。
 */
const BUILTIN_ICONS = {
  chrome: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="12" r="3.4" fill="currentColor"/><path d="M12 8.6h8.2M9.2 13.7 5.1 6.6M14.6 13.7 10.4 21" fill="none" stroke="currentColor" stroke-width="1.6"/>`,
  code: `<path d="M9 6 4 12l5 6M15 6l5 6-5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  weixin: `<ellipse cx="9.5" cy="9.6" rx="6" ry="4.8" fill="none" stroke="currentColor" stroke-width="1.6"/><ellipse cx="15" cy="14.4" rx="5.2" ry="4.1" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="7.6" cy="9" r=".95" fill="currentColor"/><circle cx="11.4" cy="9" r=".95" fill="currentColor"/><circle cx="13.6" cy="13.8" r=".85" fill="currentColor"/><circle cx="16.6" cy="13.8" r=".85" fill="currentColor"/>`,
  winword: `<path d="M6 3.5h8L19 8v12.5H6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 3.5V8h5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9 11.5l1.3 5 1.7-3.6 1.7 3.6 1.3-5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`,
  excel: `<path d="M6 3.5h8L19 8v12.5H6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 3.5V8h5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9.4 11.6l4.4 4.8M13.8 11.6l-4.4 4.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
  powerpnt: `<path d="M6 3.5h8L19 8v12.5H6z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M14 3.5V8h5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9.6 16.8v-5.2h2.3a1.6 1.6 0 0 1 0 3.2H9.6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
  olk: `<rect x="3.5" y="6" width="17" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m4.2 7.4 7.8 6 7.8-6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,
  notepad: `<rect x="5" y="3.5" width="14" height="17" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8.4 8.4h7.2M8.4 12h7.2M8.4 15.6h4.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
  explorer: `<path d="M3.5 8.2h6l1.6 2.2h9.4v8.1a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M3.5 8.2V6.4A1.4 1.4 0 0 1 4.9 5h4.2l1.4 1.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>`,
  'bin-empty': `<path d="M4.8 7h14.4M9.6 7V4.6h4.8V7M6.6 7l1 12.6a1.4 1.4 0 0 0 1.4 1.3h6a1.4 1.4 0 0 0 1.4-1.3L17.4 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  'bin-full': `<path d="M4.8 7h14.4M9.6 7V4.6h4.8V7M6.6 7l1 12.6a1.4 1.4 0 0 0 1.4 1.3h6a1.4 1.4 0 0 0 1.4-1.3L17.4 7" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.8 10.6v6.2M12 10.6v6.2M14.2 10.6v6.2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`
};

/** 把内置图标名转成可用的 dataURL */
function builtinIconUrl(name) {
  const inner = BUILTIN_ICONS[name];
  if (!inner) return '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 24 24" color="#dfe7f5">${inner}</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/**
 * 解析一个图标条目。
 * 主进程新版返回 { dataUrl, builtin }，旧版返回字符串，两种都要兼容。
 */
function resolveIcon(entry, pin) {
  if (typeof entry === 'string' && entry) return entry;
  if (entry && typeof entry === 'object') {
    if (entry.dataUrl) return entry.dataUrl;
    if (entry.builtin) {
      const url = builtinIconUrl(entry.builtin);
      if (url) return url;
    }
  }
  return defaultIcon(pin);
}

/** 判断一个固定项是否是回收站 */
function isRecycleBin(pin) {
  const text = `${pin && pin.name || ''} ${pin && pin.path || ''} ${pin && pin.matchProcess || ''}`.toLowerCase();
  return /recycle|回收站|bin/.test(text);
}

// ---------- 初始化 ----------
async function init() {
  settings = await window.goose.getSettings();
  applySettingsToDom(settings);
  pins = await window.goose.getPins();
  icons = await window.goose.getIcons(pins);
  render();
  await refreshRecycleState();

  window.goose.onRunningState((flags) => {
    runningFlags = flags;
    document.querySelectorAll('.dock-item').forEach((el, i) => {
      el.classList.toggle('running', !!flags[i]);
    });
  });

  if (window.goose.onBadgeState) {
    window.goose.onBadgeState((list) => {
      badges = Array.isArray(list) ? list : [];
      applyBadges();
    });
  }

  window.goose.onSettingsChanged((s) => {
    settings = s;
    applySettingsToDom(s);
  });

  window.goose.onAutoHide(() => hideDock());

  if (window.goose.onRulesReloaded) {
    window.goose.onRulesReloaded(async () => {
      icons = await window.goose.getIcons(pins);
      render();
    });
  }

  // 默认示例：如果没有固定项，给几个内置示例（不会自动添加，仅提示）
  if (!pins.length) showEmptyHint();

  // 进入桌面时 Dock 从底部滑入
  dockEl.classList.add('entering');
  setTimeout(() => dockEl.classList.remove('entering'), 850);

  // 回收站状态每 20 秒复查一次（主进程侧有 30 秒缓存，不会造成额外开销）
  setInterval(refreshRecycleState, 20000);
}

function applySettingsToDom(s) {
  const root = document.documentElement.style;
  root.setProperty('--icon-size', (s.iconSize || 46) + 'px');
  root.setProperty('--dock-height', (s.dockHeight || 62) + 'px');
  root.setProperty('--accent-color', s.accentColor || '#7fb2ff');
  window.__magnification = s.magnification || 1.35;
  window.__tooltipDelay = s.tooltipDelay || 500;
  window.__hideDelay = s.hideDelay || 400;
  window.__autoHide = !!s.autoHide;
}

function showEmptyHint() {
  const tip = document.createElement('div');
  tip.style.cssText = 'color:#aaa;font-size:12px;padding:0 8px;white-space:nowrap;';
  tip.textContent = '右键托盘图标可打开配置目录，编辑 pins.json 添加程序';
  itemsEl.appendChild(tip);
}

// ---------- 渲染图标 ----------
function render() {
  itemsEl.innerHTML = '';
  pins.forEach((pin, i) => {
    const el = document.createElement('div');
    el.className = 'dock-item' + (runningFlags[i] ? ' running' : '');
    el.dataset.index = String(i);
    el.dataset.pinId = pin.id || pin.name || String(i);

    const img = document.createElement('img');
    img.src = resolveIcon(icons[i], pin);
    img.alt = pin.name || '';
    img.draggable = false;
    el.appendChild(img);

    // 运行指示点
    const dot = document.createElement('span');
    dot.className = 'indicator';
    el.appendChild(dot);

    // 未读角标（默认隐藏，由 applyBadges 控制显隐）
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.setAttribute('aria-hidden', 'true');
    el.appendChild(badge);

    // 事件
    el.addEventListener('mouseenter', () => onItemEnter(i, el));
    el.addEventListener('mousemove', () => window.goose.cancelHide());
    el.addEventListener('mouseleave', () => onItemLeave(i));
    el.addEventListener('click', () => onItemClick(i));
    el.addEventListener('contextmenu', (e) => onContextMenu(e, i));

    itemsEl.appendChild(el);
  });

  applyBadges();
}

function defaultIcon(pin) {
  // 生成一个首字母 SVG dataURL 作为回退图标
  const letter = (pin.name || '?').trim().charAt(0).toUpperCase() || '?';
  const hue = Math.abs(hashString(pin.path || pin.name || '')) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
    <rect width="64" height="64" rx="14" fill="hsl(${hue},55%,48%)"/>
    <text x="32" y="44" font-size="34" font-family="Segoe UI, sans-serif" fill="white" text-anchor="middle">${escapeXml(letter)}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function escapeXml(text) {
  return String(text).replace(/[<>&"']/g, (c) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
  }[c]));
}

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h << 5) - h + s.charCodeAt(i) | 0;
  return h;
}

// ---------- 未读角标 ----------
/** 把主进程推送的角标状态映射到对应图标 */
function applyBadges() {
  const list = badges.filter((item) => item && item.active);

  document.querySelectorAll('.dock-item').forEach((el) => {
    const index = Number(el.dataset.index);
    const pin = pins[index];
    const badge = el.querySelector('.badge');
    if (!pin || !badge) return;

    // 固定项的进程名（可能为空），用于与规则里的 processes 求交集
    const proc = String(pin.matchProcess || '').trim().toLowerCase().replace(/\.exe$/i, '');
    const ownKeys = [proc, String(pin.id || '').toLowerCase(), String(pin.name || '').toLowerCase()]
      .filter(Boolean);

    const record = list.find((item) => {
      const ruleId = String(item.id || '').toLowerCase();
      if (ownKeys.indexOf(ruleId) !== -1) return true;
      const procs = Array.isArray(item.processes)
        ? item.processes.map((p) => String(p).trim().toLowerCase().replace(/\.exe$/i, ''))
        : [];
      return !!proc && procs.indexOf(proc) !== -1;
    });
    const enabled = settings.badgeEnabled !== false;

    if (!record || !enabled) {
      el.classList.remove('is-badged');
      badge.textContent = '';
      badge.removeAttribute('title');
      badge.setAttribute('aria-hidden', 'true');
      return;
    }

    el.classList.add('is-badged');
    const count = Number(record.count) || 0;
    // 数量 > 99 显示 99+；数量为 0 时只显示一个小圆点
    badge.textContent = count > 99 ? '99+' : (count > 0 ? String(count) : '');
    if (record.label) badge.title = record.label;
    badge.setAttribute('aria-hidden', 'false');
  });
}

// ---------- 回收站双态 ----------
async function refreshRecycleState() {
  if (!window.goose.getRecycleState) return;
  try {
    const state = await window.goose.getRecycleState();
    if (state === recycleState) return;
    recycleState = state;
  } catch (_) {
    return;
  }

  pins.forEach((pin, i) => {
    if (!isRecycleBin(pin)) return;
    const el = itemsEl.querySelector(`.dock-item[data-index="${i}"] img`);
    if (el) el.src = builtinIconUrl(recycleState === 'full' ? 'bin-full' : 'bin-empty');
  });
}

// ---------- 悬停放大（邻近联动） ----------
function onItemEnter(index, el) {
  window.goose.cancelHide();
  showDock();
  magnify(index);
  scheduleTooltip(index, el);
}

function onItemLeave(index) {
  resetMagnify();
  hideTooltip();
  if (window.__autoHide) {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => window.goose.scheduleHide(), window.__hideDelay);
  }
}

function magnify(center) {
  const mag = window.__magnification || 1.35;
  const els = [...document.querySelectorAll('.dock-item')];
  els.forEach((e, i) => {
    const dist = Math.abs(i - center);
    let scale = 1;
    if (dist === 0) scale = mag;
    else if (dist === 1) scale = 1 + (mag - 1) * 0.45;
    else if (dist === 2) scale = 1 + (mag - 1) * 0.15;
    e.style.transform = `scale(${scale.toFixed(3)})`;
    e.style.marginLeft = dist === 0 ? '6px' : '0px';
    e.style.marginRight = dist === 0 ? '6px' : '0px';
  });
}

function resetMagnify() {
  document.querySelectorAll('.dock-item').forEach((e) => {
    e.style.transform = 'scale(1)';
    e.style.marginLeft = '0px';
    e.style.marginRight = '0px';
  });
}

// ---------- 名称提示（核心功能：悬停显示程序名称） ----------
function scheduleTooltip(index, el) {
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => {
    const pin = pins[index];
    if (!pin) return;
    const rect = el.getBoundingClientRect();
    const name = pin.name || '未命名';
    tooltipEl.textContent = name;
    tooltipEl.style.left = (rect.left + rect.width / 2) + 'px';
    tooltipEl.style.top = (rect.top - 10) + 'px';
    tooltipEl.classList.add('show');
  }, window.__tooltipDelay || 500);
}

function hideTooltip() {
  clearTimeout(hoverTimer);
  tooltipEl.classList.remove('show');
}

// ---------- 自动隐藏 ----------
function showDock() {
  dockEl.classList.remove('hidden');
}
function hideDock() {
  hideTooltip();
  resetMagnify();
  dockEl.classList.add('hidden');
}

// ---------- 点击：智能激活 ----------
async function onItemClick(index) {
  const pin = pins[index];
  if (!pin) return;
  hideTooltip();

  // 回收站只有一个虚拟路径时，直接走启动
  if (window.goose.activate) {
    const result = await window.goose.activate(pin);
    if (result && result.ok) return;
    if (result && result.error) console.warn('[dock] 激活失败:', result.error);
    return;
  }
  window.goose.launch(pin.path || pin.command || '');
}

// ---------- 右键菜单 ----------
function onContextMenu(e, index) {
  e.preventDefault();
  ctxTargetIndex = index;
  ctxMenu.classList.remove('hidden');
  const x = Math.min(e.clientX, window.innerWidth - 170);
  const y = Math.min(e.clientY, window.innerHeight - 160);
  ctxMenu.style.left = x + 'px';
  ctxMenu.style.top = y + 'px';
}

document.addEventListener('click', (e) => {
  if (!ctxMenu.contains(e.target)) ctxMenu.classList.add('hidden');
});

ctxMenu.addEventListener('click', async (e) => {
  const item = e.target.closest('.menu-item');
  if (!item) return;
  const action = item.dataset.action;
  ctxMenu.classList.add('hidden');

  if (action === 'settings') {
    window.goose.openSettings();
    return;
  }
  if (action === 'reload-rules') {
    window.goose.reloadRules();
    return;
  }

  const pin = pins[ctxTargetIndex];
  if (!pin) return;

  if (action === 'open') {
    window.goose.activate ? window.goose.activate(pin) : window.goose.launch(pin.path || pin.command || '');
  } else if (action === 'properties') {
    window.goose.openConfigDir();
  } else if (action === 'remove') {
    pins.splice(ctxTargetIndex, 1);
    await window.goose.setPins(pins);
    icons = await window.goose.getIcons(pins);
    render();
  }
});

// 鼠标在 Dock 区域移动时取消隐藏
dockEl.addEventListener('mouseenter', () => window.goose.cancelHide());
dockEl.addEventListener('mouseleave', () => {
  if (window.__autoHide) window.goose.scheduleHide();
});

init();
