/*
 * 运行日志：本机留存，出问题一键分享。
 * 数据键 chaincheck.log.v1 与旧版一致；界面只读 log 这个 reactive 对象。
 */
import { reactive } from 'vue';

const KEY = 'chaincheck.log.v1';
const MAX_ITEMS = 1200;
const MAX_CHARS = 2400000;
const MAX_MSG = 4000;
const MAX_EXTRA = 120000;

let items = [];
let chars = 0;
let renderTimer = 0;

export const log = reactive({
  view: '（还没有日志）',
  count: 0,
  errors: 0,
});

function sizeOf(r) {
  return (r.msg ? r.msg.length : 0) + (r.extra ? r.extra.length : 0);
}

try {
  const saved = JSON.parse(localStorage.getItem(KEY) || '[]');
  if (Array.isArray(saved)) {
    saved.forEach(function (r) {
      if (!r || !r.t || !r.msg) return;
      items.push(r);
      chars += sizeOf(r);
    });
  }
} catch (e) {
  items = [];
  chars = 0;
}

function pad(n) {
  return n < 10 ? '0' + n : String(n);
}

function stamp() {
  const d = new Date();
  return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' +
    pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) +
    '.' + String(d.getMilliseconds() + 1000).slice(1);
}

function trimmed(n, cap) {
  return items.slice(-n).map(function (r) {
    const c = { t: r.t, level: r.level, msg: String(r.msg).slice(0, 600) };
    if (r.extra) c.extra = String(r.extra).slice(0, cap);
    return c;
  });
}

/* localStorage 只有几 MB：先试全量，装不下就逐级压缩。 */
function persist() {
  const attempts = [items, trimmed(400, 800), trimmed(150, 300), trimmed(60, 150)];
  for (let i = 0; i < attempts.length; i += 1) {
    try {
      localStorage.setItem(KEY, JSON.stringify(attempts[i]));
      return;
    } catch (e) { /* 配额满了，降级再试 */ }
  }
  try { localStorage.removeItem(KEY); } catch (e) { /* 放弃持久化 */ }
}

export function render() {
  const tail = items.slice(-150);
  log.view = tail.length
    ? tail.map(function (r) {
        let line = '[' + r.t + '] ' + String(r.level).toUpperCase() + ' ' + r.msg;
        if (r.extra) {
          const parts = String(r.extra).split('\n');
          line += '\n    ' + parts.slice(0, 14).join('\n    ');
          if (parts.length > 14) {
            line += '\n    …（还有 ' + (parts.length - 14) + ' 行，导出文件看全文）';
          }
        }
        return line;
      }).join('\n')
    : '（还没有日志）';
  log.count = items.length;
  log.errors = items.filter(function (r) { return r.level === 'error'; }).length;
}

/* 日志一多，每次 add 都重排 DOM 在老手机上很贵：合并到 150ms 内一次。 */
function scheduleRender() {
  if (renderTimer) return;
  renderTimer = setTimeout(function () {
    renderTimer = 0;
    render();
  }, 150);
}

function add(level, msg, extra) {
  const rec = { t: stamp(), level: level, msg: String(msg).slice(0, MAX_MSG) };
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

export const LOG = {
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
    let head = ['=== 链检 ChainCheck 运行日志 ==='];
    if (meta && meta.length) head = head.concat(meta);
    head.push('导出时间 ' + new Date().toString());
    head.push('记录条数 ' + items.length);
    head.push('');
    const body = items.map(function (r) {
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
  },
  items: function () { return items.slice(); },
};
