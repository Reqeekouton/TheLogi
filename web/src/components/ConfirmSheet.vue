<script setup>
defineProps({
  title: { type: String, default: '' },
  text: { type: String, default: '' },
  okLabel: { type: String, default: '确定' },
  cancelLabel: { type: String, default: '取消' },
});
defineEmits(['ok', 'cancel']);
</script>

<template>
  <div class="sheet-mask" @click.self="$emit('cancel')">
    <div class="sheet-card" role="dialog" aria-modal="true">
      <h2>{{ title }}</h2>
      <p class="sheet-text">{{ text }}</p>
      <div class="row">
        <button type="button" class="primary" @click="$emit('ok')">{{ okLabel }}</button>
        <button type="button" @click="$emit('cancel')">{{ cancelLabel }}</button>
      </div>
    </div>
  </div>
</template>
