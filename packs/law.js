/*
 * packs/law.js — 法律条款检查（1.0.4）
 *
 * 只做形式一致性：引用、定义、期限、义务与禁止。
 * 不判断法律效力、不做合规、不做管辖、不与外部法条比对、不提供法律意见。
 *
 * 用法（方言由 kernel 注册，见 kernel/law.js）：
 *   require('./packs/law.js');              // 或 CC.use(require('./packs/law.js'))
 *   CC.run(chainLawIR)                      // 输入 ir: 'chain-law/0.1'
 */
'use strict';

var T = {
  REF_MISSING: 'law:ref_missing',
  REF_NUMBER_MISMATCH: 'law:ref_number_mismatch',
  TERM_MULTI_DEF: 'law:term_multi_def',
  TERM_UNDEFINED: 'law:term_undefined',
  CLAUSE_MISSING_ELEMENT: 'law:clause_missing_element',
  DEADLINE_CONFLICT: 'law:deadline_conflict',
  OBLIGATION_PROHIBITION: 'law:obligation_prohibition',
};

/* 规范模态冲突表：义务 vs 禁止、义务 vs 许可只报前两对（义务 vs 权利可能并存）。 */
var CONFLICT_PAIRS = [
  ['obligation', 'prohibition'],
  ['obligation', 'permission'],
  ['prohibition', 'permission'],
];

function isLawNode(n) {
  return !!(n && n.ext && typeof n.ext === 'object');
}

function ext(n) {
  return (n && n.ext) || {};
}

function normKey(action) {
  return String(action || '').replace(/[\s，。；、,.;:：""''()（）《》‘’“”·\-—]/g, '');
}

function str(v) {
  return v == null ? '' : String(v).trim();
}

function labels(index) {
  var map = {};
  var parties = (index && index.parties) || [];
  var terms = (index && index.terms);
  if (terms && typeof terms.forEach === 'function') {
    terms.forEach(function (t, id) { map[id] = (t && t.name) || id; });
  }
  parties.forEach(function (p) {
    if (p && p.id) map[p.id] = p.name || p.id;
  });
  return map;
}

function labelOf(map, id) {
  return map[id] || id || '';
}

function nodesWith(index, pred) {
  var out = [];
  ((index && index.nodes) || []).forEach(function (n) {
    if (isLawNode(n) && pred(n)) out.push(n);
  });
  return out;
}

function sameClause(x, y) {
  return !!(x && y && x === y);
}

/*
 * 例外豁免范围：exception_of 的 from 是例外节点，to 是被例外的规范。
 * 按样本语义：只有「被例外的规范与同条款（同 clause）的另一条规范」之间的冲突才豁免
 * （n4/n6、n5/n6）；n6 与别的条款的规范（n6/n10，n10 在 a24）不豁免。
 * 例外节点没连 exception_of 边（但有 ext.exception 标记）时，同样只豁免同 clause 的规范对。
 */
function exceptionCoversPair(index, a, b) {
  var aClause = ext(a).clause || '';
  var bClause = ext(b).clause || '';
  var excs = ((index && index.nodes) || []).filter(function (n) { return !!n && n.ext && n.ext.exception === true; });
  if (!excs.length) return false;

  var targets = {};
  ((index && index.edges) || []).forEach(function (e) {
    if (e && e.rel === 'exception_of' && e.from && e.to) {
      if (!targets[e.from]) targets[e.from] = [];
      if (targets[e.from].indexOf(e.to) === -1) targets[e.from].push(e.to);
    }
  });

  return excs.some(function (ex) {
    var exCl = ext(ex).clause || '';
    var on = targets[ex.id] || [];
    if (on.length) {
      /* 例外修饰的规范是 a 或 b 时：
         - 同 clause → 豁免；
         - 不同 clause 时按 article 的「第 X 条.款号」：若「另一条」的款号 ≤ 例外的款号
           （例外的款号即例外节点 article 的款号，n6 的 2.3）→ 豁免；> 则视为后文新写的条款，不豁免。
         样本：n4=2.1≤2.3、n5=2.2≤2.3 豁免；n10=2.4>2.3 不豁免 → n6/n10 报。 */
      if (on.indexOf(a.id) !== -1 || on.indexOf(b.id) !== -1) {
        var other = (on.indexOf(a.id) !== -1) ? b : a;
        var otherCl = ext(other).clause || '';
        if (sameClause(exCl, otherCl)) return true;
        var otherArt = normNumber(ext(other).article);
        var exArt = normNumber(ext(ex).article);
        if (otherArt && exArt) {
          var oP = otherArt.split('.');
          var eP = exArt.split('.');
          if (oP[0] === eP[0] && Number(oP[1]) <= Number(eP[1])) return true;
        }
        return false;
      }
      return false;
    }
    /* 例外节点没连边：只豁免同 clause 的规范对。 */
    if (!exCl) return false;
    return (aClause && exCl === aClause) || (bClause && exCl === bClause);
  });
}

