'use strict'
// Runs in the extension's isolated world. No web messages, network calls,
// credentials, injected page code, or real-account path.
;(()=>{
 const check=(ok,code='form')=>{if(!ok)throw Error(code)}
 const time=()=>Math.floor(Date.now()/1000)
 const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
 const blocked='[hidden],[inert],[disabled],[aria-hidden=true],[aria-disabled=true],.disabled,.--disabled,form,a,button'
 const controls='.chart-aside__controls '
 const base=controls+'.chart-aside__window '
 const bet=base+'.chart-aside__bet .bet '
 const buy=controls+'.chart-buy '
 let grant=null,watch=null,working=false
 function clear(){
  grant=null
  watch?.disconnect()
  watch=null
 }
 window.addEventListener('pagehide',clear)
 function one(selector,transparent=false){
  const found=document.querySelectorAll(selector),el=found[0]
  check(found.length===1&&el.isConnected&&el.getClientRects().length&&!el.closest(blocked))
  for(let n=transparent?el.parentElement:el;n;n=n.parentElement)check(visible(n))
  return el
 }
 function unobstructed(el){
  const b=el.getBoundingClientRect()
  const hit=document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)
  check(hit&&el.contains(hit)&&!hit.closest(blocked)&&getComputedStyle(el).pointerEvents!=='none','covered')
 }
 function cents(text){
  const value=text.trim().replace(/[\u00a0\u202f ]/g,'')
  if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?₽$/.test(value))return null
  return Math.round(Number(value.replace(/[,₽]/g,''))*100)
 }
 function mode(){
  check(enabled&&run&&WalletMode.terminal()&&WalletMode.current()==='demo','mode')
  check(!document.querySelector('.wallet-menu-body,[aria-modal=true],dialog[open],.wallet-info.--real'),'mode')
  const header=one('.header-wallets .wallet-info.--demo')
  check(header.classList.length===2,'mode')
  return header
 }
 function snapshot(a){
  const header=mode()
  const x=inspectFrame(time())
  check(x.row&&x.row.asset===a.asset&&x.row.duration===a.term+' мин.'&&x.row.rate===a.rate+'%','market')
  check(x.ts>=a.ts-4&&time()>=a.ts&&time()<a.until&&a.run===run,'stale')
  const input=one(bet+'.bet-value-input > input.bet-input[type="text"]',true)
  check(!input.readOnly&&!input.disabled&&input.type==='text'&&!input.form)
  const cash=readWallet()
  check(cash&&Number.isSafeInteger(a.max)&&a.max>0&&a.max<=100&&cash.balance>=a.max*100,'funds')
  const pct=one(buy+'.chart-profit__large[title="Доходность"]')
  check(pct.innerText.trim()===a.rate+'%','payout')
  {
   const label=one(bet+'.bet-value-input > .bet-value-label').innerText.trim()
   check(/^\d+([.,]\d{1,2})?$/.test(label)&&Math.round(Number(label.replace(',','.'))*100)===cash.amount,'amount')
   const payout=one(buy+'.chart-profit__small[title="Выплата"]')
   check(cents(payout.innerText)===Math.round(cash.amount*(100+a.rate)/100),'payout')
  }
  return {header,input,cash}
 }
 function targets(side){
  check(side===1||side===-1,'direction')
  const selector=buy+'> .chart-buy-button-wrapper > div.chart-buy-button'
  const up=one(selector+'.--call'),down=one(selector+'.--put')
  check(up!==down&&document.querySelectorAll('.chart-buy-button').length===2,'direction')
  const el=side===1?up:down
  unobstructed(el)
  return el
 }
 // A different wallet, document, instrument, or timer needs a new opt-in.
 async function adjustTimer(m){
  if(working||grant)return {ok:false,error:'busy'}
  working=true
  try{
   check(Number.isInteger(m.target)&&m.target>=1&&m.target<=5&&m.run===run&&
    Number.isInteger(m.from)&&m.from>=1&&m.from<=5&&m.from!==m.target,'stale')
   const header=mode(),dir=Math.sign(m.target-m.from)
   const start=Date.now()
   const readTerm=()=>{
    check(document.visibilityState==='visible'&&mode()===header&&run===m.run&&
     Date.now()>=start&&Date.now()-start<3200,'stale')
    check(one('.chart-tab-asset').innerText.trim()===m.asset&&
     one(base+'.expiration-label').innerText.trim().toLowerCase()==='таймер','market')
    const text=one(base+'.expiration-time').innerText.trim()
    check(/^[1-5] мин\.$/.test(text),'market')
    return parseInt(text)
   }
   for(let current=m.from;current!==m.target;current+=dir){
    check(readTerm()===current,'market')
    const box=one(base+'.expiration-ticks')
    const buttons=box.querySelectorAll(':scope > div.tick-button')
    check(buttons.length===2&&buttons[0]===box.firstElementChild&&buttons[1]===box.lastElementChild&&
     box.querySelectorAll(':scope > .endmode-switcher').length===1&&
     buttons[0].querySelectorAll(':scope > span').length===1&&buttons[1].querySelectorAll(':scope > span').length===2,'form')
    const button=one(base+'.expiration-ticks > div.tick-button:'+(dir>0?'last':'first')+'-child')
    unobstructed(button)
    check(readTerm()===current,'market')
    button.click()
    for(let i=0;i<8;i++){await delay(70);if(readTerm()!==current)break}
    check(readTerm()===current+dir,'market')
   }
   return {ok:true,term:readTerm()}
  }catch(e){return {ok:false,error:e.message}}
  finally{working=false}
 }
 function arm(a){
  check(!working&&document.visibilityState==='visible','inactive')
  clear()
  check(typeof a.token==='string'&&a.token.length>=20&&a.until-a.ts===7200,'stale')
  const {header,input}=snapshot(a)
  targets(1);targets(-1)
  grant={...a,header,input}
  const label=one('.header-wallets .wallet-info.--demo .wallet-name')
  const market=one('.chart-tab-asset'),timer=one('.expiration-time')
  watch=new MutationObserver(records=>{
   if(!grant)return
   try{
    check(records.every(r=>r.type!=='attributes'||r.target!==header),'mode')
    check(mode()===header&&label.isConnected&&market.isConnected&&timer.isConnected&&
     market.innerText.trim()===a.asset&&timer.innerText.trim()===a.term+' мин.')
   }catch{
    const token=grant?.token
    clear()
    if(token)notify({type:'demoReset',token})
   }
  })
  for(const node of [header,label,market,timer])watch.observe(node,{attributes:true,attributeFilter:['class','title'],childList:true,subtree:node!==header,characterData:node!==header})
  return {ok:true}
 }
 async function submit(m){
  if(working||!grant||m.token!==grant.token)return {state:'blocked',reason:'inactive'}
  const a=grant
  working=true
  let clicked=false
  const verify=()=>{
   check(grant===a&&a.run===run&&m.asset===a.asset&&m.term===a.term&&m.payout===a.rate,'stale')
   check(Number.isSafeInteger(m.ts)&&m.ts>a.ts&&m.ts%60>=55&&m.ts%60<=58&&
    time()>=m.ts&&time()-m.ts<=25&&time()<a.until,'stale')
   check(Number.isSafeInteger(m.stake)&&m.stake>=1&&m.stake<=a.max,'amount')
   check(m.side===1||m.side===-1,'direction')
   const x=snapshot(a)
   check(x.input===a.input&&x.header===a.header,'mode')
   return x
  }
  try{
   const first=verify(),input=first.input,button=targets(m.side)
   // Single-use stamp is consumed before any form change.
   check(!a.last||m.ts>a.last,'stale')
   a.last=m.ts
   check(document.activeElement!==input,'editing')
   if(first.cash.amount!==m.stake*100){
    unobstructed(input)
    input.focus({preventScroll:true})
    check(grant===a&&mode()===a.header&&document.activeElement===input,'editing')
    input.value=String(m.stake)
    input.dispatchEvent(new Event('input',{bubbles:true}))
    check(grant===a&&mode()===a.header,'mode')
    input.dispatchEvent(new Event('change',{bubbles:true}))
    input.blur()
   }
   await delay(240)
   const ready=verify()
   check(ready.cash.amount===m.stake*100&&first.cash.balance===ready.cash.balance,'amount')
   check(button===targets(m.side)&&grant===a&&mode()===a.header,'mode')
   clicked=true
   button.click()
   // A balance movement is evidence only. Never report it as an order ID or settlement.
   for(let i=0;i<8;i++){
    await delay(250)
    if(grant!==a||mode()!==a.header)break
    const cash=readWallet()
    if(!cash||cash.balance===ready.cash.balance)continue
    if(ready.cash.balance-cash.balance===m.stake*100)return {state:'debit'}
    break
   }
   clear()
   return {state:'unknown'}
  }catch(e){
   clear()
   return clicked?{state:'unknown'}:{state:'blocked',reason:e.message}
  }finally{working=false}
 }
 chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(!m||sender.id!==chrome.runtime.id||sender.tab||
   sender.url&&sender.url!==chrome.runtime.getURL('worker.js'))return false
  if(m.type==='demoTimer'){
   adjustTimer(m).then(reply,()=>reply({ok:false,error:'form'})).catch(()=>{})
   return true
  }
  if(m.type==='demoCancel'){if(grant?.token===m.token)clear();reply({ok:true});return false}
  if(m.type==='demoArm'){
   try{reply(arm(m))}catch(e){reply({ok:false,error:e.message})}
   return false
  }
  if(m.type!=='demoSend')return false
  submit(m).then(reply,()=>reply({state:'unknown'})).catch(()=>{})
  return true
 })
})()
