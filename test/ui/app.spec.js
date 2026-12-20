import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { TextDecoder, TextEncoder } from 'node:util';
import App from '../../web/src/App.vue';
import { state, LOG, log } from '../../web/src/store.js';
import { CASES, PROMPT, LAW_PROMPT } from '../../web/src/data.js';
import { CC } from '../../web/src/kernel.js';
import { loadMemory, runWith, ensureLawReady } from '../../web/src/lib/session.js';
import { readModules } from '../../web/src/lib/modules.js';
import { LAW_DISCLAIMER, LAW_LOW_CONFIDENCE, LAW_WHY_TITLE, LAW_HARD_RULE_TEXT, LAW_CLOSE_HINT } from '../../web/src/lib/lawText.js';
import {
  currentVersionCode, checkUpdate, setManifestUrl, getManifestUrl,
} from '../../web/src/lib/update.js';

if (typeof globalThis.TextDecoder === 'undefined') globalThis.TextDecoder = TextDecoder;
if (typeof globalThis.TextEncoder === 'undefined') globalThis.TextEncoder = TextEncoder;
if (typeof window !== 'undefined' && typeof window.TextDecoder === 'undefined') window.TextDecoder = TextDecoder;
if (typeof window !== 'undefined' && typeof window.TextEncoder === 'undefined') window.TextEncoder = TextEncoder;

const mounted = [];

function mountApp() {
  const w = mount(App);
  mounted.push(w);
  return w;
}

