/*
 * 入口：先加载内核（副作用导入），再挂载 Vue。
 */
import './kernel.js';
import './styles/tokens.css';
import './styles/app.css';

import { createApp } from 'vue';
import App from './App.vue';
import { LOG } from './store.js';

window.addEventListener('error', function (e) {
  LOG.error('脚本错误：' + (e.message || '未知'),
    (e.filename || '') + ':' + (e.lineno || '') + (e.error && e.error.stack ? '\n' + e.error.stack : ''));
});
window.addEventListener('unhandledrejection', function (e) {
  const r = e.reason;
  LOG.error('未处理的 Promise：' + ((r && r.message) || r), (r && r.stack) || '');
});
(function () {
  const orig = console.error.bind(console);
  console.error = function () {
    try { LOG.error(Array.prototype.map.call(arguments, String).join(' ')); } catch (e) { /* 忽略 */ }
    orig.apply(console, arguments);
  };
})();

createApp(App).mount('#app');
