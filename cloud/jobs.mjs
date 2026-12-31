// Pure per-owner scheduler. Persist the reservation with CAS before any I/O.
// Only the portal owns credentials. Never serialize a provider response here.
import {campaign, discovers, event, feedback, kinds, register, validate, windowStart, windowEnd, words} from '../dist/core.mjs'
import {foundMention} from '../dist/signals.mjs'
import {looksSensitive} from '../dist/csv.mjs'

const vendors = ['twittrapi', 'xpoz', 'tikhub']
const platforms = ['X', '小红书', '公众号']
const features = ['comments', 'readings', 'followers', 'mentions', 'discover']
// Extras never stop the basic numbers when a plan does not include them.
const extras = ['search', 'quotes', 'quoters', 'retweets']
const maxPosts = 200
const transient = ['rate_limit', 'transport', 'unavailable', 'invalid_payload']
const errors = [...transient, 'bad_id', 'missing_credential', 'denied', 'not_found', 'rejected', 'no_data']
const fields = {
  X: ['likes', 'comments', 'reposts', 'quotes', 'bookmarks'],
  小红书: ['likes', 'comments', 'shares', 'saves'],
  公众号: ['reads', 'likes', 'comments', 'shares', 'saves', 'wow']
}
const minute = 60_000
const integer = Number.isSafeInteger
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const timestamp = v => integer(v) && v >= 0 && v < 253402300800000
const check = (ok, code = 'invalid_plan') => { if (!ok) throw new Error(code) }
const distinct = (values, allowed) => Array.isArray(values) && values.length <= allowed.length &&
  new Set(values).size === values.length && values.every(k => allowed.includes(k))
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][\w-]{0,95}$/.test(value) &&
  !Object.hasOwn(Object.prototype, value) && !/^sb_secret_/i.test(value) && !looksSensitive(value, 'commentId')

function text(value, limit = 512, key = '') {
  if (value == null) return ''
  check(typeof value === 'string' && value.length <= limit && !looksSensitive(value, key) &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff\ufffd]/u.test(value) &&
    !/sb_secret_|(?:cookie|signature|sessionid|secret)\s*[:=]|(?:postgres(?:ql)?|redis):\/\//i.test(value))
  return value.trim()
}

function money(value, signed = false) {
  if (value == null) return null
  check(Number.isFinite(value) && (signed || value >= 0) && Math.abs(value) <= 1e12)
  return value
}

