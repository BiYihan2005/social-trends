import assert from 'node:assert/strict'
import test from 'node:test'
import { campaign, costs, efficiency, importRows, iso, plan, register, spend, windowEnd } from '../dist/core.mjs'
import { encode, parse } from '../dist/csv.mjs'
import { facts, fanRange, lanes } from '../dist/channels.mjs'
import { makeDemo, tick } from '../dist/mock.mjs'
import { bj, renderMonitor } from '../dist/monitor.mjs'
import { plot, fanPlot } from '../dist/plot.mjs'

const start = Date.UTC(2024, 1, 29, 16)
const at = minutes => start + minutes * 60000
const sample = (minute, values) => ({ t: at(minute), source: 'csv', ...values })
const setup = extra => campaign({
  name: '离线校验', platforms: ['X', '公众号', '小红书', 'Mastodon'],
  start, end: at(300), now: start, intervalMinutes: 20, windowHours: 2, ...extra
})
const post = (c, platform, extra = {}) => register(c, {
  platform, url: 'https://records.example/posts/' + (c.posts.length + 1), published: start, ...extra
}, start)
const render = (c, page, overrides = {}) => renderMonitor(c, {
  page, mode: 'total', platform: c.platforms[0], all: true, kind: 'all',
  tone: '全部', topic: '全部', rank: 'likes', tab: 0, ...overrides
}, [c])

test('X 仅把同一次采样已知的转发和引用相加，缺引用时不代填零', () => {
  const c = setup(), p = post(c, 'X')
  p.samples = [
    sample(0, { impressions: 500, reposts: 7, quotes: 0, likes: 4 }),
    sample(20, { impressions: 900, reposts: 8, quotes: 3, bookmarks: 2, likes: 8 }),
    sample(40, { impressions: 1100, reposts: 10, bookmarks: 5, likes: 9 })
  ]
  const result = lanes(c, p)
  assert.deepEqual(result.map(r => r.label), ['曝光', '转发＋引用', '点赞'])
  assert.deepEqual(result[1].points.map(x => x.n), [7, 11, null])
  const f = facts(c, p)
  assert.equal(f.spread, null)
  assert.equal(f.reach, 1100)
  assert.equal(f.extra, 5)
  assert.equal(f.extraLabel, '书签')
})

test('小红书保留独立阅读查询时刻，异步阅读不与互动相除，同一时刻冲突留空', () => {
  const c = setup(), p = post(c, '小红书')
  p.samples = [
    sample(20, { reads: 150, readAt: at(18), likes: 8, shares: 3 }),
    sample(40, { reads: 150, readAt: at(18), likes: 10, shares: 4 }),
    sample(60, { likes: 14, shares: 5, saves: 7 })
  ]
  assert.deepEqual(lanes(c, p)[0].points.map(({ t, n }) => [t, n]), [[at(18), 150]])
  assert.equal(lanes(c, p)[2].points.length, 3)
  const f = facts(c, p)
  assert.equal(f.readAt, at(18))
  assert.equal(f.at, at(60))
  assert.equal(f.rate, null)
  assert.equal(f.extra, 7)
  p.samples[1].reads = 180
  assert.equal(facts(c, p).reach, null)
})

test('仅有浏览量按浏览标记，Mastodon 只有互动也能成图且不虚构触达和 CPM', () => {
  const c = setup(), red = post(c, '小红书'), mastodon = post(c, 'Mastodon', { cost: 100 })
  red.samples = [sample(0, { views: 9, likes: 1 })]
  assert.equal(facts(c, red).reachLabel, '浏览')
  mastodon.samples = [sample(0, { likes: 5, comments: 2, reposts: 3 })]
  assert.deepEqual(lanes(c, mastodon).map(x => x.label), ['回复', '转发', '点赞'])
  assert.equal(facts(c, mastodon).reach, null)
  assert.equal(facts(c, mastodon).cpm, null)
  assert.match(plot(c, mastodon, 'total'), /<svg/)
})

