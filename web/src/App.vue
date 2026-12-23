<script setup>
import { ref, computed, onMounted, onBeforeUnmount, provide } from 'vue';
import { state, nav, bindPushView } from './store.js';
import { CC } from './kernel.js';
import { boot } from './boot.js';
import CheckView from './views/CheckView.vue';
import MoreView from './views/MoreView.vue';
import ModulesView from './views/ModulesView.vue';
import AdvancedView from './views/AdvancedView.vue';
import SettingsView from './views/SettingsView.vue';
import LogView from './views/LogView.vue';
import Icon from './components/Icon.vue';
import { updateDownloadNow, updateLater, updateSkip } from './lib/update.js';
import { parseUpdateNotes } from './lib/updateNotes.js';
import { tickTaskProgress, flushTexts } from './lib/session.js';

/* 1.0.7：底部导航改成左右两个 Tab（检查 / 设置），中间是一个凸起的「+」返回首页。
 * 原「反馈」页并入设置 → 反馈与日志。 */
const TABS = [
  { id: 'check', label: '检查', icon: 'pencil' },
  { id: 'settings', label: '设置', icon: 'settings' },
];
const version = CC.VERSION;
const settingsRef = ref(null);
const updateNotes = computed(function () {
  return parseUpdateNotes(state.update.result && state.update.result.notes);
});
/* 供子页面压栈用（App 注入 provide）。 */

/* 底部 Tab 的高亮：检查页的二级页（更多功能 / 模块 / 高级设置）归到「检查」；
 * 设置承接旧的反馈页（log）。 */
function activeTab() {
  const v = state.view;
  if (v === 'check' || v === 'more' || v === 'modules' || v === 'advanced') return 'check';
  return 'settings';
}

/*
 * 1.0.7：返回逻辑按原生 App 的方式重写。
 * - 底部两个 Tab（检查 / 设置）互相切换只改视图，不往系统历史里塞记录（切 Tab 不算「进了一页」）。
 * - 二级页（更多功能 / 模块 / 高级设置）进栈；返回时按层级退回，来源地址写在 state.from。
 * - 检查子 Tab（原文 / 结果）不写历史；在「结果」上按返回回「原文」，符合 App 里「返回上一步」的直觉。
 * - 弹层（关于 / 更新 / 使用说明 / 更新提示）优先关闭。
 * - 最外层（检查首页）返回交给系统退出应用。
 */
let pageStack = [];

function tabOf(view) {
  if (view === 'check' || view === 'more' || view === 'modules' || view === 'advanced') return 'check';
  return 'settings';
}

function goTab(id) {
  /* 底部 Tab 切换：直接切，不写系统历史。 */
  flushTexts();
  pageStack = [];
  state.view = id;
  try { localStorage.setItem('chaincheck.tab.v1', id); } catch (e) { /* 忽略 */ }
}

/* 进入二级页：记录来源，压栈。 */
function pushView(id, from) {
  flushTexts();
  if (state.view === id) return;
  pageStack.push({ view: state.view, tab: state.checkTab });
  state.from = from || state.view;
  state.view = id;
  try { localStorage.setItem('chaincheck.tab.v1', id); } catch (e) { /* 忽略 */ }
}

/* 中间「+」：回到首页检查，并尽量回到「原文」输入页。 */
function goHome() {
  state.checkTab = 'input';
  pageStack = [];
  if (state.view === 'check') return;
  state.view = 'check';
  try { localStorage.setItem('chaincheck.tab.v1', 'check'); } catch (e) { /* 忽略 */ }
}

/* 返回一步：先弹层，再按返回栈退一级，再按层级规则兜底。返回 false 表示已到最外层（交给系统退出）。 */
function back() {
  if (closeTopOverlay()) return true;
  if (pageStack.length) {
    const prev = pageStack.pop();
    state.view = prev.view;
    if (prev.view === 'check') state.checkTab = prev.tab || 'input';
    try { localStorage.setItem('chaincheck.tab.v1', prev.view); } catch (e) { /* 忽略 */ }
    return true;
  }
  if (state.view === 'modules' || state.view === 'advanced') {
    state.view = state.from === 'settings' ? 'settings' : 'more';
    return true;
  }
  if (state.view === 'more') { state.view = 'check'; return true; }
  if (state.checkTab === 'report') { state.checkTab = 'input'; return true; }
  return false;
}

/* 1.0.7：返回手势先关掉打开的弹层 / 展开区，再退页面。
 * 返回 true 表示「已经处理了这次返回」。 */
