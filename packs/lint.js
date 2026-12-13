/*
 * packs/lint.js — 扩展包示例（也是预留接口的验收样本）
 *
 * 演示三件事：
 *   1. 注册一个检查器，用自己的命名空间产出冲突
 *   2. 注册一个渲染器，只读 Result 契约
 *   3. 完全不碰内核：不需要改 check.js，不需要改 report.js
 *
 * 用法：
 *   const CC = require('./kernel/index.js');
 *   CC.use(require('./packs/lint.js'));
 */
'use strict';

var MAX_QUOTE = 60;

module.exports = {
  id: 'lint',
  name: '引文规范',
  version: '0.1.0',
  requires: 'chain-ir/0.1',

  checkers: [{
    id: 'quote_length',
    run: function (index, out) {
      index.nodes.forEach(function (n) {
        if (!n.quote || n.quote.length <= MAX_QUOTE) return;
        out.push({
          type: 'lint:quote_too_long',
          severity: 3,
          nodes: [n.id],
          title: '引文过长（' + n.quote.length + ' 字）',
          detail: '这条引文有 ' + n.quote.length + ' 字，超出 ' + MAX_QUOTE + ' 字上限。',
          suggestion: '把引文截到最有代表性的一段，报告里才看得清位置。',
        });
      });
    },
  }],

  renderers: [{
    id: 'lint:summary',
    ext: 'txt',
    render: function (result) {
      var n = result.conflicts.filter(function (c) {
        return String(c.source).indexOf('plugin:lint/') === 0;
      }).length;
      return '引文规范：' + (n ? n + ' 处待改' : '全部合格');
    },
  }],
};
