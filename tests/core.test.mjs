import test from 'node:test'
import assert from 'node:assert/strict'
import {
  campaign, change, classify, cohort, costs, csvExport, delta, efficiency, fans,
  feedback, importRows, iso, latest, observations, plan, ranking, register,
  score, series, status, summary, validate, windowStart
} from '../dist/core.mjs'
import { encode, parse } from '../dist/csv.mjs'
import { makeDemo, tick } from '../dist/mock.mjs'

const hour = 3600000
const start = Date.UTC(2024, 0, 15, 10, 15)
const at = hours => start + hours * hour
const path = slug => 'https://demo.example/post/' + slug
const apiUrl = 'https://' + 'mastodon.social' + '/@demo_example/' + '9'.repeat(20)
function create(options = {}) {
  return validate(campaign({
    name: '独立练习', platforms: ['X'], launch: at(-1), finish: at(6),
    start, end: at(8), now: start, intervalMinutes: 60, ...options
  }))
}
const mock = options => create({ source: 'mock', ...options })
const add = (c, slug, data = {}, registered = start) =>
  register(c, { platform: 'X', url: path(slug), ...data }, registered)
const observed = (h, data) => ({ t: at(h), source: 'csv', ...data })
const row = (h, data) => ({ platform: 'X', url: path('sample'), collectedAt: iso(at(h)), ...data })
function fromFile(c, ...rows) {
  const keys = [...new Set(rows.flatMap(Object.keys))]
  const csv = encode([keys, ...rows.map(r => keys.map(k => r[k]))])
  return importRows(c, parse(csv)).c
}

test('同一帖子可属于两个活动，暂停、模拟采集、费用、评论和权重互不污染', () => {
  const a = mock(), b = mock()
  const first = add(a, 'shared'), second = add(b, 'shared')
  assert.notEqual(a.id, b.id)
  assert.equal(first.url, second.url)
  const before = structuredClone(b)
  tick(a)
  a.weights.likes = 7
  first.cost = 234
  feedback(first, '在哪里查看？', at(1))
  change(a, 'paused')
  assert.deepEqual(b, before)
  assert.equal(status(a), 'paused')
  assert.equal(status(b), 'active')
})

test('活动编辑要求有效时间、平台和调用预算，已有快照不能被移出监测窗口', () => {
  for (const bad of [{ name: ' ' }, { platforms: [] }, { end: start }, { finish: at(-2) },
    { intervalMinutes: 4 }, { intervalMinutes: 5.5 }, { maxCalls: 0 }, { maxCalls: 1.5 }]) {
    assert.throws(() => create(bad))
  }
  const c = fromFile(create(), row(1, { likes: 0 }))
  assert.throws(() => validate({ ...c, start: at(2) }))
  assert.throws(() => validate({ ...c, platforms: ['微博'] }))
  assert.equal(validate({ ...c, name: '修改后的主题', start: at(1) }).posts.length, 1)
})

test('登记永久链接去重，重复或平台未经选择时不新增帖子', () => {
  const c = create()
  const first = add(c, 'a/?utm_campaign=one')
  assert.equal(first.kind, 'unknown')
  assert.equal(first.cost, null)
  assert.throws(() => add(c, 'a#comments'))
  assert.throws(() => add(c, 'b', { platform: '微博' }))
  assert.deepEqual(c.posts.map(p => p.url), [path('a')])
})

test('按监测开始、登记和发布时间三者中最晚者启采，不补造此前的观测', () => {
  const c = mock({ now: at(-5) })
  const prior = add(c, 'prior', { published: at(-2) }, at(-1))
  const late = add(c, 'late', { published: at(-1) }, at(1))
  const future = add(c, 'future', { published: at(2) })
  assert.equal(status(c), 'waiting')
  assert.equal(windowStart(c, prior), start)
  tick(c)
  assert.equal(latest(prior).t, start)
  assert.equal(late.samples.length, 0)
  assert.equal(future.samples.length, 0)
  tick(c)
  assert.equal(late.samples[0].t, at(1))
  assert.equal(future.samples.length, 0)
  tick(c)
  assert.equal(future.samples[0].t, at(2))
})