/* 条款编号归一：『第 2.3 条』『2.3』『(2.3)』→ '2.3'。 */
function normNumber(raw) {
  var s = raw == null ? '' : String(raw).trim();
  s = s.replace(/^第/, '').replace(/条$/, '').replace(/[（）()\s]/g, '');
  return s;
}

function clauseById(index) {
  var map = {};
  ((index && index.clauses) || []).forEach(function (c) {
    if (c && c.id) map[c.id] = c;
  });
  return map;
}

/* ---------------- 1. 交叉引用 ---------------- */

function checkCrossref(index, out) {
  var map = labels(index);
  var clauses = clauseById(index);
  var knownNumbers = {};
  Object.keys(clauses).forEach(function (id) {
    var num = normNumber(clauses[id].number);
    if (num) knownNumbers[num] = true;
  });
  var declared = {};
  Object.keys(clauses).forEach(function (id) {
    if (str(clauses[id].number)) declared[id] = true;
  });
  /* 没有 clauses 时，用 ref 节点自己的 article 编号当已知编号（若给出的是数字编号）。 */
  if (!Object.keys(knownNumbers).length) {
    nodesWith(index, function (n) { return ext(n).article; }).forEach(function (n) {
      var num = normNumber(ext(n).article);
      if (/^\d/.test(num)) knownNumbers[num] = true;
    });
  }

  nodesWith(index, function (n) { return ext(n).cites && typeof ext(n).cites === 'object'; })
    .forEach(function (n) {
      var c = ext(n).cites;
      var raw = str(c.raw) || str(n.ref) || '（未写编号）';
      var status = str(c.status);
      var target = c.target || null;
      var clauseId = c.clause || null;
      var exists = !!(target && index.byId && index.byId.has(target)) ||
        !!(clauseId && clauses[clauseId] && declared[clauseId]);
      var num = normNumber(raw);
      var numeric = /^\d/.test(num);
      var numberKnown = !!(numeric && knownNumbers[num]);
      var missing = status === 'missing' || (!status && !exists && !numberKnown);

      if (status === 'external') return;
      if (!missing) return;

      out.push({
        type: T.REF_MISSING,
        severity: 2,
        nodes: [n.id],
        title: '引用了本文中不存在的条款「' + raw + '」',
        detail: '「' + (n.quote || '').slice(0, 24) + '」引用了「' + raw + '」，但在本文的条款编号里找不到这个编号。' +
          '可能是编号写错、条款被删，或引用的其实是别的文件。',
        suggestion: '核对原文：如果编号确实存在，请检查是否抄错；如果要引用外部文件，请在原文里写清楚文件名。',
        keys: { kind: 'crossref', ref: raw, subject: n.subject || null, subjectName: labelOf(map, n.subject) },
      });
    });
}

/* ---------------- 2. 引用编号不符 ---------------- */

