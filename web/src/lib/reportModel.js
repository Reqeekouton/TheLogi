/*
 * 报告的"展示模型"：把 Result 的冲突翻成用户能读的结构。
 * 组件（ReportView）和字符串渲染（CC.toHTML，文档页仍用）之外的旧 UI 都不直接读内部字段。
 *
 * 规则：
 *   - 不长驻英文键名：谓词/取值/来源都已由内核转成中文；这里只做兜底（裸英文键 → 「这项设定」）。
 *   - 不改判定：这里只做展示，不动 severity / confidence / nodes。
 */
import { CC } from '../kernel.js';
import { isLawConflict } from './lawText.js';
import { humanizeText } from './techText.js';

const EN_KEY = /^[a-z][a-z0-9_]{2,}$/i;

function safeText(v) {
  if (v === null || v === undefined) return '';
  return String(v);
}

/* 英文键名兜底：如模型忘了给 predicates 对照，避免报告标题里出现裸键名。 */
export function displayKey(name) {
  const s = safeText(name);
  if (!s) return '这项设定';
  if (EN_KEY.test(s) && !/[\u4e00-\u9fff]/.test(s)) return '这项设定';
  return s;
}

function displayValue(v) {
  if (typeof v === 'boolean') return v ? '是' : '否';
  return safeText(v);
}

/*
 * 冲突 → 展示对象
 * title     : 直接说明哪里对不上
 * evidence  : 两处引文并列（quote + 行号 + 可选的强调词）
 * why       : 判定依据（一句话，来自 detail）
 * sugg      : 修改建议
 * ai        : AI 复核意见（若有）
 * law       : 法律条款扩展的说明
 * tech      : 详细信息（默认收起）
 * zone      : alert / judge / hint / hidden
 */
export function conflictModel(result, c, isHidden) {
  const ev = (CC.evidence ? CC.evidence(result, c) : (c.evidence || []));
  const evidence = ev.map(function (e) {
    return { quote: safeText(e.quote), line: e.line || 0 };
  });
  const zone = isHidden ? 'hidden' : CC.zoneOf(c, false);
  const lawType = isLawConflict(c);
  let ai = null;
  if (c.ai) {
    if (c.ai.verdict === 'agree') ai = { tone: 'agree', text: 'AI 通读后也认为有问题：' + (c.ai.why || '（没有给出理由）') };
    else if (c.ai.verdict === 'disagree') ai = { tone: 'disagree', text: 'AI 通读后认为这条可能不是问题：' + (c.ai.why || '（没有给出理由）') };
    else ai = { tone: 'unsure', text: 'AI 通读后也拿不准：' + (c.ai.why || '（没有给出理由）') };
  }
  return {
    id: c.id,
    type: c.type,
    severity: c.severity,
    severityLabel: c.severityLabel || CC.SEVERITY_LABEL[c.severity] || '',
    source: c.source || 'core',
    zone,
    lawType,
    title: safeText(c.title),
    detail: humanizeText(safeText(c.detail)),
    suggestion: humanizeText(safeText(c.suggestion)),
    evidence,
    ai,
    confidence: typeof c.confidence === 'number' ? c.confidence : null,
    confidenceLabel: c.confidenceLabel || '',
    confidenceReasons: Array.isArray(c.confidenceReasons) ? c.confidenceReasons.slice() : [],
    userVerdict: c.userVerdict || null,
    nodes: Array.isArray(c.nodes) ? c.nodes.slice() : [],
    keys: c.keys || null,
    where: CC.whereLine ? CC.whereLine(ev) : '',
    tech: '类型 ' + c.type + ' · 来源 ' + (c.source || 'core') +
      (c.nodes && c.nodes.length ? ' · 节点 ' + c.nodes.join(', ') : ''),
  };
}

export function reportModel(result) {
  const visible = (result.shown || result.conflicts || []).map(function (c) {
    return conflictModel(result, c, false);
  });
  const hidden = (result.hidden || []).map(function (c) {
    return conflictModel(result, c, true);
  });
  const groups = { alert: [], judge: [], hint: [] };
  visible.forEach(function (m) { (groups[m.zone] || groups.hint).push(m); });
  const s = result.stats || { bySeverity: { 1: 0, 2: 0, 3: 0 } };
  return {
    total: visible.length,
    hard: visible.filter(function (m) { return m.severity === 1; }).length,
    mid: visible.filter(function (m) { return m.severity === 2; }).length,
    weak: visible.filter(function (m) { return m.severity === 3; }).length,
    hiddenCount: hidden.length,
    dropped: (result.dropped || []),
    warnings: (result.warnings || []),
    stats: s,
    groups,
    hidden,
    law: result.ir === 'chain-law/0.1' || visible.concat(hidden).some(function (m) { return m.lawType; }),
  };
}

export { displayValue };
