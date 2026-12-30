import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
const dir=process.env.TEST_DIR
const load=x=>import(pathToFileURL(path.join(process.env.ENGINE,x+'.mjs')))
const {readInput,enrich}=await load('import')
const {verify,identify}=await load('verify')
const {run}=await load('worker')
const {Browser}=await load('bridge')
const title='Organizational Learning in Research Teams'
const doi='10.1000/demo',paper={title,doi}
test('paste, malformed input, deduplication',()=>{
 const v=readInput({text:doi+'\nhttps://doi.org/10.1000/DEMO.\nNo identifier'})
 assert.equal(v.duplicates,1)
 assert.equal(v.papers[1].status,'missing_doi')
 assert.throws(()=>readInput({text:''}))
})
test('article links and Chinese newsletter headers',()=>{
 const file=path.join(dir,'newsletter.csv')
 fs.writeFileSync(file,'\uFEFF标题,期刊简称,发表日期,作者（邮件原文）,DOI,文章链接\r\n'+
  '"Sample, One",XX,2025-04-02,"Lin Wu, Yu Li",N/A,https://doi.org/10.1000/demo\r\n'+
  'Two,YY,2024-05-06,,10.1000/two,https://doi.org/10.1000/other\r\n'+
  'Duplicate,,,,,https://doi.org/10.1000/DEMO')
 const {papers,duplicates}=readInput({file})
 assert.equal(duplicates,1)
 assert.equal(papers.length,2)
 const {doi:id,title:t,journal,year,author}=papers[0]
 assert.deepEqual([id,t,journal,year,author],[doi,'Sample, One','XX',2025,'Lin Wu'])
 assert.equal(papers[1].author,'')
 assert.equal(papers[1].doi,'10.1000/two')
})
for(const [ext,data] of [
 ['csv','DOI,title\n10.1000/demo,"One & Two"'],['tsv','doi\t题名\n10.1000/demo\tOne & Two'],
 ['ris','TY  - JOUR\nTI  - One & Two\nDO  - 10.1000/demo\nER  - '],
 ['json','[{"doi":"10.1000/demo","title":"One & Two"}]'],
 ['bib','@article{p, title={One & {Two}}, doi={10.1000/demo}}'],['xlsx',null]]){
 test(ext,()=>{
  const file=path.join(dir,'records.'+ext)
  if(data)fs.writeFileSync(file,data)
  const r=readInput({file}).papers[0]
  assert.equal(r.doi,doi);assert.equal(r.title,'One & Two')
 })
}
test('Crossref response must match the requested DOI',async()=>{
 const f=global.fetch
 try{
  global.fetch=async()=>({ok:true,json:async()=>({message:{DOI:doi,title:[title]}})})
  const j={doi}
  await enrich(j,new AbortController().signal);assert.equal(j.title,title)
  await assert.rejects(enrich({doi:'10.1000/different'},new AbortController().signal))
 }finally{global.fetch=f}
})
test('Native PDFKit reads a real PDF and rejects wrong or invalid documents',async()=>{
 const a=await verify(paper,path.join(dir,'good.pdf'))
 assert.equal(a.pages,1);assert.equal(a.identity,'doi_title')
 assert.equal((await verify(paper,path.join(dir,'wrong.pdf'))).failure_reason,'doi_conflict')
 assert.equal((await verify(paper,path.join(dir,'records.xlsx'))).failure_reason,'invalid_pdf')
 assert.equal(identify({...paper,author:'Lee',year:2018},title+'\nLee, 2018','').identity,'title_author_year')
})
test('events from another browser frame do not count',()=>{
 const b=new Browser(()=>{})
 b.watch={frame:'owned'}
 b.receive({method:'Browser.downloadWillBegin',params:{guid:'x',frameId:'external'}})
 assert.equal(b.watch.guid,undefined)
 b.receive({method:'Browser.downloadWillBegin',params:{guid:'y',frameId:'owned'}})
 b.receive({method:'Browser.downloadProgress',params:{guid:'y',state:'completed'}})
 assert.equal(b.watch.state,'completed')
})
class Mock {
 active=true
 count=0
 tabs=new Map()
 notify=()=>{}
 async open(){}
 async create(url){this.tabs.set(++this.count,url);return this.count}
 async close(t){this.tabs.delete(t)}
 async evaluate(t,js){
  if(js.includes('readServices')){
   if(this.tabs.get(t).includes('login')) return [[],{cas:true}]
   if(this.tabs.get(t).includes('unsupported'))return [[{name:'Unsupported Index',index:1}],{}]
   return [[{name:'SpringerLink',index:1}],{}]
  }
  if(js.includes('location.assign'))return true
  if(js.startsWith('[location.hostname'))return ['link.springer.com',{matches:true}]
  if(js.includes('return [c,'))return [{host:'link.springer.com'},{},{matches:true,springer:true}]
  if(js.includes('navigate-download'))return {found:true,url:'https://link.springer.com/content/pdf/10.1000/demo.pdf',mode:'navigate-download'}
  return {host:'link.springer.com'}
 }
 async monitor(t,dir){
  const guid='12121212-eeee-bbbb-1234-123456789012'
  this.watch={guid,state:'completed'}
  fs.copyFileSync(path.join(dir,'../../good.pdf'),path.join(dir,guid))
  return 'watch'
 }
 async send(){}
 async reset(){this.watch=null}
}
test('Nature via SpringerLink still requires a matching destination after SSO',async()=>{
 const {browserQueue}=await load('vendor/scripts/browser-queue')
 class Redirect extends Mock {
  hop=0
  host='www.nature.com'
  async evaluate(t,js){
   if(js.includes('readServices')||js.includes('location.assign'))return super.evaluate(t,js)
   if(js.includes('return [c,'))return [{host:this.host},{},{matches:true,nature:true}]
   if(this.hop++===0)return {host:'idp.tsinghua.edu.cn',cas:true}
   return {host:this.host}
  }
 }
 const proxy=new Redirect()
 const io=browserQueue({out:dir,proxy,report:()=>{}})
 const j={doi:'10.1038/example',title}
 const [route]=await io.resolve(j,5000)
 assert.equal(route.db,'nature')
 const page=await io.prepare(j,route,5000)
 assert.equal(page.host,'www.nature.com')
 assert.equal((await io.resolve({...paper},5000))[0].db,'springer')
 proxy.host='onlinelibrary.wiley.com'
 await assert.rejects(io.prepare(j,route,5000),{code:'wrong_provider'})
})
test('Actual scheduler + browser adapter + transfer + PDFKit + result files, simulated library',async()=>{
 const e=[],b=new Mock()
 const rows=await run({papers:[paper,{doi:'10.1000/login',title},{doi:'10.1000/unsupported',title},{title:'Missing'}],output:dir},b,new AbortController().signal,v=>e.push(v))
 assert.deepEqual(rows.map(r=>r.status),['success','unresolved','unresolved','missing_doi'])
 assert.equal(rows[1].failure_reason,'awaiting_user')
 assert.equal(rows[2].failure_reason,'no_supported_holding')
 const out=e.at(-1).folder
 assert.equal(fs.readFileSync(path.join(out,rows[0].path)).toString(),fs.readFileSync(path.join(dir,'good.pdf')).toString())
 assert.equal(JSON.parse(fs.readFileSync(path.join(out,'retry.json'))).length,3)
 assert.equal(b.tabs.size,1)
 assert.ok(e.some(x=>x.type==='attention'))
 assert.ok(!JSON.stringify(rows).includes('"tab":'))
})