test('暂停不增加模拟调用或采样，恢复后继续，主动结束不可重启', () => {
  const c = mock()
  add(c, 'one')
  tick(c)
  change(c, 'paused')
  const paused = structuredClone(c)
  for (const mode of ['normal', 'fail', 'retry']) assert.throws(() => tick(c, mode))
  assert.deepEqual(c, paused)
  change(c, 'active')
  tick(c)
  assert.equal(c.calls, 2)
  assert.equal(c.posts[0].samples.length, 2)
  change(c, 'ended')
  assert.equal(status(c), 'ended')
  assert.throws(() => change(c, 'active'))
  assert.throws(() => tick(c))
})

test('窗口到期停止调用，无法整除采样周期时也不越过结束时间', () => {
  for (const end of [at(2), at(2.5)]) {
    const c = mock({ end })
    const p = add(c, 'end')
    tick(c)
    tick(c)
    if (status(c) !== 'ended') tick(c)
    assert.equal(status(c), 'ended')
    assert.equal(c.calls, 2)
    assert.deepEqual(p.samples.map(s => s.t), [at(1), at(2)])
    assert.throws(() => tick(c))
  }
})

test('一个帖子限流不污染另一帖，手动重试只补失败项且不前移模拟时钟', () => {
  const c = mock()
  const a = add(c, 'a'), b = add(c, 'b')
  tick(c)
  const previous = structuredClone(latest(a))
  tick(c, 'fail')
  assert.match(a.error, /429/)
  assert.deepEqual(latest(a), previous)
  assert.equal(latest(b).t, at(2))
  assert.equal(c.calls, 4)
  tick(c, 'retry')
  assert.equal(c.now, at(2))
  assert.equal(c.calls, 5)
  assert.equal(latest(a).t, at(2))
  assert.equal(a.error, '')
  assert.equal(a.retryAt, null)
  assert.equal(b.samples.length, 2)
})

test('连续限流增加等待时长，自动刷新避开冷却中的任务', () => {
  const c = mock(), p = add(c, 'cooldown')
  tick(c, 'fail')
  const firstDelay = p.retryAt - c.now
  tick(c, 'fail')
  assert.ok(p.retryAt - c.now > firstDelay)
  tick(c)
  assert.equal(c.calls, 2)
  assert.equal(p.samples.length, 0)
  tick(c)
  assert.equal(c.calls, 3)
  assert.equal(p.samples.length, 1)
  assert.equal(p.error, '')
})

test('模拟额度按尝试计次，批次中途触顶也不超额，扩容后可补失败项', () => {
  const c = mock({ maxCalls: 1 })
  add(c, 'a')
  add(c, 'b')
  tick(c, 'fail')
  assert.equal(c.calls, 1)
  assert.ok(c.posts.every(p => !p.samples.length))
  assert.throws(() => tick(c, 'retry'))
  assert.equal(c.calls, 1)
  c.maxCalls = 2
  tick(c, 'retry')
  assert.equal(c.calls, 2)
  assert.equal(c.posts.flatMap(p => p.samples).length, 1)
})

test('示例可独立重置，各平台使用独立指标，模拟刷新不生成不支持的字段', () => {
  const a = makeDemo(), before = csvExport(a)
  tick(a)
  const reset = makeDemo()
  assert.notEqual(csvExport(a), before)
  assert.equal(csvExport(reset), before)
  assert.ok(reset.posts.some(p => p.feedback.length))
  assert.ok(reset.posts.every(p => new URL(p.url).hostname.endsWith('.example')))
  const x = latest(reset.posts.find(p => p.platform === 'X'))
  const wechat = latest(reset.posts.find(p => p.platform === '公众号'))
  assert.ok(x.impressions > 0 && x.views == null && x.reads == null)
  assert.ok(wechat.reads > 0 && wechat.impressions == null && wechat.views == null)
  assert.match(before, /"Demo Data"/)
})

