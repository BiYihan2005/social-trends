"""Offline fixtures only. No production URL, request, or credential is needed."""

import contextlib
import csv
import io
import json
import os
import shutil
import subprocess
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from collector import __main__ as cli
from collector.adapter import InputError, Mastodon, NoRedirect, Reading, Result, SocialAdapter, instant, iso, reference
from collector.store import change, connect, export_csv, import_plan, status, tick

NOW = instant("2030-02-16T10:00:00.123Z")
ACCOUNT = "fictional_fixture_" + "z" * 32
POST = "9" * 20
TOKEN = "fake-" + "test-only" * 3


def url(post=POST, account=ACCOUNT):
    return f"https://mastodon.social/@{account}/{post}"


def plan(**opts):
    body = dict(version=1, id=str(uuid.uuid4()), source="api", name="Fixture",
                start=iso(NOW), end=iso(NOW + 7_200_000), intervalMinutes=5, maxCalls=100,
                posts=[dict(url=url(), registeredAt=iso(NOW), publishedAt=None)])
    return {**body, **opts}


def js(program, data):
    prefix = """
        import fs from 'node:fs'
        import {campaign, register, plan, importRows} from './core.mjs'
        import {parse} from './csv.mjs'
        const input = JSON.parse(fs.readFileSync(0, "utf8"))
        Date.now = () => input.now
    """
    return json.loads(subprocess.check_output(
        [shutil.which("node"), "--input-type=module", "-e", prefix + program],
        input=json.dumps({"now": NOW, **data}), text=True,
        cwd=Path(__file__).resolve().parents[1] / "dist", env={"PATH": os.environ["PATH"]}
    ))


def response(post=POST, **opts):
    payload = dict(id=post, url=url(post), visibility="public", reblog=None,
                   created_at=iso(NOW - 1000), account={"acct": ACCOUNT},
                   replies_count=0, favourites_count=7, content="ignored", reblogs_count=None)
    return 200, {}, json.dumps({**payload, **opts}).encode()


class AdapterTests(unittest.TestCase):
    def test_request_target_and_redirect_policy(self):
        with patch("urllib.request.build_opener") as opener:
            stream = opener.return_value.open.return_value.__enter__.return_value
            stream.status, stream.headers, payload = response()
            stream.read.return_value = payload
            self.assertEqual(Mastodon(TOKEN).fetch(POST, NOW).code, "ok")
            req = opener.return_value.open.call_args.args[0]
            self.assertEqual(req.full_url, "https://mastodon.social/api/v1/statuses/" + POST)
            self.assertEqual(req.get_header("Authorization"), "Bearer " + TOKEN)
            self.assertNotIn("Authorization", req.headers)
            redirect = opener.call_args.args[0]
            self.assertIsInstance(redirect, NoRedirect)
            self.assertIsNone(redirect.redirect_request(req, None, 302, "", {}, ""))
            self.assertEqual(Mastodon(TOKEN).fetch("123/../x", NOW).code, "bad_id")
            self.assertEqual(opener.call_count, 1)

    def test_reject_host_or_key_injection(self):
        for value in [None, "", "a" * 25 + "\r\n", "secret here"]:
            with self.assertRaises(InputError):
                Mastodon(value)
        for bad in [url() + "?secret=0", url() + "#x", url().replace("https", "http"),
                    url().replace(".social", ".social.example"), url("000"), url("2/../"),
                    url(account="user@elsewhere"), url(account="=1+1")]:
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                reference(bad)

    def test_nonpublic_repost_and_untrusted_payload_rejected(self):
        for changes in [{"visibility": "unlisted"}, {"visibility": "private"},
                        {"visibility": "direct"}, {"reblog": {"id": "1"}}, {"id": "1"},
                        {"account": {"acct": "other"}}, {"favourites_count": -2},
                        {"replies_count": True}, {"favourites_count": None, "replies_count": None}]:
            provider = Mastodon(TOKEN, lambda *_: response(**changes))
            with self.subTest(fields=changes):
                self.assertIsNone(provider.fetch(POST, NOW).reading)
        for bad in [b"invalid", b"[]", b"a" * (1024 * 1024 + 1)]:
            self.assertEqual(Mastodon(TOKEN, lambda *_: (200, {}, bad)).fetch(POST, NOW).code,
                             "invalid_payload")


class SchedulerTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)
        self.at = NOW
        self.hits = []

    def run_tick(self, transport=None):
        def fetch(post, token):
            self.assertEqual(token, TOKEN)
            self.hits.append(post)
            return transport() if transport else response(post)
        return tick(self.db, Mastodon(TOKEN, fetch), lambda: self.at)

    def ready(self, **opts):
        pid = import_plan(self.db, plan(**opts), self.at)
        change(self.db, "start", pid, self.at)
        return pid

    def report(self):
        return json.loads(status(self.db, self.at))

    @unittest.skipUnless(shutil.which("node"), "跨语言契约测试另需 Node.js 20+")
    def test_browser_plan_and_csv_roundtrip(self):
        web = js("""
            const c = campaign({name:"Fixture", source:"api", platforms:["Mastodon"]})
            register(c, {platform:"Mastodon", url:input.url})
            console.log(JSON.stringify({c, plan:plan(c)}))
        """, {"url": url()})
        pid = import_plan(self.db, web["plan"], NOW)
        change(self.db, "start", pid, NOW)
        self.assertEqual(self.run_tick(), "ok")
        fp = io.StringIO()
        self.assertEqual(export_csv(self.db, pid, fp), 1)
        samples = js("""
            const rows = parse(input.csv)
            const {c} = importRows(input.c, rows)
            console.log(JSON.stringify(importRows(c, rows).c.posts[0].samples))
        """, {"csv": fp.getvalue(), "c": web["c"]})
        self.assertEqual(samples, [{"t": NOW, "likes": 7, "comments": 0, "source": "mastodon"}])

    def test_duplicate_and_invalid_plans_rejected(self):
        p = plan()
        for changes in [{"posts": p["posts"] * 2}, {"source": "mock"}, {"apiKey": TOKEN},
                        {"maxCalls": True}, {"intervalMinutes": 1}, {"windowHours": False},
                        {"windowHours": 0}, {"windowHours": 1.5}, {"windowHours": None}, {"start": "2030-01-01"},
                        {"id": "../../x"}, {"posts": []}, {"end": iso(NOW)}]:
            with self.subTest(fields=changes), self.assertRaises(InputError):
                import_plan(self.db, {**p, **changes}, NOW)
        self.assertEqual(self.report()["plans"], [])

    def test_authorization_pause_resume_end_and_isolation(self):
        a = import_plan(self.db, plan(), NOW)
        self.assertEqual(self.run_tick(), "idle")
        change(self.db, "start", a, NOW)
        change(self.db, "pause", a, NOW)
        b = self.ready()
        self.assertEqual(self.run_tick(), "ok")
        self.assertEqual(self.db.execute("SELECT plan FROM samples").fetchone()[0], b)
        change(self.db, "end", b, NOW)
        self.at += 300_000
        self.assertEqual(self.run_tick(), "idle")
        change(self.db, "resume", a, self.at)
        self.assertEqual(self.run_tick(), "ok")
        self.assertEqual(len(self.hits), 2)
        with self.assertRaises(InputError):
            change(self.db, "resume", b, self.at)

    def test_merge_due_jobs_and_preserve_null_and_zero(self):
        a, b = self.ready(maxCalls=1), self.ready(maxCalls=2)
        self.assertEqual(self.run_tick(), "ok")
        self.assertEqual(self.hits, [POST])
        self.assertEqual(self.report()["requestsReserved"], 1)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM samples").fetchone()[0], 2)
        self.at += 300_000
        self.assertEqual(self.run_tick(), "ok")
        self.at += 300_000
        self.assertEqual(self.run_tick(), "idle")
        for pid, count in ((a, 1), (b, 2)):
            fp = io.StringIO()
            self.assertEqual(export_csv(self.db, pid, fp), count)
            fp.seek(0)
            row = next(csv.DictReader(fp))
            self.assertEqual((row["comments"], row["reposts"], row["likes"]), ("0", "", "7"))
            self.assertEqual((row["provider"], row["platform"]), ("mastodon", "Mastodon"))
            self.assertNotIn(TOKEN, fp.getvalue())
        self.assertTrue(all(p["state"] == "exhausted" for p in self.report()["plans"]))

    def test_page_window_and_no_account_rebinding(self):
        pid = self.ready()
        self.run_tick()
        change(self.db, "pause", pid, self.at)
        changed = plan(id=pid)
        changed["posts"][0]["url"] = url(account="another_fixture")
        with self.assertRaises(InputError):
            import_plan(self.db, changed, self.at)
        self.db.executemany("INSERT INTO samples VALUES(?,?,?,?,?,?,?,?)",
                            ((pid, POST, NOW+t, NOW, ACCOUNT, t, None, 0) for t in range(1, 5001)))
        self.assertEqual(export_csv(self.db, pid, io.StringIO()), 5000)
        second = io.StringIO()
        self.assertEqual(export_csv(self.db, pid, second, page=2), 1)
        self.assertIn(iso(NOW + 5000), second.getvalue())

    def test_time_bounds_and_expiration(self):
        post = plan()["posts"][0]
        for i, key in enumerate(("registeredAt", "publishedAt")):
            self.ready(posts=[{**post, key: iso(NOW + 20_000 * (i + 1))}], end=iso(NOW + 60_000))
        self.assertEqual(self.run_tick(), "idle")
        self.at += 20_000
        self.assertEqual(self.run_tick(), "ok")
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM samples").fetchone()[0], 1)
        self.at += 40_000
        self.assertEqual(self.run_tick(), "idle")
        self.assertTrue(all(p["state"] == "expired" for p in self.report()["plans"]))

    def test_post_deadline_limits_shared_requests(self):
        post = {**plan()["posts"][0], "publishedAt": iso(NOW - 5_400_000)}
        closed = self.ready(windowHours=1, posts=[post])
        active = self.ready(windowHours=2, posts=[post])
        self.assertEqual(self.run_tick(), "ok")
        stats = {p["id"]: p for p in self.report()["plans"]}
        self.assertEqual(stats[closed]["calls"], 0)
        self.assertTrue(stats[closed]["jobs"][0]["windowClosed"])
        self.assertEqual(stats[active]["calls"], 1)
        self.assertEqual(stats[active]["jobs"][0]["windowEnd"], iso(NOW + 1_800_000))
        self.at += 1_800_000
        self.assertEqual(self.run_tick(), "idle")
        self.assertEqual(len(self.hits), 1)

    def test_unknown_publish_time_tightens_window_before_writing(self):
        pid = self.ready(windowHours=1)
        self.assertEqual(self.report()["plans"][0]["jobs"][0]["windowEnd"], iso(NOW + 3_600_000))
        self.run_tick(lambda: response(created_at=iso(NOW - 3_600_001)))
        job = self.report()["plans"][0]["jobs"][0]
        self.assertEqual(job["last"], "outside_window")
        self.assertTrue(job["windowClosed"])
        self.assertIsNone(job["dueAt"])
        self.assertEqual(export_csv(self.db, pid, io.StringIO()), 0)
        self.at += 300_000
        self.assertEqual(self.run_tick(), "idle")

    def test_late_or_paused_inflight_result_discarded(self):
        first, second = self.ready(), self.ready(end=iso(NOW + 2_000))

        def pause():
            self.at += 2_000
            change(self.db, "pause", first, self.at)
            return response()
        self.run_tick(pause)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM samples").fetchone()[0], 0)
        outcomes = dict(self.db.execute("SELECT plan,result FROM recipients"))
        self.assertEqual(outcomes, {first: "discarded", second: "discarded"})

    def test_retry_after_global_cooldown_and_resume(self):
        self.ready()
        self.assertEqual(self.run_tick(lambda: (429, {"Retry-After": "150"}, b"")), "rate_limit")
        self.ready()
        self.at += 149_999
        self.assertEqual(self.run_tick(), "idle")
        self.at += 1
        self.assertEqual(self.run_tick(), "ok")
        self.assertEqual(self.hits, [POST, POST])
        self.assertEqual(self.report()["plans"][0]["jobs"][0]["failures"], 0)

    def test_retry_ceiling_then_manual_retry(self):
        pid = self.ready()
        for delay in [60_000, 120_000, 240_000, 500_000]:
            def fail():
                raise ConnectionError(TOKEN)
            self.assertEqual(self.run_tick(fail), "transport")
            self.at += delay
        self.assertEqual(self.run_tick(), "idle")
        self.assertNotIn(TOKEN, "\n".join(self.db.iterdump()))
        self.assertIsNone(self.report()["plans"][0]["jobs"][0]["dueAt"])
        change(self.db, "pause", pid, self.at)
        change(self.db, "resume", pid, self.at)
        self.assertEqual(self.run_tick(), "ok")

    def test_invalid_token_response_pauses_worker(self):
        self.ready()
        self.ready()
        self.assertEqual(self.run_tick(lambda: (401, {}, TOKEN.encode())), "denied")
        self.assertTrue(all(p["state"] == "paused" for p in self.report()["plans"]))
        self.assertNotIn(TOKEN, "\n".join(self.db.iterdump()))

    def test_edit_only_paused_preserves_calls_and_gate(self):
        pid = self.ready(maxCalls=2)
        modified = plan(id=pid, maxCalls=2)
        self.run_tick()
        with self.assertRaises(InputError):
            import_plan(self.db, modified, self.at)
        change(self.db, "pause", pid, self.at)
        import_plan(self.db, modified, self.at)
        change(self.db, "resume", pid, self.at)
        self.at += 2_000
        self.assertEqual(self.run_tick(), "idle")
        self.at += 300_000
        self.assertEqual(self.run_tick(), "ok")
        self.assertEqual(self.report()["plans"][0]["state"], "exhausted")


