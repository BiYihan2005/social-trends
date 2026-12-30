import {btn,small,hint,field,esc as h} from './ui.mjs'
import {status,plan} from './core.mjs'

// Only the team Worker injects this marker. The public preview has connect-src 'none'.
export const hosted=!!globalThis.document?.querySelector?.('meta[name="st-cloud"][content="1"]') &&
  globalThis.location.protocol==='https:' && !globalThis.location.hostname.endsWith('.github.io')
export const account={ready:false,providers:[],rev:null,sessionTag:'',offline:false}
const vendorNames={tikhub:'TikHub',twittrapi:'TwittrAPI',xpoz:'XPOZ',openai:'OpenAI'}
const uses={tikhub:'小红书、公众号',twittrapi:'X · 浏览量',xpoz:'X · 曝光量，需 Live 权限',openai:'AI 整理评论，选用'}
const codes={signin:'请重新登录。请确认邮箱、密码和成员权限。',switched:'登录账号已切换，请重新登录。',setup:'团队站还没配好，请管理员检查三个后台设置。',
  storage:'暂时无法读取工作区，请管理员确认数据库已开通。',key:'密钥格式不对，请只粘贴所选服务商的密钥。',missing:'请先在密钥设置中添加对应服务。',consent:'内容有变化，请重新核对后再确认。',
  stale:'活动刚刚有更新，请关闭窗口，点「同步」后再试。',unsafe:'请从活动资料里移除密钥或数据库地址。',limit:'当前工作区已达容量限制，请先导出数据。',
  plan:'请检查采集时间、帖子链接和请求上限。上限必须高于已经用掉的次数。',no_samples:'没有可发送的留言。确认已采集评论原文，含个人信息的样本会被过滤。',
  cooldown:'请稍后再试。每分钟仅能发起一次 AI 分析。',ai_failed:'未得到可核对的草稿。请检查模型权限和账单，系统不会自动重发。',
  failed:'这次操作未确认成功，请同步后检查状态。请勿重复提交付费请求。'}
const issues={capacity:'工作区已满，请导出数据并联系管理员，已暂停采集',denied:'密钥或套餐无权限，请检查账号',rate_limit:'服务商限流，等待重试',missing_credential:'密钥不可用，请检查设置',no_data:'没有返回有效数据',not_found:'帖子不可见',
  transport:'连接超时',rejected:'请求被拒绝',unavailable:'服务暂不可用',invalid_payload:'返回字段无法识别',outside_window:'已超过跟踪时段',exhausted:'次数用完，可在编辑主题里提高上限',bad_id:'请检查原帖链接'}
const local=t=>t?new Date(t).toLocaleString('zh-CN',{hour12:false}):'—'
const services=c=>[...new Set(c.posts.map(p=>p.platform==='X'?c.xProvider:'tikhub'))]
const counted=c=>c.posts.length*(1+Number(c.features.includes('comments')))+
  c.posts.filter(p=>p.platform==='小红书'&&c.features.includes('readings')).length+
  new Set(c.posts.filter(p=>p.kind==='official'&&p.platform!=='公众号'&&c.features.includes('followers'))
    .map(p=>p.platform+'|'+(p.userId||p.account).replace(/^@/,'').toLowerCase())).size
const missing=c=>services(c).filter(k=>!account.providers.includes(k))
const collection=c=>hosted&&c.source==='api'
export const cloudBar=()=>`<aside class="cloudbar"><div><b>${hosted?account.ready?'我的工作区':'团队工作区':'自动跟踪帖子'}</b>
  <span>${hosted?account.offline?'同步中断，请检查连接':account.ready?'已连接 Supabase · 关页后继续监测':'登录后设置自己的数据服务':'贴上帖子链接，关掉网页也能继续跟踪。需开通团队工作区。'}</span></div>
  <div class="actions flow">${small('cloud',hosted?account.ready?'密钥设置':'登录工作区':'网页自动采集','source')}
  ${account.ready?small('create:api','新建监测','add','primary'):''}</div></aside>`
