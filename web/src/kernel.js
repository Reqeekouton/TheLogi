/*
 * 内核接入：按固定顺序副作用导入 7 个内核文件 + 法律方言（kernel/law.js），
 * 再挂上法律扩展包（packs/law.js，1.0.4）。
 * 内核文件本身不改，它们挂在 globalThis.ChainKernel 上。
 * 顺序沿用旧 build.js：api 要先于 report（渲染器注册依赖它）。
 * law.js 只注册 chain-law/0.1 方言；扩展包由下面显式挂上。
 */
import '../../kernel/core.js';
import '../../kernel/check.js';
import '../../kernel/smt.js';
import '../../kernel/api.js';
import '../../kernel/memory.js';
import '../../kernel/adjudicate.js';
import '../../kernel/report.js';
import '../../kernel/law.js';
/*
 * packs/law.js 的写法：Node（require）下 module.exports = PACK；
 * 浏览器（无 module）下若全局已有 ChainKernel 会自己 CC.use(PACK)，并把包挂在
 * globalThis.ChainLawPack（见 ir/law/SPEC.md）。
 * Vite / vitest 里 `module` 可能存在，所以它可能只导出、不自己挂。
 * 这里按三种来源找包对象，统一用 packs() 查重后 CC.use 一次，不重复挂：
 *   - 命名空间里的 default / module.exports（CJS 互操作）
 *   - globalThis.ChainLawPack（浏览器端自己挂完留下的）
 *   - 已挂上（packs() 里有 law）就直接跳过
 */
import * as lawPackModule from '../../packs/law.js';

export const CC = globalThis.ChainKernel;

function lawPackFromModule(ns) {
  if (!ns) return null;
  if (ns.default && ns.default.id === 'law') return ns.default;
  if (ns['module.exports'] && ns['module.exports'].id === 'law') return ns['module.exports'];
  const keys = Object.keys(ns);
  for (let i = 0; i < keys.length; i += 1) {
    const v = ns[keys[i]];
    if (v && typeof v === 'object' && v.id === 'law' && Array.isArray(v.checkers)) return v;
  }
  if (ns.id === 'law' && Array.isArray(ns.checkers)) return ns;
  return null;
}

(function ensureLawPack() {
  if (typeof CC.use !== 'function' || typeof CC.packs !== 'function') return;
  if (CC.packs().some(function (p) { return p && p.id === 'law'; })) return;
  const pack = lawPackFromModule(lawPackModule) || globalThis.ChainLawPack || null;
  if (!pack) return;
  try { CC.use(pack); } catch (e) { /* 重复 id / 校验失败：不阻断启动，法律模式会在运行时报可读错误 */ }
})();
