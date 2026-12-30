// Derive the public preview from the same fixture and counters as the app.
import {writeFileSync} from 'node:fs'
import {makeDemo} from '../dist/mock.mjs'
import {cohort,fmt,money,sum,costs} from '../dist/core.mjs'
import {facts,lanes} from '../dist/channels.mjs'
import {report} from '../dist/report.mjs'

const c=makeDemo()
const byPlatform=key=>c.posts.filter(p=>p.platform===key)
const xs=cohort(c,byPlatform('X')).map(p=>facts(c,p))
const value=key=>fmt(sum(xs.map(f=>f[key])))
const panel=(x,platform,post)=>{
  const data=lanes(c,post)
  const end=Math.max(...data.flatMap(a=>a.points.map(p=>p.n)))
  const colors=['#138761','#336bcf','#c97527']
  const traces=data.map(({label,points},i)=>{
    const left=points[0].t, span=points.at(-1).t-left
    let path='',pen='M'
    for(const v of points){
      if(v.n==null){pen='M';continue}
      path+=pen+(24+410*(v.t-left)/span).toFixed(2)+' '+(245-117*Math.log1p(v.n)/Math.log1p(end)).toFixed(2)
      pen='L'
    }
    return `<text x="${24+142*i}" y="99" fill="${colors[i]}" font-weight="bold">${label} ${fmt(points.at(-1).n)}</text>
      <path d="${path}" stroke="${colors[i]}" stroke-width="2.3" fill="none"/>`
  }).join('\n')
  return `<g transform="translate(${x} 268)">
    <rect width="458" height="286" rx="18" fill="#fff" stroke="#dae1ec"/>
    <text x="24" y="34" font-weight="bold" font-size="18">${post.account}</text>
    <text x="434" y="34" text-anchor="end" fill="#46648d">${platform}</text>
    <text x="24" y="63" font-size="16">${post.title}</text>
    <path d="M24 125h410M24 165h410M24 205h410M24 245h410" stroke="#e2e9f2" fill="none"/>
    ${traces}
    <text x="24" y="269" fill="#586985" font-size="13">累计值 · 每 ${c.intervalMinutes} 分钟记录一次 · 纵轴越往上，每格数量越多</text>
  </g>`
}
const graphic=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 990 580" fill="#16233b" font-size="15" font-family="Arial, PingFang SC, sans-serif">
<title>Social Trends · Lumen Notes 主题总览与两篇帖子的独立趋势，均为模拟数据</title>
<defs><linearGradient id="sea"><stop stop-color="#121f39"/><stop offset="1" stop-color="#2d498d"/></linearGradient></defs>
<rect width="990" height="580" rx="20" fill="#f4f6fa"/>
<rect x="26" y="26" width="938" height="219" rx="18" fill="url(#sea)"/>
<g transform="translate(56 68)" fill="#fff">
<text font-weight="bold" font-size="21">宣发总览　/　${c.name}</text>
<text x="848" text-anchor="end" fill="#c3e9ff" font-weight="bold">Social Trends　·　Demo Data</text>
<text y="73" font-size="56" font-weight="bold">${value('reach')}</text>
<text x="250" y="71" font-size="18">X · 曝光</text>
<path d="M0 96h872" stroke="#8093bc" stroke-width=".6"/>
<text y="136">X 转发＋引用　${value('spread')}　　　已知成本　${money(costs(c).known)}　　　已发布　${['X','公众号','小红书'].map(k=>k+' '+byPlatform(k).length).join('　')}</text>
</g>
${Array.from({length:28},(_,i)=>`<path d="M470 ${122+i} Q570 ${50+i} 660 ${116+i/2} T928 ${90+i*1.3}" fill="none" stroke="#99e2ef" opacity=".46" stroke-width=".72"/>`).join('')}
${panel(26,'公众号',byPlatform('公众号').at(-1))}
${panel(506,'小红书',byPlatform('小红书')[1])}
</svg>`
writeFileSync(new URL('../docs/demo.svg',import.meta.url),graphic+'\n')
writeFileSync(new URL('../docs/demo-report.md',import.meta.url),report(c))
