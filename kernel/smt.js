/*
 * chaincheck kernel — smt.js
 * 职责：把 IR 编译成 SMT-LIB 文本，也就是需求里说的"机械语言"。
 *
 * alpha 阶段内置求值器（check.js）负责实际判定，这份 SMT-LIB 是给 beta 的接口：
 * 同一个 IR 既能本地判定，也能原样喂给 z3 / cvc5 交叉验证。
 * 两边结果不一致就是内核 bug —— 这正是 alpha 要拿到的东西。
 */
(function (root) {
  'use strict';

  const CC = (root.ChainKernel = root.ChainKernel || {});

  function name(id) {
    return String(id).replace(/[^A-Za-z0-9_]/g, '_');
  }

  function literal(v) {
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') {
      return Number.isInteger(v) ? String(v) : String(v);
    }
    return null;
  }

  function sortOf(v) {
    if (typeof v === 'boolean') return 'Bool';
    return 'Int';
  }

  /* 字符串值映射成固定整数编码，保证同一字符串全篇一致。 */
  function stringCode(table, s) {
    if (!table.has(s)) table.set(s, table.size + 1);
    return table.get(s);
  }

  CC.toSMT = function (index, opts) {
    const L = [];
    const strings = new Map();
    const declared = new Set();

    L.push('; chain-ir → SMT-LIB (QF_UFLIA + Bool)');
    L.push('; 由 chaincheck ' + CC.VERSION + ' 生成，供 z3 / cvc5 交叉验证');
    L.push('; 主体: ' + index.title);
    L.push('(set-logic ALL)');
    L.push('(set-option :produce-unsat-cores true)');
    L.push('');

    L.push('; ---- 属性断言：互斥属性共享常量（同一主体/属性/时点只能一个值） ----');
    L.push(';      非互斥属性各用独立常量，对应内核里的"弱不一致"层，不进硬约束 ----');
    index.nodes.forEach(function (n) {
      if (n.kind !== 'attr') return;
      const term = index.terms.get(n.subject);
      const exclusive = term && term.exclusive.indexOf(n.predicate) !== -1;
      const box = exclusive
        ? 'v_' + name(n.subject) + '_' + name(n.predicate) +
          '_' + (n.time === null ? 'any' : 't' + n.time)
        : 'v_' + name(n.id);
      const isString = typeof n.value === 'string';
      const sort = isString ? 'Int' : sortOf(n.value);
      if (!declared.has(box)) {
        L.push('(declare-const ' + box + ' ' + sort + ')');
        declared.add(box);
      }
      const lit = isString ? String(stringCode(strings, n.value)) : literal(n.value);
      L.push('(assert (! (= ' + box + ' ' + lit + ') :named ' + name('a_' + n.id) + '))');
    });

    if (index.nodes.length) L.push('');

    L.push('; ---- 事件时间：故事日期 + 先后关系 ----');
    L.push('; 注意：只有 storyTime（真实日期）进约束；叙事序位 time 不参与时间推理，');
    L.push(';      它只用来把"同一场景"的属性归到一组。这与内核判定严格同构。');
    const timeIds = new Set();
    index.nodes.forEach(function (n) {
      if (n.kind === 'event') timeIds.add(n.id);
      if (n.story) timeIds.add(n.id);
    });
    index.edges.forEach(function (e) {
      if (e.rel !== 'before') return;
      timeIds.add(e.from);
      timeIds.add(e.to);
    });
    if (timeIds.size) {
      timeIds.forEach(function (id) {
        L.push('(declare-const time_' + name(id) + ' Int)');
      });
      timeIds.forEach(function (id) {
        const n = index.byId.get(id);
        if (!n || !n.story) return;
        const st = n.story;
        const tid = 'time_' + name(id);
        const tag = ' :named ' + name('t_' + id);
        if (st.type === 'absolute') {
          L.push('(assert (! (= ' + tid + ' ' + st.day + ')' + tag + '))');
        } else if (st.type === 'start' && index.baseDay != null) {
          L.push('(assert (! (= ' + tid + ' ' + index.baseDay + ')' + tag + '))');
        } else if (st.type === 'end' && index.endDay != null) {
          L.push('(assert (! (= ' + tid + ' ' + index.endDay + ')' + tag + '))');
        } else if (st.type === 'after' || st.type === 'before' || st.type === 'offset') {
          const delta = st.type === 'after' ? 1 : (st.type === 'before' ? -1 : st.days);
          L.push('(assert (! (= ' + tid + ' (+ time_' + name(st.ref) + ' ' + delta + '))' + tag + '))');
        }
      });
      L.push('');
    }

    index.edges.forEach(function (e, i) {
      if (e.rel !== 'before') return;
      L.push('(assert (! (< time_' + name(e.from) + ' time_' + name(e.to) +
        ') :named ' + name('ord_' + e.from + '_' + e.to + '_' + i) + '))');
    });

    if (index.nodes.length) L.push('');

    L.push('; ---- 命题层：被否定的节点取假，其余节点取真 ----');
    L.push('; 注意：裸断言被后文推翻不算硬矛盾（叙事里可以反悔），只有撞上规则才是。');
    const negated = new Set();
    index.nodes.forEach(function (n) {
      if (n.kind === 'neg' && index.byId.has(n.target)) negated.add(n.target);
    });
    index.nodes.forEach(function (n) {
      L.push('(declare-const b_' + name(n.id) + ' Bool)');
    });
    index.nodes.forEach(function (n) {
      if (n.kind === 'neg') return;
      const lit = negated.has(n.id) ? '(not b_' + name(n.id) + ')' : 'b_' + name(n.id);
      L.push('(assert (! ' + lit + ' :named ' + name('on_' + n.id) + '))');
    });

    index.rules.forEach(function (r) {
      if (!r.if.length || !r.then.length) return;
      const head = r.if.map(function (id) { return 'b_' + name(id); }).join(' ');
      const body = r.then.map(function (id) { return 'b_' + name(id); }).join(' ');
      const cond = r.if.length === 1 ? head : '(and ' + head + ')';
      const concl = r.then.length === 1 ? body : '(and ' + body + ')';
      L.push('(assert (! (=> ' + cond + ' ' + concl + ') :named ' + name('rule_' + r.id) + '))');
    });

    L.push('');
    L.push('(check-sat)');
    if (opts && opts.core) L.push('(get-unsat-core)');
    L.push('');

    return L.join('\n');
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
