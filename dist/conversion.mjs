// Optional business counts, such as API applications, next to the posting timeline.
import {signals,signalNames,bj} from './signals.mjs'
import {persistent,channelTag} from './alerts.mjs'
import {btn,small,esc as h,hint,box,table,field,empty} from './ui.mjs'
import {fmt,label,valid} from './core.mjs'

const day=86400000
const sum=arr=>arr.reduce((a,b)=>a+b,0),mean=arr=>arr.length?sum(arr)/arr.length:null
const show=n=>n==null?'—':fmt(Math.round(n*10)/10)
const percent=(a,b)=>a==null||!(b>0)?'—':(a>=b?'+':'')+fmt(Math.round(100*(a-b)/b))+'%'
export const stepOf=points=>points.length>1?Math.min(...points.slice(1).map((x,i)=>x.t-points[i].t)):3600000

export function mergeCounts(c,name,rows){
  valid(name&&name.length<=40,'请填写数据名称，不超过 40 个字。')
  const known=new Map((c.conversion?.points??[]).map(x=>[x.t,x.n]))
  let added=0,changed=0
  for(const {t,n} of rows){if(!known.has(t))added++;else if(known.get(t)!==n)changed++;known.set(t,n)}
  valid(known.size<=5000,'最多保留 5,000 条，请改用按天的数据。')
  c.conversion={name,points:[...known].map(([t,n])=>({t,n})).sort((a,b)=>a.t-b.t)}
  return '新增 '+added+' 条，更新 '+changed+' 条'
}
export function eventsOf(c){
  const first=c.posts.filter(p=>p.published!=null).sort((a,b)=>a.published-b.published)[0]
  return [...first?[{id:'first',t:first.published,name:'第一篇帖子发布',p:first,text:'活动从这篇帖子开始，图上从这里起算发帖后。'}]:[],
    ...signals(c).map(x=>({id:x.id,t:x.from,name:signalNames[x.kind],p:x.p,text:x.text}))].sort((a,b)=>a.t-b.t)
}
// Use only complete periods on either side of the event.
export function around(points,t,step=stepOf(points)){
  const before=points.filter(x=>x.t+step<=t&&x.t+step>t-4*step).slice(-3)
  const after=points.filter(x=>x.t>=t&&x.t<t+4*step).slice(0,3)
  if(before.length<3||after.length<3)return {before:null,after:null,dayAgo:null}
  const old=new Map(points.map(x=>[x.t,x.n])),same=after.map(x=>old.get(x.t-day))
  return {before:mean(before.map(x=>x.n)),after:mean(after.map(x=>x.n)),dayAgo:step<day&&same.every(n=>n!=null)?mean(same):null}
}
// Compare the first day after launch with the same clock hours one day earlier.
export function launchDay(points,first){
  const old=new Map(points.map(x=>[x.t,x.n]))
  const rows=points.filter(x=>x.t>=first&&x.t<first+day&&old.has(x.t-day))
  return rows.length?{hours:rows.length,now:sum(rows.map(x=>x.n)),was:sum(rows.map(x=>old.get(x.t-day)))}:null
}
function chart(c,events,open){
  const {points,name}=c.conversion,step=stepOf(points),from=points[0].t,to=points.at(-1).t+step
  const top=Math.max(1,...points.map(x=>x.n)),x=t=>100*(t-from)/(to-from)
  const first=events[0]?.t??Infinity
  const bars=points.map(v=>`<rect x="${x(v.t)}" width="${.82*x(from+step)}" y="${100-94*v.n/top}" height="${94*v.n/top}" fill="${v.t+step<=first?'#c3cbe6':'#4361ee'}"><title>${bj(v.t)}　${fmt(v.n)}</title></rect>`).join('')
  // Neighbouring marks take turns between two rows on narrow screens.
  let last=-100,up=false
  const visible=events.map((e,i)=>({...e,i})).filter(e=>e.t>=from&&e.t<=to).map(e=>{
    up=x(e.t)-last<10&&!up;last=x(e.t)
    return {...e,up}
  })
  return `<div class="cv" role="img" aria-label="${h(name)}随时间的变化，具体数字见下表"><div class="cv-top"><small>最高 ${fmt(top)}</small><small><i style="background:#c3cbe6"></i> 发帖前　<i style="background:#4361ee"></i> 发帖后</small></div>
    <div class="cv-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${visible.map(e=>`<path d="M${x(e.t)} 0V100" stroke="${e.id===open?'#0f1b3d':'#8b97b8'}" ${e.id===open?'stroke-width="2"':'stroke-dasharray="3 3"'} vector-effect="non-scaling-stroke"/>`).join('')}${bars}</svg>
    ${visible.map(e=>`<button type="button" class="cv-mark ${e.up?'up':''}" data-act="moment:${h(e.id)}" style="left:${x(e.t)}%" title="${signalTitle(e)}" aria-label="${e.i+1}，${signalTitle(e)}" aria-expanded="${e.id===open}">${e.i+1}</button>`).join('')}</div>
    <div class="cv-x"><span>${bj(from)}</span><span>${bj((from+to)/2)}</span><span>${bj(to)}</span></div></div>`
}
const signalTitle=e=>h(e.name+' · '+(e.p.account||'')+' · '+bj(e.t))

