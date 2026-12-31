import {btn,small,hint,field,pick,esc as h} from './ui.mjs'
import {status,plan,words,discovers} from './core.mjs'
import {aiServices,isAI} from './models.mjs'

// Only the team Worker injects this marker. The public preview has connect-src 'none'.
export const hosted=!!globalThis.document?.querySelector?.('meta[name="st-cloud"][content="1"]') &&
  globalThis.location.protocol==='https:' && !globalThis.location.hostname.endsWith('.github.io')
const blank=()=>({ready:false,providers:[],rev:null,tag:null,sessionTag:'',offline:false,role:'',name:'',email:'',usage:null})
export const account=blank()
export const roleNames={viewer:'只看',editor:'编辑',admin:'管理员'}
// Buttons a view-only member cannot use. The backend refuses them as well.
export const editing=['add','editpost','config','pause','end','rules','note','done','review','cloudStart','aihelp','share','create','mention','mentionoff','mentiontone','check','organic','adopt','drop','conversion','conversionoff','intake']
export const readOnly=()=>hosted&&account.ready&&account.role==='viewer'
const vendorNames={tikhub:'TikHub',twittrapi:'TwittrAPI',xpoz:'XPOZ'}
const nameOf=k=>isAI(k)?aiServices[k].name:vendorNames[k]
const uses={tikhub:'小红书、公众号',twittrapi:'X · 浏览量',xpoz:'X · 曝光量，需 Live 权限'}
const codes={signin:'邮箱或密码不对，或者登录已经过期，请重新登录。还是进不去的话，请管理员看看账号有没有被停用。',switched:'登录账号已切换，请确认当前账号后重新登录。',setup:'团队工作区尚未配置好，请联系管理员检查数据库连接和加密设置。',
  storage:'暂时无法访问工作区，请联系管理员检查数据库连接和权限。',key:'密钥格式不对，请只粘贴所选服务商的密钥。',missing:'还缺少对应服务的密钥，请管理员到「团队 → 密钥设置」里添加。',consent:'待提交的内容有变化，请重新核对后再确认。',
  stale:'活动刚刚有更新，请关闭窗口，点「同步」后再试。',unsafe:'请从活动资料里移除密钥或数据库地址。密钥只填在「密钥设置」里。',limit:'工作区容量已满，请先导出数据，再联系管理员。',
  plan:'请检查采集时间、帖子链接和请求上限。上限必须高于已经用掉的次数。',no_samples:'暂无可发送的评论。请确认已采集评论原文。系统会过滤可能含个人信息的评论。',
  cooldown:'请稍后再试。每分钟仅能发起一次 AI 分析。',ai_failed:'未能生成可核对的草稿。请检查模型名称、账号权限和余额，也可以换一个模型再试。系统不会自动重发。',
  role:'你的账号没有这个权限。需要的话，请管理员修改你的权限。',locked:'密码输错的次数太多，请过 15 分钟再试。',gone:'找不到这个活动。可能已经改成只有创建人可见了。',
  invite:'这个链接已经用过或者过期了，请管理员重新发一个。',allow:'请填写完整的邮箱，或者用 @ 开头的公司邮箱后缀，比如 @company.com。',mismatch:'这个邀请限定了邮箱，请换成管理员指定的邮箱。',
  taken:'没能创建账号，这个邮箱可能已经注册过了。可以直接登录，或者请管理员发一个重设密码的链接。',password:'密码要 12 位以上，最长 72 个字母或数字。也不要用太常见的密码。',current:'原来的密码不对。',
  name:'请填写名字，最多 30 个字。',email:'请检查邮箱格式。',seats:'最多 20 个人，还没用的邀请也算在内。请先停用成员或者作废邀请。',self:'不能修改自己的权限，请另一位管理员来改。',owner:'只有创建人能修改谁能看到。',mention:'没能登记。请检查账号、粉丝数、时间和原话，也可能这条已经登记过了。',counts:'请检查转化数据。数量填 0 或正整数，时间不能晚于现在，最多保留 5,000 条。',
  cap_value:'请填 1 到 1000000 之间的整数。',
  failed:'暂时无法确认操作是否成功。请先点「同步」查看结果，避免重复扣费。'}
