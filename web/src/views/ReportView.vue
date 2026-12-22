<script setup>
/*
 * 结果页：内核结果 + 记忆分区的组件化渲染。
 * 报告内容全部来自 check.view（CC.memory.apply 之后的 Result），不再用 v-html 字符串。
 * 0 个节点 / 错误 / 提示仍是内核给出的 HTML 块（emptyPanel / showError），这里直接显示。
 */
import { computed, ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { state } from '../store.js';
import { annotate, getLastKernel, tickTaskProgress, TASK_LABELS } from '../lib/session.js';
import { reportModel } from '../lib/reportModel.js';
import {
  LAW_DISCLAIMER, LAW_LOW_CONFIDENCE, LAW_HARD_RULE_TEXT, LAW_WHY_TITLE,
  LAW_CHECKER_TEXT, LAW_CLOSE_HINT, lawKeysLine, isLawConflict,
} from '../lib/lawText.js';
import { checkerLabel, sourceLabel } from '../lib/techText.js';
import Icon from '../components/Icon.vue';
import AnnotatedText from '../components/AnnotatedText.vue';

/* 结果对象：reportView 是 CC.memory.apply 之后的 view；0 节点或报错时为空串。 */
const ZONE_LABEL = {
  alert: { label: '需要你处理', hint: '硬矛盾、把握也高。' },
  judge: { label: '值得看一眼', hint: '要么是缺前提，要么把握不足，也可能是故意的手法。' },
  hint: { label: '仅供参考', hint: '弱不一致，不改也能读。' },
  hidden: { label: '已按你的标注放起来', hint: '你以前标过同类问题不是问题。' },
};

const openWhy = ref({});
/* 1.0.6：卡片被原文行点击后高亮一下。 */
const flashCard = ref('');

const model = computed(function () {
  const v = state.reportView;
  if (!v || !Array.isArray(v.conflicts)) return null;
  return reportModel(v);
});

const emptyHtml = computed(function () {
  /* 组件化报告可用时（reportView 存在）不用字符串 HTML；只有 0 节点 / 报错 / 提示时才显示 reportHtml 块。 */
  if (state.reportView) return '';
  return state.reportHtml || '';
});

function lawInfo(c) {
  const info = LAW_CHECKER_TEXT[c.type] || null;
  const hard = c.severity === 1;
  /* 1.0.6：用户可见文案用中文检查方法名，不显示 plugin:law/... 或 law:... */
  const checkerName = checkerLabel(c.type) || sourceLabel(c.source);
  const checkerText = info ? info.text : (hard
    ? '本地规则按原文引文判出的硬矛盾。'
    : '本地规则的结构判定，不涉及法律效力。');
  return {
    lead: hard ? LAW_HARD_RULE_TEXT : LAW_LOW_CONFIDENCE,
    checkerName,
    checkerText,
    sourceText: sourceLabel(c.source),
    keys: lawKeysLine(c.keys),
    close: LAW_CLOSE_HINT,
  };
}

function toggleWhy(id) {
  openWhy.value[id] = !openWhy.value[id];
}

/* 1.0.6：原文标注点击后设置 focusCard → 滚动到对应卡片并高亮。 */
watch(function () { return state.focusCard; }, function (cid) {
  if (!cid) return;
  nextTick(function () {
    const el = document.querySelector('[data-cid="' + cid + '"]');
    if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    flashCard.value = cid;
    setTimeout(function () { if (flashCard.value === cid) flashCard.value = ''; }, 1400);
    state.focusCard = '';
  });
}, { immediate: true });

function onAct(cid, act) {
  annotate(cid, act);
}

/* 1.0.6：结果页内的原文标注点击 → 滚到对应卡片并高亮（同页内跳转）。 */
function jumpToCardFromAnnot(cid) {
  flashCard.value = cid;
  const el = document.querySelector('[data-cid="' + cid + '"]');
  if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(function () { if (flashCard.value === cid) flashCard.value = ''; }, 1400);
}

/* 1.0.6：卡片上的「第 N 行 · 回到原文」——同页内滚到下面的原文标注行并高亮。 */
function jumpToAnnot(c) {
  if (!c || !c.evidence || !c.evidence.length) return;
  let line = 0;
  c.evidence.forEach(function (e) { if (e.line && !line) line = e.line; });
  if (!line) return;
  const el = document.getElementById('annotLine' + line);
  if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  if (el) {
    el.classList.add('flash');
    setTimeout(function () { el.classList.remove('flash'); }, 1400);
  }
}

/* ---------- 1.0.6 等待进度 ---------- */
const PHASES = [
  { id: 'prepare', label: '准备请求' },
  { id: 'sent', label: '发送给 AI' },
  { id: 'wait', label: '等待回复' },
  { id: 'parse', label: '整理结果' },
  { id: 'kernel', label: '本地规则检查' },
  { id: 'review', label: 'AI 通读复核' },
  { id: 'done', label: '完成' },
];

const task = computed(function () { return state.task || {}; });
const taskActive = computed(function () { return !!(state.task && state.task.active); });

/* 当前阶段在阶段列表中的序号；wait 对应第 3 项。 */
const taskPhaseIndex = computed(function () {
  const id = (state.task && state.task.phase) || 'prepare';
  for (let i = 0; i < PHASES.length; i++) if (PHASES[i].id === id) return i;
  return 0;
});

const taskTick = ref(0);

/* 估算时间文字：根据阶段和已等待时长给一句人话（每秒随 taskTick 重算）。 */
const taskEstimate = computed(function () {
  taskTick.value; /* 订阅计时器，让文字每秒刷新。 */
  const t = state.task || {};
  if (!t.active) return '';
  const sec = Math.max(0, Math.round((Date.now() - (t.startedAt || Date.now())) / 1000));
  if (t.phase === 'wait') {
    return sec > 60 ? '比预计慢，但仍在等… · 已等待 ' + sec + ' 秒' : '预计 20–60 秒 · 已等待 ' + sec + ' 秒';
  }
  if (t.phase === 'review') return '复核约需 5–30 秒 · 已等待 ' + sec + ' 秒';
  if (t.phase === 'kernel' || t.phase === 'parse') return '马上就好 · 已等待 ' + sec + ' 秒';
  return '预计 20–60 秒 · 已等待 ' + sec + ' 秒';
});
const taskLabel = computed(function () {
  const t = state.task || {};
  return t.label || TASK_LABELS[t.phase] || '正在处理…';
});
const taskPercent = computed(function () {
  const t = state.task || {};
  const p = typeof t.percent === 'number' ? t.percent : 0;
  return Math.max(0, Math.min(100, Math.round(p)));
});

let taskTimer = 0;
onMounted(function () {
  taskTimer = setInterval(function () {
    if (!taskActive.value) return;
    tickTaskProgress(Date.now());
    /* 每秒递增：让依赖 Date.now() 的估算文字/百分比跟着重算。 */
    taskTick.value += 1;
  }, 1000);
});
onBeforeUnmount(function () { if (taskTimer) clearInterval(taskTimer); });
</script>

<template>
  <section class="view view-report">
    <!-- 1.0.6 等待进度：阶段 + 时间估算，不是真实百分比 -->
    <div v-if="taskActive" class="working-box" id="workingBox">
      <div class="stage">
        <b>{{ taskLabel }}</b>
        <span class="pct">{{ taskPercent }}%</span>
      </div>
      <div class="bar"><i :style="{ width: taskPercent + '%' }"></i></div>
      <div class="est">{{ taskEstimate }}</div>
      <div class="est2">进度按时间估算，不是真实百分比</div>
      <ul class="phase-list">
        <li
          v-for="(p, i) in PHASES"
          :key="p.id"
          :class="i < taskPhaseIndex ? 'done' : (i === taskPhaseIndex ? 'now' : 'todo')"
        >{{ p.label }}</li>
      </ul>
    </div>

    <div v-if="state.reviewing && !taskActive" class="working">检查结果已经在了，正在让 AI 通读复核…</div>

    <!-- 0 节点 / 错误 / 提示（内核给的是 HTML 块，保持原样显示） -->
    <div v-if="emptyHtml" id="out" class="out" v-html="emptyHtml"></div>

    <div v-else-if="!model" class="notice" id="out">
      还没有结果。在「原文」里贴原文并点「AI 抽取并检查」。
    </div>

    <div v-else id="out" class="out">
      <p v-if="model.law" class="note law-disclaimer" id="lawDisclaimer">{{ LAW_DISCLAIMER }}</p>
      <p v-if="model.dropped.length" class="note">
        {{ model.dropped.length }} 个片段因为引文在原文里找不到而被拒收（防 AI 编造）。
      </p>


      <div class="summary">
        <div class="stat" id="statHard"><b>{{ model.hard }}</b><span>硬矛盾</span></div>
        <div class="stat" id="statReminder"><b>{{ model.mid + model.weak }}</b><span>提醒</span></div>
        <div class="stat" id="statHidden"><b>{{ model.hiddenCount }}</b><span>已收起</span></div>
      </div>

      <p v-if="!model.total && !model.hiddenCount" class="ok">未发现可报告的冲突。</p>

      <template v-for="zone in ['alert', 'judge', 'hint']" :key="zone">
        <template v-if="model.groups[zone].length">
          <h3 class="zone" :class="'zone-' + zone">
            {{ ZONE_LABEL[zone].label }}
            <span>{{ model.groups[zone].length }} 处 · {{ ZONE_LABEL[zone].hint }}</span>
          </h3>
          <article
            v-for="c in model.groups[zone]"
            :key="c.id"
            class="card"
            :class="['sev' + c.severity, 'zone-' + zone, { flash: flashCard === c.id }]"
            :data-cid="c.id"
          >
            <header>
              <span class="badge">{{ c.severityLabel }}</span>
              <span v-if="c.lawType" class="src law-src">法律条款</span>
              <span v-if="c.source === 'ai'" class="src">AI 提出</span>
              <span v-if="c.userVerdict === 'error'" class="src ok-src">你确认过</span>
              <h3>{{ c.title }}</h3>
            </header>

            <button
              v-if="c.where"
              type="button"
              class="back-line"
              @click="jumpToAnnot(c)"
            >{{ c.where }} · 回到原文</button>

            <p v-if="c.where" class="where">{{ c.where }}</p>

            <ul v-if="c.evidence.length" class="ev">
              <li v-for="(e, i) in c.evidence" :key="i">
                <span class="q">{{ e.quote }}</span>
                <span class="meta">{{ e.line ? '第 ' + e.line + ' 行' : '原文片段' }}</span>
              </li>
            </ul>

            <p v-if="c.ai" class="ai" :class="c.ai.tone">{{ c.ai.text }}</p>

            <p class="detail"><b>判断依据：</b>{{ c.detail }}</p>
            <p v-if="c.suggestion" class="sugg"><b>建议</b>{{ c.suggestion }}</p>

            <details
              v-if="c.confidenceReasons.length || c.lawType || model.law"
              :open="!!openWhy[c.id]"
              class="why law-why"
              @click.stop
            >
              <summary @click.prevent="toggleWhy(c.id)">
                {{ c.lawType ? LAW_WHY_TITLE : '这个可信度是怎么来的' }}
              </summary>
              <div v-if="c.lawType || model.law" class="law-why-body">
                <p class="law-why-lead">{{ lawInfo(c).lead }}</p>
                <div class="law-why-row"><b>检查方法</b>：{{ lawInfo(c).checkerName }} {{ lawInfo(c).checkerText }}</div>
                <div v-if="lawInfo(c).keys" class="law-why-row"><b>检查了什么</b>：{{ lawInfo(c).keys }}</div>
                <div v-if="c.evidence.length" class="law-why-row"><b>原文依据</b></div>
                <ul v-if="c.evidence.length" class="ev">
                  <li v-for="(e, i) in c.evidence" :key="i">
                    <span class="q">{{ e.quote }}</span>
                    <span class="meta">{{ e.line ? '第 ' + e.line + ' 行' : '原文片段' }}</span>
                  </li>
                </ul>
                <div class="law-why-row"><b>怎么来的</b>：{{ c.detail }}</div>
                <div v-if="c.suggestion" class="law-why-row"><b>建议</b>：{{ c.suggestion }}</div>
                <div class="law-why-row law-why-close">{{ lawInfo(c).close }}</div>
              </div>
              <ul v-else-if="c.confidenceReasons.length" class="ev">
                <li v-for="(r, i) in c.confidenceReasons" :key="i"><span class="q">{{ r }}</span></li>
              </ul>
            </details>

            <div class="acts">
              <button type="button" data-act="error" @click="onAct(c.id, 'error')">确实有问题</button>
              <button type="button" data-act="not-error" @click="onAct(c.id, 'not-error')">不是问题</button>
              <button type="button" data-act="unsure" @click="onAct(c.id, 'unsure')">拿不准</button>
            </div>

            <details class="tech">
              <summary>技术细节（反馈用）</summary>
              <pre class="help">检查方法：{{ lawInfo(c).checkerName }}
来源：{{ lawInfo(c).sourceText }}
{{ c.tech }}</pre>
            </details>
          </article>
        </template>
      </template>

      <details v-if="model.hiddenCount" class="zone-hidden">
        <summary>{{ ZONE_LABEL.hidden.label }}（{{ model.hiddenCount }} 处）</summary>
        <p class="note">{{ ZONE_LABEL.hidden.hint }}</p>
        <article
          v-for="c in model.hidden"
          :key="c.id"
          class="card"
          :class="['sev' + c.severity, 'zone-hidden']"
          :data-cid="c.id"
        >
          <header>
            <span class="badge">{{ c.severityLabel }}</span>
            <span v-if="c.lawType" class="src law-src">法律条款</span>
            <h3>{{ c.title }}</h3>
          </header>
          <ul v-if="c.evidence.length" class="ev">
            <li v-for="(e, i) in c.evidence" :key="i">
              <span class="q">{{ e.quote }}</span>
              <span class="meta">{{ e.line ? '第 ' + e.line + ' 行' : '原文片段' }}</span>
            </li>
          </ul>
          <p class="detail">{{ c.detail }}</p>
          <details v-if="c.lawType || model.law" class="why law-why" :open="!!openWhy[c.id]" @click.stop>
            <summary @click.prevent="toggleWhy(c.id)">{{ LAW_WHY_TITLE }}</summary>
            <div class="law-why-body">
              <p class="law-why-lead">{{ lawInfo(c).lead }}</p>
              <div class="law-why-row"><b>检查方法</b>：{{ lawInfo(c).checkerName }} {{ lawInfo(c).checkerText }}</div>
              <div v-if="c.evidence.length" class="law-why-row"><b>原文依据</b></div>
              <ul v-if="c.evidence.length" class="ev">
                <li v-for="(e, i) in c.evidence" :key="i"><span class="q">{{ e.quote }}</span></li>
              </ul>
              <div class="law-why-row"><b>怎么来的</b>：{{ c.detail }}</div>
              <div class="law-why-row law-why-close">{{ lawInfo(c).close }}</div>
            </div>
          </details>
          <div class="acts">
            <button type="button" data-act="reset" @click="onAct(c.id, 'reset')">恢复显示</button>
          </div>
        </article>
      </details>
    </div>

    <!-- 1.0.6：原文标注跟结果同页显示（不再单独折叠/换 Tab）；点带色行跳到对应卡片 -->
    <div v-if="model && model.total" class="panel annot-panel" id="annotPanel">
      <label><b>原文标注</b> <span class="mini">（点带色行看详细报告）</span></label>
      <AnnotatedText :model="model" @jump-card="jumpToCardFromAnnot" />
    </div>
  </section>
</template>
