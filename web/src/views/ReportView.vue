<script setup>
/*
 * 结果页：内核结果 + 记忆分区的组件化渲染。
 * 报告内容全部来自 check.view（CC.memory.apply 之后的 Result），不再用 v-html 字符串。
 * 0 个节点 / 错误 / 提示仍是内核给出的 HTML 块（emptyPanel / showError），这里直接显示。
 */
import { computed, ref } from 'vue';
import { state } from '../store.js';
import { annotate, getLastKernel } from '../lib/session.js';
import { reportModel } from '../lib/reportModel.js';
import {
  LAW_DISCLAIMER, LAW_LOW_CONFIDENCE, LAW_HARD_RULE_TEXT, LAW_WHY_TITLE,
  LAW_CHECKER_TEXT, LAW_CLOSE_HINT, lawKeysLine, isLawConflict,
} from '../lib/lawText.js';
import Icon from '../components/Icon.vue';

/* 结果对象：reportView 是 CC.memory.apply 之后的 view；0 节点或报错时为空串。 */
const ZONE_LABEL = {
  alert: { label: '需要你处理', hint: '硬矛盾、把握也高。' },
  judge: { label: '值得看一眼', hint: '要么是缺前提，要么把握不足，也可能是故意的手法。' },
  hint: { label: '仅供参考', hint: '弱不一致，不改也能读。' },
  hidden: { label: '已按你的标注放起来', hint: '你以前标过同类问题不是问题。' },
};

const openWhy = ref({});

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
  const checkerName = (info && info.checker) || String(c.source || '');
  const checkerText = info ? info.text : (hard
    ? ('内核内置规则（' + (c.type || '') + '）按原文引文判出的硬矛盾。')
    : ('内核内置检查器（' + (c.type || '') + '）的结构判定，不涉及法律效力。'));
  return {
    lead: hard ? LAW_HARD_RULE_TEXT : LAW_LOW_CONFIDENCE,
    checkerName,
    checkerText,
    keys: lawKeysLine(c.keys),
    close: LAW_CLOSE_HINT,
  };
}

function toggleWhy(id) {
  openWhy.value[id] = !openWhy.value[id];
}

function onAct(cid, act) {
  annotate(cid, act);
}
</script>

<template>
  <section class="view view-report">
    <div v-if="state.reviewing" class="working">内核结果已经在了，正在让 AI 通读复核…</div>

    <!-- 0 节点 / 错误 / 提示（内核给的是 HTML 块，保持原样显示） -->
    <div v-if="emptyHtml" id="out" class="out" v-html="emptyHtml"></div>

    <div v-else-if="!model" class="notice" id="out">
      还没有结果。在「原文」里贴原文并点「AI 抽取并检查」；或手动填好 IR 后点「只用内核检查」。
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
            :class="['sev' + c.severity, 'zone-' + zone]"
            :data-cid="c.id"
          >
            <header>
              <span class="badge">{{ c.severityLabel }}</span>
              <span v-if="c.lawType" class="src law-src">法律条款</span>
              <span v-if="c.source === 'ai'" class="src">AI 提出</span>
              <span v-if="c.userVerdict === 'error'" class="src ok-src">你确认过</span>
              <h3>{{ c.title }}</h3>
            </header>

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
                <div class="law-why-row"><b>检查器</b>：<code>{{ lawInfo(c).checkerName }}</code> {{ lawInfo(c).checkerText }}</div>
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
              <summary>详细信息</summary>
              <pre class="help">{{ c.tech }}</pre>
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
              <div class="law-why-row"><b>检查器</b>：<code>{{ lawInfo(c).checkerName }}</code> {{ lawInfo(c).checkerText }}</div>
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
  </section>
</template>
