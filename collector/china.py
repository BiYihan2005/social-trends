"""Single-request TikHub tasks for authorized, pre-registered public content.

Contract references (no access token, endpoint discovery or retry in this module):
https://docs.tikhub.io/547379623e0   XHS App v2 note detail
https://docs.tikhub.io/420136394e0   XHS latest top-level comments
https://docs.tikhub.io/420136395e0   XHS user info
https://docs.tikhub.io/479321007e0   PGY independent read count
https://docs.tikhub.io/472974852e0   WeChat MP statistics
https://docs.tikhub.io/472974853e0   WeChat MP selected comments

App v2 documents what the endpoint returns, but not every nested field.
The bounded variants below are provisional, tested with synthetic fixtures
only. A new schema must be checked before deployment with a live account.
"""
import hashlib
import re
from urllib.parse import parse_qsl, urlsplit

from .adapter import InputError, ProviderError, Reading


_APP = "/api/v1/xiaohongshu/app_v2/"
_PGY = "/api/v1/xiaohongshu/pgy/get_note_detail"
_WX = "/api/v1/wechat_mp/v2/"
_ID = re.compile(r"[0-9a-f]{24}")
_SECRET = re.compile(
    r"(?i)\b(?:bearer\s+|(?:access[_-]?token|api[_-]?key|password|secret|"
    r"authorization|cookie|token)\s*[:=])"
)
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff]")
_SAFE_COUNT = 2**53 - 1


def _require(condition, reason="invalid_payload"):
    if not condition:
        raise ProviderError(reason)


def _number(value):
    if value is None or value == "":
        return None
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,16}", value):
        value = int(value)
    _require(type(value) is int and 0 <= value <= _SAFE_COUNT)
    return value


def _text(value, size):
    if not isinstance(value, str) or len(value) > size:
        return ""
    if _SECRET.search(value) or _CONTROL.search(value):
        return ""
    return value.strip()


def _metrics(**values):
    return {key: n for key, n in values.items() if n is not None}


def _off(value):
    return value is False or value == 0 or value in ("0", "false", "False")


def _check_status(obj, outer=False):
    _require(isinstance(obj, dict))
    code = str(obj.get("code", ""))
    if code in {"401", "402", "403"}:
        raise ProviderError("denied")
    if code == "429":
        raise ProviderError("rate_limit")
    if code in {"404", "410"}:
        raise ProviderError("not_found")
    if code in {"500", "502", "503", "504"}:
        raise ProviderError("unavailable")
    if outer:
        _require(code == "200")
    else:
        _require(code in {"", "0", "200"}, "no_data")
    _require(not _off(obj.get("success")), "no_data")


def _unwrap(response, *, nested=False):
    _check_status(response, outer=True)
    data = response.get("data")
    _require(data is not None, "no_data")
    if isinstance(data, dict):
        _check_status(data)
        if nested and "data" in data:
            data = data["data"]
    _require(data is not None, "no_data")
    _require(isinstance(data, (dict, list)))
    if isinstance(data, dict):
        _check_status(data)
    return data


def _first(obj, *keys):
    return next((obj[key] for key in keys if obj.get(key) is not None), None)


def _verify_echo(obj, key, expected):
    if isinstance(obj, dict) and key in obj and obj[key] is not None:
        _require(str(obj[key]) == expected)


def _single(data, expected, ids, containers):
    """Descend only through known result containers, never into related posts."""
    candidates = [data]
    found = []
    for _ in range(6):
        children = []
        for item in candidates:
            if isinstance(item, list):
                _require(len(item) <= 100)
                children.extend(item)
            elif isinstance(item, dict):
                if _first(item, *ids) == expected:
                    found.append(item)
                else:
                    children.extend(item[key] for key in containers if key in item)
        if not children:
            break
        _require(len(children) <= 200)
        candidates = children
    _require(len(found) == 1)
    return found[0]


def _published(value):
    # Do not guess the time zone of a display string or accept relative times.
    if not re.fullmatch(r"[0-9]{10}|[0-9]{13}", str(value)):
        return None
    stamp = int(value)
    return stamp * 1000 if stamp < 10**10 else stamp


def _note(data, identity):
    item = _single(data, identity, ("note_id", "noteId", "id"),
                   ("note_list", "notes", "items", "note", "note_card", "note_info"))
    counts = _first(item, "interact_info", "interactInfo", "interaction_info") or {}
    _require(isinstance(counts, dict))

    def count(*keys):
        values = set()
        for group in (counts, item):
            for key in keys:
                if key in group:
                    n = _number(group[key])
                    if n is not None:
                        values.add(n)
        _require(len(values) <= 1)
        return next(iter(values), None)

    likes = count("liked_count", "likedCount", "like_count", "likeCount")
    replies = count("comments_count", "comment_count", "commentCount")
    extra = _metrics(shares=count("share_count", "shared_count", "shareCount"),
                     saves=count("collected_count", "collect_count", "collectedCount"))
    _require(likes is not None or replies is not None or extra, "no_data")
    user = _first(item, "user", "user_info", "author")
    author = _first(user, "nickname", "nick_name") if isinstance(user, dict) else None
    return Reading(
        provider="tikhub", likes=likes, replies=replies, metrics=extra,
        title=_text(_first(item, "title", "display_title", "displayTitle"), 512),
        account=_text(author, 160),
        published=_published(_first(item, "publish_time", "create_time", "time", "createTime")),
    )


