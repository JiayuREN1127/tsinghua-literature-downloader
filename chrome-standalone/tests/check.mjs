import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const dir=path.resolve(process.argv[2]||path.join(root,'dist/TLD-Chrome-1.6.6'))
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
 },updateRow,{tabs:1})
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
test('One challenge or exception does not block a provider, missing permissions do',async()=>{
 const rows=await simulateBatch([['a','verify'],['b','manual','permission'],['c','throw'],['c','verified'],['a','verified'],['b','verified']])
 assert.equal(rows[3].state,'verified')
 assert.equal(rows[4].state,'verified')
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

const news={doi:'10.1038/d41586-026-12345-x',title,author:'Jo Lee‐Chen',year:2026}
const article='The teams compared several independent estimates from different groups. Each participant had a second chance to update the forecast after seeing the results.'
const issue='Nature | Vol 601 | 4 May 2026'
const printText='A different headline\nBy Jo Lee-Chen\n'+article+'\nCorrected 8 May 2026 | '+issue+' | 35'
const printEvidence={doi:news.doi,volume:'601',page:'35',body:article}
test('Nature print headlines require matching issue, page, author, year and independent passages',()=>{
 const proof=(row=news,first=printText,excerpt=printEvidence)=>identify(row,first,first,{excerpt,pages:2})
 assert.equal(proof().identity,'nature_print_text')
 assert.equal(proof(news,printText.replace('A different headline',title)).identity,'title_author_year')
 assert.equal(proof(news,printText.replace('Corrected 8 May 2026 | '+issue+' | 35','35 | '+issue)).identity,'nature_print_text')
 for(const change of [{page:'36'},{volume:'602'},{doi:'10.1038/d41586-026-12345-y'},{body:article.slice(0,63)},{body:'Unrelated text. '.repeat(30)}]){
  assert.ok(!proof(news,printText,{...printEvidence,...change}).identity)
 }
 for(const change of [{year:2025},{author:'Jo Lee-Cheng'},{author:''},{doi:'10.1000/elsewhere'}]){
  assert.ok(!proof({...news,...change}).identity)
 }
 assert.equal(proof(news,'DOI: 10.1000/other\n'+printText).failure_reason,'doi_conflict')
 assert.ok(!identify(news,printText,printText).identity)
})
test('Only explicit interview credits on the next printed page count',()=>{
 const first=title+'\n35 | '+issue
 const second='Interview by Jo Lee-Chen\nThis interview has been edited for length.\nBy Alex Smith\n'+issue+' | 36'
 const proof=(page,row=news)=>identify(row,first,first+'\n'+page,{second:page,pages:2})
 assert.equal(proof(second).identity,'nature_interview')
 assert.ok(!proof(second,{...news,author:'Alex Smith'}).identity)
 for(const page of [second.replace('Interview by','By'),second.replace('Jo','Lisa'),second.replace('36','37'),
   second.replace('601','602'),second.replace('2026','2025'),'References\n'+second,'Interview by Another Author\n'+second]){
  assert.ok(!proof(page).identity)
 }
 const alt=printText.replace('By Jo Lee-Chen','')
 const next=second.replace('Chen\n','Chen . ')
 assert.equal(identify(news,alt,alt+'\n'+next,{second:next,excerpt:printEvidence}).identity,'nature_print_text')
})
test('Nature can compare a public teaser locally and only use a declared PDF for the exact article',async t=>{
 const original={location:globalThis.location,document:globalThis.document}
 t.after(()=>Object.assign(globalThis,original))
 const host='www.nature.com',path='/articles/'+news.doi.split('/')[1]
 globalThis.location=new URL('https://'+host+path)
 const md={'dc.identifier':'doi:'+news.doi,'prism.volume':'601','prism.startingPage':'35'}
 const p=innerText=>({innerText,getClientRects:()=>[{}],closest:()=>null})
 globalThis.document={title:'Revised web title',readyState:'complete',links:[],body:{innerText:article},
  querySelector:q=>md[q.split('"')[1]]?{content:md[q.split('"')[1]]}:null,
  querySelectorAll:()=>[p(article),{...p('Related article'),closest:()=>({})},{...p('Hidden text'),getClientRects:()=>[]}]}
 const job={...news,db:'nature',host,standalone:true}
 const inspect=async()=> (await inPage({...job,op:'inspect'}))[2]
 const online=await inspect()
 assert.equal(online.nature,false)
 assert.equal(articleTarget(job),null)
 assert.equal(online.natureExcerpt.body,article)
 assert.equal(identify(news,printText,printText,{excerpt:online.natureExcerpt}).identity,'nature_print_text')
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async()=>({windowId:7})}}
 const lib=new Library(7,()=>assert.fail('unexpected download'),io)
 lib.pages.set(news.doi,{tab:1,db:'nature'})
 lib.exec=async(_,op)=>{assert.equal(op,'inspect');return [{host},{},online]}
 assert.deepEqual(await lib.run({...news},AbortSignal.timeout(1000),{},true),{excerpt:online.natureExcerpt})
 const self=location.href+'.pdf'
 for(const bad of [self+'x',self.replace(host,'other.example'),self.replace('https:','http:'),'/articles/other.pdf']){
  md.citation_pdf_url=bad
  assert.equal((await inspect()).nature,false)
  assert.equal(articleTarget(job),null)
 }
 md.citation_pdf_url=path+'.pdf'
 assert.equal((await inspect()).nature,true)
 assert.equal(articleTarget(job),self)
 md['dc.identifier']='doi:10.1000/other'
 assert.equal((await inspect()).natureExcerpt,undefined)
 assert.equal(articleTarget(job),null)
})
test('Oxford watermark handoffs bind the expected article code and reject other transfers',async()=>{
 const job={db:'oxford',doi:'10.1093/example/abc123',link:'https://academic.oup.com/example/article-pdf/42/abc123.pdf'}
 const finalUrl='https://watermark02.silverchair.com/abc123.pdf?token=example'
 const start=Date.now(),ok={...item(),url:job.link,finalUrl}
 assert.ok(matchesLink(ok,job,start))
 assert.ok(matchesLink({...ok,url:finalUrl},job,start))
 assert.ok(!matchesLink(ok,{...job,doi:'10.1093/example/abc124'},start))
 for(const change of [{url:job.link+'?other'},{url:'https://other.example/abc123.pdf'},
   {finalUrl:finalUrl.replace('02.','02.fake.')},{finalUrl:finalUrl.replace('abc123','abc124')},
   {finalUrl:finalUrl.replace('https:','http:')},{incognito:true},{mime:'text/html'}]){
  assert.ok(!matchesLink({...ok,...change},job,start))
 }
 const api={onDeterminingFilename:event(),onChanged:event()}
 const result=await watchDownload(job,()=>{
  api.onDeterminingFilename.emit({...ok,id:10,finalUrl:finalUrl.replace('abc123','abc124')},x=>assert.equal(x,undefined))
  api.onDeterminingFilename.emit(ok,x=>assert.ok(x.filename.startsWith('TLD/')))
  api.onChanged.emit({id:ok.id,state:{current:'complete'}})
  return true
 },{api,subfolder:true,timeout:200})
 assert.equal(result.status,'complete')
})
test('A matched Nature web page with no PDF never enters the saved-file queue',async t=>{
 const now=Date.now,delay=globalThis.setTimeout
 let time=1000
 t.after(()=>{Date.now=now;globalThis.setTimeout=delay})
 Date.now=()=>time
 globalThis.setTimeout=(fn,ms)=>{time+=ms;fn()}
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async()=>({windowId:5})}}
 const seen=[]
 const lib=new Library(5,(_,state,note)=>seen.push({state,note}),io,{allowed:true})
 lib.pages.set(news.doi,{tab:1,db:'nature'})
 const info={matches:true,loaded:true,nature:false,naturePrint:false}
 lib.exec=async(_,op)=>{assert.equal(op,'inspect');return [{host:'www.nature.com'},{},info]}
 const row={...news},signal=new AbortController().signal
 await lib.run(row,signal)
 assert.equal(seen.at(-1).state,'waiting')
 assert.match(seen.at(-1).note,/未下载/)
 assert.equal(row.saved_file,undefined)
 info.login=true
 await lib.run(row,signal)
 assert.equal(seen.at(-1).state,'verify')
})

