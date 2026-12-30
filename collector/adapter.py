"""User-operated collectors. Fixed request hosts, no redirects or embedded keys."""

import datetime as dt
import json
import re
import urllib.error
import urllib.request
from dataclasses import dataclass, field
import hashlib
import urllib.parse
from typing import Optional, Protocol

UTC = dt.timezone.utc
URL = re.compile(r"https://mastodon\.social/@([A-Za-z0-9_]{1,64})/([1-9][0-9]{0,19})/?")
TOKEN = re.compile(r"[A-Za-z0-9._~-]{16,512}")
LIMIT = 1024 * 1024


class InputError(ValueError):
    """Only constant, display-safe diagnostic messages belong here."""


def instant(value):
    """Parse timezone-aware ISO timestamps. Internally time is Unix milliseconds."""
    if not isinstance(value, str) or not re.fullmatch(
        r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}"
        r"(?:\.[0-9]{1,6})?(?:Z|[+-][0-9]{2}:[0-9]{2})", value
    ):
        raise ValueError("需要包含时区的 ISO 时间")
    stamp = dt.datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(UTC)
    return (stamp - dt.datetime(1970, 1, 1, tzinfo=UTC)) // dt.timedelta(milliseconds=1)


def iso(stamp):
    if stamp is None:
        return ""
    return dt.datetime.fromtimestamp(stamp / 1000, UTC).isoformat(
        timespec="milliseconds"
    ).replace("+00:00", "Z")


@dataclass(frozen=True)
class Reading:
    account: str = ""
    published: Optional[int] = None
    likes: Optional[int] = None
    replies: Optional[int] = None
    reposts: Optional[int] = None
    metrics: dict = field(default_factory=dict)
    comments: tuple = ()
    title: str = ""
    provider: str = "mastodon"

class ProviderError(Exception):
    def __init__(self, code):
        self.code = code
        super().__init__(code)



@dataclass(frozen=True)
class Result:
    code: str
    reading: Optional[Reading] = None
    reset_at: int = 0


class Adapter(Protocol):
    def fetch(self, status_id: str, now: int) -> Result:
        """Return validated fields or a fixed reason code, never raw responses."""


def _legacy(url):
    match = URL.fullmatch(url) if isinstance(url, str) else None
    if not match:
        raise ValueError("只接受 mastodon.social 本地公开原帖 URL")
    return match[1].lower(), match[2]


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _request(status_id, token):
    # Credentials are injected only after validating the target identifier.
    req = urllib.request.Request(
        "https://mastodon.social/api/v1/statuses/" + status_id,
        headers={"Accept": "application/json", "User-Agent": "SocialTrendsCollector/1.0"},
    )
    req.add_unredirected_header("Authorization", "Bearer " + token)
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=12) as response:
            return response.status, response.headers, response.read(LIMIT + 1)
    except urllib.error.HTTPError as error:
        with error:
            return error.code, error.headers, b""


def _retry_at(headers, now):
    stamp = 0
    try:
        stamp = instant(headers.get("x-ratelimit-reset"))
    except (ValueError, OverflowError):
        pass
    value = headers.get("retry-after", "")
    if re.fullmatch(r"[0-9]{1,8}", value):
        stamp = max(stamp, now + int(value) * 1000)
    return max(stamp, now + 60_000)


def _metric(data, key):
    value = data.get(key)
    if value is not None and (type(value) is not int or not 0 <= value <= 2**53 - 1):
        raise ValueError("计数无效")
    return value


