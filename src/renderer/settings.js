'use strict';

/**
 * settings.js
 * 设置面板渲染逻辑（v0.3.0 新增）。
 * 只通过 window.goose 暴露的 IPC 读写配置，所有改动防抖 200ms 后落盘并即时生效。
 */

const api = window.goose || {};
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

// ---------- 工具 ----------
const $ = (id) => document.getElementById(id);

let statusTimer = null;
function setStatus(text) {
  const el = $('status');
  if (!el) return;
  el.textContent = text;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { el.textContent = '已加载当前设置'; }, 2600);
}

// ---------- 主题 ----------
function applyTheme(mode, accentColor) {
  const resolved = mode === 'auto'
    ? (darkQuery.matches ? 'dark' : 'light')
    : (mode === 'light' ? 'light' : 'dark');
  document.documentElement.setAttribute('data-theme', resolved);
  if (accentColor) {
    document.documentElement.style.setProperty('--accent', accentColor);
  }
}
darkQuery.addEventListener('change', () => {
  if ((currentSetting('theme') || 'auto') === 'auto') {
    applyTheme('auto', currentSetting('accentColor'));
  }
});

// ---------- 当前设置快照 ----------
let settings = {};
function currentSetting(key) {
  return settings ? settings[key] : undefined;
}

// ---------- 落盘（防抖 200ms，同批合并） ----------
let pending = {};
let flushTimer = null;

function push(key, value) {
  pending[key] = value;
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 200);
}

async function flush() {
  if (!Object.keys(pending).length) return;
  const patch = pending;
  pending = {};
  try {
    if (api.setSettings) {
      const next = await api.setSettings(patch);
      if (next && typeof next === 'object') settings = { ...settings, ...next };
      setStatus('已保存：' + Object.keys(patch).join('、'));
    }
  } catch (err) {
    setStatus('保存失败：' + (err && err.message ? err.message : '未知错误'));
  }
}

// ---------- 数值控件读数 ----------
const READOUT = {
  dockHeight: (v) => `${v} px`,
  iconSize: (v) => `${v} px`,
  magnification: (v) => `${Number(v).toFixed(2)} ×`,
  opacity: (v) => Number(v).toFixed(2),
  hideDelay: (v) => `${v} ms`,
  tooltipDelay: (v) => `${v} ms`,
  accentColor: (v) => String(v).toUpperCase()
};

function syncReadout(key, value) {
  const out = $(key + 'Out');
  if (out && READOUT[key]) out.textContent = READOUT[key](value);
}

// ---------- 绑定 ----------
const RANGE_KEYS = ['dockHeight', 'iconSize', 'magnification', 'opacity', 'hideDelay', 'tooltipDelay'];
const CHECK_KEYS = ['autoHide', 'showRunningIndicator', 'badgeEnabled', 'launchAtStartup', 'takeoverTaskbar', 'hideForeignTaskbar'];
const SELECT_KEYS = ['position', 'theme', 'display'];
const COLOR_KEYS = ['accentColor'];

function bindControls() {
  RANGE_KEYS.forEach((key) => {
    const el = $(key);
    if (!el) return;
    el.addEventListener('input', () => {
      const value = Number(el.value);
      syncReadout(key, value);
      push(key, value);
    });
  });

  CHECK_KEYS.forEach((key) => {
    const el = $(key);
    if (!el) return;
    el.addEventListener('change', () => push(key, el.checked));
  });

  SELECT_KEYS.forEach((key) => {
    const el = $(key);
    if (!el) return;
    el.addEventListener('change', () => {
      push(key, el.value);
      if (key === 'theme') {
        // 主题切换后同步参数里的强调色，避免被默认变量覆盖
        applyTheme(el.value, $('accentColor') ? $('accentColor').value : settings.accentColor);
      }
    });
  });

  COLOR_KEYS.forEach((key) => {
    const el = $(key);
    if (!el) return;
    el.addEventListener('input', () => {
      syncReadout(key, el.value);
      document.documentElement.style.setProperty('--accent', el.value);
      push(key, el.value);
    });
  });
}

function fillUI(s) {
  RANGE_KEYS.concat(COLOR_KEYS).forEach((key) => {
    const el = $(key);
    if (!el || s[key] === undefined) return;
    el.value = s[key];
    syncReadout(key, s[key]);
  });

  CHECK_KEYS.forEach((key) => {
    const el = $(key);
    if (!el) return;
    el.checked = Boolean(s[key]);
  });

  SELECT_KEYS.forEach((key) => {
    const el = $(key);
    if (!el || s[key] === undefined) return;
    el.value = s[key];
    if (el.value !== s[key]) el.value = el.options[0] ? el.options[0].value : el.value;
  });
}

// ---------- 底部与规则按钮 ----------
function bindActions() {
  const openConfig = $('openConfigDir');
  if (openConfig) openConfig.addEventListener('click', () => {
    if (api.openConfigDir) api.openConfigDir();
    setStatus('已请求打开配置目录');
  });

  const openRules = $('openRulesDir');
  if (openRules) openRules.addEventListener('click', () => {
    if (api.openRulesDir) api.openRulesDir();
    setStatus('已请求打开规则目录');
  });

  const reload = $('reloadRules');
  if (reload) reload.addEventListener('click', () => {
    if (api.reloadRules) api.reloadRules();
    setStatus('规则重载请求已发送');
  });

  const restore = $('restoreDefaults');
  if (restore) restore.addEventListener('click', async () => {
    if (!window.confirm('将清除已保存的设置并恢复出厂默认值，固定项与规则文件不受影响。继续？')) return;
    try {
      const defaults = await api.restoreDefaults();
      settings = { ...(defaults || {}) };
      fillUI(settings);
      applyTheme(settings.theme || 'auto', settings.accentColor);
      setStatus('已恢复默认设置');
    } catch (err) {
      setStatus('恢复失败：' + (err && err.message ? err.message : '未知错误'));
    }
  });

  const close = $('closeBtn');
  if (close) close.addEventListener('click', () => window.close());
}

// ---------- 启动 ----------
async function init() {
  bindControls();
  bindActions();

  try {
    settings = (api.getSettings && await api.getSettings()) || {};
  } catch (_) {
    settings = {};
  }

  fillUI(settings);
  applyTheme(settings.theme || 'auto', settings.accentColor);

  const ver = $('version');
  if (ver) ver.textContent = 'v0.4.1';

  // 任务栏接管只在 Windows 提供；其它平台直接禁用该项，避免给出无效开关
  if (api.getTaskbarStatus) {
    try {
      const st = await api.getTaskbarStatus();
      const el = $('takeoverTaskbar');
      if (el && st && !st.supported) {
        el.checked = false;
        el.disabled = true;
        const row = el.closest('.row');
        if (row) row.classList.add('disabled');
        const hint = row ? row.querySelector('.hint') : null;
        if (hint) hint.textContent = '当前平台不支持任务栏接管';
      }
    } catch (_) { /* 状态查询失败不影响其它设置项 */ }
  }

  // 主进程广播设置变更（例如托盘或 Dock 菜单触发的修改）时只同步主题与强调色，
  // 不回填控件，避免打断用户正在拖动的滑块。
  if (api.onSettingsChanged) {
    api.onSettingsChanged((s) => {
      if (!s || typeof s !== 'object') return;
      settings = { ...settings, ...s };
      applyTheme(s.theme || 'auto', s.accentColor);
    });
  }

  // 关闭前把防抖中的改动立即落盘，避免最后一次调整丢失
  window.addEventListener('beforeunload', () => {
    if (Object.keys(pending).length) flush();
  });
}

init();
