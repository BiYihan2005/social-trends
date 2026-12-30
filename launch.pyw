"""Social Trends desktop launcher. Python 3.10+ and Tk, no HTTP listener."""

import datetime as dt
import io
import json
import os
from pathlib import Path
import queue
import stat
import subprocess
import sys
import tempfile
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
from contextlib import closing

from collector.__main__ import directory, lock
from collector.adapter import InputError, SocialAdapter, expand_jobs, instant
from collector.database import open_database
from collector.store import change, clock, connect, export_csv, import_plan, status, tick

BRANDS = {"tikhub": "TikHub", "twittrapi": "TwittrAPI", "xpoz": "XPOZ"}
FEATURES = {"stats": "帖子指标", "readings": "阅读查询", "comments": "评论样本", "followers": "官号粉丝"}
STATES = {"running": "采集中", "ready": "未启动", "paused": "已暂停", "expired": "已到期",
          "exhausted": "调用预算已用完", "ended": "已结束"}
REASONS = {
    "ok": "已更新或已去重", "no_data": "本次未取得可用样本", "denied": "授权或余额异常，请核实密钥与套餐",
    "rate_limit": "服务商限流，按冷却时间重试", "unavailable": "服务暂时不可用",
    "transport": "网络连接异常", "invalid_payload": "返回字段异常，未写入该次数据",
    "not_found": "未找到公开内容", "rejected": "请求被拒绝", "comment_conflict": "评论与历史记录冲突",
    "outside_window": "已超出跟踪窗口", "discarded": "计划已变更，本次结果已丢弃",
    "missing_credential": "缺少密钥", "mismatch": "账号不匹配", "idle": "没有可执行任务",
}
STARTS = {"once": "采集一轮", "timer": "定时采集", "resume": "恢复定时采集"}
LOCAL = "仅保存在这台电脑"
REMOTE = "自有 Supabase / PostgreSQL"


def local_time(ms):
    return dt.datetime.fromtimestamp(ms / 1000).strftime("%Y-%m-%d %H:%M:%S")


def inspect_plan(path):
    """Use the same validation and job expansion as the scheduler, entirely offline."""
    if not path.is_file():
        raise InputError("请选择网页导出的 JSON 文件。")
    with path.open("rb") as source:
        raw = source.read(1_000_001)
    if len(raw) > 1_000_000:
        raise InputError("计划文件过大，请重新导出。")
    plan = json.loads(raw.decode("utf-8-sig"))
    if not isinstance(plan, dict) or plan.get("version") != 2:
        raise InputError("请选择新版网页导出的 API 计划。旧版单平台计划请使用命令行。")
    with closing(connect(":memory:")) as db:
        # A closed plan can still be reopened to export already collected data.
        # Starting it requires a second validation against the real clock.
        at = min(clock(), instant(plan["end"]) - 1)
        import_plan(db, plan, at)
        jobs = json.loads(status(db, at))["plans"][0]["jobs"]
    return plan, jobs


def private_folder(pid, remote):
    # The ID has already passed store.import_plan. Keep the path independent of the plan title.
    import uuid
    name = ("remote-" if remote else "desktop-") + str(uuid.UUID(pid))
    home = directory() / name
    home.mkdir(mode=0o700, exist_ok=True)
    check_private(home, True)
    for filename in ("worker.lock", "data.sqlite3", "data.sqlite3-journal",
                     "data.sqlite3-wal", "data.sqlite3-shm"):
        file = home / filename
        if file.exists() or file.is_symlink():
            check_private(file, False)
    return home


def check_private(path, folder):
    info = path.lstat()
    expected = stat.S_ISDIR if folder else stat.S_ISREG
    if (not expected(info.st_mode) or getattr(info, "st_file_attributes", 0) & 0x400
            or (not folder and info.st_nlink != 1)
            or (os.name != "nt" and (info.st_uid != os.getuid() or info.st_mode & 0o077))):
        raise InputError("采集目录或文件权限异常。请使用本人独占的本地目录。")


