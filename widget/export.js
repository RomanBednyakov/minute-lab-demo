'use strict'
// A pure transformation, intentionally independent of the UI, storage and Chrome.
const LabExport=(()=>{
 const csvLib=typeof module==='object'?require('./papaparse.min.js'):Papa
 const groups=['observations','events','buffer','diagnostics','attempts']
 function encode(data,strategies,reasons){
  const rows=[]
  for(const kind of groups)for(const record of data[kind]||[]){
   const ts=record.ts
   const row={kind,utc:Number.isFinite(ts)?new Date(ts*1000).toISOString():'',...record}
   if(kind==='events')Object.assign(row,{
    direction:record.side===1?'Рост':record.side===-1?'Снижение':'Неизвестно',
    decision:record.chosen?'Выбран':'Пропуск',explanation:reasons[record.reason]||record.reason,
    strategy:strategies[record.rule]||record.rule
   })
   if(kind==='attempts')Object.assign(row,{direction:record.side===1?'Рост':'Снижение',strategy:strategies[record.rule]||record.rule})
   rows.push(row)
  }
  const fields=[...new Set(['kind','utc',...rows.flatMap(row=>Object.keys(row))])]
  const text=csvLib.unparse({fields,data:rows.map(row=>fields.map(k=>row[k]??''))},
   {quotes:true,newline:'\r\n',escapeFormulae:true})
  return '\ufeff'+text
 }
 return {encode}
})()
if(typeof module==='object')module.exports=LabExport
