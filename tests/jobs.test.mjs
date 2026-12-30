// These are scheduler fixtures only. No addresses are opened or credentials used.
import test from 'node:test'
import assert from 'node:assert/strict'
import {campaign, register} from '../dist/core.mjs'
import {configure, control, nextDue, reserve, settle} from '../cloud/jobs.mjs'

const now = Date.UTC(2030, 0, 1)
const minute = 60_000, hour = 60 * minute
const services = ['twittrapi', 'tikhub', 'xpoz']
const urls = {
  X: 'https://x.com/demo/status/11',
  小红书: 'https://www.xiaohongshu.com/explore/' + 'a'.repeat(24),
  公众号: 'https://mp.weixin.qq.com/s/fixture-A'
}
const workspace = () => ({campaigns: []})
function draft(opts = {}) {
  const c = campaign({source: 'api', now, name: '离线测试', platforms: ['X'],
    launch: now, finish: now + 4 * hour, start: now, end: now + 4 * hour,
    intervalMinutes: 5, windowHours: 2, ...opts})
  for (const platform of c.platforms) {
    register(c, {platform, url: urls[platform], kind: 'official',
      account: platform === 'X' ? '@FixtureDemo' : '演示账号',
      userId: platform === '小红书' ? 'b'.repeat(24) : ''}, now)
  }
  return c
}
function plan(opts) {
  const state = workspace()
  const c = configure(state, draft(opts), now)
  return {state, c, p: c.posts[0]}
}
function perform(state, result, code = '', at = now) {
  const ticket = reserve(state, at, services)
  assert.ok(ticket)
  assert.equal(settle(state, ticket, result, code, at), ticket.targets.length)
  return ticket.job
}

test('cloud configuration is an allowlist and does not trust local history or credits', () => {
  const state = workspace()
  const input = draft({state: 'ended', calls: 200, log: ['untrusted'], followerSamples: ['untrusted'],
    cloud: {lastAt: now, error: 'untrusted'}, key: 'untrusted', officials: {other: 'untrusted'}})
  Object.assign(input.posts[0], {error: 'untrusted', samples: [{}], feedback: [{}], arbitrary: 'untrusted'})
  input.weights.hidden = 'untrusted'
  const c = configure(state, input, now)
  assert.equal(c.calls, 0)
  assert.equal(c.state, 'active')
  assert.deepEqual(c.followerSamples, [])
  assert.deepEqual(c.posts[0].samples, [])
  assert.deepEqual(c.posts[0].feedback, [])
  assert.equal(c.posts[0].url, 'https://x.com/i/status/11')
  assert.equal(JSON.stringify(state).includes('untrusted'), false)
  assert.deepEqual(c.cloud, {lastAt: null, lastAttemptAt: null, nextAt: now, error: ''})
})

test('invalid inputs fail atomically, including duplicate canonical posts and unsafe identifiers', () => {
  const state = workspace()
  const input = draft(), p = input.posts[0]
  for (const invalid of [
    {source: 'csv'}, {demo: true}, {intervalMinutes: 4}, {windowHours: -1}, {maxCalls: 0},
    {id: 'constructor'}, {id: '__proto__'}, {features: ['any']}, {platforms: ['B站']},
    {xProvider: 'other'}, {name: 'password=placeholder'}, {topic: 'cookie: fake'},
    {posts: []}, {posts: [p, {...p, id: 'another', url: 'https://twitter.com/demo/status/11?s=1'}]},
    {posts: [{...p, url: 'https://example.org/path'}]},
    {posts: [{...p, registered: NaN}]}, {posts: [{...p, kind: 'other'}]},
    {features: ['followers'], posts: [{...p, account: ''}]}
  ]) {
    assert.throws(() => configure(state, {...input, ...invalid}, now), /^Error: invalid_plan$/)
    assert.deepEqual(state, workspace())
  }
})

