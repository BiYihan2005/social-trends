"""One read per scheduled X task. Transport and BYOK live in adapter.py.

Specifications (no live account required to inspect them):
https://www.twittrapi.com/docs/reference/simpletweet-tweetid
https://www.twittrapi.com/docs/reference/tweet-tweetid-replies
https://www.twittrapi.com/docs/reference/user-by-username-username
https://www.twittrapi.com/docs/simple-format
https://api.xpoz.ai/openapi.json  (Twitter live, paid access required)
"""

import re
from email.utils import parsedate_to_datetime

from .adapter import InputError, ProviderError, Reading, instant, reference

_USERNAME = re.compile(r"[A-Za-z0-9_]{1,15}")
_ID = re.compile(r"[1-9][0-9]{0,29}")
_XPOZ_FIELDS = {
    "stats": ("id,authorUsername,createdAt,text,likeCount,replyCount,retweetCount,"
              "quoteCount,bookmarkCount,impressionCount,isRetweet,deleted,suspended"),
    "comments": "id,replyToTweetId,text,isRetweet,deleted,suspended",
    "followers": "username,followersCount,protected",
}


def _get(item, *keys):
    for key in keys:
        if item is None:
            return None
        if not isinstance(item, dict):
            raise ProviderError("invalid_payload")
        item = item.get(key)
    return item


def _count(n):
    if isinstance(n, str) and re.fullmatch(r"[0-9]{1,16}", n):
        n = int(n)
    if n is not None and (type(n) is not int or not 0 <= n < 2**53):
        raise ProviderError("invalid_payload")
    return n


def _identifier(value):
    if type(value) is int:
        value = str(value)
    if not isinstance(value, str) or not _ID.fullmatch(value):
        raise ProviderError("invalid_payload")
    return value


def _name(name, expected=""):
    if not expected and name is None:
        return ""
    if not isinstance(name, str) or not _USERNAME.fullmatch(name):
        raise ProviderError("invalid_payload")
    if expected and name.lower() != expected.lower():
        raise ProviderError("invalid_payload")
    return name


def _published(value):
    # A calendar date or timezone-free value does not establish a publication time.
    if not isinstance(value, str):
        return None
    try:
        if re.fullmatch(r"[A-Za-z]{3} [A-Za-z]{3} \d\d \d\d:\d\d:\d\d [+-]\d{4} \d{4}", value):
            value = parsedate_to_datetime(value).isoformat()
        return instant(value)
    except (ValueError, TypeError, OverflowError):
        return None


def _text(value, limit):
    # The receiving browser measures text length in UTF-16 code units.
    if not isinstance(value, str):
        return ""
    value = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]", "", value).strip()
    return value[:limit].encode("utf-16-le")[:2 * limit].decode("utf-16-le", "ignore")


def _public_user(user):
    if not isinstance(user, dict) or user.get("__typename") in {"UserUnavailable", "UserTombstone"}:
        raise ProviderError("not_found")
    if _get(user, "privacy", "protected") or _get(user, "legacy", "protected"):
        raise ProviderError("not_found")
    return _get(user, "core", "screen_name") or _get(user, "legacy", "screen_name")


def _stats(provider, row, identity, author):
    if provider == "twittrapi":
        if row.get("__typename") == "TweetWithVisibilityResults":
            row = row.get("tweet")
        if not isinstance(row, dict) or row.get("__typename") in {"TweetUnavailable", "TweetTombstone"}:
            raise ProviderError("not_found")
        legacy = row.get("legacy")
        if not isinstance(legacy, dict):
            raise ProviderError("invalid_payload")
        post_id = row.get("rest_id", legacy.get("id_str"))
        if legacy.get("id_str") is not None and _identifier(legacy["id_str"]) != identity:
            raise ProviderError("invalid_payload")
        if legacy.get("retweeted_status_result") is not None:
            raise ProviderError("not_found")
        account = _get(row, "core", "user_results", "result")
        name = _public_user(account) if account is not None else None
        timestamp = legacy.get("created_at")
        text = _get(row, "note_tweet", "note_tweet_results", "result", "text") or legacy.get("full_text")
        likes, replies, reposts = (legacy.get(k) for k in ("favorite_count", "reply_count", "retweet_count"))
        # Public view counts must not be labeled as the other provider's impressions.
        extra = {"views": _get(row, "views", "count"), "quotes": legacy.get("quote_count"),
                 "bookmarks": legacy.get("bookmark_count")}
    else:
        if row.get("deleted") or row.get("suspended") or row.get("isRetweet"):
            raise ProviderError("not_found")
        post_id, name = row.get("id"), row.get("authorUsername")
        timestamp, text = row.get("createdAt"), row.get("text")
        likes, replies, reposts = (row.get(k) for k in ("likeCount", "replyCount", "retweetCount"))
        extra = {"impressions": row.get("impressionCount"), "quotes": row.get("quoteCount"),
                 "bookmarks": row.get("bookmarkCount")}
    if _identifier(post_id) != identity:
        raise ProviderError("invalid_payload")
    metrics = {k: _count(v) for k, v in extra.items() if v is not None}
    if not metrics and all(v is None for v in (likes, replies, reposts)):
        raise ProviderError("invalid_payload")
    return Reading(account=_name(name, author), published=_published(timestamp), title=_text(text, 512),
                   likes=_count(likes), replies=_count(replies), reposts=_count(reposts),
                   metrics=metrics, provider=provider)


