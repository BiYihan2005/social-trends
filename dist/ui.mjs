import {fmt,stamp,last} from './core.mjs'
const paths={
  layers:'M3 7 12 2 21 7 12 12Z M3 12 12 17 21 12 M3 17 12 22 21 17',
  down:'M6 9l6 6 6-6',add:'M5 12h14 M12 5v14',close:'M6 6l12 12 M6 18 18 6',
  sync:'M3 11a9 9 0 0 1 15-6l2 3 M20 3v5h-5 M21 13a9 9 0 0 1-15 6l-2-3 M4 21v-5h5',
  play:'M6 4 20 12 6 20Z',pause:'M8 5v14 M16 5v14',stop:'M5 5h14v14H5Z',
  source:'M4 5a8 3 0 1 0 16 0a8 3 0 1 0-16 0v14a8 3 0 1 0 16 0V5 M4 12c0 4 16 4 16 0',
  vault:'M5 10h14v11H5Z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  cal:'M4 5h16v16H4Z M8 3v4 M16 3v4 M4 10h16',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 6v6l4 2',
  settings:'M4 7h8m4 0h4 M4 17h4m4 0h8 M12 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0 M8 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  posts:'M5 3h14v18H5Z M9 8h6 M9 12h6 M9 16h3',
  eye:'M2 12Q12-3 22 12Q12 27 2 12 M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  likes:'M12 20C-7 8 6-1 12 7C18-1 31 8 12 20Z',
  saves:'M12 2 15 9 22 9 16.5 14 18 21 12 17.5 6 21 7.5 14 2 9 9 9Z',
  comments:'M21 11a9 8 0 1 0-15 6l-1 4 6-2h1a9 8 0 0 0 9-8Z M8 10h8 M8 14h4',
  share:'M5 16 Q6 9 14 9V4L22 12 14 20V15Q7 15 3 20Z',
  download:'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',
  edit:'M4 16 17 3 21 7 8 20 3 21Z M14 6l4 4',
  help:'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0 M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3 M12 17v.1',
  check:'M4 12l5 5 11-11', grid:'M3 3h7v7H3Z M14 3h7v7h-7Z M3 14h7v7H3Z M14 14h7v7h-7Z',
  chart:'M4 20V9 M12 20V4 M20 20v-7',dots:'M5 12h.2 M12 12h.2 M19 12h.2',
  back:'M19 12H5 M11 6l-6 6 6 6',go:'M5 12h14 M13 6l6 6-6 6',
  people:'M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M2 21c0-9 12-9 12 0 M16 4a4 4 0 0 1 0 8 M18 14.500c3 .8 4 3 4 6.500',
  alert:'M12 3 22 20H2Z M12 10v4 M12 17v.1',rise:'M3 17 9 11l4 4 8-9 M15 6h6v6',
  spend:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 7l4 5 4-5 M12 12v6 M9 13h6 M9 16h6',
  drop:'M12 3C16 8 18.500 11 18.500 14.500a6.500 6.500 0 0 1-13 0C5.500 11 8 8 12 3Z M9 15a3 3 0 0 0 3 3',
  talk:'M4 4h16v12h-8l-5 5v-5H4Z M8 8h8 M8 12h5'
}
export const icon=(name,size=18)=>`<svg class="ico" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]||paths.chart}"/></svg>`
export const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
export const btn=(action,title,symbol='',cl='',attr='')=>`<button type="button" class="${cl}" data-act="${esc(action)}" ${attr}>${symbol?icon(symbol):''}${esc(title)}</button>`
export const small=(action,title,symbol='',cl='')=>btn(action,title,symbol,'small '+cl)
export const actionIcon=(action,title,symbol)=>btn(action,'',symbol,'ghost square',`title="${esc(title)}" aria-label="${esc(title)}"`)
export const select=(name,values,val,attrs='')=>`<select name="${name}" ${attrs}>${Object.entries(values).map(([k,v])=>`<option value="${esc(k)}" ${k===val?'selected':''}>${esc(v)}</option>`).join('')}</select>`
export const empty=msg=>`<div class="empty">${icon('layers',26)}<div>${esc(msg)}</div></div>`
export const table=(fields,rows)=>rows.length?`<div class="scroll"><table><thead><tr>${fields.map(f=>`<th>${esc(f)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(td=>`<td>${td}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:empty('暂无符合条件的数据')
export const box=(title,content,action='',cl='')=>`<section class="box ${cl}"><div class="boxhead"><h2>${esc(title)}</h2>${action}</div>${content}</section>`
export const dot=(color)=>`<i class="dot" style="background:${color}"></i>`
export const palette=['#4361ee','#0e9f8a','#ef6c35','#9c7ae9','#c7cedb']
export const badge=(name,cl='')=>`<span class="badge ${cl}">${esc(name)}</span>`
export const hint=text=>`<p class="hint">${esc(text)}</p>`
export const date=t=>new Date(t).toISOString().slice(0,10).replaceAll('-','.')
export const human=t=>t==null?'—':stamp(t).replace('-','/')
export const field=(title,k,val='',type='text',attr='',wide=false)=>`<label class="field ${wide?'wide':''}">${esc(title)}<input name="${k}" type="${type}" value="${esc(val)}" ${type==='text'?'maxlength="240"':''} ${attr}></label>`
export const area=(title,k,val='',attr='')=>`<label class="field wide">${esc(title)}<textarea name="${k}" rows="3" maxlength="4000" ${attr}>${esc(val)}</textarea></label>`
export const pick=(label,...args)=>`<label class="field">${esc(label)}${select(...args)}</label>`
export const line=(k,v)=>`<div class="line"><span>${esc(k)}</span><b>${esc(v??'—')}</b></div>`
export const panel=(content)=>`<div class="panel">${content}</div>`
export const flower=`<svg width="48" height="48" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" fill="#ebeaff" rx="13"/>${Array.from({length:10},(_,i)=>`<ellipse cx="24" cy="15.5" rx="2.8" ry="8" fill="${i%2?'#8470ee':'#5844c9'}" transform="rotate(${i*36} 24 24)"/>`).join('')}<circle cx="24" cy="24" r="4" fill="#ffe399"/></svg>`

const linePath=points=>points.map(([x,y],i)=>`${i?'L':'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ')
export function spark(series,color,key){
  if(series.length<2||series.some(s=>s.n==null))return ''
  const points=series.map(s=>s.n),lo=Math.min(...points),range=Math.max(1,Math.max(...points)-lo)
  const d=linePath(points.map((v,i)=>[i*100/(points.length-1),32-28*(v-lo)/range]))
  return `<svg class="spark" viewBox="0 0 100 38" aria-hidden="true"><defs><linearGradient id="${key}" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".19"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${d}L100 38H0Z" fill="url(#${key})"/><path d="${d}" stroke="${color}" stroke-linejoin="round" stroke-width="2" fill="none"/></svg>`
}
export function chart(data,other,unit,interval,compact=false){
  if(!data.some(s=>s.n!=null))return empty('暂时没有可比较的数据。请先查看累计值，或补充同一来源的连续记录。')
  const max=Math.max(...data.map(s=>s.n??0),1),power=10**Math.floor(Math.log10(max/4)),grid=Math.ceil(max/(power*4))*power
  const w=700,h=202,first=data[0].t,duration=last(data).t-first
  const x=t=>duration?(t-first)*w/duration:w/2
  const y=n=>h-(n/(grid*4))*h
  const id=compact?'detail':'main'
  function draw(arr,color,fill){
    let segments=[],seg=[],prev
    for(const pt of arr){
      if(pt.n==null||pt.t-prev>interval*1.2){if(seg.length)segments.push(seg);seg=[]}
      if(pt.n!=null)seg.push([x(pt.t),y(pt.n)])
      prev=pt.t
    }
    if(seg.length)segments.push(seg)
    return segments.map(points=>{
      const d=linePath(points),[xx,yy]=last(points)
      return `${fill?`<path fill="url(#fill-${id})" d="${d}L${xx} ${h}H${points[0][0]}Z"/>`:''}<path d="${d}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>${[['#fff',12],[color,8]].map(([c,n])=>`<path d="M${xx} ${yy}l.01 0" stroke="${c}" stroke-width="${n}" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`).join('')}`
    }).join('')
  }
  const g=[0,1,2,3,4],labels=Array.from({length:Math.min(7,data.length)},(_,i)=>data[Math.round(i*(data.length-1)/Math.max(1,Math.min(6,data.length-1)))].t)
  const subset=new Map(other.map(pt=>[pt.t,pt]))
  const desc=data.map(s=>[s.t,s.n,s.count,subset.get(s.t)?.n??null,subset.get(s.t)?.count??0])
  return `<div class="chart" tabindex="0" role="img" aria-label="${esc(unit)}趋势，左右键查看数据" data-chart="${esc(JSON.stringify(desc))}" data-unit="${esc(unit)}" data-multi="${other.length>0}">
    <div class="yaxis">${g.map(i=>`<span style="bottom:${i*25}%">${fmt(grid*i)}</span>`).join('')}</div>
    <div class="plot"><svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
      <defs><linearGradient id="fill-${id}" x2="0" y2="1"><stop stop-color="#4361ee" stop-opacity=".20"/><stop offset="1" stop-color="#4361ee" stop-opacity=".01"/></linearGradient></defs>
      ${g.map(i=>`<path d="M0 ${y(grid*i)}H${w}" stroke="#dee4ee" stroke-dasharray="${i?'4 5':'0'}"/>`).join('')}
      ${draw(data,palette[0],true)}${draw(other,palette[1],false)}</svg><span class="cursor"></span></div>
    <div class="xaxis">${labels.map(t=>`<span style="left:${duration?(t-first)*100/duration:50}%">${human(t).slice(duration>86400000*2?0:6,duration>86400000*2?5:11)}</span>`).join('')}</div>
    <output hidden></output></div>`
}
export function bindCharts(){
  document.querySelectorAll('[data-chart]').forEach(el=>{
    const rows=JSON.parse(el.dataset.chart),out=el.querySelector('output'),cursor=el.querySelector('.cursor'),plot=el.querySelector('.plot')
    const start=rows[0][0],span=last(rows)[0]-start
    let idx=rows.length-1
    function show(i){
      idx=Math.max(0,Math.min(rows.length-1,i))
      const [t,n,count,other,paid]=rows[idx],fraction=span?(t-start)/span:0.5
      cursor.style.left=fraction*100+'%';cursor.style.display='block'
      out.hidden=false;out.style.left=Math.max(0,Math.min(el.clientWidth-185,plot.offsetLeft+fraction*plot.clientWidth+(fraction>.55?-185:10)))+'px'
      out.textContent=`${human(t)} UTC\n${el.dataset.unit}  ${fmt(n)}  ·  ${count} 帖`+(el.dataset.multi==='true'?`\n付费合作  ${fmt(other)}  ·  ${paid} 帖`:'')
    }
    el.onpointermove=e=>{
      const rect=plot.getBoundingClientRect(),target=start+span*(e.clientX-rect.left)/rect.width
      show(rows.reduce((a,r,i)=>Math.abs(r[0]-target)<Math.abs(rows[a][0]-target)?i:a,0))
    }
    el.onfocus=()=>show(idx)
    el.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();show(idx+(e.key==='ArrowRight'?1:-1))}}
    el.onblur=el.onpointerleave=()=>{out.hidden=true;cursor.style.display='none'}
  })
}
