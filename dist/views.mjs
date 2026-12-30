import {hosted,account,cloudStatus} from './cloud.mjs'
import {apiSteps} from './guide.mjs'
import {spend,metrics,profiles,kinds,states,status,clock,fmt,money,label,score,costs,efficiency,series,summary,ranking,cohort,delta,latest,last,fans,windowEnd,windowStart,observations,iso} from './core.mjs'
import {esc as h,icon,btn,small,actionIcon,empty,table,box,select,field,area,pick,palette,badge,hint,line,panel,date,human,flower,dot,spark,chart} from './ui.mjs'
export const sources={
  csv:'我有 Excel 表格（导入 CSV）',
  ...hosted?{api:'网页自动采集'}:{portal:'网页自动采集（需团队工作区）',api:'本机采集（已有电脑助手）'},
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
    `<div class="actions">${select('rank',rankOpt,s.rank,'aria-label="排行方式"')}${short?detailLink(1,'查看全部'):c.state==='active'&&status(c)!=='ended'?small('add','登记帖子','add','primary'):''}</div>`)
}
function coverage(c,ps,current,k){
  const {count,from,to}=summary(current,k)
  return hint(`最新一期 · ${metrics[k]}覆盖 ${count}/${ps.length} 帖${from?' · '+human(from)+(to!==from?' 至 '+human(to):'')+' UTC':''}。每帖取期内最后一笔，新增只计相邻且口径一致的观测，缺测显示为 —。`)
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
    table(['采集时间 UTC','来源',...p.platform==='小红书'?['阅读查询 UTC']:[],...keys.map(k=>metrics[k]),'粉丝',metrics[keys[0]]+'增量'],p.samples.map((v,i)=>[
      human(v.t),h(v.source),...p.platform==='小红书'?[v.reads!=null?human(v.readAt??v.t):'—']:[],...keys.map(k=>fmt(v[k])),fmt(v.followers),fmt(delta(p,i,keys[0],c))
    ]).reverse())+hint('相邻时间偏差超过 20%、来源变化、回调或缺值均跳过增量。有至少 4 次基线时，高于近 8 个有效增量中位数的 3 倍且超过 10 才提示突增，排除投流重叠。')+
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
  }).join(''),badge(pending+' 条待回应','warm'))}${box('讨论主题',`<div class="tags">${[...topics].sort((a,b)=>b[1]-a[1]).map(([k,n])=>small('topic:'+k,k+' · '+n,'',s.topic===k?'tinted':'')).join('')||'暂无评论原文'}</div>`+hint('关键词初筛，可多标签。反讽、否定需复核，仅代表收录的评论样本。'),small('topic:全部','清除筛选'))}</div>`+
    box('用户反馈 · '+(s.interest||'')+' '+content.length,`<div class="sectionline">${choose(['全部','待回应','正向','中性','负向'].map(t=>['tone:'+t,t]),'tone:'+s.tone)}${s.focus?small('unfocus','取消单帖筛选','close'):''}</div>`+
    (content.map(f=>`<article class="feedback"><div><div class="meta">${badge(f.tone,f.tone==='负向'?'warm':f.tone==='正向'?'good':'')} ${h(f.topics.join(' · '))} · ${human(f.t)} · ${f.reviewed?'已复核':'规则初筛'}</div>
      <p>${h(f.text)}</p>${postLink(f.p)}</div><div class="actions">${small('review:'+f.id,'复核','edit')}${f.flag?small('done:'+f.id,f.done?'已处理':'标记已处理',f.done?'check':'',f.done?'':'tinted'):''}</div></article>`).join('')||empty('没有符合条件的评论原文。评论数量和可读样本分开统计。')),small('aihelp','用 AI 整理评论')+small('comments','导出全部评论','download'))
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
      table(['排名','帖子','分类','费用','评分'],ranking(c,s.platform,'score',current).map(({p,n},i,list)=>[n==null?'—':list.findIndex(r=>r.n===n)+1,postLink(p),tag(p.kind),money(spend(p)),fmt(n)])),small('rules','调整评分规则','settings','primary'))
}


export function tasks(c,s={}){
  const isMock=c.source==='mock',isAPI=c.source==='api',cloud=cloudMode(c)
  const ended=status(c)==='ended',paused=c.state==='paused'
  const disabled=ended||paused?'disabled':''
  // The cloud status panel already offers start, pause, resume and settings.
  const controls=cloud?`<div class="actions flow">${account.ready?small('sync','同步','sync'):''}${c.cloud&&!ended?small('end','结束活动','stop'):''}</div>`:
    `<div class="actions flow">${ended?'':small('pause',paused?'恢复活动':'暂停活动',paused?'play':'pause')+small('end','结束活动','stop')}
    ${isMock?btn('refresh','模拟刷新','sync','primary small',disabled)+btn('fail','模拟限流','','small',disabled)+btn('retry','重试失败任务','','small',disabled||(!c.posts.some(p=>p.error)?'disabled':''))
      :small('import','导入 CSV','source')+(isAPI?btn('plan','下载采集计划','download','primary small',disabled):'')}
    ${s.home?actionIcon('config','活动设置','settings'):''}</div>`
  const now=clock(c),pct=Math.max(0,Math.min(100,(now-c.start)*100/(c.end-c.start)))
  function taskState(p){
    if(cloud&&!c.cloud)return '未启动'
    if(ended||now>=windowEnd(c,p))return '已结束'
    if(paused)return '已暂停'
    if(cloud)return windowStart(c,p)>now?'等待采集':c.cloud.nextAt==null?'暂无后续计划':'跟踪期内'
    if(isAPI)return '本地检查'
    if(!isMock)return '手动导入'
    return p.error||(windowStart(c,p)>now?'等待采集':c.calls>=c.maxCalls?'额度用尽':'就绪')
  }
  const rows=c.posts.map(p=>[postLink(p),h(p.platform),human(p.published),human(p.registered),human(latest(p)?.t),p.samples.length,
    h(taskState(p)),human(cloud?windowEnd(c,p):p.retryAt)])
  const numbers=[['采样周期',c.intervalMinutes+' 分钟'],['最新采集 · UTC',human(cloud?c.cloud?.lastAt:newest(c.posts))],
    cloud?['最近尝试 · UTC',human(c.cloud?.lastAttemptAt)]:[isMock?'模拟调用 / 上限':isAPI?'本地调用上限':'实际 API 调用',isMock?c.calls+' / '+c.maxCalls:isAPI?c.maxCalls:'0'],
    ['记录快照',fmt(c.posts.reduce((n,p)=>n+p.samples.length,0))]]
  const note=cloud?'进度按监测窗口的时间计算。同步只读取工作区的最新结果，不会额外调用数据服务。':
    isMock?'使用独立模拟时钟，每次刷新推进一期。限流后按 1、2、4、8 期退避，可手动重试。每帖每次尝试都计入模拟上限。':
    isAPI?'网页只管理计划。开始、暂停、结束、调整计划和查看实际调用量必须在本地执行，网页不会控制已导出的任务。':'仅接收已有数据。暂停或结束后仍可补录监测窗内的历史 CSV。'
  return (cloud?cloudStatus(c):'')+
    box('监测进度',`<div class="sectionline">${stateBadge(c)}<span>${date(c.start)} – ${date(c.end)} · ${pct.toFixed(1)}%</span></div><progress max="100" value="${pct}"></progress>
    <div class="numbers">${numbers.map(([k,v])=>`<div><small>${k}</small><strong>${v}</strong></div>`).join('')}</div>`+hint(note),controls)+
    (isAPI&&!cloud?box('自动采集步骤',apiHelp(),small('sources','查看接入说明')):'')+
    box('帖子任务 · UTC',table(['帖子','平台','发布时间','登记时间','最近采集','快照','状态 / 原因',cloud?'计划截止':'重试时间'],rows))+
    box('活动记录 · UTC',table(['时间','操作','详情'],c.log.map(r=>[human(r.at),h(r.action),h(r.detail)])))
}
export const apiHelp=apiSteps
export function reportView(c){
  const {known,roi}=costs(c)
  return box('传播复盘报告',`<div class="paper"><div class="sectionline"><h2>${h(c.name)}</h2>${flags(c)}</div><p>${h(c.brief||c.topic||'暂无活动描述')}</p>
  ${cloudMode(c)?line('网页自动采集',c.cloud?'已用 '+fmt(c.calls)+' / '+fmt(c.maxCalls)+' 次 · 上次成功 '+human(c.cloud.lastAt)+' UTC':'未启动'):''}
  ${line('监测窗口 · UTC',date(c.start)+' – '+date(c.end))}${line('已知费用 / 商业 ROI',money(known)+' / '+(roi==null?'暂无依据':fmt(roi)+'%'))}
  ${table(['平台','帖子','主要指标','最新一期','覆盖','待回应'],c.platforms.map(pl=>{
    const ps=c.posts.filter(p=>p.platform===pl),k=available(ps,pl)[0],r=summary(cohort(c,ps),k)
    return [h(pl),ps.length,metrics[k],fmt(r.n),r.count+'/'+ps.length,ps.flatMap(p=>p.feedback).filter(f=>f.flag&&!f.done).length]
  }))}<p>${h(c.note||'尚未填写团队复盘。可补充本次结论和下次行动。')}</p>${small('note','编辑复盘结论','edit')}</div>
  ${hint('完整报告含所有平台的分期趋势、样本覆盖、排行榜、成本、评论原文与任务记录。下载文件为明文，请仅在授权范围内分享。')}
  <div class="actions flow">${btn('report','下载完整报告 · Markdown','download','primary')}${btn('csv','快照 CSV')}${btn('comments','评论 CSV')+btn('aihelp','用 AI 整理评论')}</div>`,small('preview','预览全文','posts'))
}
