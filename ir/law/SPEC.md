# chain-law/0.1 规范（alpha）

中间语言的法律方言。**独立于 `chain-ir/0.1`**：叙事方言不动，法律文本用自己的一套字段。
上游是 AI（自然语言 → chain-law/0.1），下游是内核（方言 normalize → 内部模型 → 约束 → 求解）。

设计原则（继承 chain-ir/0.1，再加强一条）：

1. **IR 只表达原文里写出来的条款结构。** 判断法律效力、合规性、管辖、外部法条比对、法律意见，全部不做。
2. **一切节点用引文定位，不用字符偏移。** 引文找不到节点就拒收（第一道防幻觉闸）。
3. **例外/但书是独立节点。** 抽不出例外，就不对相关条款做冲突检查。
4. **只做形式一致性。** 结果的用途是让人复核「条款之间有没有对不上」，不是判断谁合法。

> 本方言与叙事方言共用同一套内核地基：`quote_located` / `severity_three` / `deterministic` / `traceable`。
> 内核的 1 级硬矛盾只属于「机械必中」的判定；法律模块产出的冲突最高 2 级，且只用 `law:` 命名空间。

## 顶层结构

```json
{
  "ir": "chain-law/0.1",
  "doc": { "title": "服务条款", "text": "原文全文（可选，给了才做引文定位与行号）" },
  "parties": [
    { "id": "p1", "name": "甲方", "aliases": ["本平台"], "role": "provider" },
    { "id": "p2", "name": "用户", "aliases": ["您"], "role": "user" }
  ],
  "clauses": [
    { "id": "a1", "level": 1, "number": "第一条", "title": "定义", "parent": null },
    { "id": "a2", "level": 2, "number": "1.1", "title": "服务", "parent": "a1" }
  ],
  "terms": [ { "id": "t1", "name": "服务", "exclusive": [] } ],
  "nodes": [ ... ],
  "edges": [ { "from": "n2", "to": "n1", "rel": "exception_of" } ],
  "rules": []
}
```

- `doc.text` 省略时内核跳过引文校验（仍可用，但失去防伪造能力）。
- 顶层只认这几个键；数组可省略（按空处理）。`nodes` 必须是数组。
- `terms` 与 `parties` 分开：`terms` 是内部模型里的「主体」（节点 `subject` 只能填它里面的 id），
  `parties` 保留当事人与角色信息（方言层保留在 `index.parties`，检查器与界面读它）。
  样本里 `subject` 直接填 `parties` 的 id（如 `p2`）：方言 normalize 把 `parties` 的每个 id 也按术语并入
  `index.terms`（`name` 取 `parties[].name`，`exclusive: []`），这样 `subject: "p2"` 能通过内核的主体校验。
  节点 `term` 字段同理可用 `terms` 的 id 或 `parties` 的 id。
- 所有样本（`test/law/*.json`）的 `terms` 只列被「定义」的术语（由 `definition` 节点定义），
  `parties` 独立地列当事人；两者不重复。

## 字段表

### doc

| 字段 | 类型 | 说明 |
|---|---|---|
| `title` | string | 文档标题，缺省「未命名文稿」 |
| `text` | string | 原文全文；给了才做引文定位与行号 |
| `baseDate` / `endDate` | string | `YYYY-MM-DD`，给相对天数换算用（内核已有） |

### parties

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 如 `p1` |
| `name` | string | 是 | 原文写法，如「用户」 |
| `aliases` | string[] | 否 | 原文里的其他写法（「您」「甲方」），只用于阅读，不做指代消解 |
| `role` | string | 否 | provider / user / operator / third / other |

### clauses（条款层级）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 稳定 id，如 `a1`（禁止与节点 id 撞名） |
| `number` | string | 否 | 原文编号，一字不改：「第一条」「1.2」「(3)」 |
| `title` | string | 否 | 原文标题（「定义」「服务内容」） |
| `level` | number | 否 | 1 章 / 2 条 / 3 款 / 4 项，缺省 1 |
| `parent` | string | 否 | 上级条款 id，顶级为 null |

