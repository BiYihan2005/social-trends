import {small,btn,hint,esc,icon} from './ui.mjs'
export const repository='https://github.com/BiYihan2005/social-trends'
const link=(url,label)=>`<a target="_blank" rel="noopener noreferrer" href="${url}">${label} ↗</a>`
export const assistantLink=link(repository+'/archive/refs/heads/main.zip','下载电脑助手（ZIP）')
export const byline=link(repository,'GitHub · BiYihan2005')
const step=(n,title,text,actions='')=>`<section class="guideStep"><span>${n}</span><div><h3>${title}</h3><p>${text}</p>${actions?`<div class="actions flow">${actions}</div>`:''}</div></section>`
export const how=()=>`<p>第一次用，先看看一场虚构的新品发布。无需注册，也不会产生费用。</p>
${step('1','哪篇文章最值得再投？','进入示例，选「公众号」，先看分享率，再点「查看单帖」看合作费和阅读量。花得少、分享率高的文章值得再看一眼。',btn('walk','看示例里的公众号文章','play','primary'))}
${step('2','哪一波增长最明显？','在单帖切到「每 20 分钟新增」，点柱子看具体时间。浅黄色区间表示有投流，不能证明当时的新增都来自广告。')}
${step('3','评论里有什么要跟进？','单帖下方有需要人工回复的留言。到「传播复盘 → 评论反馈」可跨帖子查问题。想让 AI 帮忙整理，再单独开启。',small('aihelp','怎么用 AI 整理评论？'))}
${step('4','怎么换成我的活动？','有现成报表，就用表格导入。希望电脑帮你定时查看帖子，再选择自动采集。',small('create:csv','我有 Excel 表格')+small('create:api','我要自动采集')+small('sources','先看需要什么'))}
${hint('关网页前，点右上角小锁，选择「加密保存」。下次用同一台电脑、同一个浏览器打开并解锁。示例随时可以重置。')}`

export const apiSteps=()=>`<div class="guideSteps">
${step('1','先选要看的平台','小红书、公众号用 '+link('https://www.tikhub.io/','TikHub')+'。X 用 '+link('https://www.twittrapi.com/','TwittrAPI')+' 或 '+link('https://www.xpoz.ai/','XPOZ')+'，二选一。只开通你用到的服务，先在服务商后台查套餐是否支持目标功能。')}
${step('2','告诉电脑要跟踪哪几篇','在网页创建活动，选择「让电脑定时采集」。点「添加帖子」粘贴原帖链接，保存后下载采集计划。这是一张任务清单，里面没有密钥。')}
${step('3','把钥匙交给你自己的电脑','在服务商后台找到 API Key（调用密钥）。第一次用请安装 '+link('https://www.python.org/downloads/','Python 3.10 或更新版本')+'。下载助手并完整解压，用 Python Launcher 打开 launch.pyw，选刚下载的计划，在对应服务商一栏粘贴自己的密钥。默认保存在电脑上，无需开数据库。获取帮助请看 '+link(repository+'/blob/main/collector/README.md','安装与密钥说明')+'。',assistantLink)}
${step('4','先试一篇，核对费用','点「采集一轮」，看清次数后确认。服务商可能收费，先别开定时。成功后点「打开最新结果文件夹」，回到这个活动点「导入 CSV」，选择结果文件。再次采集后重新导入即可，重复记录会跳过。')}
${hint('定时采集需要保持助手运行。想停止扣费，请在电脑助手里暂停。网页只查看你导入的记录。没有可用的密钥也可以用表格导入。')}</div>`