test('CSV 乱序、同一时刻补列、重复回导与零值保留按同一链接归并', () => {
  const records = [
    row(2, { likes: 3, kind: 'paid', cost: 45 }),
    row(1, { likes: 0, url: path('sample?utm_source=test') }),
    row(2, { comments: 1, comment: '请问如何使用？', commentId: 'c1' })
  ]
  const c = fromFile(create(), ...records)
  const again = fromFile(c, ...records)
  assert.equal(again.posts.length, 1)
  assert.deepEqual(again.posts, c.posts)
  const [p] = again.posts
  assert.deepEqual(p.samples.map(s => s.t), [at(1), at(2)])
  assert.equal(p.samples[0].likes, 0)
  assert.equal(p.samples[0].comments, undefined)
  assert.equal(latest(p).comments, 1)
  assert.equal(latest(p).likes, 3)
  assert.equal(p.feedback.length, 1)
  assert.equal(costs(again).known, 45)
})

test('冲突批次整批拒绝，已有费用、评论、指标与记录不受前面合法行影响', () => {
  const c = fromFile(create(), row(1, {
    account: 'demo', kind: 'paid', cost: 50, likes: 1, commentId: 'c', comment: '好用'
  }))
  const before = structuredClone(c)
  for (const conflict of [
    { likes: 2 }, { account: 'another', likes: 1 }, { cost: 51, likes: 1 }, { kind: 'organic', likes: 1 },
    { commentId: 'c', comment: '内容已更改' }, { platform: '微博', likes: 1 }
  ]) {
    assert.throws(() => fromFile(c, row(2, { likes: 100 }), row(1, conflict)))
    assert.deepEqual(c, before)
  }
})

test('导入拒绝越界、未来观测与无业务数据的空行，允许监测窗口两端', () => {
  const c = create()
  for (const bad of [row(-1, { likes: 3 }), row(9, { likes: 3 }), row(2, { title: '仅标题' })]) {
    assert.throws(() => fromFile(c, bad))
  }
  const future = Date.now() + 12 * hour
  assert.throws(() => fromFile(create({ end: future + hour }), row(1, { collectedAt: iso(future), likes: 3 })))
  assert.equal(fromFile(c, row(0, { likes: 0 }), row(8, { likes: 8 })).posts[0].samples.length, 2)
})

test('收窄监测窗口时不能遗漏仅有评论、没有数值快照的记录', () => {
  const c = fromFile(create(), row(1, { comment: '首日反馈' }))
  assert.throws(() => validate({ ...c, start: at(2) }))
  assert.throws(() => validate({ ...c, end: at(0.5) }))
})

test('补充发布时间时同时核对已采评论和快照，拒绝先评论后发布的矛盾时间', () => {
  for (const first of [{ comment: '反馈' }, { likes: 5 }]) {
    const c = fromFile(create(), row(1, first))
    assert.throws(() => fromFile(c, row(3, { publishedAt: iso(at(2)), likes: 9 })))
  }
})

test('真实数据不能导入 Mock，CSV 不会模拟刷新，采集器来源不能混入普通 CSV', () => {
  assert.throws(() => fromFile(mock(), row(1, { likes: 1 })))
  assert.throws(() => tick(create()))
  assert.throws(() => tick(create({ source: 'api' })))
  assert.throws(() => fromFile(create({ platforms: ['Mastodon'] }), row(1, {
    platform: 'Mastodon', url: apiUrl, provider: 'mastodon', likes: 1
  })))
})

test('自托管计划仅接受有效活动及已登记原帖，不包含账号备注、费用或评论', () => {
  const now = Date.now()
  const c = create({ source: 'api', platforms: ['Mastodon'], start: now - hour, end: now + hour })
  assert.throws(() => plan(c))
  assert.throws(() => register(c, { platform: 'Mastodon', url: path('not-supported') }))
  const p = register(c, { platform: 'Mastodon', url: apiUrl, title: '不传标题', cost: 987.65, deal: '不传备注' })
  feedback(p, '不传评论', now)
  const request = plan(c)
  assert.equal(request.posts.length, 1)
  assert.equal(request.posts[0].url, apiUrl)
  assert.equal(request.id, c.id)
  assert.equal(request.maxCalls, c.maxCalls)
  assert.doesNotMatch(JSON.stringify(request), /不传|987\.65/)
  change(c, 'paused')
  assert.throws(() => plan(c))
  assert.throws(() => plan(makeDemo()))
})