test('Three consecutive authentication prompts pause only that platform, per batch',async()=>{
 const login=['ebsco','verify'],ok=['ebsco','verified'],other=['wiley','verified']
 const rows=await simulateBatch([login,login,ok,login,other,login,other,login,ok,other])
 assert.deepEqual(rows.map(r=>r.state),['verify','verify','verified','verify','verified','verify','verified','verify','waiting','verified'])
 assert.match(rows[8].note,/P4、P6、P8.*3 篇需要登录/)
 assert.equal((await simulateBatch([login,login,ok]))[2].state,'verified')
 const fail=['ebsco','manual','readback']
 const interrupted=await simulateBatch([fail,login,fail,login,login,['ebsco','waiting'],login,ok])
 assert.deepEqual(interrupted.map(r=>r.state),['manual','verify','manual','verify','verify','waiting','verify','verified'])
})
// Advance just the polling loop, with real inPage inspection and a mocked tab.
function delayedArticle(t,db,body){
 const old={location:globalThis.location,document:globalThis.document,performance:globalThis.performance,
  setTimeout:globalThis.setTimeout}
 const now=Date.now
 t.after(()=>{Object.assign(globalThis,old);Date.now=now})
 const host=db==='wiley'?'journal.onlinelibrary.wiley.com':'research.ebsco.com'
 let clock=1000
 Date.now=()=>clock
 globalThis.setTimeout=(cb,ms)=>{clock+=ms;cb()}
 globalThis.location=new URL('https://'+host+(db==='wiley'?'/doi/'+doi:'/c/abc/viewer/pdf/record'))
 globalThis.document={title,links:[],body:{innerText:body},querySelector:()=>null}
 globalThis.performance={getEntriesByType:()=>[]}
 const row={title,doi},ctl=new AbortController()
 const io={tabs:{onCreated:event(),onRemoved:event(),onDetached:event(),get:async()=>({windowId:4}),update:async()=>{}},
  scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]}}
 const lib=new Library(4,updateRow,io,{allowed:true})
 lib.pages.set(doi,{tab:5,db})
 return {lib,row,ctl,run:()=>lib.run(row,ctl.signal),elapsed:()=>clock-1000}
}
test('EBSCO waits for the reader before fetching, even with a generic sign-in link',async t=>{
 const {lib,run,elapsed}=delayedArticle(t,'ebsco','Sign in through your institution')
 const link='https://content.ebscohost.com/cds/retrieve?paper=test'
 performance.getEntriesByType=()=>elapsed()<8000?[{name:'https://unrelated.example/cds/retrieve?paper=test'}]:[{name:link}]
 const old=globalThis.fetch
 t.after(()=>{globalThis.fetch=old})
 let calls=0
 globalThis.fetch=async(url,options)=>{
  calls++;assert.equal(url,link);assert.equal(options.credentials,'omit')
  return new Response('%PDF-demo')
 }
 const result=await run()
 assert.ok(elapsed()>=8000)
 assert.equal(calls,1)
 assert.equal(new TextDecoder().decode(result.bytes),'%PDF-demo')
})
test('EBSCO does not fetch a missing resource and respects pause during polling',async t=>{
 const {lib,row,run,elapsed,ctl}=delayedArticle(t,'ebsco',title)
 lib.collect=()=>assert.fail('reader has no PDF yet')
 await run()
 assert.equal(row.state,'waiting')
 assert.match(row.note,/未加载 PDF/)
 assert.ok(elapsed()>=30000)
 performance.getEntriesByType=()=>{ctl.abort();return []}
 await assert.rejects(run(),{name:'AbortError'})
})
test('EBSCO only follows one same-record PDF viewer link after rechecking the page',async t=>{
 delayedArticle(t,'ebsco',title)
 const origin='https://research.ebsco.com'
 let dest
 globalThis.location={origin,protocol:'https:',hostname:'research.ebsco.com',pathname:'/c/abc/details/r1',assign:x=>dest=x}
 const link=s=>({href:s,getClientRects:()=>[{}]})
 const url=origin+'/c/abc/viewer/pdf/r1'
 const check=()=>inPage({doi,title,op:'ebscoViewer',standalone:true})
 for(const href of [url+'2',url.replace('research.ebsco.com','elsewhere.example')]){
  document.links=[link(href)]
  assert.equal(await check(),false)
 }
 document.links=[link(url),link(url+'?other')]
 assert.equal(await check(),false)
 document.links=[link(url)]
 document.querySelector=()=>({content:doi+'2'})
 assert.equal(await check(),false)
 document.querySelector=()=>null
 assert.equal(await check(),true)
 assert.equal(dest,url)
})
test('EBSCO truncated headings are confined to PDF readers and cannot override a conflicting DOI',async t=>{
 delayedArticle(t,'ebsco','')
 const task={title:title+' expanded observations and limitations',doi,op:'inspect',standalone:true}
 assert.equal((await inPage(task))[2].matches,true)
 location.pathname='/search'
 assert.equal((await inPage(task))[2].matches,false)
 location.pathname='/viewer/pdf/r1'
 document.querySelector=()=>({content:doi+'2'})
 assert.equal((await inPage(task))[2].wrong,true)
})
test('Wiley waits for institution recognition then uses same-subdomain pdfdirect exactly once',async t=>{
 const {lib,run,elapsed}=delayedArticle(t,'wiley','Access through Tsinghua University')
 Object.defineProperty(document.body,'innerText',{get:()=>elapsed()<9000?'Access through Tsinghua University':'Full Access'})
 const opened=[]
 document.body.append=()=>{}
 document.createElement=()=>({click(){opened.push(this.href)},remove(){}})
 lib.automatic.capture=async(job,open)=>{
  assert.ok(elapsed()>=9000)
  assert.equal(await open(),true)
  return {bytes:sample().bytes,path:'Test/example.pdf'}
 }
 assert.ok((await run()).saved)
 assert.deepEqual(opened,[location.origin+'/doi/pdfdirect/'+doi+'?download=true'])
 assert.equal(startPublisher({...wiley,host:'other.onlinelibrary.wiley.com'}),false)
})
test('Wiley separates unresolved institution labels, unrelated PDFs and actual login prompts',async t=>{
 const {row,run,elapsed,lib}=delayedArticle(t,'wiley','Access through Tsinghua University')
 lib.capture=()=>assert.fail('no matching access')
 document.links=[{href:location.origin+'/doi/pdf/'+doi}]
 await run()
 assert.equal(row.state,'waiting')
 assert.ok(elapsed()>=20000)
 document.body.innerText='Access provided by Tsinghua University'
 document.links=[{href:location.origin+'/doi/pdf/'+doi+'2'}]
 await run()
 assert.equal(row.state,'waiting')
 document.body.innerText='Get full access'
 await run()
 assert.equal(row.state,'waiting')
 document.body.innerText='Institutional login'
 await run()
 assert.equal(row.state,'verify')
})
test('Wiley PDF challenge stays open and counts as verification only for this article',async()=>{
 for(const same of [true,false]){
  const {row,capture,pdf,live,closed}=tabFixture()
  if(!same)pdf.url=pdf.url.replace(doi,doi+'2')
  live[1]={challenge:true}
  await capture(()=>({fault:'no_file',message:'no file'}))
  assert.equal(row.state,same?'verify':'manual')
  assert.deepEqual(closed,[])
 }
})