### terms

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `id` | string | 是 | 如 `t1` |
| `name` | string | 是 | 术语名，如「服务」「个人信息」 |
| `exclusive` | string[] | 否 | 与 chain-ir/0.1 相同，法律方言默认不用（留空） |

## 节点

公共字段（与 chain-ir/0.1 相同）：`id`、`kind`、`quote`（必填）、`occurrence`（可选）、`time`（叙事序位，可选；法律方言一般不用）。

方言字段（内核没有对应字段的，由方言 normalize 保留在 `node.ext` 上）：

| 字段 | 类型 | 说明 | 映射到内核 Node |
|---|---|---|---|
| `kind` | string | 节点类型，见下表 | `kind` |
| `quote` | string | 原文逐字连续片段，**可定位**（Ctrl+F 能找到） | `quote` / `span` |
| `subject` | string | 条款行为的当事人/主体：`parties` 或 `terms` 的 id | `subject` |
| `predicate` | string | 义务/禁止/权利的短名，中文短名词，如「禁止导出」「时限」 | `predicate` |
| `value` / `unit` | any / string | 数值与单位，**保留原文单位、不换算** | `value` / `unit` |
| `ref` | string | 引用原文的编号/符号原样，如「第 3.2 条」「上述服务」 | `ref` |
| `def` | string | 定义原文，**原样照抄** | `def` |
| `term` | string | 定义指向的 `terms` id 或术语名 | `term` |
| `target` | string | 被否定的节点 id | `target` |
| `requires` | string[] | 前提（条件/适用条款）节点 id | `requires` |
| `confidence` | number | 可选 | `confidence` |
| `modality` | string | 规范模态：`obligation` / `prohibition` / `right` / `permission` / `power` / `exclusive` | **ext** |
| `action` | string | 行为短语，原文用词，如「导出用户数据」 | **ext** |
| `condition` | string | 条件原文片段，**不能省略** | **ext** |
| `exception` | boolean | 是否为例外/但书节点 | **ext** |
| `cites` | object | 交叉引用：`{ raw, clause, target, status }`，见下 | **ext**（也可走 `ref`） |
| `deadline` | object | 期限：`{ kind, value, unit, start, end, noticePeriod, text }` | **ext** |
| `scope` | string | 适用范围原文片段 | **ext** |
| `clause` | string | 所属条款 id（`clauses[].id`） | **ext** |
| `article` | string | 原文编号原样（「第 3.2 条」） | **ext** |
| `basis` | string | **判断依据**：原文片段；每条判断必须带 | **ext** |

### 节点类型（kind）与法规模态

| kind | 什么时候用 | 必填 | 和内核的对应 |
|---|---|---|---|
| `norm` | 义务 / 禁止 / 权利 / 许可：**"谁，在什么条件下，必须/不得/可以 做什么"** | `subject`、`modality`、`action` | 内核 `event`（不带 storyTime） |
| `definition` | 术语定义：「XX 指……」 | `term`、`def` | `definition`（term 要在 `terms` 里） |
| `deadline` | 期限 / 起止 / 通知期 | `subject` 或 `scope`、`deadline` | 内核 `attr`（subject 可空时用 `terms` 占位） |
| `condition` | 条件原文（单列节点，供 `requires` 指向） | `condition` | 内核 `event` |
| `exception` | 例外 / 但书（**必须单独建节点**） | `condition` 或 `scope`、`subject` | 内核 `event` |
| `ref` | 交叉引用：原文提到的条款号，**原样保留**；指向不存在的条款也要保留 | `cites.raw` | 内核 `event`，`ref` = cites.raw |
| `claim` | 原文里可直接引用的判断句（含「视为」「不视为」） | `requires` | `claim` |
| `neg` | 否定另一节点 | `target` | `neg` |

`modality` 取值（规范模态，固定词表）：

