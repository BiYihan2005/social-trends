import {promoTable} from './alerts.mjs'
import {hosted,account,cloudStatus} from './cloud.mjs'
import {apiSteps} from './guide.mjs'
import {spend,metrics,profiles,kinds,states,status,clock,fmt,money,label,score,costs,efficiency,series,summary,ranking,cohort,delta,latest,last,fans,windowEnd,windowStart,observations,iso} from './core.mjs'
import {esc as h,icon,btn,small,actionIcon,empty,table,box,select,field,area,pick,palette,badge,hint,line,panel,date,human,flower,dot,spark,chart} from './ui.mjs'
export const sources={
  csv:'我有 Excel 表格（导入 CSV）',
  ...hosted?{api:'网页自动采集'}:{portal:'网页自动采集（需要团队网站）',api:'用自己的电脑采集（需要电脑助手）'},
  mock:'体验 demo 示例'
}
export const cloudMode=c=>hosted&&c.source==='api'
export const flags=c=>c.source==='mock'?badge('Demo Data','demo'):badge(cloudMode(c)?'网页自动采集':c.source==='api'?'本机采集':'CSV 导入')
export function stateBadge(c){
  if(cloudMode(c))return !c.cloud?badge('未启动'):badge(states[status(c)],status(c)==='active'?'good':'')
  return badge((c.source==='api'?'计划 · ':c.source==='csv'?'登记 · ':'')+states[status(c)],status(c)==='active'?'good':'')
}
const postLink=p=>btn('post:'+p.id,label(p),'','link postlink')
const detailLink=(i,title)=>btn('tab:'+i,title,'','link')
const choose=(arr,active)=>`<div class="chips">${arr.map(([key,text])=>small(key,text,'',active===key?'selected':'')).join('')}</div>`
const tag=kind=>`<span class="kind">${dot(palette[Object.keys(kinds).indexOf(kind)])}${h(kinds[kind])}</span>`
export const available=(posts,platform)=>{
  const found=Object.keys(metrics).filter(k=>posts.some(p=>p.samples.some(s=>s[k]!=null)))
  const order={X:['impressions','reposts','quotes','comments','likes','bookmarks'],'公众号':['reads','shares','wow','likes','saves','comments'],'小红书':['saves','likes','comments','reads','shares'],'微博':['comments','reposts','likes','impressions']}[platform]||[]
  return found.length?[...new Set([...order.filter(k=>found.includes(k)),...found])]:(profiles[platform]||Object.keys(metrics))
}
const options=keys=>Object.fromEntries(keys.map(k=>[k,metrics[k]]))
const newest=posts=>posts.reduce((t,p)=>Math.max(t,latest(p)?.t||0),0)||null
function cards(c,posts,current,keys){
  const colors=[palette[0],palette[1],'#9663ed','#ee9456']
  return `<div class="kpis">${keys.slice(0,4).map((k,i)=>{
    const {n,count}=summary(current,k),change=series(c,posts,k,'delta'),d=last(change),color=colors[i]
    const symbol=['views','reads','impressions'].includes(k)?'eye':k==='shares'||k==='reposts'?'share':k
    return `<div class="kpi" style="--key:${color}"><div class="klabel"><i>${icon(symbol,17)}</i>${metrics[k]}</div>
      <strong>${fmt(n)}</strong>${spark(change.slice(-18),color,k)}
      <div class="meta">${d?.n!=null?`<b>+${fmt(d.n)}</b> 本期新增${d.count!==count?' · '+d.count+' 篇可比较':''}`:`${count}/${posts.length} 篇有数据`}</div>
      </div>`
  }).join('')}</div>`
}
function donut(posts){
  const rows=Object.keys(kinds).map((k,i)=>({k,n:posts.filter(p=>p.kind===k).length,color:palette[i]}))
  let acc=0
  const ring=rows.map(r=>{
    const percent=r.n*100/posts.length
    const svg=r.n?`<circle cx="74" cy="74" r="62" stroke="${r.color}" fill="none" stroke-width="19" pathLength="100" stroke-dasharray="${percent===100?100:percent-.58} 100" stroke-dashoffset="-${acc}" transform="rotate(-90 74 74)"/>`:''
    acc+=percent
    return svg
  }).join('')
  return box('内容构成',`<div class="distribution"><div class="ring"><svg viewBox="0 0 148 148">${ring}</svg><div><strong>${posts.length}</strong><small>篇帖子</small></div></div>
   <div class="legend">${rows.map(r=>`<button class="legendline" data-act="kind:${r.k}">${dot(r.color)}<span>${kinds[r.k]}</span><b>${r.n}</b><span>${(r.n*100/posts.length).toFixed(1)}%</span></button>`).join('')}</div></div>`,detailLink(1,'查看帖子'),'distributionBox')
}
function trend(c,s,posts,keys,compact=false){
  const metric=keys.includes(s.metric)?s.metric:keys[0]
  const mode=s.mode|| (series(c,posts,metric,'delta').some(pt=>pt.n!=null)?'delta':'total')
  const data=series(c,posts,metric,mode),subset=posts.filter(p=>p.kind==='paid')
  const secondary=!compact&&subset.length&&subset.length<posts.length?series(c,subset,metric,mode):[]
  return box('传播趋势',`<div class="chartkey">${dot(palette[0])}${compact?'当前帖子':'全部内容'}${secondary.length?dot(palette[1])+'付费合作':''}<span>${c.intervalMinutes} 分钟一组</span></div>
  ${chart(data,secondary,metrics[metric],c.intervalMinutes*60000,compact)}`,
    `<div class="actions">${select('metric',options(keys),metric,'aria-label="趋势指标"')}${choose([['mode:total','累计'],['mode:delta','新增']],'mode:'+mode)}</div>`,'trend')
}
function leaderboard(c,s,posts,keys,short=false){
  const sorted=ranking(c,s.platform,s.rank,posts)
  const rankOpt={...options(keys),score:'效果评分'}
  const rows=(short?sorted.slice(0,5):sorted).map(({p,n},i,list)=>[
    `<b class="rank r${i}">${n==null?'—':list.findIndex(r=>r.n===n)+1}</b>`,postLink(p),h(p.account||'未登记'),tag(p.kind),...(short?keys.slice(0,4):keys).map(k=>fmt(latest(p)?.[k])),
    fmt(score(c,latest(p))),...short?[]:[human(latest(p)?.t),small('editpost:'+p.id,'编辑')]
  ])
  return box(short?'帖子排行':'帖子排行榜',table(['排名','帖子','账号','内容类型',...(short?keys.slice(0,4):keys).map(k=>metrics[k]),'评分',...short?[]:['最近采集 UTC','操作']],rows),
    `<div class="actions">${select('rank',rankOpt,s.rank,'aria-label="按哪项指标排名"')}${short?detailLink(1,'查看全部'):c.state==='active'&&status(c)!=='ended'?small('add','登记帖子','add','primary'):''}</div>`)
}
function coverage(c,ps,current,k){
  const {count,from,to}=summary(current,k)
  return hint(`最新时段 · ${count}/${ps.length} 篇有${metrics[k]}数据${from?' · '+human(from)+(to!==from?' 至 '+human(to):'')+' UTC':''}。每篇取这一时段内最新的数据。按所选指标从高到低排名，数值相同的并列。“—”表示缺少数据或暂时算不出。`)
}
export function overview(c,s){
  const ps=c.posts.filter(p=>p.platform===s.platform),current=cohort(c,ps),keys=available(ps,s.platform)
  if(!ps.length)return box('开始监测',empty('这个平台还没有帖子，请先登记公开链接。')+`<div class="center">${btn('add','登记帖子','add','primary')}${c.source==='mock'||cloudMode(c)?'':btn('import','导入 CSV','source')}</div>`)
  return cards(c,ps,current,keys)+`<div class="twocol">${trend(c,s,ps,keys)}${donut(ps)}</div>`+leaderboard(c,s,current,keys,true)+coverage(c,ps,current,keys[0])
}
export function postView(c,s){
  const all=c.posts.filter(p=>p.platform===s.platform),ps=all.filter(p=>s.kind==='all'||p.kind===s.kind)
  const keys=available(all,s.platform),current=cohort(c,all).filter(p=>s.kind==='all'||p.kind===s.kind)
  const grouped=fans(ps)
  return `<div class="sectionline">${choose(Object.entries({all:'全部类型',...kinds}).map(([k,v])=>['kind:'+k,v]),'kind:'+s.kind)}${small('csv','导出全部采集记录','download')}</div>`+
    leaderboard(c,s,current,keys)+coverage(c,ps,current,keys[0])+
    box('账号表现',table(['账号','登记帖子',metrics[keys[0]],'首次粉丝数','最新粉丝数','粉丝净增','最近记录 UTC'],grouped.map(g=>{
      const first=g.data[0]?.n,end=last(g.data)?.n
      const ids=g.posts.map(p=>p.id)
      return [h(g.account),g.posts.length,fmt(summary(current.filter(p=>ids.includes(p.id)),keys[0]).n),fmt(first),fmt(end),g.data.length>1&&first!=null&&end!=null?fmt(end-first):'—',human(last(g.data)?.t)]
    }))+hint('粉丝净增按帖子里的粉丝数计算，用最后一次记录减去第一次。同一账号同一时间只算一次，数字不一致时留空。官号的独立记录见「官号涨粉」。'))
}
export function postDetails(c,s,p){
  const keys=available([p],p.platform)
  return panel(line('平台与账号',p.platform+' · '+(p.account||'未登记'))+line('原帖',p.url)+line('发布 / 登记（UTC）',human(p.published)+' / '+human(p.registered))+
    line('分类与合作',kinds[p.kind]+' '+p.deal)+line('合作费用',money(p.cost))+line('投流时段（UTC）',p.boostFrom?human(p.boostFrom)+' 至 '+human(p.boostTo):'未登记')+
    line('最新记录 · '+metrics[keys[0]],observations(p,keys[0],c)))+
    trend(c,s,[p],keys,true)+
    table(['采集时间 UTC','来源',...p.platform==='小红书'?['阅读查询 UTC']:[],...keys.map(k=>metrics[k]),'粉丝',metrics[keys[0]]+'新增'],p.samples.map((v,i)=>[
      human(v.t),h(({mock:'模拟数据',csv:'导入表格',tikhub:'TikHub',xpoz:'XPOZ',twittrapi:'TwittrAPI',mastodon:'Mastodon'})[v.source]??v.source),...p.platform==='小红书'?[v.reads!=null?human(v.readAt??v.t):'—']:[],...keys.map(k=>fmt(v[k])),fmt(v.followers),fmt(delta(p,i,keys[0],c))
    ]).reverse())+hint('记录间隔与设定值相差超过 20%，或数据缺失、来源改变、累计数下降时，新增留空。判断突增会跳过投流时段，参考最近 4 至 8 次有效新增。本次新增需超过 10，且大于历史中位数（从小到大排在中间的数）的 3 倍。')+
    `<div class="actions">${small('editpost:'+p.id,'编辑帖子','edit')}${small('postcomments:'+p.id,'查看评论','comments')}</div>`
}
export function discussion(c,s){
  const notes=c.posts.filter(p=>p.platform===s.platform&&(!s.focus||s.focus===p.id)).flatMap(p=>p.feedback.map(f=>({...f,p})))
  const topics=new Map()
  for(const f of notes)for(const t of f.topics)topics.set(t,(topics.get(t)||0)+1)
  const pending=notes.filter(f=>f.flag&&!f.done).length
  const filter={'对比':/对比|相比/,'效果':/效果|准/,'速度':/快|慢|速度/,'提问':/吗|？|[?]/,'试用':/试用|体验|试了/,'价格':/价|收费|免费|套餐/,'隐私':/隐私|安全|本地/}
  const content=notes.filter(f=>!s.interest||filter[s.interest]?.test(f.text)).filter(f=>(s.tone==='全部'||s.tone==='待回应'&&f.flag&&!f.done||s.tone===f.tone)&&(s.topic==='全部'||f.topics.includes(s.topic)))
    .sort((a,b)=>Number(b.flag&&!b.done)-Number(a.flag&&!a.done)||b.t-a.t)
  return `<div class="twocol equal">${box('评论态度',['正向','中性','负向'].map((t,i)=>{
    const n=notes.filter(f=>f.tone===t).length
    return `<div class="bar">${t}<div><i style="width:${100*n/(notes.length||1)}%;background:${[palette[1],palette[0],palette[2]][i]}"></i></div>${n} 条</div>`
  }).join(''),badge(pending+' 条待回应','warm'))}${box('讨论主题',`<div class="tags">${[...topics].sort((a,b)=>b[1]-a[1]).map(([k,n])=>small('topic:'+k,k+' · '+n,'',s.topic===k?'tinted':'')).join('')||'暂无评论原文'}</div>`+hint('系统按关键词归类，一条评论可有多个主题。反话和否定句容易分错，请点「复核」确认。'),small('topic:全部','全部主题'))}</div>`+
    box('用户反馈 · '+(s.interest||'')+' '+content.length,`<div class="sectionline">${choose(['全部','待回应','正向','中性','负向'].map(t=>['tone:'+t,t]),'tone:'+s.tone)}${s.focus?small('unfocus','取消单帖筛选','close'):''}</div>`+
    (content.map(f=>`<article class="feedback"><div><div class="meta">${badge(f.tone,f.tone==='负向'?'warm':f.tone==='正向'?'good':'')} ${h(f.topics.join(' · '))} · ${human(f.t)} · ${f.reviewed?'已复核':'按关键词判断'}</div>
      <p>${h(f.text)}</p>${postLink(f.p)}</div><div class="actions">${small('review:'+f.id,'复核','edit')}${f.flag?small('done:'+f.id,f.done?'已处理':'标记已处理',f.done?'check':'',f.done?'':'tinted'):''}</div></article>`).join('')||empty('没有符合条件的评论原文。平台显示的评论总数可能多于能看到的原文条数。')),`<div class="actions flow">${small('aihelp','用 AI 整理评论')}${small('comments','导出全部评论','download')}</div>`)
}
export function effects(c,s){
  const ps=c.posts.filter(p=>p.platform===s.platform),keys=available(ps,s.platform),current=cohort(c,ps)
  const {known,missing,roi}=costs(c)
  const rule=Object.entries(c.weights).filter(([,v])=>v>0).map(([k,v])=>metrics[k]+' × '+v).join(' + ')
  return promoTable(c,s.platform)+box('预算与回报 · 全平台',`<div class="numbers">${[['计划预算',money(c.budget)],['已填费用',money(known)],['缺合作费',missing+' 篇'],['商业 ROI',roi==null?'—':fmt(roi)+'%']].map(([k,n])=>`<div><small>${k}</small><strong>${n}</strong></div>`).join('')}</div>`+
    hint('商业 ROI（投资回报率）=（本次活动带来的新增毛利 − 总成本）÷ 总成本 × 100%。总成本包括合作费、投流费和其他成本。确认新增毛利来自本次活动，且成本已填全、合计大于 0 后，才显示结果。'),small('config','填写成本与毛利','settings'))+
    box('各项指标的成本 · '+s.platform,table(['指标','计入篇数','帖子总费用','累计次数','每次成本','每千次成本'],keys.map(k=>{
      const e=efficiency(c,s.platform,k);return [metrics[k],e.count,money(e.spend),fmt(e.value),e.unit==null?'—':'¥'+e.unit.toLocaleString('en-US',{maximumSignificantDigits:6}),money(e.unit==null?null:e.unit*1000)]
    }))+hint('只统计费用大于 0、且本期有对应数据的帖子。比如，每次点赞成本 = 这些帖子的总费用 ÷ 点赞总数。不同指标计入的帖子可能不同。'))+
    box('各类帖子的表现',table(['类型','登记帖子',...keys.map(k=>metrics[k]+' · 有数据/总篇数')],Object.entries(kinds).map(([k,v])=>{
      const sub=current.filter(p=>p.kind===k)
      return [v,sub.length,...keys.map(m=>{const a=summary(sub,m);return fmt(a.n)+' · '+a.count+'/'+sub.length})]
    })))+
    box('效果评分 · '+s.platform,hint(`单帖得分 =（${rule}）÷ ${fmt(c.target)} × 100，最高 100 分。缺少其中任何一项就暂不评分。分数用于比较同平台、同时段的互动表现，不能用来判断赚了多少钱。`)+
      table(['排名','帖子','分类','费用','评分'],ranking(c,s.platform,'score',current).map(({p,n},i,list)=>[n==null?'—':list.findIndex(r=>r.n===n)+1,postLink(p),tag(p.kind),money(spend(p)),fmt(n)])),small('rules','调整评分规则','settings','primary'))
}


