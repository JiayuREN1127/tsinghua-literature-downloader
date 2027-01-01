// Only observe new downloads while a known, matched article is being transferred.
// Do not serialize request addresses, inspect old downloads or change other filenames.
export const downloadGrant={permissions:['downloads']}
export async function hasGrant(){
 return !!(await chrome.permissions?.contains(downloadGrant).catch(()=>false))
}
const domain=(host,s)=>host===s||host.endsWith('.'+s)
function checkLink(raw,job){
 try{
  const u=new URL(raw)
  if(u.protocol!=='https:'||u.username||u.password||u.port)return false
  const path=decodeURIComponent(u.pathname).toLowerCase()
  if(job.db==='wiley'){
   if(!domain(u.hostname,'onlinelibrary.wiley.com'))return false
   return ['pdfdirect','pdf','epdf'].some(type=>path==='/doi/'+type+'/'+job.doi.toLowerCase())
  }
  if(job.db==='nature')return u.hostname==='www.nature.com'&&/^10\.1038\/d41586-\d{3}-\d{5}-[a-z0-9]$/i.test(job.doi)&&
   path==='/articles/'+job.doi.toLowerCase().split('/')[1]+'.pdf'
  if(job.db!=='sciencedirect'||!job.pii||!/^[a-z0-9]+$/i.test(job.pii))return false
  const id=job.pii.toLowerCase()
  if(domain(u.hostname,'sciencedirect.com'))return path.endsWith('/pii/'+id+'/pdfft')||path.endsWith('/pii/'+id+'/pdf')
  return domain(u.hostname,'sciencedirectassets.com')&&path.endsWith('/1-s2.0-'+id+'/main.pdf')
 }catch{return false}
}
export function matchesDownload(item,job,begin){
 if(!Number.isSafeInteger(item.id)||item.incognito||item.byExtensionId||item.state==='interrupted')return false
 if(!item.startTime||!(Date.parse(item.startTime)>=begin-1000))return false
 if(item.mime&&!/^(application\/(pdf|x-pdf|octet-stream|force-download|download)|binary\/octet-stream)\b/i.test(item.mime))return false
 if(item.finalUrl){
  try{
   const u=new URL(item.finalUrl)
   const domains=job.db==='nature'?['nature.com']:job.db==='wiley'?['wiley.com','wileyassets.com']:['sciencedirect.com','sciencedirectassets.com']
   if(u.protocol!=='https:'||u.username||u.password||u.port||!domains.some(d=>domain(u.hostname,d)))return false
  }catch{return false}
 }
 return checkLink(item.url,job)||checkLink(item.finalUrl,job)
}
export function destination(job){
 const key=job.db==='sciencedirect'?job.pii:job.doi
 return 'TLD-'+String(key).replace(/[^A-Za-z0-9._-]/g,'_').slice(0,74)+'-'+crypto.randomUUID().slice(0,12)+'.pdf'
}
export async function watchDownload(job,open,{signal,timeout=68000,api=chrome.downloads}={}){
 if(signal?.aborted)return {status:'stopped'}
 if(!api?.onDeterminingFilename||!api?.onChanged)return {status:'unavailable'}
 const name=destination(job)
 let id=null,done=false,timer,finish
 const result=new Promise(resolve=>{finish=value=>{
  if(done)return
  done=true
  clearTimeout(timer)
  api.onDeterminingFilename.removeListener(suggestName)
  api.onChanged.removeListener(changed)
  signal?.removeEventListener('abort',stop)
  resolve(value)
 }})
 const stop=()=>finish({status:'stopped'})
 const start=Date.now()
 function suggestName(item,suggest){
  if(done||id!==null||!matchesDownload(item,job,start)){suggest();return}
  id=item.id
  suggest({filename:'TLD/'+name,conflictAction:'uniquify'})
 }
 function changed(delta){
  if(done||id===null||delta.id!==id)return
  if(delta.error?.current||delta.state?.current==='interrupted')return finish({status:'interrupted'})
  if(delta.state?.current==='complete')finish({status:'complete',name})
 }
 api.onChanged.addListener(changed)
 try{api.onDeterminingFilename.addListener(suggestName)}
 catch{api.onChanged.removeListener(changed);return {status:'unavailable'}}
 signal?.addEventListener('abort',stop,{once:true})
 timer=setTimeout(()=>finish({status:id===null?'no_file':'incomplete'}),timeout)
 Promise.resolve().then(()=>!done&&open()).then(ok=>{if(!ok)finish({status:'no_link'})},()=>finish({status:'no_link'}))
 return result
}

// Runs only in the specific article tab. The target is derived from a matching
// DOI or an actual article PDF anchor. Neither job nor link is taken from a site.
export function startPublisher(job){
 const host=location.hostname
 if(location.protocol!=='https:'||location.port)return false
 const text=document.title+' '+(document.body?.innerText||'').slice(0,3400)
 if(/just a moment|verify you are human|are you a robot|captcha challenge|security verification|统一身份认证|人机验证|access denied/i.test(text))return false
 const meta=document.querySelector('meta[name="citation_doi"]')?.content?.trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'')
 const doi=job.doi.toLowerCase()
 if(meta&&meta!==doi)return false
 const source=decodeURIComponent(location.pathname).toLowerCase()
 const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
 const title=normalize(job.title)
 if(!meta&&!source.endsWith('/'+doi)&&!text.toLowerCase().includes(doi)&&!(title.length>=12&&normalize(text).includes(title)))return false
 if(job.db==='wiley'){
  if(job.host&&host!==job.host)return false
  if(!/(^|\.)onlinelibrary\.wiley\.com$/.test(host)||!/^10\.\d{4,9}\/[^\s?#]+$/.test(doi))return false
  const parts=job.doi.split('/')
  if(parts.some(s=>!s||s==='.'||s==='..'))return false
  const a=document.createElement('a')
  a.href=location.origin+'/doi/pdfdirect/'+parts.map(encodeURIComponent).join('/')+'?download=true'
  a.target=job.sameTab?'_self':'_blank';a.rel='noopener'
  document.body.append(a);a.click();a.remove()
  return true
 }
 if(job.db==='nature'){
  if(host!=='www.nature.com'||!/^10\.1038\/d41586-\d{3}-\d{5}-[a-z0-9]$/.test(doi)||source!=='/articles/'+doi.split('/')[1])return false
  const a=Array.from(document.links).find(a=>a.href.split(/[?#]/)[0]===location.origin+source+'.pdf'&&a.getClientRects().length)
  if(!a)return false
  a.click()
  return true
 }
 if(job.db!=='sciencedirect'||!/(^|\.)sciencedirect\.com$/.test(host)||!job.pii)return false
 const pii=job.pii.toLowerCase()
 if(!/^[a-z0-9]+$/.test(pii)||!source.split('/').includes(pii))return false
 const a=Array.from(document.links).find(link=>{
  try{
   const u=new URL(link.href)
   const id=u.pathname.match(/\/pii\/([a-z0-9]+)\/(?:pdfft|pdf)\/?$/i)?.[1]
   return u.origin===location.origin&&!u.username&&!u.password&&id?.toLowerCase()===pii&&
    /(?:view|download)\s*pdf/i.test([link.innerText,link.textContent,link.getAttribute('aria-label')].join(' '))
  }catch{return false}
 })
 if(!a)return false
 if(!job.sameTab&&a.target==='_blank'){a.click();return true}
 const link=document.createElement('a')
 link.href=a.href;link.target=job.sameTab?'_self':'_blank';link.rel='noopener'
 document.body.append(link);link.click();link.remove()
 return true
}
