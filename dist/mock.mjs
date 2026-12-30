import {profiles,register,event,valid,latest,last,windowStart,campaign,feedback,status} from './core.mjs'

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
const feed=(p,index,step,t)=>{
  const before=latest(p),v=waves[step%waves.length],factor=[17,36,12,27,19,7,14,6,15,9,13,8][index%12]
  const growth=Math.round((v+1)*(factor+1)*(1.5+Math.sin(step*0.71+index*3)*0.76))
  const newValues={views:growth*3,reads:growth*2,impressions:growth*5,likes:Math.round(growth*(.128+.044*Math.cos(step+index/3))),
    comments:Math.round(growth*(.014+.011*Math.sin(step*1.3)+.005*(index%3))),saves:Math.round(growth*(.08+.048*Math.sin(step*.67))),shares:Math.round(growth*.012),reposts:Math.round(growth*.041)}
  const s={t,source:'mock'}
  for(const k of profiles[p.platform]||['likes','comments'])s[k]=(before?.[k]??0)+newValues[k]
  if(p.kind==='official')s.followers=2300+step*13+Math.floor(step**1.5)
  return s
}
export function tick(c,mode='normal'){
  valid(c.source==='mock','仅模拟活动可以手动刷新')
  valid(c.state==='active'&&c.now<c.end,'活动已暂停或到期')
  const retry=mode==='retry'
  const step=c.intervalMinutes*60000
  const t=retry?c.now:Math.max(c.start,c.now+step)
  valid(c.calls<c.maxCalls,'已达到模拟调用上限，可在设置中调整')
  if(t>c.end){c.now=c.end;c.state='ended';event(c,'到期停止');return '已到监测结束时间'}
  let ok=0,failed=0
  for(const [i,p] of c.posts.entries()){
    if(c.calls>=c.maxCalls)break
    if(retry&&!p.error||t<windowStart(c,p)||t<=(latest(p)?.t??-1)||(!retry&&p.retryAt>t))continue
    c.calls++
    if(mode==='fail'&&!failed){
      p.error='模拟限流 · HTTP 429';p.failures++;p.retryAt=t+step*Math.min(8,2**(p.failures-1))
      failed++
      continue
    }
    const n=Math.floor((t-c.start)/step)
    p.samples.push(feed(p,i,n,t))
    if((i+n)%7===0)feedback(p,messages[(n+i*3)%messages.length],t,'m-'+n)
    p.error='';p.retryAt=null;p.failures=0;ok++
  }
  c.now=t
  if(t===c.end)c.state='ended'
  const message=`新增 ${ok} 个快照${failed?'，1 帖限流，等待重试':''}${c.calls>=c.maxCalls?'，已到上限':''}`
  event(c,retry?'手动重试':failed?'部分失败':'模拟采集',message)
  return message
}

export function makeDemo(){
  const start=Date.UTC(2026,8,16,0)
  const c=campaign({demo:true,source:'mock',name:'Lumen Notes 新品发布',brand:'纸灯工作室',product:'Lumen Notes',
    topic:'让会议结束在散会那一刻',brief:'发布一款虚构的 AI 会议笔记工具，观察访谈转写、会议总结与本地隐私功能引起的讨论，筛选值得二次合作的创作者。',
    keywords:'Lumen Notes，会议笔记，智能转写',official:'纸灯工作室',platforms:['小红书','X','B站','公众号'],
    launch:start,finish:start+120*hour,start,end:start+168*hour,now:start-hour,intervalMinutes:60,budget:18000,extra:900,maxCalls:6000,target:3600})
  for(const [i,[account,title,kind,cost]] of demoPosts.entries()){
    const platform=c.platforms[0],published=start+Math.floor(i*1.35)*hour
    register(c,{platform,url:'https://post.example/note/'+(i+1),account,title,kind,cost,published,
      deal:kind==='paid'?'图文测评':kind==='partner'?'产品试用':'',...i===2?{boostFrom:start+10*hour,boostTo:start+15*hour}:{}},published)
  }
  for(const [j,platform] of c.platforms.slice(1).entries()){
    for(const i of [0,2,3,4,7,9].slice(0,6-j)){
      const [account,title,kind,cost]=demoPosts[i],published=start+(i+j)*hour
      register(c,{platform,url:`https://post.example/stream-${j}/${i}`,account,title,kind,cost:cost?cost-200*j:null,deal:cost?'联合首测':'',published},published)
    }
  }
  event(c,'创建示例','Demo Data · 合成活动',start)
  for(let i=0;i<29;i++){
    tick(c,i===9||i===21?'fail':'normal')
    if(i===9)tick(c,'retry')
  }
  c.posts.forEach((p,i)=>feedback(p,messages[(2*i+1)%messages.length],p.published+hour,'intro'))
  return c
}