// Rebuild the writable fields only. Client history, quota, revisions, errors,
// logs, tokens and arbitrary nested properties never become authoritative.
function makeCampaign(input, old, now) {
  check(input.source === 'api' && !input.demo && validId(input.id))
  check(distinct(input.platforms, platforms) && distinct(input.features, features))
  check(['twittrapi', 'xpoz'].includes(input.xProvider))
  check(!old || (old.state !== 'ended' && old.end > now && old.source === 'api' &&
    (old.xProvider === input.xProvider || !old.posts.some(p => p.platform === 'X'))), 'invalid_state')
  check([input.start, input.end, input.launch, input.finish].every(timestamp) && input.end > now)
  check(integer(input.maxCalls) && input.maxCalls <= 1_000_000 && input.maxCalls > (old?.calls || 0))
  check(integer(input.intervalMinutes) && input.intervalMinutes <= 525600)
  check(integer(input.windowHours) && input.windowHours >= 1 && input.windowHours <= 8760)
  check(Array.isArray(input.posts) && input.posts.length <= 1000 && (input.posts.length > 0 || discovers(input)))
  const whole = (value, fallback, low, high) => {
    value ??= fallback
    check(integer(value) && value >= low && value <= high)
    return value
  }
  const c = campaign({
    id: input.id, source: 'api', now, name: text(input.name),
    platforms: [...input.platforms], features: [...input.features], xProvider: input.xProvider,
    launch: input.launch, finish: input.finish, start: input.start, end: input.end,
    intervalMinutes: input.intervalMinutes, windowHours: input.windowHours, maxCalls: input.maxCalls,
    commentPages: whole(input.commentPages, 1, 1, 10), searchHours: whole(input.searchHours, 6, 1, 168),
    searchAdd: whole(input.searchAdd, 0, 0, 100), searchAdded: old?.searchAdded ?? 0, found: old?.found ?? [],
    checked: old?.checked ?? {}, ...old?.conversion ? {conversion: old.conversion} : {}, ...old?.intake ? {intake: true} : {},
    calls: old?.calls ?? 0, log: old?.log.slice() ?? [], followerSamples: old?.followerSamples ?? [],
    cloud: {lastAt: old?.cloud?.lastAt ?? null, lastAttemptAt: old?.cloud?.lastAttemptAt ?? null,
      error: '', nextAt: null}
  })
  for (const key of ['brand', 'product', 'topic', 'brief', 'keywords', 'searchWords', 'official', 'note']) {
    c[key] = text(input[key], key === 'note' ? 15000 : 4096)
  }
  check(!c.features.includes('discover') || (words(c).length >= 1 && words(c).length <= 5 &&
    words(c).every(w => w.length <= 50 && !w.includes('"'))))
  for (const platform of ['X', '小红书']) c.officials[platform] = text(input.officials?.[platform])
  c.budget = money(input.budget)
  c.extra = money(input.extra) ?? 0
  c.profit = money(input.profit, true)
  c.confirmed = input.confirmed === true
  if (input.weights != null) {
    check(object(input.weights))
    for (const field of Object.keys(c.weights)) {
      c.weights[field] = money(input.weights[field]) ?? 0
      check(c.weights[field] <= 10000)
    }
    check(Object.values(c.weights).some(w => w > 0))
  }
  c.target = money(input.target)
  check(c.target > 0 && c.target <= 1e9)
  const previous = new Map(old?.posts.map(p => [p.id, p]))
  const seen = new Set()
  // The dashboard labels account history by name. Do not merge two distinct
  // profiles with the same display name, or split one profile into aliases.
  const profiles = new Map(), names = new Map()
  function fanIdentity(p) {
    const name = p.account.replace(/^@/, '').toLowerCase()
    check(name && p.userId && (!profiles.has(name) || profiles.get(name) === p.userId) &&
      (!names.has(p.userId) || names.get(p.userId) === name))
    profiles.set(name, p.userId)
    names.set(p.userId, name)
  }
  for (const p of previous.values()) {
    if (p.platform === '小红书' && p.userId && old.followerSamples.some(s =>
      s.platform === p.platform && s.account === p.account)) fanIdentity(p)
  }
  for (const row of input.posts) {
    check(object(row) && validId(row.id) && !seen.has(row.id) && platforms.includes(row.platform))
    seen.add(row.id)
    const prior = previous.get(row.id)
    check(timestamp(row.registered) && (row.published == null || timestamp(row.published)))
    check(Object.hasOwn(kinds, row.kind) && typeof row.kind === 'string')
    const p = register(c, {
      platform: row.platform, url: text(row.url, 2048, 'url'), kind: row.kind,
      account: text(row.account, 160) || prior?.account, title: text(row.title) || prior?.title,
      userId: text(row.userId, 24).toLowerCase(), deal: text(row.deal),
      published: prior?.published ?? row.published ?? null,
      boost: money(row.boost), cost: money(row.cost)
    }, prior?.registered ?? row.registered)
    p.id = row.id
    if (row.boostFrom != null || row.boostTo != null) {
      check(timestamp(row.boostFrom) && (row.boostTo == null ||
        (timestamp(row.boostTo) && row.boostFrom < row.boostTo)))
      p.boostFrom = row.boostFrom
      p.boostTo = row.boostTo ?? null
    }
    check(p.platform !== '公众号' || p.boost == null)
    check(!p.userId || (p.platform === '小红书' && /^[0-9a-f]{24}$/.test(p.userId)))
    if (p.kind === 'official' && c.features.includes('followers')) {
      if (p.platform === 'X') check(/^@?[a-zA-Z0-9_]{1,15}$/.test(p.account))
      if (p.platform === '小红书') fanIdentity(p)
    }
    check(windowStart(c, p) < c.end)
    if (prior) {
      check(p.url === prior.url && p.platform === prior.platform)
      p.samples = prior.samples
      p.feedback = prior.feedback
      if (prior.mentions) p.mentions = prior.mentions
      previous.delete(row.id)
    }
  }
  check(!previous.size && c.followerSamples.every(s => c.start <= s.t && s.t <= c.end))
  return validate(c)
}

