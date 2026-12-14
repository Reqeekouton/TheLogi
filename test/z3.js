#!/usr/bin/env node
/*
 * 交叉验证：内核判定 vs SMT 求解器。
 *
 * 对应关系（这是 alpha 的核心不变式）：
 *   内核报出硬矛盾  ⇔  SMT-LIB 不可满足（unsat）
 *   只有弱不一致/干净 ⇔ 可满足（sat）
 *
 * 弱不一致（非互斥属性漂移、术语漂移、同一时点分先后）不进硬约束层，
 * 所以它们必须保持 sat —— 否则说明内核把"提醒"当成了"矛盾"。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const CC = require('../kernel');
const cases = require('./corpus.json');

const HARD = new Set(['attr_conflict', 'before_cycle', 'time_order_conflict', 'time_cycle', 'rule_violation']);

function hasZ3() {
  const r = spawnSync('z3', ['-version'], { encoding: 'utf8' });
  return r.status === 0 ? null : '未找到 z3，跳过交叉验证（apt install z3 后重跑）';
}

const missing = hasZ3();
if (missing) {
  console.log(missing);
  process.exit(0);
}

let bad = 0;
const tmp = path.join(os.tmpdir(), 'chaincheck-verify.smt2');

cases.forEach(function (c) {
  const ir = JSON.parse(JSON.stringify(c.ir));
  ir.doc = Object.assign({}, ir.doc, { text: c.text });
  const result = CC.run(ir);

  fs.writeFileSync(tmp, CC.toSMT(result.index));
  const out = spawnSync('z3', ['-smt2', tmp], { encoding: 'utf8' });
  const verdict = (out.stdout || '').trim().split('\n')[0];

  /* 不变量是「内核报 1 级 ⇔ SMT 不可满足」，所以期望值取内核自己的判定。 */
  const wantHard = result.stats.bySeverity[1] > 0;
  const want = wantHard ? 'unsat' : 'sat';
  const corpusSays = (c.expected || []).some(function (e) { return HARD.has(e.type); });
  if (corpusSays !== wantHard) {
    console.log('  注意：' + c.id + ' 语料期望与内核判定不一致（语料该更新了）');
  }
  const ok = verdict === want;
  if (!ok) bad += 1;

  console.log(
    (ok ? '✓ ' : '✗ ') + c.id + '  内核硬矛盾 ' + result.stats.bySeverity[1] +
    ' 处  z3=' + verdict + '  期望=' + want
  );
});

console.log(bad ? '\n有 ' + bad + ' 篇内核与 z3 不一致' : '\n内核与 z3 全部一致');
process.exitCode = bad ? 1 : 0;
