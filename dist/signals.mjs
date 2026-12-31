// Fixed-rule checks over recorded samples. A hit asks a person to look, it is not proof.
import {increments,fmt,money,iso,valid,classify,clock} from './core.mjs'

export const bj=t=>t==null?'—':iso(t+28800000).slice(5,16).replace('-','/').replace('T',' ')
// All thresholds live here so that the page, the report and the docs agree.
export const rules={
  spikeTimes:8,       // an interval this many times the recent median is a spike
  spikeFloor:1000,    // and it must add at least this much reach
  burstFloor:3000,    // good news needs a higher bar, small waves are normal
  fakeShare:.3,       // interactions below 30% of the usual ratio look bought
  realShare:.6,       // at or above 60% the audience reacted as usual
  baseline:12,minBaseline:4,
  promoLift:1.5,promoFlat:1.2,promoShare:.5,promoPoints:3,
  bigAccount:100000
}
const sum=arr=>arr.reduce((a,b)=>a+b,0)
const mean=arr=>arr.length?sum(arr)/arr.length:null
const median=arr=>{const a=[...arr].sort((x,y)=>x-y),i=a.length>>1;return a.length%2?a[i]:(a[i-1]+a[i])/2}
const reachNames={reads:'阅读',impressions:'曝光',views:'浏览'}
const clockTime=t=>bj(t).slice(6)
const span=(a,b)=>bj(a)+' 到 '+(bj(a).slice(0,5)===bj(b).slice(0,5)?clockTime(b):bj(b))
const one=n=>n>=10?fmt(Math.round(n)):fmt(Math.round(n*10)/10)

export function reachKey(p){
  const order=p.platform==='X'?['impressions','views']:['reads','views','impressions']
  return order.find(k=>p.samples.some(s=>s[k]!=null))
}
// Pair every reach increment with the interactions gained at about the same time.
// Xiaohongshu readings can be queried a few minutes apart from interactions.
export function timeline(c,p){
  const key=reachKey(p)
  if(!key)return []
  const step=c.intervalMinutes*60000
  const lanes=['likes','saves','shares','reposts','quotes','bookmarks'].filter(k=>p.samples.some(s=>s[k]!=null)).map(k=>increments(c,p,k))
  return increments(c,p,key).map(row=>{
    const parts=lanes.map(lane=>lane.find(x=>Math.abs(x.to-row.to)<step/2)?.n)
    return {...row,acts:parts.length&&parts.every(n=>n!=null)?sum(parts):null,
      promoted:p.boostFrom!=null&&row.to>p.boostFrom&&row.from<(p.boostTo??Infinity)}
  })
}
const ratio=rows=>{
  const both=rows.filter(r=>r.n!=null&&r.acts!=null),reach=sum(both.map(r=>r.n))
  return reach>0?sum(both.map(r=>r.acts))/reach:null
}

export function spikes(c,p){
  const rows=timeline(c,p),found=[]
  rows.forEach((r,i)=>{
    if(r.n==null||r.promoted||r.n<rules.spikeFloor)return
    const base=rows.slice(0,i).filter(x=>x.n!=null&&!x.promoted).slice(-rules.baseline)
    if(base.length<rules.minBaseline)return
    const usual=median(base.map(x=>x.n))
    if(r.n<usual*rules.spikeTimes)return
    const rate=ratio(base),previous=found.at(-1)
    if(previous&&previous.to===r.from){
      previous.to=r.to;previous.keys.push(r.key);previous.n+=r.n
      previous.acts=previous.acts==null||r.acts==null?null:previous.acts+r.acts
    }else found.push({from:r.from,to:r.to,keys:[r.key],n:r.n,acts:r.acts,usual,rate})
  })
  return found.map(x=>{
    const expected=x.rate==null?null:x.rate*x.n
    const share=x.acts==null||expected==null||expected<5?null:x.acts/expected
    return {...x,expected,share,kind:share==null?'jump':share<rules.fakeShare?'fake':share>=rules.realShare?'burst':'jump'}
  }).filter(x=>x.kind!=='burst'||x.n>=rules.burstFloor)
}

