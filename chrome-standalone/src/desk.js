import {readInput} from './records.js'
import {Automatic} from './automatic.js'
import {Library} from './library.js'
import {checkPDF,filename,save,csvReport} from './files.js'

const $=id=>document.getElementById(id)
const stateNames={pending:'未开始',busy:'进行中',waiting:'需检查',verify:'需登录或验证',manual:'待核验文件',verified:'已核验'}
const key='tld.queue.1'
const size=20
let rows=[],page=0,running=false,controller,chosen,clock
function message(text){
 $('message').textContent=text
 clearTimeout(clock)
 if(text)clock=setTimeout(()=>$('message').textContent='',8500)
}
function persist(){
 try{localStorage.setItem(key,JSON.stringify(rows))}
 catch{message('本地存储空间不足，请导出记录后再关闭此页。')}
}
function node(tag,cls,text){
 const el=document.createElement(tag)
 el.className=cls
 if(text)el.textContent=text
 return el
}
function button(title,action,disabled=false){
 const b=node('button','',title)
 b.disabled=disabled;b.onclick=()=>Promise.resolve().then(action).catch(()=>message('操作未完成，请检查原页或本地文件。'))
 return b
}
function filtered(){
 const state=$('filter').value
 const words=$('search').value.toLowerCase().trim().split(/[,，\s]+/).filter(Boolean)
 return rows.filter(r=>(!state||state===r.state)&&(!words.length||words.some(w=>[r.id,r.title,r.doi,r.journal].join(' ').toLowerCase().includes(w))))
}
const canRun=r=>r.state!=='verified'&&!!r.doi
function toolbar(visible){
 automatic.setBusy(running)
 const selected=rows.filter(r=>r.checked&&canRun(r)).length
 const selectable=visible.filter(canRun)
 const n=selectable.filter(r=>r.checked).length
 $('selectAll').checked=n>0&&n===selectable.length
 $('selectAll').indeterminate=n>0&&n<selectable.length
 $('selectAll').disabled=running||!selectable.length
 $('start').textContent='下载所选 ('+selected+')'
 $('start').disabled=!selected||running
 $('start').hidden=running
 $('stop').hidden=!running
 $('stop').disabled=!controller||controller.signal.aborted
 $('clear').disabled=running
 $('reset').disabled=running||selected===0
 const count=s=>rows.filter(r=>r.state===s).length
 $('summary').textContent='共 '+rows.length+' 篇　已核验 '+count('verified')+'　需登录或验证 '+count('verify')+'　待核验文件 '+count('manual')+'　需检查 '+count('waiting')
}
function render(){
 $('entry').hidden=rows.length>0
 $('queue').hidden=!rows.length
 const list=filtered()
 toolbar(list)
 page=Math.max(0,Math.min(page,Math.ceil(list.length/size)-1))
 const first=page*size
 $('range').textContent=list.length?'第 '+(first+1)+' 至 '+Math.min(first+size,list.length)+' 条，共 '+list.length+' 条':'无匹配结果'
 $('next').disabled=first+size>=list.length
 $('prev').disabled=page===0
 $('rows').replaceChildren()
 if(!list.length)$('rows').append(node('div','empty','没有匹配的文献'))
 for(const r of list.slice(first,first+size)){
  const row=node('div','row')
  const lab=node('label','check id')
  const cb=node('input','');cb.type='checkbox';cb.checked=!!r.checked&&canRun(r)
  cb.disabled=running||!canRun(r)
  cb.onchange=()=>{r.checked=cb.checked;toolbar(list);persist()}
  lab.append(cb,document.createTextNode(r.id))
  const item=node('div','info')
  item.append(node('div','name',r.title||r.doi||'缺少题名'),node('div','sub',[r.journal,r.year,r.doi,r.provider].filter(Boolean).join(' · ')))
  const status=node('div','status')
  status.append(node('span','state '+r.state,stateNames[r.state]),node('div','sub',r.note))
  const actions=node('div','actions')
  if(library.pages.has(r.doi))actions.append(button('原页',async()=>{
   if(!await library.focus(r.doi)){message('原页已关闭或已移出窗口。');render()}
  }))
  if(r.state!=='verified'){
   if(r.doi)actions.append(button(r.state==='pending'?'下载':'继续',()=>start([r]),running))
   if(!r.doi||!r.title)actions.append(button('补题录',()=>edit(r),running))
   if(r.doi&&r.title){
    actions.append(button('核验文件',()=>{chosen={row:r};$('pdf').click()},running))
    if(/^10\.1038\/d41586-\d{3}-\d{5}-[a-z0-9]$/i.test(r.doi))actions.append(button('对照官网',()=>{chosen={row:r,online:true};$('pdf').click()},running))
   }
   drop(row,f=>verifyFile(r,f))
  }else{
   actions.append(button('再次下载',()=>{
    if(running||!confirm('仅重新下载 '+r.id+' 这篇文献？保留之前的文件和核验信息。'))return
    r.previous={sha256:r.sha256,identity:r.identity,pages:r.pages,note:r.note}
    delete r.sha256;delete r.identity;delete r.pages
    r.state='pending';r.note='本次重新下载'
    library.pages.delete(r.doi)
    return start([r])
   },running))
  }
  if(r.previous)status.append(node('div','sub','上次已核验 '+r.previous.pages+' 页'))
  row.append(lab,item,status,actions)
  $('rows').append(row)
 }
}
function update(r,state,note){
 r.state=state;r.note=note
 if(state!=='busy')r.checked=false
 persist();render()
}
const self=await chrome.tabs.getCurrent()
const automatic=new Automatic($('automatic'),message)
const library=new Library(self.windowId,update,chrome,automatic)
function load(text,ext=''){
 if(rows.length||running)return
 try{
  const result=readInput(text,ext)
  rows=result.papers.map(p=>({...p,state:p.doi?'pending':'waiting',note:p.doi?'':'缺少 DOI',checked:result.papers.length===1&&!!p.doi}))
  $('input').value='';page=0
  render();persist()
  if(result.duplicates)message('已合并 '+result.duplicates+' 条重复 DOI。')
 }catch(e){message(e instanceof SyntaxError?'清单格式错误，请检查文件。':e.message)}
}
function edit(r){
 let doi=r.doi
 if(!doi){
  const input=prompt('输入 DOI')
  if(!input)return
  try{doi=readInput(input).papers[0].doi}catch{doi=''}
  if(!doi||rows.some(x=>x!==r&&x.doi.toLowerCase()===doi.toLowerCase()))return message('DOI 无效或已在清单中。')
 }
 const title=prompt('输入文章题名，留空可在打开文章时尝试识别',r.title)
 if(title===null||title.length>2000)return
 r.doi=doi;r.title=title.trim()
 update(r,'pending','')
}
function drop(area,action){
 area.ondragover=e=>{e.preventDefault();area.classList.add('over')}
 area.ondragleave=()=>area.classList.remove('over')
 area.ondrop=e=>{
  e.preventDefault();area.classList.remove('over')
  if(e.dataTransfer.files.length!==1)return message('请每次拖入一个文件。')
  action(e.dataTransfer.files[0])
 }
}
async function readList(f){
 if(!f)return
 if(f.size>16*1024*1024)return message('清单不能超过 16 MB。')
 if(!/\.(csv|tsv|json|ris|bib|txt)$/i.test(f.name))return message('请选择 CSV、TSV、TXT、BibTeX、RIS 或 JSON。')
 try{load(await f.text(),f.name.slice(f.name.lastIndexOf('.')).toLowerCase())}
 catch{message('文件读取失败。')}
}
async function verify(r,bytes,download,signal,auto=false,excerpt){
 update(r,'busy','正在本地核对题名和 DOI')
 let result
 try{result=await checkPDF(r,bytes,excerpt)}
 catch{update(r,'manual','PDF 无法解析或已加密，请核对文件');return}
 signal?.throwIfAborted()
 if(!result.identity){
  if(result.failure_reason==='doi_conflict')return update(r,'manual','PDF 声明的 DOI 与清单冲突，请核对原页')
  if(download)save(new Blob([bytes],{type:'application/pdf'}),'待核验 '+filename(r))
  const note=download?'已请求另存待核验副本。':auto?'文件已保存在 TLD。':''
  update(r,'manual',note+(result.reason||'请核对题名与 DOI'))
  return
 }
 if(download)save(new Blob([bytes],{type:'application/pdf'}),filename(r))
 Object.assign(r,result)
 update(r,'verified',result.pages+' 页 · '+(result.identity==='nature_highlight_text'?(download?'官网正文匹配，已请求保存':auto?'自动保存，官网正文匹配':'本地文件与官网正文匹配'):download?'已请求 Chrome 保存':auto?'自动保存并核验':'本地文件匹配'))
 if(download||auto)await library.release(r.doi)
}
async function verifyFile(r,file,online=false){
 if(!file||running||!rows.includes(r)||r.state==='verified')return
 if(!r.doi||!r.title)return message('先补充题名和 DOI。')
 if(!/\.pdf$/i.test(file.name)||file.size>300000000)return message('请选择小于 300 MB 的 PDF。')
 running=true;controller=new AbortController();render()
 const {signal}=controller
 try{
  const evidence=online?await library.run(r,signal,new Set(),true):null
  signal.throwIfAborted()
  if(online&&!evidence?.excerpt)return
  await verify(r,new Uint8Array(await file.arrayBuffer()),false,signal,false,evidence?.excerpt)
  if(online&&r.state==='verified')await library.release(r.doi)
 }catch{update(r,'manual',signal.aborted?'已暂停，原文件保留':online?'未完成官网比对，请检查原页和所选文件':'读取失败，请重新选择 PDF')}
 finally{running=false;controller=null;render()}
}
async function start(batch){
 if(running||!batch.length)return
 const here=await chrome.tabs.getCurrent()
 if(here.windowId!==library.windowId)return message('文献窗口已改变，请刷新本页后再试。')
 if(running)return
 running=true;controller=new AbortController()
 const {signal}=controller
 const paused=new Set()
 render()
 try{
  for(const row of batch){
   if(signal.aborted)break
   if(!canRun(row))continue
   try{
    const bytes=await library.run(row,signal,paused)
    signal.throwIfAborted()
    if(bytes instanceof Uint8Array)await verify(row,bytes,true,signal)
    else if(bytes?.bytes instanceof Uint8Array)await verify(row,bytes.bytes,true,signal,false,bytes.excerpt)
    else if(bytes?.saved instanceof Uint8Array)await verify(row,bytes.saved,false,signal,true,bytes.excerpt)
    if(row.provider&&row.state!=='verified')paused.add(row.provider)
   }catch{
    update(row,'waiting',signal.aborted?'已暂停，原页保留':'未完成，请检查原页是否已关闭或移出')
    if(row.provider)paused.add(row.provider)
   }
  }
 }finally{
  running=false;controller=null;persist();render()
  if(signal.aborted)message('任务已暂停。勾选文献后可以继续。')
 }
}
$('parse').onclick=()=>load($('input').value)
$('selectFile').onclick=()=>$('listFile').click()
$('listFile').onchange=e=>{readList(e.target.files[0]);e.target.value=''}
$('pdf').onchange=e=>{verifyFile(chosen.row,e.target.files[0],chosen.online);e.target.value=''}
drop($('selectFile'),readList)
for(const id of ['filter','search'])$(id).oninput=()=>{page=0;render()}
$('selectAll').onchange=()=>{for(const r of filtered())r.checked=canRun(r)&&$('selectAll').checked;render();persist()}
$('reset').onclick=()=>{for(const r of rows)r.checked=false;render();persist()}
$('start').onclick=()=>start(rows.filter(r=>r.checked&&canRun(r)))
$('stop').onclick=()=>{controller?.abort();$('stop').disabled=true}
$('prev').onclick=()=>{page--;render();window.scrollTo(0,0)}
$('next').onclick=()=>{page++;render();window.scrollTo(0,0)}
$('export').onclick=()=>save(new Blob([csvReport(rows)],{type:'text/csv;charset=utf-8'}),'TLD-'+new Date().toISOString().replace(/[^\d]/g,'').slice(0,14)+'.csv')
$('help').onclick=()=>$('guide').showModal()
$('dismiss').onclick=()=>$('guide').close()
$('clear').onclick=()=>$('replace').showModal()
$('cancel').onclick=()=>$('replace').close()
$('confirm').onclick=()=>{
 if(running)return
 $('replace').close();localStorage.removeItem(key);library.pages.clear()
 rows=[];chosen=null;page=0;$('search').value='';$('filter').value='';message('');render()
}
try{
 const saved=JSON.parse(localStorage.getItem(key)||'[]')
 if(Array.isArray(saved))rows=saved.map(r=>r.state==='busy'?{...r,state:'waiting',note:'上次任务中断，点击继续'}:r)
}catch{message('未能读取上次记录。')}
render()
