import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const dir=path.resolve(process.argv[2]||path.join(root,'dist/TLD-Chrome-1.3.3'))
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

const {matchesDownload,destination,startPublisher}=await load('saving.js')
const {watchDownload}=await load('transfer.js')
const {loadNewPDF,writePDF}=await load('locations.js')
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
  if(mode==='complete')assert.deepEqual(suggestion,{filename:result.name,conflictAction:'uniquify'})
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
 await assert.rejects(loadNewPDF(folder,'unrelated.pdf'))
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
 await lib.run(row,new AbortController().signal,{},true)
 assert.deepEqual(states,['manual'])
 lib.pages.set(row.doi,{tab:3,db:'nature'})
 lib.exec=async(_,op)=>{
  assert.equal(op,'inspect')
  return [{host:'www.nature.com'},{},{matches:true,loaded:true,nature:true,natureExcerpt:'evidence'}]
 }
 const result=await lib.run(row,new AbortController().signal,{},true)
 assert.deepEqual(result,{excerpt:'evidence'})
 assert.equal(Object.hasOwn(row,'natureExcerpt'),false)
})

const {Automatic}=await load('automatic.js')
const {receipt}=await load('receipt.js')
const {sample}=await load('sample.js')
const {watchDownload:track}=await load('transfer.js')
const {matchesLink,articleTarget}=await load('publisher.js')
const {digest}=await load('files.js')

