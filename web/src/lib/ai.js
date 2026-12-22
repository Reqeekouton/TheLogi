/*
 * AI 调用：抽取、复核、连接测试。
 * 与原 ui/app.js 的逻辑一致，只是不再直接摸 DOM。
 */
import { state, LOG } from '../store.js';
import { PROMPT, LAW_PROMPT } from '../data.js';
import { CC } from '../kernel.js';
import { maskKey, keyProblem, httpHint } from './config.js';

/* 模块 → 抽取提示词。叙事模式是默认（旧行为不变），法律模式用 ir/law/prompt.md。 */
export function promptFor(mod) {
  return mod === 'law' ? LAW_PROMPT : PROMPT;
}

/*
 * CapacitorHttp 把 fetch 交给原生网络栈后不会响应 AbortController，
 * 超时必须自己 race；浏览器里同时仍会 abort。
 */
function withTimeout(promise, ms, onTimeout) {
  let timer = 0;
  const timeout = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      if (onTimeout) onTimeout();
      const e = new Error('timeout');
      e.name = 'AbortError';
      reject(e);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(function () { clearTimeout(timer); });
}

export function parseIR(content) {
  const s = String(content).trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a === -1 || b === -1 || b <= a) throw new Error('模型没有返回 JSON，实际返回：\n' + s.slice(0, 300));
  return JSON.parse(s.slice(a, b + 1));
}

/*
 * 第 3 个参数 opts（可选，向后兼容）：
 *   { mod: 'law' }  走法律模式（chain-law/0.1，提示词用 ir/law/prompt.md）
 *   省略 / 其他     按叙事模式（旧行为，两参数调用完全不变）
 */
