<script setup>
import { ref, computed } from 'vue';
import { state, toast, LOG } from '../store.js';
import { CC } from '../kernel.js';
import { CASES, PROMPT } from '../data.js';
import { PRESETS, maskKey, keyProblem, keyWarning } from '../lib/config.js';
import { saveCfg, applyPreset, clearKey } from '../lib/cfgStore.js';
import {
  docChanged, loadSample, clearAll, saveTexts,
  importMemoryText, clearMemory, runWith, showError,
} from '../lib/session.js';
import { exportMemoryFile, copyText } from '../lib/exportFile.js';
import { readFileAsText } from '../lib/files.js';
import { setTheme } from '../lib/theme.js';
import { testConnection } from '../lib/ai.js';
import {
  checkUpdate, getManifestUrl, setManifestUrl, openUpdateUrl, currentVersionCode,
} from '../lib/update.js';

const version = CC.VERSION;
const versionCode = currentVersionCode();

const DOC_TYPES = [
  { value: '', label: '不归类' },
  { value: '小说', label: '小说 / 故事' },
  { value: '论辩', label: '论辩 / 说明' },
  { value: '设定', label: '设定集' },
  { value: '其他', label: '其他' },
];

const memFileInput = ref(null);
const testing = ref(false);
const checking = ref(false);
const sampleSel = ref('');
const updUrl = ref(getManifestUrl());

const fp = computed(function () {
  const c = state.cfg;
  const bad = keyProblem(c);
  const warn = keyWarning(c);
  if (!c.key) return { cls: 'hint', text: '还没有保存 Key。' };
  if (bad) return { cls: 'hint bad', text: '⚠ ' + bad };
  if (warn) return { cls: 'hint warn', text: '已填 ' + maskKey(c.key) + ' · ' + warn };
  return { cls: 'hint', text: '已填 ' + maskKey(c.key) + ' · 请求时直连你填的地址。' };
});

function chooseTheme(v) {
  setTheme(v);
}

function onProvider(ev) {
  const id = ev.target.value;
  applyPreset(id);
  ev.target.value = '';
}

function onSave() {
  saveCfg();
}

async function onTest() {
  testing.value = true;
  try {
    const r = await testConnection(state.cfg);
    if (r.blocked) toast('Key 这栏不对，看红字');
    else if (r.ok) toast('连接正常 · ' + r.ms + 'ms');
    else if (r.hint) toast(r.hint.length > 30 ? r.hint.slice(0, 28) + '…' : r.hint);
  } finally {
    testing.value = false;
  }
}

function onClearKey() {
  clearKey();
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
    toast('还没有 IR。点「检查」里的「AI 抽取并检查」，或手动粘贴 JSON。');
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
  copyText(PROMPT, '提示词已复制');
}

function onClearAll() {
  clearAll();
}

async function onCheckUpdate() {
  checking.value = true;
  try {
    const r = await checkUpdate({ auto: false });
    if (r.status === 'new') toast('发现新版本 ' + ((r.result && r.result.versionName) || ''));
    else if (r.status === 'latest') toast('已是最新');
    else if (r.status === 'unconfigured') toast('还没有配置更新地址');
    else if (r.status === 'error') toast('检查更新失败');
  } finally {
    checking.value = false;
  }
}

function onDownload() {
  if (state.update.result) openUpdateUrl(state.update.result.url);
}

function onSaveManifest() {
  const v = setManifestUrl(updUrl.value);
  updUrl.value = v;
  toast(v ? '更新地址已保存' : '已清空更新地址（用默认）');
}
</script>

