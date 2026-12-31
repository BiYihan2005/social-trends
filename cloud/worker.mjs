// Cloudflare Worker for one team. Only dist/ is public. The owner deploys the
// entire copy on an isolated origin and adds secrets through Worker settings.
// Every request loads the member again, so a changed role applies at once.
import {collectOne} from './providers.mjs'
import {summarizeFeedback,eligibleFeedback} from './feedback.mjs'
import {adopt,configure,control,reserve,settle,nextDue} from './jobs.mjs'
import {inBeijing,instant,looksSensitive} from '../dist/csv.mjs'
import {discovers,mergeCounts} from '../dist/core.mjs'
import {noteMention,signals,tones} from '../dist/signals.mjs'
import {aiServices,isAI,modelOK} from '../dist/models.mjs'
import * as team from './team.mjs'

const names = ['tikhub','twittrapi','xpoz',...Object.keys(aiServices)]
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const cookie = '__Host-st'
const encoder = new TextEncoder()
const hex = bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
const digest = s=>crypto.subtle.digest('SHA-256',encoder.encode(s))
const tokenHash = async token=>hex(await digest(token))
const masterOK = s=>typeof s==='string' && /^[!-~]{48,256}$/.test(s) && new Set(s).size>=16
const providers = shared=>names.filter(name=>shared.secrets[name])
const minute = 60000
const apiHeaders = {'content-type':'application/json; charset=utf-8','Cache-Control':'no-store, private',
  'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Referrer-Policy':'no-referrer'}
