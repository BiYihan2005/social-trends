import assert from 'node:assert/strict'
import test from 'node:test'
import {campaign,register} from '../dist/core.mjs'
import {makeDemo,tick} from '../dist/mock.mjs'
import {signals,spikes,promo} from '../dist/signals.mjs'
import {signalBoard,signalBanner,mentionBox,addMention,promoTable} from '../dist/alerts.mjs'
import {parseCounts} from '../dist/csv.mjs'
import {mergeCounts,around,launchDay,conversionPage,conversionBox} from '../dist/conversion.mjs'
import {report} from '../dist/report.mjs'

const start=Date.UTC(2026,8,16),step=600000,hour=3600000
// Build a post from per-interval increments: [reads, likes].
function fixture(rows,props={}){
  const c=campaign({name:'提醒测试',start,end:start+48*hour,launch:start,finish:start+48*hour,platforms:['公众号','X','小红书'],intervalMinutes:10})
  const p=register(c,{platform:'公众号',title:'测试文章',account:'测试号',url:'https://social.example/p/1',kind:'paid',published:start,...props},start)
  let reads=0,likes=0
  p.samples=[{t:start,source:'csv',reads,likes},...rows.map(([r,l],i)=>({t:start+(i+1)*step,source:'csv',reads:r==null?null:reads+=r,likes:likes+=l}))]
  return {c,p}
}
const calm=n=>Array.from({length:n},()=>[100,10])

