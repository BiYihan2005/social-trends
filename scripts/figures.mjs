// Draw the README figures in Chinese and English. The covers use Mac fonts, so the README shows their WebP exports. The cover is drawn from the app's demo data.
import {writeFileSync} from 'node:fs'
import {makeDemo} from '../dist/mock.mjs'
import {lanes} from '../dist/channels.mjs'

const font="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei','Noto Sans CJK SC',sans-serif"
const esc=s=>String(s).replace(/[&<>]/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[k]))
const text=(x,y,s,size,fill,more='')=>`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${more}>${esc(s)}</text>`
const bold='font-weight="600"'
const save=(name,w,h,title,desc,body)=>writeFileSync(new URL('../docs/images/'+name,import.meta.url),
`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="${font}" role="img" aria-labelledby="t d">
<title id="t">${esc(title)}</title>
<desc id="d">${esc(desc)}</desc>
${body}
</svg>
`)
const logo=(x,y,size)=>`<g transform="translate(${x} ${y}) scale(${size/40})"><rect width="40" height="40" rx="12" fill="url(#logo)"/><path d="M8 25 15 15 23 25 31 12" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/><circle cx="31" cy="12" r="3.7" fill="#a3f8d5"/></g>`
const logoFill='<linearGradient id="logo" x2="1" y2="1"><stop stop-color="#6480ff"/><stop offset="1" stop-color="#2c45cf"/></linearGradient>'