export function cloudStatus(c){
  if(!collection(c))return ''
  const info=c.cloud,n=c.posts.length
  const keys=missing(c),running=info&&status(c)!=='ended'
  const title=info?'云端已用 '+c.calls+' / '+c.maxCalls+' 次 · '+(status(c)==='ended'?'已结束':c.state==='paused'?'已暂停':info.nextAt?'按计划监测':'暂无待采任务'):
    n?'已登记 '+n+' 篇 · 每轮最多 '+counted(c)+' 次请求':'添加要跟踪的帖子'
  const action=!account.ready?small('cloud','登录工作区','vault','primary'):
    !n?small('add','添加第一篇帖子','add','primary'):!info&&!keys.length?small('cloudStart','开始采集','play','primary'):
      running&&c.state==='active'?small('pause','暂停活动','pause'):running&&c.calls<c.maxCalls&&!keys.length?small('pause','恢复活动','play','primary'):''
  const details=info?'上次成功 '+local(info.lastAt)+' · 下一次计划 '+local(info.nextAt)+'（本地时间）'+
    (info.error?' · '+(issues[info.error]||'部分任务没有更新'):''):
    n?'点「开始采集」前不会扣费。首次建议把请求上限设为 1。':'先粘贴一篇原帖链接。确认开始后，趋势、费用和评论会随数据更新。'
  return `<section class="routehelp"><b>${h(title)}</b>${hint(details)}
  ${keys.length?hint('还需填写 '+keys.map(k=>vendorNames[k]).join('、')+' 的密钥。'):''}
  ${account.offline?hint('网页同步中断，后台可能仍在采集。请检查网络后点同步。'):''}
  <div class="actions flow">${action}${account.ready&&keys.length?small('cloud','密钥设置','source',keys.length?'primary':''):''}
  ${n&&status(c)!=='ended'?small('config','编辑主题','settings'):''}</div></section>`
}
export function toPlan(c){
  const {log,cloud,followerSamples,posts,calls,...fields}=c
  return {...fields,posts:posts.map(({feedback,samples,error,failures,retryAt,...post})=>post)}
}
export function cloudClient({show,notify,fail,apply,reset,current,busy,openSetup}){
  let pending=false,version=0,initial=true
  function clear(){
    version++;initial=false
    Object.assign(account,{ready:false,providers:[],rev:null,sessionTag:'',offline:false})
    reset()
  }
  async function call(op,params={},silent=false){
    if(!hosted)throw new Error('请使用自己的团队专属网址。')
    if(pending)throw new Error('正在同步，请稍后再试。')
    pending=true
    const epoch=version
    try{
      const reply=await fetch('/_st/v1',{method:'POST',redirect:'error',credentials:'same-origin',cache:'no-store',
        signal:AbortSignal.timeout(op==='analyze'?75000:25000),
        headers:{'Content-Type':'application/json','X-ST-Request':'1'},
        body:JSON.stringify({op,...params,rev:account.rev,sessionTag:account.sessionTag})})
      const body=await reply.json()
      if(epoch!==version)return
      if(body.error){
        if(['signin','switched'].includes(body.error)&&account.ready)clear()
        if(silent&&body.error==='signin'){initial=false;return}
        throw new Error(codes[body.error]||codes.failed)
      }
      if(!reply.ok)throw new Error(codes.failed)
      if(op==='login'||op==='logout')window.dispatchEvent(new Event('st-auth'))
      if(op==='logout'){clear();return}
      if(silent&&busy())return
      const offline=account.offline
      account.offline=false
      if(body.campaigns){
        initial=false
        Object.assign(account,{ready:true,rev:body.rev,sessionTag:body.sessionTag,providers:body.providers})
        apply(body.campaigns,op)
      }else if(body.rev!=null)account.rev=body.rev
      else if(offline&&body.unchanged)apply(null,op)
      return body
    }catch(err){
      if(account.ready&&op==='sync'&&!account.offline){account.offline=true;apply(null,op)}
      throw new Error(Object.values(codes).includes(err.message)?err.message:codes.failed)
    }finally{pending=false}
  }
  const ask=(s,fn)=>show(s.title,s.body,s.action,fn,false,true)
  function menu(){
    if(!hosted)return openSetup()
    if(!account.ready){
      return ask({title:'登录工作区',body:hint('请核对团队网址，用管理员为你开通的成员账号登录。登录后会重置本页的示例。')+
        field('成员邮箱','email','','email','required autocomplete="username"')+
        field('登录密码','password','','password','required autocomplete="current-password"'),action:'登录'},async fd=>{
        await call('login',{email:fd.get('email').trim(),password:fd.get('password')})
        menu()
      })
    }
    show('密钥设置',`<p>只填你要用的服务。小红书和公众号可以共用一个 TikHub 账号，X 选一家即可。</p>
      ${Object.entries(vendorNames).map(([k,name])=>{
        const exists=account.providers.includes(k)
        return `<div class="cloudkey"><div><b>${name}</b> <small>${exists?'已保存':'未设置'}</small><div>${uses[k]}</div></div>
          <div class="actions">${small('key:'+k,exists?'更换':'添加')+ (exists?small('remove:'+k,'移除'):'')}</div></div>`
      }).join('')}
      ${hint('密钥由团队后台加密保存，网页不会显示已保存的内容。保存不扣费，开始采集或确认发送评论后可能收费。')}
      <div class="actions flow">${btn('create:api','新建监测','add','primary')+small('close','返回活动')+small('signout','退出登录')}</div>`)
  }
  function key(name,remove){
    if(!hosted||!account.ready||!Object.hasOwn(uses,name))return menu()
    const label=vendorNames[name]
    const url={tikhub:'https://user.tikhub.io/',xpoz:'https://www.xpoz.ai/',twittrapi:'https://www.twittrapi.com/',openai:'https://platform.openai.com/api-keys'}[name]
    const body=remove?'':`<p>在 <a href="${url}" target="_blank" rel="noopener noreferrer">${label} 后台 ↗</a> 创建自己的 API Key。只粘贴密钥本身。</p>`+
      field('API Key','secret','','password','required minlength="12" maxlength="512" autocomplete="off" spellcheck="false"')
    ask({title:(remove?'移除':'设置')+label,body:body+hint('不要使用他人或公司的共享密钥。更换或移除采集密钥会暂停使用它的活动。'),action:remove?'确认移除':'加密保存'},async fd=>{
      await call(remove?'remove':'key',{provider:name,...remove?{}:{value:fd.get('secret').trim()}})
      menu()
    })
  }
  function start(c,resume=false){
    if(!hosted||!account.ready)return menu()
    if(missing(c).length)throw new Error('请先在首页「密钥设置」添加 '+missing(c).map(k=>vendorNames[k]).join('、')+'，再来更新活动。')
    plan({...c,state:'active'})
    if(c.calls>=c.maxCalls)throw new Error('请在「编辑主题」里把上限调到已用次数以上。')
    const names=services(c).map(k=>vendorNames[k]).join('、')
    show('确认采集范围',`<p><b>${h(c.name)}</b> · ${c.posts.length} 篇</p>
      <p>用你自己的 ${names} 账号，每 ${c.intervalMinutes} 分钟检查一轮。每轮最多 ${counted(c)} 次请求，整个活动还可请求 ${c.maxCalls-c.calls} 次。</p>
      ${hint('截止 '+local(c.end)+'，每帖最多跟踪 '+c.windowHours+' 小时。按服务商账单收费，失败或缺数也可能计费。')}
      ${hint('确认后，活动资料、费用和结果保存到团队的 Supabase。关页后仍会继续采集，暂停请回到活动页面。')}
      <label class="check"><input type="checkbox" required>我有权采集这些帖子，同意按上面的次数使用自己的额度。</label>`,
      resume?'确认恢复':c.cloud?'更新并启动':'确认开始',async()=>{
        await call(resume?'resume':'start',resume?{id:c.id,consent:true}:{campaign:toPlan(c),consent:true})
        return '已启动。后台按到期顺序采集，网页会自动更新。'
      })
  }
  async function analyze(c){
    if(!c.cloud||!account.providers.includes('openai'))return menu()
    const {samples}=await call('preview',{id:c.id})
    show('确认发送的评论',`<p>只把以下 ${samples.length} 条文字和临时编号发给 OpenAI，使用你的 API 额度。若发现个人信息，请取消。</p>
      ${samples.map(s=>`<p><b>${s.id}</b>　${h(s.text)}</p>`).join('')}
      <label class="check"><input type="checkbox" required>已逐条核对，确认有权发送并接受可能产生的费用。</label>`,
      '发送并生成草稿',async()=>{
        const {draft}=await call('analyze',{id:c.id,selection:JSON.stringify(samples),consent:true})
        show('评论总结草稿',hint('请对照原文核实，复制确认过的结论到复盘报告。')+'<pre>'+h(draft)+'</pre>')
      })
  }
  const run=(op,params)=>call(op,params).catch(fail)
  function action(a,id,c){
    if(a==='cloud')menu()
    else if(a==='key'||a==='remove')key(id,a==='remove')
    else if(a==='signout')show('退出登录',hint('云端采集继续运行。本页的草稿、导入表和示例修改会清除，请先导出需要的内容。'),'确认退出',()=>call('logout'))
    else if(a==='sync')run('sync',{}).then(result=>{if(result)notify('已同步最新数据')})
    else if(a==='cloudStart')start(c)
    else if(c.cloud&&a==='aihelp')analyze(c).catch(fail)
    else if(c.cloud&&a==='pause'){
      if(c.state==='paused')start(c,true)
      else run('pause',{id:c.id}).then(r=>{if(r)notify('已暂停。已发出的请求仍可能计费。')})
    }else if(c.cloud&&a==='end'){
      show('结束活动',hint('停止后续采集，保留已有数据。结束后无法恢复。'),'确认结束',()=>call('end',{id:c.id}).then(()=> '已结束'))
    }else return false
    return true
  }
  function poll(first=false){
    if(hosted&&(first||initial||account.ready)&&!pending&&!busy())call('sync',{},true).catch(()=>{})
  }
  return {action,start,menu,poll,invalidate:clear,review:(c,edit)=>call('review',{id:c.id,edit})}
}