test('阅读突增而互动没跟上时提示疑似刷量',()=>{
  const {c,p}=fixture([...calm(8),[5000,12],...calm(3)])
  const [s]=signals(c)
  assert.equal(s.kind,'fake');assert.equal(s.level,'alert');assert.equal(s.at,start+9*step)
  assert.match(s.text,/10 分钟多了 5,000 次阅读/)
  assert.match(signalBoard(c),/疑似刷量/);assert.match(signalBanner(c,p),/怎么处理/)
  c.checked={[s.id]:true}
  assert.equal(signals(c)[0].done,true)
})
test('互动一起涨算自然爆发，互动缺失时不判断为刷量',()=>{
  assert.deepEqual(spikes(...Object.values(fixture([...calm(8),[5000,480]]))).map(x=>x.kind),['burst'])
  const {c,p}=fixture([...calm(8),[5000,12]])
  p.samples.forEach(s=>{s.likes=null})
  assert.deepEqual(spikes(c,p).map(x=>x.kind),['jump'])
})
test('历史太短、数据有缺口或正在投流时不报突增',()=>{
  assert.equal(signals(fixture([...calm(3),[5000,12]]).c).length,0)
  assert.equal(signals(fixture([...calm(8),[null,10],[5000,12]]).c).length,0)
  const {c,p}=fixture([...calm(8),[5000,12]],{boost:100,boostFrom:start+7*step,boostTo:start+10*step})
  assert.equal(spikes(c,p).length,0)
})
test('投流检查区分正常、没起量、互动没跟上和数据不够',()=>{
  const state=rows=>{const {c,p}=fixture([...calm(6),...rows],{boost:100,boostFrom:start+6*step,boostTo:start+10*step});return promo(c,p).state}
  const four=row=>Array.from({length:4},()=>row)
  assert.equal(state(four([300,30])),'ok')
  assert.equal(state(four([105,10])),'flat')
  assert.equal(state(four([130,13])),'weak')
  assert.equal(state(four([400,4])),'hollow')
  assert.equal(state([[300,30]]),'short')
  const {c,p}=fixture(calm(6),{boost:100})
  assert.equal(promo(c,p).state,'pending')
  assert.match(promoTable(c,'公众号'),/缺投流时段/)
})
test('大 V 动态按粉丝数提醒，校验输入并转义',()=>{
  const {c,p}=fixture(calm(8),{platform:'X'})
  c.now=start+3*hour
  const form=o=>new Map(Object.entries({account:'@big',followers:'200000',kind:'引用',tone:'正向',t:'2026-09-16T09:00',text:'<img src=x onerror=1>',...o}))
  addMention(c,p,form())
  addMention(c,p,form({account:'@small',followers:'500'}))
  assert.deepEqual(signals(c).map(x=>x.kind),['praise'])
  for(const html of [signalBoard(c),mentionBox(c,p)]){assert.doesNotMatch(html,/<img/);assert.match(html,/&lt;img/)}
  for(const bad of [{},{followers:''},{followers:'-1'},{tone:'x'},{t:'2030-01-01T00:00'},{text:' '}])assert.throws(()=>addMention(c,p,form(bad)))
})
test('转化数据表格按北京时间读取，拒绝错误内容',()=>{
  const head='\ufeff时间（北京时间）,新增数量\r\n'
  assert.deepEqual(parseCounts(head+'2026-09-16 09:00,5\r\n2026-09-16 08:00,0\r\n'),[{t:start,n:0},{t:start+hour,n:5}])
  assert.equal(parseCounts(head+'2026-09-16,5\r\n2026-09-17,6\r\n')[0].t,start-8*hour)
  for(const body of ['','2026-09-16 08:00,1\r\n','2026-09-16 08:00,-1\r\n2026-09-16 09:00,1','2026-09-16 08:00,1\r\n2026-09-16 08:00,2','昨天,1\r\n今天,2'])
    assert.throws(()=>parseCounts(head+body),undefined,body)
  assert.throws(()=>parseCounts('时间,数量\r\n2026-09-16 08:00,1'))
})
test('转化数据只比较完整时段，重复导入会更新',()=>{
  const points=Array.from({length:48},(_,i)=>({t:start+(i-24)*hour,n:i<24?2:6}))
  assert.deepEqual(around(points,start),{before:2,after:6,dayAgo:2})
  assert.equal(around(points,start+23*hour).after,null)
  assert.deepEqual(launchDay(points,start),{hours:24,now:144,was:48})
  const {c}=fixture(calm(2))
  assert.equal(conversionPage(c).includes('还没有数据'),true)
  mergeCounts(c,'<b>注册量',points)
  assert.match(mergeCounts(c,'<b>注册量',[{t:start,n:9}]),/更新 1 条/)
  assert.match(conversionPage(c),/&lt;b&gt;注册量/);assert.doesNotMatch(conversionBox(c),/&amp;lt;/)
})
test('demo 示例好坏两面都有，报告写明异常，导入的数据不会被模拟刷新覆盖',()=>{
  const c=makeDemo(),kinds=signals(c).map(x=>x.kind).sort()
  assert.deepEqual(kinds,['burst','criticism','fake','praise','promoBad','promoGood'])
  const text=report(c)
  for(const part of ['## 异常与亮点','疑似刷量','## 转化数据 · API 申请量','结算前请先向博主核实'])assert.ok(text.includes(part),part)
  mergeCounts(c,'注册量',[{t:start,n:1},{t:start+hour,n:2}])
  const saved=structuredClone(c.conversion)
  tick(c);assert.deepEqual(c.conversion,saved)
  delete c.conversion
  assert.doesNotMatch(report(c),/## 转化数据/)
})
test('点图上的编号能看到对应事件，文字经过转义',()=>{
  const c=makeDemo(),fake=signals(c).find(x=>x.kind==='fake')
  assert.match(conversionPage(c),/点图上的数字/)
  const html=conversionPage(c,{moment:fake.id}),detail=html.slice(html.indexOf('cv-detail'),html.indexOf('eventtable'))
  assert.match(detail,/6 · 疑似刷量/);assert.match(detail,/9,168 次阅读/);assert.match(detail,/前 3 小时平均/);assert.match(detail,/上一件/);assert.match(detail,/下一件/)
  assert.equal(html.match(/aria-expanded="true"/g).length,1)
  fake.p.title='<img src=x>'
  assert.doesNotMatch(conversionPage(c,{moment:fake.id}),/<img/)
  assert.match(conversionPage(c,{moment:'已经不存在'}),/点图上的数字/)
})
