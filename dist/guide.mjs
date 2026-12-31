import {small,btn,hint,esc} from './ui.mjs'
import {hosted,account,cloudStatus} from './cloud.mjs'
import {aiServices} from './models.mjs'
import {prompts} from './prompts.mjs'
export const repository='https://github.com/BiYihan2005/social-trends'
const link=(url,label)=>`<a target="_blank" rel="noopener noreferrer" href="${url}">${label} ↗</a>`
export const assistantLink=link(repository+'/archive/refs/heads/main.zip','下载电脑助手（ZIP）')
export const byline=link(repository,'GitHub · BiYihan2005')
const step=(n,title,text,actions='')=>`<section class="guideStep"><span>${n}</span><div><h3>${title}</h3><p>${text}</p>${actions?`<div class="actions flow">${actions}</div>`:''}</div></section>`
const cloudEntry=()=>hosted?small('cloud',account.ready?'打开「团队」':'登录'):small('cloud','自动采集怎么开始')
const setupDoc=link(repository+'/blob/main/docs/cloud.md','网页部署指南')
const deploy=link('https://deploy.workers.cloudflare.com/?url=https://github.com/BiYihan2005/social-trends','一键部署到 Cloudflare')
export const how=()=>`<p>SocialTrends 是一个社媒传播监测与复盘平台，支持小红书、公众号和 X，市场、运营、公关和增长投放的从业者都可以用。</p>
<p>一次新品发布，几个平台上可能同时有几十篇帖子。这个网站会隔一段时间记一次每篇帖子的阅读、点赞和评论，画成曲线，再和投放花的钱放在一起。这样就能看出哪篇涨得好，投流有没有用，有没有刷量。活动结束以后，还可以直接导出一份复盘报告。</p>
<p>网站里已经放了一个 demo 示例，是一款 AI 会议笔记的新品发布，一共 27 篇帖子。里面的数据都是模拟的，可以随便点，点乱了也能重置。第一次用的话，建议先按下面的顺序看一遍。</p>
${step('1','先看首页的「监测提醒」','打开首页往下翻一点，就是「监测提醒」，有问题的帖子会列在这里。比如桌边实验室的一篇公众号文章，在 20 分钟里多了 9,168 次阅读，而平时 20 分钟只有 150 次左右。同一段时间里点赞和收藏只多了 65 个，所以很可能是刷出来的。点下面的按钮打开这篇文章，曲线上突然冲高的那一段就是。',btn('walk:fake','打开这篇文章','play','primary'))}
${step('2','看看投流的钱有没有用','小红书上有两篇帖子投了流。打开以后，图上浅黄色的部分就是投流的那段时间。河岸效率社那篇，投流前每 20 分钟大约 357 次阅读，投流时涨到了 888 次，说明钱花出去是有效果的。小屿的工具箱那篇花了 800 元，投流前后差不多，就要考虑停掉或者换一篇投。',small('walk:good','有效果的这篇')+small('walk:flat','没效果的这篇'))}
${step('3','看看有没有大 V 提到我们','X 上的首发帖被一个有 128 万粉丝的账号引用，还夸了几句，之后每 20 分钟的曝光从 608 涨到了 3,060。另外一篇帖子，有个 33 万粉丝的账号在问录音会在服务器上存多久，这种就要尽快去回复。大 V 的动态需要自己在帖子页里登记，登记以后会出现在监测提醒里。',small('walk:praise','打开首发帖'))}
${step('4','看看发帖以后，申请的人有没有变多','这一步不是必须的。如果发布的是模型或者 API，可以把后台每小时的申请量导进来，网站会把它和发帖时间画在同一张图上。图上的数字圆圈是当时发生的事，点一下就能看到是哪篇帖子、申请量前后差了多少。别的产品也可以换成注册量或者下载量。',small('walk:counts','打开 API 申请量'))}
${step('5','写复盘报告','点右上方的「传播复盘」，里面有各平台的对比、每篇帖子花的钱和用户评论。看完以后打开「复盘报告」，点「编辑复盘结论」写上自己的判断，再下载，就是一份完整的报告。评论太多看不过来的话，可以让 AI 先整理一遍。',small('aihelp','怎么用 AI 整理评论'))}
${step('6','换成自己的数据','如果平时就有投放表，直接导入表格最快，也不花钱。如果只有帖子链接，想让程序自己去查数据，可以看「自动采集怎么开始」，里面从头讲了要准备什么。',small('tableguide','怎么导入表格')+cloudEntry()+small('prompts','提示词清单'))}
${hint(hosted?'开始采集以后，活动会存在团队网站里，关掉网页也会继续查。想停下来，要点「暂停活动」。还没开始采集的草稿和自己导入的表格只在当前网页里，退出前记得导出。':'自己建的活动只在当前网页里，关掉就没有了。关之前点一下右上角的小锁，设一个口令存起来，下次用同一个浏览器打开就还在。')}`