function fakeResponse(payload, status) {
  return Promise.resolve({
    ok: !status || status < 400,
    status: status || 200,
    text: () => Promise.resolve(typeof payload === 'string' ? payload : JSON.stringify(payload)),
    json: () => Promise.resolve(typeof payload === 'string' ? JSON.parse(payload) : payload),
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function flush(ms = 20) {
  await sleep(ms);
  await nextTick();
}

async function runCase(w, c, opts) {
  const o = opts || {};
  if (!o.keepCfg) {
    state.cfg.baseUrl = '';
    state.cfg.model = '';
    state.cfg.key = '';
    state.cfg.review = false;
  }
  await w.find('#text').setValue(c.text);
  await w.find('#ir').setValue(JSON.stringify(c.ir));
  await w.find('#run').trigger('click');
  await nextTick();
}

function setCfg(baseUrl, model, key, review) {
  state.cfg.baseUrl = baseUrl;
  state.cfg.model = model;
  state.cfg.key = key;
  state.cfg.review = !!review;
}

beforeEach(() => {
  vi.unstubAllGlobals();
  try { localStorage.clear(); } catch (e) { /* 忽略 */ }
  try { LOG.clear(); LOG.flush(); } catch (e) { /* 忽略 */ }
  state.view = 'check';
  state.checkTab = 'input';
  state.text = '';
  state.ir = '';
  state.reportHtml = '';
  state.reviewing = false;
  state.memText = '';
  state.logPath = '';
  state.toast.msg = '';
  state.toast.show = false;
  state.cfg.baseUrl = '';
  state.cfg.model = '';
  state.cfg.key = '';
  state.cfg.review = true;
  state.doc.docKey = '';
  state.doc.workKey = '';
  state.doc.typeKey = '';
  state.doc.baseDate = '';
  state.modules.law = false;
  state.lastMod = 'narrative';
  state.theme = 'auto';
  state.resolvedTheme = 'dark';
  state.nativeInfo = '';
  state.update.status = 'idle';
  state.update.message = '';
  state.update.result = null;
  state.update.checkedAt = 0;
  state.update.showBanner = false;
  state.update.manifestUrl = '';
  delete window.ChainBridge;
  if (typeof document !== 'undefined') document.documentElement.removeAttribute('data-theme');
  loadMemory();
});

afterEach(() => {
  while (mounted.length) {
    const w = mounted.pop();
    try { w.unmount(); } catch (e) { /* 忽略 */ }
  }
  vi.unstubAllGlobals();
  delete window.ChainBridge;
  if (typeof document !== 'undefined') document.body.innerHTML = '';
});

describe('界面迁移到 Vue 后的功能', () => {
  it('内核已注入页面', () => {
    expect(window.ChainKernel).toBeTruthy();
    expect(window.ChainKernel.VERSION).toBe(CC.VERSION);
  });

  it('底部三个 Tab：检查 / 设置 / 日志，可以切换', async () => {
    const w = mountApp();
    const tabs = w.findAll('.tabbar button');
    expect(tabs.length).toBe(3);
    expect(tabs.some((t) => t.text().includes('报告'))).toBe(false);
    await tabs[1].trigger('click');
    expect(state.view).toBe('settings');
    expect(w.findAll('.tabbar button')[1].classes()).toContain('active');
    await w.findAll('.tabbar button')[2].trigger('click');
    expect(state.view).toBe('log');
  });

  it('检查页里用「原文 / 结果」子 Tab 切换', async () => {
    const w = mountApp();
    expect(state.checkTab).toBe('input');
    expect(w.find('#checkTabInput').attributes('aria-selected')).toBe('true');
    await runCase(w, CASES[0]);
    expect(state.view).toBe('check');
    expect(state.checkTab).toBe('report');
    expect(w.find('#checkTabReport').classes()).toContain('active');
    expect(w.find('#out').exists()).toBe(true);
    await w.find('#checkTabInput').trigger('click');
    expect(state.checkTab).toBe('input');
    expect(w.find('#ir').exists()).toBe(true);
  });

  it('旧版停在「报告」Tab 时，升级后落到检查页的结果子 Tab', async () => {
    localStorage.setItem('chaincheck.tab.v1', 'report');
    localStorage.setItem('chaincheck.ai', JSON.stringify({
      baseUrl: 'https://example.test', model: 'test-model',
      key: 'sk-test-not-a-real-key-0000', review: false,
    }));
    mountApp();
    await flush(10);
    expect(state.view).toBe('check');
    expect(state.checkTab).toBe('report');
  });

  it('示例下拉里有全部语料', async () => {
    const w = mountApp();
    const opts = w.find('#samples').findAll('option');
    expect(opts.length).toBe(CASES.length + 1);
  });

  it('文档归属与记忆、IR 都在第一页，设置页不再放它们', async () => {
    const w = mountApp();
    for (const id of [
      'docName', 'workName', 'docType', 'baseDate', 'memStats',
      'memExport', 'memImport', 'memClear', 'ir', 'run', 'samples', 'copy', 'clear',
    ]) {
      expect(w.find('.view-check #' + id).exists()).toBe(true);
      expect(w.find('.view-settings #' + id).exists()).toBe(false);
    }
  });

  it('粘贴 IR 后能点出冲突卡片', async () => {
    const w = mountApp();
    const c = CASES[0];
    await runCase(w, c);
    const cards = w.element.querySelectorAll('#out .card');
    expect(cards.length).toBe(2);
    expect(cards[0].className).toContain('sev1');
    expect(w.find('#out').text()).toContain('硬矛盾');
  });

  it('统计条显示正确数量', async () => {
    const w = mountApp();
    await runCase(w, CASES[0]);
    const stats = Array.from(w.element.querySelectorAll('#out .stat b')).map((b) => b.textContent);
    expect(stats).toEqual(['2', '2', '0', '0']);
  });

  it('引文会显示行号', async () => {
    const w = mountApp();
    await runCase(w, CASES[0]);
    expect(/第\s*1\s*行/.test(w.find('#out').text())).toBe(true);
  });

  it('IR 写错时报错而不是白屏', async () => {
    const w = mountApp();
    await w.find('#ir').setValue('{ 不是 json }');
    await w.find('#run').trigger('click');
    await nextTick();
    expect(w.find('#out .err').exists()).toBe(true);
  });

  it('引文对不上原文时拒收节点', async () => {
    const w = mountApp();
    await w.find('#text').setValue('一句话。');
    await w.find('#ir').setValue(JSON.stringify({
      ir: 'chain-ir/0.1',
      terms: [{ id: 't1', name: '林昭' }],
      nodes: [{ id: 'n1', kind: 'attr', quote: '这句原文里没有', subject: 't1', predicate: '年龄', value: 1 }],
    }));
    await w.find('#run').trigger('click');
    await nextTick();
    expect(w.find('#out').text()).toContain('拒收');
  });

  it('载入示例会同时填好原文和 IR', async () => {
    const w = mountApp();
    await w.find('#samples').setValue('case-05');
    await nextTick();
    expect(state.text).toContain('血引');
    expect(JSON.parse(state.ir).nodes.length).toBe(2);
  });

  it('清空按钮重置界面', async () => {
    const w = mountApp();
    await runCase(w, CASES[0]);
    expect(state.reportHtml).not.toBe('');
    await w.find('#clear').trigger('click');
    await nextTick();
    expect(state.ir).toBe('');
    expect(state.reportHtml).toBe('');
  });

  it('服务商预设会填好地址和模型', async () => {
    const w = mountApp();
    await w.find('#provider').setValue('deepseek');
    await nextTick();
    expect(state.cfg.baseUrl).toBe('https://api.deepseek.com');
    expect(state.cfg.model).toBe('deepseek-flash');
  });

  it('设置能存进本地', async () => {
    const w = mountApp();
    await w.find('#provider').setValue('deepseek');
    await w.find('#apiKey').setValue('sk-test-123');
    await w.find('#saveCfg').trigger('click');
    const saved = JSON.parse(localStorage.getItem('chaincheck.ai'));
    expect(saved.key).toBe('sk-test-123');
    expect(saved.model).toBe('deepseek-flash');
  });

  it('主题有自动/日间/夜间三档', async () => {
    const w = mountApp();
    await w.find('#themeLight').trigger('click');
    await nextTick();
    expect(state.theme).toBe('light');
    expect(localStorage.getItem('chaincheck.theme.v1')).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    await w.find('#themeDark').trigger('click');
    await nextTick();
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    await w.find('#themeAuto').trigger('click');
    await nextTick();
    expect(localStorage.getItem('chaincheck.theme.v1')).toBe('auto');
    expect(['light', 'dark']).toContain(state.resolvedTheme);
  });

  it('AI 抽取：带提示词请求、解析 JSON、本地判定', async () => {
    const w = mountApp();
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', false);
    const c = CASES[0];
    let captured = null;
    const fetchMock = vi.fn((url, opts) => {
      captured = { url, opts };
      return fakeResponse({ choices: [{ message: { content: JSON.stringify(c.ir) } }] });
    });
    vi.stubGlobal('fetch', fetchMock);
    await w.find('#text').setValue(c.text);
    await w.find('#ai').trigger('click');
    await flush(80);
    expect(captured).toBeTruthy();
    expect(captured.url).toBe('https://api.deepseek.com/chat/completions');
    const body = JSON.parse(captured.opts.body);
    expect(body.model).toBe('deepseek-flash');
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toBe(PROMPT);
    expect(body.messages[1].content).toBe(c.text);
    expect(state.ir).toContain('"nodes"');
    expect(w.element.querySelectorAll('#out .card').length).toBeGreaterThan(0);
  });

  it('AI 返回 401 时给出可读错误', async () => {
    const w = mountApp();
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', false);
    vi.stubGlobal('fetch', vi.fn(() => fakeResponse('{"error":{"message":"bad key"}}', 401)));
    await w.find('#text').setValue('林昭今年二十六岁。');
    await w.find('#ai').trigger('click');
    await flush(60);
    expect(w.find('#out .err').text()).toContain('401');
  });

  it('模型返回非 JSON 时提示清楚', async () => {
    const w = mountApp();
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', false);
    vi.stubGlobal('fetch', vi.fn(() => fakeResponse({ choices: [{ message: { content: '不是 JSON 哦' } }] })));
    await w.find('#text').setValue('林昭今年二十六岁。');
    await w.find('#ai').trigger('click');
    await flush(60);
    expect(w.find('#out .err').text()).toContain('模型没有返回 JSON');
  });

  it('选择文件后原文被读入（.md 也能读）', async () => {
    const w = mountApp();
    const md = new File(['# 第一章\n\n林昭今年二十六岁。'], 'draft.md', { type: 'text/markdown' });
    const input = w.find('#file').element;
    Object.defineProperty(input, 'files', { value: [md], configurable: true });
    input.dispatchEvent(new Event('change'));
    await flush(80);
    expect(state.text).toContain('林昭今年二十六岁');
    expect(LOG.text([])).toContain('draft.md');
  });

  it('二进制文件会被拦住，不会污染原文框', async () => {
    const w = mountApp();
    state.text = '原有内容';
    const pdf = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0, 0, 0, 0xff, 0xd8])], 'x.pdf', { type: 'application/pdf' });
    const input = w.find('#file').element;
    Object.defineProperty(input, 'files', { value: [pdf], configurable: true });
    input.dispatchEvent(new Event('change'));
    await flush(80);
    expect(w.find('.view-check .err').text()).toContain('不是纯文本');
    expect(state.text).toBe('原有内容');
  });

  it('启动时会记下版本与 UA', async () => {
    const w = mountApp();
    await flush(10);
    const txt = LOG.text([]);
    expect(txt).toContain('启动 chaincheck');
    expect(txt).toContain(navigator.userAgent);
  });

  it('出错时写进日志，并在标题上标红计数', async () => {
    const w = mountApp();
    await w.find('#ir').setValue('{ not json }');
    await w.find('#run').trigger('click');
    await nextTick();
    expect(log.errors).toBeGreaterThan(0);
    await nextTick();
    const count = w.find('#logCount');
    expect(count.text()).toContain('错误');
    expect(count.classes()).toContain('log-count');
  });

  it('有原生桥时，分享走系统分享面板', async () => {
    const w = mountApp();
    const share = vi.fn();
    window.ChainBridge = { share, info: () => 'stub', takeCrash: () => '', saveFile: () => '' };
    await w.find('#logShare').trigger('click');
    expect(share).toHaveBeenCalled();
  });

  it('启动时能读出上次原生崩溃', async () => {
    window.ChainBridge = { info: () => 'stub', takeCrash: () => 'boom', share: () => {}, saveFile: () => '' };
    mountApp();
    await flush(10);
    expect(LOG.text([])).toContain('上次运行原生崩溃');
    expect(LOG.text([])).toContain('boom');
  });

  it('0 个节点不再报错，给中性说明', async () => {
    const w = mountApp();
    await w.find('#text').setValue('今天天气不错，云很白。');
    await w.find('#ir').setValue(JSON.stringify({ ir: 'chain-ir/0.1', terms: [], nodes: [] }));
    await w.find('#run').trigger('click');
    await nextTick();
    expect(w.element.querySelector('#out .err')).toBeNull();
    expect(w.element.querySelector('#out .notice')).toBeTruthy();
    expect(w.find('#out').text()).toContain('没有抽到可判定的内容');
  });

  it('Key 填成模型名时当场拦下，一次请求都不发', async () => {
    const w = mountApp();
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'deepseek-flash', false);
    const fetchMock = vi.fn(() => fakeResponse({}));
    vi.stubGlobal('fetch', fetchMock);
    await w.find('#text').setValue('林昭今年二十六岁。');
    await w.find('#ai').trigger('click');
    await flush(60);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.reportHtml).toContain('模型名');
  });

  it('一次失败只写一条 ERROR，并带上服务商看到的末尾 4 位', async () => {
    const w = mountApp();
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', false);
    vi.stubGlobal('fetch', vi.fn(() => fakeResponse('{"error":{"message":"bad key sk-****9f3a"}}', 401)));
    await w.find('#text').setValue('林昭今年二十六岁。');
    await w.find('#ai').trigger('click');
    await flush(60);
    const errs = LOG.items().filter((r) => r.level === 'error');
    expect(errs.length).toBe(1);
    expect(state.reportHtml).toContain('9f3a');
  });

  it('日志能导出成文件，带环境表头与完整请求内容，且不含明文 Key', async () => {
    const w = mountApp();
    let saved = null;
    window.ChainBridge = {
      info: () => 'stub', share: () => {}, takeCrash: () => '',
      saveFile: (name, text) => { saved = { name, text }; return '下载/' + name; },
    };
    await w.find('#baseUrl').setValue('https://api.deepseek.com');
    await w.find('#model').setValue('deepseek-flash');
    await w.find('#apiKey').setValue('sk-test-not-a-real-key-0000');
    await w.find('#saveCfg').trigger('click');
    state.cfg.review = false;
    vi.stubGlobal('fetch', vi.fn(() => fakeResponse({ choices: [{ message: { content: JSON.stringify(CASES[0].ir) } }] })));
    await w.find('#text').setValue('林昭今年二十六岁。他今年三十岁。');
    await w.find('#ai').trigger('click');
    await flush(100);
    await w.find('#logFile').trigger('click');
    expect(saved).toBeTruthy();
    expect(saved.text).toContain('=== 链检 ChainCheck 运行日志 ===');
    expect(saved.text).toContain('应用 chaincheck v' + CC.VERSION);
    expect(saved.text).toContain('本次请求的提示词（system）');
    expect(saved.text).toContain('本次请求的原文（user）');
    expect(saved.text).toContain('林昭今年二十六岁。他今年三十岁。');
    expect(saved.text).not.toContain('sk-test-not-a-real-key-0000');
    expect(w.find('#logPath').text()).toContain('已保存：下载/');
  });

  it('「测一下连接」能直接指出 401', async () => {
    const w = mountApp();
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', false);
    let called = null;
    vi.stubGlobal('fetch', (u) => { called = u; return fakeResponse('{"error":{"message":"bad key"}}', 401); });
    await w.find('#testCfg').trigger('click');
    await flush(60);
    expect(called).toContain('/chat/completions');
    expect(LOG.text([])).toContain('连接测试失败');
    expect(state.toast.msg).toContain('401');
  });

  it('判定日志写明 IR 来源', async () => {
    const w = mountApp();
    await w.find('#samples').setValue('case-02');
    await flush(10);
    expect(LOG.text([])).toContain('来源：样例 case-02');
  });

  it('没填完配置时是提示，不是错误，也不发请求', async () => {
    const w = mountApp();
    state.cfg.review = false;
    state.cfg.baseUrl = '';
    state.cfg.model = '';
    state.cfg.key = '';
    const fetchMock = vi.fn(() => fakeResponse({}));
    vi.stubGlobal('fetch', fetchMock);
    await w.find('#text').setValue('林昭今年二十六岁。');
    await w.find('#ai').trigger('click');
    await flush(60);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.reportHtml).toContain('notice');
    expect(state.reportHtml).toContain('还没配置 AI');
    expect(LOG.items().filter((r) => r.level === 'error').length).toBe(0);
  });

  it('AI 复核意见会并进卡片', async () => {
    const w = mountApp();
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', true);
    const c = CASES[0];
    let calls = 0;
    vi.stubGlobal('fetch', () => {
      calls += 1;
      /* 手动 #run 不会触发抽取请求，这里第一次也是唯一一次请求就是 AI 复核 */
      return fakeResponse({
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
    });
    await w.find('#text').setValue(c.text);
    await w.find('#ir').setValue(JSON.stringify(c.ir));
    await w.find('#run').trigger('click');
    await flush(150);
    const out = w.find('#out');
    expect(out.findAll('.card').length).toBeGreaterThan(0);
    expect(out.text()).toContain('AI 通读后认为不是问题');
    expect(out.text()).toContain('伏笔');
    expect(out.text()).toContain('可信度');
    expect(out.findAll('button[data-act]').length).toBeGreaterThan(0);
    expect(calls).toBe(1);
  });

  it('报告正文不出现节点编号，编号只在折叠的技术细节里', async () => {
    const w = mountApp();
    await runCase(w, CASES[0]);
    const html = w.find('#out').html().replace(/<details class="tech">[\s\S]*?<\/details>/g, '');
    expect(/\bn[0-9]+\b/.test(html)).toBe(false);
    expect(w.find('#out').findAll('details.tech').length).toBeGreaterThan(0);
  });

  it('点「不是问题」会把卡片收起来并写进记忆', async () => {
    const w = mountApp();
    await runCase(w, CASES[0]);
    const card = w.element.querySelector('#out .card');
    expect(card).toBeTruthy();
    const btn = card.querySelector('button[data-act="not-error"]');
    btn.click();
    await nextTick();
    expect(w.element.querySelector('.zone-hidden')).toBeTruthy();
    expect(w.element.querySelectorAll('.zone-hidden .card').length).toBeGreaterThan(0);
    const saved = JSON.parse(localStorage.getItem('chaincheck.memory.v1'));
    expect(saved.entries.length).toBeGreaterThan(0);
    expect(saved.entries.every((e) => e.verdict === 'not-error')).toBe(true);
  });

  it('同一部作品的另一章，同类问题直接被收起', async () => {
    const w = mountApp();
    await w.find('#docName').setValue('第一章');
    await w.find('#workName').setValue('测试作品');
    await w.find('#docType').setValue('小说');
    await w.find('#docName').trigger('change');
    const c = CASES[0];
    await runCase(w, c);
    const card = w.element.querySelector('#out .card');
    card.querySelector('button[data-act="not-error"]').click();
    await nextTick();

    await w.find('#docName').setValue('第七章');
    await w.find('#docName').trigger('change');
    await w.find('#run').trigger('click');
    await flush(30);
    expect(w.element.querySelectorAll('.zone-hidden .card').length).toBeGreaterThan(0);
  });

  it('「恢复显示」能撤销标注', async () => {
    const w = mountApp();
    await runCase(w, CASES[0]);
    w.element.querySelector('#out .card button[data-act="not-error"]').click();
    await nextTick();
    const hidden = w.element.querySelector('.zone-hidden .card');
    expect(hidden).toBeTruthy();
    hidden.querySelector('button[data-act="reset"]').click();
    await nextTick();
    expect(w.element.querySelectorAll('.zone-hidden .card').length).toBe(0);
  });

  it('记忆能导出成文件，且不含密钥', async () => {
    const w = mountApp();
    let saved = null;
    window.ChainBridge = {
      info: () => 'stub', share: () => {}, takeCrash: () => '',
      saveFile: (name, text) => { saved = { name, text }; return '下载/' + name; },
    };
    state.cfg.key = 'sk-test-not-a-real-key-0000';
    await runCase(w, CASES[0], { keepCfg: true });
    w.element.querySelector('#out .card button[data-act="not-error"]').click();
    await nextTick();
    await w.find('#memExport').trigger('click');
    expect(saved).toBeTruthy();
    expect(saved.text).not.toContain('sk-test-not-a-real-key-0000');
    const parsed = JSON.parse(saved.text);
    expect(parsed.entries.length).toBeGreaterThan(0);
  });

  it('更新检测：清单里 versionCode 更大时提示，能拉起系统浏览器', async () => {
    const w = mountApp();
    const open = vi.fn();
    window.ChainBridge = { open, info: () => 'stub', takeCrash: () => '', share: () => {}, saveFile: () => '' };
    const cur = currentVersionCode();
    expect(cur).toBeGreaterThan(0);
    const manifest = {
      versionCode: cur + 1,
      versionName: '9.9.9-test',
      url: 'https://example.test/chaincheck-9.9.9-test.apk',
      notes: '测试说明',
    };
    const fetchMock = vi.fn(() => fakeResponse(manifest));
    vi.stubGlobal('fetch', fetchMock);
    await w.find('#updateUrl').setValue('https://example.test/latest.json');
    await w.find('#saveUpdateUrl').trigger('click');
    expect(localStorage.getItem('chaincheck.update.url')).toBe('https://example.test/latest.json');
    await w.find('#checkUpdate').trigger('click');
    await flush(60);
    expect(state.update.status).toBe('new');
    expect(state.update.result.versionName).toBe('9.9.9-test');
    expect(state.update.showBanner).toBe(true);
    await nextTick();
    expect(w.find('#updateBanner').exists()).toBe(true);
    expect(w.text()).toContain('9.9.9-test');
    await w.find('#updateDownload').trigger('click');
    expect(open).toHaveBeenCalledWith('https://example.test/chaincheck-9.9.9-test.apk');
  });

  it('更新检测：版本号不大于本地时忽略，24 小时内自动查不重复', async () => {
    const w = mountApp();
    const cur = currentVersionCode();
    const fetchMock = vi.fn(() => fakeResponse({
      versionCode: cur, versionName: 'same', url: 'https://example.test/x.apk',
    }));
    vi.stubGlobal('fetch', fetchMock);
    setManifestUrl('https://example.test/latest.json');
    await checkUpdate({ auto: false });
    expect(state.update.status).toBe('latest');
    expect(state.update.showBanner).toBe(false);
    const before = fetchMock.mock.calls.length;
    await checkUpdate({ auto: true });
    expect(fetchMock.mock.calls.length).toBe(before);
    await checkUpdate({ auto: false });
    expect(fetchMock.mock.calls.length).toBe(before + 1);
  });

  it('更新检测：默认清单地址是 Cloudflare 上的 lastest.json', () => {
    expect(getManifestUrl()).toBe('https://thelogi-updates.pages.dev/lastest.json');
  });

  it('更新检测：网络失败只进日志', async () => {
    mountApp();
    setManifestUrl('https://example.test/latest.json');
    const fetchMock = vi.fn(() => Promise.reject(new Error('network down')));
    vi.stubGlobal('fetch', fetchMock);
    await checkUpdate({ auto: false });
    expect(fetchMock).toHaveBeenCalled();
    expect(state.update.status).toBe('error');
    expect(state.update.message).toContain('检查更新失败');
    expect(LOG.items().filter((r) => r.level === 'error').length).toBe(0);
  });
});

