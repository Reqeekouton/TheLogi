/*
 * 更新检测：读一份 lastest.json 清单，比较 versionCode。
 * （文件名多了一个 s，是 Cloudflare 那边将错就错定下的；别再改回 latest。）
 * 清单托管在 Cloudflare Pages / R2 的静态文件上，不走 GitHub Releases。
 * 只比较版本号、只显示提示、只跳系统浏览器下载；不内置下载、不静默安装。
 */
import { state, toast } from '../store.js';
import { LOG } from './log.js';
import { openExternal } from './native.js';

const KEY = 'chaincheck.update.v1';
const URL_KEY = 'chaincheck.update.url';
const DAY = 24 * 60 * 60 * 1000;

/* 1.0.7：自动检查更新的频率与提醒方式，可改（存 chaincheck.update.v1）。
 * freq 单位：天；'never' 表示关闭自动检查。默认仍然是启动时查、24 小时一次。
 * notify 默认 true：检查到新版本就弹窗（用户仍可选「跳过本次更新」）。 */
export const UPDATE_FREQS = [
  { value: 'never', label: '从不自动检查' },
  { value: '1', label: '每天' },
  { value: '3', label: '每 3 天' },
  { value: '7', label: '每 7 天' },
  { value: '30', label: '每 30 天' },
];
const DEFAULT_FREQ = '1';

function normFreq(v) {
  const s = String(v == null ? '' : v);
  return UPDATE_FREQS.some(function (f) { return f.value === s; }) ? s : DEFAULT_FREQ;
}
function freqDays(v) {
  const s = normFreq(v);
  return s === 'never' ? 0 : Number(s);
}

export function getUpdatePrefs() {
  const d = readStore();
  return {
    freq: normFreq(d.freq),
    notify: d.notify !== false,
  };
}

export function setUpdatePrefs(patch) {
  const p = Object.assign({}, getUpdatePrefs(), patch || {});
  const s = readStore();
  s.freq = normFreq(p.freq);
  s.notify = p.notify !== false;
  writeStore(s);
  return { freq: s.freq, notify: s.notify };
}

/*
 * 默认清单地址（Cloudflare Pages 项目 thelogi-updates，文件名是 lastest.json）。
 * 设置里填了地址就用设置里的；两处都没有才显示「未配置更新地址」。
 */
export const DEFAULT_MANIFEST_URL = 'https://thelogi-updates.pages.dev/lastest.json';

function readStore() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const d = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (d && typeof d === 'object') return d;
  } catch (e) { /* 忽略 */ }
  return {};
}

function writeStore(d) {
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* 忽略 */ }
}

export function getManifestUrl() {
  let u = '';
  try { u = localStorage.getItem(URL_KEY) || ''; } catch (e) { u = ''; }
  return String(u || DEFAULT_MANIFEST_URL || '').trim();
}

export function setManifestUrl(u) {
  const v = String(u || '').trim();
  try {
    if (v) localStorage.setItem(URL_KEY, v);
    else localStorage.removeItem(URL_KEY);
  } catch (e) { /* 忽略 */ }
  state.update.manifestUrl = getManifestUrl();
  return v;
}

export function currentVersionCode() {
  if (typeof __VERSION_CODE__ !== 'undefined') {
    const built = Number(__VERSION_CODE__);
    if (built > 0) return built;
  }
  if (window.ChainBridge && window.ChainBridge.versionCode) {
    try {
      const v = Number(window.ChainBridge.versionCode());
      if (v > 0) return v;
    } catch (e) { /* 忽略 */ }
  }
  return typeof __VERSION_CODE__ !== 'undefined' ? Number(__VERSION_CODE__) : 0;
}

export function currentVersionName() {
  return typeof __APP_VERSION__ !== 'undefined' ? String(__APP_VERSION__) : '';
}