test('Wiley reader with a file-size label can download without an access badge',async t=>{
 const {lib,run,elapsed}=delayedArticle(t,'wiley','DETAILS')
 const origin=location.origin,opened=[]
 globalThis.location={origin,protocol:'https:',hostname:new URL(origin).hostname,
  pathname:'/doi/epdf/'+doi,assign:url=>opened.push(url)}
 document.title='Viewer'
 const href=origin+'/doi/pdfdirect/'+doi+'?publisher=preserved'
 document.links=[{href,innerText:'Download PDF • 651.9 KB',getClientRects:()=>[{}],click(){opened.push(this.href)}}]
 lib.automatic.capture=async(job,open)=>{
  assert.equal(await open(),true)
  return {bytes:sample().bytes,path:'Test/example.pdf'}
 }
 assert.ok((await run()).saved)
 assert.deepEqual(opened,[href])
 assert.equal(elapsed(),0)
})
test('Wiley reader rechecks the DOI, host, visible control and challenge at download time',async t=>{
 delayedArticle(t,'wiley','DETAILS')
 const origin=location.origin,host=location.hostname
 const a={innerText:'Download PDF',getClientRects:()=>[{}],click(){assert.fail('unsafe control')}}
 document.links=[a]
 const open=()=>inPage({op:'readerPDF',host,standalone:true,doi,title})
 for(const bad of ['doi','label','hidden','disabled','challenge','denied','other','metadata','notReader','foreign']){
  location.pathname='/doi/epdf/'+doi
  document.body.innerText='DETAILS'
  document.querySelector=()=>null
  a.innerText='Download PDF';a.href=origin+'/doi/pdfdirect/'+doi
  a.disabled=bad==='disabled';a.getClientRects=()=>bad==='hidden'?[]:[{}]
  if(bad==='doi')location.pathname+='0'
  if(bad==='label')a.innerText='Purchase access'
  if(bad==='challenge')document.body.innerText='Verify you are human'
  if(bad==='denied')document.body.innerText='Access denied'
  if(bad==='other')a.href+='x'
  if(bad==='metadata')document.querySelector=()=>({content:doi+'2'})
  if(bad==='notReader')location.pathname='/doi/'+doi
  if(bad==='foreign')a.href='https://example.org/doi/pdfdirect/'+doi
  assert.equal(await open(),false,bad)
 }
})
test('Wiley follows an observed same-article ePDF link once, then checks the reader',async t=>{
 const {lib,run}=delayedArticle(t,'wiley','Article')
 const origin=location.origin,opened=[]
 globalThis.location={origin,protocol:'https:',hostname:new URL(origin).hostname,
  pathname:'/doi/'+doi,assign:url=>{
   opened.push(url)
   location.pathname=new URL(url).pathname
   document.links=[{innerText:'Download PDF',getClientRects:()=>[{}],click(){opened.push('native')}}]
  }}
 const href=origin+'/doi/epdf/'+doi+'?saml_referrer'
 document.links=[{href,innerText:'PDF',getClientRects:()=>[{}]}]
 lib.automatic.capture=async(job,open)=>{
  assert.equal(await open(),true)
  return {bytes:sample().bytes,path:'Test/example.pdf'}
 }
 assert.ok((await run()).saved)
 assert.deepEqual(opened,[href,'native'])
})
function retryReader(t,db){
 const ctx=delayedArticle(t,db,'DETAILS')
 const {lib,row}=ctx
 Object.assign(row,{provider:db,state:'waiting'})
 if(db==='wiley')location.pathname='/doi/epdf/'+doi
 const candidate={id:9,windowId:4,url:location.href,openerTabId:5}
 const original={id:5,windowId:4,url:location.origin+'/article'}
 const list=[candidate],removed=[],created=[]
 const {tabs}=lib.io
 tabs.query=async filter=>{
  assert.equal(filter.windowId,4)
  assert.ok(filter.url.every(u=>u.includes(db)&&!u.endsWith('.com/*')))
  return list
 }
 tabs.get=async id=>[original,...list].find(t=>t.id===id)
 tabs.remove=async id=>removed.push(id)
 tabs.create=async spec=>{created.push(spec);throw Error('unexpected resolver')}
 return {...ctx,candidate,list,removed,created}
}
test('Continue after queue reload uses the existing Wiley button once, without adopting tab ownership',async t=>{
 const {lib,run,row,removed,created,ctl,candidate}=retryReader(t,'wiley')
 lib.pages.clear()
 delete candidate.openerTabId
 let clicks=0
 document.title='Reader'
 document.querySelectorAll=()=>[{getAttribute:k=>k==='aria-label'?'Download PDF':null,
  click(){clicks++},getClientRects:()=>[{}]}]
 lib.automatic.capture=async(job,open)=>{
  assert.equal(lib.pages.get(doi).tab,9)
  assert.equal(await open(),true)
  return {bytes:sample().bytes,path:'Test/example.pdf'}
 }
 assert.ok((await run()).saved)
 assert.equal(clicks,1)
 await lib.finish(row,{saved_file:'example.pdf'},false,ctl.signal)
 assert.equal(lib.pages.has(doi),false)
 assert.deepEqual([created,removed],[[],[]])
})
test('Wiley reader waits for a real button even with a full access badge',async t=>{
 const {lib,run,row,elapsed}=retryReader(t,'wiley')
 document.body.innerText='Full Access'
 lib.automatic.capture=()=>assert.fail('reader must not synthesize pdfdirect')
 await run()
 assert.equal(row.state,'waiting')
 assert.match(row.note,/Download PDF/)
 assert.ok(elapsed()>=20000)
 let clicks=0
 document.links=[{innerText:'Download PDF',click(){clicks++},getClientRects:()=>[{}]}]
 lib.automatic.allowed=false
 await run()
 assert.equal(clicks,1)
 assert.equal(row.state,'manual')
})
test('EBSCO login child replaces the original article, keeps throttling and never opens a resolver',async t=>{
 const {lib,row,ctl,removed,created}=retryReader(t,'ebsco')
 document.title=title+' | EBSCOhost'
 performance.getEntriesByType=type=>type==='resource'?[{name:'https://content.ebscohost.com/cds/retrieve?paper=test'}]:[]
 assert.equal(await lib.recovered(row),true)
 assert.equal(lib.pages.get(doi).tab,9)
 const calls=[]
 lib.collect=async()=>{calls.push('pdf');return sample().bytes}
 assert.ok((await lib.run(row,ctl.signal,{ebscoRequest:async pdf=>{calls.push(pdf)}})).bytes)
 assert.deepEqual(calls,[true,'pdf'])
 await lib.release(doi)
 assert.deepEqual([created,removed],[[],[]])
})
test('EBSCO recovery rejects conflicting DOI and truncated title without the confirmed record',async t=>{
 const {lib,row,candidate}=retryReader(t,'ebsco')
 lib.pages.clear()
 row.title=title+' extended observations and limitations'
 document.title=title+' extended...'
 assert.equal(await lib.resumePage(row),null)
 row.ebscoRecord='different'
 assert.equal(await lib.resumePage(row),null)
 row.ebscoRecord='record'
 document.querySelector=()=>({content:doi+'2'})
 assert.equal(await lib.resumePage(row),null)
 document.querySelector=()=>null
 assert.equal((await lib.resumePage(row)).tab,candidate.id)
})
test('Reader recovery excludes other windows, other tasks, pinned tabs and ambiguous matches',async t=>{
 const {lib,row,run,list,candidate,created}=retryReader(t,'wiley')
 lib.pages.clear()
 for(const patch of [{pinned:true},{incognito:true},{discarded:true},{windowId:7},{pendingUrl:'https://example.org'},
    {url:candidate.url+'x'},{url:'https://other.example/doi/epdf/'+doi}]){
  list[0]={...candidate,...patch}
  assert.equal(await lib.resumePage(row),null)
 }
 list[0]=candidate
 lib.pages.set('other',{tab:9})
 assert.equal(await lib.resumePage(row),null)
 lib.pages.clear()
 list.push({...candidate,id:10})
 await run()
 assert.match(row.note,/多个匹配/)
 assert.deepEqual(created,[])
})
test('A reader changed during the download queue cannot be clicked or reloaded',async t=>{
 const {lib,row,ctl}=retryReader(t,'wiley')
 let clicks=0
 document.links=[{innerText:'Download PDF',getClientRects:()=>[{}],click(){clicks++}}]
 lib.automatic.capture=async(job,open)=>{
  assert.equal(await open(),false)
  return {fault:'no_link',message:'changed'}
 }
 await lib.run(row,ctl.signal,{beginTransfer:async()=>{location.pathname+='2'}})
 assert.equal(clicks,0)
 assert.equal(row.state,'manual')
})
test('A confirmed verification page immediately frees its worker without taking focus',async t=>{
 const {run,row,elapsed,lib}=delayedArticle(t,'wiley','Verify you are human')
 lib.focus=()=>assert.fail('unexpected focus')
 await run()
 assert.equal(elapsed(),0)
 assert.equal(row.state,'verify')
})
test('Five protected verification tabs do not consume the next five task slots',async()=>{
 const opened=[],closed=[]
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async()=>({windowId:9}),
  create:async()=>{opened.push(1);return {id:opened.length,windowId:9}},remove:async id=>closed.push(id)}}
 const lib=new Library(9,updateRow,io)
 lib.exec=async()=>[[],{captcha:true}]
 const rows=Array.from({length:12},(_,i)=>({id:'T'+i,doi:doi+i}))
 await runBatch(rows,AbortSignal.timeout(1500),lib,null,updateRow)
 assert.equal(opened.length,12)
 assert.equal(lib.pages.size,12)
 assert.ok(rows.every(r=>r.state==='verify'))
 assert.deepEqual(closed,[])
})
test('Default and independent transfer limits hold even with out-of-order finishes',async()=>{
 for(const [options,tabs,downloads] of [[{},5,5],[{tabs:'4',downloads:'2'},4,2],[{tabs:2,downloads:5},2,2]]){
  let active=0,peak=0,writing=0,simultaneous=0
  const rows=Array.from({length:12},(_,i)=>({id:i,doi:doi+i}))
  const lib={pages:new Map(),async run(r,s,a){
   peak=Math.max(peak,++active)
   await a.beginTransfer()
   simultaneous=Math.max(simultaneous,++writing)
   await new Promise(resolve=>setTimeout(resolve,r.id%3+1))
   return {id:r.id}
  }}
  await runBatch(rows,AbortSignal.timeout(2000),lib,async(r,source)=>{
   writing--;active--
   updateRow(r,'verified',source.id)
  },updateRow,options)
  assert.deepEqual([peak,simultaneous],[tabs,downloads])
  assert.ok(rows.every(r=>r.state==='verified'&&r.note===r.id))
 }
})
test('Pause prevents queued transfers and unscheduled rows from starting',async()=>{
 const ctl=new AbortController(),started=[]
 const rows=Array.from({length:10},(_,i)=>({id:i,doi:doi+i}))
 const lib={pages:new Map(),async run(r,s,a){
  await a.beginTransfer()
  started.push(r.id)
  ctl.abort()
 }}
 await runBatch(rows,ctl.signal,lib,null,updateRow,{tabs:5,downloads:1})
 assert.deepEqual(started,[0])
 assert.ok(rows.slice(5).every(r=>!r.state))
})
test('Native parallel transfers share one filename listener and reject ambiguous events',async()=>{
 const api={onChanged:event(),onDeterminingFilename:event()}
 const jobs=[wiley,{...wiley,doi:doi+'2'}]
 const promises=jobs.map((j,i)=>watchDownload(j,()=>true,{api,name:i+'.pdf',timeout:500}))
 assert.equal(api.onDeterminingFilename.listeners.size,1)
 for(const i of [1,0]){
  const file={...item(50+i),url:item().url.replace(doi,jobs[i].doi)}
  let suggestions=0
  api.onDeterminingFilename.emit(file,v=>{suggestions++;assert.equal(v.filename,i+'.pdf')})
  assert.equal(suggestions,1)
  api.onChanged.emit({id:file.id,state:{current:'complete'}})
 }
 const results=await Promise.all(promises)
 assert.deepEqual(results.map(x=>x.name),['0.pdf','1.pdf'])
 assert.equal(api.onDeterminingFilename.listeners.size,0)
 const ctl=new AbortController()
 const ambiguous=jobs.map(()=>watchDownload(wiley,()=>true,{api,signal:ctl.signal}))
 let count=0
 api.onDeterminingFilename.emit(item(),v=>{count++;assert.equal(v,undefined)})
 assert.equal(count,1)
 ctl.abort()
 await Promise.all(ambiguous)
 assert.equal(api.onDeterminingFilename.listeners.size,0)
})
test('Oxford clicks the live PDF action for this DOI and ignores neighbouring articles',t=>{
 const old={document:globalThis.document,location:globalThis.location}
 t.after(()=>Object.assign(globalThis,old))
 const host='academic.oup.com',doi='10.1093/example/abc123'
 const url='https://'+host+'/example/article-pdf/42/abc123.pdf'
 const clicked=[]
 const link=href=>({href,innerText:'PDF',getClientRects:()=>[{}],target:'_blank',click(){clicked.push(this.href)}})
 const button=link(url+'?download=1')
 globalThis.location=new URL('https://'+host+'/example/article/42')
 globalThis.document={title,body:{innerText:title},links:[link(url.replace('123','124')),button],
  querySelector:q=>q.includes('citation_doi')?{content:doi}:q.includes('citation_pdf_url')?{content:url}:null}
 const job={db:'oxford',host,doi,title,sameTab:true}
 const expected=articleTarget(job)
 assert.equal(expected,button.href)
 assert.ok(articleTarget({...job,expected}))
 assert.deepEqual(clicked,[expected])
 assert.equal(button.target,'_blank')
 button.href+='x'
 assert.equal(articleTarget({...job,expected}),false)
})

