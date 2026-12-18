#!/usr/bin/env python3
"""Read-only Codex usage audit. Python 3.9+, standard library only."""
import argparse
import json
import os
import re
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta
from pathlib import Path

DAY = timedelta(days=1)
HOME = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
ACTIVE = os.getenv("CODEX_THREAD_ID", "")
REVIEW = re.compile(r"^(?:请|使用|用|调用|\s)*\[?\$ai-usage-review\b", re.I)
CUE = re.compile(r"不对|错位|没看出|太多|太少|不符合|不一致|不满意|没用|没有用|漏掉|仍然|重新|重写|回退|恢复到|不应该|我说的是|已[经]?说过|为何|出错|失败|again\b|wrong\b", re.I)
CONFIRM = re.compile(r"^(?:ok[，, ]*)?(?:继续(?:开发|执行)?[ \d.]*|确认|同意|可以|好|执行|[abc])?[。！! ]*$", re.I)


def clean(s, limit):
    """Bound exposure. Never return tool output, environment blocks or full messages."""
    s = re.sub(r"(?s)^# Files mentioned by the user:.*?## My request:\s*", "", s)
    s = re.sub(r"!?\[([^\]\n]{0,100})\]\((?:<[^>]+>|[^)\n]*)\)", r"\1", s)
    s = re.sub(r"(?s)-----BEGIN .*?PRIVATE KEY-----.*", "[key]", s)
    s = re.sub(r"(?i)\b(?:https?://|file://)\S+|/(?:Users|home|private|var|tmp)/\S+", "[link]", s)
    s = re.sub(r"[\w.+-]+@[\w.-]+\.\w+|\b1[3-9]\d{9}\b", "[private]", s)
    s = re.sub(r"(?i)(?:authorization|cookie|password|secret|api[_-]?key|access[_-]?token|密码|密钥)[\"']?\s*[:=：][^\n]+|bearer\s+\S+|(?:sk-|ghp_|xox[baprs]-)\S+|[A-Za-z0-9_=-]{36,}", "[redacted]", s)
    s = " ".join(s.split())
    return s[:limit] + ("…" if len(s) > limit else "")


def options():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--date", default="today", help="today, yesterday, YYYY-MM-DD (end day)")
    ap.add_argument("--days", type=int, default=1, help="inclusive trailing calendar days")
    ap.add_argument("--until", help="local last second HH:MM:SS")
    ap.add_argument("--project", help="exact directory name or full working directory")
    ap.add_argument("--exclude-thread", action="append", default=[], help="exact thread UUID or current")
    ap.add_argument("--exclude-turn", action="append", default=[], help="exact root turn ID")
    ap.add_argument('--legacy', action='store_true', help='opt in to approximate counts for files lacking request records')
    ap.add_argument("--view", choices=["summary", "index", "evidence"], default="summary")
    ap.add_argument("--turn", action="append", default=[], help="unique root id prefix, repeatable")
    ap.add_argument("--limit", type=int, default=30, help="ranked index rows, 0 for all chronologically")
    ap.add_argument("--chars", type=int, default=320, help="characters per evidence excerpt (<=1200)")
    ap.add_argument("--rates", help='verified per million prices as JSON by model: {"model":[uncached,cached,output]}')
    a = ap.parse_args()
    now = datetime.now()
    try:
        a.end = {"today": now.date(), "yesterday": now.date()-DAY}.get(a.date) or date.fromisoformat(a.date)
        a.cut = (datetime.strptime(a.until, "%H:%M:%S").time() if a.until else
                 now.time().replace(microsecond=0) if a.end == now.date() else time(23,59,59))
        if (a.end > now.date() or (a.end == now.date() and a.cut > now.time())
                or not 1 <= a.days <= 366 or a.limit < 0 or not 1 <= a.chars <= 1200):
            ap.error("Check dates, cutoff, days (1–366), limit, or chars (1–1200)")
        a.start = a.end - (a.days-1)*DAY
        a.base = a.start - (7 if a.days == 1 else a.days)*DAY if a.view == "summary" else a.start
        if a.view == "evidence" and not a.turn:
            ap.error("evidence requires --turn from index")
        if "current" in a.exclude_thread and not ACTIVE:
            ap.error("CODEX_THREAD_ID unavailable, pass an exact UUID")
        a.block = {ACTIVE if x == "current" else x for x in a.exclude_thread}
        a.rates = json.loads(a.rates) if a.rates else {}
        if not isinstance(a.rates, dict) or not all(isinstance(x,list) and len(x)==3 and
            all(type(p) in (int,float) and 0 <= p < float("inf") for p in x) for x in a.rates.values()):
            ap.error("Check --rates JSON")
    except (ValueError, OverflowError) as e:
        ap.error(str(e))
    return a


