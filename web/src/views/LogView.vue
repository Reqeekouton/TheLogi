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
function onCopyGroup() {
  copyText('1138711118', '已复制群号 1138711118，打开 QQ 粘贴搜索即可加入');
}
</script>

<template>
  <section class="view view-log">
    <details class="panel" open>
      <summary>
        反馈与日志
        <span class="mini" style="font-weight:400">（把日志导出后发给我，或在 QQ 群里反馈）</span>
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
        {{ state.logPath || '日志默认只保存在应用私有目录，保留最近 7 天；点「导出日志文件」才会写到手机「下载」目录。日志里不含 API Key，但可能含原文片段，分享前注意。' }}
      </p>
    </details>
    <!-- QQ 群聊：复制群号到 QQ 搜索加入 -->
    <div class="panel chat-panel" id="chatEntry">
      <div class="chat-head">QQ 群聊</div>
      <p class="mini chat-desc">交流使用问题、分享写法、反馈意见。</p>
      <div class="chat-card">
        <span class="chat-logo" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="26" height="26" role="img" aria-label="QQ"><path fill="#fff" d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.6 5.393.624 5.393 1.376 0 2.884-1.487 3.503-2.853 0 0 .151.482.49 1.115-.852.236-1.436.634-1.436 1.114 0 .799 1.393 1.448 3.111 1.448 1.031 0 1.948-.272 2.522-.7.574.428 1.49.7 2.522.7 1.718 0 3.111-.649 3.111-1.448 0-.48-.584-.878-1.436-1.114.339-.633.49-1.115.49-1.115.619 1.366 2.127 2.853 3.503 2.853 1.224 0 1.645-2.11.624-5.393z"/></svg>
        </span>
        <div class="chat-info">
          <span class="chat-label">群号</span>
          <span class="chat-no" id="qqGroupNo">1138711118</span>
        </div>
        <button type="button" class="chat-copy" id="copyGroup" @click="onCopyGroup">复制群号</button>
      </div>
      <p class="chat-hint">复制后打开 QQ，在「查找群」里粘贴搜索即可加入。</p>
    </div>
  </section>
</template>