// Derive resources from the current posts; an earlier platform timestamp can
// shrink the windows of stats, readings, comments and their shared fan job.
function resources(c) {
  const groups = new Map()
  function add(p, task) {
    const provider = p.platform === 'X' ? c.xProvider : 'tikhub'
    const fan = task === 'followers'
    const identity = fan ? (p.platform === 'X' ? p.account.replace(/^@/, '').toLowerCase() : p.userId) : p.url
    const key = JSON.stringify([provider, p.platform, task, identity])
    if (!groups.has(key)) groups.set(key, {key, provider, platform: p.platform, task, posts: []})
    groups.get(key).posts.push(p)
  }
  for (const p of c.posts) {
    add(p, 'stats')
    if (c.features.includes('readings') && p.platform === '小红书') add(p, 'readings')
    if (c.features.includes('comments')) add(p, 'comments')
    if (c.features.includes('followers') && p.kind === 'official' && p.platform !== '公众号') add(p, 'followers')
    if (c.features.includes('mentions') && p.platform === 'X') {
      add(p, 'retweets')
      add(p, c.xProvider === 'xpoz' ? 'quoters' : 'quotes')
      // XPOZ lists who quoted a post without the wording. Ask for it only when needed.
      if (c.xProvider === 'xpoz' && wordless(p).length) add(p, 'quotes')
    }
  }
  if (discovers(c)) for (const platform of c.platforms) for (const word of words(c)) {
    const provider = platform === 'X' ? c.xProvider : 'tikhub'
    const key = JSON.stringify([provider, platform, 'search', word])
    groups.set(key, {key, provider, platform, task: 'search', word, posts: []})
  }
  return groups
}

const wordless = p => (p.mentions ?? []).filter(m => m.auto && m.kind === '引用' && !m.text && !m.hidden)
const every = (c, group) => group.task === 'search' ? c.searchHours * 60 * minute : c.intervalMinutes * minute
const fresh = now => ({due: now, failures: 0, error: '', ticket: null, attempted: null})
const restart = slot => { slot.ticket = null; slot.cursor = null; slot.page = 1 }
// Keep to the planned times. A late check does not push back the ones after it,
// but two checks are never closer than half an interval.
function planned(slot, now, step) {
  const base = slot.next ?? slot.due ?? now
  return base + Math.max(base > now ? 0 : 1, Math.ceil((now + step / 2 - base) / step)) * step
}

// A post inside its window. A search has no post, only the campaign's own dates.
function livePost(c, group, now) {
  if (group.task === 'search') return c.start <= now && now < c.end ? {url: ''} : undefined
  return group.posts.find(p => windowStart(c, p) <= now && now < windowEnd(c, p))
}

function dueFor(c, group, slot, gate, now) {
  if (slot.due == null) return null
  if (group.task === 'search') {
    const due = Math.max(now, gate, slot.due, c.start)
    return due < c.end ? due : null
  }
  let earliest = Infinity
  for (const post of group.posts) {
    const due = Math.max(now, gate, slot.due, windowStart(c, post))
    if (due < windowEnd(c, post)) earliest = Math.min(earliest, due)
  }
  return Number.isFinite(earliest) ? earliest : null
}

function hint(c, now, error, due) {
  c.cloud.error = error
  c.cloud.nextAt = due
  if (c.end <= now) c.state = 'ended'
}

