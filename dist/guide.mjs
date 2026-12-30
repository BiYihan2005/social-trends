import {small,btn,hint,esc} from './ui.mjs'
import {hosted,account,cloudStatus} from './cloud.mjs'
export const repository='https://github.com/BiYihan2005/social-trends'
const link=(url,label)=>`<a target="_blank" rel="noopener noreferrer" href="${url}">${label} ↗</a>`
export const assistantLink=link(repository+'/archive/refs/heads/main.zip','下载电脑助手（ZIP）')
export const byline=link(repository,'GitHub · BiYihan2005')
const step=(n,title,text,actions='')=>`<section class="guideStep"><span>${n}</span><div><h3>${title}</h3><p>${text}</p>${actions?`<div class="actions flow">${actions}</div>`:''}</div></section>`
const cloudEntry=()=>hosted?small('cloud',account.ready?'密钥设置':'登录工作区'):small('cloud','查看开通步骤')
const services='小红书和公众号用 '+link('https://www.tikhub.io/','TikHub')+'，X 用 '+link('https://www.twittrapi.com/','TwittrAPI')+' 或 '+link('https://www.xpoz.ai/','XPOZ')+'，选一个就行。这些服务可能按次收费，开通前先看套餐里有没有你要的数据。'
const setupDoc=link(repository+'/blob/main/docs/cloud.md','网页部署指南')
const deploy=link('https://deploy.workers.cloudflare.com/?url=https://github.com/BiYihan2005/social-trends','一键部署到 Cloudflare')
export const how=()=>`<p>这是一个 demo 示例，三个平台一共 27 篇帖子，可以随便点。</p>
${step('1','先看一篇帖子','河岸效率社的这篇小红书笔记花了 1,850 元合作费，另外投了 650 元流量。点开能看到 CPM、阅读、互动和涨势。',btn('walk','打开这篇笔记','play','primary'))}
${step('2','找出涨得最快的时段','在「传播趋势」里切到「每 20 分钟新增」，柱子越高，这 20 分钟涨得越多。浅黄色是投流的时段，可以和前后比一比。')}
${step('3','看看评论在说什么','帖子下面会列出还没回复的评论。想把所有帖子的评论放在一起看，去「传播复盘 → 评论反馈」。',small('aihelp','用 AI 整理评论'))}
${step('4','导出复盘','「传播复盘」可以按平台给帖子排名、对比费用。最后在「复盘报告」里写上结论，下载整份报告。')}
${step('5','换成自己的数据','想每天跟着看，就用网页自动采集。团队开通一次，之后贴上链接就能定时查，关掉电脑也能继续。手上已有投放表，也可以直接导入。',cloudEntry()+small('create:csv','导入表格')+small('sources','两种方式的区别'))}
${hint(hosted?'确认开始采集后，活动会保存在自己的工作区。要停下来，点「暂停活动」。草稿和手动导入的表格只留在本页，退出前记得导出。':'公开体验站不收密钥。自己导入的表格，关网页前记得点右上角的小锁加密保存，下次用同一个浏览器打开。')}`

function webSteps(){
  return `<div class="guideSteps">
  ${step('1','登录工作区','只在团队发给你的专属网址登录。用管理员给你开通的邮箱和密码，每个人的活动和密钥分开保存。',account.ready?'':cloudEntry())}
  ${step('2','填自己的密钥',services+'在「密钥设置」里找到对应服务，点「添加」，粘贴后台给你的 API Key。',account.ready?cloudEntry():'')}
  ${step('3','先试一篇','点「创建我的 Campaign」，选「网页自动采集」，填好监测时间和频率。先只查基础数据，把整个活动的请求上限设为 1，添加一篇有权跟踪的公开原帖。',account.ready?small('create:api','新建监测','add','primary'):'')}
  ${step('4','核对次数，再开始','点「开始采集」，看清范围和请求次数后再确认。数据和扣费都没问题，再去「编辑主题」提高上限，确认继续采集。失败或没查到数字也可能收费。')}
  ${hint('想停下来，点「暂停活动」。关闭网页或退出登录，后台仍会按计划采集。')}</div>`
}

