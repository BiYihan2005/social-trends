// Offline Worker integration. No network calls, environment or account lookups.
import test from 'node:test'
import assert from 'node:assert/strict'
import {route, runSchedule} from '../cloud/worker.mjs'
import {campaign, register, summary} from '../dist/core.mjs'
import {report} from '../dist/report.mjs'

const origin = 'https://team.example'
const endpoint = origin + '/_st/v1'
const instant = Date.parse('2030-01-02T04:00:00Z')
const minute = 60_000
const owners = ['a', 'b', 'c'].map(ch => [8,4,4,4,12].map(n => ch.repeat(n)).join('-'))
const [A, B, C] = owners
const sampleKey = which => 'offline-fixture-only-' + which
const keys = [sampleKey('first'),sampleKey('second'),'sk-' + sampleKey('analysis')]
const pass = 'offline-login-fixture'
const masked = 'private-adapter-error-message'
const json = (data,status=200) => Response.json(data,{status})
const ok = response => {
  assert.equal(response.status,200,JSON.stringify(response.body))
  return response.body
}
function plan(options={}) {
  const c = campaign({source:'api', name:'模拟发布', platforms:['公众号'], intervalMinutes:5,
    maxCalls:10, ...options})
  register(c,{platform:'公众号', url:'https://mp.weixin.qq.com/s/fixture_post_42', kind:'official'})
  return c
}