export function more(){
  return `<p>只想看自己的数据，可以从表格开始，不需要购买任何接口。</p>
    ${step('A','我手上有一张投放表','下载中文模板，把表格里的数据粘贴到对应列，用 Excel 另存为「CSV UTF-8」。每一行是一篇帖子在某个时刻的累计数据，缺的数字留空。',small('sheet','下载中文模板','download')+small('create:csv','用表格建活动'))}
    <h3>我想自动跟踪公开帖子</h3>${apiSteps()}
    <details class="advanced"><summary>小红书阅读、公众号分享和 X 曝光能拿到吗？</summary>
    <p>小红书互动和阅读分开查。阅读要额外开通蒲公英数据权限，没返回数字也可能计费。公众号取文章阅读与可见互动，平台没给分享数时，分享率留空。TwittrAPI 的浏览与 XPOZ 的曝光分开显示，后者需要 Live 权限。评论只取首屏可见样本。</p></details>
    <details class="advanced"><summary>已经有团队数据库，怎么接？</summary><p>没有数据库就保持默认。已有专用库，选助手里的「自有 Supabase / PostgreSQL」，粘贴数据库连接串。请让团队管理员按${link(repository+'/blob/main/collector/README.md','连接步骤')}准备一次。数据库不提供帖子数据。</p></details>
    <div class="actions flow">${btn('create:api','创建自动采集活动','add','primary')}${small('aihelp','AI 评论分析')}</div>`
}
export function aiHelp(){
  return `<p>想快速找出用户在夸什么、遇到什么问题、哪些问题要先回？先用免费筛选，或者让 AI 写一份带原话的草稿。</p>
  ${step('1','先看现成的留言','「评论反馈」会按关键词初筛。没有留言正文时，只有评论数量，无法分析具体意见。')}
  ${step('2','下载留言表','到「传播复盘 → 复盘报告」点「评论 CSV」，在电脑助手中选「运行 AI 分析」，打开这张表。没有采集计划也能使用。',assistantLink)}
  ${step('3','看过原话，再决定是否发送','你自己的 '+link('https://platform.openai.com/api-keys','OpenAI API Key')+' 只填在电脑助手里。先看筛完的文字，最多 60 条。确认有权发送、没有个人信息，再同意发送。OpenAI 可能收取费用。')}
  ${step('4','用原话核对结论','草稿会引用评论编号和摘录。核对后，把认可的结论放进「复盘报告 → 编辑复盘结论」。助手不会替你回复用户。')}`
}
export function nextAction(c){
  if(c.source==='mock')return ''
  const api=c.source==='api',n=c.posts.length
  if(!api)return n?'':`<section class="routehelp"><b>把你的第一张表放进来</b>${hint('从中文模板开始。用 Excel 保存为 CSV UTF-8，导入后会按平台分组。')}<div class="actions flow">${small('sheet','下载中文模板','download')}${small('import','选择表格','source','primary')}</div></section>`
  const actions=n?btn('plan','下载采集计划','download','small primary',c.state==='active'?'':'disabled')+assistantLink:small('add','添加第一篇帖子','add','primary')
  const jobs=c.posts.length+(c.features?.includes('comments')?n:0)+c.posts.filter(p=>p.platform==='小红书'&&c.features?.includes('readings')).length+
    new Set(c.posts.filter(p=>p.kind==='official'&&p.platform!=='公众号'&&c.features?.includes('followers')).map(p=>p.platform+'|'+(p.userId||p.account).toLowerCase())).size
  const summary=[c.posts.some(p=>p.platform==='X')?c.xProvider==='xpoz'?'XPOZ':'TwittrAPI':'',c.posts.some(p=>p.platform!=='X')?'TikHub':''].filter(Boolean).join('、')
  return `<section class="routehelp"><b>${n?'已登记 '+n+' 篇 · 每轮最多 '+jobs+' 次请求':'从一篇公开帖子开始'}</b>
    ${hint(n?'用电脑助手打开计划，在助手里填写自己的 '+summary+' 密钥。先采一轮，再回这里导入 CSV。只下载计划不会扣费。':'复制帖子链接，点「添加帖子」。之后再下载计划，密钥只在自己的电脑上填。')}
    <div class="actions flow">${actions}${small('sources','这几步怎么做？')}</div></section>`
}
export const apiFields=c=>`<section class="routehelp" id="apiFields" hidden>
  <b>想自动看哪些平台？</b>
  <div class="checks">${['小红书','公众号','X'].map(pl=>`<label><input type="checkbox" name="apiPlatform" value="${pl}" ${c.platforms.includes(pl)?'checked':''}>${pl}</label>`).join('')}</div>
  <div id="cnPick">小红书和公众号用 TikHub，按实际开通的权限取数。</div>
  <div id="xPick"><label class="field">X 的数据服务（只需一个）<select name="vendor"><option value="twittrapi">TwittrAPI · 浏览</option><option value="xpoz" ${c.xProvider==='xpoz'?'selected':''}>XPOZ · 曝光，需 Live 权限</option></select></label></div>
  <b>默认只查帖子数据</b>
  ${[['comments','再看评论原文（首屏）'],['readings','再查小红书阅读量（需蒲公英权限）'],['followers','再看官号涨粉（X / 小红书）']].map(([k,t])=>`<label class="check"><input type="checkbox" name="features" value="${k}" ${c.features?.includes(k)?'checked':''}>${t}</label>`).join('')}
  <label class="field">整个活动最多请求几次？<input type="number" name="apiCap" min="1" max="1000000" step="1" value="${esc(c.source==='api'?c.maxCalls:20)}"></label>
  ${hint('多勾一项，可能多一次收费。请求次数不等于金额，以服务商账单为准。')}
</section>`
