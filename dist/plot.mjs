import {lanes} from './channels.mjs'
import {spikes} from './signals.mjs'

export const plotStyle = `
.sp-plot{min-width:0;position:relative;container-type:inline-size;color:var(--ink);font-size:.8125rem;line-height:1.35;font-variant-numeric:tabular-nums}
.sp-legend,.sp-actions,.sp-info{display:flex;align-items:center;gap:10px}
.sp-legend{justify-content:space-between;gap:4px;margin-bottom:10px}
.sp-item{min-width:0;flex:1}
.sp-item span,.sp-item strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sp-item span{font-size:.8125rem;color:var(--muted)}
.sp-item i{display:inline-block;border-radius:50%;height:9px;width:9px;margin-right:5px}
.sp-item strong{font:700 1.32rem/1.35 var(--num);letter-spacing:-.01em}
.sp-item small{color:var(--muted);font-size:.75rem}
.sp-count{display:inline-block;white-space:nowrap}
@container(max-width:520px){.sp-item .sp-count{display:block;margin-top:2px}.sp-item .sp-read{white-space:normal}}
.sp-read{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.sp-axes{padding:4px 6px 22px 45px}
.sp-graph{height:202px;position:relative;touch-action:pan-y;cursor:crosshair;outline-offset:3px}
.sp-mini .sp-graph{height:122px}
.sp-graph svg{position:absolute;inset:0;overflow:visible;display:block;width:100%;height:100%}
.sp-graph:focus-visible,.sp-actions>*:focus-visible{outline:2px solid #6398ed}
.sp-y,.sp-x{font-family:var(--num);color:var(--muted);font-size:.75rem;white-space:nowrap;position:absolute;pointer-events:none}
.sp-y{right:calc(100% + 6px);transform:translateY(-50%)}
.sp-x{top:calc(100% + 5px);transform:translateX(-50%)}
.sp-x:first-of-type{transform:none}
.sp-x:last-of-type{transform:translateX(-100%)}
.sp-track{position:absolute;top:0;bottom:0;width:0;border-left:1px solid #4361ee;pointer-events:none}
.sp-track i{position:absolute;width:9px;height:9px;border:1.5px solid #fff;box-shadow:0 0 0 1px #53617a20;border-radius:50%;transform:translate(-55%,-50%)}
.sp-info{justify-content:space-between;font-size:.75rem;color:var(--muted);min-height:19px;flex-wrap:wrap;gap:3px 8px;margin-top:5px}
.sp-time{font-size:.75rem;color:var(--text);white-space:normal}
.sp-promo{display:flex;align-items:baseline;flex-wrap:wrap;gap:3px 12px;margin-top:6px;color:var(--muted);font-size:.8125rem}
.sp-promo b{font-weight:550;color:#845410}
.sp-promo i{display:inline-block;vertical-align:-1px;height:11px;width:12px;margin-right:5px;background:#fbe6b6;border-inline:1px solid #c98b20;border-radius:2px}
.sp-promo i.sp-start{background:none;border:none;border-left:2px dashed #ac7112;width:3px}
.sp-fake b{color:#b42318}.sp-fake i{background:#f7c5c7;border-color:#e5484d}
.sp-mini .sp-promo{font-size:.75rem;margin-top:2px}
.sp-actions{justify-content:flex-end;flex-wrap:wrap;gap:5px;margin:8px 0 0}
.sp-actions button,.sp-actions select{font-size:.8125rem;min-height:30px;height:32px;border-radius:9px;padding:0 11px}
.sp-actions select{padding-right:28px;max-width:100%}
.sp-empty{min-height:98px;height:100%;display:grid;place-items:center;text-align:center;color:var(--muted)}
.sp-guide{margin-right:auto;color:var(--muted);font-size:.75rem}
@container(max-width:420px){.sp-item strong{font-size:1.12rem}.sp-guide{width:100%}.sp-actions{justify-content:flex-start}.sp-actions button{padding:0 6px}.sp-info{gap:1px 6px}.sp-actions select{max-width:105px}.sp-mini .sp-graph{height:103px}}
`
const h = s => String(s).replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
const fmt = n => n == null ? '—' : n.toLocaleString('en-US')
const time = t => new Date(t + 8*3600000).toISOString().slice(0,19).replace('T',' ')
function readingTime(point,short=false){
  if(!point)return '这个时间没有记录'
  const begin=point[4],end=point[2]
  const clock=t=>short?time(t).slice(5,16).replace('-','/'):time(t)
  const interval=begin==null?'':clock(begin)+' 至 '
  const finish=short && begin!=null && time(begin).slice(0,10)===time(end).slice(0,10)
    ? time(end).slice(11,16) : clock(end)
  return interval+finish+(short?'':' 北京时间（UTC+8）')
}
const colors = ['#4361ee','#0e9f8a','#ef6c35']
const number = n => Math.round(n*100)/100
function compact(n) {
  if (Math.abs(n)<1000) return String(number(n))
  const [d,s] = Math.abs(n)>=1e8 ? [1e8,'亿'] : Math.abs(n)>=1e4 ? [1e4,'万'] : [1000,'千']
  return number(n/d)+s
}