def save_csv(db, pid, home):
    """Export a fresh snapshot in an exclusive folder, honoring browser page limits."""
    folder, count, page = None, 0, 1
    while True:
        buf = io.StringIO(newline="")
        n = export_csv(db, pid, buf, page)
        if not n:
            break
        if folder is None:
            prefix = dt.datetime.now().strftime("%Y%m%d-%H%M%S-")
            folder = Path(tempfile.mkdtemp(prefix=prefix, dir=home))
        with (folder / f"Social-Trends-{page:03d}.csv").open("x", encoding="utf-8", newline="") as out:
            out.write(buf.getvalue())
        page += 1
        count += n
    return folder, count, page - 1


def plan_state(db, pid):
    return db.execute("SELECT state,calls,cap,ends FROM plans WHERE id=?", (pid,)).fetchone()


def next_task(db, pid, now, cutoff=None):
    """Read only this plan's pending jobs. A round has a fixed cutoff for newly due work."""
    gate = db.execute("SELECT until_ms FROM gate WHERE id=1").fetchone()[0]
    blocked = dict(db.execute("SELECT provider,until_ms FROM provider_gates WHERE until_ms>?", (now,)))
    options = []
    for post, due, until in db.execute(
            "SELECT post,due,until_ms FROM jobs WHERE plan=? AND active AND due IS NOT NULL", (pid,)):
        vendor = post.split("|")[1]
        earliest = max(due, blocked.get(vendor, 0))
        if cutoff is not None and earliest > cutoff:
            continue
        scheduled = max(earliest, gate)
        if until is None or max(now, scheduled) < until:
            options.append(scheduled)
    return min(options, default=None)


class Session:
    """The worker owns its connection. Only the Tk event loop touches widgets."""

    def __init__(self, plan, messages):
        self.plan, self.pid = plan, plan["id"].lower()
        self.messages = messages
        self.stop = threading.Event()
        self.ending = False
        self.labels = {}
        for index, item in enumerate(plan["posts"], 1):
            for job, _ in expand_jobs(plan, item):
                network = job.split(":")[0]
                label = {"red": "小红书", "wx": "公众号", "x": "X"}[network]
                if not job.endswith("|followers"):
                    label += f" 第 {index} 帖"
                self.labels[job] = label

    def log(self, text):
        self.messages.put(("log", text))

    def export(self, db, home):
        folder, count, pages = save_csv(db, self.pid, home)
        if folder:
            self.messages.put(("folder", folder))
            self.log(f"已保存本期累计 {count} 行，分为 {pages} 份 CSV。请将各份分别导入同一网页活动。")
        else:
            self.log("尚无可导出的观测。")

    def run(self, action, tokens, dsn):
        try:
            home = private_folder(self.pid, bool(dsn))
            with lock(home), closing(open_database(home / "data.sqlite3", dsn)) as db:
                self.process(db, home, action, tokens)
        except InputError as error:
            # Only the collector's fixed InputError messages may reach the UI.
            self.log(str(error))
        except Exception:
            self.log("操作未完成。请检查网络、磁盘及数据库权限。重试前请先确认计划已暂停。")
        finally:
            tokens.clear()
            self.messages.put(("finished", None))

    def process(self, db, home, action, tokens):
        state = plan_state(db, self.pid)
        if action not in STARTS:
            if state is None:
                raise InputError("这个存储位置还没有本活动的采集记录。")
            if action != "export":
                change(db, action, self.pid, clock())
                self.log("本活动" + STATES[plan_state(db, self.pid)[0]] + "。")
            self.export(db, home)
            return
        if state and state[0] == "running":
            raise InputError("该计划已在运行。请先核实原进程，若已中断，可先点「暂停」再恢复。")
        if action == "resume" and (not state or state[0] != "paused"):
            raise InputError("这里没有已暂停的计划。首次运行请点「定时采集」。")
        adapter = SocialAdapter(tokens)
        tokens.clear()
        if self.stop.is_set():
            return
        import_plan(db, self.plan, clock())
        start = "resume" if state and state[0] == "paused" else "start"
        change(db, start, self.pid, clock())
        try:
            self.collect(db, home, adapter, action == "once")
        finally:
            state, calls, cap, end = plan_state(db, self.pid)
            if state == "running" and clock() < end:
                state = change(db, "end" if self.ending else "pause", self.pid, clock())
            elif state == "running":
                state = "expired"
            self.log(f"{STATES.get(state, '已停止')} · 累计调用 {calls} / {cap} 次。")

    def collect(self, db, home, adapter, once):
        cutoff, dirty, waiting = None, False, None
        while not self.stop.is_set():
            now = clock()
            state, calls, cap, end = plan_state(db, self.pid)
            if state != "running" or calls >= cap or now >= end:
                break
            due = next_task(db, self.pid, now, cutoff)
            if cutoff is not None and due is None:
                if dirty:
                    self.export(db, home)
                    dirty = False
                if once:
                    break
                cutoff = None
                continue
            if due is None or due >= end:
                self.log("无后续可执行任务。请核对监测窗口、额度和最近一次错误。")
                break
            if due > now:
                if cutoff is None and waiting != due:
                    self.log(f"下一次可采集时间为 {local_time(due)}（本机时间）。")
                    waiting = due
                if once and cutoff is None:
                    break
                self.stop.wait(min(30, (due - now) / 1000))
                continue
            if cutoff is None:
                cutoff = now
                self.log("开始处理本轮已到期任务。")
            if self.stop.is_set():
                break
            # A dedicated local directory plus server-side plan restriction prevents
            # processing other CLI/desktop activity when using a shared database.
            code = tick(db, adapter, only_plan=self.pid)
            if code == "idle":
                self.stop.wait(1)
                if once:
                    break
                continue
            dirty = True
            recent = db.execute("SELECT post,result FROM recipients WHERE plan=? "
                                "ORDER BY request DESC LIMIT 1", (self.pid,)).fetchone()
            _, vendor, task = recent[0].split("|")
            result = recent[1]
            message = REASONS.get(result, "本次未完成，请检查计划和账号权限")
            self.log(f"{self.labels.get(recent[0], '')} · {BRANDS[vendor]} · {FEATURES[task]} · "
                     f"{message}  {calls+1}/{cap}")
            if result == "denied":
                self.log("请检查授权后再恢复。")
                break
        if dirty:
            self.export(db, home)