const {retryGroup,createBatch}=await load('batch.js')
test('Continue starts with the clicked paper and only follows unsaved retryable rows',()=>{
 const rows=['waiting','waiting','verify','manual','pending','verified','waiting','waiting'].map((state,i)=>({state,doi:doi+i}))
 rows[6].doi=''
 rows[7].saved_file='previous.pdf'
 assert.deepEqual(retryGroup(rows[1],rows),[rows[1],rows[0]])
 assert.deepEqual(retryGroup(rows[1],rows.slice(1)),[rows[1]])
})
test('A dynamic queue fills free slots, accepts priority, and never loops automatically',async()=>{
 const rows=Array.from({length:6},(_,id)=>({doi:doi+id,id,state:'waiting'}))
 const called=[],resolvers=new Map()
 const lib={pages:new Map(),async run(row){
  called.push(row.id)
  await new Promise(resolve=>resolvers.set(row.id,resolve))
  row.state='waiting'
 }}
 const q=createBatch(AbortSignal.timeout(2500),lib,null,updateRow,{tabs:2})
 const release=async i=>{resolvers.get(i)();await new Promise(resolve=>setImmediate(resolve))}
 assert.equal(q.add([rows[2]]),1)
 assert.equal(q.add([rows[2],rows[0],rows[0]]),1)
 assert.deepEqual(called,[2,0])
 assert.equal(q.add([rows[1],rows[3],rows[4]]),3)
 q.prioritize(rows[4])
 await release(2)
 assert.deepEqual(called,[2,0,4])
 assert.equal(q.add([rows[5],rows[2],rows[3]],{follow:true}),1)
 assert.equal(q.add([rows[2]]),1)
 for(const i of [0,4,1,3,5,2])await release(i)
 await q.done
 assert.deepEqual(called,[2,0,4,1,3,5,2])
 assert.equal(q.add([rows[0]]),0)
})
test('An explicit retry recovers a closed page, without touching a moved tab',async()=>{
 const row={doi,title,state:'waiting'},created=[]
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async id=>({id,windowId:id===1?3:7}),
  create:async opts=>{created.push(opts);return {id:2,windowId:7}},remove:async()=>assert.fail('moved tab')}}
 const lib=new Library(7,updateRow,io)
 lib.pages.set(doi,{tab:1,db:'wiley'})
 lib.exec=async()=>[[],{noHoldings:true}]
 await runBatch([row],AbortSignal.timeout(1200),lib,null,updateRow)
 assert.equal(created.length,1)
 assert.equal(created[0].windowId,7)
 assert.equal(lib.pages.get(doi).tab,2)
 assert.match(row.note,/覆盖该年份/)
})
test('Appending cannot bypass pause or exceed the download limit',async()=>{
 const ctl=new AbortController(),started=[]
 const lib={pages:new Map(),async run(row,s,a){
  await a.beginTransfer()
  started.push(row.id)
  await new Promise(resolve=>s.addEventListener('abort',resolve,{once:true}))
 }}
 const q=createBatch(ctl.signal,lib,null,updateRow,{tabs:3,downloads:1})
 const list=Array.from({length:6},(_,id)=>({id,doi:doi+id}))
 q.add(list.slice(0,1))
 q.add(list.slice(1))
 await new Promise(resolve=>setImmediate(resolve))
 ctl.abort()
 assert.equal(q.add(list),0)
 await q.done
 assert.deepEqual(started,[0])
 assert.equal(q.pending.size,0)
})
const {customName,preferences}=await load('naming.js')
test('Naming preferences order fields, sanitize paths and keep short suffixes',()=>{
 const row={id:'P001',author:'李明',year:2025,title:'A: test / study?',doi,journal:'J/1'}
 assert.equal(customName(row,null),'')
 assert.equal(customName(row,{order:['year','author','provider','doi'],separator:'_'}),'2025_李明_10.1000_demo.pdf')
 assert.equal(customName(row,{order:['provider']}),'10.1000_demo.pdf')
 assert.equal(customName(row,{order:['title']}),'A_ test _ study_.pdf')
 assert.equal(customName({title:'CON'},{order:['title']}),'_CON.pdf')
 assert.deepEqual(preferences({order:['id','id','__proto__','unknown'],separator:'../'}),{order:['id'],separator:' - '})
 const long=customName({...row,title:'研究'.repeat(200)},{order:['title','journal','year']})
 assert.ok(Buffer.byteLength(long)<230)
 assert.ok(long.endsWith(' - J_1 - 2025.pdf'))
})
test('Parallel custom saves reserve names and preserve old and unrelated files',async()=>{
 const target=memoryFolder('Papers')
 const handler=configured(null,target)
 handler.naming={order:['year','journal'],separator:'_'}
 const row={...sample(doi),journal:'J',year:2020}
 const signal=AbortSignal.timeout(2500)
 target.entries.set('2020_J.pdf',new File(['old'],'2020_J.pdf'))
 const files=await Promise.all([1,2,3].map(()=>handler.capture(row,null,signal,row.bytes)))
 assert.deepEqual(files.map(f=>f.path).sort(),[2,3,4].map(i=>'Papers/2020_J ('+i+').pdf'))
 assert.equal(await target.entries.get('2020_J.pdf').text(),'old')
 await assert.rejects(loadNewPDF(target,'2020_J (2).pdf'),/invalid_target/)
})
test('Naming is applied to browser downloads and to the final copy after staging',async t=>{
 const old=globalThis.chrome
 t.after(()=>{globalThis.chrome=old})
 const row={...sample(doi),id:'P009',year:2024}
 const signal=AbortSignal.timeout(2000)
 for(const mode of ['browser','tld','custom','same']){
  const folder=memoryFolder(mode==='browser'?'Downloads':'TLD')
  const target=mode==='custom'?memoryFolder('Papers'):mode==='same'?folder:null
  const handler=configured(folder,target)
  handler.readable=true
  handler.config.mode=mode
  handler.naming={order:['year','id'],separator:'_'}
  const api={onChanged:event(),onDeterminingFilename:event()}
  globalThis.chrome={downloads:api}
  const open=()=>{
   api.onDeterminingFilename.emit(item(),opt=>{
    const name=opt.filename.split('/').at(-1)
    if(target)assert.match(name,/^TLD-/)
    folder.entries.set(name,new File([row.bytes],name))
    api.onChanged.emit({id:3,state:{current:'complete'}})
   })
   return true
  }
  const res=await handler.capture(wiley,open,signal,undefined,undefined,row)
  assert.equal(res.path,(mode==='browser'?'':(target||folder).name+'/')+'2024_P009.pdf')
  assert.deepEqual([...(target||folder).entries.keys()],['2024_P009.pdf'])
  if(mode==='custom')assert.equal(folder.entries.size,0)
 }
})
test('One manual retry does not resume a paused site for other automatic jobs',async()=>{
 const rows=Array.from({length:6},(_,i)=>({id:i,doi:doi+i}))
 let unblock
 const reached=new Promise(resolve=>{
  rows[3].ready=resolve
 })
 const lib={pages:new Map(),async run(r,s,a){
  if(r.id===3){r.ready();return new Promise(resolve=>{unblock=resolve})}
  if(a.paused.has('wiley'))return updateRow(r,'waiting','held')
  a.provider='wiley'
  updateRow(r,r.id<3?'verify':'verified','')
 }}
 const q=createBatch(AbortSignal.timeout(1500),lib,null,updateRow,{tabs:1})
 q.add(rows.slice(0,4))
 await reached
 q.add(rows.slice(4),{single:true,follow:true})
 unblock()
 await q.done
 assert.equal(rows[4].state,'verified')
 assert.equal(rows[5].note,'held')
})
test('Changed Chrome basename cannot cause a readback of the originally requested name',async()=>{
 const api={onChanged:event(),onDeterminingFilename:event()}
 const res=await watchDownload(wiley,()=>{
  api.onDeterminingFilename.emit(item(),()=>{})
  api.onChanged.emit({id:3,filename:{current:'/Downloads/Test (2).pdf'}})
  api.onChanged.emit({id:3,state:{current:'complete'}})
  return true
 },{api,name:'Test.pdf',timeout:250})
 assert.equal(res.status,'renamed')
 assert.equal(res.path,undefined)
})
test('Continue defaults to the filtered rows and submits the clicked paper first',()=>{
 const html=fs.readFileSync(path.join(dir,'index.html'),'utf8')
 const scope=html.match(/<select id="retryScope">([\s\S]*?)<\/select>/)?.[1]
 assert.match(scope,/^<option value="filtered" selected>/)
 const rows=['P001','P002','P003','P004'].map(id=>({id,doi:doi+id,state:'waiting'}))
 const filtered=rows.filter(r=>r.id==='P002'||r.id==='P004')
 assert.deepEqual(retryGroup(rows[3],filtered).map(r=>r.id),['P004','P002'])
})

