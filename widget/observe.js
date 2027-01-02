'use strict'
// Only on-screen labels in this terminal frame. No form or chart interaction.
function visible(el){
 if(!el||!el.getClientRects().length)return false
 const style=getComputedStyle(el)
 return style.visibility==='visible'&&style.display!=='none'&&style.opacity!=='0'
}
function inspectFrame(now){
 const all=s=>Array.from(document.querySelectorAll(s))
 const one=s=>{const es=all(s);return es.length===1&&visible(es[0])?es[0].innerText.trim():''}
 if(typeof WalletMode==='undefined'||WalletMode.current()!=='demo')return {error:'unverified_mode'}
 if(document.querySelector('table:hover,canvas:hover,.mwc-chart-legend:hover,.mwc-chart-legend.main:hover'))return {error:'hover'}
 const asset=one('.chart-tab-asset')
 if(!/^[A-Z0-9][A-Z0-9 /.+_-]{0,32}(?: \(OTC\))?$/.test(asset))return {error:'market'}
 const intervals=all('.mwc-chart-header-trigger button').filter(visible).map(b=>b.innerText.trim()).filter(v=>/^\d+[smhdwM]$/i.test(v))
 if(intervals.length!==1||intervals[0]!=='1m')return {error:'interval'}
 const duration=one('.expiration-time')
 if(one('.expiration-label').toUpperCase()!=='ТАЙМЕР'||!(/^[1-5] мин\.$/.test(duration)))return {error:'timer'}
 const rate=one('.chart-profit__large')
 if(!/^[1-9]\d?%$/.test(rate))return {error:'payout'}
 const [clock,zone,extra]=one('.server-time').split('\n')
 if(!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(clock)||zone!=='(UTC +3)'||extra)return {error:'clock'}
 const [hours,minutes,seconds]=clock.split(':').map(Number)
 const local=(hours-3)*3600+minutes*60+seconds
 const ts=local+86400*Math.round((now-local)/86400)
 if(now-ts>4||ts-now>4)return {error:'clock_stale'}
 const legend=one('.mwc-chart-legend.main').split('\n')
 if(legend[0]!==asset)return {error:'legend'}
 if([1,3,5,7].map(i=>legend[i]).join('')!=='OHLC')return {error:'fields'}
 const [open,high,low,close]=[2,4,6,8].map(i=>legend[i])
 if(![open,high,low,close].every(v=>/^\d{1,8}(?:\.\d{1,8})?$/.test(v)&&Number(v)>0))return {error:'price'}
 if(+low>Math.min(+open,+close)||+high<Math.max(+open,+close))return {error:'range'}
 return {row:{asset,account:'ДЕМОСЧЕТ',duration,rate,clock,open,high,low,close,interval:'1m',timer:'ТАЙМЕР'},ts}
}
function tracker(){
 let last=null
 return function track(x){
  if(x.error){last=null;return x}
  const {row:r,ts}=x,m=Math.floor(ts/60),id=[r.asset,m,r.rate,r.duration].join('|')
  const signature=[r.open,r.high,r.low,r.close].join('|')
  if(last&&(ts<last.ts||ts-last.ts>10)){last=null;return {error:'clock_stale'}}
  if(!last||last.id!==id){
   last={ts,id,open:r.open,high:+r.high,low:+r.low,signature,change:null,first:ts}
   return {error:'confirming'}
  }
  if(+r.open!==+last.open||+r.high<last.high||+r.low>last.low){
   last=null;return {error:'candle_reset'}
  }
  if(ts>last.ts&&signature!==last.signature)last.change=ts
  last.ts=ts;last.high=+r.high;last.low=+r.low;last.signature=signature
  // The screen has a server clock but no candle timestamp. Require a live change
  // during this minute; a frozen or flat quote is deliberately inconclusive.
  if(last.change===null||ts-last.change>12)return {error:ts%60>=55?'stale_price':'confirming'}
  r.updated=last.change
  return x
 }
}
let sent='',busy=false,enabled=false,prior='',last=0,fault='',hooked=null
const track=tracker()
let run=null,received=0
function notify(message){
 try{return chrome.runtime.sendMessage({...message,run}).catch(()=>null)}
 catch{enabled=false;hook.disconnect();return Promise.resolve(null)}
}
function resetFrame(reason){
 track({error:reason})
 if(enabled&&prior)notify({type:'close',reason})
 prior='';fault='';last=0
}
async function tick(){
 if(!enabled||busy)return
 const now=Math.floor(Date.now()/1000)
 const x=track(inspectFrame(now))
 if(x.error){
  if(x.error==='confirming')return
  if(x.error!==fault&&(prior||x.error!=='unverified_mode')){
   fault=x.error;prior=''
   await notify({type:'close',reason:x.error})
  }
  return
 }
 const row=x.row,id=row.asset+'|'+Math.floor(x.ts/60)
 const sample=/5[5-8]$/.test(row.clock)&&sent!==id
 if(!sample&&prior===row.asset&&now-last<8)return
 busy=true
 try{
  const result=await notify({type:sample?'sample':'beat',row,cash:readWallet()})
  if(result?.ok){if(sample)sent=id;prior=row.asset;last=now;fault=''}
 }finally{busy=false}
}
const hook=new MutationObserver(()=>{if(enabled)tick()})
function attach(){
 const c=document.querySelector('.server-time')
 if(c===hooked)return
 if(hooked)resetFrame('recreated')
 hook.disconnect();hooked=c
 if(c)hook.observe(c,{characterData:true,childList:true,subtree:true})
}
window.addEventListener('pagehide',()=>resetFrame('left'))
function applyRun(next){
 if(run===next)return
 enabled=false
 resetFrame('pause')
 hook.disconnect();hooked=null
 run=next;sent=''
 enabled=typeof run==='string'&&run.length>0
 if(enabled)attach()
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||sender.tab)return false
 if(m?.type==='observerProbe'){
  const terminal=WalletMode.terminal()
  reply({terminal,demo:terminal&&WalletMode.current()==='demo'})
 }else if(m?.type==='observerRun'){
  received++
  applyRun(m.run&&WalletMode.terminal()?m.run:null)
  reply({ok:run===m.run})
 }
 return false
})
function restore(){
 const seq=++received
 notify({type:'observerState'}).then(x=>{
  if(seq===received)applyRun(x?.ok&&WalletMode.terminal()?x.run:null)
 })
}
restore()
window.addEventListener('pageshow',event=>{if(event.persisted)restore()})
setInterval(()=>{if(enabled){attach();tick()}},2000)
// Cash shown in the panel only, never persisted to the study.
function readWallet(){
 const check=(v,why)=>{if(!v)throw Error(why)}
 const read=el=>el.innerText.trim()
 const unique=(s,scope=document)=>{
  const list=scope.querySelectorAll(s)
  check(list.length===1&&visible(list[0])&&list[0].isConnected,'ambiguous')
  return list[0]
 }
 const money=v=>/^\d+(?:[.,]\d{1,2})?$/.test(v)?Math.round(100*Number(v.replace(',','.'))):NaN
 function funds(){
  try{
   const info=unique('.wallet-info')
   if(!info.matches('.wallet-info.--demo')||info.classList.length!==2||
    read(unique('.wallet-name',info)).toUpperCase()!=='ДЕМОСЧЕТ'||
    read(unique('.wallet-name > div[title="Баланс демосчета"]',info)).toUpperCase()!=='ДЕМОСЧЕТ')return null
   const raw=read(unique('.balance-amount',info))
   if(!/^(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}\s*₽$/.test(raw)||read(unique('.bet-symbol'))!=='₽')return null
   const inputs=document.querySelectorAll('input.bet-input')
   if(inputs.length!==1||!inputs[0].isConnected||!inputs[0].getClientRects().length)return null
   const input=inputs[0],amount=money(input.value),balance=money(raw.replace(/[,\s₽]/g,''))
   // The terminal keeps the editable input transparent until focus.
   // In that state require the visible, matching amount in the same control.
   if(!visible(input)){
    const host=input.closest('.bet-value-input')
    if(!host||!visible(host)||money(read(unique('.bet-value-label',host)))!==amount)return null
   }
   if(!Number.isSafeInteger(balance)||!Number.isSafeInteger(amount)||!amount)return null
   return {balance,amount}
  }catch{return null}
 }
 return funds()
}
