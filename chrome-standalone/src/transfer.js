import {destination,matchesDownload} from './saving.js'
import {matchesLink} from './publisher.js'

// Chrome accepts only one filename listener per extension. Route each
// event once, declining ambiguous matches rather than mixing up files.
const routers=new WeakMap()
function register(api,request){
 let router=routers.get(api)
 if(!router){
  const pending=new Set()
  const dispatch=(item,suggest)=>{
   const matches=[...pending].filter(r=>r.matches(item))
   if(matches.length!==1)return suggest()
   suggest(matches[0].claim(item.id))
  }
  api.onDeterminingFilename.addListener(dispatch)
  router={pending,dispatch}
  routers.set(api,router)
 }
 router.pending.add(request)
 return ()=>{
  router.pending.delete(request)
  if(!router.pending.size){
   api.onDeterminingFilename.removeListener(router.dispatch)
   routers.delete(api)
  }
 }
}

// A local Blob is identified solely by the ID Chrome returns. For browser
// navigations bind a single fresh publisher event before suggesting a name.
export async function watchDownload(job,open,{bytes,signal,name=destination(job),subfolder=false,timeout=68000,checkGate,api=chrome.downloads}={}){
 if(signal?.aborted)return {status:'stopped'}
 if(!api?.onChanged||!(bytes?api.download:api.onDeterminingFilename))return {status:'unavailable'}
 const output={filename:subfolder?'TLD/'+name:name,conflictAction:'uniquify'}
 const start=Date.now()
 let id=null,url='',done=false,resolve,timer,unregister,poll,renamed=false
 const result=new Promise(r=>{resolve=r})
 // A very small PDF may finish before the download promise delivers its ID.
 // Keep only transient terminal statuses, never paths, URLs or history.
 const early=new Map()
 function finish(status){
  if(done)return
  done=true
  if(status==='complete'&&renamed)status='renamed'
  resolve(status==='complete'?{status,name,path:output.filename}:{status})
 }
 const stop=()=>finish('stopped')
 async function probe(){
  if(done||id!==null)return
  try{
   if(await checkGate()&&id===null)return finish('verify')
  }catch{ /* Navigation can briefly make the article inaccessible. */ }
  if(!done&&id===null)poll=setTimeout(probe,900)
 }
 function changed(delta){
  if(done||delta.id!==id&&(!bytes||id!==null))return
  // Never read an older file under the requested name after a rename.
  if(delta.id===id&&/\.pdf$/i.test(delta.filename?.current||'')){
   const actual=delta.filename.current.split(/[\\/]/).at(-1)
   renamed=actual.normalize('NFC')!==name.normalize('NFC')
  }
  const state=delta.state?.current
  const status=delta.error?.current||state==='interrupted'?'interrupted':state==='complete'?'complete':null
  if(!status)return
  if(delta.id===id)finish(status)
  else if(early.size<64)early.set(delta.id,status)
 }
 try{
  api.onChanged.addListener(changed)
  if(!bytes)unregister=register(api,{
   matches:item=>!done&&id===null&&(job.link?matchesLink(item,job,start):matchesDownload(item,job,start)),
   claim:value=>{id=value;return output}
  })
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
    else if(checkGate&&!done&&id===null)poll=setTimeout(probe,900)
   },()=>{if(id===null)finish('no_link')})
  }
  return await result
 }catch{return {status:'unavailable'}}
 finally{
  clearTimeout(timer)
  signal?.removeEventListener('abort',stop)
  api.onChanged.removeListener(changed)
  unregister?.()
  clearTimeout(poll)
  if(url)URL.revokeObjectURL(url)
  early.clear()
 }
}
