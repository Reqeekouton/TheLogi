<script setup>
/*
 * 设置页（UI 改版）：
 *   - AI 设置放最上面、平铺显示（不再折叠）
 *   - 外观三档等宽居中
 *   - 模块 / 关于与更新 是列表入口，点击进入二级页
 *   - 不在这里放「模块」开关（在 更多功能 → 模块）
 */
import { ref, computed } from 'vue';
import { state, toast , nav } from '../store.js';
import { CC } from '../kernel.js';
import { PRESETS, maskKey, keyProblem, keyWarning } from '../lib/config.js';
import { saveCfg, clearKey } from '../lib/cfgStore.js';
import { setTheme } from '../lib/theme.js';
import { testConnection } from '../lib/ai.js';
import {
  checkUpdate, openUpdateUrl, currentVersionCode,
  UPDATE_FREQS, getUpdatePrefs, setUpdatePrefs,
} from '../lib/update.js';
import Icon from '../components/Icon.vue';
import LogSection from './LogView.vue';
import { copyText } from '../lib/exportFile.js';
import { parseUpdateNotes } from '../lib/updateNotes.js';
import { openExternal } from '../lib/native.js';

const version = CC.VERSION;
const versionCode = currentVersionCode();

const testing = ref(false);
const checking = ref(false);
const updateOpen = ref(false);
const aboutOpen = ref(false);
const helpOpen = ref(false);
/* 1.0.7：原底栏「反馈」页拆成两条入口：日志（导出/复制/分享）与社区（QQ 群）。 */
const logsOpen = ref(false);
function onCopyGroup() {
  copyText('1138711118', '已复制群号 1138711118，打开 QQ 粘贴搜索即可加入');
}
function goGithub() {
  openExternal('https://github.com/Reqeekouton/TheLogic').catch(function () { toast('打不开 GitHub'); });
}

/* 1.0.7：更新设置（多久查一次 / 是否弹窗），持久化在 chaincheck.update.v1。 */
const prefs = ref(getUpdatePrefs());
/* 设置页里显示的更新说明也按「小节 + 条目」渲染，手机上不糊成一串。 */
const errNotes = computed(function () {
  return parseUpdateNotes(state.update.result && state.update.result.notes);
});
state.update.freq = prefs.value.freq;
state.update.notify = prefs.value.notify;
function onFreq(ev) {
  const p = setUpdatePrefs({ freq: ev.target.value });
  prefs.value = p;
  state.update.freq = p.freq;
  state.update.notify = p.notify;
}
function onNotify(on) {
  const p = setUpdatePrefs({ notify: !!on });
  prefs.value = p;
  state.update.freq = p.freq;
  state.update.notify = p.notify;
}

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

function go(id) { if (id === 'modules') { state.from = 'settings'; } nav(id); }

/* 1.0.7：设置页小提示，点一下展开/收起。 */
const tips = ref({});
function toggleTip(k) { tips.value[k] = !tips.value[k]; }
function tipOpen(k) { return !!tips.value[k]; }

/* 1.0.7：系统返回手势先关弹层（由 App.vue 调用）。
 * 优先级：使用说明 → 关于 → 更新。返回 true 表示这次返回已被消费。 */
function closeAbout() { aboutOpen.value = false; helpOpen.value = false; }
function closeUpdate() { updateOpen.value = false; }
function closeTopSheet() {
  if (helpOpen.value) { helpOpen.value = false; return true; }
  if (aboutOpen.value) { closeAbout(); return true; }
  if (updateOpen.value) { closeUpdate(); return true; }
  return false;
}
defineExpose({ closeTopSheet });
</script>

