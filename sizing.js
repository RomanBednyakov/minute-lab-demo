'use strict'
// Pure sizing for Minute Lab's local virtual portfolio. All limits use integer cents.
const Sizing=(()=>{
 const methods=['off','protect','double4']
 const method=c=>c.sizing===undefined?'off':c.sizing
 const valid=c=>methods.includes(method(c))
 const same=(a,b)=>a.balance===b.balance&&a.mode===b.mode&&a.amount===b.amount&&method(a)===method(b)
 const cents=value=>Math.round(value*100)
 function quote(c,net=0,cycle=null){
  const policy=method(c)
  if(!valid(c))throw Error('settings')
  const available=Math.max(0,cents(c.balance)+cents(net))
  const raw=c.mode==='percent'?Math.round(available*cents(c.amount)/10000):cents(c.amount)
  const losses=cycle?.policy===policy?cycle.losses:0
  let base=raw,stake=raw
  if(policy==='protect'){
   base=Math.min(raw,Math.floor(available/100))
   stake=base?Math.max(1,Math.floor(base/(2**losses))):0
  }else if(policy==='double4'){
   // Freeze the first amount until the sequence ends, including in percentage mode.
   if(losses)base=cents(cycle.base)
   stake=base*2**losses
  }
  return {policy,level:losses+1,budget:available/100,normal:raw/100,base:base/100,stake:stake/100,
   fits:stake>0&&stake<=available&&Number.isSafeInteger(stake)}
 }
 function after(cycle,e){
  if(!e.chosen||e.status!=='observed'||e.payout==null||e.pnl==null||![-1,1].includes(e.result))return cycle
  if(e.result===1||!['protect','double4'].includes(e.sizing))return null
  const losses=e.sizing==='protect'?Math.min(e.level,2):e.level%4
  return losses?{policy:e.sizing,losses,base:e.sizingBase}:null
 }
 return {method,valid,same,quote,after}
})()
if(typeof module==='object')module.exports=Sizing
