<script setup>
/* 模块页：列出可开关的扩展模块（目前只有法律条款），开关前弹确认说明。 */
import { ref } from 'vue';
import { state } from '../store.js';
import { MODULE_DEFS, MODULE_COPY, setModule } from '../lib/modules.js';
import Icon from '../components/Icon.vue';
import ConfirmSheet from '../components/ConfirmSheet.vue';

const pending = ref(null);

function toggle(m) {
  pending.value = { id: m.id, on: !state.modules[m.id] };
}

function confirmToggle() {
  const p = pending.value;
  pending.value = null;
  if (p) setModule(p.id, p.on);
}

function labelOf(id) {
  const m = MODULE_DEFS.find(function (x) { return x.id === id; });
  return m ? m.label : id;
}

function go(id) {
  if (id === 'more') state.from = 'more';
  state.view = id;
}
/* 返回来源：从设置进入的模块页，返回设置页。 */
function backFrom() { return state.from === 'settings' ? 'settings' : 'more'; }
</script>

<template>
  <section class="view view-modules">
    <div class="page-hd">
      <h2>模块</h2>
      <button type="button" @click="go(backFrom())"><Icon name="arrow-left" :size="14" /> 返回</button>
    </div>
    <p class="mini" style="margin:0 0 8px">为检查添加规则集或文档类型。默认关闭，可按需启用。</p>

    <div v-for="m in MODULE_DEFS" :key="m.id" class="mod-row">
      <div class="txt">
        <b>{{ m.label }}</b>
        <p>{{ m.offText }}</p>
      </div>
      <button
        type="button"
        class="switch"
        :class="{ on: !!state.modules[m.id] }"
        role="switch"
        :aria-checked="!!state.modules[m.id]"
        :id="'moduleSwitch_' + m.id"
        :aria-label="'启用' + m.label"
        @click="toggle(m)"
      ><i></i></button>
    </div>

    <p class="mini" style="margin:10px 0 0">后续模块将在此列出。</p>

    <ConfirmSheet
      v-if="pending"
      :title="(pending.on ? '启用「' : '关闭「') + labelOf(pending.id) + '」'"
      :text="((MODULE_COPY && MODULE_COPY[pending.id]) || {})[pending.on ? 'on' : 'off'] || ''"
      :ok-label="pending.on ? '启用' : '关闭'"
      @ok="confirmToggle"
      @cancel="pending = null"
    />
  </section>
</template>
