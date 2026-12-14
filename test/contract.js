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

const PURE_FILES = ['core.js', 'check.js', 'smt.js', 'api.js', 'memory.js', 'adjudicate.js', 'report.js'];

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
  assert.strictEqual(CC.CONTRACT_VERSION, 3, 'CONTRACT_VERSION 应为 3');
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
  CC.RESERVED_NAMESPACES.forEach(function (k) {
    assert.strictEqual(typeof CC[k], 'object', '预留命名空间 ' + k + ' 不存在');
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


/* ---------------- 11. AI 复核：能指路，不能拍板 ---------------- */

function demoResult() {
  return CC.run(demoIR());
}

ok('AI 意见指向不存在的问题会被丢弃', function () {
  const r = CC.adjudicate(demoResult(), {
    verdicts: [{ id: 'zzz', verdict: 'disagree', why: '不存在' }],
  });
  assert.ok(conflictsWith('review_unknown_target')(r), '应记 review_unknown_target');
  assert.strictEqual(r.conflicts.length, 1);
  assert.ok(r.conflicts.every(function (c) { return !c.ai; }), '不该贴上任何 AI 意见');
});

ok('AI 对候选表态会被采纳，并带上可核对的依据', function () {
  const base = demoResult();
  const r = CC.adjudicate(base, {
    verdicts: [{ id: base.conflicts[0].id, verdict: 'disagree', why: '这是伏笔', quote: '甲今年四十岁' }],
  });
  assert.strictEqual(r.conflicts[0].ai.verdict, 'disagree');
  assert.strictEqual(r.conflicts[0].ai.verified, true);
  assert.ok(r.conflicts[0].ai.quote.line >= 1, '引文应带行号');
});

ok('AI 引文在原文里找不到时，依据被丢、结论保留', function () {
  const base = demoResult();
  const r = CC.adjudicate(base, {
    verdicts: [{ id: base.conflicts[0].id, verdict: 'disagree', why: '伏笔', quote: '原文里根本没有这句' }],
  });
  assert.strictEqual(r.conflicts[0].ai.verdict, 'disagree');
  assert.strictEqual(r.conflicts[0].ai.quote, null);
  assert.strictEqual(r.conflicts[0].ai.verified, false);
  assert.ok(conflictsWith('review_quote_not_found')(r), '应留痕');
});

ok('AI 提的新问题缺引文就整条丢弃', function () {
  const r = CC.adjudicate(demoResult(), {
    findings: [{ left: '甲今年三十岁', right: '不存在的句子', why: '对不上' }],
  });
  assert.strictEqual(r.conflicts.length, 1, '不该多出冲突');
  assert.ok(conflictsWith('review_finding_no_quote')(r));
});

ok('AI 提的新问题最高只有 2 级，内核不给它 1 级', function () {
  /* 用两条不在候选节点上的原文，模拟"内核没看见、AI 看见了"的情况 */
  const ir = demoIR();
  ir.doc.text = '甲今年三十岁。\n甲今年四十岁。\n甲嗜酒如命。\n甲滴酒不沾。';
  const r = CC.adjudicate(CC.run(ir), {
    findings: [{
      left: '甲嗜酒如命',
      right: '甲滴酒不沾',
      why: '同一个人既嗜酒如命又滴酒不沾',
      suggestion: '改一处',
      kind: 'contradiction',
    }],
  });
  const ai = r.conflicts.filter(function (c) { return c.source === 'ai'; });
  assert.strictEqual(ai.length, 1, '应保留一条 AI 提出的问题');
  assert.strictEqual(ai[0].severity, 2, 'AI 提出的问题最高 2 级');
  assert.strictEqual(ai[0].type, 'ai_finding');
});

ok('AI 说"不是问题"也不会删掉冲突，只压低可信度', function () {
  const base = demoResult();
  const r = CC.adjudicate(base, {
    verdicts: [{ id: base.conflicts[0].id, verdict: 'disagree', why: '伏笔' }],
  });
  const mem = CC.memory.create();
  const view = CC.memory.apply(r, mem, { docKey: 'x' });
  assert.strictEqual(view.conflicts.length, 1, '冲突不能被删');
  assert.ok(view.conflicts[0].confidence < 0.6, '可信度应被压低');
  assert.ok(view.conflicts[0].confidenceReasons.join(' ').indexOf('AI') !== -1, '理由里要能看到 AI 的影响');
});

ok('AI 认同会让可信度变高', function () {
  const base = demoResult();
  const agree = CC.adjudicate(base, {
    verdicts: [{ id: base.conflicts[0].id, verdict: 'agree', why: '确实对不上' }],
  });
  const mem = CC.memory.create();
  const a = CC.memory.apply(base, mem, { docKey: 'x' }).conflicts[0].confidence;
  const b = CC.memory.apply(agree, mem, { docKey: 'x' }).conflicts[0].confidence;
  assert.ok(b > a, '认同后应更高：' + a + ' → ' + b);
});

/* ---------------- 12. 记忆：跨篇认亲，只动可信度 ---------------- */

function demoConflict() {
  return demoResult().conflicts[0];
}

ok('记忆按"同一部作品"跨篇命中', function () {
  const c = demoConflict();
  const fp = CC.memory.fingerprint(c);
  let mem = CC.memory.create();
  mem = CC.memory.recordAll(mem, {
    ctx: { docKey: '第一章', workKey: '青崖纪', typeKey: '小说' },
    fingerprint: fp,
    exact: CC.memory.exactKey(c),
    verdict: 'not-error',
    title: c.title,
  });
  const hit = CC.memory.lookup(mem, c, { docKey: '第七章', workKey: '青崖纪', typeKey: '小说' });
  assert.ok(hit, '换一章应该能命中');
  assert.strictEqual(hit.scope, 'work');
  assert.strictEqual(hit.verdict, 'not-error');
});

ok('记忆按"同类文档"命中', function () {
  const c = demoConflict();
  const fp = CC.memory.fingerprint(c);
  let mem = CC.memory.create();
  mem = CC.memory.recordAll(mem, {
    ctx: { docKey: 'A', workKey: 'W', typeKey: '论辩' },
    fingerprint: fp,
    exact: CC.memory.exactKey(c),
    verdict: 'error',
    title: c.title,
  });
  const hit = CC.memory.lookup(mem, c, { docKey: 'B', workKey: '别的东西', typeKey: '论辩' });
  assert.ok(hit, '同类文档应该能命中');
  assert.strictEqual(hit.scope, 'type');
});

ok('记忆绝不改变严重度', function () {
  const c = demoConflict();
  const fp = CC.memory.fingerprint(c);
  let mem = CC.memory.create();
  mem = CC.memory.recordAll(mem, {
    ctx: { docKey: 'A', workKey: 'W', typeKey: '小说' },
    fingerprint: fp,
    exact: CC.memory.exactKey(c),
    verdict: 'not-error',
    title: c.title,
  });
  const view = CC.memory.apply(demoResult(), mem, { docKey: 'A', workKey: 'W', typeKey: '小说' });
  const same = view.conflicts.filter(function (x) { return x.id === c.id; })[0];
  assert.strictEqual(same.severity, c.severity, '严重度不能因为记忆而变');
  assert.ok(same.confidence < 0.3, '但可信度应该掉下来');
});

ok('标注"不是问题"的条目进 hidden，但仍在结果里', function () {
  const c = demoConflict();
  let mem = CC.memory.create();
  mem = CC.memory.recordAll(mem, {
    ctx: { docKey: 'A', workKey: '', typeKey: '' },
    fingerprint: CC.memory.fingerprint(c),
    exact: CC.memory.exactKey(c),
    verdict: 'not-error',
    title: c.title,
  });
  const view = CC.memory.apply(demoResult(), mem, { docKey: 'A' });
  assert.strictEqual(view.hidden.length, 1);
  assert.strictEqual(view.shown.length, 0);
  assert.strictEqual(view.conflicts.length, 1, '总数不变，只是折叠');
});

ok('撤销标注后条目回到可见', function () {
  const c = demoConflict();
  const ctx = { docKey: 'A', workKey: '', typeKey: '' };
  let mem = CC.memory.create();
  mem = CC.memory.recordAll(mem, {
    ctx: ctx, fingerprint: CC.memory.fingerprint(c), exact: CC.memory.exactKey(c),
    verdict: 'not-error', title: c.title,
  });
  mem = CC.memory.forget(mem, {
    ctx: ctx, fingerprint: CC.memory.fingerprint(c), exact: CC.memory.exactKey(c),
  });
  const view = CC.memory.apply(demoResult(), mem, ctx);
  assert.strictEqual(view.hidden.length, 0);
});

ok('记忆文件能导出再读回，坏条目被丢掉', function () {
  const c = demoConflict();
  let mem = CC.memory.create();
  mem = CC.memory.recordAll(mem, {
    ctx: { docKey: 'A', workKey: 'W', typeKey: '小说' },
    fingerprint: CC.memory.fingerprint(c), exact: CC.memory.exactKey(c),
    verdict: 'error', title: c.title,
  });
  const text = JSON.stringify(mem);
  const back = CC.memory.parse(text);
  assert.strictEqual(back.error, '');
  assert.strictEqual(back.mem.entries.length, mem.entries.length);

  const bad = CC.memory.parse('{"entries":[{"verdict":"乱写"},' + JSON.stringify(mem.entries[0]) + ']}');
  assert.strictEqual(bad.mem.entries.length, 1);
  assert.strictEqual(bad.dropped, 1);
});

ok('导出的记忆里不含任何密钥或原文', function () {
  const c = demoConflict();
  let mem = CC.memory.create();
  mem = CC.memory.recordAll(mem, {
    ctx: { docKey: 'A', workKey: 'W', typeKey: '小说' },
    fingerprint: CC.memory.fingerprint(c), exact: CC.memory.exactKey(c),
    verdict: 'error', title: c.title,
  });
  const text = JSON.stringify(mem);
  assert.strictEqual(/sk-|apiKey|Bearer/.test(text), false, '记忆里不该有凭据');
});

/* ---------------- 13. 人话：报告里不出现节点编号 ---------------- */

ok('HTML 报告正文不出现 n1/n2 这类节点编号', function () {
  const view = CC.memory.apply(demoResult(), CC.memory.create(), { docKey: 'x' });
  const html = CC.toHTML(view);
  const visible = html.replace(/<details class="tech">[\s\S]*?<\/details>/g, '');
  assert.strictEqual(/\bn[0-9]+\b/.test(visible), false, '正文里不该有节点编号');
});

ok('每条冲突都给出可信度与理由', function () {
  const view = CC.memory.apply(demoResult(), CC.memory.create(), { docKey: 'x' });
  view.conflicts.forEach(function (c) {
    assert.ok(typeof c.confidence === 'number', '缺可信度');
    assert.ok(['高', '中', '低'].indexOf(c.confidenceLabel) !== -1, '可信度档位不对');
    assert.ok(Array.isArray(c.confidenceReasons) && c.confidenceReasons.length, '缺可信度理由');
  });
});


/* ---------------- 14. 时间模型：故事时间 ≠ 叙事序位 ---------------- */

ok('日历是纯整数运算，闰年与跨月都对', function () {
  assert.strictEqual(CC.dateOfDay(CC.dayOfDate(2024, 2, 29)), '2024-02-29', '闰日');
  assert.strictEqual(CC.dateOfDay(CC.dayOfDate(2023, 2, 28) + 1), '2023-03-01', '跨月');
  assert.strictEqual(CC.dateOfDay(CC.dayOfDate(2026, 12, 31) + 1), '2027-01-01', '跨年');
  assert.strictEqual(CC.parseDate('2026-02-30'), null, '不存在的日期要拒绝');
  assert.strictEqual(CC.parseDate('2026-7-8'), CC.parseDate('2026-07-08'), '两种写法同一天');
});

ok('storyTime 四种写法都能解析', function () {
  function storyOf(extra) {
    const ir = demoIR();
    ir.doc.baseDate = '2026-01-01';
    ir.doc.endDate = '2026-12-31';
    ir.nodes[0].storyTime = extra;
    const idx = CC.normalize(ir);
    return idx.nodes[0].story;
  }
  assert.strictEqual(storyOf({ type: 'absolute', date: '2026-03-01' }).day, CC.parseDate('2026-03-01'));
  assert.deepStrictEqual(storyOf({ type: 'after', ref: 'n2' }), { type: 'after', ref: 'n2' });
  assert.deepStrictEqual(storyOf({ type: 'offset', ref: 'n2', days: 3 }), { type: 'offset', ref: 'n2', days: 3 });
  assert.deepStrictEqual(storyOf({ type: 'start' }), { type: 'start' });
});

ok('非法 storyTime 被忽略并留警告，不影响节点', function () {
  const ir = demoIR();
  ir.nodes[0].storyTime = { type: 'absolute', date: '2026-13-45' };
  ir.nodes[1].storyTime = '不是对象';
  const r = CC.run(ir);
  assert.strictEqual(r.warnings.filter(function (w) { return w.code === 'story_time_invalid'; }).length, 2);
  assert.strictEqual(r.stats.nodes, 2, '节点本身不能被丢');
});

ok('只有叙事序位、没有故事日期时，不做时间判定', function () {
  const ir = {
    ir: 'chain-ir/0.1',
    doc: { title: '倒叙', text: '那年冬天他到了南疆。\n可三个月前他才动身。' },
    terms: [{ id: 't1', name: '他', exclusive: [] }],
    nodes: [
      { id: 'n1', kind: 'event', quote: '那年冬天他到了南疆', ref: '到南疆', time: 3 },
      { id: 'n2', kind: 'event', quote: '可三个月前他才动身', ref: '动身', time: 1 },
    ],
    edges: [{ from: 'n2', to: 'n1', rel: 'before' }],
    rules: [],
  };
  const r = CC.run(ir);
  assert.strictEqual(r.conflicts.length, 0, '不该拿叙事序位当时间：' + JSON.stringify(r.conflicts.map(function (c) { return c.type; })));
  assert.ok(r.warnings.some(function (w) { return w.code === 'time_unresolved'; }), '应留下"跳过时间校验"的说明');
});

ok('有了故事日期，真正的先后矛盾才报', function () {
  const ir = {
    ir: 'chain-ir/0.1',
    doc: { title: '矛盾', text: '那年冬天他到了南疆。\n可三个月前他才动身。' },
    terms: [{ id: 't1', name: '他', exclusive: [] }],
    nodes: [
      { id: 'n1', kind: 'event', quote: '那年冬天他到了南疆', ref: '到南疆', storyTime: { type: 'absolute', date: '2027-01-15' } },
      { id: 'n2', kind: 'event', quote: '可三个月前他才动身', ref: '动身', storyTime: { type: 'offset', ref: 'n1', days: 30 } },
    ],
    edges: [{ from: 'n2', to: 'n1', rel: 'before' }],
    rules: [],
  };
  const r = CC.run(ir);
  const hit = r.conflicts.filter(function (c) { return c.type === 'time_order_conflict'; })[0];
  assert.ok(hit, '应该报先后矛盾');
  assert.strictEqual(hit.severity, 1);
  assert.strictEqual(/\b(20[0-9]{6}|2051[0-9])\b/.test(hit.detail + hit.title), false,
    '报告里不该出现内部天序号');
  assert.ok(/2027-01-15/.test(hit.detail), '应该用读者能懂的日期说话');
});

ok('故事时间成环报 time_cycle，不递归崩掉', function () {
  const ir = {
    ir: 'chain-ir/0.1',
    doc: { title: '环', text: '他在天亮前出发。\n可他是在抵达之后才出发的。' },
    terms: [{ id: 't1', name: '他', exclusive: [] }],
    nodes: [
      { id: 'n1', kind: 'event', quote: '他在天亮前出发', ref: '出发', storyTime: { type: 'after', ref: 'n2' } },
      { id: 'n2', kind: 'event', quote: '在抵达之后才出发', ref: '抵达', storyTime: { type: 'after', ref: 'n1' } },
    ],
    edges: [],
    rules: [],
  };
  const r = CC.run(ir);
  const hit = r.conflicts.filter(function (c) { return c.type === 'time_cycle'; })[0];
  assert.ok(hit, '应该报时间成环');
  assert.strictEqual(hit.severity, 1);
  assert.deepStrictEqual(hit.nodes.slice().sort(), ['n1', 'n2']);
});

ok('引用了不存在的事件时，storyTime 判为算不出，不报假冲突', function () {
  const ir = demoIR();
  ir.nodes[0].storyTime = { type: 'after', ref: 'n99' };
  ir.nodes[1].storyTime = { type: 'absolute', date: '2026-01-01' };
  const r = CC.run(ir);
  assert.strictEqual(r.conflicts.filter(function (c) { return /time_/.test(c.type); }).length, 0);
  assert.strictEqual(r.conflicts.filter(function (c) { return c.type === 'attr_conflict'; }).length, 1,
    '属性冲突不受影响');
});

/* ---------------- 收尾 ---------------- */

console.log('');
if (fail) {
  console.log('契约测试失败 ' + fail + ' 项，通过 ' + pass + ' 项');
  process.exit(1);
}
console.log('契约测试通过 ' + pass + ' 项');
