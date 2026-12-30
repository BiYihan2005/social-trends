import {canonical, encode} from './csv.mjs'

export const metrics = {views:'浏览量',reads:'阅读量',impressions:'曝光量',likes:'点赞',comments:'评论',saves:'收藏',shares:'分享',reposts:'转发'}
export const kinds = {official:'官方发布',paid:'付费合作',partner:'非付费合作',organic:'自然传播',unknown:'待确认'}
export const states = {active:'监测中',paused:'已暂停',ended:'已结束',waiting:'待开始'}
export const profiles = {
  '小红书':['views','likes','comments','saves','shares'],
  'X':['impressions','likes','comments','reposts'],
  'B站':['views','likes','comments','saves','shares'],
  '公众号':['reads','likes','comments','shares'],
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
  return {id:identifier(),name:'',brand:'',product:'',topic:'',brief:'',official:'',keywords:'',platforms:['小红书'],source:'csv',demo:false,
    launch:now,finish:now+7*86400000,start:now,end:now+7*86400000,now,state:'active',intervalMinutes:60,maxCalls:1000,calls:0,budget:null,extra:0,profit:null,confirmed:false,
    weights:{likes:1,comments:3,saves:0,shares:0,reposts:0},target:1000,posts:[],log:[],note:'',...opts}
}
export function validate(c){
  valid(c.name.trim()&&c.platforms.length,'填写活动名称和目标平台')
  valid(c.launch<c.finish&&c.start<c.end,'结束时间必须晚于开始时间')
  valid(Number.isInteger(c.intervalMinutes)&&c.intervalMinutes>=5 && Number.isInteger(c.maxCalls)&&c.maxCalls>=1,'采样间隔至少 5 分钟，调用上限为正整数')
  valid(c.posts.every(p=>c.platforms.includes(p.platform)&&[...p.samples,...p.feedback].every(s=>s.t>=c.start&&s.t<=c.end&&(p.published==null||p.published<=s.t))), '不能移除已有帖子的平台或把已采样数据移出监测窗口')
  return c
}
export function register(c,data,registered=clock(c)){
  const {platform}=data, url=canonical(data.url,platform)
  valid(c.platforms.includes(platform),'请选择活动已配置的平台')
  if(c.source==='api') valid(platform==='Mastodon'&&/^https:\/\/mastodon\.social\/@[\w]+\/\d+$/.test(url),'本地采集仅支持 mastodon.social 的公开帖标准链接')
  valid(!c.posts.some(p=>p.url===url||c.source==='api'&&p.url.split('/').pop()===url.split('/').pop()),'此帖子已登记，重复链接已拦截')
  const p={id:identifier(),platform,url,registered,account:data.account||'',title:data.title||'',published:data.published??null,
    kind:data.kind||'unknown',cost:data.cost??null,deal:data.deal||'',boostFrom:data.boostFrom??null,boostTo:data.boostTo??null,
    samples:[],feedback:[],error:'',failures:0,retryAt:null}
  c.posts.push(p)
  return p
}
export function label(p){return p.title||p.account||p.url}
export function windowStart(c,p){return Math.max(c.start,p.published??p.registered,p.registered)}
export const boosted=(p,t0,t1)=>p.boostFrom!=null&&p.boostTo!=null&&p.boostFrom<=t1&&p.boostTo>=t0
export const latest=p=>last(p.samples)
export function delta(p,i,k,c){
  const a=p.samples[i-1],b=p.samples[i]
  if(!a||!b||a[k]==null||b[k]==null||b[k]<a[k]||b.source!==a.source||
      Math.abs((b.t-a.t)/(c.intervalMinutes*60000)-1)>0.2)return null
  return b[k]-a[k]
}
export function observations(p,k,c){
  const i=p.samples.length-1,b=latest(p),a=p.samples[i-1]
  if(!b||b[k]==null)return '缺少指标'
  if(!a)return '首次观测'
  if(boosted(p,a.t,b.t))return '与投流重叠'
  if(a[k]!=null&&b[k]<a[k])return '累计回调'
  const d=delta(p,i,k,c)
  if(d==null)return '间隔或口径不符'
  const base=p.samples.slice(0,i).map((s,j)=>boosted(p,p.samples[j-1]?.t??s.t,s.t)?null:delta(p,j,k,c)).filter(n=>n!=null).slice(-8).sort((a,b)=>a-b)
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
    valid(original.source==='api'?r.provider==='mastodon':!r.provider,line+'来源与活动不符，请分开导入')
    let p=c.posts.find(p=>p.url===r.url)
    if(c.source==='api')valid(p&&t>=windowStart(c,p),line+'本地采样必须对应已登记的有效任务')
    if(!p)p=register(c,{...r,published})
    valid(p.platform===r.platform,line+'同一链接平台冲突')
    if(!indexed.has(p))indexed.set(p,new Map(p.samples.map(s=>[s.t,s])))
    for(const [key,val] of Object.entries({account:r.account,title:r.title,cost:r.cost,published,kind:r.kind})){
      if(val==null||val===''||(key==='kind'&&val==='unknown'))continue
      if(key==='title'&&p.title)continue
      if(c.source==='api'&&key==='published'&&Math.floor(p.published/60000)===Math.floor(val/60000))p.published=val
      if(c.source==='api'&&key==='account'&&p.account.replace(/^@/,'').toLowerCase()===val.toLowerCase())p.account=val
      valid(p[key]==null||p[key]===''||(key==='kind'&&p.kind==='unknown')||p[key]===val,line+'帖子元数据冲突，请先核对')
      p[key]=val
    }
    valid(p.published==null||p.published<=t,line+'发布时间晚于采集时间')
    let sample=indexed.get(p).get(t),hasData=false
    const extra=counterKeys.filter(k=>r[k]!=null)
    if(c.source==='api')valid(extra.every(k=>['likes','comments','reposts'].includes(k))&&!r.comment,line+'本地接口不提供这些字段')
    if(extra.length){
      if(!sample){
        sample={t,source:r.provider||'csv'}
        indexed.get(p).set(t,sample);p.samples.push(sample);added++;hasData=true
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
    valid(p.published==null||[...p.samples,...p.feedback].every(s=>s.t>=p.published),'已有快照或评论早于发布时间')
  }
  const msg=`新增 ${added} 个快照、${notes} 条评论，跳过 ${repeated} 条重复记录`
  event(c,'导入 CSV',msg)
  return {c,msg}
}
export function plan(c){
  valid(c.source==='api'&&!c.demo&&c.posts.length&&['active','waiting'].includes(status(c)),'请在有效的本地 API 活动中登记公开帖并启用计划')
  valid(c.posts.length<=1000&&c.posts.every(p=>windowStart(c,p)<c.end),'最多 1000 个任务，且须在监测截止前登记和发布')
  return {version:1,id:c.id,name:c.name,source:'api',start:iso(c.start),end:iso(c.end),intervalMinutes:c.intervalMinutes,maxCalls:c.maxCalls,
    posts:c.posts.map(p=>({url:p.url,registeredAt:iso(p.registered),publishedAt:p.published==null?null:iso(p.published)}))}
}
export function score(c,s){
  const active=Object.entries(c.weights).filter(([,w])=>w>0)
  if(!active.length||active.some(([k])=>s?.[k]==null))return null
  return round(100*Math.min(1,active.reduce((n,[k,w])=>n+s[k]*w,0)/c.target))
}
export function costs(c){
  const missing=c.posts.filter(p=>p.cost==null&&!['organic','partner','official'].includes(p.kind))
  const known=round(c.posts.reduce((n,p)=>n+(p.cost??0),c.extra??0))
  const roi=c.confirmed&&!missing.length&&known>0&&c.profit!=null?(c.profit-known)*100/known:null
  return {known,missing:missing.length,roi}
}
export function efficiency(c,platform,k){
  const subset=cohort(c,c.posts.filter(p=>p.platform===platform)).filter(p=>p.cost>0&&latest(p)?.[k]!=null)
  const spend=sum(subset.map(p=>p.cost)),value=sum(subset.map(p=>latest(p)[k]))
  return {count:subset.length,spend,value,unit:value?spend/value:null}
}
export function ranking(c,platform,k='likes',posts=c.posts){
  return posts.filter(p=>p.platform===platform).map(p=>({p,n:k==='score'?score(c,latest(p)):latest(p)?.[k]??null}))
    .sort((a,b)=>(b.n??-1)-(a.n??-1))
}
// Align observations to fixed intervals anchored at the campaign start.
export const bucket=(c,t)=>c.start+Math.floor((t-c.start)/(c.intervalMinutes*60000))*c.intervalMinutes*60000
export function cohort(c,posts){
  const t=posts.reduce((t,p)=>Math.max(t,latest(p)?.t??-1),-1)
  const start=bucket(c,t)
  return posts.map(p=>({...p,samples:(latest(p)?.t??-Infinity)>=start?p.samples:[]}))
}
export function series(c,posts,k,mode='total'){
  const buckets=new Map()
  for(const p of posts){
    const index=new Map()
    p.samples.forEach((s,i)=>index.set(bucket(c,s.t),i))
    for(const [key,i] of index){
      const point=buckets.get(key)||{t:key,n:null,count:0}
      const value=mode==='delta'?delta(p,i,k,c):p.samples[i][k]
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
  const times=posts.filter(p=>latest(p)?.[k]!=null).map(p=>latest(p).t)
  return {n:sum(values),count:values.length,from:times.length?Math.min(...times):null,to:times.length?Math.max(...times):null}
}
export function csvExport(c){
  const rows=[['dataset','campaign','platform','url','account','title','kind','cost','publishedAt','registeredAt','collectedAt','source',...counterKeys]]
  for(const p of c.posts)for(const s of p.samples.length?p.samples:[null]){
    rows.push([c.source==='mock'?'Demo Data':'User Data',c.name,p.platform,p.url,p.account,p.title,p.kind,p.cost,p.published==null?'':iso(p.published),iso(p.registered),s?iso(s.t):'',s?.source,...counterKeys.map(k=>s?.[k])])
  }
  return encode(rows)
}

