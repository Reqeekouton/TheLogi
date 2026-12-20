# 内核契约（chaincheck kv/1）

这份文档规定**哪些东西不能动、哪些东西已经预留、哪些东西可以扩展**。
改内核之前先读这里；契约变了要动 `CC.CONTRACT_VERSION`。

---

## 一、三层

```
AI ──▶ 方言层 chain-ir/0.1（可换、可加）
          │  CC.normalize(raw)
          ▼
       内部模型（内核唯一认识的东西）
          │  CC.check(index)
          ▼
       冲突集 ──▶ Result 契约 ──▶ 渲染器（插件）──▶ 文本 / HTML / JSON
```

- **方言层**是「半层」：它是约定，不是地基。换 IR 版本、加法律方言，都在这里。
- **内核**只认内部模型，不认任何 IR 拼写。
- **渲染器**只认 `Result`，不认内部模型。

### 0.5 之后多出的两层

```
内核候选（机械、必中、可复现）
   │  CC.adjudicate(result, review)   ← AI 通读上下文后的意见（数据，不是代码）
   ▼
带 AI 意见的冲突集
   │  CC.memory.apply(result, mem, ctx)  ← 人的标注记忆
   ▼
带可信度的 Result ──▶ 分区渲染（需要处理 / 值得看一眼 / 仅供参考 / 已收起）
```

**分工的硬边界**（这是本项目最重要的一条产品规则）：

| | AI 能做什么 | AI 不能做什么 |
|---|---|---|
| 判断 | 说这条成立 / 不成立 / 拿不准，说清为什么 | 把任何一条判成 1 级硬矛盾 |
| 发现 | 提出内核没看见的问题 | 提出没有原文引文的问题 |
| 影响 | 影响可信度 | 改变严重度、删除冲突 |

- AI 提出的问题（`type: 'ai_finding'`）最高 **2 级**。1 级只能由内核规则给出。
- AI 说"不是问题"时，冲突**不删**，只把可信度压下去，最后交给人拍板。
- AI 的引文在原文里定位不到 → 整条丢弃（`review_finding_no_quote`），或依据作废（`review_quote_not_found`）。
- **记忆只动可信度，不动严重度**。人标注"不是问题"的条目进 `hidden` 折叠区，不消失。

### 时间的两条轴（1.0 起）

| | `time` | `storyTime` |
|---|---|---|
| 含义 | 叙事序位（读者读到的第几段） | 故事时间（哪天） |
| 谁用 | `attributes` 归组、`claims` 判断阅读顺序 | `order` 的先后校验与成环检测 |
| 不填 | 允许 | 允许，**不填就不做时间校验** |

- 时间判定只在两边都能解析成**真实日期**时才做；否则记 `time_unresolved` 警告，不报冲突。
- 日历是纯整数运算（`CC.dayOfDate` / `CC.dateOfDay` / `CC.parseDate`），不看系统时钟。
- 时间表达式成环报 `time_cycle`（1 级），靠显式环检测，不靠递归崩栈。
- 1.0 移除了 `time_tie`：同一日期不等于"不能分先后"，它只会制造误报。

---

## 二、地基：不可插拔

这四条在**任何方言、任何插件**之上都成立，插件无权改变。

| 不变量 | 含义 | 由谁保证 |
|---|---|---|
| `quote_located` | 每个节点必须带能在原文定位的引文，定位不到就丢弃 | `core.js` |
| `severity_three` | 严重度只有 1 硬矛盾 / 2 缺前提 / 3 弱不一致 | `check.js` |
| `deterministic` | 同一份 IR 永远产出同一份报告 | 纯函数纪律 |
| `traceable` | 每条冲突都能回溯到引文和行号 | `api.js` 的 `buildEvidence` |

### 纯函数纪律

`kernel/*.js`（除 `index.js`）**禁止**出现：

