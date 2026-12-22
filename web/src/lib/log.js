/*
 * 运行日志：默认只留在本机。
 * 1.0.6 起：
 *   - APK 里每条日志追加到应用私有目录（原生按天分文件，保留 7 天，自动清理旧文件）；
 *     不再往 localStorage 大规模存；界面只保留最近若干条做显示。
 *   - 浏览器里（没有原生桥）仍存 localStorage，但只留小体量，避免 2.4MB 的日志。
 *   - 只有用户点「导出」时，才把全部日志合并写到公共「下载」目录（见 exportFile.js）。
 * 每条日志也做了体积控制：extra 上限从 120000 降到 6000，超长内容只留开头。
 */
import { reactive } from 'vue';
import { logAppend as nativeAppend, hasNativeLog } from './native.js';

const KEY = 'chaincheck.log.v1';
const MAX_ITEMS = 600;        /* 界面内存里保留的条数 */
const MAX_CHARS = 400000;     /* 浏览器 localStorage 上限 */
const MAX_MSG = 600;          /* 单条标题 */
const MAX_EXTRA = 6000;       /* 单条附加内容上限 */
const DISPLAY_TAIL = 120;     /* 界面显示最近多少条 */
const MAX_LINES_SHOWN = 8;    /* 每条附加内容在界面里显示几行 */

let items = [];
let chars = 0;
let renderTimer = 0;
let nativeMode = false;

export const log = reactive({
  view: '（还没有日志）',
  count: 0,
  errors: 0,
  store: 'local', /* 'native' = 应用私有目录；'local' = 浏览器 localStorage */
});

function sizeOf(r) {
  return (r.msg ? r.msg.length : 0) + (r.extra ? r.extra.length : 0);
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
    const c = { t: r.t, level: r.level, msg: String(r.msg).slice(0, 300) };
    if (r.extra) c.extra = String(r.extra).slice(0, cap);
    return c;
  });
}

/* 浏览器兜底：localStorage 只有几 MB，先试全量，装不下就逐级压缩。 */
function persist() {
  if (nativeMode) return; /* 原生模式下不进 localStorage，私有目录才是主存储 */
  const attempts = [items, trimmed(300, 600), trimmed(120, 300), trimmed(60, 120)];
  for (let i = 0; i < attempts.length; i += 1) {
    try {
      localStorage.setItem(KEY, JSON.stringify(attempts[i]));
      return;
    } catch (e) { /* 配额满了，降级再试 */ }
  }
  try { localStorage.removeItem(KEY); } catch (e) { /* 放弃持久化 */ }
}

export function render() {
  const tail = items.slice(-DISPLAY_TAIL);
  log.view = tail.length
    ? tail.map(function (r) {
        let line = '[' + r.t + '] ' + String(r.level).toUpperCase() + ' ' + r.msg;
        if (r.extra) {
          const parts = String(r.extra).split('\n');
          line += '\n    ' + parts.slice(0, MAX_LINES_SHOWN).join('\n    ');
          if (parts.length > MAX_LINES_SHOWN) {
            line += '\n    …（还有 ' + (parts.length - MAX_LINES_SHOWN) + ' 行，导出文件看全文）';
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
    const s = String(extra);
    rec.extra = s.length > MAX_EXTRA
      ? s.slice(0, MAX_EXTRA) + '\n…（内容过长，已截断 ' + (s.length - MAX_EXTRA) + ' 字符）'
      : s;
  }
  items.push(rec);
  chars += sizeOf(rec);
  while (items.length > MAX_ITEMS || (chars > MAX_CHARS && items.length > 1)) {
    chars -= sizeOf(items.shift());
  }
  /* APK：逐条追加到应用私有目录（原生端按天分文件、7 天自动清理）。 */
  if (nativeMode) {
    const line = '[' + rec.t + '] ' + String(rec.level).toUpperCase() + ' ' + rec.msg +
      (rec.extra ? '\n    ' + rec.extra.split('\n').join('\n    ') : '') + '\n';
    try { nativeAppend(line); } catch (e) { /* 写文件失败不影响界面 */ }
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

/* 启动：原生模式先标记，浏览器模式再从 localStorage 恢复旧日志。 */
try {
  nativeMode = hasNativeLog();
  log.store = nativeMode ? 'native' : 'local';
} catch (e) { nativeMode = false; }
if (!nativeMode) {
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
}

export const LOG = {
  info: function (msg, extra) { add('info', msg, extra); },
  warn: function (msg, extra) { add('warn', msg, extra); },
  error: function (msg, extra) { add('error', msg, extra); },
  render: render,
  count: function () { return items.length; },
  isNativeStore: function () { return nativeMode; },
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