// Align bars by period, but retain the actual observation at the end of each bar.
// A source change or timing gap never becomes a zero-increment reading.
function prepare(input, step, origin, delta, fan, source) {
  const channels = []
  for (const [i, lane] of input.entries()) {
    const label = lane.label
    const color = fan ? '#865bd6' : /赞|喜欢/.test(label) ? colors[2] :
      /转|分[享发]|收藏/.test(label) ? colors[1] : colors[i] || colors[0]
    const values = new Map()
    let prev
    for (const pt of lane.points) {
      if (!Number.isFinite(pt.t)) continue
      const n = Number.isFinite(pt.n) ? pt.n : null
      const src = pt.source ?? source?.get(pt.t)
      const elapsed = prev ? pt.t-prev.t : null
      const gap = !!prev && ((step && (elapsed > 1.2*step || elapsed < .8*step)) ||
        (src!=null && prev.src!=null && src!==prev.src))
      const value = delta ? (prev?.n!=null && n!=null && !gap && n>=prev.n ? n-prev.n : null) : n
      const t = delta ? origin + Math.floor((pt.t-origin)/step)*step : pt.t
      values.set(t,[t,value,pt.t,gap ? 1:0,delta && value!=null ? prev.t : null])
      prev = { t:pt.t, n, src }
    }
    if (lane.points.some(pt=>Number.isFinite(pt.n)&&Number.isFinite(pt.t))) channels.push({label,color,values:[...values.values()]})
  }
  return channels
}

export function plot(c,p,mode,mini=false) {
  const delta = mode==='delta'
  const step = c.intervalMinutes*60000
  const source = new Map()
  for (const s of p.samples||[]) {
    source.set(s.t,s.source)
    if(s.readAt!=null)source.set(s.readAt,s.source)
  }
  const channels = prepare(lanes(c,p),step,c.start,delta,false,source)
  return wrapper({channels,delta,step,mini,boost:[p.boostFrom,p.boostTo],paid:p.boost>0,
    fakes:spikes(c,p).filter(x=>x.kind==='fake').map(x=>delta?[x.keys[0],x.keys.at(-1)+step]:[x.from,x.to])})
}
export function fanPlot(data,mini=false) {
  const channels = prepare([{label:'粉丝净增',points:data}],0,0,false,true)
  return wrapper({channels,mini,fan:true})
}