function webSteps(){
  const admin=account.role==='admin',viewer=account.role==='viewer'
  if(viewer)return `<p>你的账号可以看团队共享的活动、曲线和复盘报告，也可以下载报告。如果需要自己建活动，请管理员把你的权限改成「编辑」。</p>`
  return `<div class="guideSteps">
  ${step('1','登录',(admin?'你是管理员，用自己的邮箱和密码登录。':'用管理员发给你的邀请链接注册一个账号，以后用邮箱和密码登录就行。')+'登录一次能用一个小时，过了要重新登录。',account.ready?'':cloudEntry())}
  ${step('2',admin?'把数据服务的密钥填进来':'确认管理员已经填好密钥',admin?'点右上角的「团队」，再点「密钥设置」。要看小红书和公众号，就在 TikHub 那一行点「添加」，把密钥粘贴进去；要看 X，就填 TwittrAPI 或者 XPOZ。填一次就够，全团队一起用，其他人看不到密钥的内容。':'密钥由管理员统一填，你不用自己准备。如果开始采集时提示缺少密钥，告诉管理员要看哪个平台就可以。',admin&&account.ready?cloudEntry():'')}
  ${step('3','建一个活动，先只加一篇帖子','点「新建监测」，填上活动名称，勾选要看的平台。「谁能看到」默认是只有我，想让同事一起看就改成全团队。第一次把「整个活动最多查询几次？」填 1。建好以后点「添加第一篇帖子」，把原帖的完整链接粘贴进去。',account.ready?small('create:api','新建监测','add','primary'):'')}
  ${step('4','点「开始采集」','点之前会弹出一个确认框，写着用哪家服务、一共会查几次，确认没问题再开始。等一两分钟，页面会自己更新。打开原帖对一下数字，再请管理员去数据服务的后台看看扣了多少钱。都没问题，就点活动里的「编辑主题」，把查询次数改大，再确认一次。')}
  ${admin?step('5','邀请同事','点右上角的「团队」，再点「成员和邀请」，生成一个邀请链接发给同事。每个月最多查多少次，也在「团队」里设。',account.ready?cloudEntry():''):''}
  ${hint('关掉网页或者退出登录，后台都会继续查。想停下来，要在活动里点「暂停活动」。查询失败或者没查到数字，数据服务也可能照样收费。')}</div>`
}

const sources=()=>`<div class="apis">${[
  ['小红书',link('https://www.tikhub.io/','TikHub'),'能查到点赞、收藏、评论和分享。想看阅读量，还要在 TikHub 另外开通蒲公英权限'],
  ['公众号',link('https://www.tikhub.io/','TikHub'),'能查到阅读、点赞这些公开数据，有些文章查不到分享数'],
  ['X',link('https://www.twittrapi.com/','TwittrAPI')+' 或 '+link('https://www.xpoz.ai/','XPOZ'),'两家选一家。TwittrAPI 给的是浏览量，XPOZ 给的是曝光量，还需要开通 Live 权限']
  ].map(([name,api,text])=>`<div><b>${name}</b><span>${api}</span><p>${text}</p></div>`).join('')}</div>`
