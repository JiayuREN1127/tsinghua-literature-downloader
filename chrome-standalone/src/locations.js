import {destination} from './saving.js'
import {digest} from './files.js'

// Retain handles in this extension's IndexedDB, never absolute paths or listings.
async function storeSettings(value){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('tld-autosave',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('config')
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('config',value===undefined?'readonly':'readwrite')
   const store=tx.objectStore('config')
   const req=value===undefined?store.get('folder'):value?store.put(value,'folder'):store.delete('folder')
   tx.oncomplete=()=>resolve(req.result)
   tx.onabort=()=>reject(tx.error)
  })
 }finally{db.close()}
}

export async function settings(value){
 const data=await storeSettings(value)
 if(value!==undefined)return
 // 1.2 stored only the read handle for Downloads/TLD.
 if(data?.kind==='directory'&&data.name==='TLD')return {mode:'tld',inbox:data}
 if(!data)return {mode:'browser'}
 if(!['browser','tld','custom'].includes(data.mode)||data.mode==='custom'&&!data.target)throw Error('invalid_settings')
 return data
}

export async function permitted(handle,mode='read'){
 try{return !!handle&&await handle.queryPermission({mode})==='granted'}
 catch{return false}
}

// Reserve a single generated name before transfer. Never enumerate the directory.
const reserved=new WeakMap()
export async function reserveName(folder,base,signal){
 if(!base||!base.endsWith('.pdf')||/^[. ]|[\\/:*?"<>|\u0000-\u001f]/u.test(base))throw Error('invalid_target')
 if(!reserved.has(folder))reserved.set(folder,new Set())
 const names=reserved.get(folder)
 for(let i=1;i<=10000;i++){
  signal.throwIfAborted()
  const name=i===1?base:base.slice(0,-4)+' ('+i+').pdf'
  const key=name.normalize('NFC').toLowerCase()
  if(names.has(key))continue
  names.add(key)
  const release=()=>names.delete(key)
  try{
   await requireVacant(folder,name)
   return {name,release}
  }catch(error){
   release()
   if(error.message!=='name_taken')throw error
  }
 }
 throw Error('name_taken')
}

export async function loadNewPDF(folder,name){
 if(!reserved.get(folder)?.has(name.normalize('NFC').toLowerCase())&&!/^TLD-[A-Za-z0-9_.-]{1,74}-[a-f0-9]{8}-[a-f0-9]{3}\.pdf$/.test(name))throw Error('invalid_target')
 if(!await permitted(folder))throw Error('no_access')
 const handle=await folder.getFileHandle(name,{create:false})
 const file=await handle.getFile()
 if(!file||file.name!==name||file.size<5||file.size>300000000)throw Error('invalid_pdf')
 const bytes=new Uint8Array(await file.arrayBuffer())
 if(String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw Error('invalid_pdf')
 return bytes
}

// Test only this generated filename, without enumerating any directory.
export async function requireVacant(folder,name){
 try{
  await folder.getFileHandle(name,{create:false})
  throw Error('name_taken')
 }catch(e){if(e.name!=='NotFoundError')throw e}
}
export async function writePDF(folder,job,bytes,signal,preferred){
 signal.throwIfAborted()
 if(!await permitted(folder,'readwrite'))throw Error('no_access')
 const lease=preferred?await reserveName(folder,preferred,signal):null
 try{return await writeNewFile(folder,lease?.name||destination(job),bytes,signal)}
 finally{lease?.release()}
}
async function writeNewFile(folder,name,bytes,signal){
 await requireVacant(folder,name)
 signal.throwIfAborted()
 const file=await folder.getFileHandle(name,{create:true})
 if((await file.getFile()).size)throw Error('name_taken')
 const stream=await file.createWritable({mode:'exclusive'})
 try{
  signal.throwIfAborted()
  await stream.write(bytes)
  signal.throwIfAborted()
  await stream.close()
 }catch(e){
  await stream.abort().catch(()=>{})
  throw e
 }
 const saved=await loadNewPDF(folder,name)
 if(saved.length!==bytes.length||await digest(saved)!==await digest(bytes))throw Error('copy_mismatch')
 return {bytes:saved,path:folder.name+'/'+name}
}

// Recheck the exact staging entry before removing it. Compare in bounded
// chunks so a large PDF doesn't require another full in-memory copy.
export async function cleanStaging(folder,name,bytes,signal){
 const entry=await folder.getFileHandle(name,{create:false})
 const file=await entry.getFile()
 if(file.name!==name||file.size!==bytes.length)throw Error('staging_changed')
 const reader=file.stream().getReader()
 let offset=0
 try{
  while(true){
   signal.throwIfAborted()
   const {done,value}=await reader.read()
   if(done)break
   for(let i=0;i<value.length;i++)if(value[i]!==bytes[offset++])throw Error('staging_changed')
  }
 }finally{reader.releaseLock()}
 if(offset!==bytes.length)throw Error('staging_changed')
 signal.throwIfAborted()
 await folder.removeEntry(name)
}
