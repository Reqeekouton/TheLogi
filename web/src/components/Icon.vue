<script setup>
/*
 * 统一图标组件：图标来自开源图标库 Lucide（@lucide/vue，ISC 协议）。
 * 用法：<Icon name="settings" :size="18" />
 * 这里集中维护名字到组件的映射，只打包用到的图标。
 */
import {
  Pencil, Settings, MessageSquareText, Boxes, SlidersHorizontal, Puzzle, ChevronRight,
  ArrowLeft, PackagePlus, FolderOpen, Copy, Trash2, Download, Upload, RefreshCw,
  Plus, X, Check, Info, TriangleAlert, CircleAlert, CircleCheck, ClipboardList, FlaskConical,
  FileText, Clock, Search, BookOpen, Brain, Wrench, ExternalLink,
  Users, MessageCircle, UserRound, Globe, Link2,
} from '@lucide/vue';

const MAP = {
  pencil: Pencil,
  settings: Settings,
  'message-square-text': MessageSquareText,
  boxes: Boxes,
  'sliders-horizontal': SlidersHorizontal,
  puzzle: Puzzle,
  'chevron-right': ChevronRight,
  'arrow-left': ArrowLeft,
  'package-plus': PackagePlus,
  'folder-open': FolderOpen,
  copy: Copy,
  'trash-2': Trash2,
  download: Download,
  upload: Upload,
  'refresh-cw': RefreshCw,
  plus: Plus,
  x: X,
  check: Check,
  info: Info,
  'triangle-alert': TriangleAlert,
  'circle-alert': CircleAlert,
  'circle-check': CircleCheck,
  clipboard: ClipboardList,
  flask: FlaskConical,
  file: FileText,
  clock: Clock,
  search: Search,
  book: BookOpen,
  brain: Brain,
  wrench: Wrench,
  'external-link': ExternalLink,
  users: Users,
  'message-circle': MessageCircle,
  'user-round': UserRound,
  globe: Globe,
  link: Link2,
};

defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 18 },
});
</script>

<template>
  <component :is="MAP[name]" :size="size" :stroke-width="2" aria-hidden="true" class="icon" />
</template>

<style scoped>
.icon { display: inline-block; vertical-align: -0.18em; flex: none; }
</style>