def masked(parent):
    field = ttk.Entry(parent, show="●", exportselection=False)
    for name in ("<<Copy>>", "<<Cut>>"):
        field.bind(name, lambda event: "break")
    return field


class App:
    def __init__(self, root):
        self.root = root
        self.plan, self.jobs = None, []
        self.active_action = None
        self.session = self.results = None
        self.messages = queue.Queue()
        self.closing = False
        root.title("Social Trends · 采集助手")
        root.protocol("WM_DELETE_WINDOW", self.close)
        root.report_callback_exception = self.safe_error
        root.columnconfigure(0, weight=1)
        root.rowconfigure(0, weight=1)
        body = ttk.Frame(root, padding=(20, 16))
        body.grid(sticky="nsew")
        body.columnconfigure(0, weight=1)
        body.rowconfigure(5, weight=1)
        header = ttk.Frame(body)
        header.grid(sticky="ew")
        header.columnconfigure(0, weight=1)
        ttk.Label(header, text="Social Trends    采集助手", font=("TkDefaultFont", 17, "bold")).grid(
            row=0, column=0, sticky="w")
        ttk.Button(header, text="运行 AI 分析", command=self.ai).grid(row=0, column=1)
        ttk.Label(body, text="仅使用你有权访问的公开数据和自己的密钥。关闭窗口会停止本助手的定时任务。").grid(
            sticky="w", pady=(4, 10))

        plan = ttk.LabelFrame(body, text=" 1   选择网页导出的采集计划 ", padding=10)
        plan.grid(sticky="ew")
        plan.columnconfigure(1, weight=1)
        self.choose = ttk.Button(plan, text="选择 JSON 文件…", command=self.pick)
        self.choose.grid(row=0, column=0, sticky="w", padx=(0, 10))
        self.summary = ttk.Label(plan, text="在网页活动中登记原帖并下载 API 计划，再到这里选取文件。", wraplength=540)
        self.summary.grid(row=0, column=1, sticky="w")

        settings = ttk.LabelFrame(body, text=" 2   填写本次使用的密钥与数据存储位置 ", padding=10)
        settings.grid(sticky="ew", pady=(10, 0))
        settings.columnconfigure(1, weight=1)
        self.secrets = {}
        self.labels = {}
        for i, (provider, title) in enumerate(BRANDS.items()):
            label = self.labels[provider] = ttk.Label(settings, text=title + " 密钥")
            field = self.secrets[provider] = masked(settings)
            label.grid(row=i, column=0, sticky="w", padx=(0, 10))
            field.grid(row=i, column=1, sticky="ew", pady=2)
            label.grid_remove()
            field.grid_remove()
        self.location = tk.StringVar(value=LOCAL)
        ttk.Label(settings, text="存储位置").grid(row=3, column=0, sticky="w", padx=(0, 10))
        self.choice = ttk.Combobox(settings, textvariable=self.location, state="readonly", values=(LOCAL, REMOTE))
        self.choice.grid(row=3, column=1, sticky="ew", pady=2)
        self.choice.bind("<<ComboboxSelected>>", self.show_storage)
        self.dsn_label = ttk.Label(settings, text="数据库连接串")
        self.dsn_label.grid(row=4, column=0, sticky="w", padx=(0, 10))
        self.dsn = masked(settings)
        self.dsn.grid(row=4, column=1, sticky="ew", pady=2)
        self.hint = ttk.Label(settings, wraplength=675)
        self.hint.grid(row=5, column=0, columnspan=2, sticky="w", pady=(5, 0))
        self.show_storage()
        self.erase = ttk.Button(settings, text="清空密钥与连接串", command=self.clear_secrets)
        self.erase.grid(row=6, column=0, sticky="w", padx=(0, 8), pady=(6, 0))
        ttk.Label(settings, text="输入仅在本次窗口中使用。CSV 和数据库为明文，请妥善保管。").grid(
            row=6, column=1, sticky="w", pady=(6, 0))

        actions = ttk.Frame(body)
        actions.grid(sticky="ew", pady=(12, 10))
        self.controls = {}
        for i, (name, title) in enumerate({**STARTS, "pause": "暂停", "end": "结束", "export": "导出已有结果"}.items()):
            actions.columnconfigure(i, weight=1)
            b = ttk.Button(actions, text=title, command=lambda selected=name: self.act(selected))
            b.grid(row=0, column=i, sticky="ew", padx=(0, 3))
            self.controls[name] = b

        output = ttk.LabelFrame(body, text=" 3   运行记录 ", padding=8)
        output.grid(sticky="nsew")
        output.columnconfigure(0, weight=1)
        output.rowconfigure(0, weight=1)
        self.history = tk.Text(output, height=6, width=78, state="disabled", wrap="word",
                               relief="flat", padx=5, pady=5, font="TkDefaultFont")
        bar = ttk.Scrollbar(output, orient="vertical", command=self.history.yview)
        self.history.configure(yscrollcommand=bar.set)
        self.history.grid(row=0, column=0, sticky="nsew")
        bar.grid(row=0, column=1, sticky="ns")
        footer = ttk.Frame(body)
        footer.grid(sticky="ew", pady=(8, 0))
        footer.columnconfigure(0, weight=1)
        self.status = ttk.Label(footer, text="等待选择活动")
        self.status.grid(row=0, column=0, sticky="w")
        self.open_results = ttk.Button(footer, text="打开最新结果文件夹", command=self.reveal)
        self.open_results.grid(row=0, column=1)
        self.update_buttons()
        self.root.after(150, self.poll)
        root.update_idletasks()
        root.minsize(min(root.winfo_reqwidth(), root.winfo_screenwidth() - 45),
                     min(490, root.winfo_screenheight() - 100))

    def safe_error(self, *_):
        messagebox.showerror("未完成", "请检查计划及本地环境。错误原文不会写入日志。", parent=self.root)

    def ai(self):
        try:
            from collector.desktop_ai import open_ai
            open_ai(self.root)
        except Exception:
            messagebox.showerror("未能打开 AI 分析", "请检查桌面助手是否完整解压。", parent=self.root)

    def clear_secrets(self):
        for entry in [*self.secrets.values(), self.dsn]:
            entry.delete(0, "end")

    def show_storage(self, *_):
        self.dsn.delete(0, "end")
        self.results = None
        if self.location.get() == REMOTE:
            self.dsn_label.grid()
            self.dsn.grid()
            self.hint.configure(text="仅用本人新建的专用库。粘贴 PostgreSQL 直连或 Session 连接串，含已编码的数据库密码。"
                                     "远程连接验证 TLS 证书，需先安装 psycopg[binary]。")
        else:
            self.dsn_label.grid_remove()
            self.dsn.grid_remove()
            self.hint.configure(text="默认在个人目录按活动独立保存。网页无法远程暂停采集，定时运行需要保持本窗口开启。")
        if hasattr(self, "controls"):
            self.update_buttons()

    def update_buttons(self):
        busy = self.session is not None
        state = "disabled" if busy else "normal"
        self.choice.configure(state="disabled" if busy else "readonly")
        for item in [self.choose, self.erase, self.dsn, *self.secrets.values()]:
            item.configure(state=state)
        for name, item in self.controls.items():
            enabled = self.plan is not None and (not busy or (
                self.active_action in STARTS and name in ("pause", "end") and not self.session.stop.is_set()))
            item.configure(state="normal" if enabled else "disabled")
        self.open_results.configure(state="normal" if self.results else "disabled")

    def pick(self):
        path = filedialog.askopenfilename(parent=self.root, title="选择采集计划", filetypes=[("JSON", "*.json")])
        if not path:
            return
        try:
            plan, jobs = inspect_plan(Path(path))
            platforms = "、".join(sorted({job["platform"] for job in jobs}))
            providers = {job["provider"] for job in jobs}
            counts = []
            for vendor, title in BRANDS.items():
                tasks = [job["post"].split("|")[-1] for job in jobs if job["provider"] == vendor]
                if tasks:
                    counts.append(title + " " + " / ".join(
                        label + str(tasks.count(kind)) for kind, label in FEATURES.items() if kind in tasks))
            budget = f"每 {plan['intervalMinutes']} 分钟 · 每轮最多 {len(jobs)} 次 · 总调用上限 {plan['maxCalls']} 次"
            times = "监测时间（本机）" + local_time(instant(plan["start"])) + " 至 " + local_time(instant(plan["end"]))
            title = " ".join(plan["name"].split())[:60]
            summary = f"{title} · {platforms} · {len(plan['posts'])} 帖\n{budget}\n{times}\n" + "　".join(counts)
        except InputError as exc:
            messagebox.showwarning("无法导入", str(exc), parent=self.root)
            return
        except Exception:
            messagebox.showwarning("无法导入", "请选取有效的网页采集计划文件。", parent=self.root)
            return
        self.clear_secrets()
        self.plan, self.jobs, self.providers = plan, jobs, providers
        self.results = None
        self.summary.configure(text=summary)
        for vendor, field in self.secrets.items():
            for item in (self.labels[vendor], field):
                item.grid() if vendor in providers else item.grid_remove()
        self.update_buttons()
        self.history.configure(state="normal")
        self.history.delete("1.0", "end")
        self.history.configure(state="disabled")
        self.log("已在本机检查计划，尚未联系服务商。调用上限只限制次数，实际费用以服务商账单为准。")
        if "xpoz" in providers:
            self.log("XPOZ 使用实时数据，需要支持 Live 的付费授权。")
        if instant(plan["end"]) <= clock():
            self.status.configure(text="监测窗口已结束 · 可导出已有记录")
        else:
            self.status.configure(text="准备就绪 · 尚未采集")

    def act(self, action):
        if self.session:
            if action in ("pause", "end"):
                if action == "end" and not self.confirm_end():
                    return
                if self.session is None:
                    return
                self.session.ending = action == "end"
                self.session.stop.set()
                self.status.configure(text="已停止新请求，正在保存已发出请求的结果…")
                self.update_buttons()
            return
        remote = self.location.get() == REMOTE
        dsn = self.dsn.get() if remote else None
        if remote and not dsn:
            messagebox.showwarning("需要数据库连接串", "请填写本人专用数据库连接串。", parent=self.root)
            return
        tokens = {}
        if action in STARTS:
            if instant(self.plan["end"]) <= clock():
                messagebox.showwarning("计划已到期", "请回网页创建新计划。原有采集记录仍可导出。", parent=self.root)
                return
            tokens = {k: self.secrets[k].get() for k in self.providers}
            if not all(tokens.values()):
                messagebox.showwarning("尚缺密钥", "请填写计划涉及的每一家服务商的密钥。", parent=self.root)
                return
            scope = ("仅处理现在到期的任务，不提前请求。完成后自动暂停。" if action == "once" else
                     "定时运行到你暂停、结束、窗口到期或调用额度用完。关闭窗口将请求暂停。")
            prompt = (f"{self.summary.cget('text')}\n\n{scope}\n"
                      "同一计划已有调用也占用总额度。失败重试同样计入，服务商可能收费。"
                      "若同一编号的计划已暂停，将按本文件更新任务和调用上限。"
                      f"\n\n数据保存位置　{self.location.get()}，每轮在本机另存 CSV。\n"
                      "我确认有权使用相应账号和数据，同意现在启动真实采集。")
            if not messagebox.askokcancel(STARTS[action], prompt, default="cancel", parent=self.root):
                return
        elif action == "end":
            if not self.confirm_end():
                return
        elif not messagebox.askokcancel("确认操作", "将对当前活动" +
                                       ("执行暂停" if action == "pause" else "导出已有观测") +
                                       "。\n数据位置　" + self.location.get() + "。不会调用社媒接口。",
                                       parent=self.root, default="cancel"):
            return
        self.active_action = action
        self.session = Session(self.plan, self.messages)
        self.update_buttons()
        self.status.configure(text=STARTS.get(action, "正在处理") + "…")
        threading.Thread(target=self.session.run, args=(action, tokens, dsn), daemon=False).start()

    def confirm_end(self):
        return messagebox.askokcancel("确认结束", "将永久结束此活动的采集计划，不能再恢复。已取得的数据保留在所选存储位置。"
                                     "\n已发出的请求仍可能计费。确定结束？", default="cancel", parent=self.root)

    def log(self, message):
        self.history.configure(state="normal")
        self.history.insert("end", dt.datetime.now().strftime("%H:%M:%S   ") + message + "\n")
        self.history.delete("1.0", "end-251lines")
        self.history.see("end")
        self.history.configure(state="disabled")

    def poll(self):
        while not self.messages.empty():
            kind, data = self.messages.get_nowait()
            if kind == "log":
                self.log(data)
            elif kind == "folder":
                self.results = data
                self.update_buttons()
            elif kind == "finished":
                self.session = None
                self.status.configure(text="当前助手没有正在执行的任务 · 请查看上方记录")
                self.update_buttons()
                if self.closing:
                    self.close()
                    return
        self.root.after(150, self.poll)

    def reveal(self):
        try:
            check_private(self.results, True)
            if sys.platform == "win32":
                os.startfile(str(self.results))
            else:
                subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(self.results)],
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except Exception:
            messagebox.showwarning("无法打开", "请检查结果文件夹及访问权限。", parent=self.root)

    def close(self):
        if self.session:
            self.closing = True
            self.session.stop.set()
            self.status.configure(text="正在完成已发出的请求并保存结果，请稍候…")
            self.update_buttons()
            return
        self.clear_secrets()
        self.root.destroy()


if __name__ == "__main__":
    os.umask(0o077)
    root = tk.Tk()
    App(root)
    root.mainloop()
