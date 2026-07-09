import json
from typing import List, Dict, Any, Union, Optional
from datetime import datetime, timedelta
from enum import Enum

# ============================================================
# 枚举定义
# ============================================================

class FactType(Enum):
    STATE = "state"
    EVENT = "event"
    CONDITION = "condition"
    QUANTITATIVE = "quantitative"
    NEGATION = "negation"
    RELATION = "relation"
    UNKNOWN = "unknown"

class PreconditionType(Enum):
    REQUIREMENT = "requirement"
    BLOCKER = "blocker"
    DEPENDENCY = "dependency"
    AUTHORIZATION = "authorization"
    RESOURCE = "resource"
    TIME_WINDOW = "time_window"
    CONDITION = "condition"
    TRIGGER = "trigger"
    UNKNOWN = "unknown"
    
    @classmethod
    def from_string(cls, value: str):
        if value is None:
            return cls.REQUIREMENT
        try:
            return cls(value.lower())
        except ValueError:
            return cls.UNKNOWN


# ============================================================
# 数据结构
# ============================================================

class TimeSpec:
    def __init__(self, data: Union[str, dict]):
        if isinstance(data, str):
            if data == "start":
                self.type = "start"
                self.value = None
                self.ref = None
                self.days = None
            elif data == "end":
                self.type = "end"
                self.value = None
                self.ref = None
                self.days = None
            else:
                self.type = "absolute"
                self.value = data
                self.ref = None
                self.days = None
        else:
            self.type = data.get("type", "absolute")
            self.value = data.get("value", None)
            self.ref = data.get("ref", None)
            self.days = data.get("days", None)
    
    def to_string(self) -> str:
        if self.type == "start":
            return "START"
        elif self.type == "end":
            return "END"
        elif self.type == "absolute":
            return self.value
        elif self.type == "after":
            return f"AFTER({self.ref})"
        elif self.type == "before":
            return f"BEFORE({self.ref})"
        elif self.type == "offset":
            return f"{self.ref}+{self.days}d"
        return "UNKNOWN"


class TimelineEvent:
    def __init__(self, tId: str, text: str, time: Union[str, dict], leadTime: List[str] = None):
        self.tId = tId
        self.text = text
        self.time = TimeSpec(time)
        self.leadTime = leadTime or []


class Fact:
    def __init__(self, fId: str, fact_type: str, text: str, 
                 validFrom: str, validTo: str, status: bool = True,
                 properties: Optional[Dict] = None):
        self.fId = fId
        self.type = FactType(fact_type) if fact_type in [e.value for e in FactType] else FactType.UNKNOWN
        self.text = text
        self.validFrom = validFrom
        self.validTo = validTo
        self.status = status
        self.properties = properties or {}


class Precondition:
    def __init__(self, pId: str, p_type: str, text: str, 
                 attachedTo: List[str] = None, mustBeDoneBefore: bool = True,
                 logic: Dict = None, status: bool = False, 
                 severity: str = "warning", properties: Optional[Dict] = None):
        self.pId = pId
        self.type = PreconditionType.from_string(p_type)
        self.text = text
        self.attachedTo = attachedTo or []
        self.mustBeDoneBefore = mustBeDoneBefore
        self.logic = logic or {"operator": "single", "operands": []}
        self.status = status
        self.severity = severity
        self.properties = properties or {}


# ============================================================
# 核心工具函数
# ============================================================

def parse_date(date_str: str) -> int:
    """解析日期字符串为整数 (YYYYMMDD)"""
    if not date_str or len(date_str) < 10:
        return 99999999
    try:
        year = date_str[0:4]
        month = date_str[5:7]
        day = date_str[8:10]
        return int(year + month + day)
    except (ValueError, IndexError):
        return 99999999


