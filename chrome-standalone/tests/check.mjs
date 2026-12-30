import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const dir=path.resolve(process.argv[2]||path.join(root,'dist/TLD-Chrome-1.1.0'))
const load=f=>import(pathToFileURL(path.join(dir,f)))
const {Library,holdings,allowed,safePaper}=await load('library.js')
const {checkPDF,csvReport}=await load('files.js')
const {readInput}=await load('records.js')
const {inPage}=await load('page.js')
Map.prototype.getOrInsertComputed??=function(k,f){if(!this.has(k))this.set(k,f(k));return this.get(k)}
for(const fmt of ['Hex','Base64']){
 Uint8Array.prototype['to'+fmt]??=function(){return Buffer.from(this).toString(fmt.toLowerCase())}
 Uint8Array['from'+fmt]??=s=>new Uint8Array(Buffer.from(s,fmt.toLowerCase()))
}
const title='Organizational Learning in Research Teams'
const doi='10.1000/demo'
test('Chrome MV3 keeps downloads optional and restricts sites',()=>{
 const m=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')))
 const prev=JSON.parse(fs.readFileSync(path.join(root,'../desktop/chrome/manifest.json')))
 assert.deepEqual(m.permissions,['scripting'])
 assert.deepEqual(m.optional_permissions,['downloads'])
 assert.deepEqual(m.host_permissions,prev.host_permissions)
 assert.equal(m.manifest_version,3)
 assert.equal(m.incognito,'not_allowed')
 for(const f of fs.readdirSync(dir).filter(f=>/\.js$/.test(f))){
  const s=fs.readFileSync(path.join(dir,f),'utf8')
  assert.doesNotMatch(s,/connectNative|sendNativeMessage|node:|127\.0\.0\.1|localhost|chrome\.cookies|chrome\.downloads\.(?:search|erase|removeFile|open|acceptDanger)|chrome\.debugger/)
 }
})
test('Chinese newsletter parse, quoting, duplicate DOI, missing metadata',()=>{
 const r=readInput('\ufeff标题,期刊简称,发表日期,作者（邮件原文）,文章链接\r\n"Title, A",J,2026-04-03,"First, Second",https://doi.org/10.1234/a\r\nOther,,,,10.1234/A\r\nMissing,,,,','.csv')
 assert.equal(r.papers.length,2);assert.equal(r.duplicates,1)
 const [a,b]=r.papers
 assert.deepEqual([a.title,a.author,a.journal,a.year,a.doi],['Title, A','First','J',2026,'10.1234/a'])
 assert.equal(b.status,'missing_doi')
 assert.throws(()=>readInput('doi,title\n10.1234/a,"Open','.csv'))
 assert.equal(readInput(doi).papers[0].doi,doi)
 assert.ok(csvReport([{title:'=unsafe'}]).includes("'=unsafe"))
})
test('Nature coverage handles standalone holdings and Springer redirect',()=>{
 const row={year:2026,doi:'10.1038/sample'}
 const options=holdings([{name:'SpringerLink Journals'},{name:'Nature'},{name:'Wiley',coverage:'Available from 1992 until 2021'}],row)
 assert.deepEqual(options.map(x=>x.db),['nature','springer'])
 assert.equal(options[0].name,'Nature')
 assert.ok(allowed('springer','www.nature.com',row.doi))
 assert.ok(!allowed('springer','www.nature.com',doi))
 assert.ok(!allowed('wiley','www.sciencedirect.com',doi))
})
test('PDF links match provider, host and PII or DOI exactly',()=>{
 const host='www.sciencedirect.com'
 const link='https://'+host+'/science/article/pii/S01234/pdfft?example=1'
 assert.ok(safePaper(link,'sciencedirect',host,{doi},'S01234'))
 assert.ok(!safePaper(link,'sciencedirect',host,{doi},'S0123'))
 assert.ok(!safePaper(link.replace(host,'other.example'),'sciencedirect',host,{doi},'S01234'))
 const w='sms.onlinelibrary.wiley.com'
 assert.ok(safePaper('https://'+w+'/doi/pdf/'+doi,'wiley',w,{doi}))
 assert.ok(!safePaper('https://'+w+'/doi/pdf/'+doi+'1','wiley',w,{doi}))
})
test('Moved tabs are never operated on or closed',async()=>{
 let detached
 const io={tabs:{onRemoved:{addListener(){}},onDetached:{addListener(f){detached=f}},get:async()=>({windowId:3}),remove:async()=>assert.fail('unexpected close')}}
 const lib=new Library(3,()=>{},io)
 lib.pages.set(doi,{tab:8})
 assert.ok(await lib.owned(doi));detached(8)
 assert.equal(await lib.focus(doi),false)
 await lib.release(doi)
 await assert.rejects(lib.exec({doi,title},'pdf'))
})
test('Publisher challenges suspend PDF actions',async()=>{
 globalThis.location={hostname:'sms.onlinelibrary.wiley.com',protocol:'https:',origin:'https://sms.onlinelibrary.wiley.com'}
 globalThis.document={title:'Just a moment...',body:{innerText:'Verify you are human'},links:[],querySelector:()=>null}
 assert.equal(await inPage({op:'pdf',doi,title,db:'wiley'}),0)
 assert.equal(await inPage({op:'openPaper',doi,title,db:'wiley'}),null)
})
test('Local PDF.js checks identity, rejects wrong DOI and HTML',async t=>{
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'tld-fixture-'))
 t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
 execFileSync('python3',['-B',path.join(root,'../desktop/tests/fixtures.py'),folder])
 const pdf=f=>new Uint8Array(fs.readFileSync(path.join(folder,f)))
 const good=await checkPDF({title,doi},pdf('good.pdf'))
 assert.equal(good.identity,'doi_title')
 assert.equal(good.pages,1)
 assert.equal((await checkPDF({title,doi},pdf('wrong.pdf'))).failure_reason,'doi_conflict')
 await assert.rejects(checkPDF({title,doi},new TextEncoder().encode('<html>Verification</html>')))
})

