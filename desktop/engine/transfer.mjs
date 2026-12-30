import fs from 'node:fs'
import path from 'node:path'
import {get} from './vendor/actions/index.mjs'
import {sleep} from './bridge.mjs'
import {verify} from './verify.mjs'
import {providerFor} from './vendor/scripts/route-papers.mjs'
const fail=(code,extras={})=>Object.assign(Error(code),{code,...extras})
const state=String.raw`(()=>{const s=document.title+" "+(document.body?.innerText||"").slice(0,800)
 if(document.querySelector('terms-and-conditions-pharos-button')||/verify you are human|just a moment|统一身份认证|人机验证|登录您的机构/i.test(s))return "human"
 if(/access denied|not available through/i.test(s))return "no_access"
 if(document.contentType==="application/pdf"||document.querySelector('embed[type="application/pdf"]'))return "inline"
 return "waiting"})()`
const safeSize=n=>Number.isSafeInteger(n)&&n>=5&&n<=300000000
async function direct(b,tab,plan,left){
 const u=new URL(plan.url)
 if(u.protocol!=='https:'||!((u.hostname==='www.pnas.org'&&/^\/doi\/pdf\/10\.1073\/pnas\.[0-9a-z.-]+$/i.test(u.pathname))||u.hostname==='sage.cnpereading.com'||/(?:^|\.)ebscohost\.com$|(?:^|\.)ebsco\.com$/i.test(u.hostname)))throw fail('wrong_provider')
 try{
  const meta=await b.evaluate(tab,`(async()=>{const r=await fetch(${JSON.stringify(u.href)},{credentials:${JSON.stringify(plan.credentials==='omit'?'omit':'same-origin')},signal:AbortSignal.timeout(${left()})});if(!r.ok)return 0;window.__tldPDF=new Uint8Array(await r.arrayBuffer());return window.__tldPDF.length})()`,left())
  if(!safeSize(meta))throw fail('download_failed')
  const chunks=[]
  for(let offset=0;offset<meta;offset+=262144){
   const s=await b.evaluate(tab,`(()=>{const a=window.__tldPDF.subarray(${offset},${offset+262144});let s='';for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s)})()`,left())
   chunks.push(Buffer.from(s,'base64'))
  }
  const data=Buffer.concat(chunks)
  if(data.length!==meta)throw fail('incomplete')
  return data
 }finally{await b.evaluate(tab,'delete window.__tldPDF',1200).catch(()=>{})}
}
async function native(b,tab,r,j,page,dir,left){
 let target=tab,keep=false
 try{
  const click=['nature','proquest'].includes(r.db)
  if(click)await b.monitor(target,dir)
  const plan=r.db==='jstor'?{mode:'navigate-download',url:page.pdfUrl}:
    await b.evaluate(tab,get(r.db).build({doi:j.doi,pii:page.pii||j.pii}),left())
  if(!plan||plan.found===false)throw fail('strategy_target_not_found')
  if(plan.mode==='navigate-download'){
   const url=new URL(plan.url)
   if(url.protocol!=='https:'||url.username||url.password||
    !(providerFor(url.hostname)===r.db || (r.db==='sciencedirect'&&/(^|\.)sciencedirectassets\.com$/.test(url.hostname))||
     (r.db==='wiley'&&url.hostname==='onlinelibrary.wiley.com')))throw fail('wrong_provider')
   target=await b.create('about:blank')
   const sid=await b.monitor(target,dir)
   b.send('Page.navigate',{url:url.href},sid,left()).catch(()=>{})
  }else if(!click||!plan.clicked)throw fail('strategy_target_not_found')
  while(left()){
   const w=b.watch
   if(!w||w.state==='canceled'||w.state==='ambiguous')throw fail('incomplete')
   if(w.state==='completed'&&/^[\da-f-]{20,64}$/i.test(w.guid)){
    const p=path.join(dir,w.guid)
    if(!fs.existsSync(p)){await sleep(120);continue}
    const stat=fs.lstatSync(p)
    if(!stat.isFile()||!safeSize(stat.size))throw fail('invalid_pdf')
    const bytes=fs.readFileSync(p)
    if(bytes.subarray(0,4).toString()!=='%PDF')throw fail('invalid_pdf')
    fs.unlinkSync(p)
    return bytes
   }
   if(!w.guid){
    const s=await b.evaluate(target,state,Math.min(3000,left())).catch(()=>null)
    if(s==='human'||s==='inline'){
     keep=true
     throw fail(s==='inline'?'inline_pdf':'verification_required',{human:true,tab:target})
    }
    if(s==='no_access')throw fail(s)
   }
   await sleep(400)
  }
 }finally{
  await b.reset()
  if(target!==tab&&!keep)await b.close(target).catch(()=>{})
 }
}
export async function transfer({proxy:b,out,j,r,page,end,protect,owned,release}){
 const left=()=>{
  const ms=end-Date.now()
  if(b.stopping)throw fail('cancelled')
  if(ms<=0)throw fail('transfer_timeout')
  return ms
 }
 const file=path.join(out,j.path)
 const dir=path.join(out,'.transfers')
 let bytes
 try{
  if(b.pdf)bytes=await b.pdf(page.tab,j,r,left)
  else if(r.db==='pnas'){
   if(!/^10\.1073\/pnas\.[0-9a-z.-]+$/i.test(j.doi))throw fail('wrong_provider')
   bytes=await direct(b,page.tab,{url:'https://www.pnas.org/doi/pdf/'+j.doi},left)
  }else if(['ebsco','sage'].includes(r.db)){
   const plan=await b.evaluate(page.tab,get(r.db).build({doi:j.doi}),left())
   if(!plan?.found||!plan.url)throw fail('strategy_target_not_found')
   bytes=await direct(b,page.tab,plan,left())
  }else{
   fs.mkdirSync(dir,{recursive:true,mode:0o700})
   bytes=await native(b,page.tab,r,j,page,dir,left)
  }
 }catch(e){
  if(e.human){
   owned.add(e.tab)
   if(!protect(e.tab,r.db))await release(e.tab)
   else b.attention=e.tab
   b.notify({type:'attention',id:j.id,db:r.db,reason:e.code})
  }
  throw e
 }
 if(bytes.subarray(0,4).toString()!=='%PDF')throw fail('invalid_pdf')
 fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600})
 b.notify({type:'progress',id:j.id,status:'checking',db:r.db})
 const v=await verify(j,file,r.db==='nature'?page.natureExcerpt:undefined)
 if(v.identity)return {...v,verified:true,action:r.db,trigger:'automatic'}
 if(['doi_conflict','invalid_pdf'].includes(v.failure_reason)){
  const folder=path.join(out,'review')
  fs.mkdirSync(folder,{recursive:true})
  const dest=path.join(folder,j.attempts.length+'-'+j.path)
  fs.copyFileSync(file,dest,fs.constants.COPYFILE_EXCL)
  fs.unlinkSync(file)
  throw fail(v.failure_reason)
 }
 throw fail('insufficient_identity',{review:true})
}
