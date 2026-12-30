import {canonical, encode} from './csv.mjs'

export const metrics = {views:'浏览量',reads:'阅读量',impressions:'曝光量',likes:'点赞',comments:'评论',saves:'收藏',shares:'分享',reposts:'转发',quotes:'引用',bookmarks:'书签',wow:'在看'}
export const kinds = {official:'官方发布',paid:'付费合作',partner:'非付费合作',organic:'自然传播',unknown:'待确认'}
export const states = {active:'监测中',paused:'已暂停',ended:'已结束',waiting:'待开始'}
export const profiles = {
  '小红书':['reads','likes','comments','saves','shares'],
  'X':['impressions','likes','comments','reposts','quotes','bookmarks'],
  'B站':['views','likes','comments','saves','shares'],
  '公众号':['reads','likes','comments','shares','wow','saves'],
  '微博':['reads','likes','comments','reposts'],
  Mastodon:['likes','comments','reposts'],YouTube:['views','likes','comments']
}
export const counterKeys = [...Object.keys(metrics),'followers']
export const iso = t=>new Date(t).toISOString()
export const stamp = t=> t ? iso(t).replace('T',' ').slice(5,16) : '—'
export const last = arr=>arr[arr.length-1]
export const sum = arr=>arr.length ? arr.reduce((a,b)=>a+b,0) : null
export const round = n=>Math.round(n*100)/100
export const fmt = n=>n==null?'—':round(n).toLocaleString('en-US')
export const money = n=>n==null?'—':'¥'+fmt(n)
export const valid=(condition,msg)=>{if(!condition)throw new Error(msg)}
const identifier=()=>crypto.randomUUID()
export const clock=c=>c.source==='mock'?c.now:Date.now()
export const status=(c,t=clock(c))=>c.state==='ended'||t>c.end?'ended':c.state==='paused'?'paused':t<c.start?'waiting':'active'
export function change(c,next){
  valid(status(c)!=='ended' && (next==='ended'||(c.state==='paused'?next==='active':next==='paused')), '当前状态无法执行此操作')
  c.state=next
  event(c,states[next])
}
export function event(c,action,detail='',at=clock(c)){
  c.log.unshift({at,action,detail})
  c.log.length=Math.min(300,c.log.length)
}
export function campaign(opts={}){
  const now=Date.now()
  return {id:identifier(),name:'',brand:'',product:'',topic:'',brief:'',official:'',keywords:'',platforms:['小红书'],xProvider:'twittrapi',features:[],source:'csv',demo:false,
    launch:now,finish:now+7*86400000,start:now,end:now+7*86400000,now,state:'active',intervalMinutes:20,windowHours:48,followerSamples:[],officials:{},maxCalls:1000,calls:0,budget:null,extra:0,profit:null,confirmed:false,
    weights:{likes:1,comments:3,saves:0,shares:0,reposts:0},target:1000,posts:[],log:[],note:'',...opts}
}
export function validate(c){
  valid(c.name.trim()&&c.platforms.length,'填写活动名称和目标平台')
  valid(c.launch<c.finish&&c.start<c.end,'结束时间必须晚于开始时间')
  valid(Number.isInteger(c.intervalMinutes)&&c.intervalMinutes>=5 && Number.isInteger(c.maxCalls)&&c.maxCalls>=1,'采样间隔至少 5 分钟，调用上限为正整数')
  valid(c.posts.every(p=>c.platforms.includes(p.platform)&&[...p.samples,...p.feedback].every(s=>s.t>=c.start&&s.t<=c.end&&(!s.readAt||s.readAt>=Math.max(c.start,p.published??0))&&(p.published==null||p.published<=s.t))), '不能移除已有帖子的平台或把已采样数据移出监测窗口')
  return c
}
export function register(c,data,registered=clock(c)){
  const {platform}=data, url=canonical(data.url,platform)
  valid(c.platforms.includes(platform),'请选择活动已配置的平台')
  if(c.source==='api'){
    if(platform==='小红书')valid(/^https:\/\/www\.xiaohongshu\.com\/explore\/[a-f0-9]{24}$/.test(url),'请在浏览器打开笔记，复制含 explore 和笔记编号的完整链接。短链接不能直接采集。')
    else if(platform==='公众号'){
      const link=new URL(url),q=link.searchParams
      valid(link.host==='mp.weixin.qq.com'&&(/^\/s\/[\w-]{5,128}$/.test(link.pathname)&&!link.search||
        link.pathname==='/s'&&[...q.keys()].join(',')==='__biz,idx,mid,sn'&&/^\d+$/.test(q.get('idx'))&&/^\d+$/.test(q.get('mid'))&&[...q.values()].every(v=>/^[\w+=.-]+$/.test(v))),'请从公众号文章右上角复制完整的公开文章链接。')
    }else if(platform==='X')valid(/^https:\/\/x\.com\/i\/status\/[1-9]\d{0,19}$/.test(url),'请复制含 status 和数字帖号的 X 原帖链接。')
    else valid(platform==='Mastodon'&&/^https:\/\/mastodon\.social\/@[\w]+\/\d+$/.test(url),'请选择小红书、公众号或 X。')
  }
  valid(!c.posts.some(p=>p.url===url||c.source==='api'&&platform==='Mastodon'&&p.platform===platform&&p.url.split('/').pop()===url.split('/').pop()),'此帖子已登记，重复链接已拦截')
  const p={id:identifier(),platform,url,registered,account:data.account||'',title:data.title||'',published:data.published??null,
    userId:data.userId||'',kind:data.kind||'unknown',cost:data.cost??null,boost:data.boost??null,deal:data.deal||'',boostFrom:data.boostFrom??null,boostTo:data.boostTo??null,
    samples:[],feedback:[],error:'',failures:0,retryAt:null}
  c.posts.push(p)
  return p
}
export function label(p){return p.title||p.account||p.url}
export function windowStart(c,p){return Math.max(c.start,p.published??p.registered,p.registered)}
export const windowEnd=(c,p)=>Math.min(c.end,(p.published??p.registered)+(c.windowHours??48)*3600000)
export const spend=p=>sum([p.cost,p.boost].filter(v=>v!=null))
export const boosted=(p,t0,t1)=>p.boostFrom!=null&&p.boostTo!=null&&p.boostFrom<=t1&&p.boostTo>=t0
export const latest=p=>last(p.samples)
// A reading may arrive in a later batch. Its timestamp is the query time.
const measuredAt=(s,k)=>k==='reads' ? s.readAt??s.t : s.t
const hasInteraction=s=>counterKeys.some(k=>k!=='reads'&&k!=='followers'&&s[k]!=null)
function metricSamples(p,k){
  if(p.platform!=='小红书'||k==='followers')return p.samples
  if(k!=='reads')return p.samples.filter(hasInteraction)
  const times=new Map()
  for(const s of p.samples){
    if(s.reads==null)continue
    const t=measuredAt(s,k),old=times.get(t)
    const conflict=old&&(old.source!==s.source||old.reads!==s.reads)
    times.set(t,{t,source:s.source,reads:conflict?null:s.reads})
  }
  return [...times.values()].sort((a,b)=>a.t-b.t)
}
function difference(a,b,k,c){
  if(!a||!b||a[k]==null||b[k]==null||b[k]<a[k]||b.source!==a.source||
      Math.abs((measuredAt(b,k)-measuredAt(a,k))/(c.intervalMinutes*60000)-1)>0.2)return null
  return b[k]-a[k]
}
export function delta(p,i,k,c){
  const a=p.samples[i-1],b=p.samples[i]
  // A raw snapshot row must not display an older interval's reading increment.
  if(b&&k==='reads'&&bucket(c,measuredAt(b,k))!==bucket(c,b.t))return null
  return difference(a,b,k,c)
}
export function observations(p,k,c){
  const samples=metricSamples(p,k),i=samples.length-1,b=last(samples),a=samples[i-1]
  if(!b||b[k]==null)return '缺少指标'
  if(!a)return '首次观测'
  if(boosted(p,a.t,b.t))return '与投流重叠'
  if(a[k]!=null&&b[k]<a[k])return '累计回调'
  const d=difference(a,b,k,c)
  if(d==null)return '间隔或口径不符'
  const base=samples.slice(0,i).map((s,j)=>boosted(p,samples[j-1]?.t??s.t,s.t)?null:difference(samples[j-1],s,k,c)).filter(n=>n!=null).slice(-8).sort((a,b)=>a-b)
  if(base.length>=4&&d>Math.max(10,(base[Math.floor(base.length/2)]+base[Math.floor((base.length-1)/2)])*1.5))return '增长突增 · 待核查'
  return '可比'
}
export function classify(text){
  const tags=[['价格',/价|收费|免费|订阅|付费|套餐|会员|price/i],['隐私',/隐私|本地|上传|权限|安全|加密/],['体验',/慢|快|延迟|同步|闪退|卡顿|识别|错误|准确/],['功能',/转写|录音|总结|导出|翻译|支持|分享|模板|集成/],['使用咨询',/如何|请问|怎么|在哪|链接|吗|？|\?/]]
  const topics=tags.filter(([,re])=>re.test(text)).map(([t])=>t)
  const negative=/不准|太贵|太慢|延迟|出错|失败|闪退|担心|卡顿|丢了|错误|难用|失望|崩溃/.test(text)
  const positive=/好用|喜欢|省时|方便|不错|惊喜|真快|清楚|很准|好评|很棒|推荐/.test(text)
  return {topics:topics.length?topics:['其他'],tone:negative?'负向':positive?'正向':'中性',flag:negative||topics.includes('使用咨询')}
}
export function feedback(p,text,t,id){
  if(!text)return false
  const key=id?'id:'+id:'text:'+text.trim().replace(/\s+/g,' ')
  const exists=p.feedback.find(f=>f.key===key)
  if(exists){valid(exists.text===text||!id,'同一评论 ID 内容冲突，未导入');return false}
  p.feedback.push({id:identifier(),key,text,t,...classify(text),done:false,reviewed:false})
  return true
}
export function importRows(original,rows){
  valid(original.source!=='mock','模拟活动不接受真实数据，请另建 CSV 活动')
  valid(rows.length,'没有数据行')
  const c=structuredClone(original), indexed=new Map()
  let added=0,notes=0,repeated=0
  for(const [i,r] of rows.entries()){
    const line=`第 ${i+2} 条记录 · `,t=Date.parse(r.collectedAt),published=r.publishedAt?Date.parse(r.publishedAt):null
    valid(c.platforms.includes(r.platform),line+'平台未在活动设置中启用')
    valid(t>=c.start&&t<=c.end,line+'采集时间不在监测窗口内，请检查活动日期')
    valid(t<=Date.now()+60000,line+'采集时间在未来')
    const origin={X:c.xProvider||'twittrapi',小红书:'tikhub',公众号:'tikhub',Mastodon:'mastodon'}[r.platform]
    valid(original.source==='api'?!!origin&&r.provider===origin:!r.provider,line+'来源与活动不符，请分开导入')
    let p=c.posts.find(p=>p.url===r.url)
    if(c.source==='api')valid(p&&t>=windowStart(c,p),line+'本地采样必须对应已登记的有效任务')
    if(!p)p=register(c,{...r,published})
    valid(p.platform===r.platform,line+'同一链接平台冲突')
    if(!indexed.has(p))indexed.set(p,new Map(p.samples.map(s=>[s.t,s])))
    for(const [key,val] of Object.entries({account:r.account,title:r.title,cost:r.cost,boost:r.boost,published,kind:r.kind})){
      if(val==null||val===''||(key==='kind'&&val==='unknown'))continue
      if(key==='title'&&p.title||c.source==='api'&&r.platform!=='Mastodon'&&key==='account'&&p.account)continue
      if(c.source==='api'&&key==='published'&&Math.floor(p.published/60000)===Math.floor(val/60000))p.published=val
      if(c.source==='api'&&key==='account'&&p.account.replace(/^@/,'').toLowerCase()===val.toLowerCase())p.account=val
      valid(p[key]==null||p[key]===''||(key==='kind'&&p.kind==='unknown')||p[key]===val,line+'帖子元数据冲突，请先核对')
      p[key]=val
    }
    valid(p.published==null||p.published<=t,line+'发布时间晚于采集时间')
    let sample=indexed.get(p).get(t),hasData=false
    const extra=counterKeys.filter(k=>r[k]!=null)
    if(c.source==='api'){
      const allowed={mastodon:['likes','comments','reposts'],tikhub:['reads','likes','comments','shares','saves',r.platform==='公众号'?'wow':'followers'],twittrapi:['views','likes','comments','reposts','quotes','bookmarks','followers'],xpoz:['impressions','likes','comments','reposts','quotes','bookmarks','followers']}[origin]
      valid(extra.every(k=>allowed.includes(k))&&(!r.comment||origin!=='mastodon'&&c.features?.includes('comments')),line+'所选服务或计划不提供这些字段')
      if(origin!=='mastodon'){
        valid(r.followers==null||p.kind==='official'&&c.features?.includes('followers'),line+'未开启该官号的粉丝监测')
        valid(r.platform!=='小红书'||r.reads==null||c.features?.includes('readings'),line+'未开启小红书独立阅读采集')
      }
    }
    valid(r.platform!=='公众号'||r.boost==null,line+'公众号不使用投流费，请核对费用')
    if(r.readAt)valid(r.platform==='小红书'&&r.reads!=null&&Date.parse(r.readAt)<=t&&Date.parse(r.readAt)>=Math.max(c.start,p.published??0),line+'阅读观测时间不合法')
    if(c.source==='api'&&r.followers!=null&&extra.length===1){
      const account=p.account||r.account
      valid(account,line+'请填写官号名称')
      const prev=c.followerSamples.find(s=>s.t===t&&s.platform===p.platform&&s.account===account)
      if(!prev){c.followerSamples.push({t,platform:p.platform,account,n:r.followers,source:r.provider});added++;hasData=true}
      else valid(prev.n===r.followers,line+'同一时间的粉丝记录矛盾')
    }else if(extra.length){
      if(!sample){
        sample={t,source:r.provider||'csv'}
        indexed.get(p).set(t,sample);p.samples.push(sample);added++;hasData=true
      }
      if(r.readAt){
        valid(sample.readAt==null||sample.readAt===Date.parse(r.readAt),line+'阅读查询时间冲突')
        sample.readAt=Date.parse(r.readAt)
      }
      for(const k of extra){
        valid(sample[k]==null||sample[k]===r[k],line+'同一采集时刻的累计值冲突')
        if(sample[k]==null)hasData=true
        sample[k]=r[k]
      }
    }
    if(feedback(p,r.comment,t,r.commentId)){notes++;hasData=true}
    valid(extra.length||r.comment,line+'至少需要一项指标或评论文本')
    if(!hasData)repeated++
  }
  for(const p of indexed.keys()){
    p.samples.sort((a,b)=>a.t-b.t)
    valid(p.published==null||[...p.samples,...p.feedback].every(s=>(s.readAt??s.t)>=p.published),'已有快照、阅读查询或评论早于发布时间')
  }
  const msg=`新增 ${added} 个快照、${notes} 条评论，跳过 ${repeated} 条重复记录`
  event(c,'导入 CSV',msg)
  return {c,msg}
}
export function plan(c){
  valid(c.source==='api'&&!c.demo&&c.posts.length&&['active','waiting'].includes(status(c)),'请在有效的本地 API 活动中登记公开帖并启用计划')
  valid(c.posts.length<=1000&&c.posts.every(p=>windowStart(c,p)<c.end),'最多 1000 个任务，且须在监测截止前登记和发布')
  const legacy=c.platforms.length===1&&c.platforms[0]==='Mastodon'
  valid(legacy||c.platforms.every(k=>['小红书','公众号','X'].includes(k)),'请将不同版本的采集计划分开创建')
  const features=[...new Set(c.features||[])]
  const xProvider=c.xProvider||'twittrapi'
  valid(['twittrapi','xpoz'].includes(xProvider)&&features.every(k=>['comments','readings','followers'].includes(k)),'请核对采集选项')
  const posts=c.posts.map(p=>{
    const row={url:p.url,registeredAt:iso(p.registered),publishedAt:p.published==null?null:iso(p.published)}
    if(legacy)return row
    const official=p.kind==='official', track=official&&features.includes('followers')
    const account=track&&p.platform==='X'?p.account.replace(/^@/,''):''
    const userId=track&&p.platform==='小红书'?p.userId||'':''
    if(track&&p.platform==='X')valid(/^[A-Za-z0-9_]{1,15}$/.test(account),'请在官方帖中填写 X 用户名')
    if(track&&p.platform==='小红书')valid(/^[a-f0-9]{24}$/i.test(userId)&&p.account,'请补充小红书官号名称和主页 ID')
    return {...row,official,account,userId}
  })
  return {version:legacy?1:2,id:c.id,name:c.name,source:'api',start:iso(c.start),end:iso(c.end),intervalMinutes:c.intervalMinutes,windowHours:c.windowHours,maxCalls:c.maxCalls,
    ...legacy?{}:{features,xProvider},posts}
}
export function score(c,s){
  const active=Object.entries(c.weights).filter(([,w])=>w>0)
  if(!active.length||active.some(([k])=>s?.[k]==null))return null
  return round(100*Math.min(1,active.reduce((n,[k,w])=>n+s[k]*w,0)/c.target))
}
export function costs(c){
  const missing=c.posts.filter(p=>p.cost==null&&!['organic','partner','official'].includes(p.kind))
  const known=round(c.posts.reduce((n,p)=>n+(spend(p)??0),c.extra??0))
  const roi=c.confirmed&&!missing.length&&known>0&&c.profit!=null?(c.profit-known)*100/known:null
  return {known,missing:missing.length,roi}
}
export function efficiency(c,platform,k){
  const subset=cohort(c,c.posts.filter(p=>p.platform===platform)).filter(p=>spend(p)>0&&latest(p)?.[k]!=null)
  const amount=sum(subset.map(spend)),value=sum(subset.map(p=>latest(p)[k]))
  return {count:subset.length,spend:amount,value,unit:value?amount/value:null}
}
export function ranking(c,platform,k='likes',posts=c.posts){
  return posts.filter(p=>p.platform===platform).map(p=>({p,n:k==='score'?score(c,latest(p)):latest(p)?.[k]??null}))
    .sort((a,b)=>(b.n??-1)-(a.n??-1))
}
// Align observations to fixed intervals anchored at the campaign start.
export const bucket=(c,t)=>c.start+Math.floor((t-c.start)/(c.intervalMinutes*60000))*c.intervalMinutes*60000
export function cohort(c,posts){
  const t=posts.reduce((t,p)=>Math.max(t,latest(p)?.t??-Infinity),-Infinity)
  const start=bucket(c,t)
  return posts.map(p=>{
    const rows=p.samples.filter(s=>s.t>=start)
    if(p.platform!=='小红书'||!rows.length)return {...p,samples:rows}
    // Expose only the two most recent observations within the current period.
    // Keep the raw histories on the original post, including late arrivals.
    const interaction=rows.findLast(hasInteraction)
    const reading=last(metricSamples({...p,samples:rows},'reads'))
    const current=reading&&reading.t>=start ? reading : null
    if(!interaction&&!current)return {...p,samples:[]}
    const sample={...(interaction??current),reads:current?.reads??null,readAt:current?.t??null}
    return {...p,samples:[sample]}
  })
}
export function series(c,posts,k,mode='total'){
  const buckets=new Map()
  for(const p of posts){
    const samples=metricSamples(p,k),index=new Map()
    // Preserve empty cells in periods with interactions but no matching read.
    for(const s of p.samples){
      const t=bucket(c,s.t)
      if(!buckets.has(t))buckets.set(t,{t,n:null,count:0})
    }
    samples.forEach((s,i)=>index.set(bucket(c,measuredAt(s,k)),i))
    for(const [key,i] of index){
      const point=buckets.get(key)||{t:key,n:null,count:0}
      const value=mode==='delta'?difference(samples[i-1],samples[i],k,c):samples[i][k]
      if(value!=null){point.n=(point.n??0)+value;point.count++}
      buckets.set(key,point)
    }
  }
  return [...buckets.values()].sort((a,b)=>a.t-b.t)
}
export function fans(posts){
  const groups=new Map()
  for(const p of posts){
    if(!p.account)continue
    const key=p.platform+'|'+p.account.trim().toLowerCase()
    if(!groups.has(key))groups.set(key,{account:p.account,posts:[],points:new Map()})
    const g=groups.get(key);g.posts.push(p)
    for(const s of p.samples)if(s.followers!=null){
      const old=g.points.get(s.t)
      g.points.set(s.t,old===undefined||old===s.followers?s.followers:null)
    }
  }
  return [...groups.values()].map(g=>({...g,data:[...g.points].map(([t,n])=>({t,n})).sort((a,b)=>a.t-b.t)}))
}
export function summary(posts,k){
  const values=posts.map(p=>latest(p)?.[k]).filter(n=>n!=null)
  const times=posts.filter(p=>latest(p)?.[k]!=null).map(p=>measuredAt(latest(p),k))
  return {n:sum(values),count:values.length,from:times.length?Math.min(...times):null,to:times.length?Math.max(...times):null}
}
export function csvExport(c){
  const rows=[['dataset','campaign','platform','url','account','title','kind','cost','boost','publishedAt','registeredAt','collectedAt','source',...counterKeys,'readAt']]
  for(const p of c.posts)for(const s of p.samples.length?p.samples:[null]){
    rows.push([c.source==='mock'?'Demo Data':'User Data',c.name,p.platform,p.url,p.account,p.title,p.kind,p.cost,p.boost,p.published==null?'':iso(p.published),iso(p.registered),s?iso(s.t):'',s?.source,...counterKeys.map(k=>s?.[k]),s?.readAt?iso(s.readAt):''])
  }
  return encode(rows)
}

