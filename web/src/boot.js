/*
 * 启动顺序：主题、恢复文本与记忆、日志、读取 AI 设置、自动检查更新。
 */
import { state, LOG } from './store.js';
import { CC } from './kernel.js';
import { CASES, PROMPT } from './data.js';
import { initTheme } from './lib/theme.js';
import { loadCfg } from './lib/cfgStore.js';
import { loadModules } from './lib/modules.js';
import { loadDoc, loadMemory, renderMemStats, restoreTexts } from './lib/session.js';
import { checkUpdate } from './lib/update.js';
import { getNativeInfo, takeCrash, isNative, migrateLegacyStorage } from './lib/native.js';

const TAB_KEY = 'chaincheck.tab.v1';
const MIGRATED_KEY = 'chaincheck.migrated.v1';
const ONBOARD_KEY = 'chaincheck.onboarded.v1';
const TABS = ['check', 'settings', 'log', 'feedback', 'more', 'modules', 'advanced'];

function applyLegacyStorage(raw) {
  if (!raw) return;
  let obj;
  try { obj = JSON.parse(raw); } catch (e) { return; }
  if (!obj || typeof obj !== 'object') return;
  Object.keys(obj).forEach(function (k) {
    if (k.indexOf('chaincheck.') !== 0) return;
    try {
      if (localStorage.getItem(k) === null) localStorage.setItem(k, obj[k]);
    } catch (e) { /* 忽略 */ }
  });
}

function bootNow() {
  initTheme();

  try {
    const t = localStorage.getItem(TAB_KEY);
    if (t === 'report') {
      /* 1.0.1 及以前「报告」是独立 Tab；升级后落到检查页里的结果子 Tab。 */
      state.view = 'check';
      state.checkTab = 'report';
    } else if (t === 'log') {
      /* 旧的「日志」Tab 现在叫「反馈」，同一个页面。 */
      state.view = 'log';
    } else if (TABS.indexOf(t) !== -1) {
      state.view = t;
    }
  } catch (e) { /* 忽略 */ }

  restoreTexts();
  loadDoc();
  loadMemory();
  renderMemStats();
  loadModules();

  const bootAt = (window.performance && performance.now) ? performance.now() : 0;
  LOG.info('启动 chaincheck v' + CC.VERSION,
    '契约 v' + CC.CONTRACT_VERSION + ' · 语料 ' + CASES.length + ' 篇 · 提示词 ' + PROMPT.length + ' 字符' +
    '\n页面 ' + String(location.href));
  LOG.info('浏览器 ' + navigator.userAgent);
  getNativeInfo().then(function (info) {
    if (info) {
      state.nativeInfo = info;
      LOG.info('原生 ' + info);
    } else {
      LOG.info('浏览器模式：无原生桥，日志用「导出日志文件」或「复制」');
    }
  }).catch(function () { /* 忽略 */ });
  takeCrash().then(function (crash) {
    if (crash) LOG.error('上次运行原生崩溃', crash);
  }).catch(function () { /* 忽略 */ });

  const hasKey = loadCfg();
  if (bootAt && window.performance && performance.now) {
    LOG.info('界面就绪', '脚本执行 + 首次渲染 ' + Math.round(performance.now() - bootAt) + 'ms');
  }
  /* 首次打开（还没完成过引导、也没有 Key）直接进设置页配 AI。 */
  let onboarded = false;
  try { onboarded = !!localStorage.getItem(ONBOARD_KEY); } catch (e) { onboarded = false; }
  /* 首次打开（没有 Key、也没完成过引导）进设置页。测试环境不覆盖。
   * 如果 localStorage 里已经存了上次的 Tab（用户自己点过），也尊重它。 */
  let hasSavedTab = false;
  try { hasSavedTab = !!localStorage.getItem(TAB_KEY); } catch (e) { hasSavedTab = false; }
  if (!onboarded && !hasKey && !hasSavedTab && import.meta.env.MODE !== 'test') {
    state.view = 'settings';
    try { localStorage.setItem(ONBOARD_KEY, '1'); } catch (e) { /* 忽略 */ }
  }

  /* 测试环境不自动发真实网络请求；手动 checkUpdate 的测试直接调用函数。 */
  if (import.meta.env.MODE !== 'test') checkUpdate({ auto: true });
}

export function boot() {
  let migrated = true;
  try { migrated = !!localStorage.getItem(MIGRATED_KEY); } catch (e) { migrated = true; }
  if (!isNative() || migrated) {
    bootNow();
    return;
  }
  migrateLegacyStorage().then(function (data) {
    applyLegacyStorage(data);
    try { localStorage.setItem(MIGRATED_KEY, '1'); } catch (e) { /* 忽略 */ }
  }).catch(function () { /* 忽略 */ }).then(function () {
    bootNow();
  });
}
