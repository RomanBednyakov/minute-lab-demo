'use strict'
const el=x=>document.getElementById(x)
const show=m=>new Date(m*60000).toISOString().slice(0,16).replace('T',' ')
const ext=location.protocol==='chrome-extension:'
const num=v=>v==null?'Нет данных':v.toLocaleString('ru-RU',{maximumFractionDigits:2})
let stat=null,term=5,current=''
function lines(root,values){
 root.replaceChildren()
 const labels=Array.from(root.closest('table').querySelectorAll('th'),x=>x.textContent)
 for(const fields of values){
  const tr=document.createElement('tr')
  for(const field of fields){const td=document.createElement('td');td.dataset.label=labels[tr.children.length];td.textContent=field;tr.appendChild(td)}
  root.appendChild(tr)
 }
}
function draw(){
 if(!stat)return
 for(const b of el('terms').children)b.setAttribute('aria-pressed',String(+b.value===term))
 const m=stat.matrix.filter(v=>v.d===term)
 lines(el('quick'),m.map(v=>[v.label,v.settled,v.w,v.l,v.pending,!v.settled?'Нет закрытий':v.assumed?'Нет выплаты':num(v.net)]))
 lines(el('matrix'),m.map(v=>[v.label,v.signals,v.skipped,v.settled,v.w,v.l,v.refund,v.pending,v.unknown,v.hit==null?'Нет исходов':num(v.hit)+'% из '+(v.w+v.l),num(v.per100),v.per100==null?'Нет данных':num(v.dd)]))
 const proxy=m.some(v=>v.assumed>0)
 el('notice').textContent=(proxy?'Выплата этого срока подтверждена не везде. При отсутствии выплаты считаем только направление. ':'')+
 (m.some(v=>v.settled<50)?'Выборки пока недостаточно для сравнения всех правил.':'Исторический результат не предсказывает будущую доходность.')
}
for(let d=1;d<=5;d++){
 const b=document.createElement('button');b.value=d;b.textContent=d+' мин';b.onclick=()=>{term=d;draw()};el('terms').appendChild(b)
}
async function refresh(){
 try{
 const {ok,stats:r,diagnostics=[],attempts=[],slot,profile,progress}=await chrome.runtime.sendMessage({type:'status'})
 if(!ok||!r)throw Error('profile')
 el('journalUser').textContent=Accounts.title(slot)
 el('progress').textContent=Accounts.why(r.total,progress)
 const attempt=attempts.at(-1)
 el('lastAttempt').textContent=attempt?[new Date(attempt.ts*1000).toISOString().slice(0,19)+' UTC',attempt.asset,
  attempt.side===1?'Вверх':'Вниз',attempt.term+' мин',attempt.stake+' ₽',attempt.payout+'%',DemoUI.result(attempt)].join(', '):'Попыток пока нет.'
 current=profile
 lines(el('diagnostics'),diagnostics.map(d=>[new Date(d.ts*1000).toISOString().slice(11,19),d.slot,d.asset||'Нет данных',why[d.reason]||d.reason]))
 stat=r
 const data=Object.entries(r.by_asset)
 const rows=data.map(([a,v])=>[a,v.latest.rate+'%',v.samples,v.gaps,v.signals,v.skipped,v.chosen,v.w,v.l,v.refund,v.pending,v.unknown,v.settled?num(v.net):'Нет закрытий',v.settled?num(v.dd):'Нет данных'])
 lines(el('total'),rows.length?rows:[['Ждём наблюдения']])
 const v=r.total,ts=v.latest?.ts
 el('status').textContent=(ext?'Активных вкладок '+r.active.length+'. ':'Источник: снимки учебных графиков. ')+(ts?'Последняя запись '+show(r.end)+' UTC. '+(Date.now()/1000-ts>100?'Обновления приостановлены.':''):'Данные ещё не поступали.')
 el('tabs').replaceChildren()
 for(const [i,t] of r.active.entries()){const div=document.createElement('div');div.textContent='Вкладка '+(t.slot||i+1)+'   '+t.asset;el('tabs').appendChild(div)}
 const cards=[['Замеры',v.samples],['Пропуски цен',v.gaps],['Выбрано',v.chosen],['Итог портфеля',v.settled?num(v.net):'Нет закрытий']]
 el('summary').innerHTML=cards.map(([l,x])=>'<div>'+l+'<b>'+x+'</b></div>').join('')
 el('time').textContent=r.end?show(r.start)+' по '+show(r.end)+' UTC. Минут со всеми рынками '+r.full+' из '+r.minutes+'.':'Нет записей. Убедись, что выбран демосчёт и график 1m.'
 lines(el('events'),r.last.map(e=>[e.asset,show(e.minute),strategyLabels[e.rule]||e.rule,e.term,e.side>0?'Рост':'Снижение',e.payout==null?'Неизвестна':e.payout+'%',num(e.stake),!e.chosen?'Проверка':e.sizing==='protect'?'Защита, шаг '+e.level:e.sizing==='double4'?'Удвоение, шаг '+e.level:'Обычная',e.chosen?'Выбран':'Пропуск',why[e.reason],num(e.estimate),e.status==='pending'?'Открыто':e.status==='missing'?'Нет цены':e.result===1?'Победа':e.result===-1?'Потеря':'Возврат',e.chosen&&e.pnl!=null?num(e.pnl):'Не учтено']))
 draw()
 }catch(e){
  stat=null;current=''
  for(const id of ['lastAttempt','journalUser','progress','diagnostics','total','summary','tabs','time','events','quick','matrix','notice'])el(id).replaceChildren()
  el('status').textContent='Журнал недоступен. Проверь профиль и заново открой журнал.'
 }
}
const strategyLabels={D:'Скачок цены',E:'Полосы и RSI',DE:'Скачок и RSI','16':'Третья свеча','16D':'Третья свеча и скачок'}
const why={unverified_mode:'Учебный режим не подтверждён',hover:'Указатель на графике',market:'Нет рынка',interval:'Нужны свечи 1m',timer:'Таймер недоступен',payout:'Выплата не подтверждена',clock:'Нет серверного времени',clock_stale:'Задержка времени',legend:'Меняется график',fields:'Не хватает полей',price:'Цена недоступна',range:'Некорректная свеча',candle_reset:'Смена свечи',stale_price:'Свежесть цены не подтверждена',recreated:'График пересоздан',left:'Вкладка покинута',pause:'Пауза',new_market:'Смена рынка',expired:'Нет связи',rejected:'Замер отклонён',resumed:'Источник активен',duplicate:'Повторный замер',closed:'Вкладка закрыта',loading:'Обновление страницы',overlap:'Пересечение',unverified_payout:'Нет выплаты для срока',balance:'Недостаточно единиц',await_result:'Ждём исход предыдущей позиции',occupied:'Занято',warmup:'Меньше 50 исходов',edge:'Низкая оценка',lower:'Другая оценка выше или равна',best:'Лучшая оценка'}
for(const fmt of ['json','csv'])el(fmt).onclick=async()=>{
 const status=el('exportStatus')
 status.hidden=false;status.textContent='Готовим файл'
 el('csv').disabled=el('json').disabled=true
 let url
 try{
  if(!current)throw Error('profile')
  const x=await chrome.runtime.sendMessage({type:'export',profile:current})
  if(!x?.ok)throw Error('export')
  const {stats,observations,events,buffer,config,diagnostics=[],attempts=[]}=x
  const data={stats:{...stats,active:stats.active.map(({cash,...v})=>v)},observations,events,buffer,config,diagnostics,attempts}
  const text=fmt==='csv'?LabExport.encode(data,strategyLabels,why):JSON.stringify(data)
  url=URL.createObjectURL(new Blob([text],{type:fmt==='csv'?'text/csv;charset=utf-8':'application/json'}))
  const link=document.createElement('a')
  link.href=url;link.download='minute-lab-'+x.slot+'.'+fmt
  document.body.append(link);link.click();link.remove()
  status.textContent=fmt.toUpperCase()+' готов. Замеров '+observations.length+', решений '+events.length+'.'
 }catch{
  status.textContent='Не удалось создать файл. Проверь подключение виджета и попробуй снова.'
 }finally{
  el('csv').disabled=el('json').disabled=false
  if(url)setTimeout(()=>URL.revokeObjectURL(url),30000)
 }
}
chrome.storage.onChanged.addListener((d,area)=>{if(area==='local'&&Object.keys(d).some(k=>k.startsWith('paperSlot.')))refresh()})
refresh();setInterval(refresh,10000)
