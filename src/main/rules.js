'use strict';

/**
 * rules.js
 * 规则配置中心：负责加载 / 合并 / 缓存三份规则 JSON，并向主进程其它模块提供只读视图。
 *
 * 数据来源（优先级由低到高）：
 *   1. 项目内置默认：<项目根>/config/rules/*.json
 *   2. 用户覆盖配置：<userData>/rules/*.json
 *
 * 合并策略：
 *   - 普通对象：递归深合并，用户值覆盖内置同名键；
 *   - 数组：元素带 id 字段时按 id 合并（同 id 覆盖、新 id 追加）；
 *     元素不带 id 时整体以用户配置为准。
 *
 * 全部使用 Node 内置 fs，不引入任何第三方依赖。
 * 任一文件解析失败只记录日志并回退内置默认，绝不抛出异常阻断应用启动。
 */

const fs = require('fs');
const path = require('path');
const store = require('./store');

// 三份规则文件的文件名（缓存键 -> 文件名）
const FILES = {
  aliases: 'icon-aliases.json',
  attention: 'attention-rules.json',
  activation: 'activation-rules.json'
};

// 兜底默认值：文件全部缺失或损坏时，应用仍能安全运行
const FALLBACK = {
  aliases: { version: 1, aliases: {}, stateIcons: {} },
  attention: { version: 1, enabled: true, pollIntervalMs: 2500, rules: [] },
  activation: {
    version: 1,
    defaults: { suppressDuplicateLaunch: true, activateExisting: true, waitForWindowMs: 1500 },
    rules: []
  }
};

// 合并结果缓存；reloadRules() 时清空
let cache = null;

// ---------- 基础工具 ----------

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function clone(value) {
  if (value === undefined || value === null) return value;
  try {
    return structuredClone(value);
  } catch (_) {
    return JSON.parse(JSON.stringify(value));
  }
}

function asList(value) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null || value === '') return [];
  return [value];
}

/** 归一化进程名：小写、去掉 .exe 后缀与首尾空白 */
function normProcName(value) {
  return String(value || '').trim().toLowerCase().replace(/\.exe$/i, '');
}

// ---------- 路径 ----------

/** 项目内置规则目录 */
function builtinDir() {
  return path.join(__dirname, '..', '..', 'config', 'rules');
}

/** 用户规则目录（首次调用会自动创建） */
function userDir() {
  try {
    return store.rulesDir();
  } catch (_) {
    return builtinDir();
  }
}

// ---------- 读取与合并 ----------

/**
 * 读取单个规则文件；不存在或解析失败返回 null（由调用方回退默认值）。
 */
function readRuleFile(dir, fileName) {
  const file = path.join(dir, fileName);
  try {
    if (!fs.existsSync(file)) return null;
    // 去掉可能存在的 UTF-8 BOM，避免 JSON.parse 报错
    const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    const data = JSON.parse(raw);
    return isPlainObject(data) ? data : null;
  } catch (err) {
    console.error('[rules] 规则文件解析失败，已回退内置默认:', file, err.message);
    return null;
  }
}

/** 数组是否"按 id 合并"的形态 */
function hasIdField(list) {
  return Array.isArray(list) && list.some((item) => isPlainObject(item) && item.id);
}

/** 按 id 合并数组：同 id 深合并并保持原顺序，新 id 追加到尾部 */
function mergeById(baseList, overrideList) {
  const out = Array.isArray(clone(baseList)) ? clone(baseList) : [];
  const index = new Map();
  out.forEach((item, i) => {
    if (isPlainObject(item) && item.id !== undefined && item.id !== null) index.set(String(item.id), i);
  });
  for (const item of overrideList) {
    const id = isPlainObject(item) && item.id !== undefined && item.id !== null ? String(item.id) : null;
    if (id !== null && index.has(id)) {
      out[index.get(id)] = mergeValue(out[index.get(id)], item);
    } else {
      out.push(clone(item));
    }
  }
  return out;
}

/** 通用合并：override 优先，对象递归、数组按 id 合并、其余整体替换 */
function mergeValue(base, override) {
  if (override === undefined || override === null) return clone(base);
  if (Array.isArray(base) && Array.isArray(override)) {
    return hasIdField(base) || hasIdField(override) ? mergeById(base, override) : clone(override);
  }
  if (isPlainObject(base) && isPlainObject(override)) {
    const out = clone(base);
    for (const key of Object.keys(override)) {
      out[key] = mergeValue(base[key], override[key]);
    }
    return out;
  }
  return clone(override);
}

