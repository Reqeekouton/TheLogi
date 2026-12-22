<script setup>
/*
 * 1.0.6：原文标注视图。
 * 把原文按行拆开，按每条可见冲突的 evidence[].line 聚合，行按最高级别着色：
 *   1 硬矛盾 → --hard，2 缺前提 → --mid，3 弱不一致 → --weak。
 * 点带色的行 → 发 jump-card 事件（由 CheckView 切到「结果」页并定位卡片）；
 * 报告卡片点「回到原文」→ CheckView 切回本页并定位行（通过 focusLine）。
 * 这个组件既用在「原文」子页（标注原文），也用在结果页的折叠区。
 */
import { computed, ref, watch, nextTick } from 'vue';
import { state } from '../store.js';

const props = defineProps({
  model: { type: Object, required: true },
  /* 是否显示图例与说明（原文页常驻显示，结果页折叠里也显示） */
  showLegend: { type: Boolean, default: true },
});
const emit = defineEmits(['jump-card']);

/* 行号 → { severity, cid, title }（同一行多处取最高级别）。 */
const marks = computed(function () {
  const map = {};
  const all = [];
  (props.model.groups.alert || []).forEach(function (c) { all.push(c); });
  (props.model.groups.judge || []).forEach(function (c) { all.push(c); });
  (props.model.groups.hint || []).forEach(function (c) { all.push(c); });
  all.forEach(function (c) {
    (c.evidence || []).forEach(function (e) {
      if (!e.line) return;
      const cur = map[e.line];
      if (!cur || c.severity < cur.severity) {
        map[e.line] = { severity: c.severity, cid: c.id, title: c.title };
      }
    });
  });
  return map;
});

const lines = computed(function () {
  const text = state.text || '';
  if (!text) return [];
  return text.split('\n');
});

const flashLine = ref(0);

function lineClass(no) {
  const m = marks.value[no];
  return m ? 'lv' + m.severity : '';
}
function lineOfTag(no) {
  const m = marks.value[no];
  if (!m) return '';
  return m.severity === 1 ? '硬矛盾' : (m.severity === 2 ? '缺前提' : '弱不一致');
}
function onLineClick(no) {
  const m = marks.value[no];
  if (!m) return;
  emit('jump-card', m.cid);
}

/* 外部（卡片「回到原文」）设置 focusLine 时：滚到并高亮这一行。 */
watch(function () { return state.focusLine; }, function (line) {
  if (!line) return;
  nextTick(function () {
    const el = document.getElementById('annotLine' + line);
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    flashLine.value = line;
    setTimeout(function () { flashLine.value = 0; }, 1400);
    state.focusLine = 0;
  });
}, { immediate: true });

defineExpose({ flashLine });
</script>

<template>
  <div class="annot-view" id="annotView">
    <div v-if="showLegend" class="legend">
      <span><i class="lv1"></i>硬矛盾（红）</span>
      <span><i class="lv2"></i>缺前提 · 值得看一眼（橙）</span>
      <span><i class="lv3"></i>弱不一致（蓝）</span>
    </div>
    <div class="annot">
      <div
        v-for="(ln, i) in lines"
        :id="'annotLine' + (i + 1)"
        :key="i"
        :class="['annot-line', lineClass(i + 1), { flash: flashLine === i + 1 }]"
        :data-card="marks[i + 1] ? marks[i + 1].cid : ''"
        @click="onLineClick(i + 1)"
      >
        <span class="no">{{ i + 1 }}</span>
        <span class="tx">{{ ln }}<span v-if="lineOfTag(i + 1)" class="tag">{{ lineOfTag(i + 1) }}</span></span>
      </div>
      <p v-if="!lines.length" class="annot-sub">还没有原文。</p>
    </div>
    <p class="annot-sub">点带色的行 → 跳到对应详细报告卡片；点卡片里「第 N 行 · 回到原文」→ 跳回这一行。同一行有多处问题时显示最高级别颜色。</p>
  </div>
</template>
