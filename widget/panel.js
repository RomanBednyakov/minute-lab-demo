'use strict'
const ui=id=>document.getElementById(id)
const num=x=>Number(x).toLocaleString('ru-RU',{maximumFractionDigits:2})
const time=t=>new Date(t).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})
let slot=1,profile='',running=false,anyRunning=false,loading=false,team=false,changing=false
ui('dashboard').href='https://romanbednyakov.github.io/minute-lab-demo/?v='+ui('build').textContent+'#widget='+chrome.runtime.id
function row(root,name,value){
 const div=document.createElement('div'),span=document.createElement('span'),b=document.createElement('b')
 span.textContent=name;b.textContent=value;div.append(span,b);root.append(div)
}
async function rpc(msg){
 const x=await chrome.runtime.sendMessage({...msg,profile})
 if(!x?.ok)throw Error(x?.error||'unavailable')
 return x
}
const shared=values=>values.length&&values.every(v=>v!=null&&v===values[0])?values[0]:null
function markets(x){
 const list=ui('monitored'),active=x.stats.active
 list.replaceChildren()
 ui('active').textContent='Вкладки '+active.length
 const balance=shared(active.map(a=>a.cash?.balance)),bet=shared(active.map(a=>a.cash?.amount)),term=shared(active.map(a=>a.timer))
 ui('cash').textContent=!active.length?(x.anyRunning?'Открой учебный график с интервалом 1m.':'Нет запущенных вкладок.'):
  [balance==null?'Нет общего баланса':'Баланс '+num(balance/100)+' ₽',bet?'ставка '+num(bet/100)+' ₽':'проверь сумму',term?term+' мин':'разные сроки'].join(', ')
 const counts=new Map()
 for(const a of active)counts.set(a.asset,(counts.get(a.asset)||0)+1)
 for(const a of active){
  const values=[a.rate+'%']
  if(!term)values.push(a.timer+' мин')
  if(!bet&&a.cash)values.push(num(a.cash.amount/100)+' ₽')
  row(list,counts.get(a.asset)>1?a.asset+' ('+a.slot.slice(0,6)+')':a.asset,values.join(', '))
 }
 const chosen=x.candidate
 ui('next').textContent=chosen?[chosen.asset,chosen.side===1?'вверх':'вниз',chosen.term+' мин',num(chosen.stake)+' ед.'].join(', '):
  x.anyRunning&&active.length?'Пока нет выбранной позиции.':''
}
Accounts.bind(async to=>{
 if(changing||loading)throw Error('Идёт обновление. Повтори через секунду.')
 if(anyRunning&&!confirm('При переключении сбор остановится во всех запущенных вкладках. Открытые прогнозы могут остаться без цены. Продолжить?'))return
 changing=true;Accounts.render(slot,true)
 try{
  await rpc({type:'selectSlot',from:slot,to,pause:anyRunning})
  profile='';team=false
 }catch{throw Error('Профиль изменился. Проверь выбранного пользователя.')}
 finally{changing=false;await refresh()}
})
async function refresh(){
 if(loading||Plan.isBusy())return
 loading=true
 try{
  const x=await rpc({type:'status'}),t=x.stats.total
  slot=x.slot
  Accounts.render(slot,changing)
  if(profile!==x.profile){
   profile=x.profile;team=false
   Plan.use(rpc,x,true)
  }else if(!Plan.isBusy())Plan.populate(x,true)
  Plan.update(t)
  running=x.enabled;anyRunning=x.anyRunning;ui('enable').disabled=changing
  ui('enable').textContent=running?'Пауза':'Начать'
  ui('enable').classList.toggle('primary',!running)
  ui('state').textContent=!running?'На паузе':x.here?'Идёт наблюдение':'Ждём учебный график'
  ui('seen').textContent=x.here?(x.lastSeen?'Замер в '+time(x.lastSeen*1000):'Текущая вкладка'):running?'Пауза только для этой вкладки':'Запуск только для этой вкладки'
  markets(x)
  DemoUI.update(x)
  ui('why').textContent=Accounts.why(t,x.progress)
  ui('pred').textContent=Accounts.predictions([x.stats],x.config.terms.includes(5)?5:x.config.terms[0])
  ui('link').hidden=x.paired
  ui('cloudState').textContent=x.paired?(x.synced?'Сводка сохранена в '+time(x.synced)+'.':'Профиль подтверждён.'):'Личный журнал хранится только в этом Chrome.'
  ui('personal').setAttribute('aria-pressed',String(!team));ui('team').setAttribute('aria-pressed',String(team))
  ui('team').disabled=false
  const root=ui('metrics');root.replaceChildren()
  if(root.closest('details').open){
   const v=team?(await rpc({type:'team'})).group:t
   if(!v)root.textContent='Сводка недоступна.'
   else{
    for(const [key,label] of Object.entries({samples:'Замеры',signals:'Проверки прогнозов',chosen:'Выбрано в портфель',w:'Победы',l:'Потери',refund:'Возвраты',pending:'Открыто',unknown:'Без цены'}))row(root,label,num(v[key]||0))
    row(root,'Итог',v.w+v.l+v.refund?num(v.net)+' ед.':'Нет закрытий')
    if(!v.chosen){const info=document.createElement('p');info.className='hint';info.textContent='У выбранных позиций пока нет исходов. Прогнозы стратегий смотри в журнале.';root.append(info)}
   }
  }
  ui('error').hidden=true
 }catch{
  DemoUI.update(null)
  profile='';Accounts.render(slot,true);Plan.suspend()
  ui('plan').hidden=true
  ui('state').textContent='Нет связи';ui('enable').disabled=true
  for(const id of ['metrics','monitored','seen','cash','next','active','cloudState','why','pred'])ui(id).textContent=''
  ui('error').textContent='Не удалось проверить профиль. Обновим автоматически.';ui('error').hidden=false
 }finally{if(profile){ui('plan').hidden=false}loading=false}
}
ui('metrics').closest('details').ontoggle=refresh
ui('team').onclick=()=>{team=true;refresh()}
ui('personal').onclick=()=>{team=false;refresh()}
async function action(type){
 if(changing||Plan.isBusy())return
 if(type==='resume'&&Plan.isDirty()){ui('saveMessage').textContent='Перед запуском сохрани параметры.';ui('commit').focus();return}
 changing=true;ui('enable').disabled=true
 const message=ui('startNote')
 message.hidden=true
 try{
  if(type==='resume'){
   const [tab]=await chrome.tabs.query({currentWindow:true,active:true})
   if(!tab||document.hidden||String(tab.id)!==new URLSearchParams(location.search).get('tabId'))throw Error('inactive')
  }
  await rpc({type})
 }catch(e){
  const reasons={terminal:'Нет связи с Binarium. Проверь вкладку терминала.',demo:'Для запуска выбери учебный счёт Binarium.',inactive:'Открой Minute Lab на нужной вкладке.'}
  message.textContent=reasons[e.message]||'Команда не выполнена. Проверь подключение.'
  message.hidden=false
 }finally{changing=false;await refresh()}
}
ui('enable').onclick=()=>action(running?'pause':'resume')
ui('link').onclick=()=>action('link')
chrome.storage.onChanged.addListener((d,area)=>{if((area==='local'&&Object.keys(d).some(k=>k.startsWith('paperSlot.')))||(area==='session'&&d.runs))refresh()})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
DemoUI.bind()
refresh();setInterval(()=>{if(!document.hidden)refresh()},5000)