test('editing preserves observations, review state, log, quota and the due date', () => {
  const {state, c, p} = plan({features: ['comments', 'followers']})
  perform(state, {metrics: {likes: 0, views: 10}})
  perform(state, {comments: [{id: 'c1', text: '怎么导出？'}]})
  perform(state, {metrics: {followers: 20}})
  p.feedback[0].done = true
  const revised = structuredClone(c)
  Object.assign(revised, {name: '改名', calls: 0, log: [], followerSamples: []})
  Object.assign(revised.posts[0], {samples: [], feedback: [], registered: now + hour})
  const next = configure(state, revised, now + 1)
  assert.equal(next.name, '改名')
  assert.equal(state.campaigns.length, 1)
  assert.equal(next.calls, 3)
  assert.equal(next.log.length, 5)
  assert.equal(next.followerSamples[0].n, 20)
  assert.equal(next.posts[0].registered, now)
  assert.equal(next.posts[0].samples[0].likes, 0)
  assert.equal(next.posts[0].feedback[0].done, true)
  assert.equal(next.cloud.nextAt, now + 5 * minute)
  assert.throws(() => configure(state, {...revised, xProvider: 'xpoz'}, now + 1), /invalid_state/)
  assert.throws(() => configure(state, {...revised, posts: [{...p, url: 'https://x.com/i/status/22'}]}, now + 1))
  assert.throws(() => configure(state, {...revised, posts: [{...p, id: 'replaced'}]}, now + 1))
  assert.throws(() => configure(state, {...revised, start: now + 1}, now + 1))
  register(revised, {platform: 'X', url: 'https://x.com/i/status/22'}, now + 1)
  const withPost = configure(state, revised, now + 1)
  assert.equal(withPost.posts.length, 2)
  assert.equal(reserve(state, now + 1, services).job.url, 'https://x.com/i/status/22')
})

test('three platforms produce separate tasks and retain real source and metric semantics', () => {
  const {state, c} = plan({platforms: ['X', '小红书', '公众号'],
    features: ['comments', 'readings', 'followers'], xProvider: 'xpoz'})
  const tasks = []
  for (let i = 0; i < 9; i++) {
    const ticket = reserve(state, now, services)
    const {task, platform, provider, account, userId} = ticket.job
    tasks.push(platform + task)
    assert.equal(provider, platform === 'X' ? 'xpoz' : 'tikhub')
    if (task === 'followers') {
      if (platform === 'X') assert.equal(account, '@FixtureDemo')
      else assert.equal(userId, 'b'.repeat(24))
    }
    const metrics = task === 'followers' ? {followers: 4} : task === 'readings' ? {reads: 10} :
      platform === '公众号' ? {reads: 23, wow: 2} : platform === 'X' ? {impressions: 12} : {saves: 1}
    const result = task === 'comments' ? {comments: [{id: 'c1', text: '使用方便'}]} :
      {metrics, publishedAt: new Date(now - minute).toISOString(), title: '测试首发'}
    settle(state, ticket, result, null, now)
  }
  assert.deepEqual(tasks.sort(), ['Xstats','Xcomments','Xfollowers','小红书stats','小红书readings',
    '小红书comments','小红书followers','公众号stats','公众号comments'].sort())
  assert.equal(reserve(state, now, services), null)
  assert.equal(c.calls, 9)
  assert.equal(c.cloud.error, '')
  assert.equal(c.followerSamples.length, 2)
  assert.equal(c.posts.every(p => p.feedback.length === 1 && p.published === now - minute), true)
  assert.deepEqual(c.posts[0].samples, [{source: 'xpoz', t: now, impressions: 12}])
  assert.deepEqual(c.posts[1].samples, [{source: 'tikhub', t: now, saves: 1, reads: 10, readAt: now}])
  assert.deepEqual(c.posts[2].samples, [{source: 'tikhub', t: now, reads: 23, wow: 2}])
})

