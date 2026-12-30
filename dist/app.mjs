import {account,hosted,cloudClient} from './cloud.mjs'
import {aiHelp,setupGuide} from './guide.mjs'
import {renderMonitor,bindPlots,bj} from './monitor.mjs'
import {facts} from './channels.mjs'
import {money,windowEnd} from './core.mjs'
import {campaign,change,validate,importRows,plan,event,status,label,valid,csvExport} from './core.mjs'
import {makeDemo,tick} from './mock.mjs'
import {report,commentCSV} from './report.mjs'
import {template,parse,looksSensitive,sheet} from './csv.mjs'
import {btn,small,actionIcon,esc as h,hint,field,pick,area,bindCharts} from './ui.mjs'
import {postDetails,flags,stateBadge,available} from './views.mjs'
import {configFields,readCampaign,fieldsPost,readPost,ruleFields,adapters,help} from './forms.mjs'
import * as vault from './vault.mjs'
const root=document.querySelector('#root'),dialog=document.querySelector('dialog'),toast=document.querySelector('#toast')
let campaigns=[makeDemo()],c=campaigns[0],s={},timer,dirty=false,revision=null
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
function redraw(){
  remember()
  const ps=c.posts.filter(p=>p.platform===s.platform),keys=available(ps,s.platform)
  if(!keys.includes(s.rank)&&s.rank!=='score')s.rank=keys[0]
  root.innerHTML=renderMonitor(c,s,campaigns)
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
  const msg=e.constructor===Error?e.message:e.name==='QuotaExceededError'?'本机空间不足，请先导出文件。':'操作未完成，请检查输入和本机权限。'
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
    if(credentialForm)form.reset()
    const submitButton=form.querySelector('[type=submit]')
    if(form.inert)return
    form.inert=true
    submitButton.disabled=true
    try{
      for(const [key,value] of data){
        if(!credentialForm&&typeof value==='string'&&!['pass','again'].includes(key))valid(!looksSensitive(value,key),'请先移除凭据和授权信息。')
      }
      const result=await callback(data)
      if(dialog.contains(form)){
        dismiss();redraw()
        if(result)notify(result)
      }
    }catch(error){showError(error)}
    finally{submitButton.disabled=false;form.inert=false}
  }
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
  openSetup:()=>show('网页自动采集',setupGuide()),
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
    valid(!campaigns.some(item=>item.id!==next.id&&item.name.toLowerCase()===next.name.toLowerCase()),'宣发主题已存在，请换一个名称')
    if(next.cloud)return portal.start(next)
    if(create){campaigns.push(next);c=next;dirty=true;resetView()}
    else{update(next);if(!c.platforms.includes(s.platform))resetView()}
    if(hosted&&next.source==='api')return '活动草稿已创建。添加帖子后请确认开始采集。'
    if(hosted)return '这类活动仅在本页保留，请在退出前导出。'
    return create?'活动已创建。关闭或刷新前，请在工作区加密保存。':'已更新本活动的设置'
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
      portal:'公开站只演示，真实采集需要团队专属网址。无需在这里填写活动名或密钥。',
      api:hosted?'先登记帖子，再确认启动。按服务商账单计费，任务会在关页后继续。':'网页只做计划。密钥稍后在你电脑上的助手里填写，点确认前不会产生费用。',
      mock:'使用 demo 示例练习。每点一次模拟刷新，时间就往前走一轮。',
      csv:'建好后再选文件。不用开通服务，首次导入时可按表格日期调整监测时间。'
    }[source]
    const apiFields=dialog.querySelector('#apiFields')
    apiFields.hidden=!api
    const platforms=[...dialog.querySelectorAll('[name=apiPlatform]:checked')].map(x=>x.value)
    const red=platforms.includes('小红书'),x=platforms.includes('X')
    dialog.querySelector('#xPick').hidden=!x
    dialog.querySelector('#cnPick').hidden=!(red||platforms.includes('公众号'))
    apiFields.querySelectorAll('input,select').forEach(el=>{
      const available=el.value==='readings'?red:el.value==='followers'?x||red:true
      if(el.name==='features')el.parentElement.hidden=!available
      el.disabled=!api||!available
    })
    dialog.querySelector('#commonPlatforms').hidden=api||legacy
    const cap=dialog.querySelector('[name=maxCalls]')
    cap.disabled=api;cap.parentElement.hidden=api
  }
  if(select)select.onchange=changeSource
  dialog.querySelectorAll('[name=apiPlatform]').forEach(el=>el.onchange=changeSource)
  changeSource()
}
function editPost(id,quick){
  const copy=structuredClone(c),p=copy.posts.find(p=>p.id===id)
  show(id?'编辑帖子':'添加帖子',fieldsPost(c,s.platform,p),'保存帖子',fd=>{
    valid(copy.state!=='ended'||p,'活动已结束，不能新增监测任务')
    if(!p){const pl=detect(fd.get('url'));valid(!pl||pl===fd.get('platform'),'链接与所选平台不一致，请先核对平台设置')}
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
  show('全部活动',campaigns.map(item=>`<button class="project" data-act="open:${item.id}"><span>${h(item.name)}<small>${item.platforms.length} 个平台 · ${item.posts.length} 篇帖子 · ${item.source==='mock'?item.calls+' 次模拟调用':item.source==='api'?hosted?(item.cloud?'网页自动采集':'未启动的草稿'):'本地 API 计划':'CSV 导入'}</small></span>${flags(item)}${stateBadge(item)}</button>`).join('')+
    `<div class="actions flow">${btn('create','创建我的 Campaign','add','primary')}${btn('save','工作区','vault')}</div>`+hint('示例始终单独运行。自建活动默认保存在内存，关页前请加密保存。'))
}
function workspace(){
  if(hosted)return portal.menu()
  const existing=vault.saved()
  const canSave=(!existing||revision===existing)&&campaigns.length>1
  show('本地工作区',`<p>${campaigns.length-1} 个自建活动 · ${dirty?'有未保存的更改':'当前无未保存更改'}</p>`+
    hint('默认只在当前页面处理。手动保存会将所有自建活动加密存入此浏览器，内置示例不写入。口令遗失无法找回，离开共享设备前请锁定。')+
    `<div class="actions flow">${canSave?btn('seal',existing?'更新加密存档':'加密保存','vault','primary'):''}${existing?btn('unlock','解锁本机存档'):''}${campaigns.length>1?btn('lock','锁定并清空会话'):''}${existing?btn('erase','删除本机存档','','danger'):''}</div>`+
    (existing&&!canSave?hint('本机已有存档，需先解锁才能更新。只在自己的浏览器配置文件上使用。'):'')+
    hint('下载的报告和 CSV 为明文，需自行妥善保管。'))
}
function password(op){
  const save=op==='seal',erase=op==='erase',previous=vault.saved()
  const title=save?'保存加密存档':erase?'删除加密存档':'解锁工作区'
  show(title,field('工作区口令（至少 12 个字符）','pass','','password','required minlength="12" autocomplete="off"',true)+
    (save&&!previous?field('再输入一次','again','','password','required autocomplete="off"',true):'')+
    hint(save?'保存当前自建活动，覆盖之前的本机版本。请勿使用任何 API 密钥。':erase?'永久移除本机加密存档，当前会话不会清空。':'将用存档替换当前页面内全部自建活动。请确认已导出未保存数据。'),title,async fd=>{
    const pass=fd.get('pass')
    if(save){
      if(!previous)valid(pass===fd.get('again'),'两次口令不一致')
      else {valid(previous===revision,'请先解锁最新存档');await vault.unlock(pass,previous)}
      revision=await vault.save(pass,campaigns.slice(1).filter(x=>!x.cloud),previous);dirty=false
      return '本机工作区已加密保存'
    }
    if(erase){await vault.erase(pass,previous);revision=null;dirty=campaigns.length>1;return '已删除本机存档'}
    const decoded=await vault.unlock(pass,previous)
    valid(Array.isArray(decoded)&&decoded.length&&decoded.every(item=>!item.demo&&!item.cloud&&validate(item)),'存档无效')
    campaigns=[campaigns[0],...decoded];c=campaigns[1];revision=previous;dirty=false;resetView()
    return '已解锁本机工作区'
  })
}
function importData(){
  show('导入表格',hint(c.source==='api'?'选择电脑助手生成的结果表。请回到下载计划时使用的同一个活动。':'每行填平台、帖子链接、记录时间和至少一项数据。时间按北京时间填写，例如 2026-09-17 10:20。请用 Excel 另存为 CSV UTF-8。')+
    (c.source==='csv'?small('sheet','下载中文模板','download')+(c.posts.length?'':'<label class="check"><input type="checkbox" checked name="dates">按表格时间自动扩展监测日期</label>'):'')+
    `<label class="field">选择 CSV 文件<input type="file" accept=".csv,text/csv" name="file" required></label>${c.source==='csv'?small('template','下载完整英文模板','download'):''}`+
    hint('同一帖子同一时刻只记一次，互补字段合并，冲突则整批取消。每次最多 5,000 行、2 MiB。'), '校验并导入',async fd=>{
      const f=fd.get('file')
      valid(f.size<=2097152,'文件超过 2 MiB')
      const target=c,content=await f.text()
      valid(c===target,'活动已切换，请重新导入')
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
    case 'all':s.all=true;break
    case 'recap':s.page='recap';s.tab=0;s.focus=null;s.kind='all';s.mode='total';break
    case 'link':return show('模拟原帖',hint(post.url)+hint('示例链接仅作为唯一标识，不会访问外部网站。'))
    case 'samples':return detail(id)
    case 'pending':case 'interest':
      s.page='recap';s.tab=2;s.focus=null;s.tone=a==='pending'?'待回应':'全部';s.topic='全部';s.interest=id||'';break
    case 'list':return list()
    case 'open':return switchTo(campaigns.find(item=>item.id===id))
    case 'create':return edit(true,id)
    case 'aihelp':return show('用 AI 整理评论',aiHelp())
    case 'walk':{
      // The guide's sample post, the only demo post with an ad-spend period on its chart.
      dismiss();c=campaigns[0];resetView();s.platform='小红书';s.all=false
      const sample=c.posts.find(p=>p.url==='https://post.example/note/3')
      if(sample){s.page='detail';s.post=sample.id}
      redraw();window.scrollTo(0,0);return
    }
    case 'sheet':return download('投放记录模板.csv','﻿'+sheet)
    case 'config':return edit(false)
    case 'help':return show('新手指南',help())
    case 'sources':return show('数据接入',adapters())
    case 'save':return workspace()
    case 'seal':case 'unlock':case 'erase':return password(a)
    case 'lock':return show('锁定工作区',hint('未保存的修改将丢失，本机加密存档保留。'),'锁定并清空会话',()=>{
      positions.clear();campaigns=[makeDemo()];c=campaigns[0];dirty=false;revision=null;resetView(true)
    })
    case 'tab':s.tab=Number(id);s.interest='';s.tone='全部';s.topic='全部';s.focus=null;s.kind='all';s.home=false;break
    case 'platform':s.platform=c.platforms[id];s.all=false;s.interest='';s.kind='all';s.focus=null;s.topic='全部';s.tone='全部';s.metric='';s.rank='likes';break
    case 'kind':s.kind=id;s.tab=1;s.home=false;break
    case 'mode':s.mode=id;if(dialog.open&&dialog.dataset.activePost)return detail(dialog.dataset.activePost);break
    case 'reset':return show('重置示例',hint('只替换内置示例的模拟记录、评论与评分设置，其他活动保持不变。'),'重置示例',()=>{
      c=campaigns[0]=makeDemo();resetView(true);return '示例已重置'
    })
    case 'refresh':case 'fail':case 'retry':
      valid(c.posts.length,'请先登记至少一篇帖子')
      notify(tick(c,a));mark();break
    case 'pause':
      change(c,c.state==='paused'?'active':'paused');mark();if(c.source==='api')notify('网页计划已变更，本地进程需另行操作');break
    case 'end':return show('结束活动',hint('结束后无法恢复采集，保留已有记录用于复盘。'+(c.source==='api'?'本地任务须另行执行 end。':'')),'确认结束',()=>{
      change(c,'ended');mark();return '活动已结束'
    })
    case 'post':s.page='detail';s.post=id;s.platform=post.platform;break
    case 'add':case 'editpost':return editPost(id)
    case 'rules':return show('调整评分规则',ruleFields(c),'应用规则',fd=>{
      const weights=Object.fromEntries(Object.keys(c.weights).map(k=>[k,Number(fd.get(k))]))
      valid(Object.values(weights).some(v=>v>0),'请启用至少一项指标')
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
      valid(topics.length&&topics.every(t=>!t.includes(':')),'请填写主题且不使用英文冒号')
      if(c.cloud)return portal.review(c,{field:'labels',id:note.id,tone:fd.get('tone'),topics,flag:fd.has('flag'),done:note.done}).then(()=> '已保存复核')
      Object.assign(note,{topics,tone:fd.get('tone'),flag:fd.has('flag'),reviewed:true});mark();s.topic='全部'
    })
    case 'preview':return show('复盘报告 · Markdown',`<pre>${h(report(c))}</pre>`,null,null,true)
    case 'note':return show('团队复盘',area('观察、结论与下次行动','note',c.note),'保存结论',fd=>{if(c.cloud)return portal.review(c,{field:'note',note:fd.get('note')}).then(()=> '已保存结论');c.note=fd.get('note');mark()})
    case 'report':return download(filename+'review.md',report(c),'text/markdown')
    case 'csv':return download(filename+'snapshots.csv',csvExport(c))
    case 'comments':return download(filename+'feedback.csv',commentCSV(c))
    case 'template':return download('template.csv','\ufeff'+template+'\r\n')
    case 'import':return importData()
    case 'plan':return download('plan.json',JSON.stringify(plan(c),null,2),'application/json')
  }
  redraw()
  if(['post','fans','topicpage','recap','manage','postcomments','interest','pending'].includes(a))window.scrollTo(0,0)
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
  portal.poll(true)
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
    form.querySelector('#feeSum').textContent=(platform&&!c.platforms.includes(platform)?'需先在设置启用 '+platform+'。':'')+
      '本帖合计 '+money(total.length?total.reduce((n,v)=>n+Number(v),0):null)+(wx?'　分享率 '+(ratio==null?'有阅读与分享数据后计算':ratio.toFixed(2)+'%'):'')+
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
      if(looksSensitive(link.value,'quick'))return notify('请移除授权信息')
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
