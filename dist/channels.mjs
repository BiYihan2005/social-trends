// Each lane is an observed cumulative counter. No interpolation or zero filling.
import {fans, last, metrics, spend} from './core.mjs'

const finite = Number.isFinite
const value = n => finite(n) ? n : null
const present = (rows, key) => rows.some(s => finite(s[key]))
const choose = (rows, keys) => keys.find(k => present(rows, k))
const inWindow = (c,t) => finite(t) && t >= (c.start ?? -Infinity) && t <= (c.end ?? Infinity)
const order = (a,b) => a.t - b.t
const names = {
  reads:'阅读', views:'浏览', impressions:'曝光', reposts:'转发', shares:'分享',
  quotes:'引用', bookmarks:'书签', saves:'收藏', wow:'在看', combined:'转发＋引用'
}
const label = key => names[key] ?? metrics[key]
const count = (s,k) => k === 'combined'
  ? finite(s?.reposts) && finite(s?.quotes) && Number.isSafeInteger(s.reposts + s.quotes)
    ? s.reposts + s.quotes : null
  : value(s?.[k])

function fields(platform, rows) {
  if (platform === 'X') return [!present(rows,'impressions')&&present(rows,'views')?'views':'impressions','combined','bookmarks']
  if (platform === '小红书') {
    // A file with only view counts can be charted as views, never as reads.
    const onlyViews = !present(rows,'reads') && present(rows,'views')
    return [onlyViews ? 'views' : 'reads','shares','saves']
  }
  if (platform === '公众号') return ['reads','shares','saves']
  return [
    choose(rows,['views','reads','impressions']),
    choose(rows,['shares','reposts']),
    choose(rows,['saves','bookmarks','wow'])
  ]
}

// A delayed reading belongs to its own query instant, even when carried alongside
// a newer interaction. Two different counts for the same instant remain unknown.
function readings(c, rows) {
  const points = new Map()
  for (const sample of rows) {
    const t = sample.readAt ?? sample.t
    if (!inWindow(c,t) || !finite(sample.reads)) continue
    const previous = points.get(t)
    const source = sample.source ?? null
    const conflict = previous && (previous.n !== sample.reads || previous.source !== source)
    points.set(t,{t,n:conflict ? null : sample.reads,source})
  }
  return [...points.values()].sort(order)
}

function streams(c,p) {
  const all = p.samples ?? []
  const [reach,spread,extra] = fields(p.platform,all)
  const separate = reach === 'reads'
  const keys = ['likes','comments','reposts','quotes','shares','bookmarks','saves','wow']
  if (reach && !separate) keys.push(reach)
  const activity = all.filter(s => inWindow(c,s.t) && keys.some(k => finite(s[k]))).sort(order)
  return {reach,spread,extra,activity,read:separate ? readings(c,all) : []}
}

export function lanes(c,p) {
  const {reach,spread,activity,read} = streams(c,p)
  // If a platform doesn't report reach (e.g. Mastodon), graph a measured
  // interaction instead. This substitute is never used as a cost denominator.
  const available = ['likes','comments','saves','bookmarks','wow','shares','reposts','quotes']
    .filter(k => present(activity,k))
  const slots = [reach, spread, 'likes']
  if (!['X','小红书','公众号'].includes(p.platform)) {
    if (!present(activity,'likes')) slots[2] = undefined
    for (const i of [0,1,2]) if (!slots[i]) slots[i] = available.find(k => !slots.includes(k))
  }
  return slots.map((k,i) => ({
    label: k === 'likes' && p.platform === '公众号' ? '赞'
      : k === 'comments' && p.platform === 'Mastodon' ? '回复'
      : label(k) ?? ['触达','传播','点赞'][i],
    points: k === 'reads' ? read : k ? activity.map(s => ({t:s.t,n:count(s,k),source:s.source ?? null})) : []
  }))
}

export function facts(c,p) {
  const {reach:key,spread:action,extra,activity,read} = streams(c,p)
  const latest = last(activity), reading = last(read)
  const at = latest?.t ?? null, readAt = reading?.t ?? null
  const reach = key === 'reads' ? reading?.n ?? null : count(latest,key)
  const spread = count(latest,action)
  const fee = value(p.cost), boost = value(p.boost)
  const total = spend({cost:fee,boost})
  const aligned = key !== 'reads' || readAt === at
  return {
    reach,spread,likes:value(latest?.likes),extra:count(latest,extra),
    comments:value(latest?.comments),wow:value(latest?.wow),fee,boost,total,
    cpm:total != null && reach > 0 ? 1000 * total / reach : null,
    rate:aligned && spread != null && reach > 0 ? 100 * spread / reach : null,
    readAt,at,extraLabel:label(extra) ?? '其他',
    reachLabel:label(key) ?? '触达',spreadLabel:label(action) ?? '传播'
  }
}

const handle = account => String(account ?? '').trim().replace(/^@/,'').toLowerCase()
export function fanRange(c,platform) {
  const posts = c.posts.filter(p => p.platform === platform)
  const times = posts.map(p => p.published).filter(finite)
  if (!times.length || !finite(c.windowHours) || c.windowHours < 0) return []
  const start = Math.max(c.start, times.reduce((a,b) => Math.min(a,b)))
  const end = Math.min(c.end, times.reduce((a,b) => Math.max(a,b)) + c.windowHours*3600000)
  if (start > end) return []

  const configured = c.officials?.[platform]
  const accounts = new Map()
  const add = account => {
    const key = handle(account)
    if (key && !accounts.has(key)) accounts.set(key, String(account).trim())
  }
  for (const a of Array.isArray(configured) ? configured : String(configured ?? '').split(/[,，\n]/)) add(a)
  for (const p of posts) if (p.kind === 'official') add(p.account)

  // Normalize aliases before delegating same-instant conflict checks to core.
  const inputs = new Map([...accounts].map(([key,account]) => [key,{platform,account,samples:[]}]))
  const record = (account,t,n) => {
    if (finite(n) && finite(t) && t >= start && t <= end) {
      inputs.get(handle(account))?.samples.push({t,followers:n})
    }
  }
  for (const p of posts) for (const s of p.samples ?? []) record(p.account,s.t,s.followers)
  for (const s of c.followerSamples ?? []) if (s.platform === platform) record(s.account,s.t,s.n)
  return fans([...inputs.values()]).map(({account,data}) => {
    const first = data[0]?.n ?? null, final = last(data)?.n ?? null
    return {account,start,end,data,first,last:final,
      change:data.length > 1 && first != null && final != null ? final - first : null}
  })
}
