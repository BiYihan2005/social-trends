import test from 'node:test'
import assert from 'node:assert/strict'
import {collectOne} from '../cloud/providers.mjs'

const key = 'fixture-' + 'not-a-key'.repeat(2)
const note = 'f'.repeat(24), user = 'e'.repeat(24), post = '9'.repeat(19)
const x = {provider:'twittrapi',platform:'X',url:'https://x.com/i/status/'+post,task:'stats',account:'test_only'}
const live = {...x,provider:'xpoz'}
const red = {provider:'tikhub',platform:'小红书',url:'https://www.xiaohongshu.com/explore/'+note,task:'stats',userId:user}
const wx = {provider:'tikhub',platform:'公众号',url:'https://mp.weixin.qq.com/s/demo_fixture_article',task:'stats'}
const reply = data => new Response(typeof data === 'string' ? data : JSON.stringify(data))
async function run(job,data) {
  const calls=[]
  const result=await collectOne(job,key, async (url,options)=>{
    calls.push({url:new URL(url),...options})
    return reply(data)
  })
  assert.equal(calls.length,1)
  const req=calls[0]
  assert.equal(req.redirect,'manual')
  assert.equal(req.credentials,'omit')
  assert.equal(req.url.protocol,'https:')
  assert.equal(req.url.hostname,'api.'+job.provider+(job.provider==='tikhub'?'.io':job.provider==='xpoz'?'.ai':'.com'))
  if(job.provider==='twittrapi')assert.equal(req.headers['X-API-KEY'],key)
  else assert.equal(req.headers.Authorization,'Bearer '+key)
  for(const value of [req.url.href,req.body,JSON.stringify(result)]) assert.ok(!value?.includes(key))
  return {req,result}
}
const rejects=(job,raw,code)=>assert.rejects(collectOne(job,key,async()=>reply(raw)),{message:code})

