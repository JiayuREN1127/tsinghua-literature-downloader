import {concurrency,interval,intervals} from './ebsco.js'
import {labels} from './warmup.js'
import {setupNaming} from './naming.js'
import {createBatch,retryGroup,limit} from './batch.js'
import {readInput} from './records.js'
import {Automatic} from './automatic.js'
import {Library} from './library.js'
import {save,csvReport} from './files.js'
import {receipt} from './receipt.js'

const $=id=>document.getElementById(id)
const stateNames={pending:'未开始',busy:'进行中',waiting:'需检查',verify:'需登录或验证',manual:'待核验文件',verified:'已核验'}
const key='tld.queue.1'
const size=20
const tabLimit=$('tabLimit'),downloadLimit=$('downloadLimit')
const ebscoLimit=$('ebscoLimit'),ebscoInterval=$('ebscoInterval')
const counts=Array.from({length:15},(_,i)=>i+1)
for(const [field,values,parse] of [[tabLimit,counts,limit],[downloadLimit,counts,limit],
 [ebscoLimit,counts.slice(0,5),concurrency],[ebscoInterval,intervals,interval]]){
 const setting='tld.'+field.id
 for(const i of values)field.add(new Option(String(i),String(i)))
 field.value=String(parse())
 try{field.value=String(parse(localStorage.getItem(setting)))}catch{}
 field.onchange=()=>{
  try{localStorage.setItem(setting,field.value)}
  catch{message('当前设置仅本次有效，未能保存到浏览器。')}
 }
}
let rows=[],page=0,running=false,controller,chosen,clock,session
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
 return rows.filter(r=>(!state||state===(session?.pending.has(r)?'queued':session?.active.has(r)?'busy':r.state))&&(!words.length||words.some(w=>[r.id,r.title,r.doi,r.journal].join(' ').toLowerCase().includes(w))))
}
const occupied=r=>session?.active.has(r)||session?.pending.has(r)
const canRun=r=>r.state!=='verified'&&!!r.doi&&!occupied(r)
const locked=()=>running&&(!session||controller.signal.aborted)
function retries(r){
 return retryGroup(r,$('retryScope').value==='all'?rows:filtered()).filter(x=>x===r||!session?.seen.has(x))
}
function toolbar(visible){
 automatic.setBusy(running)
 tabLimit.disabled=downloadLimit.disabled=ebscoLimit.disabled=ebscoInterval.disabled=$('editNaming').disabled=running
 const selected=rows.filter(r=>r.checked&&canRun(r)).length
 const selectable=visible.filter(canRun)
 const n=selectable.filter(r=>r.checked).length
 $('selectAll').checked=n>0&&n===selectable.length
 $('selectAll').indeterminate=n>0&&n<selectable.length
 $('selectAll').disabled=locked()||!selectable.length
 $('retryOptions').hidden=!rows.some(r=>r.state==='waiting'&&r.doi)
 $('start').textContent=(running?'追加所选':'下载所选')+' ('+selected+')'
 $('start').disabled=!selected||locked()
 $('start').hidden=running&&!session
 $('stop').hidden=!running
 $('stop').disabled=!controller||controller.signal.aborted
 $('clear').disabled=running
 $('reset').disabled=locked()||selected===0
 const count=s=>rows.filter(r=>!occupied(r)&&r.state===s).length
 $('summary').textContent='共 '+rows.length+' 篇　排队中 '+(session?.pending.size||0)+'　进行中 '+(session?.active.size??count('busy'))+'　已核验 '+count('verified')+'　需登录或验证 '+count('verify')+'　待核验文件 '+count('manual')+'　需检查 '+count('waiting')
}
let lastBatch
function renderWarmup(){
 const batch=session||lastBatch
 const cards=$('warmGroups')
 cards.replaceChildren()
 if(!batch){
  $('warmSummary').textContent='下载所选文献时，每个平台先核验一篇。需要登录时，其他平台继续。'
  return
 }
 const {warmup,paused,seen}=batch
 const groups=[...warmup.groups.values()]
 const ready=groups.filter(g=>g.phase==='ready'&&!paused.has(g.db)).length
 const unknown=seen.size-warmup.routes.size
 $('warmSummary').textContent=(session?'本轮':'上轮')+'已就绪 '+ready+' / '+groups.length+' 个平台'+
  (unknown?' · '+unknown+' 篇尚未识别平台':'')
 for(const group of groups){
  const {db,sample,phase}=group
  const verified=[...group.rows].filter(r=>r.state==='verified').length
  const card=node('div','platform')
  const top=node('div','bar')
  const login=phase==='login'&&!paused.has(db)&&!!session
  const [text,cls]=paused.has(db)?['本轮暂缓','waiting']:
   phase==='ready'?[verified===group.rows.size?'已完成':'已就绪','verified']:
   login?[warmup.resumed.has(sample)?'请手动继续':'等待登录或验证','verify']:
   !session?['未就绪','waiting']:phase==='testing'?['预热中','busy']:['等待下一篇','busy']
  top.append(node('strong','',labels[db]||db),node('span','state '+cls,text))
  card.append(top,node('div','minor','预热 '+(sample?.id||'待选')+' · 已核验 '+verified+' / '+group.rows.size+' 篇'))
  if(db==='pnas'&&session?.watching.size){
   const ids=[...session.watching.keys()].map(r=>r.id).join('、')
   card.append(node('div','minor',ids+' · 正在检查登录后的全文权限，每篇最多 10 分钟'),
    button('停止自动检查',()=>batch.stopWatching()))
  }
  if(db==='ebsco'&&paused.has(db))card.append(node('div','minor',paused.get(db)))
  if(login){
   const actions=node('div','actions')
   actions.append(button('原页',async()=>{
    if(!await library.focus(sample.doi))message('原页已关闭或移出，点击「已登录，继续」可重新查询馆藏。')
   }),button('已登录，继续',()=>batch.resume(group)),button('暂缓',()=>batch.skip(group)))
   card.append(actions)
  }
  cards.append(card)
 }
}
function render(){
 $('entry').hidden=rows.length>0
 $('queue').hidden=!rows.length
 const list=filtered()
 toolbar(list)
 renderWarmup()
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
  cb.disabled=locked()||!canRun(r)
  cb.onchange=()=>{r.checked=cb.checked;toolbar(list);persist()}
  lab.append(cb,document.createTextNode(r.id))
  const item=node('div','info')
  item.append(node('div','name',r.title||r.doi||'缺少题名'),node('div','sub',[r.journal,r.year,r.doi,r.provider].filter(Boolean).join(' · ')))
  const status=node('div','status')
  const queued=session?.pending.has(r),active=session?.active.has(r)
  const w=session?.warmup
  const group=w?.groups.get(w.routes.get(r))
  const label=session?.watching.has(r)?'等待 PNAS 登录':queued&&group?.phase==='login'?'等待平台登录':queued?'排队中':active?'进行中':stateNames[r.state]
  const note=session?.watching.has(r)?r.note+'。确认全文入口后自动继续一次。':r.note
  status.append(node('span','state '+(queued||active?'busy':r.state),label),node('div','sub',note))
  if(r.saved_file)status.append(node('div','sub saved',r.saved_file))
  const actions=node('div','actions')
  if(library.pages.has(r.doi))actions.append(button('原页',async()=>{
   if(!await library.focus(r.doi)){message('原页已关闭或已移出窗口。');render()}
  }))
  if(r.state!=='verified'){
   if(queued)actions.append(button('排到最前',()=>{session?.prioritize(r);message(r.id+' 将在有空闲名额时优先开始。')},locked()))
   if(r.doi&&!occupied(r)){
    if(r.state==='waiting'){
     const group=retries(r)
     if(group.length>1)actions.append(button('继续 ('+group.length+' 篇)',()=>start(group,true),locked()))
     actions.append(button(group.length>1?'仅重试本篇':'重试本篇',()=>start([r]),locked()))
    }else actions.append(button(r.state==='pending'?'下载':'继续',()=>start([r]),locked()))
   }
   if(!r.doi||!r.title)actions.append(button('补题录',()=>edit(r),running))
   if(r.doi&&r.title){
    actions.append(button('核验文件',()=>{chosen={row:r};$('pdf').click()},running))
    if(/^10\.1038\/d41586-\d{3}-\d{5}-[a-z0-9]$/i.test(r.doi))actions.append(button('对照官网',()=>{chosen={row:r,online:true};$('pdf').click()},running))
   }
   drop(row,f=>verifyFile(r,f))
  }else{
   actions.append(button('再次下载',()=>{
    if(running||!canStart()||!confirm('仅重新下载 '+r.id+' 这篇文献？保留之前的文件和核验信息。'))return
    r.previous={sha256:r.sha256,identity:r.identity,pages:r.pages,note:r.note,saved_file:r.saved_file}
    delete r.saved_file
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
setupNaming(document,automatic,()=>filtered()[0]||rows[0]||{
 id:'P001',author:'张明',year:2026,title:'团队学习与运动表现',journal:'体育科学',doi:'10.1000/example',provider:'wiley'
},message)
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
async function verify(r,source,signal){
 const result=await receipt(r,source,automatic,signal,note=>update(r,'busy',note))
 signal.throwIfAborted()
 if(result.proof)Object.assign(r,result.proof)
 if(result.saved_file)r.saved_file=result.saved_file
 update(r,result.state,result.note)
 await library.finish(r,result,source.local,signal)
 if(!library.pages.has(r.doi))render()
 return result.fault
}
async function verifyFile(r,file,online=false){
 if(!file||running||!rows.includes(r)||r.state==='verified')return
 if(!r.doi||!r.title)return message('先补充题名和 DOI。')
 if(!/\.pdf$/i.test(file.name)||file.size>300000000)return message('请选择小于 300 MB 的 PDF。')
 running=true;controller=new AbortController();render()
 const {signal}=controller
 try{
  const evidence=online?await library.run(r,signal,{},true):null
  signal.throwIfAborted()
  if(online&&!evidence?.excerpt)return
  await verify(r,{bytes:new Uint8Array(await file.arrayBuffer()),local:true,excerpt:evidence?.excerpt},signal)
 }catch{update(r,'manual',signal.aborted?'已暂停，原文件保留':online?'未完成官网比对，请检查原页和所选文件':'读取失败，请重新选择 PDF')}
 finally{running=false;controller=null;render()}
}
function canStart(){
 if(automatic.changing){message('请先完成下载位置设置。');return false}
 if(automatic.allowed&&(!automatic.config||automatic.target&&!automatic.ready)){
  message('请检查下载位置和目录授权后再试。')
  return false
 }
 return true
}
async function start(batch,follow=false){
 if(!batch.length||locked())return
 if(!session){
  await automatic.initial
  const here=await chrome.tabs.getCurrent()
  if(here.windowId!==library.windowId)return message('文献窗口已改变，请刷新本页后再试。')
  if(locked()||!canStart())return
 }
 if(session){
  const n=session.add(batch,{follow,single:follow||batch.length===1})
  message(n?'已追加 '+n+' 篇。':'这些文献已在队列中或已完成。')
  return
 }
 running=true;controller=new AbortController()
 const {signal}=controller
 session=createBatch(signal,library,verify,update,{tabs:tabLimit.value,downloads:downloadLimit.value,
  ebscoLimit:ebscoLimit.value,ebscoInterval:ebscoInterval.value,changed:render})
 try{
  session.add(batch,{follow})
  await session.done
 }finally{
  lastBatch={warmup:session.warmup,paused:session.paused,seen:session.seen}
  running=false;controller=null;session=null;persist();render()
  if(signal.aborted)message('任务已暂停。勾选文献后可以继续。')
 }
}
$('parse').onclick=()=>load($('input').value)
$('selectFile').onclick=()=>$('listFile').click()
$('listFile').onchange=e=>{readList(e.target.files[0]);e.target.value=''}
$('pdf').onchange=e=>{verifyFile(chosen.row,e.target.files[0],chosen.online);e.target.value=''}
drop($('selectFile'),readList)
for(const id of ['filter','search','retryScope'])$(id).oninput=()=>{page=0;render()}
$('selectAll').onchange=()=>{for(const r of filtered())r.checked=canRun(r)&&$('selectAll').checked;render();persist()}
$('reset').onclick=()=>{for(const r of rows)r.checked=false;render();persist()}
$('start').onclick=()=>start(rows.filter(r=>r.checked&&canRun(r)))
$('stop').onclick=()=>{controller?.abort();render()}
$('prev').onclick=()=>{page--;render();window.scrollTo(0,0)}
$('next').onclick=()=>{page++;render();window.scrollTo(0,0)}
$('export').onclick=()=>save(new Blob([csvReport(rows.map(r=>session?.pending.has(r)?{...r,state:'queued'}:r))],{type:'text/csv;charset=utf-8'}),'TLD-'+new Date().toISOString().replace(/[^\d]/g,'').slice(0,14)+'.csv')
$('help').onclick=()=>{
 $('diagnostic').hidden=running||automatic.changing||!automatic.ready
 $('testResult').textContent='在当前下载位置保存一份单页测试 PDF，不联网，不修改清单。'
 $('guide').showModal()
}
$('testSave').onclick=async()=>{
 if(running||!automatic.ready)return
 const show=text=>{$('testResult').textContent=text}
 running=true;controller=new AbortController()
 $('testSave').disabled=true
 automatic.setBusy(true)
 toolbar(filtered())
 try{
  const {sample}=await import('./sample.js')
  const {title,doi,bytes}=sample()
  const result=await receipt({title,doi},{bytes},automatic,controller.signal,show)
  show(result.state==='verified'&&result.saved_file?
   '测试成功，已读回并核验 1 页。测试文件可删除。'+result.saved_file:result.note)
 }catch{show('测试未完成，请检查下载权限和保存位置。')}
 finally{running=false;controller=null;$('testSave').disabled=false;toolbar(filtered())}
}
$('dismiss').onclick=()=>$('guide').close()
$('clear').onclick=()=>$('replace').showModal()
$('cancel').onclick=()=>$('replace').close()
$('confirm').onclick=()=>{
 if(running)return
 $('replace').close();localStorage.removeItem(key);library.pages.clear()
 lastBatch=null;rows=[];chosen=null;page=0;$('search').value='';$('filter').value='';message('');render()
}
try{
 const saved=JSON.parse(localStorage.getItem(key)||'[]')
 if(Array.isArray(saved))rows=saved.map(r=>r.state==='busy'?{...r,state:'waiting',note:'上次任务中断，点击继续'}:r)
}catch{message('未能读取上次记录。')}
render()