| 值 | 中文 | 原文触发词示例 |
|---|---|---|
| `obligation` | 义务 | 应当、必须、须、有义务 |
| `prohibition` | 禁止 | 不得、禁止、不可、不应、严禁 |
| `right` | 权利 | 有权、享有……权利、可以要求 |
| `permission` | 许可 | 可以、允许、无需……即可 |
| `power` | 权力（平台单方） | 有权单方、自行决定、保留……权利 |
| `exclusive` | 排他 | 仅限、只能、仅 |

> 一个句子里同时出现义务和例外时，**拆成两个节点**：一个 `norm`，一个 `exception` 挂在它下面。
> 例外节点抽不出来，就不做任何涉及该条款的冲突判定（提示词强制，检查器也再判一次）。

### 交叉引用 cites

```json
{ "raw": "第 3.2 条", "clause": "a32", "target": "n7", "status": "resolved" }
```

| 字段 | 说明 |
|---|---|
| `raw` | 原文引用写法，**一字不改**，如「第 3.2 条」「前述条款」「本协议第 5 条」 |
| `clause` | 被引用的条款在 `clauses` 里的 id（解析得到时填） |
| `target` | 被引用条款在 `nodes` 里的 id（解析得到时填） |
| `status` | `resolved` 解析得到 / `missing` 指向不存在的条款 / `external` 指向本文外（如「法律法规另有规定的除外」） |

**指向不存在的条款（`status: "missing"`）不是丢弃理由**：它是无效引用检查的输入。
只有 `external` 的引用（指向外部法条、外部文件）不参与引用失效检查。

### 期限 deadline

```json
{ "kind": "notice", "value": 30, "unit": "日", "start": "收到通知之日", "end": null,
  "noticePeriod": "三十日", "text": "应提前三十日书面通知" }
```

| 字段 | 说明 |
|---|---|
| `kind` | `term`（有效期）/ `notice`（通知期）/ `response`（响应期）/ `payment`（付款期）/ `other` |
| `value` / `unit` | 数值与单位，**保留原文单位、不换算**（「三十日」→ 30，日；「一个月」→ 1，个月） |
| `start` / `end` | 原文措辞，如「自签署之日起」「终止之日」 |
| `noticePeriod` | 通知期原文 |
| `text` | 原文片段 |

两个 `deadline` 节点内容不同（同一条款下的义务 vs 权利、或原文两处写法不同）时，检查器报 `law:deadline_conflict`。
分组键是 `deadline.kind + subject + scope`（scope 比较前去标点）。两边所在条款不同（`clause` 都非空且不同）时跳过并记 `law_deadline_skip`，因为是不同期限，不是冲突。
「每天/每周/每月」这类单位与「日/周/月」是否等价由抽取器按原文写法保留，**不做单位换算**，冲突只做字面比较。

### 条件与例外（重要）

- **条件不能省略。** 原文有「在……情况下」「只有……时」「若……」，`condition` 写原文片段；抽不出来就不建这条 `norm`。
- **例外/但书必须单独建节点**（`kind: "exception"`），并用 `edges[].rel: "exception_of"` 指向被例外的 `norm`。
- **抽不出例外的条款，不做相关冲突检查。** 这不是建议，是硬规则：
  检查器看不到 `exception_of` 边时，默认该条款**没有**例外，会漏报，但不会瞎报。
- 「但法律另有规定的除外」这类指向外部的例外：建 `exception` 节点，`scope` 写原文，`cites.status: "external"`。

## 关系（edges[].rel）

除 chain-ir/0.1 的 `before` / `supports` / `requires` / `attacks` 外，法律方言新增：

| rel | 含义 | 方向 |
|---|---|---|
| `exception_of` | 例外/但书 → 被例外的条款节点 | `from` 是例外，`to` 是 norm |
| `condition_of` | 条件 → norm | `from` 是条件，`to` 是 norm |
| `defines` | 定义 → 使用该术语的节点（可省） | `from` 是 definition |
| `cites` | 交叉引用节点 → 目标节点 | `from` 是 ref 节点 |
| `supersedes` | 新条款取代旧条款 | 原文明确写「取代」时 |

