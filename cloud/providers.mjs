import {rules} from '../dist/signals.mjs'

// Edge-only adapter. API contracts and field references mirror collector/china.py
// and collector/twitter.py. One job makes at most one HTTP request.
export async function collectOne(job, key, transport = fetch) {
  class Failure extends Error {}
  const fail = code => { throw new Failure(code) }
  const check = (condition, code = 'invalid_payload') => { if (!condition) fail(code) }
  const object = x => x !== null && typeof x === 'object' && !Array.isArray(x)
  const first = (obj, ...fields) => fields.map(k => obj?.[k]).find(v => v != null)
  const isOff = v => [false, 0, '0', 'false', 'False'].includes(v)
  const counter = n => {
    if (n == null || n === '') return undefined
    if (typeof n === 'string' && /^\d{1,16}$/.test(n)) n = Number(n)
    check(Number.isSafeInteger(n) && n >= 0)
    return n
  }
  const observation = (raw, meta = {}) => {
    const metrics = {}
    for (const [name, value] of Object.entries(raw)) {
      const n = counter(value)
      if (n != null) metrics[name] = n
    }
    check(Object.keys(metrics).length, 'no_data')
    return {metrics, ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v))}
  }
  const text = (s, max) => {
    if (typeof s !== 'string') return ''
    s = s.trim()
    if (s.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ud800-\udfff\ufffd]/u.test(s)) return ''
    if (/\bbearer\s+|(?:api[_-]?key|password|token|authorization|cookie|client[_-]?secret|signature|sessionid)\s*[:=]|\b(?:ghp_|github_pat_|sk-)[a-z0-9_-]{16,}/i.test(s)) return ''
    return s
  }
  // Date.parse alone can silently roll an impossible date into the next month.
  function moment(stamp) {
    if (typeof stamp !== 'string') return undefined
    const iso = stamp.match(/^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/)
    const twitterTime = stamp.match(/^[A-Za-z]{3} ([A-Za-z]{3}) (\d\d) (?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d [+-]\d{4} (\d{4})$/)
    const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
    const date = iso?.[1] || (twitterTime &&
      twitterTime[3] + '-' + String(1 + months.indexOf(twitterTime[1])).padStart(2,'0') + '-' + twitterTime[2])
    return date && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date) &&
      Number.isFinite(Date.parse(stamp)) ? new Date(stamp).toISOString() : undefined
  }
  const epoch = value => {
    const ts = String(value)
    return /^1\d{9}(?:\d{3})?$/.test(ts) ? new Date(Number(ts) * (ts.length === 10 ? 1000 : 1)).toISOString() : undefined
  }
  // A page cursor is opaque. Keep it only if it is short text and has moved on.
  const following = value => typeof value === 'string' && value && value.length <= 8192 &&
    !/[\x00-\x1f\x7f]/.test(value) && value !== job.cursor ? {next: value} : {}
  const handle = /^[a-z0-9_]{1,15}$/i
  const noteId = /^[a-f0-9]{24}$/
  function target() {
    check(object(job), 'bad_id')
    const {provider, task, platform, url, cursor} = job
    check(cursor == null || (typeof cursor === 'string' && cursor.length <= 8192), 'bad_id')
    if (task === 'search') return searchTarget()
    check(typeof url === 'string' && url.length <= 2048 && !/[^\x21-\x7e]|[\\#]/.test(url), 'bad_id')
    check(['stats', 'readings', 'comments', 'followers', 'quotes', 'quoters', 'retweets'].includes(task), 'bad_id')
    if (platform === 'X') {
      check(['twittrapi', 'xpoz'].includes(provider) && task !== 'readings', 'bad_id')
      const match = url.match(/^https:\/\/x\.com\/([a-zA-Z0-9_]{1,15})\/status\/([1-9]\d{0,19})$/)
      check(match, 'bad_id')
      const owner = match[1] === 'i' ? '' : match[1].toLowerCase()
      let id = match[2]
      if (task === 'followers') {
        check(job.account == null || typeof job.account === 'string', 'bad_id')
        id = (job.account || owner).replace(/^@/, '').toLowerCase()
        check(handle.test(id) && (!owner || id === owner), 'bad_id')
      }
      if (['quoters', 'retweets'].includes(task) && provider === 'xpoz') {
        return {id, owner, endpoint: 'https://api.xpoz.ai/api/data/twitter/posts/' + id + '/interacting-users/live',
          params: {interactionType: task === 'quoters' ? 'quoters' : 'retweeters',
            fields: 'id,username,followersCount,protected', ...cursor ? {cursor} : {}}}
      }
      check(task !== 'quoters', 'bad_id')
      if (provider === 'xpoz') {
        const fields = {
          quotes: 'id,authorUsername,createdAt,text,isRetweet,deleted,suspended',
          stats: 'id,authorUsername,createdAt,text,likeCount,replyCount,retweetCount,quoteCount,bookmarkCount,impressionCount,isRetweet,deleted,suspended',
          followers: 'username,followersCount,protected',
          comments: 'id,replyToTweetId,text,isRetweet,deleted,suspended'
        }
        const path = task === 'followers' ? 'users/' : 'posts/'
        const suffix = {comments: '/comments/live', quotes: '/quotes/live'}[task] ?? '/live'
        return {id, owner, endpoint: 'https://api.xpoz.ai/api/data/twitter/' + path + id + suffix,
          params: {fields: fields[task], ...cursor ? {cursor} : {}}}
      }
      const list = {comments: 'replies', quotes: 'quotes', retweets: 'retweets'}[task]
      const path = task === 'followers' ? '/user/by/username/' + id :
        list ? '/tweet/' + id + '/' + list : '/simpletweet/' + id
      return {id, owner, endpoint: 'https://api.twittrapi.com' + path,
        params: list ? {format: 'simple', rankingMode: 'Recency', ...cursor ? {cursor} : {}} : {}}
    }
    check(provider === 'tikhub', 'bad_id')
    const origin = 'https://api.tikhub.io/api/v1/'
    if (platform === '公众号') {
      check(['stats', 'comments'].includes(task), 'bad_id')
      if (!/^https:\/\/mp\.weixin\.qq\.com\/s\/[\w-]{5,128}$/.test(url)) {
        check(url.startsWith('https://mp.weixin.qq.com/s?'), 'bad_id')
        const entries = [...new URL(url).searchParams]
        check(entries.map(([name]) => name).join(',') === '__biz,idx,mid,sn' &&
          entries.every(([, v]) => /^[\w.+=-]{1,256}$/.test(v)) &&
          /^\d+$/.test(entries[1][1]) && /^\d+$/.test(entries[2][1]), 'bad_id')
      }
      return {id: url, endpoint: origin + 'wechat_mp/v2/fetch_article_' + task,
        body: {url, raw: task === 'stats', ...cursor ? {buffer: cursor} : {}}}
    }
    const match = url.match(/^https:\/\/www\.xiaohongshu\.com\/explore\/([a-f0-9]{24})$/)
    check(platform === '小红书' && match, 'bad_id')
    const prefix = origin + 'xiaohongshu/app_v2/'
    if (task === 'followers') {
      const id = typeof job.userId === 'string' ? job.userId.toLowerCase() : ''
      check(noteId.test(id), 'bad_id')
      return {id, endpoint: prefix + 'get_user_info', params: {user_id: id}}
    }
    const id = match[1]
    if (task === 'readings') {
      return {id, endpoint: origin + 'xiaohongshu/pgy/get_note_detail', body: {note_id: id}}
    }
    if (task === 'comments') {
      return {id, endpoint: prefix + 'get_note_comments',
        params: {note_id: id, index: '0', sort_strategy: 'latest_v2', ...cursor ? notePage(cursor) : {}}}
    }
    return {id, endpoint: prefix + 'get_note_detail', params: {note_id: id}}
  }
  // Xiaohongshu needs three values to open the next page. They travel as one.
  function notePage(value) {
    const [cursor, index, pageArea] = JSON.parse(value)
    check([cursor, index, pageArea].every(v => typeof v === 'string'), 'bad_id')
    return {cursor, index, pageArea}
  }
  // Newest public posts that contain a word, from the last seven days.
  function searchTarget() {
    const {provider, platform, word, since} = job
    check(typeof word === 'string' && word.trim() === word && word.length > 0 && word.length <= 50 &&
      !/[\x00-\x1f\x7f"]/.test(word) && /^\d{4}-\d\d-\d\d$/.test(since), 'bad_id')
    if (platform === 'X' && provider === 'twittrapi') return {endpoint: 'https://api.twittrapi.com/search',
      params: {searchItem: '"' + word + '" -filter:replies -filter:retweets since:' + since, category: 'Latest', format: 'simple'}}
    if (platform === 'X' && provider === 'xpoz') return {endpoint: 'https://api.xpoz.ai/api/data/twitter/posts/live',
      params: {q: '"' + word + '"', since, sortBy: 'latest',
        fields: 'id,authorUsername,createdAt,text,isRetweet,replyToTweetId,deleted,suspended'}}
    check(provider === 'tikhub' && ['小红书', '公众号'].includes(platform), 'bad_id')
    const origin = 'https://api.tikhub.io/api/v1/'
    if (platform === '小红书') return {endpoint: origin + 'xiaohongshu/app_v2/search_notes',
      params: {keyword: word, page: '1', sort_type: 'time_descending', time_filter: '一周内'}}
    return {endpoint: origin + 'wechat_search/v2/fetch_search',
      body: {keyword: word, business_type: 'article', sort: 'latest', publish_time: 'week', raw: false}}
  }

  const status = code => {
    if ([401, 402, 403].includes(code)) fail('denied')
    if ([404, 410].includes(code)) fail('not_found')
    if (code === 429) fail('rate_limit')
    if ([408, 425].includes(code) || code >= 500) fail('unavailable')
  }
  async function request(route, signal) {
    const target = new URL(route.endpoint)
    if (route.params) target.search = new URLSearchParams(route.params).toString()
    const body = route.body ? JSON.stringify(route.body) : undefined
    const auth = job.provider === 'twittrapi' ? {'X-API-KEY': key} : {Authorization: 'Bearer ' + key}
    check(!target.href.includes(key) && !body?.includes(key), 'rejected')
    let raw = ''
    const maxBytes = 4 * 1024 * 1024
    try {
      const res = await transport(target.href, {
        method: body ? 'POST' : 'GET', body, signal, redirect: 'manual', credentials: 'omit',
        headers: {Accept: 'application/json', 'Content-Type': 'application/json', ...auth}
      })
      check(!res.redirected, 'rejected')
      status(res.status)
      check(res.status === 200, 'rejected')
      check(!(Number(res.headers.get('content-length')) > maxBytes), 'rejected')
      check(res.body, 'no_data')
      const reader = res.body.getReader()
      const decoder = new TextDecoder('utf-8', {fatal: true})
      let size = 0
      for (;;) {
        const {done, value} = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > maxBytes) {
          reader.cancel().catch(() => {})
          fail('rejected')
        }
        raw += decoder.decode(value, {stream: true})
      }
      raw += decoder.decode()
    } catch (error) {
      if (error instanceof Failure) throw error
      fail('transport')
    }
    check(raw.trim(), 'no_data')
    check(!raw.includes(key), 'rejected')
    // Preserve unquoted 64-bit reply/post IDs before JSON.parse rounds them.
    // The numeric validator still rejects counters beyond MAX_SAFE_INTEGER.
    const lossless = raw.replace(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g,
      token => /^\d{16,}$/.test(token) ? '"' + token + '"' : token)
    const data = JSON.parse(lossless)
    check(object(data))
    check(!JSON.stringify(data).includes(key), 'rejected')
    return data
  }

  function verify(obj, names, id) {
    if (object(obj)) for (const field of names) {
      if (obj[field] != null) check(String(obj[field]) === id)
    }
  }
  // Only accounts with a large following are ever named in a result.
  function big(row, kind, author = row.author) {
    const followers = counter(author?.counts?.followers)
    if (!(followers >= rules.bigAccount) || !handle.test(author.username ?? '')) return []
    return [{id: String(row.id), account: '@' + author.username, followers, kind,
      at: moment(row.createdAt), text: text(row.text, 4096).slice(0, 500)}]
  }
  function replies(rows, id, next = {}) {
    check(Array.isArray(rows) && rows.length <= 200)
    const seen = new Map(), mentions = []
    for (const row of rows) {
      check(object(row))
      let rawId, content
      if (job.platform === 'X') {
        if (row.unavailable || row.deleted || row.suspended || row.isRetweet ||
            row.retweetOf || row.author?.protected) continue
        const parent = job.provider === 'xpoz' ? row.replyToTweetId : row.replyTo?.tweetId
        if (parent == null || String(parent) !== id) continue
        rawId = row.id
        check(/^[1-9]\d{0,29}$/.test(String(rawId)) && String(rawId) !== id)
        content = row.text
      } else if (job.platform === '公众号') {
        rawId = row.content_id
        content = row.content
      } else {
        verify(row, ['note_id', 'noteId'], id)
        rawId = row.id ?? row.comment_id
        content = row.content ?? row.text
      }
      if (!(typeof rawId === 'string' || Number.isSafeInteger(rawId))) continue
      const ref = String(rawId), clean = text(content, 4096)
      if (!/^[\w-]{1,128}$/.test(ref) || !clean) continue
      check(!seen.has(ref) || seen.get(ref) === clean)
      if (!seen.has(ref) && job.provider === 'twittrapi') mentions.push(...big(row, '评论'))
      seen.set(ref, clean)
    }
    check(seen.size || next.next, 'no_data')
    return {metrics: {}, comments: Array.from(seen, ([id, text]) => ({id, text})),
      ...mentions.length ? {mentions} : {}, ...next}
  }
  // Accounts that reposted or quoted a post. `ids` only tells the scheduler
  // where the last check stopped, it is never shown or exported.
  function spread(rows, id, next) {
    check(Array.isArray(rows) && rows.length <= 200)
    const mentions = [], ids = []
    for (const row of rows) {
      check(object(row))
      if (row.unavailable || row.deleted || row.suspended || row.protected || row.author?.protected || row.isRetweet) continue
      check(/^[1-9]\d{0,29}$/.test(String(row.id)))
      ids.push(String(row.id))
      if (job.task === 'retweets' || job.task === 'quoters') {
        const user = job.provider === 'xpoz' ? {username: row.username, counts: {followers: row.followersCount}} : row
        mentions.push(...big({id: row.id}, job.task === 'retweets' ? '转发' : '引用', user))
      } else if (job.provider === 'twittrapi') {
        check(row.quoted?.id == null || String(row.quoted.id) === id)
        mentions.push(...big(row, '引用'))
      } else if (job.accounts?.includes(String(row.authorUsername).toLowerCase())) {
        // XPOZ lists followers and wording separately. Return only what was asked for.
        mentions.push({id: String(row.id), account: '@' + row.authorUsername, kind: '引用',
          at: moment(row.createdAt), text: text(row.text, 4096).slice(0, 500)})
      }
    }
    return {metrics: {}, ids, mentions, ...next}
  }
  const plain = value => text(typeof value === 'string' ? value.replace(/<[^>]{0,40}>/g, '').replace(/\s+/g, ' ')
    .replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&') : '', 4096).slice(0, 300)
  function articleLink(item, depth = 0) {
    for (const value of Object.values(item)) {
      if (object(value) && depth < 3) {
        const inner = articleLink(value, depth + 1)
        if (inner) return inner
      }
      if (typeof value !== 'string' || !/^https?:\/\/mp\.weixin\.qq\.com\/s[/?]/.test(value) || value.length > 2048) continue
      const link = new URL(value.replaceAll('&amp;', '&'))
      if (/^\/s\/[\w-]{5,128}$/.test(link.pathname)) return 'https://mp.weixin.qq.com' + link.pathname
      const q = link.searchParams, parts = ['__biz', 'idx', 'mid', 'sn'].map(k => [k, q.get(k)])
      if (parts.every(([, v]) => v)) return 'https://mp.weixin.qq.com/s?' + parts.map(([k, v]) => k + '=' + v.replaceAll(' ', '+')).join('&')
    }
  }
  function discovered(rows) {
    check(Array.isArray(rows) && rows.length <= 200)
    const found = new Map()
    let skipped = 0
    for (const row of rows) {
      if (!object(row)) continue
      let url, account, title, publishedAt
      if (job.platform === 'X') {
        const live = job.provider === 'xpoz', author = live ? row.authorUsername : row.author?.username
        if (row.unavailable || row.deleted || row.suspended || row.isRetweet || row.retweetOf ||
          row.author?.protected || row.replyToTweetId || row.replyTo) { skipped++; continue }
        if (!/^[1-9]\d{0,19}$/.test(String(row.id))) continue
        url = 'https://x.com/i/status/' + row.id
        account = handle.test(author ?? '') ? '@' + author : ''
        title = row.text
        publishedAt = moment(row.createdAt)
      } else if (job.platform === '小红书') {
        const note = first(row, 'note', 'note_card', 'noteCard', 'note_info') ?? row
        const id = [note.id, note.note_id, note.noteId, row.id].find(v => noteId.test(v))
        if (!id) { if (row.model_type && row.model_type !== 'note') skipped++; continue }
        url = 'https://www.xiaohongshu.com/explore/' + id
        const user = first(note, 'user', 'user_info', 'author')
        account = first(user, 'nickname', 'nick_name', 'name')
        title = [first(note, 'title', 'display_title', 'displayTitle'), note.desc].filter(Boolean).join(' ')
        publishedAt = epoch(first(note, 'timestamp', 'publish_time', 'create_time', 'time', 'createTime'))
      } else {
        url = articleLink(row)
        if (!url) continue
        account = first(row, 'nickName', 'nick_name', 'accountName') ?? first(row.source, 'title', 'nickName', 'name') ??
          first(row.jumpInfo, 'nickName', 'nick_name')
        title = [row.title, row.desc].filter(Boolean).join(' ')
        publishedAt = Object.entries(row).filter(([k]) => /time|date/i.test(k)).map(([, v]) => epoch(v)).find(Boolean)
      }
      if (!found.has(url)) found.set(url, {url, account: plain(account).slice(0, 100), title: plain(title), ...publishedAt ? {publishedAt} : {}})
    }
    // Rows that all fail to parse mean the format changed, not an empty search.
    check(found.size || rows.length === skipped)
    return {metrics: {}, found: [...found.values()].slice(0, 50)}
  }

  function china(data, id) {
    const envelope = (item, root = false) => {
      check(object(item))
      status(Number(item.code))
      if (root) check(String(item.code) === '200')
      else check(['', '0', '200'].includes(String(item.code ?? '')), 'no_data')
      check(!isOff(item.success), 'no_data')
    }
    envelope(data, true)
    const wx = job.platform === '公众号'
    const more = value => !isOff(value.has_more ?? value.hasMore)
    let value = data.data
    if (object(value)) {
      envelope(value)
      if (!wx && Object.hasOwn(value, 'data')) value = value.data
    }
    check(value != null, 'no_data')
    check(object(value) || Array.isArray(value))
    if (object(value)) envelope(value)
    if (job.task === 'search') {
      const rows = Array.isArray(value) ? value : first(value, 'items', 'notes', 'note_list', 'list')
      return discovered(rows ?? (value.no_more || value.count === 0 || !more(value) ? [] : undefined))
    }
    if (wx) {
      verify(data.params, ['url', 'article_url'], id)
      verify(value, ['url', 'article_url'], id)
      check(object(value))
      if (job.task === 'comments') return replies(value.comments, id, more(value) ? following(value.buffer) : {})
      check(!isOff(value.get_data_succ), 'no_data')
      const hidden = value.unavailable ?? []
      check(Array.isArray(hidden))
      const visible = (field, flag) => isOff(value[flag]) ||
        [true, 1, 'true', '1'].includes(value[flag + '_gray']) || hidden.includes(field) ?
        undefined : value[field]
      return observation({reads: visible('read_num', 'show_read'), likes: visible('like_count', 'show_like'),
        comments: visible('comment_count', 'comment_enabled'), shares: visible('share_count', 'show_share'),
        saves: visible('collect_count', 'show_collect'), wow: visible('old_like_count', 'show_old_like')})
    }

    const user = job.task === 'followers'
    verify(data.params, [user ? 'user_id' : 'note_id'], id)
    if (job.task === 'readings') {
      check(object(value) && Object.keys(value).length, 'no_data')
      check(value.noteId === id)
      return observation({reads: value.readNum})
    }
    if (job.task === 'comments') {
      verify(value, ['note_id', 'noteId'], id)
      const page = ['cursor', 'index', 'pageArea'].map(k => String(value[k] ?? {index: '0', pageArea: 'UNFOLDED'}[k] ?? ''))
      return replies(value.comments ?? value.comment_list, id, page[0] && more(value) ? following(JSON.stringify(page)) : {})
    }
    // Never recurse into unrelated recommendations or profile previews.
    const names = user ? ['user_id', 'userId', 'userid', 'id'] : ['note_id', 'noteId', 'id']
    const containers = user ? ['user', 'user_info', 'basic_info', 'profile'] :
      ['note_list', 'notes', 'items', 'note', 'note_card', 'note_info']
    let candidates = [value]
    const matches = []
    for (let depth = 0; depth < 6 && candidates.length; depth++) {
      const children = []
      for (const item of candidates) {
        if (Array.isArray(item)) {
          check(item.length <= 100)
          children.push(...item)
        } else if (object(item)) {
          if (first(item, ...names) === id) matches.push(item)
          else for (const field of containers) if (Object.hasOwn(item, field)) children.push(item[field])
        }
        check(children.length <= 200)
      }
      candidates = children
    }
    check(matches.length === 1)
    const item = matches[0]
    if (user) return observation({followers: first(item, 'fans_count', 'fan_count', 'followers_count',
      'follower_count', 'fansCount', 'fans')})
    const group = first(item, 'interact_info', 'interactInfo', 'interaction_info') ?? {}
    check(object(group))
    const exact = (...keys) => {
      const counts = new Set()
      for (const obj of [group, item]) for (const name of keys) {
        const n = counter(obj[name])
        if (n != null) counts.add(n)
      }
      check(counts.size <= 1)
      return counts.values().next().value
    }
    const account = first(item, 'user', 'user_info', 'author')
    const publishedAt = epoch(first(item, 'publish_time', 'create_time', 'time', 'createTime'))
    return observation({
      likes: exact('liked_count', 'likedCount', 'like_count', 'likeCount'),
      comments: exact('comments_count', 'comment_count', 'commentCount'),
      shares: exact('share_count', 'shared_count', 'shareCount'),
      saves: exact('collected_count', 'collect_count', 'collectedCount')
    }, {title: text(first(item, 'title', 'display_title', 'displayTitle'), 512),
      account: text(first(account, 'nickname', 'nick_name'), 160), publishedAt})
  }

  function twitter(data, {id, owner}) {
    const live = job.provider === 'xpoz'
    const user = job.task === 'followers'
    check(!data.error && (!data.errors || data.errors.length === 0) && data.success !== false)
    let row
    if (live || ['comments', 'quotes', 'retweets', 'search'].includes(job.task)) {
      const rows = live ? data.results : data.data
      check(Array.isArray(rows))
      const next = live ? data.has_more !== false && following(data.next_page_cursor) || {} :
        data.hasNextPage !== false && following(data.nextCursor) || {}
      if (job.task === 'search') return discovered(rows)
      if (job.task === 'comments') return replies(rows, id, next)
      if (['quotes', 'quoters', 'retweets'].includes(job.task)) return spread(rows, id, next)
      check(rows.length, 'not_found')
      check(rows.length === 1 && object(rows[0]))
      row = rows[0]
    } else {
      check(data.userExists !== false, 'not_found')
      row = data.data?.[user ? 'user' : 'tweetResult']?.result
      check(object(row), 'not_found')
    }
    function publicName(profile) {
      check(object(profile) && !['UserUnavailable', 'UserTombstone'].includes(profile.__typename)
        && !profile.privacy?.protected && !profile.legacy?.protected, 'not_found')
      return profile.core?.screen_name || profile.legacy?.screen_name
    }
    const name = (value, expected) => {
      if (value == null && !expected) return ''
      check(typeof value === 'string' && handle.test(value) && (!expected || value.toLowerCase() === expected))
      return value
    }
    if (user) {
      check(!row.protected, 'not_found')
      name(live ? row.username : publicName(row), id)
      return observation({followers: live ? row.followersCount : row.legacy?.followers_count})
    }
    let metrics, account, stamp, title
    if (live) {
      check(!row.isRetweet && !row.deleted && !row.suspended && !row.protected, 'not_found')
      check(String(row.id) === id)
      account = name(row.authorUsername, owner)
      stamp = row.createdAt
      title = row.text
      metrics = {impressions: row.impressionCount, likes: row.likeCount, comments: row.replyCount,
        reposts: row.retweetCount, quotes: row.quoteCount, bookmarks: row.bookmarkCount}
    } else {
      if (row.__typename === 'TweetWithVisibilityResults') row = row.tweet
      check(object(row) && !['TweetUnavailable', 'TweetTombstone'].includes(row.__typename), 'not_found')
      const legacy = row.legacy
      check(object(legacy) && String(row.rest_id ?? legacy.id_str) === id)
      verify(legacy, ['id_str'], id)
      check(legacy.retweeted_status_result == null, 'not_found')
      const profile = row.core?.user_results?.result
      account = name(profile == null ? null : publicName(profile), owner)
      stamp = legacy.created_at
      title = row.note_tweet?.note_tweet_results?.result?.text || legacy.full_text
      metrics = {views: row.views?.count, likes: legacy.favorite_count, comments: legacy.reply_count,
        reposts: legacy.retweet_count, quotes: legacy.quote_count, bookmarks: legacy.bookmark_count}
    }
    return observation(metrics, {account, title: text(title, 512), publishedAt: moment(stamp)})
  }

  const controller = new AbortController()
  let timer
  try {
    const route = target()
    check(typeof key === 'string' && /^[A-Za-z0-9._~+/=-]{12,512}$/.test(key), 'missing_credential')
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller.abort()
        reject(new Failure('transport'))
      // WeChat answers slowly, and a request cut off early is still billed.
      }, job.platform === '公众号' ? 30000 : 20000)
    })
    const data = await Promise.race([request(route, controller.signal), timeout])
    const result = job.provider === 'tikhub' ? china(data, route.id) : twitter(data, route)
    check(!JSON.stringify(result).includes(key), 'rejected')
    return result
  } catch (error) {
    // Drop parser, transport, service and runtime exception details at the boundary.
    throw new Error(error instanceof Failure ? error.message : 'invalid_payload')
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