def social_post(platform="x", suffix="9", **fields):
    links = {
        "x": "https://x.com/i/status/" + suffix * 19,
        "red": "https://www.xiaohongshu.com/explore/" + suffix * 24,
        "wx": "https://mp.weixin.qq.com/s/fictional_fixture_article_" + suffix
    }
    return {"url": links[platform], "account": "demo_fixture", "official": True,
            "userId": "f" * 24 if platform == "red" else "",
            "registeredAt": iso(NOW), "publishedAt": None, **fields}


def social_plan(*posts, **fields):
    data = dict(version=2, windowHours=1, xProvider="twittrapi", features=[],
                posts=list(posts or [social_post()]))
    return plan(**{**data, **fields})


class FixtureAdapter:
    """Contract fixture. No HTTP transport or tokens."""
    def __init__(self):
        self.providers = {"xpoz", "twittrapi", "tikhub"}
        self.calls = []
        self.override = {}

    def ready(self, post):
        return post.split("|")[1] in self.providers

    def fetch(self, post, now, *, url):
        self.calls.append((post, now, url))
        resource, provider, task = post.split("|")
        platform = resource.split(":")[0]
        if (provider, task) in self.override:
            return self.override[(provider, task)]
        if task == "followers":
            reading = Reading(provider=provider, account="opaque", metrics={"followers": 10})
        elif task == "readings":
            reading = Reading(provider=provider, metrics={"reads": 321})
        elif task == "comments":
            reading = Reading(provider=provider, comments=({"id": "cx", "text": "=2+2"},))
        else:
            counters = {
                "x": {"views" if provider == "twittrapi" else "impressions": 900, "quotes": 4,
                      "bookmarks": 7, "reposts": 1},
                "red": {"shares": 1, "saves": 7},
                "wx": {"reads": 56, "shares": 8, "wow": 3, "saves": 9}
            }
            reading = Reading(provider=provider, likes=0, replies=4, metrics=counters[platform],
                              title="＝测试", published=None)
        return Result("ok", reading)