export function tasks(c,s={}){
  const isMock=c.source==='mock',isAPI=c.source==='api',cloud=cloudMode(c)
  const ended=status(c)==='ended',paused=c.state==='paused'
  const disabled=ended||paused?'disabled':''
  // The cloud status panel already offers start, pause, resume and settings.
  const controls=cloud?`<div class="actions flow">${account.ready?small('sync','同步','sync'):''}${c.cloud&&!ended?small('end','结束活动','stop'):''}</div>`:
    `<div class="actions flow">${ended?'':small('pause',paused?'恢复活动':'暂停活动',paused?'play':'pause')+small('end','结束活动','stop')}
    ${isMock?btn('refresh','模拟刷新','sync','primary small',disabled)+btn('fail','模拟查询过于频繁','','small',disabled)+btn('retry','重试失败任务','','small',disabled||(!c.posts.some(p=>p.error)?'disabled':''))
      :small('import','导入 CSV','source')+(isAPI?btn('plan','下载采集计划','download','primary small',disabled):'')}
    ${s.home?actionIcon('config','活动设置','settings'):''}</div>`
  const now=clock(c),pct=Math.max(0,Math.min(100,(now-c.start)*100/(c.end-c.start)))
  function taskState(p){
    if(cloud&&!c.cloud)return '未启动'
    if(ended||now>=windowEnd(c,p))return '已结束'
    if(paused)return '已暂停'
    if(cloud)return windowStart(c,p)>now?'等待采集':c.cloud.nextAt==null?'暂无后续计划':'跟踪期内'
    if(isAPI)return '查看电脑助手'
    if(!isMock)return '手动导入'
    return p.error||(windowStart(c,p)>now?'等待采集':c.calls>=c.maxCalls?'已达次数上限':'就绪')
  }
  const rows=c.posts.map(p=>[postLink(p),h(p.platform),human(p.published),human(p.registered),human(latest(p)?.t),p.samples.length,
    h(taskState(p)),human(cloud?windowEnd(c,p):p.retryAt)])
  const numbers=[['记录间隔',c.intervalMinutes+' 分钟'],['最新采集 · UTC',human(cloud?c.cloud?.lastAt:newest(c.posts))],
    cloud?['最近尝试 · UTC',human(c.cloud?.lastAttemptAt)]:[isMock?'模拟次数 / 上限':isAPI?'助手请求上限':'自动采集次数',isMock?c.calls+' / '+c.maxCalls:isAPI?c.maxCalls:'0'],
    ['数据记录数',fmt(c.posts.reduce((n,p)=>n+p.samples.length,0))]]
  const note=cloud?'进度条显示监测期已过的时间比例。点「同步」只读取已有结果，不消耗采集次数。':
    isMock?'每次模拟刷新前进一个时段。查询过于频繁时，依次等 1、2、4、8 个时段再试，也可以手动重试。每查一篇计 1 次，失败也计入。':
    isAPI?'请在电脑助手里启动、暂停或结束采集，也在那里查看已用次数。网页上的操作不会改变已下载的计划。':'表格需要手动导入。活动暂停或结束后，仍可补录监测期内的数据。'
  return (cloud?cloudStatus(c):'')+
    box('监测进度',`<div class="sectionline">${stateBadge(c)}<span>${date(c.start)} – ${date(c.end)} · ${pct.toFixed(1)}%</span></div><progress max="100" value="${pct}"></progress>
    <div class="numbers">${numbers.map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>`+hint(note),controls)+
    (isAPI&&!cloud?box('自动采集步骤',apiHelp(),small('sources','查看接入说明')):'')+
    box('帖子任务 · UTC',table(['帖子','平台','发布时间','登记时间','最近采集','记录数','状态 / 原因',cloud?'计划截止':'重试时间'],rows))+
    box('活动记录 · UTC',table(['时间','操作','详情'],c.log.map(r=>[human(r.at),h(r.action),h(r.detail)])))
}
export const apiHelp=apiSteps
export function reportView(c){
  const {known,roi}=costs(c)
  return box('传播复盘报告',`<div class="paper"><div class="sectionline"><h2>${h(c.name)}</h2>${flags(c)}</div><p>${h(c.brief||c.topic||'暂无活动描述')}</p>
  ${cloudMode(c)?line('网页自动采集',c.cloud?'已用 '+fmt(c.calls)+' / '+fmt(c.maxCalls)+' 次 · 上次成功 '+human(c.cloud.lastAt)+' UTC':'未启动'):''}
  ${line('监测时段 · UTC',date(c.start)+' – '+date(c.end))}${line('已填费用 / 商业 ROI',money(known)+' / '+(roi==null?'数据不足':fmt(roi)+'%'))}
  ${table(['平台','帖子','主要指标','最新时段','有数据/总篇数','待回应'],c.platforms.map(pl=>{
    const ps=c.posts.filter(p=>p.platform===pl),k=available(ps,pl)[0],r=summary(cohort(c,ps),k)
    return [h(pl),ps.length,metrics[k],fmt(r.n),r.count+'/'+ps.length,ps.flatMap(p=>p.feedback).filter(f=>f.flag&&!f.done).length]
  }))}<p>${h(c.note||'还没有复盘结论。可以写下哪些做法有效，下次准备怎么调整。')}</p>${small('note','编辑复盘结论','edit')}</div>
  ${hint('完整报告包含各平台的趋势、排名、投放费用、评论原文和采集记录。下载文件没有加密，分享前请确认谁可以查看。')}
  <div class="actions flow">${btn('report','下载完整报告 · Markdown','download','primary')}${btn('csv','采集记录 CSV')}${btn('comments','评论 CSV')+btn('aihelp','用 AI 整理评论')}</div>`,small('preview','预览全文','posts'))
}