test('本地采样须匹配登记时间、来源和供应商字段，账号大小写和 @ 不阻断回导', () => {
  const c = create({ source: 'api', platforms: ['Mastodon'] })
  const original = { platform: 'Mastodon', url: apiUrl, account: 'demo_example', provider: 'mastodon', likes: 0 }
  assert.throws(() => fromFile(c, row(2, original)))
  register(c, { platform: 'Mastodon', url: apiUrl, account: '@Demo_Example', published: at(0) }, at(1))
  assert.throws(() => fromFile(c, row(0, original)))
  for (const extra of [{ provider: null }, { views: 1 }, { followers: 1 }, { comment: '无来源的原文' }]) {
    assert.throws(() => fromFile(c, row(2, { ...original, ...extra })))
  }
  const result = fromFile(c, row(2, { ...original, publishedAt: iso(at(0) + 500) }))
  assert.equal(latest(result.posts[0]).likes, 0)
  assert.equal(latest(result.posts[0]).source, 'mastodon')
  assert.equal(result.posts[0].published, at(0) + 500)
})

test('按活动起点分段，同段取最后快照，上一时段数据不沿用到本期', () => {
  const c = create()
  const a = add(c, 'first'), b = add(c, 'second')
  a.samples = [observed(0, { likes: 1 }), observed(0.9, { likes: 2 }), observed(1, { likes: 0 })]
  b.samples = [observed(0.25, { likes: 10 })]
  assert.deepEqual(series(c, c.posts, 'likes'), [
    { t: at(0), n: 12, count: 2 }, { t: at(1), n: 0, count: 1 }
  ])
  const current = cohort(c, c.posts)
  assert.deepEqual(summary(current, 'likes'), { n: 0, count: 1, from: at(1), to: at(1) })
  assert.equal(summary(current, 'comments').n, null)
  assert.equal(latest(b).likes, 10)
})

test('累计值回调、间隔过长或来源变化不计算增量，合法零增量保留', () => {
  const c = create(), p = add(c, 'trend')
  p.samples = [
    observed(0, { likes: 2 }), observed(1, { likes: 2 }), observed(2, { likes: 6 }),
    observed(3, { likes: 1 }), observed(5, { likes: 7 }), observed(6, { comments: 1 }),
    observed(7, { likes: 9 }), observed(8, { likes: 11, source: 'other' })
  ]
  assert.deepEqual(series(c, [p], 'likes', 'delta').map(point => point.n), [null, 0, 4, null, null, null, null, null])
  assert.equal(delta(p, 2, 'likes', c), 4)
  assert.equal(observations(p, 'likes', c), '和上次的数据无法直接比较')
})

test('增长异常须复核，投流时段重叠单独标记，累计下降不当成负增长', () => {
  const c = create(), p = add(c, 'alert')
  p.samples = [1, 2, 3, 4, 5, 80].map((likes, i) => observed(i, { likes }))
  assert.match(observations(p, 'likes', c), /突增/)
  p.boostFrom = at(4.25)
  p.boostTo = at(4.5)
  assert.match(observations(p, 'likes', c), /投流/)
  p.samples.push(observed(6, { likes: 20 }))
  assert.match(observations(p, 'likes', c), /累计数比上次低/)
  assert.equal(observations(p, 'views', c), '还没有这项数据')
})

