<script setup>
/* 更多功能：检查页的入口页，列出高级设置、模块和后续功能。 */
import { state } from '../store.js';
import Icon from '../components/Icon.vue';

function go(id) { if (id === 'modules' || id === 'advanced') state.from = 'more'; state.view = id; }
</script>

<template>
  <section class="view view-more">
    <div class="page-hd">
      <h2>更多功能</h2>
      <button type="button" @click="go('check')"><Icon name="arrow-left" :size="14" /> 返回</button>
    </div>
    <p class="mini" style="margin:0 0 8px">下列功能各自打开独立页面；新增功能也在此列出。</p>

    <div class="mod-row" style="cursor:pointer" data-go="advanced" @click="go('advanced')">
      <Icon name="sliders-horizontal" :size="20" />
      <div class="txt">
        <b>高级设置</b>
        <p>记录作品与章节、管理标注记忆、调试中间语言。</p>
      </div>
      <Icon name="chevron-right" :size="18" />
    </div>

    <div class="mod-row" style="cursor:pointer" data-go="modules" @click="go('modules')">
      <Icon name="puzzle" :size="20" />
      <div class="txt">
        <b>模块</b>
        <p>为检查添加规则集或文档类型，例如法律条款。默认关闭。</p>
      </div>
      <Icon name="chevron-right" :size="18" />
    </div>

    <div class="mod-row" style="opacity:.55">
      <Icon name="package-plus" :size="20" />
      <div class="txt">
        <b>后续功能</b>
        <p>新增的功能会在这里列出。</p>
      </div>
    </div>
  </section>
</template>