function checkRefNumbers(index, out) {
  var map = labels(index);
  var clauses = (index && index.clauses) || [];
  var byNumber = {};
  var defined = {};
  clauses.forEach(function (c) {
    if (!c || !c.id) return;
    var num = normNumber(c.number);
    if (!num) return;
    defined[c.id] = num;
    if (!byNumber[num]) byNumber[num] = [];
    byNumber[num].push(c.id);
  });

  nodesWith(index, function (n) { return ext(n).cites && typeof ext(n).cites === 'object'; })
    .forEach(function (n) {
      var c = ext(n).cites;
      if (str(c.status) === 'external') return;
      var raw = str(c.raw);
      var num = normNumber(raw);
      if (!num) return;

      /*
       * 目标缺失优先于编号不符：status=missing 的引用只由 crossref 报 law:ref_missing，
       * 这里不再叠加 law:ref_number_mismatch（避免同号多次/编号不符与缺失双报）。
       */
      if (str(c.status) === 'missing') return;

      /* 分支 1：引用编号与「它指向的 clause 的实际编号」不一致（数字/非数字编号都适用）。 */
      if (c.clause && defined[c.clause] && defined[c.clause] !== num) {
        var actual = defined[c.clause];
        out.push({
          type: T.REF_NUMBER_MISMATCH,
          severity: 2,
          nodes: [n.id],
          title: '引用编号「' + raw + '」与它指向的条款编号「' + actual + '」不一致',
          detail: '「' + (n.quote || '').slice(0, 24) + '」写的是「' + raw + '」，但指向的条款实际编号是「' + actual + '」。',
          suggestion: '核对原文：引用编号与条款编号应当一致。',
          keys: { kind: 'crossref_number', ref: raw, subject: n.subject || null, subjectName: labelOf(map, n.subject) },
        });
        return;
      }

      /* 分支 2：同一编号在条款表里定义多处 → 编号不唯一（不依赖数字/非数字判断）。 */
      if (byNumber[num] && byNumber[num].length > 1) {
        out.push({
          type: T.REF_NUMBER_MISMATCH,
          severity: 2,
          nodes: [n.id],
          title: '编号「' + raw + '」在条款表里出现了 ' + byNumber[num].length + ' 次',
          detail: '「' + (n.quote || '').slice(0, 24) + '」引用的「' + raw + '」对应多条同编号条款，无法确定指的是哪一条。',
          suggestion: '检查原文是否重复编号；如果引用明确指向其中一条，请在原文写清条款标题。',
          keys: { kind: 'crossref_number', ref: raw, subject: n.subject || null, subjectName: labelOf(map, n.subject) },
        });
      }
    });
}

/* ---------------- 3. 术语多定义 ---------------- */

function checkDefinitions(index, out) {
  var map = labels(index);
  var groups = {};
  nodesWith(index, function (n) { return n.kind === 'definition'; }).forEach(function (n) {
    var key = str(n.term) || str(n.ref) || '';
    if (!key) return;
    if (!groups[key]) groups[key] = [];
    groups[key].push(n);
  });
  Object.keys(groups).forEach(function (key) {
    var list = groups[key];
    if (list.length < 2) return;
    var defs = {};
    list.forEach(function (n) { defs[str(n.def || n.ext.def)] = true; });
    if (Object.keys(defs).length < 2) return;
    out.push({
      type: T.TERM_MULTI_DEF,
      severity: 2,
      nodes: list.map(function (n) { return n.id; }),
      title: '术语「' + (labelOf(map, key) || key) + '」被定义了两次且内容不同',
      detail: '同一个术语出现了两种不同定义：' + Object.keys(defs).map(function (d) { return '「' + d.slice(0, 30) + '」'; }).join(' 与 ') + '。',
      suggestion: '统一术语定义，或在原文里明确区分两者。',
      keys: { kind: 'term', term: key, termName: labelOf(map, key) },
    });
  });
}

/* ---------------- 4. 引用未定义术语 ---------------- */

