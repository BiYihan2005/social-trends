import {apiFields,how,more} from './guide.mjs'
import {words,iso,profiles,metrics,kinds,clock,status,valid,validate,campaign,register,event} from './core.mjs'
import {sources,apiHelp} from './views.mjs'
import {hosted} from './cloud.mjs'
import {field,area,pick,small,hint,panel,esc as h} from './ui.mjs'
const dt=(label,k,t,required=false)=>field(label+' · UTC',k,t==null?'':iso(t).slice(0,16),'datetime-local',(required?'required ':'')+'min="2000-01-01T00:00" max="2099-12-31T23:59"')
const number=(label,k,val,attr='min="0" step="0.01" max="1000000000000"')=>field(label,k,val,'number',attr)
const group=(title,content)=>`<fieldset><legend>${title}</legend><div class="fields">${content}</div></fieldset>`
export const when=value=>value?Date.parse(value+'Z'):null
export const numeric=value=>value===''||value==null?null:Number(value)
export const configFields=(c,create)=>group('这次要跟踪的活动',
  field('活动名称（Campaign） *','name',c.name,'text','required placeholder="例如，春季新品发布"')+
  (create?pick('数据来源','source',sources,c.source):field('数据来源（创建后不能更改）','fixed',sources[c.source],'text','disabled'))+
  (create&&hosted?pick('谁能看到','visible',{me:'只有我',team:'全团队'},'me'):'')+
  '<p class="wide hint" id="sourcehint"></p>')+
  apiFields(c)+
  (create?'<details class="advanced"><summary>平台、官号、监测时段与预算</summary>':'')+
  group('活动信息',field('品牌','brand',c.brand)+field('产品','product',c.product)+
  field('活动主题','topic',c.topic)+field('官方账号备注','official',c.official)+
  field('X 官方账号（多个用逗号分开）','xAccount',c.officials?.X||'')+field('小红书官方账号（多个用逗号分开）','redAccount',c.officials?.['小红书']||'')+
  area('活动描述','brief',c.brief)+field('关键词（写进复盘报告）','keywords',c.keywords,'text','placeholder="多个词用逗号分隔"',true)+
  `<div class="wide" id="commonPlatforms"><span>目标平台 *</span><div class="checks">${Object.keys(profiles).map(k=>`<label><input type="checkbox" name="platforms" value="${h(k)}" ${c.platforms.includes(k)?'checked':''}>${h(k)}</label>`).join('')}</div>
  ${field('其他平台（多个用逗号分开）','custom',c.platforms.filter(k=>!Object.hasOwn(profiles,k)).join(','))}
  </div>`)+
  group('活动和监测时间（UTC 请按北京时间减 8 小时填写）',dt('活动开始','launch',c.launch,true)+dt('活动结束','finish',c.finish,true)+dt('监测开始（从何时记录）','start',c.start,true)+dt('监测结束（记录到何时）','end',c.end,true)+
    number('记录间隔（分钟，至少 5 分钟）','intervalMinutes',c.intervalMinutes,'required min="5" max="525600" step="1"')+
    number('每篇帖子最多跟踪几小时','windowHours',c.windowHours??48,'required min="1" max="8760" step="1"')+number('模拟查询次数上限（导入表格不消耗）','maxCalls',c.maxCalls,'required min="1" step="1" max="1000000"'))+
  group('预算与收益（元）',number('计划预算','budget',c.budget)+number('其他成本（不含帖子已记费用）','extra',c.extra)+
    number('活动带来的新增毛利（未扣活动成本，不确定请留空）','profit',c.profit,'min="-1000000000000" max="1000000000000" step="0.01"')+
    `<label class="check"><input type="checkbox" name="confirmed" ${c.confirmed?'checked':''}>已确认新增销售来自本次活动，并核实全部成本</label>`)+
  (create?'</details>':'')+hint('活动日期按投放计划填，监测时间决定看哪段数据。建好后可点「添加帖子」登记链接和费用。请勿填写密钥或私人链接。')
