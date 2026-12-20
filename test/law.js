#!/usr/bin/env node
/*
 * 法律方言（chain-law/0.1）独立校验脚本。
 *
 * 需要内核线先注册方言并加载扩展包（kernel/law.js 或等价物）。
 * 本脚本不修改任何源码，只读 test/law/ 下的样本并给出通过/失败列表。
 *
 * 用法：
 *   node test/law.js
 *   LAW_PACK=packs/law.js node test/law.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const CC = require(path.join(ROOT, 'kernel', 'index.js'));

/* 内核入口（kernel/index.js）只注册方言；法律扩展包要这里显式挂上。
 * 若被外部先挂过（CC.packs 里有 law），就跳过，避免 id 重复。 */
if (typeof CC.use === 'function' && !CC.packs().some(function (p) { return p.id === 'law'; })) {
  const packFile = process.env.LAW_PACK || path.join(ROOT, 'packs', 'law.js');
  if (fs.existsSync(packFile)) CC.use(require(packFile));
}

function lawError(message) {
  const e = new Error(message);
  e.name = 'LawTestError';
  return e;
}

function loadCase(name) {
  const file = path.join(__dirname, 'law', name);
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!c.text && c.textFile) {
    c.text = fs.readFileSync(path.join(__dirname, 'law', c.textFile), 'utf8');
  }
  return c;
}

function runCase(c) {
  const ir = JSON.parse(JSON.stringify(c.ir));
  ir.doc = Object.assign({}, ir.doc, { text: c.text || '' });
  return CC.run(ir);
}

function overlaps(a, b) {
  a = a || [];
  b = b || [];
  if (!a.length || !b.length) return 0;
  const setB = new Set(b);
  const inter = a.filter(function (x) { return setB.has(x); }).length;
  const union = new Set(a.concat(b)).size;
  return union ? inter / union : 0;
}

function evaluate(cases) {
  const rows = [];
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let mustNotFail = 0;

  cases.forEach(function (item) {
    const r = runCase(item);
    const detected = r.conflicts.map(function (c) {
      return { type: c.type, nodes: c.nodes, severity: c.severity };
    });
    const expected = item.expected || [];
    const used = new Set();
    let hit = 0;
    expected.forEach(function (e) {
      let best = -1;
      let bestScore = 0;
      detected.forEach(function (d, i) {
        if (used.has(i) || d.type !== e.type) return;
        const score = overlaps(e.nodes, d.nodes);
        if (score > bestScore) { bestScore = score; best = i; }
      });
      if (best >= 0 && bestScore >= 0.5) { used.add(best); hit += 1; }
    });
    const caseFp = detected.length - used.size;
    const caseFn = expected.length - hit;
    tp += hit; fp += caseFp; fn += caseFn;

    const falseHits = (item.mustNotReport || []).filter(function (m) {
      return detected.some(function (d) {
        return d.type === m.type && overlaps(m.nodes, d.nodes) >= 0.5;
      });
    });
    mustNotFail += falseHits.length;

    rows.push({
      id: item.id,
      name: item.name,
      expected: expected.length,
      detected: detected.length,
      hit: hit,
      fp: caseFp,
      fn: caseFn,
      falseHits: falseHits,
      missing: expected.filter(function (e) {
        return !detected.some(function (d) {
          return d.type === e.type && overlaps(e.nodes, d.nodes) >= 0.5;
        });
      }),
      types: detected.map(function (d) { return d.type; }),
      warnings: (r.warnings || []).filter(function (w) { return String(w.code).indexOf('law_') === 0; }),
      dropped: r.dropped,
    });
  });

  return { rows: rows, tp: tp, fp: fp, fn: fn, mustNotFail: mustNotFail };
}

function main() {
  if (typeof CC.dialectIds !== 'function' ||
      CC.dialectIds().indexOf('chain-law/0.1') === -1) {
    throw lawError('chain-law/0.1 方言尚未注册（需要内核线的 kernel/law.js）。' +
      '已在注册后重跑本脚本。');
  }
  if (!CC.packs().some(function (p) { return p.id === 'law'; })) {
    const packFile = process.env.LAW_PACK || path.join(ROOT, 'packs', 'law.js');
    if (fs.existsSync(packFile)) {
      try {
        CC.use(require(packFile));
      } catch (e) {
        throw lawError('注册 law 扩展包失败：' + (e && e.message ? e.message : e));
      }
    } else {
      throw lawError('找不到 packs/law.js，且 law 扩展包未注册');
    }
  }

  const files = ['clean.json', 'conflict-a.json', 'conflict-b.json', 'wikitrix.json'];
  const cases = [];
  files.forEach(function (f) {
    const p = path.join(__dirname, 'law', f);
    if (fs.existsSync(p)) cases.push(loadCase(f));
  });

  const ev = evaluate(cases);
  ev.rows.forEach(function (r) {
    const ok = !r.fp && !r.fn && !r.falseHits.length;
    console.log((ok ? '✓ ' : '✗ ') + r.id + ' ' + r.name +
      ' — 期望 ' + r.expected + ' 检出 ' + r.detected);
    if (r.fp) console.log('    误报: ' + r.types.join(', '));
    r.missing.forEach(function (m) { console.log('    漏报: ' + m.type + ' [' + (m.nodes || []).join(',') + ']'); });
    r.falseHits.forEach(function (m) { console.log('    不该报却报了: ' + m.type + ' [' + (m.nodes || []).join(',') + ']'); });
    const gate = (r.warnings || []).filter(function (w) { return String(w.code).indexOf('conflict_') === 0; });
    if (gate.length) console.log('    守门丢弃: ' + gate.map(function (w) { return w.code; }).join(', '));
    if (r.dropped.length) console.log('    节点被拒收: ' + r.dropped.map(function (d) { return d.id + ':' + d.code; }).join(', '));
  });

  console.log('');
  console.log('法律语料 ' + cases.length + ' 篇 | TP ' + ev.tp + ' FP ' + ev.fp + ' FN ' + ev.fn +
    ' | 必须不报违例 ' + ev.mustNotFail);
  if (ev.fp || ev.fn || ev.mustNotFail) {
    console.log('门禁未通过');
    process.exitCode = 1;
  } else {
    console.log('法律语料全部通过');
  }
}

try {
  main();
} catch (e) {
  console.error('✗ ' + (e && e.message ? e.message : e));
  process.exit(1);
}
