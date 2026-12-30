"""Synthetic contract tests. The only transport is an injected single-use fixture."""
import hashlib
import unittest

from collector.adapter import InputError, ProviderError
from collector.china import fetch

NOTE = "0" * 24
OTHER = "1" * 24
RED = "https://" + "www.xiaohongshu.com/explore/" + NOTE
WX = "https://" + "mp.weixin.qq.com/s/" + "example_only_" + "x" * 9
WX_ID = hashlib.sha256(WX.encode("ascii")).hexdigest()
APP = "/api/v1/xiaohongshu/app_v2/"
MP = "/api/v1/wechat_mp/v2/"


def envelope(data):
    return {"code": 200, "data": {"code": 0, "success": True, "data": data}}


class Fixture:
    def __init__(self, data):
        self.data = data
        self.calls = []

    def __call__(self, path, params, method="GET"):
        if self.calls:
            raise AssertionError("A task cannot spend a second request")
        self.calls.append((path, params, method))
        return self.data


def red(task, fixture):
    return fetch("red", NOTE, task, RED, fixture)


def wechat(task, fixture):
    return fetch("wx", WX_ID, task, WX, fixture)


class ChinaTests(unittest.TestCase):
    def test_red_stats_partial_fields_and_exact_id(self):
        note = {
            "id": NOTE, "title": "虚构笔记", "user": {"nickname": "示例作者"},
            "time": 1700000000, "reads": 9999,
            "interact_info": {"liked_count": "7", "comments_count": 0, "collected_count": 19},
        }
        respond = Fixture(envelope([{"note_list": [{"id": OTHER, "liked_count": 99}, note]}]))
        result = red("stats", respond)
        self.assertEqual(respond.calls, [(APP + "get_note_detail", {"note_id": NOTE}, "GET")])
        self.assertEqual(result.provider, "tikhub")
        self.assertEqual(result.likes, 7)
        self.assertEqual(result.replies, 0)
        self.assertEqual(result.metrics, {"saves": 19})
        self.assertEqual(result.account, "示例作者")
        self.assertEqual(result.title, "虚构笔记")
        self.assertEqual(result.published, 1700000000000)

    def test_red_stats_does_not_infer_unknowns(self):
        respond = Fixture(envelope({"note_id": NOTE, "share_count": "0", "publish_time": 1700000000123}))
        result = red("stats", respond)
        self.assertEqual(result.metrics, {"shares": 0})
        self.assertIsNone(result.likes)
        self.assertIsNone(result.replies)
        self.assertIsNone(result.reposts)
        self.assertEqual(result.published, 1700000000123)

    def test_red_rejects_ambiguous_identity_conflicting_data_and_bad_counts(self):
        for item in [
            {"id": OTHER, "liked_count": 5}, {"liked_count": 8},
            [{"id": NOTE, "like_count": 3}, {"id": NOTE, "like_count": 4}],
            {"id": NOTE, "liked_count": 9, "interact_info": {"like_count": 8}},
            *[{"id": NOTE, "like_count": n} for n in [-1, True, "2.1万", 2**53]],
        ]:
            with self.subTest(item=item), self.assertRaises(ProviderError):
                red("stats", Fixture(envelope(item)))

    def test_pgy_reads_are_independent_of_ordinary_stats(self):
        data = {"noteId": NOTE, "readNum": "0", "impNum": 20, "likeNum": 71}
        respond = Fixture(envelope(data))
        result = red("readings", respond)
        self.assertEqual(respond.calls, [
            ("/api/v1/xiaohongshu/pgy/get_note_detail", {"note_id": NOTE}, "POST")
        ])
        self.assertEqual(result.metrics, {"reads": 0})
        self.assertIsNone(result.likes)

    def test_pgy_empty_data_costs_one_attempt_and_does_not_retry(self):
        for data in [None, {}, {"noteId": NOTE, "readNum": None}, {"noteId": NOTE, "impNum": 50}]:
            respond = Fixture(envelope(data))
            with self.assertRaises(ProviderError) as exc:
                red("readings", respond)
            self.assertEqual(exc.exception.code, "no_data")
            self.assertEqual(len(respond.calls), 1)
        with self.assertRaises(ProviderError):
            red("readings", Fixture(envelope({"noteId": OTHER, "readNum": 10})))

    def test_red_comments_sample_no_reply_or_profile_or_followup_page(self):
        data = {"comments": [
            {"id": "c1", "content": "何时发布？", "note_id": NOTE,
             "user": {"nickname": "不导出昵称"}, "sub_comments": [{"content": "二级回复"}]},
            {"id": "c1", "content": "何时发布？"},
            {"id": "c2", "content": "token=private-test-placeholder"},
        ], "cursor": "next", "has_more": True}
        respond = Fixture(envelope(data))
        result = red("comments", respond)
        self.assertEqual(respond.calls, [(APP + "get_note_comments",
            {"note_id": NOTE, "index": 0, "sort_strategy": "latest_v2"}, "GET")])
        self.assertEqual(result.comments, ({"id": "c1", "text": "何时发布？"},))
        self.assertIsNone(result.replies)
        data["comments"][0]["note_id"] = OTHER
        with self.assertRaises(ProviderError):
            red("comments", Fixture(envelope(data)))

    def test_red_followers_must_match_registered_account(self):
        respond = Fixture(envelope({"user_id": NOTE, "fans_count": 100, "following_count": 3}))
        result = fetch("red", NOTE, "followers", "", respond)
        self.assertEqual(respond.calls, [(APP + "get_user_info", {"user_id": NOTE}, "GET")])
        self.assertEqual(result.metrics, {"followers": 100})
        self.assertEqual(result.account, NOTE)
        for obj in [{"id": OTHER, "fans": 8}, {"id": NOTE, "following_count": 8}]:
            with self.assertRaises(ProviderError):
                red("followers", Fixture(envelope(obj)))

    def test_wechat_counts_respect_hidden_fields_and_keep_star_distinct(self):
        data = {"read_num": 100, "like_count": "2", "old_like_count": "3",
                "share_count": 4, "collect_count": 5, "comment_count": 0,
                "star_num": 6, "get_data_succ": 1}
        respond = Fixture({"code": 200, "data": data})
        result = wechat("stats", respond)
        self.assertEqual(respond.calls, [(MP + "fetch_article_stats", {"url": WX, "raw": True}, "POST")])
        self.assertEqual((result.likes, result.replies), (2, 0))
        self.assertEqual(result.metrics, {"reads": 100, "wow": 3, "shares": 4, "saves": 5})
        data.update(show_like=False, show_old_like=0, show_share_gray=True,
                    unavailable=["collect_count"], comment_enabled="0")
        result = wechat("stats", Fixture({"code": 200, "data": data}))
        self.assertEqual(result.metrics, {"reads": 100})
        self.assertIsNone(result.likes)
        self.assertIsNone(result.replies)

    def test_wechat_selected_comments_keep_long_ids_as_text(self):
        data = {"comments": [{"content_id": 2**63 + 1, "content": "虚构问答", "openid": "discard"}],
                "has_more": True, "total_count": 900}
        respond = Fixture({"code": 200, "data": data})
        result = wechat("comments", respond)
        self.assertEqual(respond.calls, [(MP + "fetch_article_comments", {"url": WX, "raw": False}, "POST")])
        self.assertEqual(result.comments, ({"id": str(2**63 + 1), "text": "虚构问答"},))
        self.assertIsNone(result.replies)

    def test_wechat_rejects_echo_mismatch_or_failed_upstream(self):
        for data in [{"url": WX + "-other"}, {"get_data_succ": False}, {"get_data_succ": 0}]:
            with self.assertRaises(ProviderError):
                wechat("stats", Fixture({"code": 200, "data": {"read_num": 1, **data}}))

    def test_article_query_canonical_form_only(self):
        url = "https://" + "mp.weixin.qq.com/s?__biz=dGVzdA%3D%3D&idx=1&mid=1&sn=" + "0" * 32
        digest = hashlib.sha256(url.encode("ascii")).hexdigest()
        result = fetch("wx", digest, "stats", url, Fixture({"code": 200, "data": {"read_num": 0}}))
        self.assertEqual(result.metrics, {"reads": 0})

    def test_invalid_inputs_consume_no_quota(self):
        for args in [
            ("red", OTHER, "stats", RED), ("red", "", "followers", ""),
            ("red", NOTE, "other", RED), ("wx", WX_ID, "followers", WX),
            ("wx", "wrong", "stats", WX), ("wx", WX_ID, "comments", WX + "?extra=1"),
            ("unknown", NOTE, "stats", RED),
        ]:
            respond = Fixture(None)
            with self.assertRaises(InputError):
                fetch(*args, respond)
            self.assertEqual(respond.calls, [])

    def test_provider_messages_and_codes_not_leaked(self):
        for code, expected in [(401, "denied"), (429, "rate_limit"), (404, "not_found"), (503, "unavailable")]:
            respond = Fixture({"code": code, "message": "private-provider-message"})
            with self.assertRaises(ProviderError) as exc:
                red("stats", respond)
            self.assertEqual(str(exc.exception), expected)
            self.assertEqual(len(respond.calls), 1)


if __name__ == "__main__":
    unittest.main()
