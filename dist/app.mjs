import {account,hosted,cloudClient,readOnly,editing} from './cloud.mjs'
import {aiHelp,setupGuide,teamGuide,desktopGuide,tableGuide,promptList} from './guide.mjs'
import {prompts} from './prompts.mjs'
import {renderMonitor,bindPlots,bj} from './monitor.mjs'
import {facts} from './channels.mjs'
import {money,windowEnd} from './core.mjs'
import {campaign,change,discovers,validate,importRows,plan,event,register,status,label,valid,csvExport} from './core.mjs'
import {makeDemo,tick} from './mock.mjs'
import {report,commentCSV} from './report.mjs'
import {template,parse,looksSensitive,sheet,parseCounts,countSheet} from './csv.mjs'
import {btn,small,actionIcon,esc as h,hint,field,pick,area,bindCharts} from './ui.mjs'
import {postDetails,flags,stateBadge,available} from './views.mjs'
import {configFields,readCampaign,fieldsPost,readPost,ruleFields,adapters,help} from './forms.mjs'
import {mentionFields,addMention,toneField} from './alerts.mjs'
import {conversionFields,mergeCounts} from './conversion.mjs'
import * as vault from './vault.mjs'
import {settle} from './motion.mjs'
const root=document.querySelector('#root'),dialog=document.querySelector('dialog'),toast=document.querySelector('#toast')
let campaigns=[makeDemo()],c=campaigns[0],s={},timer,dirty=false,revision=null
// Read an invite link once, before the first redraw clears it from the address.
const inviteIn=address=>hosted?address.match(/#invite=([0-9a-f]{64})$/)?.[1]:null
const invited=inviteIn(location.hash)
function resetView(home=false){
  s={tab:0,page:home?'home':'trends',all:true,fan:'X',platform:c.platforms.includes('X')?'X':c.platforms[0],home,rank:'likes',metric:'',mode:'total',kind:'all',tone:'全部',topic:'全部',focus:null}
}
resetView(true)
// Browser history receives only a local position. Campaign data stays in memory.
const positions=new Map()
let position=0,serial=0,restoring=false
function remember(){
  const prev=positions.get(position)
  const key=JSON.stringify([c.id,s.page,s.page==='detail'?s.post:s.page==='recap'?s.tab:null])
  if(!restoring&&prev&&prev.key!==key){
    position=++serial
    history.pushState({position},'',location.pathname+'#'+s.page)
  }else if(!prev)history.replaceState({position},'',location.pathname)
  positions.set(position,{key,id:c.id,view:{...s}})
}
window.addEventListener('popstate',e=>{
  const entry=positions.get(e.state?.position)
  const target=campaigns.find(item=>item.id===entry?.id)
  dismiss()
  restoring=true
  position=e.state?.position??++serial
  if(target&&target.platforms.includes(entry.view.platform)){
    c=target;s={...entry.view}
  }else{c=campaigns[0];resetView(true)}
  try{redraw()}finally{restoring=false}
})
function hideEditing(node){
  if(readOnly())node.querySelectorAll('button[data-act]').forEach(b=>{if(editing.includes(b.dataset.act.split(':')[0]))b.remove()})
}
let drawn={}
function redraw(){
  remember()
  const ps=c.posts.filter(p=>p.platform===s.platform),keys=available(ps,s.platform)
  if(!keys.includes(s.rank)&&s.rank!=='score')s.rank=keys[0]
  const page=[c.id,s.page,s.post,s.tab].join(),filter=[s.platform,s.all,s.mode,s.fan].join()
  root.className=page!==drawn.page?'enter':filter!==drawn.filter?'swap':''
  drawn={page,filter}
  root.innerHTML=renderMonitor(c,s,campaigns)
  if(root.className)settle(root)
  hideEditing(root)
  bindPlots()
  setupPage()
  bindCharts()
  const nav=root.querySelector('.current')
  if(nav)nav.parentElement.scrollLeft=Math.max(0,nav.offsetLeft-nav.parentElement.offsetLeft-24)
}
function notify(message){
  toast.textContent=message;toast.className='show'
  clearTimeout(timer);timer=setTimeout(()=>toast.className='',3600)
}
function showError(e){
  const msg=e.constructor===Error?e.message:e.name==='QuotaExceededError'?'浏览器存储空间不足。请先导出数据，别关闭页面。':'操作未完成。请核对填写的内容和浏览器权限。'
  const error=dialog.querySelector('[role=alert]')
  if(dialog.open&&error)error.textContent=msg
  else notify(msg)
}
function dismiss(){dialog.close();dialog.replaceChildren()}
function show(title,content,submit='',callback=null,wide=false,credentialForm=false){
  dialog.className=wide?'large':''
  dialog.innerHTML=`<form autocomplete="off"><div class="modalhead"><h2 id="sheet-title">${h(title)}</h2>${actionIcon('close','关闭','close')}</div>
    <div class="modalbody">${content}</div><div class="error" role="alert"></div>
    ${submit?`<div class="modalfoot">${btn('close','取消')}<button type="submit" class="primary">${h(submit)}</button></div>`:''}</form>`
  const form=dialog.querySelector('form')
  form.onsubmit=async e=>{
    e.preventDefault()
    if(!callback)return
    const data=new FormData(form)
    if(credentialForm)form.querySelectorAll('input[type=password]').forEach(input=>{input.value=''})
    const submitButton=form.querySelector('[type=submit]')
    if(form.inert)return
    form.inert=true
    submitButton.disabled=true
    try{
      for(const [key,value] of data){
        if(!credentialForm&&typeof value==='string'&&!['pass','again'].includes(key))valid(!looksSensitive(value,key),'请删掉内容里的密码、密钥或带有登录信息的链接。')
      }
      const result=await callback(data)
      if(dialog.contains(form)){
        dismiss();redraw()
        if(result)notify(result)
      }
    }catch(error){showError(error)}
    finally{submitButton.disabled=false;form.inert=false}
  }
  hideEditing(dialog)
  if(!dialog.open)dialog.showModal()
  dialog.scrollTop=0
  bindCharts()
}
dialog.oncancel=e=>{
  if(dialog.querySelector('form')?.inert)e.preventDefault()
  else dialog.replaceChildren()
}
const portal=cloudClient({
  show,fail:showError,notify,
  openSetup:()=>show('自动采集怎么开始',setupGuide(),'',null,true),
  busy:()=>dialog.open||document.hidden||!!document.activeElement?.matches('input,select,textarea'),
  reset(){
    dismiss()
    campaigns=[makeDemo()];dirty=false;revision=null;clearTimeout(timer);toast.replaceChildren();toast.className=''
    c=campaigns[0];positions.clear();resetView(true);redraw()
  },
  apply(records,op){
    if(records){
      if(op==='login'){campaigns=[makeDemo()];dirty=false;positions.clear();c=campaigns[0];resetView(true)}
      const ids=new Set(records.map(x=>x.id))
      const current=c
      campaigns=[...campaigns.filter(x=>!x.cloud&&!ids.has(x.id)),...records]
      c=campaigns.find(x=>x.id===current.id)||campaigns[0]
      if(!c.platforms.includes(s.platform)||c.id!==current.id)resetView(true)
      if(op==='start'&&c.cloud){resetView();dirty=campaigns.some(x=>!x.demo&&!x.cloud)}
    }
    redraw()
  }
})
function update(newValue){
  campaigns[campaigns.indexOf(c)]=newValue;c=newValue
  if(!c.demo)dirty=true
}
function mark(){if(!c.demo)dirty=true}
function switchTo(next,home=false){
  dismiss();c=next;resetView(home);redraw();window.scrollTo(0,0)
}
function edit(create,initial){
  if(hosted&&!account.ready&&create)return portal.menu()
  const model=create?campaign({platforms:['X','公众号','小红书'],source:initial||(hosted?'api':'csv'),maxCalls:hosted?1:initial==='api'?20:1000}):structuredClone(c)
  show(create?'创建我的 Campaign':'活动设置',configFields(model,create),create?'创建活动':'保存设置',fd=>{
    if(create&&fd.get('source')==='portal')return portal.menu()
    const next=readCampaign(structuredClone(model),fd,create)
    valid(!campaigns.some(item=>item.id!==next.id&&item.name.toLowerCase()===next.name.toLowerCase()),'已有同名活动，请换个活动名称。')
    if(next.cloud)return portal.start(next)
    if(create){campaigns.push(next);c=next;dirty=true;resetView()}
    else{update(next);if(!c.platforms.includes(s.platform))resetView()}
    if(hosted&&next.source==='api')return discovers(next)&&!next.posts.length?'活动还是草稿。点「开始采集」并确认后，才会开始找新帖。':'活动还是草稿。添加帖子后，点「开始采集」并确认。'
    if(hosted)return '这类活动只留在当前页面。刷新、关闭或退出前请先导出。'
    return create?'活动已创建。关页或刷新前，请点右上角的小锁加密保存。':'设置已更新。关页前请记得加密保存。'
  },true)
  const select=dialog.querySelector('[name=source]')
  function changeSource(){
    const source=select?.value||model.source
    const legacy=!create&&model.platforms[0]==='Mastodon'
    const api=source==='api'&&!legacy
    const portalOnly=source==='portal'
    dialog.querySelector('[name=name]').required=!portalOnly
    const heading=dialog.querySelector('details.advanced')
    if(heading)heading.hidden=portalOnly
    const primary=dialog.querySelector('[type=submit]')
    if(create)primary.textContent=portalOnly?'查看开通步骤':'创建活动'
    dialog.querySelector('#sourcehint').textContent={
      portal:'这里是公开体验站。自动采集要在团队网站里用。还没有的话，点「查看开通步骤」，这里不用填活动名和密钥。',
      api:hosted?'想定时查看帖子，先建活动并添加原帖链接。确认开始后才会查询，服务商可能收费。关掉网页也会继续。':'先在网页添加帖子、下载采集计划。密钥只填在电脑助手里，确认采集后才会查询。',
      mock:'新建一个空白的 demo 示例。添加模拟帖子后，点「模拟刷新」看下一次记录，不会扣费。',
      csv:'有 Excel 投放表就选这项。先创建活动，再选文件。首次导入可按表格日期扩展监测时间，无需付费。'
    }[source]
    const apiFields=dialog.querySelector('#apiFields')
    apiFields.hidden=!api
    const platforms=[...dialog.querySelectorAll('[name=apiPlatform]:checked')].map(x=>x.value)
    const red=platforms.includes('小红书'),x=platforms.includes('X')
    dialog.querySelector('#xPick').hidden=!x
    dialog.querySelector('#cnPick').hidden=!(red||platforms.includes('公众号'))
    const on=k=>!!apiFields.querySelector('[name=features][value='+k+']')?.checked
    const search=dialog.querySelector('#searchPick'),pages=dialog.querySelector('#pagePick')
    if(search){search.hidden=!on('discover');pages.hidden=!on('comments')&&!(x&&on('mentions'))}
    apiFields.querySelectorAll('input,select').forEach(el=>{
      const available=el.name!=='features'||(el.value==='readings'?red:el.value==='followers'?x||red:el.value==='mentions'?x:true)
      if(el.name==='features')el.parentElement.hidden=!available
      el.disabled=!api||!available
    })
    dialog.querySelector('#commonPlatforms').hidden=api||legacy
    // Only automatic campaigns are stored in the team database.
    const visible=dialog.querySelector('[name=visible]')
    if(visible)visible.closest('label').hidden=!api
    const cap=dialog.querySelector('[name=maxCalls]')
    cap.disabled=api;cap.parentElement.hidden=api
  }
  if(select)select.onchange=changeSource
  dialog.querySelectorAll('[name=apiPlatform],[name=features]').forEach(el=>el.onchange=changeSource)
  changeSource()
}
function editPost(id,quick){
  const copy=structuredClone(c),p=copy.posts.find(p=>p.id===id)
  show(id?'编辑帖子':'添加帖子',fieldsPost(c,s.platform,p),'保存帖子',fd=>{
    valid(copy.state!=='ended'||p,'活动已结束。要跟踪新帖子，请另建活动。')
    if(!p){const pl=detect(fd.get('url'));valid(!pl||pl===fd.get('platform'),'链接和所选平台不一致。请检查帖子链接，或改选对应平台。')}
    readPost(copy,p,fd);validate(copy)
    if(c.cloud)return portal.start(copy)
    update(copy)
    s.platform=p?.platform||fd.get('platform');s.kind='all'
    if(!p&&s.page!=='manage'){s.all=true;s.mode='total';s.page='trends';window.scrollTo(0,0)}
    return '已保存帖子'
  })
  setupFees(dialog.querySelector('form'),p,quick)
}
function download(name,data,type='text/csv'){
  const a=document.createElement('a')
  a.download=name
  const href=URL.createObjectURL(new Blob([data],{type:type+';charset=utf-8'}))
  a.href=href;a.click();setTimeout(()=>URL.revokeObjectURL(href),15000)
}
function list(){
  show('全部活动',campaigns.map(item=>`<button class="project" data-act="open:${item.id}"><span>${h(item.name)}<small>${item.platforms.length} 个平台 · ${item.posts.length} 篇帖子 · ${item.source==='mock'?item.calls+' 次模拟查询':item.source==='api'?hosted?(item.cloud?'网页自动采集':'草稿，尚未开始采集'):'电脑助手采集计划':'CSV 导入'}</small></span>${flags(item)}${stateBadge(item)}</button>`).join('')+
    `<div class="actions flow">${btn('create','创建我的 Campaign','add','primary')}${btn('save','工作区','vault')}</div>`+hint('demo 示例与自己的活动分开。只有已启动的网页采集活动会自动保存，其余活动关页前请先保存或导出。'))
}
function workspace(){
  if(hosted)return portal.menu()
  const existing=vault.saved()
  const canSave=(!existing||revision===existing)&&campaigns.length>1
  show('保存我的活动',`<p>${campaigns.length>1?`${campaigns.length-1} 个自己建的活动 · ${dirty?'有未保存的更改':'没有待保存的改动'}`:'还没有自己建的活动。demo 示例不用保存。'}</p>`+
    hint('自己建的活动只在这个网页里，关掉就没了。点「加密保存」，会存进这台电脑的这个浏览器，下次用同一个浏览器和口令打开。口令找不回来，请记好。')+
    hint('存在这里的内容同事看不到。想给他们看，可以下载复盘报告发过去。想几个人一起用，可以开通团队网站。')+
    `<div class="actions flow">${canSave?btn('seal',existing?'更新加密存档':'加密保存','vault','primary'):''}${existing?btn('unlock','解锁本机存档'):''}${campaigns.length>1?btn('lock','锁定并清空本页'):''}${existing?btn('erase','删除本机存档','','danger'):''}${campaigns.length>1||existing?'':btn('create','新建活动','add','primary')}${small('team','团队网站怎么用')}</div>`+
    (existing&&!canSave?hint('这里已有一份加密存档。请先导出页面上未保存的数据，再点「解锁本机存档」查看或更新。'):'')+
    hint('下载的报告和表格没有加密，发送前请看一遍内容。'))
}
function password(op){
  const save=op==='seal',erase=op==='erase',previous=vault.saved()
  const title=save?'保存加密存档':erase?'删除加密存档':'解锁工作区'
  show(title,field('本机存档口令（至少 12 个字符）','pass','','password','required minlength="12" autocomplete="off"',true)+
    (save&&!previous?field('再输入一次','again','','password','required autocomplete="off"',true):'')+
    hint(save?'保存全部自建活动，并替换之前的本机存档。请使用独立口令，不要用数据服务密钥。':erase?'这会永久删除本机存档，当前页面上的活动仍会保留。':'解锁后，存档会替换本页所有自建活动。请先导出还没保存的数据。'),title,async fd=>{
    const pass=fd.get('pass')
    if(save){
      if(!previous)valid(pass===fd.get('again'),'两次输入的口令不同，请重新填写。')
      else {valid(previous===revision,'存档已更新。请先导出本页数据，再解锁最新存档。');await vault.unlock(pass,previous)}
      revision=await vault.save(pass,campaigns.slice(1).filter(x=>!x.cloud),previous);dirty=false
      return '已加密保存在这个浏览器里。'
    }
    if(erase){await vault.erase(pass,previous);revision=null;dirty=campaigns.length>1;return '已删除本机存档'}
    const decoded=await vault.unlock(pass,previous)
    valid(Array.isArray(decoded)&&decoded.length&&decoded.every(item=>!item.demo&&!item.cloud&&validate(item)),'无法读取这份存档。请检查是否在原来的浏览器里操作。')
    campaigns=[campaigns[0],...decoded];c=campaigns[1];revision=previous;dirty=false;resetView()
    return '已解锁本机工作区'
  })
}
function importData(){
  show('导入表格',hint(c.source==='api'?'请选择电脑助手导出的结果表。请在下载采集计划的那个活动里导入。':'用中文模板，每行填平台、帖子链接、记录时间和至少一项数据。时间用北京时间，如 2026-09-17 10:20。用 Excel 另存为「CSV UTF-8」后再选文件。')+
    (c.source==='csv'?small('sheet','下载中文模板','download')+(c.posts.length?'':'<label class="check"><input type="checkbox" checked name="dates">自动延长监测时段，覆盖表格里的全部记录</label>'):'')+
    `<label class="field">选择 CSV 文件<input type="file" accept=".csv,text/csv" name="file" required></label>${c.source==='csv'?small('template','下载完整英文模板','download'):''}`+
    hint('同一篇帖子在同一时间只记一次。缺的数据可以补上，已有的数字若不一致，整份表都不会导入。每次最多 5,000 行、2 MiB。'), '校验并导入',async fd=>{
      const f=fd.get('file')
      valid(f.size<=2097152,'文件超过 2 MiB，请拆成几份，每份保留表头再导入。')
      const target=c,content=await f.text()
      valid(c===target,'已切换活动。请回到原来的活动，再选一次文件。')
      const rows=parse(content)
      const working=structuredClone(target)
      if(target.source==='csv'&&!target.posts.length&&fd.has('dates')){
        const times=rows.flatMap(r=>[Date.parse(r.collectedAt),Date.parse(r.readAt||r.collectedAt)])
        working.start=Math.min(working.start,...times)
        working.end=Math.max(working.end,...times)
      }
      const result=importRows(working,rows)
      if(!target.posts.length&&rows.length){s.platform=rows[0].platform;s.all=true}
      update(result.c)
      return result.msg
    })
}
async function copyLink(){
  const box=dialog.querySelector('[data-copy]'),button=dialog.querySelector('[data-act=copytext]')
  if(!box)return
  let ok=true
  try{await navigator.clipboard.writeText(box.value)}catch{box.select();ok=document.execCommand('copy')}
  button.textContent=ok?'已复制':'已选中，请按 Ctrl 或 ⌘ + C'
}
async function copyPrompt(id){
  const item=prompts.find(p=>p.id===id),button=dialog.querySelector('[data-act="copy:'+id+'"]')
  if(!item||!button)return
  try{await navigator.clipboard.writeText(item.text);button.textContent='已复制，去发给 AI'}
  catch{
    // No clipboard permission. Select the text, then try the older copy command.
    getSelection().selectAllChildren(button.closest('details').querySelector('pre'))
    button.textContent=document.execCommand('copy')?'已复制，去发给 AI':'已选中，请按 Ctrl 或 ⌘ + C'
  }
}
function processAction(action){
  const [a,id]=action.split(':')
  if(portal.action(a,id,c))return
  if(hosted&&['seal','unlock','erase','lock'].includes(a))return
  if(hosted&&c.source==='api'&&['plan','import'].includes(a))return
  const post=c.posts.find(p=>p.id===id),note=c.posts.flatMap(p=>p.feedback).find(f=>f.id===id)
  const filename=c.source==='mock'?'demo-':'campaign-'
  switch(a){
    case 'close':return dismiss()
    case 'home':case 'backhome':return switchTo(c,true)
    case 'enter':return switchTo(campaigns[0])
    case 'topicpage':s.page='trends';break
    case 'fans':s.page='fans';break
    case 'fan':s.fan=c.platforms[id];break
    case 'manage':s.page='manage';break
    case 'conversions':s.page='conversions';s.moment=null;break
    case 'moment':{
      const fromTable=document.activeElement?.closest('.eventtable')
      s.moment=s.moment===id&&!fromTable?null:id
      redraw()
      if(fromTable)root.querySelector('.cv')?.scrollIntoView({block:'center'})
      root.querySelector('.cv-mark[data-act="'+CSS.escape('moment:'+id)+'"]')?.focus({preventScroll:true})
      return
    }
    case 'conversion':return show('导入转化数据',conversionFields(c),'导入',async fd=>{
      const file=fd.get('file'),target=c
      valid(file.size<=2097152,'文件不能超过 2 MiB。')
      const rows=parseCounts(await file.text())
      valid(c===target,'已切换活动。请回到原来的活动，再选一次文件。')
      if(c.cloud)return portal.review(c,{field:'conversion',name:fd.get('name').trim(),rows}).then(()=>{s.page='conversions';redraw();return '已导入 '+rows.length+' 条'})
      const message=mergeCounts(c,fd.get('name').trim(),rows)
      event(c,'导入转化数据',message);mark();s.page='conversions'
      return message
    })
    case 'conversionoff':return show('移除转化数据',hint('会删掉这个活动里的全部转化数据，帖子数据不受影响。'),'确认移除',()=>{
      if(c.cloud)return portal.review(c,{field:'conversionoff'}).then(()=>{s.page='manage';redraw();return '已移除'})
      delete c.conversion;event(c,'移除转化数据');mark();s.page='manage'
    })
    case 'countsheet':return download('转化数据模板.csv','\ufeff'+countSheet)
    case 'mention':return show('登记大 V 动态',mentionFields(c),'保存',fd=>{
      const row=addMention(c,post,fd)
      if(c.cloud)return portal.review(c,{field:'mention',post:post.id,...row}).then(()=>'已登记')
      event(c,'登记大 V 动态');mark();return '已登记'
    })
    case 'mentionoff':{
      if(c.cloud)return portal.review(c,{field:'mentionoff',id}).catch(showError)
      const owner=c.posts.find(p=>p.mentions?.some(m=>m.id===id))
      if(owner){owner.mentions=owner.mentions.filter(m=>m.id!==id);event(c,'删除大 V 动态');mark()}
      break
    }
    case 'mentiontone':{
      const item=c.posts.flatMap(p=>p.mentions??[]).find(m=>m.id===id)
      return show('改态度',`<p>${h(item.account)}：${h(item.text||'没有附加文字')}</p>`+toneField(item.tone),'保存',fd=>{
        if(c.cloud)return portal.review(c,{field:'mentiontone',id,tone:fd.get('tone')}).then(()=>'已修改')
        item.tone=fd.get('tone');mark();return '已修改'
      })
    }
    case 'organic':case 'adopt':case 'drop':{
      const keep=a!=='drop',kind=a==='organic'?'organic':'unknown',done=a==='organic'?'已认领':'已加入'
      if(c.cloud)return portal.review(c,{field:'found',id,keep,kind}).then(r=>{if(r)notify(keep?done+'，马上开始查数据':'已忽略')}).catch(showError)
      const item=c.found.find(x=>x.id===id)
      if(keep){register(c,{...item,kind},c.now);event(c,a==='organic'?'认领自来水':'加入跟踪',item.title)}
      c.found=c.found.filter(x=>x!==item);mark()
      notify(keep?done+'。点「模拟刷新」就会有数据。':'已忽略')
      break
    }
    case 'check':if(c.cloud)return portal.review(c,{field:'check',id,on:!c.checked?.[id]}).catch(showError);c.checked={...c.checked,[id]:!c.checked?.[id]};mark();break
    case 'all':s.all=true;break
    case 'recap':s.page='recap';s.tab=0;s.focus=null;s.kind='all';s.mode='total';break
    case 'link':return show('模拟原帖',hint(post.url)+hint('这个链接只用来区分 demo 示例里的帖子，不会打开外部网站。'))
    case 'samples':return detail(id)
    case 'pending':case 'interest':
      s.page='recap';s.tab=2;s.focus=null;s.tone=a==='pending'?'待回应':'全部';s.topic='全部';s.interest=id||'';break
    case 'list':return list()
    case 'open':return switchTo(campaigns.find(item=>item.id===id))
    case 'create':return edit(true,id)
    case 'aihelp':return show('用 AI 整理评论',aiHelp())
    case 'walk':{
      // Fixed demo cases used by the guide.
      dismiss();c=campaigns[0];resetView()
      const sample=c.posts.find(p=>p.url==='https://post.example/'+({fake:'stream-1/5',good:'note/3',flat:'note/2',praise:'stream-0/0'}[id]))
      if(sample){s.page='detail';s.post=sample.id;s.platform=sample.platform;s.mode=['fake','good','flat','praise'].includes(id)?'delta':'total'}
      if(id==='counts'&&c.conversion)s.page='conversions'
      redraw();window.scrollTo(0,0);return
    }
    case 'sheet':return download('投放记录模板.csv','﻿'+sheet)
    case 'config':return edit(false)
    case 'help':return show('新手指南',help())
    case 'sources':return show(hosted?'数据接入':'自动采集怎么开始',adapters(),'',null,true)
    case 'tableguide':return show('怎么导入表格',tableGuide(),'',null,true)
    case 'team':return show('团队网站',teamGuide(),'',null,true)
    case 'desktop':return show('用自己的电脑采集',desktopGuide(),'',null,true)
    case 'prompts':
      show('提示词清单',promptList(id),'',null,true)
      if(id)dialog.querySelector('#prompt-'+CSS.escape(id))?.scrollIntoView({block:'start'})
      return
    case 'copy':return copyPrompt(id)
    case 'copytext':return copyLink()
    case 'save':return workspace()
    case 'seal':case 'unlock':case 'erase':return password(a)
    case 'lock':return show('锁定工作区',hint('锁定后，本页内容会清空。上次加密保存的版本还在，之后没保存的改动会丢失。'),'锁定并清空本页',()=>{
      positions.clear();campaigns=[makeDemo()];c=campaigns[0];dirty=false;revision=null;resetView(true)
    })
    case 'tab':s.tab=Number(id);s.interest='';s.tone='全部';s.topic='全部';s.focus=null;s.kind='all';s.home=false;break
    case 'platform':s.platform=c.platforms[id];s.all=false;s.interest='';s.kind='all';s.focus=null;s.topic='全部';s.tone='全部';s.metric='';s.rank='likes';break
    case 'kind':s.kind=id;s.tab=1;s.home=false;break
    case 'mode':s.mode=id;if(dialog.open&&dialog.dataset.activePost)return detail(dialog.dataset.activePost);break
    case 'reset':return show('重置示例',hint('内置 demo 示例会恢复到最初的样子，包括帖子、评论和评分。自己的活动不受影响。'),'重置示例',()=>{
      c=campaigns[0]=makeDemo();resetView(true);return '示例已重置'
    })
    case 'refresh':case 'fail':case 'retry':
      valid(c.posts.length,'请先点「添加帖子」，至少加一篇。')
      notify(tick(c,a));mark();break
    case 'pause':
      change(c,c.state==='paused'?'active':'paused');mark();if(c.source==='api')notify('网页计划已更新。要暂停或恢复采集，还需在电脑助手里操作。');break
    case 'end':return show('结束活动',hint('结束后不能恢复，已有记录会保留，方便复盘。'+(c.source==='api'?'还要在电脑助手里点「结束」，否则可能继续采集并产生费用。':'')),'确认结束',()=>{
      change(c,'ended');mark();return '活动已结束'
    })
    case 'post':s.page='detail';s.post=id;s.platform=post.platform;break
    case 'add':case 'editpost':return editPost(id)
    case 'rules':return show('调整评分规则',ruleFields(c),'应用规则',fd=>{
      const weights=Object.fromEntries(Object.keys(c.weights).map(k=>[k,Number(fd.get(k))]))
      valid(Object.values(weights).some(v=>v>0),'请给至少一项互动填入大于 0 的分值。')
      if(c.cloud)return portal.review(c,{field:'weights',weights,target:Number(fd.get('target'))}).then(()=> '评分已更新')
      c.weights=weights;c.target=Number(fd.get('target'));event(c,'调整评分');mark()
    })
    case 'postcomments':dismiss();s.platform=post.platform;s.page='recap';s.interest='';s.tab=2;s.focus=id;s.tone='全部';s.topic='全部';break
    case 'unfocus':s.focus=null;break
    case 'topic':s.interest='';s.topic=id;break
    case 'tone':s.interest='';s.tone=id;break
    case 'done':if(c.cloud)return portal.review(c,{field:'done',id:note.id,done:!note.done}).catch(showError);note.done=!note.done;mark();break
    case 'review':return show('复核评论',`<p>${h(note.text)}</p>${pick('态度','tone',{'正向':'正向','中性':'中性','负向':'负向'},note.tone)}${field('主题（以逗号分隔）','topics',note.topics.join('，'))}<label class="check"><input type="checkbox" name="flag" ${note.flag?'checked':''}>需要回应</label>`,'保存复核',fd=>{
      const topics=[...new Set(fd.get('topics').split(/[,，]/).map(t=>t.trim()).filter(Boolean))]
      valid(topics.length&&topics.every(t=>!t.includes(':')),'请至少填一个主题，多个主题用逗号分开，别用英文冒号。')
      if(c.cloud)return portal.review(c,{field:'labels',id:note.id,tone:fd.get('tone'),topics,flag:fd.has('flag'),done:note.done}).then(()=> '已保存复核')
      Object.assign(note,{topics,tone:fd.get('tone'),flag:fd.has('flag'),reviewed:true});mark();s.topic='全部'
    })
    case 'preview':return show('复盘报告 · Markdown',`<pre>${h(report(c))}</pre>`,null,null,true)
    case 'note':return show('团队复盘',area('哪些帖子表现好？下次打算怎么做？','note',c.note),'保存结论',fd=>{if(c.cloud)return portal.review(c,{field:'note',note:fd.get('note')}).then(()=> '已保存结论');c.note=fd.get('note');mark()})
    case 'report':portal.exported(c,'report');return download(filename+'review.md',report(c),'text/markdown')
    case 'csv':portal.exported(c,'csv');return download(filename+'snapshots.csv',csvExport(c))
    case 'comments':portal.exported(c,'comments');return download(filename+'feedback.csv',commentCSV(c))
    case 'template':return download('template.csv','\ufeff'+template+'\r\n')
    case 'import':return importData()
    case 'plan':return download('plan.json',JSON.stringify(plan(c),null,2),'application/json')
  }
  redraw()
  if(['post','conversions','fans','topicpage','recap','manage','postcomments','interest','pending'].includes(a))window.scrollTo(0,0)
}
function detail(id){
  const post=c.posts.find(p=>p.id===id)
  show(label(post),postDetails(c,s,post),null,null,true)
  dialog.dataset.activePost=id
}
document.addEventListener('click',e=>{
  const button=e.target.closest('button[data-act]')
  if(!button){
    const card=e.target.closest('.postcard')
    if(card&&!e.target.closest('.sp-plot'))processAction('post:'+card.dataset.id)
    return
  }
  if(!button.dataset.act.startsWith('mode:'))delete dialog.dataset.activePost
  try{processAction(button.dataset.act)}catch(error){showError(error)}
})
document.addEventListener('change',e=>{
  const {name,value}=e.target
  if(name==='campaign')return switchTo(campaigns.find(item=>item.id===value),true)
  if(name==='singlePost')return processAction('post:'+value)
  if(name==='metric'||name==='rank'){
    s[name]=value
    if(dialog.open&&dialog.dataset.activePost)detail(dialog.dataset.activePost)
    else redraw()
  }
})
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true}})
redraw()
if(hosted){
  const exits=typeof BroadcastChannel==='function'?new BroadcastChannel('st-members'):null
  if(exits)exits.onmessage=()=>portal.invalidate()
  window.addEventListener('st-auth',()=>exits?.postMessage('changed'))
  // A link pasted into a tab that is already open does not reload the page.
  // The popstate handler has already cleared the address, so use the event's.
  window.addEventListener('hashchange',e=>{
    const token=inviteIn(e.newURL)
    if(token)portal.join(token).catch(showError)
  })
  if(invited)portal.join(invited).catch(showError)
  else portal.poll(true)
  setInterval(()=>portal.poll(),20000)
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()})
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)portal.poll()})
}