`document` `window` `localStorage` `sessionStorage` `fetch(` `XMLHttpRequest`
`require(` `process.` `new Date` `Date.now` `Math.random` `eval(` `new Function`

有 `test/contract.js` 扫描源码强制执行。破了这条，内核就不可测、不可复现、不能跨平台。

---

## 三、冻结接口

这些函数/常量的**语义**冻结。可以修 bug，不能改契约；改名或改行为必须升 `CONTRACT_VERSION`。

| 名称 | 签名 | 说明 |
|---|---|---|
| `CC.VERSION` | `string` | 内核版本 |
| `CC.IR_VERSION` | `string` | 默认方言版本 |
| `CC.CONTRACT_VERSION` | `number` | 本契约版本，当前 `4` |
| `CC.PACK_MAX_SEVERITY` | `number` | 插件能给出的最高严重度，当前 `2`（1 级只归内核） |
| `CC.SEVERITY` | `{HARD:1,MISSING:2,WEAK:3}` | 严重度 |
| `CC.SEVERITY_LABEL` | `{1,2,3}→string` | 中文名 |
| `CC.KIND_LABELS` | `{kind}→string` | 节点类型名 |
| `CC.CORE_TYPES` | `Set<string>` | 核心冲突类型，插件不得冒用 |
| `CC.locate` | `(text, quote, nth) → int` | 引文定位，找不到 `-1` |
| `CC.comparable` / `CC.sameValue` / `CC.formatValue` | 见源码 | 值比较与展示 |
| `CC.normalize` | `(raw) → Index` | 方言 → 内部模型 |
| `CC.check` | `(index, opts?) → {conflicts, stats, warnings}` | 判定 |
| `CC.run` | `(raw, opts?) → Result` | 一站式 |
| `CC.assemble` | `(index, conflicts, extra?) → Result` | 组装 Result |
| `CC.evidence` | `(result, conflict) → Evidence[]` | 取证据 |
| `CC.summaryLine` | `(result) → string` | 一句话结论 |

### 内部模型（Index）

```
{ title, text, hasText, predicates,
  terms: Map<id,{id,name,exclusive[]}>,
  nodes: Node[], byId: Map<id,Node>,
  edges: [{from,to,rel}], rules: [{id,if[],then[]}],
  warnings: [], dropped: [],
  /* 1.0.4 起：方言 normalize 可以额外挂上的字段（核心不读，检查器读）。 */
  dialect?: string,
  node.ext?: object,                      // 方言字段（核心不读，扩展包检查器读）
  parties?: [{id,name,aliases[],role}], clauses?: [{id,number,title,level,parent}] }
```

`Node` 固定字段：`id kind quote span time subject predicate value unit
ref def term target requires[] confidence`。
**方言负责把它的字段映射到这些名字上。**
方言特有字段挂在 `Node.ext`（普通对象，1.0.4 起 `chain-law/0.1` 使用），
核心不读，扩展包检查器读。

### Result 契约

```
{ contract, version, ir,
  doc: { title },
  stats: { nodes, dropped, conflicts, bySeverity: {1,2,3} },
  conflicts: [{ id, type, severity, severityLabel, source,
                title, detail, suggestion,
                keys,                       // 语义键，记忆与指纹用
                confidence, confidenceLabel, confidenceReasons,
                ai: { verdict, why, quote, verified } | undefined,
                userVerdict,
                nodes: [id], evidence: [{id,kind,kindLabel,quote,ref,line,time}] }],
  shown: [], hidden: [],   // 套了记忆之后的可见 / 折叠分组
  review: { version, stats },   // AI 复核统计（同意/不认同/拿不准/新提/丢弃）
  warnings: [], dropped: [],
  index }        // 过渡字段，插件不得依赖
```

**渲染器只能读它上面的字段**，`index` 只为 alpha 兼容保留，插件用它会随版本失效。

