import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { TextDecoder, TextEncoder } from 'node:util';
import App from '../../web/src/App.vue';
import { state, LOG, log } from '../../web/src/store.js';
import { CASES, PROMPT } from '../../web/src/data.js';
import { CC } from '../../web/src/kernel.js';
import { loadMemory } from '../../web/src/lib/session.js';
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