test('Blob saves track only the returned ID, including fast completion and abort',async()=>{
 for(const mode of ['complete','interrupted','stopped','incomplete','not_started']){
  const c=new AbortController()
  let blob
  const api={onChanged:event(),async download(options){
   assert.equal(options.conflictAction,'uniquify')
   assert.equal(options.saveAs,false)
   assert.match(options.filename,/^TLD-10\.1000_demo-[a-f0-9-]+\.pdf$/)
   blob=options.url
   assert.match(blob,/^blob:/)
   api.onChanged.emit({id:44,state:{current:'complete'}})
   if(mode==='not_started')throw Error('failed')
   if(mode==='stopped')c.abort()
   if(mode!=='incomplete')api.onChanged.emit({id:3,state:{current:mode}})
   return 3
  }}
  const result=await track({doi},null,{bytes:sample().bytes,api,signal:c.signal,timeout:55})
  assert.equal(result.status,mode)
  assert.equal(api.onChanged.listeners.size,0)
  await assert.rejects(fetch(blob))
 }
})
test('Automation cannot count a missing, altered, interrupted or mismatched file',async()=>{
 const row=sample()
 const {signal}=new AbortController()
 const bad=row.bytes.slice();bad[12]^=1
 for(const res of [{message:'missing'},{bytes:bad},{bytes:row.bytes.slice(0,-12)}]){
  const out=await receipt(row,{bytes:row.bytes},{allowed:true,capture:async()=>res},signal)
  assert.equal(out.state,'manual')
  assert.equal(out.proof,undefined)
 }
 const reject={allowed:true,capture:async()=>assert.fail('unexpected save')}
 assert.equal((await receipt(row,{bytes:sample('10.1000/other').bytes},reject,signal)).state,'manual')
 assert.equal((await receipt(row,{saved:sample('10.1000/other').bytes},reject,signal)).state,'manual')
 assert.equal((await receipt(row,{bytes:new TextEncoder().encode('<html>no PDF</html>')},reject,signal)).state,'manual')
 assert.equal((await receipt(row,{bytes:row.bytes,local:true},reject,signal)).state,'verified')
 assert.equal((await receipt(row,{bytes:row.bytes},reject,AbortSignal.abort()).catch(e=>e.name)),'AbortError')
})
test('Exact link binding excludes other articles, extension downloads and untrusted redirects',()=>{
 const job={db:'oxford',link:'https://academic.oup.com/example/article-pdf/1/123.pdf?x=1'}
 const start=Date.now()
 const valid={...item(),url:job.link,finalUrl:'https://abc.silverchair-cdn.com/content.pdf'}
 assert.ok(matchesLink(valid,job,start))
 for(const change of [{url:job.link+'2'},{finalUrl:'https://example.org/file.pdf'},{incognito:true},{byExtensionId:'X'},
  {url:'http://academic.oup.com/example/article-pdf/1/123.pdf?x=1'},{mime:'text/html'},{startTime:new Date(0).toISOString()}]){
  assert.equal(matchesLink({...valid,...change},job,start),false)
 }
})
const platforms=[
 ['wiley','onlinelibrary.wiley.com','/doi/10.1000/demo','/doi/pdf/10.1000/demo'],
 ['sciencedirect','www.sciencedirect.com','/science/article/pii/S012345','/science/article/pii/S012345/pdfft'],
 ['nature','www.nature.com','/articles/example','/articles/example.pdf','10.1038/example'],
 ['springer','link.springer.com','/article/10.1000/demo','/content/pdf/10.1000/demo.pdf'],
 ['tandfonline','www.tandfonline.com','/doi/full/10.1000/demo','/doi/epdf/10.1000/demo'],
 ['oxford','academic.oup.com','/journal/article/1/2','/journal/article-pdf/1/2/test.pdf'],
 ['jstor','www.jstor.org','/stable/100001','/stable/pdf/100001.pdf','10.2307/100001'],
 ['proquest','www.proquest.com','/docview/123','https://media.proquest.com/media/hms/OBJ/123/test.pdf'],
 ['pnas','www.pnas.org','/doi/10.1073/pnas.0000000000','/doi/pdf/10.1073/pnas.0000000000','10.1073/pnas.0000000000'],
 ['ebsco','research.ebsco.com','/viewer/123','https://content.ebscohost.com/abc/cds/retrieve?file=123'],
 ['sage','sage.cnpereading.com','/article/123','/storage/sage/journal/123.pdf']
]
for(const [db,host,article,target,identifier=doi] of platforms){
 test('Simulated article to confirmed PDF: '+db,async t=>{
  const original=new Map(['document','location','fetch','chrome'].map(k=>[k,globalThis[k]]))
  t.after(()=>{for(const [k,v] of original)globalThis[k]=v})
  const local=sample(identifier)
  const row={doi:identifier,title:local.title,provider:db}
  const native=!['pnas','ebsco','sage'].includes(db)
  const signal=AbortSignal.timeout(3000)
  const location=new URL('https://'+host+article)
  const link=new URL(target,location).href
  let filename,file,clicked=0,reads=0,fetches=0,child
  const closed=[]
  const done=()=>api.onChanged.emit({id:31,state:{current:'complete'}})
  function write(name,data){
   assert.ok(!file,'one save per article')
   assert.match(name,/^TLD\/TLD-[\w.-]+\.pdf$/)
   filename=name.slice(4);file=new File([data],filename)
   done()
  }
  const api={onChanged:event(),onDeterminingFilename:event(),async download(opts){
   assert.equal(native,false)
   const buf=await (await original.get('fetch')(opts.url)).arrayBuffer()
   write(opts.filename,buf)
   return 31
  }}
  const makeLink=href=>({href,getClientRects:()=>[{}],getAttribute:()=>'',innerText:'View PDF',remove(){},click(){
   clicked++
   assert.equal(native,true)
   child={id:12,windowId:4,openerTabId:11,url:this.href}
   io.tabs.onCreated.emit(child)
   api.onDeterminingFilename.emit({...item(31),url:this.href},x=>{
    if(x)write(x.filename,local.bytes)
   })
  }})
  globalThis.location=location
  globalThis.document={title:local.title,readyState:'complete',body:{innerText:'Full Access',append(){}},
   links:[makeLink(link)],scripts:[{textContent:target}],createElement:()=>makeLink(''),
   querySelector:q=>q.includes('citation_doi')?{content:identifier}:null}
  globalThis.fetch=async(url,options)=>{
   fetches++
   assert.equal(native,false)
   assert.equal(url,link)
   if(db==='ebsco')assert.equal(options.credentials,'omit')
   return new Response(local.bytes,{headers:{'Content-Type':'application/pdf'}})
  }
  if(db==='ebsco'){
   const perf=globalThis.performance
   globalThis.performance={getEntriesByType:()=>[{name:link}]}
   t.after(()=>{globalThis.performance=perf})
  }
  globalThis.chrome={downloads:api}
  const folder={name:'TLD',queryPermission:async()=> 'granted',getFileHandle:async(name,options)=>{
   assert.equal(name,filename);assert.equal(options.create,false);reads++
   return {getFile:async()=>file}
  }}
  const handler=Object.assign(Object.create(Automatic.prototype),{ready:true,allowed:true,folder,config:{mode:'tld'}})
  const io={tabs:{onCreated:event(),onRemoved:event(),onDetached:event(),
   get:async id=>id===12?child:{windowId:4},remove:async id=>closed.push(id)},
   scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]}}
  const library=new Library(4,(_,state,note)=>{if(state!=='busy')assert.fail(note)},io,handler)
  library.pages.set(row.doi,{tab:11,db})
  const source=await library.run(row,signal)
  const result=await receipt(row,source,handler,signal)
  assert.equal(result.state,'verified')
  assert.equal(result.proof.sha256,await digest(local.bytes))
  assert.equal(result.proof.identity,'doi_title')
  assert.equal(result.saved_file,'TLD/'+filename)
  assert.equal(reads,1)
  assert.equal(clicked+fetches,1)
  await library.finish(row,result,false,signal)
  assert.deepEqual(closed,native?[12,11]:[11])
  assert.equal(io.tabs.onCreated.listeners.size,0)
  assert.equal(api.onDeterminingFilename.listeners.size+api.onChanged.listeners.size,0)
  const csv=csvReport([{...row,...result}])
  assert.ok(csv.includes(result.saved_file))
  assert.ok(!csv.includes('https://'))
 })
}
test('Publisher tab changes and login gates block native links',()=>{
 const job={db:'jstor',host:'www.jstor.org',doi:'10.2307/123',title}
 globalThis.location=new URL('https://www.jstor.org/stable/123')
 globalThis.document={title,body:{innerText:'Full Access'},links:[],querySelector:()=>null}
 const expected=articleTarget(job)
 assert.equal(expected,'https://www.jstor.org/stable/pdf/123.pdf')
 document.querySelector=key=>key.includes('terms-and-conditions')?{}:null
 assert.equal(articleTarget({...job,expected}),null)
 document.querySelector=()=>null;document.title='Just a moment'
 assert.equal(articleTarget({...job,expected}),null)
 document.title=title;location.pathname='/stable/124'
 assert.equal(articleTarget({...job,expected}),null)
})