def logs(a, diag):
    # Include archived, resumed and cross-midnight conversations, regardless of filename date.
    since = datetime.combine(a.base, time.min).timestamp()
    for directory in ("sessions", "archived_sessions"):
        for path in sorted((HOME / directory).rglob("*.jsonl")):
            try:
                if path.is_symlink() or path.stat().st_mtime < since:
                    continue
                with path.open("rb") as stream:
                    yield stream
            except OSError:
                diag["unreadable_files"] += 1


def events(stream, a, diag):
    for line in stream:
        head = line[:280]
        # The large tool result and reasoning payloads aren't review material.
        if b'"response_item"' in head and b'"message"' not in head:
            continue
        if b'"event_msg"' in head and not any(w in head for w in
              (b'"task_started"', b'"task_complete"', b'"turn_aborted"', b'"token_count"', b'"user_message"', b'"agent_message"')):
            continue
        if not any(w in head for w in (b'"token_usage_record"', b'"session_meta"', b'"event_msg"', b'"response_item"')):
            if not line.rstrip().endswith(b"}"):
                diag["unrecognized_lines"] += 1
            continue
        try:
            obj = json.loads(line)
            p = obj["payload"]
            stamp = datetime.fromisoformat(obj["timestamp"].replace("Z","+00:00")).astimezone().replace(tzinfo=None)
            if not isinstance(p, dict):
                raise ValueError()
            yield stamp, obj["type"], p
        except (KeyError, ValueError, TypeError, AttributeError):
            diag["invalid_lines"] += 1


def metrics(u):
    inp, cache, out = (u.get(k,0) for k in ("input_tokens","cached_input_tokens","output_tokens"))
    total = u.get("total_tokens", inp+out)
    write = u.get("cache_write_input_tokens",0)
    if any(type(n) is not int or n < 0 for n in (inp,cache,out,write,total)) or cache > inp or not total:
        raise ValueError()
    return Counter(requests=1, tokens=total, uncached=inp-cache, cached=cache, output=out, cache_write=write)


def project_match(path, query):
    return not query or query.rstrip("/") in (path, Path(path).name)


