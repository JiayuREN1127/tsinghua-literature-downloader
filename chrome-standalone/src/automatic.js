import {downloadGrant,hasGrant} from './saving.js'
import {watchDownload} from './transfer.js'

// Persist a handle, not the directory contents. Never enumerate the folder.
async function remember(handle){
 const db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('tld-autosave',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('config')
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })
 try{
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('config',handle===undefined?'readonly':'readwrite')
   const store=tx.objectStore('config')
   const req=handle===undefined?store.get('folder'):handle?store.put(handle,'folder'):store.delete('folder')
   tx.oncomplete=()=>resolve(req.result)
   tx.onabort=()=>reject(tx.error)
  })
 }finally{db.close()}
}
export async function loadNewPDF(folder,name){
 if(!folder||folder.name!=='TLD'||!/^TLD-[A-Za-z0-9_.-]{1,74}-[a-f0-9]{8}-[a-f0-9]{3}\.pdf$/.test(name))throw Error('invalid_target')
 if(await folder.queryPermission({mode:'read'})!=='granted')throw Error('no_access')
 const handle=await folder.getFileHandle(name,{create:false})
 const file=await handle.getFile()
 if(!file||file.name!==name||file.size<5||file.size>300000000)throw Error('invalid_pdf')
 const bytes=new Uint8Array(await file.arrayBuffer())
 if(String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')throw Error('invalid_pdf')
 return bytes
}
export class Automatic {
 constructor(root,notify){
  this.notify=notify
  this.label=root.querySelector('#autoState')
  this.grant=root.querySelector('#grant')
  this.pick=root.querySelector('#pick')
  this.off=root.querySelector('#disable')
  this.grant.onclick=async()=>{
   try{
    if(!await chrome.permissions.request(downloadGrant))return notify('未授权下载管理，仍可从原页保存 PDF。')
    await this.refresh()
   }catch{notify('Chrome 未授予下载权限。')}
  }
  this.pick.onclick=async()=>{
   try{
    let h=this.folder
    if(!h||await h.requestPermission({mode:'read'})!=='granted'){
     h=await window.showDirectoryPicker({id:'tld-inbox',mode:'read',startIn:'downloads'})
    }
    if(h.name!=='TLD')return notify('请选择 Chrome 默认下载目录中的 TLD 子文件夹。')
    await remember(h)
    await this.refresh()
   }catch(e){if(e.name!=='AbortError')notify('无法读取此目录。请选择下载目录中的 TLD 子文件夹。')}
  }
  this.off.onclick=async()=>{
   try{await chrome.permissions.remove(downloadGrant);await remember(null);await this.refresh()}
   catch{notify('请在 Chrome 扩展设置中检查权限。')}
  }
  chrome.permissions.onRemoved.addListener(()=>this.refresh())
  this.initial=this.refresh()
 }
 async refresh(){
  this.allowed=await hasGrant()
  this.folder=await remember().catch(()=>null)
  this.ready=this.allowed&&this.folder?.name==='TLD'&&await this.folder.queryPermission({mode:'read'}).catch(()=>false)==='granted'
  this.grant.hidden=!!this.allowed
  this.pick.hidden=!this.allowed||!!this.ready
  this.off.hidden=!this.allowed
  this.label.textContent=this.ready?'已开启自动保存与核验 · 下载目录 / TLD':this.allowed?
    '已开启保存。授权读取下载目录里的 TLD 文件夹后，才能自动核验已保存的文件。':
    '适用于所有支持的平台。仅匹配本次任务的新下载，保存后从 TLD 文件夹读回核验。'
 }
 setBusy(busy){for(const b of [this.pick,this.off,this.grant])b.disabled=busy}
 async capture(job,open,signal,bytes){
  const r=await watchDownload(job,open,{signal,bytes})
  signal.throwIfAborted()
  if(r.status==='complete'){
   if(!this.ready)return {message:'Chrome 已完成下载。请授权 TLD 文件夹或选择文件核验。'}
   try{
    const saved=await loadNewPDF(this.folder,r.name)
    signal.throwIfAborted()
    return {bytes:saved,name:r.name}
   }catch{
    signal.throwIfAborted()
    await this.refresh()
    return {message:'Chrome 已完成下载，但未读到对应 PDF。请检查 TLD 目录和读取权限，或选择文件核验。'}
   }
  }
  const reason={
   no_link:'未找到匹配的 PDF 链接，请检查原页。',interrupted:'Chrome 下载中断，请检查下载记录。',
   not_started:'Chrome 未能开始保存，请检查下载设置。',incomplete:'尚未确认保存完成，请检查下载进度。',
   no_file:'未检测到匹配文件。请检查出版商验证页或预览页。',unavailable:'未取得下载权限，请在原页保存文件。'
  }
  return {message:reason[r.status]||'请检查浏览器下载状态。'}
 }
}