**空 IR 不是错误**（0.4.1 起）：`nodes` 是空数组时照常返回 Result（0 冲突），
并在 `warnings` 里加一条 `{ code: 'no_nodes' }`。只有 `nodes` **不是数组**才抛 `IR_INVALID`。
这么定是因为"这段没有可判定的内容"是数据，不是程序错误——报异常会让上层无法区分
"模型什么都没抽到"和"调用方把 IR 拼错了"。

---

## 四、预留接口

形状已定，实现可以很薄，但不要改形状。

### 1. 方言注册（半层）

```js
CC.registerDialect('chain-ir/0.2', {
  normalize: function (raw) { /* → 内部模型 */ }
});
CC.dialectIds();        // ['chain-ir/0.1']
CC.normalize(raw);      // 按 raw.ir 分发，未知版本抛 IR_INVALID
```

新增 IR 版本的唯一合法入口。内核其他文件不允许再读 `raw.ir`。

已注册的方言（1.0.4 起）：`chain-ir/0.1`（`core.js`）与 `chain-law/0.1`（`kernel/law.js`，
法律条款方言，规范见 `ir/law/SPEC.md`）。`chain-law/0.1` 的 normalize 把方言字段映射到
内部模型：节点 `kind` 按映射表落到 `event` / `attr` / `definition` / `claim` / `neg`，
方言字段（`modality/action/condition/exception/cites/deadline/scope/clause/article/basis`）
挂在 `node.ext`；`index.parties` / `index.clauses` 原样保留；`index.dialect = 'chain-law/0.1'`。
**悬挂引用保留给检查器**：`ref` / `cites` 指向不存在的条款时节点不丢弃，只记
`ref_dangling` 警告，由扩展包检查器报 `law:ref_missing`。

`deadline` 节点映射成内核 `attr`（为了沿用核心的节点结构），但期限不是「同一属性两个取值」：
`kernel/law.js` 给它们的 `predicate` 加 `law:` 前缀（如 `law:通知期`），且
`checkAttributes` 对带 `ext.deadline` 的 attr 节点不做属性归组——两者同为双保险，
核心不会把两个期限报成 `value_drift`，期限冲突统一交给 `packs/law.js` 的
`law:deadline_conflict`。

`Result.ir` 与 JSON 导出里的 `ir` 字段都是这次实际用的方言（`index.dialect`，
缺省回落到 `CC.IR_VERSION`）。
`chain-law/0.1` 的规范化实现与映射细节只在 `ir/law/SPEC.md` 与 `kernel/law.js` 里写一次。

**归组说明（1.0.4）**：`kernel/law.js` 只做字段映射，不改变 packs/law.js 的归组规则。
`deadline` 节点的 `ref` 仍是原始 `predicate`（报告可读），归组键用加 `law:` 前缀的
`predicate`；`norm` / `exception` / `condition` 的 `ref` 取 `action` 或 `predicate`。
条款编号归一（`第 2.3 条` → `2.3`）在 `kernel/law.js` 与 `packs/law.js` 各有一份实现，
`test/contract.js` 有一致性测试守着，两边不能各改各的。

### 2. 扩展包（外围）

```js
CC.use({
  id: 'law',                    // 必填，不得以 core: / core. 开头
  name: '合同条款检查',
  version: '0.1.0',
  requires: 'chain-ir/0.1',     // 或字符串数组；须含当前 IR_VERSION 或任一已注册方言（如 chain-law/0.1）
  kinds:      { norm: '规范', act: '行为' },   // 不得覆盖内置 kind
  predicates: { party: '当事人' },
  checkers:   [{ id: 'clause', run: function (index, out) { out.push(conflict); } }],
  renderers:  [{ id: 'law:brief', ext: 'md', render: function (result) { return '...'; } }]
});
CC.packs();      // 已注册扩展包（副本）
CC.resetPacks(); // 清空，测试用
```

### 3. 渲染器