// An expense does not establish the start or end of a promotion. Show the
// registered interval only, clipped to the visible time axis without extrapolation.
function promotion(model,first,right,drawn) {
  if(model.fan)return {svg:'',note:''}
  const [from,to]=model.boost
  const hasStart=Number.isFinite(from),hasEnd=Number.isFinite(to)
  if(!hasStart&&!hasEnd&&!model.paid)return {svg:'',note:''}
  const confirmed=hasStart&&hasEnd&&from<to
  const pending=hasStart&&!hasEnd
  const span=right-first
  const position=t=>Math.max(0,Math.min(W,W*(t-first)/span))
  let svg='',marker=''
  if(drawn&&span>0){
    if(confirmed && to>first && from<right){
      const left=position(from), width=position(to)-left
      svg=`<rect x="${left}" width="${width}" height="100" fill="#f8d58b" opacity=".32"/>`
      marker='<i aria-hidden="true"></i>'
    }
    for(const t of (confirmed?[from,to]:pending?[from]:[])){
      if(t<first||t>right)continue
      svg+=`<path d="M${position(t)} 0v100" stroke="#b27411" stroke-width="1.35" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`
      if(pending)marker='<i class="sp-start" aria-hidden="true"></i>'
    }
  }
  const stamp=t=>model.mini?time(t).slice(5,16).replace('-','/'):time(t)
  const description=confirmed ? '投流 '+stamp(from)+' 至 '+stamp(to) :
    pending ? '投流开始 '+stamp(from)+' · 结束待确认' : '投流时段待确认'
  const caution=model.mini?'':`<span>${hasStart?'北京时间 · ':''}投流期间的增长不一定都来自广告。</span>`
  return {svg,note:`<div class="sp-promo"><b>${marker}${description}</b>${caution}</div>`}
}

function wrapper(model) {
  const {channels,mini} = model
  if (!channels.length) return '<div class="sp-plot"><div class="sp-empty">还没有记录到数据</div>'+promotion(model,0,0,false).note+'</div>'
  const options = channels.map((ch,i)=>`<option value="${i}">${h(ch.label)}</option>`).join('')
  const controls = mini ? '' : `<div class="sp-actions"><span class="sp-guide"></span>
    ${channels.length>1?`<select aria-label="单独查看指标"><option value="-1">全部指标</option>${options}</select>`:''}
    <button type="button" data-sp="prev">前一段</button><button type="button" data-sp="span"></button><button type="button" data-sp="next">后一段</button></div>`
  return `<div class="sp-plot${mini?' sp-mini':''}" data-sp-model="${h(JSON.stringify(model))}"><div class="sp-body">${draw(model,-1,false,0).html}</div>${controls}</div>`
}

// Log1p preserves the zero baseline. All lanes share the same scale at any one time.
function scale(series,log,fan) {
  let high = 0, low = 0
  for (const ch of series) for (const [,n] of ch.values) {
    if (n==null) continue
    high = Math.max(high,n)
    low = Math.min(low,n)
  }
  if(log) {
    const max = Math.max(high,1)
    const ceiling = Math.log1p(max)*1.055
    const ticks = [...new Set([0,.333,.667,1].map(p=>Math.round(Math.expm1(ceiling*p))))]
    return {ticks, y:n=>100-100*Math.log1p(n)/Math.max(ceiling,Math.log1p(ticks.at(-1)))}
  }
  if(fan) {
    let min=Infinity,max=-Infinity
    for(const ch of series) for(const [,n] of ch.values) if(n!=null){min=Math.min(min,n);max=Math.max(max,n)}
    if(Number.isFinite(min)){
      const pad=Math.max(1,Math.ceil((max-min)*.1))
      low=min-pad;high=max+pad
      if(min>=0 && low<0)low=0
    }
  }
  const rough=Math.max(1,(high-low)/3),base=10**Math.floor(Math.log10(rough))
  let step=[1,2,2.5,5,10].map(m=>base*m).find(x=>x>=rough) || rough
  step=Math.ceil(step)
  const bottom=Math.floor(low/step)*step, top=Math.max(bottom+step,Math.ceil(high/step)*step)
  const ticks=Array.from({length:1+Math.round((top-bottom)/step)},(_,i)=>bottom+i*step)
  return {ticks, y:n=>100-100*(n-bottom)/(top-bottom)}
}