export function setupGuide(){
  if(hosted)return webSteps()
  return `<p>网页自动采集需要你或团队开通一次专属站。之后只用浏览器就能跟踪帖子，不用装软件，也不用来回传表格。</p>
    ${step('1','已有团队网址','找管理员要专属网址和成员账号。核对网址后，从那里点「登录工作区」。这里是公开体验站，不收密码和密钥。')}
    ${step('2','在专属站添加帖子','到「密钥设置」填自己的数据服务 API Key，再点「创建我的 Campaign」，选「网页自动采集」。添加一篇公开原帖，先把请求上限设为 1。')}
    ${step('3','先看一次结果','点「开始采集」并确认。核对数据和服务商账单，再决定是否继续。关闭网页不会停采，要停下来请点「暂停活动」。')}
    <details class="advanced"><summary>开通新站 · 个人和团队管理员看这里</summary>
      <p>一个人用也可以自己开通。先打开${setupDoc}，全程在浏览器里操作。</p>
      ${step('1','开通成员','在 Supabase 新建专用空项目，先关掉公开注册，再添加并确认成员。核对完整名单后，在 SQL Editor 运行指南里的初始化脚本。')}
      ${step('2','部署团队站','用自己的 GitHub 和 Cloudflare 账号部署。按指南把三个后台设置填到 Worker 的 Secret 中，不要写进仓库或普通变量。',deploy)}
      ${step('3','核对后发给团队','用成员账号登录，检查工作区和定时任务。只把核对过的专属网址发给成员，后台密钥由管理员保管。')}
    </details>`
}

export const apiSteps=()=>`<div class="guideSteps">
${step('1','开通数据服务',services)}
${step('2','添加帖子，下载采集计划','新建活动时，数据来源选「本机采集（已有电脑助手）」。把要跟踪的帖子链接加进去，再下载采集计划。计划里不含密钥。')}
${step('3','打开电脑助手','先装 '+link('https://www.python.org/downloads/','Python 3.10 或更新版本')+'，再下载助手，解压后用 Python Launcher 打开 launch.pyw。选择刚下载的计划，填上服务商后台给你的 API Key。密钥只填在助手里，不要填到网页上。遇到问题可以看'+link(repository+'/blob/main/collector/README.md','详细说明')+'。',assistantLink)}
${step('4','先采一轮','点「采集一轮」，确认请求次数后开始。采完点「打开最新结果文件夹」，回到网页上的这个活动，用「导入 CSV」选结果文件。数据和扣费都没问题，再开定时采集。')}
${hint('定时采集时，助手要一直开着，电脑不能休眠。每次采完都要重新导入，重复的记录会自动跳过。想停下来，要在助手里点「暂停」，只关网页是停不掉的。')}</div>`

