"""Command line. No listener, no telemetry, no implicit credential loading."""

import argparse

import json
import os
from pathlib import Path
import stat
import sys
import time
from contextlib import closing, contextmanager

from .adapter import InputError, Mastodon, SocialAdapter, iso
from .database import open_database
from .store import change, clock, connect, export_csv, import_plan, status, tick


class QuietParser(argparse.ArgumentParser):
    def error(self, message):
        self.exit(2, "命令格式错误。请运行 python3 -m collector --help。\n")


def parse(argv):
    parser = QuietParser(prog="python3 -m collector", description=__doc__)
    parser.add_argument("--postgres",action="store_true",help="使用本人独立配置的 ST_DATABASE_URL")
    sub = parser.add_subparsers(dest="action", required=True)
    for name in ("init", "tick", "loop", "status"):
        sub.add_parser(name)
    sub.add_parser("import").add_argument("plan", type=Path)
    for name in ("start", "pause", "resume", "end", "history", "export"):
        group = sub.add_parser(name)
        group.add_argument("id")
        if name == "export":
            group.add_argument("output", type=Path)
            group.add_argument("--page", type=int, default=1)
    return parser.parse_args(argv)


def directory():
    raw = os.getenv("SOCIAL_TRENDS_HOME") or Path.home() / ".social-trends"
    home = Path(raw)
    checkout = Path(__file__).resolve().parent.parent
    if not home.is_absolute() or home.resolve().is_relative_to(checkout) or home.is_symlink():
        raise InputError("请在源码目录外指定独立的绝对路径")
    home.mkdir(mode=0o700, parents=True, exist_ok=True)
    details = home.stat()
    if getattr(details,"st_file_attributes",0)&0x400 or (os.name!="nt" and (details.st_uid != os.getuid() or details.st_mode & 0o077)):
        raise InputError("数据目录仅允许当前用户访问，请检查所有者和 0700 权限")
    for file in (home / "data.sqlite3", home / "worker.lock"):
        if file.is_symlink():
            raise InputError("数据文件不可为符号链接")
        if file.exists():
            info = file.stat()
            if (not stat.S_ISREG(info.st_mode) or getattr(info,"st_file_attributes",0)&0x400
                    or os.name!="nt" and (info.st_uid != os.getuid() or info.st_mode & 0o077) or info.st_nlink > 1):
                raise InputError("数据文件类型、所有者或权限有误")
    return home


@contextmanager
def lock(home):
    fd = os.open(home / "worker.lock", os.O_CREAT | os.O_RDWR | getattr(os,"O_NOFOLLOW",0), 0o600)
    with os.fdopen(fd, "r+b") as fp:
        try:
            if os.name=="nt":
                import msvcrt
                msvcrt.locking(fd,msvcrt.LK_NBLCK,1)
            else:
                import fcntl
                fcntl.flock(fp, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise InputError("此目录已有采集进程运行") from None
        yield


def run(args):
    action = args.action
    home = directory()
    address=os.getenv("ST_DATABASE_URL") if args.postgres else None
    if args.postgres and not address:
        raise InputError("请为此进程单独设置 ST_DATABASE_URL")
    with closing(open_database(home / "data.sqlite3",address)) as db:
        if action == "init":
            return "已初始化。尚未发送网络请求。"
        if action == "import":
            with args.plan.open("rb") as fp:
                raw = fp.read(1_000_001)
            if len(raw) > 1_000_000:
                raise InputError("计划文件过大")
            data = json.loads(raw.decode("utf-8-sig"))
            return import_plan(db, data, clock())
        if action == "status":
            return status(db, clock())
        if action in ("tick", "loop"):
            running = [r[0] for r in db.execute("SELECT post FROM jobs JOIN plans ON jobs.plan=plans.id "
                                              "WHERE plans.state='running' AND jobs.active=1")]
            providers = {post.split("|")[1] for post in running if "|" in post}
            if providers:
                own={p:os.getenv("ST_"+p.upper()+"_KEY") for p in providers}
                if not any(own.values()):
                    raise InputError("没有可用的专用密钥。请在桌面助手里填写，或为此进程设置需要的 ST_ 变量。")
                adapter = SocialAdapter(own)
            elif running:
                adapter = Mastodon(os.getenv("MASTODON_TOKEN"))
            else:
                return "没有已启动的任务"
            with lock(home):
                while True:
                    result = tick(db, adapter)
                    if action == "tick" or not db.execute("SELECT 1 FROM plans WHERE state='running'").fetchone():
                        return result
                    time.sleep(2)
        if action in ("start", "resume", "pause", "end"):
            return change(db, action, args.id, clock())
        if not db.execute("SELECT 1 FROM plans WHERE id=?", (args.id,)).fetchone():
            raise InputError("计划不存在")
        if action == "history":
            rows = db.execute("SELECT request,at,post,r.result FROM recipients r JOIN requests q "
                              "ON q.id=r.request WHERE plan=? ORDER BY request DESC LIMIT 200",
                              (args.id,))
            return json.dumps([{"request": i, "attemptedAt": iso(t), "post": p, "result": r}
                               for i, t, p, r in rows], indent=2)
        if action == "export":
            if not 1 <= args.page <= 1_000_000:
                raise InputError("请输入 1 至 1000000 的页码")
            if args.output.resolve().is_relative_to(Path(__file__).resolve().parent.parent):
                raise InputError("请导出至源码目录外的私有位置")
            with args.output.open("x", encoding="utf-8", newline="") as fp:
                count = export_csv(db, args.id, fp, args.page)
            note = ""
            if count > 0 and args.page < 1_000_000:
                note = f"如有更多快照，请换一个文件名并附加 --page {args.page + 1}。"
            return f"第 {args.page} 页已导出 {count} 条快照。" + note


def main(argv=None):
    args = parse(argv)
    previous = os.umask(0o077)
    try:
        print(run(args))
    except KeyboardInterrupt:
        return 130
    except InputError as exc:
        print(str(exc), file=sys.stderr)
        return 1
    except Exception:
        print("操作失败，请检查计划格式、文件权限、磁盘空间及输出文件是否已存在。", file=sys.stderr)
        return 1
    finally:
        os.umask(previous)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
