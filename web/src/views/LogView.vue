<script setup>
import { state, LOG, log, toast } from '../store.js';
import { exportLog, shareLog, copyText, logMeta } from '../lib/exportFile.js';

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
  toast('日志已清空');
}
</script>

<template>
  <section class="view view-log">
    <details class="panel" open>
      <summary>
        运行日志
        <span id="logCount" :class="{ 'log-count': log.errors > 0 }">
          {{ log.errors ? '（错误 ' + log.errors + '）' : '（' + log.count + ' 条）' }}
        </span>
      </summary>
      <pre id="logView" class="help log">{{ log.view }}</pre>
      <div class="row">
        <button type="button" id="logFile" class="primary wide" @click="onExport">导出日志文件</button>
      </div>
      <div class="row" style="margin-top:8px">
        <button type="button" id="logCopy" @click="onCopy">复制</button>
        <button type="button" id="logShare" @click="onShare">分享到…</button>
        <button type="button" id="logClear" @click="onClear">清空</button>
      </div>
      <p class="hint" id="logPath">
        {{ state.logPath || '出问题就点「导出日志文件」，文件会存到手机的「下载」目录，然后把那个文件发我。日志里不含 API Key，但可能含原文片段（提示词/原文/IR 与判定摘要），分享前注意。' }}
      </p>
    </details>
  </section>
</template>