function closeTopOverlay() {
  /* 更新提示弹窗（应用级） */
  if (state.update.showDialog) { state.update.showDialog = false; return true; }
  /* 设置页里的关于 / 更新弹层与使用说明：由 SettingsView 暴露的方法关闭。 */
  const sv = settingsRef.value;
  if (sv && typeof sv.closeTopSheet === 'function' && sv.closeTopSheet()) return true;
  return false;
}

/* 1.0.7：给原生返回键（MainActivity）用的入口。
 * 返回 true 表示这次返回已消费（关弹层 / 退一级页面），false 表示已到最外层，原生结束应用。 */
function chainBack() {
  return back();
}

/* 1.0.6：切到后台再回来时，按已等待时间把估算进度刷新到当前位置。
 * 请求本身若有原生保活（前台服务）会继续；这里只保证回来看到的是正确阶段，不是卡在 0%。 */
function onVisibilityChange() {
  if (typeof document === 'undefined') return;
  /* 1.0.7：切到后台立即把原文落盘，避免防抖窗口内丢内容。 */
  if (document.visibilityState === 'hidden') flushTexts();
  if (document.visibilityState === 'visible' && state.task && state.task.active) {
    tickTaskProgress(Date.now());
  }
}

bindPushView(pushView);
provide('pushView', pushView);

onMounted(function () {
  boot();
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibilityChange);
  /* 1.0.7：页面被隐藏 / 关闭前落盘。 */
  window.addEventListener('pagehide', flushTexts);
  window.addEventListener('beforeunload', flushTexts);
  /* 1.0.7：原生返回键会调 window.__chainBack()，先关弹层再退页面。 */
  window.__chainBack = chainBack;
});

onBeforeUnmount(function () {
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibilityChange);
  /* 1.0.7：离开应用前落盘未保存的输入。 */
  flushTexts();
  if (window.__chainBack === chainBack) { try { delete window.__chainBack; } catch (e) { /* 忽略 */ } }
});

defineExpose({ back });
</script>

<template>
  <div class="app-shell">
    <main class="views">
      <CheckView v-if="state.view === 'check'" />
      <MoreView v-else-if="state.view === 'more'" />
      <ModulesView v-else-if="state.view === 'modules'" />
      <AdvancedView v-else-if="state.view === 'advanced'" />
      <SettingsView v-else-if="state.view === 'settings'" ref="settingsRef" />
      <LogView v-else />
    </main>

    <nav class="tabbar" :class="{ 'on-check': activeTab() === 'check' }" aria-label="主导航">
      <button
        v-for="t in TABS"
        :key="t.id"
        type="button"
        :class="{ active: activeTab() === t.id }"
        @click="goTab(t.id)"
      >
        <span class="ico"><Icon :name="t.icon" :size="20" /></span>
        <span>{{ t.label }}</span>
      </button>
      <button
        type="button"
        class="tab-fab"
        :class="{ active: activeTab() === 'check' }"
        aria-label="回到首页检查"
        @click="goHome"
      ><span class="fab-plus">+</span></button>
    </nav>

    <div class="toast" :class="{ show: state.toast.show }">{{ state.toast.msg }}</div>

    <!-- 发现新版本：打开软件后弹窗让用户选择 -->
    <div v-if="state.update.showDialog && state.update.result" class="sheet-mask" id="updateDialog">
      <div class="sheet-card" role="dialog" aria-modal="true">
        <h2>发现新版本 {{ state.update.result.versionName }}</h2>
        <div class="notes-box" v-if="!updateNotes.empty">
          <template v-for="(sec, si) in updateNotes.sections" :key="si">
            <h3 class="notes-h" v-if="sec.name">{{ sec.name }}</h3>
            <ul class="notes-list" v-if="sec.items.length">
              <li v-for="(it, ii) in sec.items" :key="ii">{{ it }}</li>
            </ul>
          </template>
          <p class="notes-p" v-for="(par, pi) in updateNotes.paragraphs" :key="'p' + pi">{{ par }}</p>
        </div>
        <p v-else class="sheet-text">有新版本可用。</p>
        <div class="row" style="flex-direction:column">
          <button type="button" class="primary" id="updateNow" @click="updateDownloadNow">现在下载</button>
          <button type="button" id="updateLater" @click="updateLater">稍后下载</button>
          <button type="button" id="updateSkip" class="ghost-btn" @click="updateSkip">跳过本次更新</button>
        </div>
      </div>
    </div>
  </div>
</template>
