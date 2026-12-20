/*
 * chaincheck kernel — report.js
 * 职责：把结果渲染成 Markdown / HTML / 纯文本 / JSON，以及评测指标。
 * 不参与判定，只负责把"冲突集"讲成人话。
 */
(function (root) {
  'use strict';

  const CC = (root.ChainKernel = root.ChainKernel || {});

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
  CC.esc = esc;

  /* 把冲突里引用的节点整理成原文依据。优先用 Result 里已经算好的。 */
  CC.evidence = function (result, conflict) {
    if (conflict && Array.isArray(conflict.evidence)) return conflict.evidence;
    const index = result.index;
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
        line: line,
        time: n.time,
      };
    }).filter(Boolean);
  };

  /* 一条冲突落在哪个区块：确认要处理 / 值得看一眼 / 仅供参考 / 已收起。
   * 分区同时看"这是什么性质的问题"和"这次有多大把握"，但不把两者乘成一个分。 */
  CC.zoneOf = function (c, isHidden) {
    if (isHidden) return 'hidden';
    const conf = typeof c.confidence === 'number' ? c.confidence : null;
    if (c.severity === 1) return (conf !== null && conf < 0.55) ? 'judge' : 'alert';
    if (c.severity === 2) return 'judge';
    return 'hint';
  };

  const ZONE_META = {
    alert: { label: '需要你处理', hint: '硬矛盾、把握也高。' },
    judge: { label: '值得看一眼', hint: '要么是缺前提，要么把握不足，也可能是故意的手法。' },
    hint: { label: '仅供参考', hint: '弱不一致，不改也能读。' },
    hidden: { label: '已按你的标注放起来', hint: '你以前标过同类问题不是问题。' },
  };

  /* 位置描述：只说第几行，不说节点编号。 */
  CC.whereLine = function (evidence) {
    const lines = [];
    (evidence || []).forEach(function (e) {
      if (e.line && lines.indexOf(e.line) === -1) lines.push(e.line);
    });
    if (!lines.length) return '';
    if (lines.length === 1) return '第 ' + lines[0] + ' 行';
    return '第 ' + lines.join(' 行、第 ') + ' 行';
  };

  function confidenceLine(c) {
    if (typeof c.confidence !== 'number') return '';
    return '可信度 ' + (c.confidenceLabel || '') + ' · ' + Math.round(c.confidence * 100) + '%';
  }

  function aiLine(c) {
    if (!c.ai) return null;
    const ai = c.ai;
    if (ai.verdict === 'agree') return { tone: 'agree', text: 'AI 通读后也认为是问题' + (ai.why ? '：' + ai.why : '') };
    if (ai.verdict === 'disagree') return { tone: 'disagree', text: 'AI 通读后认为不是问题' + (ai.why ? '：' + ai.why : '') };
    return { tone: 'unsure', text: 'AI 通读后也拿不准' + (ai.why ? '：' + ai.why : '') };
  }

  CC.toJSON = function (result) {
    const hiddenIds = (result.hidden || []).map(function (c) { return c.id; });
    return {
      contract: CC.CONTRACT_VERSION,
      version: CC.VERSION,
      /* 1.0.4：结果里带实际方言（法律模式是 chain-law/0.1），缺省回落到默认方言。 */
      ir: result.ir || CC.IR_VERSION,
      title: result.doc ? result.doc.title : result.index.title,
      stats: result.stats,
      review: result.review || null,
      conflicts: result.conflicts.map(function (c) {
        return {
          id: c.id,
          type: c.type,
          severity: c.severity,
          severityLabel: c.severityLabel,
          source: c.source || 'core',
          zone: CC.zoneOf(c, hiddenIds.indexOf(c.id) !== -1),
          title: c.title,
          detail: c.detail,
          suggestion: c.suggestion,
          confidence: typeof c.confidence === 'number' ? c.confidence : null,
          confidenceLabel: c.confidenceLabel || null,
          confidenceReasons: c.confidenceReasons || null,
          ai: c.ai || null,
          userVerdict: c.userVerdict || null,
          evidence: CC.evidence(result, c),
        };
      }),
      warnings: result.warnings,
      dropped: result.dropped,
    };
  };

  CC.summaryLine = function (result) {
    const s = result.stats;
    if (!s.conflicts) return '未发现冲突（' + s.nodes + ' 个节点全部通过）';
    const hidden = s.hidden || 0;
    return '发现 ' + s.conflicts + ' 处：硬矛盾 ' + s.bySeverity[1] +
      ' · 缺前提 ' + s.bySeverity[2] + ' · 弱不一致 ' + s.bySeverity[3] +
      (hidden ? '（其中 ' + hidden + ' 处按你的标注收起了）' : '');
  };

  /* 纯文本：给人读的顺序是"哪里 → 怎么了 → 凭什么 → 怎么改"，技术编号放最后。 */
  CC.toText = function (result) {
    const lines = [];
    lines.push('《' + result.index.title + '》');
    lines.push(CC.summaryLine(result));
    if (!result.conflicts.length) return lines.join('\n');

    const hiddenIds = (result.hidden || []).map(function (c) { return c.id; });
    result.conflicts.forEach(function (c) {
      const ev = CC.evidence(result, c);
      const zone = CC.zoneOf(c, hiddenIds.indexOf(c.id) !== -1);
      lines.push('');
      lines.push('[' + c.severityLabel + '] ' + c.title +
        (zone === 'hidden' ? '（已收起）' : '') + '   ' + confidenceLine(c));
      const where = CC.whereLine(ev);
      if (where) lines.push('  位置：' + where);
      lines.push('  ' + c.detail);
      ev.forEach(function (e) { lines.push('  · ' + (e.line ? '第' + e.line + '行：' : '') + e.quote); });
      const ai = aiLine(c);
      if (ai) lines.push('  ' + ai.text);
      lines.push('  建议：' + c.suggestion);
      const ids = ev.map(function (e) { return e.id; }).filter(Boolean);
      if (ids.length) lines.push('  技术：' + c.type + ' · ' + ids.join(','));
    });
    if (result.dropped.length) {
      lines.push('');
      lines.push('被拒收的节点：' + result.dropped.length + ' 个（引文无法在原文中定位）');
    }
    return lines.join('\n');
  };

  CC.toMarkdown = function (result) {
    const out = [];
    out.push('# 一致性检查报告：' + result.index.title);
    out.push('');
    out.push('> ' + CC.summaryLine(result));
    if (result.dropped.length) {
      out.push('> ');
      out.push('> ' + result.dropped.length + ' 个节点因引文无法定位被拒收（防止 AI 编造原文）。');
    }
    out.push('');

    if (!result.conflicts.length) {
      out.push('没有发现可报告的冲突。');
      return out.join('\n');
    }

    const hiddenIds = (result.hidden || []).map(function (c) { return c.id; });
    result.conflicts.forEach(function (c, i) {
      const ev = CC.evidence(result, c);
      const zone = CC.zoneOf(c, hiddenIds.indexOf(c.id) !== -1);
      out.push('## ' + (i + 1) + '. [' + c.severityLabel + '] ' + c.title);
      out.push('');
      out.push('**' + (confidenceLine(c) || '') + '**' +
        (zone === 'hidden' ? ' · 已按你的标注收起' : ''));
      out.push('');
      const where = CC.whereLine(ev);
      if (where) out.push('位置：' + where);
      out.push('');
      out.push(c.detail);
      out.push('');
      ev.forEach(function (e) { out.push('- ' + (e.line ? '第 ' + e.line + ' 行：' : '') + e.quote); });
      out.push('');
      const ai = aiLine(c);
      if (ai) { out.push('> ' + ai.text); out.push(''); }
      out.push('**修改建议**：' + c.suggestion);
      out.push('');
    });

    return out.join('\n');
  };

  function cardHTML(result, c, isHidden) {
    const ev = CC.evidence(result, c);
    const ai = aiLine(c);
    const parts = [];
    parts.push('<article class="card sev' + c.severity + ' zone-' + CC.zoneOf(c, isHidden) + '" data-cid="' + esc(c.id) + '">');
    parts.push('<header><span class="badge">' + esc(c.severityLabel) + '</span>' +
      (c.source === 'ai' ? '<span class="src">AI 提出</span>' : '') +
      (c.userVerdict === 'error' ? '<span class="src ok-src">你确认过</span>' : '') +
      '<h3>' + esc(c.title) + '</h3></header>');

    const where = CC.whereLine(ev);
    const meta = [];
    if (where) meta.push(where);
    if (confidenceLine(c)) meta.push(confidenceLine(c));
    if (meta.length) parts.push('<p class="where">' + esc(meta.join(' · ')) + '</p>');

    parts.push('<p class="detail">' + esc(c.detail) + '</p>');

    if (ev.length) {
      parts.push('<ul class="ev">');
      ev.forEach(function (e) {
        parts.push('<li><span class="q">' + esc(e.quote) + '</span>' +
          '<span class="meta">' + (e.line ? '第 ' + e.line + ' 行' : '原文片段') + '</span></li>');
      });
      parts.push('</ul>');
    }

    if (ai) {
      parts.push('<p class="ai ' + ai.tone + '">' + esc(ai.text) + '</p>');
    }

    parts.push('<p class="sugg"><b>建议</b> ' + esc(c.suggestion) + '</p>');

    if (Array.isArray(c.confidenceReasons) && c.confidenceReasons.length) {
      parts.push('<details class="why"><summary>这个可信度是怎么来的</summary><ul class="ev">' +
        c.confidenceReasons.map(function (r) { return '<li><span class="q">' + esc(r) + '</span></li>'; }).join('') +
        '</ul></details>');
    }

    parts.push('<div class="acts">' +
      '<button type="button" data-act="error">确实有问题</button>' +
      '<button type="button" data-act="not-error">不是问题</button>' +
      '<button type="button" data-act="unsure">拿不准</button>' +
      (isHidden ? '<button type="button" data-act="reset">恢复显示</button>' : '') +
      '</div>');

    const ids = ev.map(function (e) { return e.id; }).filter(Boolean);
    parts.push('<details class="tech"><summary>技术细节</summary><pre class="help">' +
      esc('类型 ' + c.type + ' · 来源 ' + (c.source || 'core') +
        (ids.length ? '\n节点 ' + ids.join(', ') : '') +
        (c.quotes ? '\n引文 ' + c.quotes.map(function (q) { return '第' + q.line + '行'; }).join(' / ') : '')) +
      '</pre></details>');

    parts.push('</article>');
    return parts.join('');
  }

  CC.toHTML = function (result) {
    const s = result.stats;
    const parts = [];
    const visible = result.shown || result.conflicts;
    const hidden = result.hidden || [];

    parts.push('<div class="summary">');
    parts.push('<div class="stat"><b>' + visible.length + '</b><span>待看</span></div>');
    parts.push('<div class="stat hard"><b>' + s.bySeverity[1] + '</b><span>硬矛盾</span></div>');
    parts.push('<div class="stat mid"><b>' + s.bySeverity[2] + '</b><span>缺前提</span></div>');
    parts.push('<div class="stat weak"><b>' + s.bySeverity[3] + '</b><span>弱不一致</span></div>');
    parts.push('</div>');

    if (result.dropped.length) {
      parts.push('<p class="note">' + result.dropped.length +
        ' 个片段因为引文在原文里找不到而被拒收（防 AI 编造）。</p>');
    }

    if (!visible.length && !hidden.length) {
      parts.push('<p class="ok">未发现可报告的冲突。</p>');
      return parts.join('');
    }

    const groups = { alert: [], judge: [], hint: [] };
    visible.forEach(function (c) {
      const z = CC.zoneOf(c, false);
      (groups[z] || groups.hint).push(c);
    });

    ['alert', 'judge', 'hint'].forEach(function (z) {
      const list = groups[z];
      if (!list.length) return;
      const meta = ZONE_META[z];
      parts.push('<h3 class="zone zone-' + z + '">' + esc(meta.label) +
        ' <span>' + list.length + ' 处 · ' + esc(meta.hint) + '</span></h3>');
      list.forEach(function (c) { parts.push(cardHTML(result, c, false)); });
    });

    if (hidden.length) {
      parts.push('<details class="zone-hidden"><summary>' + esc(ZONE_META.hidden.label) +
        '（' + hidden.length + ' 处）</summary>');
      parts.push('<p class="note">' + esc(ZONE_META.hidden.hint) + '</p>');
      hidden.forEach(function (c) { parts.push(cardHTML(result, c, true)); });
      parts.push('</details>');
    }

    return parts.join('');
  };

  /* ---- 评测 ---- */

  function overlap(a, b) {
    if (!a || !b || !a.length || !b.length) return 0;
    const setB = new Set(b);
    const inter = a.filter(function (x) { return setB.has(x); }).length;
    const union = new Set(a.concat(b)).size;
    return union ? inter / union : 0;
  }

  /*
   * cases: [{ id, name, text, ir, expected: [{type, nodes}] }]
   * 匹配规则：type 相同且节点 Jaccard >= 0.5 视为命中，一对一贪心。
   */
  CC.evaluate = function (cases) {
    const rows = [];
    let tp = 0;
    let fp = 0;
    let fn = 0;

    cases.forEach(function (item) {
      const ir = JSON.parse(JSON.stringify(item.ir));
      ir.doc = Object.assign({}, ir.doc, { text: item.text });
      const result = CC.run(ir);
      const detected = result.conflicts.map(function (c) {
        return { type: c.type, nodes: c.nodes, severity: c.severity };
      });
      const expected = item.expected || [];

      const usedDet = new Set();
      let hit = 0;
      expected.forEach(function (e) {
        let best = -1;
        let bestScore = 0;
        detected.forEach(function (d, i) {
          if (usedDet.has(i) || d.type !== e.type) return;
          const score = overlap(e.nodes, d.nodes);
          if (score > bestScore) {
            bestScore = score;
            best = i;
          }
        });
        if (best >= 0 && bestScore >= 0.5) {
          usedDet.add(best);
          hit += 1;
        }
      });

      const caseFp = detected.length - usedDet.size;
      const caseFn = expected.length - hit;
      tp += hit;
      fp += caseFp;
      fn += caseFn;

      rows.push({
        id: item.id,
        name: item.name,
        expected: expected.length,
        detected: detected.length,
        hit: hit,
        fp: caseFp,
        fn: caseFn,
        clean: expected.length === 0 && detected.length === 0,
        falsePositives: detected.filter(function (_d, i) { return !usedDet.has(i); }),
        missed: expected.filter(function (e) {
          return !detected.some(function (d) { return d.type === e.type && overlap(e.nodes, d.nodes) >= 0.5; });
        }),
      });
    });

    const precision = tp + fp ? tp / (tp + fp) : 1;
    const recall = tp + fn ? tp / (tp + fn) : 1;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;

    return {
      total: cases.length,
      tp: tp,
      fp: fp,
      fn: fn,
      precision: precision,
      recall: recall,
      f1: f1,
      cleanCases: rows.filter(function (r) { return r.clean; }).length,
      rows: rows,
    };
  };

  CC.formatEval = function (ev) {
    const pct = function (x) { return (x * 100).toFixed(1) + '%'; };
    const lines = [];
    lines.push('语料 ' + ev.total + ' 篇 | TP ' + ev.tp + ' FP ' + ev.fp + ' FN ' + ev.fn);
    lines.push('精确率 ' + pct(ev.precision) + '  召回率 ' + pct(ev.recall) + '  F1 ' + pct(ev.f1));
    lines.push('无冲突样本全过：' + ev.cleanCases + ' 篇');
    lines.push('');
    ev.rows.forEach(function (r) {
      const flag = r.fp || r.fn ? ' ✗' : (r.clean ? ' ✓干净' : ' ✓');
      lines.push('  ' + r.id + ' ' + r.name + ' — 期望 ' + r.expected + ' 检出 ' + r.detected + flag);
      r.falsePositives.forEach(function (d) {
        lines.push('      误报: ' + d.type + ' [' + d.nodes.join(',') + ']');
      });
      r.missed.forEach(function (m) {
        lines.push('      漏报: ' + m.type + ' [' + (m.nodes || []).join(',') + ']');
      });
    });
    return lines.join('\n');
  };

  /* ---------------- 内置渲染器 ---------------- */

  CC.registerRenderer({
    id: 'text', ext: 'txt',
    render: function (r) { return CC.toText(r); },
  });
  CC.registerRenderer({
    id: 'markdown', ext: 'md',
    render: function (r) { return CC.toMarkdown(r); },
  });
  CC.registerRenderer({
    id: 'html', ext: 'html',
    render: function (r) { return CC.toHTML(r); },
  });
  CC.registerRenderer({
    id: 'json', ext: 'json',
    render: function (r) { return JSON.stringify(CC.toJSON(r), null, 2); },
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