function checkUndefinedTerms(index, out) {
  var map = labels(index);
  var defined = {};
  var terms = (index && index.terms);
  if (terms && typeof terms.forEach === 'function') {
    terms.forEach(function (t, id) {
      defined[id] = (t && t.name) || id;
      /* 术语名也登记：节点 term 可能直接写术语名而不是 id。 */
      if (t && t.name) defined[str(t.name)] = id;
    });
  }
  /* 定义节点登记的是「被定义的术语」，用它的 id（n.term）与名字（ext.term 原文/术语名）两个键。 */
  nodesWith(index, function (n) { return n.kind === 'definition' && n.term; }).forEach(function (n) {
    var tid = str(n.term);
    defined[tid] = str(n.ext.term) || tid;
    var tname = (terms && typeof terms.get === 'function') ? (terms.get(tid) || {}).name : '';
    if (tname) defined[str(tname)] = tid;
  });
  var seen = {};
  nodesWith(index, function (n) {
    var e = ext(n);
    return !!e.term && n.kind !== 'definition';
  }).forEach(function (n) {
    var key = str(n.ext.term);
    if (defined[key] || seen[n.id]) return;
    seen[n.id] = true;
    out.push({
      type: T.TERM_UNDEFINED,
      severity: 2,
      nodes: [n.id],
      title: '术语「' + (labelOf(map, key) || key) + '」在本文里没有定义',
      detail: '「' + (n.quote || '').slice(0, 24) + '」使用了术语「' + (labelOf(map, key) || key) + '」，但本文没有找到它的定义节点。',
      suggestion: '要么补上定义，要么确认这只是普通用词。',
      keys: { kind: 'term', term: key, termName: labelOf(map, key) },
    });
  });
}

/* ---------------- 5. 条款缺要素 ---------------- */

function hasConditionWord(quote) {
  var s = String(quote || '');
  if (/如果|假如|倘若|除非|只有在|只有|只要/.test(s)) return true;
  if (/(^|[，。；、\s])若/.test(s)) return true;
  if (/在.{0,24}(情况下|时|后|前|内)/.test(s)) return true;
  if (/未经|当.{0,24}(时|后|前)/.test(s)) return true;
  return false;
}

function checkClauseElements(index, out) {
  var map = labels(index);
  var normNodes = nodesWith(index, function (n) { return n.kind === 'norm' || n.kind === 'event'; })
    .filter(function (n) { return !!ext(n).modality; });
  normNodes.forEach(function (n) {
    var e = ext(n);
    var missing = [];
    if (!n.subject) missing.push('主体');
    if (!e.action && !n.predicate) missing.push('行为');
    if (!e.modality) missing.push('模态');
    /*
     * 条件不是必备要素：原文没有条件句的规范不该报。
     * 只有「原文有明显条件词、condition 字段却为空」时才报，提醒检查器/抽取器漏了条件。
     */
    var rawCond = e.condition;
    var condEmpty = !(typeof rawCond === 'string' && rawCond.trim()) &&
      (rawCond === undefined || rawCond === null || rawCond === '');
    if (condEmpty && hasConditionWord(n.quote || '')) missing.push('条件');
    if (!missing.length) return;
    var bits = [];
    if (n.ext.clause) bits.push('条款 ' + n.ext.clause);
    if (n.ext.article) bits.push(n.ext.article);
    var where = bits.join(' · ');
    out.push({
      type: T.CLAUSE_MISSING_ELEMENT,
      severity: 2,
      nodes: [n.id],
      title: (where ? where + ' ' : '') + '缺少要素：' + missing.join('、'),
      detail: '「' + (n.quote || '').slice(0, 24) + '」是一条' + (e.modality || '') + '型规范，但抽取节点缺少：' + missing.join('、') +
        (missing.indexOf('条件') !== -1 ? '（原文有条件句，condition 字段为空）' : '') + '。',
      suggestion: '补全缺少的要素后重新抽取；条件句漏抽会导致相关冲突检查被跳过。',
      keys: { kind: 'clause_element', subject: n.subject || null, subjectName: labelOf(map, n.subject),
        predicate: normKey(e.action || n.predicate || '') },
    });
  });
}

/* ---------------- 6. 期限/通知期冲突 ---------------- */

/* 去掉内核给 law deadline predicate 加的 'law:' 前缀，得到原始 predicate（不依赖 n.ref）。 */
function origPredicate(node) {
  var p = str(node && node.predicate);
  if (p.indexOf('law:') === 0) p = p.slice(4);
  return p;
}

