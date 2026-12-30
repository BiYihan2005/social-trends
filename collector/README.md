# 本地采集器

只在你控制的 macOS 或 Linux 电脑上运行。Python 3.9+，仅用标准库。一个操作系统用户、一个私有目录、一个 Mastodon 应用令牌组成一个独立实例。没有 Web 端口，没有云同步。多人共用服务、分布式任务锁和密钥托管不在当前实现范围内。

## 使用前确认

- 只处理你有权监测的、由 `mastodon.social` 本地账号发布的公开原帖。先核实[服务条款](https://mastodon.social/terms-of-service)、[实例规则](https://mastodon.social/about)、授权和保留期限。公开可见本身不代表获得了收集、分析或再分发许可。
- Mastodon 的[单帖接口](https://docs.joinmastodon.org/methods/statuses/#get)允许查询公开帖。本工具为落实用户自行管理凭据与调用限额，要求使用**独立的只读应用令牌**。按[应用授权说明](https://docs.joinmastodon.org/client/token/)在该实例注册应用并使用 `client_credentials`，注册时指定 `scopes`，换取令牌时指定 `scope`，推荐只申请 [`read:statuses`](https://docs.joinmastodon.org/api/oauth-scopes/)。使用返回的 `access_token`，勿使用个人用户令牌、密码或应用密钥。令牌类型与实际授权范围须由使用者核实，程序只校验格式。
- 适配器按文档实现，已用离线响应验证。未持有或使用真实凭据，尚未验证线上实例的实际授权、限流和响应。使用前先用自己的一条已授权公开帖，设低调用上限，单次运行 `tick` 并核对输出。
- 数据库、计划和导出文件含业务信息。保存在启用磁盘加密、仅自己可读的目录。不要提交到 Git，不要在共享电脑或共享终端会话使用。不同使用者请使用独立系统账户和独立目录。切勿在同一目录替换为另一个使用者的令牌。

## 运行一轮

在项目根目录执行。先在网页建立本地 API 类型的活动，登记公开原帖的标准链接 `https://mastodon.social/@<本地用户名>/<数字帖号>`，然后下载计划。可先留空作者和发帖时间，首次成功采集时由服务端补充。检查文件中的活动 ID、日期、帖子与调用上限。计划没有凭据字段。

```sh
python3 -m collector init
python3 -m collector import ~/Downloads/plan.json
python3 -m collector status
```

默认目录为 `~/.social-trends`。可在运行所有命令前把 `SOCIAL_TRENDS_HOME` 设为源码树外的独立绝对路径。首次创建目录权限为 0700，新文件仅当前用户可读写。先确认目录未被其他服务使用。启动后可在另一个终端随时暂停。

```sh
# 将占位符替换为 import 输出的活动 UUID
CID='<campaign-id>'
python3 -m collector start "$CID"
```

仅 `tick` 和 `loop` 采集进程需要令牌。推荐由本机秘密管理器直接注入进程环境。下面的 Bash 示例从终端静默读取，避免凭据作为命令参数进入历史记录。不要开启 shell 跟踪。执行后退出子 shell 即释放该环境变量。程序不会自动读取 .env 文件。

```bash
(
  set +x
  read -r -s -p 'Mastodon app token: ' MASTODON_TOKEN
  printf '\n'
  export MASTODON_TOKEN
  python3 -m collector tick
)
```

`tick` 检查所有已启动的活动，每次最多处理一个到期的唯一帖子。没有到期的任务则返回 `idle`。要连续采集，把上面的 `tick` 换成 `loop` 后运行。每次处理后至少等待两秒，直到按 Ctrl+C、进程退出或收到拒绝授权的响应。后台无人值守需自己用受限系统服务管理这个进程及其密钥。操作系统关机或休眠时不会采集，恢复时不补造漏采样本。仅导入、启动、修改计划、查看状态或导出均不发起请求。

```sh
python3 -m collector status
python3 -m collector history "$CID"
python3 -m collector pause "$CID"
python3 -m collector resume "$CID"
python3 -m collector export "$CID" ~/.social-trends/readings.csv
# 确定不再采集时执行。结束后不能恢复
python3 -m collector end "$CID"
```

把导出的 CSV 导入网页**原来那个 API 活动**。同一时刻重复导入可去重。默认导出按时间和帖号排序的前 5000 条，满页后使用新文件名和 `--page 2` 等参数继续。分页期间建议暂停采集，避免计划调整或数据变化。空页仅有表头，无需导入。输出路径必须在源码目录外，已有文件不会被覆盖。查看报告或分享前请复核授权与脱敏。

**网页与本地进程没有远程控制通道。** 修改网页、删除网页数据或关闭浏览器都不会停止本地采集。修改执行计划时先在命令行 `pause`，重新从网页导出同一活动，执行 `import` 后核对 `status`，然后 `resume`。保留已有调用次数、已采历史和尚未到期的任务时间。移除的帖子不再采集或导出，旧快照仍留在本地数据库。结束、过期或已达上限的计划不可用相同 ID 重启。若需立即停采，先执行 `pause` 或 `end` 并关闭采集进程。已发出的请求无法撤回。

## 计划、数据与边界

| 契约 | 约束 |
| --- | --- |
| 计划 JSON | `version=1`、`source=api`、UUID `id`、非空 `name`、含时区的 `start` 和 `end`、`intervalMinutes` 5 至 525600、`maxCalls` 1 至 1000000、可选的正整数 `windowHours`、`posts` 1 至 1000 条。最多 1000000 字节。拒绝额外字段 |
| 每个帖子 | `url`、`registeredAt`、可为 null 的 `publishedAt`。同一计划内按数字帖号去重，拒绝重新绑定不同作者 |
| 网络边界 | 只向 `https://mastodon.social/api/v1/statuses/<数字帖号>` 发 GET。Bearer 只放入请求头。默认 TLS 校验，禁止跳转，I/O 超时 12 秒，正文最多 1 MiB。仅在可信环境设置系统代理，勿使用拦截 TLS 的代理 |
| [Status 返回字段](https://docs.joinmastodon.org/entities/Status/) | 只接受 `visibility=public` 且 `reblog` 为空、返回帖号和本地账号匹配的原帖。存储 `account.acct`、`created_at`、`favourites_count`、`replies_count`、`reblogs_count`。不存正文、头像、个人简介或原始响应 |
| CSV | `platform,url,account,title,publishedAt,collectedAt,reposts,likes,comments,provider`。固定 Mastodon 和 mastodon，标题空白。likes 表示喜欢，comments 表示回复数，reposts 表示转嘟。按实例观察口径保留累计值，缺项留空，真实 0 保留。没有浏览、曝光、正文评论、账号粉丝、销售或成本数据 |
| 采集范围 | 从监测起点、登记时间、已知发帖时间三者最晚的时刻起，至活动截止和单帖截止两者中较早者之前。实际发帖早于登记时，首次抓取的累计值已包含此前的互动。不能把首次累计值解释为窗口内新增 |

### 单帖监测时长

网页默认按首发后 48 小时生成 `windowHours`，实际按计划值执行。旧版计划未提供该字段时只使用活动截止。发布时间未知时先按登记时间起算，若响应补全了更早的发布时间，则收紧单帖截止。恰好到达截止的响应也不入库。此时 `history` 可能显示 `outside_window`，已发出的请求仍占一次预留量。即使另一活动仍在监测同一条帖子，已截止的计划也不会被扣费或收到其数据。

例如某帖周一 09:00 发布，周二 09:00 才登记，设置 48 小时后，最早可从周二 09:00 开始采样，周三 09:00 停止。活动若在周二 18:00 结束，则以更早的时间为准。`status` 的 `windowEnd` 和 `windowClosed` 分别是单帖截止时刻和是否已经截止。单帖到期不会结束同一计划里的其他任务。

## 调度与排错

- `ready` 只登记。明确执行 `start` 后为 `running`，未到采集时间只等待。另有暂停 `paused`、结束 `ended`、过期 `expired`、次数用完 `exhausted`。查看 `status` 时请同时看每帖的 `last`、`attemptedAt`、`collectedAt` 和 `dueAt`。空的下次时间说明当前无可执行安排，具体原因要看活动状态及错误。所有时间输出 UTC。
- 共用目录中同时到期、同帖号的活动只发送一次请求，每个参与活动分别消耗一次授权上限，避免借其他活动绕过预算。`requestsReserved` 是全库物理请求的预留量，不能将各活动 `calls` 直接相加当作实际请求量。不同时间到期不共用旧结果。没有账号扫描、关键词抓取或任意链接抓取。
- 使用 POSIX 文件锁保证一个目录只有一个调度进程。SQLite 事务先登记请求并扣除次数，再发网络请求。若中途崩溃，记录保留为 `reserved`，不自动返还额度，也不立即重复派发。成功时事务写入快照与下次执行时间，若期间暂停、结束或过期，则本次结果记作 `discarded`。这个上限控制本机尝试次数，不能代替供应商真实账单。
- `transport`、`unavailable`、`invalid_payload`、`rate_limit` 最多自动重试三次，依次至少等 1、2、4 分钟，每次仍占用上限。HTTP 429 和部分服务端错误会推迟整库调度。按[限流文档](https://docs.joinmastodon.org/api/rate-limits/)处理剩余量为零、重置时间及以秒计的 Retry-After。不根据错误猜测缺失指标。
- `denied` 表示 401 或 403，会暂停该令牌下运行中的计划并退出循环。核查凭据与权限后逐项恢复。`not_found`、`not_public_original`、`rejected`、`mismatch` 或重试耗尽的帖子停止自动重试。先核实公开可见性和链接，修正后暂停并恢复活动可重新启用该活动的停滞任务。`history` 仅显示最近 200 次预留的时间、编号、帖号和状态。
- 长期运行没有自动清理。数据库未自带加密，依赖操作系统的磁盘与账号防护。明确数据保留周期，终止所有计划并关闭进程后，按自己的授权要求清除私有目录及另存的计划、CSV、浏览器数据、备份和令牌。令牌泄露时应立即在供应商处撤销。

## SQLite 字典与扩展

`store.py` 顶部包含可执行建表语句。内部时间戳是 UTC Unix 毫秒，无凭据列。首次打开早期数据库时会在事务内补充两个可空列，已有任务保持原截止规则，后续重新导入时应用新的计划时长。

| 表 | 主键与用途 |
| --- | --- |
| plans | id。状态、修订号、开始结束时间、周期、单帖时长 window_hours、上限与累计次数。活动名不入库 |
| jobs | plan + post。账号、登记 URL、生效标志、最早允许时间、单帖截止 until_ms、下次执行时间、最近状态、连续失败次数和采集时间 |
| requests | id。一次物理请求预留的时间与结果 |
| recipients | request + plan。记录一份结果投递给哪些计划、当时的版本和实际落库状态 |
| samples | plan + post + collected。真实发布时间、作者、可空的三项累计计数 |
| gate | id = 1。此实例下次最早可以调用的时间 |

新增供应商时先查授权方式、字段、允许用途及限流策略。实现 `adapter.py` 的 `Adapter.fetch` 接口，返回 `Result` 与经过类型校验的 `Reading`。请求只发往你在服务端预先审核过的固定 API 域名，严格校验资源标识，禁止传入整条 API 地址或弹性拼装鉴权参数。不给用户上传的计划动态导入代码。响应错误只返回有限状态码，不返回原始异常。

当前版本的计划解析、任务主键及 CSV 输出针对单一来源。添加第二个来源需要扩展 `reference`、`_validate`、CLI 适配器选择和 `export_csv`，同步更新网页的 URL 规范化、平台及字段白名单、导入规则与表单。让不同来源或凭据分别运行在独立目录。若要在同一数据库调度多种供应商，先对来源、实例与授权主体分区，再按资源 ID 去重并分别控制频率。使用新数据库或经过测试的迁移，避免旧键碰撞。新增指标需要明确定义口径和缺失规则，不能借用其他字段。

## 离线验证

```sh
python3 -B -m unittest discover -s tests -p 'test_collector.py' -v
```

测试使用伪造响应、内存 SQLite 和临时目录，无需令牌和联网。若有 Node.js 20+，还会执行网页导出计划、本地模拟采集、导出 CSV、网页解析及重复导入的跨语言契约测试。
