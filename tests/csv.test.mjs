import test from 'node:test'
import assert from 'node:assert/strict'
import { canonical, encode, parse, template } from '../dist/csv.mjs'

const post = 'https://social.example/posts/42'
const sampled = '2024-02-29T16:30:20.005Z'
const header = ['platform', 'url', 'collectedAt']
const item = ['X', post, sampled]
const withField = (name, value) => parse(encode([[...header, name], [...item, value]]))[0]
const https = (host, path) => 'https://' + host + path
const mastodon = https('mastodon.social', '/@Demo_Example/' + '9'.repeat(20))

test('CSV 模板、字段顺序、别名、缺失和真实零分别保留', () => {
  assert.deepEqual(Object.keys(parse(encode([header, item]))[0]), template.split(','))
  const data = parse('likes,url,collectedAt,platform,cost,views\n0,' + post + ',' + sampled + ',twitter,25.5,')
  assert.equal(data[0].likes, 0)
  assert.equal(data[0].cost, 25.5)
  assert.equal(data[0].views, null)
  assert.equal(data[0].kind, null)
  assert.equal(data[0].publishedAt, null)
  assert.equal(data[0].platform, 'X')
  assert.equal(data[0].collectedAt, sampled)
  assert.equal(withField('kind', 'unknown').kind, 'unknown')
})

test('CSV 可往返含逗号、引号、CRLF 的评论与多行记录', () => {
  const comment = '你好,"发布"\r\n今日反馈'
  const file = encode([[...header, 'comment'], [...item, comment], [...item, null]])
  assert.equal(file[0], '\uFEFF')
  assert.match(file, /""发布""/)
  const rows = parse(file)
  assert.equal(rows.length, 2)
  assert.equal(rows[0].comment, comment)
  assert.equal(rows[1].comment, null)
  assert.equal(parse(header + '\r\r' + item)[0].url, post)
})

test('拒绝多余字段、缺必填项、重复表头及损坏的引号，不回显私有文本', () => {
  const marker = 'private-text-never-echo'
  for (const bad of [
    '', template, header + '\nX,,' + sampled, 'platform,url\nX,' + post,
    header + ',url\n' + item + ',' + marker,
    header + ',api_key\n' + item + ',' + marker,
    header + '\n' + item + '\n' + item + ',' + marker,
    header + '\n' + item + '\nx,"' + marker,
    header + '\nX,"' + post + '"' + marker + ',' + sampled,
    header + '\nX,' + post + 'a"' + marker + ',' + sampled,
    header + '\nX,' + marker + ',' + sampled,
    header + '\nX,' + post + ',\u0000' + marker,
    header + '\nX,' + post + ',' + marker
  ]) assert.throws(() => parse(bad), error => !error.message.includes(marker))
})

test('时间要求有效公历日期和时区，统一 UTC，并检查发布先于采集', () => {
  assert.equal(withField('publishedAt', '2024-03-01T00:30:20.005+08:00').publishedAt, sampled)
  for (const bad of ['2024-02-29T00:00', '2023-02-29T00:00:00Z', '2024-02-29T00:00+14:01',
    '2024-02-29T24:00Z', '2024-02-29T16:30:20.006Z']) {
    assert.throws(() => withField('publishedAt', bad))
  }
})

test('非负整数、费用、类型及评论编号按列校验', () => {
  for (const key of ['reads', 'views', 'comments', 'impressions', 'likes', 'saves', 'shares', 'reposts', 'followers']) {
    for (const bad of ['-1', '1.2', '0x10', '1e3', '9007199254740992', 'N/A']) {
      assert.throws(() => withField(key, bad))
    }
    assert.equal(withField(key, '0')[key], 0)
  }
  assert.equal(withField('cost', '0.20').cost, 0.2)
  for (const bad of ['-0.20', 'Infinity', '1,000.00']) assert.throws(() => withField('cost', bad))
  assert.throws(() => withField('kind', 'maybe'))
  assert.throws(() => withField('commentId', '123'))
})

