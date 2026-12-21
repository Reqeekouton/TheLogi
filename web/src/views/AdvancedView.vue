<script setup>
/*
 * 高级设置：检查页的独立二级页。
 * 作品与章节 / 最近检查 / 文档类型与时间基准 / 记忆 / 开发者选项。
 * 字段默认只显示当前值 + 「填写 / 修改」按钮，点了才出现输入框。
 */
import { ref, computed, watch, onMounted } from 'vue';
import { state, toast, LOG } from '../store.js';
import { CASES, PROMPT, LAW_PROMPT } from '../data.js';
import { readFileAsText } from '../lib/files.js';
import {
  saveTexts, docChanged, importMemoryText, clearMemory, loadSample, showError, getMem,
  runWith, clearAll,
} from '../lib/session.js';
import { exportMemoryFile, copyText } from '../lib/exportFile.js';
import Icon from '../components/Icon.vue';
import ConfirmSheet from '../components/ConfirmSheet.vue';

const SAMPLES = CASES;
const DOC_TYPES = [
  { value: '', label: '不归类' },
  { value: '小说', label: '小说 / 故事' },
  { value: '论辩', label: '论辩 / 说明' },
  { value: '设定', label: '设定集' },
  { value: '其他', label: '其他' },
];

/* 哪些字段正在编辑（默认全部收起，只显示当前值）。 */
const editing = ref({ docKey: false, workKey: false, typeKey: false, baseDate: false });
const memFileInput = ref(null);
const sampleSel = ref('');
const memClear = ref(false);
const devOpen = ref(false);

const lawOn = computed(function () { return !!state.modules.law; });
const typeOptions = computed(function () {
  const list = DOC_TYPES.slice();
  list.push({ value: '法律条款', label: '法律条款（需启用模块）' });
  return list;
});
const docTypeLabel = computed(function () {
  const t = typeOptions.value.find(function (x) { return x.value === state.doc.typeKey; });
  return t ? t.label : '未设置';
});

function labelOf(key) {
  const v = state.doc[key];
  return v ? String(v) : '未设置';
}

function startEdit(key) { editing.value[key] = true; }
function stopEdit(key) { editing.value[key] = false; }

/* 文档类型下拉：选「法律条款」需要模块已开；模块关闭时自动清掉该项。 */
watch(lawOn, function (on) {
  if (!on && state.doc.typeKey === '法律条款') {
    state.doc.typeKey = '';
    docChanged();
  }
});

function onDocChange() {
  stopEdit('docKey'); stopEdit('workKey'); stopEdit('typeKey');
  docChanged();
  saveTexts();
}
function onBaseDate() {
  docChanged();
}

function onMemPick() { if (memFileInput.value) memFileInput.value.click(); }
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
function onMemExport() { exportMemoryFile(); }
function askClearMemory() { memClear.value = true; }
function doClearMemory() {
  memClear.value = false;
  clearMemory();
}

function onSample() {
  const id = sampleSel.value;
  sampleSel.value = '';
  if (id) loadSample(id);
}
function onManual() {
  const raw = (state.ir || '').trim();
  if (!raw) {
    toast('还没有中间语言。先点「AI 抽取并检查」，或粘贴 JSON。');
    return;
  }
  let ir;
  try { ir = JSON.parse(raw); } catch (e) {
    showError('这段内容格式不对，没法读取。', raw.slice(0, 2000));
    return;
  }
  try { runManual(ir); } catch (e) { showError(e.message, raw.slice(0, 2000)); }
}
function runManual(ir) { runWith(ir, '手动 IR'); saveTexts(); }

function onCopyPrompt() {
  if (lawOn.value && state.doc.typeKey === '法律条款') copyText(LAW_PROMPT, '法律版提示词已复制');
  else copyText(PROMPT, '提示词已复制');
}
function onCopyLawPrompt() { copyText(LAW_PROMPT, '法律版提示词已复制'); }
function onClearAll() {
  clearAll();
  toast('已清空原文与中间语言');
}
function go(id) { state.view = id; }
</script>

