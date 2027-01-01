'use strict'
const field=id=>document.getElementById(id)
const symbols=['APPLE','AMAZON','MICROSOFT','NVIDIA','TESLA']
let currentReport=null
function drawReport(stats) {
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
 field('dates').textContent=fmt(result.start)+' — '+fmt(result.end)+' UTC'
 const n=total.w+total.l
 const cards=[['Полных минут',result.full],['Сигналы',total.signals],['Доля побед',n?(100*total.w/n).toFixed(2)+'% из '+n:'Нет исходов'],['Итог',total.net],['Просадка',total.dd]]
 field('numbers').innerHTML=cards.map(([l,v])=>'<div>'+l+'<b>'+v+'</b></div>').join('')
 field('report').innerHTML=[...Object.entries(result.by_asset),['Всего',total]].map(([a,r])=>'<tr>'+[a,r.samples,r.gaps,r.signals,r.skipped,r.chosen,[r.w,r.l,r.refund].join(' / '),r.pending+' / '+r.unknown,r.net,r.dd].map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')
 field('private').hidden=false
 currentReport=result
}
field('upload').onchange=async e=>{
 try{
  const file=e.target.files[0]
  if(!file||file.size>30000000)throw Error()
  drawReport(JSON.parse(await file.text()).stats)
  field('notice').textContent='Отчёт загружен локально. Таблица содержит только агрегаты.'
 }catch{field('notice').textContent='Нужен экспорт demo.json с наблюдениями.'}
}