const databases=()=>`<div class="apis">
  <div><b>导入表格</b><span>不需要数据库</span><p>数据就在当前网页里。点右上角的小锁，可以存进这个浏览器。</p></div>
  <div><b>用自己的电脑</b><span>自动存在电脑里</span><p>不用设置。如果想存到云上，也可以用 ${link('https://supabase.com/','Supabase')}、${link('https://neon.com/','Neon')} 或者公司自己的 PostgreSQL 数据库。</p></div>
  <div><b>团队网站</b><span>${link('https://supabase.com/','Supabase')}</span><p>同事的账号也由它管理。目前团队网站只能用这一家。</p></div></div>
  ${hint('MySQL、MongoDB 和飞书表格现在还接不上。Neon 和公司自己的数据库是按 PostgreSQL 的通用方式接的，我们还没有每家都试过，建议先拿一篇帖子试试。')}`

export function setupGuide(){
  if(hosted)return webSteps()
  return `<p>demo 示例里的曲线，是每隔 20 分钟查一次帖子的数据，再把每次查到的数字连起来画成的。想给自己的帖子也画出这样的曲线，要先解决三件事：去哪里查数据，查到以后存在哪里，由谁按时去查。下面一件一件说。</p>
    <p>看的时候有不明白的地方，可以打开${small('prompts','提示词清单','','inlinebtn')}，复制一段发给 AI，让它带着你做。</p>
    <h3>一、去哪里查数据</h3>
    <p>小红书、公众号和 X 不会直接把数据给我们，要通过专门的数据服务去查。先在它们的网站上注册账号，充值或者买套餐，然后创建一个 API Key。API Key 就是一串密钥，程序拿着它才能去查数据，查一次就从你的账号里扣一次钱。每个平台用哪一家，看下面这张表。</p>
    ${sources()}
    <p>TikHub 注册一个账号，小红书和公众号就都能查。买套餐之前，先确认里面有你想看的数据。抖音、微博这些平台现在还不能自动查，可以先用表格导入。</p>
    <p>你可能会想，能不能直接让 ChatGPT、豆包这类 AI 去抓数据？不太行。很多帖子要登录才能看，AI 打不开；它也不会每 20 分钟准时去看一次；有时候打不开，它还会编一个数字给你。所以在这个网站里，AI 只用来整理评论，或者教你怎么配置。</p>
    <h3>二、查到的数据存在哪里</h3>
    <p>去平台上查，只能查到这篇帖子现在一共有多少阅读，查不到一个小时以前是多少。所以每查一次，都要把数字存下来，存得多了才能连成曲线，也才能发现有没有突然暴涨。存这些数字的地方就是数据库。你不用会操作数据库，选好用哪种方法以后，照着步骤做就行。</p>
    ${databases()}
    <h3>三、选一种方法</h3>
    <div class="ways">
      <section><b>导入表格</b><small>不花钱，也不用 API Key</small><p>适合已经有投放表的人。数据自己填，填好导进来就能看曲线。</p><div class="actions">${small('tableguide','看步骤')}${small('prompts:table','让 AI 整理表格')}</div></section>
      <section><b>用自己的电脑</b><small>要准备 API Key</small><p>适合一个人用。在电脑上装一个小助手，由它按时去查。查的时候电脑要一直开着，不能睡眠。</p><div class="actions">${small('desktop','看步骤')}${small('prompts:desktop','让 AI 带我装')}</div></section>
      <section><b>开一个团队网站</b><small>要准备 API Key，还要注册三个账号</small><p>适合几个人一起用，或者希望关掉电脑也能继续查。第一次开通麻烦一些，开好以后同事点链接就能用。</p><div class="actions">${small('team','看步骤')}${small('prompts:team','让 AI 带我开通')}</div></section>
    </div>
    <h3>四、先拿一篇帖子试一下</h3>
    <p>第一次只加一篇帖子，把「整个活动最多查询几次？」填成 1。查完以后，打开原帖对一下点赞、阅读这些数字是不是差不多，再去数据服务的后台看看扣了多少钱。都没问题，再把其他帖子加进来。</p>
    <div class="actions flow">${small('prompts:choose','不知道选哪种，问问 AI')}${small('prompts:fix','遇到问题了')}</div>`
}
export const tableGuide=()=>`<p>这个方法不花钱，也不用注册别的账号。</p>
  ${step('1','下载模板','点下面的按钮，会下载一个叫「投放记录模板.csv」的文件，用 Excel 或者 WPS 都能打开。第一行是表头，不要改。',small('sheet','下载中文模板','download'))}
  ${step('2','把数据填进去','一行写一篇帖子在某个时间的数据，平台、帖子链接和记录时间必须填，阅读、点赞这些至少填一项。同一篇帖子，上午 10 点看了一次，下午 3 点又看了一次，就写两行。数字填当时页面上显示的总数，不要自己算差值。时间用北京时间，写成 2026-09-17 10:20 这样。没查到的数字空着就行，不要填 0。')}
  ${step('3','另存为 CSV','在 Excel 里点「文件 → 另存为」，格式选「CSV UTF-8」。如果选成普通的 CSV，中文可能会变成乱码。')}
  ${step('4','建一个活动，再导进来','点「用表格建活动」，填上活动名称，数据来源选「我有 Excel 表格」，点「创建活动」。然后点「选择表格」，选刚才存好的文件，再点「校验并导入」。如果表格有问题，页面会告诉你哪里不对，改好重新导入就可以，不会存进错的数据。',small('create:csv','用表格建活动'))}
  ${step('5','以后继续更新','过几个小时再记一次，加几行接着导入。已经导过的行会自动跳过，不用删。至少要有两次记录，才能看出涨了多少。')}
  <p>如果手上的表格和模板差得比较多，可以把表格交给 AI，让它帮你改成模板的样子。</p>
  <div class="actions flow">${small('prompts:table','复制整理表格的提示词')}${hosted?'':small('sources','返回')}</div>`

