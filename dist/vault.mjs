// Optional, single-slot storage on a user's own browser. Never persist a password or key.
const slot='social-trends.workspace.v1'
const random=n=>crypto.getRandomValues(new Uint8Array(n))
const bytes=s=>Uint8Array.from(atob(s),ch=>ch.charCodeAt(0))
function base64(data){
  let raw=''
  for(let i=0;i<data.length;i+=16384)raw+=String.fromCharCode(...data.subarray(i,i+16384))
  return btoa(raw)
}
async function derive(pass,salt){
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',iterations:600000,salt,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export function saved(){return localStorage.getItem(slot)}
export async function save(pass,data,revision){
  const salt=random(16),iv=random(12)
  const key=await derive(pass,salt)
  const sealed=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(data)))
  const result=[salt,iv,new Uint8Array(sealed)].map(base64).join('.')
  if(saved()!==revision)throw new Error('另一标签页已更新存档，本次没有覆盖。请保留当前页，先导出报告和表格。')
  localStorage.setItem(slot,result)
  return result
}
export async function unlock(pass,revision){
  try{
    const [salt,iv,sealed]=revision.split('.').map(bytes)
    const key=await derive(pass,salt)
    const raw=await crypto.subtle.decrypt({name:'AES-GCM',iv},key,sealed)
    return JSON.parse(new TextDecoder().decode(raw))
  }catch{throw new Error('无法解锁，请核对口令或检查本机存档。')}
}
export async function erase(pass,revision){
  await unlock(pass,revision)
  if(saved()!==revision)throw new Error('本机存档刚刚有更新，未删除。请核对最新版本后再试。')
  localStorage.removeItem(slot)
}
