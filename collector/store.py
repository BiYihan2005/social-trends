"""SQLite plan lifecycle and scheduling. All timestamps are Unix milliseconds."""

import csv
import json
import sqlite3
import time
import uuid
from contextlib import contextmanager

from .adapter import Adapter, InputError, Result, instant, iso, reference

SCHEMA = """
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY, state TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
  starts INTEGER NOT NULL, ends INTEGER NOT NULL, period INTEGER NOT NULL,
  cap INTEGER NOT NULL, calls INTEGER NOT NULL DEFAULT 0 CHECK(calls <= cap),
  window_hours INTEGER
);
CREATE TABLE IF NOT EXISTS jobs (
  plan TEXT REFERENCES plans(id), post TEXT, account TEXT NOT NULL,
  url TEXT NOT NULL, active INTEGER NOT NULL, eligible INTEGER NOT NULL,
  due INTEGER, failures INTEGER NOT NULL DEFAULT 0, last TEXT,
  attempted INTEGER, collected INTEGER, until_ms INTEGER, PRIMARY KEY(plan,post)
);
CREATE INDEX IF NOT EXISTS queue ON jobs(active,due);
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY, at INTEGER NOT NULL, result TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recipients (
  request INTEGER REFERENCES requests(id), plan TEXT, post TEXT,
  revision INTEGER NOT NULL, result TEXT NOT NULL,
  PRIMARY KEY(request,plan), FOREIGN KEY(plan,post) REFERENCES jobs(plan,post)
);
CREATE TABLE IF NOT EXISTS samples (
  plan TEXT, post TEXT, collected INTEGER, published INTEGER NOT NULL,
  account TEXT NOT NULL, likes INTEGER, replies INTEGER, reposts INTEGER,
  PRIMARY KEY(plan,post,collected), FOREIGN KEY(plan,post) REFERENCES jobs(plan,post)
);
CREATE TABLE IF NOT EXISTS gate (id INTEGER PRIMARY KEY, until_ms INTEGER NOT NULL);
INSERT OR IGNORE INTO gate(id,until_ms) VALUES (1,0);
"""
HEADERS = "platform,url,account,title,publishedAt,collectedAt,reposts,likes,comments,provider"
RETRY = {"transport", "rate_limit", "unavailable", "invalid_payload"}
PLAN_KEYS = {"version", "id", "source", "name", "start", "end", "intervalMinutes",
             "maxCalls", "posts"}
POST_KEYS = {"url", "registeredAt", "publishedAt"}


def clock():
    return time.time_ns() // 1_000_000


