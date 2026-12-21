<script setup>
import { onMounted } from 'vue';
import { state } from './store.js';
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

const TABS = [
  { id: 'check', label: '检查', icon: 'pencil' },
  { id: 'settings', label: '设置', icon: 'settings' },
  { id: 'log', label: '反馈', icon: 'message-square-text' },
];
const version = CC.VERSION;

/* 底部 Tab 的高亮：检查页的二级页（更多功能 / 模块 / 高级设置）归到「检查」。 */
function activeTab() {
  const v = state.view;
  if (v === 'check' || v === 'more' || v === 'modules' || v === 'advanced') return 'check';
  if (v === 'settings') return 'settings';
  return 'log';
}

function go(id) {
  state.view = id;
  try { localStorage.setItem('chaincheck.tab.v1', id); } catch (e) { /* 忽略 */ }
}

/* 当前二级页的返回目标：从设置进模块 → 回设置；否则回更多功能 / 检查。 */
function back() {
  if (state.view === 'modules' || state.view === 'advanced') {
    state.view = state.from === 'settings' ? 'settings' : 'more';
    return true;
  }
  if (state.view === 'more') { state.view = 'check'; return true; }
  if (state.view === 'check' && state.checkTab === 'report') { state.checkTab = 'input'; return true; }
  return false;
}

onMounted(function () {
  boot();
  window.addEventListener('popstate', function () {
    if (back()) history.pushState(null, '');
  });
  try { history.pushState(null, ''); } catch (e) { /* 忽略 */ }
});

defineExpose({ back });
</script>

<template>
  <div class="app-shell">
    <header class="app-header">
      <h1>链检</h1>
      <span class="tag">alpha · 本地内核</span>
      <span class="ver">v{{ version }}</span>
    </header>

    <main class="views">
      <CheckView v-if="state.view === 'check'" />
      <MoreView v-else-if="state.view === 'more'" />
      <ModulesView v-else-if="state.view === 'modules'" />
      <AdvancedView v-else-if="state.view === 'advanced'" />
      <SettingsView v-else-if="state.view === 'settings'" />
      <LogView v-else />
    </main>

    <nav class="tabbar" aria-label="主导航">
      <button
        v-for="t in TABS"
        :key="t.id"
        type="button"
        :class="{ active: activeTab() === t.id }"
        @click="go(t.id)"
      >
        <span class="ico"><Icon :name="t.icon" :size="20" /></span>
        <span>{{ t.label }}</span>
      </button>
    </nav>

    <div class="toast" :class="{ show: state.toast.show }">{{ state.toast.msg }}</div>

    <!-- 发现新版本：打开软件后弹窗让用户选择 -->
    <div v-if="state.update.showDialog && state.update.result" class="sheet-mask" id="updateDialog">
      <div class="sheet-card" role="dialog" aria-modal="true">
        <h2>发现新版本 {{ state.update.result.versionName }}</h2>
        <p class="sheet-text">{{ state.update.result.notes || '有新版本可用。' }}</p>
        <div class="row" style="flex-direction:column">
          <button type="button" class="primary" id="updateNow" @click="updateDownloadNow">现在下载</button>
          <button type="button" id="updateLater" @click="updateLater">稍后下载</button>
          <button type="button" id="updateSkip" class="ghost-btn" @click="updateSkip">跳过本次更新</button>
        </div>
      </div>
    </div>
  </div>
</template>
