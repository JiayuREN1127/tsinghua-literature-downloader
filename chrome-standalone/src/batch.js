export const limit=value=>{
 const n=Number(value)
 return Number.isInteger(n)&&n>=1&&n<=15?n:5
}

// One permit covers acquisition, readback and verification of the same PDF.
// The next ready article may start as soon as a permit is returned.
function transfers(count,signal){
 const queue=[]
 function release(){
  if(queue.length)queue.shift()()
  else count++
 }
 return async()=>{
  signal.throwIfAborted()
  if(count)count--
  else await new Promise(resolve=>queue.push(resolve))
  if(signal.aborted){release();signal.throwIfAborted()}
  return release
 }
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
 const tabs=limit(options.tabs),acquire=transfers(limit(options.downloads),signal)
 const policy={paused:new Map(),lastFault:new Map(),challenges:new Map()}
 const queue=[],active=new Set(),pending=new Set(),seen=new Set(),manual=new Set()
 let finish,closed=false
 const done=new Promise(resolve=>{finish=resolve})
 const changed=()=>options.changed?.()
 async function process(row){
  let release
  // A user can retry one paper on a paused site. Keep the pause in
  // force for every automatic follow-up, including the rest of this group.
  const paused=manual.delete(row)?new Map():policy.paused
  const attempt={paused,tabs,async beginTransfer(){
   release=await acquire()
   signal.throwIfAborted()
  }}
  try{
   const source=await library.run(row,signal,attempt)
   signal.throwIfAborted()
   if(source)attempt.fault=await verify(row,source,signal)
  }catch(error){
   const reason=['原页已关闭或移出下载窗口','原页已移出下载窗口','馆藏链接已更新，请重新检查','无法创建文献标签页'].includes(error?.message)?
    error.message:'处理未完成，请查看原页后重试'
   if(row.state!=='verified')update(row,'waiting',signal.aborted?'已暂停，原页保留':reason)
   attempt.fault='operation:'+error?.name+':'+error?.message
  }finally{
   release?.()
   const page=library.pages.get(row.doi)
   if(page){
    page.protected=signal.aborted||row.state==='verify'||attempt.fault==='manual_save'
    page.releasable=!page.protected
   }
  }
  if(!signal.aborted)record(row,attempt,policy)
 }
 function pump(){
  while(!signal.aborted&&active.size<tabs&&queue.length){
   const row=queue.shift()
   pending.delete(row)
   if(!row.doi||row.state==='verified')continue
   active.add(row)
   process(row).finally(()=>{
    active.delete(row)
    pump()
   })
  }
  if(!active.size){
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
 return {add,done,pending,active,seen,prioritize}
}
export function runBatch(rows,signal,library,verify,update,options={}){
 const session=createBatch(signal,library,verify,update,options)
 session.add(rows)
 return session.done
}
