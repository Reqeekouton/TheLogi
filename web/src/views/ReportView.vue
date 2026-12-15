<script setup>
import { state } from '../store.js';
import { annotate } from '../lib/session.js';

function onClick(ev) {
  const btn = ev.target && ev.target.closest ? ev.target.closest('button[data-act]') : null;
  if (!btn) return;
  const card = btn.closest('.card');
  const cid = card && card.getAttribute('data-cid');
  if (!cid) return;
  annotate(cid, btn.getAttribute('data-act'));
}
</script>

<template>
  <section class="view view-report">
    <div v-if="state.reviewing" class="working">内核结果已经在了，正在让 AI 通读复核…</div>
    <div v-if="!state.reportHtml" class="notice">
      还没有结果。在「原文」里贴原文并点「AI 抽取并检查」；或手动填好 IR 后点「只用内核检查」。
    </div>
    <div v-else id="out" class="out" v-html="state.reportHtml" @click="onClick"></div>
  </section>
</template>
