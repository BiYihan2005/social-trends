// Posts found by keyword on the team site. People decide which ones to track.
import {btn,small,esc as h,hint,box} from './ui.mjs'
import {channelTag} from './alerts.mjs'
import {readOnly} from './cloud.mjs'
import {bj} from './signals.mjs'
import {discovers,words,status,safeLink} from './core.mjs'

export const pending=c=>(c.found??[]).filter(x=>!x.dropped).sort((a,b)=>(b.published??b.at)-(a.published??a.at))
export function foundBox(c,full=false){
  const list=pending(c),shown=full?list:list.slice(0,3)
  if(!list.length&&!(full&&discovers(c)))return ''
  const open=status(c)!=='ended'&&!readOnly()
  const rows=shown.map(x=>`<article class="find"><div>${channelTag(x.platform)}<b>${h(x.title||'没有标题')}</b>
    <small>${h(x.account||'账号未知')} · ${x.published?bj(x.published)+' 发布':'发布时间未知'} · 关键词「${h(x.word)}」</small></div>
    <div class="actions">${c.source!=='mock'&&safeLink(x.url)?`<a href="${h(x.url)}" target="_blank" rel="noopener noreferrer">原帖</a>`:''}${open?small('adopt:'+x.id,'加入跟踪','add','tinted')+small('drop:'+x.id,'忽略','','ghost'):''}</div></article>`).join('')
  const rule=c.source==='mock'?'':full&&discovers(c)?'每 '+c.searchHours+' 小时按「'+words(c).join('、')+'」找一次最近 7 天的公开帖子。'+(c.searchAdd?'已自动加入 '+(c.searchAdded??0)+' / '+c.searchAdd+' 篇，其余的列在这里。':'找到的先列在这里，不会自动加入。'):''
  return `<section class="box finds"><div class="boxhead"><h2>找到的新帖 <span>${list.length}</span></h2>${full||list.length<=3?'<small>按关键词找到，还没有跟踪</small>':btn('manage','查看全部','','link')}</div>
    ${rows||hint('暂时没有新的。')}${rule?hint(rule):''}${list.length&&open?hint('加入以后按活动的计划查数据，每篇都会增加查询次数。'):''}</section>`
}