def connect(path):
    db = sqlite3.connect(path, isolation_level=None, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")
    db.execute("PRAGMA secure_delete = ON")
    db.executescript(SCHEMA)
    # Older databases had only a plan deadline. NULL preserves that behavior.
    with transaction(db):
        if "window_hours" not in {r[1] for r in db.execute("PRAGMA table_info(plans)")}:
            db.execute("ALTER TABLE plans ADD COLUMN window_hours INTEGER")
        if "until_ms" not in {r[1] for r in db.execute("PRAGMA table_info(jobs)")}:
            db.execute("ALTER TABLE jobs ADD COLUMN until_ms INTEGER")
    return db


@contextmanager
def transaction(db):
    with db:
        db.execute("BEGIN IMMEDIATE")
        yield


def _expire(db, now):
    db.execute("UPDATE plans SET state='expired' WHERE ends<=? AND state NOT IN "
               "('ended','expired')", (now,))


def _validate(plan):
    if (type(plan) is not dict or set(plan) - {"windowHours"} != PLAN_KEYS or plan["source"] != "api"
            or type(plan["version"]) is not int or plan["version"] != 1
            or not isinstance(plan["name"], str) or not plan["name"].strip()
            or not isinstance(plan["id"], str)
            or str(uuid.UUID(plan["id"])) != plan["id"].lower()):
        raise ValueError
    hours = plan.get("windowHours")
    if "windowHours" in plan and (type(hours) is not int or not 1 <= hours <= 2**53 - 1):
        raise ValueError
    begin, end = instant(plan["start"]), instant(plan["end"])
    period, cap, posts = plan["intervalMinutes"], plan["maxCalls"], plan["posts"]
    if (begin >= end or type(period) is not int or not 5 <= period <= 525600
            or type(cap) is not int or not 1 <= cap <= 1_000_000
            or not isinstance(posts, list) or not 1 <= len(posts) <= 1000):
        raise ValueError
    jobs = {}
    for item in posts:
        if type(item) is not dict or set(item) != POST_KEYS:
            raise ValueError
        account, post = reference(item["url"])
        registered = instant(item["registeredAt"])
        anchor = instant(item["publishedAt"]) if item["publishedAt"] is not None else registered
        eligible = max(begin, registered, anchor)
        deadline = min(end, anchor + hours * 3_600_000) if hours is not None else end
        if eligible >= end or post in jobs:
            raise ValueError
        jobs[post] = (account, item["url"], eligible, deadline)
    return plan["id"].lower(), begin, end, period * 60_000, cap, jobs


def import_plan(db, plan, now):
    try:
        pid, begin, end, period, cap, jobs = _validate(plan)
    except (ValueError, TypeError, OverflowError):
        raise InputError("计划有误，请检查版本、来源、时间、上限、链接及重复 ID") from None
    if now >= end:
        raise InputError("监测窗口已结束")
    with transaction(db):
        prior = db.execute("SELECT * FROM plans WHERE id=?", (pid,)).fetchone()
        if prior:
            if prior["state"] not in ("ready", "paused") or prior["ends"] <= now:
                raise InputError("只有待启动或已暂停且未到期的计划可以修改")
            if cap <= prior["calls"]:
                raise InputError("新上限需大于累计调用次数")
            db.execute("UPDATE plans SET starts=?,ends=?,period=?,cap=?,revision=revision+1 "
                       "WHERE id=?", (begin, end, period, cap, pid))
            db.execute("UPDATE jobs SET active=0 WHERE plan=?", (pid,))
        else:
            db.execute("INSERT INTO plans(id,state,starts,ends,period,cap) "
                       "VALUES (?,'ready',?,?,?,?)", (pid, begin, end, period, cap))
        hours = plan.get("windowHours")
        db.execute("UPDATE plans SET window_hours=? WHERE id=?", (hours, pid))
        for post, (account, url, eligible, deadline) in jobs.items():
            prior_job = db.execute("SELECT account FROM jobs WHERE plan=? AND post=?",
                                   (pid, post)).fetchone()
            if prior_job and prior_job[0] != account:
                raise InputError("同一帖号的作者发生变化，请核实并另建计划")
            if prior_job and hours is not None:
                observed = db.execute("SELECT published FROM samples WHERE plan=? AND post=? "
                                      "ORDER BY collected LIMIT 1", (pid, post)).fetchone()
                if observed:
                    deadline = min(deadline, observed[0] + hours * 3_600_000)
            db.execute("""
              INSERT INTO jobs(plan,post,account,url,active,eligible,due,until_ms)
              VALUES(?,?,?,?,1,?,?,?)
              ON CONFLICT(plan,post) DO UPDATE SET
                active=1,account=excluded.account,url=excluded.url,eligible=excluded.eligible,
                due=max(excluded.eligible,COALESCE(jobs.due,excluded.eligible)),
                until_ms=excluded.until_ms,failures=0
            """, (pid, post, account, url, eligible, eligible, deadline))
    return pid


def change(db, command, pid, now):
    states = {
        "start": ({"ready"}, "running"), "pause": ({"running"}, "paused"),
        "resume": ({"paused"}, "running"), "end": ({"running", "ready", "paused"}, "ended")
    }
    allowed, state = states[command]
    with transaction(db):
        prior = db.execute("SELECT * FROM plans WHERE id=?", (pid,)).fetchone()
        if not prior or prior["state"] not in allowed or prior["ends"] <= now:
            raise InputError("计划不存在、已过期或状态不允许此操作")
        if state == "running" and prior["calls"] >= prior["cap"]:
            raise InputError("调用次数已耗尽")
        db.execute("UPDATE plans SET state=?,revision=revision+1 WHERE id=?", (state, pid))
        if command == "resume":
            db.execute("UPDATE jobs SET due=max(eligible,?),failures=0 "
                       "WHERE plan=? AND due IS NULL AND active", (now, pid))
    return state


def _claim(db, now):
    """Commit charges before any I/O. All due consumers share one physical request."""
    with transaction(db):
        _expire(db, now)
        if db.execute("SELECT until_ms FROM gate WHERE id=1").fetchone()[0] > now:
            return None
        query = """
          SELECT j.*,p.revision,p.period FROM jobs j JOIN plans p ON p.id=j.plan
          WHERE j.active AND j.due<=? AND p.state='running'
            AND p.starts<=? AND COALESCE(j.until_ms,p.ends)>? AND p.calls<p.cap
        """
        first = db.execute(query + " ORDER BY j.due,j.post LIMIT 1", (now, now, now)).fetchone()
        if not first:
            return None
        post = first["post"]
        targets = list(db.execute(query + " AND j.post=?", (now, now, now, post)))
        req = db.execute("INSERT INTO requests(at,result) VALUES(?,'reserved')", (now,)).lastrowid
        db.execute("UPDATE gate SET until_ms=? WHERE id=1", (now + 2000,))
        for job in targets:
            pid = job["plan"]
            db.execute("INSERT INTO recipients VALUES(?,?,?,?,'reserved')",
                       (req, pid, post, job["revision"]))
            db.execute("UPDATE plans SET calls=calls+1 WHERE id=?", (pid,))
            db.execute("UPDATE jobs SET attempted=?,last='reserved',due=? WHERE plan=? AND post=?",
                       (now, now + job["period"], pid, post))
        return req, post, targets


def _apply(db, job, post, now, result):
    pid = job["plan"]
    plan = db.execute("SELECT * FROM plans WHERE id=?", (pid,)).fetchone()
    if (plan["revision"] != job["revision"] or plan["state"] != "running"
            or not job["eligible"] <= now < plan["ends"]):
        return "discarded"
    code, reading = result.code, result.reading
    if code == "ok" and (reading.account.lower() != job["account"] or reading.published > now):
        code = "mismatch"
    deadline = job["until_ms"] if job["until_ms"] is not None else plan["ends"]
    if code == "ok" and plan["window_hours"] is not None:
        # A first successful response can reveal an earlier publication date.
        deadline = min(deadline, reading.published + plan["window_hours"] * 3_600_000)
        db.execute("UPDATE jobs SET until_ms=? WHERE plan=? AND post=?", (deadline, pid, post))
    if now >= deadline:
        db.execute("UPDATE jobs SET due=NULL,last='outside_window' WHERE plan=? AND post=?",
                   (pid, post))
        return "outside_window"
    if code == "ok":
        db.execute("INSERT INTO samples VALUES(?,?,?,?,?,?,?,?)",
                   (pid, post, now, reading.published, reading.account,
                    reading.likes, reading.replies, reading.reposts))
        db.execute("UPDATE jobs SET due=?,collected=?,last='ok',failures=0 "
                   "WHERE plan=? AND post=?", (now + job["period"], now, pid, post))
    else:
        failures = job["failures"] + 1
        due = None
        if code in RETRY and failures <= 3:
            due = max(now + 60_000 * 2 ** (failures - 1), result.reset_at)
        db.execute("UPDATE jobs SET due=?,last=?,failures=? WHERE plan=? AND post=?",
                   (due, code, failures, pid, post))
    return code


def tick(db, adapter: Adapter, current=clock):
    """Dispatch at most one request per tick. The CLI owns the process lock."""
    started = current()
    claim = _claim(db, started)
    if claim is None:
        return "idle"
    req, post, jobs = claim
    try:
        result = adapter.fetch(post, started)
    except Exception:
        result = Result("transport")
    now = max(current(), started)
    with transaction(db):
        _expire(db, now)
        db.execute("UPDATE requests SET result=? WHERE id=?", (result.code, req))
        db.execute("UPDATE gate SET until_ms=max(until_ms,?) WHERE id=1", (result.reset_at,))
        for job in jobs:
            outcome = _apply(db, job, post, now, result)
            db.execute("UPDATE recipients SET result=? WHERE request=? AND plan=?",
                       (outcome, req, job["plan"]))
        if result.code == "denied":
            db.execute("UPDATE plans SET state='paused',revision=revision+1 WHERE state='running'")
        db.execute("UPDATE plans SET state='exhausted' WHERE calls>=cap AND state='running'")
    return result.code


def status(db, now):
    with transaction(db):
        _expire(db, now)
        db.execute("UPDATE plans SET state='exhausted' WHERE calls>=cap AND state='running'")
        gate = db.execute("SELECT until_ms FROM gate WHERE id=1").fetchone()[0]
        report = {"requestsReserved": db.execute("SELECT COUNT(*) FROM requests").fetchone()[0],
                  "blockedUntil": iso(gate) if gate > now else None, "plans": []}
        for p in db.execute("SELECT * FROM plans ORDER BY id"):
            entry = {"id": p["id"], "state": p["state"], "calls": p["calls"],
                     "maxCalls": p["cap"], "start": iso(p["starts"]), "end": iso(p["ends"]),
                     "intervalMinutes": p["period"] // 60_000, "windowHours": p["window_hours"],
                     "jobs": []}
            for j in db.execute("SELECT * FROM jobs WHERE plan=? AND active", (p["id"],)):
                due = max(gate, j["due"]) if j["due"] is not None else None
                deadline = j["until_ms"] if j["until_ms"] is not None else p["ends"]
                scheduled = p["state"] == "running" and due is not None and max(now, due) < deadline
                entry["jobs"].append({
                    "post": j["post"], "last": j["last"], "failures": j["failures"],
                    "attemptedAt": iso(j["attempted"]), "collectedAt": iso(j["collected"]),
                    "windowEnd": iso(deadline), "windowClosed": now >= deadline,
                    "dueAt": iso(due) if scheduled else None
                })
            report["plans"].append(entry)
        return json.dumps(report, indent=2)


def export_csv(db, pid, fp, page=1):
    writer = csv.writer(fp)
    writer.writerow(HEADERS.split(","))
    rows = db.execute("""
        SELECT s.*,j.url FROM samples s JOIN jobs j ON s.plan=j.plan AND s.post=j.post
        JOIN plans p ON p.id=s.plan WHERE s.plan=? AND j.active
          AND s.collected>=j.eligible AND s.collected<COALESCE(j.until_ms,p.ends)
        ORDER BY s.collected,s.post
        LIMIT 5000 OFFSET ?
    """, (pid,(page-1)*5000))
    count = 0
    for row in rows:
        # Only allowlisted URLs, timestamps, numeric fields and bare local account names.
        writer.writerow(["Mastodon", row["url"], row["account"], "", iso(row["published"]),
                         iso(row["collected"]), row["reposts"], row["likes"],
                         row["replies"], "mastodon"])
        count += 1
    return count
