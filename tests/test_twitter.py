"""Synthetic, in-memory cases for the X adapter. No transport or credentials."""

import unittest
from unittest.mock import Mock

from collector.adapter import InputError, ProviderError, instant
from collector.twitter import fetch

POST = "9" * 20
ACCOUNT = "FixtureTeam"
URL = "https://x.com/i/status/" + POST
NAMED = URL.replace("/i/", "/" + ACCOUNT.lower() + "/")


def raw_tweet(**changes):
    record = {"rest_id": POST, "legacy": {"id_str": POST, "favorite_count": 0,
               "quote_count": 2, "retweet_count": 4, "bookmark_count": None,
               "created_at": "Sat Feb 16 10:00:00 +0000 2030", "full_text": "launch"},
              "views": {"count": "230"},
              "core": {"user_results": {"result": {"legacy": {"screen_name": ACCOUNT}}}}}
    return {"data": {"tweetResult": {"result": {**record, **changes}}}}


def xpoz(*rows):
    return {"results": list(rows), "count": len(rows), "has_more": True,
            "next_page_cursor": "ignored", "dataSource": "fixture"}


class XAdapterTests(unittest.TestCase):
    def read(self, provider, task, payload, identity=POST, url=URL):
        transport = Mock(return_value=payload)
        try:
            reading = fetch(provider, identity, task, url, transport)
        finally:
            transport.assert_called_once()
        self.assertEqual(reading.provider, provider)
        self.path, self.params = transport.call_args.args
        return reading

    def test_raw_tweet_preserves_unknown_and_separates_views(self):
        result = self.read("twittrapi", "stats", raw_tweet(), url=NAMED)
        self.assertEqual(self.path, "/simpletweet/" + POST)
        self.assertEqual(self.params, {})  # simple format would default some counts to zero
        self.assertEqual(result.account, ACCOUNT)
        self.assertEqual(result.published, instant("2030-02-16T10:00:00Z"))
        self.assertEqual((result.likes, result.replies, result.reposts), (0, None, 4))
        self.assertEqual(result.metrics, {"views": 230, "quotes": 2})
        self.assertEqual(result.title, "launch")

    def test_wrapped_tweet_and_hidden_views(self):
        row = raw_tweet(views={"state": "Disabled"},
                        note_tweet={"note_tweet_results": {"result": {"text": "long text"}}})
        payload = raw_tweet(__typename="TweetWithVisibilityResults",
                            tweet=row["data"]["tweetResult"]["result"])
        result = self.read("twittrapi", "stats", payload)
        self.assertEqual(result.title, "long text")
        self.assertNotIn("views", result.metrics)

    def test_live_fields_and_nondefault_counts(self):
        result = self.read("xpoz", "stats", xpoz({
            "id": int(POST), "authorUsername": ACCOUNT, "text": "announcement",
            "createdAt": "2030-02-16T18:00:00+08:00", "bookmarkCount": 0,
            "impressionCount": 270, "replyCount": 0, "likeCount": 12,
            "retweetCount": None, "quoteCount": None, "quotedTweet": {"likeCount": 4}
        }), url=NAMED)
        self.assertEqual(self.path, "/api/data/twitter/posts/" + POST + "/live")
        self.assertEqual({"fields"}, set(self.params))
        self.assertTrue({"impressionCount", "likeCount", "bookmarkCount", "quoteCount", "replyCount",
                         "retweetCount", "authorUsername", "id"} <= set(self.params["fields"].split(",")))
        self.assertEqual(result.account, ACCOUNT)
        self.assertEqual(result.published, instant("2030-02-16T10:00:00Z"))
        self.assertEqual(result.metrics, {"bookmarks": 0, "impressions": 270})
        self.assertEqual((result.likes, result.replies, result.reposts), (12, 0, None))

    def test_no_invented_time_or_count_from_date_only(self):
        result = self.read("xpoz", "stats", xpoz({"id": POST, "createdAtDate": "2030-02-16",
                                                   "replyCount": 5}))
        self.assertIsNone(result.published)
        self.assertIsNone(result.likes)
        self.assertEqual(result.metrics, {})

    def test_comments_direct_nonprivate_replies_only(self):
        reply = {"id": "21", "text": "How does it work?", "replyTo": {"tweetId": POST}}
        payload = {"data": [reply, reply, {**reply, "id": "22", "replyTo": {"tweetId": "21"}},
                            {**reply, "id": "23", "author": {"protected": True}},
                            {**reply, "id": "24", "unavailable": True},
                            {**reply, "id": "25", "replyTo": None, "conversationId": POST}],
                   "hasNextPage": True, "nextCursor": "ignored"}
        result = self.read("twittrapi", "comments", payload)
        self.assertEqual(self.path, "/tweet/" + POST + "/replies")
        self.assertEqual(self.params["format"], "simple")
        self.assertEqual(result.comments, ({"id": "21", "text": reply["text"]},))
        self.assertIsNone(result.replies)

    def test_live_first_page_no_embedded_tweets_or_unrelated_posts(self):
        reply = {"id": 22, "replyToTweetId": int(POST), "text": "Great."}
        result = self.read("xpoz", "comments", xpoz(
            reply, {**reply, "id": 23, "replyToTweetId": "22", "conversationId": POST},
            {**reply, "id": 24, "deleted": True}, {**reply, "id": 25, "text": ""},
            {"id": "26", "quotedTweet": reply}))
        self.assertEqual(self.path, "/api/data/twitter/posts/" + POST + "/comments/live")
        self.assertIn("replyToTweetId", self.params["fields"])
        self.assertNotIn("cursor", self.params)
        self.assertEqual(result.comments, ({"id": "22", "text": "Great."},))
        self.assertEqual(self.read("xpoz", "comments", xpoz()).comments, ())

    def test_official_follower_lookup_and_zero(self):
        profile = {"core": {"screen_name": ACCOUNT}, "legacy": {"followers_count": 0}}
        result = self.read("twittrapi", "followers", {"data": {"user": {"result": profile}}},
                           ACCOUNT.lower())
        self.assertEqual(self.path, "/user/by/username/" + ACCOUNT.lower())
        self.assertEqual(self.params, {})
        self.assertEqual(result.account, ACCOUNT)
        self.assertEqual(result.metrics, {"followers": 0})
        result = self.read("xpoz", "followers", xpoz({"username": ACCOUNT, "followersCount": 121}),
                           ACCOUNT)
        self.assertEqual(self.path, "/api/data/twitter/users/" + ACCOUNT + "/live")
        self.assertIn("followersCount", self.params["fields"])
        self.assertEqual(result.metrics, {"followers": 121})
        self.assertIsNone(result.likes)

    def test_no_request_for_invalid_inputs(self):
        for provider, task, identity, url in [
            ("other", "stats", POST, URL), ("xpoz", "other", POST, URL),
            ("twittrapi", "followers", "@test", URL), ("xpoz", "followers", "name?x", URL),
            ("xpoz", "followers", "../path", URL), ("xpoz", "stats", "002", URL),
            ("twittrapi", "comments", POST, URL + "?x=y"), ("xpoz", "stats", POST, URL + "0"),
            ("xpoz", "stats", POST, URL.replace("x.com", "x.com.invalid"))
        ]:
            transport = Mock()
            with self.subTest(task=task, identity=identity), self.assertRaises(InputError):
                fetch(provider, identity, task, url, transport)
            transport.assert_not_called()

    def test_reject_wrong_or_unavailable_target_and_bad_counter(self):
        for provider, body in [
            ("twittrapi", raw_tweet(rest_id="1")), ("twittrapi", raw_tweet(legacy={"id_str": "1"})),
            ("twittrapi", raw_tweet(legacy={"retweeted_status_result": {}})),
            ("twittrapi", raw_tweet(__typename="TweetTombstone")),
            ("twittrapi", raw_tweet(views={"count": "-1"})),
            ("twittrapi", raw_tweet(core={"user_results": {"result": {"privacy": {"protected": True}}}})),
            ("xpoz", xpoz({"id": "1", "likeCount": 2})),
            ("xpoz", xpoz({"id": POST, "likeCount": 2, "authorUsername": "OtherFixture"})),
            ("xpoz", xpoz({"id": POST, "authorUsername": ACCOUNT, "isRetweet": True, "likeCount": 2})),
            ("xpoz", xpoz({"id": POST, "authorUsername": ACCOUNT, "deleted": True, "likeCount": 2})),
            ("xpoz", xpoz()), ("xpoz", xpoz({}, {})), ("xpoz", {"results": []}),
            ("twittrapi", {}), ("twittrapi", {"data": {"tweetResult": {"result": None}}})
        ]:
            with self.subTest(provider=provider), self.assertRaises(ProviderError):
                self.read(provider, "stats", body, url=NAMED)
        for number in [True, -1, 2**53, "2.1", 4.4, [1], None]:
            with self.subTest(number=number), self.assertRaises(ProviderError):
                self.read("xpoz", "stats", xpoz({"id": POST, "likeCount": number}))

    def test_private_missing_and_wrong_profile_not_imported(self):
        for provider, payload in [
            ("twittrapi", {"userExists": False, "data": {}}),
            ("twittrapi", {"data": {"user": {"result": {"legacy": {"screen_name": "Other",
                                                                     "followers_count": 123}}}}}),
            ("xpoz", xpoz({"username": ACCOUNT})),
            ("xpoz", xpoz({"username": "Other", "followersCount": 0})),
            ("xpoz", xpoz({"username": ACCOUNT, "protected": True, "followersCount": 0})),
        ]:
            with self.subTest(provider=provider), self.assertRaises(ProviderError):
                self.read(provider, "followers", payload, ACCOUNT)

    def test_partial_or_conflicting_comments(self):
        row = {"id": "3", "replyToTweetId": POST, "text": "one"}
        for payload in [xpoz(row, {**row, "text": "conflict"}), xpoz({**row, "id": POST}),
                        xpoz(None), {"results": "bad"}]:
            with self.assertRaises(ProviderError):
                self.read("xpoz", "comments", payload)

    def test_untrusted_error_body_discarded_and_no_retry(self):
        for provider, payload in [("twittrapi", {"errors": [{"message": "opaque"}]}),
                                  ("xpoz", {"success": False, "message": "opaque"})]:
            with self.assertRaises(ProviderError) as raised:
                self.read(provider, "stats", payload)
            self.assertNotIn("opaque", str(raised.exception))
        transport = Mock(side_effect=ProviderError("rate_limit"))
        with self.assertRaises(ProviderError) as raised:
            fetch("xpoz", POST, "stats", URL, transport)
        self.assertEqual(raised.exception.code, "rate_limit")
        transport.assert_called_once()

    def test_unicode_limits(self):
        title = "x" + "🐚" * 500
        comment = "🐚" * 3000
        reading = self.read("xpoz", "stats", xpoz({"id": POST, "likeCount": 2, "text": title}))
        self.assertLessEqual(len(reading.title.encode("utf-16-le")), 512 * 2)
        reading = self.read("xpoz", "comments", xpoz({"id": "7", "text": comment, "replyToTweetId": POST}))
        self.assertLessEqual(len(reading.comments[0]["text"].encode("utf-16-le")), 4096 * 2)


if __name__ == "__main__":
    unittest.main()