def read_data(a, diag):
    data, seen, messages, blocked = [], set(), {}, set(a.exclude_turn)
    latest = None
    for stream in logs(a, diag):
        thread = session = cwd = turn = root = None
        records, old = [], []
        has_records = child = False
        for dt, kind, p in events(stream, a, diag):
            if kind == "session_meta":
                if thread is not None:  # copied ancestor metadata in a fork
                    continue
                thread = p.get("id") or p.get("session_id") or "unknown"
                session = p.get("session_id") or thread
                child = bool(p.get("parent_thread_id") or isinstance(p.get("source"),dict) and "subagent" in p["source"])
                cwd = (p.get("cwd") or "unknown").rstrip("/")
                if thread in a.block or session in a.block:
                    break
                if not project_match(cwd,a.project):
                    break
                continue
            typ = p.get("type")
            if kind == "event_msg" and typ == "task_started":
                turn = p.get("turn_id")
                root = p.get("root_turn_id") or turn
                if ACTIVE and thread == ACTIVE and turn and (latest is None or dt > latest[0]):
                    latest = (dt, root)
                continue
            if kind == "token_usage_record":
                has_records = True
            if dt.date() < a.base or dt.date() > a.end or (dt.date()==a.end and dt.time().replace(microsecond=0)>a.cut):
                continue
            if kind == "token_usage_record":
                rid = p.get("root_turn_id") or p.get("turn_id") or root
                if p.get("session_id") in a.block or p.get("thread_id") in a.block:
                    continue
                records.append((dt,rid,p.get("response_id"),p.get("usage"),p.get("model") or "unknown"))
            elif kind == "event_msg" and typ == "token_count" and isinstance(p.get("info"),dict):
                info = p["info"]
                u = info.get("last_token_usage")
                if u and not has_records:
                    # Only for legacy files with no token_usage_record. Never add both streams.
                    key = (thread,root,json.dumps(info.get("total_token_usage") or [str(dt),u],sort_keys=True))
                    old.append((dt,root,key,u,"legacy"))
            elif not child and turn and turn == root:
                role, s = None, ""
                if kind=="response_item" and typ=="message" and p.get("role") in ("user","assistant"):
                    role = p["role"]
                    if role=="assistant" and (a.view!="evidence" or p.get("phase") not in (None,"final_answer")):
                        continue
                    s = " ".join(x.get("text","") for x in (p.get("content") or []) if isinstance(x,dict)).strip()
                elif kind=="event_msg" and typ=="user_message":
                    role, s = "user", p.get("message") or ""
                elif kind=="event_msg" and typ in ("task_complete","agent_message") and a.view=="evidence":
                    role, s = "assistant", p.get("last_agent_message") or p.get("message") or ""
                if not isinstance(s,str) or not s or s.startswith(("# AGENTS.md","<environment_context>","<skill>","<permissions instructions>","<turn_aborted>","<subagent_notification>")):
                    continue
                if role=="user" and REVIEW.match(s):
                    blocked.add(root)
                if a.view!="summary" and dt.date()>=a.start and project_match(cwd or "unknown",a.project):
                    if a.view=="evidence" and not any(root.startswith(k) for k in a.turn):
                        continue
                    msg = messages.setdefault(root,{"thread":thread[:13]})
                    if role=="user":
                        msg.setdefault("ask",clean(s, a.chars if a.view=="evidence" else 90))
                        msg["at"] = msg.get("at",dt.isoformat(timespec="seconds"))
                        if CUE.search(s[:200]): msg["check"] = True
                        if CONFIRM.fullmatch(s.strip()): msg["short"] = True
                    else:
                        msg["answer"] = clean(s, a.chars)
                        msg["answered"] = dt.isoformat(timespec="seconds")
        if not has_records and old and not a.legacy:
            if project_match(cwd or "unknown",a.project):
                for day in {dt.date() for dt,*_ in old}:
                    diag["legacy_files_skipped_"+str(day)] += 1
            continue
        for dt,rid,key,u,model in (records if has_records else old):
            if not project_match(cwd or "unknown",a.project):
                continue
            if key and key in seen:
                diag["duplicates_skipped"] += 1
                continue
            try:
                v = metrics(u)
            except (ValueError,TypeError,AttributeError):
                diag["invalid_usage"] += 1
                continue
            if key: seen.add(key)
            else: diag["missing_response_id"] += 1
            if not has_records: diag["legacy_estimated_requests"] += 1
            data.append((dt, cwd or "unknown", rid, model, v))
    if latest and latest[1]:
        blocked.add(latest[1])
    return sorted((row for row in data if not row[2] or row[2] not in blocked), key=lambda row:row[0]),messages


def group(rows, fn):
    result = defaultdict(Counter)
    for row in rows:
        result[fn(row)] += row[-1]
    return result


