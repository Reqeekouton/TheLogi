<script setup>
/*
 * 设置页（UI 改版）：
 *   - AI 设置放最上面、平铺显示（不再折叠）
 *   - 外观三档等宽居中
 *   - 模块 / 关于与更新 是列表入口，点击进入二级页
 *   - 不在这里放「模块」开关（在 更多功能 → 模块）
 */
import { ref } from 'vue';
import { state, toast } from '../store.js';
import { CC } from '../kernel.js';
import { PRESETS, maskKey, keyProblem, keyWarning } from '../lib/config.js';
import { saveCfg, clearKey } from '../lib/cfgStore.js';
import { setTheme } from '../lib/theme.js';
import { testConnection } from '../lib/ai.js';
import {
  checkUpdate, openUpdateUrl, currentVersionCode,
} from '../lib/update.js';
import Icon from '../components/Icon.vue';

const version = CC.VERSION;
const versionCode = currentVersionCode();

const testing = ref(false);
const checking = ref(false);
const updateOpen = ref(false);
const aboutOpen = ref(false);

function fpInfo() {
  const c = state.cfg;
  const bad = keyProblem(c);
  const warn = keyWarning(c);
  if (!c.key) return { cls: 'hint', text: '还没有保存 Key。' };
  if (bad) return { cls: 'hint bad', text: '⚠ ' + bad };
  if (warn) return { cls: 'hint warn', text: '已填 ' + maskKey(c.key) + ' · ' + warn };
  return { cls: 'hint', text: '已填 ' + maskKey(c.key) + ' · 请求时直连你填的地址。' };
}

function chooseTheme(v) { setTheme(v); }

/* 选服务商预设：填好地址和模型（不再静默弹提示）。 */
function onProvider(ev) {
  const id = ev.target.value;
  const p = PRESETS.find(function (x) { return x.id === id; });
  if (p) {
    if (p.base) { state.cfg.baseUrl = p.base; state.cfg.model = p.model || ''; }
  }
  ev.target.value = '';
}

function onSave() { saveCfg(); }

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

function onClearKey() { clearKey(); }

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

function openUpdate() {
  updateOpen.value = true;
  onCheckUpdate();
}

function go(id) { if (id === 'modules') { state.from = 'settings'; } state.view = id; }
</script>

<template>
  <section class="view view-settings">
    <div class="page-hd"><h2>设置</h2></div>

    <!-- AI 设置：放最上面、平铺显示 -->
    <div class="panel" id="aiPanel">
      <h3>AI 设置</h3>
      <p class="mini" style="margin:0 0 10px">填好这里才能使用 AI 抽取。Key 只保存在本机；抽取与复核会把原文发送给你选择的 AI 服务商。</p>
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
        <p id="keyFp" :class="fpInfo().cls">{{ fpInfo().text }}</p>

        <label class="switch">
          <input id="useReview" type="checkbox" v-model="state.cfg.review">
          <span>让 AI 复核一遍（多一次请求，能认出伏笔、反转这类"故意的不一致"）</span>
        </label>

        <div class="row">
          <button type="button" id="saveCfg" class="primary" @click="onSave">保存设置</button>
          <button type="button" id="testCfg" :disabled="testing" @click="onTest">{{ testing ? '测试中…' : '测一下连接' }}</button>
          <button type="button" id="clearKey" @click="onClearKey">清除 Key</button>
        </div>
      </div>
    </div>

    <!-- 外观：三档等宽居中 -->
    <div class="panel" id="themePanel">
      <label><b>外观</b></label>
      <div class="seg" id="themeSeg">
        <button type="button" id="themeAuto" :class="{ active: state.theme === 'auto' }" @click="chooseTheme('auto')">跟随系统</button>
        <button type="button" id="themeLight" :class="{ active: state.theme === 'light' }" @click="chooseTheme('light')">日间</button>
        <button type="button" id="themeDark" :class="{ active: state.theme === 'dark' }" @click="chooseTheme('dark')">夜间</button>
      </div>
    </div>

    <!-- 模块入口 -->
    <div class="mod-row" style="cursor:pointer" id="modulesPanel" @click="go('modules')">
      <Icon name="puzzle" :size="20" />
      <div class="txt">
        <b>模块</b>
        <p>{{ state.modules.law ? '法律条款 已启用' : '全部关闭' }}（在「更多功能 → 模块」中管理）</p>
      </div>
      <Icon name="chevron-right" :size="18" />
    </div>

    <!-- 关于 -->
    <div class="mod-row" style="cursor:pointer" id="aboutRow" @click="aboutOpen = true">
      <Icon name="info" :size="20" />
      <div class="txt">
        <b>关于</b>
        <p>链检 ChainCheck v{{ version }} · versionCode {{ versionCode }}</p>
      </div>
      <Icon name="chevron-right" :size="18" />
    </div>
    <div v-if="aboutOpen" class="sheet-mask" id="aboutSheet" @click.self="aboutOpen = false">
      <div class="sheet-card" role="dialog" aria-modal="true">
        <h2>关于</h2>
        <p class="sheet-text">链检 ChainCheck，长文前后逻辑与设定一致性检查工具。</p>
        <p class="sheet-text">判定在本地内核完成，AI 只负责把正文整理成结构。</p>
        <p class="sheet-text">当前版本 v{{ version }} · versionCode {{ versionCode }}</p>
        <div class="row"><button type="button" @click="aboutOpen = false">关闭</button></div>
      </div>
    </div>

    <!-- 更新 -->
    <div class="mod-row" style="cursor:pointer" id="updateRow" @click="openUpdate">
      <Icon name="refresh-cw" :size="20" />
      <div class="txt">
        <b>更新</b>
        <p>检查新版本并下载</p>
      </div>
      <Icon name="chevron-right" :size="18" />
    </div>

    <div v-if="updateOpen" class="sheet-mask" id="updateSheet" @click.self="updateOpen = false">
      <div class="sheet-card" role="dialog" aria-modal="true">
        <h2>更新</h2>
        <p class="sheet-text">当前版本 v{{ version }} · versionCode {{ versionCode }}</p>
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
        <div class="row" style="margin-top:8px">
          <button type="button" @click="updateOpen = false">关闭</button>
        </div>
      </div>
    </div>
  </section>
</template>
