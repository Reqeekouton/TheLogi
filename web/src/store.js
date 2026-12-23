/*
 * 界面共享状态。跨标签页、跨组件都从这里读写。
 * 持久化的东西仍然走原来的 localStorage 键，格式不变。
 */
import { reactive } from 'vue';
import { LOG, log } from './lib/log.js';

export const state = reactive({
  view: 'check',
  /* 二级页的返回目标：从设置进模块时回设置，否则回更多功能。 */
  from: 'more',
  checkTab: 'input',
  text: '',
  ir: '',
  cfg: { baseUrl: '', model: '', key: '', review: true },
  /* 1.0.6：开发者模式（默认关）。关着时界面不出现调试/提示词/中间语言等开发者内容。 */
  devMode: false,
  doc: { docKey: '', workKey: '', typeKey: '', baseDate: '' },
  /* 模块开关（1.0.4）：持久化在 chaincheck.modules.v1，与 chaincheck.ai 分开。 */
  modules: { law: false },
  /* 最近一次结果是否来自法律模式（决定报告页是否显示免责声明等）。 */
  lastMod: 'narrative',
  reportHtml: '',
  /* 组件化报告的展示视图：CC.memory.apply 之后的 Result；0 节点 / 报错时为空。 */
  reportView: null,
  /* AI 抽取进行中（按钮禁用 + 结果区显示占位，不覆盖上次结果）。 */
  checkRunning: false,
  /*
   * 1.0.6 等待进度：一次检查的当前阶段。
   * active / phase / label / percent（估算，不是真实百分比）/ startedAt。
   * 阶段：prepare → sent → wait → parse → kernel → review → done。
   */
  task: {
    active: false,
    phase: '',
    label: '',
    percent: 0,
    startedAt: 0,
    phaseStartedAt: 0,
  },
  /* 当前结果对应的原文；原文改动后用来提示“结果可能过期”。 */
  textForResult: '',
  /*
   * 1.0.6：原文标注与详细报告的双向跳转。
   * focusCard：在「结果」页要滚动/高亮的卡片 id；
   * focusLine：在「原文」页要滚动/高亮的行号。
   * 由 ReportView / AnnotatedText 读取后自行清除。
   */
  focusCard: '',
  focusLine: 0,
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
    showDialog: false,
    manifestUrl: '',
    /* 1.0.7：自动检查频率（'1'/'3'/'7'/'30'/'never'）与发现更新时是否弹窗。 */
    freq: '1',
    notify: true,
  },
  toast: { msg: '', show: false },
});

let toastTimer = 0;

/* 1.0.6：所有页面切换走这里——写浏览器历史，系统返回手势/返回键能回到上一页。 */
/* 1.0.7：页面跳转统一走 App 的返回栈（App.vue 里 provide 的 pushView），
 * 不再写浏览器 history（Tab 切换不产生历史记录，二级页压栈、返回逐级退）。 */
let _pushView = null;
export function bindPushView(fn) { _pushView = fn; }
export function nav(view) {
  if (!view) return;
  if (_pushView) { _pushView(view); return; }
  state.view = view;
  try { localStorage.setItem('chaincheck.tab.v1', view); } catch (e) { /* 忽略 */ }
}

export function toast(msg) {
  state.toast.msg = msg;
  state.toast.show = true;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    state.toast.show = false;
  }, 1600);
}

export { LOG, log };
