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
  const members = new Map(owners.map((owner,i)=>[owner,{
    owner,enabled:true,rev:0,session_hash:null,session_until:0,secrets:{},
    workspace:{campaigns:[]},due:null,ai_after:0,updated_at:new Date(instant).toISOString()
  }]))
  const row = owner=>members.get(owner)
  const forbidden = [...keys,pass,masked,env.ST_MASTER,env.ST_SUPABASE_SECRET,env.ST_SUPABASE_URL]
  const state = {now:instant,dbRequests:0,requests:[],ai:[],beforeSave:null,offline:false,
    provider:()=>json({code:200,data:{read_num:100,like_count:0,share_count:6}})}
  t.mock.method(Date,'now',()=>state.now)
  const leaks = []
  function inspect(data,label) {
    const serialized = JSON.stringify(data)
    if(forbidden.some(value=>serialized.includes(value)))leaks.push(label)
  }
  const protocolErrors = []
  t.after(()=>{
    inspect([...members.values()],'database')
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
      const owner=owners.find((_,i)=>body.email==='test'+i+'@example.invalid')
      if(!owner || body.password!==pass)return json({error:masked},401)
      return json({access_token:masked,user:{id:owner,email_confirmed_at:owner===C?null:'2030-01-01T00:00Z'}})
    }
    if(url.pathname!=='/rest/v1/st_workspaces'||q.get('enabled')!=='eq.true') {
      protocolErrors.push('table or enabled filter')
      return json({},403)
    }
    if(q.has('due')){
      const now=Number(q.get('due').slice(4))
      const rows=[...members.values()].filter(r=>r.enabled&&r.due!=null&&r.due<=now)
        .sort((a,b)=>a.due-b.due).slice(0,Number(q.get('limit')))
      return json(rows.map(({owner})=>({owner})))
    }
    const selected=row(q.get('owner')?.slice(3))
    if(!selected?.enabled)return json([])
    if(init.method==='GET')return json([selected])
    if(init.method!=='PATCH'||!q.has('rev')) {
      protocolErrors.push('unversioned update')
      return json({},403)
    }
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
    assert.equal(sessionTag,row(owner).session_hash.slice(0,16))
    const call=data=>api({sessionTag,rev:row(owner).rev,...data},cookie)
    return {cookie,sessionTag,call,put:async(provider='tikhub',value=keys[0])=>ok(await call({op:'key',provider,value})),
      start:async c=>ok(await call({op:'start',campaign:c,consent:true}))}
  }
  return {state,env,row,login,loginRequest,send,api,run:()=>runSchedule(env,send)}
}

test('专属站资源标记、同源请求、配置及登录授权校验',async t=>{
  const {api,env,send,state,row,loginRequest}=fixture(t)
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
  row(A).enabled=false
  assert.equal((await api(payload)).status,401)
  assert.equal(row(A).session_hash,null)
  assert.equal((await api({op:'sync'})).status,401)
})

test('单会话替换、错配、到期、登出与管理员停用',async t=>{
  const {login,row,api,state,run}=fixture(t)
  const old=await login()
  const session=await login()
  assert.equal(ok(await api({op:'sync'},session.cookie)).sessionTag,session.sessionTag)
  assert.equal((await session.call({op:'sync',sessionTag:old.sessionTag})).body.error,'switched')
  assert.equal((await old.call({op:'sync'})).status,401)
  const token=session.cookie.split('.')[1]
  assert.match(row(A).session_hash,/^[0-9a-f]{64}$/)
  assert.notEqual(token,row(A).session_hash)
  assert.ok(!JSON.stringify(row(A)).includes(token))
  assert.equal((await api({op:'sync'},session.cookie.replace(A,B))).status,401)
  assert.equal(row(A).session_until,instant+60*minute)
  state.now+=60*minute
  assert.equal((await session.call({op:'sync'})).status,401)
  const fresh=await login()
  const logout=await fresh.call({op:'logout'})
  assert.match(logout.headers.get('Set-Cookie'),/Max-Age=0/)
  assert.equal((await fresh.call({op:'sync'})).status,401)
  assert.equal(row(A).session_hash,null)
  const active=await login()
  await active.put()
  await active.start(plan())
  row(A).enabled=false
  await run()
  assert.equal(state.requests.length,0)
  assert.equal((await active.call({op:'sync'})).status,401)
})

