import assert from 'node:assert/strict'
import test from 'node:test'
import { campaign, cohort, delta, efficiency, feedback, register, series, summary } from '../dist/core.mjs'
import { makeDemo, tick } from '../dist/mock.mjs'
import { commentCSV, report } from '../dist/report.mjs'

const start = Date.UTC(2024, 1, 29)
const hour = 3600000
const at = h => start + hour * h
const fixture = overrides => campaign({
  name: '离线测试', start, end: at(48), launch: start, finish: at(24), platforms: ['X'],
  intervalMinutes:60, target: 100, weights: { likes: 1, comments: 3 }, ...overrides
})
function add(c, name, props = {}) {
  return register(c, {
    platform: 'X', title: name, account: '@demo', kind: 'paid', cost: 100,
    url: 'https://social.example/posts/' + name, ...props
  }, start)
}
const observation = (h, values) => ({ t: at(h), source: 'csv', ...values })

test('模拟活动可完整复盘、故障后可重试，导出不改变活动', () => {
  const c = makeDemo()
  const snapshot = structuredClone(c)
  const text = report(c), csv = commentCSV(c)
  assert.match(text, /Demo Data · 模拟数据/)
  assert.match(text, /模拟调用.*未消耗第三方额度/)
  assert.match(text, /UTC，比北京时间早 8 小时/)
  assert.match(text, /最高 100 分/)
  assert.doesNotMatch(text, /快照|正权重|入样|计分字段|取交集|min\(1,/)
  assert.match(csv, /T\d{2}:\d{2}:\d{2}\.\d{3}Z/)
  for (const platform of c.platforms) assert.ok(text.includes('### ' + platform))
  for (const section of ['历史趋势', '同平台评分榜', '账号粉丝变化', '传播成本效率', '数据缺口与下一步', '复盘备注']) {
    assert.ok(text.includes(section))
  }
  assert.equal(csv.split('\r\n').filter(Boolean).length, c.posts.reduce((n, p) => n + p.feedback.length, 1))
  assert.match(csv, /"Demo Data"/)
  assert.deepEqual(c, snapshot)
  tick(c, 'fail')
  assert.match(report(c), /模拟查询过于频繁.*HTTP 429/)
  tick(c, 'retry')
  assert.doesNotMatch(report(c), /模拟查询过于频繁.*HTTP 429/)
})

test('平台、类别、时间和成本分母一致，历史只保留每帖每段最后一笔', () => {
  const c = fixture({ platforms: ['X', '公众号'] })
  const old = add(c, 'old')
  old.samples = [observation(1, { likes: 400, comments: 400 })]
  const current = add(c, 'new')
  current.samples = [
    observation(2, { likes: 2, comments: 0 }),
    observation(2.25, { likes: 5, comments: 1 })
  ]
  const incomplete = add(c, 'missing', { kind: 'organic', cost: null })
  incomplete.samples = [observation(2.5, { likes: 0 })]
  const other = add(c, 'other', { platform: '公众号' })
  other.samples = [observation(1, { likes: 301, reads: 600, comments: 4 })]
  const text = report(c)
  const x = text.split('### X\n')[1].split('### 公众号')[0]
  assert.match(x, /该平台合计 \| 5 \(2\/3\) \| 1 \(1\/3\)/)
  assert.match(x, /付费合作 \| 5 \(1\/2\) \| 1 \(1\/2\)/)
  assert.match(x, /自然传播 \| 0 \(1\/1\) \| — \(0\/1\)/)
  assert.match(x, /2024-02-29 01:00:00 \| 400 \(1\/3\)/)
  assert.match(x, /2024-02-29 02:00:00 \| 5 \(2\/3\)/)
  assert.match(x, /1 \| P02 new \| @demo \| 8 \|/)
  assert.doesNotMatch(x, /other|301|P01 old|P03 missing/)
  assert.match(text, /X \| 点赞 \| 1\/2 \| ¥100 \| 5 \| ¥20/)
  assert.match(text, /公众号 \| 阅读量 \| 1\/1 \| ¥100 \| 600/)
  assert.match(text, /点赞 × 1 \+ 评论 × 3/)
})

test('可调权重及同分并列，零权重和缺字段不误报成绩', () => {
  const c = fixture()
  for (const name of ['a', 'b']) add(c, name).samples = [observation(1, { likes: 20 })]
  assert.match(report(c), /没有帖子集齐评分所需的数据/)
  c.weights.comments = 0
  assert.match(report(c), /P01、P02（20 分）/)
  c.weights.likes = 0
  assert.match(report(c), /所有权重均为零/)
})

test('商业 ROI 须有归因、成本和确认，零增量毛利与缺失分别处理', () => {
  const c = fixture({ profit: 150, extra: 20 })
  const p = add(c, 'paid')
  p.samples = [observation(1, { likes: 0 })]
  assert.match(report(c), /商业 ROI 暂不计算/)
  assert.match(report(c), /X \| 点赞 \| 1\/1 \| ¥100 \| 0 \| —/)
  c.confirmed = true
  assert.match(report(c), /商业 ROI 25%/)
  c.profit = 0
  assert.match(report(c), /商业 ROI -100%/)
  c.profit = null
  assert.match(report(c), /还没填活动带来的新增毛利/)
  c.profit = 150
  p.cost = null
  assert.match(report(c), /商业 ROI 暂不计算，部分费用未知/)
})

test('评论样本与累计计数分离，反馈与人工复核状态可核查', () => {
  const c = fixture({ note: '根据反馈准备说明文档。' })
  const p = add(c, 'notes')
  p.samples = [observation(1, { comments: 380 })]
  feedback(p, '导出失败，怎么恢复？', at(1), 'first')
  feedback(p, '请问收费吗？', at(2), 'second')
  p.feedback[0].done = true
  p.feedback[0].reviewed = true
  const text = report(c)
  assert.match(text, /共收录 2 条评论样本，已人工复核 1 条，待回复 1 条/)
  assert.match(text, /使用咨询 2/)
  assert.match(text, /已处理 \| P01 .*导出失败，怎么恢复？/)
  assert.match(text, /待回复 \| P01 .*请问收费吗？/)
  assert.match(text, /根据反馈准备说明文档。/)
  assert.match(commentCSV(c), /"已处理","是"/)
})

test('复盘防止 HTML、表格、Markdown 注入和原始错误泄漏，CSV 防止公式执行', () => {
  const marker = 'test-marker-only'
  const c = fixture({ name: '=1+1', note: '## title\n<img>![' + 'bad](https://social.example/p) | `x`' })
  c.log.push({ at: start, action: '登记', detail: marker })
  c.extraField = marker
  const p = add(c, 'file', { title: '<script>**bad**</script>', deal: 'a|b' })
  p.error = marker
  feedback(p, '=2+2', at(1))
  feedback(p, 'Authorization: Bearer ' + marker, at(2))
  const text = report(c), csv = commentCSV(c)
  assert.doesNotMatch(text, /<script>|<img>|!\[|\*\*bad\*\*|a\|b|\n## title/)
  assert.ok(!text.includes(marker) && !csv.includes(marker))
  assert.match(text, /&lt;script&gt;/)
  assert.match(csv, /"'=1\+1"/)
  assert.match(csv, /"'=2\+2"/)
  assert.match(csv, /"'@demo"/)
})

test('空活动与本地采集状态均不虚构 API 调用或商业结果', () => {
  const c = fixture()
  assert.match(report(c), /该平台尚未登记帖子/)
  assert.match(report(c), /CSV 模式不发起 API 请求/)
  assert.match(report(c), /未收录评论正文/)
  const local = report(fixture({ source: 'api', platforms: ['Mastodon'] }))
  assert.match(local, /请在电脑助手中查看/)
  assert.doesNotMatch(local, /模拟调用|Demo Data|NaN|undefined|Infinity/)
})

test('延迟阅读按查询时刻归档，不挤入最新一期、成本分母或新增', () => {
  const c = fixture({platforms:['小红书']})
  const p = add(c, 'delayed', {platform:'小红书'})
  p.samples = [
    observation(1, {readAt:at(.75), reads:100, likes:10}),
    observation(2, {readAt:at(1.75), reads:150, likes:20})
  ]
  const before = structuredClone(c)
  const now = cohort(c,[p])
  assert.equal(summary(now,'reads').n,null)
  assert.equal(summary(now,'likes').n,20)
  assert.equal(efficiency(c,'小红书','reads').count,0)
  assert.equal(delta(p,1,'reads',c),null)
  assert.deepEqual(series(c,[p],'reads').map(v=>v.n),[100,150,null])
  assert.deepEqual(series(c,[p],'reads','delta').map(v=>v.n),[null,50,null])
  const text = report(c)
  assert.match(text,/这个时段没有查到阅读量/)
  assert.match(text,/该平台合计 \| — \(0\/1\) \| 20 \(1\/1\)/)
  assert.match(text,/ 00:00:00 \| 100 \(1\/1\) \| — \(0\/1\)/)
  assert.match(text,/ 01:00:00 \| 150 \(1\/1\) \| 10 \(1\/1\)/)
  assert.match(text,/ 02:00:00 \| — \(0\/1\) \| 20 \(1\/1\)/)
  assert.doesNotMatch(text,/小红书 \| 阅读量 \| 1\/1/)
  assert.deepEqual(c,before)
  p.samples = [observation(2,{reads:150,readAt:at(1.75)})]
  const delayedOnly = report(c)
  assert.match(delayedOnly,/最近一个时段没有可用的数据/)
  assert.match(delayedOnly,/ 01:00:00 \| 150 \(1\/1\)/)
  assert.doesNotMatch(delayedOnly,/小红书 \| 阅读量 \| 1\/1/)
})

test('同一期两路观测独立取最新，重复回传不替换较新的阅读数', () => {
  const c = fixture({platforms:['小红书']})
  const p = add(c, 'paired', {platform:'小红书'})
  p.samples = [
    observation(.5, {reads:80, likes:5}),
    observation(1.5, {reads:160, readAt:at(1.4)}),
    observation(1.7, {reads:80, readAt:at(.5), likes:20}),
    observation(1.8, {likes:27})
  ]
  const current = cohort(c,[p])
  assert.deepEqual(summary(current,'reads'),{n:160,count:1,from:at(1.4),to:at(1.4)})
  assert.equal(summary(current,'likes').n,27)
  assert.deepEqual(series(c,[p],'reads','delta').map(v=>v.n),[null,80])
  assert.equal(efficiency(c,'小红书','reads').value,160)
  assert.match(report(c),/本时段的阅读量查询时间为 2024-02-29 01:24:00/)
  p.samples.push(observation(1.9,{reads:180,readAt:at(1.4)}))
  assert.equal(summary(cohort(c,[p]),'reads').n,null)
  assert.equal(series(c,[p],'reads','delta').at(-1).n,null)
})

test('阅读差分以查询间隔和来源为准，不能借互动时刻填补超期读数', () => {
  const c = fixture({platforms:['小红书']})
  const p = add(c,'irregular',{platform:'小红书'})
  p.samples = [
    observation(.9,{readAt:at(.1),reads:10}),
    observation(1.9,{readAt:at(1.8),reads:20}),
    observation(2.9,{readAt:at(2.8),source:'other',reads:30})
  ]
  assert.equal(delta(p,1,'reads',c),null)
  assert.deepEqual(series(c,[p],'reads','delta').map(v=>v.n),[null,null,null])
})

test('平台专属复盘只配对齐全的指标和符合身份、时间的官号观测', () => {
  const c = fixture({platforms:['X','公众号'],windowHours:2})
  const x = add(c,'x',{kind:'official',account:'Fiction',published:at(1)})
  x.samples = [observation(.5,{followers:10}),observation(1,{followers:50}),
    observation(2,{followers:56}),observation(4,{followers:80,reposts:5,quotes:2})]
  add(c,'missing-quote').samples = [observation(4,{reposts:1000})]
  add(c,'post-a',{platform:'公众号',account:'练习号'}).samples =
    [observation(1,{reads:1000,shares:5,wow:4,saves:3})]
  add(c,'post-b',{platform:'公众号',account:'练习号'}).samples =
    [observation(1,{reads:250,shares:5})]
  add(c,'post-c',{platform:'公众号',account:'练习号'}).samples =
    [observation(1,{reads:500,shares:null})]
  const text = report(c)
  assert.match(text,/转发加引用合计 7，覆盖 1\/2/)
  assert.match(text,/Fiction \| .* \| 50 \| 56 \| 6 \|/)
  assert.match(text,/练习号 \| 2 \| 1,250 \| 10 \| 8 \|/)
  assert.match(text,/单帖跟踪.*2 小时/)
})
