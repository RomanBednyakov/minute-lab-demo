'use strict'
const field=id=>document.getElementById(id)

let currentReport=null,view='widget',duration=5,section='home',scope='personal'
function navigate(target){
 section=target
 field('home').hidden=target!=='home'
 field('more').hidden=target!=='more'
 field('detailsView').hidden=target!=='stats'
 field('observations').hidden=target==='more'||(target==='stats'&&scope==='team')
 field('private').hidden=target!=='stats'||!currentReport
 field('teamBox').hidden=scope!=='team'
 field('pageTitle').textContent={home:'Мой счёт',stats:'Статистика',more:'Инструменты'}[target]
 for(const b of document.querySelectorAll('[data-screen]')){
  if(b.dataset.screen===target)b.setAttribute('aria-current','page')
  else b.removeAttribute('aria-current')
 }
}
for(const button of document.querySelectorAll('[data-screen],[data-jump]'))button.onclick=()=>{
 navigate(button.dataset.screen||button.dataset.jump);window.scrollTo(0,0)
}
for(const name of ['personal','team'])field(name+'Tab').onclick=()=>{
 scope=name
 for(const x of ['personal','team'])field(x+'Tab').setAttribute('aria-pressed',String(x===scope))
 navigate('stats')
}
field('pickFile').onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();field('upload').click()}}
const nf=n=>Number(n).toLocaleString('ru-RU',{maximumFractionDigits:2})
function strategyTable(box,data){
 let nav=box.querySelector('nav')
 if(!nav){
  const h=document.createElement('h2');h.textContent='Результаты стратегий'
  nav=document.createElement('nav');nav.setAttribute('aria-label','Срок в минутах')
  for(let d=1;d<=5;d++){
   const btn=document.createElement('button');btn.value=d;btn.textContent=d+' мин'
   btn.onclick=()=>{duration=d;strategyTable(box,currentReport.matrix)}
   nav.append(btn)
  }
  const sheet=document.createElement('div');sheet.className='sheet'
  const extra=document.createElement('details'),summary=document.createElement('summary')
  summary.textContent='Все показатели'
  const quick=document.createElement('div')
  quick.className='sheet quick'
  extra.append(summary,sheet)
  box.append(h,nav,quick,extra,document.createElement('p'))
 }
 for(const b of nav.children)b.setAttribute('aria-pressed',String(+b.value===duration))
 const rows=data.filter(r=>r.d===duration)
 const table=document.createElement('table')
 const names=['Стратегия','Сигналы','Пропуск','Исходы','Победы','Потери','Возвраты','Открыто','Нет цены','Доля побед','На 100','Просадка']
 const formatRow=r=>{
  const n=r.w+r.l,hit=n?nf(100*r.w/n)+'% из '+n:'Нет исходов'
  return [r.label,r.signals,r.skipped,r.settled,r.w,r.l,r.refund,r.pending,r.unknown,hit,
    r.per100==null?r.settled?'Нет выплаты':'Нет исходов':nf(r.per100),r.per100==null?'Нет данных':nf(r.dd)]
 }
 for(const [i,row] of [names,...rows.map(formatRow)].entries()){
  const tr=document.createElement('tr')
  for(const [n,item] of row.entries()){
   const cell=document.createElement(i?'td':'th')
   cell.textContent=item??'Нет данных';if(i)cell.dataset.label=names[n];tr.append(cell)
  }
  table.append(tr)
 }
 const short=document.createElement('table')
 const heads=['Стратегия','Закрыто','Победы','Потери','Ждём','Итог, ед.']
 const display=r=>!r.settled?'Нет закрытий':r.assumed||r.per100==null?'Нет выплаты':nf(r.net)
 for(const [i,row] of [heads,...rows.map(r=>[r.label,r.settled,r.w,r.l,r.pending,display(r)])].entries()){
  const line=document.createElement('tr')
  for(const [n,value] of row.entries()){
   const c=document.createElement(i?'td':'th')
   c.textContent=value
   if(i&&n===5&&rows[i-1].per100!=null&&rows[i-1].settled&&!rows[i-1].assumed){const net=rows[i-1].net;c.className=net>0?'positive':net<0?'negative':'';if(net>0)c.textContent='+'+value}
   if(i)c.dataset.label=heads[n]
   line.append(c)
  }
  short.append(line)
 }
 box.querySelector('.quick').replaceChildren(short)
 box.querySelector('details .sheet').replaceChildren(table)
 box.querySelector('p').textContent='В баланс входят только позиции, выбранные виджетом. '+
 (rows.some(r=>r.assumed>0||r.settled&&r.per100==null)?'Выплата не подтверждена для всех сигналов. ':'')+
 (rows.some(r=>r.settled<50)?'Для входа нужно 50 исходов на одном рынке по одному правилу и сроку.':'')
}
function labelReports(){
 for(const table of document.querySelectorAll('table')){
  const labels=Array.from(table.querySelectorAll('th'),x=>x.textContent)
  for(const row of table.querySelectorAll('tr'))Array.from(row.querySelectorAll('td')).forEach((el,i)=>el.dataset.label=labels[i]||'')
 }
}
labelReports()
function drawReport(stats,source="import") {
 const symbols=Object.keys(stats.by_asset).filter(s=>/^[A-Z0-9][A-Z0-9 /.+_-]{0,32}(?: \(OTC\))?$/.test(s))
 const result={}
 const keys=['samples','gaps','signals','skipped','chosen','w','l','refund','pending','unknown','net','dd']
 const clean=x=>Object.fromEntries(keys.map(k=>{
   if(!Number.isFinite(x[k]))throw Error('format')
   return [k,x[k]]
 }))
 result.total=clean(stats.total)
 result.by_asset=Object.fromEntries(symbols.map(s=>[s,clean(stats.by_asset[s])]))
 if(![stats.start,stats.end,stats.full].every(Number.isSafeInteger)||!stats.total.samples)throw Error('empty')
 result.start=stats.start;result.end=stats.end;result.full=stats.full
 const fmt=t=>new Date(t*60000).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})
 field('last').textContent='Последний замер '+fmt(stats.end)+' МСК'
 field('emptyView').hidden=!!stats.matrix
 const total=result.total
 field('reason').textContent=Accounts.why(total,stats.progress)
 field('dates').textContent=fmt(result.start)+' по '+fmt(result.end)+' МСК'
 const n=total.w+total.l
 const hasClose=r=>r.w+r.l+r.refund>0
 const cards=[['Замеры',total.samples],['Пропуски цен',total.gaps],['Выбрано в портфель',total.chosen],['Итог портфеля',hasClose(total)?nf(total.net):'Нет закрытий']]
 field('numbers').innerHTML=cards.map(([l,v])=>'<div>'+l+'<b>'+v+'</b></div>').join('')
 field('report').innerHTML=[...Object.entries(result.by_asset),['Всего',total]].map(([a,r])=>'<tr>'+[a,r.samples,r.gaps,r.signals,r.skipped,r.chosen,r.w,r.l,r.refund,r.pending,r.unknown,hasClose(r)?nf(r.net):'Нет закрытий',hasClose(r)?nf(r.dd):'Нет данных'].map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')
 field('private').hidden=section!=='stats'
 const box=field('strategy');box.hidden=!stats.matrix
 if(stats.matrix){
 const rules={D:'Скачок цены',E:'Полосы и RSI',DE:'Скачок и RSI','16':'Третья свеча','16D':'Третья свеча и скачок'}
 if(stats.matrix.length>25||stats.matrix.some(r=>!Object.hasOwn(rules,r.rule)||!Number.isInteger(r.d)||r.d<1||r.d>5))throw Error('matrix')
 result.matrix=stats.matrix.map(r=>Object.fromEntries(['label','rule','d','signals','chosen','skipped','settled','w','l','refund','pending','unknown','net','dd','per100','assumed'].map(k=>[k,k==='label'?rules[r.rule]:k==='rule'?r.rule:Number.isFinite(r[k])?r[k]:null])))
 }
 labelReports()
 currentReport=result
 view=source
 field('write').disabled=view==='widget'||Dashboard.active()!==1
 if(result.matrix)strategyTable(box,result.matrix)
 if(view==='widget')Plan.update(result.total)
}
function clearReport(){
 currentReport=null;view='widget'
 field('strategy').hidden=true
 field('emptyView').hidden=false
 field('private').hidden=true
 for(const k of ['last','report','numbers','dates','reason','fileStatus','strategy'])field(k).replaceChildren()
 field('notice').textContent='В этом профиле пока нет прогнозов.'
 field('write').disabled=true
}
field('review').onclick=()=>field('personalTab').click()
field('upload').onchange=async e=>{
 try{
  const file=e.target.files[0]
  if(!file||file.size>30000000)throw Error()
  drawReport(JSON.parse(await file.text()).stats)
  scope='personal';field('personalTab').click();field('notice').textContent='Импортированный отчёт. Автообновление приостановлено.';field('fileStatus').textContent='Файл открыт.'
 }catch{field('fileStatus').textContent='Нужен экспорт JSON с наблюдениями.'}
}