/**
 * 加载并合并全部规则（带缓存）。
 * @returns {{aliases: Object, attention: Object, activation: Object}}
 */
function loadRules() {
  if (cache) return cache;
  const result = {};
  for (const key of Object.keys(FILES)) {
    const fileName = FILES[key];
    const base = readRuleFile(builtinDir(), fileName) || clone(FALLBACK[key]);
    const override = readRuleFile(userDir(), fileName);
    result[key] = override ? mergeValue(base, override) : clone(base);
  }
  cache = result;
  return cache;
}

/** 清空缓存并重新加载（托盘 / 设置面板「重载规则」调用） */
function reloadRules() {
  cache = null;
  return loadRules();
}

/**
 * 首次运行时把内置规则模板落地到用户规则目录（只补缺失文件，不覆盖用户已有修改）。
 * 目的是让"打开规则目录"能看到可编辑的模板，同时保证升级后用户自定义不被冲掉。
 */
function syncUserRulesTemplate() {
  const target = userDir();
  if (target === builtinDir()) return;
  for (const key of Object.keys(FILES)) {
    const fileName = FILES[key];
    const src = path.join(builtinDir(), fileName);
    const dst = path.join(target, fileName);
    try {
      if (fs.existsSync(dst)) continue;
      if (!fs.existsSync(src)) continue;
      fs.copyFileSync(src, dst);
    } catch (err) {
      console.error('[rules] 规则模板落地失败:', dst, err.message);
    }
  }
}

// ---------- 对外视图 ----------

/** 图标别名表：{ 内置图标名: [别名...] } */
function getAliases() {
  const cfg = loadRules().aliases || {};
  return isPlainObject(cfg.aliases) ? cfg.aliases : {};
}

/** 状态图标配置：如回收站空 / 满双态 */
function getStateIcons() {
  const cfg = loadRules().aliases || {};
  return isPlainObject(cfg.stateIcons) ? cfg.stateIcons : {};
}

/** 未读提醒规则（已归一化） */
function getAttentionRules() {
  const cfg = loadRules().attention || {};
  return {
    enabled: cfg.enabled !== false,
    pollIntervalMs: Number(cfg.pollIntervalMs) > 0 ? Number(cfg.pollIntervalMs) : 2500,
    rules: (Array.isArray(cfg.rules) ? cfg.rules : [])
      .filter(isPlainObject)
      .map((rule) => ({
        id: String(rule.id || ''),
        label: String(rule.label || rule.id || ''),
        processes: asList(rule.processes).map(normProcName).filter(Boolean),
        titleKeywords: asList(rule.titleKeywords).map((v) => String(v)),
        ignoreTitles: asList(rule.ignoreTitles).map((v) => String(v))
      }))
      .filter((rule) => rule.id && rule.processes.length)
  };
}

/** 激活规则（已归一化），未显式声明的字段为 undefined，交由默认值兜底 */
function getActivationRules() {
  const cfg = loadRules().activation || {};
  const defaults = isPlainObject(cfg.defaults) ? cfg.defaults : {};
  return {
    defaults: {
      suppressDuplicateLaunch: defaults.suppressDuplicateLaunch !== false,
      activateExisting: defaults.activateExisting !== false,
      waitForWindowMs: Number(defaults.waitForWindowMs) > 0 ? Number(defaults.waitForWindowMs) : 1500
    },
    rules: (Array.isArray(cfg.rules) ? cfg.rules : [])
      .filter(isPlainObject)
      .map((rule) => ({
        id: String(rule.id || ''),
        processes: asList(rule.processes).map(normProcName).filter(Boolean),
        suppressDuplicateLaunch:
          typeof rule.suppressDuplicateLaunch === 'boolean' ? rule.suppressDuplicateLaunch : undefined,
        activateExisting: typeof rule.activateExisting === 'boolean' ? rule.activateExisting : undefined
      }))
      .filter((rule) => rule.processes.length)
  };
}

module.exports = {
  FILES,
  FALLBACK,
  builtinDir,
  userDir,
  loadRules,
  reloadRules,
  syncUserRulesTemplate,
  getAliases,
  getStateIcons,
  getAttentionRules,
  getActivationRules,
  normProcName
};
