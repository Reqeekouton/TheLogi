# 两份中间语言的关系

> 注：早期文件已归档到 `legacy/`，项目名见根目录 `README.md`（逻辑与你 / TheLogic）。

仓库里现在有两份中间语言定义，它们不是同一份东西的两个版本，而是**同一条流水线的上下两段**。
这份文档说明它们各自的定位，以及合并时谁让谁。

---

## 一、两份是什么

| | `legacy/Json中间语言定义.md` | 本实现：`ir/SPEC.md`（`chain-ir/0.1`） |
|---|---|---|
| 提出时间 | 2026-07 | 2026-12 |
| 顶层结构 | `world` / `docId` / `timeline[]` / `facts[]` / `preconditions[]` | `doc` / `terms[]` / `nodes[]` / `edges[]` / `rules[]` |
| 时间表达 | 绝对日期、`start`/`end`、`after`/`before`/`offset + days` | 单个整数锚 |
| 事实 | 6 类：state / event / condition / quantitative / negation / relation | 5 类：attr / event / claim / definition / neg |
| 有效性区间 | `validFrom` / `validTo` | 无（只有单点 `time`） |
| 条件 | `preconditions[]` + `logic`（and/or/not/single/comparison） | `rules[]`（if 全成立且 then 被否定） |
| 量化 | `operator` + `threshold` + `actual_value` | 只有 `unit` 冲突 |
| 回指原文 | **没有** | **强制**：每个节点必须带可定位的 `quote` |
| 分级 | `severity` 字段存在但未使用 | 硬矛盾 / 缺前提 / 弱不一致 |
| 判定方式 | 逐条规则检查 | 局部窗口 + SMT 交叉验证 |

## 二、结论：不是二选一

- **原定义强在表达力**：相对时间、有效期区间、量化阈值、逻辑组合、前提类型。这些 `chain-ir/0.1` 都没有。
- **本实现强在可信度**：引文锚定（AI 编造的一句会被直接丢弃）、三级严重度、局部窗口可解释、z3 同构可证明。这些原定义都没有。

但有个前提得先说清：原定义把 `status: true/false` 放进事实和前提里，
等于**把答案写进了输入**——内核检查的其实是 AI 自己的标注自洽不自洽，而不是故事自洽不自洽。
所以抄它的表达力，不能连这个字段一起抄。成立与否只能从原文推出，推不出就是缺前提。

> 具体的抄/不抄清单、施工顺序与验收，见 `docs/BETA-PLAN.md`。本文只管「两份东西各是什么」。

所以合并方向是：

```
AI ──▶ chain-ir/0.1（带引文的线格式）
          │ normalize
          ▼
       内部模型 ──▶ 判定 ──▶ Result
          ▲
          │ 形式化层：相对时间解析、有效期区间、量化阈值、逻辑组合
     原 Json 中间语言定义（作为语义参考与未来方言）
```

具体三步：

1. **`chain-ir/0.1` 保持为 AI 的输出格式**。它是唯一带引文的格式，防幻觉靠它。
2. **原定义升级为内部模型的形式化部分**：`time` 支持 `after`/`before`/`offset`/`start`/`end` 解析成绝对时间；`facts` 支持 `validFrom`/`validTo`；`preconditions` 换成带 `logic` 的结构。
3. **原定义可以作为第二个方言**注册进 `CC.registerDialect`，让手工编辑的 IR 也能直接跑。这一步不急于现在做。

## 三、`legacy/core-test.py` 现存问题（合并前必须处理）

这不是风格问题，是会算错结果的问题：

1. **非确定性**：`evaluate_operand` 里用了 `datetime.now()`。同一份输入，今天跑和明天跑结果不同。内核不能这样。
2. **日期加减错**：`after`/`before` 直接在 `YYYYMMDD` 整数上 ±1，跨月会得到 `20260132` 这种非法日期。
3. **时间锚写死年份**：`start` = `20260101`、`end` = `20261231`，过了今年就错。
4. **时间线引用没被真正求值**：`ref` 以 `t` 开头时直接 `return expected`，不管那个事件到底存不存在、状态如何。
5. **授权前提没被检查**：`role` 分支同样直接 `return expected`。
6. **哨兵值污染比较**：`parse_date` 失败返回 `99999999`，之后拿它参与大小比较，会产生假冲突。
7. **`mustBeDoneBefore` 解析了但从未使用**。
8. **`severity` 解析了但从未进入输出**。
9. **默认值不合法**：事实的 `validFrom`/`validTo` 默认填 `start`/`end`，但校验时要求它们是 `event_map` 里的键；`start`/`end` 不是事件 id，于是任何省略这两个字段的事实都会立刻报「不存在」。

另有四条更靠设计层面的问题（`status` 布尔、`after`/`before` 无环检测、
`and`/`or` 下的结构化操作数恒假、`properties` 是无类型字典且四个分支函数体是 `pass`），
写在 `docs/BETA-PLAN.md` 第二节。其中 `status` 那条会改变合并结论，务必先读。

## 四、下一步

- `legacy/core-test.py` 作为历史原型保留，不再扩展。它上面的形式化想法（相对时间、区间、量化、逻辑组合）移植进新内核的内部模型。
- 移植时一并修掉上面 9 条。
- 两份文档都保留，本文档作为它们之间唯一的对照说明。
