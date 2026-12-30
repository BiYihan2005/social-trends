import {metrics,profiles,kinds,states,status,clock,fmt,money,label,score,costs,efficiency,series,summary,ranking,cohort,delta,latest,last,fans,windowStart,observations,iso} from './core.mjs'
import {esc as h,icon,btn,small,actionIcon,empty,table,box,select,field,area,pick,palette,badge,hint,line,panel,date,human,flower,dot,spark,chart} from './ui.mjs'
export const tabs=['活动概览','帖子与账号','评论洞察','效果评估','采集任务','复盘报告']
export const sources={mock:'Mock · 模拟数据',csv:'CSV · 本地导入',api:'API · 本地自托管'}
export const flags=c=>c.source==='mock'?badge('Demo Data','demo'):badge(c.source==='api'?'自托管 API':'CSV 导入')
const platformIcons={'小红书':['#f04453','小'],'X':['#191c25','X'],'B站':['#ed78a3','B'],'公众号':['#19b774','微'],'YouTube':['#da3135','Y'],Mastodon:['#615de6','M'],'微博':['#ec6a36','博']}
export const stateBadge=c=>badge((c.source==='api'?'计划 · ':c.source==='csv'?'登记 · ':'')+states[status(c)],status(c)==='active'?'good':'')
const postLink=p=>btn('post:'+p.id,label(p),'','link postlink')
const detailLink=(i,title)=>btn('tab:'+i,title,'','link')
const choose=(arr,active)=>`<div class="chips">${arr.map(([key,text])=>small(key,text,'',active===key?'selected':'')).join('')}</div>`
const marker=k=>`<i aria-hidden="true" class="brandchip" style="background:${platformIcons[k]?.[0]||'#485a91'}">${h(platformIcons[k]?.[1]||k.slice(0,1))}</i>`
const tag=kind=>`<span class="kind">${dot(palette[Object.keys(kinds).indexOf(kind)])}${h(kinds[kind])}</span>`
export const available=(posts,platform)=>{
  const found=Object.keys(metrics).filter(k=>posts.some(p=>p.samples.some(s=>s[k]!=null)))
  return found.length?found:(profiles[platform]||Object.keys(metrics))
}
const options=keys=>Object.fromEntries(keys.map(k=>[k,metrics[k]]))
const newest=posts=>posts.reduce((t,p)=>Math.max(t,latest(p)?.t||0),0)||null
const activity=c=>`<div class="title-row"><div class="identity">${c.demo?flower:`<div class="tile">${icon('layers',25)}</div>`}<div><div class="name"><h1>${h(c.name)}</h1>${flags(c)}${stateBadge(c)}</div>
<div class="subrow">${icon('cal',15)} ${date(c.launch)} – ${date(c.finish)}<b>·</b>${c.platforms.length} 个平台<b>·</b>${c.posts.length} 篇帖子</div></div></div>`
export function shell(c,s,content){
  const newBtn=btn('create','创建我的 Campaign','add',s.home?'':'primary')
  return `<header><div class="wrap topline"><div class="cluster"><button class="wordmark ghost" data-act="home"><img alt="" src="mark.svg">Social Trends</button><i class="divider"></i><button class="ghost all" data-act="list">${icon('layers')}全部活动${icon('down',15)}</button></div>
  <div class="cluster tools">${btn('sources','数据接入','source','ghost')}${btn('save','工作区','vault','ghost')}${actionIcon('help','使用指南','help')}</div></div></header>
  <main class="wrap"><div class="hero">${activity(c)}
    <div class="actions">${s.home?btn('enter','体验示例 Campaign','play','primary'):btn('config','活动设置','settings')}${newBtn}</div></div>
    <nav>${tabs.map((t,i)=>btn('tab:'+i,t,'',s.tab===i?'current':'',s.tab===i?'aria-current="page"':'')).join('')}</nav></div>
  ${s.tab<4?`<div class="toolbar"><div class="platforms">${c.platforms.map((k,i)=>`<button data-act="platform:${i}" class="${s.platform===k?'active':''}">${marker(k)}${h(k)}</button>`).join('')}</div>
  <div class="actions"><span class="muted update">${c.source==='mock'?'模拟更新':'最近观测'} ${human(newest(c.posts.filter(p=>p.platform===s.platform)))} UTC</span>
  ${c.source==='mock'?small('refresh','模拟刷新','sync'):small('import','导入 CSV','source')}${s.home?actionIcon('config','活动设置','settings'):''}</div></div>`:''}
  <div class="stack">${content}</div>
  <footer><span>${c.source==='mock'?'Demo Data · 全部账号、内容与指标均为虚构。':'本页只处理当前工作区的数据。'} 时间统一为 UTC。</span>
  <div class="cluster">${c.demo?btn('reset','重置示例','','link'):''}${btn('save','加密保存工作区','vault','link')}</div></footer></main>`
}
function cards(c,posts,current,keys){
  const colors=[palette[0],palette[1],'#9663ed','#ee9456']
  return `<div class="kpis">${keys.slice(0,4).map((k,i)=>{
    const {n,count}=summary(current,k),change=series(c,posts,k,'delta'),d=last(change),color=colors[i]
    const symbol=['views','reads','impressions'].includes(k)?'eye':k==='shares'||k==='reposts'?'share':k
    return `<div class="kpi" style="--key:${color}"><div class="klabel"><i>${icon(symbol,17)}</i>${metrics[k]}</div>
      <strong>${fmt(n)}</strong>${spark(change.slice(-18),color,k)}
      <div class="meta">${d?.n!=null?`<b>+${fmt(d.n)}</b> 本期新增${d.count!==count?' · '+d.count+' 帖可比':''}`:`${count}/${posts.length} 帖有值`}</div>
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
  return box('传播趋势',`<div class="chartkey">${dot(palette[0])}${compact?'当前帖子':'全部内容'}${secondary.length?dot(palette[1])+'付费合作':''}<span>${c.intervalMinutes} 分钟 / 期</span></div>
  ${chart(data,secondary,metrics[metric],c.intervalMinutes*60000,compact)}`,
    `<div class="actions">${select('metric',options(keys),metric,'aria-label="趋势指标"')}${choose([['mode:total','累计'],['mode:delta','增量']],'mode:'+mode)}</div>`,'trend')
}
function leaderboard(c,s,posts,keys,short=false){
  const sorted=ranking(c,s.platform,s.rank,posts)
  const rankOpt={...options(keys),score:'效果评分'}
  const rows=(short?sorted.slice(0,5):sorted).map(({p,n},i,list)=>[
    `<b class="rank r${i}">${n==null?'—':list.findIndex(r=>r.n===n)+1}</b>`,postLink(p),h(p.account||'未登记'),tag(p.kind),...(short?keys.slice(0,4):keys).map(k=>fmt(latest(p)?.[k])),
    fmt(score(c,latest(p))),...short?[]:[human(latest(p)?.t),small('editpost:'+p.id,'编辑')]
  ])
  return box(short?'热门帖子':'帖子表现',table(['排名','帖子','账号','内容类型',...(short?keys.slice(0,4):keys).map(k=>metrics[k]),'评分',...short?[]:['最近采集','操作']],rows),
    `<div class="actions">${select('rank',rankOpt,s.rank,'aria-label="排行方式"')}${short?detailLink(1,'查看全部'):small('add','登记帖子','add','primary')}</div>`)
}
function coverage(c,ps,current,k){
  const {count,from,to}=summary(current,k)
  return hint(`最新一期 · ${metrics[k]}覆盖 ${count}/${ps.length} 帖${from?' · '+human(from)+(to!==from?' 至 '+human(to):'')+' UTC':''}。每帖取期内最后一笔，新增只计相邻且口径一致的观测，缺测显示为 —。`)
}
export function overview(c,s){
  const ps=c.posts.filter(p=>p.platform===s.platform),current=cohort(c,ps),keys=available(ps,s.platform)
  if(!ps.length)return box('开始监测',empty('这个平台还没有帖子，请先登记公开链接。')+`<div class="center">${btn('add','登记帖子','add','primary')}${c.source==='mock'?'':btn('import','导入 CSV','source')}</div>`)
  return cards(c,ps,current,keys)+`<div class="twocol">${trend(c,s,ps,keys)}${donut(ps)}</div>`+leaderboard(c,s,current,keys,true)+coverage(c,ps,current,keys[0])
}
export function postView(c,s){
  const all=c.posts.filter(p=>p.platform===s.platform),ps=all.filter(p=>s.kind==='all'||p.kind===s.kind)
  const keys=available(all,s.platform),current=cohort(c,all).filter(p=>s.kind==='all'||p.kind===s.kind)
  const grouped=fans(ps)
  return `<div class="sectionline">${choose(Object.entries({all:'全部类型',...kinds}).map(([k,v])=>['kind:'+k,v]),'kind:'+s.kind)}${small('csv','导出全部快照','download')}</div>`+
    leaderboard(c,s,current,keys)+coverage(c,ps,current,keys[0])+
    box('账号表现',table(['账号','登记帖子',metrics[keys[0]],'首次粉丝','最近粉丝','观测变化','最近观测'],grouped.map(g=>{
      const first=g.data[0]?.n,end=last(g.data)?.n
      const ids=g.posts.map(p=>p.id)
      return [h(g.account),g.posts.length,fmt(summary(current.filter(p=>ids.includes(p.id)),keys[0]).n),fmt(first),fmt(end),g.data.length>1&&first!=null&&end!=null?fmt(end-first):'—',human(last(g.data)?.t)]
    }))+hint('同平台同账号同一时刻的粉丝数只取一次，冲突留空。变化按窗口内首末观测计算，不能直接归因于活动。'))
}
export function postDetails(c,s,p){
  const keys=available([p],p.platform)
  return panel(line('平台与账号',p.platform+' · '+(p.account||'未登记'))+line('原帖',p.url)+line('发布 / 登记（UTC）',human(p.published)+' / '+human(p.registered))+
    line('分类与合作',kinds[p.kind]+' '+p.deal)+line('合作费用',money(p.cost))+line('投流时段',p.boostFrom?human(p.boostFrom)+' 至 '+human(p.boostTo):'未登记')+
    line('最近观测 · '+metrics[keys[0]],observations(p,keys[0],c)))+
    trend(c,s,[p],keys,true)+
    table(['采集时间 UTC','来源',...keys.map(k=>metrics[k]),'粉丝',metrics[keys[0]]+'增量'],p.samples.map((v,i)=>[
      human(v.t),h(v.source),...keys.map(k=>fmt(v[k])),fmt(v.followers),fmt(delta(p,i,keys[0],c))
    ]).reverse())+hint('相邻时间偏差超过 20%、来源变化、回调或缺值均跳过增量。有至少 4 次基线时，高于近 8 个有效增量中位数的 3 倍且超过 10 才提示突增，排除投流重叠。')+
    `<div class="actions">${small('editpost:'+p.id,'编辑帖子','edit')}${small('postcomments:'+p.id,'查看评论','comments')}</div>`
}
export function discussion(c,s){
  const notes=c.posts.filter(p=>p.platform===s.platform&&(!s.focus||s.focus===p.id)).flatMap(p=>p.feedback.map(f=>({...f,p})))
  const topics=new Map()
  for(const f of notes)for(const t of f.topics)topics.set(t,(topics.get(t)||0)+1)
  const pending=notes.filter(f=>f.flag&&!f.done).length
  const content=notes.filter(f=>(s.tone==='全部'||s.tone==='待回应'&&f.flag&&!f.done||s.tone===f.tone)&&(s.topic==='全部'||f.topics.includes(s.topic)))
    .sort((a,b)=>Number(b.flag&&!b.done)-Number(a.flag&&!a.done)||b.t-a.t)
  return `<div class="twocol equal">${box('评论态度',['正向','中性','负向'].map((t,i)=>{
    const n=notes.filter(f=>f.tone===t).length
    return `<div class="bar">${t}<div><i style="width:${100*n/(notes.length||1)}%;background:${[palette[1],palette[0],palette[2]][i]}"></i></div>${n} 条</div>`
  }).join(''),badge(pending+' 条待回应','warm'))}${box('讨论主题',`<div class="tags">${[...topics].sort((a,b)=>b[1]-a[1]).map(([k,n])=>small('topic:'+k,k+' · '+n,'',s.topic===k?'tinted':'')).join('')||'暂无评论原文'}</div>`+hint('关键词初筛，可多标签。反讽、否定需复核，仅代表导入样本。'),small('topic:全部','清除筛选'))}</div>`+
    box('用户反馈 · '+content.length,`<div class="sectionline">${choose(['全部','待回应','正向','中性','负向'].map(t=>['tone:'+t,t]),'tone:'+s.tone)}${s.focus?small('unfocus','取消单帖筛选','close'):''}</div>`+
    (content.map(f=>`<article class="feedback"><div><div class="meta">${badge(f.tone,f.tone==='负向'?'warm':f.tone==='正向'?'good':'')} ${h(f.topics.join(' · '))} · ${human(f.t)} · ${f.reviewed?'已复核':'规则初筛'}</div>
      <p>${h(f.text)}</p>${postLink(f.p)}</div><div class="actions">${small('review:'+f.id,'复核','edit')}${f.flag?small('done:'+f.id,f.done?'已处理':'标记已处理',f.done?'check':'',f.done?'':'tinted'):''}</div></article>`).join('')||empty('没有符合条件的评论原文。评论数量和可读样本分开统计。')),small('comments','导出全部评论','download'))
}
export function effects(c,s){
  const ps=c.posts.filter(p=>p.platform===s.platform),keys=available(ps,s.platform),current=cohort(c,ps)
  const {known,missing,roi}=costs(c)
  const rule=Object.entries(c.weights).filter(([,v])=>v>0).map(([k,v])=>metrics[k]+' × '+v).join(' + ')
  return box('活动财务 · 全平台',`<div class="numbers">${[['计划预算',money(c.budget)],['已知费用',money(known)],['费用待核',missing+' 帖'],['商业 ROI',roi==null?'—':fmt(roi)+'%']].map(([k,n])=>`<div><small>${k}</small><strong>${n}</strong></div>`).join('')}</div>`+
    hint('已知费用 = 登记费用 + 其他成本。商业 ROI =（可归因增量毛利 − 全部活动成本）÷ 全部活动成本。需确认完整成本及归因，费用为正且无待核项。'),small('config','填写成本与归因','settings'))+
    box('传播成本效率 · '+s.platform,table(['指标','合作帖数','对应费用','指标量','每单位成本','每千单位成本'],keys.map(k=>{
      const e=efficiency(c,s.platform,k);return [metrics[k],e.count,money(e.spend),fmt(e.value),e.unit==null?'—':'¥'+e.unit.toLocaleString('en-US',{maximumSignificantDigits:6}),money(e.unit==null?null:e.unit*1000)]
    }))+hint('逐项匹配本期有该指标且登记费用为正的帖子，单位成本 = 对应费用 ÷ 指标量。不同平台、指标和样本集合请分开比较。'))+
    box('内容类型表现',table(['类型','登记帖子',...keys.map(k=>metrics[k]+' · 覆盖')],Object.entries(kinds).map(([k,v])=>{
      const sub=current.filter(p=>p.kind===k)
      return [v,sub.length,...keys.map(m=>{const a=summary(sub,m);return fmt(a.n)+' · '+a.count+'/'+sub.length})]
    })))+
    box('效果评分 · '+s.platform,hint(`单帖得分 = min(100, (${rule}) ÷ ${fmt(c.target)} × 100)。缺任一启用字段不评分。仅用于同平台当期比较，非商业收益。`)+
      table(['排名','帖子','分类','费用','评分'],ranking(c,s.platform,'score',current).map(({p,n},i,list)=>[n==null?'—':list.findIndex(r=>r.n===n)+1,postLink(p),tag(p.kind),money(p.cost),fmt(n)])),small('rules','调整评分规则','settings','primary'))
}


