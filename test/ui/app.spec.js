import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import { TextDecoder, TextEncoder } from 'node:util';
import App from '../../web/src/App.vue';
import { state, LOG, log } from '../../web/src/store.js';
import { CASES, PROMPT, LAW_PROMPT } from '../../web/src/data.js';
import { CC } from '../../web/src/kernel.js';
import { loadMemory, runWith, ensureLawReady, flushTexts } from '../../web/src/lib/session.js';
import { readModules } from '../../web/src/lib/modules.js';
import { LAW_DISCLAIMER, LAW_LOW_CONFIDENCE, LAW_WHY_TITLE, LAW_HARD_RULE_TEXT, LAW_CLOSE_HINT } from '../../web/src/lib/lawText.js';
import {
  currentVersionCode, checkUpdate, setManifestUrl, getManifestUrl,
  setUpdatePrefs, getUpdatePrefs, UPDATE_FREQS,
} from '../../web/src/lib/update.js';
import { parseUpdateNotes } from '../../web/src/lib/updateNotes.js';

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

/* 测试辅助：去设置页 / 高级设置页 / 模块页（交互改版后控件在不同页面）。 */
async function goView(w, id) {
  state.view = id;
  await nextTick();
}
async function openAdvanced(w) {
  await goView(w, 'advanced');
}
/* 打开模块页并切换法律条款开关（带确认弹层）。 */
async function toggleLawModule(w, on) {
  await goView(w, 'modules');
  const sw = w.find('.view-modules #moduleSwitch_law');
  await sw.trigger('click');
  await nextTick();
  const ok = w.find('.sheet-card button.primary');
  if (ok.exists()) await ok.trigger('click');
  await nextTick();
  expect(state.modules.law).toBe(!!on);
}

