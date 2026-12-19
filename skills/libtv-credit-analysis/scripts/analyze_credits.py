#!/usr/bin/env python3
"""Read normalized LiblibAI billing JSON. No network, credentials or file writes."""
import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path


def require(ok, message):
    if not ok:
        raise ValueError(message)


def number(raw, label, integer=False):
    value = Decimal(str(raw))
    require(value.is_finite() and value >= 0, f"{label} 必须为非负数")
    if integer:
        require(value == int(value), f"{label} 必须为整数")
        return int(value)
    return value


def rounded(value):
    return str(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def unique_keys(items):
    out = {}
    for key, value in items:
        require(key not in out, f"JSON 字段重复 {key}")
        out[key] = value
    return out


def analyze(data):
    require(isinstance(data, dict), "输入应为 JSON 对象")
    allowed = {"rows", "tasks", "expected", "yuan_per_credit", "refunds_checked"}
    require(not set(data) - allowed, "输入含未定义字段")
    rows, tasks = data.get("rows"), data.get("tasks", {})
    expected = data.get("expected", {})
    checked = data.get("refunds_checked", False)
    require(isinstance(rows, list) and isinstance(tasks, dict), "检查 rows 和 tasks")
    require(isinstance(expected, dict) and isinstance(checked, bool), "检查 expected 和 refunds_checked")
    rate = data.get("yuan_per_credit")
    if rate is not None:
        rate = number(rate, "折算单价")
        require(rate > 0, "折算单价须大于零")
    seen, unkeyed, ledger = {}, Counter(), defaultdict(Counter)
    warnings, skipped = [], 0
    for i, row in enumerate(rows, 1):
        require(isinstance(row, list) and len(row) in (3, 4), f"第 {i} 行格式错误")
        kind, tid, amount = row[:3]
        require(kind in ("charge", "refund"), f"第 {i} 行收支类型错误")
        require(isinstance(tid, str) and tid.strip() == tid and tid, f"第 {i} 行任务 ID 错误")
        amount = number(amount, "积分", True)
        require(amount > 0, f"第 {i} 行积分须大于零")
        key = (kind, tid, amount)
        if len(row) == 4:
            rid = row[3]
            require(isinstance(rid, str) and rid.strip(), f"第 {i} 行流水 ID 错误")
            if rid in seen:
                require(seen[rid] == key, f"流水 ID {rid} 对应不同数据，需核对原账单")
                skipped += 1
                continue
            seen[rid] = key
        else:
            unkeyed[key] += 1
        ledger[tid][kind] += amount
        ledger[tid][kind + "_rows"] += 1
    for (_, tid, _), count in unkeyed.items():
        if count > 1:
            warnings.append(f"{tid} 存在无流水 ID 的同额记录，已保留，检查分页重叠")
    if not checked:
        warnings.append("返还记录未核全，不计算净消耗")
    if skipped:
        warnings.append(f"已排除 {skipped} 条重复流水 ID")
    total = sum(ledger.values(), Counter())
    valid_checks = {"charge", "refund", "charge_rows", "refund_rows"}
    require(set(expected) <= valid_checks, "expected 字段错误")
    mismatch = [f"{k} 明细 {total[k]}，页面 {v}" for k, v in expected.items()
                if total[k] != number(v, k, True)]
    warnings.extend(mismatch)
    if not {"charge", "charge_rows"} <= set(expected):
        warnings.append("未同时核对账单扣费笔数和积分，仅统计输入明细")
    if checked and not {"refund", "refund_rows"} <= set(expected):
        warnings.append("未同时核对返还笔数和积分，请确认范围")
    if set(tasks) - set(ledger):
        warnings.append("存在无流水的任务资料，未计入")
    dimensions = ("project", "category", "model", "stage", "shot")
    groups = {key: defaultdict(list) for key in dimensions}
    seconds = {}
    for tid, amounts in ledger.items():
        meta = tasks.get(tid, {})
        require(isinstance(meta, dict) and set(meta) <= set(dimensions) | {"seconds"},
                f"{tid} 任务资料字段错误")
        if amounts["refund"] > amounts["charge"]:
            warnings.append(f"{tid} 返还大于范围内扣费，请核对跨期或关联关系")
        if "seconds" in meta:
            duration = number(meta["seconds"], "时长")
            require(duration > 0, "时长应为正数")
            if amounts["charge"]:
                seconds[tid] = duration
        for field in dimensions:
            label = meta.get(field, "待核实")
            require(isinstance(label, str) and label.strip(), f"{tid} 的 {field} 无效")
            if field == "project" and label in ("未命名", "未命名项目"):
                label = "待核实"
            if field == "shot":
                project = meta.get("project", "待核实")
                if project in ("未命名", "未命名项目"):
                    project = "待核实"
                label = project + " / " + label
            groups[field][label].append(tid)

    def summarize(ids):
        sums = Counter()
        for tid in ids:
            sums.update(ledger[tid])
        gross, refund = sums["charge"], sums["refund"]
        net = gross - refund if checked and not mismatch else None
        charged = [tid for tid in ids if ledger[tid]["charge"]]
        out = dict(charge_rows=sums["charge_rows"], refund_rows=sums["refund_rows"],
                   charged_tasks=len(charged), charge=gross, refund=refund, net=net,
                   gross_pct=rounded(Decimal(gross) * 100 / total["charge"]) if total["charge"] else None)
        if rate is not None:
            out["gross_cny"] = rounded(rate * gross)
            out["net_cny"] = rounded(rate * net) if net is not None else None
        if charged and all(tid in seconds for tid in charged):
            duration = sum(seconds[tid] for tid in charged)
            out["generated_seconds"] = str(duration)
            out["gross_per_second"] = rounded(gross / duration)
        return out

    result = {"total": summarize(ledger), "warnings": warnings, "mismatch": bool(mismatch),
              "duplicates_removed": skipped}
    for field, buckets in groups.items():
        result[field] = {key: summarize(ids) for key, ids in buckets.items()}
    result["task"] = {tid: summarize([tid]) for tid in ledger}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", nargs="?", default="-", help="JSON 文件或 - 读取标准输入")
    parser.add_argument("--check-example", action="store_true", help="验证脱敏案例")
    args = parser.parse_args()
    if args.check_example:
        require(args.source == "-", "案例验证时不接收其他输入")
        case = Path(__file__).resolve().parents[1] / "references" / "case-study.md"
        raw = re.search(r"```json\n(.*?)\n```", case.read_text(encoding="utf-8"), re.S)
        require(raw, "案例缺失")
        source = raw.group(1)
    else:
        source = sys.stdin.read() if args.source == "-" else Path(args.source).read_text(encoding="utf-8-sig")
    report = analyze(json.loads(source, parse_float=Decimal, object_pairs_hook=unique_keys))
    if args.check_example:
        total = report["total"]
        require(not report["warnings"] and total["charged_tasks"] == 24
                and total["charge_rows"] == 29 and total["net"] == 4038 and total["net_cny"] == "80.76",
                "案例总计错误")
        require(report["category"]["视频"]["gross_pct"] == "96.58" and
                [report["category"][c]["charge"] for c in ("视频", "图片", "音乐", "音效", "旁白")]
                == [3900, 74, 60, 3, 1], "案例分类错误")
        draft, final = (report["stage"][s] for s in ("480p 样片", "1080p 升级"))
        require(draft["charge"] == 600 and final["charge"] == 3300
                and draft["generated_seconds"] == final["generated_seconds"] == "30"
                and Decimal(final["gross_per_second"]) / Decimal(draft["gross_per_second"]) == Decimal("5.5"),
                "案例阶段计费错误")
        print("PASS 29 笔 / 24 个任务 / 4038 积分 / 80.76 元 / 价差 5.5 倍")
    else:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    return 2 if report["mismatch"] else 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, InvalidOperation, KeyError) as error:
        sys.exit(f"核算失败：{error}")