test('one post request can benefit two due campaigns while preserving per-owner isolation', () => {
  const {state, c} = plan()
  const second = configure(state, draft({intervalMinutes: 10}), now)
  const other = plan()
  const ticket = reserve(state, now, services)
  assert.equal(ticket.targets.length, 2)
  assert.equal(reserve(state, now, services), null)
  assert.equal(state.requests, 1)
  assert.equal(c.calls, 1)
  assert.equal(second.calls, 1)
  const reread = JSON.parse(JSON.stringify(state))
  reread.campaigns[0].note = '独立笔记'
  assert.equal(settle(reread, ticket, {metrics: {views: 50}}, '', now), 2)
  assert.equal(settle(reread, ticket, {metrics: {views: 55}}, '', now), 0)
  assert.equal(reread.campaigns[0].note, '独立笔记')
  assert.equal(reread.campaigns[1].posts[0].samples[0].views, 50)
  assert.equal(reserve(reread, now + 5 * minute, services).targets.length, 1)
  assert.equal(settle(other.state, ticket, {metrics: {views: 60}}, '', now), 0)
  assert.equal(other.c.calls, 0)
  assert.deepEqual(other.p.samples, [])
})

test('fan monitoring coalesces case-insensitive handles, never across vendors', () => {
  const state = workspace()
  const a = draft({features: ['followers']})
  register(a, {platform: 'X', account: 'fixturedemo', kind: 'official', url: 'https://x.com/i/status/22'}, now)
  const first = configure(state, a, now)
  const second = configure(state, draft({features: ['followers']}), now)
  const third = configure(state, draft({features: ['followers'], xProvider: 'xpoz'}), now)
  for (let i = 0; i < 5; i++) {
    const ticket = reserve(state, now, services)
    const {task, provider} = ticket.job
    const metrics = task === 'stats' ? {likes: 1} : {followers: provider === 'xpoz' ? 2 : 3}
    settle(state, ticket, {metrics}, '', now)
  }
  assert.equal(reserve(state, now, services), null)
  assert.equal(state.requests, 5)
  assert.deepEqual([first, second, third].map(c => c.calls), [3, 2, 2])
  assert.deepEqual([first, second, third].map(c => c.followerSamples.map(s => s.n)), [[3], [3], [2]])
})

test('missing credentials defer work without spending any quota', () => {
  const {state, c} = plan()
  assert.equal(nextDue(state, now, []), null)
  assert.equal(reserve(state, now), null)
  assert.equal(reserve(state, now, ['xpoz']), null)
  assert.equal(c.cloud.error, 'missing_credential')
  assert.equal(c.calls, 0)
  assert.equal(nextDue(state, now, services), now)
  assert.equal(c.cloud.error, '')
})

test('registration, publication and campaign bounds jointly determine eligibility', () => {
  const state = workspace()
  const input = draft({start: now + minute, windowHours: 1})
  Object.assign(input.posts[0], {published: now - 50 * minute, registered: now + 7 * minute})
  const c = configure(state, input, now)
  assert.equal(nextDue(state, now, services), now + 7 * minute)
  assert.equal(reserve(state, now + 6 * minute, services), null)
  perform(state, {metrics: {likes: 9}}, '', now + 7 * minute)
  assert.equal(nextDue(state, now + 7 * minute, services), null)
  assert.equal(reserve(state, now + 10 * minute, services), null)
  assert.equal(c.calls, 1)
  assert.equal(nextDue(state, c.end, services), null)
  assert.equal(c.state, 'ended')
})

test('a discovered old publication stops all related tasks before further charges', () => {
  const {state, c, p} = plan({features: ['comments','followers']})
  perform(state, {metrics: {likes: 7}, publishedAt: new Date(now - 3 * hour).toISOString()})
  assert.equal(c.cloud.lastAt, null)
  assert.equal(c.cloud.error, 'outside_window')
  assert.equal(p.published, now - 3 * hour)
  assert.deepEqual(p.samples, [])
  assert.equal(reserve(state, now, services), null)
  assert.equal(c.calls, 1)
})

test('pause, resume, edits and end invalidate prior reservations without refunding requests', () => {
  const {state, c, p} = plan()
  const second = configure(state, draft(), now)
  const ticket = reserve(state, now, services)
  control(state, c.id, 'pause', now)
  control(state, c.id, 'resume', now)
  assert.equal(settle(state, ticket, {metrics: {likes: 6}}, '', now + 1), 1)
  assert.deepEqual(p.samples, [])
  assert.equal(second.posts[0].samples.length, 1)
  assert.equal(c.calls, 1)
  const at = now + 5 * minute
  const next = reserve(state, at, services)
  configure(state, c, at)
  assert.equal(settle(state, next, {metrics: {likes: 7}}, '', at), 0)
  const updated = state.campaigns[0]
  assert.equal(updated.calls, 2)
  control(state, c.id, 'end', at)
  assert.throws(() => control(state, c.id, 'resume', at), /invalid_state/)
  assert.throws(() => configure(state, c, at), /invalid_state/)
  assert.equal(updated.cloud.nextAt, null)
})