// Emulate Supabase Auth and only the REST operations the Worker uses. Serialize
// the results to detach each read from storage, including concurrent readers.
function fixture(t) {
  const env = {
    ST_SUPABASE_URL:'https://' + 'z'.repeat(20) + '.supabase.co',
    ST_SUPABASE_SECRET:'sb_' + 'secret_' + 'fixture'.repeat(4),
    ST_MASTER:'offline-fixture-ABCDEFGHIJKLMNOPQRSTUVWXYZ-0123456789',
    ASSETS:{fetch:async()=>new Response("<html><head><meta content=\"connect-src 'none'\"></head></html>",
      {headers:{'content-type':'text/html'}})}
  }
  const rows = new Map(owners.map(owner=>[owner,{
    owner,enabled:true,rev:0,workspace:{campaigns:[]},due:null,ai_after:0,updated_at:new Date(instant).toISOString()
  }]))
  // A is the admin, B an editor. C has an unconfirmed email.
  const people = new Map(owners.map((id,i)=>[id,{id,name:'成员'+i,email:'test'+i+'@example.invalid',role:i?'editor':'admin',
    active:true,session_hash:null,session_until:0,created_at:i}]))
  const passwords = new Map(owners.map(id=>[id,pass]))
  const team = {id:1,rev:0,secrets:{},monthly_cap:3000,month:'',used:0}
  const invites = [], log = [], attempts = new Map()
  const row = owner=>rows.get(owner)
  const person = owner=>people.get(owner)
  const forbidden = [...keys,pass,masked,env.ST_MASTER,env.ST_SUPABASE_SECRET,env.ST_SUPABASE_URL]
  const state = {now:instant,dbRequests:0,requests:[],ai:[],beforeSave:null,offline:false,
    admin:[],made:0,failInsert:'',
    provider:()=>json({code:200,data:{read_num:100,like_count:0,share_count:6}})}
  t.mock.method(Date,'now',()=>state.now)
  const leaks = []
  function inspect(data,label) {
    const serialized = JSON.stringify(data)
    if(forbidden.some(value=>serialized.includes(value)))leaks.push(label)
  }
  const protocolErrors = []
  t.after(()=>{
    inspect([[...rows.values()],[...people.values()],team,invites,log,[...attempts]],'database')
    assert.deepEqual(leaks,[])
    assert.deepEqual(protocolErrors,[])
  })
  async function send(raw, init) {
    const url = new URL(raw),q=url.searchParams
    const headers = new Headers(init.headers)
    if (headers.has('cookie') || headers.has('X-ST-Request')) protocolErrors.push('client headers forwarded')
    if (url.origin!==env.ST_SUPABASE_URL) {
      if (headers.has('apikey')) protocolErrors.push('database key forwarded')
      if (url.origin==='https://api.tikhub.io' && url.pathname.startsWith('/api/v1/wechat_mp/v2/')) {
        const call={path:url.pathname,credential:headers.get('authorization'),params:JSON.parse(init.body)}
        state.requests.push(call)
        return state.provider(call)
      }
      if (url.origin==='https://api.tikhub.io' && url.pathname==='/api/v1/wechat_search/v2/fetch_search') {
        const call={path:url.pathname,params:JSON.parse(init.body)}
        state.requests.push(call)
        return state.search(call)
      }
      if (url.origin==='https://api.twittrapi.com') {
        state.requests.push({path:url.pathname})
        return state.twitter(url)
      }
      if (url.href==='https://api.openai.com/v1/responses') {
        state.ai.push({credential:headers.get('authorization'),payload:JSON.parse(init.body)})
        return state.aiResponse()
      }
      protocolErrors.push('unexpected target')
      return json({},500)
    }
    state.dbRequests++
    if (headers.get('apikey')!==env.ST_SUPABASE_SECRET || init.redirect!=='error') {
      protocolErrors.push('database authentication or redirect policy')
    }
    if(state.offline)throw Error(masked)
    const body=init.body?JSON.parse(init.body):null
    if(url.pathname==='/auth/v1/token'){
      const member=[...people.values()].find(m=>m.email===body.email)
      if(!member || body.password!==passwords.get(member.id))return json({error:masked},401)
      return json({access_token:masked,user:{id:member.id,email_confirmed_at:member.id===C?null:'2030-01-01T00:00Z'}})
    }
    if(url.pathname.startsWith('/auth/v1/admin/users')){
      const id=url.pathname.split('/')[5]
      state.admin.push(init.method)
      if(init.method==='DELETE'){passwords.delete(id);return json({})}
      if(init.method==='PUT'){passwords.set(id,body.password);return json({id})}
      if([...people.values()].some(m=>m.email===body.email))return json({error:masked},422)
      const made=[8,4,4,4,12].map(n=>'def'[state.made]?.repeat(n)).join('-')
      state.made++
      passwords.set(made,body.password)
      return json({id:made})
    }
    if(url.pathname.startsWith('/rest/v1/rpc/')){
      const name=url.pathname.split('/')[4]
      if(name==='st_try'){
        const hit=attempts.get(body.p_key),fresh=!hit||hit.until<body.p_now
        attempts.set(body.p_key,{fails:fresh?1:hit.fails+1,until:fresh?body.p_now+body.p_window:hit.until})
        return json(attempts.get(body.p_key).fails<=body.p_limit)
      }
      if(name==='st_commit'){
        const target=row(body.p_owner)
        if(state.beforeSave)await state.beforeSave(target,body)
        if(!(body.p_count>=1))protocolErrors.push('request count')
        if(team.monthly_cap!=null&&team.used+body.p_count>team.monthly_cap)return json('cap')
        if(!target.enabled||target.rev!==body.p_rev)return json('stale')
        inspect(body,'database patch')
        Object.assign(target,{workspace:body.p_workspace,due:body.p_due,rev:target.rev+1})
        team.used+=body.p_count;team.month=new Date(state.now+8*60*minute).toISOString().slice(0,7)
        return json('ok')
      }
      if(name==='st_shared')return json([...rows.values()].filter(r=>r.enabled&&r.owner!==body.p_me&&
        r.workspace.campaigns.some(c=>c.shared===true)).map(r=>({owner:r.owner,rev:r.rev,name:person(r.owner).name,
        campaigns:body.p_full?r.workspace.campaigns.filter(c=>c.shared===true):[]})))
      if(name==='st_member'){
        const actor=person(body.p_actor),target=person(body.p_id)
        if(actor.role!=='admin'||!actor.active)return json('role')
        if(actor===target)return json('self')
        Object.assign(target,{role:body.p_role,active:body.p_active},body.p_active?{}:{session_hash:null})
        if(!body.p_active||body.p_role!=='admin')for(let i=invites.length;i--;)
          if(invites[i].used_at==null&&(invites[i].created_by===target.id||invites[i].member===target.id&&!body.p_active))invites.splice(i,1)
        return json('ok')
      }
    }
    // A tiny PostgREST: eq, is, gt, lte, like, in and not.is.null filters.
    const matches=item=>[...q].every(([k,v])=>{
      if(['select','order','limit'].includes(k))return true
      const x=item[k]??null
      if(v==='is.null')return x===null
      if(v==='not.is.null')return x!==null
      if(v==='is.true')return x===true
      const [,op,want]=v.match(/^(eq|gt|lte|like|in)\.(.*)$/)||[]
      if(op==='eq')return String(x)===want
      if(op==='gt')return x!==null&&x>Number(want)
      if(op==='lte')return x!==null&&x<=Number(want)
      if(op==='like')return String(x).startsWith(want.replace('*',''))
      if(op==='in')return want.slice(1,-1).split(',').includes(x)
      protocolErrors.push('unknown filter '+k+'='+v)
    })
    const pick=item=>q.has('select')?Object.fromEntries(q.get('select').split(',').map(k=>[k,item[k]])):item
    const table=url.pathname.split('/')[3]
    if(table!=='st_workspaces'){
      const list={st_members:[...people.values()],st_team:[team],st_invites:invites,st_log:log,
        st_attempts:[...attempts].map(([key,v])=>({key,...v}))}[table]
      if(!list){protocolErrors.push('table '+table);return json({},403)}
      const hit=list.filter(matches)
      if(init.method==='GET')return json(hit.map(pick))
      if(init.method==='PATCH'){hit.forEach(item=>Object.assign(item,body));return json(hit)}
      if(init.method==='DELETE'){
        if(table==='st_attempts')hit.forEach(x=>attempts.delete(x.key))
        else if(table==='st_invites')hit.forEach(x=>invites.splice(invites.indexOf(x),1))
        else protocolErrors.push('delete from '+table)
        return json(hit)
      }
      if(state.failInsert===table)return json({error:masked},500)
      if(table==='st_members')people.set(body.id,{active:true,session_hash:null,session_until:0,...body})
      else if(table==='st_log')log.push(body)
      else if(table==='st_invites')invites.push({used_at:null,...body})
      else protocolErrors.push('insert into '+table)
      return json([body],201)
    }
    if(init.method==='POST'){
      rows.set(body.owner,{owner:body.owner,enabled:true,rev:0,workspace:{campaigns:[]},due:null,ai_after:0})
      return json([body],201)
    }
    if(q.get('enabled')!=='eq.true') {
      protocolErrors.push('enabled filter')
      return json({},403)
    }
    const found=[...rows.values()].filter(matches)
    if(init.method==='GET')return json(found.sort((a,b)=>a.due-b.due).slice(0,Number(q.get('limit')||1e9)).map(pick))
    if(init.method==='PATCH'&&Object.keys(body).join()==='due'){found.forEach(x=>{x.due=body.due});return json(found.map(pick))}
    if(init.method!=='PATCH'||!q.has('rev')) {
      protocolErrors.push('unversioned update')
      return json({},403)
    }
    const selected=row(q.get('owner').slice(3))
    if(state.beforeSave)await state.beforeSave(selected,body)
    if(!selected.enabled || q.get('rev')!=='eq.'+selected.rev)return json([])
    if(body.rev!==selected.rev+1)protocolErrors.push('revision skipped')
    inspect(body,'database patch')
    Object.assign(selected,body)
    return json([{rev:selected.rev}])
  }
  async function api(data,cookie='',options={}) {
    const headers={Origin:origin,'Content-Type':'application/json','X-ST-Request':'1',
      ...(cookie?{Cookie:cookie}:{}),...options.headers}
    const req=new Request(options.url||endpoint,{method:'POST',headers,body:JSON.stringify(data)})
    const result=await route(req,env,send)
    const body=await result.json()
    inspect(body,'response')
    assert.match(result.headers.get('Cache-Control'),/no-store/)
    return {body,headers:result.headers,status:result.status}
  }
  const loginRequest=owner=>({op:'login',email:'test'+owners.indexOf(owner)+'@example.invalid',password:pass})
  async function login(owner=A){
    const response=await api(loginRequest(owner))
    ok(response)
    const set=response.headers.get('Set-Cookie')
    assert.match(set,/^__Host-st=/)
    for(const flag of ['HttpOnly','SameSite=Strict','Secure','Path=/','Max-Age=3600']) assert.ok(set.includes(flag))
    assert.ok(!/Domain=/i.test(set))
    const cookie=set.split(';')[0]
    const {sessionTag}=response.body
    assert.equal(sessionTag,person(owner).session_hash.slice(0,16))
    const call=data=>api({sessionTag,rev:row(data.home||owner).rev,...data},cookie)
    return {cookie,sessionTag,call,put:async(provider='tikhub',value=keys[0])=>ok(await call({op:'key',provider,value})),
      start:async c=>ok(await call({op:'start',campaign:c,consent:true}))}
  }
  return {state,env,row,person,people,team,invites,log,login,loginRequest,send,api,run:()=>runSchedule(env,send)}
}

