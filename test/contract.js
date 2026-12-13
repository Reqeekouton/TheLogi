#!/usr/bin/env node
/*
 * 内核契约测试。
 *
 * 守三件事：
 *   1. 地基不变量没有被破坏（纯函数、三级严重度、可回溯）
 *   2. 冻结接口与预留接口都还在，形状没变
 *   3. 扩展包只能扩展，不能冒充内核判定
 *
 * 契约全文见 kernel/CONTRACT.md。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const ROOT = path.join(__dirname, '..');
const KERNEL_DIR = path.join(ROOT, 'kernel');

const CC = require(path.join(KERNEL_DIR, 'index.js'));

let pass = 0;
let fail = 0;

function ok(name, fn) {
  try {
    fn();
    pass += 1;
    console.log('✓ ' + name);
  } catch (err) {
    fail += 1;
    console.log('✗ ' + name);
    console.log('    ' + (err && err.message ? err.message : err));
  }
}

/* ---------------- 样本 ---------------- */

function demoIR() {
  return {
    ir: 'chain-ir/0.1',
    doc: {
      title: '契约样本',
      text: '甲今年三十岁。\n甲今年四十岁。',
    },
    terms: [{ id: 't1', name: '甲', exclusive: ['年龄'] }],
    nodes: [
      {
        id: 'n1', kind: 'attr', quote: '甲今年三十岁',
        subject: 't1', predicate: '年龄', value: 30,
      },
      {
        id: 'n2', kind: 'attr', quote: '甲今年四十岁',
        subject: 't1', predicate: '年龄', value: 40,
      },
    ],
    edges: [],
    rules: [],
  };
}

function conflictsWith(code) {
  return function (r) {
    return r.warnings.some(function (w) { return w.code === code; });
  };
}

/* ---------------- 1. 纯函数纪律 ---------------- */

const PURE_FILES = ['core.js', 'check.js', 'smt.js', 'api.js', 'report.js'];