function warmFixture(dbs,scenario,options={}){
 const rows=dbs.map((db,i)=>({db,doi:doi+'-'+i,title,id:'R'+i,state:'pending'}))
 const ctl=new AbortController(),calls=[]
 const lib={pages:new Map(),recovered:async()=>false,async run(row,signal,attempt){
  const db=row.db
  if(attempt.paused.has(db)){updateRow(row,'waiting',attempt.paused.get(db));return}
  if(!attempt.admit(db))return
  attempt.provider=row.provider=db
  calls.push(row.id)
  const result=await scenario(row,calls.filter(id=>id===row.id).length)
  if(result==='verified'){
   await attempt.beginTransfer()
   return {bytes:1}
  }
  updateRow(row,result,result)
 }}
 const batch=createBatch(ctl.signal,lib,async row=>{updateRow(row,'verified','ok')},updateRow,{tabs:3,downloads:2,pollMs:5,...options})
 return {batch,rows,calls,lib,ctl}
}
async function untilWarm(condition){
 for(let i=0;i<100;i++){
  if(condition())return
  await new Promise(resolve=>setTimeout(resolve,4))
 }
 assert.fail('warmup did not reach expected state')
}
test('One slot discovers other platforms ahead of the rest of the ready site',async()=>{
 const {batch,rows,calls}=warmFixture(['wiley','wiley','ebsco','sage','ebsco'],()=> 'verified',{tabs:1})
 batch.add(rows)
 await batch.done
 assert.deepEqual(calls.slice(0,3),['R0','R2','R3'])
 assert.equal(new Set(calls).size,5)
 assert.equal(calls.length,5)
 assert.ok(rows.every(r=>r.state==='verified'))
})
test('Simultaneous matches wait for one verified PDF, even with live additions',async()=>{
 let release
 const blocked=new Promise(resolve=>{release=resolve})
 const {batch,rows,calls}=warmFixture(['wiley','wiley','sage','wiley','sage'],async r=>{
  if(r.id==='R0')await blocked
  return 'verified'
 })
 batch.add(rows.slice(0,3))
 batch.add(rows.slice(3))
 await untilWarm(()=>rows[4].state==='verified')
 assert.deepEqual(calls,['R0','R2','R4'])
 assert.equal(batch.pending.size,2)
 assert.equal(batch.warmup.groups.get('wiley').phase,'testing')
 release()
 await batch.done
 assert.ok(rows.every(r=>r.state==='verified'))
 assert.equal(calls.length,5)
})
test('A failed paper is replaced, not retried automatically or treated as access',async()=>{
 const {batch,rows,calls}=warmFixture(['sage','sage','sage'],r=>['manual','waiting','verified'][Number(r.id.slice(1))])
 batch.add(rows)
 await batch.done
 assert.deepEqual(calls,['R0','R1','R2'])
 assert.equal(batch.warmup.groups.get('sage').sample,rows[2])
 assert.equal(batch.warmup.groups.get('sage').phase,'ready')
 assert.equal(rows[0].state,'manual')
})
test('A login releases the slot, resumes the same paper once, and only then admits siblings',async()=>{
 const {batch,rows,lib,calls}=warmFixture(['wiley','wiley','nature','nature'],(r,n)=>r.id==='R0'&&n===1?'verify':'verified')
 batch.add(rows)
 await untilWarm(()=>rows[3].state==='verified')
 assert.deepEqual(calls,['R0','R2','R3'])
 assert.equal(batch.active.size,0)
 lib.recovered=async row=>row===rows[0]
 await batch.done
 assert.deepEqual(calls,['R0','R2','R3','R0','R1'])
 assert.equal(batch.warmup.groups.get('wiley').phase,'ready')
})
test('Repeated login cannot loop and manual resume can finish the group',async()=>{
 const {batch,rows,lib,calls}=warmFixture(['ebsco','ebsco'],(r,n)=>r.id==='R0'&&n<3?'verify':'verified')
 lib.recovered=async()=>true
 batch.add(rows)
 await untilWarm(()=>calls.length===2&&!batch.active.size)
 await new Promise(resolve=>setTimeout(resolve,18))
 assert.equal(calls.length,2)
 batch.resume(batch.warmup.groups.get('ebsco'))
 await batch.done
 assert.deepEqual(calls,['R0','R0','R0','R1'])
})
test('Abort, skip and closing a login tab all release held work without opening another challenge',async()=>{
 for(const mode of ['abort','skip','missing']){
  const {batch,rows,calls,lib,ctl}=warmFixture(['wiley','wiley'],()=> 'verify')
  batch.add(rows)
  await untilWarm(()=>batch.warmup.waiting().length===1)
  if(mode==='abort')ctl.abort()
  if(mode==='skip')batch.skip(batch.warmup.groups.get('wiley'))
  if(mode==='missing')lib.recovered=async()=> 'missing'
  await batch.done
  assert.equal(calls.length,1)
  assert.equal(batch.pending.size,0)
  assert.equal(rows[0].state,'verify')
  assert.equal(rows[1].state,mode==='abort'?'pending':'waiting')
 }
})
test('The existing three-login threshold still applies after a verified warmup',async()=>{
 const {batch,rows,calls}=warmFixture(Array(6).fill('wiley'),r=>r.id==='R0'?'verified':'verify',{tabs:1})
 batch.add(rows)
 await batch.done
 assert.deepEqual(calls,['R0','R1','R2','R3'])
 assert.match(rows[4].note,/连续 3 篇/)
})
test('Recovery only inspects an owned, matching, accessible article',async()=>{
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async()=>({windowId:4})}}
 const lib=new Library(4,updateRow,io),row={doi,title}
 lib.pages.set(doi,{tab:4,db:'wiley'})
 for(const [host,e,ok] of [
  ['onlinelibrary.wiley.com',{matches:true,wileyReader:true},true],
  ['onlinelibrary.wiley.com',{matches:true,login:true},false],
  ['onlinelibrary.wiley.com',{matches:true,full:true,challenge:true},false],
  ['onlinelibrary.wiley.com',{matches:false,full:true},false],
  ['academic.oup.com',{matches:true,full:true},false]
 ]){
  lib.exec=async(r,op)=>{assert.equal(op,'inspect');return [{host},{},e]}
  assert.equal(await lib.recovered(row),ok)
 }
 lib.pages.clear()
 assert.equal(await lib.recovered(row),'missing')
})
test('Repeated manual checks of a single login do not count as three different papers',async()=>{
 const {batch,rows,calls}=warmFixture(['wiley','wiley'],(r,n)=>r.id==='R0'&&n<=3?'verify':'verified')
 batch.add(rows)
 for(let i=1;i<=3;i++){
  await untilWarm(()=>calls.length===i&&!batch.active.size)
  assert.equal(batch.paused.size,0)
  batch.resume(batch.warmup.groups.get('wiley'))
 }
 await batch.done
 assert.deepEqual(calls,['R0','R0','R0','R0','R1'])
})
test('Real Alma handoff admits one simultaneous Wiley probe, defers duplicates and honours pause',async()=>{
 let index=0
 const closed=[],opened=[]
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async()=>({windowId:4}),
  create:async()=>({windowId:4,id:++index}),remove:async id=>closed.push(id)}}
 const lib=new Library(4,updateRow,io)
 const rows=[1,2,3].map(i=>({id:'R'+i,title,doi:doi+i,state:'pending'}))
 const ctl=new AbortController()
 lib.exec=async(row,op)=>{
  if(op==='services')return [[{name:'Wiley',index:0}],{}]
  if(op==='select'){opened.push(row.id);return true}
  if(op==='inspect')return [{host:'onlinelibrary.wiley.com'},{},{challenge:true}]
  assert.fail(op)
 }
 const batch=createBatch(ctl.signal,lib,null,updateRow,{tabs:3})
 batch.add(rows)
 await untilWarm(()=>closed.length===2)
 assert.equal(opened.length,1)
 assert.equal(lib.pages.size,1)
 assert.equal(batch.pending.size,2)
 ctl.abort()
 await batch.done
 assert.equal(batch.active.size,0)
 assert.equal(opened.length,1)
})