export function more(){
  return `<h3>网页自动采集</h3>
    ${hosted?webSteps():`<p>适合持续跟踪一批公开帖子。你或团队开通一次专属站，之后用浏览器就能操作。需要自己的数据服务账号，可能按次收费。</p>
    <div class="actions flow">${cloudEntry()}</div>`}
    <details class="advanced"><summary>各平台能查到哪些数据</summary>
    ${hosted?'':`<p>${services}</p>`}
    <p>小红书能查点赞、收藏、评论数和分享。阅读量要另外开通蒲公英权限，没查到数字也可能扣费。</p>
    <p>公众号能查阅读和公开的互动数据。有些文章拿不到分享数，分享率就会空着。</p>
    <p>X 的两家服务口径不同。TwittrAPI 给的是浏览，XPOZ 给的是曝光，而且需要 Live 权限，两种数字不能直接比。</p>
    <p>三个平台的评论原文都只取第一页，不能代表全部评论。</p></details>
    <div class="actions flow">${small('aihelp','用 AI 整理评论')}</div>
    <h3>导入表格</h3>
    <p>适合已经有投放表的情况，免费。下载中文模板，把数据贴到对应的列，再用 Excel 另存为「CSV UTF-8」。一行是一篇帖子在某个时间的累计数据，没有的数字空着就行。</p>
    <div class="actions flow">${small('sheet','下载中文模板','download')}${small('create:csv','用表格建活动')}</div>
    <details class="advanced"><summary>想用自己的电脑采集？查看电脑助手教程</summary>
      ${hosted?`<p>本机采集单独运行。请从${link('https://biyihan2005.github.io/social-trends/','公开体验站')}创建本机计划。</p>`:''}
      ${apiSteps()}
      <p>默认存在自己的电脑上。已有专用数据库时，可按${link(repository+'/blob/main/collector/README.md','电脑助手说明')}连接 Supabase 或 PostgreSQL。</p>
      ${hosted?'':small('create:api','创建本机采集计划','add')}
    </details>`
}
export function aiHelp(){
  return `<p>「评论反馈」已经按关键词分好了类，不用 AI 也能看。评论比较多的时候，可以让 AI 先写一份总结草稿。</p>
  ${step('1','先拿到评论原文','专属站新建网页自动采集活动时，勾选「评论原文」。只有评论数，没法知道大家说了什么。')}
  ${step('2','设置自己的 OpenAI 密钥','在团队专属网址登录，到「密钥设置」添加自己的 '+link('https://platform.openai.com/api-keys','OpenAI API Key')+'。这笔费用由 OpenAI 另外收取。',cloudEntry())}
  ${step('3','检查一遍再发送','在这个活动的「传播复盘 → 评论反馈」点「用 AI 整理评论」。预览会列出准备发送的文字和临时编号，最多 60 条。逐条检查，确认没有个人信息，也有权发送，再点「发送并生成草稿」。')}
  ${step('4','对照原话修改','草稿会标出引用了哪几条评论。核对过没问题的，再写进「复盘报告 → 编辑复盘结论」。')}`
}
export function nextAction(c){
  if(c.source==='mock')return ''
  if(c.source==='api'&&hosted)return cloudStatus(c)
  const api=c.source==='api',n=c.posts.length
  if(!api)return n?'':`<section class="routehelp"><b>导入第一张表</b>${hint('先下载中文模板，填好后用 Excel 另存为 CSV UTF-8，再点「选择表格」。')}<div class="actions flow">${small('sheet','下载中文模板','download')}${small('import','选择表格','source','primary')}</div></section>`
  const actions=n?btn('plan','下载采集计划','download','small primary',c.state==='active'?'':'disabled')+assistantLink:small('add','添加第一篇帖子','add','primary')
  const jobs=c.posts.length+(c.features?.includes('comments')?n:0)+c.posts.filter(p=>p.platform==='小红书'&&c.features?.includes('readings')).length+
    new Set(c.posts.filter(p=>p.kind==='official'&&p.platform!=='公众号'&&c.features?.includes('followers')).map(p=>p.platform+'|'+(p.userId||p.account).toLowerCase())).size
  const summary=[c.posts.some(p=>p.platform==='X')?c.xProvider==='xpoz'?'XPOZ':'TwittrAPI':'',c.posts.some(p=>p.platform!=='X')?'TikHub':''].filter(Boolean).join('、')
  return `<section class="routehelp"><b>${n?'已登记 '+n+' 篇 · 每轮最多 '+jobs+' 次请求':'添加要跟踪的帖子'}</b>
    ${hint(n?'下载采集计划，用电脑助手打开，填上 '+summary+' 的密钥。采完一轮，回这里导入 CSV。下载计划不收费。':'粘贴公开帖子的链接就行，加完再下载采集计划。')}
    <div class="actions flow">${actions}${small('sources','查看步骤')}</div></section>`
}
export const apiFields=c=>`<section class="routehelp" id="apiFields" hidden>
  <b>要采集的平台</b>
  <div class="checks">${['小红书','公众号','X'].map(pl=>`<label><input type="checkbox" name="apiPlatform" value="${pl}" ${c.platforms.includes(pl)?'checked':''}>${pl}</label>`).join('')}</div>
  <div id="cnPick">小红书和公众号都用 TikHub，能查到哪些数据取决于你开通的权限。</div>
  <div id="xPick"><label class="field">X 的数据服务（只需一个）<select name="vendor"><option value="twittrapi">TwittrAPI · 浏览</option><option value="xpoz" ${c.xProvider==='xpoz'?'selected':''}>XPOZ · 曝光，需 Live 权限</option></select></label></div>
  <b>额外采集</b>
  ${[['comments','评论原文（只取第一页）'],['readings','小红书阅读量（需要蒲公英权限）'],['followers','官号涨粉（X / 小红书）']].map(([k,t])=>`<label class="check"><input type="checkbox" name="features" value="${k}" ${c.features?.includes(k)?'checked':''}>${t}</label>`).join('')}
  <label class="field">整个活动最多请求几次？<input type="number" name="apiCap" min="1" max="1000000" step="1" value="${esc(c.source==='api'?c.maxCalls:hosted?1:20)}"></label>
  ${hint((hosted?'首次建议只查一篇帖子的基础数据，先试 1 次。':'不勾选时只查帖子的基础数据。')+'每多勾一项，请求次数会增加，费用以服务商账单为准。')}
</section>`
