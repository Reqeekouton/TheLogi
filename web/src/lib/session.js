/*
 * 会话与结果：内核结果、记忆、文档归属、报告渲染、标注。
 * 迁移自旧 ui/app.js 里「记忆 + 运行 + 渲染 + 标注」这一段。
 */
import { state, toast, LOG } from '../store.js';
import { CC } from '../kernel.js';
import { CASES } from '../data.js';
import { keyProblem } from './config.js';
import { reviewWithAI } from './ai.js';
import { injectLawWhy, injectLawBadge, lawDisclaimerHTML } from './lawText.js';
import { keepAliveStop } from './native.js';

/*
 * 1.0.6：检查 + 可选复核期间，原生前台保活只在整个流程结束时停一次。
 * CheckView 的 finally 在没有复核时停；startReview 接管时由复核结束停。
 */
let reviewAlive = false;

export function hasPendingReview() { return reviewAlive; }

export function stopKeepAliveIfReviewFinished() {
  reviewAlive = false;
  keepAliveStop().catch(function () { /* 忽略 */ });
}

export function stopKeepAliveNow() {
  reviewAlive = false;
  keepAliveStop().catch(function () { /* 忽略 */ });
}

/*
 * 1.0.6 等待进度：阶段名与估算进度。
 * 阶段：prepare 5% / sent 10% / wait 10→60%（按时间爬升）/ parse 70% / kernel 80% / review 85→95% / done 100%
 * 这是「阶段 + 时间估算」，不是真实百分比；界面会用「估算」字样提示用户。
 */
export const TASK_LABELS = {
  prepare: '正在准备请求…',
  sent: '已发送给 AI，等待回复…',
  wait: '等待模型回复（模型正在整理内容）…',
  parse: '收到结果，正在整理…',
  kernel: '本地规则检查中…',
  review: 'AI 通读复核中…',
  done: '已完成',
};

export function setTask(phase, label) {
  state.task.active = true;
  state.task.phase = phase;
  state.task.label = label || TASK_LABELS[phase] || '';
  /* 1.0.6：整次检查的耗时只从开始的那一刻算起，切阶段不再重置。 */
  if (phase === 'prepare' || !state.task.startedAt) state.task.startedAt = Date.now();
  /* 进度爬升按「当前阶段里经过的时间」算，否则复核阶段会直接用整次耗时。 */
  state.task.phaseStartedAt = Date.now();
  state.task.percent = phasePercent(phase);
}

export function endTask() {
  state.task.active = false;
  state.task.phase = 'done';
  state.task.label = TASK_LABELS.done;
  state.task.percent = 100;
}

/* 阶段的基础百分比（wait / review 由界面按时间爬升估算）。 */
export function phasePercent(phase) {
  if (phase === 'prepare') return 5;
  if (phase === 'sent') return 10;
  if (phase === 'wait') return 10;
  if (phase === 'parse') return 70;
  if (phase === 'kernel') return 80;
  if (phase === 'review') return 85;
  if (phase === 'done') return 100;
  return 0;
}

/*
 * 等待期间按时间把 wait / review 的进度往上爬（封顶 60% / 95%）。
 * 由 ReportView 的定时器调用；不是真实进度，只让用户知道在动。
 * 1.0.6 修正：耗时从整次检查开始（startedAt）算，并且对「休眠/挂起」的时间做上限，
 * 避免回到前台后秒数/百分比突然跳到一个很大的值。
 */
const MAX_WAIT_SEC = 180;

export function taskElapsedSec(now) {
  const t = state.task;
  if (!t.active) return 0;
  const n = typeof now === 'number' ? now : Date.now();
  const start = t.startedAt || n;
  const diff = (n - start) / 1000;
  if (!(diff > 0)) return 0;
  /* 只认 0..MAX_WAIT_SEC 秒，睡过去的时间不算。 */
  return Math.min(MAX_WAIT_SEC, Math.round(diff));
}

/* 当前阶段里经过的秒数（同样封顶，防休眠跳变）。 */
function phaseElapsedSec(now) {
  const t = state.task;
  const n = typeof now === 'number' ? now : Date.now();
  const start = t.phaseStartedAt || t.startedAt || n;
  const diff = (n - start) / 1000;
  if (!(diff > 0)) return 0;
  return Math.min(MAX_WAIT_SEC, Math.round(diff));
}

