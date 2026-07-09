## 前言
本文档为必须遵守的技术文档，该文档规定了“逻辑与你”应用中间语言的格式与技术标准。

##　Json对象格式

例子：
```
{
  "world": "001",
  "docId": "01",
  "timeline": [
    {
      "tId": "t01",
      "text": "一切的开始",
      "time": "2026-07-08"
    },
    {
      "tId": "t02",
      "text": "一切的开始吗？",
      "leadTime": ["t01"],
      "time": "2026-07-07"
    }
  ],
  "facts": [
    {
      "fId": "f01",
      "text": "项目成功进入Alpha测试版本",
      "validFrom": "t01",
      "validTo": "t02",
      "status": true
    }
  ],
  "preconditions": [
    {
      "pId": "p01",
      "text": "进入测试版本必须需要1人同意",
      "attachedTo": ["t01", "f01"],
      "mustBeDoneBefore": true,
      "status": false
    }
  ]
}
```

## 时间字段 (time) 支持以下格式：

1. 绝对日期：
   "time": "2026-07-08"

2. 起点/终点：
   "time": "start"
   "time": "end"

3. 在某事件之后（无具体天数）：
   "time": {"type": "after", "ref": "t01"}

4. 在某事件之前（无具体天数）：
   "time": {"type": "before", "ref": "t02"}

5. 在某事件之后指定天数：
   "time": {"type": "offset", "ref": "t01", "days": 3}


## 事实类型 (type) 支持以下六种：

1. state（状态事实）：
   描述某物处于某种状态
   必须包含 properties.state
   示例：{"type":"state","text":"项目处于Alpha阶段","properties":{"state":"Alpha"}}

2. event（事件事实）：
   描述发生了某个具体事件
   validFrom 和 validTo 应该是同一个时间点
   示例：{"type":"event","text":"架构师签署同意书"}

3. condition（条件事实）：
   描述必须满足的条件
   通常被 preconditions 引用
   示例：{"type":"condition","text":"所有Bug已修复"}

4. quantitative（量化事实）：
   包含数值约束
   必须包含 properties.operator (>=, <=, >, <, ==) 和 threshold
   可选 properties.actual_value
   示例：{"type":"quantitative","text":"通过率不低于95%","properties":{"operator":">=","threshold":95}}

5. negation（否定事实）：
   描述某件事没有发生
   包含 properties.negated_fact
   示例：{"type":"negation","text":"没有未解决的投诉","properties":{"negated_fact":"存在未解决的投诉"}}

6. relation（关系事实）：
   描述实体间的关系
   必须包含 properties.subject, predicate, object
   示例：{"type":"relation","text":"A公司是B项目的供应商","properties":{"subject":"A公司","predicate":"is_supplier_of","object":"B项目"}}

## 前提类型 (type) 支持以下六种：

1. requirement（需求前提）：
   必须满足的要求
   示例：{"type":"requirement","text":"必须至少有1人同意","properties":{"required_approvals":1}}

2. blocker（阻塞前提）：
   阻塞条件，必须为假才能通过
   示例：{"type":"blocker","text":"不能有未解决的Bug","properties":{"blocking":true}}

3. dependency（依赖前提）：
   依赖其他事件或事实
   示例：{"type":"dependency","text":"依赖架构师签署","logic":{"operator":"or","operands":[{"ref":"t02","expected":true}]}}

4. authorization（授权前提）：
   谁有权限
   示例：{"type":"authorization","text":"只有项目经理可以批准","properties":{"authorized_roles":["项目经理"]}}

5. resource（资源前提）：
   资源是否可用
   示例：{"type":"resource","text":"需要测试环境","properties":{"resource_type":"server","required_count":3}}

6. time_window（时间窗口）：
   必须在指定时间范围内
   示例：{"type":"time_window","text":"必须在Q3完成","properties":{"quarter":"Q3","year":2026}}

## 逻辑运算符 (logic.operator)：
- and: 所有条件都为真
- or: 至少一个条件为真
- not: 条件为假
- single: 单个条件
- comparison: 比较运算