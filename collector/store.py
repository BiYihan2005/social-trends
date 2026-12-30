"""SQLite plan lifecycle and scheduling. All timestamps are Unix milliseconds."""

import csv
import io
import re
import unicodedata
import json
import sqlite3
import time
import uuid
from contextlib import contextmanager

from . import adapter as sources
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
CREATE TABLE IF NOT EXISTS provider_gates (
  provider TEXT PRIMARY KEY, until_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS bindings (
  plan TEXT, post TEXT, url TEXT, eligible INTEGER NOT NULL, until_ms INTEGER NOT NULL,
  PRIMARY KEY(plan,post,url), FOREIGN KEY(plan,post) REFERENCES jobs(plan,post)
);
CREATE INDEX IF NOT EXISTS resource_by_url ON bindings(plan,url);
CREATE TABLE IF NOT EXISTS sample_meta (
  plan TEXT, post TEXT, collected INTEGER, platform TEXT NOT NULL, provider TEXT NOT NULL,
  title TEXT, reads INTEGER, read_at INTEGER, impressions INTEGER, shares INTEGER,
  bookmarks INTEGER, quotes INTEGER, saves INTEGER, wow INTEGER, followers INTEGER, views INTEGER,
  PRIMARY KEY(plan,post,collected),
  FOREIGN KEY(plan,post,collected) REFERENCES samples(plan,post,collected)
);
CREATE TABLE IF NOT EXISTS comments (
  plan TEXT, post TEXT, collected INTEGER, comment_key TEXT, external_id TEXT, body TEXT NOT NULL,
  PRIMARY KEY(plan,post,comment_key),
  FOREIGN KEY(plan,post,collected) REFERENCES samples(plan,post,collected)
);
CREATE INDEX IF NOT EXISTS comments_by_sample ON comments(plan,post,collected);
"""
HEADERS = ("platform,url,account,title,publishedAt,collectedAt,reposts,likes,comments,reads,"
           "readAt,impressions,shares,bookmarks,quotes,saves,wow,followers,views,comment,commentId,provider")
COUNTERS = ("likes", "comments", "reposts", "reads", "impressions", "shares", "bookmarks",
            "quotes", "saves", "wow", "followers", "views")
PLATFORMS = {"x": "X", "red": "小红书", "wx": "公众号"}
SENSITIVE = re.compile(
    r"\bbearer\s+\S+|(?:api[_-]?key|client[_-]?secret|(?:access[_-]?|refresh[_-]?)?"
    r"token|password|authorization|cookie|signature|sessionid)\s*[:=]\s*\S+|"
    r"\b(?:ghp_|github_pat_|sk-)[a-zA-Z0-9_-]{16,}", re.I)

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
        if "views" not in {r[1] for r in db.execute("PRAGMA table_info(sample_meta)")}:
            db.execute("ALTER TABLE sample_meta ADD COLUMN views INTEGER")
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


def _text(value, limit):
    if value is None:
        return ""
    if (not isinstance(value, str) or len(value.encode("utf-16-le")) > limit * 2
            or SENSITIVE.search(value) or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]", value)):
        raise ValueError
    return value.strip()


def _provider(post):
    return post.split("|")[1] if "|" in post else "mastodon"


def _platform(post):
    return PLATFORMS.get(post.split(":")[0], "Mastodon")


def _validate(plan):
    if type(plan) is not dict or type(plan.get("version")) is not int or plan["version"] not in (1, 2):
        raise ValueError
    modern = plan["version"] == 2
    required = PLAN_KEYS | ({"xProvider", "features"} if modern else set())
    if (set(plan) - {"windowHours"} != required or plan["source"] != "api"
            or not _text(plan["name"], 512) or not isinstance(plan["id"], str)
            or str(uuid.UUID(plan["id"])) != plan["id"].lower()):
        raise ValueError
    if modern:
        features = plan["features"]
        if (plan["xProvider"] not in ("twittrapi", "xpoz") or type(features) is not list
                or len(set(features)) != len(features)
                or set(features) - {"comments", "readings", "followers"}):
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
    jobs, seen = {}, set()
    expected = POST_KEYS | ({"official", "account", "userId"} if modern else set())
    for item in posts:
        if type(item) is not dict or set(item) != expected:
            raise ValueError
        url = _text(item["url"], 2048)
        account, resource = reference(url)
        if resource in seen or url != item["url"] or not url:
            raise ValueError
        seen.add(resource)
        registered = instant(item["registeredAt"])
        anchor = instant(item["publishedAt"]) if item["publishedAt"] is not None else registered
        eligible = max(begin, registered, anchor)
        deadline = min(end, anchor + hours * 3_600_000) if hours is not None else end
        if eligible >= end:
            raise ValueError
        if modern:
            if (type(item["official"]) is not bool or not isinstance(item["account"], str)
                    or not isinstance(item["userId"], str)):
                raise ValueError
            _text(item["account"], 160)
            _text(item["userId"], 160)
            tasks = sources.expand_jobs(plan, item)
        else:
            if not resource.isdigit():
                raise ValueError
            tasks = [(resource, account)]
        if not tasks:
            raise ValueError
        for post, author in tasks:
            if modern and (post.count("|") != 2 or _platform(post) == "Mastodon"
                           or _provider(post) not in ("tikhub", "twittrapi", "xpoz")):
                raise ValueError
            _text(post, 512)
            author = _text(author, 160)
            if post in jobs and not post.endswith("|followers"):
                raise ValueError
            jobs.setdefault(post, []).append((author, url, eligible, deadline))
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
        db.execute("DELETE FROM bindings WHERE plan=?", (pid,))
        for post, resources in jobs.items():
            account, url, eligible, _ = min(resources, key=lambda r: r[2])
            prior_job = db.execute("SELECT account FROM jobs WHERE plan=? AND post=?",
                                   (pid, post)).fetchone()
            if prior_job and prior_job[0] != account and _provider(post) == "mastodon":
                raise InputError("同一帖号的作者发生变化，请核实并另建计划")
            bounds = []
            for _, link, first, deadline in resources:
                if prior and hours is not None:
                    observed = db.execute(
                        "SELECT min(published) FROM samples s JOIN jobs j ON "
                        "s.plan=j.plan AND s.post=j.post WHERE s.plan=? AND j.url=? "
                        "AND s.published>0 AND s.post NOT LIKE '%|followers'", (pid, link)
                    ).fetchone()[0]
                    if observed is not None:
                        deadline = min(deadline, observed + hours * 3_600_000)
                bounds.append((pid, post, link, first, deadline))
            db.execute("""
              INSERT INTO jobs(plan,post,account,url,active,eligible,due,until_ms)
              VALUES(?,?,?,?,1,?,?,?)
              ON CONFLICT(plan,post) DO UPDATE SET
                active=1,account=excluded.account,url=excluded.url,eligible=excluded.eligible,
                due=max(excluded.eligible,COALESCE(jobs.due,excluded.eligible)),
                until_ms=excluded.until_ms,failures=0
            """, (pid, post, account, url, eligible, eligible, max(r[4] for r in bounds)))
            db.executemany("INSERT INTO bindings VALUES(?,?,?,?,?)", bounds)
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


def _claim(db, now, adapter, *, only_plan=None):
    """Reserve one authorized request, independently of unrelated provider limits."""
    with transaction(db):
        _expire(db, now)
        if db.execute("SELECT until_ms FROM gate WHERE id=1").fetchone()[0] > now:
            return None
        blocked = {r[0] for r in db.execute(
            "SELECT provider FROM provider_gates WHERE until_ms>?", (now,))}
        query = """
          SELECT j.*,p.revision,p.period FROM jobs j JOIN plans p ON p.id=j.plan
          WHERE j.active AND j.due<=? AND p.state='running'
            AND p.starts<=? AND COALESCE(j.until_ms,p.ends)>? AND p.calls<p.cap
        """
        params = (now, now, now)
        if only_plan is not None:
            query += " AND j.plan=?"
            params += (only_plan,)
        # Stats first when due together: the publication date may close other jobs.
        order = " ORDER BY j.due,CASE WHEN j.post LIKE '%|stats' THEN 0 ELSE 1 END,j.post"
        ready = getattr(adapter, "ready", None)
        for first in db.execute(query + order, params):
            post = first["post"]
            if _provider(post) in blocked:
                continue
            if (ready(post) if ready else post.isdigit()):
                break
            db.execute("UPDATE jobs SET last='missing_credential' WHERE plan=? AND post=?",
                       (first["plan"], post))
        else:
            return None
        targets = list(db.execute(query + " AND j.post=?", params + (post,)))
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


def _clean(post, reading, now):
    """Accept typed counters and plain, bounded text only. Never persist raw payloads."""
    if getattr(reading, "provider", "") not in ("", None, _provider(post)):
        raise ValueError
    account = _text(reading.account, 160)
    title = _text(getattr(reading, "title", ""), 512)
    # The returned account can be an opaque ID, not the registered display name.
    if post.endswith("|followers"):
        account, title, published = "", "", None
    else:
        published = reading.published
    if published is not None and (type(published) is not int or not 0 < published <= now):
        raise ValueError
    incoming = getattr(reading, "metrics", None) or {}
    if type(incoming) is not dict:
        raise ValueError
    values = {key: incoming.get(key) for key in COUNTERS}
    for key, val in (("likes", reading.likes), ("comments", reading.replies),
                     ("reposts", reading.reposts)):
        if val is not None:
            if values[key] is not None and values[key] != val:
                raise ValueError
            values[key] = val
    if any(v is not None and (type(v) is not int or not 0 <= v <= 2**53 - 1)
           for v in values.values()):
        raise ValueError
    read_at = None
    if _platform(post) == "小红书" and values["reads"] is not None:
        read_at = incoming.get("readAt") if incoming.get("readAt") is not None else now
        if type(read_at) is not int or not (published or 0) <= read_at <= now:
            raise ValueError
    notes = {}
    for item in getattr(reading, "comments", ()) or ():
        external_id = _text(item.get("id"), 256)
        body = _text(item["text"], 4096)
        if not body:
            continue
        key = "id:" + external_id if external_id else "text:" + " ".join(body.split())
        if key in notes and notes[key][1] != body and external_id:
            raise ValueError
        notes[key] = (external_id, body)
    return account, published, title, values, read_at, notes


def _tighten(db, pid, job, deadline):
    """One new publication time constrains every job linked to this campaign URL."""
    db.execute("UPDATE bindings SET until_ms=min(until_ms,?) WHERE plan=? AND url=?",
               (deadline, pid, job["url"]))
    db.execute("""
        UPDATE jobs SET until_ms=(SELECT max(b.until_ms) FROM bindings b
                                   WHERE b.plan=jobs.plan AND b.post=jobs.post)
        WHERE plan=? AND post IN (SELECT post FROM bindings WHERE plan=? AND url=?)
    """, (pid, pid, job["url"]))
    # Pre-migration jobs have no bindings until the next plan import.
    db.execute("UPDATE jobs SET until_ms=min(COALESCE(until_ms,?),?) WHERE plan=? AND post=?",
               (deadline, deadline, pid, job["post"]))


def _save(db, pid, post, now, record):
    account, published, title, v, read_at, notes = record
    new_notes = []
    for key, (external_id, body) in notes.items():
        prior = db.execute("SELECT body FROM comments WHERE plan=? AND post=? AND comment_key=?",
                           (pid, post, key)).fetchone()
        if prior and external_id and prior[0] != body:
            return "comment_conflict"
        if not prior:
            new_notes.append((pid, post, now, key, external_id, body))
    if not new_notes and not any(n is not None for n in v.values()):
        return "ok" if notes else "no_data"
    # published=0 is reserved for missing data in the non-null legacy schema.
    db.execute("INSERT INTO samples VALUES(?,?,?,?,?,?,?,?)",
               (pid, post, now, published or 0, account, v["likes"], v["comments"], v["reposts"]))
    if "|" in post:
        db.execute("INSERT INTO sample_meta VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                   (pid, post, now, _platform(post), _provider(post), title, v["reads"], read_at,
                    v["impressions"], v["shares"], v["bookmarks"], v["quotes"], v["saves"],
                    v["wow"], v["followers"], v["views"]))
    db.executemany("INSERT INTO comments VALUES(?,?,?,?,?,?)", new_notes)
    return "ok"


def _apply(db, job, post, now, code, reset_at, record):
    pid = job["plan"]
    plan = db.execute("SELECT * FROM plans WHERE id=?", (pid,)).fetchone()
    if (plan["revision"] != job["revision"] or plan["state"] != "running"
            or not job["eligible"] <= now < plan["ends"]):
        return "discarded"
    deadline = job["until_ms"] if job["until_ms"] is not None else plan["ends"]
    if code == "ok":
        account, published, _, _, read_at, _ = record
        if _provider(post) == "mastodon" and account.lower() != job["account"]:
            code = "mismatch"
        if read_at is not None and read_at < plan["starts"]:
            code = "invalid_payload"
        if code == "ok" and published is not None and plan["window_hours"] is not None:
            deadline = min(deadline, published + plan["window_hours"] * 3_600_000)
            _tighten(db, pid, job, deadline)
    if now >= deadline:
        db.execute("UPDATE jobs SET due=NULL,last='outside_window' WHERE plan=? AND post=?",
                   (pid, post))
        return "outside_window"
    if code == "ok":
        code = _save(db, pid, post, now, record)
    if code in ("ok", "no_data"):
        # An empty public response is not a zero. Wait for the normal next interval.
        db.execute("UPDATE jobs SET due=?,collected=COALESCE(?,collected),last=?,failures=0 "
                   "WHERE plan=? AND post=?",
                   (now + job["period"], now if code == "ok" else None, code, pid, post))
    else:
        failures = job["failures"] + 1
        due = None
        if code in RETRY and failures <= 3:
            due = max(now + 60_000 * 2 ** (failures - 1), reset_at)
        db.execute("UPDATE jobs SET due=?,last=?,failures=? WHERE plan=? AND post=?",
                   (due, code, failures, pid, post))
    return code


def _pause_denied(db, provider, *, only_plan=None):
    query = "SELECT id FROM plans WHERE state='running'"
    args = ()
    if only_plan is not None:
        query += " AND id=?"
        args = (only_plan,)
    for plan in list(db.execute(query, args)):
        pid = plan[0]
        affected = False
        other = False
        for row in list(db.execute("SELECT post FROM jobs WHERE plan=? AND active", (pid,))):
            if _provider(row[0]) == provider:
                affected = True
                db.execute("UPDATE jobs SET last='denied',due=NULL WHERE plan=? AND post=?",
                           (pid, row[0]))
            else:
                other = True
        if affected and not other:
            db.execute("UPDATE plans SET state='paused',revision=revision+1 WHERE id=?", (pid,))


def tick(db, adapter: Adapter, current=clock, *, only_plan=None):
    """Dispatch at most one request per tick. The CLI owns the process lock."""
    started = current()
    claim = _claim(db, started, adapter, only_plan=only_plan)
    if claim is None:
        return "idle"
    req, post, jobs = claim
    try:
        result = (adapter.fetch(post, started, url=jobs[0]["url"]) if "|" in post
                  else adapter.fetch(post, started))
    except Exception:
        result = Result("transport")
    now = max(current(), started)
    allowed = RETRY | {"ok", "denied", "no_data", "not_found", "rejected", "not_public_original",
                       "bad_id", "mismatch", "unsupported", "not_supported", "unsafe", "bad_request", "quota",
                       "business", "missing_credential", "unsafe_payload", "not_public"}
    code = result.code if result.code in allowed else "invalid_payload"
    record = None
    if code == "ok":
        try:
            record = _clean(post, result.reading, now)
        except (KeyError, AttributeError, TypeError, ValueError, OverflowError):
            code = "invalid_payload"
    reset_at = result.reset_at if type(result.reset_at) is int and 0 < result.reset_at < 253402300800000 else 0
    if code == "rate_limit":
        reset_at = max(reset_at, now + 60_000)
    with transaction(db):
        _expire(db, now)
        db.execute("UPDATE requests SET result=? WHERE id=?", (code, req))
        if reset_at:
            db.execute("INSERT INTO provider_gates VALUES(?,?) ON CONFLICT(provider) DO UPDATE "
                       "SET until_ms=max(until_ms,excluded.until_ms)", (_provider(post), reset_at))
        for job in jobs:
            outcome = _apply(db, job, post, now, code, reset_at, record)
            db.execute("UPDATE recipients SET result=? WHERE request=? AND plan=?",
                       (outcome, req, job["plan"]))
        if code == "denied":
            _pause_denied(db, _provider(post), only_plan=only_plan)
        db.execute("UPDATE plans SET state='exhausted' WHERE calls>=cap AND state='running'")
    return code


def status(db, now):
    with transaction(db):
        _expire(db, now)
        db.execute("UPDATE plans SET state='exhausted' WHERE calls>=cap AND state='running'")
        gate = db.execute("SELECT until_ms FROM gate WHERE id=1").fetchone()[0]
        limits = dict(db.execute("SELECT provider,until_ms FROM provider_gates WHERE until_ms>?", (now,)))
        report = {"requestsReserved": db.execute("SELECT COUNT(*) FROM requests").fetchone()[0],
                  "blockedUntil": iso(gate) if gate > now else None,
                  "providerBlockedUntil": {k: iso(v) for k, v in limits.items()}, "plans": []}
        for p in db.execute("SELECT * FROM plans ORDER BY id"):
            entry = {"id": p["id"], "state": p["state"], "calls": p["calls"],
                     "maxCalls": p["cap"], "start": iso(p["starts"]), "end": iso(p["ends"]),
                     "intervalMinutes": p["period"] // 60_000, "windowHours": p["window_hours"],
                     "jobs": []}
            for j in db.execute("SELECT * FROM jobs WHERE plan=? AND active", (p["id"],)):
                provider = _provider(j["post"])
                due = max(gate, limits.get(provider, 0), j["due"]) if j["due"] is not None else None
                deadline = j["until_ms"] if j["until_ms"] is not None else p["ends"]
                scheduled = (p["state"] == "running" and due is not None and max(now, due) < deadline
                             and j["last"] != "missing_credential")
                entry["jobs"].append({
                    "post": j["post"], "provider": provider,
                    "platform": _platform(j["post"]), "last": j["last"], "failures": j["failures"],
                    "attemptedAt": iso(j["attempted"]), "collectedAt": iso(j["collected"]),
                    "windowEnd": iso(deadline), "windowClosed": now >= deadline,
                    "dueAt": iso(due) if scheduled else None
                })
            report["plans"].append(entry)
        return json.dumps(report, indent=2)


def _cell(value):
    # Spreadsheet applications can evaluate text even inside quoted CSV cells.
    if not isinstance(value, str):
        return value
    for ch in value:
        if ch.isspace() or unicodedata.category(ch) == "Cf":
            continue
        if ch in "=+-@＝＋－＠":
            return "'" + value
        break
    return value


def export_csv(db, pid, fp, page=1):
    headers = HEADERS.split(",")
    csv.writer(fp).writerow(headers)
    rows = db.execute("""
        SELECT s.*,j.url,m.platform,m.provider,m.title,m.reads,m.read_at,m.impressions,
               m.shares,m.bookmarks,m.quotes,m.saves,m.wow,m.followers,m.views,
               c.external_id,c.body
        FROM samples s JOIN jobs j ON s.plan=j.plan AND s.post=j.post
        JOIN plans p ON p.id=s.plan
        LEFT JOIN sample_meta m ON m.plan=s.plan AND m.post=s.post AND m.collected=s.collected
        LEFT JOIN comments c ON c.plan=s.plan AND c.post=s.post AND c.collected=s.collected
        WHERE s.plan=? AND j.active AND s.collected>=j.eligible
          AND s.collected<COALESCE(j.until_ms,p.ends)
        ORDER BY s.collected,s.post,c.comment_key
    """, (pid,))
    # Enforce both browser bounds after CSV escaping, including UTF-8 and CRLF.
    line = io.StringIO(newline="")
    writer = csv.writer(line)
    header_size = len(HEADERS) + 2
    size, current, count = header_size, 1, 0
    for r in rows:
        values = [r["platform"] or "Mastodon", r["url"], r["account"], r["title"],
                  iso(r["published"] or None), iso(r["collected"]), r["reposts"], r["likes"],
                  r["replies"], r["reads"], iso(r["read_at"]), r["impressions"], r["shares"],
                  r["bookmarks"], r["quotes"], r["saves"], r["wow"], r["followers"], r["views"],
                  r["body"], r["external_id"], r["provider"] or "mastodon"]
        line.seek(0)
        line.truncate()
        writer.writerow([_cell(v) for v in values])
        encoded = line.getvalue()
        length = len(encoded.encode("utf-8"))
        if count >= 5000 or size + length > 2 * 1024 * 1024:
            if current == page:
                break
            size, count, current = header_size, 0, current + 1
        if current == page:
            fp.write(encoded)
        count += 1
        size += length
    return count if current == page else 0
