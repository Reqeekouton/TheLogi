<script setup>
/*
 * 检查页（输入 + 结果两个子 Tab）。
 * 原文框、字数、选择文件、AI 按钮、右上角「更多功能」入口。
 * 1.0.6：文档类型从「更多功能 → 高级设置」移到本页原文框上方；
 * 作品与章节 / 时间基准 / 记忆 / 中间语言仍在高级设置。
 */
import { ref, computed, watch } from 'vue';
import { state, toast, LOG, nav } from '../store.js';
import { LAW_PROMPT } from '../data.js';
import { readFileAsText, isBinary } from '../lib/files.js';
import { saveTexts, docChanged, getLastKernel, runWith, setTask, endTask } from '../lib/session.js';
import { extractWithAI, failAi } from '../lib/ai.js';
import { LAW_SEND_NOTICE } from '../lib/lawText.js';
import { openUpdateUrl, dismissUpdateBanner } from '../lib/update.js';
import { keepAliveStart } from '../lib/native.js';
import { hasPendingReview, stopKeepAliveNow } from '../lib/session.js';
import ReportView from './ReportView.vue';
import Icon from '../components/Icon.vue';

const fileInput = ref(null);
const busy = ref(false);
const fileMsg = ref(null);

const DOC_TYPES = [
  { value: '', label: '不归类' },
  { value: '小说', label: '小说 / 故事' },
  { value: '论辩', label: '论辩 / 说明' },
  { value: '设定', label: '设定集' },
  { value: '其他', label: '其他' },
];

/* 法律模式：模块开了且文档类型=法律条款。 */
const lawActive = computed(function () {
  return !!state.modules.law && state.doc.typeKey === '法律条款';
});

/* 1.0.6：文档类型选择放在检查页；「法律条款」只在模块开启时可选项。 */
const typeOptions = computed(function () {
  const list = DOC_TYPES.slice();
  if (state.modules.law) list.push({ value: '法律条款', label: '法律条款' });
  return list;
});

/* 法律模块关了就清掉已选的「法律条款」，与高级设置原来的行为一致。 */
watch(function () { return !!state.modules.law; }, function (on) {
  if (!on && state.doc.typeKey === '法律条款') {
    state.doc.typeKey = '';
    docChanged();
  }
});

function onDocType() {
  docChanged();
  saveTexts();
}

const len = computed(function () { return state.text.length; });

const hint = computed(function () {
  const n = len.value;
  if (n > 6000) return { warn: true, text: '这篇 ' + n + ' 字，可能超出模型上下文，建议分章送检。' };
  if (n > 0 && n < 30) return { warn: true, text: '只有 ' + n + ' 字，几句话里多半没有能判定的东西，抽出来可能是空的。' };
  if (lawActive.value) {
    return { warn: false, text: '法律模式：按法律条款的方式拆出引用、定义、期限、义务与禁止，只在本地检查条款之间的形式一致性，不判断法律效力。' };
  }
  return { warn: false, text: '抽取与复核会把原文发送到你配置的 AI 服务商；判定在本地完成。超过 6000 字建议分章。' };
});

/* 1.0.7：正常情况下只留一句短提示；过长 / 过短 / 法律模式才展开说话。 */
const hintShort = computed(function () {
  if (hint.value.warn || lawActive.value) return hint.value.text;
  return '抽取与复核会把原文发送到 AI 服务商；判定在本地完成。';
});

/* 原文改过、当前结果对应的是旧原文 */
const stale = computed(function () {
  const r = getLastKernel();
  if (!r) return false;
  return state.textForResult !== state.text;
});

const docLabel = computed(function () {
  const parts = [];
  if (state.doc.workKey) parts.push(state.doc.workKey);
  if (state.doc.docKey) parts.push(state.doc.docKey);
  return parts.length ? parts.join(' · ') : '未命名';
});

function setCheckTab(t) {
  const next = t === 'report' ? 'report' : 'input';
  if (next === state.checkTab) return;
  state.checkTab = next;
  /* 1.0.7：子 Tab 不再写浏览器历史；返回手势在 App.vue 的 back() 里处理（结果 → 原文）。 */
}