`rules[]` 法律方言可留空数组（结构上允许）。`rules` 里面的「if 全成立而 then 被否定」是内核的规则冲突，法律模块的检查不依赖它。

## 与内核的映射（方言层责任）

`chain-law/0.1` 由方言 normalize 处理，**不改 `chain-ir/0.1` 的 normalize**：

| 方言 kind | 内核 Node.kind | 额外字段去向 |
|---|---|---|
| `norm` | `event`（`ref` 取 `action` 或 `predicate`） | 全部保留在 `node.ext` |
| `exception` | `event` | `ext.exception = true` |
| `condition` | `event` | `ext.condition` |
| `ref` | `event`（`ref` = `cites.raw`） | `ext.cites` |
| `deadline` | `attr`（subject 缺省填 `scope`/term 占位） | `ext.deadline`、`predicate`/`value`/`unit` |
| `definition` | `definition` | 同 chain-ir/0.1（`term`/`def`） |
| `claim` | `claim` | `ext` |
| `neg` | `neg` | 同 chain-ir/0.1 |

- 内部模型 `terms` 是 **Map**（id → `{id,name,exclusive}`）；`nodes` 是数组，`byId` 是 Map，`edges` 是 `{from,to,rel}` 数组。
- 方言 normalize 需要保留的额外信息挂在 `node.ext`（一个普通对象）：`modality/action/condition/exception/cites/deadline/scope/clause/article/basis`。
- 方言 normalize 把 `parties` 的每个 `{id,name}` 并入 `index.terms`（`exclusive: []`），让 `subject: "p2"` 通过内核的主体校验；`index.parties` 另存完整当事人表（含 `aliases/role`）。
- 方言 normalize 还要保留三个顶层额外字段（内部模型多出、核心代码不读）：`index.parties`（数组，同顶层 `parties`）、`index.clauses`（数组，同顶层 `clauses`）、`index.dialect = 'chain-law/0.1'`。建这些 Map 查表：`index.byId` / `index.terms` 是 Map，`index.nodes/edges/clauses/parties` 是数组。
- **悬挂引用保留给检查器**：`ref` / `cites` 指向不存在的条款时，节点**不丢弃**，只留 `cites.status: "missing"` 或 `ref_dangling` 警告，由 `packs/law.js` 的检查器报 `law:ref_missing`。这是 1.0.4 对内核的改动之一。
- **期限不走核心 attr 检查**：`deadline` 节点的 `predicate` 加 `law:` 前缀（如 `law:通知期`），且 `checkAttributes` 对带 `ext.deadline` 的 attr 节点不做属性归组；期限冲突只由 `law:deadline_conflict` 报，核心不报 `value_drift`。
- **例外节点要连边**：`kind: "exception"` 的节点若没有 `exception_of` 边指向被例外的条款，normalize 记 `law_exception_unlinked` 警告（不丢弃、不替检查器做判定）；`exception_of` 边在 law 方言里保留。
- **交叉引用节点缺条款表**：只有 `ref`（没有 `cites`）且本文没有 `clauses` 表时，normalize 记 `ref_no_clauses` 警告（无法核对编号，不误报成悬挂引用）。
- 插件 `packs/law.js` 声明 `requires: 'chain-law/0.1'`；内核的 `CC.use` 校验要接受「已注册方言 / 当前内核支持的方言」，而不只是 `CC.IR_VERSION`。
- 插件产出的冲突由使用者给上限：`severity` 最高 2 级（1.0.4 收紧，`CONTRACT_VERSION` 升到 4）。
- 方言注册文件由内核线负责（建议 `kernel/law.js`：`CC.registerDialect('chain-law/0.1', { normalize })`，并在 Node `kernel/index.js` 与浏览器 `web/src/kernel.js`、`build.js` 的内核拼接顺序里引入）。浏览器端 `packs/law.js` 被拼进 `kernel.js` 时不会走 `module.exports`，它会在全局已有 `CC` 时自动 `CC.use(PACK)`；Node 端仍是 `CC.use(require('./packs/law.js'))`。

