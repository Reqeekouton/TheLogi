import { checkerLabel, sourceLabel, humanizeText } from './techText.js';

/*
 * 法律条款模块的固定文案（1.0.4）。
 *
 * 全部照抄 ir/law/SPEC.md，不得改写：
 *   - 报告页固定免责声明（每次法律模式检查都显示，导出文本也带上）
 *   - 低可信度（2/3 级）报告的固定说明、展开标题、检查器来源与固定说明
 *   - 使用前提示（法律模式开启时在检查页显示）
 *
 * 这里只放「界面文案」与「报告 HTML 的后处理」，不碰内核；
 * 判定与文案来源都在 SPEC 里。
 */

/* SPEC「明确不做」后的固定文案：报告页每次法律模式检查都显示。 */
export const LAW_DISCLAIMER =
  '本工具只检查条款之间的形式一致性（引用、定义、期限、义务与禁止的冲突），不判断法律效力，不构成法律意见。';

/* SPEC「使用前提示」：法律模式开启时在检查页显示一次。 */
export const LAW_SEND_NOTICE =
  '法律模式会把原文（条款全文）发送给你在设置里配置的 AI 服务商做抽取与复核。不想发送就别开。';

/* SPEC「低可信度（2/3 级）报告的固定文案」的正文（固定，不得改写）。 */
export const LAW_LOW_CONFIDENCE =
  '这是形式一致性上的提醒，不是「谁的条款错了」。AI 抽取可能漏了条件或例外，检查器只按抽到的节点判断；请结合原文逐条确认。本工具不判断法律效力，不构成法律意见。';

/* 展开处的固定标题。 */
export const LAW_WHY_TITLE = '为什么可信度低 · 检查器的依据';

/* type → 检查器 id 与固定说明（SPEC 的映射表，界面线照抄）。 */
export const LAW_CHECKER_TEXT = {
  'law:ref_missing': {
    checker: 'plugin:law/crossref',
    text: '引用的条款编号在本文的条款编号里找不到（可能是写错、删改，或引用的是别的文件）。',
  },
  'law:ref_number_mismatch': {
    checker: 'plugin:law/ref_numbers',
    text: '引用编号与条款表对不上：同号出现多次，或引用的编号与它指向的条款实际编号不一致。',
  },
  'law:term_multi_def': {
    checker: 'plugin:law/definitions',
    text: '同一个术语在本文被给出了两种不同定义。',
  },
  'law:term_undefined': {
    checker: 'plugin:law/undefined_terms',
    text: '节点引用了本文没有定义的术语。',
  },
  'law:clause_missing_element': {
    checker: 'plugin:law/clause_elements',
    text: '规范节点缺少要素（主体 / 行为 / 条件），条件句可能漏抽。',
  },
  'law:deadline_conflict': {
    checker: 'plugin:law/deadlines',
    text: '同一事项的期限或通知期在两处写法不一致（按原文单位比较，未换算）。',
  },
  'law:obligation_prohibition': {
    checker: 'plugin:law/norm_conflict',
    text: '同一主体的同一行为同时被写成义务与禁止/许可，且两边都没有例外条款。',
  },
};

/*
 * 关闭方式：SPEC 的原话是「设置页「模块」开关（默认关闭）或报告里关掉本模块」。
 * 界面只实现了设置页的开关（报告里没有关闭按钮），所以这里只写设置页，
 * 与实际入口保持一致；要再加「报告里关掉」就得同时加按钮。
 */
export const LAW_CLOSE_HINT = '关闭方式：设置页「模块」里的「法律条款」开关（默认关闭）。';

/* 法律模式下 1 级硬矛盾（内核内置规则给出）的通用说明口径。 */
export const LAW_HARD_RULE_TEXT =
  '这是内核内置规则给出的硬矛盾：按原文引文与节点字段按规则判定，不涉及法律效力判断。依据是下面的原文引文，请逐条对照原文确认。';

/*
 * 「检查了什么」：把冲突的 keys 翻成人话（主体 / 编号 / 期限）。
 * 只显示有值的项，顺序固定，便于对照 SPEC。
 */
export function lawKeysLine(keys) {
  const k = (keys && typeof keys === 'object') ? keys : {};
  const parts = [];
  if (k.subjectName) parts.push('主体：' + String(k.subjectName));
  if (k.ref) parts.push('编号：' + String(k.ref));
  if (k.termName) parts.push('术语：' + String(k.termName));
  if (k.predicate) parts.push('行为：' + String(k.predicate));
  if (k.kind) parts.push('类别：' + humanizeText(k.kind));
  return parts.join(' · ');
}

/*
 * 该冲突是否是低可信度说明覆盖的范围：
 * 法律模块的冲突（type 以 law: 开头，或来源是 plugin:law/*）一律给出说明。
 * 1.0.4 插件最高 2 级；3 级同理。
 */