function detect(link){
  try{
    const host=new URL(link).hostname
    if(/(^|\.)((twitter|x)\.com)$/.test(host))return 'X'
    if(/(^|\.)(xiaohongshu\.com|xhslink\.com)$/.test(host))return '小红书'
    if(host==='mp.weixin.qq.com')return '公众号'
    if(host==='mastodon.social')return 'Mastodon'
    if(/(^|\.)weibo\.(com|cn)$/.test(host))return '微博'
    if(/(^|\.)bilibili\.com$/.test(host))return 'B站'
    if(/(^|\.)(youtu\.be|youtube\.com)$/.test(host))return 'YouTube'
  }catch{}
}
function setupFees(form,p,quick){
  const fields=form.elements
  if(quick){
    fields.url.value=quick.url
    fields.cost.value=quick.cost
    fields.boost.value=quick.boost
  }
  function calculate(){
    const platform=detect(fields.url.value)
    if(!p&&c.platforms.includes(platform))fields.platform.value=platform
    if(fields.userId){
      fields.userId.parentElement.hidden=fields.kind.value!=='official'||fields.platform.value!=='小红书'
      fields.userId.disabled=fields.userId.parentElement.hidden
    }
    const wx=fields.platform.value==='公众号'
    fields.boost.disabled=wx
    fields.boost.parentElement.hidden=wx
    const partial={published:fields.published.value?Date.parse(fields.published.value+'Z'):null,registered:p?.registered??(c.source==='mock'?c.now:Date.now())}
    const total=[fields.cost.value,wx?'':fields.boost.value].filter(Boolean)
    const ratio=p?facts(c,p).rate:null
    form.querySelector('#feeSum').textContent=(platform&&!c.platforms.includes(platform)?'请先在「编辑主题」里勾选 '+platform+'。':'')+
      '本帖合计 '+money(total.length?total.reduce((n,v)=>n+Number(v),0):null)+(wx?'　分享率 '+(ratio==null?'有阅读量和分享数后才能算':ratio.toFixed(2)+'%'):'')+
      '　跟踪至 '+bj(windowEnd(c,partial))+' 北京时间'
  }
  form.oninput=calculate
  calculate()
}
function setupPage(){
  const quick=document.getElementById('inlinePost')
  if(quick){
    const {quick:link,fee,boost}=quick.elements
    quick.oninput=()=>{
      const pl=detect(link.value)
      boost.disabled=pl==='公众号'
      boost.parentElement.hidden=boost.disabled
      const values=[fee.value,boost.disabled?'':boost.value].filter(Boolean)
      document.querySelector('#quickSum').textContent=(pl||'平台待识别')+' · 本帖合计 '+money(values.length?values.reduce((n,x)=>n+Number(x),0):null)+(boost.disabled?' · 分享率待计算':'')
    }
    quick.onsubmit=e=>{
      e.preventDefault()
      if(looksSensitive(link.value,'quick'))return notify('链接可能含登录信息。请改用公开原帖链接。')
      editPost(null,{url:link.value,cost:fee.value,boost:boost.disabled?'':boost.value})
    }
  }
  const find=document.querySelector('#findRows')
  if(find)find.oninput=()=>{
    const value=find.value.toLowerCase().trim()
    root.querySelectorAll('.stack tbody tr,.feedback').forEach(node=>{
      const id=node.querySelector('.postlink')?.dataset.act.split(':')[1]
      node.hidden=!(node.textContent+' '+(c.posts.find(p=>p.id===id)?.account||'')).toLowerCase().includes(value)
    })
  }
}
document.addEventListener('keydown',e=>{
  if(e.target.matches('.postcard')&&e.key==='Enter')processAction('post:'+e.target.dataset.id)
})