const issues={team_cap:'团队这个月的查询次数用完了，请管理员调高上限',capacity:'工作区已满，采集已暂停。请导出数据并联系管理员',denied:'服务商拒绝了查询，请管理员核对密钥和套餐权限',rate_limit:'请求过于频繁，等待重试',missing_credential:'密钥不可用，请管理员检查「密钥设置」',no_data:'服务商暂未提供有效数据',not_found:'帖子不可见，请确认原帖仍公开',
  transport:'连接超时',rejected:'服务商拒绝了本次查询',unavailable:'服务暂不可用',invalid_payload:'无法读取服务商返回的数据',outside_window:'已超过跟踪时段',exhausted:'请求次数已用完，可在「编辑主题」里提高上限',bad_id:'请检查原帖链接'}
const local=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'—'
const services=c=>[...new Set([...c.posts.map(p=>p.platform),...discovers(c)?c.platforms:[]].map(k=>k==='X'?c.xProvider:'tikhub'))]
// The most requests one post can take in one round, with every page read.
const perPost=(c,platform)=>1+(c.commentPages??1)*(Number(c.features.includes('comments'))+
  (platform==='X'&&c.features.includes('mentions')?c.xProvider==='xpoz'?3:2:0))
const searches=c=>discovers(c)?words(c).length*c.platforms.length:0
const counted=c=>c.posts.reduce((n,p)=>n+perPost(c,p.platform),0)+
  c.posts.filter(p=>p.platform==='小红书'&&c.features.includes('readings')).length+
  new Set(c.posts.filter(p=>p.kind==='official'&&p.platform!=='公众号'&&c.features.includes('followers'))
    .map(p=>p.platform+'|'+(p.userId||p.account).replace(/^@/,'').toLowerCase())).size
const missing=c=>services(c).filter(k=>!account.providers.includes(k))
const collection=c=>hosted&&c.source==='api'
export const cloudBar=()=>`<aside class="cloudbar"><div><b>${hosted?account.ready?h(account.name)+' · '+roleNames[account.role]:'团队网站':'想自动查帖子数据？'}</b>
  <span>${hosted?account.offline?'同步中断，请检查网络':account.ready?'开始采集以后，关掉网页也会继续查':'登录以后就能看到团队的活动':'要用哪家的 API、数据存在哪里、怎么一步步开始，这里都写了。'}</span></div>
  <div class="actions flow">${small('cloud',hosted?account.ready?'团队':'登录':'自动采集怎么开始','source')}
  ${account.ready&&!readOnly()?small('create:api','新建监测','add','primary'):''}</div></aside>`