class Reject extends Error {}
function check(ok,code='invalid'){if(!ok)throw new Reject(code)}
function reply(body,status=200,session){
  const headers = new Headers(apiHeaders)
  if(session!==undefined)headers.set('Set-Cookie',cookie+'='+session+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+(session?3600:0))
  return new Response(JSON.stringify(body),{headers,status})
}
function assertConfig(env){
  check(/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(env.ST_SUPABASE_URL) &&
    /^sb_secret_[a-zA-Z0-9_-]{16,}$/.test(env.ST_SUPABASE_SECRET) && masterOK(env.ST_MASTER),'setup')
}
// Keys belong to the team. The label ties each one to this site and service.
async function protect(env,name,value,open=false){
  const key=await crypto.subtle.importKey('raw',await digest(env.ST_MASTER),'AES-GCM',false,[open?'decrypt':'encrypt'])
  const iv=open?Uint8Array.from(atob(value.iv),c=>c.charCodeAt(0)):crypto.getRandomValues(new Uint8Array(12))
  const opts={name:'AES-GCM',iv,additionalData:encoder.encode(['v2',env.ST_SUPABASE_URL,'team',name].join('/'))}
  if(open){
    const bytes=Uint8Array.from(atob(value.box),c=>c.charCodeAt(0))
    return new TextDecoder().decode(await crypto.subtle.decrypt(opts,key,bytes))
  }
  const bytes=new Uint8Array(await crypto.subtle.encrypt(opts,key,encoder.encode(value)))
  return {iv:btoa(String.fromCharCode(...iv)),box:btoa(String.fromCharCode(...bytes))}
}
async function requestData(req){
  const limit=512*1024
  check(!req.headers.has('Content-Encoding')&&Number(req.headers.get('Content-Length')||0)<=limit)
  const reader=req.body?.getReader()
  check(reader)
  let size=0,source=''
  const decoder=new TextDecoder()
  for(;;){
    const {done,value}=await reader.read()
    if(done)break
    size+=value.length
    if(size>limit){await reader.cancel();throw new Reject('limit')}
    source+=decoder.decode(value,{stream:true})
  }
  try{return JSON.parse(source+decoder.decode())}catch{throw new Reject('invalid')}
}
function dbClient(env,send){
  assertConfig(env)
  const table='/rest/v1/st_workspaces?enabled=eq.true&'
  async function call(endpoint,method='GET',data){
    // Never copy client headers to the database. The only possible host is the
    // deployment's own Supabase project. Fail without relaying response text.
    const auth=endpoint.startsWith('/auth/')
    const response=await send(env.ST_SUPABASE_URL+endpoint,{
      method,redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{apikey:env.ST_SUPABASE_SECRET,'content-type':'application/json',
        'User-Agent':'SocialTrendsWorker/1.0',Prefer:'return=representation'},
      body:data===undefined?undefined:JSON.stringify(data)
    })
    check(response.ok,auth?'signin':'storage')
    return response.json()
  }
  const rpc=(name,data)=>call('/rest/v1/rpc/'+name,'POST',data)
  async function load(owner,code='gone'){
    check(uuid.test(owner))
    const [row]=await call(table+'owner=eq.'+owner+'&limit=1')
    check(row&&row.owner===owner&&row.enabled,code)
    return row
  }
  async function save(row,patch){
    const endpoint=table+'owner=eq.'+row.owner+'&rev=eq.'+row.rev+'&select=rev'
    const result=await call(endpoint,'PATCH',{...patch,rev:row.rev+1,updated_at:new Date().toISOString()})
    check(result.length===1,'stale')
    Object.assign(row,patch,{rev:result[0].rev})
  }
  async function member(id){
    check(uuid.test(id),'signin')
    const [me]=await call('/rest/v1/st_members?active=is.true&id=eq.'+id+'&limit=1')
    check(me&&me.id===id&&me.active,'signin')
    return me
  }
  async function shared(){
    const [row]=await call('/rest/v1/st_team?id=eq.1')
    check(row,'setup')
    return row
  }
  async function saveTeam(row,patch){
    const result=await call('/rest/v1/st_team?id=eq.1&rev=eq.'+row.rev,'PATCH',{...patch,rev:row.rev+1})
    check(result.length===1,'stale')
    Object.assign(row,patch,{rev:row.rev+1})
  }
  // The action already happened, so a failed note must not report it as failed.
  async function note(name,action,detail=''){
    const entry={at:Date.now(),name,action,detail:String(detail).slice(0,200)}
    for(let i=0;i<2;i++)try{await call('/rest/v1/st_log','POST',entry);return}catch{/* try once more */}
  }
  return {call,rpc,save,load,member,shared,saveTeam,note,isId:id=>uuid.test(id),
    due:now=>call(table+'select=owner&due=lte.'+now+'&order=due.asc,updated_at.asc&limit=6'),
    rows:()=>call(table+'select=owner'),
    // Reserve paid requests and count them against the monthly limit at once.
    async commit(row,patch,count){
      const result=await rpc('st_commit',{p_owner:row.owner,p_rev:row.rev,p_workspace:patch.workspace,p_due:patch.due,p_count:count})
      check(result!=='stale','stale')
      if(result!=='ok')return false
      Object.assign(row,patch,{rev:row.rev+1})
      return true
    },
    async password(email,password){
      check(typeof email==='string' && email.length<=256 && typeof password==='string' && password.length<=1024,'signin')
      const {user}=await call('/auth/v1/token?grant_type=password','POST',{email,password})
      check(user?.email_confirmed_at && !user.is_anonymous,'signin')
      return user.id
    }}
}
const monthNow=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,7)
const revOf=(me,shared,own,others)=>digest(JSON.stringify([me.role,me.name,shared.rev,shared.used,own.rev,others.map(o=>[o.owner,o.rev,o.name])]))
  .then(bytes=>hex(bytes).slice(0,32))