function memoryFolder(name){
 const entries=new Map()
 return {name,entries,queryPermission:async()=>'granted',isSameEntry:async function(h){return h===this},
  async getFileHandle(n,{create}){
   if(!entries.has(n)&&!create)throw new DOMException('missing','NotFoundError')
   if(create&&!entries.has(n))entries.set(n,new File([],n))
   return {getFile:async()=>entries.get(n),createWritable:async()=>{
    let data
    return {
     async write(bytes){data=bytes.slice()},
     async close(){entries.set(n,new File([data],n))},
     async abort(){}
    }
   }}
  },
  async removeEntry(n){assert.ok(entries.delete(n))}
 }
}
function configured(folder,target){
 return Object.assign(Object.create(Automatic.prototype),{
  folder,target,config:{mode:target?'custom':'browser'},ready:true,allowed:true,refresh:async()=>{}
 })
}
test('Browser default uses the filename alone for both download routes and CSV',async t=>{
 const old=globalThis.chrome
 t.after(()=>{globalThis.chrome=old})
 const row=sample(doi)
 const folder=memoryFolder('Downloads')
 const handler=configured(folder)
 const api={onDeterminingFilename:event(),onChanged:event(),download:async opt=>{complete(opt);return 3}}
 globalThis.chrome={downloads:api}
 function complete(opt){
  assert.match(opt.filename,/^TLD-[\w.-]+\.pdf$/)
  folder.entries.set(opt.filename,new File([row.bytes],opt.filename))
  api.onChanged.emit({id:3,state:{current:'complete'}})
 }
 const open=()=>{api.onDeterminingFilename.emit(item(),complete);return true}
 const signal=AbortSignal.timeout(2000)
 for(const native of [true,false]){
  const res=native?await handler.capture(wiley,open,signal):null
  const output=await receipt(row,native?{saved:res.bytes,path:res.path}:{bytes:row.bytes},handler,signal)
  assert.equal(output.state,'verified')
  assert.ok(folder.entries.has(output.saved_file))
  assert.ok(csvReport([output]).includes(output.saved_file))
 }
 assert.equal(folder.entries.size,2)
})
test('Custom direct saves work without staging and do not fall back after permission loss',async()=>{
 const row=sample(doi)
 const target=memoryFolder('项目 文献')
 const handler=configured(null,target)
 const signal=AbortSignal.timeout(2000)
 const res=await receipt(row,{bytes:row.bytes},handler,signal)
 assert.equal(res.state,'verified')
 assert.ok(res.saved_file.startsWith(target.name+'/'))
 assert.ok(target.entries.has(res.saved_file.split('/')[1]))
 assert.ok(csvReport([res]).includes(res.saved_file))
 const blocked=await handler.capture(wiley,()=>assert.fail('unexpected navigation'),signal)
 assert.match(blocked.message,/暂存/)
 target.queryPermission=async()=>'denied'
 const failed=await receipt(row,{bytes:row.bytes},handler,signal)
 assert.equal(failed.state,'manual')
 assert.match(failed.note,/授权/)
 assert.equal(target.entries.size,1)
})
test('Custom writes stop on a collision, cancellation or corrupted readback',async()=>{
 const row=sample(doi)
 const signal=AbortSignal.timeout(2000)
 const occupied={queryPermission:async()=>'granted',getFileHandle:async(n,opt)=>{
  assert.equal(opt.create,false)
  return {}
 }}
 await assert.rejects(writePDF(occupied,wiley,row.bytes,signal),/name_taken/)
 const folder=memoryFolder('papers')
 await assert.rejects(writePDF(folder,wiley,row.bytes,AbortSignal.abort()),{name:'AbortError'})
 assert.equal(folder.entries.size,0)
 const original=folder.getFileHandle
 folder.getFileHandle=async(n,opt)=>{
  const h=await original(n,opt)
  if(!opt.create){
   const altered=row.bytes.slice()
   altered[10]^=1
   h.getFile=async()=>new File([altered],n)
  }
  return h
 }
 await assert.rejects(writePDF(folder,wiley,row.bytes,signal),/copy_mismatch/)
})
for(const scenario of ['success','write failure','stage changed','same folder','collision']){
 test('Native PDF to custom folder: '+scenario,async t=>{
  const old=globalThis.chrome
  t.after(()=>{globalThis.chrome=old})
  const row=sample(doi)
  const folder=memoryFolder('TLD')
  const target=scenario==='same folder'?folder:memoryFolder('Papers')
  folder.entries.set('unrelated.pdf',new File(['original'],'unrelated.pdf'))
  const handler=configured(folder,target)
  const api={onChanged:event(),onDeterminingFilename:event()}
  globalThis.chrome={downloads:api}
  let staged
  const open=()=>{
   api.onDeterminingFilename.emit(item(),opt=>{
    assert.match(opt.filename,/^TLD\/TLD-[\w.-]+\.pdf$/)
    staged=opt.filename.slice(4)
    folder.entries.set(staged,new File([row.bytes],staged))
    api.onChanged.emit({id:3,state:{current:'complete'}})
   })
   return true
  }
  if(scenario==='collision')folder.getFileHandle=async()=>({})
  if(scenario==='write failure')target.getFileHandle=async()=>{throw Error('disk full')}
  if(scenario==='stage changed'){
   const get=target.getFileHandle
   target.getFileHandle=async(n,opt)=>{
    const altered=row.bytes.slice();altered[11]^=1
    folder.entries.set(staged,new File([altered],staged))
    return get(n,opt)
   }
  }
  const result=await handler.capture(wiley,open,AbortSignal.timeout(2000))
  assert.equal(await folder.entries.get('unrelated.pdf').text(),'original')
  assert.equal(api.onDeterminingFilename.listeners.size+api.onChanged.listeners.size,0)
  if(scenario==='collision'){
   assert.equal(staged,undefined)
   assert.match(result.message,/未覆盖/)
   return
  }
  assert.equal(folder.entries.has(staged),scenario!=='success')
  if(scenario==='write failure'){
   assert.ok(result.message.includes('TLD/'+staged))
   assert.ok(!result.bytes)
   return
  }
  if(scenario==='stage changed')assert.ok(result.warning.includes(staged))
  assert.deepEqual(result.bytes,row.bytes)
  assert.equal(result.path.split('/')[0],target.name)
  assert.ok(target.entries.has(result.path.split('/')[1]))
 })
}