test('Wiley and ScienceDirect keep separate pages, validate in place and never reload a challenge',async()=>{
 const {keepVerificationPages}=await load('verification')
 const {browserQueue}=await load('vendor/scripts/browser-queue')
 class Session extends Mock {
  gates=new Map()
  passed=false
  async tabExists(t){return this.tabs.has(t)}
  async evaluate(t,js){
   assert.ok(js.includes('return [c,'))
   const host=this.tabs.get(t)
   const challenge=!this.passed
   return [{host,cloudflare:challenge},{fullAccess:true,viewPdfLinks:[{matchesPii:true}]},
    {matches:true,challenge,wrong:this.wrong}]
  }
 }
 const b=new Session()
 const queue=()=>keepVerificationPages(browserQueue({out:dir,proxy:b,report:()=>{}}),b)
 for(const [db,host] of [['wiley','onlinelibrary.wiley.com'],['sciencedirect','www.sciencedirect.com']]){
  const tab=await b.create(host)
  const j={doi:doi+db,title}
  const route={db,name:db,index:1}
  const first=keepVerificationPages({prepare:async()=>{throw Object.assign(Error(),{human:true,tab})}},b)
  await assert.rejects(first.prepare(j,route))
  const io=queue()
  const [r]=await io.resolve(j,5000)
  assert.equal(r.resumeTab,tab)
  await assert.rejects(io.prepare(j,r,5000),{code:'publisher_verification'})
  await io.finish()
  assert.ok(b.tabs.has(tab))
 }
 assert.equal(b.gates.size,2)
 b.passed=true
 for(const [db,g] of [...b.gates]){
  const io=queue(),j={doi:g.doi,title}
  const [r]=await io.resolve(j,5000)
  const page=await io.prepare(j,r,5000)
  assert.equal(page.tab,g.tab)
  await io.complete(page,true,'success',db)
  await io.finish()
 }
 assert.equal(b.count,2)
 assert.equal(b.tabs.size,0)
 assert.equal(b.gates.size,0)
})
for(const [db,host,label] of [['wiley','sms.onlinelibrary.wiley.com','Wiley Online Library'],['sciencedirect','www.sciencedirect.com','Elsevier ScienceDirect']]){
 test(db+' full queue: verification, unchanged challenge, same-tab success with PDFKit',async()=>{
  class Session extends Mock{
   gates=new Map()
   phase=0
   async tabExists(t){return this.tabs.has(t)}
   async evaluate(t,js){
    if(js.includes('readServices'))return [[{name:label,index:1}],{}]
    if(js.includes('location.assign'))return true
    if(js.startsWith('[location.hostname'))return [host,{matches:true}]
    if(js.includes('return [c,'))return [{host},{fullAccess:true,viewPdfLinks:[{}]},{challenge:this.phase===1,matches:true}]
    if(js.includes('navigate-download'))return {found:true,url:'https://'+host+'/test',mode:'navigate-download'}
    return {host:'example.invalid',captcha:true}
   }
  }
  const b=new Session(),events=[]
  const again=async()=> (await run({papers:[paper],output:dir},b,new AbortController().signal,x=>events.push(x)))[0]
  assert.equal((await again()).status,'unresolved')
  assert.deepEqual(events.at(-1).gates,[doi])
  const count=b.count,tab=b.gates.get(db).tab
  b.phase=1
  assert.equal((await again()).failure_reason,'publisher_verification')
  assert.equal(b.count,count)
  assert.equal(b.gates.get(db).tab,tab)
  b.phase=2
  const result=await again()
  assert.equal(result.status,'success')
  assert.equal(result.identity,'doi_title')
  assert.equal(result.source_database,db)
  assert.equal(b.count,count+1)
  assert.equal(b.tabs.size,0)
  assert.deepEqual(events.at(-1).gates,[])
  assert.ok(!JSON.stringify(result).includes('resumeTab'))
 })
}
test('A closed tab is not reused and an unrelated DOI cannot take over a retained tab',async()=>{
 const {keepVerificationPages}=await load('verification')
 const b={gates:new Map([['wiley',{doi,tab:'retained',route:{db:'wiley'}}]]),tabExists:async()=>true}
 const io=keepVerificationPages({resolve:async()=>['fresh'],prepare:async()=>assert.fail()},b)
 await assert.rejects(io.prepare({...paper,doi:'10.1000/other'},{db:'wiley'}),{code:'awaiting_user'})
 b.tabExists=async()=>false
 assert.deepEqual(await io.resolve(paper),['fresh'])
 assert.equal(b.gates.size,0)
})
test('Import an authorized local PDF only after identity checks, preserving source and prior result',async()=>{
 const {importPDF}=await load('worker')
 const e=[]
 await run({papers:[paper,{doi:'10.1000/other',title}],output:dir},new Mock(),new AbortController().signal,v=>e.push(v),()=>({resolve:async()=>[]}))
 const folder=e.at(-1).folder
 const original=fs.readFileSync(path.join(folder,'results.json'),'utf8')
 const root=path.join(dir,'Library/Application Support/TLD')
 fs.mkdirSync(root,{recursive:true})
 fs.writeFileSync(path.join(root,'recent.json'),JSON.stringify([{folder}]))
 const cmd={folder,id:'P001',file:path.join(dir,'wrong.pdf')}
 await assert.rejects(importPDF(cmd),/未通过/)
 assert.ok(fs.existsSync(cmd.file))
 const result=await importPDF({...cmd,file:path.join(dir,'good.pdf')})
 assert.notEqual(result.folder,folder)
 assert.equal(result.papers[0].identity,'doi_title')
 assert.equal(result.papers[0].trigger,'manual')
 assert.equal(result.papers[1].status,'unresolved')
 assert.equal(JSON.parse(fs.readFileSync(path.join(result.folder,'retry.json'))).length,1)
 assert.equal(fs.readFileSync(path.join(folder,'results.json'),'utf8'),original)
})
test('command-line worker starts through an alias and loads the included sample',async()=>{
 const {execFileSync}=await import('node:child_process')
 const alias=path.join(dir,'Engine Alias')
 fs.symlinkSync(process.env.ENGINE,alias)
 const output=execFileSync(process.execPath,[path.join(alias,'worker.mjs')],{
  input:JSON.stringify({command:'parse',file:path.resolve('文献清单示例.csv')})+'\n',encoding:'utf8',timeout:5000})
 const lines=output.trim().split('\n').map(x=>JSON.parse(x))
 assert.equal(lines[0].type,'ready')
 assert.equal(lines[1].type,'parsed')
 assert.equal(lines[1].papers[0].doi,'10.1177/0018726715596802')
})

test('Desktop PNAS verifies the destination after a journal landing page',async()=>{
 const {browserQueue}=await load('vendor/scripts/browser-queue')
 const row={doi:'10.1073/pnas.0000000000',title,year:2026}
 const host='www.pnas.org'
 class Journal extends Mock {
  followed=0
  async evaluate(t,js){
   if(js.includes('readServices'))return [[{name:'PNAS',index:1}],{}]
   if(js.includes('return [c,'))return [{host},{},this.followed?{matches:true,pnas:true}:{pnasIndex:true}]
   if(js.startsWith("location.hostname==='www.pnas.org'")){
    assert.ok(js.includes('/doi/'+row.doi))
    this.followed++
    return true
   }
   if(js.includes('location.assign'))return true
   return {host}
  }
 }
 const proxy=new Journal()
 const io=browserQueue({out:dir,proxy,report:()=>{}})
 const [route]=await io.resolve(row,5000)
 assert.equal(route.db,'pnas')
 const page=await io.prepare(row,route,5000)
 assert.equal(page.host,host)
 assert.equal(proxy.followed,1)
})
