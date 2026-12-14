<script setup>
import { ref, computed } from 'vue';
import { state, toast, LOG } from '../store.js';
import { extractWithAI, failAi } from '../lib/ai.js';
import { readFileAsText, isBinary } from '../lib/files.js';
import { runWith, saveTexts } from '../lib/session.js';
import { openUpdateUrl, dismissUpdateBanner } from '../lib/update.js';

const fileInput = ref(null);
const busy = ref(false);
const fileMsg = ref(null);

const len = computed(function () {
  return state.text.length;
});

const hint = computed(function () {
  const n = len.value;
  if (n > 6000) return { warn: true, text: '这篇 ' + n + ' 字，可能超出模型上下文，建议分章送检。' };
  if (n > 0 && n < 30) return { warn: true, text: '只有 ' + n + ' 字，几句话里多半没有能判定的东西，抽出来可能是空的。' };
  return { warn: false, text: '会把这篇文章和抽取提示词一起发给你配置的模型，拿回中间语言后在本地判定。超过 6000 字建议分章。' };
});

function onInput() {
  saveTexts();
}

function pick() {
  if (fileInput.value) fileInput.value.click();
}

async function onFile(ev) {
  const input = ev.target;
  const f = input.files && input.files[0];
  input.value = '';
  if (!f) return;
  if (f.size > 2 * 1024 * 1024) {
    fileMsg.value = { type: 'err', text: '文件太大（' + (f.size / 1048576).toFixed(1) + ' MB），请换一个纯文本文件。' };
    LOG.error(fileMsg.value.text);
    return;
  }
  try {
    const content = await readFileAsText(f);
    if (isBinary(content)) {
      fileMsg.value = { type: 'err', text: '「' + f.name + '」看起来不是纯文本（PDF / Word / 图片？）。\n\n请先用编辑器导出成 .txt 或 .md 再选，或直接把正文粘贴进来。' };
      LOG.error(fileMsg.value.text, (f.type || '未知类型') + ' · ' + f.size + ' 字节 · 前 80 字符：' + content.slice(0, 80));
      return;
    }
    fileMsg.value = null;
    state.text = content;
    saveTexts();
    LOG.info('载入文件 ' + f.name, (f.type || '未知类型') + ' · ' + f.size + ' 字节 · ' + content.length + ' 字' +
      '\n前 200 字：' + content.slice(0, 200));
    toast('已载入 ' + f.name);
  } catch (e) {
    fileMsg.value = { type: 'err', text: (e && e.message) || String(e) };
    LOG.error(fileMsg.value.text);
  }
}

async function onAI() {
  const text = state.text.trim();
  if (!text) {
    toast('先贴原文或选择一个文件。');
    return;
  }
  if (text.length > 20000) {
    toast('超过 2 万字，请分章送检：一次一章，效果最好。');
    return;
  }
  if (text.length < 30) LOG.warn('原文偏短，可能抽不出内容', text.length + ' 字：' + text);
  busy.value = true;
  state.reportHtml = '<div class="working">正在请模型抽取中间语言，通常需要 10–40 秒</div>';
  state.view = 'report';
  try {
    const ir = await extractWithAI(text, state.cfg);
    state.ir = JSON.stringify(ir, null, 2);
    const res = runWith(ir, 'AI 抽取');
    saveTexts();
    if (res.stats.nodes === 0) toast('抽取完成，但没抽到内容');
    else if (state.cfg.review && res.conflicts.length) toast('内核结果已出，AI 正在复核');
    else toast('抽取完成，已在本地判定');
  } catch (e) {
    failAi(e);
  } finally {
    busy.value = false;
  }
}

function download() {
  if (state.update.result) openUpdateUrl(state.update.result.url);
}
function dismiss() {
  dismissUpdateBanner();
}
</script>

<template>
  <section class="view view-check">
    <div v-if="state.update.showBanner && state.update.result" class="update-banner" id="updateBanner">
      <span>发现新版本 {{ state.update.result.versionName }}</span>
      <button type="button" id="updateDownload" @click="download">去下载</button>
      <button type="button" id="updateDismiss" class="ghost" @click="dismiss">×</button>
    </div>

    <div class="panel">
      <label><b>原文</b></label>
      <div class="filerow">
        <button type="button" id="pickFile" @click="pick">选择文件</button>
        <input
          id="file"
          ref="fileInput"
          type="file"
          hidden
          accept=".txt,.md,.markdown,text/plain,text/markdown"
          @change="onFile"
        >
        <span class="count">{{ len }} 字</span>
      </div>
      <textarea
        id="text"
        v-model="state.text"
        placeholder="贴进要检查的章节，或点上方选择文件（.txt / .md）"
        @input="onInput"
      ></textarea>
      <p class="hint">支持 .txt / .md / .markdown。选择器里看不到 .md 时，在文件管理器里把它改名成 .txt 即可。</p>

      <div v-if="fileMsg" :class="fileMsg.type === 'err' ? 'err' : 'notice'">{{ fileMsg.text }}</div>

      <button type="button" id="ai" class="primary wide" :disabled="busy" @click="onAI">
        {{ busy ? 'AI 抽取中…' : 'AI 抽取并检查' }}
      </button>
      <p class="hint" :class="{ warn: hint.warn }">{{ hint.text }}</p>
    </div>
  </section>
</template>
