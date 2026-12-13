#!/usr/bin/env node
/*
 * chaincheck CLI
 *   node cli.js <file.json>            检查一个 IR（或带 text 的用例）
 *   node cli.js --eval [corpus.json]   跑标注语料，算精确率/召回率
 *   node cli.js <file.json> --json     机器可读输出
 *   node cli.js <file.json> --smt      输出 SMT-LIB（给 z3 交叉验证）
 */
'use strict';

const fs = require('fs');
const path = require('path');
const CC = require('./kernel');

function loadJSON(file) {
  const abs = path.resolve(file);
  let raw;
  try {
    raw = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    throw new Error('读不到文件：' + file);
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error('JSON 解析失败：' + file + ' — ' + e.message);
  }
}

/* 用例文件（含 text）和裸 IR 文件都接受。 */
function toIR(data) {
  if (data && data.ir && data.nodes) return data;
  if (data && data.ir && data.ir.ir) {
    const ir = data.ir;
    if (typeof data.text === 'string') ir.doc = Object.assign({}, ir.doc, { text: data.text });
    return ir;
  }
  throw new Error('文件里没有可识别的 IR（需要顶层 nodes 或 {ir, text}）');
}

function runEval(file, gate) {
  const cases = loadJSON(file);
  if (!Array.isArray(cases)) throw new Error('语料必须是数组');
  const ev = CC.evaluate(cases);
  console.log(CC.formatEval(ev));
  if (gate && ev.fp + ev.fn > 0) {
    console.log('\n门禁未通过：存在误报或漏报。');
    process.exitCode = 1;
  }
  return ev;
}

function main(argv) {
  const args = argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log(fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8').split('\n').slice(0, 40).join('\n'));
    return;
  }

  const flags = new Set(args.filter((a) => a.startsWith('--')));
  // --case <id>：从语料里挑一篇单独跑
  let caseId = null;
  const ci = args.indexOf('--case');
  if (ci !== -1 && args[ci + 1]) {
    caseId = args[ci + 1];
    args.splice(ci, 2);
  }
  const files = args.filter((a) => !a.startsWith('--'));

  if (flags.has('--eval')) {
    runEval(files[0] || path.join(__dirname, 'test', 'corpus.json'), !flags.has('--no-gate'));
    return;
  }

  if (!files.length) throw new Error('缺少输入文件');

  const data = loadJSON(files[0]);
  const picked = caseId && Array.isArray(data)
    ? data.filter((c) => c.id === caseId)[0]
    : data;
  if (caseId && !picked) throw new Error('语料里没有 ' + caseId);

  const result = CC.run(toIR(picked));

  if (flags.has('--smt')) {
    process.stdout.write(CC.toSMT(result.index, { core: flags.has('--core') }));
    return;
  }
  if (flags.has('--json')) {
    process.stdout.write(JSON.stringify(CC.toJSON(result), null, 2) + '\n');
    return;
  }
  console.log(CC.toText(result));
}

try {
  main(process.argv);
} catch (e) {
  console.error('错误：' + e.message);
  process.exit(1);
}