export function tasks(c,s={}){
  const isMock=c.source==='mock',isAPI=c.source==='api',ended=status(c)==='ended',paused=c.state==='paused'
  const disabled=ended||paused?'disabled':''
  const controls=`<div class="actions flow">${ended?'':small('pause',paused?'恢复活动':'暂停活动',paused?'play':'pause')+small('end','结束活动','stop')}
    ${isMock?btn('refresh','模拟刷新','sync','primary small',disabled)+btn('fail','模拟限流','','small',disabled)+btn('retry','重试失败任务','','small',disabled||(!c.posts.some(p=>p.error)?'disabled':''))
      :small('import','导入 CSV','source')+(isAPI?btn('plan','下载本地计划','download','primary small',disabled):'')}
    ${s.home?actionIcon('config','活动设置','settings'):''}</div>`
  const pct=Math.max(0,Math.min(100,(clock(c)-c.start)*100/(c.end-c.start)))
  const rows=c.posts.map(p=>[postLink(p),h(p.platform),human(p.published),human(p.registered),human(latest(p)?.t),p.samples.length,
    h(ended?'已结束':paused?'已暂停':isAPI?'本地检查':!isMock?'手动导入':p.error|| (windowStart(c,p)>clock(c)?'等待采集':c.calls>=c.maxCalls?'额度用尽':'就绪')),human(p.retryAt)])
  return box('监测进度',`<div class="sectionline">${stateBadge(c)}<span>${date(c.start)} – ${date(c.end)} · ${pct.toFixed(1)}%</span></div><progress max="100" value="${pct}"></progress>
    <div class="numbers">${[['采样周期',c.intervalMinutes+' 分钟'],['最新采集',human(newest(c.posts))],[isMock?'模拟调用 / 上限':isAPI?'本地调用上限':'实际 API 调用',isMock?c.calls+' / '+c.maxCalls:isAPI?c.maxCalls:'0'],['记录快照',fmt(c.posts.reduce((n,p)=>n+p.samples.length,0))]].map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>`+
    hint(isMock?'使用独立模拟时钟，每次刷新推进一期。限流后按 1、2、4、8 期退避，可手动重试。每帖每次尝试都计入模拟上限。':
      isAPI?'网页只管理计划。开始、暂停、结束、调整计划和查看实际调用量必须在本地执行，网页不会控制已导出的任务。':'仅接收已有数据。暂停或结束后仍可补录监测窗内的历史 CSV。'),controls)+
    (isAPI?box('自托管采集',apiHelp(),small('sources','查看接入说明')):'')+
    box('帖子任务 · UTC',table(['帖子','平台','发布时间','登记时间','最近采集','快照','状态 / 原因','重试时间'],rows),small('add','登记帖子','add'))+
    box('活动记录 · UTC',table(['时间','操作','详情'],c.log.map(r=>[human(r.at),h(r.action),h(r.detail)])))
}
export const apiHelp=()=>`<p>登记 mastodon.social 本地公开原帖，下载计划。仅在本机为采集进程配置只读应用令牌，按仓库内的采集器说明运行。</p><pre>python3 -m collector init
python3 -m collector import ~/Downloads/plan.json
python3 -m collector start ID
python3 -m collector loop</pre><p>将 ID 换成导入返回的活动编号。另开终端运行下列命令，导出后在当前活动导入 CSV。</p><pre>python3 -m collector status
python3 -m collector history ID
python3 -m collector pause ID
python3 -m collector export ID ~/.social-trends/readings.csv</pre>${hint('恢复用 resume，永久结束用 end。计数对应点赞、回复和转嘟。网页不接收令牌，不自动同步进程状态。')}`
export function reportView(c){
  const {known,roi}=costs(c)
  return box('传播复盘报告',`<div class="paper"><div class="sectionline"><h2>${h(c.name)}</h2>${flags(c)}</div><p>${h(c.brief||c.topic||'暂无活动描述')}</p>
  ${line('监测窗口 · UTC',date(c.start)+' – '+date(c.end))}${line('已知费用 / 商业 ROI',money(known)+' / '+(roi==null?'暂无依据':fmt(roi)+'%'))}
  ${table(['平台','帖子','主要指标','最新一期','覆盖','待回应'],c.platforms.map(pl=>{
    const ps=c.posts.filter(p=>p.platform===pl),k=available(ps,pl)[0],r=summary(cohort(c,ps),k)
    return [h(pl),ps.length,metrics[k],fmt(r.n),r.count+'/'+ps.length,ps.flatMap(p=>p.feedback).filter(f=>f.flag&&!f.done).length]
  }))}<p>${h(c.note||'尚未填写团队复盘。可补充本次结论和下次行动。')}</p>${small('note','编辑复盘结论','edit')}</div>
  ${hint('完整报告含所有平台的分期趋势、样本覆盖、排行榜、成本、评论原文与任务记录。下载文件为明文，请仅在授权范围内分享。')}
  <div class="actions flow">${btn('report','下载完整报告 · Markdown','download','primary')}${btn('csv','快照 CSV')}${btn('comments','评论 CSV')}</div>`,small('preview','预览全文','posts'))
}