export function extractWithAI(text, cfg, opts) {
  const mod = (opts && opts.mod === 'law') ? 'law' : 'narrative';
  const sysPrompt = promptFor(mod);
  const miss = [];
  if (!cfg.baseUrl) miss.push('接口地址');
  if (!cfg.model) miss.push('模型');
  if (!cfg.key) miss.push('Key');
  if (miss.length) {
    const e0 = new Error('还没配置 AI：缺 ' + miss.join('、') + '。去「设置」里填好再试。');
    e0.hint = 'notice';
    e0.detail = '当前：接口 ' + (cfg.baseUrl || '（空）') + ' · 模型 ' + (cfg.model || '（空）') +
      ' · Key ' + maskKey(cfg.key);
    return Promise.reject(e0);
  }
  const bad = keyProblem(cfg);
  if (bad) {
    const bad_ = new Error(bad);
    bad_.hint = 'check-key';
    bad_.detail = '当时 Key 的值：' + maskKey(cfg.key) + ' · 模型：' + cfg.model;
    return Promise.reject(bad_);
  }

  const started = Date.now();
  const body = {
    model: cfg.model,
    temperature: 0,
    messages: [
      { role: 'system', content: sysPrompt },
      { role: 'user', content: text },
    ],
  };
  const payload = JSON.stringify(body);
  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;

  LOG.info('AI 请求',
    'POST ' + cfg.baseUrl + '/chat/completions' +
    '\nmodel=' + cfg.model + ' · temperature=0' +
    '\nKey ' + maskKey(cfg.key) + ' · 模式 ' + mod +
    '\n原文 ' + text.length + ' 字 · 提示词 ' + sysPrompt.length + ' 字符 · 请求体 ' + payload.length + ' 字符');
  /* 1.0.6：日志瘦身——提示词只记前 1200 字，原文只记开头 800 字；全文靠本地留档，
   * 排查需要再看完整内容。原先把整份提示词和原文都写进日志，单条就能顶到上百 KB。 */
  LOG.info('本次请求的提示词（system）',
    sysPrompt.length > 1200 ? sysPrompt.slice(0, 1200) + '\n…（提示词共 ' + sysPrompt.length + ' 字符，节选）' : sysPrompt);
  LOG.info('本次请求的原文（user）',
    text.length > 800 ? text.slice(0, 800) + '\n…（原文共 ' + text.length + ' 字，节选）' : text);

  if (state.task && state.task.active) {
    state.task.phase = 'wait';
    state.task.label = '等待模型回复（模型正在整理内容）…';
    state.task.startedAt = Date.now();
  }
  return withTimeout(fetch(cfg.baseUrl + '/chat/completions', {
    method: 'POST',
    signal: ctrl ? ctrl.signal : undefined,
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
    body: payload,
  }), 180000, function () { if (ctrl) ctrl.abort(); }).then(function (res) {
    return res.text().then(function (t) {
      const ms = Date.now() - started;
      const head = res.status + ' · ' + ms + 'ms · ' + t.length + ' 字节';
      if (!res.ok) {
        const e = new Error(httpHint(res.status, t, cfg));
        e.status = res.status;
        e.detail = t.slice(0, 4000);
        throw e;
      }
      /* 1.0.6：响应只记前 2000 字（原先 8000），避免一次请求把日志撑爆。 */
      LOG.info('AI 响应 ' + head,
        t.length > 2000 ? t.slice(0, 2000) + '\n…（原始响应共 ' + t.length + ' 字符，已截断）' : t);
      let data;
      try { data = JSON.parse(t); } catch (err) {
        const e2 = new Error('接口返回的不是 JSON：\n' + t.slice(0, 300));
        e2.detail = t.slice(0, 2000);
        throw e2;
      }
      const choice = data.choices && data.choices[0];
      const msg = choice && choice.message;
      if (!msg || typeof msg.content !== 'string') {
        const e3 = new Error('返回里没有 choices[0].message.content：\n' + t.slice(0, 300));
        e3.detail = t.slice(0, 2000);
        throw e3;
      }
      if (data.usage) {
        LOG.info('用量', JSON.stringify(data.usage) +
          (choice.finish_reason ? ' · finish_reason=' + choice.finish_reason : '') +
          ' · 耗时 ' + ms + 'ms');
      }
      LOG.info('模型输出（content）',
        msg.content.length > 2000 ? msg.content.slice(0, 2000) + '\n…（共 ' + msg.content.length + ' 字符，节选）' : msg.content);
      return msg.content;
    });
  }).then(function (content) {
    const ir = parseIR(content);
    const nodes = ir && Array.isArray(ir.nodes) ? ir.nodes : [];
    const kinds = {};
    nodes.forEach(function (n) { kinds[n && n.kind] = (kinds[n && n.kind] || 0) + 1; });
    LOG.info('IR 解析成功',
      nodes.length + ' 个节点 · ' + (ir.ir || '无版本字段') +
      ' · 术语 ' + (Array.isArray(ir.terms) ? ir.terms.length : 0) +
      ' · 边 ' + (Array.isArray(ir.edges) ? ir.edges.length : 0) +
      ' · 规则 ' + (Array.isArray(ir.rules) ? ir.rules.length : 0) +
      '\n节点种类 ' + JSON.stringify(kinds) +
      '\n' + JSON.stringify(ir, null, 2).slice(0, 3000) +
      (JSON.stringify(ir).length > 3000 ? '\n…（IR 共 ' + JSON.stringify(ir).length + ' 字符，已省略）' : ''));
    return ir;
  }).catch(function (e) {
    if (e && e.status) throw e;
    if (e && e.hint === 'check-key') throw e;
    if (e && e.name === 'AbortError') {
      const to = new Error('请求超时（180 秒）。模型可能太慢，或网络不通。');
      to.detail = '已等待 180 秒';
      throw to;
    }
    const msg = String((e && e.message) || e);
    /* 1.0.6：系统在后台掐断了请求（页面被冻结/回收时 fetch 被取消）。
     * 和「发不出去」区分开，给用户明确的「被系统中断，可重试」提示。 */
    if (/aborted|cancelled|canceled|interrupted/i.test(msg)) {
      const ie = new Error('检查被系统中断了（切换到后台时页面被冻结）。请回到检查页重试一次。');
      ie.detail = msg;
      ie.interrupted = true;
      throw ie;
    }
    if (e instanceof TypeError ||
        /Failed to fetch|NetworkError|Unable to resolve host|Failed to connect|Connection refused|Network is unreachable|CLEARTEXT|net::ERR_/i.test(msg)) {
      const ne = new Error('请求没发出去。依次检查：\n' +
        '1. 手机能不能上网；\n' +
        '2. 接口地址是否写对（当前：' + cfg.baseUrl + '），要照服务商文档给的 base_url 填；\n' +
        '3. 服务商是否允许应用直连（少数网关只允许服务端调用）。\n\n' +
        '原始错误：' + msg);
      ne.detail = msg;
      throw ne;
    }
    throw e;
  });
}

/* 一次失败只在这里记一次日志，界面与日志同源。 */
export function failAi(e) {
  const msg = (e && e.message) || String(e);
  const detail = e && e.detail ? '\n\n详情：\n' + e.detail : '';
  if (e && e.hint === 'notice') {
    LOG.warn('AI 未发出：' + msg, detail);
    state.reportView = null;
    state.reportHtml = '<div class="notice">' + CC.esc(msg) + '</div>';
    state.view = 'check';
    state.checkTab = 'report';
    return;
  }
  const stack = (e && e.stack && !e.status && e.hint !== 'check-key') ? '\n\n' + e.stack : '';
  LOG.error('AI 调用失败', msg + detail + stack);
  state.reportView = null;
  state.reportHtml = '<div class="err">' + CC.esc(msg) + '</div>';
  if (e && e.hint === 'check-key') {
    state.view = 'settings';
  } else {
    state.view = 'check';
    state.checkTab = 'report';
  }
}

