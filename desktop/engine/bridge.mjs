// Only the browser process launched for this app is connected. No HTTP server.
import {spawn} from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import {StringDecoder} from 'node:string_decoder'
import {setTimeout as delay} from 'node:timers/promises'
export const home=path.join(os.homedir(),'Library/Application Support/TLD')
export const library='https://tsinghua-primo.hosted.exlibrisgroup.com.cn/primo-explore/search?vid=86THU&lang=zh_CN'
export const sleep=ms=>delay(ms)
export const DEFAULT_PROXY=null
const failure=code=>Object.assign(Error(code),{code})
export class Browser{
 constructor(notify){this.notify=notify;this.child=null;this.tasks=new Set();this.gates=new Map();this.sessions=new Map();this.pending=new Map();this.id=0}
 get active(){return !!this.child}
 async open(page) {
  if(!this.active){
   const binary=['/Applications',path.join(os.homedir(),'Applications')].map(p=>path.join(p,'Google Chrome.app/Contents/MacOS/Google Chrome')).find(p=>fs.existsSync(p))
   if(!binary) throw failure('chrome_missing')
   fs.mkdirSync(home,{recursive:true,mode:0o700})
   const proc=spawn(binary,['--user-data-dir='+path.join(home,'Browser'),'--remote-debugging-pipe',
    '--no-first-run','--no-default-browser-check','--disable-sync','about:blank'],
    {stdio:['ignore','ignore','ignore','pipe','pipe']})
   this.child=proc
   const decoder=new StringDecoder('utf8');let rest=''
   const disconnect=()=>{
    if(this.child!==proc)return
    this.child=null
    for(const task of this.pending.values())task.reject(failure('chrome_closed'))
    this.pending.clear();this.sessions.clear();this.tasks.clear();this.gates.clear();this.attention=null;this.watch=null
    this.notify({type:'browser',connected:false})
   }
   proc.on('exit',disconnect);proc.on('error',disconnect)
   proc.stdio[3].on('error',disconnect)
   proc.stdio[4].on('error',disconnect)
   proc.stdio[4].on('data',chunk=>{
    if(this.child!==proc)return
    rest+=decoder.write(chunk)
    let pos
    while((pos=rest.indexOf('\0'))>=0){
     const packet=rest.slice(0,pos);rest=rest.slice(pos+1)
     if(packet)try{this.receive(JSON.parse(packet))}catch{}
    }
   })
   await this.send('Browser.getVersion',{},null,18000)
   this.notify({type:'browser',connected:true})
  }
  if(page){
   const {targetId}=await this.send('Target.createTarget',{url:page,background:false})
   await this.send('Target.activateTarget',{targetId})
  }
 }
 receive(x){
  if(x.id && this.pending.has(x.id)){
   const call=this.pending.get(x.id)
   this.pending.delete(x.id)
   if(x.error)call.reject(Error('browser_action_failed'))
   else call.resolve(x.result)
   return
  }
  const w=this.watch, p=x.params
  if(!w||!p)return
  if(x.method==='Browser.downloadWillBegin' && p.frameId===w.frame){
   if(w.guid && p.guid!==w.guid)w.state='ambiguous'
   else { w.guid=p.guid;w.state='inProgress' }
  }else if(x.method==='Browser.downloadProgress' && w.guid===p.guid&&w.state!=='ambiguous')w.state=p.state
 }
 send(method,params={},sessionId=null,ms=10000){
  if(!this.child)return Promise.reject(failure('chrome_closed'))
  const id=++this.id
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('chrome_timeout'))},ms)
   const finish=f=>v=>{clearTimeout(timer);f(v)}
   this.pending.set(id,{resolve:finish(resolve),reject:finish(reject)})
   this.child.stdio[3].write(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})})+'\0')
  })
 }
 async create(url){
  if(!/^https:\/\//.test(url)&&url!=='about:blank')throw failure('invalid_target')
  const {targetId}=await this.send('Target.createTarget',{url,background:true})
  this.tasks.add(targetId)
  return targetId
 }
 async close(tab){
  if(!this.tasks.has(tab))return
  try{await this.send('Target.closeTarget',{targetId:tab},null,3000)}
  finally{this.tasks.delete(tab);this.sessions.delete(tab)}
 }
 async session(tab){
  if(!this.tasks.has(tab))throw failure('not_owned')
  if(!this.sessions.has(tab)){
   const x=await this.send('Target.attachToTarget',{targetId:tab,flatten:true})
   this.sessions.set(tab,x.sessionId)
  }
  return this.sessions.get(tab)
 }
 async evaluate(tab,expression,ms=6000){
  const session=await this.session(tab)
  const v=await this.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true},session,ms)
  if(v.exceptionDetails)throw Error('page_unavailable')
  return v.result?.value
 }
 async tabExists(tab){
  if(!this.tasks.has(tab)||!this.active)return false
  try{await this.send('Target.getTargetInfo',{targetId:tab},null,3000);return true}
  catch(e){
   if(e.message!=='browser_action_failed')throw e
   this.tasks.delete(tab);this.sessions.delete(tab)
   return false
  }
 }
 async focus(tab){
  if(!this.tasks.has(tab))throw failure('not_owned')
  await this.send('Target.activateTarget',{targetId:tab})
 }
 async monitor(tab,dir){
  const sid=await this.session(tab)
  await this.send('Page.enable',{},sid)
  const tree=await this.send('Page.getFrameTree',{},sid)
  await this.send('Browser.setDownloadBehavior',{behavior:'allowAndName',downloadPath:dir,eventsEnabled:true})
  this.watch={frame:tree.frameTree.frame.id,tab}
  return sid
 }
 async reset(){
  this.watch=null
  if(this.active)await this.send('Browser.setDownloadBehavior',{behavior:'default',eventsEnabled:false}).catch(()=>{})
 }
}
export async function proxyPost(b,endpoint,url){
 if(endpoint!='/new?wait=0')throw failure('unsupported_action')
 return {targetId:await b.create(url)}
}
export async function proxyGet(b,endpoint,{target}){
 if(endpoint!='/close')throw failure('unsupported_action')
 return b.close(target)
}
export async function proxyEval(b,tab,js,ms){return {value:await b.evaluate(tab,js,ms)}}