test('两位成员同一链接分别计费，成员内同帖合并，客户端历史无权改写',async t=>{
  const {login,row,state,run}=fixture(t)
  const a=await login(A),b=await login(B)
  assert.equal((await b.call({op:'key',provider:'tikhub',value:keys[0],sessionTag:a.sessionTag})).body.error,'switched')
  assert.deepEqual(row(B).secrets,{})
  await a.put()
  await b.put('tikhub',keys[1])
  const c=plan(),other=plan({name:'同账号另一活动'})
  c.calls=998
  c.posts[0].samples=[{t:instant,reads:99999}]
  const initial=await a.start(c)
  assert.equal(initial.campaigns[0].calls,0)
  assert.deepEqual(initial.campaigns[0].posts[0].samples,[])
  await a.start(other)
  await b.start(plan({id:c.id,name:'另一成员独立活动'}))
  state.provider=({credential})=>json({code:200,data:{read_num:credential==='Bearer '+keys[0]?100:20}})
  await run()
  assert.deepEqual(state.requests.map(r=>r.credential).sort(),keys.slice(0,2).map(k=>'Bearer '+k).sort())
  const readA=ok(await a.call({op:'sync',rev:-1,owner:B})),readB=ok(await b.call({op:'sync',rev:-1,owner:A}))
  assert.equal(readA.requests,1)
  assert.equal(readB.requests,1)
  assert.equal(readA.campaigns.length,2)
  assert.equal(readB.campaigns.length,1)
  for(const saved of readA.campaigns){
    assert.equal(saved.calls,1)
    assert.equal(summary(saved.posts,'reads').n,100)
    assert.match(report(saved),/100/)
  }
  assert.equal(summary(readB.campaigns[0].posts,'reads').n,20)
  assert.equal((await b.call({op:'pause',id:other.id})).status,400)
  assert.equal(row(A).workspace.campaigns[1].state,'active')
  assert.deepEqual(ok(await a.call({op:'sync'})),{unchanged:true})
  await run()
  assert.equal(state.requests.length,2)
})

test('密文绑定成员、供应商与主密钥，错误绑定不发送请求',async t=>{
  const {login,row,env,state,run}=fixture(t)
  const a=await login(A),b=await login(B)
  await a.put()
  const saved=structuredClone(row(A).secrets.tikhub)
  assert.equal(atob(saved.iv).length,12)
  await a.put()
  assert.notEqual(row(A).secrets.tikhub.iv,saved.iv)
  await a.put('xpoz')
  await b.put()
  const returned=ok(await a.call({op:'sync',rev:-1}))
  assert.deepEqual(returned.providers.sort(),['tikhub','xpoz'])
  for(const field of ['secrets','session_hash','session_until','jobs']) assert.ok(!(field in returned))
  await a.start(plan())
  await b.start(plan())
  row(B).secrets.tikhub=saved
  row(A).secrets.tikhub=row(A).secrets.xpoz
  await run()
  assert.equal(state.requests.length,0)
  for(const owner of [A,B])assert.equal(row(owner).workspace.campaigns[0].cloud.error,'missing_credential')
  row(A).secrets.tikhub=saved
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
  for(const [index,owner] of [A,B].entries()){
    const session=await login(owner)
    await session.put('tikhub',keys[index])
    await session.start(plan())
  }
  state.provider=({credential})=>credential.endsWith(keys[0])?
    json({error:masked},403):json({code:200,data:{read_num:4,message:keys[1]}})
  await run()
  assert.equal(state.requests.length,2)
  assert.equal(row(A).workspace.campaigns[0].state,'paused')
  assert.equal(row(A).workspace.campaigns[0].cloud.error,'denied')
  assert.equal(row(B).workspace.campaigns[0].cloud.error,'rejected')
  assert.equal(row(B).workspace.campaigns[0].posts[0].samples.length,0)
  await run()
  assert.equal(state.requests.length,2)
})

test('用户误贴机密被拒绝，删除过期计划依赖的密钥仍然可行',async t=>{
  const {login,state,row,env,run}=fixture(t)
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
  assert.deepEqual(row(A).secrets,{})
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
  const accepted={op:'analyze',id,selection,consent:true}
  assert.equal((await a.call({...accepted,consent:false})).body.error,'consent')
  assert.equal((await a.call({...accepted,selection:'[]'})).body.error,'consent')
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

test('工作区达到容量上限时保留历史、暂停排队，禁止新计费', async t=>{
  const {login,run,state,row}=fixture(t)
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
  assert.equal(row(A).secrets.tikhub,undefined)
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
