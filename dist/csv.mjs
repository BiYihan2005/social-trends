// Wire format shared by the file importer, template and offline exports.
const fields = [
  'platform', 'url', 'account', 'title', 'publishedAt', 'collectedAt', 'kind', 'cost',
  'views', 'reads', 'impressions', 'likes', 'comments', 'saves', 'shares', 'reposts',
  'quotes', 'bookmarks', 'wow', 'boost', 'followers', 'readAt', 'comment', 'commentId', 'provider'
]
export const template = fields.join(',')
const chinese = new Map(Object.entries({
  '平台':'platform','帖子链接':'url','记录时间（北京时间）':'collectedAt','账号':'account','标题':'title',
  '阅读量':'reads','曝光量':'impressions','浏览量':'views','点赞':'likes','评论数':'comments','收藏':'saves',
  '分享':'shares','转发':'reposts','引用':'quotes','书签':'bookmarks','在看':'wow','合作费':'cost',
  '投流费':'boost','留言原文':'comment','发布时间（北京时间）':'publishedAt','粉丝数':'followers'
}))
export const sheet=[...chinese.keys()].join(',')+'\r\n'
export function inBeijing(cell){
  const m=cell.trim().match(/^(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/)
  if(!m)return cell
  const pad=v=>v.padStart(2,'0')
  return m[1]+'-'+pad(m[2])+'-'+pad(m[3])+'T'+pad(m[4])+':'+m[5]+':'+(m[6]||'00')+'+08:00'
}
const numbers = fields.slice(fields.indexOf('cost'), fields.indexOf('followers') + 1)
const required = ['platform', 'url', 'collectedAt']
const kindValues = ['paid', 'partner', 'organic', 'official', 'unknown']
const aliases = new Map([
  ['youtube', 'YouTube'], ['x', 'X'], ['twitter', 'X'], ['xhs', '小红书'],
  ['weibo', '微博'], ['bilibili', 'B站'], ['b站', 'B站'], ['wechat', '公众号'],
  ['mastodon', 'Mastodon']
])
const normalizePlatform = value => aliases.get(value.toLowerCase()) || value
const maxBytes = 2 * 1024 * 1024
const maxRows = 5000
const maxField = 4096
const limits = { platform: 40, url: 2048, account: 160, title: 512, commentId: 256 }

// No request is sent. Host checks improve input quality, not authorization for server fetches.
const youtube = /^(?:(?:www|m|music)\.)?youtube\.com$/
const twitter = /^(?:(?:www|mobile|m)\.)?(?:x|twitter)\.com$/
const tracking = /^(?:utm_.+|fbclid|gclid|si|igsh|igshid|spm|spm_id_from|share_.+|ref|ref_src|from|source|feature|t|s|timestamp|scene|subscene|clicktime|enterid|app_platform|app_version|vd_source|isappinstalled)$/i
const identifiers = /^(?:id|__biz|mid|idx|sn|v|p|pid|cid|vid|aid|bid|post|article|item|note|video|status|page|thread|message|content|story_fbid|(?:post|article|item|note|video|status|thread|message|content)_?id)$/i
const secretName = /(?:key|password|passwd|secret|credential|token|signature|session|authorization|bearer|cookie|ticket|authcode|^auth$|^sig$|^code$|^access$|^jwt$|^pwd$)/i
function check(condition, reason) {
  if (!condition) throw new Error(reason)
}

export function canonical(url, platform) {
  const invalid = '请粘贴以 https:// 开头的公开原帖链接，去掉登录信息。'
  check(typeof url === 'string' && url.length <= limits.url, invalid)
  const value = url.trim()
  check(/^https:\/\/[^/]/i.test(value) && !/[\s\\\u0000-\u001f\u007f]/u.test(value), invalid)
  let parsed, path, hash
  try {
    parsed = new URL(value)
    path = decodeURIComponent(parsed.pathname)
    hash = decodeURIComponent(parsed.hash)
  } catch { throw new Error(invalid) }
  const { searchParams, hostname } = parsed
  check(!parsed.username && !parsed.password && !parsed.port && !value.split('/')[2].includes('@'), invalid)
  check(hostname.includes('.') && hostname.length <= 253 &&
    hostname.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)) &&
    !/\.(?:\d+|local|localhost|lan|internal|localdomain|home|corp|onion)$/i.test(hostname), invalid)
  check(!/[\u0000-\u001f\u007f\\]/.test(path) && !/[?#]/.test(path), invalid)
  check(!hash || !/[=?/&]/.test(hash), '请删除链接中 # 及其后面的内容，再试一次。')
  const unsafe = '链接中可能含有登录或授权信息，请重新复制公开原帖的永久链接。'
  check(!/(?:^|[;/])(?:token|key|secret|auth|session|password|signature)[=:]/i.test(path), unsafe)
  for (const [key, text] of searchParams) {
    check(!secretName.test(key) && !/[\u0000-\u001f\u007f]/.test(text), unsafe)
  }

  const channel = platform && normalizePlatform(platform)
  function verify(expected) {
    check(!channel || channel === expected, '平台与帖子链接不一致，请核对所选平台和原帖地址。')
  }
  const clean = parsed.pathname.replace(/\/+$/, '')
  if (hostname === 'mastodon.social') {
    verify('Mastodon')
    const post = clean.match(/^\/@([A-Za-z0-9_]{1,64})\/([1-9]\d{0,19})$/)
    check(post, '请提供含本地用户名和数字帖号的 Mastodon 原帖链接')
    return 'https://mastodon.social/@' + post[1].toLowerCase() + '/' + post[2]
  }
  if (youtube.test(hostname) || hostname === 'youtu.be') {
    verify('YouTube')
    const video = hostname === 'youtu.be' ? clean.slice(1) :
      clean === '/watch' && searchParams.getAll('v').length === 1 ? searchParams.get('v') :
        clean.match(/^\/(?:shorts|embed|live)\/([^/]+)$/)?.[1]
    check(video && /^[a-zA-Z0-9_-]{11}$/.test(video), '请提供含有效视频 ID 的 YouTube 链接')
    return 'https://www.youtube.com/watch?v=' + video
  }
  if (twitter.test(hostname)) {
    verify('X')
    const id = clean.match(/^\/(?:[a-zA-Z0-9_]+|i\/web)\/status(?:es)?\/(\d+)(?:\/(?:photo|video)\/\d+)?$/)?.[1]
    check(id, '请提供含 status 和数字编号的 X 帖子链接')
    return 'https://x.com/i/status/' + id
  }
  if (/^(?:www\.)?xiaohongshu\.com$/.test(hostname)) {
    verify('小红书')
    const id = clean.match(/^\/(?:explore|discovery\/item|user\/profile\/[^/]+)\/([a-f0-9]{24})$/i)?.[1]
    if (id) return 'https://www.xiaohongshu.com/explore/' + id.toLowerCase()
  }
  if (/^(?:www\.|m\.)?weibo\.(com|cn)$/.test(hostname)) verify('微博')
  if (/^(?:(?:www|m)\.)?bilibili\.com$/.test(hostname)) verify('B站')
  if (hostname === 'mp.weixin.qq.com') verify('公众号')
  parsed.hash = ''
  parsed.pathname = clean
  for (const key of new Set(searchParams.keys())) {
    if (tracking.test(key)) searchParams.delete(key)
    else {
      check(identifiers.test(key) && searchParams.getAll(key).length === 1 &&
        /^[\p{L}\p{N}_+.=-]{1,256}$/u.test(searchParams.get(key)),
      '无法识别这条分享链接，请打开原帖再复制永久链接。')
    }
  }
  searchParams.sort()
  check(clean || parsed.search, '请使用具体帖子的链接')
  check(parsed.href.length <= limits.url, invalid)
  return parsed.href
}

// Treat every cell as data. Quotes alone do not prevent spreadsheet formulas.
const formula = /^(?:[\t\r\n]|[\s\p{Cf}]*[=+@\-＝＋＠－])/u
// Conservative paste guard for unlabelled, key-shaped strings in free text.
// UUIDs are also legitimate post and comment identifiers, so treat them separately.
const opaque = /(?:^|[^a-z0-9])(?=[A-Za-z0-9+/]{0,100}[A-Z])(?=[A-Za-z0-9+/]{0,100}[0-9])(?=[A-Za-z0-9+/]{0,100}[a-z])[A-Za-z0-9+/]{48,}={0,2}(?![a-zA-Z0-9])/
const uuid = /\b[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\b/i
export const looksSensitive = (value,key='')=>opaque.test(value)||(!['url','commentId','quick'].includes(key)&&uuid.test(value))||/(?:\bbearer\s+\S{6,}|\b(?:api[_-]?key|client[_-]?secret|(?:access[_-]?|refresh[_-]?)?token|password|authorization)\s*[:=]\s*\S+|\b(?:ghp_|github_pat_|sk-)[a-zA-Z0-9_-]{16,})/i.test(value)
function cell(value) {
  let text = String(value ?? '')
  if (typeof value === 'string' && formula.test(text)) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}
export function encode(rows) {
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

// Single pass, bounded fields and rows. Blank physical lines outside quotes are skipped.
function* records(text) {
  let row = [], value = '', quoted = false, closed = false
  for (let i = 0; i <= text.length; i++) {
    const c = text[i]
    if (quoted) {
      check(c !== undefined, '有一处双引号没有成对出现，请检查原表并重新另存为 CSV。')
      if (c !== '"') value += c
      else if (text[i + 1] === '"') { value += '"'; i++ }
      else { quoted = false; closed = true }
    } else if (c === undefined || c === ',' || c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++
      if (row.length || value || closed || c === ',') {
        row.push(value)
        check(row.length <= fields.length, '列数超过模板，请检查是否多了空列或逗号。')
        if (c !== ',') { yield row; row = [] }
      }
      value = ''; closed = false
    } else {
      check(!closed, '右双引号后应紧跟英文逗号或换行，请检查是否多了空格。')
      if (c === '"') {
        check(!value, '单元格中的双引号格式有误，请在表格软件中另存为 CSV UTF-8。')
        quoted = true
      } else value += c
    }
    check(value.length <= maxField, '有单元格超过 4096 个字符，请缩短内容。')
  }
}

export function instant(value) {
  const match = value.match(/^(\d{4})-(\d\d)-(\d\d)T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/)
  const error = '请核对日期和时区。中文时间列按北京时间填，如 2026-05-01 14:30。英文时间列需带时区，如 2026-05-01T14:30:00+08:00。'
  check(match && +match[1] >= 1000 && +match[2] > 0 && +match[2] <= 12 && +match[3] > 0 &&
    +match[3] <= new Date(Date.UTC(+match[1], +match[2], 0)).getUTCDate(), error)
  const date = new Date(value)
  check(Number.isFinite(+date) && date.getUTCFullYear() >= 1000 && date.getUTCFullYear() <= 9999, error)
  return date.toISOString()
}

function validate(header, row) {
  check(header.length === row.length, '这一行的列数与表头不一致，请核对空列和逗号。')
  const item = Object.fromEntries(fields.map(key => [key, null]))
  header.forEach((key, index) => {
    let value = row[index].trim()
    if (value.startsWith("'") && formula.test(value.slice(1))) value = value.slice(1)
    check(value.length <= (limits[key] ?? maxField), key + ' 列的内容过长，请缩短后再试。')
    check(!looksSensitive(value,key), '请先移除密钥、登录凭据和授权信息。')
    if (value) item[key] = value
  })
  for (const key of required) check(item[key], '缺少必填项 ' + key)
  item.platform = normalizePlatform(item.platform)
  item.url = canonical(item.url, item.platform)
  item.collectedAt = instant(item.collectedAt)
  if (item.readAt) item.readAt = instant(item.readAt)
  if (item.publishedAt) {
    item.publishedAt = instant(item.publishedAt)
    check(item.publishedAt <= item.collectedAt, '记录时间早于发布时间，请核对日期和时区。')
  }
  check(!item.kind || kindValues.includes(item.kind), '请核对 kind 列。可填 official、paid、partner、organic 或 unknown，不确定时留空。')
  check(!item.provider || (['小红书','公众号'].includes(item.platform)&&item.provider==='tikhub') ||
    (item.platform==='X'&&['xpoz','twittrapi'].includes(item.provider)) || (item.provider === 'mastodon' && item.platform === 'Mastodon' &&
    item.url.startsWith('https://mastodon.social/@')), '请核对平台和 provider 列。普通 CSV 活动请把这一列留空。')
  for (const key of numbers) {
    const value = item[key]
    if (value === null) continue
    const n = Number(value)
    if (key === 'cost'||key === 'boost') {
      check(/^\d+(?:\.\d+)?$/.test(value) && n <= Number.MAX_SAFE_INTEGER && (n > 0 || !/[1-9]/.test(value)), '费用请填 0 或正数，不带货币符号和千位逗号。')
    } else check(/^\d+$/.test(value) && Number.isSafeInteger(n), key + ' 列请填 0 或正整数，去掉单位和千位逗号，检查是否多填了数字。')
    item[key] = n
  }
  check(!item.commentId || item.comment, '有评论编号时需填写评论正文')
  return item
}

export function parse(text) {
  check(typeof text === 'string' && text.length <= maxBytes && new TextEncoder().encode(text).length <= maxBytes,
    'CSV 文件不能超过 2 MiB，请拆成多个文件分别导入，每份都保留表头。')
  check(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/.test(text), '请在表格软件里另存为 CSV UTF-8，并清除异常字符。')
  let header, localTimes=[]
  const rows = []
  for (const row of records(text.replace(/^\uFEFF/, ''))) {
    if (!header) {
      header = row.map((key,i)=>{
        const name=key.trim(), field=chinese.get(name)
        if(field==='publishedAt'||field==='collectedAt')localTimes.push(i)
        return field||name
      })
      check(header.every(key => fields.includes(key)) && new Set(header).size === header.length,
        '有列名重复或不在模板内，请移除敏感信息，按模板核对列名。')
      check(required.every(key => header.includes(key)), '表头须含平台、帖子链接、记录时间（北京时间），或 platform、url、collectedAt')
      continue
    }
    check(rows.length < maxRows, '每次最多导入 5000 条，请分成多份，每份保留表头。')
    for(const index of localTimes)if(row[index])row[index]=inBeijing(row[index])
    try { rows.push(validate(header, row)) }
    catch (error) {
      const detail = error.constructor === Error ? error.message : '记录格式无效'
      throw new Error('第 ' + (rows.length + 1) + ' 条数据：' + detail)
    }
  }
  check(rows.length, '请在表头下方至少填写一条数据。')
  return rows
}

// Two columns only: the start of a period and how many were added in it.
export const countSheet='时间（北京时间）,新增数量\r\n'
export function parseCounts(text){
  check(typeof text==='string'&&text.length<=maxBytes,'文件不能超过 2 MiB。')
  const rows=[],seen=new Set()
  let header
  for(const row of records(text.replace(/^\uFEFF/,''))){
    if(!header){
      header=row.map(x=>x.trim())
      check(header.length===2&&header[0]==='时间（北京时间）'&&header[1]==='新增数量','表头要和模板一致，只有「时间（北京时间）」和「新增数量」两列。')
      continue
    }
    const line='第 '+(rows.length+1)+' 条数据：'
    check(rows.length<maxRows,'每次最多导入 5000 条。')
    check(row.length===2,line+'应该只有两列。')
    let t
    try{t=Date.parse(instant(inBeijing(/^\S+$/.test(row[0].trim())?row[0].trim()+' 00:00':row[0])))}
    catch{throw new Error(line+'时间格式不对，请按 2026-09-17 10:00 填写。')}
    const n=row[1].trim()
    check(/^\d+$/.test(n)&&Number.isSafeInteger(Number(n)),line+'数量请填 0 或正整数。')
    check(!seen.has(t),line+'这个时间出现了两次。')
    seen.add(t);rows.push({t,n:Number(n)})
  }
  check(rows.length>=2,'至少要有两条数据。')
  return rows.sort((a,b)=>a.t-b.t)
}