// Who can see a campaign, shown next to its name.
export const visibility=c=>c.cloud?(c.cloud.shared?'团队可见':'只有我可见')+(c.cloud.mine===false?' · '+c.cloud.by+' 创建':''):''
export function cloudStatus(c){
  if(!collection(c))return ''
  const info=c.cloud,n=c.posts.length,search=discovers(c)
  const keys=missing(c),running=info&&status(c)!=='ended'
  const title=info?'云端已用 '+c.calls+' / '+c.maxCalls+' 次 · '+(status(c)==='ended'?'已结束':c.state==='paused'?'已暂停':info.nextAt?'按计划监测':'暂无待采任务'):
    n?'已登记 '+n+' 篇 · 每轮最多 '+counted(c)+' 次请求':search?'按关键词找新帖 · 每次 '+searches(c)+' 次请求':'添加要跟踪的帖子'
  const action=!account.ready?small('cloud','登录','vault','primary'):
    !n&&!search?small('add','添加第一篇帖子','add','primary'):!info&&!keys.length?small('cloudStart','开始采集','play','primary'):
      running&&c.state==='active'?small('pause','暂停活动','pause'):running&&c.calls<c.maxCalls&&!keys.length?small('pause','恢复活动','play','primary'):''
  const details=info?'上次采集成功 '+local(info.lastAt)+' · 下次预计采集 '+local(info.nextAt)+'（本地时间）'+
    (info.error?' · '+(issues[info.error]||'部分任务没有更新'):''):
    n||search?'点「开始采集」前不会扣费。首次建议把请求上限设为 1。':'先粘贴一篇原帖链接。启动采集后，网页会自动更新所选指标。投放费用需自行填写。'
  return `<section class="routehelp"><b>${h(title)}</b>${hint(details)}
  ${keys.length&&account.ready?hint('还缺少 '+keys.map(k=>vendorNames[k]).join('、')+' 的密钥'+(account.role==='admin'?'，点「密钥设置」添加。':'，请管理员添加。')):''}
  ${account.offline?hint('网页同步中断，后台可能仍在采集。请检查网络后点同步。'):''}
  <div class="actions flow">${action}${account.role==='admin'&&keys.length?small('tkeys','密钥设置','source','primary'):''}
  ${(n||search)&&status(c)!=='ended'?small('config','编辑主题','settings'):''}${info?.mine?small('share',info.shared?'改成只有我可见':'共享给团队'):''}</div></section>`
}
export function toPlan(c){
  const {log,cloud,shared,followerSamples,posts,calls,found,searchAdded,checked,conversion,intake,...fields}=c
  return {...fields,posts:posts.map(({feedback,samples,mentions,error,failures,retryAt,...post})=>post)}
}
export function cloudClient({show,notify,fail,apply,reset,current,busy,openSetup}){
  let pending=false,version=0,initial=true
  function clear(){
    version++;initial=false
    Object.assign(account,blank())
    reset()
  }
  async function call(op,params={},silent=false){
    if(!hosted)throw new Error('请打开团队网站的网址登录。')
    if(pending)throw new Error('正在同步，请稍后再试。')
    pending=true
    const epoch=version
    try{
      const reply=await fetch('/_st/v1',{method:'POST',redirect:'error',credentials:'same-origin',cache:'no-store',
        signal:AbortSignal.timeout(op==='analyze'?105000:25000),
        headers:{'Content-Type':'application/json','X-ST-Request':'1'},
        body:JSON.stringify({op,rev:account.rev,...params,tag:account.tag,sessionTag:account.sessionTag})})
      const body=await reply.json()
      if(epoch!==version)return
      if(body.error){
        if(['signin','switched'].includes(body.error)&&account.ready)clear()
        if(silent&&body.error==='signin'){initial=false;return}
        throw new Error(codes[body.error]||codes.failed)
      }
      if(!reply.ok)throw new Error(codes.failed)
      if(op==='login'||op==='logout')window.dispatchEvent(new Event('st-auth'))
      if(op==='logout'){clear();return}
      if(silent&&busy())return
      const offline=account.offline
      account.offline=false
      if(body.campaigns){
        initial=false
        Object.assign(account,{ready:true,rev:body.rev,tag:body.tag,sessionTag:body.sessionTag,providers:body.providers,usage:body.usage,...body.me})
        apply(body.campaigns,op)
      }
      else if(offline&&body.unchanged)apply(null,op)
      return body
    }catch(err){
      if(account.ready&&op==='sync'&&!account.offline){account.offline=true;apply(null,op)}
      throw new Error(Object.values(codes).includes(err.message)?err.message:codes.failed)
    }finally{pending=false}
  }
  const ask=(s,fn)=>show(s.title,s.body,s.action,fn,false,true)
  const ref=c=>({id:c.id,home:c.cloud.home,rev:c.cloud.rev})
  function menu(){
    if(!hosted)return openSetup()
    if(!account.ready){
      return ask({title:'登录',body:hint('第一次来的话，请先打开管理员发给你的邀请链接注册。忘了密码，可以请管理员发一个重设密码的链接。')+
        field('邮箱','email','','email','required autocomplete="username"')+
        field('密码','password','','password','required autocomplete="current-password"'),action:'登录'},async fd=>{
        await call('login',{email:fd.get('email').trim(),password:fd.get('password')})
      })
    }
    const {role,usage}=account
    show('团队',`<p><b>${h(account.name)}</b>（${h(account.email)}），权限是「${roleNames[role]}」。</p>
      <p>团队这个月查了 ${usage.used} 次${usage.cap==null?'，没有设上限':'，上限是 '+usage.cap+' 次'}。</p>
      ${role==='viewer'?hint('你可以看团队共享的活动和报告。想自己建活动的话，请管理员修改你的权限。'):''}
      ${role==='admin'?`<div class="actions flow">${small('tkeys','密钥设置','source')}${small('tmembers','成员和邀请')}${small('tlog','使用记录')}${small('tcap','每月查询上限')}</div>`:
        account.providers.length?hint('管理员已经填好的密钥：'+account.providers.map(nameOf).join('、')+'。'):role==='editor'?hint('管理员还没有填密钥，暂时不能开始采集。'):''}
      <div class="actions flow">${readOnly()?'':btn('create:api','新建监测','add','primary')}${small('tpass','修改密码')}${small('signout','退出登录')}</div>`)
  }
  const isAdmin=()=>hosted&&account.ready&&account.role==='admin'
  function keyMenu(){
    if(!isAdmin())return menu()
    const line=(k,use)=>{
      const exists=account.providers.includes(k)
      return `<div class="cloudkey"><div><b>${nameOf(k)}</b> <small>${exists?'已保存':'未设置'}</small><div>${use}</div></div>
        <div class="actions">${small('key:'+k,exists?'更换':'添加')+ (exists?small('remove:'+k,'移除'):'')}</div></div>`
    }
    const ai=Object.keys(aiServices),saved=ai.filter(k=>account.providers.includes(k)),rest=ai.filter(k=>!saved.includes(k))
    show('密钥设置',`<p>这里填一次，全团队一起用，费用从这些账号里扣。其他人看不到密钥的内容。</p>
      <h3>查帖子数据</h3><p>要看哪个平台就填哪家。小红书和公众号都用 TikHub，X 选一家就行。</p>
      ${Object.keys(vendorNames).map(k=>line(k,uses[k])).join('')}
      <h3>整理评论</h3><p>不用 AI 的话可以不填。平时用哪家就填哪家，填一家就够。</p>
      ${saved.map(k=>line(k,'AI 整理评论')).join('')}
      ${rest.length?`<div class="actions flow aikeys">${rest.map(k=>small('key:'+k,aiServices[k].name,'add')).join('')}</div>`:''}
      ${hint('密钥会加密以后再存进数据库，保存以后网页上也看不到内容。只是保存不会扣费。')}
      <div class="actions flow">${small('cloud','返回')}</div>`)
  }
  function key(name,remove){
    if(!isAdmin()||!isAI(name)&&!Object.hasOwn(uses,name))return menu()
    const label=nameOf(name),service=isAI(name)?aiServices[name]:null
    const url=service?.home??{tikhub:'https://user.tikhub.io/',xpoz:'https://www.xpoz.ai/',twittrapi:'https://www.twittrapi.com/'}[name]
    const body=remove?'':`<p>打开 <a href="${url}" target="_blank" rel="noopener noreferrer">${label} 后台 ↗</a>，创建一个 API Key，复制后粘贴到下面。${service?.note??''}</p>`+
      field('API Key','secret','','password','required minlength="12" maxlength="512" autocomplete="off" spellcheck="false"')
    ask({title:(remove?'移除 ':'设置 ')+label,body:body+hint(service?'这个密钥只用来整理评论。':'更换或者移除以后，正在用它的活动会先暂停，确认没问题再到活动里点「恢复活动」。'),action:remove?'确认移除':'加密保存'},async fd=>{
      await call(remove?'remove':'key',{provider:name,...remove?{}:{value:fd.get('secret').trim()}})
      keyMenu()
    })
  }
  let people=null
  async function members(fresh=true){
    if(!isAdmin())return menu()
    if(fresh||!people)people=await call('team')
    if(!people)return
    const line=m=>`<div class="cloudkey"><div><b>${h(m.name)}</b> <small>${m.active?roleNames[m.role]:'已停用'}</small><div>${h(m.email)}</div></div>
      <div class="actions">${m.email===account.email?'<small>这是你自己</small>':small('tmember:'+m.id,'修改')+(m.active?small('treset:'+m.id,'重设密码'):'')}</div></div>`
    const open=i=>`<div class="cloudkey"><div><b>${i.kind==='reset'?'重设密码的链接':'邀请链接 · '+roleNames[i.role]}</b><div>${i.allow?'只能用 '+h(i.allow)+' 注册，':''}${local(i.expires_at)} 前有效，还没人用</div></div>
      <div class="actions">${small('trevoke:'+i.id,'作废')}</div></div>`
    show('成员和邀请',`<div class="actions flow">${btn('tinvite','邀请同事','add','primary')}${small('cloud','返回')}</div>
      <h3>成员</h3>${people.members.map(line).join('')}
      ${people.invites.length?'<h3>还没用的链接</h3>'+people.invites.map(open).join(''):''}`,'',null,true)
  }
  const linkPage=(title,link,text)=>show(title,`<p>${text}</p>
      <label class="field">链接<input readonly data-copy value="${h(location.origin+'/#invite='+link)}"></label>
      <div class="actions flow">${btn('copytext','复制链接','','primary')}${small('tmembers','返回')}</div>
      ${hint('链接只在这里显示一次，关掉就看不到了。拿到链接的人就能注册，请直接发给本人，不要发到大群里。')}`)
  function invite(){
    if(!isAdmin())return menu()
    ask({title:'邀请同事',body:pick('对方能做什么','role',{editor:'编辑：能建活动、开始采集、写复盘',viewer:'只看：只能看共享的活动和报告',admin:'管理员：还能邀请同事、填密钥'},'editor')+
      field('限定邮箱（可以不填）','allow','','text','placeholder="同事的邮箱，或者 @company.com" autocomplete="off"')+
      hint('填了邮箱，就只有这个邮箱能注册。填 @company.com，就只有公司邮箱能注册。'),action:'生成邀请链接'},async fd=>{
      const {link}=await call('invite',{role:fd.get('role'),allow:fd.get('allow').trim()})
      linkPage('邀请链接',link,'把这个链接发给同事，对方打开以后自己填名字、邮箱和密码。链接 7 天内有效，只能用一次。')
    })
  }
  function member(id){
    const m=people?.members.find(x=>x.id===id)
    if(!isAdmin()||!m)return menu()
    ask({title:'修改 '+m.name,body:pick('权限','role',roleNames,m.role)+
      pick('账号','active',{yes:'可以登录',no:'停用'},m.active?'yes':'no')+
      hint('停用以后，对方马上就登录不了。对方共享给团队的活动会继续采集，其他人也能接着管。没有共享的活动会暂停。以后可以再改回来。'),action:'保存'},async fd=>{
      people=await call('member',{id,role:fd.get('role'),active:fd.get('active')==='yes'})
      members(false)
    })
  }
  function reset(id){
    const m=people?.members.find(x=>x.id===id)
    if(!isAdmin()||!m)return menu()
    ask({title:'重设 '+m.name+' 的密码',body:hint('会生成一个链接，对方打开以后自己设一个新密码。链接 24 小时内有效。在对方设好新密码之前，原来的密码还能用。'),action:'生成链接'},async()=>{
      const {link}=await call('reset',{id})
      linkPage('重设密码的链接',link,'把这个链接发给 '+h(m.name)+'。')
    })
  }
  async function history(){
    if(!isAdmin())return menu()
    const {log}=await call('team')
    show('使用记录',`<p>这里是最近 100 条记录，时间是你电脑上的时间。</p>${log.map(x=>`<div class="logline"><small>${local(x.at)}</small><span><b>${h(x.name)}</b> ${h(x.action)}${x.detail?'：'+h(isAI(x.detail)||Object.hasOwn(vendorNames,x.detail)?nameOf(x.detail):x.detail):''}</span></div>`).join('')||hint('还没有记录。')}
      <div class="actions flow">${small('cloud','返回')}</div>`,'',null,true)
  }
  function limit(){
    if(!isAdmin())return menu()
    ask({title:'每月查询上限',body:field('全团队每个月最多查几次','cap',account.usage.cap??'','number','min="1" max="1000000" step="1"')+
      hint('到了上限，所有活动会先停一停，下个月 1 号再继续。不填就是不设上限。每查一篇帖子算 1 次，查评论另外算。整理评论用的 AI 不算在内。'),action:'保存'},async fd=>{
      const value=fd.get('cap').trim()
      await call('cap',{value:value===''?null:Number(value)})
      menu()
    })
  }
  function changePassword(){
    ask({title:'修改密码',body:field('现在的密码','current','','password','required autocomplete="current-password"')+newPassword,action:'保存新密码'},async fd=>{
      if(fd.get('next')!==fd.get('again'))throw new Error('两次输入的新密码不一样。')
      await call('password',{current:fd.get('current'),next:fd.get('next')})
      return '密码改好了，其他设备上要重新登录。'
    })
  }
  const newPassword=field('新密码（至少 12 位）','next','','password','required minlength="12" maxlength="72" autocomplete="new-password"')+
    field('再输入一次','again','','password','required minlength="12" maxlength="72" autocomplete="new-password"')
  // Opened from an invite or reset link.
  async function join(token){
    const info=await call('peek',{invite:token})
    const isReset=info.kind==='reset'
    ask({title:isReset?'设置新密码':'加入团队',body:(isReset?hint('设好以后，会直接用新密码登录。'):
      `<p>你的权限是「${roleNames[info.role]}」。填好下面几项就注册完成了，以后用邮箱和密码登录。</p>`+
      field('名字（同事会看到）','name','','text','required maxlength="30" autocomplete="name"')+
      field('邮箱','email',info.allow&&!info.allow.startsWith('@')?info.allow:'','email','required autocomplete="username"')+
      (info.allow?hint('只能用 '+info.allow+' 注册。'):''))+newPassword,action:isReset?'保存并登录':'注册并登录'},async fd=>{
      if(fd.get('next')!==fd.get('again'))throw new Error('两次输入的密码不一样。')
      const {email}=await call('accept',{invite:token,password:fd.get('next'),name:fd.get('name')??'',email:fd.get('email')??''})
      await call('login',{email,password:fd.get('next')})
      return isReset?'密码改好了，已经登录。':'注册好了，已经登录。'
    })
  }
  function start(c,resume=false){
    if(!hosted||!account.ready)return menu()
    if(missing(c).length)throw new Error('还缺少密钥。请管理员到「团队 → 密钥设置」里添加 '+missing(c).map(k=>vendorNames[k]).join('、')+'，再来更新活动。')
    if(c.posts.length||!discovers(c))plan({...c,state:'active'})
    if(c.calls>=c.maxCalls)throw new Error('请在「编辑主题」里提高请求上限。新上限要大于已用次数。')
    const names=services(c).map(k=>vendorNames[k]).join('、')
    show('确认采集范围',`<p><b>${h(c.name)}</b> · ${c.posts.length} 篇</p>
      <p>用团队的 ${names} 账号，每 ${c.intervalMinutes} 分钟检查一轮。${c.posts.length?'每轮最多 '+counted(c)+' 次请求':'现在还没有帖子，先只找新帖'}${discovers(c)?'。每 '+c.searchHours+' 小时按「'+h(words(c).join('、'))+'」找一次新帖，每次 '+searches(c)+' 次请求':''}。整个活动还可请求 ${c.maxCalls-c.calls} 次。</p>
      ${hint('截止 '+local(c.end)+'，每帖最多跟踪 '+c.windowHours+' 小时。费用以服务商账单为准，查询失败或没有数据也可能收费。')}
      ${discovers(c)&&c.searchAdd?hint('最多自动加入 '+c.searchAdd+' 篇新帖。每多一篇，每轮最多增加 '+Math.max(...c.platforms.map(k=>perPost(c,k)+Number(k==='小红书'&&c.features.includes('readings'))))+' 次请求。'):''}
      ${account.usage.cap==null?'':hint('团队这个月已经查了 '+account.usage.used+' 次，上限是 '+account.usage.cap+' 次。')}
      ${hint((c.cloud?c.cloud.shared:c.shared)?'这个活动全团队都能看到。':'这个活动现在只有'+(c.cloud?.mine===false?'创建人':'你自己')+'能看到。')}
      ${hint('活动资料、费用和结果会存进团队的数据库。关掉网页也会继续查，想停下来请点「暂停活动」。')}
      <label class="check"><input type="checkbox" required>我有权采集这些帖子，同意按上面的次数使用团队的额度。</label>`,
      resume?'确认恢复':c.cloud?'更新并启动':'确认开始',async()=>{
        await call(resume?'resume':'start',{...c.cloud?ref(c):{shared:c.shared===true},...resume?{}:{campaign:toPlan(c)},consent:true})
        return '已启动。系统会按计划时间依次采集，网页会自动更新。'
      })
  }
  // The product's own backend sends its hourly numbers with this token.
  function intake(c){
    const address=location.origin+'/_st/in'
    ask({title:'转化数据自动接入',body:`<p>${c.intake?'这个活动已经开启自动接入。':'开启以后会得到一个地址和一个专用口令，交给负责产品后台的同事。后台每小时把新增数量发过来，图表会自动更新。'}</p>
      <p>口令只能往「${h(c.name)}」里写转化数据，看不到任何内容。</p>${c.intake?hint('重新生成以后，原来的口令马上失效。想停用，选下面的「关闭」。')+pick('要做什么','on',{yes:'重新生成口令',no:'关闭自动接入'},'yes'):'<input type="hidden" name="on" value="yes">'}`,
      action:c.intake?'确认':'开启'},async fd=>{
      const on=fd.get('on')==='yes'
      const {intake:token}=await call('intake',{...ref(c),on})
      if(!on)return '已关闭，原来的口令不能用了。已有的数据还在。'
      show('地址和口令',`<label class="field">地址<input readonly value="${h(address)}"></label>
        <label class="field">专用口令<input readonly data-copy value="${h(token)}"></label>
        <div class="actions flow">${btn('copytext','复制口令','','primary')}${small('prompts:intake','让 AI 帮忙接入')}</div>
        ${hint('口令只在这里显示一次。请直接发给负责的同事，不要发到群里，也不要写进网页代码。')}
        <p>发送的内容像下面这样。时间是这个时段开始的时刻，按北京时间写。同一个时段再发一次，会用新数字覆盖。</p>
        <pre>POST ${h(address)}
Authorization: Bearer 专用口令
Content-Type: application/json

{"name":"API 申请量","time":"2026-12-31 10:00","n":12}</pre>`,'',null,true)
    })
  }
  async function analyze(c){
    const ready=Object.keys(aiServices).filter(k=>account.providers.includes(k))
    if(!c.cloud)return menu()
    if(!ready.length)throw new Error('还没有填 AI 的密钥，请管理员到「团队 → 密钥设置」里添加。')
    const {samples}=await call('preview',ref(c))
    show('确认发送的评论',`<div class="fields">${pick('用哪家模型','provider',Object.fromEntries(ready.map(k=>[k,aiServices[k].name])),ready[0])}
      ${field('模型名称','model',aiServices[ready[0]].models[0],'text','required list="aimodels" autocomplete="off" spellcheck="false"')}</div>
      <datalist id="aimodels"></datalist>
      <p>以下 ${samples.length} 条文字和临时编号会发给 <b id="aitarget"></b>，用的是团队的 API 额度。里面如果有手机号、名字这类个人信息，请取消。</p>
      ${samples.map(s=>`<p><b>${s.id}</b>　${h(s.text)}</p>`).join('')}
      <label class="check"><input type="checkbox" required>已逐条核对，确认有权发送并接受可能产生的费用。</label>`,
      '发送并生成草稿',async fd=>{
        const {draft}=await call('analyze',{...ref(c),selection:JSON.stringify(samples),consent:true,
          provider:fd.get('provider'),model:fd.get('model').trim()})
        show('评论总结草稿',hint('请对照原文核实，复制确认过的结论到复盘报告。')+'<pre>'+h(draft)+'</pre>')
      })
    const form=document.querySelector('dialog form'),{provider,model}=form.elements
    const choose=()=>{
      const service=aiServices[provider.value]
      model.value=service.models[0]
      form.querySelector('#aimodels').innerHTML=service.models.map(name=>`<option value="${name}">`).join('')
      form.querySelector('#aitarget').textContent=service.name+(service.abroad?'（境外服务商）':'')
      // A new recipient needs a new confirmation.
      form.querySelector('[type=checkbox]').checked=false
    }
    provider.onchange=choose
    choose()
  }
  const run=(op,params)=>call(op,params).catch(fail)
  function action(a,id,c){
    if(readOnly()&&(editing.includes(a)))throw new Error(codes.role)
    const team={tkeys:keyMenu,tinvite:invite,tcap:limit,tpass:changePassword}[a]
    if(a==='cloud')menu()
    else if(!hosted&&/^t(?:keys|members|invite|revoke|member|reset|log|cap|pass)$/.test(a))return false
    else if(team)team()
    else if(a==='tmembers')members().catch(fail)
    else if(a==='tlog')history().catch(fail)
    else if(a==='tmember')member(id)
    else if(a==='treset')reset(id)
    else if(a==='trevoke')call('revoke',{id}).then(result=>{people=result;return members(false)}).catch(fail)
    else if(c.cloud&&a==='share'){
      const open=c.cloud.shared
      show(open?'改成只有我可见':'共享给团队',hint(open?'改了以后，其他同事就看不到这个活动了。已经下载过的报告收不回来。':'共享以后，团队里每个人都能看到这个活动的数据、费用和复盘。有「编辑」权限的同事还能修改、暂停和继续采集。'),open?'确认修改':'确认共享',
        ()=>call('share',{...ref(c),shared:!open}).then(()=>open?'已改成只有你自己可见':'已共享给团队'))
    }
    else if(c.cloud&&a==='intake')intake(c)
    else if(a==='key'||a==='remove')key(id,a==='remove')
    else if(a==='signout')show('退出登录',hint('云端采集继续运行。本页的草稿、导入表和示例修改会清除，请先导出需要的内容。'),'确认退出',()=>call('logout'))
    else if(a==='sync')run('sync',{}).then(result=>{if(result)notify('已同步最新数据')})
    else if(a==='cloudStart')start(c)
    else if(c.cloud&&a==='aihelp')analyze(c).catch(fail)
    else if(c.cloud&&a==='pause'){
      if(c.state==='paused')start(c,true)
      else run('pause',ref(c)).then(r=>{if(r)notify('已暂停。已发出的请求仍可能计费。')})
    }else if(c.cloud&&a==='end'){
      show('结束活动',hint('停止后续采集，保留已有数据。结束后无法恢复。'),'确认结束',()=>call('end',ref(c)).then(()=> '已结束'))
    }else return false
    return true
  }
  function poll(first=false){
    if(hosted&&(first||initial||account.ready)&&!pending&&!busy())call('sync',{},true).catch(()=>{})
  }
  // Best effort note that a shared or saved campaign was downloaded.
  const exported=(c,kind)=>{if(c.cloud)call('exported',{...ref(c),kind}).catch(()=>{})}
  return {action,start,menu,poll,join,exported,invalidate:clear,review:(c,edit)=>call('review',{...ref(c),edit})}
}
