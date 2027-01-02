'use strict'
// A short-lived request to the active tab only. Nothing here is saved or sent to the site.
;(()=>{
 const el=id=>document.getElementById(id)
 const owner=new URLSearchParams(location.search).get('tabId')
 const root=el('walletMode'),form=el('walletCommand'),input=el('walletText'),toggle=el('walletToggle')
 const errors={armed:'Отключи демосделки во всех вкладках и дождись окончания общей паузы.',invalid:'Проверь название счёта.',stale:'Вкладка изменилась. Проверь счёт ещё раз.',
  changed:'Выбор счёта уже изменился.',blocked:'Элемент меню перекрыт. Проверь терминал.',
  menu:'Меню не открылось. Открой его вручную в шапке Binarium.',
  unconfirmed:'Подтверждения нет. Проверь счёт в шапке Binarium.',busy:'Дождись ответа терминала.'}
 const titles={demo:'Учебный счёт',real:'Реальный счёт'}
 const hints={
  menu_state:'Не удалось сверить выбор в меню. Закрой меню счёта в Binarium. Виджет проверит шапку ещё раз.',
  header:'В шапке Binarium нет однозначной отметки счёта. Дождись загрузки терминала.',
  hidden:'Вернись на вкладку Binarium, чтобы проверить счёт.',
  busy:errors.busy,
  terminal:'Открой терминал Binarium в этой вкладке.',
  offline:'Нет связи с терминалом. Открой Binarium. Если обновил расширение, обнови вкладку и проверь выбранный счёт.'
 }
 let view=null,pending=false,seq=0
 function note(text){el('walletNote').textContent=text}
 function collapse(){form.hidden=true;input.value='';toggle.textContent='Сменить';toggle.setAttribute('aria-expanded','false')}
 function render(next,reason='offline'){
  const changed=next?.id!==view?.id||next?.frame!==view?.frame||next?.mode!==view?.mode
  if(changed||!next){collapse();note('')}
  view=next
  root.dataset.mode=next?.mode||'unknown'
  toggle.hidden=!next
  el('walletTitle').textContent=next?titles[next.mode]:'Счёт не определён'
  el('walletHint').textContent=!next?(hints[reason]||hints.header):
   next.mode==='real'?'Виджет не собирает данные с реального счёта.':'Сбор доступен только на учебном счёте.'
 }
 async function active(){
  const tabs=await chrome.tabs.query({currentWindow:true,active:true})
  const tab=tabs.length===1?tabs[0]:null
  if(!Number.isInteger(tab?.id)||String(tab.id)!==owner||tab.incognito||tab.discarded)throw Error('stale')
  return tab.id
 }
 async function refresh(){
  if(pending||document.hidden)return
  const serial=++seq
  try{
   const id=await active()
   const r=await chrome.tabs.sendMessage(id,{type:'readWalletMode'})
   const stillActive=await active()===id
   if(serial!==seq||pending)return
   if(!stillActive)return render(null,'hidden')
   if(!r?.frame||!r.ticket||!['real','demo'].includes(r.mode))return render(null,r?.reason)
   render({...r,id})
  }catch{if(serial===seq&&!pending)render(null)}
 }
 toggle.onclick=e=>{
  if(!e.isTrusted||pending||!view)return
  if(!form.hidden){collapse();note('');return}
  note('')
  form.hidden=false;toggle.textContent='Отмена';toggle.setAttribute('aria-expanded','true')
  const real=view.mode==='demo'
  el('walletPrompt').textContent=real?'Для перехода введи «реальный». На этом счёте используются реальные средства.':'Подтверди переход на учебный счёт в этой вкладке.'
  input.value=real?'':'демо'
  input.placeholder=real?'реальный':'демо'
  el('walletSubmit').textContent=real?'На реальный':'На учебный'
  input.focus();input.select()
 }
 form.onsubmit=async e=>{
  e.preventDefault()
  if(!e.isTrusted||pending||!view||form.hidden)return
  const word=input.value.trim().toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').replace(/^на /,'').replace(/ счет$/,'')
  const to=['демо','демосчет','учебный'].includes(word)?'demo':word==='реальный'?'real':null
  if(!to||to===view.mode){note(to?'Этот счёт уже выбран.':'Укажи «демо» или «реальный».');return}
  const before=view
  pending=true;seq++;toggle.disabled=true;collapse();note('Проверяем счёт в терминале…')
  let result
  try{
   if(await active()!==before.id)throw Error('stale')
   if(to==='real'){
    const x=await chrome.runtime.sendMessage({type:'status'})
    if(!x?.ok||x.submission?.count||x.submission?.lockedTo){
     result={error:'armed'}
     return
    }
   }
   result=await chrome.tabs.sendMessage(before.id,{type:'chooseWalletMode',from:before.mode,to,frame:before.frame,
    ticket:before.ticket,confirmReal:to==='real'&&word==='реальный'})
  }catch(e){result={error:e.message}}
  finally{
   pending=false;toggle.disabled=false
   await refresh()
   // Missing data is not evidence that the user changed tabs.
   if(view&&view.id===before.id&&view.frame===before.frame){
    note(result?.ok&&result.mode===to&&view.mode===to?'Терминал подтвердил выбор.':
     errors[result?.error]||hints[result?.error]||errors.unconfirmed)
   }else if(view)note(view.id!==before.id?'Вкладка изменилась. Проверь счёт в терминале.':
     'Терминал перезагрузился. Проверь выбранный счёт.')
  }
 }
 chrome.tabs.onActivated.addListener(()=>{collapse();render(null);refresh()})
 document.addEventListener('visibilitychange',()=>{collapse();render(null);refresh()})
 refresh()
 setInterval(refresh,2000)
})()
