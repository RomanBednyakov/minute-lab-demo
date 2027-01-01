'use strict'
const field=id=>document.getElementById(id)

let currentReport=null
function labelReports(){
 for(const table of document.querySelectorAll('table')){
  const labels=Array.from(table.querySelectorAll('th'),x=>x.textContent)
  for(const row of table.querySelectorAll('tr'))Array.from(row.querySelectorAll('td')).forEach((el,i)=>el.dataset.label=labels[i]||'')
 }
}
labelReports()
function drawReport(stats) {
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
 const fmt=t=>new Date(t*60000).toISOString().slice(0,16).replace('T',' ')
 const total=result.total
 field('dates').textContent=fmt(result.start)+' по '+fmt(result.end)+' UTC'
 const n=total.w+total.l
 const cards=[['Полных минут',result.full],['Сигналы',total.signals],['Доля побед',n?(100*total.w/n).toFixed(2)+'% из '+n:'Нет исходов'],['Итог',total.net],['Просадка',total.dd]]
 field('numbers').innerHTML=cards.map(([l,v])=>'<div>'+l+'<b>'+v+'</b></div>').join('')
 field('report').innerHTML=[...Object.entries(result.by_asset),['Всего',total]].map(([a,r])=>'<tr>'+[a,r.samples,r.gaps,r.signals,r.skipped,r.chosen,[r.w,r.l,r.refund].join(' / '),r.pending+' / '+r.unknown,r.net,r.dd].map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')
 field('private').hidden=false
 const box=field('strategy');box.replaceChildren();box.hidden=!stats.matrix
 if(stats.matrix){
 const h=document.createElement('h2');h.textContent='Сравнение стратегий';box.append(h)
 const holder=document.createElement('div');holder.className='sheet'
 const tbl=document.createElement('table')
 for(const [i,row] of [['Правило','Минуты','Исходы','Победы','Потери','Возвраты','Не завершены','На 100','Просадка'],...stats.matrix.map(r=>[r.label,r.d,r.settled,r.w,r.l,r.refund,r.pending+r.unknown,r.per100??'Нет данных',r.dd])].entries()){
 const tr=document.createElement('tr')
 for(const item of row){const cell=document.createElement(i?'td':'th');cell.textContent=item;tr.append(cell)}
 tbl.append(tr)
 }
 holder.append(tbl);box.append(holder)
 const p=document.createElement('p');p.textContent='Каждая строка представляет отдельный опыт. Виджет учитывает доход только при подтверждённой выплате для выбранного срока.';box.append(p)
 const rules={D:'Скачок цены',E:'Полосы и RSI',DE:'Скачок и RSI','16':'Третья свеча','16D':'Третья свеча и скачок'}
 if(stats.matrix.length>25||stats.matrix.some(r=>!Object.hasOwn(rules,r.rule)||!Number.isInteger(r.d)||r.d<1||r.d>5))throw Error('matrix')
 result.matrix=stats.matrix.map(r=>Object.fromEntries(['label','rule','d','signals','chosen','skipped','settled','w','l','refund','pending','unknown','net','dd','per100'].map(k=>[k,k==='label'?rules[r.rule]:k==='rule'?r.rule:Number.isFinite(r[k])?r[k]:null])))
 }
 labelReports()
 currentReport=result
}
field('upload').onchange=async e=>{
 try{
  const file=e.target.files[0]
  if(!file||file.size>30000000)throw Error()
  drawReport(JSON.parse(await file.text()).stats)
  field('notice').textContent='Отчёт загружен локально. Таблица содержит только агрегаты.'
 }catch{field('notice').textContent='Нужен экспорт JSON с наблюдениями.'}
}