test('团队网站资源标记、同源请求、配置及登录授权校验',async t=>{
  const {api,env,send,state,person,loginRequest}=fixture(t)
  const page=await route(new Request(origin),env,send)
  assert.match(await page.text(),/name="st-cloud"/)
  assert.match(page.headers.get('Content-Security-Policy'),/connect-src 'self'/)
  const payload=loginRequest(A)
  for(const options of [{url:endpoint+'?extra=1'},{url:endpoint.replace('https:', 'http:')},
    {headers:{Origin:'https://other.example'}},{headers:{'X-ST-Request':'0'}},
    {headers:{'Content-Type':'text/plain'}}]){
    assert.equal((await api(payload,'',options)).status,403)
  }
  const master=env.ST_MASTER
  env.ST_MASTER='weak'
  assert.deepEqual((await api(payload)).body,{error:'setup'})
  env.ST_MASTER=master
  assert.equal(state.dbRequests,0)
  assert.equal((await api({...payload,password:'incorrect'})).status,401)
  assert.equal((await api(loginRequest(C))).status,401)
  person(A).active=false
  assert.equal((await api(payload)).status,401)
  assert.equal(person(A).session_hash,null)
  assert.equal((await api({op:'sync'})).status,401)
})

test('单会话替换、错配、到期、登出与管理员停用',async t=>{
  const {login,row,person,api,state,run}=fixture(t)
  const old=await login()
  const session=await login()
  assert.equal(ok(await api({op:'sync'},session.cookie)).sessionTag,session.sessionTag)
  assert.equal((await session.call({op:'sync',sessionTag:old.sessionTag})).body.error,'switched')
  assert.equal((await old.call({op:'sync'})).status,401)
  const token=session.cookie.split('.')[1]
  assert.match(person(A).session_hash,/^[0-9a-f]{64}$/)
  assert.notEqual(token,person(A).session_hash)
  assert.ok(!JSON.stringify(person(A)).includes(token))
  assert.equal((await api({op:'sync'},session.cookie.replace(A,B))).status,401)
  assert.equal(person(A).session_until,instant+60*minute)
  state.now+=60*minute
  assert.equal((await session.call({op:'sync'})).status,401)
  const fresh=await login()
  const logout=await fresh.call({op:'logout'})
  assert.match(logout.headers.get('Set-Cookie'),/Max-Age=0/)
  assert.equal((await fresh.call({op:'sync'})).status,401)
  assert.equal(person(A).session_hash,null)
  const active=await login()
  await active.put()
  await active.start(plan())
  row(A).enabled=false
  await run()
  assert.equal(state.requests.length,0)
  assert.equal((await active.call({op:'sync'})).status,401)
})

test('成员各自的活动互相看不到，共用团队密钥，客户端历史无权改写',async t=>{
  const {login,row,team,state,run}=fixture(t)
  const a=await login(A),b=await login(B)
  assert.equal((await b.call({op:'sync',sessionTag:a.sessionTag})).body.error,'switched')
  await a.put()
  const c=plan(),other=plan({name:'同账号另一活动'})
  c.calls=998
  c.posts[0].samples=[{t:instant,reads:99999}]
  const initial=await a.start(c)
  assert.equal(initial.campaigns[0].calls,0)
  assert.deepEqual(initial.campaigns[0].posts[0].samples,[])
  await a.start(other)
  await b.start(plan({id:c.id,name:'另一成员独立活动'}))
  await run()
  assert.deepEqual(state.requests.map(r=>r.credential),['Bearer '+keys[0],'Bearer '+keys[0]])
  assert.equal(team.used,2)
  const readA=ok(await a.call({op:'sync'})),readB=ok(await b.call({op:'sync'}))
  assert.equal(readA.requests,1)
  assert.equal(readA.campaigns.length,2)
  assert.equal(readB.campaigns.length,1)
  assert.equal(readB.campaigns[0].name,'另一成员独立活动')
  for(const saved of readA.campaigns){
    assert.equal(saved.calls,1)
    assert.equal(summary(saved.posts,'reads').n,100)
    assert.match(report(saved),/100/)
  }
  // Someone else's private campaign answers exactly like one that never existed.
  for(const id of [other.id,plan().id])for(const op of ['pause','end','share','review','preview'])
    assert.equal((await b.call({op,id,home:A,shared:true})).body.error,'gone')
  assert.equal((await b.call({op:'start',home:A,campaign:other,consent:true})).body.error,'gone')
  assert.equal(row(A).workspace.campaigns[1].state,'active')
  assert.deepEqual(ok(await a.call({op:'sync',tag:readA.tag})),{unchanged:true})
  await run()
  assert.equal(state.requests.length,2)
})

test('密文绑定供应商与主密钥，错误绑定不发送请求',async t=>{
  const {login,row,team,env,state,run}=fixture(t)
  const a=await login(A)
  await a.put()
  const saved=structuredClone(team.secrets.tikhub)
  assert.equal(atob(saved.iv).length,12)
  await a.put()
  assert.notEqual(team.secrets.tikhub.iv,saved.iv)
  await a.put('xpoz')
  const returned=ok(await a.call({op:'sync'}))
  assert.deepEqual(returned.providers.sort(),['tikhub','xpoz'])
  for(const field of ['secrets','session_hash','session_until','jobs']) assert.ok(!(field in returned))
  assert.ok(!JSON.stringify(returned).includes(saved.box))
  await a.start(plan())
  team.secrets.tikhub=team.secrets.xpoz
  await run()
  assert.equal(state.requests.length,0)
  assert.equal(row(A).workspace.campaigns[0].cloud.error,'missing_credential')
  team.secrets.tikhub=saved
  const id=row(A).workspace.campaigns[0].id
  ok(await a.call({op:'pause',id}))
  ok(await a.call({op:'resume',id,consent:true}))
  env.ST_MASTER=env.ST_MASTER.split('').reverse().join('')
  await run()
  assert.equal(state.requests.length,0)
})