const {ebscoGate,concurrency,interval}=await load('ebsco.js')
const cds='https://content.ebscohost.com/cds/retrieve?token=private'
test('EBSCO reports page and reader failures before generic login and DOI checks',async t=>{
 const {lib,row,run}=delayedArticle(t,'ebsco','Forbidden')
 document.title='Forbidden'
 performance.timeOrigin=800
 let status=0
 performance.getEntriesByType=type=>type==='navigation'?[{responseStatus:status}]:[]
 lib.collect=()=>assert.fail('must not fetch a known error')
 for(const [code,expected] of [[0,'waiting'],[401,'verify'],[403,'waiting'],[429,'waiting']]){
  status=code
  performance.timeOrigin++
  await run()
  assert.equal(row.state,expected)
  assert.match(row.note,code?new RegExp('页面 HTTP '+code):/Forbidden.*无法确认/)
  if(code!==429)assert.doesNotMatch(row.note,/已限流/)
  assert.equal(await lib.recovered(row),false)
 }
 document.title=title
 document.body.innerText=title+' discusses 429, 403 Forbidden and access control'
 performance.timeOrigin++
 performance.getEntriesByType=type=>type==='resource'?[{name:cds,responseStatus:403,startTime:1}]:[]
 await run()
 assert.match(row.note,/阅读器 HTTP 403/)
 assert.doesNotMatch(row.note,/private/)
 const normal=await inPage({op:'inspect',doi,title,standalone:false})
 assert.equal(normal[2].ebscoError,undefined)
 performance.getEntriesByType=type=>type==='resource'?[{name:cds,responseStatus:0,startTime:1}]:[]
 assert.equal((await inPage({op:'inspect',doi,title,standalone:true}))[2].ebscoError,undefined)
})
test('EBSCO PDF status, HTML and Retry-After are distinct and never leak signed links',async t=>{
 const {lib,row,run}=delayedArticle(t,'ebsco',title)
 performance.timeOrigin=100
 performance.getEntriesByType=type=>type==='resource'?[{name:cds,startTime:15}]:[]
 const old=globalThis.fetch
 t.after(()=>{globalThis.fetch=old})
 for(const [status,state] of [[401,'verify'],[403,'waiting'],[429,'waiting'],[200,'waiting']]){
  globalThis.fetch=async()=>new Response('login',{status,headers:{'Content-Type':'text/html','Retry-After':'90'}})
  await run()
  assert.equal(row.state,state)
  assert.match(row.note,new RegExp('PDF HTTP '+status))
  assert.doesNotMatch(row.note,/private/)
  if(status===401)assert.equal(await lib.recovered(row),false)
  if(status===200)assert.match(row.note,/返回网页/)
  if(status===429)assert.equal((await lib.collect(row,new AbortController().signal)).ebscoError.retryAt,Date.now()+90000)
  assert.equal(await inPage({op:'pdf',db:'ebsco',doi,title}),-1)
 }
 const retryAt=Date.now()+60000
 globalThis.fetch=async()=>new Response('',{status:429,headers:{'Retry-After':new Date(retryAt).toUTCString()}})
 assert.equal((await lib.collect(row,new AbortController().signal)).ebscoError.retryAt,retryAt)
})
// Advance the request clock independently of the asynchronous PDF reads.
// Spacing itself is tested below with a fixed simulated clock.
function spacedRequests(t,step=61000){
 let now=100000
 t.mock.method(Date,'now',()=>now+=step)
}
test('Five EBSCO tabs serialize redirects but not reader work after warmup',async t=>{
 spacedRequests(t,1050)
 const timer=globalThis.setTimeout
 t.mock.method(globalThis,'setTimeout',(fn,ms)=>timer(fn,ms===500?5:ms))
 let index=0,reading=0,peak=0,auth=0,authPeak=0
 const opened=new Set(),sizes=[],inspections=new Map()
 const allSelected=Promise.withResolvers()
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async()=>({windowId:4}),
  create:async()=>({windowId:4,id:++index}),remove:async id=>opened.delete(id)}}
 const lib=new Library(4,updateRow,io)
 const rows=Array.from({length:6},(_,i)=>({id:'R'+i,title,doi:doi+i,state:'pending'}))
 lib.exec=async(row,op)=>{
  if(op==='services')return [[{name:'EBSCO',index:0}],{}]
  if(op==='select'){
   opened.add(lib.pages.get(row.doi).tab)
   sizes.push(opened.size)
   authPeak=Math.max(authPeak,++auth)
   if(opened.size===5)allSelected.resolve()
   return true
  }
  if(op==='inspect'){
   const count=inspections.get(row)||0
   inspections.set(row,count+1)
   if(!count)return [{host:'openurl.ebsco.com'},{},{matches:true,ebscoTransit:true}]
   auth--
   return [{host:'research.ebsco.com'},{},{matches:true,reader:true,cds:true}]
  }
  assert.fail(op)
 }
 lib.collect=async row=>{
  peak=Math.max(peak,++reading)
  // Keep the first reader open so subsequent auth flows can overlap its download.
  if(row!==rows[0])await allSelected.promise
  await new Promise(resolve=>setTimeout(resolve,5))
  reading--
  return new Uint8Array(20)
 }
 await runBatch(rows,AbortSignal.timeout(5000),lib,async row=>{
  await lib.release(row.doi)
  updateRow(row,'verified','ok')
 },updateRow,{ebscoInterval:1})
 assert.deepEqual(sizes,[1,1,2,3,4,5])
 assert.deepEqual([authPeak,auth],[1,0])
 assert.equal(peak,1)
 assert.ok(rows.every(r=>r.state==='verified'))
})
test('EBSCO callback and OpenURL form never act as authenticated article evidence',async t=>{
 delayedArticle(t,'ebsco',title)
 const req={op:'inspect',standalone:true,db:'ebsco',doi,title}
 const check=async path=>{
  globalThis.location=new URL('https://openurl.ebsco.com/'+path)
  return (await inPage(req))[2]
 }
 assert.equal((await check('callback?code=private')).ebscoTransit,true)
 assert.equal((await check('c/x/openurl?doi='+doi)).ebscoTransit,true)
 const wrong=await check('c/x/openurl?doi='+doi+'2')
 assert.ok(wrong.wrong&&!wrong.matches)
 assert.equal((await check('c/x/details/123')).ebscoTransit,false)
 performance.getEntriesByType=k=>k==='navigation'?[{responseStatus:403}]:[]
 const forbidden=await check('callback?code=private')
 assert.equal(forbidden.ebscoError.status,403)
 assert.doesNotMatch(JSON.stringify(forbidden),/private/)
})
test('Retry of a failed callback starts at Alma for the right DOI without replaying a login',async t=>{
 const {resolver}=await load('routes.js')
 const {lib,row,ctl}=delayedArticle(t,'ebsco','Forbidden')
 let target='',reloads=0
 globalThis.location={protocol:'https:',hostname:'openurl.ebsco.com',origin:'https://openurl.ebsco.com',
  pathname:'/callback',replace:url=>{target=url},reload:()=>{reloads++}}
 performance.timeOrigin=777
 performance.getEntriesByType=k=>k==='navigation'?[{responseStatus:403}]:[]
 const req={op:'ebscoRetry',standalone:true,db:'ebsco',doi,title,status:403,page:777}
 for(const url of [resolver(doi+'2'),'https://example.org/',undefined]){
  assert.equal(await inPage({...req,resolver:url}),false)
 }
 assert.equal(target,'')
 await lib.run(row,ctl.signal)
 assert.match(row.note,/403/)
 const exec=lib.exec.bind(lib),calls=[]
 lib.exec=async(r,op,m)=>{
  if(!target)return exec(r,op,m)
  calls.push(op)
  if(op==='services')return [[{name:'EBSCO',index:0}],{}]
  if(op==='select')return true
  if(op==='inspect')return [{host:'research.ebsco.com'},{},{matches:true,reader:true,cds:true}]
 }
 lib.collect=async()=>new Uint8Array(20)
 const batch=createBatch(ctl.signal,lib,async r=>updateRow(r,'verified','ok'),updateRow)
 batch.add([row])
 await batch.done
 assert.equal(target,resolver(doi))
 assert.equal(reloads,0)
 assert.deepEqual(calls,['services','select','inspect'])
 assert.equal(row.state,'verified')
})
test('EBSCO auth waits are FIFO and interrupted by pause or 429',async()=>{
 for(const mode of ['finish','pause','limit']){
  const ctl=new AbortController()
  const gate=ebscoGate({}, {},ctl.signal,new Map())
  assert.equal(await gate.acquireAuth(),true)
  const order=[]
  const a=gate.acquireAuth().then(ok=>{if(ok)order.push(1);return ok})
  const b=gate.acquireAuth().then(ok=>{if(ok)order.push(2);return ok})
  await Promise.resolve()
  assert.deepEqual(order,[])
  if(mode==='finish'){
   gate.releaseAuth()
   assert.equal(await a,true)
   assert.deepEqual(order,[1])
   gate.releaseAuth()
   assert.equal(await b,true)
   assert.deepEqual(order,[1,2])
  }else{
   if(mode==='pause')ctl.abort()
   else gate.pause()
   assert.deepEqual(await Promise.all([a,b]),[false,false])
   assert.deepEqual(order,[])
  }
 }
})
test('Login or a thrown navigation frees auth, repeated 403 stops the next handoff, Wiley proceeds',async()=>{
 const calls=[],events=[]
 const {batch,rows,lib}=warmFixture(['ebsco','ebsco','ebsco','ebsco','ebsco','ebsco','wiley'],null,{tabs:7})
 lib.run=async(row,signal,a)=>{
  if(!a.admit(row.db))return
  a.provider=row.db
  if(row.id==='R0')return {bytes:1}
  if(row.db==='wiley'){events.push('wiley');return {bytes:1}}
  const reason=await a.beginEbscoAuth()
  if(reason)return updateRow(row,'waiting',reason)
  calls.push(row.id)
  await new Promise(resolve=>setImmediate(resolve))
  events.push(row.id)
  if(row.id==='R1')return updateRow(row,'verify','manual')
  if(row.id==='R2')throw Error('navigation failed')
  a.fault='ebsco:403'
  updateRow(row,'waiting','403')
 }
 batch.add(rows)
 await batch.done
 assert.equal(events[0],'wiley')
 assert.deepEqual(calls,['R1','R2','R3','R4'])
 assert.match(rows[5].note,/R3 和 R4/)
})
test('EBSCO PDF concurrency respects independent tab, global and platform limits',async t=>{
 spacedRequests(t)
 assert.equal(concurrency(0),1)
 assert.equal(interval(0),10)
 for(const [tabs,downloads,ebscoLimit,expected] of [[5,5,1,1],[5,5,2,2],[5,2,5,2],[2,5,5,2],[5,5,5,5]]){
  let active=0,peak=0
  const {batch,rows,lib}=warmFixture(Array(7).fill('ebsco'),null,{tabs,downloads,ebscoLimit})
  lib.run=async(row,signal,a)=>{
   if(!a.admit('ebsco'))return
   await a.ebscoRequest(true)
   peak=Math.max(peak,++active)
   await new Promise(resolve=>setImmediate(resolve))
   active--
   return {bytes:1}
  }
  batch.add(rows)
  await batch.done
  assert.equal(peak,expected)
  assert.ok(rows.every(r=>r.state==='verified'))
 }
})
test('An EBSCO wait leaves room for Wiley, and verification holds only the global slot',async t=>{
 spacedRequests(t)
 const rows=['A','B','C','W'].map(id=>({id,doi:doi+id}))
 const reads=[],checks=[],releaseRead=Promise.withResolvers(),releaseCheck=Promise.withResolvers()
 const lib={pages:new Map(),async run(row,signal,a){
  if(row.id==='W')await a.beginTransfer()
  else await a.ebscoRequest(true)
  reads.push(row.id)
  if(row.id==='A')await releaseRead.promise
  return {bytes:1}
 }}
 const done=runBatch(rows,AbortSignal.timeout(2000),lib,async row=>{
  checks.push(row.id)
  if(row.id==='A'||row.id==='B')await releaseCheck.promise
  updateRow(row,'verified','ok')
 },updateRow,{tabs:5,downloads:2,ebscoLimit:1})
 await untilWarm(()=>checks.includes('W'))
 assert.deepEqual(reads.slice().sort(),['A','W'])
 releaseRead.resolve()
 await untilWarm(()=>checks.includes('B'))
 assert.ok(!reads.includes('C'))
 releaseCheck.resolve()
 await done
 assert.deepEqual(checks,['W','A','B','C'])
})
test('A failed EBSCO read releases both slots and HTTP 429 cancels queued PDF reads',async t=>{
 spacedRequests(t)
 const reads=[]
 const rows=['A','B','C'].map(id=>({id,doi:doi+id}))
 const lib={pages:new Map(),async run(row,signal,a){
  const reason=await a.ebscoRequest(true)
  if(reason)return updateRow(row,'waiting',reason)
  reads.push(row.id)
  if(row.id==='A')throw Error('failed read')
  updateRow(row,'waiting',a.pauseEbsco())
 }}
 await runBatch(rows,AbortSignal.timeout(2000),lib,null,updateRow,{downloads:1})
 assert.deepEqual(reads,['A','B'])
 assert.match(rows[2].note,/429/)
})
test('EBSCO spacing covers Alma handoff, viewer and PDF without consuming page timeout',async t=>{
 const {lib,row,ctl}=delayedArticle(t,'ebsco',title)
 const page=lib.pages.get(doi)
 page.db=null
 const times=[]
 let viewer=false
 lib.exec=async(r,op)=>{
  if(op==='services')return [[{name:'EBSCO',index:0}],{}]
  if(op==='inspect')return [{host:'research.ebsco.com'},{},{matches:true,viewer:!viewer,cds:viewer}]
  times.push([op,Date.now()])
  if(op==='ebscoViewer')viewer=true
  return true
 }
 lib.collect=async()=>{times.push(['pdf',Date.now()]);return new Uint8Array(12)}
 await runBatch([row],ctl.signal,lib,async r=>{updateRow(r,'verified','ok')},updateRow,{ebscoInterval:60})
 assert.deepEqual(times,[['select',1000],['ebscoViewer',61000],['pdf',121000]])
 assert.equal(row.state,'verified')
 const next=ebscoGate(lib,{ebscoInterval:3},ctl.signal,new Map())
 await next.request()
 assert.equal(Date.now(),124000)
})
test('EBSCO 429 interrupts spacing, protects later runs and leaves other platforms running',async()=>{
 const controller=new AbortController(),paused=new Map(),library={}
 const gate=ebscoGate(library,{},controller.signal,paused)
 await gate.request()
 let transfers=0
 const waiting=gate.request(()=>{transfers++;return {release(){}}})
 gate.pause(Date.now()+60000)
 assert.equal(await waiting,false)
 assert.equal(transfers,0)
 assert.match(paused.get('ebsco'),/429.*最早/)
 assert.equal(ebscoGate(library,{},controller.signal,new Map()).limited,true)
 const {batch,rows,lib}=warmFixture(['ebsco','ebsco','wiley','ebsco'],()=> 'verified')
 const run=lib.run
 let hits=0
 lib.run=async(row,signal,a)=>{
  if(row.db!=='ebsco')return run(row,signal,a)
  if(a.paused.has(row.db))return updateRow(row,'waiting',a.paused.get(row.db))
  if(!a.admit('ebsco'))return
  hits++
  updateRow(row,'waiting',a.pauseEbsco())
  batch.add([rows[3]],{single:true})
 }
 batch.add(rows.slice(0,3))
 await batch.done
 assert.equal(hits,1)
 assert.deepEqual(rows.map(r=>r.state),['waiting','waiting','verified','waiting'])
 assert.ok(rows.filter(r=>r.db==='ebsco').every(r=>r.note.includes('429')))
})
test('Stopping a batch interrupts the EBSCO timer immediately',async()=>{
 const ctl=new AbortController()
 const gate=ebscoGate({}, {ebscoInterval:60},ctl.signal,new Map())
 await gate.request()
 const sleeping=gate.request()
 ctl.abort()
 await assert.rejects(sleeping,{name:'AbortError'})
})
test('EBSCO throttling persists only timing data across desks and expires for new runs',async t=>{
 const store=new Map()
 const previous=globalThis.window
 t.after(()=>{if(previous===undefined)delete globalThis.window;else globalThis.window=previous})
 globalThis.window={localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}}
 const signal=new AbortController().signal
 const gate=ebscoGate({}, {},signal,new Map())
 await gate.request()
 const until=Date.now()+80000
 gate.pause(until,'PDF')
 const paused=new Map()
 assert.equal(ebscoGate({}, {},signal,paused).limited,true)
 assert.match(paused.get('ebsco'),/429.*最早/)
 assert.deepEqual([...store.keys()],['tld.ebsco.last','tld.ebsco.retry'])
 assert.ok([...store.values()].every(v=>/^\d+$/.test(v)))
 store.set('tld.ebsco.retry',String(Date.now()-10))
 assert.equal(ebscoGate({}, {},signal,new Map()).limited,false)
})
test('A released download permit cannot let two EBSCO requests start together',async()=>{
 const ctl=new AbortController(),gate=ebscoGate({}, {},ctl.signal,new Map())
 let givePermit,released=0
 const pdf=gate.request(()=>new Promise(resolve=>{givePermit=resolve}))
 await gate.request()
 givePermit({release(){released++}})
 await untilWarm(()=>released===1)
 ctl.abort()
 await assert.rejects(pdf,{name:'AbortError'})
})