def resolve_time(time_spec: TimeSpec, event_map: Dict[str, TimelineEvent]) -> int:
    """将时间规格解析为绝对日期整数"""
    
    if time_spec.type == "start":
        return 20260101
    
    elif time_spec.type == "end":
        return 20261231
    
    elif time_spec.type == "absolute":
        return parse_date(time_spec.value)
    
    elif time_spec.type == "after":
        if time_spec.ref not in event_map:
            return 99999999
        ref_date = resolve_time(event_map[time_spec.ref].time, event_map)
        return ref_date + 1
    
    elif time_spec.type == "before":
        if time_spec.ref not in event_map:
            return 99999999
        ref_date = resolve_time(event_map[time_spec.ref].time, event_map)
        return ref_date - 1
    
    elif time_spec.type == "offset":
        if time_spec.ref not in event_map:
            return 99999999
        ref_date = resolve_time(event_map[time_spec.ref].time, event_map)
        if ref_date >= 99999999:
            return ref_date
        try:
            date_str = str(ref_date)
            if len(date_str) != 8:
                return ref_date + (time_spec.days or 0)
            date_obj = datetime.strptime(date_str, "%Y%m%d")
            date_obj += timedelta(days=time_spec.days or 0)
            return int(date_obj.strftime("%Y%m%d"))
        except ValueError:
            return ref_date + (time_spec.days or 0)
    
    return 99999999


def find_event_time(tId: str, event_map: Dict[str, TimelineEvent]) -> str:
    if tId in event_map:
        return event_map[tId].time.to_string()
    return ""


def evaluate_operand(operand: Dict, fact_map: Dict[str, Fact], 
                     event_map: Dict[str, TimelineEvent]) -> bool:
    """评估单个操作数"""
    if "ref" in operand:
        ref_id = operand["ref"]
        expected = operand.get("expected", True)
        
        if ref_id.startswith("f"):
            if ref_id in fact_map:
                return fact_map[ref_id].status == expected
        elif ref_id.startswith("t"):
            if ref_id in event_map:
                return expected
        return False
    
    elif "role" in operand:
        expected = operand.get("expected", True)
        return expected
    
    elif "time_relation" in operand:
        relation = operand["time_relation"]
        ref = operand.get("ref")
        current_date = int(datetime.now().strftime("%Y%m%d"))
        if relation == "after":
            ref_date = parse_date(ref) if ref and len(ref) >= 10 else 20260101
            return current_date > ref_date
        elif relation == "before":
            ref_date = parse_date(ref) if ref and len(ref) >= 10 else 20261231
            return current_date < ref_date
        return False
    
    return False


def evaluate_logic(logic: Dict, fact_map: Dict[str, Fact], 
                   event_map: Dict[str, TimelineEvent]) -> bool:
    """评估逻辑表达式"""
    if not logic:
        return True
    
    operator = logic.get("operator", "single")
    operands = logic.get("operands", [])
    
    if operator == "and":
        return all(evaluate_logic(op, fact_map, event_map) if isinstance(op, dict) 
                   else evaluate_operand(op, fact_map, event_map) 
                   for op in operands)
    
    elif operator == "or":
        return any(evaluate_logic(op, fact_map, event_map) if isinstance(op, dict) 
                   else evaluate_operand(op, fact_map, event_map) 
                   for op in operands)
    
    elif operator == "not":
        if operands:
            result = evaluate_logic(operands[0], fact_map, event_map) if isinstance(operands[0], dict) \
                     else evaluate_operand(operands[0], fact_map, event_map)
            return not result
        return False
    
    elif operator == "single":
        if operands:
            return evaluate_operand(operands[0], fact_map, event_map)
        return False
    
    return True


# ============================================================
# 验证函数
# ============================================================

