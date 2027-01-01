'use strict'
const uidMessage=t=>{field('cloudMessage').textContent=t}
const totalsKeys=['samples','signals','skipped','chosen','w','l','refund','pending','unknown','net','gaps']
let client=null
async function openProfile(key){
 const {initializeApp,getApps}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js')
 const {getAuth,signInAnonymously}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js')
 const {getDatabase,ref,get,update,increment}=await import('https://www.gstatic.com/firebasejs/13.5.1/firebase-database.js')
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
 const group=async()=>{
  const counts=(await get(ref(db,'summary/all'))).val()||{}
  field('aggregate').replaceChildren()
  const n=(counts.w||0)+(counts.l||0)
  const entries=[['Сигналы',counts.signals||0],['Выбрано',counts.chosen||0],['Победы',counts.w||0],['Потери',counts.l||0],['Доля побед',n?(100*counts.w/n).toFixed(2)+'%':'Нет исходов'],['Итог',((counts.net||0)/100).toFixed(2)]]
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
 let previous
 try{previous=await read();await group()}catch{
  uidMessage('Сеанс создан. Доступ к данным закрыт до подтверждения владельцем.')
  return
 }
 client={save,read,group}
 field('buttons').hidden=false
 field('owner').hidden=true
 if(previous&&!currentReport)drawReport(previous)
 uidMessage(previous?'Сохранённый личный отчёт получен.':'Личный профиль подключён. Загрузи JSON для сохранения сводки.')
}
async function connectAccount(k){
 uidMessage('Проверяем профиль')
 try{await openProfile(k)}
 catch(e){uidMessage('Не получилось подключиться. Проверь доступ к Firebase. '+(e.code||''))}
}
field('connect').onclick=()=>{const key=field('clientConfig').value.trim();field('clientConfig').value='';if(/^AIza[\w-]{35}$/.test(key))connectAccount(key);else uidMessage('Укажи идентификатор веб-клиента Firebase.')}
field('write').onclick=async()=>{
 if(!currentReport){uidMessage('Сначала загрузи отчёт.');return}
 field('write').disabled=true
 try{
  await navigator.locks.request('minute-lab-sync',client.save)
  uidMessage('Сводка сохранена и проверена. Полный журнал остался на компьютере.')
 }catch{uidMessage('Сохранение не подтверждено. Проверь подключение.')}
 finally{field('write').disabled=false}
}
field('read').onclick=async()=>{
 try{const r=await client.read();if(r)drawReport(r);await client.group();uidMessage(r?'Личный отчёт получен.':'Отчётов пока нет.')}
 catch{uidMessage('Не удалось получить отчёт.')}
}
if(localStorage.getItem('minute-lab-client'))connectAccount(localStorage.getItem('minute-lab-client'))