def _followers(data, identity):
    item = _single(data, identity, ("user_id", "userId", "userid", "id"),
                   ("user", "user_info", "basic_info", "profile"))
    n = _number(_first(item, "fans_count", "fan_count", "followers_count",
                       "follower_count", "fansCount", "fans"))
    _require(n is not None, "no_data")
    return Reading(provider="tikhub", account=identity, metrics={"followers": n})


def _comments(data, identity, wx=False):
    _require(isinstance(data, dict))
    if not wx:
        _verify_echo(data, "note_id", identity)
        _verify_echo(data, "noteId", identity)
    rows = data.get("comments") if wx else _first(data, "comments", "comment_list")
    _require(isinstance(rows, list) and len(rows) <= 200)
    comments = {}
    for item in rows:
        _require(isinstance(item, dict))
        if not wx:
            _verify_echo(item, "note_id", identity)
            _verify_echo(item, "noteId", identity)
        key = item.get("content_id") if wx else _first(item, "id", "comment_id")
        if type(key) not in (int, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", str(key)):
            continue
        # Discard all profile fields, URLs, locations, reply previews and other metadata.
        text = _text(item.get("content") if wx else _first(item, "content", "text"), 4096)
        if text:
            key = str(key)
            _require(key not in comments or comments[key] == text)
            comments[key] = text
    _require(not rows or comments, "no_data")
    return Reading(provider="tikhub",
                   comments=tuple({"id": key, "text": text} for key, text in comments.items()))


def _wechat_stats(data):
    _require(isinstance(data, dict))
    _require(not _off(data.get("get_data_succ")), "no_data")
    unavailable = data.get("unavailable") or []
    _require(isinstance(unavailable, list))

    def visible(key, flag):
        if _off(data.get(flag)) or data.get(flag + "_gray") in (True, 1, "true", "1"):
            return None
        if key in unavailable:
            return None
        return _number(data.get(key))

    likes = visible("like_count", "show_like")
    replies = visible("comment_count", "comment_enabled")
    metrics = _metrics(reads=visible("read_num", "show_read"),
                       shares=visible("share_count", "show_share"),
                       saves=visible("collect_count", "show_collect"),
                       wow=visible("old_like_count", "show_old_like"))
    _require(likes is not None or replies is not None or metrics, "no_data")
    return Reading(provider="tikhub", likes=likes, replies=replies, metrics=metrics)


def _valid_article(identity, url):
    # The planner already canonicalized the URL. Only an article may be forwarded.
    if not isinstance(url, str) or len(url) > 2048 or not url.isascii() or re.search(r"[\s\x00-\x1f#]", url):
        return False
    if not url.startswith("https://mp.weixin.qq.com/s") or hashlib.sha256(url.encode("ascii")).hexdigest() != identity:
        return False
    article = urlsplit(url)
    if re.fullmatch(r"/s/[A-Za-z0-9_-]{1,160}", article.path):
        return not article.query
    pairs = parse_qsl(article.query, keep_blank_values=True)
    return (article.path == "/s" and len(pairs) == 4 and
            {k for k, v in pairs if re.fullmatch(r"[a-zA-Z0-9_+=/-]{1,256}", v)} ==
            {"__biz", "idx", "mid", "sn"})


def fetch(platform, identity, task, url, request):
    """Return one observation. The caller owns HTTPS, authorization and accounting."""
    if platform == "wx":
        if not _valid_article(identity, url) or task not in ("comments", "stats"):
            raise InputError("公众号文章或任务无效")
        op = "fetch_article_stats" if task == "stats" else "fetch_article_comments"
        response = request(_WX + op, {"url": url, "raw": task == "stats"}, method="POST")
        data = _unwrap(response)
        # Short article URLs do not expose the internal article ID. Verify any
        # URL echoed by the provider, never infer a mapping from comment IDs.
        for obj in (response.get("params"), data):
            _verify_echo(obj, "url", url)
            _verify_echo(obj, "article_url", url)
        return _wechat_stats(data) if task == "stats" else _comments(data, identity, wx=True)

    if platform != "red" or not isinstance(identity, str) or not _ID.fullmatch(identity):
        raise InputError("小红书标识无效")
    if task == "followers":
        response = request(_APP + "get_user_info", {"user_id": identity})
        data = _unwrap(response, nested=True)
        _verify_echo(response.get("params"), "user_id", identity)
        return _followers(data, identity)
    if task not in ("stats", "comments", "readings"):
        raise InputError("小红书任务无效")
    match = re.fullmatch(
        r"https://(?:www\.)?xiaohongshu\.com/(?:explore|discovery/item)/([a-f0-9]{24})/?",
        url if isinstance(url, str) else "",
    )
    if not match or match[1] != identity:
        raise InputError("小红书链接与笔记编号不符")
    params = {"note_id": identity}
    if task == "readings":
        # PGY empty responses can still consume quota. Never request a fallback.
        response = request(_PGY, params, method="POST")
        data = _unwrap(response, nested=True)
        _verify_echo(response.get("params"), "note_id", identity)
        _require(data, "no_data")
        _require(isinstance(data, dict) and data.get("noteId") == identity)
        n = _number(data.get("readNum"))
        _require(n is not None, "no_data")
        return Reading(provider="tikhub", metrics={"reads": n})
    if task == "comments":
        params.update(index=0, sort_strategy="latest_v2")
        response = request(_APP + "get_note_comments", params)
    else:
        response = request(_APP + "get_note_detail", params)
    data = _unwrap(response, nested=True)
    _verify_echo(response.get("params"), "note_id", identity)
    return _comments(data, identity) if task == "comments" else _note(data, identity)
