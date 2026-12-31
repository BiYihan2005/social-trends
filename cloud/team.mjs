// Members, invite links and passwords. Every function here runs after the
// caller's session and role have been checked, except accept(), whose only
// credential is the invite link itself.
const hour=3600000,day=24*hour
export const roles=['viewer','editor','admin']
export const allows=(role,needed)=>roles.indexOf(role)>=roles.indexOf(needed)&&roles.includes(role)
const seats=20
const emailOK=v=>typeof v==='string'&&v.length<=254&&/^[^\s@"'<>(),:;\\[\]]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(v)
// Supabase hashes with bcrypt, which reads at most 72 bytes.
export const passwordOK=v=>typeof v==='string'&&v.length>=12&&new TextEncoder().encode(v).length<=72
const nameOK=v=>typeof v==='string'&&v.length>0&&v.length<=30&&!/[\x00-\x1f\x7f<>]/.test(v)
const lower=v=>typeof v==='string'?v.trim().toLowerCase():''

export async function overview(db,now){
  const [members,invites,log]=await Promise.all([
    db.call('/rest/v1/st_members?select=id,name,email,role,active&order=created_at.asc'),
    db.call('/rest/v1/st_invites?select=token_hash,kind,role,allow,expires_at&used_at=is.null&expires_at=gt.'+now+'&order=created_at.desc'),
    db.call('/rest/v1/st_log?select=at,name,action,detail&order=id.desc&limit=100')])
  return {members,log,invites:invites.map(({token_hash,...rest})=>({id:token_hash.slice(0,16),...rest}))}
}
async function link(db,token,hash,data,now){
  await db.call('/rest/v1/st_invites','POST',{token_hash:hash,created_at:now,...data})
  return token
}
export async function invite(db,me,data,now,check,mint){
  const allow=lower(data.allow)
  check(roles.includes(data.role))
  check(!allow||emailOK(allow)||emailOK('x'+allow)&&allow.startsWith('@'),'allow')
  const [members,open]=await Promise.all([db.call('/rest/v1/st_members?select=id&active=is.true'),
    db.call('/rest/v1/st_invites?select=token_hash&kind=eq.join&used_at=is.null&expires_at=gt.'+now)])
  check(members.length+open.length<seats,'seats')
  const [token,hash]=await mint()
  return link(db,token,hash,{kind:'join',role:data.role,allow,created_by:me.id,expires_at:now+7*day},now)
}
export async function resetLink(db,me,member,now,check,mint){
  check(member.active)
  const [token,hash]=await mint()
  return link(db,token,hash,{kind:'reset',member:member.id,created_by:me.id,expires_at:now+day},now)
}
export async function revoke(db,id,check){
  check(typeof id==='string'&&/^[0-9a-f]{16}$/.test(id))
  await db.call('/rest/v1/st_invites?used_at=is.null&token_hash=like.'+id+'*','DELETE')
}
export const setPassword=(db,id,password)=>db.call('/auth/v1/admin/users/'+id,'PUT',{password})
export const endSession=(db,id)=>db.call('/rest/v1/st_members?id=eq.'+id,'PATCH',{session_hash:null,session_until:0})

// Look at a link without using it, so the page can show the right form.
export async function peek(db,hash,now,check){
  const [row]=await db.call('/rest/v1/st_invites?select=kind,role,allow,member&token_hash=eq.'+hash+'&used_at=is.null&expires_at=gt.'+now)
  check(row,'invite')
  return row
}
export async function accept(db,data,hash,now,check){
  const row=await peek(db,hash,now,check)
  check(passwordOK(data.password),'password')
  const path='/rest/v1/st_invites?token_hash=eq.'+hash
  const claim=async()=>{
    const won=await db.call(path+'&used_at=is.null&expires_at=gt.'+now,'PATCH',{used_at:now})
    check(won.length===1,'invite')
  }
  const release=()=>db.call(path+'&used_at=eq.'+now,'PATCH',{used_at:null}).catch(()=>{})
  if(row.kind==='reset'){
    const [member]=await db.call('/rest/v1/st_members?select=id,name,email&active=is.true&id=eq.'+row.member)
    check(member,'invite')
    await claim()
    try{await setPassword(db,member.id,data.password)}catch{await release();check(false,'password')}
    await endSession(db,member.id)
    return {...member,action:'用链接重设了密码'}
  }
  const name=typeof data.name==='string'?data.name.trim():'',email=lower(data.email)
  check(nameOK(name),'name')
  check(emailOK(email),'email')
  check(!row.allow||(row.allow.startsWith('@')?email.endsWith(row.allow):email===row.allow),'mismatch')
  // Claim first: a link opened twice at the same moment makes one account.
  await claim()
  let user
  try{
    user=await db.call('/auth/v1/admin/users','POST',{email,password:data.password,email_confirm:true})
    check(db.isId(user?.id))
  }catch{await release();check(false,'taken')}
  try{
    await db.call('/rest/v1/st_members','POST',{id:user.id,name,email,role:row.role})
    await db.call('/rest/v1/st_workspaces','POST',{owner:user.id})
  }catch(error){
    // Remove only the account created a moment ago, so the link can be used again.
    await db.call('/auth/v1/admin/users/'+user.id,'DELETE').catch(()=>{})
    await release()
    throw error
  }
  return {id:user.id,name,email,action:'接受邀请，加入团队'}
}