test('明确启动、暂停、恢复、换密钥和结束，退出登录不取消已授权的调度',async t=>{
  const {login,row,state,run}=fixture(t)
  const a=await login(),c=plan(),id=c.id
  assert.equal((await a.call({op:'start',campaign:c})).body.error,'consent')
  assert.equal((await a.call({op:'start',campaign:c,consent:true})).body.error,'missing')
  await a.put()
  await a.start(c)
  await a.put('tikhub',keys[1])
  assert.equal(row(A).workspace.campaigns[0].state,'paused')
  await run()
  assert.equal(state.requests.length,0)
  assert.equal((await a.call({op:'resume',id})).body.error,'consent')
  ok(await a.call({op:'resume',id,consent:true}))
  ok(await a.call({op:'logout'}))
  await run()
  assert.equal(state.requests[0].credential,'Bearer '+keys[1])
  const fresh=await login()
  ok(await fresh.call({op:'pause',id}))
  state.now+=6*minute
  await run()
  assert.equal(state.requests.length,1)
  ok(await fresh.call({op:'resume',id,consent:true}))
  ok(await fresh.call({op:'end',id}))
  await run()
  assert.equal(state.requests.length,1)
  assert.equal((await fresh.call({op:'resume',id,consent:true})).status,400)
})

test('CAS · 并发定时器仅赢一次预留，旧页面不能覆盖最新记录',async t=>{
  const {login,row,state,run}=fixture(t)
  const a=await login(), c=plan()
  await a.put()
  const initial=await a.start(c)
  await Promise.all([run(),run()])
  assert.equal(state.requests.length,1)
  assert.equal(row(A).workspace.requests,1)
  assert.equal(row(A).workspace.campaigns[0].posts[0].samples.length,1)
  const stale=await a.call({op:'review',rev:initial.rev,id:c.id,edit:{field:'note',note:'过期记录'}})
  assert.equal(stale.status,409)
  assert.equal(stale.body.error,'stale')
  assert.equal(row(A).workspace.campaigns[0].note,'')
  state.now+=5*minute
  state.beforeSave=record=>{record.rev++;state.beforeSave=null}
  await run()
  assert.equal(state.requests.length,1)
  assert.equal(row(A).workspace.requests,1)
  await run()
  assert.equal(state.requests.length,2)
  assert.equal(row(A).workspace.requests,2)
})

test('CAS · 回写时保留并发编辑，暂停中的响应作废，不二次计费',async t=>{
  const {login,row,state,run}=fixture(t)
  const a=await login(),c=plan(),id=c.id
  await a.put()
  await a.start(c)
  state.provider=async()=>{
    ok(await a.call({op:'review',id,edit:{field:'note',note:'人工结论'}}))
    return json({code:200,data:{read_num:33}})
  }
  await run()
  assert.equal(state.requests.length,1)
  assert.equal(row(A).workspace.campaigns[0].note,'人工结论')
  assert.equal(row(A).workspace.campaigns[0].posts[0].samples[0].reads,33)
  state.now+=5*minute
  state.provider=async()=>{
    ok(await a.call({op:'pause',id}))
    return json({code:200,data:{read_num:44}})
  }
  await run()
  const stored=row(A).workspace.campaigns[0]
  assert.equal(stored.state,'paused')
  assert.equal(stored.calls,2)
  assert.equal(stored.posts[0].samples.length,1)
  assert.equal(state.requests.length,2)
  assert.equal(row(A).due,null)
})

test('掉线和限流等待，非成功不写零值，最终额度到顶停止',async t=>{
  const {login,row,state,run}=fixture(t)
  const a=await login()
  await a.put()
  await a.start(plan({maxCalls:3}))
  state.provider=()=>{throw Error(masked)}
  await run()
  const current=()=>row(A).workspace.campaigns[0]
  assert.equal(current().cloud.error,'transport')
  assert.equal(current().posts[0].samples.length,0)
  assert.equal(row(A).due,instant+minute)
  state.now+=minute-1
  await run()
  assert.equal(state.requests.length,1)
  state.now++
  state.provider=()=>json({error:masked},429)
  await run()
  assert.equal(current().cloud.error,'rate_limit')
  assert.equal(row(A).due,state.now+2*minute)
  state.now+=2*minute
  state.provider=()=>json({code:200,data:{like_count:0}})
  await run()
  assert.equal(current().posts[0].samples[0].likes,0)
  assert.equal(current().posts[0].samples[0].reads,undefined)
  assert.equal(current().state,'paused')
  assert.equal(current().calls,3)
  state.now+=10*minute
  await run()
  assert.equal(state.requests.length,3)
  state.offline=true
  assert.deepEqual((await a.call({op:'sync'})).body,{error:'failed'})
})

test('某成员被拒绝时不阻塞其他成员，响应内含凭据时不入库',async t=>{
  const {login,row,state,run}=fixture(t)
  await (await login(A)).put()
  for(const owner of [A,B])await (await login(owner)).start(plan())
  let first=true
  state.provider=()=>{
    if(first){first=false;return json({error:masked},403)}
    return json({code:200,data:{read_num:4,message:keys[0]}})
  }
  await run()
  assert.equal(state.requests.length,2)
  // Members run at the same time, so either one may get the first answer.
  const both=[A,B].map(o=>row(o).workspace.campaigns[0])
  const denied=both.find(c=>c.cloud.error==='denied'),other=both.find(c=>c!==denied)
  assert.equal(denied.state,'paused')
  assert.equal(other.cloud.error,'rejected')
  assert.equal(other.posts[0].samples.length,0)
  await run()
  assert.equal(state.requests.length,2)
})

test('用户误贴机密被拒绝，删除过期计划依赖的密钥仍然可行',async t=>{
  const {login,state,team,env,run}=fixture(t)
  const a=await login()
  for(const value of [env.ST_SUPABASE_SECRET,env.ST_MASTER,keys[2]]){
    const result=await a.call({op:'key',provider:'tikhub',value})
    assert.equal(result.body.error,'key')
  }
  await a.put()
  const c=plan({end:instant+5*minute})
  const unsafe=await a.call({op:'start',campaign:{...c,brief:'Bearer '+keys[0]},consent:true})
  assert.equal(unsafe.body.error,'unsafe')
  await a.start(c)
  state.now+=6*minute
  ok(await a.call({op:'remove',provider:'tikhub'}))
  assert.deepEqual(team.secrets,{})
  await run()
  assert.equal(state.requests.length,0)
})

