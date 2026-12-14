/*
 * chaincheck kernel — adjudicate.js
 * 职责：把 AI 的复核意见并进结果。这是"AI 出判断、内核定性质"的分界线。
 *
 * 分工：
 *   AI  —— 通读上下文，判断这是不是真错误、是不是伏笔，能提出内核没看见的问题。
 *   内核 —— 只做硬事：引文是否真的在原文里、目标是否真的存在、这条能算多严重。
 *
 * 三条铁律：
 * 1. AI 的话没有引文 = 不算数。引文在原文里定位不到，整条丢弃。
 * 2. AI 不能直接把一条问题判成"硬矛盾"。硬矛盾只能由内核规则给出（1 级），
 *    AI 提出的问题最高 2 级——它可以指路，但定性权在内核。
 * 3. AI 说"这不是问题"也不删冲突，只把可信度压下去，交给人拍板。
 */
(function (root) {
  'use strict';

  const CC = (root.ChainKernel = root.ChainKernel || {});

  CC.REVIEW_VERSION = 1;

  const VERDICTS = ['agree', 'disagree', 'unsure'];
  const WHY_MAX = 300;

  function clip(s, n) {
    const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return t.length > n ? t.slice(0, n) + '…' : t;
  }

  function locateIn(text, quote) {
    if (!text || !quote) return null;
    const q = String(quote).trim();
    if (!q) return null;
    const at = CC.locate(text, q, 0);
    if (at === -1) return null;
    return {
      quote: q,
      line: text.slice(0, at).split('\n').length,
      span: [at, at + q.length],
    };
  }

  /*
   * result: CC.run 的产物
   * review: { verdicts: [{id, verdict, why, quote}], findings: [{left, right, why, suggestion, kind}] }
   * 返回新的 result（不改传入的那个）。
   */
  CC.adjudicate = function (result, review) {
    if (!review || typeof review !== 'object') {
      return result;
    }

    const index = result.index;
    const text = index && index.hasText ? index.text : '';
    const warnings = (result.warnings || []).slice();
    const conflicts = (result.conflicts || []).map(function (c) { return Object.assign({}, c); });
    const byId = Object.create(null);
    conflicts.forEach(function (c) { byId[c.id] = c; });

    const stats = { verdicts: 0, agree: 0, disagree: 0, unsure: 0, findings: 0, merged: 0, dropped: 0 };

    function drop(code, message) {
      stats.dropped += 1;
      warnings.push({ code: code, message: message });
    }

    function owns(c, at) {
      return (c.nodes || []).some(function (id) {
        const n = index && index.byId.get(id);
        return n && n.span && at >= n.span[0] && at < n.span[1];
      });
    }

    /* ---- 1. 对已有候选表态 ---- */
    (Array.isArray(review.verdicts) ? review.verdicts : []).forEach(function (v) {
      if (!v || typeof v !== 'object') {
        drop('review_invalid', 'AI 的意见格式不对，已丢弃');
        return;
      }
      const id = String(v.id || v.target || '');
      const target = byId[id];
      if (!target) {
        drop('review_unknown_target', 'AI 的意见指向了不存在的问题 ' + (id || '（空）') + '，已丢弃');
        return;
      }
      const verdict = VERDICTS.indexOf(v.verdict) !== -1 ? v.verdict : '';
      if (!verdict) {
        drop('review_invalid_verdict', 'AI 对 ' + id + ' 的判断不在 agree / disagree / unsure 之内，已丢弃');
        return;
      }
      let quote = null;
      if (v.quote) {
        quote = locateIn(text, v.quote);
        if (!quote) {
          warnings.push({
            code: 'review_quote_not_found',
            message: 'AI 给 ' + id + ' 的引文在原文里找不到，已忽略这句依据：' + clip(v.quote, 40),
          });
        }
      }
      target.ai = {
        verdict: verdict,
        why: clip(v.why, WHY_MAX),
        quote: quote,
        verified: !v.quote || !!quote,
      };
      stats.verdicts += 1;
      if (verdict === 'agree') stats.agree += 1;
      else if (verdict === 'disagree') stats.disagree += 1;
      else stats.unsure += 1;
    });

    /* ---- 2. AI 自己发现、内核没报的问题 ---- */
    (Array.isArray(review.findings) ? review.findings : []).forEach(function (f) {
      if (!f || typeof f !== 'object') {
        drop('review_finding_invalid', 'AI 提的问题格式不对，已丢弃');
        return;
      }
      const left = locateIn(text, f.left);
      const right = locateIn(text, f.right);
      if (!left || !right) {
        drop('review_finding_no_quote',
          'AI 提的问题缺少能在原文里定位的两处引文，已丢弃' +
          (f.why ? '：' + clip(f.why, 40) : ''));
        return;
      }
      if (!f.why || !String(f.why).trim()) {
        drop('review_finding_no_why', 'AI 提的问题没有给理由，已丢弃');
        return;
      }

      /* 如果两处引文正好落在已有候选的节点上，算作对那条候选的赞同，不重复立一条。 */
      const existing = conflicts.filter(function (c) {
        return c.nodes && c.nodes.length && owns(c, left.span[0]) && owns(c, right.span[0]);
      })[0];
      if (existing) {
        existing.ai = { verdict: 'agree', why: clip(f.why, WHY_MAX), quote: left, verified: true };
        stats.merged += 1;
        return;
      }

      const kind = String(f.kind || '');
      const severity = kind === 'weak' ? CC.SEVERITY.WEAK : CC.SEVERITY.MISSING;

      conflicts.push({
        id: '',
        type: 'ai_finding',
        severity: severity,
        severityLabel: CC.SEVERITY_LABEL[severity],
        source: 'ai',
        title: clip(f.title, 80) || 'AI 通读上下文后认为这里对不上',
        detail: clip(f.why, 600),
        suggestion: clip(f.suggestion, 300) ||
          '先确认这两处是不是真的冲突。如果是故意的手法，点「不是问题」，之后同类会自动降权。',
        keys: null,
        nodes: [],
        quotes: [{ quote: left.quote, line: left.line }, { quote: right.quote, line: right.line }],
        evidence: [
          { id: null, kind: 'quote', kindLabel: '原文', quote: left.quote, ref: null, line: left.line, time: null },
          { id: null, kind: 'quote', kindLabel: '原文', quote: right.quote, ref: null, line: right.line, time: null },
        ],
        ai: { verdict: 'agree', why: clip(f.why, WHY_MAX), quote: left, verified: true },
      });
      stats.findings += 1;
    });

    /* 新加的条目要接着编号，不能和内核原有 id 撞。 */
    let next = conflicts.length;
    conflicts.forEach(function (c, i) {
      if (!c.id) {
        next += 1;
        c.id = 'a' + String(next).padStart(2, '0');
      }
    });

    const bySeverity = { 1: 0, 2: 0, 3: 0 };
    conflicts.forEach(function (c) { bySeverity[c.severity] += 1; });

    const out = Object.assign({}, result, {
      conflicts: conflicts,
      warnings: warnings,
      review: {
        version: CC.REVIEW_VERSION,
        stats: stats,
      },
    });
    out.stats = Object.assign({}, result.stats, {
      conflicts: conflicts.length,
      bySeverity: bySeverity,
    });
    return out;
  };

  /* 给界面用的复核提示词：让 AI 只说人话、只引原文。 */
  CC.buildReviewPrompt = function () {
    return [
      '你是长文一致性检查的复核员。下面给你一篇原文，以及程序按硬规则挑出的候选问题。',
      '你的任务是通读上下文，判断每一条是不是真的错误。',
      '',
      '规则：',
      '1. 只依据原文判断。不要把"可能""也许"当成事实。',
      '2. 每一条都要给 verdict：agree（确实是问题）/ disagree（不是问题）/ unsure（拿不准）。',
      '3. 给 disagree 时必须说清为什么——例如它是有意为之的伏笔、反转、叙述者撒谎、人物认知局限。',
      '4. 你可以提出程序没发现的问题，但必须同时给出两处原文引文，逐字照抄，8~60 字，不得改写。',
      '5. 不要提修辞、情绪、评价。只提"两处说法对不上"这类可指认的问题。',
      '6. 理由用大白话，说给作者听，不超过 60 字。',
      '',
      '只输出 JSON，不要解释：',
      '{"review":"chaincheck-review/1",',
      ' "verdicts":[{"id":"c01","verdict":"agree","why":"……","quote":"原文片段（可选）"}],',
      ' "findings":[{"title":"一句话标题","left":"原文片段A","right":"原文片段B",',
      '              "why":"为什么这两处对不上","suggestion":"怎么改","kind":"contradiction|weak"}]}',
      '',
      '候选问题的 id 与摘要由调用方提供。没有发现就返回空数组。',
    ].join('\n');
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
