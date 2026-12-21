/*
 * 模块开关（1.0.4）。
 * 存储键 chaincheck.modules.v1，与 chaincheck.ai 分开，不改 AI 设置的结构：
 *   { "law": false }   —— 目前只有「法律条款」一个开关，默认关闭。
 * 状态字段在 store.js 的 state.modules（state.modules.law）。
 */
import { state, LOG } from '../store.js';

const KEY = 'chaincheck.modules.v1';

/* 每个模块的默认值与说明。只放界面文案；判定能力的注册在 kernel.js。 */
export const MODULE_DEFS = [
  {
    id: 'law',
    label: '法律条款',
    onText: '已开启：在检查页把「文档类型」选成「法律条款」或勾选「法律条款模式」入口，就会用法律版提示词抽取。只检查条款之间的形式一致性（引用、定义、期限、义务与禁止的冲突），不判断法律效力，不提供法律意见。',
    offText: '只检查条款之间的形式一致性（引用、定义、期限、义务与禁止的冲突），不判断法律效力，不提供法律意见。默认关闭。',
  },
];

export const DEFAULT_MODULES = { law: false };

export function readModules() {
  const out = Object.assign({}, DEFAULT_MODULES);
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (d && typeof d === 'object') {
        Object.keys(DEFAULT_MODULES).forEach(function (k) {
          out[k] = !!d[k];
        });
      }
    }
  } catch (e) { /* 读不出来按默认（全关）继续 */ }
  return out;
}

export function loadModules() {
  const m = readModules();
  Object.keys(DEFAULT_MODULES).forEach(function (k) { state.modules[k] = m[k]; });
  if (m.law) LOG.info('模块已开启：法律条款');
  return state.modules;
}

export function saveModules() {
  const m = {};
  Object.keys(DEFAULT_MODULES).forEach(function (k) { m[k] = !!state.modules[k]; });
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch (e) { /* 隐私模式忽略 */ }
  return m;
}

export function setModule(id, on) {
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_MODULES, id)) return false;
  state.modules[id] = !!on;
  saveModules();
  LOG.info('模块「' + id + '」' + (on ? '开启' : '关闭'));
  return state.modules[id];
}

/* 模块开关前的确认说明（界面弹层用）；不开新键、不改 state 形状。 */
export const MODULE_COPY = {
  law: {
    on: '为检查添加法律条款分析：检查引用、定义、期限、义务与禁止之间的形式一致性。不判断法律效力，不构成法律意见。' +
      '启用后，在「高级设置 → 文档类型」或检查页选择「法律条款」时使用法律版提示词；条款原文会发送到你配置的 AI 服务商。',
    off: '关闭后，文档类型中的「法律条款」选项将不再可用；已有结果不变。',
  },
};

/* 法律模式是否可用：模块开着才算。 */
export function lawModuleOn() {
  return !!state.modules.law;
}