class SocialSchedulingTests(unittest.TestCase):
    def setUp(self):
        self.db = connect(":memory:")
        self.addCleanup(self.db.close)
        self.at = NOW
        self.adapter = FixtureAdapter()

    def start(self, plan):
        pid = import_plan(self.db, plan, self.at)
        change(self.db, "start", pid, self.at)
        return pid

    def run_one(self, pid=None):
        result = tick(self.db, self.adapter, lambda: self.at, only_plan=pid)
        self.at += 2_000
        return result

    def drain(self, pid=None):
        for _ in range(30):
            result = self.run_one(pid)
            if result == "idle":
                return
            self.assertEqual(result, "ok")
        self.fail("dispatch loop did not stop")

    def state(self, pid):
        return next(p for p in json.loads(status(self.db, self.at))["plans"] if p["id"] == pid)

    def rows(self, pid, page=1):
        out = io.StringIO()
        count = export_csv(self.db, pid, out, page)
        self.assertLessEqual(len(out.getvalue().encode()), 2 * 1024 * 1024)
        out.seek(0)
        items = list(csv.DictReader(out))
        self.assertEqual(count, len(items))
        return items

    @unittest.skipUnless(shutil.which("node"), "跨语言契约测试另需 Node.js 20+")
    def test_v2_web_plan_to_scheduler_and_csv_back_to_web(self):
        items = [dict(social_post(key), platform=label, kind="official", title="已录入标题")
                 for key, label in [("x", "X"), ("red", "小红书"), ("wx", "公众号")]]
        for provider in ("twittrapi", "xpoz"):
            with self.subTest(provider=provider):
                web = js("""
                    const c=campaign({name:'Fixture',source:'api',platforms:['X','小红书','公众号'],
                      features:['readings','followers','comments'],xProvider:input.provider})
                    for(const post of input.items) register(c,post)
                    console.log(JSON.stringify({c,plan:plan(c)}))
                """, {"now": self.at, "provider": provider, "items": items})
                self.assertEqual(web["plan"]["version"], 2)
                pid = self.start(web["plan"])
                self.drain(pid)
                out = io.StringIO()
                self.assertEqual(export_csv(self.db, pid, out), 9)
                restored = js("""
                    const rows = parse(input.csv)
                    const {c} = importRows(input.c,rows)
                    console.log(JSON.stringify(importRows(c,rows).c))
                """, {"csv": out.getvalue(), "now": self.at, "c": web["c"]})
                self.assertEqual(len(restored["posts"]), 3)
                x, red, wx = restored["posts"]
                for p in restored["posts"]:
                    self.assertEqual(p["title"], "已录入标题")
                    self.assertEqual(p["account"], "demo_fixture")
                    self.assertEqual([note["text"] for note in p["feedback"]], ["=2+2"])
                self.assertEqual(len(x["samples"]), 1)
                self.assertEqual(x["samples"][0]["source"], provider)
                self.assertEqual(x["samples"][0]["views" if provider == "twittrapi"
                                                else "impressions"], 900)
                self.assertEqual(len(red["samples"]), 2)
                self.assertEqual(red["samples"][1]["reads"], 321)
                self.assertEqual(red["samples"][1]["readAt"], red["samples"][1]["t"])
                self.assertNotIn("reads", red["samples"][0])
                self.assertEqual(wx["samples"][0]["wow"], 3)
                self.assertEqual(sorted((r["platform"], r["n"]) for r in restored["followerSamples"]),
                                 [("X", 10), ("小红书", 10)])

    def test_real_adapter_parsers_use_fake_transport_only(self):
        pid = self.start(social_plan(social_post(), social_post("wx"), xProvider="xpoz"))
        def fixture(request):
            if request.method == "GET":
                body = {"results": [{"id": "9" * 19, "impressionCount": 900}]}
            else:
                body = {"code": 200, "data": {"read_num": 600, "like_count": 0}}
            return 200, {}, json.dumps(body).encode()
        self.adapter = SocialAdapter({"xpoz": TOKEN, "tikhub": TOKEN}, transport=fixture)
        self.drain()
        rows = {row["platform"]: row for row in self.rows(pid)}
        self.assertEqual(rows["公众号"]["reads"], "600")
        self.assertEqual(rows["公众号"]["likes"], "0")
        self.assertEqual(rows["X"]["impressions"], "900")
        self.assertEqual(rows["X"]["views"], "")
        self.assertNotIn(TOKEN, "\n".join(self.db.iterdump()))

    def test_strict_plan_contract_and_duplicate_id(self):
        for patch in (dict(xProvider="mock"), dict(features=["comments", "comments"]),
                      dict(features=["extra"]), dict(posts=[social_post(official=1)]),
                      dict(posts=[social_post(apiKey=TOKEN)]), dict(token=TOKEN),
                      dict(posts=[social_post(), social_post()]),
                      dict(posts=[social_post(), social_post(url=url())]),
                      dict(features=["followers"], posts=[social_post("red", userId="")] ),
                      dict(posts=[social_post(account="Bearer " + TOKEN)])):
            with self.assertRaises(InputError):
                self.start(social_plan(**patch))
        self.assertNotIn(TOKEN, "\n".join(self.db.iterdump()))

    def test_plan_scoped_claim_recipients_and_denial(self):
        first = self.start(social_plan(social_post("red"), social_post()))
        second = self.start(social_plan())
        third = self.start(social_plan())
        self.assertEqual(self.run_one("missing"), "idle")
        self.assertEqual(self.run_one(second), "ok")
        self.assertEqual([self.state(pid)["calls"] for pid in (first, second, third)], [0, 1, 0])
        self.assertEqual(self.rows(first), [])
        self.assertEqual(self.rows(third), [])
        self.assertEqual(self.rows(second)[0]["platform"], "X")
        self.adapter.override["twittrapi", "stats"] = Result("denied")
        self.assertEqual(self.run_one(third), "denied")
        self.assertEqual(self.state(third)["state"], "paused")
        self.assertEqual(self.state(second)["state"], "running")
        self.assertTrue(all(job["last"] is None for job in self.state(first)["jobs"]))

    def test_missing_credential_does_not_consume_calls_or_stall(self):
        pid = self.start(social_plan(social_post("red"), social_post()))
        self.adapter.providers = {"twittrapi"}
        self.drain()
        self.assertEqual(self.state(pid)["calls"], 1)
        self.assertEqual(self.rows(pid)[0]["provider"], "twittrapi")
        self.assertIn("missing_credential", [x["last"] for x in self.state(pid)["jobs"]])
        self.adapter.providers.add("tikhub")
        self.drain()
        self.assertEqual(self.state(pid)["calls"], 2)
        self.assertEqual(self.rows(pid)[1]["provider"], "tikhub")

    def test_quota_cooldown_and_auth_failures_are_per_provider(self):
        pid = self.start(social_plan(social_post("red"), social_post("wx"), social_post()))
        self.adapter.override["tikhub", "stats"] = Result("rate_limit")
        self.assertEqual(self.run_one(), "rate_limit")
        self.assertEqual(self.run_one(), "ok")
        self.assertEqual(self.rows(pid)[0]["platform"], "X")
        self.assertEqual(self.run_one(), "idle")
        self.at = NOW + 60_000
        self.adapter.override["tikhub", "stats"] = Result("denied")
        self.assertEqual(self.run_one(), "denied")
        self.assertEqual(self.state(pid)["state"], "running")
        self.assertEqual(self.run_one(), "idle")
        self.at += 300_000
        self.assertEqual(self.run_one(), "ok")
        self.assertEqual(len(self.rows(pid)), 2)

    def test_account_and_post_requests_merged_across_plans(self):
        a, b = social_post(), social_post(suffix="8")
        first = self.start(social_plan(a, b, features=["followers"]))
        second = self.start(social_plan(a, features=["followers"]))
        self.drain()
        self.assertEqual(len(self.adapter.calls), 3)
        self.assertEqual(self.state(first)["calls"], 3)
        self.assertEqual(self.state(second)["calls"], 2)
        for pid in (first, second):
            observations = [x for x in self.rows(pid) if x["followers"]]
            self.assertEqual(len(observations), 1)
            self.assertEqual(observations[0]["account"], "")
            self.assertEqual(observations[0]["followers"], "10")
            self.assertEqual(observations[0]["url"], a["url"])

    def test_new_publication_time_closes_all_related_jobs(self):
        pid = self.start(social_plan(social_post("red"), features=["readings","followers","comments"]))
        self.adapter.override["tikhub", "stats"] = Result("ok", Reading(
            provider="tikhub", published=NOW - 3_600_000, likes=10))
        self.assertEqual(self.run_one(), "ok")
        self.assertEqual(self.run_one(), "idle")
        self.assertTrue(all(job["windowClosed"] for job in self.state(pid)["jobs"]))
        self.assertEqual(self.rows(pid), [])
        self.assertEqual(self.state(pid)["calls"], 1)

    def test_no_data_waits_normal_interval_without_fabricating_zero(self):
        pid = self.start(social_plan(social_post("red"), features=["readings"]))
        self.adapter.override["tikhub", "readings"] = Result("no_data")
        self.assertEqual(self.run_one(), "ok")
        self.assertEqual(self.run_one(), "no_data")
        self.at += 120_000
        self.assertEqual(self.run_one(), "idle")
        self.assertEqual(self.rows(pid)[0]["reads"], "")
        self.at = NOW + 302_000
        self.adapter.override.clear()
        self.drain()
        reading = self.rows(pid)[-1]
        self.assertEqual(reading["reads"], "321")
        self.assertEqual(reading["readAt"], reading["collectedAt"])
        self.assertEqual(reading["likes"], "")

    def test_provider_counters_formula_and_comment_dedup(self):
        pid = self.start(social_plan(features=["comments"]))
        alt = self.start(social_plan(xProvider="xpoz"))
        self.drain()
        self.at += 300_000
        self.drain()
        stats, note, _ = self.rows(pid)
        self.assertEqual((stats["views"], stats["impressions"], stats["likes"]), ("900", "", "0"))
        self.assertEqual(stats["title"], "'＝测试")
        self.assertEqual(stats["publishedAt"], "")
        self.assertEqual(note["comment"], "'=2+2")
        self.assertEqual(note["commentId"], "cx")
        self.assertEqual(self.rows(alt)[0]["impressions"], "900")
        self.assertEqual(self.rows(alt)[0]["views"], "")
        self.assertEqual(len(self.adapter.calls), 6)

    def test_reject_sensitive_payload_before_persistence(self):
        pid = self.start(social_plan(features=["comments"]))
        self.adapter.override["twittrapi", "stats"] = Result("ok", Reading(
            provider="twittrapi", likes=17, title="Bearer " + TOKEN))
        self.adapter.override["twittrapi", "comments"] = Result("ok", Reading(
            provider="twittrapi", comments=({"text": "safe"}, {"text": "API_KEY=" + TOKEN})))
        self.assertEqual(self.run_one(), "invalid_payload")
        self.assertEqual(self.run_one(), "invalid_payload")
        self.assertNotIn(TOKEN, "\n".join(self.db.iterdump()))
        self.assertEqual(self.rows(pid), [])

    def test_utf8_export_paginates_without_truncation(self):
        pid = self.start(social_plan(features=["comments"]))
        self.adapter.override["twittrapi", "comments"] = Result("ok", Reading(
            provider="twittrapi", comments=tuple({"id": str(i), "text": "甲" * 4096}
                                                for i in range(180))))
        self.drain()
        a, b = self.rows(pid), self.rows(pid, 2)
        self.assertTrue(a and b)
        self.assertEqual(len(a) + len(b), 181)
        self.assertEqual(len({x["commentId"] for x in a + b}), 181)
        self.assertEqual(self.rows(pid, 3), [])


