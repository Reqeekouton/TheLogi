<script setup>
import { ref, computed, watch } from 'vue';
import { state, toast, LOG } from '../store.js';
import { CASES, PROMPT, LAW_PROMPT } from '../data.js';
import { extractWithAI, failAi } from '../lib/ai.js';
import { readFileAsText, isBinary } from '../lib/files.js';
import {
  runWith, saveTexts, docChanged, importMemoryText, clearMemory,
  loadSample, clearAll, showError,
} from '../lib/session.js';
import { exportMemoryFile, copyText } from '../lib/exportFile.js';
import { openUpdateUrl, dismissUpdateBanner } from '../lib/update.js';
import { LAW_SEND_NOTICE } from '../lib/lawText.js';
import ReportView from './ReportView.vue';

const fileInput = ref(null);
const busy = ref(false);
const fileMsg = ref(null);
const memFileInput = ref(null);
const sampleSel = ref('');

const DOC_TYPES = [
  { value: '', label: '不归类' },
  { value: '小说', label: '小说 / 故事' },
  { value: '论辩', label: '论辩 / 说明' },
  { value: '设定', label: '设定集' },
  { value: '其他', label: '其他' },
  /* 1.0.4：法律条款（模块开启后才会走法律模式，见 lawMode 计算）。 */
  { value: '法律条款', label: '法律条款' },
];

/* 法律模式入口（1.0.4）：默认折叠在「文档归属与记忆」面板里的一个 checkbox。
 * 只有「设置 → 模块 → 法律条款」开着时，入口才显示；关闭时隐藏。 */
const lawMode = ref(false);

const lawModuleOn = computed(function () {
  return !!state.modules.law;
});

/* 只有模块开启、并且「文档类型=法律条款」或勾选了 lawMode 时，才走法律模式。 */
const lawActive = computed(function () {
  if (!lawModuleOn.value) return false;
  return state.doc.typeKey === '法律条款' || lawMode.value;
});

/* 模块关闭时把勾选清掉，避免关闭模块后又误留一个看不见的勾。 */
watch(function () { return state.modules.law; }, function (on) {
  if (!on) lawMode.value = false;
});

const len = computed(function () {
  return state.text.length;
});

const hint = computed(function () {
  const n = len.value;
  if (n > 6000) return { warn: true, text: '这篇 ' + n + ' 字，可能超出模型上下文，建议分章送检。' };
  if (n > 0 && n < 30) return { warn: true, text: '只有 ' + n + ' 字，几句话里多半没有能判定的东西，抽出来可能是空的。' };
  if (lawActive.value) {
    return { warn: false, text: '法律模式：用法律版提示词抽取条款结构（引用、定义、期限、义务与禁止），只在本地判断形式一致性，不判断法律效力。' };
  }
  return { warn: false, text: '会把这篇文章和抽取提示词一起发给你配置的模型，拿回中间语言后在本地判定。超过 6000 字建议分章。' };
});

