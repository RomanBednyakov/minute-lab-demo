'use strict'
const DemoUI=(()=>{
 const node=id=>document.getElementById(id)
 const stamps=ts=>new Date(ts*1000).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit',second:'2-digit'})
 const labels={mode:'Проверь учебный счёт и закрой меню.',amount:'Сумма поля и подписи не совпали.',
  covered:'Кнопку или поле перекрывает другое окно.',direction:'Не удалось определить направление.',
  market:'Изменились инструмент, таймер или выплата. Убери указатель с графика.',
  funds:'Проверь демобаланс и сумму в рублях.',payout:'Выплата в форме не подтверждена.',
  form:'Форма терминала недоступна или изменилась.',stale:'Данные изменились. Проверь параметры.',
  editing:'Поле суммы занято.',inactive:'Сеанс закончился. Проверь активную вкладку.',
  busy:'На другой вкладке включён другой режим. Сначала отключи его.'}
 const result=row=>row.state==='debit'?'Видно списание. Сверь историю Binarium.':
  row.state==='blocked'?'Остановлено до нажатия. '+(labels[row.reason]||labels.form):
  'Приём не подтверждён. Проверь историю Binarium. Повтора не будет.'
 let busy=false,snapshot=null,draft=null
 const demo=()=>node('walletMode').dataset.mode==='demo'
 function dismiss(){
  node('confirmDemo').hidden=true
  draft=null
 }
 function walletChanged(){
  if(!demo())dismiss()
  if(snapshot)update(snapshot)
 }
 function update(x){
  const state=x?.submission,offer=state?.offer
  const on=!!state?.mode
  if(draft&&(draft.profile!==x?.profile||!x?.here||!demo()||draft.until<=Date.now()||
   JSON.stringify(draft.offer)!==JSON.stringify(offer)))dismiss()
  node('enable').disabled=!!(!x||changing||!x.enabled&&!demo())
  const previous=x?.attempts?.at(-1)
  snapshot=x
  const timer=state?.timer
  node('demoTimer').hidden=!timer||on
  if(timer)node('demoTimer').textContent='Установить '+timer.target+' мин в Binarium'
  node('demoTimer').disabled=!!state?.count||busy||!demo()
  node('demoAllOff').hidden=!state?.count||(on&&state.count===1)
  node('demoTrial').hidden=node('demoMirror').hidden=on||!!timer
  node('demoStop').hidden=!on
  node('demoTrial').disabled=node('demoMirror').disabled=busy||!offer||!x?.here||!!state?.lockedTo||!demo()
  node('demoState').textContent=on?(state.mode==='proof'?'Один прогноз':'Портфель')+' до '+stamps(state.until):'Выключены'
  node('demoBox').dataset.armed=String(on)
  node('demoDetails').textContent=!demo()?'Для демосделок нужен подтверждённый учебный счёт.':!x?.enabled?'Нажми «Начать» на учебном счёте. Отправка включается отдельно.':
   state?.lockedTo?'Общая пауза до '+stamps(state.lockedTo)+'.':
   !x.here?'Ждём свежую цену. Убери указатель с графика.':
   timer?'На графике '+timer.from+' мин, в плане '+timer.target+' мин. '+(state.count?'Отключи отправку перед сменой таймера.':'Сначала установи срок, затем проверь выплату.'):
   !offer?'Проверь таймер, демобаланс и сумму от 1 до 100 целых рублей. Удвоение недоступно.':
   [offer.asset,offer.term+' мин',offer.rate+'%','до '+offer.max+' ₽'].join(', ')+'. '+
    (on?'Включено вкладок '+state.count+'.': 'Тест сработает один раз, даже до 50 исходов. Портфель ждёт отбора.')
  node('demoLast').textContent=previous?stamps(previous.ts)+' '+previous.asset+', '+(previous.side===1?'вверх':'вниз')+', '+previous.stake+' ₽. '+result(previous):''
 }
 async function toggle(event,mode,all=false,confirmed=false){
  if(!event.isTrusted||busy||!snapshot||document.hidden)return
  const {profile,submission}=snapshot,offer=submission?.offer
  const notice=node('demoAlert')
  notice.textContent=''
  if(mode&&!demo()){dismiss();return}
  if(mode==='timer'&&(Plan.isDirty()||Plan.isBusy())){notice.textContent='Сохрани параметры.';return}
  if(mode&&mode!=='timer'){
   if(!offer||Plan.isDirty()||Plan.isBusy()){notice.textContent='Сохрани параметры и дождись обновления.';return}
   const [tab]=await chrome.tabs.query({currentWindow:true,active:true})
   if(!tab||String(tab.id)!==new URLSearchParams(location.search).get('tabId')){notice.textContent=labels.inactive;return}
   const info=mode==='proof'?'Одна попытка по первому подходящему прогнозу среди включённых вкладок. Возможна до 50 исходов.':
    'Повторять только выбранные позиции портфеля в течение двух часов. Все вкладки используют одну очередь.'
   if(!confirmed){
    draft={mode,profile,offer,until:Date.now()+30000}
    node('confirmText').textContent=info+' '+offer.asset+', '+offer.term+' мин, выплата '+offer.rate+'%, до '+offer.max+' учебных ₽ за сделку. Виджет изменит сумму и нажмёт кнопку направления. Не переключай счёт во время работы.'
    node('demoYes').textContent=mode==='proof'?'Включить тест':'Включить на 2 ч'
    node('confirmDemo').hidden=false
    return
   }
   if(!draft||draft.profile!==profile||draft.mode!==mode||draft.until<=Date.now()||!demo()||
    JSON.stringify(draft.offer)!==JSON.stringify(offer)){dismiss();notice.textContent=labels.stale;return}
  }
  dismiss()
  busy=true
  try{
   const msg=mode==='timer'?{type:'demoTimer',profile,timer:submission.timer}:
    mode?{type:'demoArm',profile,mode,offer,confirmDemo:true}:{type:'demoOff',profile,all}
   const reply=await chrome.runtime.sendMessage(msg)
   if(!reply?.ok)notice.textContent=labels[reply?.error]||'Проверь вкладку и соединение с расширением.'
  }catch{notice.textContent='Нет связи. Проверь состояние расширения.'}
  finally{busy=false;await refresh()}
 }
 function bind(){
  new MutationObserver(walletChanged).observe(node('walletMode'),{attributes:true,attributeFilter:['data-mode']})
  node('demoBack').onclick=dismiss
  node('demoYes').onclick=e=>{if(draft)toggle(e,draft.mode,false,true)}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)dismiss()})
  node('demoAllOff').onclick=e=>toggle(e,null,true)
  node('demoTimer').onclick=e=>toggle(e,'timer')
  node('demoTrial').onclick=e=>toggle(e,'proof')
  node('demoMirror').onclick=e=>toggle(e,'portfolio')
  node('demoStop').onclick=e=>toggle(e,null)
 }
 return {update,bind,result}
})()