test('CSV 导出在可疑前缀前加单引号，账号再导入时恢复', () => {
  for (const entry of ['=1+1', '+3', '-1+1', '@abc', '\t42', '\r42', '\n42', '   @abc', '\u200b=2', '＝4', '＋1', '－1', '＠a']) {
    assert.equal(encode([[entry]]), '\uFEFF"\'' + entry + '"\r\n')
  }
  assert.equal(withField('account', '@demo').account, '@demo')
  assert.equal(encode([[0, null, 'ok"] ,=2']]), '\uFEFF"0","","ok""] ,=2"\r\n')
})

test('文件大小、字段长度和行数设上限', () => {
  assert.throws(() => parse('数'.repeat(700000)), /2 MiB/)
  assert.throws(() => withField('comment', 'x'.repeat(4097)), /4096/)
  assert.throws(() => parse(header + '\n' + (item + '\n').repeat(5001)), /5000/)
})

test('同帖规范化不发请求，保留标识、去跟踪、重复调用幂等', () => {
  const normalized = canonical('HTTPS://Social.EXAMPLE/posts/42/?utm_medium=abc&v=2&id=42#comments')
  assert.equal(normalized, post + '?id=42&v=2')
  assert.equal(canonical(normalized), normalized)
  assert.notEqual(canonical(post + '?id=42'), canonical(post + '?id=43'))
  assert.equal(canonical(https('mp.weixin.qq.com', '/s?idx=1&mid=2&__biz=abc&scene=1'), '公众号'),
    https('mp.weixin.qq.com', '/s?__biz=abc&idx=1&mid=2'))
  assert.equal(canonical(https('m.weibo.cn', '/detail/0?from=demo'), '微博'), https('m.weibo.cn', '/detail/0'))
  const id = '0'.repeat(24)
  assert.equal(canonical(https('www.xiaohongshu.com', '/discovery/item/' + id), '小红书'),
    https('www.xiaohongshu.com', '/explore/' + id))
})

test('拒绝私有协议、地址、敏感参数、嵌套链接、未知身份参数和平台错配', () => {
  for (const value of [
    'javascript:void(0)', 'data:text/plain,example', 'http://social.example/x', 'https://localhost/a',
    'https://user:password@social.example/p', 'https://user@social.example/p', 'https://social.example:8888/p',
    'https://127.0.0.1/a', 'https://[::1]/a', 'https://2130706433/a', 'https://social.local/a',
    post + '?access_token=x', post + '?xsec_token=x', post + '?%61pi_key=x', post + '?share_signature=x',
    post + '?id=a&id=b', post + '?id=https://social.example', post + '?private=abc', post + '#key=abc',
    post + '/%0D', post + '%', post + '/token=abc'
  ]) assert.throws(() => canonical(value))
  assert.throws(() => canonical(mastodon, 'X'))
})

test('X 作者改名、YouTube 分享链接变体均按帖子 ID 归一', () => {
  const xId = '0'.repeat(10)
  const normalized = https('x.com', '/i/status/' + xId)
  for (const url of [https('twitter.com', '/demo_example/status/' + xId + '?s=10'),
    https('mobile.x.com', '/i/web/status/' + xId), normalized + '/photo/1', normalized]) {
    assert.equal(canonical(url, 'X'), normalized)
  }
  const video = '_'.repeat(11)
  const watch = https('www.youtube.com', '/watch?v=' + video)
  for (const url of [https('youtu.be', '/' + video + '?si=x'), https('m.youtube.com', '/shorts/' + video),
    https('youtube.com', '/live/' + video), watch + '&t=1', watch]) {
    assert.equal(canonical(url, 'YouTube'), watch)
  }
  assert.throws(() => canonical(https('youtu.be', '/short')))
})

test('本地采集 CSV 的来源仅限适配器约定的 Mastodon 原帖', () => {
  const data = encode([
    ['platform','url','account','title','publishedAt','collectedAt','reposts','likes','comments','provider'],
    ['Mastodon', mastodon, 'demo_example', null, null, sampled, '0', '5', null, 'mastodon']
  ])
  const [row] = parse(data)
  assert.equal(row.url, mastodon.toLowerCase())
  assert.equal(row.reposts, 0)
  assert.equal(row.comments, null)
  assert.equal(row.provider, 'mastodon')
  assert.throws(() => parse(data.replace(mastodon, post)))
  assert.throws(() => parse(data.replace('"mastodon"', '"unsupported"')))
  assert.throws(() => canonical(https('mastodon.social', '/@remote@other.example/999'), 'Mastodon'))
})
