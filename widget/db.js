'use strict'
const Journal=(()=>{
 let pending
 const stores=['states','bars','events','auth']
 function open(){
  return pending??=new Promise((resolve,reject)=>{
   const op=indexedDB.open('minute-lab-paper',1)
   op.onupgradeneeded=()=>{for(const n of stores)op.result.createObjectStore(n)}
   op.onsuccess=()=>resolve(op.result)
   op.onerror=()=>reject(op.error)
  })
 }
 function request(op){return new Promise((ok,no)=>{op.onsuccess=()=>ok(op.result);op.onerror=()=>no(op.error)})}
 async function use(list,mode,fn){
  const db=await open(),tx=db.transaction(list,mode)
  const done=new Promise((ok,no)=>{tx.oncomplete=ok;tx.onabort=()=>no(tx.error||Error('abort'))})
  try{
   const output=await fn(Object.fromEntries(list.map(n=>[n,tx.objectStore(n)])))
   await done
   return output
  }catch(e){try{tx.abort()}catch{}await done.catch(()=>{});throw e}
 }
 function get(key){return use(['auth'],'readonly',s=>request(s.auth.get(key)))}
 function put(key,v){return use(['auth'],'readwrite',s=>{s.auth.put(v,key)})}
 function change(id,now,sample,config,exportAll=false,edit=null){
  return use(['states','bars','events'],'readwrite',async db=>{
   const state=(await request(db.states.get(id)))||{s:Study.initial(),cfg:Study.defaults,batch:null}
   const {s}=state
   let dirty=false,duplicate=false
   const save=events=>{
    for(const e of events)db.events.put(e,[id,e.minute,e.asset,e.rule,e.term])
    if(events.length)dirty=true
   }
   const b=state.batch
   if(b&&(now>=b.minute*60+64||sample&&sample.minute>b.minute)){
    save(Study.finish(s,b.minute,b.rows,b.config,b.cycleId||0,b.cycle))
    for(const r of b.rows)db.bars.put(r,[id,r.minute,r.asset])
    state.batch=null;dirty=true
   }
   const expired=Math.floor((now-74)/60)
   if(s.pending.some(e=>e.expiry<=expired))save(Study.finish(s,expired,[],state.cfg))
   if(edit&&edit.revision!==(state.revision||0))throw Error('conflict')
   if(config){
    const c=Study.config(config)
    if(c.balance!==state.cfg.balance){
     if(s.total.chosen>0)throw Error('balance')
     if(state.batch)throw Error('busy')
    }
    if(!Sizing.same(c,state.cfg)){
     s.cycle=null
     s.cycleId=(s.cycleId||0)+1
    }
    state.cfg=c;dirty=true
   }
   if(edit||config)state.revision=(state.revision||0)+1
   if(sample&&(s.end===null||sample.minute>s.end)&&(!state.batch||state.batch.minute===sample.minute)){
    const batch=state.batch??={minute:sample.minute,config:state.cfg,cycleId:s.cycleId||0,cycle:s.cycle||null,rows:[]}
    if(!batch.rows.some(r=>r.asset===sample.asset)){batch.rows.push(sample);dirty=true}else duplicate=true
   }
   if(dirty)db.states.put(state,id)
   const result={cycle:s.cycle||null,revision:state.revision||0,candidate:s.pending.find(e=>e.chosen),duplicate,stats:Study.report(s),config:state.cfg,waiting:state.batch?.rows.length||0,dirty}
   result.progress=Accounts.progress(s,state.cfg)
   // Only the worker sees this list. It can be longer than the 40-row UI preview.
   result.fresh=s.pending.filter(e=>e.minute===s.end&&e.ts<=now&&now-e.ts<=25)
   if(exportAll){
    const range=IDBKeyRange.bound([id],[id,[]])
    result.observations=await request(db.bars.getAll(range))
    result.events=await request(db.events.getAll(range))
    result.buffer=state.batch?.rows||[]
   }
   return result
  })
 }
 async function diagnostic(id,entry=null,full=false){
  return use(['auth'],'readwrite',async ({auth})=>{
   const range=IDBKeyRange.bound([id,'diag'],[id,'diag',[]])
   if(entry){
    auth.put(entry,[id,'diag',entry.ts,entry.slot,entry.reason])
    return
   }
   if(full)return request(auth.getAll(range))
   return new Promise((ok,no)=>{
    const op=auth.openCursor(range,'prev'),out=[]
    op.onerror=()=>no(op.error)
    op.onsuccess=()=>{const cursor=op.result;if(!cursor||out.length>=15)return ok(out);out.push(cursor.value);cursor.continue()}
   })
  })
 }
 async function summaries(base){
  return use(['states'],'readonly',async db=>{
   return Promise.all([1,2].map(async n=>{
    const v=await request(db.states.get(Accounts.id(base,n)))
    if(!v?.s?.total?.samples)return null
    return {...Profiles.summary(Study.report(v.s)),progress:Accounts.progress(v.s,v.cfg)}
   }))
  })
 }
 // Store one reservation for the whole browser and one private record for
 // this profile in a single transaction. An interrupted attempt is never replayed.
 async function reserve(id,row){
  return use(['auth'],'readwrite',async({auth})=>{
   const lock=await request(auth.get('demoLock'))
   if(lock&&(lock.minute>=row.minute||lock.until>row.ts))return false
   auth.put({minute:row.minute,until:row.ts+row.term*60+10},'demoLock')
   auth.add(row,[id,'demo',row.minute])
   return true
  })
 }
 function attempts(id,full=false){
  return use(['auth'],'readonly',async({auth})=>{
   const range=IDBKeyRange.bound([id,'demo'],[id,'demo',[]])
   if(full)return request(auth.getAll(range))
   const cursor=await request(auth.openCursor(range,'prev'))
   return cursor?[cursor.value]:[]
  })
 }
 return {get,put,change,diagnostic,summaries,reserve,attempts}
})()
