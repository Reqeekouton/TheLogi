<script setup>
import { state, LOG, log, toast } from '../store.js';
import { exportLog, shareLog, copyText, logMeta } from '../lib/exportFile.js';
import { logClear as nativeLogClear } from '../lib/native.js';

function onExport() {
  exportLog();
}
function onCopy() {
  copyText(LOG.text(logMeta()), '日志已复制');
}
function onShare() {
  shareLog();
}
function onClear() {
  state.logPath = '';
  LOG.clear();
  /* 1.0.6：APK 里日志在应用私有目录，清空时一起删。 */
  if (LOG.isNativeStore && LOG.isNativeStore()) nativeLogClear();
  toast('日志已清空');
}
</script>

<template>
  <div class="log-section" id="logSection">
    <details class="panel" open>
      <summary>
        运行日志
        <span class="mini" style="font-weight:400">把日志导出后发我，排查问题用</span>
        <span id="logCount" :class="{ 'log-count': log.errors > 0 }">
          {{ log.errors ? '错误 ' + log.errors : log.count + ' 条' }}
        </span>
      </summary>
      <pre id="logView" class="help log">{{ log.view }}</pre>
      <button type="button" id="logFile" class="primary wide" @click="onExport">导出日志文件</button>
      <div class="log-minor">
        <button type="button" id="logCopy" @click="onCopy">复制</button>
        <button type="button" id="logShare" @click="onShare">分享到…</button>
        <button type="button" id="logClear" @click="onClear">清空</button>
      </div>
      <p class="hint" id="logPath">
        {{ state.logPath || '日志默认只保存在应用私有目录，保留最近 7 天；点「导出日志文件」才会写到手机「下载」目录。日志里不含 API Key，但可能含原文片段，分享前注意。' }}
      </p>
    </details>
  </div>
</template>
