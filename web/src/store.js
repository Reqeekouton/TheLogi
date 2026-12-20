/*
 * 界面共享状态。跨标签页、跨组件都从这里读写。
 * 持久化的东西仍然走原来的 localStorage 键，格式不变。
 */
import { reactive } from 'vue';
import { LOG, log } from './lib/log.js';

export const state = reactive({
  view: 'check',
  checkTab: 'input',
  text: '',
  ir: '',
  cfg: { baseUrl: '', model: '', key: '', review: true },
  doc: { docKey: '', workKey: '', typeKey: '', baseDate: '' },
  /* 模块开关（1.0.4）：持久化在 chaincheck.modules.v1，与 chaincheck.ai 分开。 */
  modules: { law: false },
  /* 最近一次结果是否来自法律模式（决定报告页是否显示免责声明等）。 */
  lastMod: 'narrative',
  reportHtml: '',
  reviewing: false,
  memText: '',
  theme: 'auto',
  resolvedTheme: 'dark',
  nativeInfo: '',
  logPath: '',
  update: {
    status: 'idle',
    message: '',
    result: null,
    checkedAt: 0,
    showBanner: false,
    manifestUrl: '',
  },
  toast: { msg: '', show: false },
});

let toastTimer = 0;

export function toast(msg) {
  state.toast.msg = msg;
  state.toast.show = true;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    state.toast.show = false;
  }, 1600);
}

export { LOG, log };