// Everything one member may see: their own campaigns and the shared ones.
async function publicState(db,me){
  const [own,shared,others]=await Promise.all([db.load(me.id,'signin'),db.shared(),db.rpc('st_shared',{p_me:me.id,p_full:true})])
  const view=(c,row,name,mine)=>{
    const {shared:open,...rest}=c
    return {...rest,cloud:{...c.cloud,home:row.owner,rev:row.rev,by:name,mine,shared:open===true}}
  }
  return {sessionTag:me.session_hash.slice(0,16),tag:await revOf(me,shared,own,others),rev:own.rev,
    me:{name:me.name,email:me.email,role:me.role},providers:providers(shared),
    usage:{cap:shared.monthly_cap,used:shared.month===monthNow()?shared.used:0},
    campaigns:[...own.workspace.campaigns.map(c=>view(c,own,me.name,true)),
      ...others.flatMap(o=>(o.campaigns||[]).map(c=>view(c,o,o.name,false)))],
    requests:own.workspace.requests||0}
}
function verifyKey(provider,value,env){
  check(names.includes(provider)&&typeof value==='string'&&/^[a-zA-Z0-9._~+/=-]{12,512}$/.test(value) &&
    !/^sb_|^eyJ[\w-]+\./.test(value)&&value!==env.ST_MASTER&&value!==env.ST_SUPABASE_SECRET,'key')
  // Catch a key pasted into the wrong service before it can be sent there.
  if(!isAI(provider))check(!value.startsWith('sk-'),'key')
  else{
    check(/^[A-Za-z0-9._-]+$/.test(value)&&value.startsWith('sk-ant-')===(provider==='claude'),'key')
    check(provider!=='openai'||value.startsWith('sk-'),'key')
  }
}
function services(c){
  return [...new Set([...c.posts.map(p=>p.platform),...discovers(c)?c.platforms:[]].map(k=>k==='X'?c.xProvider:'tikhub'))]
}
const captions={viewer:'只看',editor:'编辑',admin:'管理员'}
// Leave headroom for stopping tasks, removing keys and exporting old data.
const full = ws=>encoder.encode(JSON.stringify(ws)).byteLength >= 3*1024*1024
function stopFull(row,now){
  for(const c of row.workspace.campaigns){
    if(c.state!=='active'||!c.cloud)continue
    c.state='paused'
    c.cloud.nextAt=null
    c.cloud.error='capacity'
    for(const slot of Object.values(row.workspace.jobs?.[c.id]?.slots||{}))slot.ticket=null
  }
  return {workspace:row.workspace,due:null}
}
function patchWork(row,now,shared){
  return {workspace:row.workspace,due:nextDue(row.workspace,now,providers(shared))}
}
function samplesFor(c){
  const seen=new Set(),result=[]
  for(const p of c.posts)for(const f of p.feedback){
    if(result.length===60)return result
    if(!eligibleFeedback(f.text)||seen.has(f.text))continue
    seen.add(f.text)
    result.push({id:'C'+(result.length+1),text:f.text})
  }
  return result
}
function verifyInput(value,name=''){
  if(typeof value==='string'){
    if(['id','post'].includes(name)&&uuid.test(value))return
    check(!looksSensitive(value,name)&&!/(?:sb_secret_|postgres(?:ql)?:\/\/)/i.test(value),'unsafe')
  }else if(value&&typeof value==='object'){
    for(const [k,v] of Object.entries(value)){
      check(!['constructor','__proto__','prototype'].includes(k))
      verifyInput(v,k)
    }
  }
}
// Pause matching campaigns in one member's workspace. Retry once if the
// scheduler saved in between.
async function pauseIn(db,owner,shared,match,now){
  for(let attempt=0;;attempt++){
    let row
    try{row=await db.load(owner)}catch(error){if(error.message==='gone')return;throw error}
    const ws=row.workspace
    const hit=ws.campaigns.filter(c=>c.cloud&&c.state==='active'&&c.end>now&&match(c))
    if(!hit.length)return
    for(const c of hit)control(ws,c.id,'pause',now)
    try{await db.save(row,patchWork(row,now,shared));return}
    catch(error){if(attempt||error.message!=='stale')throw error}
  }
}
const randomToken=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
const mint=async()=>{const token=randomToken();return [token,await tokenHash(token)]}
const permission={sync:'viewer',logout:'viewer',password:'viewer',exported:'viewer',
  start:'editor',pause:'editor',resume:'editor',end:'editor',share:'editor',review:'editor',intake:'editor',preview:'editor',analyze:'editor',
  key:'admin',remove:'admin',cap:'admin',team:'admin',invite:'admin',revoke:'admin',member:'admin',reset:'admin'}

