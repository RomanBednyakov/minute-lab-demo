'use strict'
// A slot is a paper portfolio in the authenticated owner's namespace. Never a role.
const Accounts=(()=>{
 const title=n=>n===2?'Пользователь 2':'Пользователь 1 (тест)'
 const id=(base,n)=>n===2?base+':paper2':base
 const totalKeys=['samples','signals','skipped','chosen','w','l','refund','pending','unknown','net','gaps','settled','assumed','turn']
 function sum(list){
  return Object.fromEntries(totalKeys.map(k=>[k,Math.round(list.reduce((v,r)=>v+(Number.isFinite(r?.[k])?r[k]:0),0)*100)/100]))
 }
 function progress(state,cfg){
  let top=0
  for(const [key,pair] of Object.entries(state.counts||{})){
   const [,rule,term]=key.split('|')
   if(cfg.rules.includes(rule)&&cfg.terms.includes(Number(term)))top=Math.max(top,pair[0]+pair[1])
  }
  return top
 }
 function why(total,top){
  if(!total?.samples)return 'Пока нет замеров. Начни наблюдение в расширении.'
  if(total.chosen)return 'В портфеле учитываются только выбранные позиции. Прогнозы стратегий считаются отдельно.'
  if(!total.signals)return 'Идёт сбор данных. Стратегии пока не дали сигналов.'
  return 'В портфеле нет позиций. '+(Number.isInteger(top)&&top<50?
   'Для одного рынка, правила и срока набрано максимум '+top+' из 50 нужных исходов.':
   'Для выбора нужны 50 исходов по одному рынку, правилу и сроку, известная выплата и положительная оценка.')
 }
 function predictions(reports,term=5){
  const rows=reports.flatMap(v=>v?.matrix||[]).filter(r=>r.d===term)
  if(!rows.length)return ''
  const t=sum(rows)
  if(!t.signals)return 'На '+term+' мин пока нет прогнозов.'
  const priced=rows.filter(r=>r.settled>0)
  const estimate=priced.length===1&&!priced[0].assumed&&priced[0].per100!=null&&Number.isFinite(priced[0].net)?
   ' «'+priced[0].label+'» дала '+priced[0].net.toLocaleString('ru-RU')+' ед. в симуляции.':''
  return 'Прогнозы на '+term+' мин. Верных '+t.w+', ошибочных '+t.l+
   (t.refund?', возвратов '+t.refund:'')+(t.pending?', ждём цену '+t.pending:'')+
   (t.unknown?', без цены '+t.unknown:'')+'.'+estimate+' Баланс портфеля от этих проверок не меняется.'
 }
 function render(n,disabled=false){
  for(const b of document.querySelectorAll('[data-user]')){
   b.textContent=title(+b.dataset.user)
   b.setAttribute('aria-pressed',String(+b.dataset.user===n))
   b.disabled=disabled
  }
 }
 function bind(fn){
  for(const b of document.querySelectorAll('[data-user]'))b.onclick=async()=>{
   if(b.disabled||b.getAttribute('aria-pressed')==='true')return
   const msg=document.getElementById('switchNote')
   msg.hidden=true
   try{
    if(Plan.isBusy()||Plan.isDirty())throw Error('Сначала сохрани параметры.')
    await fn(+b.dataset.user)
   }catch(e){msg.textContent=e.message;msg.hidden=false}
  }
 }
 return {id,title,progress,why,predictions,sum,render,bind}
})()
if(typeof module!=='undefined')module.exports=Accounts
