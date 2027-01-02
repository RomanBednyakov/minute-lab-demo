'use strict'
// Only the terminal header and its floating account list. No balances, trade controls or persistence.
const WalletMode=(()=>{
 const frame=crypto.randomUUID()
 let busy=false,issued=null,epoch=0
 const normalize=v=>v.trim().toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ')
 const labels={demo:['демосчет','демо счет','учебный счет'],real:['реальный','реальный счет']}
 const title={real:'баланс реального счета',demo:'баланс демосчета'}
 const rowName={real:'реальный счет',demo:'учебный счет'}
 function ensure(ok,why='unknown'){if(!ok)throw Error(why)}
 function terminal(){
  try{return location.origin==='https://binarium.com'&&location.pathname==='/assets/terminal/app/base/index.html'&&
   window.parent===window.top&&window.top!==window&&window.top.location.origin===location.origin&&
   /^\/ru\/terminal\/?$/.test(window.top.location.pathname)}catch{return false}
 }
 function shown(e){
  if(!e?.isConnected||!e.getClientRects().length||e.closest('[inert],[hidden],[aria-hidden=true]'))return false
  for(let n=e;n;n=n.parentElement){
   const s=getComputedStyle(n)
   if(s.display==='none'||s.visibility!=='visible'||s.opacity==='0')return false
  }
  return true
 }
 function single(root,selector){
  const nodes=root.querySelectorAll(selector)
  ensure(nodes.length===1&&shown(nodes[0]))
  return nodes[0]
 }
 function header(){
  const info=single(document,'.header-wallets .wallet-info')
  const demo=info.classList.contains('--demo'),real=info.classList.contains('--real')
  ensure(demo!==real)
  const mode=demo?'demo':'real'
  const name=single(info,'.wallet-name')
  const label=single(name,':scope > div[title]')
  ensure(normalize(label.title)===title[mode]&&labels[mode].includes(normalize(label.innerText)))
  return {mode,label}
 }
 // The real wallet name has an eye icon inside its span. The second span
 // contains the balance and must never be treated as a selectable caption.
 function isCaption(el,key){
  if(!shown(el))return false
  if(el.children.length){
   const icon=el.firstElementChild
   if(key!=='real'||el.children.length!==1||icon.localName!=='svg'||
    icon.namespaceURI!=='http://www.w3.org/2000/svg'||icon.textContent.trim()||
    icon.querySelector('a,foreignObject,script,text'))return false
  }
  const direct=Array.from(el.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent).join('')
  return normalize(direct)===rowName[key]&&normalize(el.innerText)===rowName[key]
 }
 function menu(mode){
  const menus=document.querySelectorAll('.wallet-menu .wallet-menu-body')
  if(!menus.length)return null
  ensure(menus.length===1&&shown(menus[0]))
  const list=single(menus[0],'.wallet-list')
  const rows=list.querySelectorAll(':scope > .wallet')
  ensure(rows.length===2&&list.querySelectorAll('.wallet.--active').length===1)
  const result={}
  for(const key of ['real','demo']){
   const row=single(list,':scope > .wallet.'+(key==='demo'?'--demo':'--main'))
   ensure(!row.matches('.--demo.--main')&&row.classList.contains('--active')===(key===mode))
   const name=single(row,':scope > .wallet-content > .wallet-name')
   const text=Array.from(name.querySelectorAll(':scope > span')).filter(el=>isCaption(el,key))
   ensure(text.length===1)
   result[key]=text[0]
  }
  return result
 }
 function read(){
  ensure(terminal(),'terminal')
  let h
  try{h=header()}catch{throw Error('header')}
  try{return {...h,menu:menu(h.mode)}}catch{throw Error('menu_state')}
 }
 function current(){
  if(busy)return 'unknown'
  try{return read().mode}catch{return 'unknown'}
 }
 function invalidate(){issued=null;epoch++}
 document.addEventListener('visibilitychange',invalidate)
 window.addEventListener('pagehide',invalidate)
 function preview(){
  let mode
  try{
   ensure(!busy,'busy')
   ensure(document.visibilityState==='visible','hidden')
   mode=read().mode
  }catch(e){issued=null;return {mode:'unknown',reason:e.message,frame}}
  if(!issued||issued.mode!==mode||Date.now()-issued.at>6000)
   issued={mode,at:Date.now(),ticket:crypto.randomUUID(),frame}
  return {...issued}
 }
 function press(el){
  ensure(shown(el)&&!el.closest('a,button,form,[disabled],[aria-disabled=true],.--disabled,.disabled'),'blocked')
  const box=el.getBoundingClientRect()
  const top=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)
  ensure(top===el&&getComputedStyle(el).pointerEvents!=='none','blocked')
  el.click()
 }
 const delay=()=>new Promise(resolve=>setTimeout(resolve,80))
 async function choose(m){
  if(busy)return {error:'busy'}
  const grant=issued
  issued=null
  if(!grant||m.frame!==frame||m.ticket!==grant.ticket||m.from!==grant.mode||
   Date.now()<grant.at||Date.now()-grant.at>8000)return {error:'stale'}
  if(!['demo','real'].includes(m.to)||m.from===m.to||(m.to==='real'&&m.confirmReal!==true))return {error:'invalid'}
  const stamp=epoch,start=Date.now()
  const check=()=>ensure(epoch===stamp&&document.visibilityState==='visible'&&terminal()&&
   Date.now()>=start&&Date.now()-start<3500&&!document.querySelector('[aria-modal=true],dialog[open]'),'stale')
  let attempted=false
  busy=true
  try{
   check()
   const before=read()
   ensure(before.mode===m.from,'changed')
   if(typeof resetFrame==='function')resetFrame('unverified_mode')
   if(!before.menu){
    press(before.label)
    for(let i=0;i<15;i++){
     await delay();check()
     const h=header()
     ensure(h.label===before.label&&h.mode===m.from,'changed')
     // The list can mount before its captions and selection are visible.
     // Retry reads only. A partial or contradictory list grants no action.
     try{if(menu(h.mode))break}catch{}
    }
   }
   check()
   const ready=read()
   ensure(ready.label===before.label&&ready.mode===m.from,'changed')
   ensure(ready.menu,'menu')
   // Click only the exact account caption. Never click the expand icon or the amount.
   press(ready.menu[m.to]);attempted=true
   let matches=0
   for(let i=0;i<25;i++){
    await delay();check()
    let after
    try{after=read()}catch{matches=0;continue}
    matches=after.mode===m.to?matches+1:0
    if(matches>=2)return {ok:true,mode:m.to}
   }
   return {error:'unconfirmed'}
  }catch(e){return {error:attempted?'unconfirmed':e.message}}
  finally{busy=false;invalidate()}
 }
 chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  const prefix=chrome.runtime.getURL('index.html')+'?tabId='
  if(sender.id!==chrome.runtime.id||!sender.url?.startsWith(prefix)||!/^\d+$/.test(sender.url.slice(prefix.length))||
   !terminal()||sender.tab?.incognito)return false
  if(m?.type==='readWalletMode'){reply(preview());return false}
  if(m?.type!=='chooseWalletMode'||m.frame!==frame)return false
  choose(m).then(reply,()=>reply({error:'unconfirmed'})).catch(()=>{})
  return true
 })
 return {current,terminal}
})()