def validate_fact(fact: Fact, event_map: Dict[str, TimelineEvent]) -> List[str]:
    """根据事实类型执行不同的验证逻辑"""
    warnings = []
    
    # 检查事件是否存在
    if fact.validFrom not in event_map:
        warnings.append(f"错误: 事实 {fact.fId} 的 validFrom '{fact.validFrom}' 不存在")
        return warnings
    if fact.validTo not in event_map:
        warnings.append(f"错误: 事实 {fact.fId} 的 validTo '{fact.validTo}' 不存在")
        return warnings
    
    from_time = find_event_time(fact.validFrom, event_map)
    to_time = find_event_time(fact.validTo, event_map)
    
    from_date = resolve_time(event_map[fact.validFrom].time, event_map)
    to_date = resolve_time(event_map[fact.validTo].time, event_map)
    
    if from_date > to_date:
        warnings.append(
            f"区间冲突: 事实 {fact.fId} (\"{fact.text}\") 的 validFrom ("
            f"{from_time}) 晚于 validTo ({to_time})"
        )
    
    # 根据类型验证
    if fact.type == FactType.STATE:
        if "state" not in fact.properties:
            warnings.append(f"状态事实 {fact.fId} 缺少 state 属性")
    
    elif fact.type == FactType.EVENT:
        if fact.validFrom != fact.validTo:
            warnings.append(
                f"事件事实 {fact.fId} 应该是一个时间点，但 validFrom ({from_time}) "
                f"和 validTo ({to_time}) 不一致"
            )
    
    elif fact.type == FactType.QUANTITATIVE:
        if "operator" not in fact.properties or "threshold" not in fact.properties:
            warnings.append(f"量化事实 {fact.fId} 缺少 operator 或 threshold")
        else:
            op = fact.properties.get("operator")
            threshold = fact.properties.get("threshold")
            actual = fact.properties.get("actual_value")
            
            if actual is not None:
                if op == ">=" and actual < threshold:
                    warnings.append(f"量化冲突: {fact.text}，实际值 {actual} 低于阈值 {threshold}")
                elif op == "<=" and actual > threshold:
                    warnings.append(f"量化冲突: {fact.text}，实际值 {actual} 高于阈值 {threshold}")
                elif op == ">" and actual <= threshold:
                    warnings.append(f"量化冲突: {fact.text}，实际值 {actual} 不高于阈值 {threshold}")
                elif op == "<" and actual >= threshold:
                    warnings.append(f"量化冲突: {fact.text}，实际值 {actual} 不低于阈值 {threshold}")
                elif op == "==" and actual != threshold:
                    warnings.append(f"量化冲突: {fact.text}，实际值 {actual} 不等于阈值 {threshold}")
    
    elif fact.type == FactType.RELATION:
        required = ["subject", "predicate", "object"]
        for key in required:
            if key not in fact.properties:
                warnings.append(f"关系事实 {fact.fId} 缺少 {key} 属性")
    
    return warnings


def validate_precondition(p: Precondition, fact_map: Dict[str, Fact],
                         event_map: Dict[str, TimelineEvent]) -> List[str]:
    """验证前提条件"""
    warnings = []
    
    # 检查 attachedTo 是否存在
    for target_id in p.attachedTo:
        if target_id.startswith("f") and target_id not in fact_map:
            warnings.append(f"错误: 前置条件 {p.pId} 引用了不存在的事实 {target_id}")
        elif target_id.startswith("t") and target_id not in event_map:
            warnings.append(f"错误: 前置条件 {p.pId} 引用了不存在的事件 {target_id}")
    
    # 评估逻辑
    logic_result = evaluate_logic(p.logic, fact_map, event_map)
    
    if not logic_result and p.status:
        warnings.append(
            f"前提逻辑冲突: {p.pId} (\"{p.text}\") 标记为已满足但逻辑评估为假"
        )
    elif logic_result and not p.status:
        warnings.append(
            f"前提逻辑冲突: {p.pId} (\"{p.text}\") 标记为未满足但逻辑评估为真"
        )
    
    # 根据类型额外验证
    if p.type == PreconditionType.REQUIREMENT:
        if "required_approvals" not in p.properties:
            pass
    elif p.type == PreconditionType.BLOCKER:
        if not p.properties.get("blocking", False):
            pass
    elif p.type == PreconditionType.AUTHORIZATION:
        if "authorized_roles" not in p.properties:
            pass
    elif p.type == PreconditionType.RESOURCE:
        if "resource_type" not in p.properties:
            pass
    
    return warnings


