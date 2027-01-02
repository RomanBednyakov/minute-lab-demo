'use strict'
// Shared screen and validation for the dashboard and Chrome's side panel.
const Plan=(()=>{
 const size=typeof module==='object'?require('./sizing.js'):Sizing
 const $=id=>document.getElementById(id)
 const labels={D:'Скачок цены',E:'Полосы и RSI',DE:'Скачок и RSI','16':'Третья свеча','16D':'Третья свеча и скачок'}
 const all=[1,2,3,4,5],methods=['16','D','E','DE','16D']
 const defaults={balance:1000,amount:1,mode:'fixed',sizing:'off',terms:all,rules:['D','E','DE','16','16D']}
 function amount(text){
  const value=String(text).trim().replace(/[\u00a0\u202f ]/g,'').replace(',','.')
  return /^\d+(?:\.\d{1,2})?$/.test(value)?Number(value):NaN
 }
 const number=x=>Number(x).toLocaleString('ru-RU',{maximumFractionDigits:2})
 function validate(c){
  if(!c||!Number.isFinite(c.balance)||Math.round(c.balance*100)/100!==c.balance||c.balance<1||c.balance>1e8)return ['initial','Укажи баланс от 1 до 100 000 000.']
  if(!['percent','fixed'].includes(c.mode)||!Number.isFinite(c.amount)||Math.round(c.amount*100)/100!==c.amount||c.amount<0.01)return ['stake','Укажи ставку от 0,01 с точностью до сотых.']
  if(c.mode==='fixed'&&c.amount>c.balance)return ['stake','Ставка больше стартового баланса.']
  if(c.mode==='percent'&&(c.amount>100||c.amount*c.balance<0.5))return ['stake','Укажи до 100%. Сумма должна быть не меньше 0,01.']
  if(!size.valid(c))return ['riskToggle','Проверь режим ставки.']
  const valid=(xs,set)=>Array.isArray(xs)&&xs.length>0&&xs.every(x=>set.includes(x))&&new Set(xs).size===xs.length
  if(!valid(c.rules,methods)||!valid(c.terms,all))return ['chooseRules','Нужны хотя бы одна стратегия и один срок.']
 }
 if(typeof document==='undefined')return {validate,amount,defaults}
 let policy='off',cycle=null
 let state=null,mode='fixed',terms=[],rules=[],dirty=false,ready=false,queue=false,totals=null,adapter,online=false
 $('plan').innerHTML=''+
 '<section class="balanceCard"><div class="horizon" aria-hidden="true"></div>'+
 '<div class="balanceTop"><span id="balanceLabel">Виртуальный баланс</span><span class="demoTag">Расчёт</span></div>'+
 '<div class="big"><strong id="sum">Загрузка</strong> <span>ед.</span></div>'+
 '<p id="balanceText">Расчёт Minute Lab</p>'+
 '<div class="outcomes"><div>Ставка<b id="singleSize"></b></div><div>Закрыто<b id="closedCount"></b></div><div>Результат<b id="planResult"></b></div></div></section>'+
 '<form class="settingsCard" id="params" novalidate><div class="flexLine"><h2>Параметры</h2><button id="chooseRules" type="button" class="linkButton"></button></div>'+
 '<div class="amountFields"><label class="control"><span>Стартовый баланс</span><span class="amountBox"><input id="initial" inputmode="decimal" autocomplete="off" maxlength="16" required aria-label="Стартовый баланс"><span>ед.</span></span></label>'+
 '<div class="control"><label for="stake">Ставка</label><div class="amountBox"><input id="stake" inputmode="decimal" autocomplete="off" maxlength="16" required aria-label="Ставка"><div class="unitSwitch" role="group" aria-label="Размер ставки">'+
 '<button type="button" id="fixed" aria-label="В единицах">ед.</button><button type="button" id="percent" aria-label="Процент баланса">%</button></div></div></div></div>'+
 '<div id="limitInfo" class="hint" hidden>После первой выбранной позиции стартовый баланс зафиксирован. Сумму ставки можно менять.</div>'+
 '<div class="riskBox"><button type="button" class="riskToggle" id="riskToggle" role="switch" aria-checked="false" aria-controls="riskOptions" aria-label="Управление ставкой"><span>Управление ставкой</span><i aria-hidden="true"></i></button>'+
 '<div id="riskOptions" hidden><div class="riskChoice" role="group" aria-label="Режим ставки"><button type="button" id="protect">Защита</button><button type="button" id="double4">Удвоение</button></div>'+
 '<p id="riskHelp"></p><p id="riskNext" role="status"></p></div></div>'+
 '<fieldset class="termField"><legend>Сроки, мин</legend><div class="termButtons" id="termButtons"></div></fieldset>'+
 '<div class="actions"><button type="submit" class="primary" id="commit">Сохранить</button><span id="saveMessage" role="status"></span></div></form>'
 const dialogs=document.createElement('div')
 dialogs.innerHTML='<dialog id="editRules" aria-labelledby="rulesTitle"><form id="rulesForm"><h2 id="rulesTitle">Стратегии</h2><p>Можно выбрать несколько правил.</p><div id="ruleList"></div><p id="ruleNote" role="alert"></p><div class="dialogActions"><button type="button" data-dismiss="editRules">Отмена</button><button class="primary">Готово</button></div></form></dialog>'
 document.body.append(dialogs)
 for(const b of dialogs.querySelectorAll('button[data-dismiss]'))b.onclick=()=>$(b.dataset.dismiss).close()
 for(const n of [0,...all]){
  const b=document.createElement('button');b.type='button';b.textContent=n||'Все';b.value=n
  b.setAttribute('aria-label',n?n+' мин':'Все сроки')
  b.onclick=()=>{
   terms=!n?all.slice():terms.length===5?[n]:terms.includes(n)?(terms.length===1?terms:terms.filter(t=>t!==n)):[...terms,n].sort((a,b)=>a-b)
   modify()
  }
  $('termButtons').append(b)
 }
 function model(){return {balance:amount($('initial').value),amount:amount($('stake').value),mode,sizing:policy,terms:[...terms],rules:[...rules]}}
 const status=(s,error=false)=>{$('saveMessage').textContent=s;$('saveMessage').classList.toggle('bad',error)}
 function paintRisk(q){
  const on=policy!=='off',protect=policy==='protect'
  $('riskToggle').setAttribute('aria-checked',String(on))
  $('riskOptions').hidden=!on
  for(const k of ['protect','double4'])$(k).setAttribute('aria-pressed',String(policy===k))
  if(!on)return
  $('riskHelp').textContent=protect?
   'Не больше 1% баланса. Одна потеря снижает ставку вдвое. После двух потерь остаётся четверть. Победа возвращает базу.':
   'Мартингейл. Удваиваем после потери. После победы или четырёх потерь начинаем заново.'+
   (q?.base?' Четыре потери подряд стоят '+number(Math.round(1500*q.base)/100)+' ед.':'')
  $('riskHelp').classList.toggle('warn',!protect)
  $('riskNext').textContent=!q?'Проверь сумму.':totals?.pending?'Следующая сумма определится после закрытия.':
   !q.fits?'Вход пропускается. Проверь сумму и баланс.':
   'Следующая ставка '+number(q.stake)+' ед.'+(!protect?' Шаг '+q.level+' из 4':'')
 }
 function paint(){
  const cfg=model(),check=validate(cfg)
  const pnl=totals?.net||0,n=(totals?.w||0)+(totals?.l||0)+(totals?.refund||0)
  const balance=Math.max(0,Math.round((cfg.balance+pnl)*100)/100)
  const q=check?null:size.quote(cfg,pnl,state?.config&&size.same(cfg,state.config)?cycle:null)
  paintRisk(q)
  $('sum').textContent=!check||check[0]!=='initial'?number(balance):'Проверь сумму'
  $('singleSize').textContent=check?'Проверь ввод':policy!=='off'&&totals?.pending?'Ждём исход':!q.fits?'Пропуск':number(q.stake)+' ед.'
  $('closedCount').textContent=number(n)
  $('planResult').textContent=n?(pnl>0?'+':'')+number(pnl)+' ед.':'Нет позиций'
  $('balanceLabel').textContent=dirty?'Предпросмотр':online?'Виртуальный баланс':'Расчёт на сайте'
  $('balanceText').textContent=check?'Проверь параметры расчёта':dirty?'Изменения ещё не сохранены':policy==='protect'?'Защита после потерь':policy==='double4'?'Удвоение до четырёх шагов':mode==='percent'?number(cfg.amount)+'% баланса на одну ставку':'Фиксированная ставка без удвоений'
  $('chooseRules').textContent=rules.length===5?'Все 5 стратегий':'Стратегии '+rules.length+' из 5'
  $('limitInfo').hidden=!state?.locked
  $('initial').disabled=!!state?.locked
  for(const k of ['percent','fixed'])$(k).setAttribute('aria-pressed',mode===k)
  for(const b of $('termButtons').children)b.setAttribute('aria-pressed',terms.length===5?!+b.value:terms.includes(+b.value))
  $('commit').disabled=!ready||queue
  $('commit').textContent=queue?'Сохраняем':online?'Сохранить':'Сохранить на сайте'
 }
 function modify(){
  dirty=true
  const error=validate(model())
  status(error?error[1]:'Изменения не сохранены',!!error);paint()
 }
 function defaultMessage(){return online?'Применится к новым сигналам':'Сохранится в этом браузере'}
 function populate(v,connected,force=false){
  if(!v)return
  if(v.portfolio||v.stats?.total)totals=v.portfolio||v.stats.total
  cycle=v.cycle||null
  const wasDirty=dirty&&!force
  const changed=state&&v.revision!==state.revision
  if(!wasDirty){state=v;online=connected}
  if(!wasDirty&&(force||changed||!ready)){
   const c=v.config||defaults
   $('initial').value=String(c.balance).replace('.',',')
   $('stake').value=String(c.amount).replace('.',',')
   policy=size.method(c);mode=c.mode;terms=[...c.terms];rules=[...c.rules];dirty=false;status(defaultMessage())
  }else if(wasDirty&&changed)status('Параметры изменились в другом окне. Обнови страницу.',true)
  ready=true
  $('params').inert=false
  paint()
 }
 function use(source,v,connected){
  adapter=source;dirty=false;totals=v.portfolio||null
  populate(v,connected,true)
 }
 function update(stats){if(!state?.portfolio){totals=stats;paint()}}
 function err(e){
  const errors={upgrade:'Обнови Minute Lab до версии 2.8.0. Этот виджет не поддерживает управление ставкой.',busy:'Завершается расчёт минуты. Повтори через несколько секунд.',settings:'Проверь сумму и сроки.',conflict:'Настройки уже изменились. Обнови страницу.',balance:'После первой позиции стартовый баланс зафиксирован.'}
  return errors[e?.message]||'Не удалось сохранить. Проверь связь с виджетом.'
 }
 $('riskToggle').onclick=()=>{policy=policy==='off'?'protect':'off';modify()}
 for(const k of ['protect','double4'])$(k).onclick=()=>{if(policy!==k){policy=k;modify()}}
 $('initial').oninput=$('stake').oninput=modify
 for(const m of ['fixed','percent'])$(m).onclick=()=>{mode=m;modify()}
 $('chooseRules').onclick=()=>{
  $('ruleNote').textContent='';$('ruleList').replaceChildren()
  for(const id of methods){
   const b=document.createElement('input'),l=document.createElement('label')
   b.type='checkbox';b.value=id;b.checked=rules.includes(id)
   l.append(b,document.createTextNode(labels[id]));$('ruleList').append(l)
  }
  $('editRules').showModal()
 }
 $('rulesForm').onsubmit=e=>{
  e.preventDefault()
  const selected=Array.from($('ruleList').querySelectorAll('input:checked'),b=>b.value)
  if(!selected.length){$('ruleNote').textContent='Выбери хотя бы одно правило.';return}
  rules=selected;$('editRules').close();modify()
 }
 $('params').onsubmit=async e=>{
  e.preventDefault()
  if(!ready||queue)return
  const config=model(),error=validate(config)
  if(error){status(error[1],true);$(error[0]).focus();return}
  queue=true;paint();$('params').inert=true
  try{
   const v=await adapter({type:'planSave',config,revision:state.revision})
   populate(v,online,true);status(online?'Сохранено в виджете':'Сохранено в этом браузере. Виджет не изменён.')
  }catch(ex){status(err(ex),true)}
  finally{queue=false;$('params').inert=false;paint()}
 }
 function suspend(){ready=false;$('commit').disabled=true;$('params').inert=true}
 suspend()
 function preview(config){
  if(!state||validate(config))return
  const saved=state
  populate({...state,config},online,true);state=saved;modify()
 }
 return {defaults,use,preview,populate,update,suspend,validate,amount,isDirty:()=>dirty,isBusy:()=>queue}
})()
if(typeof module==='object')module.exports=Plan
