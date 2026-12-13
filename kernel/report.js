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

  CC.toJSON = function (result) {
    return {
      contract: CC.CONTRACT_VERSION,
      version: CC.VERSION,
      ir: CC.IR_VERSION,
      title: result.doc ? result.doc.title : result.index.title,
      stats: result.stats,
      conflicts: result.conflicts.map(function (c) {
        return {
          id: c.id,
          type: c.type,
          severity: c.severity,
          severityLabel: c.severityLabel,
          source: c.source || 'core',
          title: c.title,
          detail: c.detail,
          suggestion: c.suggestion,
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
    return '发现 ' + s.conflicts + ' 处：硬矛盾 ' + s.bySeverity[1] +
      ' · 缺前提 ' + s.bySeverity[2] + ' · 弱不一致 ' + s.bySeverity[3];
  };

  CC.toText = function (result) {
    const lines = [];
    lines.push('《' + result.index.title + '》');
    lines.push(CC.summaryLine(result));
    if (!result.conflicts.length) return lines.join('\n');

    result.conflicts.forEach(function (c) {
      lines.push('');
      lines.push('[' + c.severityLabel + '] ' + c.title);
      lines.push('  ' + c.detail);
      lines.push('  建议：' + c.suggestion);
      CC.evidence(result, c).forEach(function (e) {
        const pos = e.line ? '第' + e.line + '行' : '';
        lines.push('  · (' + e.id + ' ' + e.kindLabel + (pos ? ' ' + pos : '') + ') ' + e.quote);
      });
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

    result.conflicts.forEach(function (c, i) {
      out.push('## ' + (i + 1) + '. [' + c.severityLabel + '] ' + c.title);
      out.push('');
      out.push(c.detail);
      out.push('');
      CC.evidence(result, c).forEach(function (e) {
        out.push('- `' + e.id + '` ' + e.kindLabel + (e.line ? ' · 第 ' + e.line + ' 行' : '') + '：' + e.quote);
      });
      out.push('');
      out.push('**修改建议**：' + c.suggestion);
      out.push('');
    });

    return out.join('\n');
  };

  CC.toHTML = function (result) {
    const s = result.stats;
    const parts = [];
    parts.push('<div class="summary">');
    parts.push('<div class="stat"><b>' + s.conflicts + '</b><span>冲突</span></div>');
    parts.push('<div class="stat hard"><b>' + s.bySeverity[1] + '</b><span>硬矛盾</span></div>');
    parts.push('<div class="stat mid"><b>' + s.bySeverity[2] + '</b><span>缺前提</span></div>');
    parts.push('<div class="stat weak"><b>' + s.bySeverity[3] + '</b><span>弱不一致</span></div>');
    parts.push('</div>');

    if (result.dropped.length) {
      parts.push('<p class="note">' + result.dropped.length +
        ' 个节点因引文无法在原文中定位被拒收（防 AI 编造）。</p>');
    }

    if (!result.conflicts.length) {
      parts.push('<p class="ok">未发现可报告的冲突。</p>');
      return parts.join('');
    }

    result.conflicts.forEach(function (c) {
      const tag = (c.source && c.source !== 'core')
        ? '<span class="src">' + esc(String(c.source).replace(/^plugin:/, '扩展 · ')) + '</span>'
        : '';
      parts.push('<article class="card sev' + c.severity + '">');
      parts.push('<header><span class="badge">' + esc(c.severityLabel) + '</span>' +
        tag + '<h3>' + esc(c.title) + '</h3></header>');
      parts.push('<p class="detail">' + esc(c.detail) + '</p>');
      parts.push('<ul class="ev">');
      CC.evidence(result, c).forEach(function (e) {
        parts.push('<li><span class="q">' + esc(e.quote) + '</span>' +
          '<span class="meta">' + esc(e.id) + ' · ' + esc(e.kindLabel) +
          (e.line ? ' · 第' + e.line + '行' : '') + '</span></li>');
      });
      parts.push('</ul>');
      parts.push('<p class="sugg"><b>建议</b> ' + esc(c.suggestion) + '</p>');
      parts.push('</article>');
    });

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