// Slow down password guessing per address and per account. Only keyed hashes
// are stored, so the table does not list who tried to sign in.
async function guard(db,env,req,email,now){
  const ip=req.headers.get('CF-Connecting-IP')||''
  const keyFor=text=>digest([env.ST_MASTER,'attempt',text].join('\n')).then(hex)
  const account=String(email).trim().toLowerCase().slice(0,256)
  const keys=[await keyFor(account+'\n'+ip),await keyFor(account)]
  const open=[await db.rpc('st_try',{p_key:keys[0],p_limit:5,p_now:now,p_window:15*minute}),
    await db.rpc('st_try',{p_key:keys[1],p_limit:30,p_now:now,p_window:15*minute})]
  check(open.every(x=>x===true),'locked')
  return ()=>db.call('/rest/v1/st_attempts?key=in.('+keys.join(',')+')','DELETE').catch(()=>{})
}
async function openSession(db,me,now){
  const token=randomToken(),patch={session_hash:await tokenHash(token),session_until:now+3600000}
  const saved=await db.call('/rest/v1/st_members?active=is.true&id=eq.'+me.id,'PATCH',patch)
  check(saved.length===1,'signin')
  Object.assign(me,patch)
  return me.id+'.'+token
}

async function handle(req,env,send){
  const url=new URL(req.url)
  check(url.protocol==='https:' && !url.search && req.method==='POST' &&
    req.headers.get('Origin')===url.origin && req.headers.get('X-ST-Request')==='1' &&
    (req.headers.get('Content-Type')||'').split(';')[0]==='application/json','origin')
  const db=dbClient(env,send)
  const data=await requestData(req)
  const now=Date.now()
  if(data.op==='login'){
    const clear=await guard(db,env,req,data.email,now)
    const me=await db.member(await db.password(data.email,data.password))
    await clear()
    const session=await openSession(db,me,now)
    return reply(await publicState(db,me),200,session)
  }
  if(data.op==='peek'||data.op==='accept'){
    check(typeof data.invite==='string'&&/^[0-9a-f]{64}$/.test(data.invite),'invite')
    const hash=await tokenHash(data.invite)
    if(data.op==='peek'){
      const {kind,role,allow}=await team.peek(db,hash,now,check)
      return reply({kind,role,allow})
    }
    const {name,email,action}=await team.accept(db,data,hash,now,check)
    await db.note(name,action)
    return reply({email})
  }
  const raw=(req.headers.get('Cookie')||'').split(/;\s*/).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1)||''
  const [id,token,extra]=raw.split('.')
  check(uuid.test(id)&&/^[0-9a-f]{64}$/.test(token)&&!extra,'signin')
  const me=await db.member(id)
  check(me.session_until>now&&me.session_hash===await tokenHash(token),'signin')
  const {op}=data
  // Only a page that has not loaded any account yet may sync without a tag.
  check(op==='sync'&&!data.sessionTag||data.sessionTag===me.session_hash.slice(0,16),'switched')
  check(Object.hasOwn(permission,op))
  check(team.allows(me.role,permission[op]),'role')
  const done=async()=>reply(await publicState(db,me))
  if(op==='logout'){
    await team.endSession(db,me.id)
    return reply({ok:true},200,'')
  }
  if(op==='sync'){
    if(data.tag!=null){
      const [[own],shared,others]=await Promise.all([db.call('/rest/v1/st_workspaces?enabled=eq.true&select=owner,rev&owner=eq.'+me.id),
        db.shared(),db.rpc('st_shared',{p_me:me.id,p_full:false})])
      if(own&&data.tag===await revOf(me,shared,own,others))return reply({unchanged:true})
    }
    return done()
  }
  if(op==='password'){
    check(team.passwordOK(data.next),'password')
    const clear=await guard(db,env,req,me.email,now)
    check(await db.password(me.email,data.current).catch(()=>'')===me.id,'current')
    await clear()
    try{await team.setPassword(db,me.id,data.next)}catch{throw new Reject('password')}
    // Every older session ends here, including a stolen one.
    const session=await openSession(db,me,now)
    await db.note(me.name,'修改了自己的密码')
    return reply(await publicState(db,me),200,session)
  }
  if(op==='team')return reply(await team.overview(db,now))
  if(op==='invite'){
    const link=await team.invite(db,me,data,now,check,mint)
    await db.note(me.name,'生成邀请链接',(captions[data.role]||'')+(data.allow?' · 限 '+data.allow:''))
    return reply({link})
  }
  if(op==='revoke'){
    await team.revoke(db,data.id,check)
    await db.note(me.name,'作废邀请链接')
    return reply(await team.overview(db,now))
  }
  if(op==='member'||op==='reset'){
    check(uuid.test(data.id))
    const [target]=await db.call('/rest/v1/st_members?select=id,name,role,active&id=eq.'+data.id)
    check(target)
    if(op==='reset'){
      const link=await team.resetLink(db,me,target,now,check,mint)
      await db.note(me.name,'生成重设密码链接',target.name)
      return reply({link})
    }
    check(team.roles.includes(data.role)&&typeof data.active==='boolean')
    const result=await db.rpc('st_member',{p_actor:me.id,p_id:target.id,p_role:data.role,p_active:data.active})
    check(result==='ok',['role','self'].includes(result)?result:'invalid')
    // Shared campaigns belong to the team and go on. Private ones stop, since
    // nobody else can see or pause them.
    if(!data.active)await pauseIn(db,target.id,await db.shared(),c=>c.shared!==true,now)
    await db.note(me.name,!data.active?'停用成员':target.active?'修改成员权限':'恢复成员',target.name+' · '+captions[data.role])
    return reply(await team.overview(db,now))
  }
  const shared=await db.shared()
  if(op==='key'||op==='remove'){
    const name=data.provider
    check(names.includes(name))
    if(op==='key')verifyKey(name,data.value,env)
    const secrets={...shared.secrets}
    if(op==='key')secrets[name]=await protect(env,name,data.value)
    else delete secrets[name]
    // Never let a replaced key take over existing financial authorizations.
    if(!isAI(name))for(const {owner} of await db.rows())await pauseIn(db,owner,shared,c=>services(c).includes(name),now)
    await db.saveTeam(shared,{secrets})
    await db.note(me.name,op==='key'?'保存密钥':'移除密钥',name)
    return done()
  }
  if(op==='cap'){
    check(data.value===null||Number.isSafeInteger(data.value)&&data.value>=1&&data.value<=1000000,'cap_value')
    await db.saveTeam(shared,{monthly_cap:data.value})
    // Let waiting campaigns try again now, not after their next planned check.
    await db.call('/rest/v1/st_workspaces?enabled=eq.true&due=not.is.null&select=owner','PATCH',{due:now})
    await db.note(me.name,'修改每月查询上限',data.value===null?'不限':data.value+' 次')
    return done()
  }
  // Campaign actions. `home` is the member whose workspace holds it. Someone
  // else's campaign can be reached only while it is shared.
  const home=data.home??me.id
  check(typeof home==='string'&&uuid.test(home))
  const row=await db.load(home),ws=row.workspace,mine=home===me.id
  const wanted=op==='start'?data.campaign?.id:data.id
  const current=ws.campaigns.find(c=>c.id===wanted&&(mine||c.shared===true))
  check(mine||current,'gone')
  if(op==='exported'){
    check(current&&['report','csv','comments'].includes(data.kind))
    await db.note(me.name,'下载'+{report:'复盘报告',csv:'数据表',comments:'评论表'}[data.kind],current.name)
    return reply({ok:true})
  }
  check(data.rev===row.rev,'stale')
  const keysReady=c=>services(c).every(name=>providers(shared).includes(name))
  if(op==='start'){
    check(data.consent===true,'consent')
    verifyInput(data.campaign)
    let c
    try{c=configure(ws,data.campaign,now)}catch{throw new Reject('plan')}
    c.shared=current?current.shared===true:data.shared===true
    check(c.posts.length+Number(discovers(c))>0 && keysReady(c),'missing')
    check(ws.campaigns.length<=40&&c.posts.length<=200&&!full(ws),'limit')
    await db.save(row,patchWork(row,now,shared))
    await db.note(me.name,current?'更新并启动采集':'开始采集',c.name)
  }else if(['pause','resume','end'].includes(op)){
    check(current)
    if(op==='resume'){
      check(!full(ws),'limit')
      check(data.consent===true,'consent')
      check(keysReady(current),'missing')
    }
    control(ws,current.id,op,now)
    await db.save(row,patchWork(row,now,shared))
    await db.note(me.name,{pause:'暂停采集',resume:'恢复采集',end:'结束活动'}[op],current.name)
  }else if(op==='share'){
    check(current&&typeof data.shared==='boolean')
    check(mine,'owner')
    current.shared=data.shared
    await db.save(row,{workspace:ws})
    await db.note(me.name,data.shared?'共享给团队':'改回只有自己可见',current.name)
  }else if(op==='intake'){
    check(current&&typeof data.on==='boolean')
    // Only a hash is stored. The full token is shown once, like an invite link.
    const secret=randomToken()
    ws.intake={...ws.intake}
    if(data.on){ws.intake[current.id]={hash:await tokenHash(secret),at:0};current.intake=true}
    else{delete ws.intake[current.id];delete current.intake}
    await db.save(row,{workspace:ws})
    await db.note(me.name,data.on?'开启转化数据自动接入':'关闭转化数据自动接入',current.name)
    return reply({...await publicState(db,me),...data.on?{intake:[home,current.id,secret].join('.')}:{}})
  }else if(op==='review'){
    check(current)
    const e=data.edit
    check(e!==null&&typeof e==='object')
    // Alert ids contain post ids, so they are matched against the real list instead.
    if(e.field!=='check')verifyInput(e)
    let patch=()=>({workspace:ws})
    if(e.field==='check'){
      check(typeof e.on==='boolean'&&signals(current).some(x=>x.id===e.id))
      const {[e.id]:_,...rest}=current.checked??{}
      current.checked=e.on?{...rest,[e.id]:true}:rest
    }else if(e.field==='mention'){
      const p=current.posts.find(x=>x.id===e.post)
      check(p&&p.platform==='X')
      try{noteMention(current,p,e,now)}catch{throw new Reject('mention')}
    }else if(e.field==='mentionoff'||e.field==='mentiontone'){
      const p=current.posts.find(x=>x.mentions?.some(m=>m.id===e.id)),m=p?.mentions.find(x=>x.id===e.id)
      check(m)
      if(e.field==='mentiontone'){check(tones.includes(e.tone));m.tone=e.tone}
      // An entry found by the scheduler is only hidden, or it would come back.
      else if(m.auto)m.hidden=true
      else p.mentions=p.mentions.filter(x=>x!==m)
    }else if(e.field==='found'){
      check(typeof e.keep==='boolean'&&[undefined,'unknown','organic'].includes(e.kind))
      try{adopt(ws,current.id,e.id,e.keep,now,e.kind)}catch(error){throw new Reject(error.message==='limit'?'limit':'invalid')}
      patch=()=>patchWork(row,now,shared)
    }else if(e.field==='conversion'){
      const {rows}=e
      check(typeof e.name==='string'&&e.name.trim()&&e.name.length<=40&&Array.isArray(rows)&&rows.length>0&&rows.length<=5000&&
        rows.every(x=>countOK(x,now)),'counts')
      try{mergeCounts(current,e.name.trim(),rows)}catch{throw new Reject('counts')}
    }else if(e.field==='conversionoff'){
      delete current.conversion
    }else if(e.field==='note'){
      check(typeof e.note==='string'&&e.note.length<=15000)
      current.note=e.note
    }else if(e.field==='weights'){
      const values=Object.keys(current.weights).map(k=>[k,e.weights[k]])
      check(values.every(([,v])=>Number.isFinite(v)&&v>=0&&v<=10000)&&values.some(([,v])=>v>0)&&
        Number.isFinite(e.target)&&e.target>0&&e.target<=1e9)
      current.weights=Object.fromEntries(values);current.target=e.target
    }else{
      const item=current.posts.flatMap(p=>p.feedback).find(f=>f.id===e.id)
      check(item&&typeof e.done==='boolean')
      if(e.field==='labels'){
        check(['正向','中性','负向'].includes(e.tone)&&typeof e.flag==='boolean'&&Array.isArray(e.topics)&&
          e.topics.length>0&&e.topics.length<=20&&e.topics.every(t=>typeof t==='string'&&t.length<=64))
        Object.assign(item,{tone:e.tone,topics:e.topics,flag:e.flag,reviewed:true})
      }else check(e.field==='done')
      item.done=e.done
    }
    check(!full(ws),'limit')
    await db.save(row,patch())
  }else{
    check(current&&names.some(name=>isAI(name)&&shared.secrets[name]),'missing')
    const samples=samplesFor(current)
    check(samples.length,'no_samples')
    if(op==='preview')return reply({samples})
    check(data.consent===true&&typeof data.selection==='string'&&data.selection===JSON.stringify(samples),'consent')
    const {provider,model}=data
    check(typeof provider==='string'&&isAI(provider)&&modelOK(model))
    check(shared.secrets[provider],'missing')
    check(now>=row.ai_after,'cooldown')
    const key=await protect(env,provider,shared.secrets[provider],true)
    await db.save(row,{ai_after:now+minute})
    await db.note(me.name,'用 AI 整理评论',current.name+' · '+provider)
    let draft
    try{draft=await summarizeFeedback(samples,key,send,provider,model)}catch{throw new Reject('ai_failed')}
    check(!draft.includes(key),'ai_failed')
    return reply({draft,home,rev:row.rev})
  }
  return done()
}