test('公众号分享率按文章计算，合作账号按汇总阅读加权，零阅读不参与', () => {
  const c = setup()
  for (const [reads, shares] of [[100, 10], [900, 9], [0, 4]]) {
    const p = post(c, '公众号', { kind: 'partner', account: '演练账号' })
    p.samples = [sample(20, { reads, shares, likes: 0, wow: 5, saves: 4 })]
  }
  assert.equal(facts(c, c.posts[0]).rate, 10)
  assert.equal(facts(c, c.posts[1]).rate, 1)
  assert.equal(facts(c, c.posts[2]).rate, null)
  const page = render(c, 'recap', { platform: '公众号' })
  assert.match(page, /演练账号<\/td><td>2<\/td><td>1,000<\/td><td>19<\/td><td>19<\/td>/)
})

test('CSV 读数时刻应在发布与采集时间之间，费用与独立时间可同时导入', () => {
  const c = setup()
  const rows = minute => parse(encode([
    ['platform', 'url', 'publishedAt', 'collectedAt', 'readAt', 'reads', 'saves', 'boost'],
    ['小红书', 'https://records.example/content', iso(at(5)), iso(at(20)), iso(at(minute)), 350, 6, 2.5]
  ]))
  const { c: imported } = importRows(c, rows(15))
  const f = facts(imported, imported.posts[0])
  assert.equal(f.readAt, at(15))
  assert.equal(f.boost, 2.5)
  for (const invalid of [0, 21]) assert.throws(() => importRows(c, rows(invalid)))
})

test('合作费与投流费分开填、合并核算，单帖 CPM 与活动额外成本各自计量', () => {
  const c = setup({ extra: 60 })
  const paid = post(c, 'X', { kind: 'paid', cost: 350, boost: 150 })
  const official = post(c, 'X', { kind: 'official', boost: 40 })
  paid.samples = [sample(20, { impressions: 25000 })]
  official.samples = [sample(20, { impressions: 2000 })]
  assert.equal(spend(paid), 500)
  assert.equal(spend(official), 40)
  assert.equal(spend({}), null)
  assert.equal(facts(c, paid).cpm, 20)
  assert.equal(efficiency(c, 'X', 'impressions').unit, 0.02)
  assert.equal(costs(c).known, 600)
  assert.equal(costs(c).roi, null)
})

test('单帖时长从发布起算，晚登记不延长，未发布按登记起算，活动截止优先', () => {
  const c = setup({ source: 'mock', windowHours: 1 })
  const late = post(c, 'X', { published: at(-80) })
  const unknown = post(c, '小红书', { published: null })
  const last = post(c, '公众号', { published: at(290) })
  assert.equal(windowEnd(c, late), at(-20))
  assert.equal(windowEnd(c, unknown), at(60))
  assert.equal(windowEnd(c, last), c.end)
  for (let i = 0; i < 4; i++) tick(c)
  assert.equal(late.samples.length, 0)
  assert.equal(last.samples.length, 0)
  assert.deepEqual(unknown.samples.map(s => s.t), [at(20), at(40), at(60)])
  assert.equal(c.calls, 3)
})

test('官号时间窗取本平台首末帖范围与活动窗口交集，同账号多帖不重复统计', () => {
  const c = setup({ officials: { X: ['@Demo', 'demo'] } })
  const a = post(c, 'X', { account: 'DEMO', kind: 'official', published: at(-20) })
  const b = post(c, 'X', { account: '@demo', kind: 'official', published: at(50) })
  post(c, '小红书', { account: 'demo', kind: 'official', published: at(200) })
  a.samples = [sample(0, { followers: 120 }), sample(20, { followers: 118 })]
  b.samples = [sample(100, { followers: 116 })]
  c.followerSamples = [-1, 100, 170, 171].map((m, i) => ({
    platform: 'X', account: 'demo', t: at(m), n: [500, 116, 115, 300][i]
  }))
  const range = fanRange(c, 'X')
  assert.equal(range.length, 1)
  assert.equal(range[0].start, start)
  assert.equal(range[0].end, at(170))
  assert.deepEqual(range[0].data.map(d => d.n), [120, 118, 116, 115])
  assert.equal(range[0].change, -5)
  assert.match(render(c, 'fans', { fan: 'X' }), /粉丝净增<\/small><strong>-5/)
})