class Mastodon:
    def __init__(self, token, transport=_request):
        if not isinstance(token, str) or not TOKEN.fullmatch(token):
            raise InputError("缺少有效的 MASTODON_TOKEN")
        self._token = token
        self._transport = transport

    def fetch(self, status_id, now):
        if not re.fullmatch(r"[1-9][0-9]{0,19}", status_id):
            return Result("bad_id")
        try:
            status, headers, payload = self._transport(status_id, self._token)
            headers = {k.lower(): v for k, v in headers.items()}
        except Exception:
            return Result("transport")
        if status == 429:
            return Result("rate_limit", reset_at=_retry_at(headers, now))
        if 500 <= status < 600 or status in {408, 425}:
            return Result("unavailable", reset_at=_retry_at(headers, now))
        if status in {401, 403}:
            return Result("denied")
        if status != 200:
            return Result("not_found" if status in {404, 410} else "rejected")
        reset = _retry_at(headers, now) if headers.get("x-ratelimit-remaining") == "0" else 0
        try:
            if len(payload) > LIMIT:
                raise ValueError
            data = json.loads(payload)
            if data.get("visibility") != "public" or data.get("reblog") is not None:
                return Result("not_public_original", reset_at=reset)
            account, identity = _legacy(data.get("url"))
            acct = data["account"]["acct"]
            if data["id"] != status_id or identity != status_id or not re.fullmatch(
                r"[A-Za-z0-9_]{1,64}", acct
            ) or acct.lower() != account or self._token.lower() in account:
                raise ValueError
            reading = Reading(
                acct, instant(data["created_at"]), _metric(data, "favourites_count"),
                _metric(data, "replies_count"), _metric(data, "reblogs_count")
            )
            if all(v is None for v in (reading.likes, reading.replies, reading.reposts)):
                raise ValueError
            return Result("ok", reading, reset)
        except (ValueError, KeyError, AttributeError, TypeError, RecursionError, OverflowError):
            return Result("invalid_payload", reset_at=reset)

# A v2 job identifies a resource, the explicitly selected vendor and one paid operation.
ORIGINS = {"tikhub": "https://api.tikhub.io", "twittrapi": "https://api.twittrapi.com",
           "xpoz": "https://api.xpoz.ai"}
HANDLE = re.compile(r"[A-Za-z0-9_]{1,15}")
NOTE = re.compile(r"[a-f0-9]{24}")
KEY = re.compile(r"[A-Za-z0-9._~+/=-]{12,512}")
CODES = {"denied","rate_limit","not_found","unavailable","invalid_payload",
         "no_data","rejected","mismatch","not_public_original","not_supported"}


def reference(url):
    if not isinstance(url, str) or not url.isascii() or len(url) > 2048 or re.search(r"[\s\\#]", url):
        raise ValueError
    x = re.fullmatch(r"https://x\.com/([A-Za-z0-9_]{1,15})/status/([1-9][0-9]{0,19})", url)
    if x:
        return ("" if x[1] == "i" else x[1].lower()), "x:" + x[2]
    red = re.fullmatch(r"https://www\.xiaohongshu\.com/explore/([a-f0-9]{24})", url)
    if red:
        return "", "red:" + red[1]
    if url.startswith("https://mp.weixin.qq.com/s"):
        if not re.fullmatch(r"https://mp\.weixin\.qq\.com/s/[\w-]{5,128}", url):
            if not url.startswith("https://mp.weixin.qq.com/s?"):
                raise ValueError
            args = urllib.parse.parse_qsl(urllib.parse.urlsplit(url).query,
                                         strict_parsing=True, keep_blank_values=True)
            if [k for k,_ in args] != ["__biz","idx","mid","sn"] or any(
                    not re.fullmatch(r"[A-Za-z0-9_.+=-]{1,256}", v) for _,v in args):
                raise ValueError
            if not args[1][1].isdigit() or not args[2][1].isdigit():
                raise ValueError
        return "", "wx:" + hashlib.sha256(url.encode("ascii")).hexdigest()
    return _legacy(url)


def expand_jobs(plan, item):
    account, resource = reference(item["url"])
    network = resource.split(":")[0]
    if network not in ("x", "red", "wx"):
        raise ValueError
    provider = plan["xProvider"] if network == "x" else "tikhub"
    if provider not in ORIGINS or (network == "x" and provider == "tikhub"):
        raise ValueError
    features = plan["features"]
    def job(ref, task, user):
        return (ref + "|" + provider + "|" + task, user)
    rows = [job(resource, "stats", account)]
    if "comments" in features:
        rows.append(job(resource, "comments", account))
    if "readings" in features and network == "red":
        rows.append(job(resource, "readings", account))
    if item["official"] and "followers" in features and network in ("x","red"):
        if network == "x":
            user = (item["account"].lstrip("@") or account).lower()
            if not HANDLE.fullmatch(user) or account and user != account:
                raise ValueError
        else:
            user = item["userId"].lower()
            if not NOTE.fullmatch(user):
                raise ValueError
        rows.append(job(network + ":" + user, "followers", user))
    return rows