// Reproduce a public warmup followed by two subscription articles.
function pnasReader(t){
 const row={doi:'10.1073/pnas.2620272123',title}
 const host='www.pnas.org',origin='https://'+host
 const pdf=origin+'/doi/pdf/'+row.doi
 const prior={location:globalThis.location,document:globalThis.document,fetch:globalThis.fetch,performance:globalThis.performance}
 t.after(()=>Object.assign(globalThis,prior))
 globalThis.location=new URL(origin+'/doi/'+row.doi)
 globalThis.performance={timeOrigin:12345}
 globalThis.document={title,links:[],body:{innerText:''},
  querySelector:q=>q.includes('citation_doi')?{content:row.doi}:q.includes('citation_pdf_url')?{content:pdf}:null}
 const link={href:pdf,getClientRects:()=>[{}]}
 const io={tabs:{onRemoved:event(),onDetached:event(),get:async()=>({windowId:2})},
  scripting:{executeScript:async({func,args})=>[{result:await func(...args)}]}}
 const lib=new Library(2,updateRow,io)
 lib.pages.set(row.doi,{tab:22,db:'pnas'})
 const call=(op,standalone=true)=>inPage({...row,op,db:'pnas',standalone})
 const inspect=async()=> (await call('inspect'))[2]
 return {lib,row,call,inspect,link,pdf,offer:'Get full access to this article',grant:'Access provided by Tsinghua University'}
}
test('PNAS distinguishes a full-access badge and an institutional PDF from a generic sales offer',async t=>{
 const {call,inspect,grant,offer,link,pdf}=pnasReader(t)
 document.body.innerText=grant+'\nFull access\n'+offer
 assert.equal((await inspect()).pnas,true)
 assert.equal((await inspect()).login,false)
 assert.equal((await call('inspect',false))[2].pnas,false)
 document.body.innerText=grant+'\n'+offer
 assert.equal((await inspect()).pnas,false)
 document.links=[link]
 assert.equal((await inspect()).pnas,true)
 let calls=0
 globalThis.fetch=async (url,options)=>{
  assert.equal(url,pdf)
  assert.equal(options.credentials,'same-origin')
  calls++
  return new Response('%PDF-test')
 }
 assert.equal(await call('pdf'),9)
 await call('clear')
 assert.equal(calls,1)
})
test('PNAS rejects unrelated, hidden or supplemental links and respects challenge and DOI checks',async t=>{
 const {call,inspect,grant,offer,link,pdf}=pnasReader(t)
 document.body.innerText=grant+'\n'+offer
 for(const bad of [{href:pdf+'2'},{href:pdf.replace('/pdf/','/suppl/')},{href:pdf.replace('www.pnas.org','example.org')},
   {getClientRects:()=>[]},{checkVisibility:()=>false},{getAttribute:()=> 'true'}]){
  document.links=[{...link,...bad}]
  assert.equal((await inspect()).pnas,false)
  assert.equal(await call('pdf'),0)
 }
 document.links=[link]
 for(const body of ['Tsinghua University\n'+offer,'Access through Tsinghua University\n'+offer,offer,grant+'\nFull access\nAccess denied',grant+'\nVerify you are human']){
  document.body.innerText=body
  assert.equal((await inspect()).pnas,false)
  assert.equal(await call('pdf'),0)
 }
 document.body.innerText=grant+'\nFull access'
 document.querySelector=()=>({content:'10.1073/pnas.0000000000'})
 assert.equal((await inspect()).wrong,true)
 assert.equal(await call('pdf'),0)
})
test('PNAS recovery needs new evidence after an HTML response and never polls the PDF',async t=>{
 const {lib,row,link,offer,grant}=pnasReader(t)
 document.body.innerText=offer
 assert.equal(await lib.recovered(row),false)
 document.body.innerText=title
 assert.equal(await lib.recovered(row),false)
 document.links=[link]
 document.body.innerText=grant+'\n'+offer
 assert.equal(await lib.recovered(row),true)
 let reads=0
 globalThis.fetch=async()=>{reads++;return new Response('<html>login</html>',{headers:{'Content-Type':'text/html'}})}
 await lib.run(row,new AbortController().signal)
 assert.equal(row.state,'verify')
 assert.match(row.note,/PDF 请求返回网页/)
 assert.equal(await lib.recovered(row),false)
 document.body.innerText+='\nFull access'
 assert.equal(await lib.recovered(row),true)
 document.body.innerText=grant+'\n'+offer
 performance.timeOrigin++
 assert.equal(await lib.recovered(row),true)
 assert.equal(reads,1)
})
function pnasQueue(scenario,options={}){
 const x=warmFixture(['pnas','pnas','pnas','wiley','pnas'],scenario,{tabs:1,pnasWatchMs:1000,...options})
 for(const [index,r] of x.rows.entries())if(r.db==='pnas')x.lib.pages.set(r.doi,{db:'pnas',tab:index+1})
 return x
}
test('Two post-warmup PNAS logins release the slot and recover independently even after other tasks finish',async()=>{
 const {lib,rows,calls,batch}=pnasQueue((r,n)=>['R1','R2'].includes(r.id)&&n===1?'verify':'verified')
 batch.add(rows)
 await untilWarm(()=>batch.watching.size===2&&rows[4].state==='verified'&&!batch.active.size)
 assert.equal(rows[3].state,'verified')
 assert.equal(batch.warmup.groups.get('pnas').phase,'ready')
 assert.ok(lib.pages.get(rows[1].doi).protected)
 lib.recovered=async r=>r===rows[2]
 await untilWarm(()=>rows[2].state==='verified')
 assert.equal(batch.watching.size,1)
 lib.recovered=async()=>true
 await batch.done
 assert.ok(rows.every(r=>r.state==='verified'))
 assert.deepEqual(calls.slice(-2),['R2','R1'])
 assert.equal(calls.length,7)
})
test('An automatic PNAS retry cannot loop or count twice toward the three-paper pause',async()=>{
 const {lib,rows,calls,batch}=pnasQueue(r=>r.id==='R0'?'verified':'verify')
 lib.recovered=async()=>true
 batch.add(rows.slice(0,3))
 await batch.done
 assert.equal(batch.paused.size,0)
 assert.equal(calls.filter(id=>id==='R1').length,2)
 assert.equal(calls.filter(id=>id==='R2').length,2)
 assert.equal(batch.watching.size,0)
})
test('PNAS watchers end on cancellation, opt-out, timeout or loss of the original tab',async()=>{
 for(const mode of ['stop','abort','timeout','removed','replaced']){
  const {lib,rows,calls,batch,ctl}=pnasQueue(r=>r.id==='R1'?'verify':'verified',mode==='timeout'?{pnasWatchMs:15}:{})
  batch.add(rows.slice(0,2))
  await untilWarm(()=>batch.watching.size===1)
  if(mode==='stop')batch.stopWatching()
  if(mode==='abort')ctl.abort()
  if(mode==='removed')lib.recovered=async()=> 'missing'
  if(mode==='replaced'){
   lib.pages.set(rows[1].doi,{tab:1234,db:'pnas'})
   lib.recovered=async()=>true
  }
  await batch.done
  assert.equal(rows[1].state,'verify')
  assert.equal(batch.watching.size,0)
  assert.deepEqual(calls,['R0','R1'])
 }
})
test('Manual PNAS continuation supersedes an in-flight access check',async()=>{
 const {lib,rows,calls,batch}=pnasQueue((r,n)=>r.id==='R1'&&n===1?'verify':'verified')
 let release
 lib.recovered=async()=>new Promise(resolve=>{release=resolve})
 batch.add(rows.slice(0,2))
 await untilWarm(()=>!!release)
 assert.equal(batch.add([rows[1]],{single:true}),1)
 release(true)
 await batch.done
 assert.deepEqual(calls,['R0','R1','R1'])
 assert.equal(rows[1].state,'verified')
})
test('Three distinct PNAS login prompts still pause the site and clear all automatic checks',async()=>{
 const {rows,batch}=pnasQueue(r=>r.id==='R0'||r.db==='wiley'?'verified':'verify')
 batch.add(rows)
 await batch.done
 assert.match(batch.paused.get('pnas'),/连续 3 篇/)
 assert.equal(batch.watching.size,0)
 assert.equal(rows[3].state,'verified')
})
test('A queued PNAS recovery cannot reopen a closed tab through Alma',async t=>{
 const {lib,row}=pnasReader(t)
 const recoveredPage=lib.pages.get(row.doi)
 lib.pages.clear()
 lib.createPage=()=>assert.fail('must not reopen a closed page')
 await lib.run(row,new AbortController().signal,{recoveredPage})
 assert.equal(row.state,'verify')
 assert.match(row.note,/已关闭或移出/)
})

