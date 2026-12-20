/*
 * chaincheck kernel — law.js
 * 职责：注册法律方言 chain-law/0.1 的 normalize（方言层，半层）。
 *
 * 规范见 ir/law/SPEC.md「与内核的映射」。这里只做两件事：
 *   1. 把方言字段映射到内部模型（Node 的固定字段 + node.ext 上的方言字段）
 *   2. 给 packs/law.js 的检查器留下它要读的东西（index.parties / index.clauses /
 *      node.ext。悬挂引用保留成节点，不在这里丢弃——是否报 law:ref_missing 由检查器定）
 *
 * 不改 chain-ir/0.1 的 normalize（在 core.js 里），两条方言并存。
 * 纯函数，无副作用，不依赖任何第三方库。
 */
(function (root) {
  'use strict';

  const CC = (root.ChainKernel = root.ChainKernel || {});

  CC.LAW_IR_VERSION = 'chain-law/0.1';

  /* 方言 kind → 内核 Node.kind（SPEC 的映射表）。 */
  const KIND_MAP = {
    norm: 'event',
    exception: 'event',
    condition: 'event',
    ref: 'event',
    claim: 'claim',
    neg: 'neg',
    definition: 'definition',
    deadline: 'attr',
  };

  /* 挂在 node.ext 上的方言字段（SPEC：modality/action/condition/exception/cites/
   * deadline/scope/clause/article/basis）。内核 Node 上没有对应字段的一律走这里。 */
  const EXT_KEYS = [
    'modality', 'action', 'condition', 'exception', 'cites',
    'deadline', 'scope', 'clause', 'article', 'basis',
  ];

  /* 条款表里有编号但没有规范节点挂在上面时，用这个占位术语当 deadline 的 subject。 */
  const CLAUSE_PLACEHOLDER = '__clause__';

  /*
   * deadline 节点映射成内核 attr，但「同一属性两个取值」对期限来说不成立：
   * 两个期限分属不同条款（例如通知期 30 日 vs 10 日）正是 packs/law.js 的
   * law:deadline_conflict 要报的，不能被核心的 checkAttributes 先当成
   * value_drift 抢报（1.0.4 因此加：期限节点的 predicate 走 law: 前缀命名空间）。
   * attr 是内核唯一按 subject+predicate 归组的类型（attributes 检查、SMT 编译）。
   * 前缀只改展示名（CC.predicateName 原样返回 predicate）；packs/law.js 的 deadline
   * 检查器读 ext.deadline 与 n.value / n.unit，不按 predicate 归组，不受影响。
   * 前缀的归组效果：同一 subject 下，deadline 的 predicate 是「law:通知期」而不是
   * 「通知期」，与普通 attr 节点不会同组；而 deadline 检查器也不靠 predicate 判冲突。
   */
  const DEADLINE_PREDICATE_PREFIX = 'law:';

  /* 方言自己的关系（链检核心只认 before/supports/requires/attacks）。
   * 必须保留：packs/law.js 的 exception_of 规则靠它。 */
  const LAW_RELS = ['exception_of', 'condition_of', 'defines', 'cites', 'supersedes'];

  /* 与 core.js 的 normalize01 用同一套 RELS；方言关系另走 LAW_RELS。 */
  const CORE_RELS = ['before', 'supports', 'requires', 'attacks'];

  function irError(message) {
    const e = new Error(message);
    e.name = 'IRInvalid';
    e.code = 'IR_INVALID';
    return e;
  }

  /* 条款号归一：『第 2.3 条』『2.3』『(2.3)』→ '2.3'。
   * 与 packs/law.js 的 normNumber 保持一致（两处都要能独立工作）。 */
  function normNumber(raw) {
    let s = raw == null ? '' : String(raw).trim();
    s = s.replace(/^第/, '').replace(/条$/, '').replace(/[（）()\s]/g, '');
    return s;
  }

  function isObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  /*
   * chain-law/0.1 → 内部模型。
   * 结构性错误抛 IRInvalid；节点级问题进 dropped / warnings；引文定位不到才拒收节点。
   */
  function normalizeLaw(raw) {
    if (!Array.isArray(raw.nodes)) {
      throw irError('IR.nodes 必须是数组（当前是 ' +
        (raw.nodes === undefined ? '未提供' : typeof raw.nodes) + '）');
    }

    const warnings = [];
    const dropped = [];
    const doc = isObj(raw.doc) ? raw.doc : {};
    const text = typeof doc.text === 'string' ? doc.text : '';
    const baseDay = CC.parseDate(doc.baseDate);
    const endDay = CC.parseDate(doc.endDate);

    /* ---- parties（方言层保留；检查器读 index.parties 取当事人显示名） ---- */
    const parties = [];
    const partyIds = new Set();
    (Array.isArray(raw.parties) ? raw.parties : []).forEach(function (p, i) {
      if (!isObj(p) || !p.id) {
        warnings.push({ code: 'party_invalid', message: '第 ' + (i + 1) + ' 个当事人缺少 id，已忽略' });
        return;
      }
      partyIds.add(p.id);
      parties.push({
        id: p.id,
        name: p.name || p.id,
        aliases: Array.isArray(p.aliases) ? p.aliases.slice() : [],
        role: p.role || null,
      });
    });

    /* ---- clauses（方言层保留；检查器读 index.clauses 做编号/引用比对） ---- */
    const clauses = [];
    const clauseIds = new Set();
    const clauseNumbers = new Set();
    (Array.isArray(raw.clauses) ? raw.clauses : []).forEach(function (c, i) {
      if (!isObj(c) || !c.id) {
        warnings.push({ code: 'clause_invalid', message: '第 ' + (i + 1) + ' 个条款缺少 id，已忽略' });
        return;
      }
      clauseIds.add(c.id);
      const num = normNumber(c.number);
      if (num) clauseNumbers.add(num);
      clauses.push({
        id: c.id,
        number: c.number == null ? null : c.number,
        title: c.title == null ? null : c.title,
        level: Number.isInteger(c.level) ? c.level : 1,
        parent: c.parent == null ? null : c.parent,
      });
    });

    /* ---- terms：内部模型是 Map（id → {id,name,exclusive[]}） ----
     * 当事人 id 也进主体解析表（SPEC：subject 可以直接填 parties 的 id）。 */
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
    parties.forEach(function (p) {
      if (terms.has(p.id)) return;
      terms.set(p.id, { id: p.id, name: p.name || p.id, exclusive: [] });
    });

    /* ---- nodes ---- */
    const nodes = [];
    const byId = new Map();
    let placeholderTerms = 0;

    raw.nodes.forEach(function (n, i) {
      const where = '节点#' + (i + 1) + (n && n.id ? '(' + n.id + ')' : '');

      function drop(code, message) {
        dropped.push({ id: n && n.id ? n.id : null, code: code, message: message });
        warnings.push({ code: code, node: n && n.id, message: message });
      }

      if (!isObj(n) || !n.id) return drop('node_invalid', where + ' 缺少 id');
      if (byId.has(n.id)) return drop('node_dup', '节点 id 重复：' + n.id);
      if (!n.kind) return drop('node_kind', n.id + ' 缺少 kind，已拒收');
      const coreKind = KIND_MAP[n.kind];
      if (!coreKind) {
        return drop('node_kind', n.id + ' 的 kind 不合法（不是 chain-law/0.1 的节点类型）：' + n.kind);
      }
      if (typeof n.quote !== 'string' || !n.quote.trim()) {
        return drop('node_quote', n.id + ' 没有引文，无法回到原文，已拒收');
      }

      /* 引文定位（第一道防幻觉闸）。没有 doc.text 时跳过，节点仍然可用。 */
      let span = null;
      if (text) {
        const at = CC.locate(text, n.quote, n.occurrence);
        if (at === -1) {
          return drop('quote_not_found', n.id + ' 的引文在原文中找不到，已拒收：' + n.quote);
        }
        span = [at, at + n.quote.length];
      }

      const ext = {};
      EXT_KEYS.forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(n, k) && n[k] !== undefined) ext[k] = n[k];
      });
      /* SPEC：exception 节点的 ext.exception = true。 */
      if (n.kind === 'exception') ext.exception = true;

      /* claim / neg：内核要求 claim.requires 是数组、neg 必须有 target，
       * 与 chain-ir/0.1 的规则一致，不合格就拒收（报错要清楚）。 */
      if (n.kind === 'neg' && !n.target) {
        return drop('neg_target', n.id + ' 缺少 target');
      }

      /* deadline 节点的 subject 缺省：用 scope / term / 所在条款号的占位术语。
       * 内核 attr 检查要求 subject 在 terms 里、predicate 与 value 都非空；
       * 这里补齐占位，避免 deadline 节点被核心的 attr_subject/term_missing 丢掉。 */
      let subject = n.subject || null;
      if (n.kind === 'deadline') {
        if (!subject) {
          if (n.scope) subject = n.scope;
          else if (n.term) subject = n.term;
          else if (ext.clause) subject = ext.clause;
          else subject = CLAUSE_PLACEHOLDER;
        }
        if (!terms.has(subject)) {
          terms.set(subject, { id: subject, name: subject, exclusive: [] });
          placeholderTerms += 1;
        }
      }

      const node = {
        id: n.id,
        kind: coreKind,
        quote: n.quote,
        span: span,
        time: Number.isInteger(n.time) ? n.time : null,
        subject: subject,
        predicate: n.predicate || null,
        value: Object.prototype.hasOwnProperty.call(n, 'value') ? n.value : undefined,
        unit: n.unit || null,
        ref: n.ref || null,
        def: typeof n.def === 'string' ? n.def : null,
        term: n.term || null,
        target: n.target || null,
        requires: Array.isArray(n.requires) ? n.requires.slice() : [],
        confidence: typeof n.confidence === 'number' ? n.confidence : null,
        story: null,
        ext: ext,
      };

      /* SPEC 的映射：norm/exception/condition 的 ref 取 action 或 predicate；
       * ref 节点的 ref = cites.raw。ref 是内核事件节点的名字，缺了报告不好读。 */
      if (ext.cites && isObj(ext.cites) && ext.cites.raw) {
        node.ref = n.ref || ext.cites.raw;
      }
      if (!node.ref) {
        const verb = n.kind === 'norm' || n.kind === 'exception' || n.kind === 'condition';
        if (verb && (ext.action || n.predicate)) node.ref = ext.action || n.predicate;
        else if (n.kind === 'deadline' && n.predicate) node.ref = n.predicate;
        else node.ref = n.quote.slice(0, 12);
      }

      /* deadline 节点要能被内核 attr 检查接受：缺 predicate / value 就补占位。 */
      if (node.kind === 'attr') {
        if (!node.predicate) {
          const d = ext.deadline;
          node.predicate = (d && d.kind) ? String(d.kind) : '期限';
        }
        /* 1.0.4：期限 predicate 加 law: 前缀，不被核心 attr 检查按属性归组误报。 */
        if (node.predicate.indexOf(DEADLINE_PREDICATE_PREFIX) !== 0) {
          node.predicate = DEADLINE_PREDICATE_PREFIX + node.predicate;
        }
        if (node.value === undefined) {
          const d = ext.deadline;
          if (d && d.value !== undefined) node.value = d.value;
          else return drop('attr_value', n.id + ' 缺少 value（deadline 节点需要 value）');
        }
      }

      /* definition 节点：term / def 必须在。term 可以是术语名（SPEC：term 是 terms id 或术语名）。 */
      if (node.kind === 'definition') {
        if (!node.term) return drop('def_term', n.id + ' 缺少 term');
        if (!node.def) return drop('def_content', n.id + ' 缺少 def');
        if (!terms.has(node.term)) {
          /* 允许 term 写术语名：按名字登记一个术语条目，检查器仍能按名字归组。 */
          const byName = Array.from(terms.values()).some(function (t) { return t.name === node.term; });
          if (!byName) {
            terms.set(node.term, { id: node.term, name: node.term, exclusive: [] });
            placeholderTerms += 1;
          }
        }
      }

      nodes.push(node);
      byId.set(node.id, node);
    });

    /* ---- 悬挂引用：ref / cites 指向不存在的条款 —— 保留为节点，只记警告 ----
     * SPEC 1.0.4：指向上文不存在的条款不是丢弃理由，是 law:ref_missing 的输入。
     * 这里只做「记录」，不做判定；cites.status 原样留给检查器读。 */
    nodes.forEach(function (n) {
      const ext = n.ext || {};
      const c = ext.cites;
      if (isObj(c)) {
        const st = String(c.status || '');
        if (st === 'missing') {
          warnings.push({
            code: 'ref_dangling',
            node: n.id,
            message: n.id + ' 的交叉引用「' + (c.raw || '') + '」指向本文不存在的条款（保留，交由检查器报出）。',
          });
        } else if (!st) {
          const targetOk = c.target && byId.has(c.target);
          const clauseOk = c.clause && clauseIds.has(c.clause);
          const num = normNumber(c.raw);
          const numOk = num && clauseNumbers.has(num);
          if (!targetOk && !clauseOk && !numOk) {
            warnings.push({
              code: 'ref_dangling',
              node: n.id,
              message: n.id + ' 的交叉引用「' + (c.raw || '') + '」没有解析到条款（保留，交由检查器报出）。',
            });
          }
        }
      } else if (n.ref && ext.cites === undefined) {
        /* 只有 ref（没有 cites）且编号在条款表里找不到：按悬挂引用保留给检查器。
         * 没有条款表（clauses 为空或缺）时不做判断，避免把整篇文档的编号都当悬挂。 */
        const num = normNumber(n.ref);
        if (num && /^\d/.test(num) && clauseNumbers.size && !clauseNumbers.has(num)) {
          warnings.push({
            code: 'ref_dangling',
            node: n.id,
            message: n.id + ' 的引文编号「' + n.ref + '」在条款表里找不到（保留，交由检查器报出）。',
          });
        } else if (num && /^\d/.test(num) && !clauseNumbers.size) {
          warnings.push({
            code: 'ref_no_clauses',
            node: n.id,
            message: n.id + ' 是交叉引用节点，但本文没有 clauses 条款表，无法核对编号「' + n.ref + '」。',
          });
        }
      }
    });

    /* ---- edges ----
     * 保留方言关系（exception_of 等），也接受核心关系。
     * 指向不存在节点的边：记 edge_dangling 警告后跳过（节点层面的悬挂引用已在上文保留）。 */
    const edges = [];
    (Array.isArray(raw.edges) ? raw.edges : []).forEach(function (e) {
      if (!isObj(e) || !e.from || !e.to) {
        warnings.push({ code: 'edge_invalid', message: '无效的边，已忽略' });
        return;
      }
      if (CORE_RELS.indexOf(e.rel) === -1 && LAW_RELS.indexOf(e.rel) === -1) {
        warnings.push({ code: 'edge_rel', message: e.from + '→' + e.to + ' 的关系不合法：' + e.rel });
        return;
      }
      if (!byId.has(e.from) || !byId.has(e.to)) {
        warnings.push({ code: 'edge_dangling', message: '边 ' + e.from + '→' + e.to + ' 指向不存在的节点' });
        return;
      }
      edges.push({ from: e.from, to: e.to, rel: e.rel });
    });

    /* requires 边：与 check.js 一致，把目标补进 claim 节点的 requires。 */
    edges.forEach(function (e) {
      if (e.rel !== 'requires') return;
      const claim = byId.get(e.from);
      if (claim && claim.requires.indexOf(e.to) === -1) claim.requires.push(e.to);
    });

    /* ---- 例外节点必须连 exception_of 边 ----
     * SPEC：例外/但书是独立节点，并用 edges[].rel: "exception_of" 指向被例外的 norm；
     * 抽不出例外就不做相关冲突检查。这里只提示「例外节点没连边」——不丢弃、不改判定，
     * 是否跳过冲突由 packs/law.js 的检查器决定。 */
    const exceptionLinked = new Set();
    edges.forEach(function (e) {
      if (e.rel === 'exception_of') exceptionLinked.add(e.from);
    });
    nodes.forEach(function (n) {
      if (n.kind !== 'event' || !n.ext || n.ext.exception !== true) return;
      if (exceptionLinked.has(n.id)) return;
      warnings.push({
        code: 'law_exception_unlinked',
        node: n.id,
        message: n.id + ' 是例外/但书节点，但没有 exception_of 边指向被例外的条款；该条款的义务/禁止冲突可能不会跳过。',
      });
    });

    /* ---- rules：结构上允许，法律方言一般留空 ---- */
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

    if (placeholderTerms) {
      warnings.push({
        code: 'law_placeholder_terms',
        message: '有 ' + placeholderTerms + ' 个主体/术语不在 terms 或 parties 里（deadline 节点的 subject 占位或 term 写的术语名），已自动补进主体表。',
      });
    }

    return {
      title: doc.title || '未命名文稿',
      text: text,
      hasText: !!text,
      predicates: isObj(raw.predicates) ? raw.predicates : {},
      terms: terms,
      nodes: nodes,
      byId: byId,
      edges: edges,
      rules: rules,
      baseDay: baseDay,
      endDay: endDay,
      warnings: warnings,
      dropped: dropped,
      /* 方言层额外字段：核心代码不读，packs/law.js 的检查器读。 */
      parties: parties,
      clauses: clauses,
      dialect: CC.LAW_IR_VERSION,
    };
  }

  CC.registerDialect(CC.LAW_IR_VERSION, { normalize: normalizeLaw });
  /* 供 test/contract.js 比对 packs/law.js 的同名实现（两处需各自能独立运行，只许一致）。 */
  CC.lawNormNumber = normNumber;
})(typeof globalThis !== 'undefined' ? globalThis : this);
