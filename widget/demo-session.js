'use strict'
// Commands are available only to a tab-specific extension panel. The page
// bridge never receives tokens and cannot arm any tab or fire an order.
const DemoSession=(()=>{
 const key='demoSessions'
 const read=async()=> (await chrome.storage.session.get(key))[key]||{}
 const write=map=>chrome.storage.session.set({[key]:map})
 const send=async(a,m)=>{
  try{return await chrome.tabs.sendMessage(a.tab,{...m,token:a.token},{documentId:a.doc})}
  catch{return null}
 }
 const active=(a,p,entry,x)=>Boolean(a&&a.owner===p.id&&entry?.run===a.run&&entry?.owner===p.id&&
   a.revision===x.revision&&a.ts<=now()&&now()<a.until)
 const same=(a,item)=>Boolean(item&&item.owner===a.owner&&item.doc===a.doc&&item.slot===a.slot&&
   item.asset===a.asset&&item.timer===a.term&&item.rate===a.rate)
 async function cancel(tab=null){
  const map=await read()
  const removed=Object.values(map).filter(a=>tab===null||a.tab===tab)
  if(!removed.length)return
  for(const a of removed)delete map[a.tab]
  await write(map)
  await Promise.all(removed.map(a=>send(a,{type:'demoCancel'})))
 }
 function offer(item,x){
  if(!item?.doc||!item.cash||now()-item.seen>15||!x.config.terms.includes(item.timer))return null
  const quote=Sizing.quote(x.config,x.stats.total.net,x.cycle)
  if(!quote.fits||quote.policy==='double4'||!Number.isSafeInteger(quote.stake)||
    quote.stake<1||quote.stake>100||item.cash.balance<quote.stake*100)return null
  return {asset:item.asset,term:item.timer,rate:item.rate,max:quote.stake,revision:x.revision,slot:item.slot}
 }
 async function reset(tab,doc,token){
  const a=(await read())[tab]
  if(a&&a.doc===doc&&a.token===token)await cancel()
 }
 function timer(item,x){
  const terms=x.config.terms
  return item?.doc&&now()-item.seen<=15&&terms.length===1&&terms[0]!==item.timer?
   {from:item.timer,target:terms[0],asset:item.asset,revision:x.revision,slot:item.slot}:null
 }
 async function adjust(msg,p,tab,entry){
  if(tab===null||p.id!==msg.profile||entry?.owner!==p.id)return {ok:false,error:'inactive'}
  const current=await chrome.tabs.get(tab)
  if(!current?.active||current.discarded||current.incognito)return {ok:false,error:'inactive'}
  if(Object.values(await read()).some(a=>a.owner===p.id&&a.until>now()))return {ok:false,error:'busy'}
  const x=await Journal.change(p.id,now(),null,null)
  const item=(await registry())[tab],terms=timer(item,x)
  if(!terms||item.owner!==p.id||Object.keys(terms).some(k=>terms[k]!==msg.timer?.[k]))return {ok:false,error:'stale'}
  const reply=await send({...item,tab},{type:'demoTimer',...terms,run:entry.run})
  // Discard the old quote, even on a partial transition.
  await clearTab(tab,item.doc,'timer')
  return reply?.ok&&reply.term===terms.target?{ok:true}:{ok:false,error:reply?.error||'market'}
 }
 async function start(msg,p,tab,entry){
  if(tab===null||entry?.owner!==p.id||p.id!==msg.profile||!['proof','portfolio'].includes(msg.mode)||
    msg.confirmDemo!==true)return {ok:false,error:'inactive'}
  const current=await chrome.tabs.get(tab)
  if(!current?.active||current.discarded||current.incognito)return {ok:false,error:'inactive'}
  const x=await Journal.change(p.id,now(),null,null)
  const item=(await registry())[tab]
  const terms=offer(item,x)
  if(!terms||item.owner!==p.id||Object.keys(terms).some(k=>terms[k]!==msg.offer?.[k]))return {ok:false,error:'stale'}
  if((await Journal.get('demoLock'))?.until>now())return {ok:false,error:'busy'}
  const map=await read()
  for(const a of Object.values(map)){
   if(!active(a,p,(await runs())[a.tab],x)){delete map[a.tab];continue}
   if(a.mode!==msg.mode||a.tab===tab||a.inFlight)return {ok:false,error:'busy'}
  }
  const ts=now(),until=ts+7200,token=crypto.randomUUID()
  const grant={...terms,tab,mode:msg.mode,owner:p.id,doc:item.doc,run:entry.run,token,ts,until}
  const result=await send(grant,{type:'demoArm',...terms,run:entry.run,ts,until})
  if(!result?.ok)return {ok:false,error:result?.error||'terminal'}
  map[tab]=grant
  await write(map)
  return {ok:true}
 }
 async function describe(p,tab,entry,item,x,full){
  const map=await read(),grant=map[tab]
  const on=active(grant,p,entry,x)&&!grant.inFlight
  const attempts=await Journal.attempts(p.id,full)
  const lock=await Journal.get('demoLock')
  return {attempts,submission:{
    timer:entry?.owner===p.id&&item?.owner===p.id?timer(item,x):null,
    mode:on?grant.mode:null,until:on?grant.until:null,
    offer:entry?.owner===p.id&&item?.owner===p.id?offer(item,x):null,
    lockedTo:lock?.until>now()?lock.until:null,
    count:Object.values(map).filter(a=>a.owner===p.id&&now()<a.until&&!a.inFlight).length
  }}
 }
 function validEvent(e,a,x){
  if(e.source!=='widget'||e.status!=='pending'||!e.eligible||e.slot!==a.slot||e.asset!==a.asset||
    e.term!==a.term||e.payout!==a.rate||e.displayed_term!==a.term||e.displayed_rate!==a.rate||
    e.ts<=a.ts||e.ts>now()||now()-e.ts>25||e.minute!==Math.floor(e.ts/60)||
    ![1,-1].includes(e.side)||!x.config.rules.includes(e.rule)||!x.config.terms.includes(e.term))return false
  if(e.chosen)return e.reason==='best'&&e.prior_w+e.prior_l>=50&&e.estimate>0&&e.stake<=a.max
  // Only for the explicitly requested single test. Never count this as an investment.
  return a.mode==='proof'&&e.reason==='warmup'&&e.prior_w+e.prior_l<50&&!x.candidate
 }
 async function check(p,list,x){
  const map=await read()
  if(!Object.keys(map).length)return
  const live=await registry()
  const options=[]
  let touched=false
  for(const a of Object.values(map)){
   const current=live[a.tab]
   if(!active(a,p,list[a.tab],x)||a.inFlight||current&&!same(a,current)){
    delete map[a.tab];touched=true
    await send(a,{type:'demoCancel'})
    continue
   }
   if(!current?.cash||now()-current.seen>15)continue
   for(const e of x.fresh)if(validEvent(e,a,x))options.push({a,e})
  }
  if(touched)await write(map)
  if(!options.length)return
  // One decision for the entire batch. Never fall back to another market
  // after choosing a portfolio position, even if its tab is unavailable.
  const {a,e}=options.sort((u,v)=>Number(v.e.chosen)-Number(u.e.chosen)||
   v.e.estimate-u.e.estimate||u.e.asset.localeCompare(v.e.asset)||u.e.rule.localeCompare(v.e.rule))[0]
  const stake=e.chosen?e.stake:Sizing.quote(x.config,x.stats.total.net,x.cycle).stake
  if(!Number.isSafeInteger(stake)||stake<=0||stake>a.max)return
  const row={source:'binarium_demo_ui',ts:now(),minute:e.minute,signalTime:e.ts,asset:e.asset,rule:e.rule,
   slot:e.slot,side:e.side,term:e.term,payout:e.payout,stake,mode:a.mode,chosen:e.chosen,state:'unknown'}
  if(!await Journal.reserve(p.id,row))return
  // Suspend every sender before dispatch. A worker crash cannot re-arm a session.
  for(const v of Object.values(map))v.inFlight=true
  await write(map)
  const reply=await send(a,{type:'demoSend',ts:e.ts,asset:e.asset,term:e.term,side:e.side,payout:e.payout,stake})
  if(['blocked','debit'].includes(reply?.state))row.state=reply.state
  if(row.state==='blocked')row.reason=['mode','amount','form','covered','editing','direction','inactive','market','funds','stale','payout'].includes(reply.reason)?reply.reason:'form'
  row.checked=now()
  await Journal.put([p.id,'demo',row.minute],row)
  if(a.mode==='proof'||row.state!=='debit')await cancel()
  else{
   for(const v of Object.values(map))delete v.inFlight
   await write(map)
  }
 }
 return {start,cancel,describe,check,reset,adjust}
})()
