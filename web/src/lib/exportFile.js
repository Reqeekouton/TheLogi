/*
 * 导出与分享：日志文件、记忆文件、复制文本。
 * APK 里走 ChainBridge.saveFile；浏览器里 Blob 下载；都没有就复制。
 */
import { state, toast, LOG } from '../store.js';
import { CC } from '../kernel.js';
import { maskKey } from './config.js';
import { readDoc, getMem } from './session.js';

function pad(n) {
  return n < 10 ? '0' + n : String(n);
}

export function memoryFileName() {
  const d = new Date();
  return 'chaincheck-memory-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
    '-' + pad(d.getHours()) + pad(d.getMinutes()) + '.json';
}

export function logFileName() {
  const d = new Date();
  return 'chaincheck-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
    pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.log';
}

function bridgeSave(name, text) {
  if (window.ChainBridge && window.ChainBridge.saveFile) {
    try { return window.ChainBridge.saveFile(name, text) || ''; } catch (e) { return ''; }
  }
  return '';
}

function downloadText(name, text, mime) {
  try {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    return true;
  } catch (e) {
    return false;
  }
}

export function copyText(text, okMsg) {
  const done = function () { toast(okMsg); };
  const fallback = function () {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败，请手动全选'); }
    document.body.removeChild(ta);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, fallback);
  } else {
    fallback();
  }
}

/* 导出文件头部的环境信息。写进去的都是排查要用的，不含密钥。 */
export function logMeta() {
  const cfg = state.cfg;
  const lines = [];
  lines.push('应用 chaincheck v' + CC.VERSION + ' · 契约 v' + CC.CONTRACT_VERSION);
  lines.push('页面 ' + String(location.href));
  lines.push('UA ' + navigator.userAgent);
  if (window.ChainBridge && window.ChainBridge.info) {
    try { lines.push('原生 ' + window.ChainBridge.info()); }
    catch (e) { lines.push('原生 取不到：' + e.message); }
  } else {
    lines.push('原生 浏览器模式（无原生桥）');
  }
  lines.push('接口 ' + (cfg.baseUrl || '（未填）') +
    ' · 模型 ' + (cfg.model || '（未填）') +
    ' · Key ' + maskKey(cfg.key || ''));
  lines.push('文档归属 ' + JSON.stringify(readDoc()) +
    ' · 记忆 ' + CC.memory.stats(getMem()).total + ' 条');
  lines.push('当前原文 ' + (state.text || '').trim().length + ' 字 · IR 框 ' + (state.ir || '').length + ' 字符');
  return lines;
}

export function exportLog() {
  const text = LOG.text(logMeta());
  const name = logFileName();
  const path = bridgeSave(name, text);
  if (path) {
    state.logPath = '已保存：' + path;
    LOG.info('日志已导出为文件', path + ' · ' + text.length + ' 字符 · ' + LOG.count() + ' 条');
    toast('已保存：' + path);
    return;
  }
  if (downloadText(name, text, 'text/plain;charset=utf-8')) {
    LOG.info('日志已下载', name + ' · ' + text.length + ' 字符 · ' + LOG.count() + ' 条');
    toast('已下载 ' + name);
    return;
  }
  copyText(text, '这台设备不能存文件，已复制，粘贴发我');
}

export function shareLog() {
  const text = LOG.text(logMeta());
  if (window.ChainBridge && window.ChainBridge.share) {
    try { window.ChainBridge.share(text); return; }
    catch (e) { LOG.warn('原生分享不可用', e.message); }
  }
  copyText(text, '日志已复制（这台设备没有分享通道）');
}

export function exportMemoryFile() {
  const memObj = getMem();
  const text = JSON.stringify({ version: CC.MEMORY_VERSION, entries: memObj.entries }, null, 2);
  const name = memoryFileName();
  const path = bridgeSave(name, text);
  if (path) {
    LOG.info('记忆已导出', path + ' · ' + memObj.entries.length + ' 条');
    toast('已保存：' + path);
    return;
  }
  if (downloadText(name, text, 'application/json;charset=utf-8')) {
    toast('已下载 ' + name);
    return;
  }
  copyText(text, '这台设备不能存文件，已复制记忆内容');
}
