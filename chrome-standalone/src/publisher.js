// These sites may hand off to a separate file server or require an actual
// download link. Only a task's article page may supply a target.
export const nativeSites=new Set(['nature','springer','tandfonline','proquest','oxford','jstor'])

// Serialized by chrome.scripting. Resolve the target twice: once to arm the
// listener, again just before following it, to detect a changed tab or link.
export function articleTarget({db,host,doi,title,expected,sameTab}){
 if(location.protocol!=='https:'||location.port||location.hostname!==host)return null
 const body=(document.body?.innerText||'').slice(0,3500)
 if(/just a moment|client challenge|checking your browser|verify you are human|are you a robot|captcha challenge|security verification|access denied|no full text available|统一身份认证|人机验证/i.test(document.title+' '+body))return null
 const meta=k=>document.querySelector('meta[name="'+k+'"]')?.content?.trim()||''
 const actual=(meta('citation_doi')||meta('dc.identifier').match(/10\.\d{4,9}\/\S+/i)?.[0]||'').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').toLowerCase()
 const norm=v=>String(v||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
 const key=norm(title),id=doi.toLowerCase()
 if(!/^10\.\d{4,9}\/[^\s?#\\]+$/.test(id)||id.split('/').some(s=>!s||s==='.'||s==='..'))return null
 const named=key.length>=12&&[meta('citation_title'),document.querySelector('h1')?.innerText,document.title].some(v=>norm(v).includes(key))
 if(actual?actual!==id:!named&&!body.toLowerCase().includes(id))return null
 const origin=location.origin
 const links=Array.from(document.links)
 function valid(raw,check){
  try{
   const u=new URL(raw,origin)
   return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&check(u,decodeURIComponent(u.pathname).toLowerCase())
  }catch{return false}
 }
 const same=(a,path)=>valid(a.href,(u,p)=>u.origin===origin&&path===p)
 let link='',anchor
 if(db==='nature'&&/(^|\.)nature\.com$/.test(host)&&id.startsWith('10.1038/')){
  const path='/articles/'+id.slice(8)
  anchor=links.find(a=>same(a,path+'.pdf')&&a.getClientRects().length)
  // Some Nature article templates declare a PDF without rendering a button.
  if(!anchor&&actual===id&&location.pathname.toLowerCase()===path){
   const declared=meta('citation_pdf_url')||document.querySelector('link[rel="alternate"][type="application/pdf"]')?.href
   if(declared&&same({href:declared},path+'.pdf'))link=new URL(declared,origin).href
  }
 }else if(db==='springer'&&['link.springer.com','rd.springer.com'].includes(host)){
  anchor=links.find(a=>same(a,'/content/pdf/'+id+'.pdf'))
 }else if(db==='tandfonline'&&/(^|\.)tandfonline\.com$/.test(host)){
  if(!links.some(a=>['pdf','epdf','pdfdirect'].some(k=>same(a,'/doi/'+k+'/'+id))))return null
  link=origin+'/doi/pdf/'+doi.split('/').map(encodeURIComponent).join('/')+'?download=true'
 }else if(db==='proquest'&&/(^|\.)proquest\.com$/.test(host)){
  anchor=links.find(a=>valid(a.href,(u,p)=>u.hostname==='media.proquest.com'&&/^\/media\/hms\/(?:pft|obj)\/.+/.test(p)))
 }else if(db==='oxford'&&host==='academic.oup.com'){
  const ok=s=>s&&valid(s,(u,p)=>u.origin===origin&&p.includes('/article-pdf/'))
  const primary=meta('citation_pdf_url')
  // Oxford's visible PDF action may include a query string absent from metadata.
  const code=id.match(/^10\.1093\/[\w.-]+\/([\w.-]+)$/)?.[1]
  const buttons=links.filter(a=>ok(a.href)&&a.getClientRects?.().length&&
   /\bpdf\b/i.test([a.innerText,a.getAttribute?.('aria-label'),a.getAttribute?.('title')].join(' '))&&
   valid(a.href,(u,p)=>code&&p.endsWith('/'+code+'.pdf')||ok(primary)&&u.pathname===new URL(primary,origin).pathname))
  if(buttons.length&&new Set(buttons.map(a=>a.href)).size===1)anchor=buttons[0]
  else if(ok(primary))link=new URL(primary,origin).href
  else{
   const found=[...new Set(links.filter(a=>ok(a.href)).map(a=>a.href))]
   if(found.length===1)link=found[0]
  }
 }else if(db==='jstor'&&/(^|\.)jstor\.org$/.test(host)){
  if(document.querySelector('terms-and-conditions-pharos-button'))return null
  const stable=location.pathname.match(/^\/stable\/(\d+)\/?$/)?.[1]
  if(!stable||id.startsWith('10.2307/')&&id!=='10.2307/'+stable)return null
  const path='/stable/pdf/'+stable+'.pdf'
  anchor=links.find(a=>same(a,path))
  if(!anchor&&/access provided by.*tsinghua|open access|full access|清华大学/i.test(body))link=origin+path
 }
 if(anchor)link=anchor.href
 if(!link)return null
 if(!expected)return link
 if(link!==expected)return false
 if(anchor&&(db==='proquest'||db==='nature'||db==='oxford'||anchor.target==='_blank')){
  const target=anchor.target
  if(sameTab)anchor.target='_self'
  try{anchor.click()}finally{if(sameTab)anchor.target=target}
 }
 else{
  const a=document.createElement('a')
  a.href=link;a.target=sameTab?'_self':'_blank';a.rel='noopener'
  document.body.append(a);a.click();a.remove()
 }
 return true
}

const hosts={
 nature:['nature.com','springernature.com'],
 springer:['springer.com','springernature.com','springerassets.com'],
 tandfonline:['tandfonline.com','taylorfrancis.com'],
 proquest:['proquest.com'],oxford:['oup.com','silverchair-cdn.com'],
 jstor:['jstor.org']
}
export function matchesLink(item,job,start){
 if(!nativeSites.has(job.db)||!Number.isSafeInteger(item.id)||item.incognito||item.byExtensionId||item.state==='interrupted')return false
 if(!(Date.parse(item.startTime)>=start-1000))return false
 if(item.mime&&!/^(application\/(pdf|x-pdf|octet-stream|force-download|download)|binary\/octet-stream)\b/i.test(item.mime))return false
 try{
  const parse=s=>{
   const u=new URL(s)
   if(u.protocol!=='https:'||u.username||u.password||u.port)throw Error()
   u.hash=''
   return u
  }
  const expected=parse(job.link),source=parse(item.url),final=item.finalUrl?parse(item.finalUrl):source
  const trusted=u=>hosts[job.db].some(h=>u.hostname===h||u.hostname.endsWith('.'+h))
  if(!trusted(expected))return false
  // Oxford's signed watermark redirect may itself be the reported source.
  // Bind both ends to this paper, never to an arbitrary Silverchair download.
  const watermark=u=>/^watermark\d{2}\.silverchair\.com$/.test(u.hostname)
  if(job.db==='oxford'&&(watermark(source)||watermark(final))){
   const code=job.doi?.match(/^10\.1093\/[\w.-]+\/([\w.-]+)$/i)?.[1]?.toLowerCase()
   if(!code||expected.hostname!=='academic.oup.com'||!expected.pathname.includes('/article-pdf/')||
      !expected.pathname.toLowerCase().endsWith('/'+code+'.pdf'))return false
   const stamp=u=>watermark(u)&&u.pathname.toLowerCase()==='/'+code+'.pdf'
   return (source.href===expected.href||stamp(source))&&stamp(final)
  }
  return trusted(final)&&source.href===expected.href
 }catch{return false}
}