test('缺少发帖时间不推算涨粉，首末观测冲突也不给净增', () => {
  const c = setup(), p = post(c, 'X', { account: 'demo', kind: 'official', published: null })
  p.samples = [sample(0, { followers: 20 }), sample(20, { followers: 22 })]
  assert.equal(fanRange(c, 'X').length, 0)
  p.published = start
  c.followerSamples = [{ platform: 'X', account: '@DEMO', t: at(20), n: 25 }]
  assert.equal(fanRange(c, 'X')[0].change, null)
  const svg = fanPlot([{ t: start, n: 0 }, { t: at(20), n: -4 }])
  assert.match(svg, /-4/)
  assert.doesNotMatch(svg, /NaN|Infinity/)
})

test('分时图只统计可比增量，保留真实零，回落、断采和换源不计作新增长', () => {
  const c = setup(), p = post(c, 'X', { boostFrom: at(10), boostTo: at(30) })
  p.samples = [
    sample(0, { likes: 7 }), sample(20, { likes: 7 }), sample(40, { likes: 6 }),
    sample(80, { likes: 10 }), sample(100, { likes: 12, source: 'other' })
  ]
  const delta = plot(c, p, 'delta')
  assert.match(delta, /已记录 1 次/)
  assert.match(delta, /浅黄色是投流/)
  const total = plot(c, p, 'total')
  assert.match(total, /已记录 5 次/)
  assert.match(total, /stroke-dasharray/)
  assert.match(total, /北京时间/)
  assert.match(total, /前一段/)
  assert.match(total, /后一段/)
  assert.equal(bj(start), '03/01 00:00')
})

test('图例按指标说明已记录次数，保留零、排除缺失，兼顾小卡片和粉丝图', () => {
  const c = setup({end:at(600),windowHours:12}), p = post(c, '公众号')
  p.samples = Array.from({length:28}, (_,i)=>sample(i*20,{reads:i,shares:i===0?null:i,likes:0}))
  for (const mini of [false,true]) {
    const html=plot(c,p,'total',mini)
    assert.match(html,/阅读 <small[^>]*>已记录 28 次<\/small>/)
    assert.match(html,/分享 <small[^>]*>已记录 27 次<\/small>/)
    assert.match(html,/赞 <small[^>]*>已记录 28 次<\/small>/)
    assert.doesNotMatch(html,/\d+ 点<|log\(1\+n\)/)
    assert.match(fanPlot([{t:start,n:0},{t:at(20),n:5}],mini),/已记录 2 次/)
    assert.match(plot(c,p,'delta',mini),/阅读 <small[^>]*>已记录 27 次/)
  }
})

test('投流区间按真实时刻和可见范围裁切，未知终点与仅有费用不绘制推测时段', () => {
  const c = setup(), p = post(c, 'X', { boost: 40, boostFrom: at(10), boostTo: at(30) })
  p.samples = [0, 20, 40].map(t => sample(t, { likes: 5 + t }))
  for (const mode of ['total', 'delta']) {
    const html = plot(c, p, mode)
    assert.match(html, /投流 2024-03-01 00:10:00 至 2024-03-01 00:30:00/)
    assert.match(html, /投流期间的增长不一定都来自广告/)
    assert.match(html, /浅黄色是投流时段/)
    // The line spans 40 min. Three 20-minute bar groups span 60 min.
    const [, x, width] = html.match(/<rect x="([\d.]+)" width="([\d.]+)" height="100"/)
    const axisWidth = Number(html.match(/viewBox="0 0 (\d+) 100"/)[1])
    const duration = mode === 'total' ? 40 : 60
    assert.equal(Number(x) / axisWidth, 10 / duration)
    assert.equal(Number(width) / axisWidth, 20 / duration)
  }
  p.boostTo = at(80)
  assert.match(plot(c, p, 'total'), /<rect x="150" width="450" height="100"/)
  p.boostTo = null
  const pending = plot(c, p, 'total')
  assert.match(pending, /投流开始 2024-03-01 00:10:00 · 结束待确认/)
  assert.match(pending, /sp-start/)
  assert.doesNotMatch(pending, /浅黄色是投流|<rect/)
  p.boostFrom = null
  assert.match(plot(c, p, 'total'), /投流时段待确认/)
  assert.doesNotMatch(plot(c, p, 'total'), /sp-start|<rect/)
  assert.match(plot(c, p, 'delta'), /03\/01 00:20 至 00:40/)
})