// Test the serialized extension code with result cards, including a menu
// mounted outside the result list and a title echoed in the browser tab.
function ebscoResults(t){
 const x=delayedArticle(t,'ebsco','')
 const origin='https://research.ebsco.com',base=origin+'/c/test'
 const paper={title:'Recent discoveries on the acquisition of the highest levels of human performance',doi:'10.1126/science.adt7790'}
 const page=x.lib.pages.get(doi)
 x.lib.pages.delete(doi)
 Object.assign(x.row,paper)
 x.lib.pages.set(paper.doi,page)
 const opened=[],clicks=[]
 function el(tag,text='',attrs={}){
  const children=[]
  const node={tag,children,innerText:text,href:attrs.href,id:attrs.id,
   getAttribute:k=>attrs[k]??null,getClientRects:()=>node.hidden?[]:[{}],
   add(...items){for(const item of items){children.push(item);item.parentElement=node}return node},
   contains(item){return item===node||children.some(c=>c.contains(item))},
   matches(s){return s.split(',').some(q=>q===tag||q==='a[href]'&&node.href||q==='[aria-labelledby]'&&attrs['aria-labelledby'])},
   closest(s){return node.matches(s)?node:node.parentElement?.closest(s)},
   querySelectorAll(s){return children.flatMap(c=>[...(c.matches(s)?[c]:[]),...c.querySelectorAll(s)])},
   querySelector(s){return node.querySelectorAll(s)[0]},click(){clicks.push(text)}}
  return node
 }
 const body=el('body','Sign in through your institution\n'+paper.title)
 globalThis.document={title:paper.title+' - EBSCO',body,get links(){return body.querySelectorAll('a[href]')},
  getElementById:id=>body.children.find(c=>c.id===id),
  querySelector:s=>body.querySelector(s),querySelectorAll:s=>body.querySelectorAll(s)}
 globalThis.location={protocol:'https:',hostname:'research.ebsco.com',origin,pathname:'/c/test/search/advanced-results',
  assign(url){opened.push(url);location.pathname=new URL(url).pathname}}
 const card=(id,name=paper.title,declared='')=>{
  const anchor=el('a',name,{href:base+'/details/'+id})
  const button=el('button','Access options',{'aria-controls':'menu-'+id})
  const root=el('article',name+'\n'+declared).add(el('h3',name).add(anchor),button)
  body.add(root)
  return {root,button,anchor}
 }
 const call=(op,more={})=>inPage({op,standalone:true,db:'ebsco',...paper,...more})
 const inspect=async more=>(await call('inspect',more))[2]
 const step=async e=>call('ebscoStep',{step:e.ebscoStep,expected:e.ebscoRecord,from:e.ebscoPage})
 return {...x,paper,opened,clicks,el,card,body,call,inspect,step,base}
}
test('EBSCO does not treat the search query or an old reader resource as an article',async t=>{
 const {card,inspect,call,run,row,opened}=ebscoResults(t)
 card('other','Another paper entirely')
 performance.getEntriesByType=type=>type==='resource'?[{name:cds,responseStatus:403}]:[]
 const e=await inspect()
 assert.equal(e.matches,false)
 assert.equal(e.cds,false)
 assert.equal(e.ebscoError,undefined)
 assert.equal(await call('pdf'),0)
 await run()
 assert.equal(row.state,'waiting')
 assert.match(row.note,/搜索结果中未找到/)
 assert.deepEqual(opened,[])
})
test('EBSCO uses the exact DOI to break a tie, but refuses a conflict or an unresolved duplicate',async t=>{
 const {card,inspect,run,row,paper,opened,clicks}=ebscoResults(t)
 const a=card('a',paper.title,paper.doi+'9')
 assert.equal((await inspect()).ebscoIssue,'conflict')
 a.root.innerText=paper.title
 const b=card('b')
 assert.equal((await inspect()).ebscoIssue,'ambiguous')
 b.root.innerText=paper.title+'\nDOI: '+paper.doi.toUpperCase()
 assert.equal((await inspect()).ebscoRecord,'b')
 a.root.innerText=b.root.innerText
 await run()
 assert.match(row.note,/多条匹配结果/)
 assert.deepEqual([opened,clicks],[[],[]])
})
test('EBSCO follows only the matched Access options menu through a real Library.run and PDF readback',async t=>{
 const {lib,ctl,row,card,el,body,base,opened,paper}=ebscoResults(t)
 const other=card('a','Another title')
 const target=card('b')
 const actions=[]
 other.button.click=()=>actions.push('wrong menu')
 target.button.click=()=>{
  actions.push('options')
  body.add(el('div','',{id:'menu-b'}).add(el('button','HTML full text'),
   el('a','PDF Full Text',{href:base+'/viewer/pdf/b?session=private'})))
 }
 other.root.add(el('a','PDF',{href:base+'/viewer/pdf/a'}))
 const old=globalThis.fetch
 t.after(()=>{globalThis.fetch=old})
 performance.getEntriesByType=type=>type==='resource'&&location.pathname.endsWith('/viewer/pdf/b')?[{name:cds}]:[]
 globalThis.fetch=async url=>{assert.equal(url,cds);actions.push('fetch');return new Response('%PDF-example')}
 const source=await lib.run(row,ctl.signal,{ebscoRequest:async pdf=>{actions.push(pdf?'pdf-permit':'permit')}})
 assert.equal(row.doi,paper.doi)
 assert.deepEqual(actions,['permit','options','permit','pdf-permit','fetch'])
 assert.deepEqual(opened,[base+'/viewer/pdf/b?session=private'])
 assert.equal(new TextDecoder().decode(source.bytes),'%PDF-example')
})
test('EBSCO rechecks the result after pacing and refuses swapped records, hidden, external and mismatched viewers',async t=>{
 const {card,inspect,step,el,base,clicks,opened,body}=ebscoResults(t)
 const a=card('r1')
 const e=await inspect()
 assert.equal(e.ebscoStep,'options')
 assert.equal(e.login,false)
 a.anchor.href=base+'/details/r2'
 assert.equal(await step(e),false)
 assert.deepEqual(clicks,[])
 a.anchor.href=base+'/details/r1'
 const hidden=el('a','PDF',{href:base+'/viewer/pdf/r1'})
 hidden.hidden=true
 a.root.add(hidden,el('a','PDF',{href:'https://example.org/viewer/pdf/r1'}),el('a','PDF',{href:base+'/viewer/pdf/other'}))
 body.add(el('div','',{id:'menu-other'}).add(el('button','PDF')))
 assert.equal((await inspect()).ebscoStep,'options')
 document.title='Just a moment...'
 assert.equal(await step(e),false)
 document.title='Search Results'
 performance.getEntriesByType=type=>type==='navigation'?[{responseStatus:429}]:[]
 assert.equal(await step(e),false)
 assert.deepEqual([opened,clicks],[[],[]])
})
test('EBSCO supports a linked PDF button but never clicks an unrelated menu item',async t=>{
 const {card,body,el,inspect,step,clicks}=ebscoResults(t)
 location.pathname='/c/test/search/results'
 card('r1')
 body.add(el('div','',{id:'menu-other'}).add(el('button','PDF')))
 const target=el('button','View PDF')
 body.add(el('div','',{id:'menu-r1'}).add(target))
 const e=await inspect()
 assert.equal(e.ebscoStep,'pdf')
 assert.equal(await step(e),true)
 assert.deepEqual(clicks,['View PDF'])
})
test('A menu without PDF falls back once to the correct EBSCO detail page and rechecks the viewer',async t=>{
 const {card,body,el,base,lib,row,ctl,paper,opened,clicks}=ebscoResults(t)
 const a=card('r1')
 a.anchor.href=base+'/search/view/r1'
 const assign=location.assign
 location.assign=url=>{
  assign(url)
  if(url.endsWith('/search/view/r1')){
   body.children.length=0
   body.add(el('h1',paper.title),el('a','PDF',{href:base+'/viewer/pdf/r1'}))
  }
 }
 performance.getEntriesByType=type=>type==='resource'&&location.pathname.endsWith('/viewer/pdf/r1')?[{name:cds}]:[]
 lib.collect=async()=>new Uint8Array(8)
 const source=await lib.run(row,ctl.signal,{ebscoRequest:async()=>{await new Promise(resolve=>setTimeout(resolve,60000))}})
 assert.equal(source.bytes.length,8)
 assert.deepEqual(opened,[base+'/search/view/r1',base+'/viewer/pdf/r1'])
 assert.deepEqual(clicks,['Access options'])
})
test('EBSCO search keeps manual gates and pause effective while a matching record is available',async t=>{
 const {lib,card,ctl,row,opened,clicks}=ebscoResults(t)
 card('r1')
 document.title='Just a moment...'
 await lib.run(row,ctl.signal)
 assert.equal(row.state,'verify')
 document.title='Search results'
 assert.equal(await lib.recovered(row),true)
 await assert.rejects(lib.run(row,ctl.signal,{ebscoRequest:async()=>{ctl.abort()}}),{name:'AbortError'})
 assert.deepEqual([opened,clicks],[[],[]])
})
test('EBSCO waits for delayed PDF options, including a record-bound search/view intermediate link',async t=>{
 const {card,body,el,base,opened,lib,row,ctl,elapsed}=ebscoResults(t)
 const a=card('target')
 let clicked=0
 a.button.click=()=>{
  clicked++
  a.button.hidden=true
 }
 const menu=el('div','',{id:'menu-target'})
 const pdf=el('a','PDF',{href:base+'/search/view/target'})
 pdf.getClientRects=()=>clicked&&elapsed()>=1500?[{}]:[]
 body.add(menu.add(pdf))
 const assign=location.assign
 location.assign=url=>{
  assign(url)
  if(url.endsWith('/search/view/target'))location.pathname='/c/test/viewer/pdf/target'
 }
 performance.getEntriesByType=type=>type==='resource'&&location.pathname==='/c/test/viewer/pdf/target'?[{name:cds}]:[]
 lib.collect=async()=>new Uint8Array(10)
 const source=await lib.run(row,ctl.signal)
 assert.equal(source.bytes.length,10)
 assert.deepEqual(opened,[base+'/search/view/target'])
 assert.equal(clicked,1)
})
test('EBSCO result with a heading and no record link can use its own menu, never a page-wide PDF',async t=>{
 const {body,el,inspect,step,paper,base,clicks}=ebscoResults(t)
 const box=el('article',paper.title).add(el('h3',paper.title),el('button','Access options'))
 body.add(box,el('a','PDF',{href:base+'/viewer/pdf/other'}))
 const e=await inspect()
 assert.equal(e.ebscoStep,'options')
 assert.equal(await step(e),true)
 box.add(el('button','PDF Full Text'))
 assert.equal(await step(await inspect({menuOpened:true})),true)
 assert.deepEqual(clicks,['Access options','PDF Full Text'])
})
