'use strict'
const uidMessage=t=>{field('cloudMessage').textContent=t}
const totalsKeys=['samples','signals','skipped','chosen','w','l','refund','pending','unknown','net','gaps']
let client=null
async function openProfile(key){
 const {initializeApp,getApps}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js')
 const {getAuth,signInAnonymously}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js')
 const {getDatabase,ref,get,update,increment,onValue}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js')
 const app=getApps()[0]||initializeApp({apiKey:key,authDomain:'minute-lab-demo.firebaseapp.com',projectId:'minute-lab-demo',
 databaseURL:'https://minute-lab-demo-default-rtdb.firebaseio.com',appId:'1:439937751678:web:36d66082a15c47d9f4162f'})
 const auth=getAuth(app)
 await auth.authStateReady()
 const user=auth.currentUser||(await signInAnonymously(auth)).user
 localStorage.setItem('minute-lab-client',key)
 field('device').textContent=user.uid
 field('pair').hidden=true
 const db=getDatabase(app)
 const access='personal/'+user.uid
 const read=async()=>{const v=(await get(ref(db,access))).val();return v?JSON.parse(v):null}
 let family=[null,null],groupTotals=null
 function describe(){
  if(!groupTotals)return
  const rows=family.filter(Boolean)
  const combined=Accounts.sum(rows.map(r=>r.total))
  const complete=combined.samples===groupTotals.samples&&combined.signals===groupTotals.signals
  const top=rows.length&&rows.every(r=>Number.isSafeInteger(r.progress))?Math.max(...rows.map(r=>r.progress)):null
  field('teamNote').textContent=Accounts.why(groupTotals,complete?top:null)
  field('forecastBox').hidden=!rows.length
  field('forecast').replaceChildren()
  for(const [i,r] of family.entries()){
   if(!r?.matrix)continue
   const line=document.createElement('p'),label=document.createElement('b')
   label.textContent=Accounts.title(i+1)+'. '
   line.append(label,document.createTextNode(Accounts.predictions([r],5)))
   field('forecast').append(line)
  }
 }
 const group=async()=>{
  const totals=(await get(ref(db,'totals'))).val()||{}
  const counts={}
  for(const entry of Object.values(totals))for(const k of totalsKeys)counts[k]=(counts[k]||0)+(entry[k]||0)
  groupTotals=counts;describe()
  field('aggregate').replaceChildren()
  const n=(counts.w||0)+(counts.l||0)
  const entries=[['Замеры',counts.samples||0],['Проверки прогнозов',counts.signals||0],['Выбрано в портфель',counts.chosen||0],['Закрыто',n+(counts.refund||0)],['Победы',counts.w||0],['Потери',counts.l||0],['Доля побед',n?nf(100*counts.w/n)+'% из '+n:'Нет исходов'],['Итог',n||counts.refund?nf(counts.net||0):'Нет закрытий']]
  for(const [name,value] of entries){
   const div=document.createElement('div'),b=document.createElement('b')
   div.textContent=name;b.textContent=value;div.append(b);field('aggregate').append(div)
  }
 }
 const save=async()=>{
  if(!currentReport)throw Error('empty')
  const before=await read()
  const vals={[access]:JSON.stringify(currentReport)}
  for(const k of totalsKeys){
   const scale=k==='net'?100:1
   const diff=Math.round(currentReport.total[k]*scale)-Math.round((before?.total[k]||0)*scale)
   if(diff)vals['summary/all/'+k]=increment(diff)
  }
  await update(ref(db),vals)
  if(JSON.stringify(await read())!==JSON.stringify(currentReport))throw Error('verify')
  await group()
 }
 const display=()=>{
  const selected=family[Dashboard.active()-1]
  describe()
  if(!selected){clearReport();return false}
  drawReport(selected,'widget')
  field('notice').textContent=Accounts.title(Dashboard.active())+'. Учебные графики Binarium.'
  return true
 }
 const receive=text=>{
  const data=text?JSON.parse(text):null
  family=[data?.total?.samples?data:null,data?.second?.total?.samples?data.second:null]
  if(view==='widget')return display()
  describe()
  return false
 }
 const widget=async()=>{
  const text=(await get(ref(db,'reports/'+user.uid))).val()
  view='widget'
  return receive(text)
 }
 let previous
 try{previous=await read();await group()}catch{
  await Dashboard.authorize('')
  uidMessage('Сеанс создан. Доступ к данным закрыт до подтверждения владельцем.')
  return
 }
 client={save,read,group,widget,display}
 field('teamTab').disabled=false
 await Dashboard.authorize(user.uid)
 field('plan').removeAttribute('aria-busy')
 const intent=location.hash.match(/^#device=([a-p]{32})[.]([a-f0-9-]{36})$/)
 if(intent){
  const [,extension,nonce]=intent
  history.replaceState(null,'',location.pathname+location.search)
  field('binding').hidden=false
  field('request').textContent='Расширение '+extension
  field('bind').onclick=async()=>{
   field('bind').disabled=true
   try{
    const reply=await chrome.runtime.sendMessage(extension,{type:'connect',client:key,nonce})
    if(!reply?.ok||!/^[a-zA-Z0-9_-]{20,128}$/.test(reply.device))throw Error()
    await update(ref(db),{['devices/'+reply.device]:{owner:user.uid,role:'admin'}})
    const result=await chrome.runtime.sendMessage(extension,{type:'confirm',nonce})
    if(!result?.ok)throw Error()
    await Dashboard.link(extension)
    field('binding').hidden=true
    field('request').textContent=''
    uidMessage('Виджет подключён. Выбери один из двух профилей.')
   }catch{
    field('bindResult').textContent='Привязка не подтверждена. Открой новый запрос из виджета.'
    field('bind').disabled=false
   }
  }
 }
 field('widgetReport').onclick=async()=>{
   try{const found=await widget();await group();uidMessage(found?'Сводка виджета обновлена.':'Пока нет сводок виджета.')}
   catch{uidMessage('Не удалось получить сводку.')}
 }
 field('buttons').hidden=false
 field('owner').hidden=true
 if(!currentReport&&!await widget()&&previous&&Dashboard.active()===1)drawReport(previous)
 onValue(ref(db,'reports/'+user.uid),snapshot=>{
  try{
   receive(snapshot.val())
   group().catch(()=>uidMessage('Не удалось обновить общий итог.'))
  }catch{uidMessage('Неверный формат отчёта.')}
 },()=>uidMessage('Автообновление приостановлено.'))
 uidMessage('Личный профиль подключён. Облачный отчёт обновляется автоматически.')
}
async function connectAccount(k){
 uidMessage('Проверяем профиль')
 try{await openProfile(k)}
 catch(e){if(!client)await Dashboard.authorize('');uidMessage('Не получилось подключиться. Проверь доступ к Firebase. '+(e.code||''))}
}
field('connect').onclick=()=>{const key=field('clientConfig').value.trim();field('clientConfig').value='';if(/^AIza[\w-]{35}$/.test(key))connectAccount(key);else uidMessage('Укажи идентификатор веб-клиента Firebase.')}
field('write').onclick=async()=>{
 if(Dashboard.active()!==1)return
 if(!currentReport){uidMessage('Сначала загрузи отчёт.');return}
 field('write').disabled=true
 try{
  await navigator.locks.request('minute-lab-sync',client.save)
  uidMessage('Сводка сохранена и проверена. Полный журнал остался на компьютере.')
 }catch{uidMessage('Сохранение не подтверждено. Проверь подключение.')}
 finally{field('write').disabled=view==='widget'}
}
field('read').onclick=async()=>{
 if(Dashboard.active()!==1)return
 try{const r=await client.read();if(r&&Dashboard.active()===1){drawReport(r);field('notice').textContent='Показан последний импорт. Автообновление приостановлено.'}await client.group();uidMessage(r?'Личный отчёт получен.':'Отчётов пока нет.')}
 catch{uidMessage('Не удалось получить отчёт.')}
}
if(localStorage.getItem('minute-lab-client'))connectAccount(localStorage.getItem('minute-lab-client'))
