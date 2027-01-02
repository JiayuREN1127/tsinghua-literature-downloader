import {ebscoGate,concurrency} from './ebsco.js'
import {Warmup} from './warmup.js'
export const limit=value=>{
 const n=Number(value)
 return Number.isInteger(n)&&n>=1&&n<=15?n:5
}

// Reserve both slots atomically. A waiting EBSCO PDF must never tie up
// the global slot needed by a ready article from another publisher.
function transfers(count,signal,ebscoSlots){
 const queue=[]
 function pump(){
  while(count>0){
   const i=queue.findIndex(r=>!r.ebsco||ebscoSlots>0)
   if(i<0)return
   const [request]=queue.splice(i,1)
   request.stop.removeEventListener('abort',request.cancel)
   count--
   let pdf=request.ebsco
   if(pdf)ebscoSlots--
   function finishPDF(){
    if(!pdf)return
    pdf=false
    ebscoSlots++
    pump()
   }
   request.resolve({finishPDF,release(){
    finishPDF()
    count++
    pump()
   }})
  }
 }
 return (ebscoStop=null)=>new Promise((resolve,reject)=>{
  const stop=ebscoStop||signal
  const request={ebsco:!!ebscoStop,stop,resolve,cancel(){
   const i=queue.indexOf(request)
   if(i>=0)queue.splice(i,1)
   if(signal.aborted)reject(signal.reason)
   else resolve(null) // EBSCO 429, leave other publishers running.
  }}
  if(stop.aborted)return request.cancel()
  stop.addEventListener('abort',request.cancel,{once:true})
  queue.push(request)
  pump()
 })
}

// Count outcomes in completion order for the provider actually reached.
// A pause prevents new work on that provider without cancelling active saves.
function record(row,attempt,policy){
 const {provider,fault}=attempt
 const {paused,lastFault,challenges}=policy
 if(!provider||paused.has(provider))return
 if(row.state==='verify'){
  lastFault.delete(provider)
  const ids=challenges.get(provider)||[]
  if(provider==='pnas'&&ids.includes(row.id))return
  ids.push(row.id)
  challenges.set(provider,ids)
  if(ids.length===3)paused.set(provider,ids.join('、')+' 连续 3 篇需要登录或验证，本轮暂缓此平台')
  return
 }
 challenges.delete(provider)
 const previous=lastFault.get(provider)
 if(fault==='permission'||fault==='manual_save'){
  paused.set(provider,row.id+(fault==='permission'?' 需检查下载授权':' 需手动保存并核验')+'，本轮暂缓此平台')
 }else if(fault&&previous?.fault===fault){
  paused.set(provider,previous.id+' 和 '+row.id+' 连续出现相同技术故障，本轮暂缓此平台。'+row.note)
 }else if(fault){
  lastFault.set(provider,{fault,id:row.id})
 }else{
  lastFault.delete(provider)
 }
}