export function tickTaskProgress(now) {
  const t = state.task;
  if (!t.active) return t.percent;
  const elapsed = phaseElapsedSec(now);
  if (t.phase === 'wait') {
    const est = Math.min(60, 10 + (elapsed / 60) * 50);
    t.percent = Math.max(t.percent, Math.round(est));
  } else if (t.phase === 'review') {
    const est = Math.min(95, 85 + (elapsed / 30) * 10);
    t.percent = Math.max(t.percent, Math.round(est));
  }
  return t.percent;
}

export const LAW_DIALECT = 'chain-law/0.1';

const MEM_KEY = 'chaincheck.memory.v1';
const DOC_KEY = 'chaincheck.doc.v1';
const TEXT_KEY = 'chaincheck.text';
const IR_KEY = 'chaincheck.ir';

let mem = CC.memory.create();
let lastKernel = null;
let lastIR = null;

export function getLastKernel() { return lastKernel; }
export function getMem() { return mem; }
export function getLastIR() { return lastIR; }

export function memSummary() {
  const st = CC.memory.stats(mem);
  if (!st.total) return '还没有记忆。你对每条判断的标注会记在这里。';
  return '记忆 ' + st.total + ' 条：确认有问题 ' + st.byVerdict.error +
    ' · 不是问题 ' + st.byVerdict['not-error'] +
    ' · 拿不准 ' + st.byVerdict.unsure +
    '（本篇 ' + st.byScope.doc + ' / 作品 ' + st.byScope.work + ' / 类型 ' + st.byScope.type + '）';
}

export function renderMemStats() {
  state.memText = memSummary();
}

export function loadMemory() {
  let raw = '';
  try { raw = localStorage.getItem(MEM_KEY) || ''; } catch (e) { raw = ''; }
  const p = CC.memory.parse(raw || '{"version":1,"entries":[]}');
  if (p.error) {
    LOG.warn('记忆读不出来，按空记忆继续', p.error);
    mem = CC.memory.create();
    return;
  }
  mem = p.mem;
  if (mem.entries.length) LOG.info('载入记忆', memSummary());
}

export function saveMemory(why) {
  try { localStorage.setItem(MEM_KEY, JSON.stringify(mem)); }
  catch (e) { LOG.warn('记忆没存下', e.message); }
  renderMemStats();
  if (why) LOG.info('记忆已更新：' + why, memSummary());
}

export function readDoc() {
  return {
    docKey: (state.doc.docKey || '').trim(),
    workKey: (state.doc.workKey || '').trim(),
    typeKey: (state.doc.typeKey || '').trim(),
    baseDate: (state.doc.baseDate || '').trim(),
  };
}

export function saveDoc() {
  try { localStorage.setItem(DOC_KEY, JSON.stringify(readDoc())); } catch (e) { /* 忽略 */ }
}

export function loadDoc() {
  try {
    const d = JSON.parse(localStorage.getItem(DOC_KEY) || '{}');
    state.doc.docKey = d.docKey || '';
    state.doc.workKey = d.workKey || '';
    state.doc.typeKey = d.typeKey || '';
    state.doc.baseDate = d.baseDate || '';
  } catch (e) { /* 忽略 */ }
}

export function docChanged() {
  saveDoc();
  renderResult();
  LOG.info('文档归属改为 ' + JSON.stringify(readDoc()));
}

/* 记忆靠这三个键认亲：同一篇（文档名）、同一部作品、同一类文档。 */
export function memoryCtx(result) {
  const d = readDoc();
  const fallback = (result && result.doc && result.doc.title) || '未命名文档';
  return { docKey: d.docKey || fallback, workKey: d.workKey, typeKey: d.typeKey };
}

/* ---------- 报告 ---------- */

function droppedBlock(view) {
  if (!view.dropped || !view.dropped.length) return '';
  const items = view.dropped.slice(0, 12).map(function (d) {
    return '<li><span class="q">' + CC.esc(d.message) + '</span></li>';
  }).join('');
  return '<details><summary>被拒收的 ' + view.dropped.length + ' 个片段</summary><ul class="ev">' + items + '</ul></details>';
}