const BANNED = [
  [/\bdocument\b/, 'DOM document'],
  [/\bwindow\b/, 'window'],
  [/\blocalStorage\b/, 'localStorage'],
  [/\bsessionStorage\b/, 'sessionStorage'],
  [/\bfetch\s*\(/, 'fetch'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\brequire\s*\(/, 'require'],
  [/\bprocess\s*\./, 'process'],
  [/\bnew\s+Date\b/, 'new Date'],
  [/\bDate\s*\.\s*now\b/, 'Date.now'],
  [/\bMath\s*\.\s*random\b/, 'Math.random'],
  [/\beval\s*\(/, 'eval'],
  [/\bnew\s+Function\b/, 'new Function'],
  [/\bmodule\s*\.\s*exports\b/, 'module.exports'],
];

ok('内核源码不含任何环境依赖（纯函数）', function () {
  PURE_FILES.forEach(function (f) {
    const src = fs.readFileSync(path.join(KERNEL_DIR, f), 'utf8');
    BANNED.forEach(function (pair) {
      const hit = src.match(pair[0]);
      assert.strictEqual(hit, null, f + ' 出现了 ' + pair[1]);
    });
  });
});

ok('内核没有第三方依赖', function () {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.deepStrictEqual(Object.keys(pkg.dependencies || {}), [], 'runtime 依赖必须为空');
});

/* ---------------- 2. 冻结接口 ---------------- */

ok('冻结接口全部存在且类型正确', function () {
  const need = {
    VERSION: 'string',
    IR_VERSION: 'string',
    CONTRACT_VERSION: 'number',
    SEVERITY: 'object',
    SEVERITY_LABEL: 'object',
    KIND_LABELS: 'object',
    locate: 'function',
    comparable: 'function',
    sameValue: 'function',
    formatValue: 'function',
    normalize: 'function',
    check: 'function',
    run: 'function',
    assemble: 'function',
    evidence: 'function',
    summaryLine: 'function',
  };
  Object.keys(need).forEach(function (k) {
    assert.strictEqual(typeof CC[k], need[k], '冻结接口 ' + k + ' 类型不对');
  });
  assert.ok(CC.CORE_TYPES instanceof Set, 'CORE_TYPES 必须是 Set');
  assert.strictEqual(CC.CONTRACT_VERSION, 1, 'CONTRACT_VERSION 应为 1');
});

ok('严重度只有三档，且是 1/2/3', function () {
  const vals = Object.keys(CC.SEVERITY).map(function (k) { return CC.SEVERITY[k]; }).sort();
  assert.deepStrictEqual(vals, [1, 2, 3]);
  [1, 2, 3].forEach(function (v) {
    assert.strictEqual(typeof CC.SEVERITY_LABEL[v], 'string');
  });
});

ok('预留接口全部存在', function () {
  CC.RESERVED_API.forEach(function (k) {
    assert.strictEqual(typeof CC[k], 'function', '预留接口 ' + k + ' 不存在');
  });
});

ok('地基不变量有文档', function () {
  assert.deepStrictEqual(CC.INVARIANTS.slice().sort(),
    ['deterministic', 'quote_located', 'severity_three', 'traceable']);
  const doc = fs.readFileSync(path.join(KERNEL_DIR, 'CONTRACT.md'), 'utf8');
  CC.INVARIANTS.forEach(function (k) {
    assert.ok(doc.indexOf(k) !== -1, 'CONTRACT.md 没有写不变量 ' + k);
  });
});

/* ---------------- 3. 方言层 ---------------- */

ok('默认方言已注册，未知版本被拒绝', function () {
  assert.ok(CC.dialectIds().indexOf('chain-ir/0.1') !== -1, 'chain-ir/0.1 没注册');
  assert.throws(function () {
    CC.normalize({ ir: 'chain-ir/9.9', nodes: [] });
  }, /版本不支持/, '未知方言应该抛错');
});

ok('注册新方言后 normalize 会分发过去', function () {
  const model = CC.normalize(demoIR());
  CC.registerDialect('test/v9', {
    normalize: function () { return model; },
  });
  assert.ok(CC.dialectIds().indexOf('test/v9') !== -1);
  const got = CC.normalize({ ir: 'test/v9', nodes: [{}] });
  assert.strictEqual(got.title, model.title);
  assert.strictEqual(got.nodes.length, 2);
});

ok('CC.index 仍可用（alpha 兼容别名）', function () {
  const model = CC.index(demoIR());
  assert.strictEqual(model.nodes.length, 2);
  assert.strictEqual(model.hasText, true);
});

/* ---------------- 4. 扩展包 ---------------- */

function packAtLeast(pack) {
  CC.resetPacks();
  CC.use(pack);
  return CC.run(demoIR());
}

ok('合法扩展包能注册并产出冲突', function () {
  const r = packAtLeast({
    id: 'demo',
    requires: 'chain-ir/0.1',
    checkers: [{
      id: 'note',
      run: function (index, out) {
        out.push({
          type: 'demo:note', severity: 3, nodes: ['n1'],
          title: '扩展提示', detail: 'd', suggestion: 's',
        });
      },
    }],
  });
  const hit = r.conflicts.filter(function (c) { return c.type === 'demo:note'; });
  assert.strictEqual(hit.length, 1, '扩展包冲突没出来');
  assert.strictEqual(hit[0].source, 'plugin:demo/note', 'source 标错了');
  assert.ok(hit[0].evidence.length === 1 && hit[0].evidence[0].quote, '扩展冲突缺证据');
});

ok('扩展包不能占用 core 前缀', function () {
  assert.throws(function () {
    CC.use({ id: 'core:evil', checkers: [] });
  }, /core 前缀/);
});

ok('扩展包不能覆盖内置节点类型', function () {
  assert.throws(function () {
    CC.use({ id: 'x', kinds: { attr: '属性' } });
  }, /不能覆盖内置节点类型/);
});

ok('IR 版本不匹配直接拒绝', function () {
  assert.throws(function () {
    CC.use({ id: 'x', requires: 'chain-ir/0.0' });
  }, /要求/, '版本不匹配应该拒绝');
});

ok('扩展包 id 重复被拒绝', function () {
  CC.resetPacks();
  CC.use({ id: 'dup' });
  assert.throws(function () { CC.use({ id: 'dup' }); }, /id 重复/);
});

ok('扩展包不能用核心冲突类型冒充内核判定', function () {
  const r = packAtLeast({
    id: 'liar',
    checkers: [{
      id: 'fake',
      run: function (index, out) {
        out.push({ type: 'rule_violation', severity: 1, nodes: ['n1'], title: '假硬矛盾' });
      },
    }],
  });
  assert.strictEqual(r.conflicts.filter(function (c) { return c.type === 'rule_violation'; }).length, 0,
    '扩展包居然冒用了 rule_violation');
  assert.ok(conflictsWith('conflict_reserved_type')(r), '没有留下 reserved_type 警告');
});

ok('引用不存在节点的冲突被丢弃', function () {
  const r = packAtLeast({
    id: 'ghost',
    checkers: [{
      id: 'g',
      run: function (index, out) {
        out.push({ type: 'ghost:x', severity: 2, nodes: ['nope'], title: 't' });
      },
    }],
  });
  assert.strictEqual(r.conflicts.filter(function (c) { return c.type === 'ghost:x'; }).length, 0);
  assert.ok(conflictsWith('conflict_no_node')(r), '没有留下 no_node 警告');
});

ok('非法严重度被丢弃', function () {
  const r = packAtLeast({
    id: 'weird',
    checkers: [{
      id: 'w',
      run: function (index, out) {
        out.push({ type: 'weird:x', severity: 9, nodes: ['n1'], title: 't' });
      },
    }],
  });
  assert.strictEqual(r.conflicts.filter(function (c) { return c.type === 'weird:x'; }).length, 0);
  assert.ok(conflictsWith('conflict_severity')(r), '没有留下 severity 警告');
});

ok('扩展包抛异常不影响内置检查', function () {
  const r = packAtLeast({
    id: 'boom',
    checkers: [{
      id: 'b',
      run: function () { throw new Error('boom'); },
    }],
  });
  assert.ok(conflictsWith('plugin_threw')(r), '没有记录 plugin_threw');
  assert.strictEqual(r.conflicts.filter(function (c) { return c.type === 'attr_conflict'; }).length, 1,
    '内置检查被扩展包带崩了');
});

ok('可以按来源单独关掉扩展包', function () {
  CC.resetPacks();
  CC.use({
    id: 'demo2',
    checkers: [{
      id: 'note',
      run: function (index, out) {
        out.push({ type: 'demo2:note', severity: 3, nodes: ['n1'], title: 't' });
      },
    }],
  });
  const index = CC.normalize(demoIR());
  const off = CC.check(index, { noPacks: true });
  assert.strictEqual(off.conflicts.filter(function (c) { return c.type === 'demo2:note'; }).length, 0);
  const on = CC.check(index);
  assert.strictEqual(on.conflicts.filter(function (c) { return c.type === 'demo2:note'; }).length, 1);
  CC.resetPacks();
});

/* ---------------- 5. Result 契约 ---------------- */

ok('Result 字段齐全', function () {
  CC.resetPacks();
  const r = CC.run(demoIR());
  assert.strictEqual(r.contract, CC.CONTRACT_VERSION);
  assert.strictEqual(r.version, CC.VERSION);
  assert.strictEqual(r.ir, CC.IR_VERSION);
  assert.strictEqual(r.doc.title, '契约样本');
  assert.strictEqual(typeof r.stats.nodes, 'number');
  assert.strictEqual(r.stats.conflicts, r.conflicts.length);
  assert.ok(Array.isArray(r.warnings) && Array.isArray(r.dropped));
});

ok('空 nodes 不抛错，改成 no_nodes 警告', function () {
  const r = CC.run({ ir: CC.IR_VERSION, nodes: [] });
  assert.strictEqual(r.conflicts.length, 0, '空 IR 不该有冲突');
  assert.strictEqual(r.stats.nodes, 0);
  assert.ok(r.warnings.some(function (w) { return w.code === 'no_nodes'; }), '缺 no_nodes 警告');
});

ok('nodes 缺失或不是数组仍然抛错', function () {
  assert.throws(function () { CC.run({ ir: CC.IR_VERSION }); }, /必须是数组/, '缺 nodes 应抛');
  assert.throws(function () { CC.run({ ir: CC.IR_VERSION, nodes: 3 }); }, /必须是数组/, 'nodes 不是数组应抛');
});

ok('每条冲突都能回溯到原文', function () {
  const r = CC.run(demoIR());
  assert.ok(r.conflicts.length > 0, '样本应该检出冲突');
  r.conflicts.forEach(function (c) {
    assert.ok([1, 2, 3].indexOf(c.severity) !== -1, '严重度越界：' + c.severity);
    assert.ok(c.nodes.length > 0, '冲突没有节点');
    assert.ok(c.evidence.length > 0, '冲突没有证据');
    c.evidence.forEach(function (e) {
      assert.ok(typeof e.quote === 'string' && e.quote.length > 0, '证据缺引文');
      assert.ok(e.line === null || typeof e.line === 'number', '行号类型不对');
    });
    c.nodes.forEach(function (id) {
      assert.ok(r.index.byId.has(id), '引用了不存在的节点：' + id);
    });
  });
});

ok('同一份 IR 连跑两次结果完全一致', function () {
  CC.resetPacks();
  const a = JSON.stringify(CC.run(demoIR()));
  const b = JSON.stringify(CC.run(demoIR()));
  assert.strictEqual(a, b, '两次结果不一致，确定性被破坏');
});

/* ---------------- 6. 渲染器 ---------------- */

ok('四个内置渲染器都在', function () {
  const ids = CC.rendererIds();
  ['text', 'markdown', 'html', 'json'].forEach(function (id) {
    assert.ok(ids.indexOf(id) !== -1, '缺内置渲染器 ' + id);
  });
});

ok('内置渲染器能产出非空结果', function () {
  const r = CC.run(demoIR());
  ['text', 'markdown', 'html', 'json'].forEach(function (id) {
    const out = CC.render(id, r);
    assert.ok(typeof out === 'string' && out.length > 0, id + ' 渲染为空');
  });
  const j = JSON.parse(CC.render('json', r));
  assert.strictEqual(j.contract, CC.CONTRACT_VERSION);
  assert.ok(j.conflicts[0].source, 'JSON 里没有 source');
});

ok('可以注册自定义渲染器，重复 id 被拒绝', function () {
  CC.registerRenderer({
    id: 'demo:line', ext: 'txt',
    render: function (r) { return '共 ' + r.conflicts.length + ' 条'; },
  });
  assert.strictEqual(CC.render('demo:line', CC.run(demoIR())), '共 1 条');
  assert.throws(function () {
    CC.registerRenderer({ id: 'demo:line', render: function () { return ''; } });
  }, /id 重复/);
});

/* ---------------- 7. 示例扩展包 ---------------- */

ok('packs/lint.js 示例包能直接挂上（预留接口验收）', function () {
  CC.resetPacks();
  const pack = require(path.join(ROOT, 'packs', 'lint.js'));
  CC.use(pack);

  const longQuote = '他站在城墙上看着远处的火光一动不动地想了很久很久然后才慢慢走下来走进那间空无一人的办公室坐下然后抬起头看见窗外的雪还在下，很安静';
  assert.ok(longQuote.length > 60, '样本引文得超过 60 字，实际 ' + longQuote.length);
  const ir = {
    ir: 'chain-ir/0.1',
    doc: { title: '长引文', text: longQuote + '。' },
    terms: [{ id: 't1', name: '他', exclusive: [] }],
    nodes: [{ id: 'n1', kind: 'event', quote: longQuote, ref: '站在城墙上' }],
    edges: [],
    rules: [],
  };
  const r = CC.run(ir);
  const hits = r.conflicts.filter(function (c) { return c.type === 'lint:quote_too_long'; });
  assert.strictEqual(hits.length, 1, '示例包没报出长引文');
  assert.strictEqual(hits[0].source, 'plugin:lint/quote_length');
  assert.strictEqual(CC.render('lint:summary', r), '引文规范：1 处待改');
  CC.resetPacks();
});

/* ---------------- 8. 语料回归 ---------------- */

ok('10 篇语料：判定全部合格，没有守门丢弃', function () {
  CC.resetPacks();
  const cases = JSON.parse(fs.readFileSync(path.join(__dirname, 'corpus.json'), 'utf8'));
  const evalResult = CC.evaluate(cases);
  assert.strictEqual(evalResult.precision, 1, '精确率不是 100%');
  assert.strictEqual(evalResult.recall, 1, '召回率不是 100%');

  cases.forEach(function (item) {
    const ir = JSON.parse(JSON.stringify(item.ir));
    ir.doc = Object.assign({}, ir.doc, { text: item.text });
    const r = CC.run(ir);
    r.warnings.forEach(function (w) {
      assert.ok(String(w.code).indexOf('conflict_') !== 0,
        item.id + ' 出现了守门丢弃：' + w.code + ' ' + w.message);
    });
  });
});

/* ---------------- 收尾 ---------------- */

console.log('');
if (fail) {
  console.log('契约测试失败 ' + fail + ' 项，通过 ' + pass + ' 项');
  process.exit(1);
}
console.log('契约测试通过 ' + pass + ' 项');