const {runBatch}=await load('batch.js')
const updateRow=(row,state,note)=>{Object.assign(row,{state,note})}
async function simulateBatch(cases){
 const rows=cases.map(([db,state,fault],i)=>({id:'P'+(i+1),doi:doi+i,db,outcome:state,fault,provider:'old'}))
 const library={pages:new Map(),async run(r,signal,attempt){
  if(attempt.paused.has(r.db))return updateRow(r,'waiting',attempt.paused.get(r.db))
  attempt.provider=r.db
  if(r.outcome==='throw')throw new TypeError()
  return {state:r.outcome,fault:r.fault}
 }}
 await runBatch(rows,new AbortController().signal,library,async(r,s)=>{
  updateRow(r,s.state,s.fault||s.state)
  return s.fault
 },updateRow)
 return rows
}
test('Single article failures never suppress later papers, even before the first match',async()=>{
 const rows=await simulateBatch([['nature','manual'],['nature','verified'],['nature','manual'],['nature','waiting'],['nature','verified']])
 assert.deepEqual(rows.map(r=>r.state),['manual','verified','manual','waiting','verified'])
})
test('Only consecutive identical faults on one provider pause it, with both row IDs',async()=>{
 const fail=['sage','manual','readback'],ok=['sage','verified']
 const rows=await simulateBatch([fail,ok,fail,['sage','manual','write'],fail,['sage','manual'],fail,
  ['nature','verified'],fail,ok,['nature','verified']])
 assert.equal(rows[7].state,'verified')
 assert.equal(rows[8].state,'manual')
 assert.equal(rows[9].state,'waiting')
 assert.match(rows[9].note,/P7 和 P9.*readback/)
 assert.equal(rows[10].state,'verified')
 assert.equal((await simulateBatch([ok]))[0].state,'verified')
})
test('Authentication and missing permissions block only the affected provider, a single exception does not',async()=>{
 const rows=await simulateBatch([['a','verify'],['b','manual','permission'],['c','throw'],['c','verified'],['a','verified'],['b','verified']])
 assert.equal(rows[3].state,'verified')
 assert.match(rows[4].note,/P1 需要登录/)
 assert.match(rows[5].note,/P2 需检查下载授权/)
})
test('A previous provider is not carried over when Alma needs verification',async()=>{
 const rows=[{id:'P1',doi,provider:'nature'},{id:'P2',doi:doi+'2'}]
 const lib={pages:new Map(),async run(r,s,attempt){
  if(r.id==='P1')return updateRow(r,'verify','Alma')
  updateRow(r,attempt.paused.has('nature')?'waiting':'verified','')
 }}
 await runBatch(rows,AbortSignal.timeout(1500),lib,null,updateRow)
 assert.equal(rows[1].state,'verified')
})
test('Reusing an existing tab respects a pause and the next batch can continue',async()=>{
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async()=>({windowId:4})}}
 const lib=new Library(4,updateRow,io)
 lib.pages.set(doi,{tab:5,db:'nature'})
 let calls=0
 lib.exec=async()=>{calls++;return [{host:'www.nature.com'},{},{wrong:true}]}
 const r={doi,title}
 const signal=AbortSignal.timeout(1500)
 await lib.run(r,signal,{paused:new Map([['nature','P1 登录']])})
 assert.equal(r.note,'P1 登录')
 assert.equal(calls,0)
 await lib.run(r,signal)
 assert.equal(calls,1)
 assert.match(r.note,/DOI/)
})
test('At the tab limit a previous article can be released without closing authentication',async()=>{
 const closed=[]
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async()=>({windowId:4}),create:async()=>({id:44,windowId:4}),remove:async id=>closed.push(id)}}
 const lib=new Library(4,updateRow,io)
 for(let i=0;i<14;i++)lib.pages.set('old'+i,{tab:i,db:'nature',releasable:i===8})
 lib.exec=async()=>[[{name:'Nature'}],{}]
 const r={doi:'10.1038/abc',title}
 await lib.run(r,AbortSignal.timeout(1500),{paused:new Map([['nature','P3 登录']])})
 assert.deepEqual(closed,[8,44])
 assert.equal(r.note,'P3 登录')
 assert.equal(lib.pages.size,13)
})

