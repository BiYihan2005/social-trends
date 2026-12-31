import { encode } from './csv.mjs'
import { hosted } from './cloud.mjs'
import { facts, fanRange } from './channels.mjs'
import { signals, signalNames } from './signals.mjs'
import { eventsOf, around, stepOf, launchDay } from './conversion.mjs'
import {
  spend, clock, cohort, costs, efficiency, fmt, iso, kinds, label, last, latest, windowEnd,
  metrics, money, ranking, series, states, status, summary
} from './core.mjs'

const simulated = c => c.source === 'mock' || c.demo
const dataset = c => simulated(c) ? 'Demo Data' : 'User Data'
// Keep CSV interchange timestamps unchanged. The report is for people.
const timestamp = t => t == null ? '—' : iso(t)
const date = t => timestamp(t).replace('T', ' ').replace(/(?:\.000)?Z$/, '')
const span = (a, b) => a === b ? date(a) : date(a) + ' 至 ' + date(b)
const kindName = p => Object.hasOwn(kinds, p.kind) ? kinds[p.kind] : kinds.unknown
const keys = Object.keys(metrics)

// Emit only explicitly selected fields. Keep user text on one line and prevent
// active Markdown, table breaks, raw HTML and invisible direction overrides.
function plain(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]+/gu, ' ')
    .replace(/(?:bearer\s+|(?:api[_-]?key|(?:access[_-]?)?token|password|secret|authorization)\s*[:=]\s*(?:bearer\s+|basic\s+)?)[^\s,，]+/gi, '[已隐藏]')
    .trim()
}
function md(value) {
  return plain(value)
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('\\', '&#92;').replaceAll('|', '&#124;').replaceAll('`', '&#96;')
    .replaceAll('[', '&#91;').replaceAll(']', '&#93;')
    .replaceAll('*', '&#42;').replaceAll('_', '&#95;').replaceAll('~', '&#126;')
    .replace(/^(#{1,6}|[-=]+|\+)(?=\s|$)/, '\\$1').replace(/^(\d+)([.)])(?=\s|$)/, '$1\\$2')
    .replace(/(https?|ftp):\/\//gi, '$1&#58;//') || '—'
}

function table(lines, header, rows) {
  if (!rows.length) return
  const add = row => lines.push('| ' + row.join(' | ') + ' |')
  add(header)
  add(header.map(() => '---'))
  for (const row of rows) add(row)
  lines.push('')
}

const workflow = f => f.done ? '已处理' : f.flag ? '待回复' : '未标记'
const feedbackRows = c => c.posts.flatMap(p => p.feedback.map(f => ({ p, f })))

export function commentCSV(c) {
  const rows = [['dataset', 'campaign', 'platform', 'url', 'account', 'title', 'kind', 'collectedAt',
    'comment', 'topics', 'tone', 'workflow', 'reviewed', 'commentLikes', 'irony']]
  for (const { p, f } of feedbackRows(c)) {
    rows.push([dataset(c), plain(c.name), plain(p.platform), plain(p.url), plain(p.account),
      plain(p.title), kindName(p), timestamp(f.t), plain(f.text), plain(f.topics.join(' / ')),
      plain(f.tone), workflow(f), f.reviewed ? '是' : '否', Number.isSafeInteger(f.likes) ? f.likes : null, f.irony == null ? '' : f.irony ? '是' : '否'])
  }
  return encode(rows)
}

function groupData(c, platform) {
  const posts = c.posts.filter(p => p.platform === platform)
  const current = cohort(c, posts)
  const times = current.flatMap(p => latest(p) ? [Math.max(latest(p).t, latest(p).readAt ?? -Infinity)] : [])
  const end = posts.reduce((t,p) => latest(p) ? Math.max(t ?? -Infinity, latest(p).t) : t, null)
  const present = keys.filter(k => posts.some(p => p.samples.some(s => s[k] != null)))
  const ranked = ranking(c, platform, 'score', current).filter(r => r.n != null)
  return { platform, posts, current, times, end, present, ranked }
}

function platformNotes(lines, c, platform, current) {
  const items = current.map(p => ({ p, ...facts(c, p) }))
  if (platform === '小红书') {
    const reads = summary(current, 'reads')
    lines.push(reads.count
      ? '本时段的阅读量查询时间为 ' + span(reads.from, reads.to) + '，覆盖 ' + reads.count + '/' + current.length + ' 篇笔记。'
      : '这个时段没有查到阅读量。之前查到的数字可以在历史趋势里看。', '',
      '阅读量、分享和点赞各按实际查询时间统计。浏览量单独列出，不能代替阅读量。', '')
    const paired = items.filter(f => f.likes != null && f.extra != null)
    const likes = paired.reduce((n,f) => n + f.likes, 0)
    const saves = paired.reduce((n,f) => n + f.extra, 0)
    if (paired.length) lines.push('同一批 ' + paired.length + ' 篇笔记获得 ' + fmt(likes) +
      ' 次点赞、' + fmt(saves) + ' 次收藏。收藏与点赞之比为 ' + (likes ? fmt(100 * saves / likes) + '%' : '—') + '。', '')
  } else if (platform === 'X') {
    const paired = items.filter(f => f.spread != null)
    lines.push('只统计同一次记录里同时有转发数和引用数的帖子。转发加引用合计 ' +
      (paired.length ? fmt(paired.reduce((n,f) => n + f.spread, 0)) : '—') + '，覆盖 ' +
      paired.length + '/' + current.length + ' 帖。书签单独列出。仅凭互动次数，看不出谁转发了谁的帖子。', '')
  } else if (platform === '公众号') {
    const accounts = new Map()
    for (const f of items) {
      if (!['paid','partner'].includes(f.p.kind) || !f.p.account || f.rate == null) continue
      const row = accounts.get(f.p.account) || { n: 0, reads: 0, shares: 0 }
      row.n++
      row.reads += f.reach
      row.shares += f.spread
      accounts.set(f.p.account, row)
    }
    lines.push('下表按合作账号列出每 1,000 次阅读对应的分享次数。只统计同时查到阅读量和分享数、且阅读量大于 0 的文章。收藏、赞和在看分别统计。', '')
    table(lines, ['合作账号', '计入的文章数', '阅读量', '分享量', '每千次阅读分享数'],
      [...accounts].sort((a,b) => b[1].shares / b[1].reads - a[1].shares / a[1].reads)
        .map(([name,r]) => [md(name),r.n,fmt(r.reads),fmt(r.shares),fmt(1000 * r.shares / r.reads)]))
  } else if (platform === 'Mastodon' && c.source === 'api') {
    lines.push('本地接口的点赞、评论与转发分别对应喜欢、回复和转嘟。无曝光量、阅读量或评论原文。', '')
  }
}

function breakdown(lines, c, group, ref) {
  const { platform, posts, current, times, present, ranked } = group
  lines.push('### ' + md(platform), '')
  if (!posts.length) { lines.push('该平台尚未登记帖子。', ''); return }
  if (!times.length) {
    lines.push('已登记 ' + posts.length + ' 帖，' + (present.length ? '最近一个时段没有可用的数据。' : '还没有记录到数据。'), '')
  } else {
    lines.push('本时段有数据的帖子为 ' + times.length + '/' + posts.length + '，各帖最后一次记录的时间为 ' +
      span(Math.min(...times), Math.max(...times)) + '。', '')
  }
  platformNotes(lines, c, platform, current)
  if (present.length) {
    const rows = []
    const add = (name, subset) => {
      if (!subset.length) return
      const cells = present.map(k => {
        const { n, count } = summary(subset, k)
        return fmt(n) + ' (' + count + '/' + subset.length + ')'
      })
      rows.push([name, ...cells])
    }
    add('该平台合计', current)
    for (const [key, name] of Object.entries(kinds)) add(name, current.filter(p => p.kind === key))
    table(lines, ['内容类型', ...present.map(k => metrics[k])], rows)
  }
  lines.push('**同平台评分榜**', '')
  if (!ranked.length) lines.push('这段时间没有帖子集齐评分所需的数据。', '')
  else {
    let rank = 0
    table(lines, ['名次', '帖子', '账号', '评分', '记录时间'], ranked.map(({ p, n }, i) => {
      if (!i || n !== ranked[i - 1].n) rank = i + 1
      return [rank, ref(p) + ' ' + md(label(p)), md(p.account), fmt(n), date(latest(p).t)]
    }))
  }

  const accounts = fanRange(c, platform).filter(g => g.data.length)
  if (accounts.length) {
    lines.push('**官方账号粉丝变化**', '', '统计范围从该平台第一篇帖子发布开始，到最后一篇发布后 ' + c.windowHours +
      ' 小时为止，只看活动监测期间的记录。同一时间有不同数字时留空。粉丝变化也可能受其他因素影响。', '')
    table(lines, ['官方账号', '统计时段', '首次至最后记录时间', '起始粉丝数', '最后粉丝数', '净增粉丝'], accounts.map(g =>
      [md(g.account), span(g.start,g.end), span(g.data[0].t,last(g.data).t),fmt(g.first),fmt(g.last),fmt(g.change)]))
  }
  if (!present.length) return

  lines.push('**历史趋势**', '')
  // A delayed reading can create a time bucket absent from every interaction
  // series. Join on the actual bucket key and keep each metric in its column.
  const timeline = new Map()
  present.forEach((k,i) => {
    for (const point of series(c, posts, k)) {
      if (!timeline.has(point.t)) timeline.set(point.t, Array(present.length).fill('— (0/' + posts.length + ')'))
      timeline.get(point.t)[i] = fmt(point.n) + ' (' + point.count + '/' + posts.length + ')'
    }
  })
  table(lines, ['时段起点', ...present.map(k => metrics[k])],
    [...timeline].sort(([a],[b]) => a-b).map(([t,cells]) => [date(t),...cells]))
}

function expenses(lines, c, groups, info) {
  lines.push('## 费用与商业回报', '',
    '预算 ' + money(c.budget) + '，已知费用 ' + money(info.known) + '，其中其他费用 ' + money(c.extra) + '。' +
    '单帖合计只包含已登记的合作费与投流费。付费合作或类型待确认的帖子中，' + info.missing + ' 帖缺合作费。', '',
    '投资回报率（ROI）=（本次活动带来的新增毛利 − 活动总成本）÷ 活动总成本 × 100%。新增毛利要填扣除本次活动费用之前的金额。', '')
  const gaps = []
  if (c.profit == null) gaps.push('还没填活动带来的新增毛利')
  if (!c.confirmed) gaps.push('还需确认新增毛利来自这次活动，且费用已填全')
  if (info.missing) gaps.push('部分费用未知')
  if (!(info.known > 0)) gaps.push('活动总成本需要大于 0')
  lines.push('本次活动带来的新增毛利 ' + money(c.profit) + '。商业 ROI ' +
    (info.roi == null ? '暂不计算，' + gaps.join('、') : fmt(info.roi) + '%' + (simulated(c) ? '（仅为模拟演算）' : '')) + '。', '',
    '### 传播成本效率', '',
    '只统计费用大于 0、且本时段有对应数据的帖子。比如，每次点赞成本 = 这些帖子的费用合计 ÷ 点赞总数。总数为 0 时留空。这里不含其他活动费用，也不能用来判断销售回报。', '')
  const rows = []
  for (const g of groups) {
    const eligible = g.posts.filter(p => spend(p) > 0).length
    for (const k of g.present) {
      const { count, spend, value, unit } = efficiency(c, g.platform, k)
      if (!count) continue
      const unitText = unit == null ? '—' : '¥' + unit.toLocaleString('en-US', { maximumSignificantDigits: 8 })
      rows.push([md(g.platform), metrics[k], count + '/' + eligible, money(spend), fmt(value), unitText, unit == null ? '—' : money(1000 * unit)])
    }
  }
  if (rows.length) table(lines, ['平台', '指标', '计入篇数/有费用篇数', '计入费用', '累计次数', '每次成本', '每千次成本'], rows)
  else lines.push('还无法计算每次成本，请检查同一篇帖子是否既有费用又有传播数据。', '')
}

function comments(lines, items, pending, ref) {
  lines.push('## 评论与用户反馈', '')
  if (!items.length) { lines.push('未收录评论正文。只有评论总数时，无法分析大家说了什么。', ''); return }
  const topics = new Map(), tones = new Map()
  for (const { f } of items) {
    for (const topic of f.topics) topics.set(topic, (topics.get(topic) || 0) + 1)
    tones.set(f.tone, (tones.get(f.tone) || 0) + 1)
  }
  const counts = map => [...map].sort((a, b) => b[1] - a[1]).map(([k, n]) => md(k) + ' ' + n).join('，')
  lines.push('共收录 ' + items.length + ' 条评论样本，已人工复核 ' + items.filter(x => x.f.reviewed).length +
    ' 条，待回复 ' + pending.length + ' 条。系统按关键词初步分类，一条评论可以涉及多个主题。以下结果只代表已收录的评论。', '',
    '- 讨论主题　' + counts(topics), '- 情绪标记　' + counts(tones), '',
    '### 评论原文与跟进', '', '待回复优先。同一组内按最近采集时间排列。', '')
  const priority = x => Number(x.f.flag && !x.f.done)
  const sorted = items.slice().sort((a, b) => priority(b) - priority(a) || b.f.t - a.f.t)
  table(lines, ['跟进', '帖子', '平台', '采集时间', '主题', '情绪', '人工复核', '获赞', '反讽标记', '评论原文'],
    sorted.map(({ p, f }) => [workflow(f), ref(p), md(p.platform), date(f.t), md(f.topics.join('、')), md(f.tone), f.reviewed ? '是' : '否',
      fmt(f.likes), f.irony == null ? '—' : f.irony ? '是' : '否', md(f.text)]))
}

function conversions(lines, c, ref) {
  const data = c.conversion
  if (!data?.points.length) return
  const events = eventsOf(c), step = stepOf(data.points), launch = events[0] && step < 86400000 ? launchDay(data.points, events[0].t) : null
  const cell = n => n == null ? '—' : fmt(Math.round(n * 10) / 10)
  lines.push('## 转化数据 · ' + md(data.name), '')
  if (launch) lines.push('第一篇帖子发布后 ' + launch.hours + ' 小时新增 ' + fmt(launch.now) + '，前一天同一时段是 ' + fmt(launch.was) + '。', '')
  table(lines, ['时间', '事件', '帖子', '前 3 个时段平均', '后 3 个时段平均', '前一天同一时段'], events.map(e => {
    const r = around(data.points, e.t, step)
    return [date(e.t), e.name, ref(e.p) + ' ' + md(label(e.p)), cell(r.before), cell(r.after), cell(r.dayAgo)]
  }))
  lines.push('几件事离得近时，分不清是谁带来的。', '')
}

export function report(c) {
  const groups = c.platforms.map(platform => groupData(c, platform))
  const refs = new Map(c.posts.map((p, i) => [p.id, 'P' + String(i + 1).padStart(2, '0')]))
  const ref = p => refs.get(p.id)
  const info = costs(c)
  const items = feedbackRows(c)
  const pending = items.filter(({ f }) => f.flag && !f.done)
  const failures = c.posts.filter(p => p.error)
  const unknown = c.posts.filter(p => p.kind === 'unknown').length
  const missing = c.posts.filter(p => !latest(p)).length
  const nSamples = c.posts.reduce((n, p) => n + p.samples.length, 0)
  const activeWeights = Object.entries(c.weights).filter(([, w]) => w > 0)
  const formula = activeWeights.map(([k, w]) => (metrics[k] ?? md(k)) + ' × ' + fmt(w)).join(' + ')
  const cloud = !simulated(c) && c.source === 'api' && (hosted || !!c.cloud)
  const source = simulated(c) ? '模拟采集' : cloud ? '网页自动采集' :
    c.source === 'api' ? '电脑助手采集后导入' : 'CSV 文件导入'
  const state = cloud && !c.cloud ? '未启动' : states[status(c)]
  const usage = cloud && c.cloud ? [
    '- 云端调用　' + c.calls + ' / ' + c.maxCalls + ' 次。每次查询前先占用一次额度，失败或中断也会计数。多个活动共用一次请求时，各活动分别计数，费用以服务商账单为准。',
    '- 最近尝试　' + date(c.cloud.lastAttemptAt) + '，最近成功　' + date(c.cloud.lastAt),
    '- 下次计划　' + date(status(c) === 'active' || status(c) === 'waiting' ? c.cloud.nextAt : null)
  ] : []
  const lines = [
    '# ' + md(c.name) + ' · 传播复盘', '',
    simulated(c) ? '> Demo Data · 模拟数据。帖子、评论、费用及结果仅供体验，不代表真实商业成果。'
      : '> User Data · 用户提供的数据。转发前请复核评论、账号、费用与归因信息的分享权限。',
    '', '报告时间均为 UTC，比北京时间早 8 小时。生成时间为 ' + date(Date.now()) + '。' +
      (simulated(c) ? '示例中的当前时间为 ' + date(clock(c)) + '。' : ''), '',
    '## 结果摘要', '',
    '已登记 ' + c.posts.length + ' 篇帖子，共记录了 ' + fmt(nSamples) + ' 条帖子数据，收录 ' + items.length +
    ' 条评论样本。' + pending.length + ' 条待回复。' + (simulated(c) ? (failures.length ? failures.length + ' 篇帖子模拟采集失败。' : '') :
      cloud ? '网页自动采集' + state + '。' :
      c.source === 'api' ? '网页只接收已导入的结果，无法判断本机任务是否报错。' : ''), ''
  ]
  table(lines, ['平台', '最近记录时间', '本时段有数据/已登记', '可评分', '同平台最高分帖子'], groups.map(g => {
    const top = g.ranked.filter(row => row.n === g.ranked[0].n)
    return [md(g.platform), date(g.end), g.times.length + '/' + g.posts.length, g.ranked.length,
      top.length ? top.map(row => ref(row.p)).join('、') + '（' + fmt(top[0].n) + ' 分）' : '—']
  }))
  const found = signals(c)
  if (found.length) {
    lines.push('## 异常与亮点', '', '按固定规则从采样数据里找出来的，只能说明需要核实，不能当成结论。「说明」里的时间是北京时间。', '')
    table(lines, ['类型', '帖子', '平台', '时间', '说明', '状态'], found.map(x =>
      [signalNames[x.kind], ref(x.p) + ' ' + md(label(x.p)), md(x.p.platform), date(x.at), md(x.text), x.done ? '已处理' : x.level === 'good' ? '亮点' : '待处理']))
  }
  conversions(lines, c, ref)
  lines.push('## 数据缺口与下一步', '')
  const fake = found.filter(x => x.kind === 'fake' && !x.done)
  if (fake.length) lines.push('- ' + fake.map(x => ref(x.p)).join('、') + ' 疑似刷量，结算前请先向博主核实。')
  if (!c.posts.length) lines.push('- 先登记首发与合作帖子，再按平台核对发布时间与同一时段的累计数。')
  if (missing) lines.push('- ' + missing + ' 篇帖子还没有数据。请检查登记时间是否在监测时段内。')
  if (failures.length) lines.push('- 先核实失败原因和剩余额度，再重试 ' + failures.map(ref).join('、') + '。')
  if (cloud && c.cloud?.error) lines.push(c.cloud.error === 'exhausted' ?
    '- 本期请求次数已用完。确需继续采集时，请核对费用并调整上限。' :
    '- 部分采集任务未更新，请到「管理本期」检查任务状态及剩余次数。')
  if (unknown) lines.push('- ' + unknown + ' 帖的合作类型待确认。请向负责人核对，暂不归入自然传播。')
  if (info.missing) lines.push('- 请补齐 ' + info.missing + ' 帖的费用后再核算总投入。')
  if (info.roi == null) lines.push('- 请核对活动带来的新增毛利和全部费用，再评估是否追加投入。')
  if (pending.length) lines.push('- 优先复核 ' + pending.length + ' 条待回复的评论，区分需要答疑的问题与应提交给产品团队的反馈。')
  for (const g of groups) {
    const unscored = g.posts.length - g.ranked.length
    if (unscored) lines.push('- ' + md(g.platform) + ' 有 ' + unscored + ' 篇帖子暂时无法评分。请检查本时段内是否记录了所有参与评分的指标。')
  }
  if (groups.some(g => g.ranked.length)) lines.push('- 对照同平台高分帖的发布时长、合作方式和投流区间，再决定下次是否沿用这种内容形式。')
  lines.push('', '## 活动与监测设置', '',
    '- 品牌与产品　' + md(c.brand) + ' / ' + md(c.product),
    '- 主题　' + md(c.topic), '- 说明　' + md(c.brief), '- 官方账号　' + md(c.official),
    '- 关键词　' + md(c.keywords), '- 目标平台　' + c.platforms.map(md).join('、'),
    '- 活动周期　' + span(c.launch, c.finish), '- 监测时段　' + span(c.start, c.end),
    '- 来源　' + source, '- 页面状态　' + state + '，记录间隔 ' + c.intervalMinutes + ' 分钟',
    '- 单帖跟踪　自发布起 ' + (c.windowHours ?? 48) + ' 小时，发布时间未知时暂按登记时间起算，最迟到活动监测截止。',
    simulated(c) ? '- 模拟调用　' + c.calls + ' / ' + c.maxCalls + '，未消耗第三方额度' :
      cloud ? usage.join('\n') || '- 尚未启动，未发起采集请求。' :
      c.source === 'api' ? '- 本地调用上限　' + c.maxCalls + ' 次。实际查询次数、进度和重试情况请在电脑助手中查看。'
        : '- CSV 模式不发起 API 请求。', '',
    '## 分平台传播效果', '',
    '从开始监测起，每 ' + c.intervalMinutes +
      ' 分钟为一段。各平台分别展示最近有记录的时段。每篇帖子取该时段最后一次记录，小红书阅读量和互动数按各自查询时间统计。括号里的 2/3 表示登记了 3 篇帖子，其中 2 篇有这项数据。已登记但未发布的帖子也算在总篇数里。', '',
    '各项只加总有记录的帖子。前后两个时段统计的帖子可能不同，直接相减不一定能算出实际增长。没有记录的时段会跳过，缺少的数据用“—”表示。各平台分开统计，浏览、阅读和曝光分别列出。', '',
    formula ? '**单帖评分** = (' + formula + ') ÷ 目标值 ' + fmt(c.target) + ' × 100，最高 100 分。缺少任何一项参与评分的数据，暂不打分。权重为 0 的指标不参与。'
      : '所有权重均为零，本次不评分。', '')
  for (const group of groups) breakdown(lines, c, group, ref)
  expenses(lines, c, groups, info)
  comments(lines, items, pending, ref)
  lines.push('## 复盘备注', '', md(c.note), '', '## 帖子与监测记录', '',
    '最后记录时间按每篇帖子分别列出。投流时段由人工登记。仅凭这段时间的增长，无法判断有多少来自广告、多少来自自然传播。', '')
  table(lines, ['编号', '平台', '帖子', '账号', '类型', '合作方式', '合作费', '投流费', '合计', '投流时段', '原帖'],
    c.posts.map(p => [ref(p), md(p.platform), md(label(p)), md(p.account), kindName(p), md(p.deal),
      money(p.cost), money(p.boost), money(spend(p)), span(p.boostFrom, p.boostTo), '`' + plain(p.url).replaceAll('`', '%60').replaceAll('|', '%7C').replaceAll('<', '%3C').replaceAll('>', '%3E') + '`']))
  table(lines, ['编号', '发布', '登记', '计划截止', '最后记录时间', '最后查询阅读量', '记录次数', '采集问题', '重试时间'],
    c.posts.map(p => [ref(p), date(p.published), date(p.registered), date(windowEnd(c,p)), date(latest(p)?.t), date(facts(c,p).readAt), p.samples.length,
      p.error ? (simulated(c) && p.error.includes('429') ? '模拟查询过于频繁，请稍后重试（HTTP 429）' : '采集失败') : '—', date(p.retryAt)]))
  if (c.log.length) {
    lines.push('### 操作记录', '')
    table(lines, ['时间', '操作'], c.log.map(event => [date(event.at), md(event.action)]))
  }
  lines.push(dataset(c) + ' · Social Trends', '')
  return lines.join('\n')
}