export const teamGuide=()=>`<p>团队网站，就是你们团队自己开的一份 SocialTrends，页面和现在这个网站一样，但是有自己的网址，要登录才能用。活动数据、投放费用和 API Key 都存在你们自己注册的账号里，做这个项目的人看不到。</p>
  <h3>开好以后怎么用</h3>
  <p>团队里要有一个人当管理员，负责开通网站和填 API Key。管理员在网页里点「团队 → 成员和邀请」，生成一个邀请链接发给同事。同事打开链接，填上名字、邮箱和密码，就注册好了，以后用邮箱和密码登录。没有邀请链接的人注册不了，就算知道网址，也看不到里面的数据。</p>
  <p>邀请的时候，管理员可以选同事能做什么：</p>
  <ul class="plain">
    <li><b>只看</b>：能看团队共享的活动和报告，不能改，也不能开始采集。</li>
    <li><b>编辑</b>：能建活动、加帖子、开始采集、写复盘。</li>
    <li><b>管理员</b>：除了上面这些，还能邀请和停用同事、填 API Key、设置每个月最多查多少次。</li></ul>
  <p>自己建的活动，一开始只有自己能看到。想让大家一起看，就在活动里点「共享给团队」。API Key 由管理员填一次，全团队一起用，其他人看不到它的内容。有同事离开了，管理员点「修改」，把账号改成「停用」，对方马上就登录不了了。</p>
  <h3>同事已经开好了，我要加入</h3>
  <p>找管理员要一个邀请链接，用浏览器打开，照着页面填就行。现在这个网站是公开的体验站，不要在这里填密码或者 API Key。</p>
  <h3>还没有，我来开</h3>
  <p>先注册 ${link('https://github.com/','GitHub')}、${link('https://supabase.com/','Supabase')} 和 ${link('https://www.cloudflare.com/','Cloudflare')} 三个账号。GitHub 用来放一份代码，Supabase 用来存数据和账号，Cloudflare 用来运行网站。全部在浏览器里操作，不用写代码。</p>
  ${step('1','在 Supabase 准备数据库','新建一个空项目，在登录设置里把公开注册关掉，然后只添加一个用户，就是你自己。再把我们准备好的一段脚本粘贴到 SQL Editor 里运行，数据库就建好了，你会成为第一个管理员。')}
  ${step('2','把网站部署到 Cloudflare','点下面的链接，按页面提示登录 GitHub 和 Cloudflare。部署时要填三个后台设置，分别是数据库的地址、数据库的密钥，还有一串自己生成的随机密码。这三个都要选加密的 Secret 类型，在哪里找、怎么填，部署指南里都写了。',deploy)}
  ${step('3','登录进去，邀请同事','部署完会得到一个网址，用刚才的邮箱和密码登录。先到「密钥设置」填 API Key，建一个活动，拿一篇帖子试一下。没问题了，再去生成邀请链接。')}
  <p>每一步具体点哪里，看${setupDoc}。自己看着费劲的话，复制下面的提示词发给 AI，让它一步一步带你做。</p>
  <div class="actions flow">${small('prompts:team','复制开通的提示词','','primary')}${small('prompts:safety','发给同事前检查一下')}${hosted?'':small('sources','返回')}</div>`
