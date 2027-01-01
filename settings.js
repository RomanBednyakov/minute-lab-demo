'use strict'
// Settings stay on this device. A disconnected browser only saves a draft.
const Dashboard=(()=>{
 const key='minute-lab.v23.'
 const requested=location.hash.match(/^#widget=([a-p]{32})$/)?.[1]
 if(requested)history.replaceState(null,'',location.pathname+location.search)
 let owner='',peer='',cache,connected=false,updating=false,ready=false
 const profileKey=()=>key+(owner||'local')
 const read=()=>{
  const base={config:Plan.defaults,alias:'',revision:0,role:owner?'Владелец':'На устройстве'}
  try{
   const saved=JSON.parse(localStorage.getItem(profileKey()))
   if(saved?.config&&!Plan.validate(saved.config)&&Array.isArray(saved.config.rules)&&Array.isArray(saved.config.terms))return {...base,config:saved.config,alias:saved.alias||'',draft:saved.draft===true,revision:saved.revision||0}
  }catch{}
  return base
 }
 function store(v,draft=false){
  localStorage.setItem(profileKey(),JSON.stringify({draft,alias:v.alias,config:v.config,revision:v.revision}))
 }
 function indicator(){
  field('status').textContent=connected?'Виджет подключён':owner?'Личный отчёт':'Локальный расчёт'
  field('status').dataset.on=connected
  field('how').hidden=connected
  if(!connected)field('draft').hidden=true
  field('how').textContent=owner?'Как связать с виджетом':'Подключить виджет'
  field('planHint').textContent=connected?'Учебный расчёт. Сумма на платформе не меняется.':'Для применения в расширении нажми «Открыть сайт» в Minute Lab 2.3.'
 }
 async function send(msg){
  if(!peer||!owner||!window.chrome?.runtime?.sendMessage)throw Error('offline')
  let timer
  try{
   const result=await Promise.race([chrome.runtime.sendMessage(peer,{...msg,owner}),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('timeout')),10000)})])
   if(!result?.ok)throw Error(result?.error||'offline')
   return result
  }finally{clearTimeout(timer)}
 }
 async function save(msg){
  if(connected){
   const result=await send(msg)
   cache=result;store(result)
   if(msg.type==='planSave'){localStorage.removeItem(profileKey()+'.draft');field('draft').hidden=true}
   return result
  }
  const v=read()
  if(v.revision!==msg.revision)throw Error('conflict')
  if(msg.type==='planName')v.alias=msg.alias
  else {v.config=msg.config;v.draft=true}
  v.revision++;store(v,v.draft);cache=v;return v
 }
 async function link(id){
  if(!owner||!/^[a-p]{32}$/.test(id||'')||!window.chrome?.runtime?.sendMessage)return
  peer=id
  try{
   let v=await send({type:'planRead'})
   if(Plan.isBusy()||Plan.isDirty()||v.version!=='2.3.0'||Plan.validate(v.config))return
   if(!v.alias&&cache.alias)v=await send({type:'planName',alias:cache.alias,revision:v.revision})
   if(Plan.isBusy()||Plan.isDirty())return
   localStorage.setItem(profileKey()+'.peer',id)
   connected=true
   const differs=cache.draft&&JSON.stringify(v.config,Object.keys(Plan.defaults).sort())!==JSON.stringify(cache.config,Object.keys(Plan.defaults).sort())
   if(differs)localStorage.setItem(profileKey()+'.draft',JSON.stringify(cache.config))
   cache=v;store(v);Plan.use(save,v,true);indicator()
   field('draft').hidden=!localStorage.getItem(profileKey()+'.draft')
  }catch{connected=false;indicator()}
 }
 async function authorize(uid,id){
  owner=uid||'';connected=false;peer=''
  field('plan').removeAttribute('aria-busy')
  cache=read()
  Plan.use(save,cache,false);indicator()
  ready=true
  if(owner)await link(id||requested||localStorage.getItem(profileKey()+'.peer'))
 }
 field('draft').onclick=()=>{
  const cfg=JSON.parse(localStorage.getItem(profileKey()+'.draft'))
  if(!cfg||!connected)return
  if(cache.locked)cfg.balance=cache.config.balance
  Plan.preview(cfg);field('draft').hidden=true
 }
 setInterval(async()=>{
  if(updating||document.hidden||!ready||Plan.isBusy()||Plan.isDirty())return
  updating=true
  try{
   if(connected){
    const v=await send({type:'planRead'})
    if(Plan.isBusy()||Plan.isDirty())return
    if(v.revision!==cache.revision||v.locked!==cache.locked)store(v)
    cache=v;Plan.populate(v,true)
   }else if(owner&&peer)await link(peer)
  }catch{
   if(Plan.isDirty()||Plan.isBusy())return
   connected=false;indicator();cache=read();Plan.use(save,cache,false)
  }finally{updating=false}
 },12000)
 window.addEventListener('storage',e=>{
  if(e.key===profileKey()+'.peer'&&owner&&!connected&&e.newValue&&!Plan.isDirty())link(e.newValue)
  if(e.key===profileKey()&&!connected&&!Plan.isDirty()){cache=read();Plan.populate(cache,false,true)}
 })
 field('changeProfile').onclick=()=>field('identity').click()
 if(!localStorage.getItem('minute-lab-client'))authorize('')
 else{
  field('plan').setAttribute('aria-busy','true')
  field('status').textContent='Проверяем профиль'
  setTimeout(()=>{if(!ready)authorize('')},12000)
 }
 return {authorize,link}
})()