// No clock or network access. One invocation only sees a single owner's state.
function scan(state, now, providers = vendors) {
  check(timestamp(now) && Array.isArray(providers))
  const ready = []
  let earliest = Infinity
  for (const c of state.campaigns) {
    const plan = state.jobs?.[c.id]
    if (!plan) continue
    let error = '', first = Infinity
    const exhausted = c.calls >= c.maxCalls
    for (const group of resources(c).values()) {
      // Posts found by a search join after the plan was made.
      const slot = plan.slots[group.key] ??= fresh(now)
      const available = providers.includes(group.provider)
      const gate = state.gates?.[group.provider] || 0
      const due = dueFor(c, group, slot, gate, now)
      if (slot.ticket && now >= slot.due) slot.ticket = null
      if (!error && (due != null || slot.error)) {
        error = !available ? 'missing_credential' : slot.error
      }
      if (!available || due == null || exhausted || c.state !== 'active') continue
      first = Math.min(first, due)
      if (due === now) ready.push({group, slot, c, plan})
    }
    earliest = Math.min(earliest, first)
    if (exhausted && c.state === 'active' && !Object.values(plan.slots).some(s => s.ticket)) c.state = 'paused'
    hint(c, now, exhausted ? 'exhausted' : error, Number.isFinite(first) ? first : null)
  }
  return {ready, next: Number.isFinite(earliest) ? earliest : null}
}

export function configure(state, c, now) {
  let next
  check(object(state) && Array.isArray(state.campaigns) && object(c) && timestamp(now))
  const index = state.campaigns.findIndex(item => item.id === c.id)
  const old = state.campaigns[index]
  try { next = makeCampaign(c, old, now) }
  catch (error) { throw new Error(error.message === 'invalid_state' ? 'invalid_state' : 'invalid_plan') }
  state.jobs ??= {}
  const prior = state.jobs[next.id]
  // Disabled features keep their schedule: toggling a checkbox cannot restart
  // a paid operation or erase a rate-limit wait.
  const slots = prior?.slots ?? {}
  for (const slot of Object.values(slots)) restart(slot)
  for (const {key} of resources(next).values()) {
    if (slots[key]?.due == null) slots[key] = fresh(now)
  }
  state.jobs[next.id] = {revision: (prior?.revision ?? 0) + 1, slots}
  if (old) state.campaigns[index] = next
  else state.campaigns.push(next)
  event(next, old ? '更新云端监测' : '启动云端监测', '', now)
  scan(state, now)
  return next
}

// Start tracking a post from the search list, or put it away.
function track(c, item, now, kind = 'unknown') {
  check(c.posts.length < maxPosts, 'limit')
  const p = register(c, {platform: item.platform, url: item.url, account: item.account, title: item.title.slice(0, 200),
    published: item.published ?? null, kind}, now)
  c.found = c.found.filter(x => x !== item)
  return p
}
export function adopt(state, id, itemId, keep, now, kind = 'unknown') {
  const c = state.campaigns.find(item => item.id === id)
  const item = c?.found?.find(x => x.id === itemId && !x.dropped)
  check(c && c.state !== 'ended' && now < c.end && item, 'invalid_state')
  if (keep) {
    const p = track(c, item, now, kind)
    event(c, kind === 'organic' ? '认领自来水' : '加入跟踪', p.title || p.url, now)
  } else item.dropped = true
  scan(state, now)
  return c
}

export function control(state, id, action, now) {
  const c = state.campaigns.find(item => item.id === id)
  const plan = state.jobs?.[id]
  check(c && plan && timestamp(now) && c.state !== 'ended', 'invalid_state')
  const resume = action === 'resume'
  check(action === 'end' || (action === 'pause' && c.state === 'active') ||
    (resume && now < c.end && c.state === 'paused' && c.calls < c.maxCalls), 'invalid_state')
  if (now >= c.end) action = 'end'
  c.state = resume ? 'active' : action === 'pause' ? 'paused' : 'ended'
  plan.revision++
  for (const slot of Object.values(plan.slots)) restart(slot)
  if (resume) {
    for (const slot of Object.values(plan.slots)) {
      if (slot.due == null) Object.assign(slot, fresh(now), {next: null})
    }
  }
  event(c, action === 'end' ? '结束云端监测' : resume ? '恢复云端监测' : '暂停云端监测', '', now)
  scan(state, now)
  return c
}

export function nextDue(state, now, providers = []) {
  return scan(state, now, providers).next
}

