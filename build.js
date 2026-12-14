#!/usr/bin/env node
/*
 * 把内核 + 语料 + 提示词打进一个单文件 HTML。
 * 产物无需服务器、无需联网，安卓浏览器直接打开即可。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const KERNEL = ['core.js', 'check.js', 'smt.js', 'api.js', 'memory.js', 'adjudicate.js', 'report.js']
  .map(function (f) { return fs.readFileSync(path.join(ROOT, 'kernel', f), 'utf8'); })
  .join('\n');

const template = fs.readFileSync(path.join(ROOT, 'ui', 'app.html'), 'utf8');
const corpus = fs.readFileSync(path.join(ROOT, 'test', 'corpus.json'), 'utf8').trim();
const prompt = JSON.stringify(fs.readFileSync(path.join(ROOT, 'ir', 'prompt.md'), 'utf8'));

const data = 'CASES = ' + corpus + ';\n  PROMPT = ' + prompt + ';';

const html = template
  .split('/*__KERNEL__*/').join(KERNEL)
  .split('/*__DATA__*/').join(data);

const distDir = path.join(ROOT, 'dist');
fs.mkdirSync(distDir, { recursive: true });
const target = path.join(distDir, 'chaincheck.html');
fs.writeFileSync(target, html);

const kb = (Buffer.byteLength(html, 'utf8') / 1024).toFixed(1);
console.log('已生成 ' + path.relative(ROOT, target) + '（' + kb + ' KB）');