/* 0 个节点：这不是错误，是一段没有可判定内容的结果。 */
export function emptyPanel(ir, res) {
  const raw = JSON.stringify(ir, null, 2);
  const n = (state.text || '').trim().length;
  const dropped = res.dropped || [];
  const lines = [];
  if (dropped.length) {
    lines.push('抽到的节点全部被拒收（' + dropped.length + ' 个），所以没有可判定的内容。');
    lines.push('');
    lines.push('拒收原因：');
    dropped.slice(0, 8).forEach(function (d) {
      lines.push('· ' + d.code + '：' + (d.message || ''));
    });
    if (dropped.length > 8) lines.push('· …还有 ' + (dropped.length - 8) + ' 个，展开下面看完整 IR');
    lines.push('');
    lines.push('最常见的两条：引文在原文里找不到（原文框里不是同一段文字），' +
      '或者模型编了原文里没有的句子。把原文和 IR 对一下，多半能看出是哪一种。');
  } else {
    lines.push('这段没有抽到可判定的内容。');
    lines.push('');
    lines.push('常见原因：');
    lines.push('· 文字太短（当前 ' + n + ' 字），几句话里没有能机械判定的陈述；');
    lines.push('· 这段全是叙述、描写或抒情，没有人物属性、时间先后、数值或规则；');
    lines.push('· 模型没按格式输出，把话讲在 JSON 外面了。');
    lines.push('');
    lines.push('可以换一段更完整的、有人有事有数字的段落再试；' +
      '或者展开下面看看模型到底返回了什么。');
  }
  if (res.warnings.length) {
    lines.push('');
    lines.push('另有警告 ' + res.warnings.length + ' 条，明细在同一次「内核判定」日志里。');
  }
  return '<div class="notice">' + CC.esc(lines.join('\n')) + '</div>' +
    '<details class="panel"><summary>模型返回的 IR（' + raw.length + ' 字符' +
    (dropped.length ? ' · 拒收 ' + dropped.length + ' 个节点' : '') +
    '）</summary><pre class="help">' + CC.esc(raw.slice(0, 8000)) + '</pre></details>';
}

/*
 * 法律模式（1.0.4）：内核的 law 方言与扩展包是否就位。
 * 方言由 web/src/kernel.js 的 import 注册；包由 packs/law.js 的副作用挂上。
 * 极少数没挂上时，这里再兜底试一次（globalThis.ChainLawPack 由 packs/law.js 导出）。
 */
export function ensureLawReady() {
  let ok = true;
  const dialects = (typeof CC.dialectIds === 'function') ? CC.dialectIds() : [];
  if (dialects.indexOf(LAW_DIALECT) === -1) ok = false;
  const hasPack = (typeof CC.packs === 'function') &&
    CC.packs().some(function (p) { return p && p.id === 'law'; });
  if (!hasPack && globalThis.ChainLawPack && typeof CC.use === 'function') {
    try { CC.use(globalThis.ChainLawPack); } catch (e) { /* 重复 id 等：下面再查一次 */ }
  }
  const packNow = (typeof CC.packs === 'function') &&
    CC.packs().some(function (p) { return p && p.id === 'law'; });
  if (!packNow) ok = false;
  return ok;
}

/* 这次结果是不是法律模式：看 IR 里写的方言（确定性，不依赖上次状态）。 */
export function isLawResult(ir) {
  return !!(ir && String(ir.ir || '') === LAW_DIALECT);
}

export function renderResult() {
  if (!lastKernel) return;
  const ctx = memoryCtx(lastKernel);
  const view = CC.memory.apply(lastKernel, mem, ctx);
  const law = isLawResult(lastIR) || lastKernel.ir === LAW_DIALECT;
  /* 0 个节点：这不是错误，是一段没有可判定内容的结果。 */
  if (view.stats.nodes === 0) {
    state.reportView = null;
    state.reportHtml = (law ? lawDisclaimerHTML() : '') + emptyPanel(lastIR || {}, view) + droppedBlock(view);
    return;
  }
  /* 主路径：组件读取 view 渲染卡片（ReportView）。 */
  state.reportView = view;
  /* 兼容路径：仍是 CC.toHTML 的字符串（法律徽章 / 低可信度说明 / 免责声明）；
   * 0 节点 / 报错 / 导出等仍会用到。 */
  state.reportHtml = CC.toHTML(view);
  if (law) {
    state.reportHtml = injectLawBadge(state.reportHtml, view.conflicts);
    state.reportHtml = injectLawWhy(state.reportHtml, view.conflicts, true);
    state.reportHtml = lawDisclaimerHTML() + state.reportHtml;
  }
}

function reviewEnabled() {
  return !!state.cfg.review;
}

