'use strict'
// Settings stay on this device. A disconnected browser only saves a draft.
const Dashboard=(()=>{
 const key='minute-lab.v23.'
 const build='2.8.0'
 const switchable=['2.5.0','2.6.0','2.6.1','2.6.2','2.6.3','2.7.0',build]
 const supported=['2.3.0',...switchable]
 const requested=location.hash.match(/^#widget=([a-p]{32})$/)?.[1]
 if(requested)history.replaceState(null,'',location.pathname+location.search)
 let owner='',peer='',cache,connected=false,updating=false,ready=false
 let slot=1,switching=false
 const parent=()=>key+(owner||'local')
 const profileKey=()=>Accounts.id(parent(),slot)
 function activate(n){
  if(slot!==n){clearReport();field('draft').hidden=true}
  slot=n
  Accounts.render(n)
  field('read').hidden=n!==1
  field('write').hidden=n!==1
  localStorage.setItem(parent()+'.selected',n)
 }
 const read=()=>{
  const base={config:Plan.defaults,slot,revision:0}
  try{
   const saved=JSON.parse(localStorage.getItem(profileKey()))
   if(saved?.config&&!Plan.validate(saved.config)&&Array.isArray(saved.config.rules)&&Array.isArray(saved.config.terms))return {...base,config:saved.config,draft:saved.draft===true,revision:saved.revision||0}
  }catch{}
  return base
 }
 function store(v,draft=false){
  localStorage.setItem(profileKey(),JSON.stringify({draft,config:v.config,revision:v.revision}))
 }
 function indicator(){
  field('status').textContent=connected?'Виджет подключён':owner?'Личный отчёт':'Локальный расчёт'
  field('status').dataset.on=connected
  const upgrade=field('upgradeWidget')
  upgrade.hidden=!connected||cache?.version===build||!supported.includes(cache?.version)
  upgrade.textContent=upgrade.hidden?'':'В Chrome работает Minute Lab '+cache.version+'. Доступна версия '+build+'. Обнови расширение и вкладку Binarium, затем проверь выбранный счёт.'
  field('how').hidden=connected
  if(!connected)field('draft').hidden=true
  field('how').textContent=owner?'Как связать с виджетом':'Подключить виджет'
  field('planHint').textContent=connected?'Отправка на учебный счёт включается только в расширении.':'Для применения в расширении нажми «Открыть сайт» в Minute Lab 2.8.'
 }
 async function send(msg){
  if(!peer||!owner||!window.chrome?.runtime?.sendMessage)throw Error('offline')
  let timer
  try{
   const result=await Promise.race([chrome.runtime.sendMessage(peer,{...msg,owner,slot}),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('timeout')),10000)})])
   if(!result?.ok)throw Error(result?.error||'offline')
   return result
  }finally{clearTimeout(timer)}
 }
 async function save(msg){
  if(switching)throw Error('conflict')
  if(connected){
   if(msg.type==='planSave'&&Sizing.method(msg.config)!=='off'&&!['2.7.0',build].includes(cache.version))throw Error('upgrade')
   const result=await send(msg)
   cache=result;store(result);indicator()
   if(msg.type==='planSave'){localStorage.removeItem(profileKey()+'.draft');field('draft').hidden=true}
   return result
  }
  const v=read()
  if(v.revision!==msg.revision)throw Error('conflict')
  v.config=msg.config;v.draft=true
  v.revision++;store(v,v.draft);cache=v;return v
 }
 async function link(id){
  if(!owner||!/^[a-p]{32}$/.test(id||'')||!window.chrome?.runtime?.sendMessage)return
  peer=id
  try{
   const v=await send({type:'planRead'})
   if(Plan.isBusy()||Plan.isDirty()||!supported.includes(v.version)||Plan.validate(v.config))return
   const target=v.slot||1
   if(target!==slot){
    if(!v.slot)return
    activate(target);cache=read()
   }
   localStorage.setItem(parent()+'.peer',id)
   connected=true
   const differs=cache.draft&&JSON.stringify({sizing:'off',...v.config},Object.keys(Plan.defaults).sort())!==JSON.stringify({sizing:'off',...cache.config},Object.keys(Plan.defaults).sort())
   if(differs)localStorage.setItem(profileKey()+'.draft',JSON.stringify(cache.config))
   cache=v;store(v);Plan.use(save,v,true);indicator()
   field('draft').hidden=!localStorage.getItem(profileKey()+'.draft')
   if(typeof client!=='undefined'&&client&&view==='widget')client.display()
  }catch{connected=false;indicator()}
 }
 async function authorize(uid,id){
  if(owner!==(uid||''))clearReport()
  owner=uid||'';connected=false;peer=''
  activate(localStorage.getItem(parent()+'.selected')==='2'?2:1)
  field('plan').removeAttribute('aria-busy')
  cache=read()
  Plan.use(save,cache,false);indicator()
  ready=true
  if(owner)await link(id||requested||localStorage.getItem(parent()+'.peer'))
 }
 field('draft').onclick=()=>{
  const cfg=JSON.parse(localStorage.getItem(profileKey()+'.draft'))
  if(!cfg||!connected)return
  if(cache.locked)cfg.balance=cache.config.balance
  Plan.preview(cfg);field('draft').hidden=true
 }
 Accounts.bind(async to=>{
  if(switching||updating||!ready)throw Error('Проверяем профиль. Повтори через секунду.')
  switching=true
  Accounts.render(slot,true)
  try{
   if(connected){
    if(!switchable.includes(cache.version))throw Error('Для переключения обнови виджет до версии '+build+'.')
    const v=await send({type:'planSelect',from:slot,to})
    if(v.slot!==to)throw Error('conflict')
    activate(to);cache=v;store(v);Plan.use(save,v,true)
    field('draft').hidden=!localStorage.getItem(profileKey()+'.draft')
   }else{
    activate(to);cache=read();Plan.use(save,cache,false)
   }
   indicator()
   if(client)client.display()
  }catch(e){
   throw Error(e.message==='busy'?'Сначала нажми «Пауза» в виджете.':e.message.startsWith('Для переключения')?e.message:'Смена профиля не подтверждена. Проверь связь с расширением.')
  }finally{switching=false;Accounts.render(slot)}
 })
 setInterval(async()=>{
  if(switching||updating||document.hidden||!ready||Plan.isBusy()||Plan.isDirty())return
  updating=true
  try{
   if(connected){
    const v=await send({type:'planRead'})
    if(Plan.isBusy()||Plan.isDirty())return
    if((v.slot||1)!==slot){
     activate(v.slot||1);cache=v;store(v);Plan.use(save,v,true);indicator()
     if(client)client.display()
     return
    }
    if(v.revision!==cache.revision||v.locked!==cache.locked)store(v)
    const changed=v.version!==cache.version
    cache=v;Plan.populate(v,true)
    if(changed)indicator()
   }else if(owner&&peer)await link(peer)
  }catch{
   if(Plan.isDirty()||Plan.isBusy())return
   connected=false;indicator();cache=read();Plan.use(save,cache,false)
  }finally{updating=false}
 },12000)
 window.addEventListener('storage',e=>{
  if(e.key===parent()+'.peer'&&owner&&!connected&&e.newValue&&!Plan.isDirty())link(e.newValue)
  if(e.key===profileKey()&&!connected&&!Plan.isDirty()){cache=read();Plan.populate(cache,false,true)}
 })
 if(!localStorage.getItem('minute-lab-client'))authorize('')
 else{
  field('plan').setAttribute('aria-busy','true')
  field('status').textContent='Проверяем профиль'
  setTimeout(()=>{if(!ready)authorize('')},12000)
 }
 return {authorize,link,active:()=>slot}
})()