export function promo(c,p){
  if(!(p.boost>0)&&p.boostFrom==null)return null
  if(p.boostFrom==null||p.boostTo==null)return {state:'pending'}
  const rows=timeline(c,p).filter(r=>r.n!=null)
  const inside=rows.filter(r=>r.from>=p.boostFrom&&r.to<=p.boostTo)
  const before=rows.filter(r=>r.to<=p.boostFrom).slice(-Math.max(rules.promoPoints,inside.length))
  const after=rows.filter(r=>r.from>=p.boostTo).slice(0,Math.max(rules.promoPoints,inside.length))
  if(inside.length<rules.promoPoints||before.length<rules.promoPoints)return {state:'short'}
  const was=mean(before.map(r=>r.n)),now=mean(inside.map(r=>r.n))
  const lift=was>0?now/was:null,rateBefore=ratio(before),rateInside=ratio(inside)
  const share=rateBefore>0&&rateInside!=null?rateInside/rateBefore:null
  const extra=Math.max(0,Math.round((now-was)*inside.length))
  const state=now<was*rules.promoFlat?'flat':share!=null&&share<rules.promoShare?'hollow':now<was*rules.promoLift?'weak':'ok'
  return {state,was,now,after:mean(after.map(r=>r.n)),lift,rateBefore,rateInside,share,extra,unit:p.boost>0&&extra?p.boost/extra:null}
}
export const promoStates={ok:'正常',weak:'提升不大',flat:'没起量',hollow:'互动没跟上',short:'数据不够',pending:'缺投流时段'}

export function mentionEffect(c,p,m){
  const rows=timeline(c,p).filter(r=>r.n!=null)
  const before=rows.filter(r=>r.to<=m.t).slice(-3),after=rows.filter(r=>r.from>=m.t).slice(0,3)
  return before.length===3&&after.length===3?{before:mean(before.map(r=>r.n)),after:mean(after.map(r=>r.n))}:null
}
export const mentionKinds=['引用','转发','评论'],tones=['正向','负向','中性']
// One entry typed in by a person. The page and the team backend share these checks.
export function noteMention(c,p,row,now=clock(c)){
  const {t,account,followers,kind,tone,text}=row
  valid(typeof account==='string'&&account&&account.length<=100&&typeof text==='string'&&text&&text.length<=500,'请填写账号和原话，原话不超过 500 字。')
  valid(Number.isSafeInteger(followers)&&followers>=0&&followers<=1e9,'粉丝数请填 0 或正整数。')
  valid(mentionKinds.includes(kind)&&tones.includes(tone),'请重新选择形式和态度。')
  valid(Number.isFinite(t)&&t<=now+60000&&t>=(p.published??-Infinity),'时间要晚于发帖时间，也不能晚于现在。')
  valid((p.mentions??[]).length<300,'这篇帖子的记录已经满了。')
  valid(!(p.mentions??[]).some(m=>!m.hidden&&m.t===t&&m.account===account),'这条已经登记过了。')
  p.mentions=[...(p.mentions??[]),{id:crypto.randomUUID(),t,account,followers,kind,tone,text}]
}
// Entries found by the scheduler. The same account and form is recorded once per post.
export function foundMention(p,row,now){
  const list=p.mentions??=[]
  const id=row.kind==='转发'||!row.text&&row.kind==='引用'?(row.kind==='转发'?'rt-':'qt-')+row.account.slice(1).toLowerCase():'x-'+row.id
  const bare=list.find(m=>m.id==='qt-'+row.account.slice(1).toLowerCase())
  if(row.kind==='引用'&&bare){
    // XPOZ names the account first and sends the wording in another list.
    if(row.text&&!bare.text)Object.assign(bare,{text:row.text,t:row.at??bare.t,tone:classify(row.text).tone})
    return false
  }
  if(row.followers==null||list.length>=200||list.some(m=>m.id===id))return false
  list.push({id,t:Math.max(p.published??0,Math.min(now,row.at??now)),account:row.account,followers:row.followers,kind:row.kind,
    tone:row.text?classify(row.text).tone:'中性',text:row.text||'',auto:true})
  return true
}
const followers=n=>n>=10000?one(n/10000)+' 万':fmt(n)