export function reserve(state, now, providers = []) {
  const {ready} = scan(state, now, providers)
  // Oldest due operation first, with stats first on ties to discover deadlines.
  ready.sort((a,b) => a.slot.due - b.slot.due ||
    Number(b.group.task === 'stats') - Number(a.group.task === 'stats'))
  if (!ready.length) return null
  const {group, c, slot: lead} = ready[0]
  const p = livePost(c, group, now)
  const fan = group.task === 'followers'
  const job = {provider: group.provider, platform: group.platform, task: group.task,
    url: p.url, account: fan ? p.account : '', userId: fan ? p.userId : ''}
  if (lead.cursor) job.cursor = lead.cursor
  if (group.task === 'search') {
    job.word = group.word
    job.since = new Date(now - 7 * 24 * 60 * minute).toISOString().slice(0, 10)
  }
  if (group.task === 'quotes' && group.provider === 'xpoz') {
    job.accounts = [...new Set(ready.filter(r => r.group.key === group.key).flatMap(r => r.group.posts.flatMap(wordless))
      .map(m => m.account.slice(1).toLowerCase()))]
  }
  const id = crypto.randomUUID()
  const targets = []
  for (const {group: recipient, plan, c, slot} of ready) {
    if (recipient.key !== group.key || (slot.cursor ?? '') !== (lead.cursor ?? '')) continue
    targets.push({id: c.id, key: group.key, revision: plan.revision})
    slot.ticket = id
    slot.attempted = now
    if (!slot.cursor) slot.next = planned(slot, now, every(c, group))
    // Until the answer is saved, this also keeps a lost request from repeating.
    slot.due = Math.max(slot.next, now + 3 * minute)
    c.cloud.lastAttemptAt = now
    c.calls++
  }
  state.requests = (state.requests ?? 0) + 1
  scan(state, now, providers)
  return {id, at: now, job, targets}
}

function unpack(group, result, now) {
  check(object(result))
  const {task, platform, provider} = group
  if (task === 'comments') {
    check(Array.isArray(result.comments) && result.comments.length <= 200)
    return result.comments.map(item => {
      check(object(item) && typeof item.id === 'string' && /^[\w-]{1,128}$/.test(item.id))
      const content = text(item.text, 4096)
      check(content)
      return {id: text(item.id, 128, 'commentId'), text: content}
    })
  }
  if (task === 'search') {
    check(Array.isArray(result.found) && result.found.length <= 50)
    return result.found.flatMap(item => {
      // Skip one odd row, such as a title that contains a link with a token.
      try {
        return [{url: text(item.url, 2048, 'url'), account: text(item.account, 160), title: text(item.title, 300),
          published: item.publishedAt == null ? null : Date.parse(item.publishedAt)}]
          .filter(x => x.published == null || timestamp(x.published) && x.published <= now)
      } catch { return [] }
    })
  }
  if (extras.includes(task)) {
    check(Array.isArray(result.mentions) && Array.isArray(result.ids) && result.ids.length <= 200)
    return {mentions: result.mentions}
  }
  const allowed = task === 'followers' ? ['followers'] : task === 'readings' ? ['reads'] :
    platform === 'X' ? [...fields.X, provider === 'xpoz' ? 'impressions' : 'views'] : fields[platform]
  check(object(result.metrics))
  const metrics = {}
  for (const [key, value] of Object.entries(result.metrics)) {
    check(allowed.includes(key))
    if (value == null) continue
    check(integer(value) && value >= 0)
    metrics[key] = value
  }
  if (!Object.keys(metrics).length) return null
  if (task !== 'stats') return {metrics}
  let published = null
  if (result.publishedAt != null) {
    check(typeof result.publishedAt === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(Z|[+-]\d\d:\d\d)$/.test(result.publishedAt))
    published = Date.parse(result.publishedAt)
    check(timestamp(published) && published <= now)
  }
  return {metrics, account: text(result.account, 160), title: text(result.title), published}
}

