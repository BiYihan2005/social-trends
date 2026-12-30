"""Optional Tk workflow. The preview is local, immutable, and consent is single-use."""

import datetime as dt
import os
from pathlib import Path
import queue
import re
import stat
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from .analysis import analyze, prepare


# Current low-cost replacement for the retired/deprecated 4.1 mini family.
# Users may choose another Responses model with Structured Outputs.
_MODEL = "gpt-6-luna"
_SOURCE = Path(__file__).resolve().parents[1]
_MAX_BYTES = 2 * 1024 * 1024


def _read(path):
    info = path.lstat()
    if (path.suffix.lower() != ".csv" or not stat.S_ISREG(info.st_mode)
            or getattr(info, "st_file_attributes", 0) & 0x400 or info.st_size > _MAX_BYTES):
        raise ValueError
    with path.open("rb") as source:
        data = source.read(_MAX_BYTES + 1)
    if len(data) > _MAX_BYTES:
        raise ValueError
    return prepare(data.decode("utf-8-sig"))


def _save(path, draft):
    """Resolve the destination directory first, then create one private file."""
    parent = path.parent.resolve(strict=True)
    if (not path.is_absolute()
            or any(folder.samefile(_SOURCE) for folder in (parent, *parent.parents))
            or path.suffix.lower() != ".md" or ":" in path.name or not draft):
        raise ValueError
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(parent / path.name, flags, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as target:
        target.write(draft)


def _worker(messages, preview, token, model):
    # No Tk calls from this thread, no automatic retry, no raw error text.
    try:
        result = analyze(preview, token, model)
        messages.put((True, result))
    except Exception:
        messages.put((False, "未获得可核查的完整回答。请检查模型权限、密钥、余额和网络。"
                             "模型拒答或引文不匹配时也不会生成草稿。请求可能已计费，本助手不会自动重试。"))


def _paper(book, title):
    panel = ttk.Frame(book, padding=5)
    book.add(panel, text=title)
    panel.columnconfigure(0, weight=1)
    panel.rowconfigure(0, weight=1)
    view = tk.Text(panel, width=76, height=11, state="disabled", wrap="word",
                   relief="flat", padx=9, pady=8, spacing3=5, font="TkDefaultFont",
                   exportselection=False, undo=False)
    scroll = ttk.Scrollbar(panel, orient="vertical", command=view.yview)
    view.configure(yscrollcommand=scroll.set)
    view.grid(row=0, column=0, sticky="nsew")
    scroll.grid(row=0, column=1, sticky="ns")
    return view


def _display(widget, text):
    widget.configure(state="normal")
    try:
        widget.delete("1.0", "end")
        widget.insert("1.0", text)
        widget.yview_moveto(0)
    finally:
        widget.configure(state="disabled")


class _Analysis:
    def __init__(self, root):
        self.root = root
        self.win = tk.Toplevel(root)
        self.win.title("Social Trends · AI 留言归纳")
        self.win.transient(root)
        self.win.protocol("WM_DELETE_WINDOW", self.close)
        self.win.columnconfigure(0, weight=1)
        self.win.rowconfigure(0, weight=1)
        self.file = self.preview = self.draft = None
        self.busy = self.unsaved = False
        self.timer = None
        self.messages = queue.Queue()
        self.consent = tk.BooleanVar(master=self.win, value=False)

        body = ttk.Frame(self.win, padding=(20, 15))
        body.grid(row=0, column=0, sticky="nsew")
        body.columnconfigure(0, weight=1)
        body.rowconfigure(3, weight=1)
        ttk.Label(body, text="AI 留言归纳", font=("TkDefaultFont", 17, "bold")).grid(
            row=0, column=0, sticky="w")
        ttk.Label(body, text="从网页的「传播复盘」导出评论 CSV。先在本机查看送审内容，确认后再付费生成草稿。",
                  wraplength=675).grid(row=1, column=0, sticky="w", pady=(4, 8))

        files = ttk.LabelFrame(body, text=" 1   准备留言 ", padding=10)
        files.grid(row=2, column=0, sticky="ew")
        files.columnconfigure(1, weight=1)
        self.pick = ttk.Button(files, text="选择评论 CSV…", command=self.choose)
        self.pick.grid(row=0, column=0, sticky="w", padx=(0, 10))
        self.filename = ttk.Label(files, text="UTF-8 文件，最多 2 MiB、5,000 行。", wraplength=385)
        self.filename.grid(row=0, column=1, sticky="w")
        self.prepare = ttk.Button(files, text="准备预览", command=self.load)
        self.prepare.grid(row=0, column=2, sticky="e")
        self.summary = ttk.Label(files, text="按文件顺序筛选最多 60 条不同留言。预览不联网。", wraplength=665)
        self.summary.grid(row=1, column=0, columnspan=3, sticky="w", pady=(5, 0))

        self.book = ttk.Notebook(body)
        self.book.grid(row=3, column=0, sticky="nsew", pady=(10, 4))
        self.samples = _paper(self.book, " 2   核对送审全文 ")
        self.result = _paper(self.book, " 3   查看 AI 草稿 ")
        _display(self.samples, "选好评论文件后点击「准备预览」。请逐条检查完整的送审文本。")
        _display(self.result, "生成后将在此显示主要反馈、风险、建议跟进与证据引文。")

        settings = ttk.LabelFrame(body, text=" 提交至 OpenAI API ", padding=10)
        settings.grid(row=4, column=0, sticky="ew", pady=(4, 8))
        settings.columnconfigure(1, weight=1)
        ttk.Label(settings, text="OpenAI API 密钥").grid(row=0, column=0, sticky="w", padx=(0, 8))
        self.token = ttk.Entry(settings, show="●", exportselection=False)
        for key in ("<<Copy>>", "<<Cut>>"):
            self.token.bind(key, lambda event: "break")
        self.token.grid(row=0, column=1, sticky="ew", padx=(0, 10))
        ttk.Label(settings, text="模型").grid(row=0, column=2, sticky="w", padx=(0, 6))
        self.model = ttk.Entry(settings, width=19)
        self.model.insert(0, _MODEL)
        self.model.grid(row=0, column=3, sticky="ew")
        ttk.Label(settings, text="使用自己的 OpenAI API 密钥，单独计费。请勿填入社媒密钥。仅本次请求使用，不保存。"
                  "可更换支持结构化输出的模型。", wraplength=665).grid(
            row=1, column=0, columnspan=4, sticky="w", pady=(6, 2))
        ttk.Label(settings, text="只发送预览中的文本和临时编号，不上传原文件。自动筛查可能遗漏隐私，"
                  "请在本地删改后重新预览。已关闭响应存储，服务方仍可能保留安全日志。", wraplength=665).grid(
            row=2, column=0, columnspan=4, sticky="w", pady=(1, 6))
        self.check = ttk.Checkbutton(settings, variable=self.consent, command=self.buttons,
            text="我已核对全部预览，确认有权将这些内容提交给 OpenAI，并接受本次费用。")
        self.check.grid(row=3, column=0, columnspan=4, sticky="w")

        footer = ttk.Frame(body)
        footer.grid(row=5, column=0, sticky="ew")
        footer.columnconfigure(0, weight=1)
        self.status = ttk.Label(footer, text="等待选择评论文件", wraplength=290)
        self.status.grid(row=0, column=0, sticky="w")
        self.run = ttk.Button(footer, text="确认并生成草稿", command=self.submit)
        self.run.grid(row=0, column=1, padx=4)
        self.save = ttk.Button(footer, text="另存为 Markdown…", command=self.download)
        self.save.grid(row=0, column=2, padx=4)
        ttk.Button(footer, text="关闭", command=self.close).grid(row=0, column=3, padx=(4, 0))
        self.buttons()
        self.win.update_idletasks()
        self.win.minsize(min(695, self.win.winfo_screenwidth()-50),
                         min(550, self.win.winfo_screenheight()-100))

    def buttons(self):
        ready = bool(self.preview and not self.draft)
        for item, enabled in (
                (self.pick, True), (self.prepare, self.file is not None),
                (self.check, ready), (self.token, ready), (self.model, not self.draft),
                (self.run, ready and self.consent.get()), (self.save, self.draft)):
            item.configure(state="normal" if enabled and not self.busy else "disabled")

    def discard(self):
        return not self.unsaved or messagebox.askokcancel(
            "草稿还未保存", "继续将丢弃当前草稿。需要保留时请先另存为 Markdown。",
            parent=self.win, default="cancel")

    def reset(self):
        self.preview = self.draft = None
        self.unsaved = False
        self.consent.set(False)
        self.token.delete(0, "end")
        self.summary.configure(text="预览后请逐条核对留言。")
        _display(self.samples, "请点击「准备预览」。")
        _display(self.result, "暂无草稿。")
        self.book.select(0)
        self.buttons()

    def choose(self):
        if self.busy:
            return
        selected = filedialog.askopenfilename(parent=self.win, title="选择网页导出的评论 CSV",
                                              filetypes=[("评论 CSV", "*.csv")])
        if not selected or not self.discard():
            return
        self.file = Path(selected)
        self.reset()
        name = self.file.name
        self.filename.configure(text=name if len(name) <= 42 else name[:36] + "….csv")
        self.status.configure(text="文件已选择，等待本机预览。")

    def load(self):
        if self.busy or not self.file or not self.discard():
            return
        self.reset()
        try:
            data = _read(self.file)
            lines = ["{}　{}".format(item["id"], item["text"]) for item in data["samples"]]
            _display(self.samples, "\n\n".join(lines))
        except Exception:
            self.status.configure(text="未准备好可发送的样本。")
            messagebox.showwarning("无法生成预览", "请选网页导出的评论 CSV，检查 UTF-8 编码、大小和表头。"
                                   "若过滤后无可用留言，或混合了模拟与真实数据，也无法提交。", parent=self.win)
            return
        self.preview = data
        self.summary.configure(text="{} · 共 {} 条 · 本次发送 {} 条 · 排除 {} 条（重复、疑似敏感、空白、过长或超限）".format(
            data["dataset"], data["total"], len(lines), data["excluded"]))
        self.status.configure(text="预览已就绪，尚未联网。")
        self.buttons()

    def submit(self):
        if self.busy or self.draft or not self.preview or not self.consent.get():
            return
        model = self.model.get().strip() or _MODEL
        token = self.token.get().strip()
        if not re.fullmatch(r"[A-Za-z0-9._-]{12,512}", token):
            messagebox.showwarning("请检查密钥", "请输入自己的 OpenAI API 密钥，不含引号和授权头。", parent=self.win)
            return
        if (not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,95}", model)
                or model.startswith("sk-") or token in model):
            messagebox.showwarning("请检查模型", "请填写模型名称。留空使用默认模型。", parent=self.win)
            return
        prompt = ("将向 OpenAI 发送预览中的 {} 条留言及临时编号。\n模型　{}\n\n"
                  "本次将使用你的 API 额度，超时也可能产生费用。不会自动重试。确认提交一次？").format(
                      len(self.preview["samples"]), model)
        if not messagebox.askokcancel("确认发送与计费", prompt, parent=self.win, default="cancel"):
            return
        self.token.delete(0, "end")
        self.consent.set(False)
        self.busy = True
        self.buttons()
        self.status.configure(text="正在归纳，请等待本次请求返回…")
        try:
            threading.Thread(target=_worker, args=(self.messages, self.preview, token, model),
                             daemon=True).start()
        except Exception:
            self.busy = False
            self.buttons()
            self.status.configure(text="无法启动后台任务，请稍后重试。")
            return
        self.timer = self.win.after(140, self.poll)

    def poll(self):
        self.timer = None
        try:
            ok, value = self.messages.get_nowait()
        except queue.Empty:
            self.timer = self.win.after(140, self.poll)
            return
        self.busy = False
        if ok:
            self.draft = value
            self.unsaved = True
            _display(self.result, value)
            self.book.select(1)
            self.status.configure(text="请人工核对草稿。再次归纳需重新准备预览。")
        else:
            self.status.configure(text="本次未生成草稿。")
            messagebox.showwarning("未完成分析", value, parent=self.win)
        self.buttons()

    def download(self):
        if self.busy or not self.draft:
            return
        default = dt.datetime.now().strftime("Social-Trends-评论归纳-%Y%m%d-%H%M%S.md")
        selected = filedialog.asksaveasfilename(parent=self.win, title="新建本地 Markdown 草稿",
            initialdir=str(Path.home()), initialfile=default, defaultextension=".md",
            filetypes=[("Markdown", "*.md")])
        if not selected:
            return
        try:
            _save(Path(selected), self.draft)
        except Exception:
            messagebox.showwarning("未保存", "请选择源码目录外的私人文件夹，并使用全新的 .md 文件名。"
                                   "请确认有写入权限和足够的磁盘空间。不会覆盖已有文件。", parent=self.win)
            return
        self.unsaved = False
        self.status.configure(text="明文草稿请妥善保管。再次归纳需重新准备预览。")

    def close(self):
        if self.busy and not messagebox.askokcancel(
                "请求仍在进行", "关闭会丢弃尚未返回的结果。已发出的请求无法撤回，仍可能计费。",
                parent=self.win, default="cancel"):
            return
        if not self.discard():
            return
        if self.timer is not None:
            self.win.after_cancel(self.timer)
        self.token.delete(0, "end")
        self.preview = self.draft = None
        self.root._social_trends_ai = None
        self.win.destroy()


def open_ai(root):
    """Maintain at most one analysis window for a launcher instance."""
    existing = getattr(root, "_social_trends_ai", None)
    if existing is not None and existing.win.winfo_exists():
        existing.win.deiconify()
        existing.win.lift()
        existing.win.focus_set()
        return existing.win
    dialog = _Analysis(root)
    root._social_trends_ai = dialog
    return dialog.win
