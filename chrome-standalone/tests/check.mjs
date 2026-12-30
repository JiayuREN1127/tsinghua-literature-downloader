import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import os from 'node:os'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
const dir=path.resolve(process.argv[2]||path.join(root,'dist/TLD-Chrome-1.0.0'))
const load=f=>import(pathToFileURL(path.join(dir,f)))
const {Library,holdings,allowed,safePaper}=await load('library.js')
const {checkPDF,csvReport}=await load('files.js')
const {readInput}=await load('records.js')
const {inPage}=await load('page.js')
for(const fmt of ['Hex','Base64']){
 Uint8Array.prototype['to'+fmt]??=function(){return Buffer.from(this).toString(fmt.toLowerCase())}
 Uint8Array['from'+fmt]??=s=>new Uint8Array(Buffer.from(s,fmt.toLowerCase()))
}
const title='Organizational Learning in Research Teams'
const doi='10.1000/demo'
test('Chrome MV3 has only scripting and the existing institution and publisher list',()=>{
 const m=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')))
 const prev=JSON.parse(fs.readFileSync(path.join(root,'../desktop/chrome/manifest.json')))
 assert.deepEqual(m.permissions,['scripting'])
 assert.deepEqual(m.host_permissions,prev.host_permissions)
 assert.equal(m.manifest_version,3)
 assert.equal(m.incognito,'not_allowed')
 for(const f of fs.readdirSync(dir).filter(f=>/\.js$/.test(f))){
  const s=fs.readFileSync(path.join(dir,f),'utf8')
  assert.doesNotMatch(s,/connectNative|sendNativeMessage|node:|127\.0\.0\.1|localhost|chrome\.cookies|chrome\.downloads|chrome\.debugger/)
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