// Details of the event picked on the chart.
function moment(events,open,data,step,three){
  const i=events.findIndex(e=>e.id===open)
  if(i<0)return events.length?hint('点图上的数字，看当时发生了什么。'):''
  const e=events[i],r=around(data.points,e.t,step)
  const near=(n,text)=>events[n]?small('moment:'+events[n].id,text):''
  return `<section class="cv-detail" aria-live="polite"><div class="sectionline"><div class="actions"><b>${i+1} · ${h(e.name)}</b>${channelTag(e.p.platform)}</div><small>${bj(e.t)}</small></div>
    <small>${h(e.p.account||'博主待确认')} · ${h(label(e.p))}</small><p>${h(e.text)}</p>
    <p>${r.before==null?h(data.name)+'前后的记录不够，暂时没法对比。':`${h(data.name)}：前 ${three}平均 <b>${show(r.before)}</b>，后 ${three}平均 <b>${show(r.after)}</b>（${percent(r.after,r.before)}）${r.dayAgo==null?'':'，前一天同一时段 <b>'+show(r.dayAgo)+'</b>'}。`}</p>
    <div class="actions">${small('post:'+e.p.id,'查看帖子')}${near(i-1,'上一件')}${near(i+1,'下一件')}${small('moment:'+e.id,'收起')}</div></section>`
}

export function conversionPage(c,s={}){
  const data=c.conversion
  if(!data?.points.length)return box('转化数据',empty('还没有数据。到「管理本期」导入。'))
  const events=eventsOf(c),step=stepOf(data.points),unit=step>=day?'天':step===3600000?'小时':Math.round(step/60000)+' 分钟'
  const three=step>=day||step===3600000?'3 '+unit:'3 个时段'
  const launch=events[0]&&step<day?launchDay(data.points,events[0].t):null
  return box(data.name,(launch?`<div class="numbers">${[['发帖后 '+launch.hours+' 小时',fmt(launch.now)],['前一天同一时段',fmt(launch.was)],['变化',percent(launch.now,launch.was)],['已记录总数',fmt(sum(data.points.map(x=>x.n)))]].map(([k,n])=>`<div><small>${h(k)}</small><strong>${n}</strong></div>`).join('')}</div>`:'')+chart(c,events,s.moment)+moment(events,s.moment,data,step,three),small('conversion','更新数据','source'))+
  box('每件事前后的变化','<div class="eventtable">'+table(['编号','时间','事件','帖子','前 '+three+'平均','后 '+three+'平均','变化','前一天同一时段'],events.map((e,i)=>{
    const r=around(data.points,e.t,step)
    return [btn('moment:'+e.id,String(i+1),'','link',e.id===s.moment?'aria-current="true"':''),bj(e.t),h(e.name),btn('post:'+e.p.id,label(e.p),'','link postlink'),show(r.before),show(r.after),percent(r.after,r.before),show(r.dayAgo)]
  }))+'</div>'+hint('编号和图上的一致。白天和夜里本来就有差别，最好和前一天同一时段对照。几件事离得近时，分不清是谁带来的。想知道每个博主带来多少，要给他们各自的链接或邀请码。'))
}
export const conversionFields=c=>field('数据名称 *','name',c.conversion?.name??'API 申请量','text','required list="cvnames"')+
  `<datalist id="cvnames">${['API 申请量','注册量','下载量','试用申请','预约人数'].map(k=>`<option value="${k}">`).join('')}</datalist>
  <label class="field">选择 CSV 文件<input type="file" accept=".csv,text/csv" name="file" required></label>${small('countsheet','下载模板','download')}`+
  hint('从产品后台导出，每行填一个时段的新增数量，按小时或按天都行。时间用北京时间，填时段开始的时刻。最好带上发帖前一两天的数据，才有得比。时间相同的行会用新数字覆盖。')
export const conversionBox=c=>!persistent(c)?'':box('转化数据（选填）',hint(c.conversion?c.conversion.name+'，已有 '+c.conversion.points.length+' 条记录。':'发布的是模型或 API，可以导入后台的申请量，看发帖后有没有跟着涨。其他产品可以换成注册量、下载量。不需要就不用管。')+
  `<div class="actions flow">${small('conversion',c.conversion?'更新数据':'导入数据','source')}${c.conversion?small('conversions','查看')+small('conversionoff','不用了，移除'):''}</div>`)
