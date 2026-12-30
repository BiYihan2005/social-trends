import {apiFields,how,more} from './guide.mjs'
import {iso,profiles,metrics,kinds,clock,status,valid,validate,campaign,register,event} from './core.mjs'
import {sources,apiHelp} from './views.mjs'
import {field,area,pick,small,hint,panel,esc as h} from './ui.mjs'
const dt=(label,k,t,required=false)=>field(label+' · UTC',k,t==null?'':iso(t).slice(0,16),'datetime-local',(required?'required ':'')+'min="2000-01-01T00:00" max="2099-12-31T23:59"')
const number=(label,k,val,attr='min="0" step="0.01" max="1000000000000"')=>field(label,k,val,'number',attr)
const group=(title,content)=>`<fieldset><legend>${title}</legend><div class="fields">${content}</div></fieldset>`
export const when=value=>value?Date.parse(value+'Z'):null
export const numeric=value=>value===''||value==null?null:Number(value)
export const configFields=(c,create)=>group('宣发主题',
  field('Campaign 名称 *','name',c.name,'text','required placeholder="例如，春季新品发布"')+
  (create?pick('数据来源','source',sources,c.source):field('数据来源（创建后固定）','fixed',sources[c.source],'text','disabled'))+
  '<p class="wide hint" id="sourcehint"></p>')+
  apiFields(c)+
  (create?'<details class="advanced"><summary>平台、官号、监测时段与预算</summary>':'')+
  group('活动信息',field('品牌','brand',c.brand)+field('产品','product',c.product)+
  field('活动主题','topic',c.topic)+field('官方账号备注','official',c.official)+
  field('X 官号（逗号分隔）','xAccount',c.officials?.X||'')+field('小红书官号（逗号分隔）','redAccount',c.officials?.['小红书']||'')+
  area('活动描述','brief',c.brief)+field('搜索关键词（仅登记，不自动搜索）','keywords',c.keywords,'text','placeholder="多个词用逗号分隔"',true)+
  `<div class="wide" id="commonPlatforms"><span>目标平台 *</span><div class="checks">${Object.keys(profiles).map(k=>`<label><input type="checkbox" name="platforms" value="${h(k)}" ${c.platforms.includes(k)?'checked':''}>${h(k)}</label>`).join('')}</div>
  ${field('其他平台（英文逗号分隔）','custom',c.platforms.filter(k=>!Object.hasOwn(profiles,k)).join(','))}
  </div>`)+
  group('活动与监测窗口',dt('活动开始','launch',c.launch,true)+dt('活动结束','finish',c.finish,true)+dt('监测开始','start',c.start,true)+dt('监测结束','end',c.end,true)+
    number('采样间隔（分钟）','intervalMinutes',c.intervalMinutes,'required min="5" max="525600" step="1"')+
    number('每帖跟踪时长（小时）','windowHours',c.windowHours??48,'required min="1" max="8760" step="1"')+number('累计调用上限（CSV 不调用）','maxCalls',c.maxCalls,'required min="1" step="1" max="1000000"'))+
  group('预算与收益 · CNY',number('计划预算','budget',c.budget)+number('其他活动成本','extra',c.extra)+
    number('可归因增量毛利（未扣活动成本）','profit',c.profit,'min="-1000000000000" max="1000000000000" step="0.01"')+
    `<label class="check"><input type="checkbox" name="confirmed" ${c.confirmed?'checked':''}>已核实销售归因与全部成本</label>`)+
  (create?'</details>':'')+hint('进入主题后点「添加帖子」，登记官方首发、合作链接与费用。请勿填入任何密钥或私人链接。')
