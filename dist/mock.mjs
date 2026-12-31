import {profiles,register,event,valid,latest,last,windowStart,windowEnd,campaign,feedback,status} from './core.mjs'

const hour=3600000
const demoPosts=[
  ['纸灯工作室','Lumen Notes 发布，一键整理会议纪要','official',null],
  ['小屿的工具箱','把一小时访谈整理成一页笔记','paid',2400],
  ['河岸效率社','三种会议记录方式实测','paid',1850],
  ['薄荷日程簿','从录音到待办，开会前后的一天','partner',null],
  ['六点半收工','终于不用反复回听了','organic',null],
  ['桌边实验室','转写和导出，哪个功能最实用？','paid',1320],
  ['林间便签','我会留下的三个工作流','organic',null],
  ['铅字与茶','笔记工具能听懂方言吗','unknown',null],
  ['山雾观察员','跨时区开会以后怎么对齐进度','organic',null],
  ['向北的钟','产品访谈的周五复盘','partner',null],
  ['冬青记录馆','试了试新出的智能笔记','organic',null],
  ['纸灯工作室','会议模板与隐私设置指南','official',null]
]
const messages=[
  '自动分出发言人很方便，能导出到日历吗？','离线时能不能只存本地？担心录音被上传。',
  '转写很准，访谈整理省时太多了。','想看一下多人会议的总结效果。','请问团队套餐怎么收费？',
  '导出 Markdown 很好用，周报可以直接用。','同步偶尔有延迟，重新打开才显示。','模板能不能分享给其他人？',
  '试了一次，识别专业术语不准。','免费版每月能录多久？','待办和会议时间分得很清楚！',
  '希望支持双语翻译和字幕。','我喜欢直接定位到原始录音的功能。','手机版导出失败，在哪提交反馈？',
  '可以自定义常用词库吗？','本地加密的说明很清楚。','有批量导入的计划吗？','打开很快，会议中切换很方便。'
]
const waves=[2,3,5,4,2,1,1,2,3,6,9,7,4,3,2,2,2,5,8,14,8,5,6,7,11,16,12,9,8,5,8,10]
// Scripted cases for the monitoring rules, keyed by demo URL and 20-minute step.
const cases={
  'https://post.example/note/3':{from:31,to:45,times:5.5},       // promotion that works
  'https://post.example/stream-1/2':{from:40,to:41,times:16},    // reads and interactions jump together
  'https://post.example/stream-0/0':{from:65,to:78,times:3.4},   // after a large account quotes the post
  'https://post.example/stream-1/5':{from:57,to:57,fake:8600}    // reads only
}
const feed=(p,index,step,t)=>{
  const plot=cases[p.url],live=plot&&step>=plot.from&&step<=plot.to
  const before=latest(p),v=waves[step%waves.length],factor=[17,36,12,27,19,7,14,6,15,9,13,8][index%12]
  const growth=Math.round((v+1)*(factor+1)*(1.5+Math.sin(step*0.71+index*3)*0.76)*(live&&plot.times||1))
  const newValues={views:growth*3,reads:growth*2,impressions:growth*5,likes:Math.round(growth*(.128+.044*Math.cos(step+index/3))),
    comments:Math.round(growth*(.014+.011*Math.sin(step*1.3)+.005*(index%3))),saves:Math.round(growth*(.08+.048*Math.sin(step*.67))),shares:Math.round(growth*.012),reposts:Math.round(growth*.041),quotes:Math.round(growth*.009),bookmarks:Math.round(growth*.037),wow:Math.round(growth*.013)}
  const s={t,source:'mock'}
  for(const k of profiles[p.platform]||['likes','comments'])s[k]=(before?.[k]??0)+newValues[k]
  if(live&&plot.fake)s.reads+=plot.fake
  if(p.platform==='小红书'){
    // Simulated reading service returns on its own clock, independently of interactions.
    if(step%13===2&&before)delete s.reads
    else {
      s.reads=(p.samples.findLast(v=>v.reads!=null)?.reads??0)+newValues.reads
      s.readAt=Math.max(p.published??p.registered,t-(index%4===0?120000:0))
    }
  }
  if(p.kind==='official'&&['X','小红书'].includes(p.platform)){
    const onX=p.platform==='X'
    s.followers=(onX?4120:2360)+Math.floor(step*(onX?2:3)+10*Math.sin(step*.4))
  }
  return s
}
// Hourly API applications, starting one day before launch.
function applications(c){
  const points=[]
  for(let i=-24;c.start+(i+1)*hour<=c.now;i++){
    const clock=(((i+8)%24)+24)%24,base=clock<7?4:clock<9?9:clock<23?21:11
    let n=base+3*Math.sin(i*1.7)
    if(i>=0)n+=base*.7+24*Math.exp(-i/5)
    if(i>=13)n+=16*Math.exp(-(i-13)/2)
    if(i>=22)n+=72*Math.exp(-(i-22)/4)
    points.push({t:c.start+i*hour,n:Math.max(0,Math.round(n))})
  }
  return points
}
export function tick(c,mode='normal'){
  valid(c.source==='mock','手动刷新只适用于模拟活动，请先切换到示例。')
  valid(c.state==='active'&&c.now<c.end,'活动已暂停或结束。暂停的活动需先恢复才能刷新。')
  const retry=mode==='retry'
  const step=c.intervalMinutes*60000
  const t=retry?c.now:Math.max(c.start,c.now+step)
  valid(c.calls<c.maxCalls,'模拟调用次数已用完。请在「编辑主题」里提高上限后再刷新。')
  if(t>c.end){c.now=c.end;c.state='ended';event(c,'到期停止');return '监测时段已结束，模拟采集已停止。'}
  let ok=0,failed=0
  for(const [i,p] of c.posts.entries()){
    if(c.calls>=c.maxCalls)break
    if(t>windowEnd(c,p))continue
    if(retry&&!p.error||t<windowStart(c,p)||t<=(latest(p)?.t??-1)||(!retry&&p.retryAt>t))continue
    c.calls++
    if(mode==='fail'&&!failed){
      p.error='模拟查询过于频繁，请稍后重试（429）';p.failures++;p.retryAt=t+step*Math.min(8,2**(p.failures-1))
      failed++
      continue
    }
    const n=Math.floor((t-c.start)/step)
    p.samples.push(feed(p,i,n,t))
    if((i+n)%13===0)feedback(p,messages[(n+i*3)%messages.length],t,'m-'+n)
    p.error='';p.retryAt=null;p.failures=0;ok++
  }
  c.now=t
  if(c.conversion?.simulated)c.conversion.points=applications(c)
  if(t===c.end)c.state='ended'
  const message=`新增 ${ok} 条数据记录${failed?'，有 1 篇因查询过于频繁未更新，稍后会重试':''}${c.calls>=c.maxCalls?'，已到上限':''}`
  event(c,retry?'手动重试':failed?'部分失败':'模拟采集',message)
  return message
}

