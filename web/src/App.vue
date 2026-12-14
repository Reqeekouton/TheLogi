<script setup>
import { onMounted } from 'vue';
import { state } from './store.js';
import { CC } from './kernel.js';
import { boot } from './boot.js';
import CheckView from './views/CheckView.vue';
import ReportView from './views/ReportView.vue';
import SettingsView from './views/SettingsView.vue';
import LogView from './views/LogView.vue';

const TABS = [
  { id: 'check', label: '检查', icon: '✎' },
  { id: 'report', label: '报告', icon: '☰' },
  { id: 'settings', label: '设置', icon: '⚙' },
  { id: 'log', label: '日志', icon: '≡' },
];
const version = CC.VERSION;

function go(id) {
  state.view = id;
  try { localStorage.setItem('chaincheck.tab.v1', id); } catch (e) { /* 忽略 */ }
}

onMounted(function () {
  boot();
});
</script>

<template>
  <div class="app-shell">
    <header class="app-header">
      <h1>链检</h1>
      <span class="tag">alpha · 本地内核</span>
      <span class="ver">v{{ version }}</span>
    </header>

    <main class="views">
      <CheckView v-show="state.view === 'check'" />
      <ReportView v-show="state.view === 'report'" />
      <SettingsView v-show="state.view === 'settings'" />
      <LogView v-show="state.view === 'log'" />
    </main>

    <nav class="tabbar" aria-label="主导航">
      <button
        v-for="t in TABS"
        :key="t.id"
        type="button"
        :class="{ active: state.view === t.id }"
        @click="go(t.id)"
      >
        <span class="ico">{{ t.icon }}</span>
        <span>{{ t.label }}</span>
      </button>
    </nav>

    <div class="toast" :class="{ show: state.toast.show }">{{ state.toast.msg }}</div>
  </div>
</template>
