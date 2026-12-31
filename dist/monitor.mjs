import {hosted,account,cloudBar,visibility,readOnly} from './cloud.mjs'
import {nextAction,byline} from './guide.mjs'
import {discovers,bucket,clock,status,latest,last,metrics,kinds,windowEnd,fmt,money,costs,spend,label,sum,cohort,iso,ranking} from './core.mjs'
import {btn,small,esc as h,select,hint,icon,empty,table,badge,box,actionIcon} from './ui.mjs'
import {cloudMode,flags,stateBadge,tasks,postView,effects,reportView,discussion,overview} from './views.mjs'
import {signals,bj} from './signals.mjs'
import {channelTag,channelClass,signalBoard,signalBanner,signalTags,mentionBox} from './alerts.mjs'
import {conversionPage,conversionBox} from './conversion.mjs'
import {foundBox} from './discover.mjs'
import {plot,fanPlot,plotStyle,bindPlots} from './plot.mjs'
import {lanes,facts,fanRange} from './channels.mjs'

export {bindPlots,bj}
const latestTime=ps=>Math.max(0,...ps.map(p=>latest(p)?.t||0))||null
const rawTime=t=>t==null?'—':iso(t+28800000).slice(0,16).replace('T',' ')
const platforms=c=>[...new Set(['X','公众号','小红书',...c.platforms])].filter(p=>c.platforms.includes(p))
const postsByTime=c=>[...c.posts].sort((a,b)=>(b.published??-1)-(a.published??-1)||a.registered-b.registered||a.id.localeCompare(b.id))
const button=(a,t,sel=false,symbol='')=>btn(a,t,symbol,'small'+(sel?' on':''),`aria-pressed="${sel}"`)
const platformButton=(c,k,sel)=>button('platform:'+c.platforms.indexOf(k),k,sel).replace('class="small','class="small '+channelClass(k))
const amount=(k,n,note='')=>`<div class="amount"><small>${h(k)}</small><strong>${h(n)}</strong>${note?`<small>${h(note)}</small>`:''}</div>`
const rate=n=>n==null?'—':fmt(n)+'%'
const modes=(c,s)=>`<div class="seg">${button('mode:total','累计',s.mode==='total')}${button('mode:delta','每 '+c.intervalMinutes+' 分钟新增',s.mode==='delta')}</div>`
function platformBar(c,s,all=true){
  return `<div class="picks">${all?button('all','全部',s.all):''}${platforms(c).map(k=>platformButton(c,k,(!all||!s.all)&&s.platform===k)).join('')}</div>`
}
// Every line is one post, counted from the moment it went out, on one linear scale.
function burst(c,ps,label){
  const rows=ps.map(p=>{
    const points=(lanes(c,p).find(l=>l.label===label)?.points??[]).filter(v=>v.n!=null)
    const from=p.published??points[0]?.t
    return {p,points:points.map(v=>({x:Math.max(0,v.t-from),n:v.n}))}
  }).filter(r=>r.points.length>1).sort((a,b)=>last(b.points).n-last(a.points).n)
  if(!rows.length)return ''
  const wide=Math.max(1,...rows.map(r=>last(r.points).x)),high=Math.max(1,last(rows[0].points).n)
  const x=v=>+(100*v/wide).toFixed(2),y=n=>+(100-92*n/high).toFixed(2)
  const line=r=>r.points.map((v,i)=>(i?'L':'M')+x(v.x)+' '+y(v.n)).join('')
  const top=rows[0]
  return `<div class="burst"><div class="burstplot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="burstline"><stop stop-color="#7aa2ff" stop-opacity=".25"/><stop offset=".55" stop-color="#8fb4ff"/><stop offset="1" stop-color="#8ff5d8"/></linearGradient>
    <linearGradient id="burstfill" x2="0" y2="1"><stop stop-color="#7ce9d0" stop-opacity=".34"/><stop offset="1" stop-color="#6d8dff" stop-opacity="0"/></linearGradient></defs>
    <path d="M0 100L${line(top).slice(1)}L${x(last(top.points).x)} 100Z" fill="url(#burstfill)"/>
    ${[...rows].reverse().map(r=>`<path d="${line(r)}" fill="none" stroke="url(#burstline)" stroke-width="${r===top?3:1.6}" opacity="${r===top?1:.62}" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`).join('')}</svg>
    ${rows.map((r,i)=>{
      const end=last(r.points),name=(r.p.account||'博主待确认')+' '+fmt(end.n)
      return `<button type="button" class="spot ${i?'':'top'} ${x(end.x)<45?'left':''}" data-act="post:${r.p.id}" style="left:${x(end.x)}%;top:${y(end.n)}%" aria-label="${h(name+' 次'+label+'，查看帖子')}"><span>${h(r.p.account||'博主待确认')} <b>${fmt(end.n)}</b></span></button>`
    }).join('')}</div><small>每条线是一篇帖子的${h(label)}，从发布那一刻画起。点圆点可以打开帖子。</small></div>`
}
// How far the monitoring window has run.
const ring=(c,ended,symbol)=>`<span class="crest" style="--done:${ended?100:Math.max(2,Math.min(100,100*(clock(c)-c.start)/(c.end-c.start||1))).toFixed(1)}%">${icon(symbol,21)}</span>`
// One platform's figures for the current period. Reach keeps the name the platform gives it.
function tally(c,platform){
  const ps=c.posts.filter(p=>p.platform===platform),none=facts(c,{platform,samples:[]}),finite=Number.isFinite
  const fs=cohort(c,ps).filter(p=>p.samples.length).map(p=>({...facts(c,p),p}))
  const reachLabel=fs.find(f=>f.reach!=null)?.reachLabel||none.reachLabel
  const spreadLabel=fs.find(f=>f.spread!=null)?.spreadLabel||none.spreadLabel
  const scope=fs.filter(f=>f.reachLabel===reachLabel&&f.reach!=null),paired=scope.filter(f=>f.total>0&&f.reach>0)
  const fallback=fs.every(f=>f.reach==null)&&fs.some(f=>f.likes!=null)
  const acts=fs.flatMap(f=>[f.likes,f.comments,f.spread,f.extra]).filter(finite),fees=ps.map(spend).filter(n=>n!=null)
  return {platform,ps,scope,reachLabel,spreadLabel,paired,fallback,label:fallback?platform==='公众号'?'赞':'点赞':reachLabel,
    shown:sum(fallback?fs.map(f=>f.likes).filter(finite):scope.map(f=>f.reach)),
    counted:fallback?fs.filter(f=>f.likes!=null).length:scope.length,
    spread:sum(fs.filter(f=>f.spreadLabel===spreadLabel).map(f=>f.spread).filter(finite)),
    acts:acts.length?sum(acts):null,cost:fees.length?sum(fees):null,
    cpm:paired.length?1000*sum(paired.map(f=>f.total))/sum(paired.map(f=>f.reach)):null}
}
// Posts marked as unpaid, and their share of the total exposure shown at the top.
function tide(c){
  const mine=c.posts.filter(p=>p.kind==='organic')
  if(!mine.length)return ''
  const scope=platforms(c).map(k=>tally(c,k)).filter(r=>!r.fallback).flatMap(r=>r.scope)
  const all=sum(scope.map(f=>f.reach))??0,got=scope.filter(f=>f.p.kind==='organic'),n=sum(got.map(f=>f.reach))??0
  return `<div class="tide">${icon('drop',20)}<span>已认领 <b>${mine.length}</b> 篇</span>${got.length?`<span>带来 <b>${fmt(n)}</b> 次曝光</span>${all>0?`<span>占总曝光 <b>${n>0&&n/all<.01?'不到 1':Math.round(100*n/all)}%</b></span>`:''}${got.length<mine.length?`<small>${got.length} 篇有数据</small>`:''}`:'<small>还没有曝光数据</small>'}</div>`
}
const released=(c,ps)=>ps.filter(p=>p.published!=null&&p.published<=clock(c)).length
// All platforms together: the same five figures as a single platform.
// Reads count towards total exposure, so the platform cards show what went into it.
function everyPlatform(c){
  const rows=platforms(c).map(k=>tally(c,k)),{known,missing}=costs(c)
  const seen=rows.filter(r=>!r.fallback&&r.shown!=null),likesOnly=!seen.length&&rows.some(r=>r.fallback)
  const used=likesOnly?rows.filter(r=>r.fallback):seen,paired=rows.flatMap(r=>r.paired),shared=rows.filter(r=>r.spread!=null)
  const words=[...new Set(shared.map(r=>r.spreadLabel))]
  const extra=c.extra??0,share=n=>known>0?Math.round(100*n/known)+'%':'—'
  const pieces=[...rows.filter(r=>r.cost>0).map(r=>[r.platform,r.cost,channelClass(r.platform)]),...extra>0?[['其他',extra,'other']]:[]]
  return `<div class="leadmain total"><div class="leadnumber"><span>${likesOnly?'总点赞':'总曝光'}</span>
    <div class="bigvalue">${fmt(sum(used.map(r=>r.shown)))}</div>
    <small>${used.map(r=>h(r.platform+(/\w$/.test(r.platform)?' ':'')+r.label)).join(' + ')||'还没有数据'}</small>${used.length?`<small>本期有数据 ${sum(used.map(r=>r.counted))}/${c.posts.length} 帖</small>`:''}</div>
    <div class="split">${pieces.length?`<p class="splitnote">各平台花了多少${extra>0?'，灰色是不分平台的其他成本':''}</p><div class="splitbar" role="img" aria-label="${h('成本构成：'+pieces.map(([k,n])=>k+' '+money(n)).join('，'))}">${pieces.map(([k,n,cl])=>`<i class="${cl}" style="flex:${n} 0 0" title="${h(k+' '+money(n))}"></i>`).join('')}</div>`:''}
    <div class="outlets">${rows.map(r=>`<button type="button" class="outlet ${channelClass(r.platform)}" data-act="platform:${c.platforms.indexOf(r.platform)}"><span class="outletname">${h(r.platform)}<small>${r.ps.length} 篇</small></span>
      <span class="outletreach"><b>${fmt(r.shown)}</b><small>${h(r.label)}${r.counted<r.ps.length?'，'+r.counted+' 篇有数据':''}</small></span>
      <span class="outletline"><small>成本</small><b>${money(r.cost)}</b>${r.cost==null?'':`<small>${share(r.cost)}</small>`}</span>
      <span class="outletline"><small>每千次${h(r.reachLabel)}成本</small><b>${money(r.cpm)}</b></span>
      <span class="outletline"><small>互动</small><b>${fmt(r.acts)}</b></span></button>`).join('')}</div></div></div>
    <div class="leadstats">${amount(words.length===1?'总'+words[0]:'总转发分享',fmt(sum(shared.map(r=>r.spread))),'全平台 · 本期')}
    ${amount('总成本',money(known),missing?'全平台 · '+missing+' 篇待补费用':'全平台')}
    ${amount('总 CPM',money(paired.length?1000*sum(paired.map(f=>f.total))/sum(paired.map(f=>f.reach)):null),'全平台 · '+paired.length+' 篇计入')}
    ${amount('已发布帖子',released(c,c.posts)+' 篇',rows.map(r=>r.platform+' '+released(c,r.ps)).join('，'))}</div>`
}
function onePlatform(c,platform){
  const r=tally(c,platform)
  return `<div class="leadmain"><div class="leadnumber"><span>${h(platform)} · ${h(r.label)}</span>
    <div class="bigvalue">${fmt(r.shown)}</div>
    <small>本期有数据 ${r.counted}/${r.ps.length} 帖</small></div>${burst(c,r.ps,r.label)}</div>
    <div class="leadstats">${amount('总'+r.spreadLabel,fmt(r.spread),platform+' · 本期')}
    ${amount(platform+'成本',money(r.cost),'全部平台 '+money(costs(c).known))}
    ${amount('总 CPM',money(r.cpm),platform+' · '+r.paired.length+' 篇计入')}${amount('已发布帖子',released(c,r.ps)+' 篇','全部平台 '+released(c,c.posts)+' 篇')}</div>`
}
const wholeView=(c,s)=>s.all&&platforms(c).length>1
function home(c,s,all){
  const whole=wholeView(c,s)
  const topicOptions=Object.fromEntries(all.map(item=>[item.id,item.name+(item.source==='mock'?' · Demo Data':'')]))
  return `<section class="leadboard"><i class="glow" aria-hidden="true"></i><div class="leadtitle"><h1>宣发总览</h1>${select('campaign',topicOptions,c.id,'aria-label="切换宣发主题"')}<div class="picks">${platforms(c).length>1?button('all','全部',whole):''}${platforms(c).map(k=>platformButton(c,k,!whole&&k===s.platform)).join('')}</div></div>
    ${whole?everyPlatform(c):onePlatform(c,s.platform)}</section>
    ${signalBoard(c)}
    ${foundBox(c,false,tide(c))}
    ${cloudBar()}
    <div class="sectionline topichead"><h2>宣发主题</h2><div class="actions flow">${btn('enter','体验示例 Campaign','play')}${btn('create','创建我的 Campaign','add','primary')}</div></div>
    <div class="topics">${all.map(item=>{
      const ended=status(item)==='ended'||item.posts.length>0&&item.posts.every(p=>windowEnd(item,p)<clock(item))
      const title=cloudMode(item)&&!item.cloud?'未启动':ended?'已结束':item.state==='paused'?'已暂停':
        cloudMode(item)?status(item)==='waiting'?'待开始':item.cloud.nextAt==null?'暂无采集计划':'进行中':item.posts.some(p=>p.samples.length||p.published!=null&&p.published<=clock(item))?'进行中':'待发布'
      const time=item.cloud?.lastAt??latestTime(item.posts)
      return `<button class="topiccard ${item===c?'chosen':''}" data-act="open:${item.id}">${ring(item,ended,ended?'posts':'chart')}<span class="topicname"><b>${h(item.name)}</b><small>${time?'最后更新 '+bj(time):'还没有采集记录'} · ${item.posts.length} 篇帖子${item.cloud?' · '+h(visibility(item)):''}</small><span class="topictags">${badge(title,title==='进行中'?'good':'')}${flags(item)}</span></span>${icon('go')}</button>`
    }).join('')}
    <button class="topiccard past" data-act="recap"><span class="crest">${icon('posts',21)}</span><span class="topicname"><b>历史复盘</b><small>${h(c.name)}</small><span class="topictags">${['平台分析','投放效果','评论','结案报告'].map(k=>badge(k)).join('')}</span></span>${icon('go')}</button></div>
    ${hint('总曝光是各平台的曝光、浏览和阅读加在一起，右边的卡片写着每个平台各有多少。总成本包括已填的合作费、投流费和其他成本。总 CPM 是每千次曝光的费用，只计入费用和次数都大于 0 的帖子。')}`
}
const refresh=c=>cloudMode(c)?account.ready?small('sync','同步','sync'):'':c.source==='mock'?btn('refresh','模拟刷新','sync','small',status(c)==='active'?'':'disabled'):small('import','导入 CSV','source')
function header(c,s){
  const canAdd=s.page!=='manage'&&c.state==='active'&&status(c)!=='ended'&&
    !(s.page==='trends'&&c.source==='api'&&!c.posts.length)
  return `<div class="sectionline">${btn('backhome','返回宣发总览','back','link')}<div class="actions flow">${c.cloud?`<small>${h(visibility(c))}</small>`:''}${flags(c)}${stateBadge(c)}</div></div>
  <div class="sectionline inside"><h1>${h(c.name)}</h1><div class="actions flow">${s.page==='manage'?small('list','切换主题'):refresh(c)+small('manage','管理本期')}${canAdd?small('add','添加帖子','add','primary'):''}</div></div>
  <div class="tabs">${button('topicpage','帖子趋势',['trends','detail'].includes(s.page),'rise')}${button('fans','官号涨粉',s.page==='fans','people')}${c.conversion?button('conversions','转化数据',s.page==='conversions','chart'):''}${button('recap','传播复盘',s.page==='recap','posts')}</div>`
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
const avatar=p=>`<span class="avatar ${channelClass(p.platform)}" aria-hidden="true">${h([...String(p.account||'？').replace(/^@/,'')][0]||'？')}</span>`
function trends(c,s){
  const ps=postsByTime(c).filter(p=>s.all||p.platform===s.platform),found=signals(c)
  return `<div class="sectionline selectors">${platformBar(c,s)}${modes(c,s)}</div>
    ${hint(s.mode==='total'?'虚线连接的两次记录间隔异常，或来自不同的数据源，无法判断中间的涨势。':'新增 = 这次的累计数 − 上次的累计数。中途漏了记录、两次记录间隔异常、累计数下降或换了数据来源时，这一段留空。')}
    <div class="postgrid">${ps.map(p=>{
      const f=facts(c,p),wait=notice(c,p)
      return `<article class="postcard" tabindex="0" data-id="${p.id}"><div class="poster">${avatar(p)}<div><b>${h(p.account||'博主待确认')}</b><small>${bj(p.published)} 发布</small></div><div class="actions">${signalTags(found,p)}${channelTag(p.platform)}</div></div>
        <div class="posttitle"><h3>${h(label(p))}</h3>
        ${p.platform==='公众号'&&s.mode==='total'?`<strong>分享率 ${rate(f.rate)}</strong>`:''}</div>
        ${plot(c,p,s.mode,true)}
        <div class="sectionline footnote"><small>${h(wait||'更新 '+bj(f.at||f.readAt))}</small>${btn('post:'+p.id,'查看单帖','','link more')}</div></article>`
    }).join('')||empty(c.posts.length?'这个平台暂时没有帖子。':c.source==='mock'?'点「添加帖子」登记第一篇模拟原帖。':cloudMode(c)&&discovers(c)?'可以自己添加原帖，也可以到「管理本期」从「自来水」里挑。':cloudMode(c)?'添加原帖并确认开始采集后，趋势图会随数据更新。':'导入后，每篇帖子会在这里显示一张趋势图。')}</div>`
}
function priority(f){return f.tone==='负向'||f.irony||f.topics.includes('隐私')?2:1}
function comments(p){
  const notes=p.feedback,active=notes.filter(f=>f.flag&&!f.done).sort((a,b)=>priority(b)-priority(a)||b.t-a.t)
  const tones=['正向','负向','中性'],classified=notes.filter(f=>tones.includes(f.tone))
  const count=facts({start:0,end:Infinity},p).comments
  const note=!notes.length?(count===0?'最新记录显示有 0 条评论。':'暂时没有评论原文，平台可能只提供评论总数。'):count==null||count>notes.length?'这里只分析已收录的评论，不能代表所有留言。':'以下统计只包含已收录的评论原文。'
  return box('评论态度',hint(note)+(notes.length?`<div class="moods">${tones.map((tone,i)=>{
    const n=classified.filter(f=>f.tone===tone).length
    return amount(['正面','负面','中性'][i],classified.length?rate(100*n/classified.length):'—',n+' 条')
  }).join('')}</div><h2>需要人工回复</h2>
  ${active.map(f=>{
    const why=f.irony?'用户可能在说反话，请先看上下文。':f.topics.includes('隐私')?'涉及隐私或权限，请先核实产品的实际做法。':f.tone==='负向'?'有负面反馈，先确认用户遇到了什么问题。':'这条评论已标为待回复，请先核对原文。'
    return `<div class="reply"><div class="sectionline"><div class="actions">${badge(priority(f)===2?'优先回复':'待回复','warm')}${f.irony?badge('疑似反讽','warm'):''}</div><small>${bj(f.t)} · ${fmt(f.likes)} 赞</small></div>
    <p>${h(f.text)}</p><div class="sectionline"><span><b>原因　</b>${why}</span><div class="actions">${small('review:'+f.id,'复核')}${small('done:'+f.id,'搞定')}</div></div></div>`
  }).join('')||hint('目前没有待回复的评论。')}${small('postcomments:'+p.id,'查看全部评论')}`:''),
  `<small>已分类 ${classified.length} 条 · 已复核 ${notes.filter(f=>f.reviewed).length} 条</small>`)
}
function single(c,s){
  const ps=postsByTime(c),index=ps.findIndex(p=>p.id===s.post),p=ps[index]
  if(!p)return trends(c,s)
  const f=facts(c,p),menu=Object.fromEntries(ps.map((row,i)=>[row.id,`${i+1} · ${row.platform} · ${row.account||'博主待确认'} · ${label(row)}`]))
  const jump=(i,l)=>btn('post:'+ps[i]?.id,l,'','link',ps[i]?'':'disabled')
  const reading=p.platform==='小红书'&&f.reachLabel==='阅读'?(f.readAt?'阅读量单独查询，最近一次在 '+bj(f.readAt)+'。'+(f.at>f.readAt?'点赞和分享的更新时间比阅读量晚。':''):'暂时没有阅读量。分享和点赞会单独更新。'):''
  const slots=[['合作费',money(f.fee)],p.platform==='公众号'?['分享率',rate(f.rate)]:['投流费',money(f.boost)],['每千次'+f.reachLabel+'成本',money(f.cpm)],[f.reachLabel,fmt(f.reach)],[f.spreadLabel,fmt(f.spread)],['点赞',fmt(f.likes)],[f.extraLabel,fmt(f.extra)],['评论',fmt(f.comments)]]
  return `<div class="navigatePost" ${ps.length===1?'hidden':''}>${jump(index-1,'上一帖')}${select('singlePost',menu,p.id,'aria-label="切换帖子"')}${jump(index+1,'下一帖')}</div>
  ${signalBanner(c,p)}
  <article class="box single"><div class="poster">${avatar(p)}<div><b>${h(p.account||'博主待确认')}</b><small>${bj(p.published)} 发布</small></div>${channelTag(p.platform)}${c.source==='mock'?btn('link:'+p.id,'原帖 · 模拟','','link'):`<a href="${h(p.url)}" target="_blank" rel="noopener noreferrer">原帖</a>`}</div>
  <h1>${h(label(p))}</h1><small>${bj(f.at||f.readAt)} 更新　${h(kinds[p.kind])}　${h(p.deal)}</small>
  ${notice(c,p)?`<div class="notice">${h(notice(c,p))}</div>`:''}
  <div class="postfacts">${slots.map(a=>amount(...a)).join('')}</div>${reading?hint(reading):''}</article>
  ${box('传播趋势',plot(c,p,s.mode)+`<div class="sectionline footnote"><small>北京时间 · 每 ${c.intervalMinutes} 分钟一组 · 截止 ${bj(windowEnd(c,p))}</small>${small('samples:'+p.id,'查看每次记录')}</div>`,modes(c,s))}
  ${mentionBox(c,p)}
  ${comments(p)}`
}
function fansPage(c,s){
  const eligible=platforms(c).filter(pl=>['X','小红书'].includes(pl)||c.posts.some(p=>p.platform===pl&&p.samples.some(v=>v.followers!=null)))
  const name=eligible.includes(s.fan)?s.fan:eligible[0]
  const rows=fanRange(c,name)
  return `<div class="picks selectors">${eligible.map(k=>button('fan:'+c.platforms.indexOf(k),k,name===k).replace('class="small','class="small '+channelClass(k))).join('')}</div>
    ${rows.map(g=>box(g.account+' · '+name,`<div class="fanwindow">涨粉统计时段　<b>${bj(g.start)} 至 ${bj(g.end)}</b></div>
    ${hint('从本平台第一篇帖子发布起，算到最后一篇发布后 '+c.windowHours+' 小时。只统计活动监测期内的变化。')}
    <div class="postfacts fans">${amount('首次记录',fmt(g.first))}${amount('最新记录',fmt(g.last))}${amount('粉丝净增',fmt(g.change))}</div>
    ${hint('实际记录 '+bj(g.data[0]?.t)+' 至 '+bj(last(g.data)?.t))}
    ${g.data.length>1&&g.first!=null?fanPlot(g.data.map(v=>({t:v.t,n:v.n==null?null:v.n-g.first}))):empty('至少要有两次有效的粉丝数记录，才能算出净增。')}
    ${hint('粉丝净增 = 最后一次记录的粉丝数 − 第一次记录的粉丝数。其他渠道也会影响涨粉，不能把变化都算在本次活动上。')}`)).join('')||empty(cloudMode(c)?'编辑主题时勾选官号涨粉，并登记带发布时间的 X 或小红书官方原帖。':'请登记官方原帖和发布时间，再导入含「粉丝数」的表格。')}`
}
function management(c,s){
  const cloud=cloudMode(c),ended=status(c)==='ended'
  const edit=cloud&&(c.posts.length||ended)?'':small('config','编辑主题','settings')
  const schedule=cloud?'计划每 '+c.intervalMinutes+' 分钟查一次，每篇帖子从发布起最多跟踪 '+c.windowHours+' 小时。保存前请核对要查的帖子和请求次数上限。':
    '按 '+c.intervalMinutes+' 分钟划分时段，每篇帖子从发布起最多跟踪 '+c.windowHours+' 小时。'+(c.source==='mock'?'每点一次「模拟刷新」，时间往前走一个时段。':c.source==='api'?'请到电脑助手里启动采集。':'导入新的 CSV 表格后，数据才会更新。')
  return `<div class="sectionline selectors"><h2>管理本期</h2>${edit}</div>
  <div class="management">${readOnly()?'':box('添加帖子',c.state!=='active'||status(c)==='ended'?hint(cloud?ended?'本期已结束，可查看已有结果并导出复盘。':'本期已暂停，请恢复后再添加帖子。':'本期已停止监测，已登记的费用和时间仍可修改。'):`<form id="inlinePost"><label class="field">原帖链接<input type="url" name="quick" required placeholder="粘贴公众号、小红书或 X 原帖链接" maxlength="2048"></label>
  <div class="fields"><label class="field">博主合作费<input type="number" name="fee" min="0" step="0.01" placeholder="选填，元"></label><label class="field">投流费<input type="number" name="boost" min="0" step="0.01" placeholder="选填，元"></label></div>
  <div id="quickSum" class="hint">本帖合计　—</div><button type="submit" class="primary">确认平台与发布时间</button></form>`+hint(schedule))}
  ${box('本期帖子 · '+c.posts.length,`<div class="managed">${postsByTime(c).map(p=>`<button data-act="${readOnly()||cloud&&ended?'post':'editpost'}:${p.id}">${channelTag(p.platform)}<span>${h(p.account||label(p))}<small>${h(kinds[p.kind])} · 截止 ${bj(windowEnd(c,p))}</small></span><b>${money(spend(p))}</b></button>`).join('')||empty('暂无帖子')}</div>`,'')}</div>
  ${foundBox(c,true,tide(c))}
  ${conversionBox(c)}
  ${tasks(c,s)}`
}
function insight(c,s){
  const pl=s.platform,ps=cohort(c,c.posts.filter(p=>p.platform===pl)),fs=ps.map(p=>({p,...facts(c,p)}))
  const isX=pl==='X',wx=pl==='公众号',red=pl==='小红书'
  const total=arr=>sum(arr.filter(Number.isFinite))
  let title='平台指标',body=''
  if(isX){
    title='官方首发与讨论'
    body=table(['官方原帖',fs.find(f=>f.reach!=null)?.reachLabel||'触达','转发','引用','评论','书签'],fs.filter(r=>r.p.kind==='official').map(r=>[btn('post:'+r.p.id,label(r.p),'','link postlink'),fmt(r.reach),fmt(latest(r.p)?.reposts),fmt(latest(r.p)?.quotes),fmt(r.comments),fmt(r.extra)]))+hint('转发和引用都有数据时才显示合计。只看次数，无法判断谁转发了谁。')
  }else if(wx){
    title='合作账号 · 每千次阅读有多少次分享'
    const pairs=new Map()
    for(const f of fs.filter(f=>['paid','partner'].includes(f.p.kind)&&f.p.account&&f.rate!=null)){
      const x=pairs.get(f.p.account)||{n:0,r:0,s:0};x.n++;x.r+=f.reach;x.s+=f.spread;pairs.set(f.p.account,x)
    }
    body=table(['博主','文章','阅读','分享','每千次阅读的分享数'],[...pairs].sort((a,b)=>b[1].s/b[1].r-a[1].s/a[1].r).map(([k,x])=>[h(k),x.n,fmt(x.r),fmt(x.s),fmt(1000*x.s/x.r)]))+hint('只统计同一次记录里有分享次数、阅读量大于 0 的文章。按账号汇总后，用分享总次数 ÷ 阅读总次数 × 1,000。')
  }else if(red){
    title='同时有收藏和点赞数据的笔记'
    const sub=fs.filter(f=>f.likes!=null&&f.extra!=null)
    const saved=total(sub.map(f=>f.extra)),likes=total(sub.map(f=>f.likes))
    body=`<div class="numbers">${amount('计入篇数',sub.length+'/'+fs.length)}${amount('收藏',fmt(saved))}${amount('点赞',fmt(likes))}${amount('收藏 / 点赞',likes?rate(saved/likes*100):'—')}</div>`
  }
  const feedback=ps.flatMap(p=>p.feedback),categories=pl==='微博'?['对比','效果','速度']:['提问','试用','价格','隐私']
  const patterns={'对比':/对比|相比/,'效果':/效果|准/,'速度':/快|慢|速度/,'提问':/吗|？|[?]/,'试用':/试用|体验|试了/,'价格':/价|收费|免费|套餐/,'隐私':/隐私|安全|本地/}
  return box(title,body+`<div class="actions flow topiccounts">${categories.map(k=>button('interest:'+k,k+' '+feedback.filter(f=>patterns[k].test(f.text)).length)).join('')}${small('pending','待回复 '+feedback.filter(f=>f.flag&&!f.done).length)}</div>`+hint('按关键词统计已收录的评论。一条评论可能出现在多个话题下。'))
}
function recap(c,s){
  const menu=['平台分析','帖子明细','评论反馈','投放效果','复盘报告']
  const view=[()=>insight(c,s)+overview(c,s),()=>postView(c,s),()=>discussion(c,s),()=>effects(c,s),()=>reportView(c)]
  return `<div class="sectionline selectors"><div class="seg">${menu.map((k,i)=>button('tab:'+i,k,s.tab===i)).join('')}</div>${s.tab===4?'':platformBar(c,s,false)}</div>
  ${s.tab===1||s.tab===2?`<input aria-label="搜索" type="search" id="findRows" placeholder="搜索博主、标题或评论">`:''}
  <div class="stack">${view[s.tab]()}</div>`
}
export function renderMonitor(c,s,all){
  const newest=latestTime(c.posts.filter(p=>s.page==='detail'?p.id===s.post:(s.page==='home'&&!wholeView(c,s)||s.page==='recap')&&s.tab!==4||s.page==='trends'&&!s.all?p.platform===s.platform:true))
  const screen={trends,detail:single,fans:fansPage,manage:management,conversions:conversionPage,recap}
  const showNext=s.page==='trends'&&status(c)!=='ended'&&(status(c)!=='paused'||cloudMode(c))
  return `<style>${plotStyle}</style><div class="monitor"><header><button class="wordmark ghost" data-act="backhome"><img src="${new URL('./mark.svg',import.meta.url).href}" alt="">SocialTrends</button>
    <div class="cluster"><small>最近更新 ${bj(newest)}</small>${hosted?small('cloud',account.ready?'团队':'登录','','link'):actionIcon('save','保存我的活动','vault')}${small('help','新手指南','help','link')}</div></header>
    <main>${s.page==='home'?home(c,s,all):header(c,s)+`<div class="flowpage">${showNext?nextAction(c):''}${screen[s.page](c,s)}</div>`}</main>
    <footer><div class="actions flow">${byline}${btn('sources','数据接入','','link')}${btn('prompts','提示词清单','','link')}${btn('save','工作区','','link')}${c.demo?btn('reset','重置示例','','link'):''}</div><span>${c.source==='mock'?'Demo Data · 全部为模拟数据 · ':''}趋势图用北京时间，活动表单和导出用 UTC（比北京时间早 8 小时）</span></footer></div>`
}
