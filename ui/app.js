/* 链检 ChainCheck 界面脚本（与 HTML 分离） */
(function () {
  'use strict';
  var CC = window.ChainKernel;

  var $ = function (id) { return document.getElementById(id); };
  var out = $('out');

  /* ---------- 日志：本机留存，出问题一键分享 ---------- */

  var LOG = (function () {
    var KEY = 'chaincheck.log.v1';
    var MAX_ITEMS = 1200;        /* 条数上限 */
    var MAX_CHARS = 2400000;     /* 内存里保留的总字符上限，超了丢最老的 */
    var MAX_MSG = 4000;
    var MAX_EXTRA = 120000;
    var items = [];
    var chars = 0;

    function sizeOf(r) {
      return (r.msg ? r.msg.length : 0) + (r.extra ? r.extra.length : 0);
    }

    try {
      var saved = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (Array.isArray(saved)) {
        saved.forEach(function (r) {
          if (!r || !r.t || !r.msg) return;
          items.push(r);
          chars += sizeOf(r);
        });
      }
    } catch (e) { items = []; chars = 0; }

    function pad(n) { return n < 10 ? '0' + n : String(n); }

    function stamp() {
      var d = new Date();
      return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
        pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) +
        '.' + String(d.getMilliseconds() + 1000).slice(1);
    }

    function trimmed(n, cap) {
      return items.slice(-n).map(function (r) {
        var c = { t: r.t, level: r.level, msg: String(r.msg).slice(0, 600) };
        if (r.extra) c.extra = String(r.extra).slice(0, cap);
        return c;
      });
    }

    /* localStorage 只有几 MB：先试全量，装不下就逐级压缩。界面上的细节不会因此变少。 */
    function persist() {
      var attempts = [items, trimmed(400, 800), trimmed(150, 300), trimmed(60, 150)];
      for (var i = 0; i < attempts.length; i += 1) {
        try {
          localStorage.setItem(KEY, JSON.stringify(attempts[i]));
          return;
        } catch (e) { /* 配额满了，降级再试 */ }
      }
      try { localStorage.removeItem(KEY); } catch (e) { /* 放弃持久化，不影响使用 */ }
    }

    function updateBadge() {
      var el = $('logCount');
      if (!el) return;
      var errs = items.filter(function (r) { return r.level === 'error'; }).length;
      el.textContent = errs ? '（错误 ' + errs + '）' : '（' + items.length + ' 条）';
      el.className = errs ? 'log-count' : '';
    }

    function render() {
      var el = $('logView');
      if (!el) return;
      var tail = items.slice(-150);
      el.textContent = tail.length
        ? tail.map(function (r) {
            var line = '[' + r.t + '] ' + String(r.level).toUpperCase() + ' ' + r.msg;
            if (r.extra) {
              var parts = String(r.extra).split('\n');
              line += '\n    ' + parts.slice(0, 14).join('\n    ');
              if (parts.length > 14) {
                line += '\n    …（还有 ' + (parts.length - 14) + ' 行，导出文件看全文）';
              }
            }
            return line;
          }).join('\n')
        : '（还没有日志）';
      updateBadge();
    }

    var renderTimer = 0;
    /* 日志一多，每次 add 都重排 DOM 在老手机上很贵：合并到 150ms 内一次。 */
    function scheduleRender() {
      if (renderTimer) return;
      renderTimer = setTimeout(function () {
        renderTimer = 0;
        render();
      }, 150);
    }

    function add(level, msg, extra) {
      var rec = { t: stamp(), level: level, msg: String(msg).slice(0, MAX_MSG) };
      if (extra !== undefined && extra !== null && extra !== '') {
        rec.extra = String(extra).slice(0, MAX_EXTRA);
      }
      items.push(rec);
      chars += sizeOf(rec);
      while (items.length > MAX_ITEMS || (chars > MAX_CHARS && items.length > 1)) {
        chars -= sizeOf(items.shift());
      }
      persist();
      /* 错误要立刻看见，普通记录攒 150ms 一起画。 */
      if (level === 'error') {
        if (renderTimer) { clearTimeout(renderTimer); renderTimer = 0; }
        render();
      } else {
        scheduleRender();
      }
    }

    return {
      info: function (msg, extra) { add('info', msg, extra); },
      warn: function (msg, extra) { add('warn', msg, extra); },
      error: function (msg, extra) { add('error', msg, extra); },
      render: render,
      count: function () { return items.length; },
      flush: function () {
        if (renderTimer) { clearTimeout(renderTimer); renderTimer = 0; }
        render();
      },
      /* meta 是导出时写在文件头部的几行环境信息 */
      text: function (meta) {
        var head = ['=== 链检 ChainCheck 运行日志 ==='];
        if (meta && meta.length) head = head.concat(meta);
        head.push('导出时间 ' + new Date().toString());
        head.push('记录条数 ' + items.length);
        head.push('');
        var body = items.map(function (r) {
          return '[' + r.t + '] ' + String(r.level).toUpperCase() + ' ' + r.msg +
            (r.extra ? '\n    ' + String(r.extra).split('\n').join('\n    ') : '');
        }).join('\n');
        return head.join('\n') + '\n' + body + '\n';
      },
      clear: function () {
        items = [];
        chars = 0;
        persist();
        render();
      }
    };
  })();

  window.addEventListener('error', function (e) {
    LOG.error('脚本错误：' + (e.message || '未知'),
      (e.filename || '') + ':' + (e.lineno || '') + (e.error && e.error.stack ? '\n' + e.error.stack : ''));
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    LOG.error('未处理的 Promise：' + ((r && r.message) || r), (r && r.stack) || '');
  });
  (function () {
    var orig = console.error.bind(console);
    console.error = function () {
      try { LOG.error(Array.prototype.map.call(arguments, String).join(' ')); } catch (e) { /* 忽略 */ }
      orig.apply(console, arguments);
    };
  })();

  $('ver').textContent = 'v' + CC.VERSION;
  $('ver2').textContent = 'v' + CC.VERSION;
  $('promptText').textContent = PROMPT;

  CASES.forEach(function (c) {
    var o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.name;
    $('samples').appendChild(o);
  });

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove('show'); }, 1600);
  }

  /* 真错误：红块 + 一条 ERROR。每次失败只从这里记一次日志。 */
  function showError(msg, extra) {
    LOG.error(msg, extra);
    out.innerHTML = '<div class="err">' + CC.esc(msg) + '</div>';
  }

  /* 提示：不是错误，不染红，记 INFO。 */
  function notice(msg, extra) {
    if (extra) LOG.info(msg, extra);
    else LOG.info(msg);
    out.innerHTML = '<div class="notice">' + CC.esc(msg) + '</div>';
  }

  /* ---------- 配置 ---------- */

  function readCfg() {
    return {
      baseUrl: ($('baseUrl').value || '').trim().replace(/\/+$/, ''),
      model: ($('model').value || '').trim(),
      key: ($('apiKey').value || '').trim(),
      review: !!(($('useReview') || {}).checked),
    };
  }

  /* 日志与界面上只出现打码后的 Key，永远是本机明文、日志里不可还原。 */
  function maskKey(k) {
    if (!k) return '（空）';
    if (k.length <= 8) return '（' + k.length + ' 位，太短，不显示）';
    return k.slice(0, 3) + '…' + k.slice(-4) + '（共 ' + k.length + ' 位）';
  }

  /* 模型名的形状。填错栏位时靠它认出来。 */
  var MODEL_PAT = /^(deepseek|gpt|o[1-9]|qwen|glm|moonshot|kimi|claude|gemini|llama|mistral|doubao|ernie|hunyuan|baichuan|yi)[\w.\-]*$/i;

  /* 返回拦下的理由；空串表示这一栏看着没问题。 */
  function keyProblem(cfg) {
    var k = cfg.key;
    if (!k) return '还没填 Key。';
    if (/\s/.test(k)) return 'Key 里有空格或换行，多半是复制时带进来的，删掉再试。';
    if (cfg.model && k.toLowerCase() === cfg.model.toLowerCase()) {
      return '这一栏填的是模型名（' + cfg.model + '）。模型填上面「模型」框，这里要填服务商给你的密钥。';
    }
    if (MODEL_PAT.test(k)) {
      return '这一栏看着像模型名（' + k + '），不像密钥。模型填上面「模型」框，这里要填服务商给你的密钥。';
    }
    return '';
  }

  function keyWarning(cfg) {
    if (!cfg.key) return '';
    if (cfg.key.length < 20) return '偏短（' + cfg.key.length + ' 位），正常密钥通常更长，确认没复制漏。';
    return '';
  }

  function renderKeyFp() {
    var el = $('keyFp');
    if (!el) return;
    var cfg = readCfg();
    var bad = keyProblem(cfg);
    var warn = keyWarning(cfg);
    if (!cfg.key) {
      el.className = 'hint';
      el.textContent = '还没有保存 Key。';
    } else if (bad) {
      el.className = 'hint bad';
      el.textContent = '⚠ ' + bad;
    } else if (warn) {
      el.className = 'hint warn';
      el.textContent = '已填 ' + maskKey(cfg.key) + ' · ' + warn;
    } else {
      el.className = 'hint';
      el.textContent = '已填 ' + maskKey(cfg.key) + ' · 请求时直连你填的地址。';
    }
  }

  function saveCfg(silent) {
    var cfg = readCfg();
    var bad = keyProblem(cfg);
    try {
      localStorage.setItem('chaincheck.ai', JSON.stringify(cfg));
    } catch (e) { /* 隐私模式忽略 */ }
    LOG.info('AI 设置已保存',
      '接口 ' + (cfg.baseUrl || '（空）') +
      '\n模型 ' + (cfg.model || '（空）') +
      '\nKey  ' + maskKey(cfg.key) +
      '\nAI 复核 ' + (cfg.review === false ? '关闭' : '开启') +
      (bad ? '\n注意 ' + bad : (keyWarning(cfg) ? '\n注意 ' + keyWarning(cfg) : '')));
    renderKeyFp();
    if (!silent) toast(bad ? '已保存，但 Key 这栏不对' : (cfg.key ? '设置已保存' : '已保存（还没有 Key）'));
  }

  function loadCfg() {
    var ok = false;
    try {
      var raw = localStorage.getItem('chaincheck.ai');
      if (raw) {
        var cfg = JSON.parse(raw);
        $('baseUrl').value = cfg.baseUrl || '';
        $('model').value = cfg.model || '';
        $('apiKey').value = cfg.key || '';
        if ($('useReview')) $('useReview').checked = cfg.review !== false;
        ok = !!cfg.key;
        LOG.info('读取已保存的设置',
          '接口 ' + (cfg.baseUrl || '（空）') + '\n模型 ' + (cfg.model || '（空）') + '\nKey  ' + maskKey(cfg.key || ''));
      }
    } catch (e) { ok = false; }
    renderKeyFp();
    return ok;
  }

  /* 把服务商的 HTTP 错误翻成一句能照做的话。原始响应只进日志。 */
  function httpHint(status, body, cfg) {
    var b = String(body || '');
    var m = b.match(/\*+([A-Za-z0-9]{2,8})/);
    var tail = m ? m[1] : '';
    var tailNote = tail ? '（服务商收到的 Key 末尾是 ' + tail + '，和你保存的对一下）' : '';
    var model = (cfg && cfg.model) || '';
    if (status === 400) return '请求被拒（400）。多半是模型名不对：' + model + '。';
    if (status === 401) return 'Key 无效或已过期（401）。去服务商后台重新复制一个，粘到「API Key」框。' + tailNote;
    if (status === 402) return '余额不足（402）。去服务商后台充值，或换一个 Key。';
    if (status === 403) return '没有权限（403）。这个 Key 可能没开通该模型，或被 IP 限制。';
    if (status === 404) return '找不到接口（404）。检查「接口地址」是否到 /v1 为止、模型名是否存在。';
    if (status === 413) return '内容太长（413）。这篇分两章再送。';
    if (status === 422) return '参数不被接受（422）。多半是这个模型不支持该参数。';
    if (status === 429) return '请求太频繁或额度用完（429）。等一分钟再试。';
    if (status >= 500) return '服务商那边出故障了（' + status + '）。等几分钟再试，不是你的问题。';
    return '接口返回 ' + status + '，细节在日志里。';
  }

  /* 花一个 token 探一下：这次的问题本来三十秒就能定位。 */
  function testConnection() {
    var cfg = readCfg();
    var bad = keyProblem(cfg);
    renderKeyFp();
    if (bad) {
      LOG.warn('连接测试未发出：Key 这栏不对', bad + '\n（当时的值：' + maskKey(cfg.key) + '）');
      $('aiPanel').open = true;
      $('apiKey').focus();
      toast('Key 这栏不对，看红字');
      return;
    }
    if (!cfg.baseUrl || !cfg.model) {
      toast('先把接口地址和模型填好');
      return;
    }
    var btn = $('testCfg');
    var started = Date.now();
    btn.disabled = true;
    btn.textContent = '测试中…';
    LOG.info('连接测试请求',
      'POST ' + cfg.baseUrl + '/chat/completions' +
      '\nmodel=' + cfg.model + ' · max_tokens=1 · Key ' + maskKey(cfg.key));
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 30000);
    fetch(cfg.baseUrl + '/chat/completions', {
      method: 'POST',
      signal: ctrl ? ctrl.signal : undefined,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'ping' }],
      }),
    }).then(function (res) {
      return res.text().then(function (t) {
        var ms = Date.now() - started;
        LOG.info('连接测试响应', res.status + ' · ' + ms + 'ms · ' + t.length + ' 字节\n' + t.slice(0, 2000));
        if (res.ok) {
          toast('连接正常 · ' + ms + 'ms');
        } else {
          var hint = httpHint(res.status, t, cfg);
          LOG.error('连接测试失败：' + hint, '原始响应：\n' + t.slice(0, 2000));
          toast(hint.length > 30 ? hint.slice(0, 28) + '…' : hint);
        }
      });
    }).catch(function (e) {
      LOG.error('连接测试没发出去', String((e && e.message) || e));
      toast('请求没发出去，先检查网络');
    }).finally(function () {
      clearTimeout(timer);
      btn.disabled = false;
      btn.textContent = '测一下连接';
    });
  }

  $('provider').addEventListener('change', function () {
    var o = this.selectedOptions[0];
    if (!o || !o.dataset.base) return;
    $('baseUrl').value = o.dataset.base;
    $('model').value = o.dataset.model || '';
    $('provider').value = '';
    saveCfg(true);
  });

  $('saveCfg').addEventListener('click', function () {
    var panel = $('aiPanel');
    saveCfg();
    if (panel) panel.open = false;
  });

  $('testCfg').addEventListener('click', testConnection);

  $('apiKey').addEventListener('input', renderKeyFp);
  $('model').addEventListener('input', renderKeyFp);

  $('clearKey').addEventListener('click', function () {
    $('apiKey').value = '';
    localStorage.removeItem('chaincheck.ai');
    renderKeyFp();
    LOG.info('已清除 Key');
    toast('Key 已清除');
  });

  /* ---------- 文本 ---------- */

  function countChars() {
    var n = $('text').value.length;
    $('count').textContent = n + ' 字';
    $('aiHint').className = 'hint' + (n > 6000 || (n > 0 && n < 30) ? ' warn' : '');
    if (n > 6000) {
      $('aiHint').textContent = '这篇 ' + n + ' 字，可能超出模型上下文，建议分章送检。';
    } else if (n > 0 && n < 30) {
      $('aiHint').textContent = '只有 ' + n + ' 字，几句话里多半没有能判定的东西，抽出来可能是空的。';
    } else {
      $('aiHint').textContent = '会把这篇文章和抽取提示词一起发给你配置的模型，拿回中间语言后在本地判定。';
    }
  }

  /* 粗判二进制：替换字符或 NUL 太多就不是文本。PDF / Word / 图片都会被拦下。 */
  function isBinary(text) {
    if (!text) return true;
    var n = Math.min(text.length, 4000);
    var bad = 0;
    for (var i = 0; i < n; i += 1) {
      var c = text.charCodeAt(i);
      if (c === 0xFFFD || c === 0) bad += 1;
    }
    return bad / n > 0.02;
  }

  /* 中文 txt 常见 GBK 编码：先按 UTF-8 读，出现替换字符再用 GBK 重试。 */
  function decode(buf) {
    var utf8 = new TextDecoder('utf-8').decode(buf);
    if (utf8.indexOf('\uFFFD') === -1) return utf8;
    try {
      return new TextDecoder('gbk').decode(buf);
    } catch (e) {
      return utf8;
    }
  }

  $('pickFile').addEventListener('click', function () { $('file').click(); });

  $('file').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    if (f.size > 2 * 1024 * 1024) {
      showError('文件太大（' + (f.size / 1048576).toFixed(1) + ' MB），请换一个纯文本文件。');
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var content = decode(reader.result);
      if (isBinary(content)) {
        showError('「' + f.name + '」看起来不是纯文本（PDF / Word / 图片？）。\n\n' +
          '请先用编辑器导出成 .txt 或 .md 再选，或直接把正文粘贴进来。',
          (f.type || '未知类型') + ' · ' + f.size + ' 字节 · 前 80 字符：' + content.slice(0, 80));
        return;
      }
      $('text').value = content;
      countChars();
      save();
      LOG.info('载入文件 ' + f.name, (f.type || '未知类型') + ' · ' + f.size + ' 字节 · ' + content.length + ' 字'
        + '\n前 200 字：' + content.slice(0, 200));
      toast('已载入 ' + f.name);
    };
    reader.onerror = function () { showError('读文件失败：' + (reader.error && reader.error.message)); };
    reader.readAsArrayBuffer(f);
  });

  /* ---------- 调用 AI ---------- */

  function parseIR(content) {
    var s = String(content).trim()
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/, '')
      .trim();
    var a = s.indexOf('{');
    var b = s.lastIndexOf('}');
    if (a === -1 || b === -1 || b <= a) throw new Error('模型没有返回 JSON，实际返回：\n' + s.slice(0, 300));
    return JSON.parse(s.slice(a, b + 1));
  }

  function extractWithAI(text) {
    var cfg = readCfg();
    var miss = [];
    if (!cfg.baseUrl) miss.push('接口地址');
    if (!cfg.model) miss.push('模型');
    if (!cfg.key) miss.push('Key');
    if (miss.length) {
      var e0 = new Error('还没配置 AI：缺 ' + miss.join('、') + '。点上面的「AI 设置」填好再试。');
      e0.hint = 'notice';
      e0.detail = '当前：接口 ' + (cfg.baseUrl || '（空）') + ' · 模型 ' + (cfg.model || '（空）') +
        ' · Key ' + maskKey(cfg.key);
      return Promise.reject(e0);
    }
    var bad = keyProblem(cfg);
    if (bad) {
      var bad_ = new Error(bad);
      bad_.hint = 'check-key';
      bad_.detail = '当时 Key 的值：' + maskKey(cfg.key) + ' · 模型：' + cfg.model;
      return Promise.reject(bad_);
    }

    var started = Date.now();
    var body = {
      model: cfg.model,
      temperature: 0,
      messages: [
        { role: 'system', content: PROMPT },
        { role: 'user', content: text },
      ],
    };
    var payload = JSON.stringify(body);
    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 180000);

    LOG.info('AI 请求',
      'POST ' + cfg.baseUrl + '/chat/completions' +
      '\nmodel=' + cfg.model + ' · temperature=0' +
      '\nKey ' + maskKey(cfg.key) +
      '\n原文 ' + text.length + ' 字 · 提示词 ' + PROMPT.length + ' 字符 · 请求体 ' + payload.length + ' 字符');
    LOG.info('本次请求的提示词（system）', PROMPT);
    LOG.info('本次请求的原文（user）', text);

    return fetch(cfg.baseUrl + '/chat/completions', {
      method: 'POST',
      signal: ctrl ? ctrl.signal : undefined,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
      body: payload,
    }).then(function (res) {
      return res.text().then(function (t) {
        var ms = Date.now() - started;
        var head = res.status + ' · ' + ms + 'ms · ' + t.length + ' 字节';
        if (!res.ok) {
          var e = new Error(httpHint(res.status, t, cfg));
          e.status = res.status;
          e.detail = t.slice(0, 4000);
          throw e;
        }
        LOG.info('AI 响应 ' + head,
          t.length > 8000 ? t.slice(0, 8000) + '\n…（原始响应共 ' + t.length + ' 字符，已截断）' : t);
        var data;
        try { data = JSON.parse(t); } catch (err) {
          var e2 = new Error('接口返回的不是 JSON：\n' + t.slice(0, 300));
          e2.detail = t.slice(0, 2000);
          throw e2;
        }
        var choice = data.choices && data.choices[0];
        var msg = choice && choice.message;
        if (!msg || typeof msg.content !== 'string') {
          var e3 = new Error('返回里没有 choices[0].message.content：\n' + t.slice(0, 300));
          e3.detail = t.slice(0, 2000);
          throw e3;
        }
        if (data.usage) {
          LOG.info('用量', JSON.stringify(data.usage) +
            (choice.finish_reason ? ' · finish_reason=' + choice.finish_reason : '') +
            ' · 耗时 ' + ms + 'ms');
        }
        LOG.info('模型输出（content）', msg.content);
        return msg.content;
      });
    }).then(function (content) {
      var ir = parseIR(content);
      var nodes = ir && Array.isArray(ir.nodes) ? ir.nodes : [];
      var kinds = {};
      nodes.forEach(function (n) { kinds[n && n.kind] = (kinds[n && n.kind] || 0) + 1; });
      LOG.info('IR 解析成功',
        nodes.length + ' 个节点 · ' + (ir.ir || '无版本字段') +
        ' · 术语 ' + (Array.isArray(ir.terms) ? ir.terms.length : 0) +
        ' · 边 ' + (Array.isArray(ir.edges) ? ir.edges.length : 0) +
        ' · 规则 ' + (Array.isArray(ir.rules) ? ir.rules.length : 0) +
        '\n节点种类 ' + JSON.stringify(kinds) +
        '\n' + JSON.stringify(ir, null, 2).slice(0, 30000));
      return ir;
    }).catch(function (e) {
      if (e && e.status) throw e;                    /* HTTP 错误：日志在失败出口统一记一次 */
      if (e && e.hint === 'check-key') throw e;
      if (e && e.name === 'AbortError') {
        var to = new Error('请求超时（180 秒）。模型可能太慢，或网络不通。');
        to.detail = '已等待 180 秒';
        throw to;
      }
      var msg = String((e && e.message) || e);
      if (e instanceof TypeError || msg.indexOf('Failed to fetch') !== -1 || msg.indexOf('NetworkError') !== -1) {
        var ne = new Error('请求没发出去。依次检查：\n' +
          '1. 手机能不能上网；\n' +
          '2. 接口地址是否写对（当前：' + cfg.baseUrl + '），要 OpenAI 兼容的 /v1 地址；\n' +
          '3. 服务商是否允许应用直连（少数网关只允许服务端调用）。\n\n' +
          '原始错误：' + msg);
        ne.detail = msg;
        throw ne;
      }
      throw e;
    }).finally(function () {
      clearTimeout(timer);
    });
  }

  /* 一次失败只在这里记一次日志，界面与日志同源。 */
  function failAi(e) {
    var msg = (e && e.message) || String(e);
    var detail = e && e.detail ? '\n\n详情：\n' + e.detail : '';
    if (e && e.hint === 'notice') {
      /* 没填完配置、还没发出去：这是提示，不是故障，更不该带堆栈。 */
      LOG.warn('AI 未发出：' + msg, detail);
      out.innerHTML = '<div class="notice">' + CC.esc(msg) + '</div>';
      return;
    }
    var stack = (e && e.stack && !e.status && e.hint !== 'check-key') ? '\n\n' + e.stack : '';
    LOG.error('AI 调用失败', msg + detail + stack);
    out.innerHTML = '<div class="err">' + CC.esc(msg) + '</div>';
    if (e && e.hint === 'check-key') {
      $('aiPanel').open = true;
      renderKeyFp();
      try { $('apiKey').focus(); } catch (err) { /* 忽略 */ }
    }
  }

  /* 判定结果的可读摘要，进日志。 */
  function summarizeResult(res) {
    var c = res.conflicts;
    var lines = [];
    lines.push('冲突 ' + c.length + ' 处 · 级别 1/2/3 = ' +
      res.stats.bySeverity[1] + '/' + res.stats.bySeverity[2] + '/' + res.stats.bySeverity[3]);
    c.forEach(function (x) {
      lines.push('  ' + x.id + ' [' + x.severity + ' ' + x.severityLabel + '] ' + x.type +
        ' · ' + x.title + ' · 节点 ' + x.nodes.join(','));
      lines.push('     ' + String(x.detail || '').replace(/\n/g, ' '));
    });
    if (res.warnings.length) {
      var wc = {};
      res.warnings.forEach(function (w) { wc[w.code] = (wc[w.code] || 0) + 1; });
      lines.push('警告 ' + res.warnings.length + ' 条：' + JSON.stringify(wc));
      res.warnings.forEach(function (w) { lines.push('  ! ' + w.code + ' ' + (w.message || '')); });
    }
    if (res.dropped.length) {
      lines.push('拒收 ' + res.dropped.length + ' 个节点：');
      res.dropped.forEach(function (d) { lines.push('  × ' + d.code + ' ' + (d.message || '')); });
    }
    lines.push('冲突明细 JSON：');
    lines.push(JSON.stringify(c, null, 2).slice(0, 40000));
    return lines.join('\n');
  }

  /* 0 个节点：这不是错误，是一段没有可判定内容的结果。 */
  function emptyPanel(ir, res) {
    var raw = JSON.stringify(ir, null, 2);
    var n = ($('text').value || '').trim().length;
    var dropped = res.dropped || [];
    var lines = [];
    if (dropped.length) {
      lines.push('抽到的节点全部被拒收（' + dropped.length + ' 个），所以没有可判定的内容。');
      lines.push('');
      lines.push('拒收原因：');
      dropped.slice(0, 8).forEach(function (d) {
        lines.push('· ' + d.code + '：' + (d.message || ''));
      });
      if (dropped.length > 8) lines.push('· …还有 ' + (dropped.length - 8) + ' 个，展开下面看完整 IR');
      lines.push('');
      lines.push('最常见的两条：引文在原文里找不到（原文框里不是同一段文字），' +
        '或者模型编了原文里没有的句子。把原文和 IR 对一下，多半能看出是哪一种。');
    } else {
      lines.push('这段没有抽到可判定的内容。');
      lines.push('');
      lines.push('常见原因：');
      lines.push('· 文字太短（当前 ' + n + ' 字），几句话里没有能机械判定的陈述；');
      lines.push('· 这段全是叙述、描写或抒情，没有人物属性、时间先后、数值或规则；');
      lines.push('· 模型没按格式输出，把话讲在 JSON 外面了。');
      lines.push('');
      lines.push('可以换一段更完整的、有人有事有数字的段落再试；' +
        '或者展开下面看看模型到底返回了什么。');
    }
    if (res.warnings.length) {
      lines.push('');
      lines.push('另有警告 ' + res.warnings.length + ' 条，明细在同一次「内核判定」日志里。');
    }
    return '<div class="notice">' + CC.esc(lines.join('\n')) + '</div>' +
      '<details class="panel"><summary>模型返回的 IR（' + raw.length + ' 字符' +
      (dropped.length ? ' · 拒收 ' + dropped.length + ' 个节点' : '') +
      '）</summary><pre class="help">' + CC.esc(raw.slice(0, 8000)) + '</pre></details>';
  }

  /* ---------- 记忆：跨篇、跨章、跨类型复用人的判断 ---------- */

  var MEM_KEY = 'chaincheck.memory.v1';
  var DOC_KEY = 'chaincheck.doc.v1';
  var mem = CC.memory.create();
  var lastKernel = null;   /* 内核结果（含 AI 复核），未套记忆 */
  var lastIR = null;

  function memSummary() {
    var st = CC.memory.stats(mem);
    if (!st.total) return '还没有记忆。你对每条判断的标注会记在这里。';
    return '记忆 ' + st.total + ' 条：确认有问题 ' + st.byVerdict.error +
      ' · 不是问题 ' + st.byVerdict['not-error'] +
      ' · 拿不准 ' + st.byVerdict.unsure +
      '（本篇 ' + st.byScope.doc + ' / 作品 ' + st.byScope.work + ' / 类型 ' + st.byScope.type + '）';
  }

  function renderMemStats() {
    var el = $('memStats');
    if (el) el.textContent = memSummary();
  }

  function loadMemory() {
    var raw = '';
    try { raw = localStorage.getItem(MEM_KEY) || ''; } catch (e) { raw = ''; }
    var p = CC.memory.parse(raw || '{"version":1,"entries":[]}');
    if (p.error) {
      LOG.warn('记忆读不出来，按空记忆继续', p.error);
      mem = CC.memory.create();
      return;
    }
    mem = p.mem;
    if (mem.entries.length) LOG.info('载入记忆', memSummary());
  }

  function saveMemory(why) {
    try { localStorage.setItem(MEM_KEY, JSON.stringify(mem)); }
    catch (e) { LOG.warn('记忆没存下', e.message); }
    renderMemStats();
    if (why) LOG.info('记忆已更新：' + why, memSummary());
  }

  function readDoc() {
    return {
      docKey: ($('docName').value || '').trim(),
      workKey: ($('workName').value || '').trim(),
      typeKey: ($('docType').value || '').trim(),
      baseDate: ($('baseDate').value || '').trim(),
    };
  }

  function saveDoc() {
    try { localStorage.setItem(DOC_KEY, JSON.stringify(readDoc())); } catch (e) { /* 忽略 */ }
  }

  function loadDoc() {
    try {
      var d = JSON.parse(localStorage.getItem(DOC_KEY) || '{}');
      $('docName').value = d.docKey || '';
      $('workName').value = d.workKey || '';
      $('docType').value = d.typeKey || '';
      $('baseDate').value = d.baseDate || '';
    } catch (e) { /* 忽略 */ }
  }

  /* 记忆靠这三个键认亲：同一篇（文档名）、同一部作品、同一类文档。 */
  function memoryCtx(result) {
    var d = readDoc();
    var fallback = (result && result.doc && result.doc.title) || '未命名文档';
    return {
      docKey: d.docKey || fallback,
      workKey: d.workKey,
      typeKey: d.typeKey,
    };
  }

  /* ---------- AI 复核：让会读上下文的那一方发言 ---------- */

  function reviewEnabled() {
    var box = $('useReview');
    return !!(box && box.checked);
  }

  function buildReviewPayload(result, text) {
    var lines = [];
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

  function reviewWithAI(result, text) {
    var cfg = readCfg();
    var payload = buildReviewPayload(result, text);
    var started = Date.now();
    LOG.info('AI 复核请求',
      '候选 ' + result.conflicts.length + ' 条 · 输入 ' + payload.length + ' 字符' +
      '\nmodel=' + cfg.model + ' · Key ' + maskKey(cfg.key));
    LOG.info('AI 复核输入', payload);

    var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 120000);

    return Promise.resolve().then(function () {
      return fetch(cfg.baseUrl + '/chat/completions', {
        method: 'POST',
        signal: ctrl ? ctrl.signal : undefined,
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0,
          messages: [{ role: 'user', content: payload }],
        }),
      });
    }).then(function (res) {
      return res.text().then(function (t) {
        var ms = Date.now() - started;
        if (!res.ok) {
          var e = new Error(httpHint(res.status, t, cfg));
          e.status = res.status;
          e.detail = t.slice(0, 2000);
          throw e;
        }
        LOG.info('AI 复核响应 ' + res.status + ' · ' + ms + 'ms · ' + t.length + ' 字节', t.slice(0, 8000));
        var data;
        try { data = JSON.parse(t); } catch (err) {
          throw new Error('复核接口返回的不是 JSON');
        }
        var msg = data.choices && data.choices[0] && data.choices[0].message;
        if (!msg || typeof msg.content !== 'string') throw new Error('复核返回里没有内容');
        return msg.content;
      });
    }).then(function (content) {
      LOG.info('AI 复核输出原文', content);
      var parsed;
      try { parsed = parseIR(content); } catch (e) {
        throw new Error('AI 复核没有返回 JSON，已跳过复核：' + String(content).slice(0, 120));
      }
      var reviewed = CC.adjudicate(result, parsed);
      LOG.info('AI 复核结果', JSON.stringify(reviewed.review));
      return reviewed;
    }).finally(function () {
      clearTimeout(timer);
    });
  }

  function startReview(result, text) {
    var cfg = readCfg();
    if (!cfg.baseUrl || !cfg.model || !cfg.key) {
      LOG.info('跳过 AI 复核', '配置不完整');
      return;
    }
    if (keyProblem(cfg)) {
      LOG.info('跳过 AI 复核', 'Key 这栏不对');
      return;
    }
    try {
      startReviewInner(result, text);
    } catch (e) {
      LOG.warn('AI 复核没能启动，保留内核结果', (e && e.message) || String(e));
    }
  }

  function startReviewInner(result, text) {
    var status = document.createElement('div');
    status.className = 'working';
    status.textContent = '内核结果已经在了，正在让 AI 通读复核…';
    out.insertBefore(status, out.firstChild);
    reviewWithAI(result, text).then(function (reviewed) {
      lastKernel = reviewed;
      renderResult();
      var st = (reviewed.review && reviewed.review.stats) || {};
      toast('AI 复核完成，已合并意见');
      LOG.info('复核后重新渲染',
        '同意 ' + (st.agree || 0) + ' · 不认同 ' + (st.disagree || 0) +
        ' · 拿不准 ' + (st.unsure || 0) + ' · 新提出 ' + (st.findings || 0) +
        ' · 丢弃 ' + (st.dropped || 0));
    }).catch(function (e) {
      LOG.warn('AI 复核没成功，保留内核结果', (e && e.message) || String(e) + (e && e.detail ? '\n' + e.detail : ''));
      renderResult();
      toast('AI 复核没成功，先给你内核结果');
    });
  }

  /* ---------- 渲染 ---------- */

  function droppedBlock(view) {
    if (!view.dropped || !view.dropped.length) return '';
    var items = view.dropped.slice(0, 12).map(function (d) {
      return '<li><span class="q">' + CC.esc(d.message) + '</span></li>';
    }).join('');
    return '<details><summary>被拒收的 ' + view.dropped.length + ' 个片段</summary><ul class="ev">' + items + '</ul></details>';
  }

  function renderResult() {
    if (!lastKernel) return;
    var ctx = memoryCtx(lastKernel);
    var view = CC.memory.apply(lastKernel, mem, ctx);
    if (view.stats.nodes === 0) {
      out.innerHTML = emptyPanel(lastIR || {}, view) + droppedBlock(view);
      return;
    }
    out.innerHTML = CC.toHTML(view) + droppedBlock(view);
  }

  function runWith(ir, source) {
    var src = source || '手动 IR';
    var text = $('text').value.trim();
    if (text) ir.doc = Object.assign({}, ir.doc || {}, { text: text });
    var base = ($('baseDate').value || '').trim();
    if (base) ir.doc = Object.assign({}, ir.doc, { baseDate: base });
    var res = CC.run(ir);
    lastIR = ir;
    lastKernel = res;
    LOG.info('内核判定（来源：' + src + '）',
      res.conflicts.length + ' 处冲突 · ' + res.stats.nodes + ' 个节点 · 拒收 ' + res.dropped.length +
      '\n原文 ' + text.length + ' 字 · IR ' + JSON.stringify(ir).length + ' 字符' +
      '\n记忆范围 ' + JSON.stringify(memoryCtx(res)) + '\n' + summarizeResult(res));
    renderResult();
    if (res.stats.nodes > 0 && res.conflicts.length && reviewEnabled()) {
      startReview(res, text);
    }
    return res;
  }

  /* ---------- 标注：人说了算 ---------- */

  $('out').addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('button[data-act]') : null;
    if (!btn) return;
    var card = btn.closest('.card');
    var cid = card && card.getAttribute('data-cid');
    if (!cid || !lastKernel) return;
    var conflict = null;
    lastKernel.conflicts.forEach(function (c) { if (c.id === cid) conflict = c; });
    if (!conflict) return;

    var act = btn.getAttribute('data-act');
    var ctx = memoryCtx(lastKernel);
    var item = {
      ctx: ctx,
      fingerprint: CC.memory.fingerprint(conflict),
      exact: CC.memory.exactKey(conflict),
      title: conflict.title,
      at: new Date().toISOString(),
    };

    if (act === 'reset') {
      mem = CC.memory.forget(mem, item);
      saveMemory('撤销标注：' + conflict.title);
      toast('已恢复显示');
    } else {
      item.verdict = act;
      mem = CC.memory.recordAll(mem, item);
      saveMemory('标注「' + CC.memory.VERDICT_LABEL[act] + '」：' + conflict.title);
      toast('已记下：' + CC.memory.VERDICT_LABEL[act]);
    }
    renderResult();
  });

  /* ---------- 记忆文件 ---------- */

  function memoryFileName() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return 'chaincheck-memory-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
      '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
  }

  $('memExport').addEventListener('click', function () {
    var text = JSON.stringify({ version: CC.MEMORY_VERSION, entries: mem.entries }, null, 2);
    var name = memoryFileName();
    var path = '';
    if (window.ChainBridge && window.ChainBridge.saveFile) {
      try { path = window.ChainBridge.saveFile(name, text); } catch (e) { path = ''; }
    }
    if (path) {
      LOG.info('记忆已导出', path + ' · ' + mem.entries.length + ' 条');
      toast('已保存：' + path);
      return;
    }
    try {
      var blob = new Blob([text], { type: 'application/json;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      toast('已下载 ' + name);
    } catch (e) {
      copyText(text, '这台设备不能存文件，已复制记忆内容');
    }
  });

  $('memImport').addEventListener('click', function () { $('memFile').click(); });

  $('memFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    if (!f) return;
    var reader = new FileReader();
    reader.onload = function () {
      var p = CC.memory.parse(String(reader.result));
      if (p.error) {
        LOG.error('记忆文件不可用', p.error);
        toast('这个文件不是记忆文件');
        return;
      }
      var before = CC.memory.stats(mem).total;
      mem = CC.memory.merge(mem, p.mem);
      saveMemory('导入 ' + f.name);
      renderResult();
      toast('已合并 ' + (CC.memory.stats(mem).total - before) + ' 条记忆');
    };
    reader.onerror = function () { toast('读文件失败'); };
    reader.readAsText(f);
  });

  $('memClear').addEventListener('click', function () {
    mem = CC.memory.create();
    try { localStorage.removeItem(MEM_KEY); } catch (e) { /* 忽略 */ }
    saveMemory('清空全部记忆');
    renderResult();
    toast('记忆已清空');
  });

  ['docName', 'workName', 'docType', 'baseDate'].forEach(function (id) {
    $(id).addEventListener('change', function () {
      saveDoc();
      renderResult();
      LOG.info('文档归属改为 ' + JSON.stringify(readDoc()));
    });
  });

  $('ai').addEventListener('click', function () {
    var btn = this;
    var text = $('text').value.trim();
    if (!text) {
      notice('先贴原文或选择一个文件。');
      $('text').focus();
      return;
    }
    if (text.length > 20000) {
      notice('超过 2 万字，请分章送检：一次一章，效果最好。');
      return;
    }
    if (text.length < 30) LOG.warn('原文偏短，可能抽不出内容', text.length + ' 字：' + text);
    btn.disabled = true;
    btn.textContent = 'AI 抽取中…';
    out.innerHTML = '<div class="working">正在请模型抽取中间语言，通常需要 10–40 秒</div>';
    extractWithAI(text).then(function (ir) {
      $('ir').value = JSON.stringify(ir, null, 2);
      $('irPanel').open = true;
      var res = runWith(ir, 'AI 抽取');
      save();
      if (res.stats.nodes === 0) toast('抽取完成，但没抽到内容');
      else if (reviewEnabled() && res.conflicts.length) toast('内核结果已出，AI 正在复核');
      else toast('抽取完成，已在本地判定');
      if (out.scrollIntoView) out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }).catch(failAi).finally(function () {
      btn.disabled = false;
      btn.textContent = 'AI 抽取并检查';
    });
  });

  $('run').addEventListener('click', function () {
    var raw = $('ir').value.trim();
    if (!raw) return notice('还没有 IR。点上面的「AI 抽取并检查」，或手动粘贴 JSON。');
    var ir;
    try {
      ir = JSON.parse(raw);
    } catch (e) {
      return showError('JSON 解析失败：' + e.message + '\n\n常见原因：AI 输出里带了说明文字，只保留最外层大括号里的内容。', raw.slice(0, 2000));
    }
    try {
      runWith(ir, '手动 IR');
    } catch (e) {
      return showError(e.message, raw.slice(0, 2000));
    }
    save();
  });

  $('samples').addEventListener('change', function () {
    var id = this.value;
    this.value = '';
    if (!id) return;
    var c = CASES.filter(function (x) { return x.id === id; })[0];
    if (!c) return;
    $('text').value = c.text;
    $('ir').value = JSON.stringify(c.ir, null, 2);
    countChars();
    try {
      runWith(JSON.parse($('ir').value), '样例 ' + c.id + '（' + c.name + '）');
    } catch (e) {
      showError(e.message);
    }
  });

  function copyText(text, okMsg) {
    var done = function () { toast(okMsg); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast('复制失败，请手动全选'); }
      document.body.removeChild(ta);
    }
  }

  $('copy').addEventListener('click', function () { copyText(PROMPT, '提示词已复制'); });

  $('clear').addEventListener('click', function () {
    $('text').value = '';
    $('ir').value = '';
    out.innerHTML = '';
    countChars();
    save();
  });

  function save() {
    try {
      localStorage.setItem('chaincheck.text', $('text').value);
      localStorage.setItem('chaincheck.ir', $('ir').value);
    } catch (e) { /* 隐私模式下忽略 */ }
  }

  function restore() {
    try {
      var t = localStorage.getItem('chaincheck.text');
      var i = localStorage.getItem('chaincheck.ir');
      if (t) $('text').value = t;
      if (i) $('ir').value = i;
    } catch (e) { /* 忽略 */ }
  }

  $('text').addEventListener('input', function () { countChars(); save(); });
  $('ir').addEventListener('input', save);

  /* 导出文件头部的环境信息。写进去的都是排查要用的，不含密钥。 */
  function logMeta() {
    var cfg = { baseUrl: '', model: '', key: '' };
    try { cfg = readCfg(); } catch (e) { /* 忽略 */ }
    var lines = [];
    lines.push('应用 chaincheck v' + CC.VERSION + ' · 契约 v' + CC.CONTRACT_VERSION);
    lines.push('页面 ' + String(location.href));
    lines.push('UA ' + navigator.userAgent);
    if (window.ChainBridge && window.ChainBridge.info) {
      try { lines.push('原生 ' + window.ChainBridge.info()); } catch (e) { lines.push('原生 取不到：' + e.message); }
    } else {
      lines.push('原生 浏览器模式（无原生桥）');
    }
    lines.push('接口 ' + (cfg.baseUrl || '（未填）') +
      ' · 模型 ' + (cfg.model || '（未填）') +
      ' · Key ' + maskKey(cfg.key || ''));
    lines.push('文档归属 ' + JSON.stringify(readDoc()) +
      ' · 记忆 ' + CC.memory.stats(mem).total + ' 条');
    lines.push('当前原文 ' + ($('text').value || '').trim().length + ' 字 · IR 框 ' + ($('ir').value || '').length + ' 字符');
    return lines;
  }

  function logFileName() {
    var d = new Date();
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return 'chaincheck-' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' +
      p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + '.log';
  }

  /* 存成 .log 文件交给用户，而不是让他复制一大段出来。 */
  function exportLog() {
    var text = LOG.text(logMeta());
    var name = logFileName();
    var path = '';
    if (window.ChainBridge && window.ChainBridge.saveFile) {
      try { path = window.ChainBridge.saveFile(name, text); } catch (e) { path = ''; }
    }
    if (path) {
      $('logPath').textContent = '已保存：' + path;
      LOG.info('日志已导出为文件', path + ' · ' + text.length + ' 字符 · ' + LOG.count() + ' 条');
      toast('已保存：' + path);
      return;
    }
    try {
      var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      LOG.info('日志已下载', name + ' · ' + text.length + ' 字符 · ' + LOG.count() + ' 条');
      toast('已下载 ' + name);
      return;
    } catch (e) {
      copyText(text, '这台设备不能存文件，已复制，粘贴发我');
    }
  }

  $('logFile').addEventListener('click', exportLog);
  $('logCopy').addEventListener('click', function () { copyText(LOG.text(logMeta()), '日志已复制'); });
  $('logShare').addEventListener('click', function () {
    var text = LOG.text(logMeta());
    if (window.ChainBridge && window.ChainBridge.share) {
      try { window.ChainBridge.share(text); return; } catch (e) { LOG.warn('原生分享不可用', e.message); }
    }
    copyText(text, '日志已复制（这台设备没有分享通道）');
  });
  $('logClear').addEventListener('click', function () { LOG.clear(); toast('日志已清空'); });

  restore();
  countChars();

  var bootAt = (window.performance && performance.now) ? performance.now() : 0;
  LOG.info('启动 chaincheck v' + CC.VERSION,
    '契约 v' + CC.CONTRACT_VERSION + ' · 语料 ' + CASES.length + ' 篇 · 提示词 ' + PROMPT.length + ' 字符' +
    '\n页面 ' + String(location.href));
  LOG.info('浏览器 ' + navigator.userAgent);
  if (window.ChainBridge) {
    try { LOG.info('原生 ' + window.ChainBridge.info()); } catch (e) { LOG.warn('原生桥不可用', e.message); }
    try {
      var crash = window.ChainBridge.takeCrash();
      if (crash) LOG.error('上次运行原生崩溃', crash);
    } catch (e) { /* 忽略 */ }
  } else {
    LOG.info('浏览器模式：无原生桥，日志用「导出日志文件」或「复制」');
  }

  loadDoc();
  loadMemory();
  renderMemStats();
  if (bootAt && window.performance && performance.now) {
    LOG.info('界面就绪', '脚本执行 + 首次渲染 ' + Math.round(performance.now() - bootAt) + 'ms');
  }

  var hasKey = loadCfg();
  if (!hasKey) $('aiPanel').open = true;
})();