function tabFixture(){
 const closed=[],row={doi,title},parent={id:11,windowId:4},page={tab:11,db:'wiley'}
 const pdf={id:12,openerTabId:11,windowId:4,url:item().url}
 const tabs={onCreated:event(),onRemoved:event(),onDetached:event(),
  get:async id=>id===11?parent:pdf,remove:async id=>{closed.push(id);tabs.onRemoved.emit(id)}}
 const live=['sms.onlinelibrary.wiley.com',{matches:true}]
 const io={tabs,scripting:{executeScript:async({args})=>{
  if(args[0].op==='live')return [{result:live}]
  assert.equal(args[0].op,'startPDF')
  tabs.onCreated.emit(pdf)
  return [{result:true}]
 }}}
 const lib=new Library(4,updateRow,io)
 lib.pages.set(doi,page)
 const ctl=new AbortController()
 const capture=async after=>{
  lib.automatic={capture:async(job,open)=>{
   assert.equal(await open(),true)
   return after?.()||{bytes:sample().bytes,path:'Test/example.pdf'}
  }}
  return lib.capture(row,page,{host:live[0]},{},{},ctl.signal,{})
 }
 return {row,lib,page,closed,parent,pdf,tabs,live,ctl,capture}
}
test('Downloaded PDF and its article close only after readback, even with identity pending',async()=>{
 const {row,lib,closed,tabs,capture,ctl}=tabFixture()
 const source=await capture(()=>{assert.deepEqual(closed,[])})
 assert.deepEqual(closed,[12])
 const result=await receipt(row,source,{},ctl.signal)
 assert.equal(result.state,'manual')
 assert.equal(result.saved_file,'Test/example.pdf')
 await lib.finish(row,result,false,ctl.signal)
 assert.deepEqual(closed,[12,11])
 assert.equal(lib.pages.size,0)
 assert.equal(tabs.onCreated.listeners.size,0)
})
test('Local matching files release the original, unconfirmed or interrupted saves keep it',async()=>{
 for(const [state,file,local,fault,expected] of [
  ['verified','Test/p.pdf',false,null,true],['verified','',true,null,true],
  ['verified','',false,null,false],['manual','',true,null,false],
  ['manual','Test/p.pdf',false,'copy_mismatch',false],['manual','',false,'write',false]]){
  const {row,lib,closed,ctl}=tabFixture()
  await lib.finish(row,{state,saved_file:file,fault},local,ctl.signal)
  assert.deepEqual(closed,expected?[11]:[])
 }
})
test('Pinned, repurposed, moved and authentication pages survive completion',async()=>{
 for(const mode of ['moved','pinned','login','challenge','other article','other host','pause','lost','navigating']){
  const {row,lib,closed,ctl,live,parent,tabs}=tabFixture()
  if(mode==='moved')tabs.onDetached.emit(11)
  if(mode==='pinned')parent.pinned=true
  if(mode==='login')live[1].login=true
  if(mode==='challenge')live[1].challenge=true
  if(mode==='other article')live[1].matches=false
  if(mode==='other host')live[0]='www.nature.com'
  if(mode==='pause')ctl.abort()
  if(mode==='navigating')parent.pendingUrl='https://example.org/'
  if(mode==='lost')tabs.get=async()=>{throw Error('gone')}
  await lib.finish(row,{state:'verified',saved_file:'p.pdf'},false,ctl.signal)
  assert.deepEqual(closed,[],mode)
 }
})
test('Only a single matching child opened during the click is eligible for cleanup',async()=>{
 for(const mode of ['unknown opener','unrelated','wrong DOI','login','new window','pinned','moved back','private','pending','ambiguous','aborted','no readback','error','missing URL']){
  const {capture,pdf,tabs,ctl,closed,page,lib}=tabFixture()
  if(mode==='unknown opener')delete pdf.openerTabId
  if(mode==='unrelated')pdf.openerTabId=70
  if(mode==='wrong DOI')pdf.url=pdf.url.replace(doi,doi+'x')
  if(mode==='login')pdf.title='Just a moment...'
  if(mode==='new window')pdf.windowId=7
  if(mode==='pinned')pdf.pinned=true
  if(mode==='private')pdf.incognito=true
  if(mode==='pending')pdf.pendingUrl='https://example.org/'
  if(mode==='missing URL')delete pdf.url
  if(mode==='ambiguous')lib.io.scripting.executeScript=async()=>{
   tabs.onCreated.emit(pdf);tabs.onCreated.emit({...pdf,id:13});return [{result:true}]
  }
  const run=capture(()=>{
   if(mode==='moved back')tabs.onDetached.emit(12)
   if(mode==='aborted')ctl.abort()
   if(mode==='no readback')return {fault:'readback',message:'not saved'}
   if(mode==='error')throw Error('interrupted')
  })
  if(mode==='error')await assert.rejects(run,/interrupted/)
  else await run
  assert.deepEqual(closed,[],mode)
  assert.equal(tabs.onCreated.listeners.size,0)
  assert.equal(page.pdfTab,undefined)
 }
})