/* Cover: four layers of waves. Each is the reach gained over the demo campaign, by platform and in total. */
const serif="'Songti SC','STSong','Noto Serif CJK SC','Source Han Serif SC',Georgia,serif",latin="Baskerville,'Times New Roman',Times,'Songti SC',serif",brush="'Xingkai SC','STXingkai','Kaiti SC',KaiTi,serif"
const demo=makeDemo()
const gains=k=>demo.posts.filter(p=>!k||p.platform===k).flatMap(p=>{
  const row=lanes(demo,p)[0].points.filter(v=>v.n!=null)
  return row.slice(1).map((v,i)=>[v.t,Math.max(0,v.n-row[i].n)])
})
const span=gains().map(v=>v[0]),begin=Math.min(...span),finish=Math.max(...span)
const swell=(k,width)=>{
  const rows=gains(k),wave=[...Array(41).keys()].map(i=>rows.reduce((n,[t,v])=>n+v*Math.exp(-((((t-begin)/(finish-begin)-i/40)/width)**2)/2),0))
  const low=Math.min(...wave),high=Math.max(...wave)
  return wave.map(v=>(v-low)/(high-low))
}
const shapes=[swell(null,.09),swell('公众号',.075),swell('X',.08),swell('小红书',.07)]
// Draw one swell between x0 and x1, with its trough at `base` and its crest `tall` above it.
const swellPath=(shape,x0,x1,base,tall,flip)=>{
  const row=flip?[...shape].reverse():shape,at=row.map((v,i)=>[x0+(x1-x0)*i/(row.length-1),base-tall*v])
  return 'M'+at[0].map(v=>v.toFixed(1)).join(' ')+at.slice(1).map(([x,y],i)=>`Q${at[i][0].toFixed(1)} ${at[i][1].toFixed(1)} ${((x+at[i][0])/2).toFixed(1)} ${((y+at[i][1])/2).toFixed(1)}`).join('')+'L'+at.at(-1).map(v=>v.toFixed(1)).join(' ')
}
const tides=[['#2f4bc4','#3a5fe0',0,1],['#3a5cf0','#5f8bff',1,0],['#5c8dff','#7fc0ff',2,1],['#4fc4d6','#7df0d2',3,0]]
const tideFill=tides.map(([a,b],i)=>`<linearGradient id="tide${i}"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join('')
const sea=(w,h,top,tall)=>tides.map(([,,k,flip],i)=>{
  const d=swellPath(shapes[k],-10,w+10,top+i*tall*.6,tall,flip)
  return `<path d="${d}V${h+9}H-10Z" fill="url(#tide${i})" fill-opacity="${[.5,.72,.8,.9][i]}" stroke="#fff" stroke-opacity=".28" stroke-width="1.2"/>`
}).join('')
const W=1200,H=600
function cover(name,w){
  const [x0,x1]=w.band,cut=w.cuts
  const bands=cut.map((y,i)=>`<path d="${swellPath(shapes[(i+1)%4],x0,x1,y+14,26,i%2)}V${H}H${x0}Z" fill="${['#c4d4ff','#86a8ff','#6fe0d0'][i]}"/>`).join('')
  save(name,W,H,w.title,w.desc,`<defs>${logoFill}${tideFill}
<linearGradient id="bg" x2="1" y2="1"><stop stop-color="#0c1534"/><stop offset=".6" stop-color="#15275f"/><stop offset="1" stop-color="#1e3f8d"/></linearGradient>
<radialGradient id="g1"><stop stop-color="#4d6bfa" stop-opacity=".5"/><stop offset="1" stop-color="#4d6bfa" stop-opacity="0"/></radialGradient>
<clipPath id="card"><rect width="${W}" height="${H}" rx="28"/></clipPath>
<clipPath id="word">${w.word}</clipPath></defs>
<g clip-path="url(#card)"><rect width="${W}" height="${H}" fill="url(#bg)"/><ellipse cx="960" cy="150" rx="470" ry="300" fill="url(#g1)"/>
${sea(W,H,492,58)}
<g clip-path="url(#word)"><rect width="${W}" height="${H}" fill="#fff"/>${bands}</g>
${w.rest}
${logo(1000,50,30)}${text(1040,72,'Social Trends',19,'#fff','font-weight="600"')}</g>`)
}
const about='底部四层声浪，按 demo 示例里三个平台和全部帖子每个时段的涨幅画成'
cover('cover.svg',{title:'声浪 Making Waves，Social Trends 社媒传播监测与复盘',desc:about,band:[70,620],cuts:[194,230,264],
  word:`<text x="62" y="268" font-size="262" font-weight="700" font-family="${brush}" letter-spacing="-14">声浪</text>`,
  rest:text(604,236,'Making Waves',74,'#dfe8ff',`font-style="italic" font-family="${latin}"`)
    +text(84,374,'社媒传播监测与复盘',32,'#fff',`font-weight="700" font-family="${serif}" letter-spacing="2"`)
    +text(84,410,'小红书　公众号　X',18,'#b9c8f2',`font-family="${serif}"`)})
cover('cover.en.svg',{title:'Making Waves. Social Trends, social campaign monitoring and review',desc:'The four waves are the reach gained over the demo campaign, for each of three platforms and in total',band:[60,1160],cuts:[208,234,258],
  word:`<text x="74" y="268" font-size="154" font-style="italic" font-weight="600" font-family="${latin}" letter-spacing="-2">Making Waves</text>`,
  rest:text(84,350,'Social campaign monitoring and review',33,'#fff',`font-family="${latin}"`)
    +text(84,390,'rednote,  WeChat,  X',19,'#b9c8f2',`font-family="${latin}"`)})
save('wave.svg',1200,120,'声浪','页尾的声浪图案',`<defs>${tideFill}<clipPath id="c"><rect width="1200" height="120" rx="20"/></clipPath></defs><g clip-path="url(#c)"><rect width="1200" height="120" fill="#13235a"/>${sea(1200,120,52,32)}</g>`)

/* Flow and architecture share these pieces. */
const ink='#0f1b3d',soft='#55627f'
const base=(w,h)=>`<defs>${logoFill}<linearGradient id="deep" x2="1" y2="1"><stop stop-color="#111d47"/><stop offset="1" stop-color="#24459a"/></linearGradient>
<linearGradient id="page" x2="1" y2="1"><stop stop-color="#e9efff"/><stop offset=".55" stop-color="#f6f8fe"/><stop offset="1" stop-color="#e6f7f2"/></linearGradient>
<marker id="a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M2 1.5 8 5 2 8.5" fill="none" stroke="#6f80ae" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>
<rect width="${w}" height="${h}" rx="28" fill="url(#page)"/>`
const card=(x,y,w,h,title,lines,color='#4361ee')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="#fff" stroke="#dfe5f4"/><rect x="${x+22}" y="${y+24}" width="5" height="19" rx="2.5" fill="${color}"/>
${text(x+38,y+40,title,19,ink,bold)}${lines.map((s,i)=>text(x+22,y+69+i*25,s,15,soft)).join('')}`
const arrow=(d,both=false)=>`<path d="${d}" fill="none" stroke="#6f80ae" stroke-width="2" marker-end="url(#a)" ${both?'marker-start="url(#a)"':''}/>`
const head=(x,y,n,s)=>`<circle cx="${x+15}" cy="${y-7}" r="15" fill="#4361ee"/>${text(x+15,y-1,n,16,'#fff','font-weight="700" text-anchor="middle"')}${text(x+42,y,s,22,ink,`font-weight="700" font-family="${serif}"`)}`

function flow(name,w){
  save(name,1200,540,w.title,w.desc,`${base(1200,540)}
${w.heads.map((s,i)=>head([44,480,872][i],62,i+1,s)).join('')}
${card(44,92,312,114,...w.cards[0],'#8f6ae0')}${card(44,226,312,114,...w.cards[1],'#4361ee')}${card(44,360,312,136,...w.cards[2],'#0e9f8a')}
${arrow('M356 149H396Q418 149 418 171V272Q418 294 440 294H470')}${arrow('M356 294H470')}${arrow('M356 428H396Q418 428 418 406V316Q418 294 440 294H470')}
<rect x="480" y="92" width="276" height="404" rx="22" fill="url(#deep)"/>
${w.views.map(([a,b],i)=>`<circle cx="514" cy="${132+i*77}" r="6" fill="${['#ff8f7a','#8fb4ff','#8ff5d8','#ffc48f','#c9b3ff'][i]}"/>${text(534,139+i*77,a,18,'#fff',bold)}${text(534,164+i*77,b,14.5,'#c3cff0')}`).join('')}
${arrow('M756 294H806Q828 294 828 272V198Q828 176 850 176H862')}${arrow('M806 294Q828 294 828 316V390Q828 412 850 412H862')}
${card(872,92,284,168,...w.out[0],'#ef6c35')}${card(872,328,284,168,...w.out[1],'#ef6c35')}`)
}
flow('flow.svg',{title:'Social Trends 使用流程',desc:'先选一种数据来源，再在网页里看提醒、趋势、费用和评论，最后导出复盘报告和数据表格',
  heads:['先把数据放进来','在网页里看','最后拿走'],
  cards:[['demo 示例',['打开网站就能看','27 篇模拟的帖子']],['自己的投放表',['Excel 存成 CSV 再导入','不花钱，也不用 API Key']],['自动采集',['登记帖子链接，到点自己去查','可以用自己的电脑','也可以开一个团队网站']]],
  views:[['监测提醒','哪几篇有问题，哪几篇涨得好'],['帖子趋势','什么时候涨的，涨了多少'],['费用和投流','每千次阅读花了多少钱'],['用户评论','大家在问什么，哪些还没回'],['转化数据','发帖后申请量有没有变多']],
  out:[['复盘报告',['各平台的趋势和排名','费用和投放效果','用户原话和你写的结论','存成 Markdown 文件']],['数据表格',['每次记录的数据 CSV','评论 CSV','可以用 Excel 打开','也可以留着以后复查']]]})
flow('flow.en.svg',{title:'How Social Trends is used',desc:'Choose a data source, read alerts, trends, costs and comments on the site, then export a report and tables',
  heads:['Bring data in','Read it on the site','Take it away'],
  cards:[['Demo campaign',['Open the site and look around','27 simulated posts']],['Your own spreadsheet',['Save Excel as CSV and import','Free, no API key needed']],['Automatic collection',['Register links, checked on schedule','On your own computer,','or on a team site you deploy']]],
  views:[['Alerts','Posts in trouble or taking off'],['Post trends','When it grew, and how much'],['Cost and promotion','What a thousand reads cost'],['Comments','Questions, and open replies'],['Conversions','Did sign-ups rise after posting']],
  out:[['Campaign report',['Trends and rankings','Cost and promotion results','User quotes, your conclusion','Saved as Markdown']],['Data tables',['Every recorded reading, CSV','Comments, CSV','Opens in Excel','Keep it for later checks']]]})

function architecture(name,w){
  const lane=(y,h,color,title,note)=>`<rect x="28" y="${y}" width="1144" height="${h}" rx="22" fill="#fff" fill-opacity=".6" stroke="#dfe5f4"/><rect x="28" y="${y+26}" width="5" height="40" rx="2.5" fill="${color}"/>${text(54,y+42,title,21,ink,`font-weight="700" font-family="${serif}"`)}${note.map((s,i)=>text(54,y+72+i*24,s,14.5,soft)).join('')}`
  const node=(x,y,wide,h,a,b=[],dark=false)=>`<rect x="${x}" y="${y}" width="${wide}" height="${h}" rx="16" fill="${dark?'url(#deep)':'#fff'}" ${dark?'':'stroke="#d5ddf1"'}/>${text(x+wide/2,y+(b.length?32:h/2+6),a,17,dark?'#fff':ink,'font-weight="600" text-anchor="middle"')}${b.map((s,i)=>text(x+wide/2,y+56+i*21,s,13.5,dark?'#c3cff0':soft,'text-anchor="middle"')).join('')}`
  save(name,1200,690,w.title,w.desc,`${base(1200,690)}
${lane(28,142,'#0e9f8a',...w.a)}${node(330,60,190,78,...w.n[0])}${arrow('M520 99H596')}${node(606,60,240,78,...w.n[1],true)}${arrow('M846 99H922')}${node(932,60,210,78,...w.n[2])}
${lane(188,190,'#8f6ae0',...w.b)}${node(330,240,190,86,...w.n[3])}${arrow('M520 283H596',true)}${node(606,240,240,86,...w.n[4],true)}${arrow('M846 270H884Q900 270 900 254V245Q900 236 912 236H922',true)}${arrow('M846 296H884Q900 296 900 312V320Q900 330 912 330H922',true)}${node(932,208,210,58,w.n[5])}${node(932,300,210,58,w.n[6])}
${lane(396,266,'#4361ee',...w.c)}${node(330,486,190,86,...w.n[7])}${arrow('M520 529H596',true)}${node(606,450,240,158,...w.n[8],true)}${arrow('M846 490H884Q900 490 900 474V464Q900 452 912 452H922',true)}${arrow('M846 529H922',true)}${arrow('M846 568H884Q900 568 900 584V594Q900 606 912 606H922',true)}
${node(932,414,210,72,...w.n[9])}${node(932,494,210,72,...w.n[10])}${node(932,574,210,72,...w.n[11])}`)
}
architecture('architecture.svg',{title:'Social Trends 三种用法的数据走向',desc:'导入表格时数据只在浏览器里。用自己的电脑采集时，电脑助手去查数据并存在本机。团队网站由 Cloudflare Worker 按时查数据，存进团队自己的 Supabase。',
  a:['导入表格',['数据只在你的浏览器里','不会上传']],b:['用自己的电脑',['电脑助手按时去查','查的时候电脑要开着','API Key 只在这台电脑上']],c:['团队网站',['后台按时去查，电脑可以关','要登录才能看','API Key 加密后存进数据库','网站和数据库','都在你们自己的账号里']],
  n:[['投放表',['存成 CSV']],['浏览器里的网页',['算增量、画图、出报告']],['报告和表格',['下载到电脑']],['网页',['导出计划，导回结果']],['电脑助手',['Python 写的，自带界面']],['数据服务'],['本机或自己的数据库'],['网页',['同事各自登录']],['Cloudflare Worker',['核对身份和权限','每分钟看有没有到期的帖子','查数据，写回数据库','加密保存 API Key']],['数据服务',['TikHub、TwittrAPI、XPOZ']],['Supabase',['账号、活动、使用记录']],['AI 模型，可选',['确认以后才会发送评论']]]})
architecture('architecture.en.svg',{title:'Where data goes in each of the three setups',desc:'Imported files stay in the browser. The desktop helper collects and stores data locally. A team site uses a Cloudflare Worker and the team’s own Supabase project.',
  a:['Import a spreadsheet',['Data stays in your browser','Nothing is uploaded']],b:['Your own computer',['A desktop helper collects data','The computer must stay on','API keys stay on this computer']],c:['Team site',['Runs in the background','Sign-in required','API keys are stored encrypted','Site and database both live','in accounts your team owns']],
  n:[['Spreadsheet',['saved as CSV']],['Web page',['gains, charts, report']],['Report and tables',['saved to your computer']],['Web page',['plan out, results in']],['Desktop helper',['Python, with a small UI']],['Data service'],['Local or own database'],['Web page',['each member signs in']],['Cloudflare Worker',['checks identity and role','looks for due posts every minute','fetches and saves readings','encrypts API keys']],['Data services',['TikHub, TwittrAPI, XPOZ']],['Supabase',['accounts, campaigns, log']],['AI model, optional',['comments sent once approved']]]})

function palette(name,w){
  const colors=[['#0f1b3d'],['#4361ee'],['#0e9f8a'],['#ef6c35'],['#cf2f48'],['#f4f6fc']]
  save(name,1200,250,w.title,w.desc,`${base(1200,250)}${colors.map(([c],i)=>{
    const x=36+i*190
    return `<rect x="${x}" y="34" width="178" height="182" rx="20" fill="#fff" stroke="#dfe5f4"/><rect x="${x+12}" y="46" width="154" height="78" rx="13" fill="${c}" ${i===5?'stroke="#d5ddf1"':''}/>${text(x+16,153,w.names[i][0],17,ink,bold)}${text(x+16,177,w.names[i][1],13.5,soft)}${text(x+16,200,c,13,'#7a87a6','font-family="ui-monospace,Menlo,Consolas,monospace"')}`
  }).join('')}`)
}
palette('palette.svg',{title:'页面用色',desc:'六种主要颜色和它们的用途',names:[['深蓝','总览、标题和正文'],['蓝','阅读、曝光和主按钮'],['青绿','分享、转发和好消息'],['橙','点赞和投放'],['红','有问题的提醒'],['浅灰蓝','页面背景']]})
palette('palette.en.svg',{title:'Colours used on the site',desc:'Six main colours and what each is for',names:[['Navy','Overview and text'],['Blue','Reads, impressions'],['Teal','Shares, good news'],['Orange','Likes, promotion'],['Red','Problem alerts'],['Pale blue','Page background']]})
