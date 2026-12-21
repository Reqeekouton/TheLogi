/*
 * chaincheck kernel — core.js
 * 职责：IR 校验、引文定位、建立索引。
 * 纯函数，无副作用，不依赖任何第三方库。
 */
(function (root) {
  'use strict';

  const CC = (root.ChainKernel = root.ChainKernel || {});

  CC.VERSION = '1.0.51-alpha';
  CC.IR_VERSION = 'chain-ir/0.1';

  CC.KIND_LABELS = {
    attr: '属性断言',
    event: '事件',
    claim: '结论',
    definition: '定义',
    neg: '否定',
  };

  const KINDS = Object.keys(CC.KIND_LABELS);
  const RELS = ['before', 'supports', 'requires', 'attacks'];

  function isObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  CC.isObj = isObj;

  function irError(message) {
    const e = new Error(message);
    e.name = 'IRInvalid';
    e.code = 'IR_INVALID';
    return e;
  }

  /* 在原文中定位引文。occurrence 为第几次出现（0 起）。找不到返回 -1。 */
  CC.locate = function (text, quote, occurrence) {
    if (typeof text !== 'string' || typeof quote !== 'string' || !quote) return -1;
    const nth = Math.max(0, (occurrence | 0) || 0);
    let idx = -1;
    for (let k = 0; k <= nth; k += 1) {
      idx = text.indexOf(quote, idx + 1);
      if (idx === -1) return -1;
    }
    return idx;
  };

  /* 值的展示形式，报告和 HTML 共用。 */
  CC.formatValue = function (value, unit) {
    let s;
    if (typeof value === 'boolean') s = value ? '是' : '否';
    else s = String(value);
    if (unit) s += ' ' + unit;
    return s;
  };

  /* 值是否可比较（同类型）。字符串与数字不互相比较。 */
  CC.comparable = function (a, b) {
    if (typeof a === 'number' && typeof b === 'number') return true;
    if (typeof a === 'string' && typeof b === 'string') return true;
    if (typeof a === 'boolean' && typeof b === 'boolean') return true;
    return false;
  };

  CC.sameValue = function (a, b) {
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9;
    return String(a).trim() === String(b).trim();
  };

  /* 常见英文谓词的默认中文名，避免报告里出现 age / sect 这种裸键。 */
  const PREDICATE_NAMES = {
    age: '年龄',
    sect: '门派',
    name: '姓名',
    gender: '性别',
    height: '身高',
    status: '生死状态',
    location: '所在之处',
    mood: '心境',
    years_since_entry: '入门年数',
    sword_where: '佩剑所在',
    has_bloodpact: '是否立血契',
    fears_fire: '是否畏火',
    said_harmless: '宣称无害',
  };

  CC.predicateName = function (index, predicate) {
    if (index && index.predicates && index.predicates[predicate]) return index.predicates[predicate];
    return PREDICATE_NAMES[predicate] || predicate;
  };

  /* ---------------- 日历：纯整数运算，绝不用 Date ---------------- */

  /* 公历日期 → 天序号（1970-01-01 为 0）。Howard Hinnant 的 days_from_civil。 */
  CC.dayOfDate = function (y, m, d) {
    if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
    if (m < 1 || m > 12) return null;
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
    if (d < 1 || d > dim) return null;
    const yy = y - (m <= 2 ? 1 : 0);
    const era = Math.floor(yy / 400);
    const yoe = yy - era * 400;
    const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  };

  /* 天序号 → 'YYYY-MM-DD'。 */
  CC.dateOfDay = function (z) {
    if (!Number.isInteger(z)) return null;
    let n = z + 719468;
    const era = Math.floor(n / 146097);
    const doe = n - era * 146097;
    const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    const y0 = yoe + era * 400;
    const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    const mp = Math.floor((5 * doy + 2) / 153);
    const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    const m = mp + (mp < 10 ? 3 : -9);
    const y = y0 + (m <= 2 ? 1 : 0);
    const p2 = function (v) { return v < 10 ? '0' + v : String(v); };
    return y + '-' + p2(m) + '-' + p2(d);
  };

  /* 接受 'YYYY-MM-DD' 或 'YYYY/MM/DD'，返回天序号；不合法返回 null。 */
  CC.parseDate = function (text) {
    if (typeof text !== 'string') return null;
    const m = /^\s*(\d{4})[-/](\d{1,2})[-/](\d{1,2})\s*$/.exec(text);
    if (!m) return null;
    return CC.dayOfDate(Number(m[1]), Number(m[2]), Number(m[3]));
  };

  /*
   * 把 IR 变成可查询的索引。
   * 返回 { title, text, terms, nodes, byId, edges, rules, warnings, dropped, hasText }
   * 结构性问题抛 IRInvalid；节点级问题进 warnings 并丢弃该节点（激进拒收，防幻觉）。
   */
  /*
   * storyTime = 故事时间，和叙事序位（time）是两回事。
   * time 是"读者读到的第几段"，只能用来归组和排阅读顺序；
   * storyTime 是"故事里到底哪天"，时间类判定只认它。
   *
   * 形状（单一带 type 的对象，不给字符串/对象双类型）：
   *   { type: 'absolute', date: '2026-07-08' }
   *   { type: 'after', ref: 'n1' }        在 n1 之后
   *   { type: 'before', ref: 'n1' }       在 n1 之前
   *   { type: 'offset', ref: 'n1', days: 3 }   在 n1 之后 3 天
   *   { type: 'start' } / { type: 'end' }  需要 doc.baseDate / doc.endDate
   */
  function normalizeStory(raw, where, warnings) {
    if (raw === undefined || raw === null || raw === '') return null;
    if (!isObj(raw)) {
      warnings.push({ code: 'story_time_invalid', message: where + ' 的 storyTime 必须是对象，已忽略' });
      return null;
    }
    const type = String(raw.type || '').toLowerCase();
    if (type === 'absolute') {
      const day = CC.parseDate(raw.date || raw.value);
      if (day === null) {
        warnings.push({
          code: 'story_time_invalid',
          message: where + ' 的 storyTime.date 不是合法日期（要 YYYY-MM-DD）：' + (raw.date || raw.value),
        });
        return null;
      }
      return { type: 'absolute', day: day };
    }
    if (type === 'start' || type === 'end') return { type: type };
    if (type === 'after' || type === 'before' || type === 'offset') {
      const ref = raw.ref || raw.target;
      if (typeof ref !== 'string' || !ref) {
        warnings.push({ code: 'story_time_invalid', message: where + ' 的 storyTime 缺少 ref，已忽略' });
        return null;
      }
      if (type === 'offset') {
        const days = Number(raw.days);
        if (!Number.isInteger(days) || Math.abs(days) > 36500) {
          warnings.push({ code: 'story_time_invalid', message: where + ' 的 storyTime.days 必须是 -36500~36500 的整数' });
          return null;
        }
        return { type: 'offset', ref: ref, days: days };
      }
      return { type: type, ref: ref };
    }
    warnings.push({ code: 'story_time_invalid', message: where + ' 的 storyTime.type 不认识：' + (raw.type || '（空）') });
    return null;
  }

  /*
   * chain-ir/0.1 的方言适配器。
   * 这是唯一知道这套字段拼写的地方——内核其他文件只认内部模型。
   */
  function normalize01(raw) {
    /* 空数组不是错误：一段文字可能本来就没有可机械判定的内容。
     * 只有"根本不是数组"才是结构性问题。空的情况由 CC.run 记 no_nodes 警告。 */
    if (!Array.isArray(raw.nodes)) {
      throw irError('IR.nodes 必须是数组（当前是 ' + (raw.nodes === undefined ? '未提供' : typeof raw.nodes) + '）');
    }

    const warnings = [];
    const dropped = [];
    const doc = isObj(raw.doc) ? raw.doc : {};
    const text = typeof doc.text === 'string' ? doc.text : '';
    const baseDay = CC.parseDate(doc.baseDate);
    const endDay = CC.parseDate(doc.endDate);

    const terms = new Map();
    (Array.isArray(raw.terms) ? raw.terms : []).forEach(function (t, i) {
      if (!isObj(t) || !t.id) {
        warnings.push({ code: 'term_invalid', message: '第 ' + (i + 1) + ' 个术语缺少 id，已忽略' });
        return;
      }
      terms.set(t.id, {
        id: t.id,
        name: t.name || t.id,
        exclusive: Array.isArray(t.exclusive) ? t.exclusive.slice() : [],
      });
    });

    const nodes = [];
    const byId = new Map();

    raw.nodes.forEach(function (n, i) {
      const where = '节点#' + (i + 1) + (n && n.id ? '(' + n.id + ')' : '');

      function drop(code, message) {
        dropped.push({ id: n && n.id ? n.id : null, code: code, message: message });
        warnings.push({ code: code, node: n && n.id, message: message });
      }

      if (!isObj(n) || !n.id) return drop('node_invalid', where + ' 缺少 id');
      if (byId.has(n.id)) return drop('node_dup', '节点 id 重复：' + n.id);
      if (KINDS.indexOf(n.kind) === -1) return drop('node_kind', n.id + ' 的 kind 不合法：' + n.kind);
      if (typeof n.quote !== 'string' || !n.quote.trim()) {
        return drop('node_quote', n.id + ' 没有引文，无法回到原文，已拒收');
      }

      let span = null;
      if (text) {
        const at = CC.locate(text, n.quote, n.occurrence);
        if (at === -1) {
          return drop('quote_not_found', n.id + ' 的引文在原文中找不到，已拒收：' + n.quote);
        }
        span = [at, at + n.quote.length];
      }

      const node = {
        id: n.id,
        kind: n.kind,
        quote: n.quote,
        span: span,
        time: Number.isInteger(n.time) ? n.time : null,
        subject: n.subject || null,
        predicate: n.predicate || null,
        value: Object.prototype.hasOwnProperty.call(n, 'value') ? n.value : undefined,
        unit: n.unit || null,
        ref: n.ref || null,
        def: typeof n.def === 'string' ? n.def : null,
        term: n.term || null,
        target: n.target || null,
        requires: Array.isArray(n.requires) ? n.requires.slice() : [],
        confidence: typeof n.confidence === 'number' ? n.confidence : null,
        story: normalizeStory(n.storyTime, where, warnings),
      };

      if (node.kind === 'attr') {
        if (!node.subject) return drop('attr_subject', n.id + ' 缺少 subject');
        if (!node.predicate) return drop('attr_predicate', n.id + ' 缺少 predicate');
        if (node.value === undefined) return drop('attr_value', n.id + ' 缺少 value');
        if (!terms.has(node.subject)) {
          return drop('term_missing', n.id + ' 的主体 ' + node.subject + ' 不在 terms 中');
        }
      }
      if (node.kind === 'definition') {
        if (!node.term) return drop('def_term', n.id + ' 缺少 term');
        if (!node.def) return drop('def_content', n.id + ' 缺少 def');
        if (!terms.has(node.term)) return drop('term_missing', n.id + ' 的术语 ' + node.term + ' 不在 terms 中');
      }
      if (node.kind === 'neg' && !node.target) return drop('neg_target', n.id + ' 缺少 target');
      if (node.kind === 'event' && !node.ref) node.ref = node.quote.slice(0, 12);

      nodes.push(node);
      byId.set(node.id, node);
    });

    nodes.forEach(function (n) {
      if (n.kind === 'neg' && !byId.has(n.target)) {
        warnings.push({ code: 'neg_dangling', node: n.id, message: n.id + ' 否定的目标不存在：' + n.target });
      }
    });

    const edges = [];
    (Array.isArray(raw.edges) ? raw.edges : []).forEach(function (e) {
      if (!isObj(e) || !e.from || !e.to) {
        warnings.push({ code: 'edge_invalid', message: '无效的边，已忽略' });
        return;
      }
      if (RELS.indexOf(e.rel) === -1) {
        warnings.push({ code: 'edge_rel', message: e.from + '→' + e.to + ' 的关系不合法：' + e.rel });
        return;
      }
      if (!byId.has(e.from) || !byId.has(e.to)) {
        warnings.push({ code: 'edge_dangling', message: '边 ' + e.from + '→' + e.to + ' 指向不存在的节点' });
        return;
      }
      edges.push({ from: e.from, to: e.to, rel: e.rel });
    });

    const rules = [];
    (Array.isArray(raw.rules) ? raw.rules : []).forEach(function (r, i) {
      if (!isObj(r) || !Array.isArray(r.if) || !Array.isArray(r.then) || !r.then.length) {
        warnings.push({ code: 'rule_invalid', message: '第 ' + (i + 1) + ' 条规则结构不合法，已忽略' });
        return;
      }
      rules.push({
        id: r.id || 'r' + (i + 1),
        if: r.if.filter(function (x) { return byId.has(x); }),
        then: r.then.filter(function (x) { return byId.has(x); }),
      });
    });

    const predicates = isObj(raw.predicates) ? raw.predicates : {};

    return {
      title: doc.title || '未命名文稿',
      text: text,
      hasText: !!text,
      predicates: predicates,
      terms: terms,
      nodes: nodes,
      byId: byId,
      edges: edges,
      rules: rules,
      baseDay: baseDay,
      endDay: endDay,
      warnings: warnings,
      dropped: dropped,
    };
  }

  /* ---------------- 方言层（半层） ---------------- */

  const dialects = Object.create(null);

  CC.dialects = dialects;

  /*
   * 注册一种 IR 方言。适配器负责把自己的字段映射成内部模型。
   * 内核其他文件不允许再读 raw.ir —— 分发只发生在这里。
   */
  CC.registerDialect = function (id, spec) {
    if (typeof id !== 'string' || !id) throw irError('方言需要 id');
    if (!isObj(spec) || typeof spec.normalize !== 'function') {
      throw irError('方言 ' + id + ' 需要 normalize(raw)');
    }
    dialects[id] = { id: id, normalize: spec.normalize };
    return dialects[id];
  };

  CC.dialectIds = function () {
    return Object.keys(dialects);
  };

  /* 方言 → 内部模型。未知版本在这里拒绝，判定层不管版本。 */
  CC.normalize = function (raw) {
    if (!isObj(raw)) throw irError('IR 根节点必须是对象');
    const id = (typeof raw.ir === 'string' && raw.ir) ? raw.ir : CC.IR_VERSION;
    const dialect = dialects[id];
    if (!dialect) {
      throw irError('IR 版本不支持：' + id + '（已注册：' + Object.keys(dialects).join(', ') + '）');
    }
    return dialect.normalize(raw);
  };

  /* 兼容别名：alpha 期间旧调用继续可用，beta v2 移除。 */
  CC.index = function (raw) {
    return CC.normalize(raw);
  };

  CC.registerDialect(CC.IR_VERSION, { normalize: normalize01 });
})(typeof globalThis !== 'undefined' ? globalThis : this);