const {matchesDownload,watchDownload,destination,startPublisher}=await load('saving.js')
const {loadNewPDF}=await load('automatic.js')
const {identify}=await load('records.js')
const wiley={db:'wiley',doi,title}
const sd={db:'sciencedirect',pii:'S012345',doi,title}
function item(id=3){
 return {id,mime:'application/pdf',startTime:new Date().toISOString(),
  url:'https://sms.onlinelibrary.wiley.com/doi/pdfdirect/'+doi+'?download=true'}
}
test('Only the new exact publisher download may be renamed',()=>{
 const now=Date.now()
 const f=item()
 assert.ok(matchesDownload(f,wiley,now))
 for(const override of [{incognito:true},{byExtensionId:'other'},{mime:'text/html'},{startTime:new Date(now-5000).toISOString()},
  {url:f.url.replace(doi,doi+'1')},{url:f.url.replace('wiley.com','wiley.com.example')},{finalUrl:'https://example.org/test.pdf'}]){
  assert.equal(matchesDownload({...f,...override},wiley,now),false)
 }
 const url='https://pdf.sciencedirectassets.com/folder/1-s2.0-S012345/main.pdf'
 assert.ok(matchesDownload({...f,url},sd,now))
 assert.equal(matchesDownload({...f,url}, {...sd,pii:'S01234'},now),false)
 const nature={db:'nature',doi:'10.1038/d41586-020-00001-1'}
 const paper={...f,url:'https://www.nature.com/articles/d41586-020-00001-1.pdf'}
 assert.ok(matchesDownload(paper,nature,now))
 assert.equal(matchesDownload({...paper,url:paper.url+'x'},nature,now),false)
})
function event(){
 const listeners=new Set()
 return {listeners,addListener:f=>listeners.add(f),removeListener:f=>listeners.delete(f),
  emit:(...args)=>listeners.forEach(f=>f(...args))}
}
test('New download events track one ID, stop on cancellation, timeout and interruption',async()=>{
 for(const mode of ['complete','stopped','interrupted','no_file','no_link']){
  const api={onDeterminingFilename:event(),onChanged:event()}
  const ctl=new AbortController()
  let suggestion
  const result=await watchDownload(wiley,()=>{
   if(mode==='no_link'||mode==='no_file')return mode!=='no_link'
   api.onDeterminingFilename.emit({...item(1),url:'https://example.com/other'},x=>assert.equal(x,undefined))
   api.onDeterminingFilename.emit(item(),x=>{suggestion=x})
   api.onDeterminingFilename.emit(item(9),x=>assert.equal(x,undefined))
   api.onChanged.emit({id:9,state:{current:'complete'}})
   if(mode==='stopped')ctl.abort()
   else api.onChanged.emit({id:3,state:{current:mode}})
   return true
  },{signal:ctl.signal,api,timeout:65})
  assert.equal(result.status,mode)
  if(mode==='complete')assert.deepEqual(suggestion,{filename:'TLD/'+result.name,conflictAction:'uniquify'})
  for(const ev of Object.values(api))assert.equal(ev.listeners.size,0)
 }
})
test('Folder operations read one generated name and never create or enumerate files',async()=>{
 const name=destination(sd)
 let reads=0
 const folder={name:'TLD',queryPermission:async({mode})=>mode==='read'?'granted':'denied',
  getFileHandle:async(n,options)=>{
   assert.equal(n,name);assert.equal(options.create,false);reads++
   return {getFile:async()=>new File(['%PDF-demo'],n)}
  }}
 assert.equal((await loadNewPDF(folder,name)).length,9)
 await assert.rejects(loadNewPDF(folder,'../'+name))
 await assert.rejects(loadNewPDF({...folder,name:'Downloads'},name))
 await assert.rejects(loadNewPDF({...folder,queryPermission:async()=>'denied'},name))
 assert.equal(reads,1)
})
test('A publisher check never clicks a challenge or a mismatched DOI',()=>{
 globalThis.location=new URL('https://sms.onlinelibrary.wiley.com/doi/'+doi)
 globalThis.document={title:'Just a moment',body:{innerText:'Verification'},querySelector:()=>null}
 assert.equal(startPublisher(wiley),false)
 document.title=title
 document.querySelector=()=>({content:doi+'2'})
 assert.equal(startPublisher(wiley),false)
})
test('PNAS catalog navigates once to exact article, excludes supplements, stops at access gates',async t=>{
 const row={doi:'10.1073/pnas.0000000000',year:2026,title}
 assert.equal(holdings([{name:'JSTOR'},{name:'Proceedings of the National Academy of Sciences'}],row)[0].db,'pnas')
 assert.ok(allowed('pnas','www.pnas.org',row.doi))
 assert.ok(!allowed('pnas','www.pnas.org.invalid',row.doi))
 const origin='https://www.pnas.org'
 let next
 globalThis.location={hostname:'www.pnas.org',origin,protocol:'https:',pathname:'/toc/pnas/current',assign:u=>{next=u}}
 globalThis.document={title:'Table of Contents',body:{innerText:'Current issue'},querySelector:()=>null,links:[]}
 const call=op=>inPage({...row,op,db:'pnas'})
 assert.equal((await call('inspect'))[2].pnasIndex,true)
 assert.equal(await call('pnasArticle'),true)
 assert.equal(next,origin+'/doi/'+row.doi)
 location.pathname=new URL(next).pathname
 document.querySelector=q=>q.includes('citation_doi')?{content:row.doi}:null
 document.body.innerText='Get full access to this article'
 document.links=[{href:origin+'/doi/suppl/'+row.doi+'/extra.pdf'}]
 assert.equal(await call('pnasArticle'),false)
 assert.equal((await call('inspect'))[2].login,true)
 assert.equal(await call('pdf'),0)
 const old=globalThis.fetch
 t.after(()=>{globalThis.fetch=old})
 globalThis.fetch=async u=>{assert.equal(u,origin+'/doi/pdf/'+row.doi);return new Response('%PDF-demo')}
 document.body.innerText='Open access'
 assert.equal(await call('pdf'),9)
 await call('clear')
 document.querySelector=()=>({content:row.doi+'1'})
 assert.equal(await call('pdf'),0)
})
test('A shared Nature issue must contain the online highlight and never override conflicting DOI',()=>{
 const row={title,doi:'10.1038/d41586-020-00001-1',year:2020}
 const excerpt='Field experiments tracked how people shared their predictions across research groups. Changes in team size predicted the average number of updated forecasts per round.'
 const page='Nature 2020 Research highlights\nDifferent print headline\n'+excerpt
 const extra={pages:1,excerpt}
 assert.equal(identify(row,page,page,extra).identity,'nature_highlight_text')
 for(const override of [{pages:2},{excerpt:'Different research findings in the same issue.'},{excerpt:''},{doi:'10.1000/other'}]){
  assert.ok(!identify(row,page,page,{...extra,...override}).identity)
 }
 assert.ok(!identify(row,'DOI: 10.1000/other\n'+page,page,extra).identity)
 assert.ok(!identify({...row,year:2021},page,page,extra).identity)
 assert.equal(identify(row,'','',{doi:row.doi,title}).identity,'pdf_metadata_title_doi')
})

test('Nature local comparison cannot trigger an unrelated publisher download',async()=>{
 const states=[]
 const io={tabs:{onRemoved:{addListener(){}},onDetached:{addListener(){}},get:async()=>({windowId:3})}}
 const lib=new Library(3,(_,state)=>states.push(state),io)
 const row={title,doi:'10.1038/d41586-020-00001-1'}
 lib.pages.set(row.doi,{tab:2,db:'wiley'})
 lib.exec=async(_,op)=>{
  assert.equal(op,'inspect')
  return [{host:'onlinelibrary.wiley.com'},{fullAccess:true},{matches:true}]
 }
 await lib.run(row,new AbortController().signal,new Set(),true)
 assert.deepEqual(states,['manual'])
 lib.pages.set(row.doi,{tab:3,db:'nature'})
 lib.exec=async(_,op)=>{
  assert.equal(op,'inspect')
  return [{host:'www.nature.com'},{},{matches:true,loaded:true,nature:true,natureExcerpt:'evidence'}]
 }
 const result=await lib.run(row,new AbortController().signal,new Set(),true)
 assert.deepEqual(result,{excerpt:'evidence'})
 assert.equal(Object.hasOwn(row,'natureExcerpt'),false)
})
