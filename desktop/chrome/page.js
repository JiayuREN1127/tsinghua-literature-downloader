// Serialized by chrome.scripting.executeScript. All operations are local,
// fixed functions. No executable code or arbitrary fetch URL comes from the host.
export async function inPage(m){
 const host=location.hostname,origin=location.origin
 const alma='tsinghua.alma.exlibrisgroup.com.cn'
 const at=domain=>host===domain||host.endsWith('.'+domain)
 const db=at('onlinelibrary.wiley.com')?'wiley':at('sciencedirect.com')?'sciencedirect':
  host==='www.pnas.org'?'pnas':at('nature.com')?'nature':['link.springer.com','rd.springer.com'].includes(host)?'springer':
  at('tandfonline.com')?'tandfonline':host==='academic.oup.com'?'oxford':
  at('ebsco.com')?'ebsco':at('proquest.com')?'proquest':host==='sage.cnpereading.com'?'sage':
  at('jstor.org')?'jstor':''
 if(location.protocol!=='https:'||(!db&&host!==alma))return null
 if(m.op==='clear'){delete globalThis.__tldDocument;return true}
 if(m.op==='chunk'){
  const bytes=globalThis.__tldDocument
  if(!bytes||!Number.isInteger(m.offset)||m.offset<0||m.offset>=bytes.length)return null
  const part=bytes.subarray(m.offset,m.offset+393216)
  let text=''
  for(let i=0;i<part.length;i+=8192)text+=String.fromCharCode(...part.subarray(i,i+8192))
  return btoa(text)
 }
 const text=document.body?.innerText||'',head=text.slice(0,3500)
 const cloudflare=/just a moment|client challenge/i.test(document.title)||/checking your browser|performing security verification|正在进行安全验证/i.test(head)
 const captcha=/verify you are human|are you a robot|captcha challenge|人机验证/i.test(head)
 const cas=/统一身份认证|Central Authentication Service/i.test(head)
 const access=/access provided by.*tsinghua|brought to you by.*tsinghua|full access|清华大学/i.test(head)
 const c={host,cloudflare,captcha,cas,access}
 const challenge=cloudflare||captcha||cas
 if(m.op==='classify')return c
 const links=[...document.links]
 const validService=a=>a&&/^https:\/\/tsinghua\.alma\.exlibrisgroup\.com\.cn\/view\/action\/uresolver/i.test(a.href)
 const name=a=>(a.innerText||'').trim().slice(0,140)
 if(m.op==='services'){
  if(host!==alma||challenge)return [[],c]
  if(m.standalone&&/no full text available|无可用全文/i.test(head))c.noHoldings=true
  const items=links.map((a,index)=>({a,index})).filter(({a})=>validService(a)&&!/license|show all|show less/i.test(name(a))).slice(0,40)
  let pos=0
  return [items.map(({a,index},i)=>{
   const label=name(a),start=text.indexOf(label,pos)
   let coverage=''
   if(start>=0){
    pos=start+label.length
    const end=items[i+1]?text.indexOf(name(items[i+1].a),pos):-1
    coverage=text.slice(pos,end<0?pos+420:end).split(/public notes|https?:/i)[0].trim().slice(0,420)
   }
   return {name:label,index,coverage}
  }),c]
 }
 if(m.op==='select'){
  const a=links[m.index]
  if(host!==alma||challenge||!validService(a)||name(a)!==m.name)return false
  location.assign(a.href);return true
 }
 if(!m.doi||!m.title||!db)return null
 const meta=k=>document.querySelector('meta[name="'+k+'"]')?.content?.trim()||''
 const actual=(meta('citation_doi')||meta('dc.identifier').match(/10\.\d{4,9}\/\S+/i)?.[0]||'').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').toLowerCase()
 const norm=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
 const heading=meta('citation_title')||document.querySelector('h1')?.innerText||document.title
 const doi=m.doi.toLowerCase(),title=norm(m.title)
 const named=title.length>=12 && [heading,document.title,head].some(v=>norm(v).includes(title))
 // Reader headings may truncate long titles. A prefix can identify a
 // candidate viewer, never override an explicit DOI or verify the saved PDF.
 const reader=m.standalone&&db==='ebsco'&&/\/viewer\/pdf\//i.test(location.pathname)
 const shortened=reader&&title.length>36&&[heading,document.title].some(s=>norm(s).startsWith(title.slice(0,36)))
 const matches=actual?actual===doi:named||head.toLowerCase().includes(doi)||!!shortened
 const pnasIndex=db==='pnas'&&/^\/toc\/pnas(?:\/|$)/i.test(location.pathname)&&!actual
 if(m.op==='pnasArticle'){
  if(!pnasIndex||challenge||/access denied/i.test(head)||!/^10\.1073\/pnas\.[0-9a-z.-]+$/i.test(doi))return false
  location.assign(origin+'/doi/'+doi)
  return true
 }
 const e={matches,pnasIndex,wrong:!!actual&&!matches,challenge,
  denied:/no full text available|access denied|content is not available within/i.test(head),
  login:/log in via an institution|sign in through your institution|登录您的机构/i.test(head),
  search:/^search results/i.test(document.title),
  author:meta('citation_author').slice(0,120),year:meta('citation_publication_date').match(/\b(?:19|20)\d\d\b/)?.[0],
  full:access||/open access/i.test(head)}
 if(m.standalone&&db==='ebsco')e.reader=!!reader
 // Rediscovery needs stronger evidence than a prefix in an owned viewer.
 // Never use search text, timing entries or the opener alone as identity.
 let identified=false
 if(reader&&host==='research.ebsco.com'&&!location.port&&!e.wrong){
  const id=location.pathname.match(/\/viewer\/pdf\/([\w.-]{1,96})\/?$/i)?.[1]
  const exact=title.length>=12&&[heading,document.title].some(s=>
   norm(s.replace(/\s*[-|–—:]\s*EBSCO.*$/i,''))===title)
  identified=!!id&&(actual===doi||exact||id===m.record&&shortened)
 }
 if(db==='wiley'){
  const institution=/access through\s+tsinghua university/i.test(head)
  if(!/full access/i.test(text)&&(/get access to the full version|institutional login|log in via your institution/i.test(head)||(!m.standalone&&institution)))e.login=true
  if(m.standalone){
   e.institution=institution
   // Wiley's ePDF reader can omit both citation metadata and access badges.
   // A download control is evidence only inside this DOI's own reader.
   let path=''
   try{path=decodeURIComponent(location.pathname).toLowerCase()}catch{}
   const reader=path.match(/^\/doi\/(?:epdf|pdf|pdfdirect)\/(.+)$/)
   e.wileyPreview=!!reader
   if(reader){
    e.wrong ||= reader[1]!==doi
    e.matches=!e.wrong
   }
   const visible=a=>a.getClientRects?.().length&&!a.disabled&&a.getAttribute?.('aria-disabled')!=='true'&&
    !a.closest?.('[hidden],[inert],[aria-hidden="true"]')&&a.checkVisibility?.({visibilityProperty:true,opacityProperty:true})!==false
   const same=(a,type)=>{
    try{
     const u=new URL(a.href)
     return !u.username&&!u.password&&u.origin===origin&&decodeURIComponent(u.pathname).toLowerCase()==='/doi/'+type+'/'+doi
    }catch{return false}
   }
   identified=!!reader&&e.matches&&!location.port
   let download
   if(identified&&!challenge&&!e.denied){
    const controls=[...links,...(document.querySelectorAll?.('button,[role="button"],[role="link"]')||[])]
    download=controls.find(a=>{
     if(!visible(a)||typeof a.click!=='function')return false
     const label=[a.innerText,a.textContent,a.getAttribute?.('aria-label'),a.getAttribute?.('title')].join(' ')
     if(!/\bdownload\s*(?:the\s+)?pdf\b|下载\s*PDF/i.test(label))return false
     const link=a.closest?.('a[href]')||a
     return !link.href||same(link,'pdfdirect')||same(link,'pdf')||same(link,'epdf')
    })
    e.wileyReader=!!download
    if(e.wileyReader)e.full=true
   }
   if(m.op==='readerPDF'){
    if(!e.wileyReader||host!==m.host||location.port||!/^10\.\d{4,9}\/[^\s?#\\]+$/.test(doi)||
       doi.split('/').some(s=>!s||s==='.'||s==='..'))return false
    // Preserve the reader's own handlers, session and signed parameters.
    download.click()
    return true
   }
   const viewer=!reader&&matches&&!challenge&&!e.denied&&links.find(a=>same(a,'epdf')&&visible(a))
   e.wileyViewer=!!viewer
   if(m.op==='wileyViewer'){
    if(!viewer||host!==m.host||location.port)return false
    location.assign(viewer.href)
    return true
   }
  }
 }
 if(m.op==='readerMatch'&&(!identified||db!==m.db||!m.standalone))return 0
 if(m.boundReader&&(!identified||db!==m.db))return m.op==='inspect'?[c,{},{wrong:true,readerChanged:true}]:null
 if(m.op==='live')return [host,e]
 function natureExcerpt(doi,title,standalone){
  if(location.hostname!=='www.nature.com'||!/^10\.1038\/d41586-\d{3}-\d{5}-[a-z0-9]$/i.test(doi))return ''
  const path='/articles/'+doi.split('/')[1]
  if(location.pathname!==path)return ''
  const meta=k=>document.querySelector('meta[name="'+k+'"]')?.content?.trim()||''
  const canon=document.querySelector('link[rel="canonical"]')?.href
  const declared=(meta('citation_doi')||meta('dc.identifier')||meta('prism.doi')).match(/10\.\d{4,9}\/\S+/i)?.[0]
  if(declared?declared.toLowerCase()!==doi.toLowerCase():canon!==location.origin+path)return ''
  const clean=s=>(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
  const named=clean(title).length>=12&&[meta('citation_title'),meta('dc.title'),document.querySelector('h1')?.innerText,document.title.replace(/\s*\|\s*Nature\s*$/i,'')].some(s=>clean(s)===clean(title))
  const linked=Array.from(document.links).some(a=>a.href.split(/[?#]/)[0]===location.origin+path+'.pdf'&&a.getClientRects().length)
  if(standalone){
   // Public teasers can confirm an existing print copy without a download link.
   // Exclude recommendations, references, neighbouring headlines and byline bios.
   const volume=meta('prism.volume')||meta('citation_volume')
   const page=meta('prism.startingPage')||meta('citation_firstpage')
   const print=!!declared&&!!volume&&!!page
   if(!print&&!(named&&linked))return ''
   const body=Array.from(document.querySelectorAll('.c-article-body p, [data-test="article-body"] p, .c-article-section__content p, article .article-item__body p, article p.article__teaser'))
    .filter(p=>p.getClientRects().length&&!p.closest('aside, nav, footer, [id^="ref-"], .c-article-references, .c-article-related-articles'))
    .map(p=>p.innerText).join('\n').slice(0,5000)
   return body?{body,doi:print?doi:'',volume,page,named,linked}:''
  }
  if(!named||!linked)return ''
  const paragraphs=document.querySelectorAll('.c-article-body p, [data-test="article-body"] p, .c-article-section__content p, article .article-item__body p, article p, main p')
  return Array.from(paragraphs).filter(p=>p.getClientRects().length).map(p=>p.innerText).join('\n').slice(0,5000)
 }
 const p={}
 let url=''
 const find=rx=>links.find(a=>rx.test(a.href))?.href||''
 const escaped=m.doi.split('/').map(encodeURIComponent).join('/')
 if(db==='wiley'){
  p.fullAccess=/full access/i.test(text)
  e.tf=!!find(/\/doi\/(?:e?pdf|pdfdirect)\//)
  if(m.standalone){
   // An institutional sign-in button alone does not establish entitlement.
   const labels=text.replace(/\b(?:get|request|purchase|buy|no|without)\s+full access\b/ig,'')
   p.fullAccess=/\bfull access\b/i.test(labels)
   e.full=!!e.wileyReader||p.fullAccess||/access provided by.*tsinghua|brought to you by.*tsinghua|open access|清华大学提供/i.test(labels.slice(0,3500))
   e.tf=links.some(a=>{
    try{
     const u=new URL(a.href)
     const path=decodeURIComponent(u.pathname).toLowerCase()
     return u.origin===origin&&!u.username&&!u.password&&['pdf','pdfdirect','epdf'].some(k=>path==='/doi/'+k+'/'+doi)
    }catch{return false}
   })
  }
  url=origin+'/doi/pdfdirect/'+escaped+'?download=true'
 }else if(db==='sciencedirect'){
  p.pii=m.pii||location.pathname.match(/\/pii\/([a-z0-9]+)/i)?.[1]
  const pdfLinks=links.filter(a=>/view\s*pdf|download\s*pdf/i.test([a.innerText,a.textContent,a.getAttribute?.('aria-label')].join(' ')))
  url=pdfLinks.find(a=>{
   if(!p.pii||!a.href)return false
   try{
    const u=new URL(a.href)
    const id=u.pathname.match(/\/pii\/([a-z0-9]+)\/(?:pdfft|pdf)\/?$/i)?.[1]
    return u.origin===origin&&!u.username&&!u.password&&id?.toUpperCase()===p.pii.toUpperCase()
   }catch{return false}
  })?.href
  p.viewPdfLinks=url?[{matchesPii:true}]:[]
 }else if(db==='pnas'){
  const paywall=/get full access to this article|purchase, subscribe, or recommend this article/i.test(text)
  if(paywall){e.login=true;e.full=false}
  const path='/doi/pdf/'+doi
  const link=links.find(a=>{
   try{
    const u=new URL(a.href)
    if(u.origin!==origin||decodeURIComponent(u.pathname).toLowerCase()!==path)return false
    if(!m.standalone)return true
    return !u.username&&!u.password&&a.getClientRects().length&&!a.closest?.('[hidden],[inert],[aria-hidden="true"]')&&
     a.getAttribute?.('aria-disabled')!=='true'&&a.checkVisibility?.({visibilityProperty:true,opacityProperty:true})!==false
   }catch{return false}
  })
  const exact=actual===doi||decodeURIComponent(location.pathname).toLowerCase().endsWith('/'+doi)
  if(exact&&/^10\.1073\/pnas\.[\da-z.-]+$/i.test(doi)&&matches){
   url=origin+'/doi/pdf/'+escaped
   if(m.standalone){
    // A generic offer may coexist with the signed-in article. A DOI, an
    // affiliation or a citation URL by itself is not proof of access.
    const institution=/(?:access (?:provided|granted) by|brought to you by)\s*:?\s*(?:tsinghua university|清华大学)/i.test(text)
    const badge=/(?:^|[\n|•])\s*(?:full access|open access|free access|free full text)\s*(?:$|[\n|•])/i.test(head)
    const visible=!!link
    e.pnasDocument=performance.timeOrigin
    e.pnasEvidence=(institution?1:0)|(badge?2:0)|(visible?4:0)
    e.full=badge&&(!paywall||institution||visible)||institution&&visible
    e.pnas=!challenge&&!e.denied&&(e.full||!paywall&&!e.login&&(visible||!!meta('citation_pdf_url')||!!actual||institution))
    if(e.pnas)e.login=false
   }else e.pnas=!paywall&&(!!link||!!meta('citation_pdf_url')||e.full||!!actual)
  }
 }else if(db==='nature'){
  const path='/articles/'+doi.split('/')[1]
  url=links.find(a=>a.href.split(/[?#]/)[0].toLowerCase()===origin+path+'.pdf'&&a.getClientRects().length)?.href
  if(!url&&m.standalone&&actual===doi&&location.pathname.toLowerCase()===path){
   const raw=meta('citation_pdf_url')||document.querySelector('link[rel="alternate"][type="application/pdf"]')?.href
   if(raw)try{
    const u=new URL(raw,origin)
    if(u.origin===origin&&!u.username&&!u.password&&u.pathname.toLowerCase()===path+'.pdf')url=u.href
   }catch{ /* Ignore malformed publisher metadata. */ }
  }
  e.naturePrint=!!(meta('prism.startingPage')||meta('citation_firstpage'))
  e.nature=!!url
  e.loaded=document.readyState==='complete'
  if((url||m.standalone)&&matches&&!challenge&&!e.denied&&m.op==='inspect')e.natureExcerpt=natureExcerpt(doi,m.title,m.standalone)
 }else if(db==='springer'){
  url=links.find(a=>a.href.toLowerCase().includes('/content/pdf/'+doi+'.pdf'))?.href
  e.springer=!!url
 }else if(db==='oxford'){
  url=find(/\/article-pdf\//);e.oxford=!!url
 }else if(db==='tandfonline'){
  e.tf=!!find(/\/doi\/(?:e?pdf|pdfdirect)\//);url=origin+'/doi/pdf/'+escaped+'?download=true'
 }else if(db==='proquest'){
  url=find(/^https:\/\/media\.proquest\.com\/media\/hms\/(PFT|OBJ)\//i)
  e.anchor=!!url
 }else if(db==='ebsco'){
  const search=m.standalone&&host==='research.ebsco.com'&&/\/(?:search\/)?(?:advanced-)?results\/?$/i.test(location.pathname)
  // A search page can contain the query title and resources from an earlier
  // reader in this document. Neither identifies an article.
  const resource=!search&&performance.getEntriesByType('resource').slice().reverse().find(x=>/^https:\/\/(?:[\w.-]+\.)?ebsco(?:host)?\.com\/(?:[^?#]*\/)?cds\/retrieve\?/i.test(x.name))
  url=resource?.name
  p.hasRecord=matches;e.cds=!!url
  if(m.standalone){
   const openurl=host==='openurl.ebsco.com'&&/\/openurl\/?$/i.test(location.pathname)
   if(openurl){
    const returned=new URLSearchParams(location.search).get('doi')?.trim().toLowerCase()
    if(returned&&returned!==doi){e.wrong=true;e.matches=false}
   }
   e.ebscoTransit=openurl||/\/(?:callback|login|webauth|sso)(?:\/|$)/i.test(location.pathname)
   // Cross-origin timing may hide the status. Never infer a numeric status
   // from article text or forward a signed resource URL to the desk.
   if(resource)e.resourceAt=performance.timeOrigin+resource.startTime
   const nav=performance.getEntriesByType('navigation')[0]?.responseStatus
   const status=[401,403,429]
   if(status.includes(nav))e.ebscoError={source:'页面',status:nav}
   else if(matches&&status.includes(resource?.responseStatus))e.ebscoError={source:'阅读器',status:resource.responseStatus}
   else if(!actual&&[document.title,document.querySelector('h1')?.innerText,text.length<300?text:'']
    .some(s=>/^(?:403\s*[:\-]?\s*)?Forbidden[.!]?$/i.test(s?.trim())))e.ebscoError={source:'页面',status:'Forbidden'}
   if(m.op==='ebscoRetry'){
    if(!e.ebscoError||e.ebscoError.status!==m.status||challenge||e.wrong||!m.page||m.page!==performance.timeOrigin)return false
    // A failed callback belongs to an earlier sign-in. A user retry must
    // start a new handoff for this DOI, never replay that callback.
    if(e.ebscoTransit){
     const u=new URL(m.resolver,origin)
     if(u.origin!=='https://'+alma||u.username||u.password||u.pathname!=='/view/uresolver/86THU_INST/openurl'||
        u.searchParams.get('rft_id')!=='info:doi/'+m.doi)return false
     location.replace(u.href)
     return 'resolver'
    }
    location.reload()
    return true
   }
   if(e.ebscoTransit&&['ebscoStep','ebscoViewer','pdf'].includes(m.op))return false
   if(e.ebscoError){
    e.ebscoError.page=performance.timeOrigin
    if(m.op==='ebscoViewer'||m.op==='ebscoStep')return false
    if(m.op==='pdf')return {ebscoError:e.ebscoError}
   }
   const detailPath=/\/(?:details?|view)\/([\w.-]{1,96})\/?$/i,viewerPath=/\/viewer\/pdf\/([\w.-]{1,96})\/?$/i
   const detail=host==='research.ebsco.com'&&location.pathname.match(detailPath)?.[1]
   if(search||detail){
    const visible=a=>a.getClientRects?.().length&&!a.disabled&&a.getAttribute?.('aria-disabled')!=='true'&&
     !a.closest?.('[hidden],[inert],[aria-hidden="true"]')&&a.checkVisibility?.({visibilityProperty:true,opacityProperty:true})!==false
    const all=(root,selector)=>Array.from(root?.querySelectorAll?.(selector)||[]).filter(visible)
    const label=a=>(a.innerText||a.textContent||'').trim()
    const labels=a=>[label(a),a.getAttribute?.('aria-label'),a.getAttribute?.('title')].filter(Boolean)
    const control='button,[role="button"],[role="menuitem"],[role="option"],[aria-haspopup]'
    const accessButton=a=>!a.href&&!a.closest?.('a[href]')&&labels(a).some(t=>/^(?:access options\b|获取选项|访问选项|全文选项|存取選項)/i.test(t))
    const pdfLabel=a=>labels(a).some(t=>/^(?:(?:view|open|read)\s+)?(?:pdf(?:\s+full\s*text)?|full\s*text\s*\(pdf\)|PDF\s*全文|全文\s*[\(（]PDF[\)）])$/i.test(t.trim()))
    const pdfButton=a=>!a.href&&!a.closest?.('a[href]')&&!a.querySelector?.('a[href],button')&&pdfLabel(a)
    const recordOf=(a,re)=>{
     try{
      const u=new URL(a.href)
      if(u.origin!==origin||u.username||u.password)return
      return u.pathname.match(re)?.[1]
     }catch{}
    }
    const unique=items=>items.length===1?items[0]:null
    let root=document,record=detail,detailLink
    e.ebscoPage=search?'search':'detail'
    if(search){
     e.search=true
     // A neighbouring result can carry its own full-text warning.
     e.denied=/access denied/i.test(head)
     const cards='article,[role="article"],[role="listitem"],li,[data-auto="result-item"],[data-auto="result"],[data-testid="result-item"]'
     const titles='h2,h3,h4,[role="heading"],[data-auto="result-title"],[data-testid="result-title"]'
     const details=links.filter(a=>visible(a)&&recordOf(a,detailPath))
     const results=new Map()
     let conflict=false
     // Only consider result headings and detail anchors, never the query box,
     // document title, or a PDF from another result.
     for(const item of [...details,...all(document,titles)]){
      if(item.closest?.('header[role="banner"],nav,[role="search"]'))continue
      let card=item.closest?.(cards)
      if(!card&&details.includes(item)){
       for(let node=item.parentElement;node&&node!==document.body;node=node.parentElement){
        if(details.some(a=>a!==item&&node.contains(a)))break
        if(all(node,control).some(accessButton)){card=node;break}
       }
      }
      if(!card&&!details.includes(item))continue
      card ||= item
      const anchors=details.filter(a=>a===card||card.contains(a))
      const ids=new Set(anchors.map(a=>recordOf(a,detailPath)))
      if(ids.size>1)continue
      const named=title.length>=12&&[...labels(item),...anchors.flatMap(labels)].some(t=>norm(t)===title)
      const values=[label(card),...all(card,'a[href]').map(a=>a.href)].join('\n').toLowerCase()
      const dois=new Set((values.match(/10\.\d{4,9}\/[^\s?#"'<>]+/gi)||[]).map(v=>v.replace(/[.,;:)\]]+$/,'')))
      if(dois.size&&(!dois.has(doi)||dois.size>1)){
       if(named)conflict=true
       continue
      }
      if(!named&&!dois.has(doi))continue
      if(/no full text available|content is not available within/i.test(label(card)))continue
      results.set(card,{card,anchor:anchors[0],id:[...ids][0],exact:dois.has(doi)})
     }
     const candidates=[...results.values()]
     const exact=candidates.filter(v=>v.exact)
     const hit=unique(exact.length?exact:candidates)
     e.matches=p.hasRecord=!!hit
     if(hit){
      root=hit.card;record=hit.id;detailLink=hit.anchor
     }else{
      e.ebscoIssue=candidates.length?'ambiguous':conflict?'conflict':'missing'
     }
    }
    const confirmed=search?e.matches:matches&&(actual===doi||norm(heading)===title&&title.length>=12)
    if(confirmed&&!challenge&&!e.wrong&&!e.denied&&!url&&!location.port){
     e.ebscoRecord=record
     const controls=all(root,control)
     const access=unique(controls.filter(accessButton))
     const scopes=[root]
     // React can render the menu outside the result. Follow only explicit
     // ARIA associations or a same-origin viewer for the very same record.
     if(access){
      for(const attr of ['aria-controls','aria-owns']){
       for(const id of (access.getAttribute(attr)||'').split(/\s+/)){
        const menu=id&&document.getElementById(id)
        if(menu&&visible(menu))scopes.push(menu)
       }
      }
      if(access.id)for(const menu of all(document,'[aria-labelledby]')){
       if(menu.getAttribute('aria-labelledby').split(/\s+/).includes(access.id))scopes.push(menu)
      }
     }
     const viewers=links.filter(a=>{
      if(!visible(a))return false
      const id=recordOf(a,viewerPath)||(pdfLabel(a)&&recordOf(a,/\/(?:search\/)?view\/([\w.-]{1,96})\/?$/i))
      return id&&(record?id===record:scopes.some(s=>s.contains(a)))&&a.href!==location.href
     })
     const viewer=unique([...new Set(viewers.map(a=>a.href))])
     const pdf=unique([...new Set(scopes.flatMap(s=>all(s,control)).filter(pdfButton))])
     const expanded=access?.getAttribute('aria-expanded')
     const menuOpen=expanded==='true'||(expanded==null&&scopes.slice(1).some(s=>label(s)||all(s,control).length))
     e.viewer=!!viewer
     e.ebscoOptions=!!access||!!pdf
     if(viewer)e.ebscoStep='viewer'
     else if(!viewers.length&&pdf)e.ebscoStep='pdf'
     else if(access&&!menuOpen&&!m.menuOpened)e.ebscoStep='options'
     else if(detailLink&&(!access&&!m.menuOpened||m.fallback))e.ebscoStep='detail'
     if(e.ebscoStep)e.login=false
     if(m.op==='ebscoStep'||m.op==='ebscoViewer'){
      if(m.op==='ebscoStep'&&m.expected!==record)return false
      const step=m.op==='ebscoViewer'?'viewer':m.step
      if(!step||step!==e.ebscoStep||(m.from&&m.from!==e.ebscoPage))return false
      if(step==='options')access.click()
      else if(step==='pdf')pdf.click()
      else location.assign(step==='detail'?detailLink.href:viewer)
      return true
     }
    }
   }
   if(m.op==='ebscoViewer'||m.op==='ebscoStep')return false
  }
 }else if(db==='sage'){
  for(const sc of document.scripts){
   const hit=sc.textContent.match(/\/storage\/sage\/journal\/[^"'\\\s]+\.pdf/i)
   if(hit){url=origin+hit[0];break}
  }
  p.isChinaMirror=true;p.pdfPath=!!url
 }else if(db==='jstor'){
  const id=location.pathname.match(/\/stable\/(\d+)/)?.[1]
  if(id)url=origin+'/stable/pdf/'+id+'.pdf'
  p.pdfUrl=!!url
  if(document.querySelector('terms-and-conditions-pharos-button'))e.challenge=true
 }
 if(m.op==='readerMatch')return !challenge&&!e.denied&&!e.ebscoError&&(e.wileyReader||e.cds)?2:1
 if(m.op==='inspect')return [c,p,e]
 // Only a user click in the Mac queue requests the article's own link.
 // The extension opens it in Chrome. No URL is forwarded to the native host.
 if(m.op==='openPaper'){
  if(!matches||e.challenge||e.denied||db!==m.db)return null
  if(db==='sciencedirect'||db==='nature'||db==='pnas'&&e.pnas)return url||null
  if(db!=='wiley')return null
  for(const path of ['pdf','pdfdirect','epdf']){
   const a=links.find(a=>{
    try{
     const u=new URL(a.href)
     return u.origin===origin&&!u.username&&!u.password&&
      decodeURIComponent(u.pathname).toLowerCase()==='/doi/'+path+'/'+doi
    }catch{return false}
   })
   if(a)return a.href
  }
  return null
 }
 if(m.op!=='pdf'||db!==m.db||!matches||e.challenge||e.denied||!url||(db==='pnas'&&!e.pnas))return 0
 const target=new URL(url)
 if(target.protocol!=='https:'||target.username||target.password)return 0
 if(target.origin!==origin&&!(db==='ebsco'||db==='proquest'&&target.hostname==='media.proquest.com'||
  db==='sciencedirect'&&/(^|\.)sciencedirectassets\.com$/.test(target.hostname)))return 0
 try{
  const r=await fetch(target.href,{credentials:db==='ebsco'?'omit':'same-origin',signal:AbortSignal.timeout(26000)})
  if(m.standalone&&db==='ebsco'){
   if([401,403,429].includes(r.status)){
    const error={source:'PDF',status:r.status,page:performance.timeOrigin}
    if(r.status===401)error.failedAt=performance.now?performance.timeOrigin+performance.now():e.resourceAt
    if(r.status===429){
     const value=r.headers.get('retry-after')?.trim()||''
     const now=Date.now()
     const until=/^\d+$/.test(value)?now+Number(value)*1000:Date.parse(value)
     if(Number.isSafeInteger(until)&&until>now&&until<=8640000000000000)error.retryAt=until
    }
    return {ebscoError:error}
   }
   if(/html/i.test(r.headers.get('content-type')||''))return {ebscoError:{source:'PDF',status:'HTML',http:r.status}}
  }
  if([401,403,429].includes(r.status)||/html/i.test(r.headers.get('content-type')||''))return -1
  if(!r.ok||!r.body||Number(r.headers.get('content-length'))>300000000)return 0
  const reader=r.body.getReader(),parts=[]
  let size=0
  for(;;){
   const {done,value}=await reader.read()
   if(done)break
   size+=value.byteLength
   if(size>300000000){await reader.cancel();return 0}
   parts.push(value)
  }
  const data=new Uint8Array(await new Blob(parts).arrayBuffer())
  if(String.fromCharCode(...data.subarray(0,4))!=='%PDF')return 0
  globalThis.__tldDocument=data
  return data.length
 }catch{return 0}
}
