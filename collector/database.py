"""Two single-owner databases for the same scheduler. No REST credentials."""
import os
import re
from urllib.parse import unquote, urlsplit

from .adapter import InputError
from .store import SCHEMA, connect


def _options(uri):
    """Accept only conventional Postgres links. Never accept session SQL or file options."""
    try:
        p = urlsplit(uri)
        if (p.scheme not in ("postgres","postgresql") or not p.hostname or not p.username
                or not p.password or not re.fullmatch(r"/[\w.-]+",p.path)
                or p.query not in ("", "sslmode=verify-full") or p.fragment
                or not re.fullmatch(r"[A-Za-z0-9.-]+",p.hostname)
                or any(ch in uri for ch in "\n\r\t") or p.port == 6543):
            raise ValueError
        settings = dict(host=p.hostname, dbname=p.path[1:], port=p.port or 5432,
                        user=unquote(p.username), password=unquote(p.password),
                        connect_timeout=10, application_name="SocialTrends")
        if p.hostname in ("127.0.0.1","localhost"):
            settings.update(sslmode="prefer")
        else:
            settings.update(sslmode="verify-full",
                            sslrootcert=os.environ.get("ST_DB_CA") or "system")
        return settings
    except (AttributeError,ValueError,TypeError):
        raise InputError("请用完整的 PostgreSQL 直连或 Session pooler 地址，填写数据库密码并移除问号参数。") from None


class Row(tuple):
    def __new__(cls, values, headers):
        item = super().__new__(cls, values)
        item.headers = headers
        return item

    def __getitem__(self, key):
        return super().__getitem__(self.headers[key] if isinstance(key,str) else key)

    def keys(self):
        return self.headers.keys()


def _rows(cursor):
    names = {c.name:i for i,c in enumerate(cursor.description or ())}
    return lambda values: Row(values, names)


def _query(sql):
    # Translate only the fixed statements in store.py. Values stay bound parameters.
    sql = sql.replace("%","%%").replace("?","%s")
    sql = re.sub(r"\bAND (j\.)?active\b",lambda m:m[0]+"=1",sql)
    sql = sql.replace("WHERE j.active AND","WHERE j.active=1 AND")
    for old,new in (("due=max(","due=greatest("), ("until_ms=min(","until_ms=least("),
                    ("until_ms=max(until_ms,excluded.until_ms)",
                     "until_ms=greatest(provider_gates.until_ms,excluded.until_ms)")):
        sql = sql.replace(old,new)
    return sql.replace("until_ms=max(provider_gates.until_ms,", "until_ms=greatest(provider_gates.until_ms,")


class Postgres:
    """A dedicated, private schema. Transactions serialize reservations across local workers."""
    def __init__(self, conn):
        self.conn = conn
        conn.row_factory = _rows
        with conn.transaction():
            conn.execute("SELECT pg_advisory_xact_lock(478842482738)")
            conn.execute("CREATE SCHEMA IF NOT EXISTS social_trends")
            owner = conn.execute("SELECT nspowner=current_user::regrole FROM pg_namespace "
                                 "WHERE nspname='social_trends'").fetchone()
            if not owner or not owner[0]:
                raise InputError("此数据库已有其他账号的工作区，请使用独立数据库。")
            conn.execute("REVOKE ALL ON SCHEMA social_trends FROM PUBLIC")
            conn.execute("SET search_path TO social_trends, pg_catalog")
            ddl = SCHEMA.replace("INTEGER", "BIGINT").replace(
                "id BIGINT PRIMARY KEY, at BIGINT","id BIGSERIAL PRIMARY KEY, at BIGINT")
            ddl = ddl.replace("INSERT OR IGNORE INTO gate(id,until_ms) VALUES (1,0);",
                              "INSERT INTO gate(id,until_ms) VALUES (1,0) ON CONFLICT DO NOTHING;")
            for statement in ddl.split(";"):
                if statement.strip():
                    conn.execute(statement)
            for table in re.findall(r"CREATE TABLE IF NOT EXISTS (\w+)",SCHEMA):
                conn.execute(f"REVOKE ALL ON TABLE social_trends.{table} FROM PUBLIC")
                conn.execute(f"ALTER TABLE social_trends.{table} ENABLE ROW LEVEL SECURITY")
            conn.execute("REVOKE ALL ON ALL SEQUENCES IN SCHEMA social_trends FROM PUBLIC")

    def execute(self, sql, params=()):
        if sql == "BEGIN IMMEDIATE":
            return self.conn.execute("SELECT pg_advisory_xact_lock(478842482738)")
        query = _query(sql)
        if query.startswith("INSERT INTO requests("):
            class Insert:
                pass
            result = Insert()
            result.lastrowid = self.conn.execute(query+" RETURNING id", params).fetchone()[0]
            return result
        return self.conn.execute(query,params)

    def executemany(self, sql, params):
        with self.conn.cursor() as cursor:
            cursor.executemany(_query(sql),params)

    def __enter__(self):
        self._tx = self.conn.transaction()
        self._tx.__enter__()
        return self

    def __exit__(self, *args):
        return self._tx.__exit__(*args)

    def close(self):
        self.conn.close()


def open_database(sqlite_path, dsn=None):
    if not dsn:
        return connect(sqlite_path)
    try:
        import psycopg
    except ImportError:
        raise InputError('连接云数据库前请安装 psycopg[binary]。本机保存不用安装。') from None
    options = _options(dsn)
    conn = None
    try:
        conn = psycopg.connect(**options, autocommit=True, prepare_threshold=None)
        return Postgres(conn)
    except Exception:
        if conn is not None:
            conn.close()
        raise InputError("连接或初始化失败。请检查地址、数据库密码、CA 证书与新建私有架构权限。") from None