// A running desk owns exactly one scheduler, including requests added later.
// Automatic follow-ups run at most once. An explicit retry can revisit a
// completed failure, but never a queued, active or verified article.
export function retryGroup(first,rows){
 return [first,...rows.filter(row=>row!==first&&row.state==='waiting'&&row.doi&&!row.saved_file)]
}
export function createBatch(signal,library,verify,update,options={}){
 const tabs=limit(options.tabs)
 const acquire=transfers(limit(options.downloads),signal,concurrency(options.ebscoLimit))
 const policy={paused:new Map(),lastFault:new Map(),challenges:new Map()}
 const queue=[],active=new Set(),pending=new Set(),seen=new Set(),manual=new Set()
 const warmup=new Warmup()
 const ebsco=ebscoGate(library,options,signal,policy.paused)
 const blocked=row=>policy.paused.has(warmup.routes.get(row))&&
  (!manual.has(row)||warmup.routes.get(row)==='ebsco'&&ebsco.limited)
 let finish,closed=false,timer,checking=false
 // Later PNAS papers can require institutional access even after an open
 // article passed warmup. Watch those pages without occupying a task slot.
 const watching=new Map(),recoveredPages=new Map()
 function stopWatching(){
  watching.clear()
  pump()
 }
 async function checkPnas(row,watch){
  let result
  try{result=await library.recovered(row)}catch{return}
  if(closed||signal.aborted||watching.get(row)!==watch)return
  if(result==='missing'||library.pages.get(row.doi)!==watch.page||row.state!=='verify'||
     policy.paused.has('pnas')||Date.now()>=watch.until){
   watching.delete(row)
   return
  }
  if(result!==true||active.has(row)||pending.has(row))return
  watching.delete(row)
  warmup.resumed.add(row)
  recoveredPages.set(row,watch.page)
  pending.add(row)
  queue.unshift(row)
 }
 const held=()=>warmup.waiting().filter(g=>!policy.paused.has(g.db))
 function resume(group){
  if(closed||signal.aborted||group.phase!=='login'||policy.paused.has(group.db))return
  const row=group.sample
  if(active.has(row)||pending.has(row))return
  group.phase='testing'
  pending.add(row)
  queue.unshift(row)
  pump()
 }
 function skip(group){
  if(closed||signal.aborted||group.phase!=='login')return
  policy.paused.set(group.db,group.sample.id+' 等待登录，本轮已暂缓该平台')
  pump()
 }
 async function monitor(){
  timer=null
  if(closed||signal.aborted)return
  checking=true
  try{
   const later=[...watching].map(([row,watch])=>checkPnas(row,watch))
   await Promise.all([...later,...held().map(async group=>{
    const row=group.sample
    if(warmup.resumed.has(row))return
    let result
    try{result=await library.recovered(row)}catch{return}
    if(closed||signal.aborted||group.phase!=='login'||group.sample!==row)return
    if(result==='missing'){
     skip(group)
     return
    }
    if(result===true){
     warmup.resumed.add(row)
     resume(group)
    }
   })])
  }finally{checking=false;pump()}
 }
 const done=new Promise(resolve=>{finish=resolve})
 const changed=()=>options.changed?.()
 async function process(row){
  let transfer,auth=false
  // A user can retry one paper on a paused site. Keep the pause in
  // force for every automatic follow-up, including the rest of this group.
  const paused=manual.delete(row)?new Map():policy.paused
  if(ebsco.limited)paused.set('ebsco',policy.paused.get('ebsco'))
  const recoveredPage=recoveredPages.get(row)
  recoveredPages.delete(row)
  const attempt={paused,tabs,recoveredPage,admit(db){
   const discovering=queue.some(r=>!warmup.routes.has(r)||warmup.routes.get(r)===db)
   const accepted=warmup.admit(row,db,discovering)
   if(!accepted)attempt.deferred=true
   changed()
   return accepted
  },async beginEbscoAuth(){
   if(!auth)auth=await ebsco.acquireAuth()
   signal.throwIfAborted()
   return ebsco.limited?policy.paused.get('ebsco'):paused.get('ebsco')
  },endEbscoAuth(){
   if(!auth)return
   auth=false
   ebsco.releaseAuth()
  },pauseEbsco:ebsco.pause,async ebscoRequest(pdf){
   const permit=await ebsco.request(pdf?acquire:null)
   if(!permit)return policy.paused.get('ebsco')
   if(pdf)transfer=permit
  },async beginTransfer(){
   transfer=await acquire()
   signal.throwIfAborted()
  }}
  try{
   const source=await library.run(row,signal,attempt)
   // The PDF is now local. Only the global slot covers verification and saving.
   transfer?.finishPDF()
   signal.throwIfAborted()
   if(source)attempt.fault=await verify(row,source,signal)
  }catch(error){
   const reason=['原页已关闭或移出下载窗口','原页已移出下载窗口','馆藏链接已更新，请重新检查','无法创建文献标签页'].includes(error?.message)?
    error.message:'处理未完成，请查看原页后重试'
   if(row.state!=='verified')update(row,'waiting',signal.aborted?'已暂停，原页保留':reason)
   attempt.fault='operation:'+error?.name+':'+error?.message
  }finally{
   attempt.endEbscoAuth()
   transfer?.release()
   const page=library.pages.get(row.doi)
   if(page){
    page.protected=signal.aborted||row.state==='verify'||attempt.fault==='manual_save'||!!page.reader
    page.releasable=!page.protected
   }
  }
  if(signal.aborted)return
  if(attempt.deferred)return true
  warmup.complete(row)
  // A warmup may revisit the same login. The three-paper rule applies
  // only after a successful probe and never counts those revisits.
  if(row.state==='verify'&&warmup.groups.get(warmup.routes.get(row))?.phase==='login')return
  record(row,attempt,policy)
  if(attempt.provider==='pnas'&&row.state==='verify'&&!warmup.resumed.has(row)&&
     warmup.groups.get('pnas')?.phase==='ready'&&!policy.paused.has('pnas')){
   const page=library.pages.get(row.doi)
   if(page?.db==='pnas')watching.set(row,{page,until:Date.now()+(options.pnasWatchMs??600000)})
  }
 }
 function pump(){
  if(closed)return
  while(!signal.aborted&&active.size<tabs&&queue.length){
   let best=Infinity,index=-1
   for(let i=0;i<queue.length;i++){
    const r=queue[i]
    const priority=blocked(r)?0:warmup.rank(r)
    if(priority<best){best=priority;index=i}
    if(best===0)break
   }
   if(index<0)break
   const [row]=queue.splice(index,1)
   const db=warmup.routes.get(row)
   if(blocked(row)){
    pending.delete(row)
    update(row,'waiting',policy.paused.get(db))
    continue
   }
   pending.delete(row)
   if(!row.doi||row.state==='verified')continue
   active.add(row)
   process(row).then(deferred=>{
    active.delete(row)
    if(deferred&&!signal.aborted){
     pending.add(row)
     queue.push(row)
    }
    pump()
   })
  }
  const waiting=signal.aborted?[]:held()
  for(const [row,watch] of watching){
   if(signal.aborted||policy.paused.has('pnas')||Date.now()>=watch.until)watching.delete(row)
  }
  if(!timer&&!checking&&(watching.size||waiting.some(g=>!warmup.resumed.has(g.sample)))){
   timer=setTimeout(monitor,options.pollMs??2500)
  }
  if(!active.size&&!waiting.length&&!watching.size){
   clearTimeout(timer)
   signal.removeEventListener('abort',pump)
   closed=true
   pending.clear()
   queue.length=0
   finish()
  }
  changed()
 }
 function add(rows,{follow=false,single=false}={}){
  if(closed||signal.aborted)return 0
  let added=0
  for(const [i,row] of rows.entries()){
   if(!row.doi||row.state==='verified'||active.has(row)||pending.has(row))continue
   if(follow&&i>0&&seen.has(row))continue
   const group=warmup.groups.get(warmup.routes.get(row))
   if(group?.phase==='login'&&group.sample===row)group.phase='testing'
   watching.delete(row)
   if(single&&i===0)manual.add(row)
   seen.add(row)
   pending.add(row)
   queue.push(row)
   added++
  }
  pump()
  return added
 }
 function prioritize(row){
  const index=queue.indexOf(row)
  if(signal.aborted||index<0)return
  queue.splice(index,1)
  queue.unshift(row)
  changed()
 }
 signal.addEventListener('abort',pump,{once:true})
 return {add,done,pending,active,seen,prioritize,warmup,paused:policy.paused,resume,skip,watching,stopWatching}
}
export function runBatch(rows,signal,library,verify,update,options={}){
 const session=createBatch(signal,library,verify,update,options)
 session.add(rows)
 return session.done
}