export const desktopGuide=()=>`<p>这个方法是在自己的电脑上装一个小助手，由它按时去查数据，查到的结果存在电脑里。查完以后，再把结果文件导回这个网页看曲线。</p>${apiSteps()}
  <p>不想存在电脑里的话，也可以连 Supabase、Neon 或者公司自己的 PostgreSQL 数据库，步骤写在${link(repository+'/blob/main/collector/README.md','电脑助手说明')}里。</p>
  <div class="actions flow">${small('prompts:desktop','复制安装的提示词','','primary')}${small('prompts:database','复制连接数据库的提示词')}${small('sources','返回')}</div>`

export const promptList=(open='')=>`<p>不知道怎么配置，或者做到一半卡住了，就在下面找一条差不多的，点「复制提示词」，发给你平时用的 AI。提示词里有【】的地方，要换成你自己的情况，不知道怎么填就写「不知道」。</p>
  <p>ChatGPT、Claude、Kimi、DeepSeek、豆包都可以，它们会告诉你下一步点哪里。如果你在用 Claude Code、Codex 或者 Cursor，它们能直接在电脑上操作，装软件和改代码可以交给它们做。</p>
  <p class="warnline">密码、API Key 和数据库连接串不要发给 AI。需要填的时候，自己填到对应的网页里。</p>
  <div class="promptlist">${prompts.map(p=>`<details ${p.id===open?'open':''} id="prompt-${p.id}"><summary><b>${esc(p.name)}</b><small>${esc(p.when)}</small></summary>
    <div class="actions">${btn('copy:'+p.id,'复制提示词','','small primary')}</div><pre tabindex="0">${esc(p.text)}</pre></details>`).join('')}</div>`

export const apiSteps=()=>`<div class="guideSteps">
${step('1','先拿到 API Key','看小红书和公众号，去 '+link('https://www.tikhub.io/','TikHub')+' 注册；看 X，去 '+link('https://www.twittrapi.com/','TwittrAPI')+' 或者 '+link('https://www.xpoz.ai/','XPOZ')+' 注册。注册好以后在它们的后台创建一个 API Key，先复制下来，等一下要用。')}
${step('2','在网页上建活动','点「创建我的 Campaign」，填上活动名称，数据来源选「用自己的电脑采集」，勾选要看的平台。第一次把「整个活动最多查询几次？」填 1，其他的先不用管。建好以后点「添加第一篇帖子」，粘贴原帖的完整链接。',hosted?'':small('create:api','建一个活动','add'))}
${step('3','下载采集计划','加好帖子以后，点「下载采集计划」，会得到一个叫 plan.json 的文件。里面写着要查哪些帖子、多久查一次，助手要靠它干活。')}
${step('4','安装并打开助手','先安装 '+link('https://www.python.org/downloads/','Python')+'，要 3.10 或者更新的版本。再下载电脑助手，把压缩包完整解压。Windows 双击里面的 launch.pyw；Mac 在 launch.pyw 上点右键，选「打开方式 → Python Launcher」。看到一个写着「采集助手」的窗口，就是装好了。',assistantLink)}
${step('5','先查一轮','在助手里点「选择 JSON 文件…」，选刚才的 plan.json，再把 API Key 粘贴到对应的框里。存储位置不用改。然后点「采集一轮」，它会先告诉你要查几次，确认以后才开始。')}
${step('6','把结果导回网页','查完点「打开最新结果文件夹」，里面有一个 CSV 文件。回到网页上刚才那个活动，点「导入 CSV」，选这个文件，再点「校验并导入」，就能看到数据了。')}
${step('7','没问题再定时查','对一下原帖的数字，再看看数据服务扣了多少钱。都对的话，在网页里把查询次数改大，重新下载一次采集计划给助手，再开始定时采集。')}
${hint('定时采集的时候，助手的窗口要一直开着，电脑不能睡眠。每次查完都要重新导一次结果，重复的会自动跳过。想停下来，要在助手里点「暂停」，只关网页是停不掉的。')}</div>`

