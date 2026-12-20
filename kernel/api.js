/*
 * chaincheck kernel — api.js
 * 职责：核心与外围之间的契约层。
 *
 * 这里只有接口和守门逻辑，不写任何判定。
 * 契约全文见 kernel/CONTRACT.md。
 */
(function (root) {
  'use strict';

  const CC = (root.ChainKernel = root.ChainKernel || {});

  /* 接口形状的版本号。与 CC.VERSION 无关：改契约才动它。
   * v2：冲突多出 keys（语义键，给记忆用）与 confidence / ai（复核结论）。
   * v3：时间分两轴（叙事序位 / 故事时间），time_tie 移除，新增 time_cycle。
   * v4（1.0.4）：插件 severity 上限为 2（1 级硬矛盾只归内核）；扩展包 requires
   *     接受「已注册方言」（chain-law/0.1 等），不再只认 CC.IR_VERSION。 */
  CC.CONTRACT_VERSION = 4;

  /* 插件（扩展包检查器）能给出的最高严重度。1 级硬矛盾只属于内核规则的判定。
   * 这是 1.0.4 的收紧：以前插件可以发 1 级，现在插件发 1 级会被丢弃并留
   * conflict_severity_cap 警告。AI 复核（adjudicate.js）仍最高 2 级（/3 弱）。 */
  CC.PACK_MAX_SEVERITY = 2;

  /* 地基：任何方言、任何扩展包都改变不了这四条。 */
  CC.INVARIANTS = ['quote_located', 'severity_three', 'deterministic', 'traceable'];

  /* 冻结接口：语义不可变。 */
  CC.FROZEN_API = [
    'VERSION', 'IR_VERSION', 'CONTRACT_VERSION',
    'SEVERITY', 'SEVERITY_LABEL', 'KIND_LABELS', 'CORE_TYPES',
    'locate', 'comparable', 'sameValue', 'formatValue',
    'normalize', 'check', 'run', 'assemble',
    'evidence', 'summaryLine',
  ];

  /* 预留接口：形状已定，实现可以很薄。 */
  CC.RESERVED_API = [
    'registerDialect', 'dialectIds',
    'use', 'packs', 'resetPacks',
    'registerRenderer', 'render', 'rendererIds',
    'adjudicate',
  ];

  /* 1.0.4 新冻结的常量：插件严重度上限。 */
  CC.FROZEN_API.push('PACK_MAX_SEVERITY');

  /* 预留命名空间（对象而不是函数）。 */
  CC.RESERVED_NAMESPACES = ['memory'];

  /* 核心冲突类型。扩展包不得冒用，否则等于冒充内核判定。 */
  CC.CORE_TYPES = new Set([
    'attr_conflict', 'value_drift', 'unit_conflict',
    'before_cycle', 'time_order_conflict', 'time_cycle',
    'rule_violation', 'claim_broken', 'premise_after', 'term_drift',
    'ai_finding',
  ]);

  const SEVERITIES = [1, 2, 3];

  function isObj(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function contractError(message) {
    const e = new Error(message);
    e.name = 'PackInvalid';
    e.code = 'PACK_INVALID';
    return e;
  }

  function warn(warnings, code, message, extra) {
    if (!warnings) return;
    const w = { code: code, message: message };
    if (extra) {
      Object.keys(extra).forEach(function (k) { w[k] = extra[k]; });
    }
    warnings.push(w);
  }

  /* 内核支持的方言：默认方言 CC.IR_VERSION + 已注册的方言（chain-law/0.1 等）。
   * 扩展包的 requires 要对这个集合取交集，而不是只认 CC.IR_VERSION。 */
  function dialectSupport() {
    const ids = [CC.IR_VERSION];
    if (typeof CC.dialectIds === 'function') {
      CC.dialectIds().forEach(function (id) {
        if (ids.indexOf(id) === -1) ids.push(id);
      });
    }
    return ids;
  }

  /* ---------------- 扩展包 ---------------- */

  const packs = [];

  function validatePack(pack) {
    if (!isObj(pack)) throw contractError('扩展包必须是对象');
    if (typeof pack.id !== 'string' || !pack.id.trim()) {
      throw contractError('扩展包缺少 id');
    }
    if (/^core[:.]/i.test(pack.id)) {
      throw contractError('扩展包不能占用 core 前缀：' + pack.id);
    }
    if (pack.requires) {
      const need = Array.isArray(pack.requires) ? pack.requires : [pack.requires];
      const supported = dialectSupport();
      const ok = need.some(function (id) { return supported.indexOf(id) !== -1; });
      if (!ok) {
        throw contractError('扩展包 ' + pack.id + ' 要求 ' + need.join(' / ') +
          '，当前内核支持 ' + supported.join(' / '));
      }
    }
    if (pack.kinds !== undefined) {
      if (!isObj(pack.kinds)) throw contractError('扩展包 ' + pack.id + ' 的 kinds 必须是对象');
      Object.keys(pack.kinds).forEach(function (k) {
        if (CC.KIND_LABELS[k]) {
          throw contractError('扩展包 ' + pack.id + ' 不能覆盖内置节点类型：' + k);
        }
      });
    }
    if (pack.predicates !== undefined && !isObj(pack.predicates)) {
      throw contractError('扩展包 ' + pack.id + ' 的 predicates 必须是对象');
    }
    if (pack.checkers !== undefined) {
      if (!Array.isArray(pack.checkers)) throw contractError('扩展包 ' + pack.id + ' 的 checkers 必须是数组');
      pack.checkers.forEach(function (ck, i) {
        if (!isObj(ck) || typeof ck.id !== 'string' || !ck.id) {
          throw contractError('扩展包 ' + pack.id + ' 的第 ' + (i + 1) + ' 个检查器缺少 id');
        }
        if (typeof ck.run !== 'function') {
          throw contractError('扩展包 ' + pack.id + ' 的检查器 ' + ck.id + ' 缺少 run(index, out)');
        }
      });
    }
    if (pack.renderers !== undefined) {
      if (!Array.isArray(pack.renderers)) throw contractError('扩展包 ' + pack.id + ' 的 renderers 必须是数组');
      pack.renderers.forEach(function (r, i) {
        if (!isObj(r) || typeof r.id !== 'string' || typeof r.render !== 'function') {
          throw contractError('扩展包 ' + pack.id + ' 的第 ' + (i + 1) + ' 个渲染器需要 id 和 render(result)');
        }
      });
    }
    return pack;
  }

  CC.use = function (pack) {
    const p = validatePack(pack);
    const dup = packs.some(function (x) { return x.id === p.id; });
    if (dup) throw contractError('扩展包 id 重复：' + p.id);
    packs.push(p);
    (p.renderers || []).forEach(function (r) {
      CC.registerRenderer({
        id: r.id,
        ext: r.ext,
        source: 'plugin:' + p.id,
        render: r.render,
      });
    });
    return p;
  };

  CC.packs = function () {
    return packs.slice();
  };

  CC.resetPacks = function () {
    packs.length = 0;
  };

  /* ---------------- 冲突守门 ---------------- */

  /*
   * 所有冲突（含内置检查器产出的）都过这里。
   * source 形如 core:attributes / plugin:law/clause。
   * 不合格返回 null，并在 warnings 里留痕。
   */
  CC.validateConflict = function (index, c, source, warnings) {
    if (!isObj(c)) {
      warn(warnings, 'conflict_invalid', '冲突不是对象，已丢弃', { source: source });
      return null;
    }
    if (typeof c.type !== 'string' || !c.type.trim()) {
      warn(warnings, 'conflict_invalid', '冲突缺少 type，已丢弃', { source: source });
      return null;
    }
    const isPlugin = String(source || '').indexOf('plugin:') === 0;
    if (isPlugin && CC.CORE_TYPES.has(c.type)) {
      warn(warnings, 'conflict_reserved_type',
        '扩展包不得使用核心类型 ' + c.type + '，已丢弃', { source: source });
      return null;
    }
    if (SEVERITIES.indexOf(c.severity) === -1) {
      warn(warnings, 'conflict_severity',
        '冲突严重度必须是 1/2/3，实际是 ' + c.severity + '，已丢弃', { source: source });
      return null;
    }
    /* 插件严重度上限（契约 v4）：1 级硬矛盾只能由内核规则给出。 */
    if (isPlugin && c.severity < CC.PACK_MAX_SEVERITY) {
      warn(warnings, 'conflict_severity_cap',
        '扩展包不能给出 ' + c.severity + ' 级冲突（插件最高 ' + CC.PACK_MAX_SEVERITY + ' 级），已丢弃', { source: source });
      return null;
    }
    if (!Array.isArray(c.nodes) || !c.nodes.length) {
      warn(warnings, 'conflict_no_node', '冲突没有引用任何节点，已丢弃', { source: source });
      return null;
    }
    const nodes = [];
    const missing = [];
    c.nodes.forEach(function (id) {
      if (typeof id !== 'string') return;
      if (index.byId.has(id)) {
        if (nodes.indexOf(id) === -1) nodes.push(id);
      } else if (missing.indexOf(id) === -1) {
        missing.push(id);
      }
    });
    if (!nodes.length) {
      warn(warnings, 'conflict_no_node',
        '冲突引用的节点都不存在：' + missing.join(',') + '，已丢弃', { source: source });
      return null;
    }
    if (missing.length) {
      warn(warnings, 'conflict_node_pruned',
        '冲突引用了不存在的节点，已剔除：' + missing.join(','), { source: source });
    }

    const clean = {
      type: c.type,
      severity: c.severity,
      source: source || 'core',
      title: typeof c.title === 'string' ? c.title : c.type,
      detail: typeof c.detail === 'string' ? c.detail : '',
      suggestion: typeof c.suggestion === 'string' ? c.suggestion : '',
      nodes: nodes,
    };
    /* 语义键：给记忆与"人话"渲染用，缺了也不影响判定。 */
    if (isObj(c.keys)) clean.keys = c.keys;
    return clean;
  };

  /* ---------------- 证据与结果 ---------------- */

  /* 把冲突里引用的节点整理成原文依据。Result 和渲染器共用。 */
  CC.buildEvidence = function (index, conflict) {
    if (!index || !conflict) return [];
    return (conflict.nodes || []).map(function (id) {
      const n = index.byId.get(id);
      if (!n) return null;
      let line = null;
      if (index.hasText && n.span) {
        line = index.text.slice(0, n.span[0]).split('\n').length;
      }
      return {
        id: n.id,
        kind: n.kind,
        kindLabel: CC.KIND_LABELS[n.kind] || n.kind,
        quote: n.quote,
        ref: n.ref || null,
        line: line,
        time: n.time,
      };
    }).filter(Boolean);
  };

  /*
   * 组装 Result 契约。渲染器只应该读这个对象。
   * index 字段是 alpha 过渡用的，插件不得依赖。
   */
  CC.assemble = function (index, conflicts, extra) {
    const e = extra || {};
    const list = Array.isArray(conflicts) ? conflicts : [];
    const bySeverity = { 1: 0, 2: 0, 3: 0 };
    /* Result.ir：这次实际用的方言（index.dialect 由方言 normalize 标出，1.0.4 起）。
     * 自定义方言的 index 上没有这个字段，退回默认方言，行为与以前一致。 */
    const irVersion = (index && typeof index.dialect === 'string' && index.dialect)
      ? index.dialect : CC.IR_VERSION;

    const items = list.map(function (c) {
      bySeverity[c.severity] += 1;
      return {
        id: c.id,
        type: c.type,
        severity: c.severity,
        severityLabel: c.severityLabel || CC.SEVERITY_LABEL[c.severity],
        source: c.source || 'core',
        title: c.title,
        detail: c.detail,
        suggestion: c.suggestion,
        keys: c.keys || null,
        nodes: (c.nodes || []).slice(),
        evidence: CC.buildEvidence(index, c),
      };
    });

    return {
      contract: CC.CONTRACT_VERSION,
      version: CC.VERSION,
      ir: irVersion,
      doc: { title: index.title },
      stats: {
        nodes: index.nodes.length,
        dropped: (index.dropped || []).length,
        conflicts: items.length,
        bySeverity: bySeverity,
      },
      conflicts: items,
      warnings: e.warnings || index.warnings || [],
      dropped: index.dropped || [],
      index: index,
    };
  };

  /* ---------------- 渲染器 ---------------- */

  const renderers = Object.create(null);

  CC.registerRenderer = function (spec) {
    if (!isObj(spec) || typeof spec.id !== 'string' || !spec.id) {
      throw contractError('渲染器需要 id');
    }
    if (typeof spec.render !== 'function') {
      throw contractError('渲染器 ' + spec.id + ' 需要 render(result)');
    }
    if (renderers[spec.id]) {
      throw contractError('渲染器 id 重复：' + spec.id);
    }
    renderers[spec.id] = {
      id: spec.id,
      ext: spec.ext || 'txt',
      source: spec.source || 'core',
      render: spec.render,
    };
    return renderers[spec.id];
  };

  CC.rendererIds = function () {
    return Object.keys(renderers);
  };

  CC.render = function (id, result) {
    const r = renderers[id];
    if (!r) throw contractError('没有这个渲染器：' + id);
    return r.render(result);
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