test('quota is charged on reservation; final result survives and resubmission cannot erase cost', () => {
  const {state, c, p} = plan({maxCalls: 1, features: ['comments']})
  const ticket = reserve(state, now, services)
  assert.equal(nextDue(state, now, services), null)
  assert.equal(reserve(state, now, services), null)
  assert.equal(c.calls, 1)
  assert.equal(settle(state, ticket, {metrics: {likes: 5}}, '', now + 1), 1)
  assert.equal(p.samples[0].likes, 5)
  assert.equal(c.state, 'paused')
  assert.equal(c.cloud.error, 'exhausted')
  assert.throws(() => control(state, c.id, 'resume', now + 2))
  assert.throws(() => configure(state, {...c, calls: 0}, now + 2))
  const revised = configure(state, {...c, calls: 0, maxCalls: 2}, now + 2)
  assert.equal(revised.calls, 1)
  assert.equal(reserve(state, now + 2, services).job.task, 'comments')
  assert.equal(revised.calls, 2)
})

test('failed attempts use bounded backoff and require manual recovery after the retry limit', () => {
  const {state, c, p} = plan()
  let at = now
  for (const delay of [1, 2, 4, null]) {
    perform(state, null, 'transport', at)
    assert.equal(c.cloud.error, 'transport')
    assert.equal(c.cloud.lastAttemptAt, at)
    assert.equal(nextDue(state, at, services), delay ? at + delay * minute : null)
    if (delay) {
      at += delay * minute
      assert.equal(reserve(state, at - 1, services), null)
    }
  }
  assert.deepEqual(p.samples, [])
  assert.equal(c.calls, 4)
  control(state, c.id, 'pause', at)
  control(state, c.id, 'resume', at)
  perform(state, {metrics: {likes: 1}}, '', at)
  assert.equal(c.cloud.lastAt, at)
  assert.equal(c.cloud.error, '')
})

test('rate limits block a vendor across campaigns but do not block unrelated providers', () => {
  const {state, c} = plan({platforms: ['小红书','公众号']})
  const other = configure(state, draft(), now)
  assert.equal(perform(state, null, 'rate_limit').provider, 'tikhub')
  control(state, c.id, 'pause', now)
  control(state, c.id, 'resume', now)
  assert.equal(perform(state, {metrics: {views: 0}}).provider, 'twittrapi')
  assert.equal(other.calls, 1)
  assert.equal(c.calls, 1)
  assert.equal(nextDue(state, now, services), now + minute)
  assert.equal(reserve(state, now + minute, services).job.provider, 'tikhub')
})

test('denial suspends all tasks that require the same authorization until explicit restart', () => {
  const {state, c} = plan({features: ['comments']})
  const b = draft({features: ['followers']})
  b.posts[0].url = 'https://x.com/i/status/12'
  const second = configure(state, b, now)
  perform(state, null, 'denied')
  assert.equal(c.state, 'paused')
  assert.equal(c.cloud.error, 'denied')
  assert.equal(second.state, 'paused')
  assert.equal(second.calls, 0)
  assert.equal(nextDue(state, now, services), null)
  control(state, c.id, 'resume', now)
  assert.equal(nextDue(state, now, services), now)
})

test('no data and partial results do not imply zeros, coerce types or reuse old values', () => {
  const {state, c, p} = plan()
  perform(state, {metrics: {likes: null}})
  assert.deepEqual(p.samples, [])
  assert.equal(c.cloud.error, 'no_data')
  assert.equal(c.cloud.nextAt, now + 5 * minute)
  perform(state, {metrics: {likes: 0, comments: null}}, '', now + 5 * minute)
  perform(state, {metrics: {views: 11}}, '', now + 10 * minute)
  assert.deepEqual(p.samples, [
    {likes: 0, source: 'twittrapi', t: now + 5 * minute},
    {views: 11, source: 'twittrapi', t: now + 10 * minute}
  ])
  assert.equal(c.cloud.error, '')
})

