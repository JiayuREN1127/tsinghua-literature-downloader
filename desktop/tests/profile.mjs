import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawn,spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'

const dir=process.env.TEST_DIR
const load=x=>import(pathToFileURL(path.join(process.env.ENGINE,x)))
const {Profile,origin,install,registered,frame,hostName}=await load('profile.mjs')
const {run}=await load('worker.mjs')
const ext=path.join(process.env.ENGINE,'../ChromeExtension')
const host=path.join(ext,'../ChromeHost')
const manifest=JSON.parse(fs.readFileSync(path.join(ext,'manifest.json')))
const doi='10.1000/demo',title='Organizational Learning in Research Teams'
const alma='tsinghua.alma.exlibrisgroup.com.cn'
const pdf=fs.readFileSync(path.join(dir,'good.pdf'))
const check=async ok=>{
 for(let i=0;i<140&&!ok();i++)await delay(40)
 assert.ok(ok())
}
test('Host registration, origin check, compact native frames, no broad permissions',()=>{
 assert.equal(registered(),false)
 const target=install()
 assert.equal(install(),target)
 assert.equal(registered(),true)
 assert.deepEqual(manifest.permissions,['nativeMessaging','scripting'])
 assert.equal(manifest.incognito,'not_allowed')
 assert.ok(manifest.host_permissions.every(p=>p.startsWith('https://')&&!p.startsWith('https://*/')))
 const conf=JSON.parse(fs.readFileSync(path.join(process.env.HOME,'Library/Application Support/Google/Chrome/NativeMessagingHosts',hostName+'.json')))
 assert.deepEqual(conf.allowed_origins,[origin])
 assert.equal(fs.realpathSync(conf.path),fs.realpathSync(host))
 assert.equal(spawnSync(host,['chrome-extension://unapproved/'],{timeout:2500}).status,1)
 assert.throws(()=>frame({text:'x'.repeat(1100000)}))
})
test('No silent fallback to a different profile',async()=>{
 const b=new Profile(()=>{})
 await assert.rejects(b.open(),/Chrome/)
 assert.equal(b.active,false)
})
test('Real native host + MV3 service + fixture publisher + queue and PDFKit', {timeout:21000},async t=>{
 const b=new Profile(()=>{})
 await b.listen()
 let count=20,p,windowCount=0,requests=0
 const events={},tabs=new Map([[2,{id:2,windowId:1}]])
 const listener=k=>({addListener:f=>events[k]=f})
 const oldFetch=globalThis.fetch
 t.after(()=>{b.shutdown();p?.kill();globalThis.fetch=oldFetch;delete globalThis.chrome})
 const native=()=>{
  const proc=spawn(host,[origin],{stdio:['pipe','pipe','ignore']});p=proc
  let buf=Buffer.alloc(0)
  const port={
   postMessage:m=>{const data=frame(m);proc.stdin.write(data.subarray(0,2));proc.stdin.write(data.subarray(2))},
   disconnect:()=>proc.stdin.end(),
   onMessage:listener('native'),onDisconnect:listener('disconnect')
  }
  proc.stdout.on('data',chunk=>{
   buf=Buffer.concat([buf,chunk])
   while(buf.length>=4){
    const n=buf.readUInt32LE(0)
    if(buf.length<4+n)return
    const msg=JSON.parse(buf.subarray(4,n+4));buf=buf.subarray(n+4)
    events.native(msg)
   }
  })
  return port
 }
 globalThis.chrome={
  runtime:{getURL:p=>origin+p,id:origin.split('/')[2],getManifest:()=>manifest,
   connectNative:n=>{assert.equal(n,hostName);return native()},sendMessage:async()=>{},onMessage:listener('local')},
  action:{onClicked:listener('click'),setBadgeText(){},setBadgeBackgroundColor(){}},
  windows:{onRemoved:listener('windowClosed'),create:async opts=>{assert.equal(opts.incognito,false);windowCount++;return {id:9}},update:async id=>assert.equal(id,9)},
  tabs:{onRemoved:listener('remove'),onDetached:listener('detach'),get:async id=>tabs.get(id),
   create:async opts=>{assert.equal(opts.windowId,9);const tab={...opts,id:++count};tabs.set(count,tab);return tab},
   remove:async id=>tabs.delete(id),update:async id=>assert.notEqual(id,2)},
  scripting:{executeScript:async ({target,func,args,world})=>{
   assert.equal(world,'ISOLATED')
   const tab=tabs.get(target.tabId)
   assert.notEqual(tab.id,2)
   const provider=tab.selected,host=provider?'sms.onlinelibrary.wiley.com':alma
   const loc={hostname:host,protocol:'https:',origin:'https://'+host,assign:()=>{tab.selected=true}}
   globalThis.location=loc
   globalThis.document={title:provider?title:'Library',body:{innerText:provider?'Full Access':'Wiley Online Library'},
    links:provider?[{href:loc.origin+'/doi/pdf/'+doi,innerText:'Download PDF'}]:[{href:loc.origin+'/view/action/uresolver?x=1',innerText:'Wiley Online Library'}],
    querySelector:q=>q.includes('citation_doi')&&provider?{content:doi}:null}
   return [{result:await func(...args)}]
  }}
 }
 globalThis.fetch=async url=>{
  requests++
  assert.equal(url,'https://sms.onlinelibrary.wiley.com/doi/pdfdirect/10.1000/demo?download=true')
  return new Response(Buffer.concat([pdf,Buffer.alloc(405000,32)]),{headers:{'Content-Type':'application/pdf'}})
 }
 await load('../ChromeExtension/service.js')
 await events.click({id:2})
 await check(()=>b.active)
 await events.click({id:2})
 assert.equal(windowCount,1)
 await assert.rejects(b.call('close',{tab:2}),{code:'not_owned'})
 await assert.rejects(b.create('https://example.com/'),{code:'invalid_target'})
 const moved=await b.create('https://'+alma+'/view/uresolver/86THU_INST/openurl?rft_id=info:doi/10.1000/test')
 events.detach(moved)
 assert.equal(await b.tabExists(moved),false)
 await assert.rejects(b.focus(moved),{code:'not_owned'})
 const second=spawn(host,[origin])
 second.stdin.write(frame({hello:origin,version:manifest.version}))
 const [value]=await once(second.stdout,'data')
 second.stdin.end()
 assert.equal(JSON.parse(value.subarray(4)).error,'busy')
 const eventsOut=[]
 const [row]=await run({papers:[{doi,title}],output:dir},b,new AbortController().signal,v=>eventsOut.push(v))
 assert.equal(row.status,'success',JSON.stringify(row.attempts))
 assert.equal(row.identity,'doi_title')
 assert.equal(row.source_database,'wiley')
 assert.equal(requests,1)
 assert.deepEqual([...tabs.keys()],[2,moved])
 const original=await b.create('https://'+alma+'/view/uresolver/86THU_INST/openurl?rft_id=info:doi/'+doi)
 tabs.get(original).selected=true
 assert.equal(await b.inspect(original,'openPaper',{doi,title},{db:'wiley'}),true)
 const opened=tabs.get(count)
 assert.equal(opened.url,'https://sms.onlinelibrary.wiley.com/doi/pdf/'+doi)
 assert.equal(opened.openerTabId,original)
 assert.equal(opened.active,true)
 await assert.rejects(b.call('close',{tab:opened.id}),{code:'not_owned'})
 assert.equal(await b.inspect(original,'openPaper',{doi:'10.1000/different',title},{db:'wiley'}),false)
 assert.equal(count,opened.id)
 events.windowClosed(9)
 await check(()=>!b.active)
 assert.equal(b.tasks.size,0)
 assert.equal(b.gates.size,0)
})
test('Challenge and mismatched article cannot trigger PDF transfer',async()=>{
 const {inPage}=await load('../ChromeExtension/page.js')
 globalThis.location={hostname:'www.sciencedirect.com',protocol:'https:',origin:'https://www.sciencedirect.com',pathname:'/science/article/pii/S123'}
 globalThis.document={title:'ScienceDirect',body:{innerText:'Are you a robot?'},links:[{textContent:'View PDF',href:'https://www.sciencedirect.com/pii/S123/pdf'}],querySelector:()=>({content:doi})}
 const params={db:'sciencedirect',doi,title}
 assert.equal((await inPage({...params,op:'inspect'}))[2].challenge,true)
 assert.equal(await inPage({...params,op:'pdf'}),0)
 document.body.innerText='Full access'
 assert.equal(await inPage({...params,op:'pdf',doi:'10.1000/other'}),0)
})
test('Reader PDF button uses an exact ScienceDirect PII on the current site, never a challenge or unrelated PDF',async()=>{
 const {inPage}=await load('../ChromeExtension/page.js')
 const origin='https://www.sciencedirect.com'
 globalThis.location={hostname:'www.sciencedirect.com',protocol:'https:',origin,pathname:'/science/article/pii/S123'}
 const url=origin+'/science/article/pii/S123/pdfft?test=1'
 globalThis.document={title,body:{innerText:title},querySelector:q=>q.includes('citation_doi')?{content:doi}:null,
  links:['https://example.invalid/pii/S123/pdfft',origin+'/pii/S1234/pdf',origin+'/pii/S000/pdf?pii=S123'].map(href=>({textContent:'View PDF',href}))}
 const params={db:'sciencedirect',doi,title,op:'openPaper'}
 assert.equal(await inPage(params),null)
 document.links.push({textContent:'View PDF. Opens in a new window.',href:url})
 assert.equal(await inPage(params),url)
 assert.equal(await inPage({...params,doi:'10.1000/other'}),null)
 document.body.innerText='Are you a robot?'
 assert.equal(await inPage(params),null)
})
test('Wiley OpenAthens prompt is a login step, not proof of full access',async()=>{
 const {inPage}=await load('../ChromeExtension/page.js')
 const origin='https://sms.onlinelibrary.wiley.com'
 globalThis.location={hostname:'sms.onlinelibrary.wiley.com',protocol:'https:',origin,pathname:'/doi/full/'+doi}
 const url=origin+'/doi/pdf/'+doi
 globalThis.document={title,body:{innerText:'Get access to the full version of this article. Access through Tsinghua University (OpenAthens)'},querySelector:q=>q.includes('citation_doi')?{content:doi}:null,
  links:[{href:origin+'/doi/pdf/'+doi+'2'},{href:'https://example.invalid/doi/pdf/'+doi}]}
 const params={db:'wiley',doi,title,op:'openPaper'}
 const [c,p,e]=await inPage({...params,op:'inspect'})
 assert.ok(e.login&&!p.fullAccess&&!c.access)
 assert.equal(await inPage(params),null)
 document.links.push({href:url})
 assert.equal(await inPage(params),url)
 document.title='Just a moment...'
 assert.equal(await inPage(params),null)
})

test('Mac inbox reader rejects stale files, non-PDF data, links and path traversal',async()=>{
 const {readNewPDF}=await load('profile.mjs')
 const folder=path.join(process.env.HOME,'Downloads','TLD')
 assert.ok(path.basename(process.env.HOME).startsWith('tld-home.'))
 fs.mkdirSync(folder,{recursive:true})
 const name='TLD-test-a3ffe512-eee.pdf',file=path.join(folder,name)
 const start=Date.now()
 fs.writeFileSync(file,pdf)
 assert.deepEqual(readNewPDF(name,start),pdf)
 assert.throws(()=>readNewPDF(name,start+60000))
 assert.throws(()=>readNewPDF('../'+name,start))
 fs.writeFileSync(file,'<html>login</html>')
 assert.throws(()=>readNewPDF(name,start))
 const link='TLD-link-a3ffe512-fff.pdf'
 fs.symlinkSync(path.join(dir,'good.pdf'),path.join(folder,link))
 assert.throws(()=>readNewPDF(link,start))
})