/* ---------- 1.0.4 法律条款模块（界面线） ----------
 * law 方言由 web/src/kernel.js 的 import '../../kernel/law.js' 注册，
 * law 扩展包由 web/src/kernel.js 的 import '../../packs/law.js' 挂上（见该文件注释）。
 * 二者在模块导入时各只发生一次（每个测试文件/worker 一次），
 * 所以这里不调用 CC.resetPacks()，也避免与它相互影响。
 */

function lawConflictIR() {
  /* 最小法律 IR：引用不存在的条款 → law:ref_missing（2 级）。 */
  return {
    ir: 'chain-law/0.1',
    doc: { title: '法律样本' },
    parties: [{ id: 'p1', name: '本平台', role: 'provider' }, { id: 'p2', name: '用户', role: 'user' }],
    clauses: [
      { id: 'a1', level: 1, number: '第一条', title: '引用', parent: null },
    ],
    terms: [{ id: 't1', name: '服务' }],
    nodes: [
      { id: 'n1', kind: 'definition', quote: '本协议所称“服务”，指本平台向用户提供的全部功能与内容',
        term: 't1', def: '本平台向用户提供的全部功能与内容', clause: 'a1', article: '1.1', basis: '1.1 定义句' },
      { id: 'n2', kind: 'ref', quote: '用户违反第 2.3 条规定的',
        subject: 'p2', cites: { raw: '第 2.3 条', clause: null, target: null, status: 'missing' },
        ref: '第 2.3 条', clause: 'a1', article: '1.1', basis: '1.1 引文——本文没有第 2.3 条' },
    ],
    edges: [],
    rules: [],
  };
}