class DatabaseAndTransportTests(unittest.TestCase):
    def test_remote_requires_tls_and_session_mode(self):
        from collector.database import _options
        from unittest.mock import patch
        # Synthetic, parse only. Never open a network connection.
        uri = "postgresql" + "://" + "reader:only%40tests@db.example:5432/campaign"
        with patch.dict("os.environ", {}, clear=True):
            options = _options(uri)
            self.assertEqual(options["sslmode"], "verify-full")
            self.assertEqual(options["sslrootcert"], "system")
            self.assertEqual(options["password"], "only@tests")
        for invalid in (uri + "?sslmode=disable", uri.replace("5432", "6543"),
                        uri + "?options=bad", uri + "#extra", uri.replace("reader:", "")):
            with self.assertRaises(InputError) as error:
                _options(invalid)
            self.assertNotIn("only", str(error.exception))

    def test_each_key_goes_only_to_its_own_host_without_redirects(self):
        keys = {name: "sample-for-tests-" + name for name in ("twittrapi","xpoz","tikhub")}
        seen = []
        def stub(request):
            seen.append(request)
            return 302, {"Location":"https://redirect.example"}, b""
        client = SocialAdapter(keys, transport=stub)
        for provider, url, host in (
                ("twittrapi","https://x.com/i/status/123","api.twittrapi.com"),
                ("xpoz","https://x.com/i/status/123","api.xpoz.ai"),
                ("tikhub","https://mp.weixin.qq.com/s/example","api.tikhub.io")):
            job = reference(url)[1]+"|"+provider+"|stats"
            self.assertEqual(client.fetch(job, 0, url).code, "rejected")
            self.assertEqual(len(seen), 1)
            req = seen.pop()
            self.assertEqual(req.host, host)
            self.assertNotIn(keys[provider], req.full_url)
            self.assertEqual(len(req.unredirected_hdrs), 1)
            auth = next(iter(req.unredirected_hdrs.values()))
            self.assertEqual(auth, ("" if provider=="twittrapi" else "Bearer ") + keys[provider])

    def test_no_credential_no_request(self):
        def unexpected(*args):
            self.fail("No transport allowed")
        result = SocialAdapter({}, transport=unexpected).fetch(
            "x:123|xpoz|stats", 0, "https://x.com/i/status/123")
        self.assertEqual(result.code, "missing_credential")


