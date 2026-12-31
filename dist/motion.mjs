// Entrance motion lives in app.css and is switched on by a class that is cleared here,
// so a later data refresh never replays it.
let timer
export function settle(root){
  clearTimeout(timer)
  timer=setTimeout(()=>{root.className=''},1900)
}
// A soft light on dark and topic cards follows the pointer.
document.addEventListener('pointermove',e=>{
  const card=e.target.closest?.('.leadboard,.topiccard')
  if(!card||e.pointerType==='touch')return
  const box=card.getBoundingClientRect()
  card.style.setProperty('--mx',e.clientX-box.left+'px')
  card.style.setProperty('--my',e.clientY-box.top+'px')
},{passive:true})