<template>
  <section class="view view-settings">
    <div class="page-hd">
      <h2>设置</h2>
    </div>

    <!-- AI 设置：硬朗的列表行，不加外框 -->
    <div class="settings-group" id="aiPanel">
      <div class="settings-group-label">AI 设置</div>

      <div class="field-grid">
        <label for="provider">服务商</label>
        <select id="provider" :value="''" @change="onProvider">
          <option value="">选择预设…</option>
          <option v-for="p in PRESETS" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select>

        <label for="baseUrl">接口地址</label>
        <input id="baseUrl" type="url" v-model="state.cfg.baseUrl" placeholder="https://api.deepseek.com" autocomplete="off" spellcheck="false">

        <label for="model">模型</label>
        <input id="model" type="text" v-model="state.cfg.model" placeholder="deepseek-flash" autocomplete="off" spellcheck="false">

        <label for="apiKey">API Key</label>
        <input id="apiKey" type="password" v-model="state.cfg.key" placeholder="sk-..." autocomplete="off" spellcheck="false">
        <p id="keyFp" class="field-note" :class="fpInfo().cls">{{ fpInfo().text }}</p>

        <label class="switch-row">
          <input id="useReview" type="checkbox" v-model="state.cfg.review">
          <span>AI 复核<br><em>多一次请求，能认出伏笔、反转这类故意的不一致</em></span>
        </label>

        <p class="field-note">Key 只保存在本机。抽取与复核会把原文发送给 AI 服务商，判定在本地完成。</p>

        <div class="settings-actions">
          <button type="button" id="saveCfg" class="primary" @click="onSave">保存设置</button>
          <button type="button" id="testCfg" :disabled="testing" @click="onTest">{{ testing ? '测试中…' : '测一下连接' }}</button>
          <button type="button" id="clearKey" class="danger" @click="onClearKey">清除 Key</button>
        </div>
      </div>
    </div>

    <!-- 外观 -->
    <div class="settings-group" id="themePanel">
      <div class="settings-group-label">外观</div>
      <div class="seg" id="themeSeg">
        <button type="button" id="themeAuto" :class="{ active: state.theme === 'auto' }" @click="chooseTheme('auto')">跟随系统</button>
        <button type="button" id="themeLight" :class="{ active: state.theme === 'light' }" @click="chooseTheme('light')">日间</button>
        <button type="button" id="themeDark" :class="{ active: state.theme === 'dark' }" @click="chooseTheme('dark')">夜间</button>
      </div>
    </div>

    <!-- 功能入口列表 -->
    <div class="settings-group">
      <div class="settings-group-label">功能</div>

      <div class="settings-row" id="modulesPanel" @click="go('modules')">
        <Icon name="puzzle" :size="18" />
        <div class="settings-row-txt">
          <b>模块</b>
          <span>{{ state.modules.law ? '法律条款 已启用' : '全部关闭' }}</span>
        </div>
        <Icon name="chevron-right" :size="16" />
      </div>

      <div class="settings-row" id="logsRow" @click="logsOpen = !logsOpen">
        <Icon name="file" :size="18" />
        <div class="settings-row-txt">
          <b>日志</b>
          <span>导出、复制或分享运行日志</span>
        </div>
        <Icon name="chevron-right" :size="16" :style="{ transform: logsOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }" />
      </div>
      <div v-if="logsOpen" class="settings-expand" id="logsPanel">
        <LogSection />
      </div>

      <div class="settings-row" id="updateRow" @click="openUpdate">
        <Icon name="refresh-cw" :size="18" />
        <div class="settings-row-txt">
          <b>更新</b>
          <span>{{ prefs.freq === 'never' ? '不自动检查' : '每 ' + (prefs.freq === '1' ? '天' : prefs.freq + ' 天') + '自动检查' }}{{ prefs.notify ? ' · 发现新版本弹窗' : '' }}</span>
        </div>
        <Icon name="chevron-right" :size="16" />
      </div>

      <div class="settings-row" id="aboutRow" @click="aboutOpen = true">
        <Icon name="info" :size="18" />
        <div class="settings-row-txt">
          <b>关于</b>
          <span>v{{ version }} · versionCode {{ versionCode }}</span>
        </div>
        <Icon name="chevron-right" :size="16" />
      </div>
    </div>

    <!-- 关于弹层：应用信息 + 使用说明 -->
    <div v-if="aboutOpen" class="sheet-mask" id="aboutSheet" @click.self="closeAbout">
      <div class="sheet-card" role="dialog" aria-modal="true">
        <h2>关于</h2>
        <div class="about-card">
          <div class="about-name">链检 <span class="brand-script">ChainCheck</span></div>
          <div class="about-tag">alpha · 本地内核</div>
          <p class="sheet-text">长文前后逻辑与设定一致性检查工具。</p>
          <p class="sheet-text">判定在本地完成，AI 只负责把正文整理成结构。</p>
          <p class="sheet-text">v{{ version }} · versionCode {{ versionCode }}</p>
        </div>

        <div class="about-block">
          <div class="about-block-title">GitHub 仓库</div>
          <button type="button" class="about-repo" id="githubRepo" @click="goGithub">
            <span class="about-repo-txt">Reqeekouton/TheLogic</span>
            <Icon name="external-link" :size="16" />
          </button>
        </div>

        <div class="about-block" id="chatEntry">
          <div class="about-block-title">社区</div>
          <div class="chat-card">
            <span class="chat-logo" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="26" height="26" role="img" aria-label="QQ"><path fill="#fff" d="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.6 5.393.624 5.393 1.376 0 2.884-1.487 3.503-2.853 0 0 .151.482.49 1.115-.852.236-1.436.634-1.436 1.114 0 .799 1.393 1.448 3.111 1.448 1.031 0 1.948-.272 2.522-.7.574.428 1.49.7 2.522.7 1.718 0 3.111-.649 3.111-1.448 0-.48-.584-.878-1.436-1.114.339-.633.49-1.115.49-1.115.619 1.366 2.127 2.853 3.503 2.853 1.224 0 1.645-2.11.624-5.393z"/></svg>
            </span>
            <div class="chat-info">
              <span class="chat-no" id="qqGroupNo">1138711118</span>
            </div>
            <button type="button" class="chat-copy" id="copyGroup" @click="onCopyGroup">复制群号</button>
          </div>
          <p class="chat-hint">复制后打开 QQ，在「查找群」里粘贴搜索即可加入。</p>
        </div>

        <div class="about-links">
          <button type="button" class="about-link" @click="helpOpen = !helpOpen">{{ helpOpen ? '收起使用说明' : '查看使用说明' }}</button>
        </div>
        <div v-if="helpOpen" class="about-help">
          <p><b>1. 填写 AI 设置</b>：在「设置」填好接口地址、模型与 API Key，保存后「测一下连接」。</p>
          <p><b>2. 检查原文</b>：在「检查」页贴入正文或选择 .txt / .md 文件，选文档类型，点「AI 抽取并检查」。</p>
          <p><b>3. 查看结果</b>：切到「结果」，按红 / 橙 / 蓝分级看问题；点原文行或卡片可以互跳。</p>
          <p><b>4. 模块</b>：法律条款模块在「更多功能 → 模块」开启。</p>
        </div>
        <div class="row"><button type="button" @click="closeAbout">关闭</button></div>
      </div>
    </div>

    <!-- 更新弹层 -->
    <div v-if="updateOpen" class="sheet-mask" id="updateSheet" @click.self="closeUpdate">
      <div class="sheet-card" role="dialog" aria-modal="true">
        <h2>更新</h2>
        <p class="sheet-text">v{{ version }} · versionCode {{ versionCode }}</p>

        <div class="upd-form">
          <div class="upd-row">
            <span class="upd-label">检查更新</span>
            <select id="updateFreq" :value="prefs.freq" @change="onFreq">
              <option v-for="f in UPDATE_FREQS" :key="f.value" :value="f.value">{{ f.label }}</option>
            </select>
          </div>
          <div class="upd-row">
            <span class="upd-label">发现新版本时弹窗</span>
            <button type="button" class="switch upd-switch" :class="{ on: prefs.notify }" id="updateNotify"
              role="switch" :aria-checked="prefs.notify" aria-label="发现新版本时弹窗"
              @click="onNotify(!prefs.notify)"><i></i></button>
          </div>
          <p class="mini upd-tip">关闭自动检查后仍可手动检查；关掉弹窗后只在检查页顶部横幅提示。</p>
        </div>

        <div class="row">
          <button type="button" id="checkUpdate" class="wide" :disabled="checking" @click="onCheckUpdate">{{ checking ? '检查中…' : '立即检查更新' }}</button>
        </div>
        <p class="hint" id="updateMsg">{{ state.update.message }}</p>
        <div v-if="state.update.status === 'new' && state.update.result" class="update-result">
          <div class="notes-box" v-if="!errNotes.empty">
            <template v-for="(sec, si) in errNotes.sections" :key="si">
              <h3 class="notes-h" v-if="sec.name">{{ sec.name }}</h3>
              <ul class="notes-list" v-if="sec.items.length">
                <li v-for="(it, ii) in sec.items" :key="ii">{{ it }}</li>
              </ul>
            </template>
            <p class="notes-p" v-for="(par, pi) in errNotes.paragraphs" :key="'p' + pi">{{ par }}</p>
          </div>
          <p v-else class="hint">{{ state.update.result.versionName }}：{{ state.update.result.notes }}</p>
          <div class="row">
            <button type="button" id="updateDownloadSettings" class="primary" @click="onDownload">去下载</button>
          </div>
        </div>
        <div class="row" style="margin-top:8px">
          <button type="button" @click="closeUpdate">关闭</button>
        </div>
      </div>
    </div>
  </section>
</template>
