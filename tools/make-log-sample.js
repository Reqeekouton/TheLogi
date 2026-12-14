#!/usr/bin/env node
/* 用 jsdom 跑一遍真实页面，导出一份日志样例，给人看新格式长什么样。 */
'use strict';

const fs = require('fs');
const path = require('path');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = require('path').join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'dist/chaincheck.html'), 'utf8');
const CASES = require(path.join(ROOT, 'test/corpus.json'));
const CASE = CASES[0];

const vc = new VirtualConsole();
const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'file:///android_asset/app.html',
  pretendToBeVisual: true,
  virtualConsole: vc,
});
const w = dom.window;
const d = w.document;
const $ = (id) => d.getElementById(id);

let saved = null;
w.ChainBridge = {
  info: () => 'Android 15 (API 35) · 应用 0.4.1',
  share: () => {},
  takeCrash: () => '',
  saveFile: (name, text) => { saved = { name, text }; return '下载/' + name; },
};

let step = 0;
function fakeResponse(payload, status) {
  return Promise.resolve({
    ok: !status || status < 400,
    status: status || 200,
    text: () => Promise.resolve(typeof payload === 'string' ? payload : JSON.stringify(payload)),
  });
}

w.fetch = () => {
  step += 1;
  if (step === 1) {
    return fakeResponse('{"error":{"message":"Authentication Fails, Your api key: ****lash is invalid"},"type":"authentication_error"}', 401);
  }
  return fakeResponse({
    id: 'demo-1',
    choices: [{ finish_reason: 'stop', message: { content: '```json\n' + JSON.stringify(CASE.ir) + '\n```' } }],
    usage: { prompt_tokens: 1204, completion_tokens: 386, total_tokens: 1590 },
  });
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  await sleep(50);

  /* 1. 先演示一次「Key 填成模型名」，不发请求 */
  $('model').value = 'deepseek-flash';
  $('apiKey').value = 'deepseek-flash';
  $('text').value = CASE.text;
  $('saveCfg').click();
  $('ai').click();
  await sleep(60);

  /* 2. 改对 Key，来一次真实的 401 */
  $('model').value = 'deepseek-flash';
  $('apiKey').value = 'sk-demo0123456789abcdef0123456789ab';
  $('ai').click();
  await sleep(80);

  /* 3. 再来一次成功的抽取 */
  $('ai').click();
  await sleep(120);

  /* 4. 导出 */
  $('logFile').click();
  const out = '/sdcard/Download/DSH-Go/日志样例-0.4.1.log';
  fs.writeFileSync(out, saved.text, 'utf8');
  console.log('样例文件：' + out);
  console.log('大小 ' + Buffer.byteLength(saved.text, 'utf8') + ' 字节 · 文件内 ' + saved.text.split('\n').length + ' 行');
  w.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
