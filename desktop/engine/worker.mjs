import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import {fileURLToPath} from 'node:url'
import {readInput,enrich} from './import.mjs'
import {keepVerificationPages} from './verification.mjs'
import {verify} from './verify.mjs'
import {Profile,install,registered} from './profile.mjs'
import {Browser,home,library} from './bridge.mjs'
import {browserQueue} from './vendor/scripts/browser-queue.mjs'
import {history} from './vendor/scripts/route-history.mjs'
import {schedule,pool} from './vendor/scripts/scheduler.mjs'

const notify=value=>process.stdout.write(JSON.stringify(value)+'\n')
const legacy=new Browser(notify)
const profile=new Profile(notify)
let browser=profile
let abort=null
const root=path.join(home,'recent.json')
const data=x=>JSON.stringify(x,null,2)+'\n'
function recent(){
 try{return JSON.parse(fs.readFileSync(root,'utf8')).filter(x=>fs.existsSync(path.join(x.folder,'results.json'))).slice(0,40)}
 catch{return []}
}
function saveRecent(item){
 const temp=root+'.'+process.pid
 fs.mkdirSync(home,{recursive:true,mode:0o700})
 fs.writeFileSync(temp,data([item,...recent().filter(x=>x.folder!==item.folder)].slice(0,40)),{mode:0o600})
 fs.renameSync(temp,root)
}
function folderName(){
 const d=new Date()
 return 'TLD '+new Date(+d-d.getTimezoneOffset()*60000).toISOString().slice(0,19).replace('T',' ').replaceAll(':','.')
}
function filename(j){
 const base=(j.title||j.doi).normalize('NFC').replace(/[/\\:\x00-\x1f?*"<>|]/g,' ').replace(/\s+/g,' ').trim()
 return j.id+' '+Array.from(base).slice(0,45).join('')+'.pdf'
}
function trimJob(j){
 const {options,tab,verified,...paper}=j
 return {...paper,attempts:j.attempts?.map(({tab,...a})=>a)}
}
export function finish(rows,folder){
 const jobs=rows.map(trimJob)
 const retry=jobs.filter(j=>j.status==='unresolved'||j.status==='missing_doi')
 fs.writeFileSync(path.join(folder,'results.json'),data(jobs),{flag:'wx',mode:0o600})
 if(retry.length)fs.writeFileSync(path.join(folder,'retry.json'),data(retry),{flag:'wx',mode:0o600})
 const fields=['id','title','doi','status','failure_reason','source_database','path','pages','identity','sha256','spent']
 const safe=v=>String(v??'').replace(/[\t\r\n]+/g,' ').replace(/^([=+\-@])/,"'$1")
 fs.writeFileSync(path.join(folder,'download-log.tsv'),'\ufeff'+[fields.join('\t'),...jobs.map(j=>fields.map(k=>safe(j[k])).join('\t'))].join('\n')+'\n',{flag:'wx',mode:0o600})
 return jobs
}
export async function run(cmd,b,signal,send=notify,makeIO=browserQueue){
 const {papers}=readInput({text:JSON.stringify(cmd.papers)})
 const ready=papers.filter(j=>j.doi)
 if(!ready.length)throw Error('请至少提供一个有效 DOI。')
 if(!path.isAbsolute(cmd.output)||!fs.statSync(cmd.output).isDirectory())throw Error('请重新选择保存位置。')
 await b.open()
 const folder=fs.mkdtempSync(path.join(cmd.output,folderName()+' '))
 send({type:'begin',papers,folder})
 const halted=()=>signal.aborted||!b.active
 const reject=(j,why)=>{j.status='unresolved';j.failure_reason=why;send({type:'row',paper:j})}
 const missing=ready.filter(j=>!j.title)
 await pool(missing,2,async j=>{
  if(halted())return reject(j,'cancelled')
  send({type:'progress',id:j.id,status:'metadata'})
  try{await enrich(j,signal);send({type:'row',paper:j})}
  catch{reject(j,halted()?'cancelled':'metadata_missing')}
 })
 const todo=ready.filter(j=>j.status==='pending')
 for(const j of todo)j.path=filename(j)
 const stats=history(path.join(home,'routes.json'))
 const report=e=>{
  if(e.event==='attention'){b.attention=e.tab;send({type:'attention',id:e.id,db:e.db,reason:'login_or_verification'})}
  if(e.event==='saved')send({type:'progress',id:e.id,db:e.db,status:'success'})
 }
 const io=keepVerificationPages(makeIO({out:folder,proxy:b,stats,report}),b)
 for(const [method,status] of [['resolve','resolving'],['prepare','opening'],['acquire','downloading']]){
  const fn=io[method]
  io[method]=async(j,...args)=>{
   if(halted())throw Error('cancelled')
   send({type:'progress',id:j.id,status,db:method==='resolve'?'Alma':args[0]?.db})
   return fn(j,...args)
  }
 }
 const results=await schedule(todo,io,{parallel:Math.max(1,Math.min(10,Number(cmd.parallel)||4))})
 for(const j of results){
  const reason=j.attempts.at(-1)?.reason
  if(j.status==='unresolved' && j.attempts.length)j.source_database=j.attempts.at(-1).db
  if(j.status==='unresolved'&&j.failure_reason==='awaiting_user'&&['institution_login','publisher_login','publisher_verification','manual_check','manual_pdf','inline_pdf'].includes(reason))j.failure_reason=reason
  if(j.status==='unresolved'&&halted())j.failure_reason=b.active?'cancelled':'chrome_closed'
  else if(j.status==='unresolved'&&j.failure_reason==='routes_exhausted')j.failure_reason=j.attempts.at(-1)?.reason||j.failure_reason
 }
 try{if(makeIO===browserQueue)stats.record(results)}catch{}
 const byId=new Map(results.map(j=>[j.id,j]))
 const rows=finish(papers.map(j=>byId.get(j.id)||j),folder)
 try{fs.rmdirSync(path.join(folder,'.transfers'))}catch{}
 const item={folder,stamp:Date.now(),count:rows.length,success:rows.filter(x=>x.status==='success').length}
 if(makeIO===browserQueue)try{saveRecent(item)}catch{}
 send({type:'done',papers:rows,folder,history:recent(),gates:activeDOIs(b)})
 return rows
}
function activeDOIs(b){
 return Array.from(b.gates?.values()||[],g=>g.doi)
}
// Record a separate, local follow-up task. Do not rewrite a previous manifest.
export async function importPDF({folder,id,file},b=browser){
 const item=recent().find(x=>x.folder===folder)
 if(!item)throw Error('请先打开原任务。')
 const prior=JSON.parse(fs.readFileSync(path.join(folder,'results.json'),'utf8'))
 const rows=prior.filter(j=>j.status==='unresolved'||j.status==='missing_doi')
 const i=rows.findIndex(j=>j.id===id && j.doi && j.title)
 if(i<0)throw Error('请先核对未完成项的题名和 DOI。')
 const j=rows[i]
 const st=fs.lstatSync(file)
 if(!st.isFile()||st.size<5||st.size>300000000||path.extname(file).toLowerCase()!=='.pdf')throw Error('请选择小于 300 MB 的本地 PDF 文件。')
 const out=fs.mkdtempSync(path.join(path.dirname(folder),folderName()+' '))
 const dest=path.join(out,filename(j))
 try{
  fs.copyFileSync(file,dest,fs.constants.COPYFILE_EXCL)
  const v=await verify(j,dest)
  if(!v.identity)throw Error('文件未通过题名和 DOI 核对。原文件和原任务均已保留。')
  rows[i]={...j,...v,status:'success',failure_reason:'',path:path.basename(dest),
   action:'local_pdf',trigger:'manual',source_database:'local',
   attempts:[...(j.attempts||[]),{db:'local',reason:'verified'}]}
  finish(rows,out)
 }catch(e){
  fs.rmSync(out,{recursive:true,force:true})
  throw e
 }
 for(const [db,g] of b.gates)if(g.doi===j.doi.toLowerCase()){
  if(b.attention===g.tab)b.attention=null
  b.gates.delete(db)
 }
 saveRecent({folder:out,stamp:Date.now(),count:rows.length,success:1})
 return {type:'loaded',papers:rows,folder:out,history:recent(),gates:activeDOIs(b)}
}
async function handle(cmd){
 try{
  if(cmd.command==='stop'){
   if(abort){
    browser.stopping=true;abort.abort()
    if(browser===profile)for(const tab of profile.tasks)profile.inspect(tab,'stopFile',{}, {},1500).catch(()=>{})
   }
   return
  }
  if(cmd.command==='register'&&!abort){
   const folder=install()
   await profile.listen()
   notify({type:'registered',folder})
   return
  }
  if(cmd.command==='mode'&&!abort){
   browser=cmd.profile===false?legacy:profile
   notify({type:'browser',connected:browser.active,gates:activeDOIs(browser)})
   return
  }
  if(cmd.command==='disconnect'&&!abort){profile.disconnect();return}
  if(['login','vpn','settings'].includes(cmd.command)){
   const url=cmd.command==='vpn'?'https://webvpn.tsinghua.edu.cn/':cmd.command==='settings'?'chrome://settings/content/pdfDocuments':library
   await browser.open(url);notify({type:'browser',connected:true});return
  }
  if(cmd.command==='openPaper'&&!abort&&browser===profile){
   const gate=[...profile.gates.values()].find(g=>g.doi===cmd.doi?.toLowerCase())
   if(!gate||!await profile.tabExists(gate.tab))throw Error('原页已关闭或移出窗口。请重新查询馆藏。')
   const ok=await profile.inspect(gate.tab,'openPaper',{doi:gate.doi,title:cmd.title},{db:gate.route.db},10000).catch(()=>false)
   if(!ok){
    await profile.focus(gate.tab)
    throw Error('未找到匹配的 PDF 链接。请在原页检查机构权限和文章。')
   }
   return
  }
  if(cmd.command==='focus'){
   const tab=cmd.doi?[...browser.gates.values()].find(g=>g.doi===cmd.doi.toLowerCase())?.tab:browser.attention
   if(!tab||!await browser.tabExists(tab))throw Error('原验证页已关闭，请重新选择未完成项。')
   await browser.focus(tab)
   notify({type:'browser',connected:browser.active})
   return
  }
  if(abort)throw Error('任务仍在运行。')
  if(cmd.command==='importPDF'){
   abort=new AbortController()
   try{notify(await importPDF(cmd))}finally{abort=null}
   return
  }
  if(cmd.command==='load'){
   const item=recent().find(x=>x.folder===cmd.folder)
   if(!item)throw Error('找不到本地任务目录。')
   const papers=JSON.parse(fs.readFileSync(path.join(item.folder,'results.json'),'utf8'))
   notify({type:'loaded',folder:item.folder,papers,gates:activeDOIs(browser)});return
  }
  if(cmd.command==='parse'){
   notify({type:'parsed',...readInput(cmd)});return
  }
  if(cmd.command==='run'){
   abort=new AbortController();browser.stopping=false
   profile.locked=true
   try{await run(cmd,browser,abort.signal)}finally{abort=null;browser.stopping=false;profile.locked=false}
  }
 }catch(e){
  const msg=String(e.message)
  notify({type:'error',command:cmd.command,message:/[\u3400-\u9fff]/.test(msg)&&msg.length<100&&!msg.includes('/')?msg:
   cmd.command==='register'?'未能注册扩展，请检查应用位置和文件权限。':
   cmd.command==='parse'?'无法读取清单，请检查格式、标题行或编码。':
   cmd.command==='load'?'无法读取历史任务。':
   cmd.command==='importPDF'?'无法核验文件，请检查文件是否可读取。':
   e.code==='chrome_missing'?'没有找到 Google Chrome，请安装到应用程序文件夹。':
   /chrome|browser|pipe/i.test(msg)?'未能连接专用 Chrome 窗口，请关闭此前的文献专用窗口后重试。':
   '任务无法完成。请检查专用浏览器和输出目录的写入权限。'})
 }
}
if(process.argv[1] && fs.realpathSync(process.argv[1])===fs.realpathSync(fileURLToPath(import.meta.url))){
 const input=readline.createInterface({input:process.stdin})
 input.on('line',line=>{try{handle(JSON.parse(line))}catch{notify({type:'error',message:'无法解析指令。'})}})
 input.on('close',()=>{abort?.abort();profile.shutdown();process.exit(0)})
 let installed=registered()
 if(installed)try{await profile.listen()}catch{installed=false}
 notify({type:'ready',history:recent(),installed})
}