const countOK=(x,now)=>x!==null&&typeof x==='object'&&Number.isSafeInteger(x.t)&&x.t>=946684800000&&x.t<=now+3600000&&
  Number.isSafeInteger(x.n)&&x.n>=0
// Times are the start of a period: with a time zone, or plain Beijing time.
function countTime(value){
  if(typeof value==='number')return value<1e11?value*1000:value
  if(typeof value!=='string'||value.length>40)return NaN
  const text=/^\S+$/.test(value.trim())&&!value.includes('T')?value.trim()+' 00:00':value
  try{return Date.parse(instant(inBeijing(text)))}catch{return NaN}
}
// A product's own backend posts its hourly numbers here. The token opens one
// campaign and can only add counts. It cannot read anything.
async function intake(req,env,send){
  const url=new URL(req.url),[scheme,token='']=(req.headers.get('Authorization')||'').split(' ')
  check(url.protocol==='https:'&&!url.search&&req.method==='POST'&&
    (req.headers.get('Content-Type')||'').split(';')[0]==='application/json','invalid')
  const [owner,id,secret,extra]=token.split('.')
  check(scheme==='Bearer'&&uuid.test(owner)&&/^[A-Za-z0-9][\w-]{0,95}$/.test(id)&&/^[0-9a-f]{64}$/.test(secret)&&extra===undefined,'token')
  const hash=await tokenHash(secret),db=dbClient(env,send)
  const data=await requestData(req)
  const list=Array.isArray(data?.points)?data.points:[data]
  const now=Date.now(),rows=list.map(x=>({t:countTime(x?.time),n:x?.n}))
  for(let attempt=0;;attempt++){
    const row=await db.load(owner,'token'),ws=row.workspace
    const gate=ws.intake&&Object.hasOwn(ws.intake,id)?ws.intake[id]:null
    const c=ws.campaigns.find(x=>x.id===id)
    check(gate&&gate.hash===hash&&c,'token')
    check(rows.length>0&&rows.length<=500&&rows.every(x=>countOK(x,now)),'counts')
    check(now-gate.at>=10000,'wait')
    check(!full(ws),'limit')
    const name=data.name??c.conversion?.name??'API 申请量'
    check(typeof name==='string'&&name.trim()&&name.length<=40,'counts')
    verifyInput(name)
    try{mergeCounts(c,name.trim(),rows)}catch{throw new Reject('counts')}
    gate.at=now
    try{await db.save(row,{workspace:ws});return reply({ok:true,saved:rows.length})}
    catch(error){if(attempt>=3||error.message!=='stale')throw error}
  }
}