def _send(req):
    # Redirects are never followed, even within a provider.
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=38) as response:
            return response.status, response.headers, response.read(4 * LIMIT + 1)
    except urllib.error.HTTPError as exc:
        with exc:
            return exc.code, exc.headers, b""


class SocialAdapter:
    def __init__(self, tokens, transport=_send):
        self._tokens = {}
        for provider, key in tokens.items():
            if not key:
                continue
            if provider not in ORIGINS or not isinstance(key, str) or not KEY.fullmatch(key):
                raise InputError("请仅填写自己的服务商密钥，不要带引号、空格或授权头。")
            self._tokens[provider] = key
        self._send = transport

    def ready(self, post):
        fields = post.split("|")
        return len(fields) == 3 and fields[1] in self._tokens

    def fetch(self, post, now, url=""):
        if not self.ready(post):
            return Result("missing_credential")
        resource, provider, task = post.split("|")
        token = self._tokens[provider]
        calls = 0
        reset = 0

        def request(path, params, method="GET"):
            nonlocal calls, reset
            if calls or method not in ("GET", "POST") or not re.fullmatch(r"/[a-zA-Z0-9_/.-]+", path) or ".." in path:
                raise ValueError
            calls += 1
            target = ORIGINS[provider] + path
            body = None
            if method == "GET":
                if params:
                    target += "?" + urllib.parse.urlencode(params, doseq=True)
            else:
                body = json.dumps(params, ensure_ascii=False).encode("utf-8")
            req = urllib.request.Request(target, data=body, method=method,
                headers={"Accept":"application/json", "Content-Type":"application/json",
                         "User-Agent":"SocialTrendsCollector/2.0"})
            if provider == "twittrapi":
                req.add_unredirected_header("X-API-KEY",token)
            else:
                req.add_unredirected_header("Authorization","Bearer " + token)
            try:
                status, headers, payload = self._send(req)
            except Exception:
                raise OSError from None
            headers = {k.lower(): v for k,v in headers.items()}
            if status in (401,402,403):
                raise ProviderError("denied")
            if status == 429 or status in (408,425) or status >= 500:
                reset = _retry_at(headers, now)
                raise ProviderError("rate_limit" if status == 429 else "unavailable")
            if status != 200:
                raise ProviderError("not_found" if status in (404,410) else "rejected")
            if headers.get("x-ratelimit-remaining") == "0":
                reset = _retry_at(headers, now)
            if len(payload) > 4 * LIMIT or token.encode() in payload:
                raise ProviderError("rejected")
            data = json.loads(payload)
            if not isinstance(data,dict) or token in json.dumps(data, ensure_ascii=False):
                raise ValueError
            return data

        try:
            network, identity = resource.split(":")
            _, expected = reference(url)
            if expected.split(":")[0] != network or (task != "followers" and expected != resource):
                return Result("bad_id")
            if task == "followers" and not (network == "x" and HANDLE.fullmatch(identity) or
                                           network == "red" and NOTE.fullmatch(identity)):
                return Result("bad_id")
            if provider == "tikhub" and network in ("red","wx"):
                from .china import fetch
                reading = fetch(network, identity, task, url, request)
            elif network == "x" and provider in ("twittrapi","xpoz"):
                from .twitter import fetch
                reading = fetch(provider, identity, task, url, request)
            else:
                return Result("bad_id")
            if calls != 1 or reading.provider != provider:
                raise ValueError
            return Result("ok",reading,reset)
        except ProviderError as exc:
            code = exc.code if exc.code in CODES else "invalid_payload"
            return Result(code,reset_at=reset)
        except OSError:
            return Result("transport")
        except Exception:
            return Result("invalid_payload",reset_at=reset)
