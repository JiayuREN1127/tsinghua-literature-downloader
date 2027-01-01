import {downloadGrant,hasGrant,destination} from './saving.js'
import {watchDownload} from './transfer.js'
import {customName} from './naming.js'
import {reserveName,settings,permitted,loadNewPDF,writePDF,requireVacant,cleanStaging} from './locations.js'

const readWrite='readwrite'
export class Automatic {
 constructor(root,notify){
  const get=id=>root.querySelector('#'+id)
  this.label=get('autoState')
  this.path=get('saveLocation')
  this.controls=[...root.querySelectorAll('button,select')]
  this.grant=get('grant')
  this.pick=get('pick')
  this.off=get('disable')
  this.mode=get('locationMode')
  this.choose=get('chooseFolder')
  this.renew=get('renewFolder')
  this.folderInfo=get('folderInfo')
  this.busy=false
  const change=action=>async()=>{
   if(this.busy||this.changing)return
   this.changing=true
   this.setBusy(this.busy)
   try{await action()}
   catch(e){if(e.name!=='AbortError')notify('设置未更改。请检查下载权限和文件夹访问权限。')}
   finally{
    await this.refresh()
    this.changing=false
    this.setBusy(this.busy)
   }
  }
  this.grant.onclick=change(async()=>{
   if(!await chrome.permissions.request(downloadGrant))notify('未授权下载管理，仍可从原页保存 PDF。')
  })
  const choose=async()=>{
   const target=await window.showDirectoryPicker({id:'tld-output',mode:readWrite,startIn:this.target||'downloads'})
   if(!await permitted(target,readWrite))return notify('未取得写入权限，原设置已保留。')
   await settings({mode:'custom',target,inbox:this.config.inbox})
  }
  this.choose.onclick=change(choose)
  this.mode.onchange=change(async()=>{
   const mode=this.mode.value
   if(mode==='custom')return choose()
   await settings({mode,inbox:this.config.inbox,browser:this.config.browser})
  })
  this.renew.onclick=change(async()=>{
   if(await this.target.requestPermission({mode:readWrite})!=='granted')notify('请重新选择可写入的文件夹。')
  })
  this.pick.onclick=change(async()=>{
   const browser=this.config.mode==='browser'
   const mode=this.target?readWrite:'read'
   if(this.target&&this.config.inbox&&!this.readable){
    if(await this.config.inbox.requestPermission({mode})==='granted')return
    return notify('暂存目录未获授权。可切换到 TLD 模式更换核验目录。')
   }
   const h=await window.showDirectoryPicker({id:browser?'tld-browser':'tld-inbox',mode,startIn:'downloads'})
   if(!browser&&h.name!=='TLD')return notify('请选择 Chrome 下载目录中的 TLD 子文件夹。')
   if(!await permitted(h,mode))return notify('文件夹授权未完成。')
   await settings({...this.config,[browser?'browser':'inbox']:h})
  })
  this.off.onclick=change(async()=>{
   await chrome.permissions.remove(downloadGrant)
   await settings(null)
  })
  chrome.permissions.onRemoved.addListener(()=>this.refresh())
  this.initial=this.refresh()
 }
 async refresh(){
  const token=this.token=Symbol()
  const allowed=await hasGrant()
  const config=await settings().catch(()=>null)
  const mode=config?.mode
  const target=config?.target
  const folder=mode==='browser'?config.browser:config?.inbox
  const readable=(mode==='browser'||folder?.name==='TLD')&&await permitted(folder,target?readWrite:'read')
  const writable=target&&await permitted(target,readWrite)
  if(token!==this.token)return
  Object.assign(this,{allowed,config,target,folder,readable,ready:!!(allowed&&(target?writable:readable))})
  this.grant.hidden=!!allowed
  this.off.hidden=!allowed
  this.folderInfo.hidden=!allowed||!config
  this.mode.value=mode||'browser'
  this.choose.textContent=target?'更改文件夹':'选择文件夹'
  this.renew.hidden=!target||!!writable
  this.pick.hidden=!allowed||!config
  this.pick.textContent=target?(readable?'更换暂存目录':'授权暂存目录 TLD'):readable?'更换核验目录':mode==='browser'?'授权读取下载目录':'授权读取 TLD'
  this.path.textContent=!allowed?'浏览器默认下载目录':!config?'设置读取失败':target?target.name:mode==='tld'?'浏览器默认下载目录 / TLD':'浏览器默认下载目录'
  this.label.textContent=!allowed?'启用自动下载后可更改 PDF 保存位置并自动核验。':
    !config?'无法读取下载设置，已暂停自动保存。请刷新页面重试。':
    target&&!writable?'自定义文件夹需要重新授权。授权前不会写入其他位置。':
    target&&!readable?'直接获取的 PDF 可保存。出版商原生下载需授权下载目录下的 TLD 文件夹，转存核对后清理本次暂存文件。':
    target?'原生下载在 TLD 暂存，转存核对后清理本次暂存文件。':
    readable?'已开启自动保存与核验。读回目录为「'+folder.name+'」。':
    mode==='tld'?'可直接保存。授权读取下载目录中的 TLD 文件夹后可自动核验。':
    '可直接保存。自动核验需选择 Chrome 当前下载目录并授权读取。若无法选择，可改用 TLD 子文件夹。'
 }
 setBusy(busy){
  this.busy=busy
  for(const el of this.controls)el.disabled=busy||!!this.changing
 }
 async capture(job,open,signal,bytes,checkGate,row=job){
  const preferred=customName(row,this.naming)
  let lease
  try{
   if(preferred&&!this.target&&this.folder&&this.readable){
    try{lease=await reserveName(this.folder,preferred,signal)}
    catch{
     signal.throwIfAborted()
     return {fault:'naming',message:'无法确认文件名是否可用，请检查文件夹授权。'}
    }
   }
   return await this.transfer(job,open,signal,bytes,checkGate,lease?.name||preferred)
  }finally{lease?.release()}
 }
 async transfer(job,open,signal,bytes,checkGate,preferred){
  signal.throwIfAborted()
  const {target,folder,config}=this
  if(!config||!this.allowed)return {fault:'permission',message:'请检查下载设置和权限。'}
  const name=target||!preferred?destination(job):preferred
  if(target){
   if(!await permitted(target,readWrite)){
    await this.refresh()
    return {fault:'permission',message:'请重新授权自定义下载位置。'}
   }
   if(bytes)return this.write(target,job,bytes,signal,preferred)
   if(folder?.name!=='TLD'||!await permitted(folder,readWrite)){
    await this.refresh()
    return {fault:'permission',message:'此平台需先授权 Chrome 下载目录下的 TLD 暂存文件夹，再点击继续。'}
   }
   try{await requireVacant(folder,name)}
   catch{return {fault:'staging',message:'请检查 TLD 暂存目录是否可用，未覆盖已有文件。'}}
  }
  const r=await watchDownload(job,open,{signal,bytes,checkGate,name,subfolder:config.mode!=='browser'})
  signal.throwIfAborted()
  if(r.status==='complete'){
   if(!folder)return {fault:'permission',message:'Chrome 已完成下载。请授权读取下载位置或选择文件核验。'}
   let saved
   try{saved=await loadNewPDF(folder,r.name)}
   catch{
    signal.throwIfAborted()
    await this.refresh()
    return {fault:'readback',message:'未读到本次 PDF。请检查 Chrome 实际下载位置和目录授权，或选择文件核验。'}
   }
   signal.throwIfAborted()
   if(!target||!preferred&&await target.isSameEntry(folder))return {bytes:saved,path:r.path}
   const copy=await this.write(target,job,saved,signal,preferred)
   if(!copy.bytes)return {fault:copy.fault,message:copy.message+' 原文件保留在 '+r.path}
   // Clean up only this run's generated staging file after verifying the copy.
   try{await cleanStaging(folder,r.name,saved,signal)}catch{
    signal.throwIfAborted()
    copy.warning='暂存文件保留在 '+r.path
   }
   return copy
  }
  const reason={
   renamed:'Chrome 更改了文件名，请选择本次下载的文件核验。',
   no_link:'未找到匹配的 PDF 链接，请检查原页。',interrupted:'Chrome 下载中断，请检查下载记录。',
   not_started:'Chrome 未能开始保存，请检查下载设置。',incomplete:'尚未确认保存完成，请检查下载进度。',
   no_file:'未检测到匹配文件。请检查出版商验证页或预览页。',unavailable:'未取得下载权限，请在原页保存文件。'
  }
  return {fault:r.status==='no_link'?undefined:r.status,message:reason[r.status]||'请检查浏览器下载状态。'}
 }
 async write(target,job,bytes,signal,preferred){
  try{return await writePDF(target,job,bytes,signal,preferred)}
  catch{
   signal.throwIfAborted()
   await this.refresh()
   return {fault:'write',message:'未能写入并核对自定义文件夹中的 PDF，请检查空间和读写权限。'}
  }
 }
}