export function isLawConflict(c) {
  if (!c) return false;
  const type = String(c.type || '');
  const source = String(c.source || '');
  return type.indexOf('law:') === 0 || source.indexOf('plugin:law/') === 0;
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/*
 * 单张冲突的「为什么可信度低 · 检查器的依据」折叠块（<details>，默认收起）。
 * 逐项：固定说明、检查器（名称 + type 的固定说明）、检查了什么（keys）、
 * 原文依据（evidence 引文+行号）、怎么来的（detail）、建议（suggestion）、关闭方式。
 * 数据全部来自 Result 契约里该冲突的字段，不引入别的来源。
 * 默认只给 law:* 的冲突生成；force=true（法律模式的整份报告）时，1/2/3 级卡片都生成：
 *   2/3 级 → SPEC 的固定说明（LAW_LOW_CONFIDENCE）；
 *   1 级（内核内置规则给出的硬矛盾）→ 通用硬矛盾说明（LAW_HARD_RULE_TEXT），
 *   不套用「低可信度」口径；非 law:* 的用通用说明（内核内置检查器）。
 */
export function lawWhyHTML(c, force) {
  if (!c) return '';
  const lawType = isLawConflict(c);
  if (!lawType && !force) return '';
  const hard = c.severity === 1;
  const info = LAW_CHECKER_TEXT[c.type] || null;
  const lines = [];
  lines.push('<p class="law-why-lead">' + esc(hard ? LAW_HARD_RULE_TEXT : LAW_LOW_CONFIDENCE) + '</p>');

  /* 1.0.6：检查器/来源用中文名，英文 id 只在技术细节与日志里。 */
  const checkerName = checkerLabel(c.type) || sourceLabel(c.source);
  const checkerText = info
    ? info.text
    : (hard
      ? '本地规则按原文引文判出的硬矛盾。'
      : '本地规则的结构判定，不涉及法律效力。');
  lines.push('<div class="law-why-row"><b>检查方法</b>：' + esc(checkerName) + ' ' +
    esc(checkerText) + '</div>');

  const what = lawKeysLine(c.keys);
  if (what) lines.push('<div class="law-why-row"><b>检查了什么</b>：' + esc(what) + '</div>');

  const ev = Array.isArray(c.evidence) ? c.evidence : [];
  if (ev.length) {
    const items = ev.map(function (e) {
      return '<li><span class="q">' + esc(e.quote) + '</span>' +
        '<span class="meta">' + (e.line ? '第 ' + e.line + ' 行' : '原文片段') + '</span></li>';
    }).join('');
    lines.push('<div class="law-why-row"><b>原文依据</b></div><ul class="ev">' + items + '</ul>');
  } else {
    lines.push('<div class="law-why-row"><b>原文依据</b>：该冲突没有可回溯的引文。</div>');
  }

  lines.push('<div class="law-why-row"><b>怎么来的</b>：' + esc(c.detail || '') + '</div>');
  if (c.suggestion) lines.push('<div class="law-why-row"><b>建议</b>：' + esc(c.suggestion) + '</div>');
  lines.push('<div class="law-why-row law-why-close">' + esc(LAW_CLOSE_HINT) + '</div>');

  return '<details class="why law-why"><summary>' + esc(LAW_WHY_TITLE) + '</summary>' +
    '<div class="law-why-body">' + lines.join('') + '</div></details>';
}

/* 报告页顶部的固定免责声明（每次法律模式检查都显示）。 */
export function lawDisclaimerHTML() {
  return '<p class="note law-disclaimer" id="lawDisclaimer">' + esc(LAW_DISCLAIMER) + '</p>';
}

/*
 * 把低可信度说明插进内核渲染好的报告 HTML：
 * 每张冲突卡片（含 data-cid 的 <article>）的 </article> 前插入对应 <details>。
 * 渲染器只能读 Result；界面只做这一层「在已有的卡上补说明」，不改内核与卡片原有内容。
 * 没有 data-cid 的区块（如 0 节点说明）不碰。
 */
export function injectLawWhy(html, conflicts, force) {
  if (!html || !Array.isArray(conflicts) || !conflicts.length) return html;
  const byId = {};
  conflicts.forEach(function (c) { if (c && c.id) byId[c.id] = c; });
  return String(html).replace(
    /(<article [^>]*data-cid="([^"]+)"[^>]*>)([\s\S]*?)(<\/article>)/g,
    function (m, open, cid, inner, close) {
      const c = byId[cid];
      const extra = c ? lawWhyHTML(c, !!force) : '';
      if (!extra) return m;
      return open + inner + extra + close;
    });
}

/*
 * 法律模块冲突卡片加「法律条款」来源徽章（复用现有 .src 样式），
 * 插在 <header> 里已有徽章之后（<h3> 之前）。
 * 只对 type 以 law: 开头（或 source 为 plugin:law/*）的卡片打标；普通叙事卡片不碰。
 */
export function injectLawBadge(html, conflicts) {
  if (!html || !Array.isArray(conflicts) || !conflicts.length) return html;
  const byId = {};
  conflicts.forEach(function (c) { if (c && c.id) byId[c.id] = c; });
  return String(html).replace(
    /(<article [^>]*data-cid="([^"]+)"[^>]*>)([\s\S]*?)(<\/article>)/g,
    function (m, open, cid, inner, close) {
      const c = byId[cid];
      if (!c || !isLawConflict(c)) return m;
      if (inner.indexOf('<span class="src law-src">') !== -1) return m;
      const badge = '<span class="src law-src">法律条款</span>';
      const marked = inner.replace(/(<header>[\s\S]*?)(<h3>)/, function (_, head, h3) {
        return head + badge + h3;
      });
      if (marked === inner) return m;
      return open + marked + close;
    });
}