test('首页能进入示例或创建活动，切换平台后保留实际口径，不混算触达总量', () => {
  const c = setup()
  post(c, 'X').samples = [sample(20, { impressions: 3200 })]
  post(c, '公众号').samples = [sample(20, { reads: 700 })]
  const x = render(c, 'home', { platform: 'X', all: false })
  assert.match(x, /体验示例 Campaign/)
  assert.match(x, /创建我的 Campaign/)
  assert.match(x, /<span>X · 曝光<\/span>\s*<div class="bigvalue">3,200</)
  assert.match(render(c, 'home', { platform: '公众号', all: false }), /公众号 · 阅读<\/span>\s*<div class="bigvalue">700</)
  assert.doesNotMatch(x, /3,900/)
  const delayed = post(c, '小红书', { cost: 100 })
  delayed.samples = [sample(0, { reads: 4200 }), sample(60, { likes: 120 })]
  const home = render(c, 'home', { platform: '小红书', all: false })
  assert.doesNotMatch(home, />4,200<|¥23\.81/)
  assert.match(render(c, 'detail', { post: delayed.id }), /4,200/)
})

test('单帖有切换入口与原始采样，区分模拟链接、已标记的回复与已处理反馈', () => {
  const c = makeDemo(), p = c.posts.find(p => p.feedback.some(f => f.flag && !f.done))
  const active = () => render(c, 'detail', { post: p.id })
  const html = active()
  for (const label of ['上一帖', '下一帖', '查看每次记录', '原帖 · 模拟', '需要人工回复', 'Demo Data']) {
    assert.ok(html.includes(label))
  }
  assert.doesNotMatch(html, /<a href="https:/)
  const note = p.feedback.find(f => f.flag && !f.done)
  assert.ok(html.includes('done:' + note.id))
  note.done = true
  assert.ok(!active().includes('done:' + note.id))
})

test('主题页可按平台过滤并切换累计与分时，复盘五个页面和管理页均可渲染', () => {
  const c = makeDemo()
  for (const platform of c.platforms) {
    for (const mode of ['total', 'delta']) {
      const html = render(c, 'trends', { platform, mode, all: false })
      assert.equal(html.match(/查看单帖/g)?.length, c.posts.filter(p => p.platform === platform).length)
      assert.doesNotMatch(html, /NaN|Infinity/)
    }
    for (let tab = 0; tab < 5; tab++) {
      const html = render(c, 'recap', { platform, tab })
      assert.ok(html.includes('传播复盘'))
      assert.doesNotMatch(html, /NaN|Infinity/)
    }
  }
  assert.match(render(c, 'manage'), /管理本期/)
})

test('外部文本在新首页、单帖、评论、粉丝页和复盘均转义', () => {
  const c = makeDemo()
  const payload = '"><img src=x onerror=alert(1)>'
  const p = c.posts.find(p => p.kind === 'official')
  c.name = p.account = p.title = p.deal = payload
  p.feedback[0].text = payload
  p.feedback[0].flag = true
  for (const page of ['home', 'trends', 'detail', 'fans', 'manage', 'recap']) {
    const html = render(c, page, { post: p.id, platform: p.platform, fan: p.platform })
    assert.ok(!html.includes('<img src=x'))
    assert.ok(html.includes('&lt;img'))
  }
})

test('提示词清单完整、不向人索要密钥，并和文档一致',async()=>{
  const {prompts,promptDoc}=await import('../dist/prompts.mjs')
  const {promptList,setupGuide,teamGuide,desktopGuide}=await import('../dist/guide.mjs')
  const {sheet,looksSensitive}=await import('../dist/csv.mjs')
  const {readFileSync}=await import('node:fs')
  assert.equal(new Set(prompts.map(p=>p.id)).size,prompts.length)
  for(const p of prompts){
    assert.match(p.text,/【/,p.id)
    assert.ok(!looksSensitive(p.text,'note'),p.id)
    if(!['table','extend'].includes(p.id))assert.match(p.text,/不要让我把密码、API Key 或数据库连接串发给你/,p.id)
  }
  assert.ok(prompts.find(p=>p.id==='table').text.includes(sheet.trim()))
  assert.equal(readFileSync(new URL('../docs/prompts.md',import.meta.url),'utf8'),promptDoc())
  assert.match(promptList('fix'),/<details open id="prompt-fix">/)
  // Every prompt button in the guides points at a real prompt.
  const pages=setupGuide()+teamGuide()+desktopGuide()
  for(const [,id] of pages.matchAll(/data-act="prompts:([^"]+)"/g))assert.ok(prompts.some(p=>p.id===id),id)
  for(const name of ['TikHub','TwittrAPI','XPOZ','Supabase','Neon'])assert.ok(pages.includes(name),name)
})

test('首页默认汇总全部平台，只放曝光、转发、成本、CPM 和帖子数', () => {
  const c = setup()
  post(c, 'X', { cost: 300, boost: 50 }).samples = [sample(20, { impressions: 3200, reposts: 5, quotes: 1, likes: 10 })]
  post(c, '公众号', { cost: 200 }).samples = [sample(20, { reads: 800, shares: 5 })]
  post(c, '小红书').samples = [sample(20, { likes: 8, shares: 4 })]
  c.extra = 40
  const html = render(c, 'home')
  assert.match(html, /<span>总曝光<\/span>\s*<div class="bigvalue">4,000</)
  assert.match(html, /X 曝光 \+ 公众号阅读<\/small><small>本期有数据 2\/3 帖</)
  assert.match(html, /成本构成：X ¥350，公众号 ¥200，其他 ¥40/)
  assert.match(html, /总转发分享<\/small><strong>15</)
  assert.match(html, /总成本<\/small><strong>¥590</)
  assert.match(html, /总 CPM<\/small><strong>¥137\.5</)
  assert.match(html, /已发布帖子<\/small><strong>3 篇</)
  assert.doesNotMatch(html, /合作费<\/small>|投流费<\/small>|其他成本<\/small>/)
})

test('找到的新帖只列出待处理的，文字不会变成网页代码，加入后按正常帖子登记',async()=>{
  const {foundBox,pending}=await import('../dist/discover.mjs')
  const c=makeDemo(),before=c.posts.length
  assert.equal(pending(c).length,3)
  c.found[0].title='<script>alert(1)</script>'
  c.found[1].dropped=true
  const html=foundBox(c)
  assert.doesNotMatch(html,/<script>/)
  assert.equal([...html.matchAll(/data-act="adopt:/g)].length,2)
  assert.equal([...html.matchAll(/data-act="organic:/g)].length,2)
  register(c,{...c.found[2],kind:'unknown'},c.now)
  assert.equal(c.posts.length,before+1)
  assert.equal(foundBox({...c,found:[]}),'')
  assert.match(foundBox({...c,found:[]},false,'<p>已认领</p>'),/已认领/)
  const live={...c,source:'api',found:[{id:'1',platform:'X',url:'javascript:alert(1)',title:'x',word:'y',at:1}]}
  assert.doesNotMatch(foundBox(live),/javascript:/)
})

test('电脑助手的计划里不带只有团队网站才有的选项',()=>{
  const c=campaign({source:'api',name:'计划',platforms:['X'],features:['comments','mentions','discover'],searchWords:'新品',maxCalls:20})
  register(c,{platform:'X',url:'https://x.com/i/status/77'})
  assert.deepEqual(plan(c).campaign?.features??plan(c).features,['comments'])
})