export function makeDemo(){
  const start=Date.UTC(2026,8,16,0)
  const c=campaign({demo:true,source:'mock',name:'Lumen Notes 新品发布',brand:'纸灯工作室',product:'Lumen Notes',
    topic:'让会议结束在散会那一刻',brief:'发布一款 AI 会议笔记工具，观察访谈转写、会议总结与本地隐私功能引起的讨论，筛选值得二次合作的创作者。',
    keywords:'Lumen Notes，会议笔记，智能转写',official:'纸灯工作室',platforms:['小红书','X','公众号'],
    launch:start,finish:start+120*hour,start,end:start+168*hour,now:start-hour/3,intervalMinutes:20,windowHours:48,budget:18000,extra:900,maxCalls:6000,target:3600})
  for(const [i,[account,title,kind,cost]] of demoPosts.entries()){
    const platform=c.platforms[0],published=start+Math.floor(i*1.35)*hour
    register(c,{platform,url:'https://post.example/note/'+(i+1),account,title,kind,cost,published,
      deal:kind==='paid'?'图文测评':kind==='partner'?'产品试用':'',...i===2?{boost:650,boostFrom:start+10*hour,boostTo:start+15*hour}:i===1?{boost:800,boostFrom:start+8*hour,boostTo:start+13*hour}:{}},published)
  }
  const angle={
    X:['Meet Lumen Notes. A meeting ends when the call ends.','I tested speaker labels on a three-person interview','Turning a voice memo into a shared checklist','My first bilingual meeting with Lumen Notes','Can a notebook remember the decisions, not just the words?','Where should an AI notebook keep the audio?'],
    公众号:['把每一场讨论还给参与者，Lumen Notes 正式上线','同一段录音，三份会议纪要有什么不同？','远程团队的会议记录，最容易漏掉哪一步','一个编辑部的录音整理实验','从访谈到原稿，哪些步骤还需要人工确认','一份会议模板，如何改变周会后的协作','团队选购工具前，先问这几个隐私问题','复盘一次 45 分钟的产品访谈','我们把整理好的笔记分享给了同事']
  }
  for(const [j,platform] of ['X','公众号'].entries()){
    for(const [i,title] of angle[platform].entries()){
      const [account,,kind,cost]=demoPosts[i],published=start+(i*2+j)*hour+(i===5?-9:1)*60000
      register(c,{platform,url:`https://post.example/stream-${j}/${i}`,account,title,kind,cost:cost?cost-200*j:null,deal:cost?'联合首测':'',published,boost:!j&&i===0?750:null},published)
    }
  }
  // What a keyword search would bring in. Shown on the page, not tracked yet.
  c.found=[['X','@studio_kei','Lumen Notes 能不能导出成 Markdown？试了三天的感受',25],['小红书','小满的办公桌','会议笔记这样记，散会就能交差',22.5],['公众号','效率观察员','智能转写工具横评：六款产品，一场两小时的会',19]]
    .map(([platform,account,title,at],i)=>({id:'demo-found-'+i,platform,url:'https://post.example/found/'+(i+1),account,title,published:start+at*hour,at:start+26*hour,word:['Lumen Notes','会议笔记','智能转写'][i]}))
  c.conversion={name:'API 申请量',simulated:true,points:[]}
  event(c,'创建示例','Demo Data · 合成活动',start)
  for(let i=0;i<79;i++){
    tick(c,i===9||i===21?'fail':'normal')
    if(i===9)tick(c,'retry')
  }
  c.posts.forEach((p,i)=>feedback(p,messages[(2*i+1)%messages.length],p.published+hour,'intro'))
  c.posts[1].feedback[0].irony=true
  const mention=(url,h,data)=>{c.posts.find(p=>p.url===url).mentions=[{id:'demo-'+h,t:start+h*hour,kind:'引用',...data}]}
  mention('https://post.example/stream-0/0',21.5,{account:'@mira_builds',followers:1280000,tone:'正向',text:'用了一周，终于有个会议工具能记住谁答应了要做什么。'})
  mention('https://post.example/stream-0/5',15,{account:'@privacy_owen',followers:326000,tone:'负向',text:'演示不错，但整篇没说录音会在服务器上存多久，这一点得讲清楚。'})
  for(const [i,p] of c.posts.entries()){
    p.feedback.forEach((f,j)=>{f.likes=(i*5+j*3)%37})
  }
  return c
}
