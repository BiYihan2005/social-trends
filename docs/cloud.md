# Social Trends 网页版使用指南

**先看你打开的是哪个网站。**

| 你要做什么 | 从哪里进入 | 准备什么 |
| --- | --- | --- |
| 先看看一场投放怎么复盘 | [公开体验站 · GitHub Pages](https://biyihan2005.github.io/social-trends/) | 点「体验示例 Campaign」。示例标有 Demo Data，免费体验。这里不收密码或 API 密钥 |
| 跟踪自己的真实帖子 | 团队管理员单独发给你的 HTTPS 网址 | 自己的成员邮箱、密码和获授权的数据服务密钥 |

只在可信的团队专属站登录。先向管理员核对**完整域名**，再收藏网址。任何人都能复制开源页面，外观相同也可能是别人的网站。还没有专属网址时，请管理员按文末说明部署一次。个人使用也可以自己担任管理员。

## 投放人员，先跟踪一篇帖子

整个流程在网页里完成，无需安装 Python、准备 CSV 或打开命令行。

1. **登录自己的账号。** 每位成员有独立的活动、任务和密钥。即使在同一个团队，其他成员也不会自动看到你的活动。不要共用账号。
2. **选数据服务。** 在专属站的密钥设置中，只给用到的服务填自己的 API Key。它决定从谁的账户扣费。先去服务商后台确认权限、余额和价格。不要把密钥写进帖子、活动备注或报告。
3. **创建 Campaign。** 填好活动时间和监测窗口，选择自动采集，粘贴一篇获授权的公开原帖链接。首次建议只查帖子数据，将活动请求上限设为 1，确认后再启动。上限是请求次数，实际金额看服务商账单。失败或缺数也可能收费。
4. **检查第一条结果。** 看任务状态、最近采集时间、已用次数和单帖数据。先核对指标与账单，再按需提高上限、调整频率并确认继续。只有一次观测时还看不到增量。没有拿到的数字保留为空。
5. **停止与复盘。** 需要停采时，在活动里点暂停或结束，核对状态。暂停后可恢复，结束后不能恢复。关闭网页或退出登录不会停采，已发出的请求也无法撤回。到「传播复盘」看帖子表现、待回应评论和成本效率，再导出报告。下载文件含明文业务数据，请妥善保存。

| 关注的平台 | 选哪家 | 常见限制 |
| --- | --- | --- |
| 小红书 | [TikHub](https://www.tikhub.io/) | 阅读量单独查询，需蒲公英权限。只有赞藏时不推算阅读量 |
| 公众号 | [TikHub](https://www.tikhub.io/) | 文章未返回分享数时，无法计算分享率 |
| X | [TwittrAPI](https://www.twittrapi.com/) 或 [XPOZ](https://www.xpoz.ai/) | 前者看浏览，后者看曝光且需 Live 权限。两种口径分开比较 |

**页面关闭后哪些数据还在？** 已启动的监测活动和历史数据保存在团队数据库里。登录有效期一小时。退出、切换账号或会话到期会清空本页的草稿、导入表和示例修改，请提前导出。要长期保存手动导入的文件，可在公开体验站用本机加密存档。

**容量到了怎么办？** 每位成员最多 40 个活动，每个活动最多 200 篇帖子。工作区数据达到 3 MiB 或单次更新会超出这个大小时，后台会暂停后续采集并保留此前的记录。导致超出的那次查询可能计费。请先导出，再请管理员安排归档或迁移。当前没有自动归档功能。

**后台多久查一次？** 云端每分钟检查有没有到期任务。只有已启动、处于监测窗口且有剩余额度的到期任务才会发起社媒查询。每篇帖子的实际间隔取决于活动设置、排队和限流。加查评论、阅读或粉丝可能增加请求。更换或移除社媒密钥会暂停依赖它的运行中活动，请逐一核对后恢复。

**要用 AI 整理留言吗？** 可跳过。需要时，先取得评论正文，再配置自己的 OpenAI API 密钥。仅有评论数无法分析内容。逐条核对预览，发现隐私或无权外发的信息就取消。确认后，系统向 OpenAI 发送最多 60 条筛选后的留言和临时编号，单独计费。草稿引用原文，仍需人工判断。请求设置了 `store: false`，服务商仍可能保留安全日志，详见 [OpenAI 数据说明](https://developers.openai.com/api/docs/guides/your-data)。

**谁能接触这些数据？** 你在专属站输入的密钥通过 HTTPS 提交给同一域名下的团队服务器。服务器用 AES-GCM 加密后保存，调用时只将对应密钥发送给对应服务商。普通成员之间相互隔离。活动、费用和评论存放在团队数据库中，有数据库或部署管理权限的人具有更高权限。只使用你信任的部署。

<details>
<summary><strong>管理员展开 · 用浏览器一次性开通团队站</strong></summary>

准备团队控制的 Supabase、Cloudflare 和 GitHub 账号，以及密码管理器。Supabase 管登录和数据，Cloudflare Worker 提供网页、后台和定时任务。部署按钮会复制代码，数据库与成员权限需要单独设置。请先查看各服务的套餐和配额。

### 第一步　在 Supabase 建专用空项目

1. 登录 [Supabase Dashboard](https://supabase.com/dashboard)，选择自己的组织，新建空项目。设置独立的数据库密码并妥善保存。**不要连接已有业务库，也不要把数据库密码交给成员。**
2. 打开 **Authentication → Sign In / Providers**，关闭 **Allow new users to sign up** 并保存。保持匿名登录关闭、邮箱密码登录启用。先关注册，再添加成员。
3. 保持 **Data API** 启用。如果创建时关闭了，到 **Integrations → Data API** 启用，并确认包含 `public` 架构。下方脚本会明确授予服务器所需权限，无需开放匿名读写。

参考 [Supabase 新项目与 Data API](https://supabase.com/docs/guides/getting-started/quickstarts/reactjs)、[注册与登录设置](https://supabase.com/docs/guides/auth/general-configuration) 和 [数据库访问控制](https://supabase.com/docs/guides/api/securing-your-api)。

### 第二步　开通成员，核对完整名单

1. 进 **Authentication → Users → Add user**，选择创建用户（Create new user）。每人用单独邮箱和强密码。核实本人及邮箱归属后，在该成员的创建窗口勾选 **Auto Confirm User**。确认列表中该邮箱已完成验证。通过安全渠道分别交付登录信息。
2. **检查整个 Users 名单。** 下一步会为项目中所有邮箱已确认的用户开通工作区。发现陌生账号时先停止，查清后再继续。
3. 打开本仓库的 [cloud/setup.sql](../cloud/setup.sql)，复制完整文件内容。回到刚建的专用项目，点 **SQL Editor → New Query**，粘贴并点击 **Run** 一次。无需替换任何内容，SQL 中不要填密钥或密码。
4. 对照结果里的 `enabled_members` 和应开通人数。人数不符时，先核对项目、成员名单和邮箱确认状态。以后新增成员时，确认公开注册仍关闭，复核全体名单后再次运行同一脚本。已有工作区会保留，已停用的工作区不会自动恢复。

参考 [Supabase 用户管理](https://supabase.com/docs/guides/auth/users) 和 [SQL Editor 操作](https://supabase.com/docs/guides/database/functions)。

### 第三步　部署 Worker，配置三个加密设置

点击 [一键部署到 Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/BiYihan2005/social-trends)。确认源仓库是 `BiYihan2005/social-trends`，包含 [Worker 入口](../cloud/worker.mjs) 和 [部署配置](../wrangler.toml)。选择团队控制的 Cloudflare 账户和 GitHub 账户，为副本和 Worker 选用独立名称。限制仓库写入与部署权限，未经审查的代码不要部署到有密钥的环境。

在部署页的 **Worker Secrets** 中分别填写以下三项。名称区分大小写。如果没有提示、只看到普通变量或看不清类型，先跳过填值，按下方 Dashboard 步骤补齐。

| 名称 | 去哪里找、填什么 |
| --- | --- |
| `ST_SUPABASE_URL` | 同一 Supabase 项目顶栏 **Connect → Project URL**。只填 `https://项目编号.supabase.co`，项目编号用实际的 20 位小写字母与数字。末尾不加斜杠、路径或空格 |
| `ST_SUPABASE_SECRET` | 同一项目 **Settings → API Keys → Secret keys**，为这个 Worker 单独创建一把以 `sb_secret_` 开头的密钥。只填到 Cloudflare 的 Worker Secret。不要使用公开密钥、旧版 JWT、数据库密码或连接串 |
| `ST_MASTER` | 用密码管理器生成独立的 **48 位高强度 ASCII 随机字符串**，可用大小写英文字母与数字，至少包含 16 种不同字符。不要有空格或换行。先在团队受控的密码库里安全备份，再录入 |

**通过 Dashboard 补填或复查。** 打开 [Cloudflare Dashboard](https://dash.cloudflare.com/)，进入 **Workers & Pages → 选中刚部署的 Worker → Settings → Variables and Secrets → Add**。每项的类型都选 **Secret**。输入名称和值，需要继续添加时选 **Add variable**，每次都核对类型。最后点 **Deploy**，确认三个名称都在该 Worker 的生产环境，值已隐藏。没有配齐前不要发放网址。

这三个值都不要填入 GitHub、[.env.example](../.env.example)、前端代码、构建变量或普通明文变量。`ST_SUPABASE_SECRET` 可以绕过数据库行级权限。严控管理权限，泄露后立即更换并停用旧密钥。丢失或直接替换 `ST_MASTER` 会导致原来保存的服务商密钥无法解密，需恢复原值或让成员重新录入。

参考 [Cloudflare 一键部署要求](https://developers.cloudflare.com/workers/platform/deploy-buttons/)、[Worker 加密设置](https://developers.cloudflare.com/workers/configuration/secrets/) 和 [Supabase 密钥管理](https://supabase.com/docs/guides/getting-started/api-keys)。

### 第四步　检查登录与后台，再发网址

- **核对网址。** 在 Worker 的 **Settings → Domains & Routes** 找到正式 HTTPS 地址。默认的 `workers.dev` 地址可在公网访问，工作区数据需要登录。若团队要求整个站点仅内网或指定成员可见，还需单独配置访问控制。参见 [Cloudflare 的域名与访问说明](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)。
- **先做不付费的检查。** 在两个独立浏览器中分别登录测试成员，确认各自工作区正确，退出后不能再读取工作区。核对未开通的账号无法登录。无需填真实服务密钥。登录失败先查成员确认状态、脚本结果和三个 Secret 是否属于同一部署。
- **检查定时触发。** 打开 **Settings → Triggers → Cron Triggers**，应有一条 `* * * * *`。配置已经写进仓库，无需再添加一条。可在 **Settings → Trigger Events → View events** 查看执行记录。新设置最多可能需要 15 分钟传播。触发记录只说明后台被唤起，采集是否成功看活动内最近记录。参见 [Cloudflare 定时触发说明](https://developers.cloudflare.com/workers/configuration/cron-triggers/)。
- **发放与停用。** 只把核对过的团队网址发给成员。成员离开时，在 Supabase 的 **Table Editor → st_workspaces** 对照成员的用户 ID 核准 `owner`，将对应行 `enabled` 改为 `false` 并保存，停止该工作区的新访问和后续调度。删除登录账号会连带删除工作区，请先核实留存要求。参见 [Supabase 表格编辑器](https://supabase.com/docs/guides/database/tables)。

**验证范围。** 步骤已对照仓库配置和公开文档。尚未在真实团队账户完成整个部署、登录和付费采集联调。控制台文字可能随版本变化。若一键部署提示仓库不可用，先确认公开源仓库已发布包含云端文件的版本。

</details>
