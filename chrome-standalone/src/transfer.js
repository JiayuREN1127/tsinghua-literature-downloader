import {destination,matchesDownload} from './saving.js'
import {matchesLink} from './publisher.js'

// A local Blob is identified solely by the ID Chrome returns. For browser
// navigations bind a single fresh publisher event before suggesting a name.
export async function watchDownload(job,open,{bytes,signal,name=destination(job),subfolder=false,timeout=68000,api=chrome.downloads}={}){
 if(signal?.aborted)return {status:'stopped'}
 if(!api?.onChanged||!(bytes?api.download:api.onDeterminingFilename))return {status:'unavailable'}
 const output={filename:subfolder?'TLD/'+name:name,conflictAction:'uniquify'}
 const start=Date.now()
 let id=null,url='',done=false,resolve,timer
 const result=new Promise(r=>{resolve=r})
 // A very small PDF may finish before the download promise delivers its ID.
 // Keep only transient terminal statuses, never paths, URLs or history.
 const early=new Map()
 function finish(status){
  if(done)return
  done=true
  resolve(status==='complete'?{status,name,path:output.filename}:{status})
 }
 const stop=()=>finish('stopped')
 function suggestName(item,suggest){
  if(done||id!==null||!(job.link?matchesLink(item,job,start):matchesDownload(item,job,start))){
   suggest();return
  }
  id=item.id
  suggest(output)
 }
 function changed(delta){
  if(done||delta.id!==id&&(!bytes||id!==null))return
  const state=delta.state?.current
  const status=delta.error?.current||state==='interrupted'?'interrupted':state==='complete'?'complete':null
  if(!status)return
  if(delta.id===id)finish(status)
  else if(early.size<64)early.set(delta.id,status)
 }
 try{
  api.onChanged.addListener(changed)
  if(!bytes)api.onDeterminingFilename.addListener(suggestName)
  signal?.addEventListener('abort',stop,{once:true})
  timer=setTimeout(()=>finish(id===null&&!bytes?'no_file':'incomplete'),timeout)
  if(bytes){
   url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}))
   Promise.resolve(api.download({...output,url,saveAs:false})).then(value=>{
    if(done)return
    if(!Number.isSafeInteger(value)||value<0)return finish('not_started')
    id=value
    if(early.has(id))finish(early.get(id))
    early.clear()
   }).catch(()=>finish('not_started'))
  }else{
   Promise.resolve().then(()=>!done&&open()).then(ok=>{
    if(!ok&&id===null)finish('no_link')
   },()=>{if(id===null)finish('no_link')})
  }
  return await result
 }catch{return {status:'unavailable'}}
 finally{
  clearTimeout(timer)
  signal?.removeEventListener('abort',stop)
  api.onChanged.removeListener(changed)
  if(!bytes)api.onDeterminingFilename.removeListener(suggestName)
  if(url)URL.revokeObjectURL(url)
  early.clear()
 }
}