<template>
  <section class="view view-settings">
    <div class="panel">
      <label><b>外观</b></label>
      <div class="seg">
        <button type="button" id="themeAuto" :class="{ active: state.theme === 'auto' }" @click="chooseTheme('auto')">跟随系统</button>
        <button type="button" id="themeLight" :class="{ active: state.theme === 'light' }" @click="chooseTheme('light')">日间</button>
        <button type="button" id="themeDark" :class="{ active: state.theme === 'dark' }" @click="chooseTheme('dark')">夜间</button>
      </div>
    </div>

    <details class="panel" open>
      <summary>AI 设置（自带服务商与 Key）</summary>
      <div class="field-grid">
        <label>服务商</label>
        <select id="provider" :value="''" @change="onProvider">
          <option value="">选择预设…</option>
          <option v-for="p in PRESETS" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>

        <label>接口地址（OpenAI 兼容，照服务商文档给的 base_url 填）</label>
        <input id="baseUrl" type="url" v-model="state.cfg.baseUrl" placeholder="https://api.deepseek.com" autocomplete="off" spellcheck="false">

        <label>模型</label>
        <input id="model" type="text" v-model="state.cfg.model" placeholder="deepseek-flash" autocomplete="off" spellcheck="false">

        <label>API Key</label>
        <input id="apiKey" type="password" v-model="state.cfg.key" placeholder="sk-..." autocomplete="off" spellcheck="false">
        <p id="keyFp" :class="fp.cls">{{ fp.text }}</p>

        <label class="switch">
          <input id="useReview" type="checkbox" v-model="state.cfg.review">
          <span>让 AI 复核一遍（多一次请求，能认出伏笔、反转这类"故意的不一致"）</span>
        </label>

        <div class="row">
          <button type="button" id="saveCfg" @click="onSave">保存设置</button>
          <button type="button" id="testCfg" :disabled="testing" @click="onTest">{{ testing ? '测试中…' : '测一下连接' }}</button>
          <button type="button" id="clearKey" @click="onClearKey">清除 Key</button>
        </div>
        <p class="hint">Key 只存在这台手机的本地存储里，请求时直连你填的服务商。原文会发给该服务商，不经过其他地方。</p>
      </div>
    </details>

    <details class="panel">
      <summary>文档归属与记忆</summary>
      <label>文档名<span class="hint" style="display:inline">（同一个名字的文档共用记忆）</span></label>
      <input id="docName" type="text" v-model="state.doc.docKey" placeholder="例如 第三章 · 雪夜" autocomplete="off" spellcheck="false" @change="onDoc">

      <label>作品 / 世界<span class="hint" style="display:inline">（同一部作品的各章共用记忆）</span></label>
      <input id="workName" type="text" v-model="state.doc.workKey" placeholder="例如 青崖纪" autocomplete="off" spellcheck="false" @change="onDoc">

      <label>文档类型<span class="hint" style="display:inline">（同类文档共用记忆）</span></label>
      <select id="docType" v-model="state.doc.typeKey" @change="onDoc">
        <option v-for="t in DOC_TYPES" :key="t.value" :value="t.value">{{ t.label }}</option>
      </select>

      <label>故事起点日期<span class="hint" style="display:inline">（可选，YYYY-MM-DD；填了才能用故事时间里的 start / end）</span></label>
      <input id="baseDate" type="text" v-model="state.doc.baseDate" placeholder="2026-01-01" autocomplete="off" spellcheck="false" @change="onDoc">

      <p class="hint" id="memStats">{{ state.memText }}</p>
      <div class="row">
        <button type="button" id="memExport" @click="onMemExport">导出记忆文件</button>
        <button type="button" id="memImport" @click="onMemPick">导入记忆文件</button>
        <button type="button" id="memClear" @click="onMemClear">清空记忆</button>
      </div>
      <input id="memFile" ref="memFileInput" type="file" hidden @change="onMemFile">
      <p class="hint">标注会同时记到「这篇」「这部作品」「这类文档」三处，所以下一章遇到同类问题会直接用上。导出后可以换手机继续。</p>
    </details>

    <details class="panel">
      <summary>中间语言 IR（可手动粘贴 / 微调）</summary>
      <textarea id="ir" v-model="state.ir" placeholder="AI 生成的 chain-ir/0.1 JSON 会出现在这里，也可以自己贴" @input="saveTexts"></textarea>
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

    <details class="panel">
      <summary>查看抽取提示词</summary>
      <pre id="promptText" class="help">{{ PROMPT }}</pre>
    </details>

    <details class="panel">
      <summary>关于与更新</summary>
      <p class="hint">当前版本 v{{ version }} · versionCode {{ versionCode }}</p>
      <div class="row">
        <button type="button" id="checkUpdate" :disabled="checking" @click="onCheckUpdate">{{ checking ? '检查中…' : '检查更新' }}</button>
      </div>
      <p class="hint" id="updateMsg">{{ state.update.message }}</p>
      <div v-if="state.update.status === 'new' && state.update.result">
        <p class="hint">{{ state.update.result.versionName }}：{{ state.update.result.notes }}</p>
        <div class="row">
          <button type="button" id="updateDownloadSettings" class="primary" @click="onDownload">去下载</button>
        </div>
      </div>
      <label>更新地址（可改）</label>
      <input id="updateUrl" type="url" v-model="updUrl" placeholder="https://…/latest.json" autocomplete="off" spellcheck="false">
      <div class="row">
        <button type="button" id="saveUpdateUrl" @click="onSaveManifest">保存更新地址</button>
      </div>
      <p class="hint">默认用代码里的地址；这里填了就用你填的。清单是一份 latest.json，托管在 Cloudflare Pages / R2 上。</p>
    </details>
  </section>
</template>