test('A delayed PDF tab notification is bound to this transfer and never reused',async()=>{
 const {lib,pdf,tabs,capture,closed}=tabFixture()
 lib.io.scripting.executeScript=async()=>[{result:true}]
 await capture(()=>{tabs.onCreated.emit(pdf)})
 assert.deepEqual(closed,[12])
 tabs.onCreated.emit({...pdf,id:15})
 await capture()
 assert.deepEqual(closed,[12])
 assert.equal(tabs.onCreated.listeners.size,0)
})

test('Magazine bylines and years anywhere on the first page can confirm a complete title',()=>{
 const row={doi,title,author:'Jo Chen',year:2026}
 const filler='Other article text. '.repeat(4200)
 for(const first of ['2026\n'+filler+'\n'+title+'\nBy Jo Chen',title+'\nJo Chen\n'+filler+'\n2026']){
  assert.equal(identify(row,first,first).identity,'title_author_year')
 }
})
test('Full-page fallback excludes later pages, references, partial names and conflicting DOIs',()=>{
 const row={doi,title,author:'Jo Chen',year:2026}
 const body=title+'\n'+'Article text. '.repeat(300)
 for(const tail of ['\nReferences\nJo Chen 2026','\nBIBLIOGRAPHY\nJo Chen 2026',
   '\nBy Jo Cheng 2026','\nBy Jo Chen 2025','\n2026','\nBy Jo Chen']){
  const first=body+tail
  assert.equal(identify(row,first,first+'\nJo Chen 2026').failure_reason,'insufficient_identity')
 }
 const first='DOI: 10.1000/wrong\n'+body+'\nBy Jo Chen 2026'
 assert.equal(identify(row,first,first).failure_reason,'doi_conflict')
 assert.equal(identify(row,body,body,{doi:'10.1000/wrong'}).failure_reason,'doi_conflict')
 assert.ok(!identify({...row,title:'Another research paper'},body,body).identity)
})

test('A late citation in an adjacent column does not act as a header DOI',()=>{
 const row={doi,title,author:'Jo Chen',year:2026}
 const first='Adjacent article. '.repeat(180)+'\nhttps://doi.org/10.1000/cited (2023).\n'+title+'\nBy Jo Chen 2026'
 assert.equal(identify(row,first,first).identity,'title_author_year')
 assert.equal(identify({...row,author:'Jo Li'},first,first).failure_reason,'insufficient_identity')
})
