/*
 * chaincheck kernel — check.js
 * 职责：IR → 约束（编译），约束 → 冲突集（求解）。
 *
 * alpha 的策略是"链窗口局部求解"：只在同一个主体/同一条规则/同一个术语的邻域内
 * 检查两条或三条节点是否可同时成立，而不是对全文做全局可满足性求解。
 * 好处是复杂度可控、冲突天然极小（就是那两三条），解释才读得懂。
 */
(function (root) {
  'use strict';

  const CC = (root.ChainKernel = root.ChainKernel || {});

  CC.SEVERITY = { HARD: 1, MISSING: 2, WEAK: 3 };
  CC.SEVERITY_LABEL = { 1: '硬矛盾', 2: '缺前提', 3: '弱不一致' };

  const TERM_LABEL = function (index, id) {
    const t = index.terms.get(id);
    return t ? t.name : id;
  };

  function push(list, c) {
    list.push(c);
  }

  function spanStart(index, id) {
    const n = index.byId.get(id);
    return n && n.span ? n.span[0] : Number.MAX_SAFE_INTEGER;
  }

  /* C1 属性冲突：同一主体、同一属性、同一时点，取值不同。 */
  function checkAttributes(index, out) {
    const groups = new Map();

    index.nodes.forEach(function (n) {
      if (n.kind !== 'attr') return;
      const key = n.subject + '\u0001' + n.predicate;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(n);
    });

    groups.forEach(function (list) {
      const byTime = new Map();
      list.forEach(function (n) {
        const bucket = n.time === null ? '*' : String(n.time);
        if (!byTime.has(bucket)) byTime.set(bucket, []);
        byTime.get(bucket).push(n);
      });

      byTime.forEach(function (sameTime, bucket) {
        sameTime.sort(function (a, b) {
          return (a.span ? a.span[0] : 0) - (b.span ? b.span[0] : 0);
        });
        for (let i = 0; i < sameTime.length; i += 1) {
          for (let j = i + 1; j < sameTime.length; j += 1) {
            const a = sameTime[i];
            const b = sameTime[j];
            if (!CC.comparable(a.value, b.value)) continue;
            if (CC.sameValue(a.value, b.value)) continue;

            const term = index.terms.get(a.subject);
            const exclusive = term && term.exclusive.indexOf(a.predicate) !== -1;
            const subjectName = TERM_LABEL(index, a.subject);
            const predName = CC.predicateName(index, a.predicate);
            const when = bucket === '*' ? '（两处都没写时间）' : '（两处标的都是同一时间）';
            const lead = bucket === '*' ? '两处给出不同取值：' : '同一时点给出两个取值：';
            const keys = {
              subject: a.subject,
              predicate: a.predicate,
              subjectName: subjectName,
              predicateName: predName,
            };

            if (typeof a.value === 'number' && typeof b.value === 'number' && a.unit && b.unit && a.unit !== b.unit) {
              push(out, {
                type: 'unit_conflict',
                severity: CC.SEVERITY.WEAK,
                title: '「' + subjectName + '」的' + predName + '单位不一致',
                detail: '一处写作 ' + CC.formatValue(a.value, a.unit) + '，另一处写作 ' + CC.formatValue(b.value, b.unit) +
                  when + '。数值无法直接比较，可能是单位混用或抄写错误。',
                suggestion: '统一换算到同一个单位后再检查数值；如果两处本来就指不同单位，请在正文里点明。',
                nodes: [a.id, b.id],
                keys: keys,
              });
              continue;
            }

            push(out, {
              type: exclusive ? 'attr_conflict' : 'value_drift',
              severity: exclusive ? CC.SEVERITY.HARD : CC.SEVERITY.WEAK,
              title: '「' + subjectName + '」的' + predName + (exclusive ? '前后矛盾' : '前后有出入'),
              detail: lead + CC.formatValue(a.value, a.unit) + ' 与 ' +
                CC.formatValue(b.value, b.unit) + when + '。',
              suggestion: exclusive
                ? '二选一：把其中一处改成另一个值；若确实是随时间变化，请补上时间锚（如"三年后"）或明确写出设定变更。'
                : '如果只是措辞不同可以忽略；若是笔误请统一，若确有变化请补一句过渡交代。',
              nodes: [a.id, b.id],
              keys: keys,
            });
          }
        }
      });
    });
  }

  /* C2 时序：成环，以及 before 边与时间锚互斥。 */
  function checkOrder(index, out) {
    const adj = new Map();
    index.edges.forEach(function (e) {
      if (e.rel !== 'before') return;
      if (!adj.has(e.from)) adj.set(e.from, []);
      adj.get(e.from).push(e.to);
    });

    // 环检测（DFS + 三色）
    const color = new Map();
    const stack = [];
    const seen = new Set();

    function walk(start) {
      const st = [{ id: start, i: 0 }];
      color.set(start, 1);
      stack.push(start);
      while (st.length) {
        const top = st[st.length - 1];
        const nexts = adj.get(top.id) || [];
        if (top.i >= nexts.length) {
          color.set(top.id, 2);
          st.pop();
          stack.pop();
          continue;
        }
        const to = nexts[top.i];
        top.i += 1;
        const c = color.get(to) || 0;
        if (c === 1) {
          const at = stack.lastIndexOf(to);
          const cycle = stack.slice(at).concat([to]);
          const key = cycle.slice().sort().join(',');
          if (!seen.has(key)) {
            seen.add(key);
            push(out, {
              type: 'before_cycle',
              severity: CC.SEVERITY.HARD,
              title: '时序成环：事件先后互相矛盾',
              detail: '这几件事被排成了一个循环：' + cycle.join(' → ') + '，没有任何一种真实顺序能满足。',
              suggestion: '至少有一条"谁先谁后"的判断是错的。按正文重排其一，或把其中一件事改成插叙并明确标出。',
              nodes: cycle.slice(0, -1),
            });
          }
        } else if (c === 0) {
          color.set(to, 1);
          stack.push(to);
          st.push({ id: to, i: 0 });
        }
      }
    }

    adj.forEach(function (_v, id) {
      if (!color.has(id)) walk(id);
    });

    // before 边与显式时间锚比较
    index.edges.forEach(function (e) {
      if (e.rel !== 'before') return;
      const a = index.byId.get(e.from);
      const b = index.byId.get(e.to);
      if (!a || !b || a.time === null || b.time === null) return;
      if (a.time > b.time) {
        push(out, {
          type: 'time_order_conflict',
          severity: CC.SEVERITY.HARD,
          title: '时间锚与事件先后顺序冲突',
          detail: '文中说「' + a.ref + '」在「' + b.ref + '」之前，但时间标注是 ' + a.time + ' 和 ' + b.time + '，正好反了。',
          suggestion: '只能改一处：调整事件的叙述顺序，或修正时间标注。',
          nodes: [a.id, b.id],
        });
      } else if (a.time === b.time) {
        push(out, {
          type: 'time_tie',
          severity: CC.SEVERITY.WEAK,
          title: '同一时间点却分先后',
          detail: '「' + (a.ref || a.quote) + '」与「' + (b.ref || b.quote) + '」被排在先后，却共用了时间锚 ' + a.time + '。',
          suggestion: '给其中一件事单独的时间，或把"先后"改成"同时"。',
          nodes: [a.id, b.id],
        });
      }
    });
  }

  /* C3 规则：if 全成立，而 then 被否定。 */
  function checkRules(index, out) {
    const negated = new Set();
    index.nodes.forEach(function (n) {
      if (n.kind === 'neg' && index.byId.has(n.target)) negated.add(n.target);
    });

    index.rules.forEach(function (r) {
      if (!r.if.length || !r.then.length) return;
      const premisesHold = r.if.every(function (id) {
        return index.byId.has(id) && !negated.has(id);
      });
      if (!premisesHold) return;
      const broken = r.then.filter(function (id) { return negated.has(id); });
      if (!broken.length) return;
      const quoteOf = function (id) {
        const n = index.byId.get(id);
        return n ? '「' + n.quote + '」' : id;
      };
      const premise = r.if.map(quoteOf).join(' + ');
      const conclusion = r.then.map(quoteOf).join(' + ');
      const breaking = index.nodes.filter(function (n) {
        return n.kind === 'neg' && broken.indexOf(n.target) !== -1;
      });
      const hits = r.if.concat(broken).concat(breaking.map(function (n) { return n.id; }));
      push(out, {
        type: 'rule_violation',
        severity: CC.SEVERITY.HARD,
        title: '前文立的条件成立了，后文却给出了相反结果',
        detail: '前文立的规矩是：' + premise + ' 则 ' + conclusion + '。这一条成立，但后文写到' +
          breaking.map(function (n) { return '「' + n.quote + '」'; }).join('、') + '。',
        suggestion: '两条路选一条：让结论成立（改掉后文），或给规则补一个例外（谁破了规矩、为什么能破）。',
        nodes: hits,
        keys: { rule: r.id },
      });
    });
  }

  /* C4 结论与前提：前提被否定，或前提出现在结论之后。 */
  function checkClaims(index, out) {
    const negated = new Set();
    index.nodes.forEach(function (n) {
      if (n.kind === 'neg' && index.byId.has(n.target)) negated.add(n.target);
    });

    index.edges.forEach(function (e) {
      if (e.rel !== 'requires') return;
      const claim = index.byId.get(e.from);
      if (claim && claim.requires.indexOf(e.to) === -1) claim.requires.push(e.to);
    });

    index.nodes.forEach(function (n) {
      if (n.kind !== 'claim') return;
      n.requires.forEach(function (reqId) {
        const req = index.byId.get(reqId);
        if (!req) return;
        if (negated.has(reqId)) {
          push(out, {
            type: 'claim_broken',
            severity: CC.SEVERITY.MISSING,
            title: '结论所依赖的前提被后文否定',
            detail: '结论「' + n.quote.slice(0, 24) + '」建立在「' + req.quote.slice(0, 24) + '」之上，但这句话后面被推翻了。',
            suggestion: '结论需要重写，或把后文的否定改成"他当时以为"——把事实降级为主观认知，逻辑就通了。',
            nodes: [n.id, req.id].concat(
              index.nodes.filter(function (x) { return x.kind === 'neg' && x.target === reqId; })
                .map(function (x) { return x.id; })
            ),
          });
        }
        if (req.time !== null && n.time !== null && req.time > n.time) {
          push(out, {
            type: 'premise_after',
            severity: CC.SEVERITY.MISSING,
            title: '前提出现在结论之后',
            detail: '结论「' + n.quote.slice(0, 24) + '」先给了出来，它依据的说法「' + req.quote.slice(0, 24) +
              '」却出现在后面，读者会觉得结论来得没有来由。',
            suggestion: '把前提移到结论之前交代，或给结论加一句"后来他才知道"的追述。',
            nodes: [n.id, req.id],
          });
        }
      });
    });
  }

  /* C5 术语漂移：同一个词，两种定义。 */
  function checkDefinitions(index, out) {
    const groups = new Map();
    index.nodes.forEach(function (n) {
      if (n.kind !== 'definition') return;
      if (!groups.has(n.term)) groups.set(n.term, []);
      groups.get(n.term).push(n);
    });

    groups.forEach(function (list, term) {
      if (list.length < 2) return;
      const defs = new Set(list.map(function (n) { return n.def.trim(); }));
      if (defs.size < 2) return;
      list.sort(function (a, b) { return (a.span ? a.span[0] : 0) - (b.span ? b.span[0] : 0); });
      push(out, {
        type: 'term_drift',
        severity: CC.SEVERITY.WEAK,
        title: '术语「' + TERM_LABEL(index, term) + '」前后定义不一致',
        detail: '同一个词被解释成了不同的东西：' + Array.from(defs).map(function (d) { return '「' + d + '」'; }).join(' 与 ') + '。',
        suggestion: '统一用词，或明确写出这是两种不同的东西（例如"民间所说的血引，其实是另一回事"）。',
        nodes: list.map(function (n) { return n.id; }),
        keys: { term: term, termName: TERM_LABEL(index, term) },
      });
    });
  }

  function dedupe(list) {
    const seen = new Set();
    const out = [];
    list.forEach(function (c) {
      const key = c.type + '|' + (c.nodes || []).slice().sort().join(',');
      if (seen.has(key)) return;
      seen.add(key);
      out.push(c);
    });
    return out;
  }

  /* 内置检查器登记表。加一个检查器只需要在这里加一行。 */
  CC.CORE_CHECKERS = [
    { id: 'attributes', run: checkAttributes },
    { id: 'order', run: checkOrder },
    { id: 'rules', run: checkRules },
    { id: 'claims', run: checkClaims },
    { id: 'definitions', run: checkDefinitions },
  ];

  CC.check = function (index, opts) {
    const options = opts || {};
    const warnings = [];
    const raw = [];

    function collect(out, source) {
      out.forEach(function (c) {
        const v = CC.validateConflict(index, c, source, warnings);
        if (v) raw.push(v);
      });
    }

    /* 内置检查器 */
    CC.CORE_CHECKERS.forEach(function (ck) {
      if (options.disable && options.disable.indexOf('core:' + ck.id) !== -1) return;
      const out = [];
      ck.run(index, out);
      collect(out, 'core:' + ck.id);
    });

    /* 扩展包检查器：异常只影响它自己 */
    if (!options.noPacks && typeof CC.packs === 'function') {
      CC.packs().forEach(function (pack) {
        (pack.checkers || []).forEach(function (ck) {
          const source = 'plugin:' + pack.id + '/' + ck.id;
          if (options.disable && options.disable.indexOf(source) !== -1) return;
          const out = [];
          try {
            ck.run(index, out);
          } catch (err) {
            warnings.push({
              code: 'plugin_threw',
              source: source,
              message: String((err && err.message) || err),
            });
            return;
          }
          collect(out, source);
        });
      });
    }

    const conflicts = dedupe(raw);
    conflicts.sort(function (a, b) {
      if (a.severity !== b.severity) return a.severity - b.severity;
      const sa = Math.min.apply(null, a.nodes.map(function (id) { return spanStart(index, id); }));
      const sb = Math.min.apply(null, b.nodes.map(function (id) { return spanStart(index, id); }));
      if (sa !== sb) return sa - sb;
      return a.title.localeCompare(b.title, 'zh');
    });

    conflicts.forEach(function (c, i) {
      c.id = 'c' + String(i + 1).padStart(2, '0');
      c.severityLabel = CC.SEVERITY_LABEL[c.severity];
    });

    const bySeverity = { 1: 0, 2: 0, 3: 0 };
    conflicts.forEach(function (c) { bySeverity[c.severity] += 1; });

    return {
      conflicts: conflicts,
      stats: {
        nodes: index.nodes.length,
        dropped: index.dropped.length,
        conflicts: conflicts.length,
        bySeverity: bySeverity,
      },
      warnings: warnings,
    };
  };

  /* 一站式入口：IR 对象 → Result 契约。 */
  CC.run = function (raw, opts) {
    const index = CC.normalize(raw);
    const checked = CC.check(index, opts);
    const warnings = index.warnings.concat(checked.warnings);
    if (index.nodes.length === 0) {
      warnings.push({
        code: 'no_nodes',
        message: 'IR 里没有可用节点：这段文字没有抽到可判定的内容（太短、或都是叙述描写、或模型没按格式输出）。',
      });
    }
    return CC.assemble(index, checked.conflicts, { warnings: warnings });
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