## 检查器与冲突类型（`law:` 命名空间，不得用核心类型）

| 检查器 id | type | 检查什么 | 级别 |
|---|---|---|---|
| `packs/law.js` | | | |
| `crossref` | `law:ref_missing` | 交叉引用指向本文不存在的条款（`cites.status: "missing"`，或编号不在 `clauses` 里） | 2 |
| `ref_numbers` | `law:ref_number_mismatch` | 同编号在条款表里出现多次 / 引用编号与它指向的 `clause` 实际编号不一致 | 2 |
| `definitions` | `law:term_multi_def` | 同术语两个不同定义（定义原文不同的才算） | 2 |
| `undefined_terms` | `law:term_undefined` | 非定义节点带了 `term`，但本文没有该术语的定义节点 | 2 |
| `clause_elements` | `law:clause_missing_element` | 规范节点缺要素（主体必须 / 行为必须 / 模态必须）。**条件不是必备要素**：原文无条件时 condition 可以为空；只有原文出现条件词（若/未经/在……情况下 等）而 condition 字段为空才报 | 2 |
| `deadlines` | `law:deadline_conflict` | 同一事项（同 kind + 同主体 + 同 scope + 同谓词）的期限/通知期写法不一致，且这些 deadline 节点在**同一条款**里（同 clause 或都没填 clause）；**数值与单位按原文保留，只做字面比较，不换算**。分属不同条款（clause 均非空且不同）的期限不报，记 `law_deadline_skip` | 2 |
| `norm_conflict` | `law:obligation_prohibition` | 同一主体对同一行为的义务与禁止/许可冲突（跨条款也算）；**任一方带 `exception_of` 例外节点时不检查**（留 `law_exception_skip` 警告）；两边都有条件且条件不同时不检查 | 2 |

核心类型（`CC.CORE_TYPES`）里没有任何 `law:*`，也不会出现 `rule_violation` 这类冒充。

检查器告警（写进 `warnings`，不是冲突）：

| code | 含义 |
|---|---|
| `law_exception_skip` | 义务/禁止冲突因存在例外节点而跳过（保持「抽不出例外就不检查」） |
| `law_deadline_skip` | 期限写法不同但分属不同条款，已跳过 |

## 明确不做（写进提示词与报告）

- 不判断法律效力（条款有效/无效/可撤销）。
- 不判断合规、管辖、适用法律。
- 不和外部法条、判例比对。
- 不提供法律意见/法律结论。
- 不抽修辞、评价性表述、按原文写的「可能/大概」一律按确定值处理（alpha 约定）。

报告旁边固定文案：

> 本工具只检查条款之间的形式一致性（引用、定义、期限、义务与禁止的冲突），不判断法律效力，不构成法律意见。

## 例 IR（完整可读）

原文（`doc.text`，行号对应报告）：

```
第一条 定义
1.1 本协议所称“服务”，指本平台向用户提供的全部功能与内容。
1.2 “个人信息”指以电子或者其他方式记录的能够单独或者与其他信息结合识别特定自然人身份的信息。
第二条 用户义务与限制
2.1 用户不得将服务用于任何非法用途。
2.2 未经本平台书面同意，用户不得将账号转让或出借给他人。
但书：本平台另有规定的除外。
第三条 平台权利
3.1 本平台有权在提前三十日通知用户后，单方变更本协议。
3.2 用户有权随时终止使用服务，但应提前十日通知本平台。
第四条 期限
4.1 本协议自用户注册之日起生效，有效期一年。
4.2 任何一方终止本协议，应提前三十日书面通知对方。
第五条 引用
5.1 用户违反第 2.1 条或第 2.3 条规定的，本平台有权暂停服务。
```

