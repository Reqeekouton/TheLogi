#!/usr/bin/env node
/*
 * 端到端：把 dist/chaincheck.html 当成真实页面加载，模拟手指操作。
 * 验证的是"打开能用"，不是内核逻辑。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('child_process');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'dist', 'chaincheck.html');
const CASES = require('./corpus.json');

const build = spawnSync(process.execPath, [path.join(ROOT, 'build.js')], { encoding: 'utf8' });
assert.strictEqual(build.status, 0, '构建失败：' + build.stderr);

const html = fs.readFileSync(FILE, 'utf8');
const dom = new JSDOM(html, {
  runScripts: 'dangerously',
  url: 'https://app.local/chaincheck.html',
  pretendToBeVisual: true,
});

const { window } = dom;
const doc = window.document;
const $ = (id) => doc.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0;
function ok(name, fn) {
  fn();
  pass += 1;
  console.log('✓ ' + name);
}
async function okAsync(name, fn) {
  await fn();
  pass += 1;
  console.log('✓ ' + name);
}

function fakeResponse(payload, status) {
  return Promise.resolve({
    ok: !status || status < 400,
    status: status || 200,
    text: () => Promise.resolve(typeof payload === 'string' ? payload : JSON.stringify(payload)),
  });
}

async function main() {
  ok('内核已注入页面', () => {
    assert.ok(window.ChainKernel, 'window.ChainKernel 不存在');
    assert.strictEqual(window.ChainKernel.VERSION, '1.0.0-alpha');
  });

  ok('示例下拉里有全部语料', () => {
    assert.strictEqual($('samples').options.length, CASES.length + 1);
  });

  ok('粘贴 IR 后能点出冲突卡片', () => {
    const c = CASES[0];
    $('text').value = c.text;
    $('ir').value = JSON.stringify(c.ir);
    $('run').click();
    const cards = doc.querySelectorAll('#out .card');
    assert.strictEqual(cards.length, 2, '应有 2 张卡片，实际 ' + cards.length);
    assert.ok(cards[0].className.indexOf('sev1') !== -1, '第一张应为硬矛盾');
    assert.ok($('out').textContent.indexOf('硬矛盾') !== -1);
  });

  ok('统计条显示正确数量', () => {
    const stats = Array.from(doc.querySelectorAll('#out .stat b')).map((b) => b.textContent);
    assert.deepStrictEqual(stats, ['2', '2', '0', '0']);
  });

  ok('引文会显示行号', () => {
    assert.ok(/第\s*1\s*行/.test($('out').textContent), '没找到"第1行"');
  });

  ok('IR 写错时报错而不是白屏', () => {
    $('ir').value = '{ 不是 json }';
    $('run').click();
    assert.ok(doc.querySelector('#out .err'), '应出现错误提示');
  });

  ok('引文对不上原文时拒收节点', () => {
    $('text').value = '一句话。';
    $('ir').value = JSON.stringify({
      ir: 'chain-ir/0.1',
      terms: [{ id: 't1', name: '林昭' }],
      nodes: [{ id: 'n1', kind: 'attr', quote: '这句原文里没有', subject: 't1', predicate: '年龄', value: 1 }],
    });
    $('run').click();
    assert.ok($('out').textContent.indexOf('拒收') !== -1, '应提示拒收');
  });

  ok('载入示例会同时填好原文和 IR', () => {
    const sel = $('samples');
    sel.value = 'case-05';
    sel.dispatchEvent(new window.Event('change'));
    assert.ok($('text').value.indexOf('血引') !== -1, '原文没填上');
    assert.strictEqual(JSON.parse($('ir').value).nodes.length, 2, 'IR 没填上');
  });

  ok('清空按钮重置界面', () => {
    $('clear').click();
    assert.strictEqual($('ir').value, '');
    assert.strictEqual($('out').innerHTML, '');
  });

  ok('服务商预设会填好地址和模型', () => {
    const sel = $('provider');
    sel.value = 'deepseek';
    sel.dispatchEvent(new window.Event('change'));
    assert.strictEqual($('baseUrl').value, 'https://api.deepseek.com/v1');
    assert.strictEqual($('model').value, 'deepseek-flash');
  });

  ok('设置能存进本地', () => {
    $('apiKey').value = 'sk-test-123';
    $('saveCfg').click();
    const saved = JSON.parse(window.localStorage.getItem('chaincheck.ai'));
    assert.strictEqual(saved.key, 'sk-test-123');
    assert.strictEqual(saved.model, 'deepseek-flash');
  });

  await okAsync('AI 抽取：带提示词请求、解析 JSON、本地判定', async () => {
    const calls = [];
    window.fetch = (url, opts) => {
      calls.push({ url, opts });
      const ir = CASES[0].ir;
      return fakeResponse({ choices: [{ message: { content: '```json\n' + JSON.stringify(ir) + '\n```' } }] });
    };

    $('text').value = CASES[0].text;
    $('ai').click();
    assert.ok($('out').textContent.indexOf('抽取中') !== -1, '应显示等待提示');
    await sleep(60);

    const captured = calls[0];
    assert.ok(captured, '没有发出请求');
    assert.strictEqual(captured.url, 'https://api.deepseek.com/v1/chat/completions');
    assert.strictEqual(captured.opts.headers.Authorization, 'Bearer sk-test-123');
    const body = JSON.parse(captured.opts.body);
    assert.strictEqual(body.model, 'deepseek-flash');
    assert.ok(body.messages[0].content.indexOf('约束抽取器') !== -1, 'system 里应该是抽取提示词');
    assert.strictEqual(body.messages[1].content, CASES[0].text, 'user 里应该是原文');
    assert.strictEqual(body.temperature, 0);

    assert.strictEqual(doc.querySelectorAll('#out .card').length, 2,
      '应渲染出 2 张卡片；实际输出开头：' + $('out').textContent.slice(0, 160));
    assert.ok($('ir').value.indexOf('chain-ir/0.1') !== -1, 'IR 应回填到输入框');

    await sleep(80);
    assert.ok(calls.length >= 2, '抽完之后应该还有一次 AI 复核请求');
    assert.ok(JSON.parse(calls[1].opts.body).messages[0].content.indexOf('候选问题') !== -1,
      '第二次请求应该是复核（带候选问题）');
  });

  await okAsync('AI 返回 401 时给出可读错误', async () => {
    window.fetch = () => fakeResponse('{"error":{"message":"Invalid API key"}}', 401);
    $('text').value = CASES[0].text;
    $('ai').click();
    await sleep(60);
    const err = doc.querySelector('#out .err');
    assert.ok(err, '应显示错误');
    assert.ok(err.textContent.indexOf('401') !== -1, '错误里应包含状态码');
    assert.strictEqual($('ai').disabled, false, '按钮应恢复可点');
  });

  await okAsync('模型返回非 JSON 时提示清楚', async () => {
    window.fetch = () => fakeResponse({ choices: [{ message: { content: '抱歉，我无法完成。' } }] });
    $('text').value = '一段文字';
    $('ai').click();
    await sleep(60);
    assert.ok(doc.querySelector('#out .err').textContent.indexOf('没有返回 JSON') !== -1);
  });

  await okAsync('选择文件后原文被读入', async () => {
    const file = new window.File(['第一行原文\n第二行原文'], 'a.txt', { type: 'text/plain' });
    Object.defineProperty($('file'), 'files', { value: [file], configurable: true });
    $('file').dispatchEvent(new window.Event('change'));
    await sleep(60);
    assert.strictEqual($('text').value, '第一行原文\n第二行原文');
    assert.strictEqual($('count').textContent, '11 字');
  });

  ok('启动时会记下版本与 UA', () => {
    const log = $('logView').textContent;
    assert.ok(log.indexOf('启动 chaincheck v' + window.ChainKernel.VERSION) !== -1, '缺启动记录');
    assert.ok(log.indexOf('浏览器') !== -1, '缺 UA 记录');
  });

  await okAsync('出错时写进日志，并在标题上标红计数', async () => {
    $('logClear').click();
    assert.strictEqual($('logView').textContent, '（还没有日志）');
    $('ir').value = '{ 坏掉的 json';
    $('run').click();
    const log = $('logView').textContent;
    assert.ok(log.indexOf('JSON 解析失败') !== -1, '错误没进日志');
    assert.ok($('logCount').textContent.indexOf('错误') !== -1, '计数没标出来');
    assert.ok($('logCount').className.indexOf('log-count') !== -1, '样式没生效');
  });

  await okAsync('有原生桥时，分享走系统分享面板', async () => {
    let shared = null;
    window.ChainBridge = { info: () => 'stub', share: (t) => { shared = t; }, takeCrash: () => '' };
    $('logShare').click();
    assert.ok(shared && shared.indexOf('JSON 解析失败') !== -1, '没把日志交给原生分享');
  });

  await okAsync('启动时能读出上次原生崩溃', async () => {
    const dom2 = new JSDOM(html, {
      runScripts: 'dangerously',
      url: 'https://app.local/',
      beforeParse(w) {
        w.ChainBridge = {
          info: () => 'stub',
          share: () => {},
          takeCrash: () => 'java.lang.RuntimeException: boom at MainActivity.onCreate',
        };
      },
    });
    await new Promise((r) => setTimeout(r, 40));
    const log = dom2.window.document.getElementById('logView').textContent;
    assert.ok(log.indexOf('上次运行原生崩溃') !== -1, '没显示崩溃记录');
    assert.ok(log.indexOf('boom') !== -1, '崩溃内容没带出来');
    dom2.window.close();
  });

  await okAsync('.md 文件能被读入（不再被选择器挡掉）', async () => {
    const md = new window.File(['# 第一章\n\n林昭今年二十六岁。'], 'draft.md', { type: 'text/markdown' });
    Object.defineProperty($('file'), 'files', { value: [md], configurable: true });
    $('file').dispatchEvent(new window.Event('change'));
    await sleep(220);   /* 普通日志攒 150ms 才画，等它落屏 */
    assert.ok($('text').value.indexOf('林昭今年二十六岁') !== -1, '.md 内容没读进来');
    assert.ok($('logView').textContent.indexOf('draft.md') !== -1, '日志里没有文件名');
  });

  await okAsync('二进制文件会被拦住，不会污染原文框', async () => {
    $('text').value = '原有内容';
    const pdf = new window.File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 0, 0, 0xff, 0xd8])], 'x.pdf', { type: 'application/pdf' });
    Object.defineProperty($('file'), 'files', { value: [pdf], configurable: true });
    $('file').dispatchEvent(new window.Event('change'));
    await sleep(60);
    assert.ok(doc.querySelector('#out .err').textContent.indexOf('不是纯文本') !== -1, '没提示');
    assert.strictEqual($('text').value, '原有内容', '原文不该被覆盖');
  });

  /* ---------- 0.4.1：朋友测出来的那几个问题 ---------- */

  ok('0 个节点不再报错，给中性说明', () => {
    $('text').value = '今天天气不错，云很白。';
    $('ir').value = JSON.stringify({ ir: 'chain-ir/0.1', terms: [], nodes: [] });
    $('run').click();
    assert.strictEqual(doc.querySelector('#out .err'), null, '不该出红块');
    assert.ok(doc.querySelector('#out .notice'), '应出中性说明');
    assert.ok($('out').textContent.indexOf('没有抽到可判定的内容') !== -1);
  });

  await okAsync('Key 填成模型名时当场拦下，一次请求都不发', async () => {
    let called = false;
    window.fetch = () => { called = true; return fakeResponse({}, 200); };
    $('model').value = 'deepseek-flash';
    $('apiKey').value = 'deepseek-flash';
    $('text').value = '林昭今年二十六岁，是青崖宗的弟子。';
    $('ai').click();
    await sleep(40);
    assert.strictEqual(called, false, '不该发出请求');
    const err = doc.querySelector('#out .err');
    assert.ok(err, '应显示错误');
    assert.ok(err.textContent.indexOf('模型名') !== -1, '应点名"这一栏是模型名"');
    assert.ok($('keyFp').textContent.indexOf('⚠') !== -1, 'Key 指纹行应标红');
  });

  await okAsync('一次失败只写一条 ERROR，并带上服务商看到的末尾 4 位', async () => {
    $('logClear').click();
    $('model').value = 'deepseek-flash';
    $('apiKey').value = 'sk-0123456789abcdef0123456789abcdef';
    window.fetch = () => fakeResponse(
      '{"error":{"message":"Authentication Fails, Your api key: ****lash is invalid"}}', 401);
    $('text').value = '林昭今年二十六岁。他今年三十岁。';
    $('ai').click();
    await sleep(80);
    const log = $('logView').textContent;
    const errs = (log.match(/ERROR /g) || []).length;
    assert.strictEqual(errs, 1, '应只有 1 条 ERROR，实际 ' + errs);
    assert.ok(log.indexOf('末尾是 lash') !== -1, '没把服务商回显的末 4 位带出来');
  });

  await okAsync('日志能导出成文件，带环境表头与完整请求内容，且不含明文 Key', async () => {
    let saved = null;
    window.ChainBridge = {
      info: () => 'Android 15 (API 35) · 应用 0.4.1',
      share: () => {},
      takeCrash: () => '',
      saveFile: (name, text) => { saved = { name, text }; return '下载/' + name; },
    };
    $('logFile').click();
    assert.ok(saved, '没调用原生保存');
    assert.ok(/^chaincheck-\d{8}-\d{6}\.log$/.test(saved.name), '文件名不对：' + saved.name);
    assert.ok(saved.text.indexOf('=== 链检 ChainCheck 运行日志 ===') !== -1, '缺表头');
    assert.ok(saved.text.indexOf('应用 chaincheck v' + window.ChainKernel.VERSION) !== -1, '表头缺版本');
    assert.ok(saved.text.indexOf('本次请求的提示词（system）') !== -1, '日志里没有提示词全文');
    assert.ok(saved.text.indexOf('林昭今年二十六岁。他今年三十岁。') !== -1, '日志里没有原文全文');
    assert.ok(saved.text.indexOf('本次请求的原文（user）') !== -1, '日志里没有原文标题');
    assert.ok(saved.text.indexOf('sk-0123456789abcdef0123456789abcdef') === -1, '日志里不该有完整 Key');
    assert.ok($('logPath').textContent.indexOf('已保存：下载/') !== -1, '没告诉用户存哪了');
  });

  await okAsync('「测一下连接」能直接指出 401', async () => {
    $('logClear').click();
    let url = null;
    window.fetch = (u) => { url = u; return fakeResponse('{"error":{"message":"bad key"}}', 401); };
    $('testCfg').click();
    await sleep(60);
    assert.ok(url && url.indexOf('/chat/completions') !== -1, '没发出测试请求');
    assert.ok($('logView').textContent.indexOf('连接测试失败') !== -1, '日志里没有测试结果');
    assert.strictEqual($('testCfg').disabled, false, '按钮应恢复');
  });

  await okAsync('判定日志写明 IR 来源', async () => {
    $('logClear').click();
    const sel = $('samples');
    sel.value = 'case-02';
    sel.dispatchEvent(new window.Event('change'));
    await sleep(220);
    assert.ok($('logView').textContent.indexOf('来源：样例 case-02') !== -1, '日志里没写来源');
  });

  await okAsync('没填完配置时是提示，不是错误，也不发请求', async () => {
    $('logClear').click();
    $('useReview').checked = false;   /* 先关掉复核，免得上一轮的异步请求串进来 */
    await sleep(40);
    $('baseUrl').value = '';
    $('apiKey').value = '';
    $('text').value = '林昭今年二十六岁。';
    let called = false;
    window.fetch = () => { called = true; return fakeResponse({}, 200); };
    $('ai').click();
    await sleep(220);
    assert.strictEqual(called, false, '不该发请求');
    assert.ok(doc.querySelector('#out .notice'), '应是中性提示');
    assert.strictEqual(doc.querySelector('#out .err'), null, '不该出红块');
    assert.ok($('logView').textContent.indexOf('缺') !== -1, '应说清缺哪一项');
    assert.strictEqual(($('logView').textContent.match(/ERROR /g) || []).length, 0, '不该记 ERROR');
  });

  /* ---------- 0.5：AI 复核、人话报告、标注与记忆 ---------- */

  await okAsync('AI 复核意见会并进卡片', async () => {
    $('logClear').click();
    $('useReview').checked = true;
    $('baseUrl').value = 'https://api.deepseek.com/v1';
    $('model').value = 'deepseek-flash';
    $('apiKey').value = 'sk-0123456789abcdef0123456789abcdef';
    $('saveCfg').click();
    window.localStorage.removeItem('chaincheck.memory.v1');

    const c = CASES[0];
    $('text').value = c.text;
    $('ir').value = JSON.stringify(c.ir);
    window.fetch = () => fakeResponse({
      choices: [{
        message: {
          content: JSON.stringify({
            review: 'chaincheck-review/1',
            verdicts: [{ id: 'c01', verdict: 'disagree', why: '这是第一章埋的伏笔，后文会兑现' }],
            findings: [],
          }),
        },
      }],
    });
    $('run').click();
    await sleep(150);

    const cards = doc.querySelectorAll('#out .card');
    assert.ok(cards.length >= 2, '应有冲突卡片');
    assert.ok($('out').textContent.indexOf('AI 通读后认为不是问题') !== -1, '应显示 AI 意见');
    assert.ok($('out').textContent.indexOf('伏笔') !== -1, 'AI 的理由应显示出来');
    assert.ok($('out').textContent.indexOf('可信度') !== -1, '每张卡片要给出可信度');
    assert.ok(cards[0].querySelectorAll('button[data-act]').length >= 3, '卡片要有标注按钮');
  });

  ok('报告正文不出现节点编号，编号只在折叠的技术细节里', () => {
    const html = $('out').innerHTML.replace(/<details class="tech">[\s\S]*?<\/details>/g, '');
    assert.strictEqual(/\bn[0-9]+\b/.test(html), false, '正文里出现了节点编号');
    assert.ok($('out').querySelectorAll('details.tech').length >= 1, '技术细节应该保留在折叠区');
  });

  ok('点「不是问题」会把卡片收起来并写进记忆', () => {
    const card = doc.querySelector('#out .card');
    assert.ok(card, '没有卡片');
    const btn = card.querySelector('button[data-act="not-error"]');
    btn.click();
    assert.ok(doc.querySelector('.zone-hidden'), '应出现"放起来"的分区');
    assert.ok(doc.querySelectorAll('.zone-hidden .card').length >= 1, '被收起的那条要在折叠区里');
    const saved = JSON.parse(window.localStorage.getItem('chaincheck.memory.v1'));
    assert.ok(saved.entries.length >= 1, '记忆没写进本地');
    assert.ok(saved.entries.every((e) => e.verdict === 'not-error'));
  });

  await okAsync('同一部作品的另一章，同类问题直接被收起', async () => {
    $('docName').value = '第一章';
    $('workName').value = '测试作品';
    $('docType').value = '小说';
    $('docName').dispatchEvent(new window.Event('change'));

    const c = CASES[0];
    $('text').value = c.text;
    $('ir').value = JSON.stringify(c.ir);
    $('run').click();
    await sleep(120);
    const card = doc.querySelector('#out .card');
    assert.ok(card, '应渲染出卡片');
    card.querySelector('button[data-act="not-error"]').click();

    $('docName').value = '第七章';
    $('docName').dispatchEvent(new window.Event('change'));
    $('run').click();
    await sleep(120);

    assert.ok(doc.querySelectorAll('.zone-hidden .card').length >= 1,
      '换到第七章后，同一部作品的同类问题应已被收起');
  });

  ok('「恢复显示」能撤销标注', () => {
    const hiddenCard = doc.querySelector('.zone-hidden .card');
    assert.ok(hiddenCard, '没有可撤销的条目');
    hiddenCard.querySelector('button[data-act="reset"]').click();
    assert.ok(doc.querySelectorAll('.zone-hidden .card').length === 0, '撤销后不该还有收起项');
  });

  ok('记忆能导出成文件，且不含密钥', () => {
    let saved = null;
    window.ChainBridge = {
      info: () => 'stub', share: () => {}, takeCrash: () => '',
      saveFile: (name, text) => { saved = { name, text }; return '下载/' + name; },
    };
    $('docName').dispatchEvent(new window.Event('change'));
    $('memExport').click();
    assert.ok(saved, '没调用原生保存');
    assert.ok(/^chaincheck-memory-\d{8}-\d{4}\.json$/.test(saved.name), '文件名不对：' + saved.name);
    const j = JSON.parse(saved.text);
    assert.ok(Array.isArray(j.entries), '导出的不是记忆结构');
    assert.strictEqual(/sk-0123456789/.test(saved.text), false, '记忆文件里不该有密钥');
  });

  console.log('\n页面端到端通过 ' + pass + ' 项');
  window.close();
}

main().catch((e) => {
  console.error('\n✗ ' + (e && e.message));
  process.exit(1);
});
