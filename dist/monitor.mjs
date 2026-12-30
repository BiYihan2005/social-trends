import {hosted,account,cloudBar} from './cloud.mjs'
import {nextAction,byline} from './guide.mjs'
import {bucket,clock,status,latest,last,metrics,kinds,windowEnd,fmt,money,costs,spend,label,sum,cohort,iso,ranking} from './core.mjs'
import {btn,small,esc as h,select,hint,icon,empty,table,badge,box,actionIcon} from './ui.mjs'
import {cloudMode,flags,stateBadge,tasks,postView,effects,reportView,discussion,overview} from './views.mjs'
import {plot,fanPlot,plotStyle,bindPlots} from './plot.mjs'
import {lanes,facts,fanRange} from './channels.mjs'

export {bindPlots}
export const bj=t=>t==null?'—':iso(t+28800000).slice(5,16).replace('-','/').replace('T',' ')
const latestTime=ps=>Math.max(0,...ps.map(p=>latest(p)?.t||0))||null
const rawTime=t=>t==null?'—':iso(t+28800000).slice(0,16).replace('T',' ')
const platforms=c=>[...new Set(['X','公众号','小红书',...c.platforms])].filter(p=>c.platforms.includes(p))
const postsByTime=c=>[...c.posts].sort((a,b)=>(b.published??-1)-(a.published??-1)||a.registered-b.registered||a.id.localeCompare(b.id))
const channelTag=k=>`<span class="channel ch${['X','公众号','小红书','微博'].indexOf(k)}">${h(k)}</span>`
const button=(a,t,sel=false)=>small(a,t,'',sel?'on':'')
const amount=(k,n,note='')=>`<div class="amount"><small>${h(k)}</small><strong>${h(n)}</strong>${note?`<small>${h(note)}</small>`:''}</div>`
const rate=n=>n==null?'—':fmt(n)+'%'
const modes=(c,s)=>`<div class="picks">${button('mode:total','累计',s.mode==='total')}${button('mode:delta','每 '+c.intervalMinutes+' 分钟新增',s.mode==='delta')}</div>`
function platformBar(c,s,all=true){
  return `<div class="picks">${all?button('all','全部',s.all):''}${platforms(c).map(k=>button('platform:'+c.platforms.indexOf(k),k,(!all||!s.all)&&s.platform===k)).join('')}</div>`
}
function wave(){
  // Procedural line field. No remote assets, fonts or embedded data.
  const paths=Array.from({length:48},(_,i)=>{
    const x=i/47
    return `<path d="M-15 ${128+18*x} Q84 ${170-92*x} 175 ${92-55*x} C260 ${21-69*x} 344 ${164+30*x} 430 ${94-64*x} Q504 ${22-22*x} 600 ${54+83*x}"/>`
  }).join('')
  return `<svg class="wave" aria-hidden="true" viewBox="0 0 580 180" preserveAspectRatio="none"><defs><linearGradient id="ocean"><stop stop-color="#89bcff" stop-opacity="0"/><stop offset=".38" stop-color="#658fed"/><stop offset=".82" stop-color="#73e5e0"/><stop offset="1" stop-color="#74a5ff"/></linearGradient></defs><g fill="none" stroke="url(#ocean)" stroke-width=".8" opacity=".74">${paths}</g></svg>`
}
function home(c,s,all){
  const platform=s.platform
  const ps=c.posts.filter(p=>p.platform===platform)
  const current=cohort(c,ps)
  const fs=current.filter(p=>p.samples.length).map(p=>facts(c,p))
  const reachLabel=fs.find(f=>f.reach!=null)?.reachLabel||facts(c,{platform,samples:[]}).reachLabel
  const scope=fs.filter(f=>f.reachLabel===reachLabel&&f.reach!=null)
  const paired=scope.filter(f=>f.total>0&&f.reach>0)
  const spreadLabel=fs.find(f=>f.spread!=null)?.spreadLabel||facts(c,{platform,samples:[]}).spreadLabel
  const paid=paired.length?1000*sum(paired.map(f=>f.total))/sum(paired.map(f=>f.reach)):null
  const {known,missing}=costs(c)
  const topicOptions=Object.fromEntries(all.map(item=>[item.id,item.name+(item.source==='mock'?' · Demo Data':'')]))
  const counts=platforms(c).map(k=>`<span>${h(k)} <b>${c.posts.filter(p=>p.platform===k&&p.published!=null&&p.published<=clock(c)).length}</b></span>`).join('')
  const reach=sum(scope.map(f=>f.reach))
  const fallback=fs.every(f=>f.reach==null)&&fs.some(f=>f.likes!=null)
  return `<section class="leadboard">${wave()}<div class="leadtitle"><h1>宣发总览</h1>${select('campaign',topicOptions,c.id,'aria-label="切换宣发主题"')}</div>
    <div class="bigvalue">${fmt(fallback?sum(fs.map(f=>f.likes).filter(Number.isFinite)):reach)}<span>${h(platform)} · ${fallback?'点赞':h(reachLabel)}</span></div>
    <div class="picks">${platforms(c).map(k=>button('platform:'+c.platforms.indexOf(k),k,k===platform)).join('')}<small>本期覆盖 ${fallback?fs.filter(f=>f.likes!=null).length:scope.length}/${ps.length} 帖</small></div>
    <div class="leadstats">${amount('总'+spreadLabel,fmt(sum(fs.filter(f=>f.spreadLabel===spreadLabel).map(f=>f.spread).filter(Number.isFinite))),platform+' · 当期')}
    ${amount('总成本',money(known),missing?'全主题 · '+missing+' 帖待核':'全主题')}
    ${amount('总 CPM',money(paid),platform+' · '+paired.length+' 帖配对')}<div class="amount counts"><small>已发布帖子</small><div>${counts}</div></div></div></section>
    ${cloudBar()}
    <div class="sectionline topichead"><h2>宣发主题</h2><div class="actions flow">${btn('enter','体验示例 Campaign','play')}${btn('create','创建我的 Campaign','add','primary')}</div></div>
    <div class="topics">${all.map(item=>{
      const ended=status(item)==='ended'||item.posts.length>0&&item.posts.every(p=>windowEnd(item,p)<clock(item))
      const title=cloudMode(item)&&!item.cloud?'未启动':ended?'已结束':item.state==='paused'?'已暂停':
        cloudMode(item)?status(item)==='waiting'?'待开始':item.cloud.nextAt==null?'暂无待采任务':'进行中':item.posts.some(p=>p.samples.length||p.published!=null&&p.published<=clock(item))?'进行中':'待发布'
      const time=item.cloud?.lastAt??latestTime(item.posts)
      return `<button class="topiccard ${item===c?'chosen':''}" data-act="open:${item.id}"><span class="crest">${icon(ended?'posts':'chart',23)}</span><span class="topicname"><b>${h(item.name)}</b>${flags(item)}<small>${time?'最后更新 '+bj(time):'等待第一笔观测'} · ${item.posts.length} 篇帖子</small></span>${badge(title,title==='进行中'?'good':'')}${icon('down')}</button>`
    }).join('')}
    <button class="topiccard past" data-act="recap"><span class="crest">${icon('posts',23)}</span><span class="topicname"><b>${h(c.name)} · 历史复盘</b><small>平台分析、投放效果、评论与结案报告</small></span>${icon('down')}</button></div>
    ${hint('按平台切换本期数据，曝光、阅读、浏览各自统计。总成本覆盖全主题，CPM 只使用所选平台费用与触达均为正的配对帖子。')}`
}
const refresh=c=>cloudMode(c)?account.ready?small('sync','同步','sync'):'':c.source==='mock'?btn('refresh','模拟刷新','sync','small',status(c)==='active'?'':'disabled'):small('import','导入 CSV','source')
function header(c,s){
  const canAdd=s.page!=='manage'&&c.state==='active'&&status(c)!=='ended'&&
    !(s.page==='trends'&&c.source==='api'&&!c.posts.length)
  return `<div class="sectionline">${btn('backhome','返回宣发总览','','link')}<div class="actions flow">${flags(c)}${stateBadge(c)}</div></div>
  <div class="sectionline inside"><h1>${h(c.name)}</h1><div class="actions flow">${s.page==='manage'?small('list','切换主题'):refresh(c)+small('manage','管理本期')}${canAdd?small('add','添加帖子','add','primary'):''}</div></div>
  <div class="sectionline subnav"><div class="picks">${button('topicpage','帖子趋势',['trends','detail'].includes(s.page))}${button('fans','官号涨粉',s.page==='fans')}</div>${small('recap','传播复盘','posts',s.page==='recap'?'on':'')}</div>`
}
function notice(c,p){
  if(cloudMode(c)&&!c.cloud)return '尚未启动采集'
  if(p.error)return p.error+' · 保留上次成功数据'
  if(status(c)==='ended'||clock(c)>windowEnd(c,p))return '已结束跟踪'
  if(c.state==='paused')return '已暂停'
  if(!p.published)return '发布时间待确认，暂按登记时间起算'
  if(p.published>clock(c))return '等待发布'
  return ''
}
function trends(c,s){
  const ps=postsByTime(c).filter(p=>s.all||p.platform===s.platform)
  return `<div class="sectionline selectors">${platformBar(c,s)}${modes(c,s)}</div>
    ${hint(s.mode==='total'?'虚线连接两次记录，中间的变化未知。':'按单帖相邻有效采样计算新增，断采、回调和口径变更留空。')}
    <div class="postgrid">${ps.map(p=>{
      const f=facts(c,p),wait=notice(c,p)
      return `<article class="postcard" tabindex="0" data-id="${p.id}"><div class="sectionline"><b>${h(p.account||'博主待确认')}</b>${channelTag(p.platform)}</div>
        <h3>${h(label(p))}</h3><div class="sectionline postdate"><small>${bj(p.published)} 发布</small>
        ${p.platform==='公众号'&&s.mode==='total'?`<strong>分享率 ${rate(f.rate)}</strong>`:''}</div>
        ${plot(c,p,s.mode,true)}
        <div class="sectionline footnote"><small>${h(wait||'更新 '+bj(f.at||f.readAt))}</small>${btn('post:'+p.id,'查看单帖','','link')}</div></article>`
    }).join('')||empty(c.posts.length?'这个平台暂时没有帖子。':c.source==='mock'?'点「添加帖子」登记第一篇模拟原帖。':cloudMode(c)?'添加原帖并确认开始采集后，趋势图会随观测结果更新。':'导入后，每篇帖子会在这里显示一张趋势图。')}</div>`
}
function priority(f){return f.tone==='负向'||f.irony||f.topics.includes('隐私')?2:1}
function comments(p){
  const notes=p.feedback,active=notes.filter(f=>f.flag&&!f.done).sort((a,b)=>priority(b)-priority(a)||b.t-a.t)
  const tones=['正向','负向','中性'],classified=notes.filter(f=>tones.includes(f.tone))
  const count=facts({start:0,end:Infinity},p).comments
  const note=!notes.length?(count===0?'最新公开评论数为 0。':'暂未取得评论原文。'):count==null||count>notes.length?'只展示已取得的留言样本，不能外推至全部评论。':'以下仅为收录样本。'
  return box('评论态度',hint(note)+(notes.length?`<div class="moods">${tones.map((tone,i)=>{
    const n=classified.filter(f=>f.tone===tone).length
    return amount(['正面','负面','中性'][i],classified.length?rate(100*n/classified.length):'—',n+' 条')
  }).join('')}</div><h2>需要人工回复</h2>
  ${active.map(f=>{
    const why=f.irony?'语义与表面态度可能不一致，先核对原话。':f.topics.includes('隐私')?'涉及隐私或权限范围，需核对产品承诺。':f.tone==='负向'?'反馈使用障碍，需确认复现条件。':'用户提出具体问题，需确认答复。'
    return `<div class="reply"><div class="sectionline"><div class="actions">${badge(priority(f)===2?'优先回复':'待回复','warm')}${f.irony?badge('疑似反讽','warm'):''}</div><small>${bj(f.t)} · ${fmt(f.likes)} 赞</small></div>
    <p>${h(f.text)}</p><div class="sectionline"><span><b>原因　</b>${why}</span><div class="actions">${small('review:'+f.id,'复核')}${small('done:'+f.id,'已处理')}</div></div></div>`
  }).join('')||hint('目前没有标记为待回复的留言。')}${small('postcomments:'+p.id,'查看全部评论')}`:''),
  `<small>已分类 ${classified.length} 条 · 已复核 ${notes.filter(f=>f.reviewed).length} 条</small>`)
}
function single(c,s){
  const ps=postsByTime(c),index=ps.findIndex(p=>p.id===s.post),p=ps[index]
  if(!p)return trends(c,s)
  const f=facts(c,p),menu=Object.fromEntries(ps.map((row,i)=>[row.id,`${i+1} · ${row.platform} · ${row.account||'博主待确认'} · ${label(row)}`]))
  const jump=(i,l)=>btn('post:'+ps[i]?.id,l,'','link',ps[i]?'':'disabled')
  const reading=p.platform==='小红书'&&f.reachLabel==='阅读'?(f.readAt?'阅读量单独采样，'+bj(f.readAt)+' 查询。'+(f.at>f.readAt?'互动较新，阅读可能存在延迟。':''):'暂未取得阅读量。分享、点赞单独更新。'):''
  const slots=[['合作费',money(f.fee)],p.platform==='公众号'?['分享率',rate(f.rate)]:['投流费',money(f.boost)],['CPM',money(f.cpm)],[f.reachLabel,fmt(f.reach)],[f.spreadLabel,fmt(f.spread)],['点赞',fmt(f.likes)],[f.extraLabel,fmt(f.extra)],['评论',fmt(f.comments)]]
  return `<div class="navigatePost" ${ps.length===1?'hidden':''}>${jump(index-1,'上一帖')}${select('singlePost',menu,p.id,'aria-label="切换帖子"')}${jump(index+1,'下一帖')}</div>
  <article class="box single"><div class="sectionline"><div class="actions">${channelTag(p.platform)}<b>${h(p.account||'博主待确认')}</b></div>${c.source==='mock'?btn('link:'+p.id,'原帖 · 模拟','','link'):`<a href="${h(p.url)}" target="_blank" rel="noopener noreferrer">原帖</a>`}</div>
  <h1>${h(label(p))}</h1><small>${bj(p.published)} 发布　${bj(f.at||f.readAt)} 更新　${h(kinds[p.kind])}　${h(p.deal)}</small>
  ${notice(c,p)?`<div class="notice">${h(notice(c,p))}</div>`:''}
  <div class="postfacts">${slots.map(a=>amount(...a)).join('')}</div>${reading?hint(reading):''}</article>
  ${box('传播趋势',plot(c,p,s.mode)+`<div class="sectionline footnote"><small>北京时间 · ${c.intervalMinutes} 分钟采样 · 截止 ${bj(windowEnd(c,p))}</small>${small('samples:'+p.id,'原始采样')}</div>`,modes(c,s))}
  ${comments(p)}`
}
function fansPage(c,s){
  const eligible=platforms(c).filter(pl=>['X','小红书'].includes(pl)||c.posts.some(p=>p.platform===pl&&p.samples.some(v=>v.followers!=null)))
  const name=eligible.includes(s.fan)?s.fan:eligible[0]
  const rows=fanRange(c,name)
  return `<div class="picks selectors">${eligible.map(k=>button('fan:'+c.platforms.indexOf(k),k,name===k)).join('')}</div>
    ${rows.map(g=>box(g.account+' · '+name,`<div class="fanwindow">观测窗口　<b>${bj(g.start)} 至 ${bj(g.end)}</b></div>
    ${hint('从本平台首帖发布，到末帖发布后 '+c.windowHours+' 小时，并与活动监测窗口取交集。')}
    <div class="postfacts fans">${amount('首次记录',fmt(g.first))}${amount('最新记录',fmt(g.last))}${amount('实测净增',fmt(g.change))}</div>
    ${hint('实际记录 '+bj(g.data[0]?.t)+' 至 '+bj(last(g.data)?.t))}
    ${g.data.length>1&&g.first!=null?fanPlot(g.data.map(v=>({t:v.t,n:v.n==null?null:v.n-g.first}))):empty('需要至少两次有效观测才计算净增。')}
    ${hint('以窗口内首笔观测为基准。粉丝变化可能来自多个渠道，不能直接归因给本期。')}`)).join('')||empty(cloudMode(c)?'编辑主题时勾选官号涨粉，并登记带发布时间的 X 或小红书官方原帖。':'登记带发布时间的官方原帖后，导入带 followers 的观测。')}`
}
function management(c,s){
  const cloud=cloudMode(c),ended=status(c)==='ended'
  const edit=cloud&&(c.posts.length||ended)?'':small('config','编辑主题','settings')
  const schedule=cloud?'计划每 '+c.intervalMinutes+' 分钟检查一次，每帖自发布起最多跟踪 '+c.windowHours+' 小时。保存前请核对采集范围与调用上限。':
    '每 '+c.intervalMinutes+' 分钟更新一轮，单帖自发布起最多跟踪 '+c.windowHours+' 小时。'+(c.source==='mock'?'当前为模拟时钟，按刷新推进。':c.source==='api'?'本地计划需单独启动。':'CSV 仅手动更新。')
  return `<div class="sectionline selectors"><h2>管理本期</h2>${edit}</div>
  <div class="management">${box('添加帖子',c.state!=='active'||status(c)==='ended'?hint(cloud?ended?'本期已结束，可查看已有结果并导出复盘。':'本期已暂停，请恢复后再添加帖子。':'本期已停止监测，已登记的费用和时间仍可修改。'):`<form id="inlinePost"><label class="field">原帖链接<input type="url" name="quick" required placeholder="粘贴公众号、小红书或 X 原帖链接" maxlength="2048"></label>
  <div class="fields"><label class="field">博主合作费<input type="number" name="fee" min="0" step="0.01" placeholder="选填，元"></label><label class="field">投流费<input type="number" name="boost" min="0" step="0.01" placeholder="选填，元"></label></div>
  <div id="quickSum" class="hint">本帖合计　—</div><button type="submit" class="primary">确认平台与发布时间</button></form>`+hint(schedule))}
  ${box('本期帖子 · '+c.posts.length,`<div class="managed">${postsByTime(c).map(p=>`<button data-act="${cloud&&ended?'post':'editpost'}:${p.id}">${channelTag(p.platform)}<span>${h(p.account||label(p))}<small>${h(kinds[p.kind])} · 截止 ${bj(windowEnd(c,p))}</small></span><b>${money(spend(p))}</b></button>`).join('')||empty('暂无帖子')}</div>`,'')}</div>
  ${tasks(c,s)}`
}
function insight(c,s){
  const pl=s.platform,ps=cohort(c,c.posts.filter(p=>p.platform===pl)),fs=ps.map(p=>({p,...facts(c,p)}))
  const isX=pl==='X',wx=pl==='公众号',red=pl==='小红书'
  const total=arr=>sum(arr.filter(Number.isFinite))
  let title='平台指标',body=''
  if(isX){
    title='官方首发与讨论'
    body=table(['官方原帖',fs.find(f=>f.reach!=null)?.reachLabel||'触达','转发','引用','评论','书签'],fs.filter(r=>r.p.kind==='official').map(r=>[btn('post:'+r.p.id,label(r.p),'','link postlink'),fmt(r.reach),fmt(latest(r.p)?.reposts),fmt(latest(r.p)?.quotes),fmt(r.comments),fmt(r.extra)]))+hint('只在转发、引用两项都可用时显示合计。计数不能还原传播关系。')
  }else if(wx){
    title='合作账号 · 每千次阅读带来的分享'
    const pairs=new Map()
    for(const f of fs.filter(f=>['paid','partner'].includes(f.p.kind)&&f.p.account&&f.rate!=null)){
      const x=pairs.get(f.p.account)||{n:0,r:0,s:0};x.n++;x.r+=f.reach;x.s+=f.spread;pairs.set(f.p.account,x)
    }
    body=table(['博主','文章','阅读','分享','千次阅读分享'],[...pairs].sort((a,b)=>b[1].s/b[1].r-a[1].s/a[1].r).map(([k,x])=>[h(k),x.n,fmt(x.r),fmt(x.s),fmt(1000*x.s/x.r)]))+hint('只取分享和阅读同时有效的文章，先按账号分别求和，再相除。')
  }else if(red){
    title='收藏与点赞 · 同一批笔记'
    const sub=fs.filter(f=>f.likes!=null&&f.extra!=null)
    const saved=total(sub.map(f=>f.extra)),likes=total(sub.map(f=>f.likes))
    body=`<div class="numbers">${amount('可比笔记',sub.length+'/'+fs.length)}${amount('收藏',fmt(saved))}${amount('点赞',fmt(likes))}${amount('收藏 / 点赞',likes?rate(saved/likes*100):'—')}</div>`
  }
  const feedback=ps.flatMap(p=>p.feedback),categories=pl==='微博'?['对比','效果','速度']:['提问','试用','价格','隐私']
  const patterns={'对比':/对比|相比/,'效果':/效果|准/,'速度':/快|慢|速度/,'提问':/吗|？|[?]/,'试用':/试用|体验|试了/,'价格':/价|收费|免费|套餐/,'隐私':/隐私|安全|本地/}
  return box(title,body+`<div class="actions flow topiccounts">${categories.map(k=>button('interest:'+k,k+' '+feedback.filter(f=>patterns[k].test(f.text)).length)).join('')}${small('pending','待回复 '+feedback.filter(f=>f.flag&&!f.done).length)}</div>`+hint('讨论数取自实际收录的评论样本，可重复命中。'))
}
function recap(c,s){
  const menu=['平台分析','帖子明细','评论反馈','投放效果','复盘报告']
  const view=[()=>insight(c,s)+overview(c,s),()=>postView(c,s),()=>discussion(c,s),()=>effects(c,s),()=>reportView(c)]
  return `<div class="sectionline selectors"><div class="picks">${menu.map((k,i)=>button('tab:'+i,k,s.tab===i)).join('')}</div></div>
  ${s.tab===4?'':platformBar(c,s,false)}
  ${s.tab===1||s.tab===2?`<input aria-label="搜索" type="search" id="findRows" placeholder="搜索博主、标题或评论">`:''}
  <div class="stack">${view[s.tab]()}</div>`
}
export function renderMonitor(c,s,all){
  const newest=latestTime(c.posts.filter(p=>s.page==='detail'?p.id===s.post:['home','recap'].includes(s.page)&&s.tab!==4||s.page==='trends'&&!s.all?p.platform===s.platform:true))
  const screen={trends,detail:single,fans:fansPage,manage:management,recap}
  const showNext=s.page==='trends'&&status(c)!=='ended'&&(status(c)!=='paused'||cloudMode(c))
  return `<style>${plotStyle}</style><div class="monitor"><header><button class="wordmark ghost" data-act="backhome"><img src="${new URL('./mark.svg',import.meta.url).href}" alt="">Social Trends</button>
    <div class="cluster"><small>最近更新 ${bj(newest)}</small>${hosted?small('cloud',account.ready?'密钥设置':'登录','','link'):actionIcon('save','本地工作区','vault')}${small('help','新手指南','help','link')}</div></header>
    <main>${s.page==='home'?home(c,s,all):header(c,s)+`<div class="flowpage">${showNext?nextAction(c):''}${screen[s.page](c,s)}</div>`}</main>
    <footer><div class="actions flow">${byline}${btn('sources','数据接入','','link')}${btn('save','工作区','','link')}${c.demo?btn('reset','重置示例','','link'):''}</div><span>${c.source==='mock'?'Demo Data · 全部为虚构模拟数据 · ':''}趋势时间为北京时间，表单和导出用 UTC</span></footer></div>`
}