```json
{
  "ir": "chain-law/0.1",
  "doc": { "title": "示例服务条款" },
  "parties": [
    { "id": "p1", "name": "本平台", "aliases": ["平台"], "role": "provider" },
    { "id": "p2", "name": "用户", "aliases": ["您"], "role": "user" }
  ],
  "clauses": [
    { "id": "a1", "level": 1, "number": "第一条", "title": "定义", "parent": null },
    { "id": "a11", "level": 2, "number": "1.1", "title": null, "parent": "a1" },
    { "id": "a12", "level": 2, "number": "1.2", "title": null, "parent": "a1" },
    { "id": "a2", "level": 1, "number": "第二条", "title": "用户义务与限制", "parent": null },
    { "id": "a21", "level": 2, "number": "2.1", "parent": "a2" },
    { "id": "a22", "level": 2, "number": "2.2", "parent": "a2" },
    { "id": "a3", "level": 1, "number": "第三条", "title": "平台权利", "parent": null },
    { "id": "a31", "level": 2, "number": "3.1", "parent": "a3" },
    { "id": "a32", "level": 2, "number": "3.2", "parent": "a3" },
    { "id": "a4", "level": 1, "number": "第四条", "title": "期限", "parent": null },
    { "id": "a41", "level": 2, "number": "4.1", "parent": "a4" },
    { "id": "a42", "level": 2, "number": "4.2", "parent": "a4" },
    { "id": "a5", "level": 1, "number": "第五条", "title": "引用", "parent": null },
    { "id": "a51", "level": 2, "number": "5.1", "parent": "a5" }
  ],
  "terms": [
    { "id": "t1", "name": "服务" },
    { "id": "t2", "name": "个人信息" },
    { "id": "t3", "name": "本平台" },
    { "id": "t4", "name": "用户" }
  ],
  "nodes": [
    { "id": "n1", "kind": "definition", "quote": "本协议所称“服务”，指本平台向用户提供的全部功能与内容",
      "term": "t1", "def": "本平台向用户提供的全部功能与内容", "clause": "a11", "article": "1.1",
      "basis": "1.1 定义句" },
    { "id": "n2", "kind": "definition", "quote": "“个人信息”指以电子或者其他方式记录的能够单独或者与其他信息结合识别特定自然人身份的信息",
      "term": "t2", "def": "以电子或者其他方式记录的能够单独或者与其他信息结合识别特定自然人身份的信息",
      "clause": "a12", "article": "1.2", "basis": "1.2 定义句" },

    { "id": "n3", "kind": "norm", "quote": "用户不得将服务用于任何非法用途",
      "subject": "p2", "modality": "prohibition", "action": "将服务用于非法用途", "predicate": "禁止非法用途",
      "scope": "全部用户", "clause": "a21", "article": "2.1", "basis": "2.1 原文" },
    { "id": "n4", "kind": "norm", "quote": "未经本平台书面同意，用户不得将账号转让或出借给他人",
      "subject": "p2", "modality": "prohibition", "action": "转让或出借账号", "predicate": "禁止转让账号",
      "condition": "未经本平台书面同意", "scope": "全部用户", "clause": "a22", "article": "2.2",
      "basis": "2.2 原文" },
    { "id": "n5", "kind": "exception", "quote": "但书：本平台另有规定的除外",
      "subject": "p1", "condition": "本平台另有规定", "scope": "账号转让或出借",
      "clause": "a22", "article": "2.2", "basis": "2.2 但书" },

    { "id": "n6", "kind": "norm", "quote": "本平台有权在提前三十日通知用户后，单方变更本协议",
      "subject": "p1", "modality": "power", "action": "单方变更本协议", "predicate": "单方变更",
      "condition": "提前三十日通知用户", "clause": "a31", "article": "3.1", "basis": "3.1 原文" },
    { "id": "n7", "kind": "norm", "quote": "用户有权随时终止使用服务，但应提前十日通知本平台",
      "subject": "p2", "modality": "right", "action": "终止使用服务", "predicate": "终止服务",
      "condition": "提前十日通知本平台", "clause": "a32", "article": "3.2", "basis": "3.2 原文" },

    { "id": "n8", "kind": "deadline", "quote": "本协议自用户注册之日起生效，有效期一年",
      "predicate": "有效期", "value": 1, "unit": "年",
      "deadline": { "kind": "term", "value": 1, "unit": "年", "start": "自用户注册之日起", "noticePeriod": null,
        "text": "有效期一年" },
      "clause": "a41", "article": "4.1", "basis": "4.1 原文" },
    { "id": "n9", "kind": "deadline", "quote": "任何一方终止本协议，应提前三十日书面通知对方",
      "predicate": "通知期", "value": 30, "unit": "日",
      "deadline": { "kind": "notice", "value": 30, "unit": "日", "start": "终止本协议", "noticePeriod": "提前三十日",
        "text": "提前三十日书面通知" },
      "clause": "a42", "article": "4.2", "basis": "4.2 原文" },

    { "id": "n10", "kind": "ref", "quote": "用户违反第 2.1 条或第 2.3 条规定的",
      "subject": "p2", "cites": { "raw": "第 2.1 条", "clause": "a21", "target": "n3", "status": "resolved" },
      "ref": "第 2.1 条", "clause": "a51", "article": "5.1", "basis": "5.1 引文" },
    { "id": "n11", "kind": "ref", "quote": "第 2.3 条",
      "subject": "p2", "cites": { "raw": "第 2.3 条", "clause": null, "target": null, "status": "missing" },
      "ref": "第 2.3 条", "clause": "a51", "article": "5.1", "basis": "5.1 引文——本文没有第 2.3 条" }
  ],
  "edges": [
    { "from": "n5", "to": "n4", "rel": "exception_of" },
    { "from": "n10", "to": "n3", "rel": "cites" }
  ],
  "rules": []
}
```

