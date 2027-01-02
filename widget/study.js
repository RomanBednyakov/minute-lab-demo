'use strict'
// Pure study engine. One committed batch per minute, no broker interfaces.
const Study=(()=>{
 const size=typeof module==='object'?require('./sizing.js'):Sizing
 const names={D:'Скачок цены',E:'Полосы и RSI',DE:'Скачок и RSI','16':'Третья свеча','16D':'Третья свеча и скачок'}
 const strategies=['D','E','DE','16','16D'],terms=[1,2,3,4,5]
 const defaults={balance:1000,mode:'fixed',amount:1,sizing:'off',rules:strategies,terms}
 const round=x=>Math.round(x*100)/100
 function config(x){
  const valid=(list,allowed)=>Array.isArray(list)&&list.length>0&&list.every(v=>allowed.includes(v))&&new Set(list).size===list.length
  if(!x||!size.valid(x)||!Number.isFinite(x.balance)||x.balance<1||x.balance>1e8||round(x.balance)!==x.balance||
    !['fixed','percent'].includes(x.mode)||!Number.isFinite(x.amount)||x.amount<0.01||round(x.amount)!==x.amount||
    x.amount>(x.mode==='percent'?100:x.balance)||!valid(x.rules,strategies)||!valid(x.terms,terms))throw Error('settings')
  return {balance:x.balance,mode:x.mode,amount:x.amount,sizing:size.method(x),rules:x.rules,terms:x.terms}
 }
 function parse(r,now,sample){
  if(!r||r.account!=='ДЕМОСЧЕТ'||r.interval!=='1m'||r.timer!=='ТАЙМЕР'||typeof r.asset!=='string'||
   !/^[A-Z0-9][A-Z0-9 /.+_-]{0,32}(?: \(OTC\))?$/.test(r.asset)||!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(r.clock)||
   !/^[1-5] мин\.$/.test(r.duration)||!/^[1-9]\d?%$/.test(r.rate)||
   ![r.open,r.high,r.low,r.close].every(n=>typeof n==='string'&&/^\d{1,8}(\.\d{1,8})?$/.test(n)&&+n>0&&Number.isSafeInteger(Math.round(+n*1e8))))return
  const [h,m,s]=r.clock.split(':').map(Number)
  const base=(h-3)*3600+m*60+s
  const ts=base+Math.round((now-base)/86400)*86400
  if(now-ts>4||ts-now>4||!Number.isSafeInteger(r.updated)||r.updated>ts||ts-r.updated>12||Math.floor(r.updated/60)!==Math.floor(ts/60)||+r.low>Math.min(+r.open,+r.close)||+r.high<Math.max(+r.open,+r.close)||(sample&&(s<55||s>58)))return
  return {ts,minute:Math.floor(ts/60),asset:r.asset,source:'widget',h:Math.round(+r.high*1e8),l:Math.round(+r.low*1e8),updated:r.updated,o:Math.round(+r.open*1e8),c:Math.round(+r.close*1e8),unit:1e8,rate:parseInt(r.rate),timer:parseInt(r.duration),recorded:now}
 }
 function rules(m,q){
  if(q.length<49||[21,22].includes(Math.floor(m/60)%24))return {}
  const c=q.map(v=>v.c),delta=c.slice(1).map((v,i)=>v-c[i]),last=delta.at(-1)
  let pos=0,total=0
  for(let i=0;i<delta.length;i++){
   pos=(i<14?pos:pos*13/14)+Math.max(delta[i],0)/14
   total=(i<14?total:total*13/14)+Math.abs(delta[i])/14
  }
  const rsi=total?100*pos/total:50
  const w=c.slice(-20),avg=w.reduce((x,y)=>x+y)/20,z=c.at(-1)-avg
  const band=2.5*Math.sqrt(w.reduce((s,v)=>s+(v-avg)**2,0)/20)
  const E=!band?0:z<=-band&&rsi<=25?1:z>=band&&rsi>=75?-1:0
  let D=0
  if(q.length>=71){
   const prev=delta.slice(-61,-1),mean=prev.reduce((x,y)=>x+y)/60
   const sd=Math.sqrt(prev.reduce((s,v)=>s+(v-mean)**2,0)/60)
   if(sd&&Math.abs(last)+1e-8>=3*sd){
    const ema=[c.slice(0,60).reduce((x,y)=>x+y)/60]
    for(const v of c.slice(60,-1))ema.push(ema.at(-1)+(v-ema.at(-1))*2/61)
    if((ema.at(-1)-ema.at(-11))*last>0)D=-Math.sign(last)
   }
  }
  const [a,b,x,y]=q.slice(-4).map(v=>Math.sign(v.c-v.o))
  const third=a!==b&&b===x&&x===y?-y:0
  return {D,E,DE:D===E?D:0,'16':third,'16D':D===third?D:0}
 }
 function empty(){
  return {samples:0,gaps:0,expected:0,signals:0,skipped:0,chosen:0,settled:0,w:0,l:0,refund:0,pending:0,unknown:0,net:0,dd:0,peak:0,turn:0,assumed:0,hit:null,per100:null}
 }
 function initial(){
  return {cycle:null,cycleId:0,start:null,end:null,total:empty(),by_asset:{},minutes:0,full:0,matrix:strategies.flatMap(rule=>terms.map(d=>({...empty(),rule,label:names[rule],d}))),recent:[],history:{},counts:{},coverage:{},busy:{},pending:[],until:0}
 }
 function tally(row,e,close){
  if(!close){
   row.signals++
   if(e){row.chosen++;row.pending++}else row.skipped++
   return
  }
  row.pending--
  if(e.status==='missing'){row.unknown++;return}
  row.settled++
  row[e.result>0?'w':e.result<0?'l':'refund']++
  if(row.w+row.l)row.hit=round(100*row.w/(row.w+row.l))
  if(e.pnl==null){row.assumed++;return}
  row.turn=round(row.turn+e.stake)
  row.net=round(row.net+e.pnl)
  row.peak=Math.max(row.peak,row.net)
  row.dd=round(Math.max(row.dd,row.peak-row.net))
  row.per100=round(row.net*100/row.turn)
 }
 const match=(s,e)=>s.matrix.find(v=>v.d===e.term&&v.rule===e.rule)
 const key=e=>[e.asset,e.rule,e.term].join('|')
 function settle(s,rows,m,changed){
  s.pending=s.pending.filter(e=>{
   if(e.expiry>m)return true
   const r=rows.find(v=>v.asset===e.asset)
   if(!r||Math.abs(r.ts-e.ts-e.term*60)>3)e.status='missing'
   else{
    e.status='observed';e.exit=r.c;e.exit_ts=r.ts
    e.result=Math.sign(e.side*(e.exit-e.entry))
    if(e.payout!=null&&e.stake>0)e.pnl=e.result===1?round(e.stake*e.payout/100):e.result*e.stake
    if(e.forecastStake!=null&&e.payout!=null&&e.forecastStake>0)
     e.forecastPnl=e.result===1?round(e.forecastStake*e.payout/100):e.result*e.forecastStake
    if(e.eligible&&e.result&&e.payout!=null)s.counts[key(e)][e.result>0?0:1]++
   }
   // Strategy comparisons always use the ordinary stake, even if the
   // portfolio chose this signal at a different size.
   if(e.eligible){
    const forecast=e.forecastStake==null?e:{...e,stake:e.forecastStake,pnl:e.forecastPnl}
    tally(match(s,e),forecast,true)
   }
   if(e.chosen){
    tally(s.total,e,true);tally(s.by_asset[e.asset],e,true)
    if(e.cycleId===(s.cycleId||0))s.cycle=size.after(s.cycle,e)
   }
   changed.push(e)
   return false
  })
 }
 function step(s,m,rows,settings,cycleId,cycle){
  if(s.end!==null&&m<=s.end)return []
  const changed=[],candidates=[]
  if(!rows.length){settle(s,[],m,changed);return changed}
  const cfg=config(settings)
  const group=[...new Map(rows.map(r=>[r.asset,r])).values()].sort((a,b)=>a.asset.localeCompare(b.asset))
  if(group.some(r=>r.minute!==m))throw Error('minute')
  // Only earlier expirations contribute to rank. The current minute settles after selection.
  settle(s,[],m-1,changed)
  s.start??=m;s.end=m;s.minutes=m-s.start+1
  const pricing=size.quote(cfg,s.total.net,cycleId===(s.cycleId||0)?s.cycle:cycle)
  const stake=pricing.normal
  // An outcome at this minute is still unknown at selection. Do not trade on
  // that same batch when a money-management step depends on the outgoing trade.
  const waitForClose=pricing.policy!=='off'&&s.pending.some(e=>e.chosen&&e.expiry===m)
  for(const row of group){
   const a=row.asset,asset=s.by_asset[a]??=empty()
   const gap=asset.latest?m-asset.latest.minute-1:0
   for(const v of [s.total,asset]){v.samples++;v.gaps+=gap;v.expected+=gap+1;v.latest=row}
   const q=s.history[a]??=[]
   if(q.length&&Math.abs(row.ts-q.at(-1).ts-60)>4)q.length=0
   q.push({o:row.o,c:row.c,ts:row.ts})
   if(q.length>400)q.shift()
   asset.streak=q.length
   const signals=rules(m,q)
   row.note=q.length<49?'warmup':[21,22].includes(Math.floor(m/60)%24)?'time_filter':'no_pattern'
   for(const rule of cfg.rules){
    if(!signals[rule])continue
    row.note='signal'
    for(const term of cfg.terms){
     const e={source:'widget',market:'Binarium demo snapshot',version:'paper-2',slot:row.slot,minute:m,asset:a,ts:row.ts,term,rule,side:signals[rule],entry:row.c,unit:row.unit,
      payout:term===row.timer?row.rate:null,displayed_term:row.timer,displayed_rate:row.rate,mlp:null,exit:null,exit_ts:null,result:null,pnl:null,
      expiry:m+term,stake,chosen:false,status:'pending'}
     const k=key(e),[w,l]=s.counts[k]??=[0,0]
     e.prior_w=w;e.prior_l=l;e.estimate=e.payout==null?null:round((w+25)*(100+e.payout)/(w+l+50)-100)
     e.eligible=(s.busy[k]||0)<=m
     if(e.eligible)s.busy[k]=e.expiry
     e.reason=!e.eligible?'overlap':e.payout==null?'unverified_payout':waitForClose?'await_result':!pricing.fits?'balance':
      s.until>m?'occupied':w+l<50?'warmup':e.estimate<=0?'edge':'candidate'
     if(e.reason==='candidate')candidates.push(e)
     tally(match(s,e),e.eligible?e:null,false)
     changed.push(e);s.pending.push(e)
    }
   }
  }
  const [best,...others]=candidates.sort((a,b)=>b.estimate-a.estimate||key(a).localeCompare(key(b)))
  for(const e of others)e.reason='lower'
  if(best){
   Object.assign(best,{chosen:true,reason:'best',stake:pricing.stake,sizing:pricing.policy,
    sizingBase:pricing.base,level:pricing.level,budgetBefore:pricing.budget,cycleId})
   if(pricing.policy!=='off')Object.assign(best,{forecastStake:pricing.normal,forecastPnl:null})
   s.until=best.expiry
  }
  for(const e of changed)if(e.minute===m){
   for(const v of [s.total,s.by_asset[e.asset]])tally(v,e.chosen?e:null,false)
  }
  settle(s,group,m,changed)
  s.coverage[group.length]=(s.coverage[group.length]||0)+1
  s.full=s.coverage[Object.keys(s.by_asset).length]||0
  return changed
 }
 function finish(s,m,rows,cfg,cycleId=s.cycleId||0,cycle=null){
  const out=step(s,m,rows,cfg,cycleId,cycle)
  if(out.length){
   const updates=new Map(out.map(e=>[e.minute+'|'+key(e),e]))
   s.recent=[...out.filter(e=>e.minute===m).reverse(),...s.recent.map(e=>updates.get(e.minute+'|'+key(e))||e)].slice(0,40)
  }
  return out
 }
 function report(s,active=[]){
  const {start,end,minutes,total,by_asset,full,matrix,recent}=s
  return {start,end,minutes,total,by_asset,full,matrix,last:recent,active}
 }
 return {names,strategies,terms,defaults,config,parse,rules,initial,finish,report}
})()
if(typeof module!=='undefined')module.exports=Study