function pick() { if (fileInput.value) fileInput.value.click(); }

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
      fileMsg.value = { type: 'err', text: '「' + f.name + '」看起来不是纯文本（PDF / Word / 图片？）。请先用编辑器导出成 .txt 或 .md 再选，或直接把正文粘贴进来。' };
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
  if (!text) { toast('先贴原文或选择一个文件。'); return; }
  if (text.length > 20000) { toast('超过 2 万字，请分章送检：一次一章，效果最好。'); return; }
  if (text.length < 30) LOG.warn('原文偏短，可能抽不出内容', text.length + ' 字：' + text);
  busy.value = true;
  state.textForResult = state.text;
  state.checkRunning = true;
  setTask('prepare');
  if (state.checkTab !== 'report') setCheckTab('report');
  /* 1.0.6：切到后台也能跑完——有原生保活就开前台服务。 */
  keepAliveStart('正在检查，完成后通知').catch(function () { /* 忽略 */ });
  try {
    const mod = lawActive.value ? 'law' : 'narrative';
    if (mod === 'law') LOG.info('法律模式：按 chain-law/0.1 抽取', '提示词 ' + LAW_PROMPT.length + ' 字符');
    setTask('sent');
    const ir = await extractWithAI(text, state.cfg, { mod: mod });
    setTask('parse');
    state.ir = JSON.stringify(ir, null, 2);
    const res = runWith(ir, mod === 'law' ? 'AI 抽取（法律模式）' : 'AI 抽取');
    saveTexts();
    if (res.stats.nodes === 0) toast('抽取完成，但没抽到内容');
    else if (state.cfg.review && res.conflicts.length) toast('检查结果已出，AI 正在复核');
    else toast('抽取完成，已在本地判定');
    /* 没有触发复核（或复核稍后由 startReview 接管）时，这里结束本轮等待。 */
    if (!(res.stats.nodes > 0 && res.conflicts.length && state.cfg.review)) endTask();
  } catch (e) {
    failAi(e);
  } finally {
    endTask();
    busy.value = false;
    state.checkRunning = false;
    /* 复核已接管就等复核结束再停；没有复核才在这里停。 */
    if (!hasPendingReview()) stopKeepAliveNow();
  }
}

/* 1.0.6：原文标注与结果同页显示（在 ReportView 里），这里不再单独渲染。 */

function download() { if (state.update.result) openUpdateUrl(state.update.result.url); }
function dismiss() { dismissUpdateBanner(); }
function go(id) { nav(id); }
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
      <div class="meta-line">
        <span class="doc-name" :class="{ empty: docLabel === '未命名' }">{{ docLabel }}</span>
        <button type="button" class="more-btn" id="moreEntry" @click="go('more')"><Icon name="boxes" :size="14" /> 更多功能</button>
      </div>

      <div class="doctype">
        <label class="lbl" for="docType">文档类型</label>
        <select id="docType" v-model="state.doc.typeKey" @change="onDocType">
          <option v-for="t in typeOptions" :key="t.value" :value="t.value">{{ t.label }}</option>
        </select>
      </div>

      <div class="panel">
        <div class="panel-head">
          <span class="ph-title">原文</span>
          <button type="button" class="pick-btn" id="pickFile" @click="pick">选择文件</button>
        </div>
        <input
          id="file"
          ref="fileInput"
          type="file"
          hidden
          accept=".txt,.md,.markdown,text/plain,text/markdown"
          @change="onFile"
        >
        <textarea
          id="text"
          v-model="state.text"
          placeholder="贴进要检查的章节，或点上方选择文件"
          @input="saveTexts"
        ></textarea>
        <p class="tip">支持 .txt / .md / .markdown。选择器里看不到 .md 时，在文件管理器里把它改名成 .txt 即可。</p>

        <div v-if="fileMsg" :class="fileMsg.type === 'err' ? 'err' : 'notice'" :id="fileMsg.type === 'err' ? 'fileErr' : 'fileNotice'">{{ fileMsg.text }}</div>

        <div class="submit-row">
          <button type="button" id="ai" class="primary" :disabled="busy" @click="onAI">
            {{ busy ? 'AI 抽取中…' : 'AI 抽取并检查' }}
          </button>
          <span class="count">{{ len }} 字</span>
        </div>
        <p class="tip" :class="{ warn: hint.warn }">{{ hintShort }}</p>
      </div>

      <div v-if="stale && state.checkTab === 'input'" class="notice stale-line" id="staleNotice">
        <span>原文已修改，上次结果可能已过期。</span>
        <button type="button" class="ghost-btn" id="rerun" @click="onAI">重新检查</button>
      </div>

      <div v-if="lawActive && state.checkTab === 'input'" class="notice" id="lawSendNotice2">{{ LAW_SEND_NOTICE }}</div>
    </div>

    <div v-show="state.checkTab === 'report'">
      <ReportView />
    </div>
  </section>
</template>
