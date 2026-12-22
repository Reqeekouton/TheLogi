/*
 * 原生能力统一入口。
 * APK 里走 Capacitor 官方插件（AppLauncher / Share）和本地 ChainNative 插件；
 * 浏览器和单元测试里退回旧的 window.ChainBridge（只用于兼容/测试）或纯 Web 实现。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { AppLauncher } from '@capacitor/app-launcher';
import { Share } from '@capacitor/share';

const ChainNative = registerPlugin('ChainNative');

function legacy() {
  return (typeof window !== 'undefined' && window.ChainBridge) ? window.ChainBridge : null;
}

export function isNative() {
  try { return Capacitor.isNativePlatform(); } catch (e) { return false; }
}

export async function getNativeInfo() {
  if (isNative()) {
    try {
      const r = await ChainNative.info();
      return (r && r.info) || '';
    } catch (e) { return ''; }
  }
  const b = legacy();
  if (b && b.info) {
    try { return b.info() || ''; } catch (e) { return ''; }
  }
  return '';
}

export async function setNativeBackground(hex) {
  if (isNative()) {
    try { await ChainNative.setBackground({ hex }); } catch (e) { /* 忽略 */ }
    return;
  }
  const b = legacy();
  if (b && b.setBackground) {
    try { b.setBackground(hex); } catch (e) { /* 忽略 */ }
  }
}

export async function openExternal(url) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) throw new Error('链接格式不对');
  if (isNative()) {
    const r = await AppLauncher.openUrl({ url: u });
    if (r && r.completed === false) throw new Error('系统浏览器没有打开');
    return;
  }
  const b = legacy();
  if (b && b.open) {
    b.open(u);
    return;
  }
  window.open(u, '_blank');
}

export async function shareText(text) {
  if (isNative()) {
    await Share.share({ title: '链检运行日志', text });
    return;
  }
  const b = legacy();
  if (b && b.share) {
    b.share(text);
    return;
  }
  throw new Error('没有分享通道');
}

export async function saveFile(name, text) {
  if (isNative()) {
    try {
      const r = await ChainNative.saveFile({ name, text });
      return (r && r.path) || '';
    } catch (e) { return ''; }
  }
  const b = legacy();
  if (b && b.saveFile) {
    try { return b.saveFile(name, text) || ''; } catch (e) { return ''; }
  }
  return '';
}

export async function takeCrash() {
  if (isNative()) {
    try {
      const r = await ChainNative.takeCrash();
      return (r && r.crash) || '';
    } catch (e) { return ''; }
  }
  const b = legacy();
  if (b && b.takeCrash) {
    try { return b.takeCrash() || ''; } catch (e) { return ''; }
  }
  return '';
}

/*
 * 只用于 1.0.1 → 1.0.2 的本地数据迁移：读旧 file:// 源下的 localStorage。
 * 正常启动不依赖它。
 */
export async function migrateLegacyStorage() {
  if (!isNative()) return '';
  try {
    const r = await ChainNative.migrateLegacyStorage();
    return (r && r.data) || '';
  } catch (e) { return ''; }
}

/* ---------- 1.0.6：检查/复核期间的前台保活（Android 原生服务，切后台后请求不中断） ---------- */
export async function keepAliveStart(text) {
  if (isNative()) {
    try {
      const r = await ChainNative.keepAliveStart({ text: String(text || '正在检查，完成后通知') });
      return !!(r && r.ok);
    } catch (e) { return false; }
  }
  return false;
}

export async function keepAliveStop() {
  if (isNative()) {
    try { await ChainNative.keepAliveStop(); } catch (e) { /* 忽略 */ }
  }
}

/* ---------- 1.0.6：日志留在应用私有目录（原生端按天分文件、保留 7 天） ---------- */
export function hasNativeLog() {
  return isNative();
}
export async function logAppend(line) {
  if (!isNative()) return false;
  try { await ChainNative.logAppend({ line: String(line || '') }); return true; } catch (e) { return false; }
}
export async function logList() {
  if (!isNative()) return null;
  try { return await ChainNative.logList(); } catch (e) { return null; }
}
export async function logReadAll() {
  if (!isNative()) return '';
  try { const r = await ChainNative.logReadAll(); return (r && r.text) || ''; } catch (e) { return ''; }
}
export async function logExport(name, header) {
  if (!isNative()) return '';
  try { const r = await ChainNative.logExport({ name: String(name || 'chaincheck-log.log'), header: String(header || '') }); return (r && r.path) || ''; } catch (e) { return ''; }
}
export async function logClear() {
  if (!isNative()) return false;
  try { await ChainNative.logClear(); return true; } catch (e) { return false; }
}