def detect_conflicts(
    events: List[TimelineEvent],
    facts: List[Fact],
    preconditions: List[Precondition]
) -> List[str]:
    """检测所有冲突"""
    warnings = []
    event_map = {e.tId: e for e in events}
    fact_map = {f.fId: f for f in facts}
    
    # ===== 1. 检测时序约束 (leadTime) =====
    for e in events:
        for dep_id in e.leadTime:
            if dep_id not in event_map:
                warnings.append(f"错误: {e.tId} 依赖的 {dep_id} 不存在")
                continue
            
            current_time = resolve_time(e.time, event_map)
            dep_time = resolve_time(event_map[dep_id].time, event_map)
            
            if current_time <= dep_time:
                warnings.append(
                    f"时序冲突: {e.tId} (\"{e.text}\") 依赖 "
                    f"{dep_id} (\"{event_map[dep_id].text}\")，但 "
                    f"{e.time.to_string()} 不晚于 {event_map[dep_id].time.to_string()}"
                )
    
    # ===== 2. 检测事实 =====
    for f in facts:
        fact_warnings = validate_fact(f, event_map)
        warnings.extend(fact_warnings)
    
    # ===== 3. 检测前置条件 =====
    for p in preconditions:
        pre_warnings = validate_precondition(p, fact_map, event_map)
        warnings.extend(pre_warnings)
    
    return warnings


# ============================================================
# 主函数
# ============================================================

def main():
    print("=" * 50)
    print("  故事逻辑约束检测工具 v1.0")
    print("=" * 50)
    
    try:
        with open('input.json', 'r', encoding='utf-8') as f:
            data = json.load(f)
        print("✓ 成功加载 input.json")
    except FileNotFoundError:
        print("✗ 错误: 找不到 input.json 文件")
        return
    except json.JSONDecodeError as e:
        print(f"✗ 错误: JSON 解析失败 - {e}")
        return
    
    # 解析 timeline
    events = []
    for item in data.get('timeline', []):
        e = TimelineEvent(
            tId=item.get('tId', f"t{len(events)+1:02d}"),
            text=item.get('text', ''),
            time=item.get('time', 'start'),
            leadTime=item.get('leadTime', [])
        )
        events.append(e)
    print(f"✓ 解析了 {len(events)} 个事件")
    
    # 解析 facts
    facts = []
    for item in data.get('facts', []):
        f = Fact(
            fId=item.get('fId', f"f{len(facts)+1:02d}"),
            fact_type=item.get('type', 'state'),
            text=item.get('text', ''),
            validFrom=item.get('validFrom', 'start'),
            validTo=item.get('validTo', 'end'),
            status=item.get('status', True),
            properties=item.get('properties', {})
        )
        facts.append(f)
    print(f"✓ 解析了 {len(facts)} 个事实")
    
    # 解析 preconditions
    preconditions = []
    for item in data.get('preconditions', []):
        p = Precondition(
            pId=item.get('pId', f"p{len(preconditions)+1:02d}"),
            p_type=item.get('type', 'requirement'),
            text=item.get('text', ''),
            attachedTo=item.get('attachedTo', []),
            mustBeDoneBefore=item.get('mustBeDoneBefore', True),
            logic=item.get('logic', {"operator": "single", "operands": []}),
            status=item.get('status', False),
            severity=item.get('severity', 'warning'),
            properties=item.get('properties', {})
        )
        preconditions.append(p)
    print(f"✓ 解析了 {len(preconditions)} 个前提条件")
    
    print()
    print("-" * 50)
    print("  检测报告")
    print("-" * 50)
    
    # 执行检测
    warnings = detect_conflicts(events, facts, preconditions)
    
    if not warnings:
        print("✓ 所有约束满足，故事逻辑通顺！")
    else:
        print(f"✗ 发现 {len(warnings)} 个问题：")
        for i, warn in enumerate(warnings, 1):
            print(f"  {i}. {warn}")
    
    print("=" * 50)


if __name__ == "__main__":
    main()