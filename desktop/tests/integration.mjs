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