test('invalid payloads and arbitrary provider errors are rejected without persisting text', () => {
  for (const result of [
    {metrics: {likes: -1}}, {metrics: {likes: 0.5}}, {metrics: {likes: '3'}},
    {metrics: {likes: Number.MAX_SAFE_INTEGER + 1}}, {metrics: {impressions: 2}},
    {metrics: {likes: 1}, title: 'cookie: untrusted'}, {metrics: {likes: 2}, publishedAt: 'invalid'}, null
  ]) {
    const {state, c, p} = plan()
    perform(state, result, result ? '' : 'untrusted')
    assert.equal(c.cloud.error, 'invalid_payload')
    assert.deepEqual(p.samples, [])
    assert.equal(JSON.stringify(state).includes('untrusted'), false)
  }
})

test('comment pages are idempotent and conflicts reject the entire page', () => {
  const {state, c, p} = plan({features: ['comments']})
  const reply = {id: 'a', text: '请问怎么导出？'}
  perform(state, {metrics: {comments: 7}})
  perform(state, {comments: [reply, reply]})
  assert.equal(p.feedback.length, 1)
  assert.equal(p.feedback[0].flag, true)
  const at = now + 5 * minute
  perform(state, {metrics: {comments: 8}}, '', at)
  perform(state, {comments: [{id: 'b', text: '另一条'}, {...reply, text: '同一个编号的冲突'}]}, '', at)
  assert.equal(c.cloud.error, 'invalid_payload')
  assert.equal(p.feedback.length, 1)
  assert.equal(p.feedback[0].text, reply.text)
  assert.equal(p.samples.at(-1).comments, 8)
})

test('a shared nickname cannot merge unrelated profile IDs in one fan series', () => {
  const input = draft({platforms: ['小红书'], features: ['followers']})
  const extra = {platform: '小红书', url: 'https://www.xiaohongshu.com/explore/' + 'c'.repeat(24),
    kind: 'official', account: input.posts[0].account, userId: 'd'.repeat(24)}
  register(input, extra, now)
  assert.throws(() => configure(workspace(), input, now), /invalid_plan/)
  input.posts[1].userId = input.posts[0].userId
  const state = workspace()
  const c = configure(state, input, now)
  perform(state, {metrics: {likes: 1}})
  perform(state, {metrics: {likes: 2}})
  perform(state, {metrics: {followers: 50}})
  assert.equal(c.followerSamples.length, 1)
  const revised = structuredClone(c)
  for (const p of revised.posts) p.userId = extra.userId
  assert.throws(() => configure(state, revised, now + 1), /invalid_plan/)
})

test('a crashed request is not refunded or immediately retried, and an old ticket cannot overwrite a newer one', () => {
  const {state, c, p} = plan({maxCalls: 2})
  const lost = reserve(state, now, services)
  assert.equal(reserve(state, now + minute, services), null)
  const at = now + 5 * minute
  const replacement = reserve(state, at, services)
  assert.equal(settle(state, lost, {metrics: {likes: 1}}, '', at), 0)
  assert.equal(settle(state, replacement, {metrics: {likes: 4}}, '', at + 1), 1)
  assert.equal(c.calls, 2)
  assert.equal(c.state, 'paused')
  assert.deepEqual(p.samples, [{source: 'twittrapi', t: at + 1, likes: 4}])
})

test('a response crossing the window boundary is discarded, including during key replacement', () => {
  const {state, c, p} = plan({end: now + minute})
  const ticket = reserve(state, now, services)
  assert.equal(settle(state, ticket, {metrics: {likes: 1}}, '', now + minute), 0)
  assert.deepEqual(p.samples, [])
  assert.equal(c.state, 'ended')
  const other = plan({end: now + minute})
  control(other.state, other.c.id, 'pause', now + minute)
  assert.equal(other.c.state, 'ended')
  assert.equal(nextDue(other.state, now + minute, services), null)
})