export const signalNames={fake:'疑似刷量',jump:'突然上涨',burst:'自然爆发',promoBad:'投流异常',promoGood:'投流正常',praise:'大 V 认可',criticism:'大 V 批评',mention:'大 V 提到'}
export function signals(c){
  const list=[]
  for(const p of c.posts){
    if(p.samples.length){
      const name=reachNames[reachKey(p)]
      const add=(kind,level,at,from,text,tip)=>list.push({id:[kind,p.id,from].join('|'),kind,level,at,from,p,text,tip})
      const each=c.intervalMinutes+' 分钟'
      for(const s of spikes(c,p)){
        const minutes=Math.round((s.to-s.from)/60000)
        const head=span(s.from,s.to)+'，'+minutes+' 分钟多了 '+fmt(s.n)+' 次'+name+'，之前每 '+each+'一般是 '+fmt(Math.round(s.usual))+' 次。'
        if(s.kind==='fake')add('fake','alert',s.to,s.from,head+'点赞、收藏这些互动只多了 '+fmt(s.acts)+' 个，按平时的比例应该有 '+fmt(Math.round(s.expected))+' 个左右。',
          '先别结尾款。让博主提供后台的阅读来源截图，确认有没有推送、转载或搜索带来的流量。')
        else if(s.kind==='burst')add('burst','good',s.to,s.from,head+'互动也多了 '+fmt(s.acts)+' 个，和'+name+'一起涨。','看看是谁转发的，内容可以考虑再用一次。')
        else add('jump','watch',s.to,s.from,head+(s.share==null?'这段时间没有可以对照的互动数据。':'互动多了 '+fmt(s.acts)+' 个，比平时的比例低一些。'),'先看看流量从哪来，再决定要不要找博主核实。')
      }
      const r=promo(c,p)
      if(r&&['ok','flat','hollow'].includes(r.state)){
        const text='投流期间每 '+each+'平均 '+fmt(Math.round(r.now))+' 次'+name+'，投流前是 '+fmt(Math.round(r.was))+' 次'
        if(r.state==='ok')add('promoGood','good',p.boostTo,p.boostFrom,text+'，互动也跟着涨。'+(r.unit?'每多一次'+name+'约花 '+money(r.unit)+'。':''),'可以参考这篇的内容和投放时段。')
        else if(r.state==='flat')add('promoBad','alert',p.boostTo,p.boostFrom,(p.boost>0?'花了 '+money(p.boost)+'，':'')+text+'，基本没起量。','去投放后台看预算有没有花出去、人群有没有选对。')
        else add('promoBad','alert',p.boostTo,p.boostFrom,text+'，但互动比例只有平时的 '+fmt(Math.round(r.share*100))+'%。','核对投放人群，看看是不是推给了不相关的人。')
      }
    }
    for(const m of p.mentions??[]){
      if(m.hidden||m.followers<rules.bigAccount)continue
      const kind=m.tone==='正向'?'praise':m.tone==='负向'?'criticism':'mention'
      const effect=reachKey(p)?mentionEffect(c,p,m):null
      const text=m.account+'（'+followers(m.followers)+'粉丝）'+m.kind+'了这篇'+(m.text?'：“'+m.text+'”':'，没有附加文字。')+
        (effect&&kind!=='criticism'&&effect.after>effect.before*1.2?' 之后的 3 个时段里，每 '+c.intervalMinutes+' 分钟的'+reachNames[reachKey(p)]+'从 '+fmt(Math.round(effect.before))+' 涨到 '+fmt(Math.round(effect.after))+'。':'')
      list.push({id:[kind,p.id,m.id].join('|'),kind,level:kind==='praise'?'good':kind==='criticism'?'alert':'watch',at:m.t,from:m.t,p,text,
        tip:kind==='praise'?'尽快回复感谢，也可以问问对方愿不愿意授权转载。':kind==='criticism'?'先和产品确认事实，再由官号公开回应，别拖太久。':'看看对方的态度，再决定要不要回复。'})
    }
  }
  const order={alert:0,watch:1,good:2}
  return list.map(x=>({...x,done:!!c.checked?.[x.id]})).sort((a,b)=>a.done-b.done||order[a.level]-order[b.level]||b.at-a.at)
}
