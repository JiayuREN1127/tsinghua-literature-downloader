import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {home,library} from './bridge.mjs'

const resources=fileURLToPath(new URL('../',import.meta.url))
const bundle=path.join(resources,'ChromeExtension')
export const hostName='io.github.jiayuren1127.tld'
export const origin='chrome-extension://jopipfkbdfmhnhnebldlhpfddhgoifhn/'
const file=path.join(os.homedir(),'Library/Application Support/Google/Chrome/NativeMessagingHosts',hostName+'.json')
const host=path.join(resources,'ChromeHost')
const privateDir=path.join(home,'Native')
export const socket=path.join(privateDir,'chrome.sock')
const config=()=>JSON.parse(fs.readFileSync(path.join(bundle,'manifest.json'),'utf8'))
const target=()=>path.join(home,'Chrome Extension '+config().version)
const read=()=>JSON.parse(fs.readFileSync(file,'utf8'))
export function registered(){
 try{return read().path===host && read().allowed_origins?.join()===origin && fs.existsSync(path.join(target(),'manifest.json'))}
 catch{return false}
}
export function install(){
 const hash=createHash('sha256').update(Buffer.from(config().key,'base64')).digest('hex').slice(0,32)
 const id=hash.replace(/./g,v=>String.fromCharCode(97+parseInt(v,16)))
 if(origin!=='chrome-extension://'+id+'/')throw Error('扩展标识不匹配。')
 fs.accessSync(host,fs.constants.X_OK)
 const folder=target()
 fs.mkdirSync(home,{recursive:true,mode:0o700})
 if(fs.existsSync(folder)){
  const stat=fs.lstatSync(folder)
  if(!stat.isDirectory()||fs.readdirSync(folder).some(f=>!['.DS_Store','_metadata'].includes(f)&&!fs.existsSync(path.join(bundle,f))))throw Error('扩展目录有其他文件，请核对后再安装。')
  for(const name of fs.readdirSync(bundle)){
   const f=path.join(folder,name)
   if(!fs.lstatSync(f).isFile()||!fs.readFileSync(f).equals(fs.readFileSync(path.join(bundle,name))))throw Error('已安装目录中的扩展文件不同，请先核对。')
  }
 }else fs.cpSync(bundle,folder,{recursive:true,errorOnExist:true,force:false})
 fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
 if(fs.existsSync(file)){
  const old=read()
  if(old.name!==hostName||old.allowed_origins?.join()!==origin||!fs.lstatSync(file).isFile())
   throw Error('已有不同的本机通信配置，请核对后再安装。')
 }
 const temp=file+'.'+process.pid
 fs.writeFileSync(temp,JSON.stringify({name:hostName,description:'TLD for macOS',path:host,type:'stdio',allowed_origins:[origin]},null,2)+'\n',{flag:'wx',mode:0o600})
 fs.renameSync(temp,file)
 return folder
}
export function frame(obj){
 const data=Buffer.from(JSON.stringify(obj))
 if(data.length>1000000)throw Error('message_too_large')
 const size=Buffer.alloc(4);size.writeUInt32LE(data.length)
 return Buffer.concat([size,data])
}
const fail=code=>Object.assign(Error(code),{code})
// Native messaging may report only a generated leaf name, never a local path.
export function readNewPDF(name,started){
 if(!/^TLD-[A-Za-z0-9_.-]{1,74}-[a-f0-9]{8}-[a-f0-9]{3}\.pdf$/.test(name))throw fail('invalid_pdf')
 const dir=path.join(os.homedir(),'Downloads','TLD')
 if(fs.realpathSync(dir)!==path.join(fs.realpathSync(os.homedir()),'Downloads','TLD'))throw fail('invalid_pdf')
 const fd=fs.openSync(path.join(dir,name),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK)
 try{
  const stat=fs.fstatSync(fd)
  if(!stat.isFile()||stat.uid!==process.getuid()||stat.nlink!==1||stat.size<5||stat.size>300000000||stat.mtimeMs<started-1000)throw fail('invalid_pdf')
  const bytes=fs.readFileSync(fd)
  if(stat.size!==bytes.length||bytes.subarray(0,5).toString()!=='%PDF-')throw fail('invalid_pdf')
  return bytes
 }finally{fs.closeSync(fd)}
}
export class Profile {
 constructor(notify){
  this.notify=notify;this.tasks=new Set();this.pending=new Map();this.gates=new Map();this.id=0
 }
 get active(){return !!this.peer&&!this.peer.destroyed}
 async listen(){
  if(this.server?.listening)return
  fs.mkdirSync(privateDir,{recursive:true,mode:0o700})
  const st=fs.lstatSync(privateDir)
  if(!st.isDirectory()||st.uid!==process.getuid()||(st.mode&0o077)||Buffer.byteLength(socket)>102)throw Error('请检查本机通信目录的路径和权限。')
  if(fs.existsSync(socket)){
   const stat=fs.lstatSync(socket)
   if(!stat.isSocket()||stat.uid!==process.getuid())throw Error('本机通信文件异常。')
   const busy=await new Promise(resolve=>{
    const c=net.createConnection(socket)
    c.once('connect',()=>{c.destroy();resolve(true)})
    c.once('error',e=>resolve(!['ECONNREFUSED','ENOENT'].includes(e.code)))
   })
   if(busy)throw Error('已有下载器实例正在连接 Chrome。')
   fs.rmSync(socket,{force:true})
  }
  this.server=net.createServer(c=>this.accept(c))
  await new Promise((resolve,reject)=>this.server.once('error',reject).listen(socket,resolve))
  this.server.unref()
 }
 accept(c){
  let buf=Buffer.alloc(0)
  const timer=setTimeout(()=>c.destroy(),5000)
  c.on('error',()=>c.destroy())
  c.on('close',()=>{
   clearTimeout(timer)
   if(c!==this.peer)return
   this.peer=null
   for(const p of this.pending.values())p.reject(fail('chrome_closed'))
   this.pending.clear();this.tasks.clear();this.gates.clear();this.attention=null
   this.notify({type:'profile',connected:false})
  })
  c.on('data',chunk=>{
   buf=Buffer.concat([buf,chunk])
   try{
    while(buf.length>=4){
     const n=buf.readUInt32LE(0)
     if(!n||n>1000000)return c.destroy()
     if(buf.length<4+n)return
     const msg=JSON.parse(buf.subarray(4,n+4));buf=buf.subarray(n+4)
     if(c!==this.peer){
      if(msg.hello!==origin||msg.version!==config().version)return c.end(frame({error:'version'}))
      if(this.peer||this.locked)return c.end(frame({error:'busy'}))
      this.peer=c;clearTimeout(timer)
      c.write(frame({ready:true}))
      this.notify({type:'profile',connected:true})
      continue
     }
     const p=this.pending.get(msg.id)
     if(!p)continue
     this.pending.delete(msg.id)
     if(msg.error)p.reject(fail(['not_owned','invalid_target','chrome_closed'].includes(msg.error)?msg.error:'page_unavailable'))
     else p.resolve(msg.value)
    }
   }catch{c.destroy()}
  })
 }
 disconnect(){this.peer?.destroy()}
 shutdown(){this.disconnect();this.server?.close()}
 async call(op,data={},ms=6000){
  if(!this.active)throw Error('请在所用的 Chrome 个人资料中点击清华文献下载器扩展。')
  const id=++this.id
  const packet=frame({id,op,...data})
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{this.pending.delete(id);reject(fail('chrome_timeout'))},ms)
   const finish=f=>v=>{clearTimeout(timer);f(v)}
   this.pending.set(id,{resolve:finish(resolve),reject:finish(reject)})
   this.peer.write(packet)
  })
 }
 async open(url){
  const page=!url?'window':url===library?'library':url==='https://webvpn.tsinghua.edu.cn/'?'vpn':null
  if(!page)throw fail('invalid_target')
  await this.call('open',{page},10000)
 }
 async create(url){
  const t=await this.call('create',{url},10000)
  if(!Number.isInteger(t)||t<=0)throw fail('invalid_target')
  this.tasks.add(t);return t
 }
 async close(t){
  if(!this.tasks.delete(t))return
  await this.call('close',{tab:t})
 }
 async tabExists(t){return this.active&&this.tasks.has(t)&&await this.call('exists',{tab:t})}
 async focus(t){if(!this.tasks.has(t))throw fail('not_owned');await this.call('focus',{tab:t})}
 async inspect(tab,op,j={},extra={},ms=4000){
  if(!this.tasks.has(tab))throw fail('not_owned')
  try{return await this.call(op,{tab,doi:j.doi,title:j.title,pii:j.pii,...extra},ms)}
  catch(e){
   // Contexts are transient during an institution redirect.
   if(e.code==='page_unavailable'||e.code==='chrome_timeout')throw Error('page_unavailable')
   throw e
  }
 }
 async pdf(tab,j,r,left){
  const monitor=['wiley','sciencedirect'].includes(r.db)||r.db==='nature'&&/^10\.1038\/d41586-\d{3}-\d{5}-[a-z0-9]$/i.test(j.doi)
  const manual=()=>Object.assign(fail('manual_pdf'),{human:true,tab})
  try{
   if(monitor){
    const started=Date.now()
    const ms=Math.min(68000,left()-1500)
    if(ms<400)throw manual()
    const result=await this.inspect(tab,'autoFile',j,{db:r.db,ms},ms+1400)
    if(this.stopping)throw fail('cancelled')
    if(result?.status==='complete')return readNewPDF(result.name,started)
    if(result?.status!=='disabled')throw manual()
   }
   const size=await this.inspect(tab,'pdf',j,{db:r.db},Math.min(30000,left()))
   if(!Number.isSafeInteger(size)||size<5||size>300000000)throw manual()
   const bytes=Buffer.alloc(size)
   for(let i=0;i<size;i+=393216){
    const chunk=await this.inspect(tab,'chunk',{}, {offset:i},Math.min(6000,left()))
    const data=Buffer.from(chunk,'base64')
    if(data.length!==Math.min(393216,size-i))throw manual()
    data.copy(bytes,i)
   }
   if(bytes.subarray(0,4).toString()!=='%PDF')throw manual()
   return bytes
  }catch(e){
   if(['cancelled','chrome_closed','not_owned'].includes(e.code))throw e
   throw manual()
  }finally{
   if(monitor)await this.inspect(tab,'stopFile',{}, {},1500).catch(()=>{})
   await this.inspect(tab,'clear',{}, {},1500).catch(()=>{})
  }
 }
}
