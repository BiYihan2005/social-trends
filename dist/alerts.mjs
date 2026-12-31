import {signals,signalNames,noteMention,promo,promoStates,rules,bj} from './signals.mjs'
import {btn,small,esc as h,hint,box,badge,table,field,pick,area,empty,icon} from './ui.mjs'
import {hosted} from './cloud.mjs'
import {fmt,money,label,iso,clock,valid} from './core.mjs'

export const channelClass=k=>'ch'+['X','公众号','小红书','微博'].indexOf(k)
export const channelTag=k=>`<span class="channel ${channelClass(k)}">${h(k)}</span>`
// A draft on the team site is saved only once it starts, so entries wait until then.
export const persistent=c=>!!c.cloud||!(hosted&&c.source==='api')
const symbols={fake:'alert',jump:'rise',burst:'rise',promoBad:'spend',promoGood:'spend',praise:'saves',criticism:'talk',mention:'talk'}
const item=(c,x,full=false)=>`<article class="sig ${x.done?'done':x.level==='good'?'fine':x.level}"><span class="sigicon">${icon(symbols[x.kind],18)}</span><div><div class="sectionline"><div class="actions"><b>${signalNames[x.kind]}</b>${full?'':channelTag(x.p.platform)}</div><small>${bj(x.at)}</small></div>
  ${full?'':`<small class="sigpost">${h(x.p.account||'博主待确认')} · ${h(label(x.p))}</small>`}<p>${h(x.text)}</p>${full?`<p><b>怎么处理　</b>${h(x.tip)}</p>`:''}
  <div class="actions">${full?'':small('post:'+x.p.id,'查看帖子','','tinted')}${persistent(c)?small('check:'+x.id,x.done?'重新打开':x.level==='good'?'Get':'搞定','','ghost'):''}</div></div></article>`

export function signalBoard(c){
  if(!c.posts.some(p=>p.samples.length||p.mentions?.length))return ''
  const all=signals(c),open=all.filter(x=>!x.done),done=all.filter(x=>x.done)
  const todo=open.filter(x=>x.level!=='good'),good=open.filter(x=>x.level==='good')
  const column=(title,list,none,cl)=>`<div class="sigcolumn ${cl}"><h3>${title} <span>${list.length}</span></h3>${list.map(x=>item(c,x)).join('')||hint(none)}</div>`
  return `<section class="box signals ${todo.some(x=>x.level==='alert')?'hot':''}"><div class="boxhead"><h2>监测提醒</h2><small>按固定规则判断，处理前请先核实</small></div>
    <div class="siggrid">${column('要处理',todo,'目前没有发现异常。','todo')}${column('好消息',good,'暂时没有特别突出的帖子。','news')}</div>
    ${done.length?`<details class="advanced"><summary>已搞定 ${done.length} 条</summary>${done.map(x=>item(c,x)).join('')}</details>`:''}</section>`
}
export const signalBanner=(c,p)=>signals(c).filter(x=>x.p===p).map(x=>item(c,x,true)).join('')
export function signalTags(list,p){
  return list.filter(x=>x.p===p&&!x.done).map(x=>badge(signalNames[x.kind],x.level==='good'?'good':x.level==='alert'?'bad':'warm')).join('')
}

export function promoTable(c,platform){
  const rows=c.posts.filter(p=>p.platform===platform).map(p=>({p,r:promo(c,p)})).filter(x=>x.r)
  if(!rows.length)return ''
  const n=v=>v==null?'—':fmt(Math.round(v)),percent=v=>v==null?'—':fmt(v*100)+'%'
  return box('投流检查 · '+platform,table(['帖子','投流费','投流前','投流期间','投流后','互动比例 前 / 中','每多一次的花费','结果'],rows.map(({p,r})=>[
    btn('post:'+p.id,label(p),'','link postlink'),money(p.boost),n(r.was),n(r.now),n(r.after),percent(r.rateBefore)+' / '+percent(r.rateInside),money(r.unit),
    badge(promoStates[r.state],r.state==='ok'?'good':['flat','hollow'].includes(r.state)?'bad':'warm')]))+
    hint('前三列数字是每 '+c.intervalMinutes+' 分钟平均新增的阅读、曝光或浏览。投流期间不到投流前的 '+rules.promoFlat+' 倍算没起量，互动比例掉到平时一半以下算互动没跟上。数字只是前后对比，不能证明新增都来自投流。'))
}

export function mentionBox(c,p){
  const shown=(p.mentions??[]).filter(m=>!m.hidden)
  if(p.platform!=='X'||!persistent(c)&&!shown.length)return ''
  const auto=!!c.cloud&&c.features?.includes('mentions')
  const list=shown.sort((a,b)=>b.t-a.t)
  return box('大 V 动态',(list.map(m=>`<div class="reply"><div class="sectionline"><div class="actions"><b>${h(m.account)}</b>${badge(m.tone,m.tone==='正向'?'good':m.tone==='负向'?'bad':'')}</div><small>${bj(m.t)} · ${m.kind} · ${fmt(m.followers)} 粉丝</small></div>
    <p>${h(m.text||'没有附加文字')}</p>${persistent(c)?`<div class="actions">${small('mentiontone:'+m.id,'改态度')}${small('mentionoff:'+m.id,'删除')}</div>`:''}</div>`).join('')||empty('还没有大 V 的转发、引用或评论。'))+
    hint((auto?'每轮会自动检查转发和引用这篇帖子的人'+(c.features.includes('comments')&&c.xProvider!=='xpoz'?'，也包括评论的人':'')+'，粉丝满 '+rules.bigAccount/10000+' 万的记在这里。态度按关键词判断，不对可以改。漏掉的可以手动登记。':
      '看到了就在这里登记。'+(c.cloud?'想自动检查，可以在「编辑主题」里勾上「大 V 动态」。':''))+(auto?'这些账号都会出现在首页的监测提醒里。':'粉丝满 '+rules.bigAccount/10000+' 万的会出现在首页的监测提醒里。'))+(persistent(c)?small('mention:'+p.id,'登记大 V 动态','add'):''))
}
export const mentionFields=c=>`<div class="fields">${field('账号 *','account','','text','required placeholder="@账号名"')}${field('粉丝数 *','followers','','number','required min="0" step="1" max="1000000000"')}
  ${pick('形式','kind',{引用:'引用',转发:'转发',评论:'评论'},'引用')}${pick('态度','tone',{正向:'正面',负向:'负面',中性:'中性'},'正向')}
  ${field('时间（北京时间）*','t',iso(clock(c)+28800000).slice(0,16),'datetime-local','required')}${area('原话','text','','required maxlength="500"')}</div>`
export function addMention(c,p,fd){
  const t=Date.parse(fd.get('t')+'Z')-28800000,followers=Number(fd.get('followers'))
  const account=fd.get('account').trim(),text=fd.get('text').trim(),kind=fd.get('kind'),tone=fd.get('tone')
  valid(fd.get('followers')!=='','粉丝数请填 0 或正整数。')
  const row={t,account,followers,kind,tone,text}
  // Check on a copy first, so that a cloud campaign changes only after it is saved.
  noteMention(c,c.cloud?{...p}:p,row)
  return row
}
export const toneField=tone=>pick('态度','tone',{正向:'正面',负向:'负面',中性:'中性'},tone)
