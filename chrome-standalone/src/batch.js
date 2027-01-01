// Only a provider reached during this attempt can change the batch policy.
// A row may still have a provider from a previous run or a different holding.
export async function runBatch(rows,signal,library,verify,update){
 const paused=new Map(), lastFault=new Map(), challenges=new Map()
 for(const row of rows){
  if(signal.aborted)break
  if(!row.doi||row.state==='verified')continue
  const attempt={paused}
  try{
   const source=await library.run(row,signal,attempt)
   signal.throwIfAborted()
   if(source)attempt.fault=await verify(row,source,signal)
  }catch(error){
   update(row,'waiting',signal.aborted?'已暂停，原页保留':'未完成，请检查原页是否已关闭或移出')
   attempt.fault='operation:'+error?.name+':'+error?.message
  }
  if(signal.aborted)break
  const {provider,fault}=attempt
  const page=library.pages.get(row.doi)
  if(page&&!paused.has(page.db))page.releasable=row.state!=='verify'&&fault!=='manual_save'
  if(!provider||paused.has(provider))continue
  // Count consecutive papers per actual provider within this batch only.
  if(row.state==='verify'){
   lastFault.delete(provider)
   const ids=challenges.get(provider)||[]
   ids.push(row.id)
   challenges.set(provider,ids)
   if(ids.length===3)paused.set(provider,ids.join('、')+' 连续 3 篇需要登录或验证，本轮暂缓此平台')
   continue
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
}