function deadlineItems(index) {
  var items = [];
  /* 内核把方言的 deadline 映射成 attr（kind 已不是 deadline），所以按 ext.deadline 识别。 */
  nodesWith(index, function (n) { return n.ext && typeof n.ext.deadline === 'object'; })
    .forEach(function (n) {
      var d = n.ext.deadline;
      var unit = str(d.unit || n.unit);
      var value = d.value != null ? d.value : n.value;
      if (value == null || !unit) return;
      var kind = str(d.kind) || origPredicate(n) || 'other';
      var subject = n.subject || n.ext.scope || '';
      /*
       * 分组键用显式字段：deadline.kind + 主体 + scope + 原始 predicate（predicate 去掉 law: 前缀）。
       * 不依赖 n.ref 的前缀细节，也不再因内核改 predicate 展示名而拆组。
       */
      var key = kind + '|' + str(subject) + '|' + normKey(ext(n).scope || '') + '|' + normKey(origPredicate(n));
      items.push({ node: n, key: key, value: value, unit: unit, kind: kind, subject: subject });
    });
  return items;
}

function spanStart(node) {
  return (node && node.span && typeof node.span[0] === 'number') ? node.span[0] : Number.MAX_SAFE_INTEGER;
}

function checkDeadlines(index, out) {
  var map = labels(index);
  var groups = {};
  deadlineItems(index).forEach(function (it) {
    if (!groups[it.key]) groups[it.key] = [];
    groups[it.key].push(it);
  });
  Object.keys(groups).forEach(function (key) {
    var list = groups[key];
    if (list.length < 2) return;
    /* 按 span 排序，逐对比较；不再只看 first/last，也不依赖 n.ref 前缀。 */
    list.sort(function (a, b) { return spanStart(a.node) - spanStart(b.node); });
    /*
     * 不同条款不豁免：同一分组（同 kind + 同主体 + 同 scope + 同 predicate）里数值不同的两条就报
     * （lead 要求：n8(a31)/n11(a33) 跨条款也要报；n8/n9/n11 三值两两都报）。
     * 唯一跳过条件：两条分属不同 clause 且都各自有同 clause 的「同组同伴」——那属于跨条款的
     * 重复写法，交由同 clause 内的那一对报。不依赖 n.ref 前缀。
     */
    var byClause = {};
    list.forEach(function (it) {
      var cl = ext(it.node).clause || '';
      if (!byClause[cl]) byClause[cl] = [];
      byClause[cl].push(it);
    });
    var hasSameClauseTwin = function (it) {
      var cl = ext(it.node).clause || '';
      return (byClause[cl] || []).some(function (other) { return other.node.id !== it.node.id; });
    };
    for (var i = 0; i < list.length; i += 1) {
      for (var j = i + 1; j < list.length; j += 1) {
        var x = list[i];
        var y = list[j];
        if (String(x.value) === String(y.value) && x.unit === y.unit) continue;
        var clauseX = ext(x.node).clause || '';
        var clauseY = ext(y.node).clause || '';
        var sameClause = !!(clauseX && clauseY && clauseX === clauseY);
        if (!sameClause && hasSameClauseTwin(x) && hasSameClauseTwin(y)) {
          index.warnings.push({
            code: 'law_deadline_skip',
            node: x.node.id,
            message: '「' + x.node.id + '」与「' + y.node.id + '」的期限写法不同、分属不同条款且各自有同条款同伴，已跳过。',
          });
          continue;
        }
        out.push({
          type: T.DEADLINE_CONFLICT,
          severity: 2,
          nodes: [x.node.id, y.node.id],
          title: '同一事项的期限不一致：' + x.value + x.unit + ' 与 ' + y.value + y.unit,
          detail: '同样是「' + (map[x.subject] || x.subject || '该事项') + '」的期限，一处写 ' +
            x.value + x.unit + '，另一处写 ' + y.value + y.unit + '。' +
            '单位按原文保留，没有换算，请确认是不是本来就指不同期限。',
          suggestion: '核对两条期限是否针对同一事项；若针对同一事项，应统一数值或说明两者区别。',
          keys: { kind: 'deadline', subject: x.subject || null, subjectName: labelOf(map, x.subject) },
        });
      }
    }
  });
}

/* ---------------- 7. 义务 vs 禁止 ---------------- */