function keepMentions(p, list = [], now) {
  let added = 0
  for (const row of list) {
    try {
      check(/^@[A-Za-z0-9_]{1,15}$/.test(row.account) && ['引用', '转发', '评论'].includes(row.kind) &&
        (row.followers == null || integer(row.followers) && row.followers >= 0) && /^\d{1,30}$/.test(row.id))
      const at = row.at == null ? null : Date.parse(row.at)
      if (foundMention(p, {...row, text: text(row.text, 500), at: Number.isFinite(at) ? at : null}, now)) added++
    } catch { /* One unusable row must not hide the others. */ }
  }
  return added
}

function keepFound(c, group, rows, now) {
  const known = new Set([...c.posts, ...c.found].map(x => x.url))
  let added = 0
  for (const row of rows) {
    if (known.has(row.url)) continue
    known.add(row.url)
    const item = {id: crypto.randomUUID(), platform: group.platform, word: group.word, at: now, ...row}
    // Too old to track, or already past the end of the campaign.
    if (now >= windowEnd(c, {published: row.published, registered: now})) continue
    if (c.searchAdded < c.searchAdd && c.posts.length < maxPosts &&
        row.title.toLowerCase().includes(group.word.toLowerCase())) {
      c.found.push(item)
      try {
        track(c, item, now)
        c.searchAdded++
        added++
        continue
      } catch { c.found.pop() }
    }
    if (c.found.filter(x => !x.dropped).length >= 100) continue
    c.found.push(item)
    added++
  }
  // Remember what was put away, so it does not come back, but not for ever.
  const gone = c.found.filter(x => x.dropped)
  if (gone.length > 300) { const old = new Set(gone.slice(0, gone.length - 300)); c.found = c.found.filter(x => !old.has(x)) }
  return added
}

// Returns an error code, or '' after new data was saved. `page.caught` is set
// when a page only repeats what an earlier check already saw.
function apply(c, group, p, result, now, slot, page) {
  const row = unpack(group, result, now)
  if (group.task === 'search') {
    page.added = keepFound(c, group, row, now)
    return ''
  }
  if (extras.includes(group.task)) {
    const {ids} = result
    if (slot.page <= 1 || !slot.page) slot.mark = ids[0] ?? slot.head ?? null
    keepMentions(p, row.mentions, now)
    page.caught = group.provider === 'xpoz' && group.task === 'quotes' ? !wordless(p).length :
      slot.head != null && ids.includes(slot.head)
    return ''
  }
  if (group.task === 'comments' && !row.length && result.next) return ''
  if (!row || Array.isArray(row) && !row.length) return 'no_data'
  if (group.task === 'comments') {
    // A conflict at the end of a page must not leave partially inserted replies.
    const draft = {feedback: p.feedback.slice()}
    for (const {text, id} of row) feedback(draft, text, now, id)
    // These two lists are not sorted by time, so read every page up to the limit.
    page.caught = draft.feedback.length === p.feedback.length && group.provider !== 'xpoz' && group.platform !== '公众号'
    p.feedback = draft.feedback
    if (c.features.includes('mentions')) keepMentions(p, result.mentions, now)
  } else if (group.task === 'followers') {
    const account = p.account
    const prior = c.followerSamples.find(x => x.platform === p.platform &&
      x.account === account && x.t === now)
    if (prior) check(prior.n === row.metrics.followers)
    else c.followerSamples.push({t: now, platform: p.platform, account,
      n: row.metrics.followers, source: group.provider})
  } else {
    const published = row.published == null ? p.published :
      Math.min(row.published, p.published ?? row.published)
    // Persist newly discovered publication even if this response arrived too late.
    if (windowEnd(c, {...p, published}) <= now) {
      p.published = published
      return 'outside_window'
    }
    const previous = p.samples.find(s => s.t === now)
    check(!previous || previous.source === group.provider)
    for (const [k, v] of Object.entries(row.metrics)) check(previous?.[k] == null || previous[k] === v)
    const sample = previous ?? {t: now, source: group.provider}
    Object.assign(sample, row.metrics)
    if (group.task === 'readings') sample.readAt = now
    if (!previous) p.samples.push(sample)
    p.published = published
    if (!p.account && row.account) p.account = row.account
    if (!p.title && row.title) p.title = row.title
  }
  return ''
}

