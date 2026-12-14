/*
 * 链检 ChainCheck — 旧机型兼容层
 *
 * 为什么需要：Android 5~7 上的系统 WebView 可能是 2014~2016 年的版本，
 * 缺 Object.assign / Element.closest / padStart / includes 这些很基础的东西。
 * 这里只补最小的几个，不引第三方库（内核零依赖是纪律）。
 *
 * 真正缺 Promise / fetch 的机器（WebView < 42）补不了，直接给一句人话。
 */
(function (w) {
  'use strict';

  var d = w.document;

  if (!Object.assign) {
    Object.assign = function (target) {
      if (target === null || target === undefined) {
        throw new TypeError('Cannot convert undefined or null to object');
      }
      var to = Object(target);
      for (var i = 1; i < arguments.length; i += 1) {
        var src = arguments[i];
        if (!src) continue;
        for (var k in src) {
          if (Object.prototype.hasOwnProperty.call(src, k)) to[k] = src[k];
        }
      }
      return to;
    };
  }

  if (!String.prototype.padStart) {
    String.prototype.padStart = function (len, pad) {
      var s = String(this);
      var p = pad === undefined ? ' ' : String(pad);
      if (s.length >= len || !p) return s;
      var need = len - s.length;
      var fill = '';
      while (fill.length < need) fill += p;
      return fill.slice(0, need) + s;
    };
  }

  if (!Array.prototype.includes) {
    Array.prototype.includes = function (x) { return this.indexOf(x) !== -1; };
  }

  if (!Element.prototype.closest) {
    Element.prototype.closest = function (sel) {
      var el = this;
      while (el && el.nodeType === 1) {
        if (el.matches && el.matches(sel)) return el;
        el = el.parentElement;
      }
      return null;
    };
  }

  if (!Array.prototype.find) {
    Array.prototype.find = function (fn, thisArg) {
      for (var i = 0; i < this.length; i += 1) {
        if (fn.call(thisArg, this[i], i, this)) return this[i];
      }
      return undefined;
    };
  }

  /* 补不了的情况：单独一条横幅，绝不去覆盖结果区（结果来自内核，不许被兼容层动）。 */
  if (!w.Promise || !w.fetch) {
    var warn = function () {
      if (d.getElementById('unsupported')) return;
      var box = d.createElement('div');
      box.id = 'unsupported';
      box.className = 'err';
      box.textContent = '这台手机的浏览器内核太旧，缺少 Promise / fetch：AI 抽取用不了，' +
        '但手动粘贴 IR 后本地判定仍然可用。\n\n' +
        '到应用商店更新「Android System WebView」或「Chrome」即可恢复 AI 功能。';
      var header = d.querySelector('header');
      if (header && header.parentNode) header.parentNode.insertBefore(box, header.nextSibling);
      else d.body.insertBefore(box, d.body.firstChild);
    };
    if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', warn);
    else warn();
  }
})(window);