test('云端 AI 只发送确认的样本，拒绝变更与重复点击，草稿不自动入库',async t=>{
  const {login,row,state,run}=fixture(t)
  const a=await login(), c=plan({features:['comments']}), id=c.id
  await a.put()
  await a.put('openai',keys[2])
  await a.start(c)
  const quote='批量导出太慢，希望显示进度。'
  state.provider=({path})=>path.endsWith('_comments')?json({code:200,data:{comments:[
    {content_id:'11',content:quote},{content_id:'12',content:'请联系我 @private'},
    {content_id:'13',content:quote}
  ]}}):json({code:200,data:{read_num:8}})
  await run()
  assert.equal(state.ai.length,0)
  assert.equal(row(A).workspace.campaigns[0].posts[0].feedback.length,3)
  const preview=ok(await a.call({op:'preview',id}))
  assert.deepEqual(preview.samples,[{id:'C1',text:quote}])
  const selection=JSON.stringify(preview.samples)
  const accepted={op:'analyze',id,selection,consent:true,provider:'openai',model:'gpt-6-luna'}
  assert.equal((await a.call({...accepted,consent:false})).body.error,'consent')
  assert.equal((await a.call({...accepted,selection:'[]'})).body.error,'consent')
  assert.equal((await a.call({...accepted,provider:'kimi',model:'kimi-k3.2-flash'})).body.error,'missing')
  for(const bad of [{provider:'tikhub'},{provider:'constructor'},{provider:'https://evil.example'},{model:''},{model:'a b'},{model:null}])
    assert.equal((await a.call({...accepted,...bad})).body.error,'invalid')
  assert.equal(state.ai.length,0)
  const point='有用户希望改进导出进度提示。'
  const answer={feedback:[{point,evidence:[{id:'C1',quote:'批量导出太慢'}]}],risks:[],follow_up:[]}
  state.aiResponse=()=>json({status:'completed',output:[{type:'message',role:'assistant',
    content:[{type:'output_text',text:JSON.stringify(answer)}]}]})
  const draft=ok(await a.call(accepted)).draft
  assert.ok(draft.includes(point))
  assert.equal(state.ai.length,1)
  const {credential,payload}=state.ai[0]
  assert.equal(credential,'Bearer '+keys[2])
  assert.equal(payload.input[0].content,selection)
  assert.equal(payload.store,false)
  assert.deepEqual(payload.tools,[])
  assert.ok(!JSON.stringify(payload).includes(c.posts[0].url))
  assert.ok(!JSON.stringify(row(A)).includes(point))
  assert.equal((await a.call(accepted)).body.error,'cooldown')
  assert.equal(state.ai.length,1)
  state.now+=minute
  state.aiResponse=()=>{throw Error(masked)}
  assert.equal((await a.call(accepted)).body.error,'ai_failed')
  assert.equal(state.ai.length,2)
})

test('各家模型密钥分开保存，明显填错服务商时拒绝',async t=>{
  const {login,team}=fixture(t)
  const a=await login(),tail='abcdefgh12345678'
  for(const [provider,value] of [['claude','sk-'+tail],['openai','sk-ant-'+tail],['kimi','sk-ant-'+tail],
    ['openai',tail],['tikhub','sk-'+tail],['glm','bad+key/'+tail],['unknown','sk-'+tail]])
    assert.ok((await a.call({op:'key',provider,value})).body.error,provider)
  assert.deepEqual(team.secrets,{})
  for(const [provider,value] of [['claude','sk-ant-'+tail],['kimi','sk-'+tail],['deepseek','sk-'+tail],['glm','0a1b2c3d.'+tail],['doubao',tail]])
    ok(await a.call({op:'key',provider,value}))
  assert.deepEqual(Object.keys(team.secrets).sort(),['claude','deepseek','doubao','glm','kimi'])
  assert.ok(!JSON.stringify(team).includes(tail))
  ok(await a.call({op:'remove',provider:'claude'}))
  assert.equal(team.secrets.claude,undefined)
})

test('工作区达到容量上限时保留历史、暂停排队，禁止新计费', async t=>{
  const {login,run,state,row,team}=fixture(t)
  const member=await login()
  await member.put()
  const c=plan()
  await member.start(c)
  const history=row(A).workspace.campaigns[0]
  history.note='旧'.repeat(1024*1024)
  await run()
  assert.equal(state.requests.length,0)
  assert.equal(row(A).due,null)
  const stored=row(A).workspace.campaigns[0]
  assert.equal(stored.state,'paused')
  assert.equal(stored.cloud.error,'capacity')
  assert.equal(stored.note.length,1024*1024)
  assert.equal((await member.call({op:'resume',id:c.id,consent:true})).body.error,'limit')
  assert.equal((await member.call({op:'remove',provider:'tikhub'})).status,200)
  assert.equal(team.secrets.tikhub,undefined)
})

