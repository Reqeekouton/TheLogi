/*
 * 三档主题：auto / light / dark。
 * 存 localStorage chaincheck.theme.v1；实际生效的主题写到 <html data-theme>。
 */
import { state } from '../store.js';

const KEY = 'chaincheck.theme.v1';
const BG = { dark: '#121317', light: '#f7f3e9' };

function readTheme() {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'auto' || v === 'light' || v === 'dark') return v;
  } catch (e) { /* 忽略 */ }
  return 'auto';
}

function resolve() {
  if (state.theme === 'auto') {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch (e) { /* 忽略 */ }
    return 'light';
  }
  return state.theme;
}

function apply() {
  const resolved = resolve();
  state.resolvedTheme = resolved;
  document.documentElement.setAttribute('data-theme', resolved);
  if (window.ChainBridge && window.ChainBridge.setBackground) {
    try { window.ChainBridge.setBackground(BG[resolved]); } catch (e) { /* 忽略 */ }
  }
}

export function initTheme() {
  state.theme = readTheme();
  apply();
  try {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = function () {
      if (state.theme === 'auto') apply();
    };
    if (mql.addEventListener) mql.addEventListener('change', onChange);
    else if (mql.addListener) mql.addListener(onChange);
  } catch (e) { /* 老 WebView 没有 matchMedia 也能用 */ }
}

export function setTheme(v) {
  if (v !== 'auto' && v !== 'light' && v !== 'dark') v = 'auto';
  state.theme = v;
  try { localStorage.setItem(KEY, v); } catch (e) { /* 忽略 */ }
  apply();
}