const W=600
function draw(model,focus,zoom,page) {
  const {delta,step,mini,fan} = model
  const active = model.channels.filter((_,i)=>focus===-1 || i===focus)
  const all = [...new Set(active.flatMap(ch=>ch.values.map(v=>v[0])))].sort((a,b)=>a-b)
  const width = zoom ? Math.max(2,Math.min(16,Math.ceil(all.length/2))) : all.length
  const pages = Math.ceil(all.length/width)
  page=Math.max(0,Math.min(pages-1,page))
  const times=all.slice(page*width,(page+1)*width)
  const first=times[0],last=times.at(-1)
  const visible=active.map(ch=>({...ch, values:ch.values.filter(v=>v[0]>=first && v[0]<=last)}))
  const {ticks,y} = scale(visible,!delta&&!fan,fan)
  const duration = last-first + (delta ? step : 0)
  const x=t=>duration?W*(t-first+(delta?step/2:0))/duration:W/2
  const group = delta?Math.min(86,W*step/duration)*.81:0
  const barWidth=group/visible.length
  const column=(t,i)=>x(t)+barWidth*(i-(visible.length-1)/2)
  const px=(t,i)=>100*column(t,i)/W
  const empty=!visible.some(ch=>ch.values.some(v=>v[1]!=null))
  const legend=visible.map(ch=>{
    const end=ch.values.at(-1), count=ch.values.reduce((n,v)=>n+(v[1]!=null),0)
    const actual=readingTime(end)
    return `<div class="sp-item"><span><i style="background:${ch.color}"></i>${h(ch.label)} <small class="sp-count" title="${delta?'当前图中能算出新增数量的时段数':'当前图中有这项数据的记录次数'}">已记录 ${count} 次</small></span>
      <strong title="${actual}">${fmt(end?.[1])}</strong>${mini?'':`<small class="sp-read" title="${actual}">${readingTime(end,true)}</small>`}</div>`
  }).join('')
  const grid=ticks.map(n=>`<path d="M0 ${y(n)}h600" stroke="${n===0?'#cbd5e1':'#e9edf7'}" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('')
  const tickText=ticks.map(n=>`<span class="sp-y" style="top:${y(n)}%">${compact(n)}</span>`).join('')
  const crossesDay=time(first).slice(0,10)!==time(first+duration).slice(0,10)
  const totalLabels=Math.min(times.length+(delta?1:0),mini||crossesDay ? 3:4)
  const points=Array.from({length:totalLabels},(_,i)=>first+duration*i/Math.max(1,totalLabels-1))
  const tickX=points.map((t,i)=>{
    const text=time(t)
    const left=totalLabels===1?50:100*i/(totalLabels-1)
    const clock=!crossesDay?text.slice(11,16):text.slice(5,duration>=3*86400000?10:16).replace('-','/')
    return `<span class="sp-x" style="left:${left}%;${totalLabels===1?'transform:translateX(-50%)':''}">${clock}</span>`
  }).join('')
  const promo=promotion(model,first,first+duration,!empty)
  const traces=visible.map(({color,values},i)=>{
    if(delta){
      return values.map(([t,n])=>{
        if(n==null)return ''
        const w=.86*barWidth,base=y(0)
        return n===0 ? `<path d="M${column(t,i)-w/2} ${base}h${w}" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/>` :
          `<rect x="${column(t,i)-w/2}" y="${y(n)}" width="${w}" height="${base-y(n)}" fill="${color}"/>`
      }).join('')
    }
    let solid='',dash='',previous=null,marks=''
    for(const [t,n,,gap] of values){
      if(n==null){previous=null;continue}
      const pt=number(x(t))+' '+number(y(n))
      if(previous){
        if(gap)dash+='M'+previous+'L'+pt
        else solid+='M'+previous+'L'+pt
      }
      marks+='M'+pt+'l.01 0'
      previous=pt
    }
    // Shade the first lane only. Broken stretches are not filled, so gaps stay visible.
    const runs=i?[]:solid.split(/(?=M)/).reduce((all,part)=>{
      const [from,to]=part.slice(1).split('L'),run=all.at(-1)
      if(to){if(run?.at(-1)===from)run.push(to);else all.push([from,to])}
      return all
    },[])
    const area=runs.map(run=>`<path d="M${run.join('L')}V100H${run[0].split(' ')[0]}Z" fill="${color}" opacity=".09"/>`).join('')
    const stroke=(d,w,attr='')=>d?`<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round" vector-effect="non-scaling-stroke" ${attr}/>`:''
    return area+stroke(solid,mini?2.1:2.5)+stroke(dash,1.55,'stroke-dasharray="3 4"')+stroke(marks,values.length>60?2.6:mini?3.2:4.4)
  }).join('')
  const fakes=(model.fakes||[]).filter(([a,b])=>b>first&&a<first+duration)
  const suspicion=fakes.map(([a,b])=>{
    const left=Math.max(0,W*(a-first)/duration),right=Math.min(W,W*(b-first)/duration)
    return `<rect x="${left}" width="${Math.max(3,right-left)}" height="100" fill="#e5484d" opacity=".2"/>`
  }).join('')
  const lines = visible.map(ch=>new Map(ch.values.map(v=>[v[0],v])))
  const breaks = delta ? times.filter((t,j)=>j && (t-times[j-1]>step || lines.some(m=>m.get(t)?.[1]==null))) : []
  const gaps=breaks.map(t=>`<path d="M${x(t)} 0v100" stroke="#8393a8" stroke-dasharray="2 4" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('')
  const marks=`<svg aria-hidden="true" viewBox="0 0 600 100" preserveAspectRatio="none">${promo.svg}${suspicion}${grid}${gaps}${traces}</svg>`
  const type=fan?'比首次记录增减的粉丝数':delta?'各时段新增':'累计值 · 纵轴越往上，每格代表的数量越多'
  const guide=(mini&&!fan&&!delta?'累计值 · 纵轴每格数量不同':type)+(promo.svg.includes('<rect')?' · 浅黄色是投流时段':'')
  const currentTimes=new Set(visible.map(ch=>ch.values.at(-1)?.[2]))
  const now=delta?' · 所在时段的起点':currentTimes.size>1?' · 各项更新时间不同':''
  const tip=delta?'还算不出新增数量，需要连续两次可比较的记录。':'这个时段还没有数据'
  const html=`<div class="sp-legend">${legend}</div>
    <div class="sp-axes"><div class="sp-graph" role="slider" tabindex="0" aria-label="${type}，按左右键查看各时段数据" aria-valuemin="1" aria-valuemax="${times.length}" aria-valuenow="${times.length}">
    ${empty?`<div class="sp-empty">${tip}</div>`:marks+tickText}<div class="sp-timeaxis">${tickX}</div><div class="sp-track" hidden></div></div></div>
    <div class="sp-info"><span class="sp-time">${time(last)} 北京时间${now}</span><span>${guide}</span></div>${promo.note}${fakes.length?'<div class="sp-promo sp-fake"><b><i aria-hidden="true"></i>红色是疑似刷量的时段</b></div>':''}`
  return {html,times,visible,lines,px,y,page,pages,total:all.length}
}

const bound = new WeakSet()
export function bindPlots() {
  document.querySelectorAll('[data-sp-model]').forEach(root=>{
    if(bound.has(root))return
    bound.add(root)
    const model=JSON.parse(root.dataset.spModel)
    const body=root.querySelector('.sp-body')
    let focus=-1,zoom=false,page=0
    function paint(){
      const state=draw(model,focus,zoom,page)
      page=state.page
      const {times,visible,lines,px,y}=state
      body.innerHTML=state.html
      const graph=body.querySelector('.sp-graph'),track=graph.querySelector('.sp-track')
      const label=body.querySelector('.sp-time'), initial=label.textContent
      const values=[...body.querySelectorAll('.sp-item strong')]
      const actualTimes=[...body.querySelectorAll('.sp-read')]
      const defaults=values.map((el,i)=>[el.textContent,el.title,actualTimes[i]?.textContent])
      let idx=times.length-1
      function show(pos){
        idx=Math.min(times.length-1,Math.max(0,pos))
        const t=times[idx]
        const center=(px(t,0)+px(t,lines.length-1))/2
        const readings=[]
        track.hidden=false
        track.style.left=center+'%'
        track.innerHTML=''
        label.textContent=time(t)+' 北京时间'+(model.delta?' · 所在时段的起点':'')
        lines.forEach((points,i)=>{
          const point=points.get(t),n=point?.[1]
          values[i].textContent=fmt(n)
          values[i].title=readingTime(point)
          if(actualTimes[i]){
            actualTimes[i].textContent=readingTime(point,true)
            actualTimes[i].title=values[i].title
          }
          readings.push(visible[i].label+' '+fmt(n)+'，'+values[i].title)
          if(n!=null){
            const dot=document.createElement('i')
            dot.style.background=visible[i].color
            dot.style.top=y(n)+'%'
            dot.style.left=(px(t,i)-center)*graph.clientWidth/100+'px'
            track.append(dot)
          }
        })
        graph.setAttribute('aria-valuenow',String(idx+1))
        graph.setAttribute('aria-valuetext',label.textContent+' '+readings.join('，'))
      }
      function restore(){
        track.hidden=true
        label.textContent=initial
        values.forEach((el,i)=>{
          const [text,title,when]=defaults[i]
          el.textContent=text;el.title=title
          if(actualTimes[i]){
            actualTimes[i].textContent=when
            actualTimes[i].title=title
          }
        })
        graph.setAttribute('aria-valuenow',String(times.length))
        graph.removeAttribute('aria-valuetext')
      }
      graph.onpointerdown=graph.onpointermove=e=>{
        const rect=graph.getBoundingClientRect()
        const x=(e.clientX-rect.left)/rect.width*100
        const distance=t=>Math.abs((px(t,0)+px(t,lines.length-1))/2-x)
        show(times.reduce((best,t,i)=>distance(t)<distance(times[best])?i:best,0))
      }
      graph.onfocus=()=>show(idx)
      graph.onblur=restore
      graph.onpointerleave=e=>{if(e.pointerType!=='touch')restore()}
      graph.onkeydown=e=>{
        const keys={ArrowLeft:idx-1,ArrowRight:idx+1,Home:0,End:times.length-1}
        if(Object.hasOwn(keys,e.key)){e.preventDefault();show(keys[e.key])}
      }
      if(model.mini)return
      const prev=root.querySelector('[data-sp=prev]'),next=root.querySelector('[data-sp=next]'),span=root.querySelector('[data-sp=span]')
      prev.disabled=page===0
      next.disabled=page+1===state.pages
      span.disabled=state.total<=2
      span.textContent=zoom?'全部时段':'放大时段'
      prev.onclick=()=>{page--;paint()}
      next.onclick=()=>{page++;paint()}
      span.onclick=()=>{zoom=!zoom;page=zoom?Infinity:0;paint()}
      const select=root.querySelector('select')
      if(select)select.onchange=()=>{focus=Number(select.value);page=zoom?Infinity:0;paint()}
      root.querySelector('.sp-guide').textContent=(zoom?(page+1)+' / '+state.pages+' · ':'')+(model.fan?'按左右键查看粉丝变化':model.delta?'灰色虚线表示部分数据无法比较，短横线表示新增为 0':'虚线表示记录间隔有变化，或数据来源不同')
    }
    paint()
  })
}