export async function checkUpdate(opts) {
  const auto = !!(opts && opts.auto);
  const store = readStore();
  const now = Date.now();
  state.update.manifestUrl = getManifestUrl();

  /* 启动时自动查：按用户设置的天数间隔，期间不重复（默认 1 天）。 */
  if (auto) {
    const pref = getUpdatePrefs();
    if (!pref.notify && pref.freq === 'never') return state.update;
    const days = freqDays(pref.freq);
    if (!days) return state.update;
    if (store.lastCheck && now - store.lastCheck < days * DAY) {
      return state.update;
    }
  }

  const url = state.update.manifestUrl;
  if (!url) {
    state.update.status = 'unconfigured';
    state.update.message = '未配置更新地址';
    return state.update;
  }

  state.update.status = 'checking';
  state.update.message = '正在检查更新…';

  try {
    if (!/^https:\/\//i.test(url)) throw new Error('更新地址必须以 https:// 开头');

    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 5000);
    let res;
    try {
      res = await fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);

    let data;
    try { data = await res.json(); } catch (e) { throw new Error('清单不是合法 JSON'); }
    const next = Number(data && data.versionCode);
    if (!data || !Number.isFinite(next) || next <= 0) {
      throw new Error('清单里没有有效的 versionCode');
    }

    store.lastCheck = now;
    writeStore(store);
    state.update.checkedAt = now;

    const cur = currentVersionCode();
    if (next > cur) {
      state.update.status = 'new';
      state.update.result = data;
      state.update.message = '发现新版本 ' + (data.versionName || ('#' + next));
      state.update.showBanner = Number(store.dismissedCode) !== next;
      /* 有更新时弹窗让用户选择：现在下载 / 稍后下载 / 跳过本次更新。
       * 1.0.7：用户关掉「发现更新时弹窗提示」后，只在检查页横幅提示；
       * 已经弹出并等用户选择时，再次检查不重新顶出来。 */
      const pref = getUpdatePrefs();
      if (pref.notify && Number(store.skippedCode) !== next && !state.update.showDialog) {
        state.update.showDialog = true;
      }
      LOG.info('检查更新：发现新版本',
        '本地 versionCode ' + cur + ' → ' + next + ' · ' + (data.versionName || '') +
        '\n' + (data.notes || ''));
    } else {
      state.update.status = 'latest';
      state.update.result = null;
      state.update.showBanner = false;
      state.update.message = '已是最新';
      LOG.info('检查更新：已是最新', '本地 versionCode ' + cur + ' · 清单 ' + next);
    }
  } catch (e) {
    state.update.status = 'error';
    state.update.message = '检查更新失败：' + ((e && e.message) || e);
    /* 启动时的失败只进日志，不打扰用户 */
    LOG.info('检查更新没成功（' + (auto ? '自动' : '手动') + '）', String((e && e.message) || e));
  }
  return state.update;
}

/* 弹窗里点「现在下载」：打开下载地址，关掉弹窗（下次启动仍会提示）。 */
export function updateDownloadNow() {
  const r = state.update.result;
  state.update.showDialog = false;
  if (r) openUpdateUrl(r.url);
  LOG.info('检查更新：用户选择现在下载', r ? (r.versionName || '') : '');
}

/* 弹窗里点「稍后下载」：本次不记，下次启动仍会提示。 */
export function updateLater() {
  state.update.showDialog = false;
  LOG.info('检查更新：用户选择稍后下载', (state.update.result && state.update.result.versionName) || '');
}

/* 弹窗里点「跳过本次更新」：记下这个 versionCode，之后不再为它弹窗。 */
export function updateSkip() {
  const r = state.update.result;
  if (r) {
    const s = readStore();
    s.skippedCode = Number(r.versionCode);
    writeStore(s);
  }
  state.update.showDialog = false;
  state.update.showBanner = false;
  LOG.info('检查更新：用户跳过本次更新', r ? (r.versionName || '') : '');
}

export function dismissUpdateBanner() {
  const r = state.update.result;
  if (r) {
    const s = readStore();
    s.dismissedCode = Number(r.versionCode);
    writeStore(s);
  }
  state.update.showBanner = false;
}

export function openUpdateUrl(url) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) {
    toast('下载地址不合法');
    return;
  }
  openExternal(u).catch(function (e) {
    LOG.warn('打开下载地址失败', String((e && e.message) || e));
    toast('打不开下载地址');
  });
}
