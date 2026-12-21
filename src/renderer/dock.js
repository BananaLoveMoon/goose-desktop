'use strict';

/**
 * dock.js - 渲染层交互
 * 功能：渲染图标、悬停放大（邻近联动）、悬停名称提示、运行指示、右键菜单。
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
let hoverTimer = null;
let hideTimer = null;
let ctxTargetIndex = -1;

// ---------- 初始化 ----------
async function init() {
  settings = await window.goose.getSettings();
  applySettingsToDom(settings);
  pins = await window.goose.getPins();
  icons = await window.goose.getIcons(pins);
  render();

  window.goose.onRunningState((flags) => {
    runningFlags = flags;
    document.querySelectorAll('.dock-item').forEach((el, i) => {
      el.classList.toggle('running', !!flags[i]);
    });
  });

  window.goose.onSettingsChanged((s) => {
    settings = s;
    applySettingsToDom(s);
  });

  window.goose.onAutoHide(() => hideDock());

  // 默认示例：如果没有固定项，给几个内置示例（不会自动添加，仅提示）
  if (!pins.length) showEmptyHint();

  // 进入桌面时 Dock 从底部滑入
  dockEl.classList.add('entering');
  setTimeout(() => dockEl.classList.remove('entering'), 850);
}

function applySettingsToDom(s) {
  document.documentElement.style.setProperty('--icon-size', (s.iconSize || 46) + 'px');
  document.documentElement.style.setProperty('--dock-height', (s.dockHeight || 62) + 'px');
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

    const img = document.createElement('img');
    img.src = icons[i] || defaultIcon(pin);
    img.alt = pin.name || '';
    el.appendChild(img);

    const dot = document.createElement('span');
    dot.className = 'indicator';
    el.appendChild(dot);

    // 事件
    el.addEventListener('mouseenter', () => onItemEnter(i, el));
    el.addEventListener('mousemove', () => window.goose.cancelHide());
    el.addEventListener('mouseleave', () => onItemLeave(i));
    el.addEventListener('click', () => onItemClick(i));
    el.addEventListener('contextmenu', (e) => onContextMenu(e, i));

    itemsEl.appendChild(el);
  });
}

function defaultIcon(pin) {
  // 生成一个首字母 SVG dataURL 作为回退图标
  const letter = (pin.name || '?').trim().charAt(0).toUpperCase();
  const hue = Math.abs(hashString(pin.path || pin.name || '')) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">
    <rect width="64" height="64" rx="14" fill="hsl(${hue},55%,48%)"/>
    <text x="32" y="44" font-size="34" font-family="Segoe UI, sans-serif" fill="white" text-anchor="middle">${letter}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h << 5) - h + s.charCodeAt(i) | 0;
  return h;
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

// ---------- 点击启动 ----------
function onItemClick(index) {
  const pin = pins[index];
  if (!pin) return;
  hideTooltip();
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
  const pin = pins[ctxTargetIndex];
  ctxMenu.classList.add('hidden');
  if (!pin) return;

  if (action === 'open') {
    window.goose.launch(pin.path || pin.command || '');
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