class CLIWorkflow(unittest.TestCase):
    def test_private_directory_process_lock_and_command_flow(self):
        with patch("urllib.request.build_opener"), tempfile.TemporaryDirectory() as folder, patch.dict(
            os.environ, {"SOCIAL_TRENDS_HOME": folder, "MASTODON_TOKEN": TOKEN}, clear=True
        ), patch("collector.__main__.clock", lambda: NOW):
            home = Path(folder)
            source, dest = home / "plan.json", home / "out.csv"
            item = plan()
            source.write_text(json.dumps(item))
            pid = item["id"]
            log = io.StringIO()
            with contextlib.redirect_stdout(log), contextlib.redirect_stderr(log):
                self.assertEqual(cli.main(["init"]), 0)
                self.assertEqual(cli.main(["import", str(source)]), 0)
                self.assertEqual(cli.main(["start", pid]), 0)
                with cli.lock(home):
                    self.assertEqual(cli.main(["tick"]), 1)
                fake = Mastodon(TOKEN, lambda *_: response())
                with patch("collector.__main__.Mastodon", return_value=fake), patch(
                    "collector.__main__.tick", side_effect=lambda db, a: tick(db, a, lambda: NOW)
                ):
                    self.assertEqual(cli.main(["tick"]), 0)
                self.assertEqual(cli.main(["history", pid]), 0)
                self.assertEqual(cli.main(["status"]), 0)
                self.assertEqual(cli.main(["export", pid, str(dest)]), 0)
                self.assertEqual(cli.main(["export", pid, str(dest)]), 1)
            self.assertIn("mastodon", dest.read_text())
            self.assertNotIn(TOKEN, log.getvalue())
            self.assertNotIn(TOKEN.encode(), (home / "data.sqlite3").read_bytes())
            for file in (home / "data.sqlite3", home / "worker.lock", dest):
                self.assertEqual(file.stat().st_mode & 0o077, 0)


if __name__ == "__main__":
    unittest.main()