test('小红书 · 普通互动保留 0，阅读独立查询，空结果不追请求',async()=>{
  const {req,result}=await run(red,{code:200,data:{data:{items:[{note_id:note,title:'虚构内容',
    interact_info:{liked_count:0,share_count:'4',collected_count:1},readNum:20,user:{nickname:'练习号'},
    publish_time:1700000000}]}}})
  assert.equal(req.url.pathname,'/api/v1/xiaohongshu/app_v2/get_note_detail')
  assert.equal(req.url.searchParams.get('note_id'),note)
  assert.deepEqual(result,{metrics:{likes:0,shares:4,saves:1},title:'虚构内容',account:'练习号',
    publishedAt:'2023-11-14T22:13:20.000Z'})
  const task={...red,task:'readings'}
  const reading=await run(task,{code:200,data:{noteId:note,readNum:'72'}})
  assert.equal(reading.req.url.pathname,'/api/v1/xiaohongshu/pgy/get_note_detail')
  assert.equal(reading.req.method,'POST')
  assert.deepEqual(JSON.parse(reading.req.body),{note_id:note})
  assert.deepEqual(reading.result,{metrics:{reads:72}})
  let calls=0
  await assert.rejects(collectOne(task,key,async()=>{calls++;return reply({code:200,data:{}})}),{message:'no_data'})
  assert.equal(calls,1)
})
test('小红书 · 仅取一级评论与指定官号粉丝',async()=>{
  const {req,result}=await run({...red,task:'comments'},{code:200,data:{note_id:note,comments:[
    {id:'first',content:'体验如何？',profile:'discard',replies:[{content:'ignore'}]},
    {id:'first',content:'体验如何？'}]}})
  assert.equal(req.url.searchParams.get('index'),'0')
  assert.deepEqual(result,{metrics:{},comments:[{id:'first',text:'体验如何？'}]})
  const followers=await run({...red,task:'followers'},{code:200,data:{user:{user_id:user,fans_count:'0'}}})
  assert.equal(followers.req.url.searchParams.get('user_id'),user)
  assert.deepEqual(followers.result,{metrics:{followers:0}})
  await rejects({...red,task:'followers'},{code:200,data:{user_id:note,fans_count:1}},'invalid_payload')
})
test('公众号 · 不可见项缺失，赞与在看分列，64 位评论编号保持原文',async()=>{
  const {req,result}=await run(wx,{code:200,data:{read_num:90,show_read:1,like_count:'0',old_like_count:4,
    comment_count:12,comment_enabled:false,collect_count:2,show_collect_gray:1,share_count:7,unavailable:['share_count']}})
  assert.equal(req.url.pathname,'/api/v1/wechat_mp/v2/fetch_article_stats')
  assert.deepEqual(JSON.parse(req.body),{url:wx.url,raw:true})
  assert.deepEqual(result.metrics,{reads:90,likes:0,wow:4})
  const query='https://mp.weixin.qq.com/s?__biz=demo%3D&idx=1&mid=2&sn=sample'
  const res=await run({...wx,url:query,task:'comments'},
    '{"code":200,"data":{"comments":[{"content_id":9999999999999999999,"content":"回复 12345678901234567890"}]}}')
  assert.deepEqual(res.result.comments,[{id:post,text:'回复 12345678901234567890'}])
  assert.equal(res.req.url.pathname,'/api/v1/wechat_mp/v2/fetch_article_comments')
  await rejects(wx,{code:200,data:{article_url:'other',read_num:9}},'invalid_payload')
})
test('X · TwittrAPI 浏览和 XPOZ 曝光独立，无法确认的发布时间留空',async()=>{
  const {req,result}=await run(x,{data:{tweetResult:{result:{rest_id:post,views:{count:'93'},
    legacy:{favorite_count:0,reply_count:4,retweet_count:2,quote_count:1,bookmark_count:3,
            created_at:'Tue Nov 14 22:13:20 +0000 2023',full_text:'发布演练'}}}}})
  assert.equal(req.url.pathname,'/simpletweet/'+post)
  assert.deepEqual(result,{metrics:{views:93,likes:0,comments:4,reposts:2,quotes:1,bookmarks:3},
    publishedAt:'2023-11-14T22:13:20.000Z',title:'发布演练'})
  const api=await run(live,{results:[{id:post,impressionCount:72,authorUsername:'fixture',createdAt:'2023-11-14'}]})
  assert.equal(api.req.url.pathname,'/api/data/twitter/posts/'+post+'/live')
  assert.deepEqual(api.result,{metrics:{impressions:72},account:'fixture'})
})
test('X · 首屏直接回复排除私密、删除及楼中楼，粉丝与用户名绑定',async()=>{
  for(const job of [x,live]){
    const tw=job.provider==='twittrapi'
    const comments=[{id:'11',text:'有试用吗',replyTo:{tweetId:post},replyToTweetId:post},
      {id:'12',text:'无关',replyTo:{tweetId:'11'},replyToTweetId:'11'},
      {id:'13',text:'删除',replyTo:{tweetId:post},replyToTweetId:post,deleted:true}]
    const {result}=await run({...job,task:'comments'},tw?{data:comments}:{results:comments})
    assert.deepEqual(result.comments,[{id:'11',text:'有试用吗'}])
    const fans=await run({...job,task:'followers'},tw?
      {data:{user:{result:{legacy:{screen_name:'Test_Only',followers_count:2}}}}}:
      {results:[{username:'Test_Only',followersCount:2}]})
    assert.deepEqual(fans.result,{metrics:{followers:2}})
  }
  await rejects({...live,task:'followers'},{results:[{username:'Test_Only',protected:true,followersCount:2}]},'not_found')
  await rejects({...live,task:'followers'},{results:[{username:'wrong',followersCount:2}]},'invalid_payload')
})
test('任务和密钥校验先于网络派发',async()=>{
  let calls=0
  const http=async()=>{calls++;return reply({})}
  for(const job of [{...red,provider:'xpoz'}, {...red,url:red.url+'?token=fake'}, {...wx,url:wx.url+'#fragment'},
    {...wx,task:'followers'}, {...x,task:'readings'}, {...x,url:'https://invalid.example/other'},
    {...x,account:'other/../../path',task:'followers'}, {...red,task:'followers',userId:'a'},
    {...x,provider:'constructor'}, {...x,task:'__proto__'}]){
    await assert.rejects(collectOne(job,key,http),{message:'bad_id'})
  }
  await assert.rejects(collectOne(wx,'bad\nheader',http),{message:'missing_credential'})
  assert.equal(calls,0)
})
test('认证、限流、重定向、超大响应、密钥和错误正文不会透传',async()=>{
  for(const [code,message] of [[401,'denied'],[402,'denied'],[429,'rate_limit'],[404,'not_found'],[503,'unavailable'],[302,'rejected']]){
    await assert.rejects(collectOne(red,key,async()=>new Response(key,{status:code})),{message})
  }
  await rejects(wx,{code:429,data:null},'rate_limit')
  await rejects(wx,{code:200,data:{read_num:1,raw:key}},'rejected')
  await rejects(wx,JSON.stringify({code:200,data:{read_num:1,raw:key}}).replace('fixture','\\u0066ixture'),'rejected')
  await rejects(wx,'x'.repeat(4*1024*1024+1),'rejected')
  await assert.rejects(collectOne(x,key,async()=>{throw Error(key)}),{message:'transport'})
  await rejects(wx,'{ "oops"','invalid_payload')
})
test('异常数量、重复编号冲突与来源不匹配时整次拒绝',async()=>{
  await rejects(red,{code:200,data:{note_id:note,liked_count:1,interact_info:{likeCount:2}}},'invalid_payload')
  await rejects({...red,task:'comments'},{code:200,data:{comments:[{id:'same',content:'甲'},{id:'same',content:'乙'}]}},'invalid_payload')
  await rejects(live,{results:[{id:'3',likeCount:3}]},'invalid_payload')
  for(const bad of [true,-1,1.5,'9007199254740992','1万']){
    await rejects(wx,{code:200,data:{read_num:bad}},'invalid_payload')
  }
})
test('发布日期无效时保持缺失，私密作者不写入结果',async()=>{
  for(const createdAt of ['2025-02-29T13:00:00Z','2024-03-01T12:00:00','2024-03-01T24:00:00Z']){
    const {result}=await run(live,{results:[{id:post,likeCount:0,createdAt}]})
    assert.deepEqual(result,{metrics:{likes:0}})
  }
  await rejects(x,{data:{tweetResult:{result:{rest_id:post,legacy:{favorite_count:1},
    core:{user_results:{result:{privacy:{protected:true}}}}}}}},'not_found')
})
test('超时覆盖响应体读取，向底层传输发出中止信号',async t=>{
  let signal
  const set=t.mock.method(globalThis,'setTimeout',fn=>{queueMicrotask(fn);return 1})
  try {
    await assert.rejects(collectOne(red,key,async(_url, init)=>{
      signal=init.signal
      return new Response(new ReadableStream())
    }),{message:'transport'})
    assert.equal(set.mock.calls[0].arguments[1],20_000)
    assert.equal(signal.aborted,true)
  } finally {
    set.mock.restore()
  }
})
