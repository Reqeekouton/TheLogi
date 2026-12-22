/*
 * 导出与分享：日志文件、记忆文件、复制文本。
 * APK 里走原生 saveFile；浏览器里 Blob 下载；都没有就复制。
 */
import { state, toast, LOG } from '../store.js';
import { CC } from '../kernel.js';
import { maskKey } from './config.js';
import { readDoc, getMem } from './session.js';
import { LAW_DISCLAIMER } from './lawText.js';
import { saveFile as saveNativeFile, shareText, logReadAll as nativeLogReadAll, logExport as nativeLogExport, logClear as nativeLogClear } from './native.js';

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

async function bridgeSave(name, text) {
  try { return (await saveNativeFile(name, text)) || ''; } catch (e) { return ''; }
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

/*
 * 导出文件头部的环境信息。写进去的都是排查要用的：不含 API Key，
 * 但可能含原文片段（提示词/原文/IR 记录与判定摘要），分享前注意。
 */
export function logMeta() {
  const cfg = state.cfg;
  const lines = [];
  lines.push('应用 chaincheck v' + CC.VERSION + ' · 契约 v' + CC.CONTRACT_VERSION);
  lines.push('页面 ' + String(location.href));
  lines.push('UA ' + navigator.userAgent);
  if (state.nativeInfo) lines.push('原生 ' + state.nativeInfo);
  lines.push('接口 ' + (cfg.baseUrl || '（未填）') +
    ' · 模型 ' + (cfg.model || '（未填）') +
    ' · Key ' + maskKey(cfg.key || ''));
  lines.push('文档归属 ' + JSON.stringify(readDoc()) +
    ' · 记忆 ' + CC.memory.stats(getMem()).total + ' 条');
  lines.push('当前原文 ' + (state.text || '').trim().length + ' 字 · IR 框 ' + (state.ir || '').length + ' 字符');
  /* 日志不含 API Key，但可能含原文片段（提示词/原文/IR 与判定摘要）：导出头部也提醒。 */
  lines.push('日志不含 API Key，但可能含原文片段（提示词/原文/IR 与判定摘要），分享前注意。');
  /* 法律模式的结果：导出的日志里也带固定免责声明（SPEC：报告与导出都带上）。 */
  let law = state.lastMod === 'law';
  try { if (JSON.parse(state.ir || '{}').ir === 'chain-law/0.1') law = true; } catch (e) { /* 忽略 */ }
  if (law) {
    lines.push('模块 法律条款（' + LAW_DISCLAIMER + '）');
  }
  return lines;
}

export async function exportLog() {
  const name = logFileName();
  const meta = logMeta();
  /* 1.0.6：APK 里日志在应用私有目录——导出时把全部保留的日志合并写到公共「下载」目录。 */
  if (LOG.isNativeStore && LOG.isNativeStore()) {
    let header = '=== 链检 ChainCheck 运行日志 ===\n';
    if (meta && meta.length) header += meta.join('\n') + '\n';
    header += '导出时间 ' + new Date().toString() + '\n';
    header += '说明：以下为应用私有目录中保留的全部日志（按天分文件，保留 7 天）合并结果。\n\n';
    const path = await nativeLogExport(name, header);
    if (path) {
      state.logPath = '已保存：' + path;
      LOG.info('日志已导出为文件', path + ' · ' + name);
      toast('已保存：' + path);
      return;
    }
    /* 原生导出失败就退回内存里的尾部日志。 */
  }
  const text = LOG.text(meta);
  const path = await bridgeSave(name, text);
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

export async function shareLog() {
  const text = LOG.text(logMeta());
  try {
    await shareText(text);
    return;
  } catch (e) {
    LOG.warn('原生分享不可用', (e && e.message) || String(e));
  }
  copyText(text, '日志已复制（这台设备没有分享通道）');
}

export async function exportMemoryFile() {
  const memObj = getMem();
  const text = JSON.stringify({ version: CC.MEMORY_VERSION, entries: memObj.entries }, null, 2);
  const name = memoryFileName();
  const path = await bridgeSave(name, text);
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