<template>
  <section class="view view-adv">
    <div class="page-hd">
      <h2>高级设置</h2>
      <button type="button" @click="go('more')"><Icon name="arrow-left" :size="14" /> 返回</button>
    </div>
    <p class="mini" style="margin:0 0 10px">以下均为可选项。填写后，同一作品或同一章节的标注会被记住并用于后续检查。</p>
    <input v-if="false" />

    <details class="group" open>
      <summary>作品与章节 <span class="mini">（选填）</span></summary>
      <div class="body">
        <div class="field-mini"><b>作品 / 世界观名称</b></div>
        <div v-if="!editing.workKey" class="row">
          <span class="mini" style="flex:1">{{ labelOf('workKey') }}</span>
          <button type="button" class="ghost-btn" @click="startEdit('workKey')">{{ state.doc.workKey ? '修改' : '＋ 填写' }}</button>
        </div>
        <div v-else class="row">
          <input id="workName" v-model="state.doc.workKey" type="text" placeholder="例如 青崖纪" autocomplete="off" spellcheck="false" @change="onDocChange">
          <button type="button" class="ghost-btn" @click="stopEdit('workKey')">收起</button>
        </div>
        <input v-if="!editing.workKey" id="workNameHidden" type="hidden" v-model="state.doc.workKey" @change="onDocChange">
        <p v-if="editing.workKey" class="mini">同一作品的各章共用记忆。</p>

        <div class="field-mini" style="margin-top:10px"><b>章节名称</b></div>
        <div v-if="!editing.docKey" class="row">
          <span class="mini" style="flex:1">{{ labelOf('docKey') }}</span>
          <button type="button" class="ghost-btn" @click="startEdit('docKey')">{{ state.doc.docKey ? '修改' : '＋ 填写' }}</button>
        </div>
        <div v-else class="row">
          <input id="docName" v-model="state.doc.docKey" type="text" placeholder="例如 第三章 · 雪夜" autocomplete="off" spellcheck="false" @change="onDocChange">
          <button type="button" class="ghost-btn" @click="stopEdit('docKey')">收起</button>
        </div>
        <input v-if="!editing.docKey" id="docNameHidden" type="hidden" v-model="state.doc.docKey" @change="onDocChange">
        <p v-if="editing.docKey" class="mini">同名章节共用记忆。</p>
      </div>
    </details>

    <details class="group">
      <summary>文档类型与时间基准</summary>
      <div class="body">
        <div class="field-mini"><b>文档类型</b></div>
        <div v-if="!editing.typeKey" class="row">
          <span class="mini" style="flex:1">{{ docTypeLabel }}</span>
          <button type="button" class="ghost-btn" @click="startEdit('typeKey')">{{ state.doc.typeKey ? '修改' : '＋ 选择' }}</button>
        </div>
        <div v-else class="row">
          <select id="docType" v-model="state.doc.typeKey" @change="onDocChange">
            <option v-for="t in typeOptions" :key="t.value" :value="t.value">{{ t.label }}</option>
          </select>
          <button type="button" class="ghost-btn" @click="stopEdit('typeKey')">收起</button>
        </div>
        <p class="mini">不填按一般文档处理。{{ lawOn ? '' : '启用「法律条款」模块后，可选择「法律条款」。' }}</p>

        <div class="field-mini" style="margin-top:10px"><b>故事起点日期</b></div>
        <div v-if="!editing.baseDate" class="row">
          <span class="mini" style="flex:1">{{ labelOf('baseDate') }}</span>
          <button type="button" class="ghost-btn" @click="startEdit('baseDate')">{{ state.doc.baseDate ? '修改' : '＋ 填写' }}</button>
        </div>
        <div v-else class="row">
          <input id="baseDate" v-model="state.doc.baseDate" type="text" placeholder="2026-01-01" autocomplete="off" spellcheck="false" @change="onBaseDate">
          <button type="button" class="ghost-btn" @click="stopEdit('baseDate')">收起</button>
        </div>
        <p v-if="editing.baseDate" class="mini">仅当原文使用「第一天 / 最后一天」等相对日期时需要填写。</p>
      </div>
    </details>

    <details class="group">
      <summary>记忆 <span class="mini">（当前 {{ getMem().entries ? getMem().entries.length : 0 }} 条）</span></summary>
      <div class="body">
        <p id="memStats" class="mini">{{ state.memText }}</p>
        <div class="row">
          <button type="button" id="memExport" @click="onMemExport">导出</button>
          <button type="button" id="memImport" @click="onMemPick">导入</button>
          <button type="button" id="memClear" @click="askClearMemory">清空…</button>
        </div>
        <input id="memFile" ref="memFileInput" type="file" hidden @change="onMemFile">
        <p class="mini">记忆文件可在其他设备导入；文件可能包含原文片段，分享前请检查。</p>
      </div>
    </details>

    <details class="group" :open="devOpen" @toggle="devOpen = $event.target.open">
      <summary>开发者选项<span class="devtag">调试</span></summary>
      <div class="body">
        <div class="row">
          <select id="samples" v-model="sampleSel" @change="onSample">
            <option value="">载入示例…</option>
            <option v-for="c in SAMPLES" :key="c.id" :value="c.id">{{ c.name }}</option>
          </select>
        </div>
        <div class="row">
          <button type="button" class="ghost-btn" id="copy" @click="onCopyPrompt">复制叙事提示词</button>
          <button type="button" class="ghost-btn" id="copyLaw" @click="onCopyLawPrompt">复制法律提示词</button>
        </div>
        <details class="group" style="margin:0 0 8px">
          <summary>查看提示词全文</summary>
          <div class="body">
            <pre id="promptText" class="help">{{ PROMPT }}</pre>
            <pre id="lawPromptText" class="help">{{ LAW_PROMPT }}</pre>
          </div>
        </details>
        <div class="field-mini"><b>中间语言（调试用）</b></div>
        <textarea id="ir" v-model="state.ir" placeholder="模型整理出的结构会显示在这里，一般不用动"></textarea>
        <div class="row">
          <button type="button" id="run" @click="onManual">用这段结构重新检查</button>
          <button type="button" class="ghost-btn" id="clear" @click="onClearAll">清空</button>
        </div>
        <p class="mini">仅供测试与排错使用，正常检查无需修改。</p>
      </div>
    </details>

    <ConfirmSheet
      v-if="memClear"
      title="清空全部记忆"
      text="已记录的「确实有问题 / 不是问题 / 拿不准」标注都会被清除，且无法恢复。可先导出备份。"
      ok-label="清空"
      @ok="doClearMemory"
      @cancel="memClear = false"
    />
  </section>
</template>