这份例子里有个已知的期望冲突：`n11` 引用「第 2.3 条」在本文不存在 → `law:ref_missing`（2 级）。
另有 `n6`「单方变更协议须提前三十日通知」与 `n7`「用户终止服务提前十日通知」，
不构成同事项期限冲突（事项不同，不应报）；这是「必须不报」用例的写法：

```json
{ "id": "clean-01", "name": "干净条款", "text": "...", "ir": { ... }, "expected": [] }
```

## 低可信度（2/3 级）报告的固定文案（界面线渲染用）

法律模块默认不出 1 级硬矛盾，所有 `law:*` 冲突都是 2 级。2/3 级报告的统一说明（**固定文案，不得改写**）：

> 这是形式一致性上的提醒，不是「谁的条款错了」。AI 抽取可能漏了条件或例外，检查器只按抽到的节点判断；请结合原文逐条确认。本工具不判断法律效力，不构成法律意见。

展开处的标题固定为：「为什么可信度低 · 检查器的依据」。

展开后逐项显示（数据都来自 Result 契约里该冲突的 `evidence` / `keys` / `type`）：

1. **检查器**：`<type>` 的固定说明，取下面的映射表（界面线照抄）。
2. **检查了什么**：`keys` 里的人话（主体 / 编号 / 期限）。
3. **原文依据**：`evidence` 列表，每条显示引文 + 行号（「第 N 行」）。
4. **怎么来的**：该冲突的 `detail`。
5. **建议**：该冲突的 `suggestion`。

| type | 检查器 | 固定说明（展开处显示） |
|---|---|---|
| `law:ref_missing` | `plugin:law/crossref` | 引用的条款编号在本文的条款编号里找不到（可能是写错、删改，或引用的是别的文件）。 |
| `law:ref_number_mismatch` | `plugin:law/ref_numbers` | 引用编号与条款表对不上：同号出现多次，或引用的编号与它指向的条款实际编号不一致。 |
| `law:term_multi_def` | `plugin:law/definitions` | 同一个术语在本文被给出了两种不同定义。 |
| `law:term_undefined` | `plugin:law/undefined_terms` | 节点引用了本文没有定义的术语。 |
| `law:clause_missing_element` | `plugin:law/clause_elements` | 规范节点缺少要素（主体 / 行为 / 条件），条件句可能漏抽。 |
| `law:deadline_conflict` | `plugin:law/deadlines` | 同一事项的期限或通知期在两处写法不一致（按原文单位比较，未换算）。 |
| `law:obligation_prohibition` | `plugin:law/norm_conflict` | 同一主体的同一行为同时被写成义务与禁止/许可，且两边都没有例外条款。 |

