#!/usr/bin/env node
/*
 * 把前端资源与内核打出来，两种形态：
 *
 *   dist/chaincheck.html  单文件版：浏览器直接打开、可以整份发给别人
 *   dist/app/             分文件版：APK 用，HTML / CSS / JS 各自一个文件
 *
 * 前端只认 Result，内核只认 IR；这个脚本是唯一把它们拼在一起的地方。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const DIST = path.join(ROOT, 'dist');
const WEB = path.join(DIST, 'app');

/* 内核的拼接顺序很重要：api 要先于 report（渲染器注册依赖它）。
 * law.js 注册 chain-law/0.1 方言；packs/law.js 是法律检查器扩展包（1.0.4），
 * 浏览器端不经过 module.exports，它会自己 CC.use(PACK)（见 ir/law/SPEC.md）。 */
const KERNEL = ['core.js', 'check.js', 'smt.js', 'api.js', 'memory.js', 'adjudicate.js', 'report.js', 'law.js']
  .map(function (f) { return '/* ---- kernel/' + f + ' ---- */\n' + fs.readFileSync(path.join(ROOT, 'kernel', f), 'utf8'); })
  .join('\n');

const LAW_PACK = (function () {
  var p = path.join(ROOT, 'packs', 'law.js');
  if (!fs.existsSync(p)) return '';
  return '\n/* ---- packs/law.js ---- */\n' + fs.readFileSync(p, 'utf8');
})();

const read = function (p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); };

const tpl = read('ui/app.html');
const css = read('ui/app.css');
const poly = read('ui/polyfill.js');
const appjs = read('ui/app.js');

const corpus = read('test/corpus.json').trim();
const prompt = JSON.stringify(read('ir/prompt.md'));
const data = '/* 语料与抽取提示词：构建时注入 */\nvar CASES = ' + corpus + ';\nvar PROMPT = ' + prompt + ';\n';

const PARTS = {
  '<link rel="stylesheet" href="app.css">': ['style', css],
  '<script src="polyfill.js"></script>': ['script', poly],
  '<script src="kernel.js"></script>': ['script', KERNEL + LAW_PACK],
  '<script src="data.js"></script>': ['script', data],
  '<script src="app.js"></script>': ['script', appjs],
};

/* ---------- 1. 单文件版 ---------- */
let single = tpl;
Object.keys(PARTS).forEach(function (tag) {
  if (single.indexOf(tag) === -1) throw new Error('模板里找不到占位：' + tag);
  const kind = PARTS[tag][0];
  const body = PARTS[tag][1];
  single = single.split(tag).join(kind === 'style' ? '<style>\n' + body + '\n</style>' : '<script>\n' + body + '\n</script>');
});
fs.mkdirSync(DIST, { recursive: true });
fs.writeFileSync(path.join(DIST, 'chaincheck.html'), single);

/* ---------- 2. 分文件版（APK） ---------- */
fs.rmSync(WEB, { recursive: true, force: true });
fs.mkdirSync(WEB, { recursive: true });
const files = {
  'app.html': tpl,
  'app.css': css,
  'polyfill.js': poly,
  'kernel.js': KERNEL + LAW_PACK,
  'data.js': data,
  'app.js': appjs,
};
Object.keys(files).forEach(function (name) {
  fs.writeFileSync(path.join(WEB, name), files[name]);
});

const kb = function (s) { return (Buffer.byteLength(s, 'utf8') / 1024).toFixed(1); };
console.log('dist/chaincheck.html  ' + kb(single) + ' KB（单文件）');
console.log('dist/app/             ' + Object.keys(files).length + ' 个文件，共 ' +
  kb(Object.keys(files).map(function (k) { return files[k]; }).join('')) + ' KB（分文件）');