const LAW_TEXT = '第一条 引用\n1.1 本协议所称“服务”，指本平台向用户提供的全部功能与内容。\n1.2 用户违反第 2.3 条规定的，本平台有权暂停服务。';

/* 法律 IR + 两条「在对方之前」的边成环 → 内核内置规则给出 1 级硬矛盾（before_cycle）。 */
const LAW_HARD_TEXT = '第一条 先后\n1.1 用户不得将服务用于任何非法用途。\n1.2 用户有权随时终止使用服务。';

function lawHardIR() {
  return {
    ir: 'chain-law/0.1',
    doc: { title: '法律硬矛盾样本' },
    parties: [{ id: 'p1', name: '本平台', role: 'provider' }, { id: 'p2', name: '用户', role: 'user' }],
    clauses: [{ id: 'a1', level: 1, number: '第一条', title: '先后', parent: null }],
    terms: [{ id: 't1', name: '服务' }],
    nodes: [
      { id: 'n1', kind: 'norm', quote: '用户不得将服务用于任何非法用途',
        subject: 'p2', modality: 'prohibition', action: '将服务用于非法用途',
        predicate: '禁止非法用途', clause: 'a1', article: '1.1', basis: '1.1 原文' },
      { id: 'n2', kind: 'norm', quote: '用户有权随时终止使用服务',
        subject: 'p2', modality: 'right', action: '终止使用服务',
        predicate: '终止服务', clause: 'a1', article: '1.2', basis: '1.2 原文' },
    ],
    edges: [
      { from: 'n1', to: 'n2', rel: 'before' },
      { from: 'n2', to: 'n1', rel: 'before' },
    ],
    rules: [],
  };
}