function fail(slot, code, now, step) {
  slot.failures++
  slot.error = code
  const wait = minute * 2 ** Math.min(slot.failures - 1, 3)
  if (transient.includes(code) && slot.failures <= 3) slot.due = now + wait
  // A later page is a bonus. Give up on it and begin again next time.
  else if (slot.cursor && code !== 'denied') endRound(slot, now, step)
  // Busy or unreachable services recover by themselves: try once per round.
  else if (['rate_limit', 'transport', 'unavailable'].includes(code)) endRound(slot, now, step)
  else slot.due = null
  return wait
}
function endRound(slot, now, step) {
  slot.cursor = null
  slot.page = 1
  if (!(slot.next > now)) slot.next = planned(slot, now, step)
  slot.due = slot.next
}

const captions = {stats: '帖子指标', comments: '评论', readings: '阅读', followers: '官号粉丝',
  search: '找新帖', quotes: '引用', quoters: '引用', retweets: '转发'}

export function settle(state, ticket, result, errorCode, now) {
  check(object(ticket) && validId(ticket.id) && Array.isArray(ticket.targets) &&
    timestamp(ticket.at) && timestamp(now) && now >= ticket.at, 'invalid_ticket')
  // Errors are allowlisted; never log remote messages or raw response details.
  const error = !errorCode ? '' : errors.includes(errorCode) ? errorCode : 'invalid_payload'
  let settled = 0
  const denied = new Set()
  for (const target of ticket.targets) {
    const c = state.campaigns.find(p => p.id === target.id)
    const plan = state.jobs?.[target.id]
    if (!c || !plan || plan.revision !== target.revision || c.state !== 'active') continue
    const slot = plan.slots[target.key]
    if (!slot || slot.ticket !== ticket.id || slot.attempted !== ticket.at) continue
    const group = resources(c).get(target.key)
    if (!group) continue
    slot.ticket = null
    const p = livePost(c, group, now)
    if (!p) continue
    const step = every(c, group), page = {caught: false}
    let code = error
    if (!code) {
      try { code = apply(c, group, p, result, now, slot, page) }
      catch { code = 'invalid_payload' }
    }
    if (!code || code === 'no_data' || code === 'outside_window') {
      slot.failures = 0
      slot.error = code
      const pages = group.task === 'search' ? 1 : c.commentPages ?? 1
      if (!code && typeof result.next === 'string' && result.next.length <= 8192 &&
          !page.caught && (slot.page ?? 1) < pages) {
        slot.cursor = result.next
        slot.page = (slot.page ?? 1) + 1
        slot.due = now
      } else {
        if (!code && group.provider === 'xpoz' && group.task === 'quotes') {
          for (const m of group.posts.flatMap(wordless)) m.text = '（没有查到原话）'
        }
        if (slot.mark) { slot.head = slot.mark; slot.mark = null }
        endRound(slot, now, step)
      }
      if (!code) c.cloud.lastAt = now
    } else {
      const wait = fail(slot, code, now, step)
      if (code === 'rate_limit') {
        state.gates ??= {}
        state.gates[group.provider] = Math.max(state.gates[group.provider] || 0, now + wait)
      }
      if (code === 'denied' && !extras.includes(group.task)) denied.add(group.provider)
    }
    const detail = group.platform + ' · ' + captions[group.task] + (page.added ? ' · ' + page.added + ' 篇' : '') + (code ? ' · ' + code : '')
    event(c, code ? '云端采集未更新' : '云端采集成功', detail, now)
    settled++
  }
  for (const c of state.campaigns) {
    if (!denied.size || c.state !== 'active' || !state.jobs?.[c.id]) continue
    const plan = state.jobs[c.id]
    let affected = false, other = false
    for (const group of resources(c).values()) {
      if (!denied.has(group.provider)) { other = true; continue }
      const slot = plan.slots[group.key] ??= fresh(now)
      Object.assign(slot, {error: 'denied', due: null, ticket: null})
      affected = true
    }
    if (affected && !other) {
      c.state = 'paused'
      plan.revision++
    }
  }
  scan(state, now)
  return settled
}
