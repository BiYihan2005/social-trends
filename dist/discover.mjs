// Posts found by keyword on the team site. People decide which ones to track.
import {btn,small,esc as h,hint,box} from './ui.mjs'
import {channelTag} from './alerts.mjs'
import {readOnly} from './cloud.mjs'
import {bj} from './signals.mjs'
import {discovers,words,status,safeLink} from './core.mjs'

export const pending=c=>(c.found??[]).filter(x=>!x.dropped).sort((a,b)=>(b.published??b.at)-(a.published??a.at))
// tide: what the posts already marked as unpaid have brought in, worked out by the page.
export function foundBox(c,full=false,tide=''){
  const list=pending(c),shown=full?list:list.slice(0,3)
  if(!list.length&&!tide&&!(full&&discovers(c)))return ''
  const open=status(c)!=='ended'&&!readOnly()
  const rows=shown.map(x=>`<article class="find"><div>${channelTag(x.platform)}<b>${h(x.title||'没有标题')}</b>
    <small>${h(x.account||'账号未知')} · ${x.published?bj(x.published)+' 发布':'发布时间未知'} · 关键词「${h(x.word)}」</small></div>
    <div class="actions">${c.source!=='mock'&&safeLink(x.url)?`<a href="${h(x.url)}" target="_blank" rel="noopener noreferrer">原帖</a>`:''}${open?small('organic:'+x.id,'认领自来水','drop','tinted')+small('adopt:'+x.id,'只跟踪','','ghost')+small('drop:'+x.id,'忽略','','ghost'):''}</div></article>`).join('')
  const rule=c.source==='mock'?'':full&&discovers(c)?'每 '+c.searchHours+' 小时按「'+words(c).join('、')+'」找一次最近 7 天的公开帖子。'+(c.searchAdd?'已自动加入 '+(c.searchAdded??0)+' / '+c.searchAdd+' 篇，其余的列在这里。':'找到的先列在这里，由你来认。'):''
  return `<section class="box finds"><div class="boxhead"><h2>自来水${list.length?` <span>${list.length}</span>`:''}</h2>${full||list.length<=3?'<small>没有合作，自发来聊你们的帖子</small>':btn('manage','查看全部','','link')}</div>
    ${tide}${rows||(discovers(c)?hint('暂时没有找到新帖。'):'')}${rule?hint(rule):''}${list.length&&open?hint('这几篇是按关键词找到的，还没有跟踪。确定是自发的，点「认领自来水」。说不准就点「只跟踪」，类型先记成待确认。两种都会按活动的计划查数据，每篇都会增加查询次数。'):''}</section>`
}