```js
CC.registerRenderer({ id: 'pdf', ext: 'pdf', source: 'plugin:law', render: fn });
CC.render('pdf', result);   // → string
CC.rendererIds();           // ['text','markdown','html','json', ...]
```

内置渲染器：`text` / `markdown` / `html` / `json`。

---

## 五、守门规则（扩展包必须遵守）

`check()` 对**所有**冲突（含内置的）做同一套校验，不合格的直接丢弃并记警告：

| 规则 | 违反时 |
|---|---|
| `type` 是非空字符串 | 丢弃 `conflict_invalid` |
| `nodes` 非空且都在 `index.byId` 里 | 丢弃 `conflict_no_node` |
| `severity` ∈ {1,2,3} | 丢弃 `conflict_severity` |
| 插件 `severity` 不得超过 `CC.PACK_MAX_SEVERITY`（2） | 丢弃 `conflict_severity_cap` |
| 插件不得使用核心类型名 | 丢弃 `conflict_reserved_type` |
| 检查器抛异常 | 丢该检查器的全部输出 `plugin_threw` |

**插件不能凭空产生一条无法回溯到原文的告警。** 这是能开放扩展的前提。

插件严重度上限（1.0.4 / 契约 v4）：1 级硬矛盾只属于内核规则的判定。扩展包给出 1 级
冲突时**整条丢弃**并记 `conflict_severity_cap`；2 级与 3 级照常保留。
AI 复核（`adjudicate.js`）仍最高 2 级（`weak` 为 3 级），不受此条影响。

每条冲突带 `source`：`core:<检查器id>` 或 `plugin:<包id>/<检查器id>`。
报告必须能分开显示，用户必须能单独关掉某个扩展包。

---

## 六、核心冲突类型（插件禁用）

`attr_conflict` `value_drift` `unit_conflict`
`before_cycle` `time_order_conflict` `time_tie`
`rule_violation` `claim_broken` `premise_after` `term_drift`

插件用自己的命名空间，例如 `law:clause_conflict`、`foreshadow:unpaid`。

---

## 七、兼容策略

| 变化 | 要不要升 `CONTRACT_VERSION` |
|---|---|
| 修判定 bug、改文案 | 否 |
| 新增扩展点、新内置渲染器 | 是（向后兼容的加） |
| 改 Result 字段、改冻结函数签名 | 是，且属于破坏性变更 |
| 新增 IR 版本 | 否（走 `registerDialect`） |
| 收紧插件权限（如插件严重度上限） | 是 |

扩展包 `requires` 不匹配当前内核支持的方言（`CC.IR_VERSION` + 已注册方言）时，
`CC.use` 直接抛 `PACK_INVALID`。

### 变更记录

| 契约版本 | 版本 | 变化 |
|---|---|---|
| 4 | 1.0.4 | 插件 `severity` 上限 2（1 级被丢弃并记 `conflict_severity_cap`，新增冻结常量 `CC.PACK_MAX_SEVERITY`）；`CC.use` 的 `requires` 接受已注册方言（新增 `chain-law/0.1`，`kernel/law.js` 注册）；方言 normalize 可挂 `index.dialect`，`Result.ir` 取实际方言；`Node.ext` 正式保留方言字段；`chain-law/0.1` 悬挂引用保留给检查器（`ref_dangling` 警告）。 |
| 3 | 1.0 | 时间分两轴（叙事序位 / 故事时间），`time_tie` 移除，新增 `time_cycle`。 |
| 2 | 0.5 | 冲突多出 `keys` 与 `confidence` / `ai`（复核结论）。 |

---

## 八、alpha 阶段已知的取舍

- `Result.index` 暂时保留，beta v2 移除。
- `time_tie` 已确认为误报源（真实文稿触发），是否移除待定；移除前它仍按现状运行。
- 谓词不归一（`年龄` vs `出生年`）会漏报，属于抽取层问题，不在内核修。
- 只做局部窗口判定，不做全局 SMT 求解；全局 SMT 只用于交叉验证测试。