export function readCampaign(c,fd,create){
  const old=structuredClone(c)
  for(const k of ['name','brand','product','topic','brief','official','keywords'])c[k]=fd.get(k).trim()
  for(const k of ['finish','launch','start','end'])c[k]=when(fd.get(k))
  for(const k of ['budget','extra','profit','intervalMinutes','maxCalls'])c[k]=numeric(fd.get(k))
  c.windowHours=Number(fd.get('windowHours')||48)
  c.officials={...c.officials,X:(fd.get('xAccount')||'').trim(),'小红书':(fd.get('redAccount')||'').trim()}
  c.confirmed=fd.has('confirmed')
  if(create)c.source=fd.get('source')
  c.platforms=[...new Set([...fd.getAll('platforms'),...(fd.get('custom')||'').split(/[,，]/).map(k=>k.trim()).filter(Boolean)])]
  valid(c.platforms.length<=16&&c.platforms.every(k=>k.length<=40&&!(k in Object.prototype)),'最多 16 个平台，名称不超过 40 字符，请避开保留字')
  if(c.source==='api'){
    const legacy=!create&&old.platforms.length===1&&old.platforms[0]==='Mastodon'
    c.platforms=legacy?old.platforms:fd.getAll('apiPlatform')
    valid(c.platforms.length,'至少选择一个要监测的平台')
    c.xProvider=fd.get('vendor')||'twittrapi'
    c.features=fd.getAll('features')
    c.maxCalls=Number(fd.get('apiCap')||20)
    valid(legacy||!old.posts.length||(old.xProvider||'twittrapi')===c.xProvider,'已有帖子时请新开活动更换 X 数据服务，避免混用口径')
  }
  if(create&&c.source==='mock')c.now=c.start
  valid(c.source!=='mock'||create||c.now>=c.start&&c.now<c.end,'请保留当前模拟时刻所在的窗口')
  valid(!c.posts.some(p=>p.published>=c.end||c.source==='api'&&p.registered>=c.end),'已有帖子超过新监测范围')
  valid(!old.posts.length||c.source!=='mock'||old.intervalMinutes===c.intervalMinutes,'已有模拟帖子，不能更改其历史采样间隔')
  validate(c)
  event(c,create?'新建活动':'更新设置')
  return c
}
export function fieldsPost(c,pl,p={}){
  return group('原帖信息',pick('平台','platform',Object.fromEntries(c.platforms.map(k=>[k,k])),p.platform||pl,p.id?'disabled':'')+
    pick('内容类型','kind',kinds,p.kind||'unknown')+
    field('帖子链接 *','url',p.url,'url',`${p.id?'disabled':'required'} maxlength="2048" placeholder="https://…"`,true)+
    field('发布账号 / 合作博主','account',p.account)+field('帖子标题','title',p.title)+(c.source==='api'&&c.platforms.includes('小红书')?field('小红书官号主页 ID（选填，查涨粉时需末尾 24 位）','userId',p.userId,'text','',true):'')+dt('发布时间（未知可空）','published',p.published)+
    field('合作方式','deal',p.deal)+number('博主合作费（元）','cost',p.cost)+number('投流费（元）','boost',p.boost)+'<output id="feeSum" class="wide"></output>'+
    `<div class="wide">${hint('投流时段与付费合作分开记录，未确认的流量保留为待确认。')}</div>`+
    dt('额外投流开始','boostFrom',p.boostFrom)+dt('额外投流结束','boostTo',p.boostTo))+
    hint(c.source==='api'?'请用原帖完整链接。小红书需浏览器地址中的 /explore/笔记编号，去掉问号后的分享参数。填发布时间更能控制采集截止，公众号请手动补时间。':c.source==='mock'?'只输入 demo 示例，使用 https://post.example/your-id 即可。不会访问任何网页。':'请使用可公开分享的永久链接，移除链接中的授权信息。')
}
export function readPost(c,p,fd){
  const patch=Object.fromEntries(['kind','account','title','deal'].map(k=>[k,fd.get(k).trim()]))
  patch.userId=(fd.get('userId')||p?.userId||'').trim()
  if(c.source==='api'&&patch.kind==='official'&&c.features?.includes('followers')){
    const platform=p?.platform||fd.get('platform')
    if(platform==='小红书')valid(patch.account&&/^[0-9a-f]{24}$/i.test(patch.userId),'请填写官号名称和主页地址末尾的 24 位编号')
    if(platform==='X')valid(/^@?[A-Za-z0-9_]{1,15}$/.test(patch.account),'请在发布账号处填写 X 用户名，例如 @example')
  }
  patch.cost=numeric(fd.get('cost'))
  patch.boost=fd.get('platform')==='公众号'||p?.platform==='公众号'?null:numeric(fd.get('boost'))
  for(const k of ['published','boostFrom','boostTo'])patch[k]=when(fd.get(k))
  valid(!patch.boostTo||(patch.boostFrom&&patch.boostFrom<patch.boostTo),'投流结束时间须晚于投流开始时间')
  valid(!patch.published||patch.published<c.end&&patch.published<=(p?.samples[0]?.t??Infinity),'发布时间不能晚于首笔快照或超出监测结束时间')
  if(p)Object.assign(p,patch)
  else register(c,{...patch,url:fd.get('url'),platform:fd.get('platform')})
  event(c,p?'编辑帖子':'登记帖子')
}
export const ruleFields=c=>group('为每个互动赋予分值',Object.entries(c.weights).map(([k,v])=>number(metrics[k],k,v,'min="0" max="10000" step="0.01" required')).join('')+number('满分所需加权互动量','target',c.target,'required min="1" step="1" max="1000000000"'))+hint('零权重不参与计算。权重为正但没有实测数据时，帖子不参与评分。规则仅作用于本活动。')
export const help=how
export const adapters=more
