/*
 * 启动顺序：主题、恢复文本与记忆、日志、读取 AI 设置、自动检查更新。
 */
import { state, LOG } from './store.js';
import { CC } from './kernel.js';
import { CASES, PROMPT } from './data.js';
import { initTheme } from './lib/theme.js';
import { loadCfg } from './lib/cfgStore.js';
import { loadDoc, loadMemory, renderMemStats, restoreTexts } from './lib/session.js';
import { checkUpdate } from './lib/update.js';

const TAB_KEY = 'chaincheck.tab.v1';
const TABS = ['check', 'report', 'settings', 'log'];

export function boot() {
  initTheme();

  try {
    const t = localStorage.getItem(TAB_KEY);
    if (TABS.indexOf(t) !== -1) state.view = t;
  } catch (e) { /* 忽略 */ }

  restoreTexts();
  loadDoc();
  loadMemory();
  renderMemStats();

  const bootAt = (window.performance && performance.now) ? performance.now() : 0;
  LOG.info('启动 chaincheck v' + CC.VERSION,
    '契约 v' + CC.CONTRACT_VERSION + ' · 语料 ' + CASES.length + ' 篇 · 提示词 ' + PROMPT.length + ' 字符' +
    '\n页面 ' + String(location.href));
  LOG.info('浏览器 ' + navigator.userAgent);
  if (window.ChainBridge) {
    try { LOG.info('原生 ' + window.ChainBridge.info()); }
    catch (e) { LOG.warn('原生桥不可用', e.message); }
    try {
      const crash = window.ChainBridge.takeCrash();
      if (crash) LOG.error('上次运行原生崩溃', crash);
    } catch (e) { /* 忽略 */ }
  } else {
    LOG.info('浏览器模式：无原生桥，日志用「导出日志文件」或「复制」');
  }

  const hasKey = loadCfg();
  if (bootAt && window.performance && performance.now) {
    LOG.info('界面就绪', '脚本执行 + 首次渲染 ' + Math.round(performance.now() - bootAt) + 'ms');
  }
  if (!hasKey) state.view = 'settings';

  checkUpdate({ auto: true });
}
