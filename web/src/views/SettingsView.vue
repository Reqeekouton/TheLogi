<script setup>
import { ref, computed } from 'vue';
import { state, toast } from '../store.js';
import { CC } from '../kernel.js';
import { PROMPT, LAW_PROMPT } from '../data.js';
import { PRESETS, maskKey, keyProblem, keyWarning } from '../lib/config.js';
import { saveCfg, applyPreset, clearKey } from '../lib/cfgStore.js';
import { setTheme } from '../lib/theme.js';
import { testConnection } from '../lib/ai.js';
import { MODULE_DEFS, setModule } from '../lib/modules.js';
import {
  checkUpdate, getManifestUrl, setManifestUrl, openUpdateUrl, currentVersionCode,
} from '../lib/update.js';

const version = CC.VERSION;
const versionCode = currentVersionCode();

const testing = ref(false);
const checking = ref(false);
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

/* 模块开关（1.0.4）：默认关闭，立刻持久化到 chaincheck.modules.v1。 */
function onModuleToggle(id, ev) {
  const on = !!(ev && ev.target && ev.target.checked);
  setModule(id, on);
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

    <details class="panel" id="modulesPanel">
      <summary>模块（默认关闭）</summary>
      <div v-for="m in MODULE_DEFS" :key="m.id" class="module-row">
        <label class="switch" :for="'module' + m.id" :id="'moduleRow_' + m.id">
          <input
            :id="'module' + m.id"
            type="checkbox"
            :checked="!!state.modules[m.id]"
            @change="onModuleToggle(m.id, $event)"
          >
          <span><b>{{ m.label }}</b></span>
        </label>
        <p class="hint" :id="'moduleHint_' + m.id">{{ state.modules[m.id] ? m.onText : m.offText }}</p>
      </div>
      <p class="hint">开启后，检查页「文档类型」里的「法律条款」和「法律条款模式」入口才会生效。原文（条款全文）会发送给你配置的 AI 服务商做抽取。</p>
    </details>

    <details class="panel">
      <summary>查看抽取提示词</summary>
      <pre id="promptText" class="help">{{ PROMPT }}</pre>
      <div v-if="state.modules.law">
        <label>法律版抽取提示词（chain-law/0.1，法律模式使用）</label>
        <pre id="lawPromptText" class="help">{{ LAW_PROMPT }}</pre>
      </div>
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
      <input id="updateUrl" type="url" v-model="updUrl" placeholder="https://…/lastest.json" autocomplete="off" spellcheck="false">
      <div class="row">
        <button type="button" id="saveUpdateUrl" @click="onSaveManifest">保存更新地址</button>
      </div>
      <p class="hint">默认用代码里的地址；这里填了就用你填的。清单是一份 lastest.json（文件名多了一个 s，Cloudflare 上就是这么放的），托管在 Cloudflare Pages / R2 上。</p>
    </details>
  </section>
</template>