// One run may send 50 requests on Cloudflare's free plan, six at a time. Keep
// two for the shared rows and a few to save again after someone else edited.
const plannedRequests=44,batch=5
function lanes(size){
  let free=size
  const waiting=[]
  return async work=>{
    if(free)free--
    else await new Promise(resolve=>waiting.push(resolve))
    try{return await work()}
    finally{if(waiting.length)waiting.shift()();else free++}
  }
}
async function runOwner(owner,db,env,send,shared,run){
  // Reservations are committed before any metered call. A separate write settles
  // them. A lost CAS never causes the external requests to be repeated.
  let row=await db.load(owner),left=run.each-1,most=batch
  while(left>=3&&Date.now()-run.began<40000){
    const now=Date.now()
    if(row.due===null||row.due>now)return
    if(full(row.workspace)){await db.save(row,stopFull(row,now));return}
    const before=structuredClone(row.workspace),tickets=[]
    for(let room=Math.min(most,left-2);room>0;room--){
      const ticket=reserve(row.workspace,now,providers(shared))
      if(!ticket)break
      tickets.push(ticket)
    }
    left--
    if(!tickets.length){await db.save(row,patchWork(row,now,shared));return}
    if(!await db.commit(row,patchWork(row,now,shared),tickets.length)){
      // The monthly limit has no room for all of them. Nothing was reserved.
      row.workspace=before
      if(tickets.length>1){most=1;continue}
      // Not even one is left, so look again in an hour.
      for(const {id} of tickets[0].targets)before.campaigns.find(c=>c.id===id).cloud.error='team_cap'
      await db.save(row,{workspace:before,due:now+60*minute})
      return
    }
    left-=tickets.length+1
    const answers=await Promise.all(tickets.map(async ticket=>{
      let key
      try{key=await run.key(ticket.job.provider)}
      catch{return [null,'missing_credential']/* A wrong master key never triggers a provider call. */}
      try{return [await run.lane(()=>collectOne(ticket.job,key,send)),'']}
      catch(error){return [null,error.message]}
    }))
    for(;;){
      const end=Date.now()
      const settled=structuredClone(row.workspace)
      tickets.forEach((ticket,i)=>settle(settled,ticket,...answers[i],end))
      const over=full(settled)
      if(!over)row.workspace=settled
      try{await db.save(row,over?stopFull(row,end):patchWork(row,end,shared));break}
      catch(err){
        if(run.spare<2||!(err instanceof Reject)||err.message!=='stale')throw err
        run.spare-=2
        row=await db.load(owner)
      }
    }
  }
}
export async function runSchedule(env,send=fetch){
  const db=dbClient(env,send),began=Date.now()
  const rows=await db.due(began)
  if(!rows.length)return
  const shared=await db.shared(),opened=new Map()
  const run={began,each:Math.floor(plannedRequests/rows.length),spare:4,lane:lanes(5),key:name=>{
    if(!opened.has(name))opened.set(name,protect(env,name,shared.secrets[name],true))
    return opened.get(name)
  }}
  // Bounded fanout. Other users continue even if one account is unavailable.
  await Promise.allSettled(rows.map(({owner})=>runOwner(owner,db,env,send,shared,run)))
}
async function assets(req,env,url){
  const asset=await env.ASSETS.fetch(req)
  if(!asset.ok||!asset.headers.get('content-type')?.includes('text/html'))return asset
  const html=(await asset.text()).replace("connect-src 'none'","connect-src 'self'")
    .replace('<head>','<head><meta name="st-cloud" content="1">')
  return new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'self'; connect-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    'X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'}})
}
export async function route(req,env,send=fetch){
  const url=new URL(req.url)
  if(url.pathname==='/_st/in'){
    try{return await intake(req,env,send)}
    catch(err){
      const error=err instanceof Reject?err.message:'failed'
      return reply({error},{token:401,wait:429,stale:409,failed:500}[error]??400)
    }
  }
  if(url.pathname!=='/_st/v1')return assets(req,env,url)
  try{return await handle(req,env,send)}
  catch(err){
    const error=err instanceof Reject?err.message:'failed'
    return reply({error},error==='signin'?401:error==='stale'?409:error==='origin'?403:400,
      error==='signin'?'':undefined)
  }
}
export default {
  fetch:(req,env)=>route(req,env),
  async scheduled(event,env){await runSchedule(env)}
}