async function runCase(w, c, opts) {
  const o = opts || {};
  if (!o.keepCfg) {
    state.cfg.baseUrl = '';
    state.cfg.model = '';
    state.cfg.key = '';
    state.cfg.review = false;
  }
  state.view = 'check';
  state.checkTab = 'input';
  await nextTick();
  await w.find('#text').setValue(c.text);
  await goView(w, 'advanced');
  await w.find('#ir').setValue(JSON.stringify(c.ir));
  await w.find('#run').trigger('click');
  await nextTick();
  await goView(w, 'check');
  state.checkTab = 'report';
  state.reportHtml = '';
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
  /* 1.0.6：测试里默认打开开发者模式（写进存储，boot 的 loadCfg 也会读它），
   * 老的调试控件断言（#ir / #run / #samples）保持可用。 */
  state.devMode = true;
  try { localStorage.setItem('chaincheck.dev.v1', '1'); } catch (e) { /* 忽略 */ }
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
  state.update.showDialog = false;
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

  it('底部两个 Tab（检查 / 设置）+ 中间加号：可以切换，加号回检查首页', async () => {
    const w = mountApp();
    const nav = w.find('.tabbar');
    const tabBtns = nav.findAll('button').filter((b) => !b.classes().includes('tab-fab'));
    expect(tabBtns.length).toBe(2);
    expect(tabBtns.some((t) => t.text().includes('反馈'))).toBe(false);
    await tabBtns[1].trigger('click');
    expect(state.view).toBe('settings');
    expect(nav.findAll('button')[1].classes()).toContain('active');
    /* 中间加号：回到检查首页 */
    const fab = w.find('.tabbar .tab-fab');
    expect(fab.exists()).toBe(true);
    expect(nav.classes()).not.toContain('on-check');
    state.checkTab = 'report';
    await fab.trigger('click');
    expect(state.view).toBe('check');
    expect(state.checkTab).toBe('input');
    expect(nav.classes()).toContain('on-check');
  });

  it('输入防抖：原文输入 300ms 后保存，立即 flush 也能落盘', async () => {
    const w = mountApp();
    state.view = 'check';
    state.checkTab = 'input';
    await nextTick();
    await w.find('#text').setValue('防抖测试文本');
    await nextTick();
    /* 刚输入完还没到 300ms，不立刻写（减少每按键写盘）；flushTexts 立即写。 */
    flushTexts();
    expect(localStorage.getItem('chaincheck.text')).toBe('防抖测试文本');
    await w.find('#text').setValue('第二次输入');
    await sleep(380);
    expect(localStorage.getItem('chaincheck.text')).toBe('第二次输入');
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
    expect(w.find('#moreEntry').exists()).toBe(true);
    await goView(w, 'advanced');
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
    await goView(w, 'advanced');
    const opts = w.find('#samples').findAll('option');
    expect(opts.length).toBe(CASES.length + 1);
  });

  it('文档归属与记忆、IR 在「更多功能 → 高级设置」里，设置页不再放它们', async () => {
    const w = mountApp();
    await goView(w, 'advanced');
    /* 记忆与开发者选项里的控件直接存在；文档归属字段默认收起（点「填写/选择」才出输入框）。 */
    for (const id of ['memStats', 'memExport', 'memImport', 'memClear', 'ir', 'run', 'samples', 'copy', 'clear']) {
      expect(w.find('.view-adv #' + id).exists()).toBe(true);
    }
    for (const id of ['docName', 'workName', 'baseDate']) {
      expect(w.find('.view-adv #' + id).exists()).toBe(false);
      expect(w.find('.view-settings #' + id).exists()).toBe(false);
    }
    /* 1.0.6：文档类型从高级设置移到检查页原文框上方。 */
    expect(w.find('.view-adv #docType').exists()).toBe(false);
    expect(w.find('.view-settings #docType').exists()).toBe(false);
    const edits = w.findAll('.view-adv button.ghost-btn');
    expect(edits.some((b) => b.text().includes('填写'))).toBe(true);
    await edits.find((b) => b.text().includes('填写')).trigger('click');
    await nextTick();
    expect(w.find('.view-adv #docName').exists() || w.find('.view-adv #workName').exists()).toBe(true);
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
    expect(stats).toEqual(['2', '0', '0']);
  });

  it('引文会显示行号', async () => {
    const w = mountApp();
    await runCase(w, CASES[0]);
    expect(/第\s*1\s*行/.test(w.find('#out').text())).toBe(true);
  });

  it('IR 写错时报错而不是白屏', async () => {
    const w = mountApp();
    await goView(w, 'advanced');
    await w.find('#ir').setValue('{ 不是 json }');
    await w.find('#run').trigger('click');
    await nextTick();
    expect(w.find('#out .err').exists()).toBe(true);
  });

  it('引文对不上原文时拒收节点', async () => {
    const w = mountApp();
    await w.find('#text').setValue('一句话。');
    await goView(w, 'advanced');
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
    await goView(w, 'advanced');
    await w.find('#samples').setValue('case-05');
    await nextTick();
    expect(state.text).toContain('血引');
    expect(JSON.parse(state.ir).nodes.length).toBe(2);
  });

  it('清空按钮重置界面', async () => {
    const w = mountApp();
    await runCase(w, CASES[0]);
    expect(state.reportView).not.toBeNull();
    await goView(w, 'advanced');
    await w.find('#clear').trigger('click');
    await nextTick();
    expect(state.ir).toBe('');
    expect(state.reportHtml).toBe('');
    expect(state.reportView).toBeNull();
  });

  it('服务商预设会填好地址和模型', async () => {
    const w = mountApp();
    await goView(w, 'settings');
    await w.find('#provider').setValue('deepseek');
    await nextTick();
    expect(state.cfg.baseUrl).toBe('https://api.deepseek.com');
    expect(state.cfg.model).toBe('deepseek-flash');
  });

  it('设置能存进本地', async () => {
    const w = mountApp();
    await goView(w, 'settings');
    await w.find('#provider').setValue('deepseek');
    await w.find('#apiKey').setValue('sk-test-123');
    await w.find('#saveCfg').trigger('click');
    const saved = JSON.parse(localStorage.getItem('chaincheck.ai'));
    expect(saved.key).toBe('sk-test-123');
    expect(saved.model).toBe('deepseek-flash');
  });

  it('主题有自动/日间/夜间三档', async () => {
    const w = mountApp();
    await goView(w, 'settings');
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
    await goView(w, 'advanced');
    await w.find('#ir').setValue('{ not json }');
    await w.find('#run').trigger('click');
    await nextTick();
    expect(log.errors).toBeGreaterThan(0);
    await goView(w, 'settings');
    await w.find('#logsRow').trigger('click');
    await nextTick();
    const count = w.find('#logCount');
    expect(count.text()).toContain('错误');
    expect(count.classes()).toContain('log-count');
  });

  it('有原生桥时，分享走系统分享面板', async () => {
    const w = mountApp();
    const share = vi.fn();
    window.ChainBridge = { share, info: () => 'stub', takeCrash: () => '', saveFile: () => '' };
    await goView(w, 'settings');
    await w.find('#logsRow').trigger('click');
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
    await goView(w, 'advanced');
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
    await goView(w, 'settings');
    await w.find('#baseUrl').setValue('https://api.deepseek.com');
    await w.find('#model').setValue('deepseek-flash');
    await w.find('#apiKey').setValue('sk-test-not-a-real-key-0000');
    await w.find('#saveCfg').trigger('click');
    state.cfg.review = false;
    await goView(w, 'check');
    vi.stubGlobal('fetch', vi.fn(() => fakeResponse({ choices: [{ message: { content: JSON.stringify(CASES[0].ir) } }] })));
    await w.find('#text').setValue('林昭今年二十六岁。他今年三十岁。');
    await w.find('#ai').trigger('click');
    await flush(100);
    await goView(w, 'settings');
    await w.find('#logsRow').trigger('click');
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
    await goView(w, 'settings');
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
    await goView(w, 'advanced');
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
    await goView(w, 'advanced');
    await w.find('#ir').setValue(JSON.stringify(c.ir));
    await w.find('#run').trigger('click');
    await flush(150);
    await goView(w, 'check');
    state.checkTab = 'report';
    await nextTick();
    const out = w.find('#out');
    expect(out.findAll('.card').length).toBeGreaterThan(0);
    expect(out.text()).toContain('AI 通读后认为这条可能不是问题');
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
    expect(w.find('#out').text()).toContain('已按你的标注放起来');
    expect(w.element.querySelectorAll('.zone-hidden .card').length).toBeGreaterThan(0);
    const saved = JSON.parse(localStorage.getItem('chaincheck.memory.v1'));
    expect(saved.entries.length).toBeGreaterThan(0);
    expect(saved.entries.every((e) => e.verdict === 'not-error')).toBe(true);
  });

  it('同一部作品的另一章，同类问题直接被收起', async () => {
    const w = mountApp();
    await goView(w, 'advanced');
    /* 文档字段默认收起：逐个点「填写 / 选择」展开后再填。 */
    for (let i = 0; i < 8; i += 1) {
      const btn = w.findAll('.view-adv button.ghost-btn').find((b) => b.text().includes('填写') || b.text().includes('选择'));
      if (!btn) break;
      await btn.trigger('click');
      await nextTick();
    }
    /* setValue 会触发 change → onDocChange 收起字段；先填文档名、作品，再单独展开文档类型。 */
    if (w.find('#docName').exists()) await w.find('#docName').setValue('第一章');
    if (w.find('#workName').exists()) await w.find('#workName').setValue('测试作品');
    /* 1.0.6：文档类型在检查页。 */
    await goView(w, 'check');
    if (w.find('#docType').exists()) await w.find('#docType').setValue('小说');
    await goView(w, 'advanced');
    await nextTick();
    const c = CASES[0];
    state.text = c.text;
    state.ir = JSON.stringify(c.ir);
    state.view = 'advanced';
    await nextTick();
    await w.find('#run').trigger('click');
    await goView(w, 'check');
    state.checkTab = 'report';
    await nextTick();
    const card = w.element.querySelector('#out .card');
    card.querySelector('button[data-act="not-error"]').click();
    await nextTick();

    state.doc.docKey = '第七章';
    state.view = 'advanced';
    await nextTick();
    await w.find('#run').trigger('click');
    state.view = 'check'; state.checkTab = 'report';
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
    await goView(w, 'advanced');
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
    await goView(w, 'settings');
    /* 设置页「更新」行：点击打开弹框并检查更新。 */
    await w.find('#updateRow').trigger('click');
    await flush(60);
    expect(w.find('#updateSheet').exists()).toBe(true);
    expect(state.update.status).toBe('new');
    expect(state.update.result.versionName).toBe('9.9.9-test');
    expect(state.update.showDialog).toBe(true);
    await nextTick();
    /* 应用级更新弹窗：现在下载 / 稍后下载 / 跳过本次更新。 */
    expect(w.find('#updateDialog').exists()).toBe(true);
    await w.find('#updateNow').trigger('click');
    expect(open).toHaveBeenCalledWith('https://example.test/chaincheck-9.9.9-test.apk');
    /* 关掉更新弹层，检查页仍有更新横幅与入口。 */
    await w.find('#updateSheet .row button').trigger('click');
    await goView(w, 'check');
    expect(w.find('#updateBanner').exists()).toBe(true);
    expect(w.text()).toContain('9.9.9-test');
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
  it('模块页：法律条款开关默认关闭、确认后持久化，说明只查形式一致性', async () => {
    const w = mountApp();
    await flush(10);
    expect(state.modules.law).toBe(false);
    await goView(w, 'modules');
    const sw = w.find('.view-modules #moduleSwitch_law');
    expect(sw.exists()).toBe(true);
    expect(sw.attributes('aria-checked')).toBe('false');
    /* 说明：只查形式一致性、不判断效力、不提供法律意见。 */
    const text = w.find('.view-modules').text();
    expect(text).toContain('形式一致性');
    expect(text).toContain('不判断法律效力');
    expect(text).toContain('法律意见');
    /* 点开关先弹确认。 */
    await sw.trigger('click');
    await nextTick();
    expect(w.find('.sheet-card').exists()).toBe(true);
    await w.find('.sheet-card button.primary').trigger('click');
    await nextTick();
    expect(state.modules.law).toBe(true);
    const saved = JSON.parse(localStorage.getItem('chaincheck.modules.v1'));
    expect(saved.law).toBe(true);
    expect(localStorage.getItem('chaincheck.ai')).toBeNull();
  });

  it('模块开关持久化到 chaincheck.modules.v1，重启后恢复', async () => {
    const w = mountApp();
    await flush(10);
    await toggleLawModule(w, true);
    /* 模拟重启：重置内存状态再 boot 回来。 */
    state.modules.law = false;
    localStorage.setItem('chaincheck.modules.v1', JSON.stringify({ law: true }));
    mountApp();
    await flush(10);
    expect(state.modules.law).toBe(true);
  });

  it('文档类型下拉在检查页，且模块开启时有「法律条款」一项', async () => {
    const w = mountApp();
    await flush(10);
    await goView(w, 'check');
    expect(w.find('.view-check #docType').exists()).toBe(true);
    /* 模块关闭时选项里没有法律条款。 */
    expect(w.find('#docType').findAll('option').map((o) => o.element.value)).not.toContain('法律条款');
    await toggleLawModule(w, true);
    await goView(w, 'check');
    const opts = w.find('#docType').findAll('option').map((o) => o.element.value);
    expect(opts).toContain('法律条款');
    const labels = w.find('#docType').findAll('option').map((o) => o.text());
    expect(labels.some((t) => t.includes('法律条款'))).toBe(true);
  });

  it('法律入口随模块开关：模块关闭时不出现，开启后检查页出现「原文会发给 AI」提示', async () => {
    const w = mountApp();
    await flush(10);
    expect(state.modules.law).toBe(false);
    await goView(w, 'advanced');
    expect(w.find('#lawModePanel').exists()).toBe(false);
    await goView(w, 'check');
    expect(w.find('#lawSendNotice2').exists()).toBe(false);

    await toggleLawModule(w, true);
    await goView(w, 'check');
    await w.find('#docType').setValue('法律条款');
    await nextTick();
    const notice = w.find('#lawSendNotice2');
    expect(notice.exists()).toBe(true);
    expect(notice.text()).toContain('发送给你在设置里配置的 AI 服务商');
  });

  it('模块开启 + 文档类型选法律条款时，AI 抽取用法律版提示词', async () => {
    const w = mountApp();
    await flush(10);
    await toggleLawModule(w, true);
    await goView(w, 'check');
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
    await toggleLawModule(w, true);
    await goView(w, 'check');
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
    await goView(w, 'check');
    /* 模块关闭时下拉里没有「法律条款」，直接设置状态模拟旧数据。 */
    state.doc.typeKey = '法律条款';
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
    await toggleLawModule(w, true);
    await goView(w, 'check');
    await w.find('#docType').setValue('法律条款');
    await nextTick();
    await w.find('#text').setValue(LAW_TEXT);
    await goView(w, 'advanced');
    await w.find('#ir').setValue(JSON.stringify(lawConflictIR()));
    await w.find('#run').trigger('click');
    await goView(w, 'check');
    state.checkTab = 'report';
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
    await goView(w, 'advanced');
    await w.find('#ir').setValue(JSON.stringify(lawConflictIR()));
    await w.find('#run').trigger('click');
    await goView(w, 'check');
    state.checkTab = 'report';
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
    /* 1.0.6：检查器用中文检查方法名，不把 plugin:law/crossref 之类的 id 给用户看。 */
    expect(body).toContain('检查方法');
    expect(body).toContain('条款引用检查');
    expect(body).not.toContain('plugin:law/');
    expect(body).not.toContain('law:');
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

  it('底部是两个 Tab + 加号，检查页仍是「原文 / 结果」两个子 Tab（法律模式不新开 Tab）', async () => {
    const w = mountApp();
    await flush(10);
    const tabBtns = w.findAll('.tabbar button').filter((b) => !b.classes().includes('tab-fab'));
    expect(tabBtns.length).toBe(2);
    expect(w.find('.tabbar .tab-fab').exists()).toBe(true);
    expect(w.findAll('.subtabs button').length).toBe(2);
    /* 法律模式开启后也一样：不新开 Tab、不新增子 Tab。 */
    await toggleLawModule(w, true);
    await goView(w, 'check');
    const tabBtns2 = w.findAll('.tabbar button').filter((b) => !b.classes().includes('tab-fab'));
    expect(tabBtns2.length).toBe(2);
    expect(w.findAll('.subtabs button').length).toBe(2);
  });

  it('模块关闭时，法律模式入口隐藏，AI 也不会走法律提示词', async () => {
    const w = mountApp();
    await flush(10);
    state.modules.law = false;
    await nextTick();
    await goView(w, 'advanced');
    expect(w.find('#lawModePanel').exists()).toBe(false);
    await goView(w, 'check');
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
    await goView(w, 'check');
    await w.find('#docType').setValue('法律条款');
    await nextTick();
    await w.find('#text').setValue(LAW_HARD_TEXT);
    await goView(w, 'advanced');
    await w.find('#ir').setValue(JSON.stringify(lawHardIR()));
    await w.find('#run').trigger('click');
    await goView(w, 'check');
    state.checkTab = 'report';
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
    await goView(w, 'advanced');
    await w.find('#ir').setValue(JSON.stringify(lawConflictIR()));
    await w.find('#run').trigger('click');
    await goView(w, 'check');
    state.checkTab = 'report';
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
    await goView(w, 'settings');
    await w.find('#logsRow').trigger('click');
    const logHint = w.find('#logPath').text();
    expect(logHint).toContain('原文片段');
    expect(logHint).toContain('分享前注意');
    /* 导出的日志头部也带同样的提醒（通过 ChainBridge.saveFile 拿到完整文本）。 */
    let saved = null;
    window.ChainBridge = {
      info: () => 'stub', share: () => {}, takeCrash: () => '',
      saveFile: (name, text) => { saved = { name, text }; return '下载/' + name; },
    };
    await w.find('#logFile').trigger('click');
    await flush(10);
    expect(saved).toBeTruthy();
    expect(saved.text).toContain('原文片段');
    expect(saved.text).toContain('分享前注意');
  });

  it('更新弹窗：现在下载 / 稍后下载 / 跳过本次更新', async () => {
    const w = mountApp();
    const open = vi.fn();
    window.ChainBridge = { open, info: () => 'stub', takeCrash: () => '', share: () => {}, saveFile: () => '' };
    const cur = currentVersionCode();
    setManifestUrl('https://example.test/latest.json');
    const fetchMock = vi.fn(() => fakeResponse({
      versionCode: cur + 1, versionName: '9.9.9-test',
      url: 'https://example.test/chaincheck-9.9.9-test.apk', notes: '新版本说明',
    }));
    vi.stubGlobal('fetch', fetchMock);
    await checkUpdate({ auto: false });
    expect(state.update.showDialog).toBe(true);
    await nextTick();
    expect(w.find('#updateDialog').exists()).toBe(true);
    expect(w.text()).toContain('新版本说明');
    /* 稍后下载：关弹窗，不记跳过，下次仍会提示。 */
    await w.find('#updateLater').trigger('click');
    await nextTick();
    expect(state.update.showDialog).toBe(false);
    const saved = JSON.parse(localStorage.getItem('chaincheck.update.v1') || '{}');
    expect(saved.skippedCode).toBeUndefined();
    /* 再次检查仍弹。 */
    await checkUpdate({ auto: false });
    expect(state.update.showDialog).toBe(true);
    /* 跳过本次：记下 versionCode，之后不再弹。 */
    await nextTick();
    await w.find('#updateSkip').trigger('click');
    await nextTick();
    expect(state.update.showDialog).toBe(false);
    expect(JSON.parse(localStorage.getItem('chaincheck.update.v1')).skippedCode).toBe(cur + 1);
    await checkUpdate({ auto: false });
    expect(state.update.showDialog).toBe(false);
  });

  it('更新设置：可改自动检查频率，并在设置页记住', async () => {
    const w = mountApp();
    await goView(w, 'settings');
    await w.find('#updateRow').trigger('click');
    await flush(30);
    expect(w.find('#updateSheet').exists()).toBe(true);
    await w.find('#updateFreq').setValue('7');
    await nextTick();
    expect(getUpdatePrefs().freq).toBe('7');
    expect(JSON.parse(localStorage.getItem('chaincheck.update.v1')).freq).toBe('7');
    /* 选项齐全：从不 / 每天 / 3 / 7 / 30 天 */
    expect(UPDATE_FREQS.map((f) => f.value)).toEqual(['never', '1', '3', '7', '30']);
    /* 选择「从不自动检查」后，自动检查不会再发请求。 */
    await w.find('#updateFreq').setValue('never');
    await nextTick();
    const fetchMock = vi.fn(() => fakeResponse({
      versionCode: currentVersionCode() + 1, versionName: '9.9.9-test',
      url: 'https://example.test/x.apk',
    }));
    vi.stubGlobal('fetch', fetchMock);
    await checkUpdate({ auto: true });
    expect(fetchMock).not.toHaveBeenCalled();
    /* 手动检查仍然可以。 */
    await checkUpdate({ auto: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('更新设置：关掉弹窗开关后只出横幅，不再弹选择框', async () => {
    const w = mountApp();
    setManifestUrl('https://example.test/latest.json');
    const cur = currentVersionCode();
    vi.stubGlobal('fetch', vi.fn(() => fakeResponse({
      versionCode: cur + 1, versionName: '9.9.9-test',
      url: 'https://example.test/chaincheck-9.9.9-test.apk', notes: '说明',
    })));
    setUpdatePrefs({ notify: false });
    await checkUpdate({ auto: false });
    await nextTick();
    expect(state.update.status).toBe('new');
    expect(state.update.showDialog).toBe(false);
    expect(w.find('#updateDialog').exists()).toBe(false);
    expect(state.update.showBanner).toBe(true);
    await goView(w, 'check');
    expect(w.find('#updateBanner').exists()).toBe(true);
    /* 重新打开开关后，新一次检查恢复弹窗。 */
    setUpdatePrefs({ notify: true });
    state.update.showDialog = false;
    await checkUpdate({ auto: false });
    await nextTick();
    expect(state.update.showDialog).toBe(true);
    expect(w.find('#updateDialog').exists()).toBe(true);
  });

  it('更新说明按小节拆开：标题 + 条目不糊成一长串', async () => {
    const w = mountApp();
    const cur = currentVersionCode();
    setManifestUrl('https://example.test/latest.json');
    vi.stubGlobal('fetch', vi.fn(() => fakeResponse({
      versionCode: cur + 1, versionName: '9.9.9-test',
      url: 'https://example.test/x.apk',
      notes: '# 新版本\n- 第一条改动\n- 第二条改动\n\n## 修复\n- 修了一个问题\n',
    })));
    await checkUpdate({ auto: false });
    await nextTick();
    expect(w.find('#updateDialog .notes-box').exists()).toBe(true);
    expect(w.find('#updateDialog .notes-h').text()).toContain('新版本');
    expect(w.findAll('#updateDialog .notes-list li').length).toBe(3);
    /* 解析器本身：标题 / 条目 / 段落分开 */
    const r = parseUpdateNotes('# A\n- x\n- y\n普通段落');
    expect(r.sections[0].name).toBe('A');
    expect(r.sections[0].items.length).toBe(2);
    expect(r.paragraphs).toContain('普通段落');
  });

  it('「关于」里有社区 QQ 群聊卡片，点「复制群号」复制群号', async () => {
    const w = mountApp();
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    await goView(w, 'settings');
    await w.find('#aboutRow').trigger('click');
    await nextTick();
    expect(w.find('#chatEntry').exists()).toBe(true);
    expect(w.find('#qqGroupNo').text()).toBe('1138711118');
    await w.find('#copyGroup').trigger('click');
    await flush(10);
    expect(writeText).toHaveBeenCalledWith('1138711118');
  });


  /* ---------- 1.0.6：四条改动（发版前验收用） ---------- */
  it('1.0.6 进度条：点 AI 抽取后结果区出现阶段进度条，结束后消失', async () => {
    const w = mountApp();
    await flush(10);
    state.view = 'check';
    state.checkTab = 'input';
    state.cfg = { baseUrl: 'https://api.deepseek.com', model: 'm', key: 'sk-test-not-a-real-key-0000', review: false };
    let resolveFetch = null;
    vi.stubGlobal('fetch', vi.fn(() => new Promise((res) => { resolveFetch = res; })));
    await w.find('#text').setValue(CASES[0].text);
    await w.find('#ai').trigger('click');
    await nextTick();
    await nextTick();
    expect(state.checkRunning).toBe(true);
    expect(w.find('#workingBox').exists()).toBe(true);
    expect(w.find('#workingBox').text()).toContain('%');
    expect(w.find('#workingBox').text()).toContain('估算');
    expect(w.find('#workingBox').findAll('.phase-list li').length).toBe(7);
    /* 放行响应：结果出来，进度消失。 */
    resolveFetch(fakeResponse({ choices: [{ message: { content: JSON.stringify(CASES[0].ir) } }] }));
    await flush(80);
    expect(state.checkRunning).toBe(false);
    expect(w.find('#workingBox').exists()).toBe(false);
    expect(state.task.active).toBe(false);
  });

  it('1.0.6 原文标注与结果同页：点带色行高亮卡片，点卡片「回到原文」定位标注行', async () => {
    const w = mountApp();
    await runCase(w, CASES[0]);
    /* 结果页里直接有原文标注（不需要切 Tab） */
    await goView(w, 'check');
    state.checkTab = 'report';
    await nextTick();
    expect(w.find('#annotPanel').exists()).toBe(true);
    const marked = w.findAll('#annotPanel .annot-line.lv1, #annotPanel .annot-line.lv2, #annotPanel .annot-line.lv3');
    expect(marked.length).toBeGreaterThan(0);
    expect(w.find('#annotPanel .legend').text()).toContain('硬矛盾');
    /* 点带色行：留在结果页，不切 Tab */
    await marked[0].trigger('click');
    await nextTick();
    expect(state.checkTab).toBe('report');
    /* 卡片上有「回到原文」按钮 */
    const card = w.find('#out .card');
    expect(card.exists()).toBe(true);
    const back = card.find('.back-line');
    expect(back.text()).toContain('回到原文');
    await back.trigger('click');
    await nextTick();
    expect(state.checkTab).toBe('report');
  });

  it('1.0.6 结果卡片默认可见区域不出现英文检查器 id', async () => {
    const w = mountApp();
    await flush(10);
    await toggleLawModule(w, true);
    await goView(w, 'check');
    await w.find('#docType').setValue('法律条款');
    await nextTick();
    await w.find('#text').setValue(LAW_TEXT);
    await goView(w, 'advanced');
    await w.find('#ir').setValue(JSON.stringify(lawConflictIR()));
    await w.find('#run').trigger('click');
    await goView(w, 'check');
    state.checkTab = 'report';
    await flush(20);
    const out = w.find('#out');
    const visible = out.html().replace(/<details class="tech">[\s\S]*?<\/details>/g, '');
    expect(visible).toContain('检查方法');
    expect(visible).toContain('条款引用检查');
    expect(visible).not.toContain('plugin:law/');
    expect(visible).not.toContain('law:ref_missing');
  });



  it('1.0.7 返回手势：App 返回栈——更多功能 → 返回检查首页（不靠浏览器历史）', async () => {
    const w = mountApp();
    await flush(10);
    state.view = 'check';
    state.checkTab = 'input';
    await nextTick();
    /* 检查 → 更多功能（压栈） */
    await w.find('#moreEntry').trigger('click');
    await nextTick();
    expect(state.view).toBe('more');
    /* 系统返回（App 自己的返回栈）应回到检查页，不需要 popstate。 */
    expect(window.__chainBack()).toBe(true);
    await nextTick();
    expect(state.view).toBe('check');
    /* 再往下：检查首页没有可退的，返回 false（交给系统退出）。 */
    expect(window.__chainBack()).toBe(false);
  });



  it('1.0.7 返回栈：设置 → 模块 返回设置；模块 → 返回更多功能；检查「结果」返回「原文」', async () => {
    const w = mountApp();
    await flush(10);
    /* 检查页结果 → 返回回原文 */
    state.view = 'check';
    state.checkTab = 'report';
    await nextTick();
    expect(window.__chainBack()).toBe(true);
    await nextTick();
    expect(state.view).toBe('check');
    expect(state.checkTab).toBe('input');
    /* 设置 → 模块 → 返回到设置 */
    state.view = 'settings';
    await nextTick();
    await w.find('#modulesPanel').trigger('click');
    await nextTick();
    expect(state.view).toBe('modules');
    expect(state.from).toBe('settings');
    expect(window.__chainBack()).toBe(true);
    await nextTick();
    expect(state.view).toBe('settings');
    /* 更多功能 → 高级设置 → 返回更多功能 */
    state.view = 'more';
    await nextTick();
    await w.find('[data-go="advanced"]').trigger('click');
    await nextTick();
    expect(state.view).toBe('advanced');
    expect(window.__chainBack()).toBe(true);
    await nextTick();
    expect(state.view).toBe('more');
    /* 再返回 → 检查首页 */
    expect(window.__chainBack()).toBe(true);
    await nextTick();
    expect(state.view).toBe('check');
    /* 最外层再返回 → false（交给系统退出） */
    expect(window.__chainBack()).toBe(false);
  });

  it('1.0.7 返回手势：先关弹层（更新提示 / 关于），再退页面', async () => {
    const w = mountApp();
    const cur = currentVersionCode();
    vi.stubGlobal('fetch', vi.fn(() => fakeResponse({
      versionCode: cur + 1, versionName: '9.9.9-test',
      url: 'https://example.test/x.apk', notes: '说明',
    })));
    setManifestUrl('https://example.test/latest.json');
    await checkUpdate({ auto: false });
    await nextTick();
    expect(state.update.showDialog).toBe(true);
    /* 返回手势先关掉更新弹窗，而不是退页面。 */
    expect(window.__chainBack()).toBe(true);
    await nextTick();
    expect(state.update.showDialog).toBe(false);
    expect(state.view).toBe('check');
    /* 再返回：没有弹层了，交给页面历史（这里由原生决定），__chainBack 返回 false。 */
    expect(window.__chainBack()).toBe(false);
    /* 关于弹层 + 使用说明先关使用说明，再关关于。 */
    state.view = 'settings';
    await nextTick();
    await w.find('#aboutRow').trigger('click');
    await nextTick();
    expect(w.find('#aboutSheet').exists()).toBe(true);
    await w.find('.about-link').trigger('click');
    await nextTick();
    expect(w.find('.about-help').exists()).toBe(true);
    expect(window.__chainBack()).toBe(true);
    await nextTick();
    expect(w.find('.about-help').exists()).toBe(false);
    expect(w.find('#aboutSheet').exists()).toBe(true);
    expect(window.__chainBack()).toBe(true);
    await nextTick();
    expect(w.find('#aboutSheet').exists()).toBe(false);
  });

  it('1.0.6 手动粘贴 IR 检查后进度条结束，不会一直显示、秒数越涨越大', async () => {
    const w = mountApp();
    await flush(10);
    state.cfg.review = false;
    await goView(w, 'advanced');
    state.text = CASES[0].text;
    await w.find('#ir').setValue(JSON.stringify(CASES[0].ir));
    await w.find('#run').trigger('click');
    await nextTick();
    expect(state.task.active).toBe(false);
    await goView(w, 'check');
    state.checkTab = 'report';
    await nextTick();
    expect(w.find('#workingBox').exists()).toBe(false);
  });

  it('1.0.6 进度条：长时间等待后百分比封顶，不会因休眠跳到很大', async () => {
    const { setTask, tickTaskProgress, endTask } = await import('../../web/src/lib/session.js');
    setTask('prepare');
    setTask('wait');
    const t0 = state.task.phaseStartedAt;
    tickTaskProgress(t0 + 90000);
    expect(state.task.percent).toBeLessThanOrEqual(60);
    /* 模拟休眠很久（比如 3 小时后回来）：还是封顶 60，不会变 100+ */
    tickTaskProgress(t0 + 3 * 60 * 60 * 1000);
    expect(state.task.percent).toBe(60);
    /* 进入复核：从 85 起，按复核阶段时间慢慢到 95，不会被整次耗时顶到 95 */
    setTask('review');
    expect(state.task.percent).toBe(85);
    const r0 = state.task.phaseStartedAt;
    tickTaskProgress(r0 + 5000);
    expect(state.task.percent).toBeLessThanOrEqual(90);
    tickTaskProgress(r0 + 3 * 60 * 60 * 1000);
    expect(state.task.percent).toBe(95);
    endTask();
    expect(state.task.active).toBe(false);
  });

  it('1.0.6 日志：单条附加内容有上限，不会把整段原文/提示词无限写进日志', async () => {
    LOG.info('t1', 'x'.repeat(9000));
    const items = LOG.items();
    const last = items[items.length - 1];
    expect(last.extra.length).toBeLessThanOrEqual(6000 + 80);
    expect(last.extra).toContain('已截断');
  });

  it('1.0.6 日志：浏览器模式日志留在 localStorage（小体量），不依赖原生', async () => {
    LOG.info('t2', 'hello');
    await flush(10);
    const raw = localStorage.getItem('chaincheck.log.v1') || '[]';
    expect(raw).toContain('t2');
    expect(JSON.parse(raw).length).toBeLessThanOrEqual(600);
    expect(LOG.isNativeStore()).toBe(false);
  });

});
