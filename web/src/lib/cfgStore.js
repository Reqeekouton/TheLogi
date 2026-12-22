/*
 * AI 设置的读写。存储键 chaincheck.ai 与旧版一致，升级不丢配置。
 */
import { state, toast, LOG } from '../store.js';
import { keyProblem, keyWarning, maskKey, PRESETS } from './config.js';

export function loadCfg() {
  let ok = false;
  try { state.devMode = localStorage.getItem('chaincheck.dev.v1') === '1'; } catch (e) { /* 忽略 */ }
  try {
    const raw = localStorage.getItem('chaincheck.ai');
    if (raw) {
      const cfg = JSON.parse(raw);
      state.cfg.baseUrl = cfg.baseUrl || '';
      state.cfg.model = cfg.model || '';
      state.cfg.key = cfg.key || '';
      state.cfg.review = cfg.review !== false;
      ok = !!cfg.key;
      LOG.info('读取已保存的设置',
        '接口 ' + (state.cfg.baseUrl || '（空）') + '\n模型 ' + (state.cfg.model || '（空）') + '\nKey  ' + maskKey(state.cfg.key || ''));
    }
  } catch (e) { ok = false; }
  return ok;
}

export function saveCfg(silent) {
  const cfg = {
    baseUrl: (state.cfg.baseUrl || '').trim().replace(/\/+$/, ''),
    model: (state.cfg.model || '').trim(),
    key: (state.cfg.key || '').trim(),
    review: !!state.cfg.review,
  };
  state.cfg.baseUrl = cfg.baseUrl;
  state.cfg.model = cfg.model;
  state.cfg.key = cfg.key;
  state.cfg.review = cfg.review;

  const bad = keyProblem(cfg);
  try {
    localStorage.setItem('chaincheck.ai', JSON.stringify(cfg));
  } catch (e) { /* 隐私模式忽略 */ }
  LOG.info('AI 设置已保存',
    '接口 ' + (cfg.baseUrl || '（空）') +
    '\n模型 ' + (cfg.model || '（空）') +
    '\nKey  ' + maskKey(cfg.key) +
    '\nAI 复核 ' + (cfg.review === false ? '关闭' : '开启') +
    (bad ? '\n注意 ' + bad : (keyWarning(cfg) ? '\n注意 ' + keyWarning(cfg) : '')));
  if (!silent) toast(bad ? '已保存，但 Key 这栏不对' : (cfg.key ? '设置已保存' : '已保存（还没有 Key）'));
  return cfg;
}

/* 选了服务商预设：填好地址和模型，并静默保存。 */
export function applyPreset(id) {
  const p = PRESETS.find(function (x) { return x.id === id; });
  if (!p || !p.base) return false;
  state.cfg.baseUrl = p.base;
  state.cfg.model = p.model || '';
  saveCfg(true);
  return true;
}

export function clearKey() {
  state.cfg.key = '';
  try { localStorage.removeItem('chaincheck.ai'); } catch (e) { /* 忽略 */ }
  LOG.info('已清除 Key');
  toast('Key 已清除');
}