function setCheckTab(t) {
  state.checkTab = t === 'report' ? 'report' : 'input';
}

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
  setCheckTab('report');
  try {
    const mod = lawActive.value ? 'law' : 'narrative';
    if (mod === 'law') LOG.info('法律模式：按 chain-law/0.1 抽取', '提示词 ' + LAW_PROMPT.length + ' 字符');
    const ir = await extractWithAI(text, state.cfg, { mod: mod });
    state.ir = JSON.stringify(ir, null, 2);
    const res = runWith(ir, mod === 'law' ? 'AI 抽取（法律模式）' : 'AI 抽取');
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

function onDoc() {
  docChanged();
}

function onMemPick() {
  if (memFileInput.value) memFileInput.value.click();
}

async function onMemFile(ev) {
  const input = ev.target;
  const f = input.files && input.files[0];
  input.value = '';
  if (!f) return;
  try {
    const text = await readFileAsText(f);
    importMemoryText(text, f.name);
  } catch (e) {
    LOG.error('记忆文件读取失败', (e && e.message) || String(e));
    toast('读文件失败');
  }
}

function onMemExport() {
  exportMemoryFile();
}

function onMemClear() {
  clearMemory();
}

function onManual() {
  const raw = state.ir.trim();
  if (!raw) {
    toast('还没有 IR。点「原文」里的「AI 抽取并检查」，或手动粘贴 JSON。');
    return;
  }
  let ir;
  try {
    ir = JSON.parse(raw);
  } catch (e) {
    showError('JSON 解析失败：' + e.message + '\n\n常见原因：AI 输出里带了说明文字，只保留最外层大括号里的内容。', raw.slice(0, 2000));
    return;
  }
  try {
    runWith(ir, '手动 IR');
  } catch (e) {
    showError(e.message, raw.slice(0, 2000));
    return;
  }
  saveTexts();
}

function onSample() {
  const id = sampleSel.value;
  sampleSel.value = '';
  if (!id) return;
  loadSample(id);
}

function onCopyPrompt() {
  if (lawActive.value) {
    copyText(LAW_PROMPT, '法律版提示词已复制');
    return;
  }
  copyText(PROMPT, '提示词已复制');
}

function onClearAll() {
  clearAll();
  setCheckTab('input');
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

    <div class="subtabs" role="tablist" aria-label="检查页内容">
      <button
        type="button"
        id="checkTabInput"
        role="tab"
        :aria-selected="state.checkTab === 'input'"
        :class="{ active: state.checkTab === 'input' }"
        @click="setCheckTab('input')"
      >原文</button>
      <button
        type="button"
        id="checkTabReport"
        role="tab"
        :aria-selected="state.checkTab === 'report'"
        :class="{ active: state.checkTab === 'report' }"
        @click="setCheckTab('report')"
      >结果</button>
    </div>

    <div v-show="state.checkTab === 'input'">
      <details class="panel" open>
        <summary>文档归属与记忆</summary>
        <label>文档名<span class="hint" style="display:inline">（同一个名字的文档共用记忆）</span></label>
        <input id="docName" type="text" v-model="state.doc.docKey" placeholder="例如 第三章 · 雪夜" autocomplete="off" spellcheck="false" @change="onDoc">

        <label>作品 / 世界<span class="hint" style="display:inline">（同一部作品的各章共用记忆）</span></label>
        <input id="workName" type="text" v-model="state.doc.workKey" placeholder="例如 青崖纪" autocomplete="off" spellcheck="false" @change="onDoc">

        <label>文档类型<span class="hint" style="display:inline">（同类文档共用记忆）</span></label>
        <select id="docType" v-model="state.doc.typeKey" @change="onDoc">
          <option v-for="t in DOC_TYPES" :key="t.value" :value="t.value">{{ t.label }}</option>
        </select>

        <details v-if="lawModuleOn" class="panel law-entry" id="lawModePanel">
          <summary>法律条款模式<span class="hint" style="display:inline">（默认收起）</span></summary>
          <label class="switch" id="lawModeWrap">
            <input id="lawMode" type="checkbox" v-model="lawMode">
            <span>按法律条款模式检查<span class="hint" style="display:inline">（用法律版提示词抽取条款结构；只检查条款之间的形式一致性，不判断法律效力、不提供法律意见）</span></span>
          </label>
          <p class="hint">也可以把上面「文档类型」选成「法律条款」，效果一样。模块关闭时这里不会出现。</p>
        </details>
        <p v-if="lawActive" class="hint law-send-notice" id="lawSendNotice">{{ LAW_SEND_NOTICE }}</p>

        <label>故事起点日期<span class="hint" style="display:inline">（可选，YYYY-MM-DD；填了才能用故事时间里的 start / end）</span></label>
        <input id="baseDate" type="text" v-model="state.doc.baseDate" placeholder="2026-01-01" autocomplete="off" spellcheck="false" @change="onDoc">

        <p class="hint" id="memStats">{{ state.memText }}</p>
        <div class="row">
          <button type="button" id="memExport" @click="onMemExport">导出记忆文件</button>
          <button type="button" id="memImport" @click="onMemPick">导入记忆文件</button>
          <button type="button" id="memClear" @click="onMemClear">清空记忆</button>
        </div>
        <input id="memFile" ref="memFileInput" type="file" hidden @change="onMemFile">
        <p class="hint">标注会同时记到「这篇」「这部作品」「这类文档」三处，所以下一章遇到同类问题会直接用上。导出后可以换手机继续。记忆文件可能含原文片段，分享前注意。</p>
      </details>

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

      <details class="panel" open>
        <summary>中间语言 IR（可手动粘贴 / 微调）</summary>
        <textarea id="ir" v-model="state.ir" :placeholder="lawActive ? 'AI 生成的 chain-law/0.1 JSON 会出现在这里，也可以自己贴' : 'AI 生成的 chain-ir/0.1 JSON 会出现在这里，也可以自己贴'" @input="saveTexts"></textarea>
        <div class="row">
          <button type="button" id="run" @click="onManual">只用内核检查</button>
        </div>
        <div class="row" style="margin-top:8px">
          <select id="samples" v-model="sampleSel" @change="onSample">
            <option value="">载入示例…</option>
            <option v-for="c in CASES" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
          <button type="button" id="copy" @click="onCopyPrompt">复制提示词</button>
          <button type="button" id="clear" @click="onClearAll">清空</button>
        </div>
      </details>
    </div>

    <div v-show="state.checkTab === 'report'">
      <ReportView />
    </div>
  </section>
</template>