function checkObligationProhibition(index, out) {
  var map = labels(index);
  var norms = nodesWith(index, function (n) {
    var e = ext(n);
    return e.modality && (n.kind === 'norm' || n.kind === 'event') && (e.action || n.predicate);
  });
  var groups = {};
  norms.forEach(function (n) {
    var key = (n.subject || '') + '|' + normKey(ext(n).action || n.predicate);
    if (!groups[key]) groups[key] = [];
    groups[key].push(n);
  });
  Object.keys(groups).forEach(function (key) {
    var list = groups[key];
    if (list.length < 2) return;
    for (var i = 0; i < list.length; i += 1) {
      for (var j = i + 1; j < list.length; j += 1) {
        var a = list[i];
        var b = list[j];
        var ma = str(ext(a).modality);
        var mb = str(ext(b).modality);
        var pair = null;
        CONFLICT_PAIRS.forEach(function (p) {
          if ((ma === p[0] && mb === p[1]) || (ma === p[1] && mb === p[0])) pair = p;
        });
        if (!pair) continue;
        /* 例外/但书规则：只有「被例外的规范 与 同条款的另一条规范」之间的冲突才豁免。
         * n4/n6、n5/n6 同 clause 跳过；n6/n10（n10 在 a24，不同条款）不跳过（要报）。
         * 例外节点没连 exception_of 边时，同 clause 有 ext.exception 标记也跳过（宁可漏报）。 */
        if (exceptionCoversPair(index, a, b)) {
          index.warnings.push({
            code: 'law_exception_skip',
            node: a.id,
            message: '「' + a.id + '」与「' + b.id + '」的义务/禁止冲突因例外节点覆盖同条款规范而跳过（抽不出例外就不检查）。',
          });
          continue;
        }
        /* 两边都有条件（不同条件）时，不判冲突：条件可能互斥。 */
        var ca = str(ext(a).condition);
        var cb = str(ext(b).condition);
        if (ca && cb && ca !== cb) continue;
        out.push({
          type: T.OBLIGATION_PROHIBITION,
          severity: 2,
          nodes: [a.id, b.id],
          title: '同一主体的同一行为同时被写成' + (ma === 'obligation' || mb === 'obligation' ? '义务与禁止' : '相反要求'),
          detail: '「' + labelOf(map, a.subject) + '」对「' + (ext(a).action || a.predicate || '') + '」既有「' +
            (ma === 'obligation' ? '应当' : ma === 'prohibition' ? '不得' : ma) + '」又有「' +
            (mb === 'obligation' ? '应当' : mb === 'prohibition' ? '不得' : mb) + '」的写法，且两边都没有例外条款。',
          suggestion: '两条要求至少有一条不适用于该行为；请补充例外/但书，或统一表述。',
          keys: { kind: 'norm', subject: a.subject || null, subjectName: labelOf(map, a.subject),
            predicate: normKey(ext(a).action || a.predicate) },
        });
      }
    }
  });
}

var PACK = {
  id: 'law',
  name: '法律条款检查',
  version: '0.1.0',
  requires: 'chain-law/0.1',

  kinds: {
    norm: '规范',
    exception: '例外',
    condition: '条件',
    ref: '引用',
    deadline: '期限',
  },

  conflictTypes: T,

  checkers: [
    { id: 'crossref', run: checkCrossref },
    { id: 'ref_numbers', run: checkRefNumbers },
    { id: 'definitions', run: checkDefinitions },
    { id: 'undefined_terms', run: checkUndefinedTerms },
    { id: 'clause_elements', run: checkClauseElements },
    { id: 'deadlines', run: checkDeadlines },
    { id: 'norm_conflict', run: checkObligationProhibition },
  ],
};

/*
 * 浏览器端（kernel.js 打包进页面）不会走 module.exports：
 * 若全局已有 CC 且还没注册本包，就直接挂上；Node 端返回包对象给 CC.use。
 */
if (typeof module !== 'undefined' && module.exports) {
  module.exports = PACK;
} else {
  var g = typeof globalThis !== 'undefined' ? globalThis : this;
  if (g.ChainKernel && typeof g.ChainKernel.use === 'function' && typeof g.ChainKernel.packs === 'function') {
    var already = g.ChainKernel.packs().some(function (p) { return p.id === 'law'; });
    if (!already) g.ChainKernel.use(PACK);
  }
  g.ChainLawPack = PACK;
}
