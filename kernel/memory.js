/*
 * chaincheck kernel — memory.js
 * 职责：把"人怎么判断的"记下来，让下一次判断有据可依。
 *
 * 三条纪律：
 * 1. 记忆只影响**可信度**，绝不改变严重度。严重度是语义分类，不能因为"上次你这么说过"就降级。
 * 2. 记忆只影响**同类问题**，靠语义键（谁 + 哪个属性 + 哪种规则）认亲，不靠节点 id。
 * 3. 内核纯函数：不读文件、不写文件、不看时间。记忆对象由调用方（界面）传进来。
 *
 * 作用域按用户说的三种"同一个"来分：
 *   doc  —— 同一个文件名的文档
 *   work —— 同一个作品 / 世界（一本书的多个章节）
 *   type —— 同一个文档类型（小说 / 论辩 / 设定）
 */
(function (root) {
  'use strict';

  const CC = (root.ChainKernel = root.ChainKernel || {});

  CC.MEMORY_VERSION = 1;

  const VERDICTS = ['error', 'not-error', 'unsure'];
  const SCOPE_LABEL = { doc: '同一篇', work: '同一部作品', type: '同一类文档', global: '总体' };

  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function norm(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  /* 空记忆。不带时间戳：时间由界面写入，内核不看钟。 */
  CC.memory = {
    create: function () {
      return { version: CC.MEMORY_VERSION, entries: [] };
    },

    /* 一条问题的"语义键"：换一章、换一段，只要还是"同一个人、同一个属性出问题"，就能认出来。 */
    fingerprint: function (conflict) {
      const k = conflict.keys || {};
      const parts = [
        conflict.type || '',
        k.subject || '',
        k.predicate || '',
        k.rule || '',
        k.term || '',
      ];
      const fp = parts.join('|');
      /* 没有语义键的类型（如结论、时序）退回标题：标题本身就是人话描述，跨文档同样可比。 */
      return fp.replace(/\|+$/, '') || (conflict.type + '|' + norm(conflict.title));
    },

    /* 精确键：语义键 + 第一处引文。用于"同一篇文档里，同一句话的同一个问题"。 */
    exactKey: function (conflict, evidence) {
      const ev = evidence || conflict.evidence || [];
      const q = ev.length ? norm(ev[0].quote) : '';
      return CC.memory.fingerprint(conflict) + '#' + q;
    },

    /* 记一笔。返回新的记忆对象（不改传进来的那个）。 */
    record: function (mem, item) {
      const next = clone(mem && mem.entries ? mem : CC.memory.create());
      const scope = item.scope || 'doc';
      const exact = item.exact || '';
      const fp = item.fingerprint || '';
      const ctx = item.ctx || {};

      const same = next.entries.filter(function (e) {
        return e.scope === scope && e.fingerprint === fp && (e.exact || '') === exact &&
          e.docKey === (ctx.docKey || '') && e.workKey === (ctx.workKey || '') &&
          e.typeKey === (ctx.typeKey || '');
      })[0];

      if (same) {
        same.verdict = item.verdict;
        same.note = item.note || '';
        same.hits = (same.hits || 1) + 1;
        same.at = item.at || same.at || '';
        return next;
      }

      next.entries.push({
        scope: scope,
        docKey: ctx.docKey || '',
        workKey: ctx.workKey || '',
        typeKey: ctx.typeKey || '',
        fingerprint: fp,
        exact: exact,
        verdict: item.verdict,
        note: item.note || '',
        title: item.title || '',
        hits: 1,
        at: item.at || '',
      });
      return next;
    },

    /*
     * 一次标注写三份：同一篇（精确到这句话）、同一部作品、同一类文档。
     * 这样下一章出现同类问题也能认出来——用户要的就是这种"跨文件、跨章节"的记忆。
     */
    recordAll: function (mem, item) {
      const ctx = item.ctx || {};
      let next = CC.memory.record(mem, Object.assign({}, item, {
        scope: 'doc',
        exact: item.exact || '',
      }));
      if (ctx.workKey) {
        next = CC.memory.record(next, Object.assign({}, item, { scope: 'work', exact: '' }));
      }
      if (ctx.typeKey) {
        next = CC.memory.record(next, Object.assign({}, item, { scope: 'type', exact: '' }));
      }
      return next;
    },

    /* 撤销一条标注：把三个作用域里同语义键的那几条一起删掉。 */
    forget: function (mem, item) {
      const next = clone(mem && mem.entries ? mem : CC.memory.create());
      const fp = item.fingerprint || '';
      const ctx = item.ctx || {};
      next.entries = next.entries.filter(function (e) {
        if (e.fingerprint !== fp) return true;
        if (e.scope === 'doc') {
          return !(e.docKey === (ctx.docKey || '') && (e.exact || '') === (item.exact || ''));
        }
        if (e.scope === 'work') return e.workKey !== (ctx.workKey || '');
        return e.typeKey !== (ctx.typeKey || '');
      });
      return next;
    },

    /* 导入时合并：同一条（作用域 + 键 + 文档）留命中次数多的那个。 */
    merge: function (a, b) {
      const next = clone(a && a.entries ? a : CC.memory.create());
      const other = (b && b.entries) || [];
      const keyOf = function (e) {
        return [e.scope, e.docKey, e.workKey, e.typeKey, e.fingerprint, e.exact].join('\u0001');
      };
      const seen = Object.create(null);
      next.entries.forEach(function (e) { seen[keyOf(e)] = e; });
      other.forEach(function (e) {
        const k = keyOf(e);
        const cur = seen[k];
        if (!cur) {
          next.entries.push(clone(e));
          seen[k] = next.entries[next.entries.length - 1];
        } else if ((e.hits || 1) > (cur.hits || 1)) {
          cur.hits = e.hits;
          cur.verdict = e.verdict;
          cur.note = e.note;
          cur.at = e.at;
        }
      });
      return next;
    },

    /* 找同类问题以前怎么判的。优先级：同一篇 > 同一部作品 > 同一类文档。 */
    lookup: function (mem, conflict, ctx) {
      if (!mem || !Array.isArray(mem.entries) || !mem.entries.length) return null;
      const c = ctx || {};
      const fp = CC.memory.fingerprint(conflict);
      const exact = CC.memory.exactKey(conflict);
      const order = ['doc', 'work', 'type'];
      let best = null;

      for (let i = 0; i < order.length; i += 1) {
        const scope = order[i];
        const hits = mem.entries.filter(function (e) {
          if (e.scope !== scope) return false;
          if (scope === 'doc') return e.docKey === (c.docKey || '') && e.fingerprint === fp && (e.exact || '') === exact;
          if (scope === 'work') return e.workKey && e.workKey === (c.workKey || '') && e.fingerprint === fp;
          return e.typeKey && e.typeKey === (c.typeKey || '') && e.fingerprint === fp;
        });
        if (hits.length) {
          hits.sort(function (a, b) {
            if ((b.hits || 1) !== (a.hits || 1)) return (b.hits || 1) - (a.hits || 1);
            return String(b.at || '').localeCompare(String(a.at || ''));
          });
          best = hits[0];
          break;
        }
      }
      if (!best) return null;
      return {
        verdict: best.verdict,
        scope: best.scope,
        scopeLabel: SCOPE_LABEL[best.scope] || best.scope,
        hits: best.hits || 1,
        note: best.note || '',
        title: best.title || '',
      };
    },

    /*
     * 可信度：severity 是"这是哪一类问题"，confidence 是"这次有多大把握"。
     * 两者是两个维度，绝不相乘成一个分。这里把每一笔加减都写成能读懂的理由。
     */
    confidence: function (conflict, mem, ctx) {
      const BASE = { 1: 0.68, 2: 0.5, 3: 0.34 };
      const label = CC.SEVERITY_LABEL[conflict.severity] || '';
      const reasons = [];
      let v = BASE[conflict.severity] != null ? BASE[conflict.severity] : 0.4;
      reasons.push('内核规则直接命中（' + label + '），基础 ' + Math.round(v * 100) + '%');

      const ai = conflict.ai;
      if (ai && ai.verdict === 'agree') {
        v += 0.14;
        reasons.push('AI 通读上下文后认为成立 +14%');
      } else if (ai && ai.verdict === 'disagree') {
        v -= 0.22;
        reasons.push('AI 通读上下文后认为不成立 −22%（可能是伏笔或别的手法）');
      } else if (ai && ai.verdict === 'unsure') {
        v -= 0.06;
        reasons.push('AI 也拿不准 −6%');
      } else if (conflict.source === 'ai') {
        v -= 0.1;
        reasons.push('这条由 AI 提出，内核只核对了引文是否真实 −10%');
      }

      const hit = CC.memory.lookup(mem, conflict, ctx);
      if (!hit) {
        reasons.push('没有历史记忆可以参考 ±0%');
      } else if (hit.verdict === 'error') {
        v += 0.18;
        reasons.push('你以前确认过同类问题（' + hit.scopeLabel + '，' + hit.hits + ' 次）+18%');
      } else if (hit.verdict === 'not-error') {
        v -= 0.55;
        reasons.push('你以前把同类问题标成「不是问题」（' + hit.scopeLabel + '，' + hit.hits + ' 次）−55%');
      } else {
        v -= 0.08;
        reasons.push('你以前对同类问题也标记为「拿不准」−8%');
      }

      if (v < 0.05) v = 0.05;
      if (v > 0.95) v = 0.95;
      const level = v >= 0.72 ? '高' : (v >= 0.48 ? '中' : '低');
      return {
        value: Math.round(v * 100) / 100,
        level: level,
        reasons: reasons,
        memory: hit,
      };
    },

    /*
     * 把记忆与复核结果贴上 Result。
     * 不删任何冲突：标成"不是问题"的进 hidden，界面上折叠起来但仍可展开、可反悔。
     */
    apply: function (result, mem, ctx) {
      const all = (result.conflicts || []).map(function (c) {
        const conf = CC.memory.confidence(c, mem, ctx);
        const copy = Object.assign({}, c, {
          confidence: conf.value,
          confidenceLabel: conf.level,
          confidenceReasons: conf.reasons,
          userVerdict: conf.memory ? conf.memory.verdict : null,
          userNote: conf.memory ? conf.memory.note : '',
        });
        return copy;
      });
      const shown = all.filter(function (c) { return c.userVerdict !== 'not-error'; });
      const hidden = all.filter(function (c) { return c.userVerdict === 'not-error'; });
      const next = Object.assign({}, result, { conflicts: all, shown: shown, hidden: hidden });
      next.stats = Object.assign({}, result.stats, {
        shown: shown.length,
        hidden: hidden.length,
      });
      return next;
    },

    stats: function (mem) {
      const out = { total: 0, byVerdict: { error: 0, 'not-error': 0, unsure: 0 }, byScope: { doc: 0, work: 0, type: 0 } };
      (mem && mem.entries ? mem.entries : []).forEach(function (e) {
        out.total += 1;
        if (out.byVerdict[e.verdict] != null) out.byVerdict[e.verdict] += 1;
        if (out.byScope[e.scope] != null) out.byScope[e.scope] += 1;
      });
      return out;
    },

    /* 导入：只收认识的字段，坏条目直接丢，别让一份坏文件毁掉整份记忆。 */
    parse: function (text) {
      const empty = { mem: CC.memory.create(), dropped: 0, error: '' };
      let raw;
      try {
        raw = typeof text === 'string' ? JSON.parse(text) : text;
      } catch (e) {
        empty.error = '不是合法的 JSON：' + e.message;
        return empty;
      }
      if (!raw || typeof raw !== 'object' || !Array.isArray(raw.entries)) {
        empty.error = '缺少 entries 数组，这不是记忆文件';
        return empty;
      }
      const mem = CC.memory.create();
      let dropped = 0;
      raw.entries.forEach(function (e) {
        if (!e || VERDICTS.indexOf(e.verdict) === -1 || !e.fingerprint) { dropped += 1; return; }
        mem.entries.push({
          scope: ['doc', 'work', 'type'].indexOf(e.scope) !== -1 ? e.scope : 'doc',
          docKey: norm(e.docKey),
          workKey: norm(e.workKey),
          typeKey: norm(e.typeKey),
          fingerprint: norm(e.fingerprint),
          exact: norm(e.exact),
          verdict: e.verdict,
          note: norm(e.note),
          title: norm(e.title),
          hits: typeof e.hits === 'number' && e.hits > 0 ? Math.min(e.hits, 9999) : 1,
          at: norm(e.at),
        });
      });
      return { mem: mem, dropped: dropped, error: '' };
    },

    verdicts: function () { return VERDICTS.slice(); },
    VERDICT_LABEL: { error: '确实有问题', 'not-error': '不是问题', unsure: '拿不准' },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
