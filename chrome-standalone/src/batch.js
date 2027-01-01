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

export async function runBatch(rows,signal,library,verify,update,options={}){
 const tabs=limit(options.tabs),acquire=transfers(limit(options.downloads),signal)
 const policy={paused:new Map(),lastFault:new Map(),challenges:new Map()}
 let next=0
 async function worker(){
  while(!signal.aborted&&next<rows.length){
   const row=rows[next++]
   if(!row.doi||row.state==='verified')continue
   let release
   const attempt={paused:policy.paused,tabs,async beginTransfer(){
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
 }
 await Promise.all(Array.from({length:Math.min(tabs,rows.length)},worker))
}