test('网页草稿实际提交格式可采集，密钥不经活动、报告和浏览器存储',async t=>{
  const {toPlan,hosted}=await import('../dist/cloud.mjs')
  assert.equal(hosted,false)
  const {login,run,state,row}=fixture(t)
  const member=await login()
  await member.put()
  const candidate=toPlan(plan({maxCalls:1}))
  assert.ok(!('samples' in candidate.posts[0]))
  assert.ok(!('cloud' in candidate))
  await member.start(candidate)
  await run()
  await run()
  const c=row(A).workspace.campaigns[0]
  assert.equal(state.requests.length,1)
  assert.equal(c.state,'paused')
  assert.equal(c.posts[0].samples[0].reads,100)
  assert.ok(!JSON.stringify(c).includes(keys[0]))
  assert.ok(!report(c).includes(keys[0]))
  const {readFileSync}=await import('node:fs')
  const browser=readFileSync(new URL('../dist/cloud.mjs',import.meta.url),'utf8')
  assert.doesNotMatch(browser,/localStorage|sessionStorage|indexedDB|navigator\.sendBeacon/)
  assert.match(browser,/credentials:'same-origin'/)
  assert.match(browser,/redirect:'error'/)
  assert.equal(browser.match(/\bfetch\(/g).length,1)
})

// Teams: roles, invite links, sharing and the monthly limit.
const good='a-long-enough-password'
const invited=async(f,admin,data={role:'editor',allow:''})=>ok(await admin.call({op:'invite',...data})).link

test('权限：只看的人不能改，编辑不能管团队，改权限立刻生效',async t=>{
  const f=fixture(t),{login,person,row,state}=f
  const a=await login(A),b=await login(B),c=plan()
  const adminOnly=[{op:'key',provider:'tikhub',value:keys[0]},{op:'remove',provider:'tikhub'},{op:'cap',value:null},{op:'team'},
    {op:'invite',role:'admin',allow:''},{op:'revoke',id:'0'.repeat(16)},{op:'member',id:A,role:'viewer',active:false},{op:'reset',id:A}]
  for(const data of adminOnly)assert.equal((await b.call(data)).body.error,'role',data.op)
  await a.put()
  await a.start(c)
  ok(await a.call({op:'share',id:c.id,shared:true}))
  person(B).role='viewer'
  const seen=ok(await b.call({op:'sync'})).campaigns
  assert.equal(seen.length,1)
  assert.deepEqual([seen[0].cloud.mine,seen[0].cloud.by,seen[0].cloud.shared],[false,'成员0',true])
  for(const op of ['start','pause','resume','end','share','review','preview','analyze'])
    assert.equal((await b.call({op,id:c.id,home:A,campaign:plan(),consent:true})).body.error,'role',op)
  for(const op of ['constructor','toString','nope'])assert.equal((await b.call({op})).body.error,'invalid')
  assert.equal(row(A).workspace.campaigns[0].state,'active')
  assert.equal(row(B).workspace.campaigns.length,0)
  assert.equal(state.requests.length,0)
})

test('共享：默认只有自己可见，编辑能接着管，收回后立刻看不到',async t=>{
  const {login,row,log}=fixture(t)
  const a=await login(A),b=await login(B),c=plan(),id=c.id
  await a.put()
  const started=await a.start(c)
  assert.equal(started.campaigns[0].cloud.shared,false)
  assert.equal(ok(await b.call({op:'sync'})).campaigns.length,0)
  const before=ok(await b.call({op:'sync'})).tag
  ok(await a.call({op:'share',id,shared:true}))
  const seen=ok(await b.call({op:'sync',tag:before})).campaigns[0]
  assert.equal(seen.id,id)
  assert.ok(!('shared' in seen))
  ok(await b.call({op:'review',id,home:A,edit:{field:'note',note:'同事写的结论'}}))
  assert.equal(row(A).workspace.campaigns[0].note,'同事写的结论')
  ok(await b.call({op:'start',home:A,campaign:{...c,name:'改过名字'},consent:true}))
  assert.equal(row(A).workspace.campaigns[0].shared,true)
  assert.equal(row(B).workspace.campaigns.length,0)
  // A colleague cannot plant a new campaign in, or hide one from, its owner.
  assert.equal((await b.call({op:'start',home:A,campaign:plan(),consent:true})).body.error,'gone')
  assert.equal((await b.call({op:'share',id,home:A,shared:false})).body.error,'owner')
  ok(await b.call({op:'exported',id,home:A,kind:'report'}))
  ok(await a.call({op:'share',id,shared:false}))
  assert.equal(ok(await b.call({op:'sync'})).campaigns.length,0)
  assert.equal((await b.call({op:'pause',id,home:A})).body.error,'gone')
  assert.ok(log.some(x=>x.name==='成员1'&&x.action==='下载复盘报告'&&x.detail==='改过名字'))
})

test('邀请：链接只能用一次，限定邮箱，过期作废，库里只有哈希',async t=>{
  const f=fixture(t),{login,api,invites,state,people}=f
  const a=await login(A)
  for(const allow of ['company.com','@','a b@company.com','@company'])
    assert.equal((await a.call({op:'invite',role:'viewer',allow})).body.error,'allow',allow)
  assert.equal((await a.call({op:'invite',role:'owner',allow:''})).body.error,'invalid')
  const link=await invited(f,a,{role:'viewer',allow:'@Company.com'})
  assert.match(link,/^[0-9a-f]{64}$/)
  assert.ok(!JSON.stringify(invites).includes(link))
  assert.deepEqual(ok(await api({op:'peek',invite:link})),{kind:'join',role:'viewer',allow:'@company.com'})
  const form={op:'accept',invite:link,name:'小林',email:'Lin@company.com',password:good}
  for(const [change,error] of [[{email:'lin@other.com'},'mismatch'],[{email:'lin@evil-company.com'},'mismatch'],[{email:'x'},'email'],
    [{password:'short'},'password'],[{password:'长'.repeat(25)},'password'],[{name:''},'name'],[{name:'<b>'},'name'],
    [{invite:'0'.repeat(64)},'invite'],[{invite:link.slice(1)},'invite'],[{invite:null},'invite']])
    assert.equal((await api({...form,...change})).body.error,error)
  assert.deepEqual(state.admin,[])
  // Role and approval come from the invite, never from the form.
  const both=await Promise.all([api({...form,role:'admin',allow:''}),api(form)])
  assert.deepEqual(both.map(x=>x.status).sort(),[200,400])
  assert.equal(state.admin.filter(m=>m==='POST').length,1)
  const lin=[...people.values()].find(m=>m.name==='小林')
  assert.deepEqual([lin.role,lin.email],['viewer','lin@company.com'])
  assert.equal((await api(form)).body.error,'invite')
  assert.equal(ok(await api({op:'login',email:'lin@company.com',password:good})).me.role,'viewer')
  const late=await invited(f,a)
  state.now+=7*24*60*minute
  assert.equal((await api({...form,invite:late,email:'b@b.com'})).body.error,'invite')
  const again=await login(A),spare=await invited(f,again)
  const listed=ok(await again.call({op:'team'}))
  assert.ok(!JSON.stringify(listed).includes(spare)&&!/session_hash/.test(JSON.stringify(listed)))
  ok(await again.call({op:'revoke',id:listed.invites[0].id}))
  assert.equal((await api({op:'peek',invite:spare})).body.error,'invite')
})

test('注册中途失败会清掉刚建的账号，链接还能再用',async t=>{
  const f=fixture(t),{login,api,state,people}=f
  const link=await invited(f,await login(A)),form={op:'accept',invite:link,name:'小周',email:'zhou@b.com',password:good}
  assert.equal((await api({...form,email:'test1@example.invalid'})).body.error,'taken')
  state.failInsert='st_members'
  assert.equal((await api(form)).status,400)
  assert.deepEqual(state.admin,['POST','POST','DELETE'])
  state.failInsert=''
  ok(await api(form))
  assert.ok([...people.values()].some(m=>m.email==='zhou@b.com'))
})

test('停用成员：马上退出，私有活动暂停，共享活动继续，不能停用自己',async t=>{
  const f=fixture(t),{login,row,run,state,api,invites,person}=f
  const a=await login(A),b=await login(B)
  await a.put()
  const own=plan({name:'自己看'}),open=plan({name:'大家看'})
  await b.start(own)
  await b.start(open)
  ok(await b.call({op:'share',id:open.id,shared:true}))
  assert.equal((await a.call({op:'member',id:A,role:'viewer',active:true})).body.error,'self')
  ok(await a.call({op:'member',id:B,role:'admin',active:true}))
  const link=await invited(f,b)
  ok(await a.call({op:'member',id:B,role:'admin',active:false}))
  assert.equal(invites.length,0)
  assert.equal((await api({op:'peek',invite:link})).body.error,'invite')
  assert.equal((await b.call({op:'sync'})).status,401)
  assert.equal((await api({op:'login',email:person(B).email,password:pass})).status,401)
  assert.deepEqual(row(B).workspace.campaigns.map(c=>c.state),['paused','active'])
  await run()
  assert.equal(state.requests.length,1)
  assert.deepEqual(ok(await a.call({op:'sync'})).campaigns.map(c=>c.name),['大家看'])
  ok(await a.call({op:'pause',id:open.id,home:B}))
})

test('密码：输错太多次先锁住，改密码和重设链接都会结束旧登录',async t=>{
  const f=fixture(t),{login,api,state,person}=f
  const a=await login(A),b=await login(B),email=person(B).email
  assert.equal((await b.call({op:'password',current:'wrong',next:good})).body.error,'current')
  ok(await b.call({op:'sync'}))
  assert.equal((await b.call({op:'password',current:pass,next:'short'})).body.error,'password')
  const changed=await b.call({op:'password',current:pass,next:good})
  ok(changed)
  assert.equal((await b.call({op:'sync'})).status,401)
  ok(await api({op:'sync'},changed.headers.get('Set-Cookie').split(';')[0]))
  const fresh=await api({op:'login',email,password:good}),cookie=fresh.headers.get('Set-Cookie').split(';')[0]
  const link=ok(await a.call({op:'reset',id:B})).link
  assert.deepEqual(ok(await api({op:'peek',invite:link})).kind,'reset')
  ok(await api({op:'accept',invite:link,password:good+'2',email:person(A).email,name:'冒充'}))
  assert.equal(person(B).name,'成员1')
  assert.equal((await api({op:'sync'},cookie)).status,401)
  for(let i=0;i<5;i++)assert.equal((await api({op:'login',email,password:'guess'})).body.error,'signin')
  assert.equal((await api({op:'login',email,password:good+'2'})).body.error,'locked')
  // Another account still works, and the lock ends by itself.
  await login(A)
  state.now+=16*minute
  ok(await api({op:'login',email,password:good+'2'}))
})

test('每月上限：全团队合计，到顶不发请求也不扣次数，调高后继续',async t=>{
  const {login,row,run,state,team}=fixture(t)
  const a=await login(A),b=await login(B)
  await a.put()
  for(const value of [0,-1,1.5,'5',1000001])assert.equal((await a.call({op:'cap',value})).body.error,'cap_value')
  ok(await a.call({op:'cap',value:1}))
  await a.start(plan({intervalMinutes:60}))
  await b.start(plan({intervalMinutes:60}))
  await run()
  assert.equal(state.requests.length,1)
  const held=[A,B].map(o=>row(o).workspace.campaigns[0]).find(c=>c.calls===0)
  assert.equal(held.cloud.error,'team_cap')
  assert.equal(held.state,'active')
  await run()
  assert.equal(state.requests.length,1)
  assert.deepEqual(ok(await a.call({op:'sync'})).usage,{cap:1,used:1})
  ok(await a.call({op:'cap',value:null}))
  assert.equal(team.monthly_cap,null)
  await run()
  assert.equal(state.requests.length,2)
})

test('更换密钥会暂停每一位成员正在用它的活动',async t=>{
  const {login,row,run,state}=fixture(t)
  const a=await login(A),b=await login(B)
  await a.put()
  await b.start(plan())
  await a.put('tikhub',keys[1])
  assert.equal(row(B).workspace.campaigns[0].state,'paused')
  await run()
  assert.equal(state.requests.length,0)
})

test('关键词找帖：没有帖子也能开始，找到的可以加入或忽略，加入后马上开始查',async t=>{
  const {login,row,state,run}=fixture(t)
  const a=await login()
  await a.put()
  const c=plan({features:['discover'],searchWords:'新品',maxCalls:20})
  c.posts=[]
  state.search=()=>json({code:200,data:{count:2,items:[1,2].map(n=>({title:'新品 '+n,link:'https://mp.weixin.qq.com/s/found_article_'+n}))}})
  await a.start(c)
  await run()
  const current=()=>row(A).workspace.campaigns[0]
  assert.equal(current().found.length,2)
  assert.equal(current().posts.length,0)
  const edit=(id,keep,kind)=>a.call({op:'review',id:c.id,edit:{field:'found',id,keep,kind}})
  const [one,two]=current().found
  ok(await edit(two.id,false))
  assert.equal((await edit(one.id,true,'paid')).body.error,'invalid')
  ok(await edit(one.id,true,'organic'))
  assert.equal((await edit(one.id,true)).body.error,'invalid')
  assert.equal(row(A).due,state.now)
  await run()
  assert.equal(current().posts[0].url,'https://mp.weixin.qq.com/s/found_article_1')
  assert.equal(current().posts[0].kind,'organic')
  assert.equal(current().posts[0].samples[0].reads,100)
  assert.equal(state.requests.length,2)
})

test('自动采集的活动：大 V 动态、提醒处理和转化数据都能保存，更新活动后还在',async t=>{
  const {login,row,state,run}=fixture(t)
  const a=await login()
  await a.put('twittrapi',keys[1])
  const c=campaign({source:'api',name:'X 测试',platforms:['X'],features:['mentions'],intervalMinutes:5,maxCalls:50})
  register(c,{platform:'X',url:'https://x.com/i/status/77'})
  state.twitter=url=>url.pathname.startsWith('/simpletweet')?json({data:{tweetResult:{result:{rest_id:'77',legacy:{id_str:'77',favorite_count:1}}}}}):
    json({data:url.pathname.endsWith('/quotes')?[{id:'88',text:'太贵了，失望',quoted:{id:'77'},author:{username:'big_one',counts:{followers:250000}}}]:[],hasNextPage:false})
  await a.start(c)
  await run()
  const current=()=>row(A).workspace.campaigns[0],post=()=>current().posts[0]
  assert.equal(post().mentions[0].account,'@big_one')
  const review=async edit=>a.call({op:'review',id:c.id,edit})
  const alert='criticism|'+post().id+'|x-88'
  ok(await review({field:'check',id:alert,on:true}))
  assert.deepEqual(current().checked,{[alert]:true})
  assert.equal((await review({field:'check',id:'criticism|x|y',on:true})).body.error,'invalid')
  const manual={field:'mention',post:post().id,account:'@手动登记',followers:5,kind:'转发',tone:'中性',text:'看看',t:state.now}
  ok(await review(manual))
  assert.equal((await review(manual)).body.error,'mention')
  assert.equal((await review({...manual,followers:-1})).body.error,'mention')
  ok(await review({field:'mentiontone',id:'x-88',tone:'中性'}))
  ok(await review({field:'mentionoff',id:post().mentions[1].id}))
  ok(await review({field:'mentionoff',id:'x-88'}))
  assert.deepEqual(post().mentions.map(m=>[m.id,m.hidden,m.tone]),[['x-88',true,'中性']])
  ok(await review({field:'conversion',name:'注册量',rows:[{t:state.now-60*minute,n:3},{t:state.now,n:4}]}))
  assert.equal((await review({field:'conversion',name:'注册量',rows:[{t:state.now,n:-1}]})).body.error,'counts')
  state.now+=5*minute
  await run()
  assert.equal(post().mentions.length,1)
  ok(await a.call({op:'start',campaign:{...structuredClone(current()),checked:{},conversion:null,name:'改名'},consent:true}))
  assert.equal(current().name,'改名')
  assert.equal(current().conversion.points.length,2)
  assert.equal(Object.keys(current().checked).length,1)
  assert.equal(post().mentions.length,1)
  ok(await review({field:'conversionoff'}))
  assert.equal(current().conversion,undefined)
})

test('转化数据自动接入：专用口令只能写一个活动，重复发送不重复计数，可以随时关闭',async t=>{
  const {login,row,state,env,send}=fixture(t)
  const a=await login()
  await a.put()
  const c=plan()
  await a.start(c)
  const opened=ok(await a.call({op:'intake',id:c.id,on:true})),token=opened.intake
  assert.ok(!JSON.stringify(row(A)).includes(token.split('.')[2]))
  assert.ok(!JSON.stringify(ok(await a.call({op:'sync'}))).includes('hash'))
  assert.equal(opened.campaigns[0].intake,true)
  const post=async(body,bearer=token,method='POST')=>{
    const res=await route(new Request(origin+'/_st/in',{method,headers:{Authorization:'Bearer '+bearer,'Content-Type':'application/json'},
      ...method==='POST'?{body:JSON.stringify(body)}:{}}),env,send)
    assert.equal(res.headers.get('Access-Control-Allow-Origin'),null)
    return [res.status,await res.json()]
  }
  assert.deepEqual(await post({name:'API 申请量',time:'2030-01-02 10:00',n:12}),[200,{ok:true,saved:1}])
  const points=()=>row(A).workspace.campaigns[0].conversion.points
  assert.deepEqual(points(),[{t:Date.parse('2030-01-02T02:00:00Z'),n:12}])
  assert.equal((await post({time:'2030-01-02 11:00',n:1}))[0],429)
  state.now+=10000
  assert.equal((await post({points:[{time:'2030-01-02T10:00:00+08:00',n:15},{time:1893556800,n:7}]}))[0],200)
  assert.deepEqual(points().map(x=>x.n),[15,7])
  state.now+=10000
  for(const bad of [{},{time:'2030-01-02 10:00',n:1.5},{time:'昨天',n:1},{time:'2031-01-01 10:00',n:1},{points:[]}])
    assert.deepEqual(await post(bad),[400,{error:'counts'}])
  assert.equal((await post({time:'2030-01-02 10:00',n:1},token.slice(0,-1)+(token.endsWith('0')?'1':'0')))[0],401)
  assert.equal((await post({time:'2030-01-02 10:00',n:1},'x'))[0],401)
  assert.equal((await post({},token,'GET'))[0],400)
  ok(await a.call({op:'intake',id:c.id,on:false}))
  assert.equal((await post({time:'2030-01-02 10:00',n:1}))[0],401)
  assert.equal(points().length,2)
})

test('排队：一分钟能查完 25 篇，不超过免费版每次 50 个请求，同时最多 5 个',async t=>{
  const {login,row,state,run,team}=fixture(t)
  const a=await login()
  await a.put()
  const c=plan({maxCalls:500})
  for(let i=0;i<39;i++)register(c,{platform:'公众号',url:'https://mp.weixin.qq.com/s/queue_post_'+i})
  await a.start(c)
  let active=0,most=0
  state.provider=async()=>{
    most=Math.max(most,++active)
    await new Promise(resolve=>setImmediate(resolve))
    active--
    return json({code:200,data:{read_num:100}})
  }
  const before=state.dbRequests
  await run()
  assert.ok(state.requests.length>=25,'only '+state.requests.length)
  assert.ok(state.requests.length+state.dbRequests-before<=50)
  assert.equal(most,5)
  await run()
  assert.equal(state.requests.length,40)
  assert.equal(new Set(state.requests.map(r=>r.params.url)).size,40)
  assert.equal(team.used,40)
  assert.equal(row(A).workspace.campaigns[0].calls,40)
  // A limit with room for three lets exactly three through.
  ok(await a.call({op:'cap',value:43}))
  state.now+=5*minute
  await run()
  assert.equal(state.requests.length,43)
  assert.equal(row(A).workspace.campaigns[0].cloud.error,'team_cap')
})