export function more(){
  if(!hosted)return setupGuide()
  return `${webSteps()}
    <h3>每个平台能查到什么</h3>${sources()}
    <h3>还可以自动做的事</h3>
    <p>建活动的时候，在「额外采集」里勾选，不勾就不查。每一项都会增加查询次数，开始之前页面会告诉你每轮最多查几次。</p>
    <ul class="plain">
      <li><b>评论原文</b>：可以往后翻 1 到 10 页。没有新评论就提前停下，省一点次数。评论特别多的帖子，还是可能看不全。</li>
      <li><b>大 V 动态</b>：检查谁转发、引用了 X 上的帖子，粉丝满 10 万的会出现在首页的监测提醒里。</li>
      <li><b>按关键词找新帖</b>：每隔几小时搜一次最近 7 天的公开帖子，找到的列在「自来水」里。确定是自发的就点「认领自来水」，说不准就点「只跟踪」，点了才开始查。也可以设一个数量，让它自动加入，类型先记成待确认。</li>
      <li><b>转化数据</b>：在「管理本期」里开启自动接入，产品后台就能每小时把申请量、注册量发过来。</li></ul>
    <h3>用表格导入</h3><p>不想自动查的话，也可以自己填表格导进来，不花钱。</p>
    <div class="actions flow">${small('tableguide','怎么导入表格')}${small('aihelp','怎么用 AI 整理评论')}${small('prompts','提示词清单')}</div>`
}
export function aiHelp(){
  return `<p>「评论反馈」这一页，网站已经按关键词把评论分成了正向、中性和负向，不用 AI 也能看。如果评论有几十上百条，一条一条看太慢，可以让 AI 先写一份总结，你再来改。</p>
  <p>这个功能要在团队网站里用，公开的体验站不能填密钥。</p>
  ${step('1','先把评论原文查回来','建活动的时候，在「额外采集」里勾上「评论原文」。只有评论数的话，AI 不知道大家说了什么，没法总结。')}
  ${step('2','填一个 AI 的 API Key','管理员到「团队 → 密钥设置」里填。'+Object.values(aiServices).map(x=>x.name).join('、')+'都可以，平时用哪家就填哪家，填一家就够。费用由这家公司收。')}
  ${step('3','看一遍要发出去的评论','打开「传播复盘 → 评论反馈」，点「用 AI 整理评论」，选好用哪家。页面会把准备发给 AI 的评论列出来，最多 60 条。看一下里面有没有手机号、名字这类个人信息，有的话就取消。没问题再勾选确认，点「发送并生成草稿」。')}
  ${step('4','改成自己的结论','AI 写的每一条后面都会带上用户的原话，对照着看它有没有理解错。确认以后，把有用的内容复制到「复盘报告」里的「编辑复盘结论」。')}`
}
export function nextAction(c){
  if(c.source==='mock')return ''
  if(c.source==='api'&&hosted)return cloudStatus(c)
  const api=c.source==='api',n=c.posts.length
  if(!api)return n?'':`<section class="routehelp"><b>导入第一张表</b>${hint('先下载中文模板，按北京时间填写。用 Excel 另存为「CSV UTF-8」，再点「选择表格」。')}<div class="actions flow">${small('sheet','下载中文模板','download')}${small('import','选择表格','source','primary')}</div></section>`
  const actions=n?btn('plan','下载采集计划','download','small primary',c.state==='active'?'':'disabled')+assistantLink:small('add','添加第一篇帖子','add','primary')
  const jobs=c.posts.length+(c.features?.includes('comments')?n:0)+c.posts.filter(p=>p.platform==='小红书'&&c.features?.includes('readings')).length+
    new Set(c.posts.filter(p=>p.kind==='official'&&p.platform!=='公众号'&&c.features?.includes('followers')).map(p=>p.platform+'|'+(p.userId||p.account).toLowerCase())).size
  const summary=[c.posts.some(p=>p.platform==='X')?c.xProvider==='xpoz'?'XPOZ':'TwittrAPI':'',c.posts.some(p=>p.platform!=='X')?'TikHub':''].filter(Boolean).join('、')
  return `<section class="routehelp"><b>${n?'已登记 '+n+' 篇 · 每轮最多 '+jobs+' 次请求':'添加要跟踪的帖子'}</b>
    ${hint(n?'下载采集计划，用电脑助手打开，填上 '+summary+' 的密钥。采完一轮，回这里导入 CSV。下载计划不收费。':'添加公开原帖链接后，下载采集计划，交给电脑助手定时查询。')}
    <div class="actions flow">${actions}${small('sources','查看步骤')}</div></section>`
}
export const apiFields=c=>`<section class="routehelp" id="apiFields" hidden>
  <b>要采集的平台</b>
  <div class="checks">${['小红书','公众号','X'].map(pl=>`<label><input type="checkbox" name="apiPlatform" value="${pl}" ${c.platforms.includes(pl)?'checked':''}>${pl}</label>`).join('')}</div>
  <div id="cnPick">小红书和公众号都用 TikHub，能查到哪些数据取决于你开通的权限。</div>
  <div id="xPick"><label class="field">X 的数据服务（只需一个）<select name="vendor"><option value="twittrapi">TwittrAPI · 浏览</option><option value="xpoz" ${c.xProvider==='xpoz'?'selected':''}>XPOZ · 曝光，需 Live 权限</option></select></label></div>
  <b>额外采集（选填）</b>
  ${[['comments',hosted?'评论原文':'评论原文（电脑助手只取第一页）'],['readings','小红书阅读量（需要蒲公英权限）'],['followers','官号涨粉（X / 小红书）'],
    ...hosted?[['mentions','大 V 动态（自动检查谁转发、引用了 X 帖子，只记录粉丝 10 万以上的账号）'],['discover','按关键词找新帖']]:[]].map(([k,t])=>`<label class="check"><input type="checkbox" name="features" value="${k}" ${c.features?.includes(k)?'checked':''}>${t}</label>`).join('')}
  ${hosted?`<div id="searchPick"><label class="field">关键词（最多 5 个，用逗号分开）<input name="searchWords" maxlength="300" placeholder="例如，产品名，活动话题" value="${esc(c.searchWords||c.keywords||'')}"></label>
    <div class="fields"><label class="field">每隔几小时找一次？<input type="number" name="searchHours" min="1" max="168" step="1" value="${c.searchHours??6}"></label>
    <label class="field">最多自动加入几篇？<input type="number" name="searchAdd" min="0" max="100" step="1" value="${c.searchAdd??0}"></label></div>
    ${hint('填 0 就是只列出来，由你决定跟踪哪篇。自动加入的帖子，标题或正文开头要包含关键词。每个平台、每个关键词找一次算 1 次查询。')}</div>
  <label class="field" id="pagePick">评论和大 V 动态，每轮最多翻几页？<input type="number" name="commentPages" min="1" max="10" step="1" value="${c.commentPages??3}"></label>`:''}
  <label class="field">整个活动最多查询几次？<input type="number" name="apiCap" min="1" max="1000000" step="1" value="${esc(c.source==='api'?c.maxCalls:hosted?1:20)}"></label>
  ${hint((hosted?'第一次建议上限填 1，只查一篇帖子的基础数据。':'不勾选时只查帖子的基础数据。')+'每查一篇帖子的基础数据算 1 次，评论、转发和搜索另计，每翻一页算 1 次。实际费用以服务商账单为准。')}
</section>`