/* 判定结果的可读摘要，进日志。 */
function summarizeResult(res) {
  const c = res.conflicts;
  const lines = [];
  lines.push('冲突 ' + c.length + ' 处 · 级别 1/2/3 = ' +
    res.stats.bySeverity[1] + '/' + res.stats.bySeverity[2] + '/' + res.stats.bySeverity[3]);
  c.forEach(function (x) {
    lines.push('  ' + x.id + ' [' + x.severity + ' ' + x.severityLabel + '] ' + x.type +
      ' · ' + x.title + ' · 节点 ' + x.nodes.join(','));
    lines.push('     ' + String(x.detail || '').replace(/\n/g, ' '));
  });
  if (res.warnings.length) {
    const wc = {};
    res.warnings.forEach(function (w) { wc[w.code] = (wc[w.code] || 0) + 1; });
    lines.push('警告 ' + res.warnings.length + ' 条：' + JSON.stringify(wc));
    res.warnings.forEach(function (w) { lines.push('  ! ' + w.code + ' ' + (w.message || '')); });
  }
  if (res.dropped.length) {
    lines.push('拒收 ' + res.dropped.length + ' 个节点：');
    res.dropped.forEach(function (d) { lines.push('  × ' + d.code + ' ' + (d.message || '')); });
  }
  /* 1.0.6：日志瘦身——冲突明细只记前 3000 字符（原先 40000），详情看报告页。 */
  const detail = JSON.stringify(c, null, 2);
  lines.push('冲突明细 JSON：');
  lines.push(detail.slice(0, 3000) + (detail.length > 3000 ? '\n…（共 ' + detail.length + ' 字符，已省略）' : ''));
  return lines.join('\n');
}


export function runWith(ir, source) {
  const src = source || '手动 IR';
  /* 1.0.6 等待进度：抽取完成、进入本地判定。 */
  setTask('kernel');
  /* 法律模式：IR 写的是 chain-law/0.1 时，跑 CC.run 前确认方言与包已就位。 */
  const law = isLawResult(ir);
  if (law && !ensureLawReady()) {
    endTask();
    const e = new Error('法律条款模块还没装载好（缺少 chain-law/0.1 方言或 law 扩展包），请重新打开应用再试。');
    e.code = 'LAW_NOT_READY';
    throw e;
  }
  const text = (state.text || '').trim();
  if (text) ir.doc = Object.assign({}, ir.doc || {}, { text: text });
  const base = (state.doc.baseDate || '').trim();
  if (base) ir.doc = Object.assign({}, ir.doc, { baseDate: base });
  const res = CC.run(ir);
  lastIR = ir;
  lastKernel = res;
  state.lastMod = isLawResult(ir) ? 'law' : 'narrative';
  LOG.info('内核判定（来源：' + src + '）',
    res.conflicts.length + ' 处冲突 · ' + res.stats.nodes + ' 个节点 · 拒收 ' + res.dropped.length +
    '\n方言 ' + (res.ir || CC.IR_VERSION) + ' · 原文 ' + text.length + ' 字 · IR ' + JSON.stringify(ir).length + ' 字符' +
    '\n记忆范围 ' + JSON.stringify(memoryCtx(res)) + '\n' + summarizeResult(res));
  renderResult();
  state.view = 'check';
  state.checkTab = 'report';
  if (res.stats.nodes > 0 && res.conflicts.length && reviewEnabled()) {
    startReview(res, text);
  }
  /* 1.0.6：手动 IR（或没有真的启动复核）时，判定完就结束进度，
   * 否则进度条会一直显示、秒数越涨越大。startReview 成功时会把 reviewAlive 置 true。 */
  if (!reviewAlive) endTask();
  return res;
}

function startReview(result, text) {
  const cfg = state.cfg;
  if (!cfg.baseUrl || !cfg.model || !cfg.key) {
    LOG.info('跳过 AI 复核', '配置不完整');
    return;
  }
  if (keyProblem(cfg)) {
    LOG.info('跳过 AI 复核', 'Key 这栏不对');
    return;
  }

  let p;
  try {
    p = reviewWithAI(result, text, cfg);
  } catch (e) {
    LOG.warn('AI 复核没能启动，保留内核结果', (e && e.message) || String(e));
    return;
  }

  state.reviewing = true;
  setTask('review');
  reviewAlive = true;
  p.then(function (reviewed) {
    lastKernel = reviewed;
    state.reviewing = false;
    renderResult();
    endTask();
    stopKeepAliveIfReviewFinished();
    const st = (reviewed.review && reviewed.review.stats) || {};
    toast('AI 复核完成，已合并意见');
    LOG.info('复核后重新渲染',
      '同意 ' + (st.agree || 0) + ' · 不认同 ' + (st.disagree || 0) +
      ' · 拿不准 ' + (st.unsure || 0) + ' · 新提出 ' + (st.findings || 0) +
      ' · 丢弃 ' + (st.dropped || 0));
  }).catch(function (e) {
    state.reviewing = false;
    endTask();
    stopKeepAliveIfReviewFinished();
    LOG.warn('AI 复核没成功，保留内核结果', ((e && e.message) || String(e)) + (e && e.detail ? '\n' + e.detail : ''));
    renderResult();
    toast('AI 复核没成功，先给你内核结果');
  });
}

