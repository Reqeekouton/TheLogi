/*
 * 内核接入：按固定顺序副作用导入 7 个内核文件。
 * 内核文件本身不改，它们挂在 globalThis.ChainKernel 上。
 * 顺序沿用旧 build.js：api 要先于 report（渲染器注册依赖它）。
 */
import '../../kernel/core.js';
import '../../kernel/check.js';
import '../../kernel/smt.js';
import '../../kernel/api.js';
import '../../kernel/memory.js';
import '../../kernel/adjudicate.js';
import '../../kernel/report.js';

export const CC = globalThis.ChainKernel;
