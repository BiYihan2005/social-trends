import {campaign,change,validate,importRows,plan,event,status,label,valid,csvExport} from './core.mjs'
import {makeDemo,tick} from './mock.mjs'
import {report,commentCSV} from './report.mjs'
import {template,parse,looksSensitive} from './csv.mjs'
import {btn,small,actionIcon,esc as h,hint,field,pick,area,bindCharts} from './ui.mjs'
import {shell,overview,postView,postDetails,discussion,effects,tasks,reportView,flags,stateBadge,available} from './views.mjs'
import {configFields,readCampaign,fieldsPost,readPost,ruleFields,adapters,help} from './forms.mjs'
import * as vault from './vault.mjs'
const root=document.querySelector('#root'),dialog=document.querySelector('dialog'),toast=document.querySelector('#toast')
const views=[overview,postView,discussion,effects,tasks,reportView]
let campaigns=[makeDemo()],c=campaigns[0],s={},timer,dirty=false,revision=null
function resetView(home=false){
  s={tab:0,platform:c.platforms[0],home,rank:'likes',metric:'',mode:'',kind:'all',tone:'全部',topic:'全部',focus:null}
}
resetView(true)
function redraw(){
  const ps=c.posts.filter(p=>p.platform===s.platform),keys=available(ps,s.platform)
  if(!keys.includes(s.rank)&&s.rank!=='score')s.rank=keys[0]
  root.innerHTML=shell(c,s,views[s.tab](c,s))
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
function show(title,content,submit='',callback=null,wide=false){
  dialog.className=wide?'large':''
  dialog.innerHTML=`<form autocomplete="off"><div class="modalhead"><h2 id="sheet-title">${h(title)}</h2>${actionIcon('close','关闭','close')}</div>
    <div class="modalbody">${content}</div><div class="error" role="alert"></div>
    ${submit?`<div class="modalfoot">${btn('close','取消')}<button type="submit" class="primary">${h(submit)}</button></div>`:''}</form>`
  const form=dialog.querySelector('form')
  form.onsubmit=async e=>{
    e.preventDefault()
    if(!callback)return
    const data=new FormData(form)
    const submitButton=form.querySelector('[type=submit]')
    if(form.inert)return
    form.inert=true
    submitButton.disabled=true
    try{
      for(const [key,value] of data){
        if(typeof value==='string'&&!['pass','again'].includes(key))valid(!looksSensitive(value),'请先移除凭据和授权信息。')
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
function update(newValue){
  campaigns[campaigns.indexOf(c)]=newValue;c=newValue
  if(!c.demo)dirty=true
}
function mark(){if(!c.demo)dirty=true}
function switchTo(next,home=false){
  dismiss();c=next;resetView(home);redraw();window.scrollTo(0,0)
}
function edit(create){
  const model=create?campaign():structuredClone(c)
  show(create?'创建我的 Campaign':'活动设置',configFields(model,create),create?'创建活动':'保存设置',fd=>{
    const next=readCampaign(structuredClone(model),fd,create)
    if(create){campaigns.push(next);c=next;dirty=true;resetView()}
    else{update(next);if(!c.platforms.includes(s.platform))resetView()}
    return create?'活动已创建。关闭或刷新前，请在工作区加密保存。':'已更新本活动的设置'
  },true)
  const select=dialog.querySelector('[name=source]')
  function changeSource(){
    const source=select?.value||model.source
    dialog.querySelector('#sourcehint').textContent={
      api:'仅提供 Mastodon 自托管采集。网页不接收令牌，创建后请前往采集任务下载计划。',
      mock:'全部标记为 Demo Data，按监测起点启动模拟时钟，不接收实测数据。',
      csv:'只导入已有快照，不发起外部请求。监测起止时间需覆盖历史观测。'
    }[source]
    dialog.querySelectorAll('[name=platforms],[name=custom]').forEach(el=>{
      if(source==='api'&&el.type==='checkbox')el.checked=el.value==='Mastodon'
      el.disabled=source==='api'
    })
  }
  if(select)select.onchange=changeSource
  changeSource()
}
function editPost(id){
  const copy=structuredClone(c),p=copy.posts.find(p=>p.id===id)
  show(id?'编辑帖子':'登记帖子',fieldsPost(c,s.platform,p),'保存帖子',fd=>{
    valid(copy.state!=='ended'||p,'活动已结束，不能新增监测任务')
    readPost(copy,p,fd);validate(copy);update(copy)
    s.platform=p?.platform||fd.get('platform');s.kind='all'
    return '已保存帖子'
  })
}
function download(name,data,type='text/csv'){
  const a=document.createElement('a')
  a.download=name
  const href=URL.createObjectURL(new Blob([data],{type:type+';charset=utf-8'}))
  a.href=href;a.click();setTimeout(()=>URL.revokeObjectURL(href),15000)
}
function list(){
  show('全部活动',campaigns.map(item=>`<button class="project" data-act="open:${item.id}"><span>${h(item.name)}<small>${item.platforms.length} 个平台 · ${item.posts.length} 篇帖子 · ${item.source==='mock'?item.calls+' 次模拟调用':item.source==='api'?'本地 API 计划':'CSV 导入'}</small></span>${flags(item)}${stateBadge(item)}</button>`).join('')+
    `<div class="actions flow">${btn('create','创建我的 Campaign','add','primary')}${btn('save','工作区','vault')}</div>`+hint('示例始终单独运行。自建活动默认保存在内存，关页前请加密保存。'))
}
function workspace(){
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
      revision=await vault.save(pass,campaigns.slice(1),previous);dirty=false
      return '本机工作区已加密保存'
    }
    if(erase){await vault.erase(pass,previous);revision=null;dirty=campaigns.length>1;return '已删除本机存档'}
    const decoded=await vault.unlock(pass,previous)
    valid(Array.isArray(decoded)&&decoded.length&&decoded.every(item=>!item.demo&&validate(item)),'存档无效')
    campaigns=[campaigns[0],...decoded];c=campaigns[1];revision=previous;dirty=false;resetView()
    return '已解锁本机工作区'
  })
}
function importData(){
  show('导入快照与评论',hint('仅导入获得授权的 UTF-8 CSV。必填 platform、url、collectedAt，采集时间须带时区并处于当前监测窗口。')+
    `<label class="field">选择 CSV 文件<input type="file" accept=".csv,text/csv" name="file" required></label>${small('template','下载 CSV 模板','download')}`+
    hint('同一帖子同一时刻只记一次，互补字段合并，冲突则整批取消。每次最多 5,000 行、2 MiB。'), '校验并导入',async fd=>{
      const f=fd.get('file')
      valid(f.size<=2097152,'文件超过 2 MiB')
      const target=c,content=await f.text()
      valid(c===target,'活动已切换，请重新导入')
      const result=importRows(target,parse(content))
      update(result.c)
      return result.msg
    })
}
function processAction(action){
  const [a,id]=action.split(':')
  const post=c.posts.find(p=>p.id===id),note=c.posts.flatMap(p=>p.feedback).find(f=>f.id===id)
  const filename=c.source==='mock'?'demo-':'campaign-'
  switch(a){
    case 'close':return dismiss()
    case 'home':return switchTo(campaigns[0],true)
    case 'enter':
      switchTo(campaigns[0])
      return show('体验 Lumen Notes 新品发布',`<p>${h(c.brief)}</p>
        <p class="hint">Demo Data · 以下操作只改变示例。可随时在页底重置。</p>
        ${[['查看活动配置','核对官号、预算、平台和监测窗口'],['模拟一次采集','推进一个周期，试试限流、重试和暂停'],['复核用户反馈','筛选待回应的评论，修正主题和态度'],['生成传播复盘','核对成本、填写结论并导出报告']].map(([a,b],i)=>`<button type="button" class="project" data-act="tour:${i}"><span>${a}<small>${b}</small></span></button>`).join('')}`)
    case 'tour':
      dismiss()
      if(id==='0')return edit(false)
      s.tab=[0,4,2,5][Number(id)]
      if(id==='1')notify(tick(c))
      break
    case 'list':return list()
    case 'open':return switchTo(campaigns.find(item=>item.id===id))
    case 'create':return edit(true)
    case 'config':return edit(false)
    case 'help':return show('使用指南',help())
    case 'sources':return show('数据接入',adapters())
    case 'save':return workspace()
    case 'seal':case 'unlock':case 'erase':return password(a)
    case 'lock':return show('锁定工作区',hint('未保存的修改将丢失，本机加密存档保留。'),'锁定并清空会话',()=>{
      campaigns=[makeDemo()];c=campaigns[0];dirty=false;revision=null;resetView(true)
    })
    case 'tab':s.tab=Number(id);s.focus=null;s.kind='all';s.home=false;break
    case 'platform':s.platform=c.platforms[id];s.mode='';s.kind='all';s.focus=null;s.topic='全部';s.tone='全部';s.metric='';s.rank='likes';break
    case 'kind':s.kind=id;s.tab=1;s.home=false;break
    case 'mode':s.mode=id;if(dialog.open&&dialog.dataset.activePost)return detail(dialog.dataset.activePost);break
    case 'reset':return show('重置示例',hint('只替换内置示例的模拟记录、评论与评分设置，其他活动保持不变。'),'重置示例',()=>{
      c=campaigns[0]=makeDemo();resetView();return '示例已重置'
    })
    case 'refresh':case 'fail':case 'retry':
      valid(c.posts.length,'请先登记至少一篇帖子')
      notify(tick(c,a));mark();break
    case 'pause':
      change(c,c.state==='paused'?'active':'paused');mark();if(c.source==='api')notify('网页计划已变更，本地进程需另行操作');break
    case 'end':return show('结束活动',hint('结束后无法恢复采集，保留已有记录用于复盘。'+(c.source==='api'?'本地任务须另行执行 end。':'')),'确认结束',()=>{
      change(c,'ended');mark();return '活动已结束'
    })
    case 'post':return detail(id)
    case 'add':case 'editpost':return editPost(id)
    case 'rules':return show('调整评分规则',ruleFields(c),'应用规则',fd=>{
      const weights=Object.fromEntries(Object.keys(c.weights).map(k=>[k,Number(fd.get(k))]))
      valid(Object.values(weights).some(v=>v>0),'请启用至少一项指标')
      c.weights=weights;c.target=Number(fd.get('target'));event(c,'调整评分');mark()
    })
    case 'postcomments':dismiss();s.platform=post.platform;s.tab=2;s.focus=id;s.tone='全部';s.topic='全部';break
    case 'unfocus':s.focus=null;break
    case 'topic':s.topic=id;break
    case 'tone':s.tone=id;break
    case 'done':note.done=!note.done;mark();break
    case 'review':return show('复核评论',`<p>${h(note.text)}</p>${pick('态度','tone',{'正向':'正向','中性':'中性','负向':'负向'},note.tone)}${field('主题（以逗号分隔）','topics',note.topics.join('，'))}<label class="check"><input type="checkbox" name="flag" ${note.flag?'checked':''}>需要回应</label>`,'保存复核',fd=>{
      const topics=[...new Set(fd.get('topics').split(/[,，]/).map(t=>t.trim()).filter(Boolean))]
      valid(topics.length&&topics.every(t=>!t.includes(':')),'请填写主题且不使用英文冒号')
      Object.assign(note,{topics,tone:fd.get('tone'),flag:fd.has('flag'),reviewed:true});mark();s.topic='全部'
    })
    case 'preview':return show('复盘报告 · Markdown',`<pre>${h(report(c))}</pre>`,null,null,true)
    case 'note':return show('团队复盘',area('观察、结论与下次行动','note',c.note),'保存结论',fd=>{c.note=fd.get('note');mark()})
    case 'report':return download(filename+'review.md',report(c),'text/markdown')
    case 'csv':return download(filename+'snapshots.csv',csvExport(c))
    case 'comments':return download(filename+'feedback.csv',commentCSV(c))
    case 'template':return download('template.csv','\ufeff'+template+'\r\n')
    case 'import':return importData()
    case 'plan':return download('plan.json',JSON.stringify(plan(c),null,2),'application/json')
  }
  redraw()
}
function detail(id){
  const post=c.posts.find(p=>p.id===id)
  show(label(post),postDetails(c,s,post),null,null,true)
  dialog.dataset.activePost=id
}
document.addEventListener('click',e=>{
  const button=e.target.closest('button[data-act]')
  if(!button)return
  if(!button.dataset.act.startsWith('mode:'))delete dialog.dataset.activePost
  try{processAction(button.dataset.act)}catch(error){showError(error)}
})
document.addEventListener('change',e=>{
  const {name,value}=e.target
  if(name==='metric'||name==='rank'){
    s[name]=value
    if(dialog.open&&dialog.dataset.activePost)detail(dialog.dataset.activePost)
    else redraw()
  }
})
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=true}})
redraw()