export function readCampaign(c,fd,create){
  const old=structuredClone(c)
  for(const k of ['name','brand','product','topic','brief','official','keywords'])c[k]=fd.get(k).trim()
  for(const k of ['finish','launch','start','end'])c[k]=when(fd.get(k))
  for(const k of ['budget','extra','profit','intervalMinutes','maxCalls'])c[k]=numeric(fd.get(k))
  c.windowHours=Number(fd.get('windowHours')||48)
  c.officials={...c.officials,X:(fd.get('xAccount')||'').trim(),'小红书':(fd.get('redAccount')||'').trim()}
  c.confirmed=fd.has('confirmed')
  if(create)c.source=fd.get('source')
  if(create&&c.source==='api'&&fd.get('visible')==='team')c.shared=true
  c.platforms=[...new Set([...fd.getAll('platforms'),...(fd.get('custom')||'').split(/[,，]/).map(k=>k.trim()).filter(Boolean)])]
  valid(c.platforms.length<=16&&c.platforms.every(k=>k.length<=40&&!(k in Object.prototype)),'最多选 16 个平台，每个名称不超过 40 个字符。若仍报错，请换个名称。')
  if(c.source==='api'){
    const legacy=!create&&old.platforms.length===1&&old.platforms[0]==='Mastodon'
    c.platforms=legacy?old.platforms:fd.getAll('apiPlatform')
    valid(c.platforms.length,'请先勾选至少一个要跟踪的平台。')
    c.xProvider=fd.get('vendor')||'twittrapi'
    c.features=fd.getAll('features')
    c.maxCalls=Number(fd.get('apiCap')||20)
    if(hosted){
      const whole=(key,low,high,text)=>{
        const n=Number(fd.get(key)??low)
        valid(Number.isInteger(n)&&n>=low&&n<=high,text)
        c[key]=n
      }
      whole('commentPages',1,10,'每轮最多翻几页，请填 1 到 10。')
      whole('searchHours',1,168,'每隔几小时找一次，请填 1 到 168。')
      whole('searchAdd',0,100,'最多自动加入几篇，请填 0 到 100。')
      c.searchWords=(fd.get('searchWords')||'').trim()
      const list=words(c)
      valid(!c.features.includes('discover')||list.length&&list.length<=5&&list.every(w=>w.length<=50&&!w.includes('"')),'按关键词找新帖，请填 1 到 5 个关键词，每个不超过 50 个字，不要带英文引号。')
    }
    valid(legacy||!old.posts.length||(old.xProvider||'twittrapi')===c.xProvider,'两家服务统计的数字不同。已有帖子时，如需更换 X 数据服务，请另建活动。')
  }
  if(create&&c.source==='mock')c.now=c.start
  valid(c.source!=='mock'||create||c.now>=c.start&&c.now<c.end,'请把当前 demo 示例的时间包含在监测起止时间内。')
  valid(!c.posts.some(p=>p.published>=c.end||c.source==='api'&&p.registered>=c.end),'监测结束时间要晚于已有帖子的发布时间。自动采集时，还要晚于帖子登记时间。')
  valid(!old.posts.length||c.source!=='mock'||old.intervalMinutes===c.intervalMinutes,'已有模拟帖子，无法更改记录间隔。要试其他间隔，请新建活动。')
  validate(c)
  event(c,create?'新建活动':'更新设置')
  return c
}
export function fieldsPost(c,pl,p={}){
  return group('原帖信息',pick('平台','platform',Object.fromEntries(c.platforms.map(k=>[k,k])),p.platform||pl,p.id?'disabled':'')+
    pick('内容类型','kind',kinds,p.kind||'unknown')+
    field('帖子链接 *','url',p.url,'url',`${p.id?'disabled':'required'} maxlength="2048" placeholder="https://…"`,true)+
    field('发布账号 / 合作博主','account',p.account)+field('帖子标题','title',p.title)+(c.source==='api'&&c.platforms.includes('小红书')?field('小红书官方账号主页链接末尾的 24 位编号（查涨粉时必填）','userId',p.userId,'text','',true):'')+dt('发布时间（不填则先从登记时算起）','published',p.published)+
    field('合作方式','deal',p.deal)+number('付给博主的合作费（元）','cost',p.cost)+number('付给平台的投流费（元）','boost',p.boost)+'<output id="feeSum" class="wide"></output>'+
    `<div class="wide">${hint('没有合作、自发来发的帖子选「自来水」。不清楚内容来源时选「待确认」。有投流再填下方时段，投流期间也可能有自然增长。表单用 UTC，北京时间请减 8 小时。')}</div>`+
    dt('投流开始时间','boostFrom',p.boostFrom)+dt('投流结束时间','boostTo',p.boostTo))+
    hint(c.source==='api'?'请用完整原帖链接。小红书请复制浏览器里含 /explore/ 的地址，删掉问号和后面的内容。公众号请手动填发布时间，方便算出跟踪截止时间。':c.source==='mock'?'demo 示例请用虚构链接，如 https://post.example/your-id。系统不会打开链接。':'请粘贴公开原帖的固定链接，去掉登录或访问凭证。')
}
export function readPost(c,p,fd){
  const patch=Object.fromEntries(['kind','account','title','deal'].map(k=>[k,fd.get(k).trim()]))
  patch.userId=(fd.get('userId')||p?.userId||'').trim()
  if(c.source==='api'&&patch.kind==='official'&&c.features?.includes('followers')){
    const platform=p?.platform||fd.get('platform')
    if(platform==='小红书')valid(patch.account&&/^[0-9a-f]{24}$/i.test(patch.userId),'要看涨粉，请填写小红书官方账号名称和主页链接末尾的 24 位编号。')
    if(platform==='X')valid(/^@?[A-Za-z0-9_]{1,15}$/.test(patch.account),'请在发布账号处填写 X 用户名，例如 @example')
  }
  patch.cost=numeric(fd.get('cost'))
  patch.boost=fd.get('platform')==='公众号'||p?.platform==='公众号'?null:numeric(fd.get('boost'))
  for(const k of ['published','boostFrom','boostTo'])patch[k]=when(fd.get(k))
  valid(!patch.boostTo||(patch.boostFrom&&patch.boostFrom<patch.boostTo),'请先填写投流开始时间，结束时间要晚于开始时间。')
  valid(!patch.published||patch.published<c.end&&patch.published<=(p?.samples[0]?.t??Infinity),'发布时间必须早于监测结束时间，也不能晚于第一次记录数据的时间。')
  if(p)Object.assign(p,patch)
  else register(c,{...patch,url:fd.get('url'),platform:fd.get('platform')})
  event(c,p?'编辑帖子':'登记帖子')
}
export const ruleFields=c=>group('每次互动算几分',Object.entries(c.weights).map(([k,v])=>number(metrics[k],k,v,'min="0" max="10000" step="0.01" required')).join('')+number('累计多少分可得满分（100 分）','target',c.target,'required min="1" step="1" max="1000000000"'))+hint('例如点赞填 1、评论填 3，一条评论就相当于三个赞。填 0 的项目不计分。参与计分的项目只要有一项缺数据，这篇就不评分。仅对本次活动生效。')
export const help=how
export const adapters=more
