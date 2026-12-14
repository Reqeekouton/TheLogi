/*
 * chaincheck kernel — index.js
 * Node 端聚合入口。浏览器端由 build.js 按同一顺序拼接七个文件，
 * 共享 globalThis.ChainKernel。
 */
'use strict';

require('./core.js');
require('./check.js');
require('./smt.js');
require('./api.js');
require('./memory.js');
require('./adjudicate.js');
require('./report.js');

module.exports = globalThis.ChainKernel;
