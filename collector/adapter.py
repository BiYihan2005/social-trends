"""Public Mastodon status counts. No user-supplied request hosts or redirects."""

import datetime as dt
import json
import re
import urllib.error
import urllib.request
from dataclasses import dataclass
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
    account: str
    published: int
    likes: Optional[int]
    replies: Optional[int]
    reposts: Optional[int]


@dataclass(frozen=True)
class Result:
    code: str
    reading: Optional[Reading] = None
    reset_at: int = 0


class Adapter(Protocol):
    def fetch(self, status_id: str, now: int) -> Result:
        """Return validated fields or a fixed reason code, never raw responses."""


def reference(url):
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
            account, identity = reference(data.get("url"))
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