关闭方式：设置页「模块」开关（默认关闭）或报告里关掉本模块。

报告页固定免责声明（每次法律模式检查都显示，导出也带上）：

> 本工具只检查条款之间的形式一致性（引用、定义、期限、义务与禁止的冲突），不判断法律效力，不构成法律意见。

使用前提示（法律模式开启时在检查页显示一次）：

> 法律模式会把原文（条款全文）发送给你在设置里配置的 AI 服务商做抽取与复核。不想发送就别开。

## 语料与样本

独立存放，不改 `test/corpus.json`（那 13 篇是 `chain-ir/0.1` 的回归语料，必须零回归）。

| 文件 | 内容 |
|---|---|
| `test/law/clean.json` | 新造干净样本：`expected: []`（必须 0 报） |
| `test/law/conflict-a.json` | 新造含已知问题：引用不存在条款 `law:ref_missing`（n8）；n4 原文有条件句（「在提前三十日通知用户后」）但节点 condition 为空 → `law:clause_missing_element`；n9 规范节点缺 `subject` → `law:clause_missing_element` |
| `test/law/conflict-b.json` | 新造含已知问题：术语多定义 `law:term_multi_def` + 期限冲突 `law:deadline_conflict` + 义务与禁止冲突 `law:obligation_prohibition`；另带 `mustNotReport`（同一主体、同一行为但有 exception 节点的组合不得报）；`expected` 同时列出内核核心检查器的结果：`term_drift`（n1,n3）、`value_drift`（n8,n9，deadline 映射为 attr 后同 subject/predicate「通知期」取值不同） |
| `test/law/wikitrix.json` | 甲方真实 Wikitrix 服务条款（`test/law/wikitrix-terms.txt`）的人工样本 IR（节选节点；`textFile` 指向原文），`expected: []` |
| `test/law/wikitrix-terms.txt` | 真实原文（甲方提供，lead 写入） |
| `test/law.js` | 独立校验脚本：加载方言 + `packs/law.js`，跑上面 4 篇，核对 `expected` / `mustNotReport` / 守门警告 |

> 注：`test/corpus-law.json` 由 lead / 内核线脚本从上面几篇合并导出（不要手写重复数据）。

每篇形状：`{ id, name, text, ir, expected: [{type, nodes}], mustNotReport? }`。
`ir` 是完整 `chain-law/0.1` IR；`text` 是原文（`CC.run` 前要 `ir.doc.text = text`，与 `test/corpus.json` 用法一致）。
`wikitrix.json` 用 `textFile: "wikitrix-terms.txt"` 指向真实原文，测试加载时读入（原文没有编进 JSON，避免手抄出错）。
内核线/lead 统一跑：`node test/law.js`（`kernel/index.js` 已引入 `kernel/law.js` 方言注册，
`test/law.js` 自己会挂 `packs/law.js`；`node test/contract.js` 覆盖方言/守门/严重度上限等契约项）。

### 必须不报（「加一条检查必须交一个必须不报用例」）

| 用例 | 为什么不报 |
|---|---|
| `clean.json` 全文 | 引用都解析得到、定义唯一、期限分属不同条款（不同条款的期限写法不同不报）、每条规范都有主体/行为，且原文无「条件词却没填 condition」的情况 |
| `conflict-b.json` `mustNotReport`：`n4` vs `n6`、`n5` vs `n6` | `n6` 所属条款有 `exception_of` 例外节点（`n7`），按规则不检查 |
| `wikitrix.json` 的 `external` 引用（「对应维基要求的程序、方式」「Wikitrix隐私政策」） | `cites.status: "external"`，不参与引用失效检查 |

## 目录

- `ir/law/SPEC.md`（本文件）
- `ir/law/prompt.md`（抽取提示词）
- `packs/law.js`（扩展包：检查器）
- `test/law/*.json`（样本 IR 与语料）
- `test/law.js`（独立校验脚本）
