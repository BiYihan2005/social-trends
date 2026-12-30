import test from 'node:test'
import assert from 'node:assert/strict'
import {makeDemo} from '../dist/mock.mjs'
import {save, unlock, erase, saved} from '../dist/vault.mjs'
import {register, campaign, plan} from '../dist/core.mjs'
import {looksSensitive, parse} from '../dist/csv.mjs'
import {renderMonitor} from '../dist/monitor.mjs'
import {overview,postView,discussion,effects,tasks,reportView,postDetails} from '../dist/views.mjs'
import {configFields,fieldsPost} from '../dist/forms.mjs'

test('同浏览器加密保存、解锁、冲突保护及删除',async()=>{
  const items=new Map()
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k)
  }})
  const password=crypto.randomUUID()
  const projects=[campaign({name:'私有虚构样本',source:'csv'})]
  const v1=await save(password,projects,null)
  assert.equal(v1,saved())
  assert.ok(!saved().includes('私有虚构样本')&&!saved().includes(password))
  await assert.rejects(unlock(crypto.randomUUID(),v1))
  assert.deepEqual(await unlock(password,v1),projects)
  const v2=await save(password,projects,v1)
  assert.notEqual(v2,v1)
  await assert.rejects(save(password,projects,v1))
  await erase(password,v2)
  assert.equal(saved(),null)
})

test('表单及各视图转义外部内容',()=>{
  const c=makeDemo()
  const payload='"><img src=x onerror=alert(1)>'
  const p=c.posts[0]
  c.name=c.note=c.brief=p.title=p.account=p.feedback[0].text=payload
  p.feedback[0].topics=[payload]
  const views=[overview,postView,discussion,effects,tasks,reportView]
  const s={platform:'小红书',rank:'likes',kind:'all',topic:'全部',tone:'全部',mode:'delta'}
  const markup=views.map((v,tab)=>renderMonitor(c,{...s,page:'home'},[c])+v(c,s)).join('')+postDetails(c,s,p)+configFields(c,false)+fieldsPost(c,s.platform,p)
  assert.equal(markup.includes(payload),false)
  assert.equal(markup.includes('<img src=x'),false)
  assert.match(markup,/&lt;img/)
})
test('禁止常见凭据进入自由文本和 CSV 文件',()=>{
  const pattern='Bearer '+crypto.randomUUID()
  assert.ok(looksSensitive(pattern))
  assert.throws(()=>parse('platform,url,collectedAt,comment\nX,https://fake.example/p,2026-01-01T00:00Z,'+pattern))
})
test('本地同一数字帖号不能靠不同用户名重复登记',()=>{
  const c=campaign({source:'api',platforms:['Mastodon']})
  const input=name=>({platform:'Mastodon',url:'https://mastodon.social/@'+name+'/'+'9'.repeat(20)})
  register(c,input('example_only'))
  assert.throws(()=>register(c,input('example_other')))
  assert.equal(plan(c).posts.length,1)
})
test('所有平台可渲染全部视图且 UI 与输入可见字段隔离',()=>{
  const c=makeDemo()
  c.ignoredPrivateField='example-not-for-output'
  for(const platform of c.platforms){
    const s={platform,rank:'likes',kind:'all',topic:'全部',tone:'全部'}
    for(const render of [overview,postView,discussion,effects,tasks,reportView]){
      const html=renderMonitor(c,{...s,page:'home'},[c])+render(c,s)
      assert.doesNotMatch(html,/undefined|NaN|example-not-for-output/)
      assert.match(html,/Demo Data/)
    }
  }
})

test('本地计划创建兼容浏览器省略禁用输入项',async()=>{
  const {readCampaign}=await import('../dist/forms.mjs')
  const fd=new FormData()
  for(const k of ['brand','topic','product','official','brief','keywords','budget','profit'])fd.set(k,'')
  for(const [k,v] of Object.entries({source:'api',name:'离线测试',start:'2026-01-01T01:00',end:'2026-01-03T01:00',
    launch:'2026-01-01T01:00',finish:'2026-01-03T01:00',intervalMinutes:30,maxCalls:24}))fd.set(k,v)
  assert.throws(()=>readCampaign(campaign(),fd,true),/勾选至少一个要跟踪的平台/)
  for(const name of ['小红书','公众号','X'])fd.append('apiPlatform',name)
  fd.set('apiCap','24');fd.set('vendor','xpoz');fd.append('features','comments')
  const c=readCampaign(campaign(),fd,true)
  assert.equal(c.source,'api')
  assert.deepEqual(c.platforms,['小红书','公众号','X'])
  assert.equal(c.maxCalls,24);assert.equal(c.xProvider,'xpoz');assert.deepEqual(c.features,['comments'])
})

test('拒绝误贴到表单和评论的裸凭据，保留合法的评论标识符',()=>{
  const id=crypto.randomUUID()
  const header='platform,url,collectedAt,commentId,comment\nX,https://post.example/check,2026-01-01T00:00Z,'+id+','
  for(const input of [id,('Example7'.repeat(7)+'=='),'前缀 '+('Example8'.repeat(9))+' 备注']){
    assert.equal(looksSensitive(input),true)
    assert.throws(()=>parse(header+input),/授权信息/)
  }
  assert.equal(parse(header+'测试评论')[0].commentId,id)
})
