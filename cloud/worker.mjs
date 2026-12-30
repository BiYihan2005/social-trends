// Cloudflare Worker. Only dist/ is public. The owner deploys the entire copy
// on an isolated origin and adds secrets through Worker settings.
import {collectOne} from './providers.mjs'
import {summarizeFeedback,eligibleFeedback} from './feedback.mjs'
import {configure,control,reserve,settle,nextDue} from './jobs.mjs'
import {looksSensitive} from '../dist/csv.mjs'

const names = ['tikhub','twittrapi','xpoz','openai']
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const cookie = '__Host-st'
const encoder = new TextEncoder()
const hex = bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
const digest = s=>crypto.subtle.digest('SHA-256',encoder.encode(s))
const tokenHash = async token=>hex(await digest(token))
const masterOK = s=>typeof s==='string' && /^[!-~]{48,256}$/.test(s) && new Set(s).size>=16
const providers = row=>names.filter(name=>row.secrets[name])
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
async function protect(env,owner,name,value,open=false){
  const key=await crypto.subtle.importKey('raw',await digest(env.ST_MASTER),'AES-GCM',false,[open?'decrypt':'encrypt'])
  const iv=open?Uint8Array.from(atob(value.iv),c=>c.charCodeAt(0)):crypto.getRandomValues(new Uint8Array(12))
  const opts={name:'AES-GCM',iv,additionalData:encoder.encode(['v1',env.ST_SUPABASE_URL,owner,name].join('/'))}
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
  const path='/rest/v1/st_workspaces?enabled=eq.true&'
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
  async function load(owner){
    check(uuid.test(owner),'signin')
    const [row]=await call(path+'owner=eq.'+owner+'&limit=1')
    check(row&&row.owner===owner&&row.enabled,'signin')
    return row
  }
  async function save(row,patch){
    const endpoint=path+'owner=eq.'+row.owner+'&rev=eq.'+row.rev+'&select=rev'
    const result=await call(endpoint,'PATCH',{...patch,rev:row.rev+1,updated_at:new Date().toISOString()})
    check(result.length===1,'stale')
    Object.assign(row,patch,{rev:result[0].rev})
  }
  return {save,load,
    due:now=>call(path+'select=owner&due=lte.'+now+'&order=due.asc,updated_at.asc&limit=4'),
    async signin(email,password){
      check(typeof email==='string' && email.length<=256 && typeof password==='string' && password.length<=1024,'signin')
      const {user}=await call('/auth/v1/token?grant_type=password','POST',{email,password})
      check(user?.email_confirmed_at && !user.is_anonymous,'signin')
      return load(user.id)
    }}
}
function publicState(row){
  return {sessionTag:row.session_hash.slice(0,16),rev:row.rev,providers:providers(row),campaigns:row.workspace.campaigns,requests:row.workspace.requests||0}
}
function verifyKey(provider,value,env){
  check(names.includes(provider)&&typeof value==='string'&&/^[a-zA-Z0-9._~+/=-]{12,512}$/.test(value) &&
    !/^sb_|^eyJ[\w-]+\./.test(value)&&value!==env.ST_MASTER&&value!==env.ST_SUPABASE_SECRET,'key')
  check(provider==='openai'?value.startsWith('sk-'):!value.startsWith('sk-'),'key')
}
function services(c){
  return [...new Set(c.posts.map(p=>p.platform==='X'?c.xProvider:'tikhub'))]
}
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
function patchWork(row,now){
  return {workspace:row.workspace,due:nextDue(row.workspace,now,providers(row))}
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
async function handle(req,env,send){
  const url=new URL(req.url)
  check(url.protocol==='https:' && !url.search && req.method==='POST' &&
    req.headers.get('Origin')===url.origin && req.headers.get('X-ST-Request')==='1' &&
    (req.headers.get('Content-Type')||'').split(';')[0]==='application/json','origin')
  const db=dbClient(env,send)
  const data=await requestData(req)
  const now=Date.now()
  if(data.op==='login'){
    const row=await db.signin(data.email,data.password)
    const token=hex(crypto.getRandomValues(new Uint8Array(32)))
    await db.save(row,{session_hash:await tokenHash(token),session_until:now+3600000})
    return reply(publicState(row),200,row.owner+'.'+token)
  }
  const raw=(req.headers.get('Cookie')||'').split(/;\s*/).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1)||''
  const [owner,token,extra]=raw.split('.')
  check(uuid.test(owner)&&/^[0-9a-f]{64}$/.test(token)&&!extra,'signin')
  const row=await db.load(owner)
  check(row.session_until>now&&row.session_hash===await tokenHash(token),'signin')
  const ws=row.workspace
  check(data.op==='sync'&&data.rev==null||data.sessionTag===row.session_hash.slice(0,16),'switched')
  if(data.op==='logout'){
    await db.save(row,{session_hash:null,session_until:0})
    return reply({ok:true},200,'')
  }
  if(data.op==='sync')return reply(data.rev===row.rev?{unchanged:true}:publicState(row))
  check(data.rev===row.rev,'stale')
  const current=ws.campaigns.find(c=>c.id===data.id)
  if(data.op==='key'||data.op==='remove'){
    const name=data.provider
    check(names.includes(name))
    if(data.op==='key'){
      verifyKey(name,data.value,env)
      row.secrets[name]=await protect(env,owner,name,data.value)
    }else delete row.secrets[name]
    // Never let a replaced key take over existing financial authorizations.
    if(name!=='openai'){
      for(const c of ws.campaigns)if(c.state==='active'&&c.end>now&&services(c).includes(name))control(ws,c.id,'pause',now)
    }
    await db.save(row,{secrets:row.secrets,...patchWork(row,now)})
  }else if(data.op==='start'){
    check(data.consent===true,'consent')
    verifyInput(data.campaign)
    let c
    try{c=configure(ws,data.campaign,now)}catch{throw new Reject('plan')}
    check(c.posts.length>0 && services(c).every(name=>providers(row).includes(name)),'missing')
    check(ws.campaigns.length<=40&&c.posts.length<=200&&!full(ws),'limit')
    await db.save(row,patchWork(row,now))
  }else if(['pause','resume','end'].includes(data.op)){
    check(current)
    if(data.op==='resume'){
      check(!full(ws),'limit')
      check(data.consent===true,'consent')
      check(services(current).every(name=>providers(row).includes(name)),'missing')
    }
    control(ws,current.id,data.op,now)
    await db.save(row,patchWork(row,now))
  }else if(data.op==='review'){
    check(current)
    verifyInput(data.edit)
    const e=data.edit
    if(e.field==='note'){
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
    await db.save(row,{workspace:ws})
  }else if(data.op==='preview'||data.op==='analyze'){
    check(current&&row.secrets.openai,'missing')
    const samples=samplesFor(current)
    check(samples.length,'no_samples')
    if(data.op==='preview')return reply({samples})
    check(data.consent===true&&typeof data.selection==='string'&&data.selection===JSON.stringify(samples),'consent')
    check(now>=row.ai_after,'cooldown')
    const key=await protect(env,owner,'openai',row.secrets.openai,true)
    await db.save(row,{ai_after:now+60000})
    let draft
    try{draft=await summarizeFeedback(samples,key,send)}catch{throw new Reject('ai_failed')}
    check(!draft.includes(key),'ai_failed')
    return reply({draft,rev:row.rev})
  }else throw new Reject('invalid')
  return reply(publicState(row))
}

async function runOwner(owner,db,env,send){
  // One reservation is committed before any metered call. A separate write
  // settles it. A lost CAS never causes the external request to be repeated.
  let row=await db.load(owner)
  for(let step=0;step<3;step++){
    const now=Date.now()
    if(row.due===null||row.due>now)return
    if(full(row.workspace)){await db.save(row,stopFull(row,now));return}
    const ticket=reserve(row.workspace,now,providers(row))
    await db.save(row,patchWork(row,now))
    if(!ticket)return
    const name=ticket.job.provider
    let result=null,code='missing_credential'
    try{
      const key=await protect(env,owner,name,row.secrets[name],true)
      try{result=await collectOne(ticket.job,key,send);code=''}
      catch(error){code=error.message}
    }catch{/* A wrong master key never triggers a provider call. */}
    for(let attempt=0;attempt<2;attempt++){
      const end=Date.now()
      const settled=structuredClone(row.workspace)
      settle(settled,ticket,result,code,end)
      const over=full(settled)
      if(!over)row.workspace=settled
      try{await db.save(row,over?stopFull(row,end):patchWork(row,end));break}
      catch(err){
        if(attempt||!(err instanceof Reject)||err.message!=='stale')throw err
        row=await db.load(owner)
      }
    }
  }
}
export async function runSchedule(env,send=fetch){
  const db=dbClient(env,send)
  const rows=await db.due(Date.now())
  // Bounded fanout. Other users continue even if one account is unavailable.
  await Promise.allSettled(rows.map(({owner})=>runOwner(owner,db,env,send)))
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