/* ---------- 标注：人说了算 ---------- */

export function annotate(cid, act) {
  if (!lastKernel) return;
  let conflict = null;
  lastKernel.conflicts.forEach(function (c) { if (c.id === cid) conflict = c; });
  if (!conflict) return;

  const ctx = memoryCtx(lastKernel);
  const item = {
    ctx: ctx,
    fingerprint: CC.memory.fingerprint(conflict),
    exact: CC.memory.exactKey(conflict),
    title: conflict.title,
    at: new Date().toISOString(),
  };

  if (act === 'reset') {
    mem = CC.memory.forget(mem, item);
    saveMemory('撤销标注：' + conflict.title);
    toast('已恢复显示');
  } else {
    item.verdict = act;
    mem = CC.memory.recordAll(mem, item);
    saveMemory('标注「' + CC.memory.VERDICT_LABEL[act] + '」：' + conflict.title);
    toast('已记下：' + CC.memory.VERDICT_LABEL[act]);
  }
  renderResult();
}

export function showError(msg, extra) {
  LOG.error(msg, extra);
  state.reportView = null;
  state.reportHtml = '<div class="err">' + CC.esc(msg) + '</div>';
  state.view = 'check';
  state.checkTab = 'report';
}

export function notice(msg, extra) {
  if (extra) LOG.info(msg, extra);
  else LOG.info(msg);
  state.reportView = null;
  state.reportHtml = '<div class="notice">' + CC.esc(msg) + '</div>';
  state.view = 'check';
  state.checkTab = 'report';
}

/* ---------- 记忆文件 ---------- */

export function importMemoryText(text, filename) {
  const p = CC.memory.parse(text);
  if (p.error) {
    LOG.error('记忆文件不可用', p.error);
    toast('这个文件不是记忆文件');
    return { ok: false, error: p.error };
  }
  const before = CC.memory.stats(mem).total;
  mem = CC.memory.merge(mem, p.mem);
  saveMemory('导入 ' + (filename || '记忆文件'));
  renderResult();
  toast('已合并 ' + (CC.memory.stats(mem).total - before) + ' 条记忆');
  return { ok: true };
}

export function clearMemory() {
  mem = CC.memory.create();
  try { localStorage.removeItem(MEM_KEY); } catch (e) { /* 忽略 */ }
  saveMemory('清空全部记忆');
  renderResult();
  toast('记忆已清空');
}

/* ---------- 原文与 IR ---------- */

/* 1.0.7：输入防抖保存——每按键都写 localStorage 在大文本上会卡。
 * 默认 300ms 合并一次；切后台 / 隐藏前用 flushTexts() 立即落盘。 */
let _saveTimer = 0;
export function saveTextsNow() {
  try {
    localStorage.setItem(TEXT_KEY, state.text);
    localStorage.setItem(IR_KEY, state.ir);
  } catch (e) { /* 隐私模式下忽略 */ }
}
export function saveTexts() {
  if (_saveTimer) clearTimeout(_saveTimer);
  _saveTimer = setTimeout(function () {
    _saveTimer = 0;
    saveTextsNow();
  }, 300);
}
/* 立即把未落盘的文本写进 localStorage（切换页面 / 进后台 / 关闭前）。 */
export function flushTexts() {
  if (_saveTimer) { clearTimeout(_saveTimer); _saveTimer = 0; }
  saveTextsNow();
}

export function restoreTexts() {
  try {
    const t = localStorage.getItem(TEXT_KEY);
    const i = localStorage.getItem(IR_KEY);
    if (t) state.text = t;
    if (i) state.ir = i;
  } catch (e) { /* 忽略 */ }
}

export function clearAll() {
  state.text = '';
  state.ir = '';
  state.reportHtml = '';
  state.reportView = null;
  state.lastMod = 'narrative';
  flushTexts();
}

export function loadSample(id) {
  const c = CASES.filter(function (x) { return x.id === id; })[0];
  if (!c) return;
  state.text = c.text;
  state.ir = JSON.stringify(c.ir, null, 2);
  try {
    runWith(JSON.parse(state.ir), '样例 ' + c.id + '（' + c.name + '）');
  } catch (e) {
    showError(e.message);
  }
}