describe('1.0.4 法律条款模块（界面）', () => {
  it('设置页有默认折叠的「模块」面板，法律条款开关默认关闭并持久化', async () => {
    const w = mountApp();
    await flush(10);
    const panel = w.find('.view-settings #modulesPanel');
    expect(panel.exists()).toBe(true);
    /* 面板默认折叠（没有 open 属性）。 */
    expect(panel.attributes('open')).toBeUndefined();
    /* 面板位置：在「AI 设置」之后、「查看抽取提示词」之前。 */
    const panels = Array.from(w.element.querySelectorAll('.view-settings > details'));
    const summaries = panels.map((p) => (p.querySelector('summary') ? p.querySelector('summary').textContent : ''));
    const aiAt = summaries.findIndex((s) => s.indexOf('AI 设置') !== -1);
    const modAt = summaries.findIndex((s) => s.indexOf('模块') !== -1);
    const promptAt = summaries.findIndex((s) => s.indexOf('查看抽取提示词') !== -1);
    expect(aiAt).toBeGreaterThan(-1);
    expect(modAt).toBeGreaterThan(aiAt);
    expect(promptAt).toBeGreaterThan(modAt);
    /* 开关 id 与默认关闭。 */
    const sw = w.find('.view-settings #modulelaw');
    expect(sw.exists()).toBe(true);
    expect(sw.element.checked).toBe(false);
    expect(state.modules.law).toBe(false);
    expect(readModules().law).toBe(false);
    /* 说明：只查形式一致性、不判断效力、不提供法律意见。 */
    const hint = w.find('.view-settings #moduleHint_law').text();
    expect(hint).toContain('形式一致性');
    expect(hint).toContain('不判断法律效力');
    expect(hint).toContain('法律意见');
  });

  it('模块开关持久化到 chaincheck.modules.v1，重启后恢复', async () => {
    const w = mountApp();
    await flush(10);
    await w.find('.view-settings #modulelaw').setValue(true);
    expect(state.modules.law).toBe(true);
    const saved = JSON.parse(localStorage.getItem('chaincheck.modules.v1'));
    expect(saved.law).toBe(true);
    /* 不改 chaincheck.ai 的结构。 */
    expect(localStorage.getItem('chaincheck.ai')).toBeNull();
    /* 模拟重启：重置内存状态再 boot 回来。 */
    state.modules.law = false;
    localStorage.setItem('chaincheck.modules.v1', JSON.stringify({ law: true }));
    mountApp();
    await flush(10);
    expect(state.modules.law).toBe(true);
  });

  it('文档类型下拉有「法律条款」一项', async () => {
    const w = mountApp();
    const opts = w.find('#docType').findAll('option').map((o) => o.element.value);
    expect(opts).toContain('法律条款');
    const labels = w.find('#docType').findAll('option').map((o) => o.text());
    expect(labels).toContain('法律条款');
  });

  it('法律入口随模块开关显示/隐藏：模块关闭时不出现，开启后默认折叠', async () => {
    const w = mountApp();
    await flush(10);
    expect(state.modules.law).toBe(false);
    expect(w.find('#lawModePanel').exists()).toBe(false);
    expect(w.find('#lawMode').exists()).toBe(false);
    expect(w.find('#lawSendNotice').exists()).toBe(false);

    await w.find('.view-settings #modulelaw').setValue(true);
    await nextTick();
    expect(w.find('#lawModePanel').exists()).toBe(true);
    expect(w.find('#lawModePanel').attributes('open')).toBeUndefined();
    expect(w.find('#lawMode').exists()).toBe(true);
    expect(w.find('#lawMode').element.checked).toBe(false);
    /* 启用法律模式后，检查页出现「原文会发给所配置 AI 服务商」的常驻提示。 */
    await w.find('#lawMode').setValue(true);
    await nextTick();
    const notice = w.find('#lawSendNotice');
    expect(notice.exists()).toBe(true);
    expect(notice.text()).toContain('发送给你在设置里配置的 AI 服务商');
  });

  it('模块开启 + 勾选法律模式时，AI 抽取用法律版提示词', async () => {
    const w = mountApp();
    await flush(10);
    await w.find('.view-settings #modulelaw').setValue(true);
    await nextTick();
    await w.find('#lawMode').setValue(true);
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', false);
    let captured = null;
    vi.stubGlobal('fetch', vi.fn((url, opts) => {
      captured = { url, opts };
      return fakeResponse({ choices: [{ message: { content: JSON.stringify(lawConflictIR()) } }] });
    }));
    await w.find('#text').setValue(LAW_TEXT);
    await w.find('#ai').trigger('click');
    await flush(80);
    expect(captured).toBeTruthy();
    const body = JSON.parse(captured.opts.body);
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toBe(LAW_PROMPT);
    expect(body.messages[0].content).not.toBe(PROMPT);
    expect(body.messages[1].content).toBe(LAW_TEXT);
  });

  it('「文档类型=法律条款」也走法律模式（模块开启时）', async () => {
    const w = mountApp();
    await flush(10);
    await w.find('.view-settings #modulelaw').setValue(true);
    await nextTick();
    await w.find('#docType').setValue('法律条款');
    await nextTick();
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', false);
    let captured = null;
    vi.stubGlobal('fetch', vi.fn((url, opts) => {
      captured = { url, opts };
      return fakeResponse({ choices: [{ message: { content: JSON.stringify(lawConflictIR()) } }] });
    }));
    await w.find('#text').setValue(LAW_TEXT);
    await w.find('#ai').trigger('click');
    await flush(80);
    const body = JSON.parse(captured.opts.body);
    expect(body.messages[0].content).toBe(LAW_PROMPT);
  });

  it('普通叙事路径不变：模块关闭时仍用叙事提示词，即使文档类型选了法律条款', async () => {
    const w = mountApp();
    await flush(10);
    await w.find('#docType').setValue('法律条款');
    await nextTick();
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', false);
    let captured = null;
    vi.stubGlobal('fetch', vi.fn((url, opts) => {
      captured = { url, opts };
      return fakeResponse({ choices: [{ message: { content: JSON.stringify(CASES[0].ir) } }] });
    }));
    await w.find('#text').setValue(CASES[0].text);
    await w.find('#ai').trigger('click');
    await flush(80);
    const body = JSON.parse(captured.opts.body);
    expect(body.messages[0].content).toBe(PROMPT);
  });

  it('法律模式结果：固定免责声明 + 「法律条款」来源徽章，普通结果没有免责声明', async () => {
    const w = mountApp();
    await flush(10);
    await w.find('.view-settings #modulelaw').setValue(true);
    await nextTick();
    await w.find('#docType').setValue('法律条款');
    await nextTick();
    await w.find('#text').setValue(LAW_TEXT);
    await w.find('#ir').setValue(JSON.stringify(lawConflictIR()));
    await w.find('#run').trigger('click');
    await flush(20);
    const out = w.find('#out');
    expect(out.text()).toContain(LAW_DISCLAIMER);
    /* 冲突卡片有「法律条款」来源徽章。 */
    expect(out.findAll('.card .src').some((s) => s.text().includes('法律条款'))).toBe(true);
    /* 普通叙事结果不含免责声明。 */
    state.modules.law = false;
    await runCase(w, CASES[0]);
    expect(w.find('#out').text()).not.toContain(LAW_DISCLAIMER);
    expect(w.find('#out').text()).not.toContain('法律条款');
  });

  it('低可信度（2 级）法律卡片下面有可展开的「为什么可信度低 · 检查器的依据」', async () => {
    const w = mountApp();
    await flush(10);
    await w.find('#text').setValue(LAW_TEXT);
    await w.find('#ir').setValue(JSON.stringify(lawConflictIR()));
    await w.find('#run').trigger('click');
    await flush(20);
    const out = w.find('#out');
    const cards = out.findAll('.card');
    expect(cards.length).toBeGreaterThan(0);
    const why = out.find('.card .law-why');
    expect(why.exists()).toBe(true);
    expect(why.element.tagName.toLowerCase()).toBe('details');
    /* 默认收起。 */
    expect(why.attributes('open')).toBeUndefined();
    expect(why.find('summary').text()).toBe(LAW_WHY_TITLE);
    const body = why.text();
    expect(body).toContain(LAW_LOW_CONFIDENCE);
    expect(body).toContain('plugin:law/crossref');
    expect(body).toContain('引用的条款编号在本文的条款编号里找不到');
    expect(body).toContain('原文依据');
    expect(body).toContain('关闭方式');
    /* 7 个 law:* type 的固定说明都在映射表里。 */
    const { LAW_CHECKER_TEXT } = await import('../../web/src/lib/lawText.js');
    expect(Object.keys(LAW_CHECKER_TEXT).length).toBe(7);
  });

  it('法律方言与扩展包在界面内核里已就位（跑 CC.run 前会校验）', () => {
    expect(CC.dialectIds()).toContain('chain-law/0.1');
    /* law 包只挂一次（重复挂 CC.use 会抛 PACK_INVALID）。 */
    expect(CC.packs().filter((p) => p.id === 'law').length).toBe(1);
    expect(ensureLawReady()).toBe(true);
    /* 法律 IR 直接走 runWith 能跑出 2 级 law:* 冲突。 */
    state.text = LAW_TEXT;
    state.cfg.review = false;
    const res = runWith(lawConflictIR(), '测试');
    const hit = res.conflicts.filter((c) => c.type === 'law:ref_missing');
    expect(hit.length).toBe(1);
    expect(hit[0].severity).toBe(2);
    expect(hit[0].source).toBe('plugin:law/crossref');
    expect(res.ir).toBe('chain-law/0.1');
  });

  it('底部仍是三个 Tab，检查页仍是「原文 / 结果」两个子 Tab（法律模式不新开 Tab）', async () => {
    const w = mountApp();
    await flush(10);
    expect(w.findAll('.tabbar button').length).toBe(3);
    expect(w.findAll('.subtabs button').length).toBe(2);
    /* 法律模式开启后也一样：不新开 Tab、不新增子 Tab。 */
    await w.find('.view-settings #modulelaw').setValue(true);
    await nextTick();
    expect(w.findAll('.tabbar button').length).toBe(3);
    expect(w.findAll('.subtabs button').length).toBe(2);
  });

  it('模块关闭时，法律模式入口隐藏，AI 也不会走法律提示词', async () => {
    const w = mountApp();
    await flush(10);
    await w.find('.view-settings #modulelaw').setValue(false);
    await nextTick();
    expect(w.find('#lawModePanel').exists()).toBe(false);
    setCfg('https://api.deepseek.com', 'deepseek-flash', 'sk-test-not-a-real-key-0000', false);
    let captured = null;
    vi.stubGlobal('fetch', vi.fn((url, opts) => {
      captured = { url, opts };
      return fakeResponse({ choices: [{ message: { content: JSON.stringify(CASES[0].ir) } }] });
    }));
    await w.find('#text').setValue(CASES[0].text);
    await w.find('#ai').trigger('click');
    await flush(80);
    expect(JSON.parse(captured.opts.body).messages[0].content).toBe(PROMPT);
  });

  it('法律模式下 1 级硬矛盾（内核内置规则）也有可展开说明，口径是「硬矛盾」，不套用低可信度口径', async () => {
    const w = mountApp();
    await flush(10);
    await w.find('#docType').setValue('法律条款');
    await nextTick();
    await w.find('#text').setValue(LAW_HARD_TEXT);
    await w.find('#ir').setValue(JSON.stringify(lawHardIR()));
    await w.find('#run').trigger('click');
    await flush(20);
    const out = w.find('#out');
    /* 硬矛盾卡片（1 级）在 #out 里，且带可展开的通用说明。 */
    const hard = out.findAll('.card.sev1');
    expect(hard.length).toBe(1);
    expect(hard[0].text()).toContain('硬矛盾');
    const why = hard[0].find('.law-why');
    expect(why.exists()).toBe(true);
    expect(why.attributes('open')).toBeUndefined();
    const body = why.text();
    expect(body).toContain(LAW_HARD_RULE_TEXT);
    expect(body).not.toContain(LAW_LOW_CONFIDENCE);
    expect(body).toContain('原文依据');
    expect(body).toContain('关闭方式');
    /* 报告仍带固定免责声明。 */
    expect(out.text()).toContain(LAW_DISCLAIMER);
  });

  it('关闭方式只写设置页开关（文案与实际入口一致，报告里没有关闭按钮）', async () => {
    const w = mountApp();
    await flush(10);
    await w.find('#text').setValue(LAW_TEXT);
    await w.find('#ir').setValue(JSON.stringify(lawConflictIR()));
    await w.find('#run').trigger('click');
    await flush(20);
    /* 稳定文案：只提设置页开关，不承诺报告里有按钮。 */
    expect(LAW_CLOSE_HINT).toContain('设置页');
    expect(LAW_CLOSE_HINT).toContain('模块');
    expect(LAW_CLOSE_HINT).not.toContain('报告');
    /* 报告里不能出现「关掉本模块」「关闭法律模块」之类的报告内关闭入口。 */
    const outText = w.find('#out').text();
    expect(outText).not.toContain('关掉本模块');
    const btns = w.find('#out').findAll('button');
    expect(btns.some((b) => b.text().includes('关闭法律模块') || b.text().includes('关掉本模块'))).toBe(false);
  });

  it('日志导出说明补上「可能含原文片段，分享前注意」，不再只说不含 Key', async () => {
    const w = mountApp();
    await flush(10);
    const logHint = w.find('.view-log #logPath').text();
    expect(logHint).toContain('原文片段');
    expect(logHint).toContain('分享前注意');
    /* 导出的日志头部也带同样的提醒（通过 ChainBridge.saveFile 拿到完整文本）。 */
    let saved = null;
    window.ChainBridge = {
      info: () => 'stub', share: () => {}, takeCrash: () => '',
      saveFile: (name, text) => { saved = { name, text }; return '下载/' + name; },
    };
    await w.find('.view-log #logFile').trigger('click');
    await flush(10);
    expect(saved).toBeTruthy();
    expect(saved.text).toContain('原文片段');
    expect(saved.text).toContain('分享前注意');
  });
});
