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
from collector.adapter import InputError, Mastodon, NoRedirect, instant, iso, reference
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


class CLIWorkflow(unittest.TestCase):
    def test_private_directory_process_lock_and_command_flow(self):
        with patch("urllib.request.build_opener"), tempfile.TemporaryDirectory() as folder, patch.dict(
            os.environ, {"SOCIAL_TRENDS_HOME": folder, "MASTODON_TOKEN": TOKEN}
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
