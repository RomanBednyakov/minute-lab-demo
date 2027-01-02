'use strict'
importScripts('accounts.js','study.js','db.js','profile.js')
const setup=()=>chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true}).catch(()=>{})
chrome.runtime.onInstalled.addListener(setup)
chrome.runtime.onStartup.addListener(setup)
let chain=Promise.resolve()
function serialize(work){
 const result=chain.then(work)
 chain=result.catch(()=>{})
 return result
}
function complete(task,reply){
 serialize(task).then(reply,e=>reply({ok:false,error:['settings','balance','busy','conflict','alias'].includes(e?.message)?e.message:'unavailable'})).catch(()=>{})
 return true
}
async function selected(){
 const source=await Profiles.current()
 const key='paperSlot.'+source.id
 const n=(await chrome.storage.local.get(key))[key]===2?2:1
 return {...source,base:source.id,key,slot:n,id:Accounts.id(source.id,n)}
}
async function select(p,msg,fromSite=false){
 if(![1,2].includes(msg.to)||p.slot!==msg.from||(!fromSite&&msg.profile!==p.id))throw Error('conflict')
 if(p.slot===msg.to)return p
 const running=(await chrome.storage.local.get('enabled')).enabled===true
 if(running&&(fromSite||msg.pause!==true))throw Error('busy')
 await chrome.storage.local.set({enabled:false,[p.key]:msg.to})
 await chrome.storage.session.remove('active')
 await chrome.storage.session.remove('flushAt')
 return {...p,id:Accounts.id(p.base,msg.to),slot:msg.to}
}
const now=()=>Math.floor(Date.now()/1000)
const codes=['unverified_mode','hover','market','interval','timer','payout','clock','clock_stale','legend','fields','price','range','candle_reset','stale_price','recreated','left','pause','new_market','expired','rejected','resumed','duplicate','closed','loading']
async function note(owner,slot,reason,asset){
 if(!owner||!codes.includes(reason))return
 await Journal.diagnostic(owner,{ts:now(),slot,source:'widget',reason,asset:asset||null})
}
async function registry(update){
 const list=(await chrome.storage.session.get('active')).active||{}
 let changed=false
 for(const [k,v] of Object.entries(list))if(now()-v.seen>25){
  await note(v.owner,v.slot,'expired',v.asset);delete list[k];changed=true
 }
 if(update)await update(list)
 if(update||changed)await chrome.storage.session.set({active:list})
 return list
}
async function slotFor(tab){
 const key='slot'+tab
 const v=await chrome.storage.session.get(key)
 if(v[key])return v[key]
 const id=crypto.randomUUID().slice(0,12)
 await chrome.storage.session.set({[key]:id})
 return id
}
async function clearTab(tab,doc,reason='closed'){
 await registry(async list=>{
  const item=list[tab]
  if(item&&(!doc||item.doc===doc)){
   await note(item.owner,item.slot,reason,item.asset)
   delete list[tab]
  }
 })
}
async function handle(msg,sender,internal){
 if(internal&&msg.type==='selectSlot'){
  const target=await select(await selected(),msg)
  return {ok:true,slot:target.slot}
 }
 if(internal&&['planSave','planName'].includes(msg.type))return changePlan(msg)
 if(internal&&msg.type==='link')return Profiles.start()
 if(internal&&msg.type==='resume'){
  const p=await selected()
  if(p.id!==msg.profile)return {ok:false}
  await chrome.storage.local.set({enabled:true})
  return {ok:true}
 }
 if(internal&&msg.type==='pause'){
  await chrome.storage.local.set({enabled:false})
  await chrome.storage.session.remove('active')
  return {ok:true}
 }
 const tab=sender.tab?.id
 if(!internal&&msg.type==='close'){
  const active=(await chrome.storage.session.get('active')).active?.[tab]
  if(active)await clearTab(tab,sender.documentId,msg.reason)
  else if(msg.reason!=='unverified_mode'&&(await chrome.storage.local.get('enabled')).enabled){
   const p=await selected()
   await note(p.id,await slotFor(tab),msg.reason)
  }
  return {ok:true}
 }
 const enabled=(await chrome.storage.local.get('enabled')).enabled===true
 if(!internal&&!enabled)return {ok:false}
 let row=null
 if(!internal){
  row=Study.parse(msg.row,now(),msg.type==='sample')
  if(!row){await clearTab(tab,sender.documentId,'rejected');return {ok:false}}
 }
 const p=await selected()
 if(internal&&msg.profile&&msg.profile!==p.id&&!['status'].includes(msg.type))throw Error('conflict')
 if(!internal){
  const slot=await slotFor(tab)
  row.slot=slot
  const started=now()
  if(started-row.ts>4)return {ok:false}
  let accept=true
  await registry(async list=>{
   const old=list[tab]
   if(old&&old.owner===p.id){
    if(old.clock>row.ts||old.doc!==sender.documentId&&old.clock===row.ts){accept=false;return}
    if(old.asset!==row.asset)await note(p.id,slot,'new_market',row.asset)
    if(old.doc!==sender.documentId)await note(p.id,slot,'recreated',row.asset)
   }else await note(p.id,slot,'resumed',row.asset)
   const c=msg.cash
   const cash=Number.isSafeInteger(c?.amount)&&c.amount>0&&Number.isSafeInteger(c.balance)&&c.balance>=0?{amount:c.amount,balance:c.balance}:null
   list[tab]={cash,slot,doc:sender.documentId,owner:p.id,asset:row.asset,clock:row.ts,seen:now(),rate:row.rate,timer:row.timer}
  })
  if(!accept)return {ok:false}
  const last=(await chrome.storage.session.get('flushAt')).flushAt
  if(msg.type==='beat'&&last&&now()-last<5)return {ok:true}
 }
 const x=await Journal.change(p.id,now(),msg.type==='sample'?row:null,internal&&msg.type==='save'?msg.config:null,msg.type==='export')
 if(!internal&&x.duplicate)await note(p.id,row.slot,'duplicate',row.asset)
 await chrome.storage.session.set({flushAt:now()})
 if(internal&&msg.type==='save')await chrome.storage.local.set({enabled:true})
 const on=enabled||msg.type==='save'
 if(p.cloud&&x.stats.total.samples){
  const at=(await chrome.storage.session.get('attempt')).attempt||0
  if(now()-at>=30){
   await chrome.storage.session.set({attempt:now()})
   await Profiles.sync(p,x.stats).catch(()=>{})
  }
 }
 if(!internal)return {ok:true}
 x.stats.active=on?Object.values(await registry()).filter(v=>v.owner===p.id).map(({slot,asset,seen,rate,timer,cash})=>({slot,asset,seen,rate,timer,cash})):[]
 if(msg.type==='team')return {ok:true,group:await Profiles.group(p)}
 const synced=p.cloud?(await Journal.get('synced'))?.time:null
 x.diagnostics=await Journal.diagnostic(p.id,null,msg.type==='export')
 return {ok:true,profile:p.id,slot:p.slot,locked:x.stats.total.chosen>0,role:p.role,paired:p.cloud,synced,enabled:on,...x}
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||!msg||sender.tab?.incognito)return false
 const internal=['index.html','journal.html'].some(path=>sender.url===chrome.runtime.getURL(path))
 if(internal){
  if(!['selectSlot','resume','planSave','planName','status','save','link','export','pause','team'].includes(msg.type))return false
 }else if(!['sample','beat','close'].includes(msg.type)||!sender.frameId||(sender.documentLifecycle&&sender.documentLifecycle!=='active')||!Number.isInteger(sender.tab?.id)||
  !/^https:\/\/binarium\.com\/assets\/terminal\/app\/base\/index\.html(?:[?#]|$)/.test(sender.url||''))return false
 return complete(()=>handle(msg,sender,internal),reply)
})
// Only an already-bound profile can exchange virtual settings with its own
// dashboard. No remote control of collection, profile grants or journal access.
async function changePlan(msg,sender=null){
 let p=await selected()
 if(sender&&(!p.cloud||p.owner!==msg.owner||sender.frameId!==0||sender.tab?.incognito||
  sender.url?.split(/[?#]/)[0]!=='https://romanbednyakov.github.io/minute-lab-demo/'))return {ok:false}
 if(!sender&&msg.profile!==p.id)return {ok:false,error:'conflict'}
 if(sender&&msg.type==='planSelect')p=await select(p,msg,true)
 if(sender&&['planName','planSave'].includes(msg.type)&&(msg.slot??1)!==p.slot)throw Error('conflict')
 const name=msg.type==='planName',save=msg.type==='planSave'
 const edit=name?{revision:msg.revision,alias:msg.alias}:save?{revision:msg.revision}:null
 const cfg=save?Study.config(msg.config):null
 if(cfg?.mode==='percent'&&cfg.balance*cfg.amount<0.5)throw Error('settings')
 const x=await Journal.change(p.id,now(),null,cfg,false,edit)
 const {w,l,refund,net}=x.stats.total
 return {ok:true,portfolio:{w,l,refund,net},config:x.config,alias:x.alias,revision:x.revision,locked:x.stats.total.chosen>0,
  role:p.role,slot:p.slot,version:'2.5.0',progress:x.progress,enabled:(await chrome.storage.local.get('enabled')).enabled===true}
}
chrome.runtime.onMessageExternal.addListener((msg,sender,reply)=>{
 if(!msg||!sender.tab||sender.tab.incognito||sender.frameId!==0||
 sender.url?.split(/[?#]/)[0]!=='https://romanbednyakov.github.io/minute-lab-demo/')return false
 if(['planRead','planSave','planName','planSelect'].includes(msg.type))return complete(()=>changePlan(msg,sender),reply)
 if(['connect','confirm'].includes(msg.type))return complete(()=>Profiles.pair(msg,sender),reply)
 return false
})
chrome.tabs.onRemoved.addListener(tab=>{serialize(async()=>{await clearTab(tab);await chrome.storage.session.remove('slot'+tab)})})
chrome.tabs.onUpdated.addListener((tab,change)=>{if(change.status==='loading')serialize(()=>clearTab(tab,null,'loading'))})