/* ---------- AI 复核：让会读上下文的那一方发言 ---------- */

export function buildReviewPayload(result, text) {
  const lines = [];
  lines.push(CC.buildReviewPrompt());
  lines.push('');
  lines.push('【原文】');
  lines.push(text);
  lines.push('');
  lines.push('【候选问题】');
  if (!result.conflicts.length) {
    lines.push('（程序没有挑出候选。请直接找有没有两处说法对不上的地方，没有就返回空数组。）');
  }
  result.conflicts.forEach(function (c) {
    lines.push(c.id + '｜' + c.severityLabel + '｜' + c.title);
    lines.push('  说明：' + c.detail);
    CC.evidence(result, c).forEach(function (e) {
      lines.push('  原文' + (e.line ? '（第' + e.line + '行）' : '') + '：' + e.quote);
    });
    lines.push('');
  });
  return lines.join('\n');
}

export function reviewWithAI(result, text, cfg) {
  const payload = buildReviewPayload(result, text);
  const started = Date.now();
  LOG.info('AI 复核请求',
    '候选 ' + result.conflicts.length + ' 条 · 输入 ' + payload.length + ' 字符' +
    '\nmodel=' + cfg.model + ' · Key ' + maskKey(cfg.key));
  LOG.info('AI 复核输入', payload);

  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;

  return withTimeout(fetch(cfg.baseUrl + '/chat/completions', {
    method: 'POST',
    signal: ctrl ? ctrl.signal : undefined,
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0,
      messages: [{ role: 'user', content: payload }],
    }),
  }), 120000, function () { if (ctrl) ctrl.abort(); }).then(function (res) {
    return res.text().then(function (t) {
      const ms = Date.now() - started;
      if (!res.ok) {
        const e = new Error(httpHint(res.status, t, cfg));
        e.status = res.status;
        e.detail = t.slice(0, 2000);
        throw e;
      }
      LOG.info('AI 复核响应 ' + res.status + ' · ' + ms + 'ms · ' + t.length + ' 字节', t.slice(0, 8000));
      let data;
      try { data = JSON.parse(t); } catch (err) {
        throw new Error('复核接口返回的不是 JSON');
      }
      const msg = data.choices && data.choices[0] && data.choices[0].message;
      if (!msg || typeof msg.content !== 'string') throw new Error('复核返回里没有内容');
      return msg.content;
    });
  }).then(function (content) {
    LOG.info('AI 复核输出原文', content);
    let parsed;
    try { parsed = parseIR(content); } catch (e) {
      throw new Error('AI 复核没有返回 JSON，已跳过复核：' + String(content).slice(0, 120));
    }
    const reviewed = CC.adjudicate(result, parsed);
    LOG.info('AI 复核结果', JSON.stringify(reviewed.review));
    return reviewed;
  });
}

/* 花一个 token 探一下连接。返回结果给组件做提示，日志在这里记。 */
export function testConnection(cfg) {
  const bad = keyProblem(cfg);
  if (bad) {
    LOG.warn('连接测试未发出：Key 这栏不对', bad + '\n（当时的值：' + maskKey(cfg.key) + '）');
    return Promise.resolve({ ok: false, blocked: true, hint: bad });
  }
  if (!cfg.baseUrl || !cfg.model) {
    return Promise.resolve({ ok: false, hint: '先把接口地址和模型填好' });
  }

  const started = Date.now();
  LOG.info('连接测试请求',
    'POST ' + cfg.baseUrl + '/chat/completions' +
    '\nmodel=' + cfg.model + ' · max_tokens=1 · Key ' + maskKey(cfg.key));
  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;

  return withTimeout(fetch(cfg.baseUrl + '/chat/completions', {
    method: 'POST',
    signal: ctrl ? ctrl.signal : undefined,
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0,
      max_tokens: 1,
      messages: [{ role: 'user', content: 'ping' }],
    }),
  }), 30000, function () { if (ctrl) ctrl.abort(); }).then(function (res) {
    return res.text().then(function (t) {
      const ms = Date.now() - started;
      LOG.info('连接测试响应', res.status + ' · ' + ms + 'ms · ' + t.length + ' 字节\n' + t.slice(0, 2000));
      if (res.ok) return { ok: true, ms: ms };
      const hint = httpHint(res.status, t, cfg);
      LOG.error('连接测试失败：' + hint, '原始响应：\n' + t.slice(0, 2000));
      return { ok: false, ms: ms, hint: hint };
    });
  }).catch(function (e) {
    LOG.error('连接测试没发出去', String((e && e.message) || e));
    return { ok: false, hint: '请求没发出去，先检查网络' };
  });
}
