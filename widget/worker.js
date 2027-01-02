'use strict'
importScripts('accounts.js','sizing.js','study.js','db.js','profile.js','demo-session.js')
// No window-wide panel. Only a toolbar click can open this tab's instance.
const panelPath=id=>'index.html?tabId='+id
const setup=()=>Promise.all([
 chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:false}),
 chrome.sidePanel.setOptions({enabled:false}),
 chrome.storage.local.remove('enabled')
]).catch(()=>{})
chrome.runtime.onInstalled.addListener(setup)
chrome.runtime.onStartup.addListener(setup)
function openPanel(tab){
 if(!Number.isInteger(tab?.id)||tab.id<0||tab.incognito)return
 const tabId=tab.id
 // Keep both calls in the action's user gesture. There is no global fallback.
 const configured=chrome.sidePanel.setOptions({tabId,path:panelPath(tabId),enabled:true})
 const opened=chrome.sidePanel.open({tabId})
 return Promise.all([configured,opened]).then(()=>chrome.action.setBadgeText({tabId,text:''}))
  .catch(()=>chrome.action.setBadgeText({tabId,text:'!'}).catch(()=>{}))
}
chrome.action.onClicked.addListener(openPanel)
function panelId(url){
 const prefix=chrome.runtime.getURL('index.html')+'?tabId='
 if(!url?.startsWith(prefix))return null
 const id=Number(url.slice(prefix.length))
 return Number.isSafeInteger(id)&&id>=0&&url===prefix+id?id:null
}
let chain=Promise.resolve()
function serialize(work){
 const result=chain.then(work)
 chain=result.catch(()=>{})
 return result
}
function complete(task,reply){
 serialize(task).then(reply,e=>reply({ok:false,error:['settings','balance','busy','conflict','terminal','demo','inactive'].includes(e?.message)?e.message:'unavailable'})).catch(()=>{})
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
 const running=await anyRun(p)
 if(running&&(fromSite||msg.pause!==true))throw Error('busy')
 await stopAll()
 await chrome.storage.local.set({[p.key]:msg.to})
 await chrome.storage.session.remove('flushAt')
 return {...p,id:Accounts.id(p.base,msg.to),slot:msg.to}
}
const now=()=>Math.floor(Date.now()/1000)
const codes=['unverified_mode','hover','market','interval','timer','payout','clock','clock_stale','legend','fields','price','range','candle_reset','stale_price','recreated','left','pause','new_market','expired','rejected','resumed','duplicate','closed','loading']
async function note(owner,slot,reason,asset){
 if(!owner||!slot||!codes.includes(reason))return
 await Journal.diagnostic(owner,{ts:now(),slot,source:'widget',reason,asset:asset||null})
}
async function registry(update){
 const list=(await chrome.storage.session.get('active')).active||{}
 let changed=false
 for(const [k,v] of Object.entries(list))if(!v.slot||now()-v.seen>25){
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
// Permissions to collect live only in this browser session, independent of
// the list of recent quotes. Stale data never starts or re-enables a tab.
async function runs(){return (await chrome.storage.session.get('runs')).runs||{}}
const anyRun=async p=>Object.values(await runs()).some(v=>v.owner===p.id)
async function tell(tab,run){
 try{return await chrome.tabs.sendMessage(tab,{type:'observerRun',run})}catch{return null}
}
async function stop(tab,reason){
 await DemoSession.cancel(tab)
 const list=await runs()
 if(list[tab]){
  delete list[tab]
  await chrome.storage.session.set({runs:list})
  await tell(tab,null)
 }
 await clearTab(tab,null,reason)
}
async function stopAll(){
 await DemoSession.cancel()
 const list=await runs()
 await chrome.storage.session.remove('runs')
 await Promise.all(Object.keys(list).map(id=>tell(Number(id),null)))
 await chrome.storage.session.remove('active')
}
async function probe(tab){
 try{return await chrome.tabs.sendMessage(tab,{type:'observerProbe'})}catch{return null}
}
async function control(msg,tab){
 if(tab===null)throw Error('inactive')
 const p=await selected()
 if(p.id!==msg.profile)throw Error('conflict')
 if(msg.type==='pause'){
  await stop(tab,'pause')
  return {ok:true}
 }
 const status=await probe(tab)
 if(!status?.terminal)throw Error('terminal')
 if(!status.demo)throw Error('demo')
 const current=await chrome.tabs.get(tab)
 if(!current?.active||current.incognito||current.discarded)throw Error('inactive')
 const list=await runs()
 const run=list[tab]?.owner===p.id?list[tab].run:crypto.randomUUID()
 list[tab]={owner:p.id,run}
 await chrome.storage.session.set({runs:list})
 if(!(await tell(tab,run))?.ok){
  await stop(tab,'rejected')
  throw Error('terminal')
 }
 return {ok:true}
}
async function handle(msg,sender,internal){
 const tab=internal?panelId(sender.url):sender.tab.id
 if(internal&&msg.type==='demoOff'&&tab!==null){
  await DemoSession.cancel(msg.all===true?null:tab)
  return {ok:true}
 }
 if(internal&&msg.type==='selectSlot'){
  const target=await select(await selected(),msg)
  return {ok:true,slot:target.slot}
 }
 if(internal&&msg.type==='planSave')return changePlan(msg)
 if(internal&&msg.type==='link')return Profiles.start()
 if(internal&&['resume','pause'].includes(msg.type))return control(msg,tab)
 const list=await runs()
 const entry=list[tab]
 if(!internal&&!entry)return {ok:false}
 if(!internal&&msg.type!=='observerState'&&(!msg.run||msg.run!==entry.run))return {ok:false}
 const p=await selected()
 if(internal&&msg.type==='demoTimer')return DemoSession.adjust(msg,p,tab,entry)
 if(internal&&msg.type==='demoArm')return DemoSession.start(msg,p,tab,entry)
 const enabled=entry?.owner===p.id
 if(!internal&&!enabled)return {ok:false}
 if(!internal&&msg.type==='observerState')return {ok:true,run:entry.run}
 if(!internal&&msg.type==='demoReset'){
  await DemoSession.reset(tab,sender.documentId,msg.token)
  return {ok:true}
 }
 if(!internal&&msg.type==='close'){
  if(msg.reason==='unverified_mode')await DemoSession.cancel()
  else if(['left','timer','recreated','interval','market'].includes(msg.reason))await DemoSession.cancel(tab)
  const active=(await chrome.storage.session.get('active')).active?.[tab]
  if(active)await clearTab(tab,sender.documentId,msg.reason)
  else if(msg.reason!=='unverified_mode'){
   await note(p.id,await slotFor(tab),msg.reason)
  }
  return {ok:true}
 }
 let row=null
 if(!internal){
  row=Study.parse(msg.row,now(),msg.type==='sample')
  if(!row){await clearTab(tab,sender.documentId,'rejected');return {ok:false}}
 }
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
 if(internal&&msg.type==='save')await DemoSession.cancel()
 // Only the content script's fresh clock can trigger a dispatch. Opening
 // a report, exporting, or a request from the website cannot do this.
 if(!internal)try{await DemoSession.check(p,list,x)}catch{
  // Fail closed on a storage/transport problem, preserve the committed journal.
  await DemoSession.cancel()
 }
 delete x.fresh
 if(!internal&&x.duplicate)await note(p.id,row.slot,'duplicate',row.asset)
 await chrome.storage.session.set({flushAt:now()})
 const on=Object.values(list).some(v=>v.owner===p.id)
 if(p.cloud&&x.stats.total.samples){
  const at=(await chrome.storage.session.get('attempt')).attempt||0
  if(now()-at>=30){
   await chrome.storage.session.set({attempt:now()})
   await Profiles.sync(p,x.stats).catch(()=>{})
  }
 }
 if(!internal)return {ok:true}
 const active=on?await registry():{}
 x.stats.active=Object.entries(active).filter(([id,v])=>list[id]?.owner===p.id&&v.owner===p.id)
  .map(([, {slot,asset,seen,rate,timer,cash}])=>({slot,asset,seen,rate,timer,cash}))
 if(msg.type==='team')return {ok:true,group:await Profiles.group(p)}
 const synced=p.cloud?(await Journal.get('synced'))?.time:null
 x.diagnostics=await Journal.diagnostic(p.id,null,msg.type==='export')
 const here=enabled&&active[tab]?.owner===p.id
 Object.assign(x,await DemoSession.describe(p,tab,entry,active[tab],x,msg.type==='export'))
 return {ok:true,profile:p.id,slot:p.slot,locked:x.stats.total.chosen>0,role:p.role,paired:p.cloud,
  synced,enabled,anyRunning:on,here,lastSeen:here?active[tab].seen:null,...x}
}
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
 if(sender.id!==chrome.runtime.id||!msg||sender.tab?.incognito)return false
 const internal=panelId(sender.url)!==null||['index.html','journal.html'].some(path=>sender.url===chrome.runtime.getURL(path))
 if(internal){
  if(!['demoTimer','demoOff','demoArm','selectSlot','resume','planSave','status','save','link','export','pause','team'].includes(msg.type))return false
 }else if(!['demoReset','observerState','sample','beat','close'].includes(msg.type)||!sender.frameId||(sender.documentLifecycle&&sender.documentLifecycle!=='active')||!Number.isInteger(sender.tab?.id)||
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
 if(sender&&msg.type==='planSave'&&(msg.slot??1)!==p.slot)throw Error('conflict')
 const save=msg.type==='planSave'
 const edit=save?{revision:msg.revision}:null
 const cfg=save?Study.config(msg.config):null
 if(cfg?.mode==='percent'&&cfg.balance*cfg.amount<0.5)throw Error('settings')
 const x=await Journal.change(p.id,now(),null,cfg,false,edit)
 if(save)await DemoSession.cancel()
 const {w,l,refund,net}=x.stats.total
 return {ok:true,portfolio:{w,l,refund,net,pending:x.stats.total.pending},cycle:x.cycle,config:x.config,revision:x.revision,locked:x.stats.total.chosen>0,
  role:p.role,slot:p.slot,version:'2.8.0',progress:x.progress,enabled:await anyRun(p)}
}
chrome.runtime.onMessageExternal.addListener((msg,sender,reply)=>{
 if(!msg||!sender.tab||sender.tab.incognito||sender.frameId!==0||
 sender.url?.split(/[?#]/)[0]!=='https://romanbednyakov.github.io/minute-lab-demo/')return false
 if(['planRead','planSave','planSelect'].includes(msg.type))return complete(()=>changePlan(msg,sender),reply)
 if(['connect','confirm'].includes(msg.type))return complete(async()=>{
  const result=await Profiles.pair(msg,sender)
  if(msg.type==='confirm'&&result?.ok)await stopAll()
  return result
 },reply)
 return false
})
async function forget(tab){
 await stop(tab,'closed')
 await chrome.storage.session.remove('slot'+tab)
}
chrome.tabs.onRemoved.addListener(tab=>{serialize(()=>forget(tab))})
chrome.tabs.onUpdated.addListener((tab,change)=>{
 if(change.status==='loading')serialize(async()=>{await DemoSession.cancel(tab);await clearTab(tab,null,'loading')})
 if(change.status==='complete')serialize(async()=>{
  const options=await chrome.sidePanel.getOptions({tabId:tab}).catch(()=>null)
  if(options?.path!==panelPath(tab)&&!(await runs())[tab])return
  if((await probe(tab))?.terminal)return
  await forget(tab)
  await chrome.sidePanel.setOptions({tabId:tab,enabled:false}).catch(()=>{})
 })
})