def _comments(provider, rows, identity):
    # First page only. A conversation ID also matches descendants of other replies.
    # Require the direct parent ID instead, and never infer a count from this sample.
    replies = {}
    for row in rows:
        if any(row.get(k) for k in ("unavailable", "deleted", "suspended", "isRetweet", "retweetOf")):
            continue
        if provider == "twittrapi":
            if _get(row, "author", "protected"):
                continue
            parent = _get(row, "replyTo", "tweetId")
        else:
            parent = row.get("replyToTweetId")
        if parent is None or _identifier(parent) != identity:
            continue
        text = _text(row.get("text"), 4096)
        if not text:
            continue
        identifier = _identifier(row.get("id"))
        if identifier == identity or (identifier in replies and replies[identifier] != text):
            raise ProviderError("invalid_payload")
        replies[identifier] = text
    return Reading(provider=provider, comments=tuple({"id": k, "text": v} for k, v in replies.items()))


def _request_args(provider, task, identity):
    if provider == "xpoz":
        target = "users" if task == "followers" else "posts"
        suffix = "/comments/live" if task == "comments" else "/live"
        return f"/api/data/twitter/{target}/{identity}{suffix}", {"fields": _XPOZ_FIELDS[task]}
    # TwittrAPI's simple format defaults some missing counters to zero.
    # Use it only for comment text and reply relationships. Counts use raw JSON.
    if task == "comments":
        return f"/tweet/{identity}/replies", {"format": "simple", "rankingMode": "Recency"}
    if task == "followers":
        return f"/user/by/username/{identity}", {}
    return f"/simpletweet/{identity}", {}


def fetch(provider, identity, task, url, request):
    """Validate a single canonical target before letting the transport spend a call."""
    if (provider not in ("twittrapi", "xpoz") or not isinstance(task, str)
            or task not in _XPOZ_FIELDS or not isinstance(identity, str)):
        raise InputError("不支持的 X 采集任务")
    author = ""
    if task == "followers":
        if not _USERNAME.fullmatch(identity):
            raise InputError("X 账号格式有误")
    else:
        try:
            author, resource = reference(url)
        except ValueError:
            raise InputError("X 原帖链接格式有误") from None
        if resource != "x:" + identity:
            raise InputError("X 链接与帖子编号不匹配")

    path, params = _request_args(provider, task, identity)
    body = request(path, params)
    if not isinstance(body, dict):
        raise ProviderError("invalid_payload")
    if body.get("errors") or body.get("error") or body.get("success") is False:
        # Never propagate variable upstream error strings.
        raise ProviderError("invalid_payload")
    if provider == "xpoz" or task == "comments":
        rows = body.get("results" if provider == "xpoz" else "data")
        if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
            raise ProviderError("invalid_payload")
        if task == "comments":
            return _comments(provider, rows, identity)
        if not rows:
            raise ProviderError("not_found")
        if len(rows) != 1:
            raise ProviderError("invalid_payload")
        row = rows[0]
    else:
        if body.get("userExists") is False:
            raise ProviderError("not_found")
        row = _get(body, "data", "user" if task == "followers" else "tweetResult", "result")
        if not isinstance(row, dict) or not row:
            raise ProviderError("not_found")

    if task == "stats":
        return _stats(provider, row, identity, author)
    if provider == "twittrapi":
        name, followers = _public_user(row), _get(row, "legacy", "followers_count")
    else:
        if row.get("protected"):
            raise ProviderError("not_found")
        name, followers = row.get("username"), row.get("followersCount")
    if followers is None:
        raise ProviderError("invalid_payload")
    return Reading(account=_name(name, identity), metrics={"followers": _count(followers)}, provider=provider)