def summary(a, data, rows):
    def few(v):
        return [v["requests"],v["tokens"],v["uncached"],v["cached"],v["output"]]

    def total(items):
        c = Counter()
        for row in items: c.update(row[-1])
        return c

    def breakdown(col):
        result = {}
        for k,v in sorted(group(rows,col).items(), key=lambda x:-x[1]["tokens"]):
            label = clean(k,64)
            if label in result:
                label += f"#{len(result)+1}"
            result[label] = few(v)
        return result

    agg = total(rows)
    inputs = agg["uncached"]+agg["cached"]
    current = dict(zip(("requests","tokens","uncached","cached","output"),few(agg)))
    current.update(root_turns=len({r[2] for r in rows if r[2]}),
                   missing_turn_requests=sum(1 for r in rows if not r[2]),
                   cache_hit_pct=round(100*agg["cached"]/inputs,2) if inputs else None,
                   latest_record=rows[-1][0].isoformat(timespec="seconds") if rows else None)
    # Same wall-clock cutoff on comparable days. No extrapolation over missing days.
    ref = [r for r in data if r[0].date()<a.start and
           ((a.days>1 and r[0].date()!=a.start-DAY) or r[0].time().replace(microsecond=0)<=a.cut)]
    days = group(rows+ref,lambda r:r[0].date())
    daily = {(a.base+i*DAY).isoformat():few(days[a.base+i*DAY]) if a.base+i*DAY in days else None
             for i in range((a.end-a.base).days+1)}
    models = group(rows, lambda r:r[3])
    price = None
    if rows and "legacy" not in models and not agg["cache_write"] and models.keys() <= a.rates.keys() and all(
        v["tokens"] == v["uncached"]+v["cached"]+v["output"] for v in models.values()):
        price = round(sum(sum(n*p for n,p in zip(few(v)[2:],a.rates[k])) for k,v in models.items())/1e6,4)
    paths = sorted({r[1] for r in rows})
    names = Counter(Path(k).name for k in paths)
    labels = {k:Path(k).name + (f"#{i}" if names[Path(k).name]>1 else "") for i,k in enumerate(paths,1)}
    report = dict(total=current, estimated_cost=price, columns=["requests","tokens","uncached","cached","output"],
                  daily=daily,projects=breakdown(lambda r:labels[r[1]]),models=breakdown(lambda r:r[3]),
                  hourly={f"{k:02d}":few(v)[:2] for k,v in sorted(group(rows,lambda r:r[0].hour).items())})
    if len({r[0].date() for r in ref}) == (7 if a.days==1 else a.days):
        report["prior_7_same_time_mean" if a.days==1 else "previous_period"] = [
            round(n/7,1) if a.days==1 else n for n in few(total(ref))]
    return report


def details(a, rows, messages):
    turns = group(rows,lambda r:r[2])
    meta = {}
    for dt,cwd,key,model,v in rows:
        if key:
            meta.setdefault(key,dict(turn=key,project=clean(Path(cwd).name,64),
                                      first=dt.isoformat(timespec="seconds"),requests=turns[key]["requests"],
                                      tokens=turns[key]["tokens"],**messages.get(key,{})))
    if a.view=="evidence":
        result = []
        for prefix in a.turn:
            matches = [v for k,v in meta.items() if k.startswith(prefix)]
            if len(matches)!=1:
                raise SystemExit("Unknown or ambiguous turn. Check index, date and project.")
            result.extend(matches)
        return {"evidence":result}
    items = list(meta.values())
    if a.limit:
        heavy = sorted(items,key=lambda v:-v["tokens"])
        cues = [v for v in heavy if v.get("check")]
        # Include high-volume positives even when correction keywords are common.
        first = cues[:a.limit//2] + heavy[:a.limit]
        unique = {v["turn"]:v for v in first}
        items = sorted(list(unique.values())[:a.limit],key=lambda v:v["first"])
    patterns = defaultdict(list)
    for item in meta.values():
        ask = item.get("ask","")
        match = re.match(r"^\$([\w-]+)", ask)
        if item.get("short"):
            pattern = "short"
        elif match:
            pattern = "$"+match.group(1)
        else:
            continue
        patterns[(item.get("thread"),pattern)].append(item)
    repeated = [{"thread":k[0],"signal":k[1],"count":len(g),"first":g[0]["first"],"last":g[-1]["first"]}
                for k,g in patterns.items() if len(g)>=3]
    return {"available":len(meta),"repeated":repeated,"index":items}


def main():
    a = options()
    diag = Counter()
    data, messages = read_data(a, diag)
    rows = [r for r in data if r[0].date()>=a.start]
    out = dict(start=str(a.start),end=str(a.end),until=str(a.cut),clock="system local",
               diagnostics=dict(diag))
    if not rows:
        out["status"] = "no matching usage records"
    out.update(summary(a,data,rows) if a.view=="summary" else details(a,rows,messages))
    print(json.dumps(out,ensure_ascii=False))


if __name__ == "__main__":
    main()

