'use strict'
// A local guest never gets an admin namespace. Only Firebase rules can grant one.
const Profiles=(()=>{
 const site='https://romanbednyakov.github.io/minute-lab-demo/'
 const url='https://minute-lab-demo-default-rtdb.firebaseio.com/'
 let cache=null
 const guest={id:'offline',role:'Пользователь',cloud:false}
 async function json(url,options={}){
  const res=await fetch(url,{...options,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(7000)})
  if(!res.ok)throw Error('access')
  return res.json()
 }
 async function start(){
  const nonce=crypto.randomUUID()
  await chrome.storage.session.set({link:{nonce,expires:Date.now()+180000}})
  await chrome.tabs.create({url:site+'#device='+chrome.runtime.id+'.'+nonce})
  return {ok:true}
 }
 async function signup(key){
  if(!/^AIza[\w-]{35}$/.test(key))throw Error('config')
  const old=await Journal.get('device')
  if(old)return old.uid
  const r=await json('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key='+encodeURIComponent(key),{
   method:'POST',headers:{'Content-Type':'application/json'},body:'{"returnSecureToken":true}'})
  if(!/^[a-zA-Z0-9_-]{20,128}$/.test(r.localId)||!r.refreshToken)throw Error('profile')
  await Journal.put('device',{uid:r.localId,key,refresh:r.refreshToken})
  return r.localId
 }
 function db(path,token,init){return json(url+path+'.json?auth='+encodeURIComponent(token),init)}
 async function validate(){
  const d=await Journal.get('device')
  if(!d)return guest
  const auth=await json('https://securetoken.googleapis.com/v1/token?key='+encodeURIComponent(d.key),{
   method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:d.refresh})})
  if(!auth.id_token||auth.user_id!==d.uid)throw Error('identity')
  await Journal.put('device',{...d,refresh:auth.refresh_token||d.refresh})
  const access=await db('devices/'+d.uid,auth.id_token)
  if(!access||!['admin','user'].includes(access.role)||!/^[a-zA-Z0-9_-]{20,128}$/.test(access.owner))throw Error('access')
  const data={id:'bound:'+access.owner,role:access.role==='admin'?'Админ':'Пользователь',cloud:true,owner:access.owner,token:auth.id_token}
  cache={data,until:Date.now()+300000}
  await Journal.put('paired',true)
  return data
 }
 async function current(){
  if(cache&&cache.until>Date.now())return cache.data
  if(!await Journal.get('paired'))return guest
  return validate()
 }
 async function pair(msg,sender){
  const {link}=await chrome.storage.session.get('link')
  if(!link||!link.nonce||link.nonce!==msg.nonce||Date.now()>link.expires||sender.frameId!==0||sender.tab?.incognito||
   !sender.url||sender.url.split(/[?#]/)[0]!==site)return {ok:false}
  if(msg.type==='connect')return {ok:true,device:await signup(msg.client)}
  if(msg.type==='confirm'){
   const verified=await validate()
   if(!verified.cloud)throw Error('not linked')
   await chrome.storage.session.remove('link')
   await chrome.storage.session.remove('active')
   return {ok:true,role:verified.role}
  }
  return {ok:false}
 }
 const metrics=['samples','signals','skipped','chosen','w','l','refund','pending','unknown','net','gaps','dd','settled','assumed','per100']
 const clean=x=>Object.fromEntries(metrics.filter(k=>Number.isFinite(x[k])).map(k=>[k,x[k]]))
 function summary(s){
  return {start:s.start,end:s.end,full:s.full,total:clean(s.total),
   by_asset:Object.fromEntries(Object.entries(s.by_asset).map(([k,v])=>[k,clean(v)])),
   matrix:s.matrix.map(v=>({rule:v.rule,label:v.label,d:v.d,...clean(v)}))}
 }
 async function sync(p,s){
  if(!p.cloud||!s.total.samples)return
  const [one,two]=await Journal.summaries(p.base)
  const report={...(one||{}),...(two?{second:two}:{})}
  const combined=Accounts.sum([one?.total,two?.total])
  const marker=JSON.stringify([p.base,one?.end,two?.end,combined])
  if((await Journal.get('synced'))?.marker===marker)return
  const patch={['reports/'+p.owner]:JSON.stringify(report),['totals/'+p.owner]:clean(one&&two?combined:(one||two).total)}
  await db('',p.token,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)})
  await Journal.put('synced',{marker,time:Date.now()})
 }
 async function group(p){
  const local=await Journal.summaries(p.base)
  const totals=p.cloud?await db('totals',p.token)||{}:{}
  const here=Accounts.sum(local.map(r=>r?.total))
  if(here.samples||!p.cloud)totals[p.owner||'local']=here
  return Accounts.sum(Object.values(totals))
 }
 return {start,current,pair,sync,group,summary}
})()