test('评分榜限定同平台，正权重项缺失不计分，满分封顶且可调权重', () => {
  const c = create({ platforms: ['X', '微博'], target: 100 })
  add(c, 'a').samples = [observed(1, { likes: 5, comments: 4 })]
  add(c, 'b').samples = [observed(1, { likes: 80 })]
  add(c, 'c').samples = [observed(1, { likes: 120, comments: 0 })]
  add(c, 'd', { platform: '微博' }).samples = [observed(1, { likes: 500, comments: 500 })]
  assert.deepEqual(ranking(c, 'X', 'score').map(r => r.n), [100, 17, null])
  c.weights.comments = 0
  assert.deepEqual(ranking(c, 'X', 'score').map(r => r.n), [100, 80, 5])
  c.weights.likes = 0
  assert.equal(score(c, { likes: 1000 }), null)
})

test('同平台同账号粉丝数跨帖去重，冲突时留空，其他平台保持独立', () => {
  const c = create({ platforms: ['X', '微博'] })
  add(c, 'a', { account: 'demo' }).samples = [observed(0, { followers: 10 }), observed(1, { followers: 11 })]
  add(c, 'b', { account: 'DEMO' }).samples = [observed(0, { followers: 10 }), observed(1, { followers: 80 })]
  add(c, 'c', { platform: '微博', account: 'demo' }).samples = [observed(0, { followers: 90 })]
  const groups = fans(c.posts)
  assert.equal(groups.length, 2)
  assert.deepEqual(groups.find(g => g.posts.length === 2).data, [{ t: start, n: 10 }, { t: at(1), n: null }])
  assert.equal(groups.find(g => g.posts.length === 1).data[0].n, 90)
})

test('传播成本匹配当期费用和对应指标，商业 ROI 受完整成本与人工归因约束', () => {
  const c = create({ extra: 20, profit: 240 })
  add(c, 'eligible', { kind: 'paid', cost: 80 }).samples = [observed(2, { likes: 40, comments: 0 })]
  add(c, 'stale', { kind: 'paid', cost: 20 }).samples = [observed(1, { likes: 20 })]
  add(c, 'organic', { kind: 'organic' }).samples = [observed(2, { likes: 300 })]
  const unknown = add(c, 'unknown')
  assert.deepEqual(efficiency(c, 'X', 'likes'), { count: 1, spend: 80, value: 40, unit: 2 })
  assert.equal(efficiency(c, 'X', 'comments').unit, null)
  assert.deepEqual(costs(c), { known: 120, missing: 1, roi: null })
  c.confirmed = true
  assert.equal(costs(c).roi, null)
  unknown.kind = 'partner'
  assert.equal(costs(c).roi, 100)
  c.profit = null
  assert.equal(costs(c).roi, null)
})

test('评论 ID 优先去重，无 ID 按正文归并，负面或提问标为待回应', () => {
  const c = create(), p = add(c, 'feedback')
  const question = '请问本地导出收费吗？'
  feedback(p, question, at(1), 'one')
  feedback(p, question, at(2), 'one')
  feedback(p, question, at(2), 'two')
  assert.equal(p.feedback.length, 2)
  assert.throws(() => feedback(p, '不同正文', at(3), 'one'))
  feedback(p, '导出  失败', at(3))
  feedback(p, '导出 失败', at(4))
  assert.equal(p.feedback.length, 3)
  assert.ok(p.feedback.every(f => f.flag))
  assert.ok(p.feedback[0].topics.includes('隐私') && p.feedback[0].topics.includes('价格'))
  assert.equal(p.feedback[2].tone, '负向')
  assert.equal(classify('很好用').flag, false)
})

test('指标导出逐条保留时间、来源、真实零和空值，避免公式并隔离评论与活动备注', () => {
  const c = fromFile(create({ name: '=1+2', note: '私人备注' }),
    row(0, { impressions: 0, comment: '私人原文' }), row(1, { likes: 10 }))
  const exported = csvExport(c)
  assert.match(exported, /"User Data","'=1\+2"/)
  assert.ok(exported.includes('"' + iso(start) + '","csv","","","0",""'))
  assert.ok(exported.includes('"' + iso(at(1)) + '","csv"'))
  assert.doesNotMatch(exported, /私人备注|私人原文/)
  assert.equal(exported.trim().split('\r\n').length, 3)
})
