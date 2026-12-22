/*
 * 1.0.6：把检查器 id / 冲突类型 / 字段名翻译成用户看得懂的中文。
 * 只做展示层映射，不改内核字段；英文 id 仍保留在「技术细节（反馈用）」和 JSON 里。
 */

/* 法律条款 7 个冲突类型 → 中文检查方法名（对应 lawText.js 的 LAW_CHECKER_TEXT）。 */
const LAW_CHECKER_LABEL = {
  'law:ref_missing': '条款引用检查',
  'law:ref_number_mismatch': '条款编号核对',
  'law:term_multi_def': '术语定义检查',
  'law:term_undefined': '术语引用检查',
  'law:clause_missing_element': '条款要素检查',
  'law:deadline_conflict': '期限检查',
  'law:obligation_prohibition': '义务与禁止检查',
};

/* 通用 / 内核 / 扩展包类型 → 中文名。没有列出的统一兜底为「检查规则」。 */
const TYPE_LABEL = {
  unit_conflict: '数值不一致检查',
  before_cycle: '时间先后检查',
  time_cycle: '时间成环检查',
  time_order_conflict: '时间顺序检查',
  rule_violation: '规则违例检查',
  claim_broken: '断言一致性检查',
  premise_after: '前提顺序检查',
  term_drift: '术语一致性检查',
  ai_finding: 'AI 复核提出',
  'lint:quote_too_long': '引文长度检查',
};

/* 英文来源 id → 中文来源。 */
export function sourceLabel(source) {
  const s = String(source || '');
  if (!s || s === 'core') return '本地规则';
  if (s === 'ai') return 'AI 复核';
  if (s.indexOf('plugin:law/') === 0) return '法律条款模块';
  if (s.indexOf('plugin:lint/') === 0) return '引文检查模块';
  if (s.indexOf('plugin:') === 0) return '扩展模块';
  if (s.indexOf('core:') === 0) return '本地规则';
  return '本地规则';
}

/* 类型 → 中文检查方法名。 */
export function checkerLabel(type) {
  const t = String(type || '');
  if (LAW_CHECKER_LABEL[t]) return LAW_CHECKER_LABEL[t];
  if (TYPE_LABEL[t]) return TYPE_LABEL[t];
  if (t.indexOf('law:') === 0) return '条款检查';
  if (t.indexOf('ai:') === 0 || t === 'ai_finding') return 'AI 复核提出';
  return '检查规则';
}

/*
 * 检查器 id（如 plugin:law/clause_elements）在技术细节里仍可显示；
 * 用户可见的「检查方法」一律走 checkerLabel（type）。
 */
export function isLawType(type) {
  return String(type || '').indexOf('law:') === 0;
}

/* 一些常见英文键名（来自抽取模型）→ 中文，展示层兜底。 */
const FIELD_LABEL = {
  condition: '条件',
  exception: '例外',
  subject: '主体',
  action: '行为',
  actor: '主体',
  target: '对象',
  time: '时间',
  place: '地点',
  kind: '类别',
  predicate: '行为',
  clause_element: '条款要素',
  obligation: '义务',
  prohibition: '禁止',
  permission: '许可',
  power: '授权',
  right: '权利',
};

export function fieldLabel(name) {
  const s = String(name || '').trim();
  if (FIELD_LABEL[s]) return FIELD_LABEL[s];
  return s;
}

/* 把一段文案里的裸英文键名（如 suggestion/detail 里的 condition）替换成中文。 */
export function humanizeText(text) {
  let s = String(text == null ? '' : text);
  Object.keys(FIELD_LABEL).forEach(function (k) {
    const re = new RegExp('\\b' + k + '\\b', 'g');
    s = s.replace(re, FIELD_LABEL[k]);
  });
  return s;
}
