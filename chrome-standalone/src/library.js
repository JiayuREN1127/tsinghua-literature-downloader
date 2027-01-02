import {describeEbsco} from './ebsco.js'
import {routes,providerFor,resolver} from './routes.js'
import {inPage} from './page.js'
import {startPublisher} from './saving.js'
import {articleTarget,nativeSites} from './publisher.js'

const delay=ms=>new Promise(r=>setTimeout(r,ms))
const blocked=c=>c?.cas||c?.captcha||c?.cloudflare
const gate='请在原页完成登录或验证，再点「继续」'
const clean=s=>String(s||'').trim()
export function holdings(links,row){
 const normalized=links.map(l=>/^nature$/i.test(l.name.trim())?{...l,name:'Nature Journals',label:l.name}:l)
 const choices=routes(normalized,row.year).map(l=>({...l,name:l.label||l.name}))
 if(/^10\.1038\//i.test(row.doi))choices.sort((a,b)=>Number(b.db==='nature')-Number(a.db==='nature'))
 if(/^10\.1073\/pnas\./i.test(row.doi))choices.sort((a,b)=>Number(b.db==='pnas')-Number(a.db==='pnas'))
 return choices
}
export function allowed(db,host,doi){
 const actual=providerFor(host)
 return !!actual&&(actual===db||db==='springer'&&actual==='nature'&&/^10\.1038\//i.test(doi))
}
export function safePaper(link,db,host,row,pii){
 try{
  const u=new URL(link)
  if(u.protocol!=='https:'||u.port||u.username||u.password||u.hostname!==host||providerFor(host)!==db)return false
  if(db==='sciencedirect'){
   const id=u.pathname.match(/\/pii\/([a-z0-9]+)\/(?:pdfft|pdf)\/?$/i)?.[1]
   return !!id&&id.toLowerCase()===pii?.toLowerCase()
  }
  return db==='wiley'&&['pdf','pdfdirect','epdf'].some(k=>decodeURIComponent(u.pathname).toLowerCase()==='/doi/'+k+'/'+row.doi.toLowerCase())
 }catch{return false}
}
function titleOfArticle(){
 return (document.querySelector('meta[name="citation_title"]')?.content||document.querySelector('h1')?.innerText||'').trim().slice(0,2000)
}
function followArticleLink(link){
 const a=Array.from(document.links).find(l=>l.href===link)
 if(!a)return false
 // Let the publisher handle its own PDF link in an ordinary new tab.
 if(a.target==='_blank'){a.click();return true}
 const copy=document.createElement('a')
 copy.href=a.href;copy.target='_blank';copy.rel='noopener'
 document.body.append(copy);copy.click();copy.remove()
 return true
}
export class Library {
 constructor(windowId,report,io=chrome,automatic=null){
  this.automatic=automatic
  this.windowId=windowId;this.report=report;this.io=io;this.pages=new Map()
  const drop=tab=>{
   for(const [key,v] of this.pages){
    if(v.tab===tab)this.pages.delete(key)
    else if(v.pdfTab===tab)delete v.pdfTab
   }
  }
  io.tabs.onRemoved.addListener(drop)
  io.tabs.onDetached.addListener(drop)
 }
 async owned(key,closing=false){
  const page=this.pages.get(key)
  if(!page)return null
  const t=await this.io.tabs.get(page.tab).catch(()=>null)
  if(!t||t.pinned||t.incognito||(closing&&t.pendingUrl)||t.windowId!==this.windowId||this.pages.get(key)!==page){
   if(this.pages.get(key)===page)this.pages.delete(key)
   return null
  }
  return page
 }
 // On retry a publisher may have moved the article into a separate
 // reader, or the queue may have been reloaded. Only borrow a unique
 // confirmed reader. A borrowed tab is never ours to close or redirect.
 async resumePage(row,childrenOnly=false){
  const p=await this.owned(row.doi)
  const db=p?.db||row.provider,tabs=this.io.tabs
  if(!tabs.query||!['ebsco','wiley'].includes(db)||(!p&&!['waiting','manual','verify'].includes(row.state)))return p
  const url=db==='ebsco'?['https://research.ebsco.com/*/viewer/pdf/*','https://research.ebsco.com/viewer/pdf/*']:
   ['https://*.onlinelibrary.wiley.com/doi/epdf/*','https://*.onlinelibrary.wiley.com/doi/pdf/*']
  const eligible=t=>{
   if(!t||!Number.isInteger(t.id)||t.windowId!==this.windowId||t.pinned||t.incognito||t.pendingUrl||t.discarded)return false
   if(childrenOnly&&t.id!==p?.tab&&(!p||t.openerTabId!==p.tab))return false
   for(const v of this.pages.values())if(v!==p&&(v.tab===t.id||v.pdfTab===t.id))return false
   try{
    const u=new URL(t.url)
    if(db==='wiley')return /^\/doi\/e?pdf\//i.test(u.pathname)&&safePaper(u.href,db,u.hostname,row)
    return u.origin==='https://research.ebsco.com'&&!u.username&&!u.password&&/\/viewer\/pdf\/[\w.-]{1,96}\/?$/i.test(u.pathname)
   }catch{return false}
  }
  const candidates=await tabs.query({windowId:this.windowId,url}).catch(()=>[])
  const hits=[]
  for(const t of candidates.filter(eligible)){
   const [v]=await this.io.scripting.executeScript({target:{tabId:t.id},world:'ISOLATED',func:inPage,
    args:[{op:'readerMatch',standalone:true,db,doi:row.doi,title:row.title||row.doi,record:row.ebscoRecord}]}).catch(()=>[])
   if(v?.result===1||v?.result===2)hits.push({t,rank:v.result})
  }
  if((this.pages.get(row.doi)||null)!==p)return this.owned(row.doi)
  const best=hits.some(h=>h.rank===2)?hits.filter(h=>h.rank===2):hits
  const hit=best.find(h=>h.t.id===p?.tab)||best.length===1&&best[0]
  if(!hit)return best.length?false:p
  const current=await tabs.get(hit.t.id).catch(()=>null)
  if(!eligible(current)||current.url!==hit.t.url||(this.pages.get(row.doi)||null)!==p)return this.owned(row.doi)
  const page=current.id===p?.tab?p:{tab:current.id,db,borrowed:true}
  page.reader=true
  page.releasable=false
  this.pages.set(row.doi,page)
  return page
 }
 async focus(key){
  const p=await this.owned(key)
  if(!p)return false
  await this.io.tabs.update(p.tab,{active:true})
  return true
 }
 async release(key,signal){
  const p=await this.owned(key,true)
  if(p&&!signal?.aborted){
   this.pages.delete(key)
   if(!p.borrowed)await this.io.tabs.remove(p.tab).catch(()=>{})
  }
 }
 // A manual file can be chosen long after the original query. Recheck the
 // actual article before closing it, even when its tab ID is still ours.
 async finish(row,result,local,signal){
  if(signal.aborted||result.fault||!(result.saved_file||local&&result.state==='verified'))return
  const p=this.pages.get(row.doi)
  if(!p?.db)return
  const live=await this.exec(row,'live').catch(()=>null)
  if(signal.aborted||this.pages.get(row.doi)!==p)return
  const [host,e]=live||[]
  if(!e?.matches||!allowed(p.db,host,row.doi)||e.challenge||e.denied||e.login&&!e.full){
   // Also exclude a repurposed tab from future tab-limit cleanup.
   this.pages.delete(row.doi)
   return
  }
  await this.release(row.doi,signal)
 }
 async exec(row,op,extra={}){
  const p=await this.owned(row.doi,!!this.pages.get(row.doi)?.borrowed)
  if(!p)throw Error('原页已关闭或移出下载窗口')
  const m={op,standalone:true,doi:row.doi,title:row.title||row.doi,pii:row.pii,db:p.db,
   boundReader:!!p.borrowed,record:row.ebscoRecord,...extra}
  const func=op==='target'?articleTarget:op==='startPDF'?startPublisher:op==='title'?titleOfArticle:op==='link'?followArticleLink:inPage
  const args=op==='link'?[extra.link]:op==='title'?[]:[m]
  const v=await this.io.scripting.executeScript({target:{tabId:p.tab},world:'ISOLATED',func,args}).catch(()=>[])
  if(this.pages.get(row.doi)!==p)throw Error('原页已移出下载窗口')
  return v[0]?.result??null
 }
 async collect(row,signal){
  const n=await this.exec(row,'pdf')
  try{
   if(n?.ebscoError)return n
   if(n===-1)return {access:true}
   if(!Number.isSafeInteger(n)||n<5||n>300000000)return null
   const bytes=new Uint8Array(n)
   for(let offset=0;offset<n;offset+=393216){
    signal.throwIfAborted()
    const raw=await this.exec(row,'chunk',{offset})
    if(!raw)return null
    const chunk=atob(raw)
    if(chunk.length!==Math.min(393216,n-offset))return null
    for(let i=0;i<chunk.length;i++)bytes[offset+i]=chunk.charCodeAt(i)
   }
   return bytes
  }finally{await this.exec(row,'clear').catch(()=>{})}
 }
 async native(row,p,c,info,signal){
  const link=await this.exec(row,'openPaper')
  signal.throwIfAborted()
  if(!safePaper(link,p.db,c.host,row,info.pii))return false
  return !!await this.exec(row,'link',{link})
 }
 // Listen only around the publisher click. Never infer ownership from
 // the active tab, a matching hostname alone or a scan of existing tabs.
 watchPDF(p){
  let count=0
  const created=t=>{
   if(t.openerTabId!==p.tab||t.windowId!==this.windowId||t.incognito||!Number.isInteger(t.id))return
   if(++count===1&&!t.pinned)p.pdfTab=t.id
   else delete p.pdfTab
  }
  this.io.tabs.onCreated.addListener(created)
  return ()=>this.io.tabs.onCreated.removeListener(created)
 }
 async closePDF(row,p,job,host,signal){
  const id=p.pdfTab
  if(id===undefined||signal.aborted)return
  const t=await this.io.tabs.get(id).catch(()=>null)
  if(!t||t.windowId!==this.windowId||t.incognito||t.pinned||t.openerTabId!==p.tab||
     !t.url||t.pendingUrl||/just a moment|verif|captcha|sign in|log in|验证|登录/i.test(t.title||''))return
  if(job.link?t.url!==job.link:!safePaper(t.url,p.db,host,row,job.pii))return
  if(!signal.aborted&&this.pages.get(row.doi)===p&&p.pdfTab===id)
   await this.io.tabs.remove(id).catch(()=>{})
 }
 // Check the current task page or its single attributable PDF child.
 async gated(row,p,job,signal){
  if(signal.aborted||this.pages.get(row.doi)!==p)return false
  const id=p.pdfTab
  let live
  if(id===undefined){
   live=await this.exec(row,'live')
  }else{
   const child=await this.io.tabs.get(id).catch(()=>null)
   if(child?.windowId!==this.windowId||child.openerTabId!==p.tab||child.pinned||child.incognito||
      child.pendingUrl||!(job.link?child.url===job.link:safePaper(child.url,p.db,job.host,row,job.pii)))return false
   const [result]=await this.io.scripting.executeScript({target:{tabId:id},world:'ISOLATED',func:inPage,
    args:[{op:'live',doi:row.doi,title:row.title,standalone:true}]}).catch(()=>[])
   live=result?.result
  }
  const [host,state]=live||[]
  return !signal.aborted&&this.pages.get(row.doi)===p&&p.pdfTab===id&&host===job.host&&
   !state?.wrong&&(state?.challenge||state?.login&&!state.full)
 }
 async capture(row,p,c,info,e,signal,attempt){
  const job={db:p.db,doi:row.doi,pii:info.pii,title:row.title,host:c.host,sameTab:!!attempt.tabs}
  let open=()=>this.exec(row,e.wileyReader?'readerPDF':'startPDF',job)
  if(nativeSites.has(p.db)){
   const link=await this.exec(row,'target',{host:c.host})
   signal.throwIfAborted()
   if(!link)return this.report(row,'manual','未找到与本篇匹配的全文链接，请查看原页')
   job.link=link
   open=()=>this.exec(row,'target',{host:c.host,expected:link,sameTab:job.sameTab})
  }
  this.report(row,'busy','正在等待 Chrome 保存 PDF')
  let res,stop
  try{
   // Chrome can announce the child after executeScript has returned.
   // Keep the listener bounded by the transfer, including abort and timeout.
   res=await this.automatic.capture(job,()=>{
    stop=this.watchPDF(p)
    return open()
   },signal,undefined,()=>this.gated(row,p,job,signal),row)
   if(res.bytes&&res.path&&!res.fault)await this.closePDF(row,p,job,c.host,signal)
   if(res.fault==='verify'||res.fault==='no_file'&&await this.gated(row,p,job,signal)){
    return this.report(row,'verify',p.db==='wiley'?'请在 Wiley PDF 页完成登录或验证，再点「继续」':gate)
   }
  }finally{
   stop?.()
   delete p.pdfTab
  }
  if(res.bytes)return {saved:res.bytes,path:res.path,warning:res.warning,excerpt:e.natureExcerpt}
  attempt.fault=res.fault
  return this.report(row,'manual',res.message)
 }
 // Serialize just slot allocation. Page loads, inspections and transfers overlap.
 async createPage(row,signal,tabs){
  const previous=this.opening
  let unlock
  this.opening=new Promise(resolve=>{unlock=resolve})
  try{
   await previous
   signal.throwIfAborted()
   const ordinary=()=>[...this.pages].filter(([,v])=>!v.protected)
   while(ordinary().length>=tabs){
    const old=ordinary().find(([,v])=>v.releasable)
    if(!old)break
    await this.release(old[0],signal)
    signal.throwIfAborted()
   }
   const t=await this.io.tabs.create({windowId:this.windowId,url:resolver(row.doi),active:false})
   if(t.incognito||t.windowId!==this.windowId||!Number.isInteger(t.id))throw Error('无法创建文献标签页')
   const page={tab:t.id,db:null}
   this.pages.set(row.doi,page)
   return page
  }finally{unlock()}
 }
 // Automatic login monitoring considers only this task and its children.
 async recovered(row){
  const p=await this.resumePage(row,true)
  if(p===false)return false
  if(!p?.db)return 'missing'
  const data=await this.exec(row,'inspect')
  if(!data||this.pages.get(row.doi)!==p)return false
  const [c,info,e]=data
  if(e.ebscoError||e.ebscoTransit||!allowed(p.db,c.host,row.doi)||blocked(c)||!e.matches||e.challenge||e.denied||e.wrong)return false
  if(p.db==='pnas'){
   const failed=p.pnasRejected
   // Do not retry a rejected PDF solely because its old link is still present.
   return !!(e.pnas&&e.pnasEvidence&&(!failed||failed.document!==e.pnasDocument||
    (e.pnasEvidence&~failed.evidence)))
  }
  if(p.authFailedAt!=null&&e.resourceAt<=p.authFailedAt)return false
  if(p.db==='ebsco'&&e.ebscoPage&&!e.cds)return !!e.ebscoStep
  if(e.wileyPreview)return !!e.wileyReader
  if(e.login&&!e.full&&!e.cds&&!e.pnas&&!e.wileyReader)return false
  return !!(e.full||e.cds||e.wileyReader||info.fullAccess||info.viewPdfLinks?.length||
   e.nature||e.springer||e.oxford||e.pnas||e.anchor||e.tf||info.pdfUrl)
 }
 async run(row,signal,attempt={},compareLocal=false){
  const {paused=new Map()}=attempt
  const report=(state,note,fault)=>{
   attempt.fault=fault
   this.report(row,state,note)
  }
  const before={state:row.state||'pending',note:row.note||'',checked:row.checked}
  const admit=db=>{
   row.provider=db
   if(!attempt.admit||attempt.admit(db))return true
   report(before.state,before.note)
   row.checked=before.checked
   return false
  }
  let p=await this.resumePage(row)
  signal.throwIfAborted()
  if(p===false)return report('waiting','同一篇文献有多个匹配的阅读器，请保留一个后继续')
  if(attempt.recoveredPage&&p!==attempt.recoveredPage)return report('verify','PNAS 原页已关闭或移出，点击继续可重新查询馆藏')
  if(p?.db){
   if(paused.has(p.db))return report(p.protected?'verify':'waiting',paused.get(p.db))
   if(!admit(p.db))return
   attempt.provider=p.db
  }
  if(p){
   p.releasable=false
   p.protected=false
   if(p.reader)report('busy','复用已打开的文献阅读器')
  }else{
   report('busy','查询清华馆藏')
   p=await this.createPage(row,signal,attempt.tabs||5)
  }
  const ready=async()=>{
   if(attempt.beginTransfer){
    report('busy','等待下载名额')
    await attempt.beginTransfer()
    if(paused.has(p.db)){
     report('waiting',paused.get(p.db))
     return false
    }
   }
   return true
  }
  const ebscoFailure=error=>{
   attempt.provider=row.provider='ebsco'
   const note=error.status===429&&attempt.pauseEbsco?
    attempt.pauseEbsco(error.retryAt,error.source):describeEbsco(error)
   p.failedPage=error.page
   p.failedStatus=error.status
   if(error.status===401&&error.source==='PDF')p.authFailedAt=error.failedAt
   report(error.status===401?'verify':'waiting',note,'ebsco:'+error.status)
  }
  const pace=async(pdf=false)=>{
   if(!attempt.ebscoRequest)return true
   const since=Date.now()
   report('busy',pdf?'等待 EBSCO 请求间隔和下载名额':'等待 EBSCO 请求间隔')
   const reason=await attempt.ebscoRequest(pdf)
   signal.throwIfAborted()
   if(reason||paused.has('ebsco')){
    report('waiting',reason||paused.get('ebsco'))
    return false
   }
   const waited=Date.now()-since
   start+=waited
   if(readerAt)readerAt+=waited
   if(stageAt)stageAt+=waited
   if(menuAt)menuAt+=waited
   return true
  }
  const handoff=async()=>{
   const since=Date.now()
   report('busy','等待前一篇 EBSCO 完成认证')
   const reason=await attempt.beginEbscoAuth?.()
   signal.throwIfAborted()
   if(reason||paused.has('ebsco')){
    report('waiting',reason||paused.get('ebsco'))
    return false
   }
   start+=Date.now()-since
   return pace()
  }
  let start=Date.now()
  let withoutArticle=0,missingAt=0,natureAt=0
  let readerAt=0,wileyAt=0,openedViewer=false
  let stage='',stageAt=0,menuAt=0,navigating=false
  const stageFlags=()=>({menuOpened:!!menuAt,fallback:!!menuAt&&Date.now()-menuAt>=3000})
  while(Date.now()-start<65000){
   signal.throwIfAborted()
   if(!p.db){
    const service=await this.exec(row,'services')
    if(!service||blocked(service[1])){
     if(Date.now()-start>12000||blocked(service?.[1])){
      return report('verify',gate)
     }
    }else{
     const [links]=service
     const choices=holdings(links,row)
     const choice=compareLocal?choices.find(l=>l.db==='nature'||l.db==='springer'):choices[0]
     if(choice&&paused.has(choice.db)){
      row.provider=choice.db
      await this.release(row.doi)
      return report('waiting',paused.get(choice.db))
     }
     if(choice){
      signal.throwIfAborted()
      if(!admit(choice.db)){
       // Return this resolver slot to discovery. Do not retain signed links.
       await this.release(row.doi,signal)
       return
      }
      if(choice.db==='ebsco'&&!await handoff())return
      if(!await this.exec(row,'select',{index:choice.index,name:choice.name}))throw Error('馆藏链接已更新，请重新检查')
      attempt.provider=row.provider=p.db=choice.db
      report('busy',choice.db==='ebsco'?'等待 EBSCO 认证回跳':'确认文章与访问权限')
     }else if(service[1]?.noHoldings||Date.now()-start>15000){
      return report('waiting','未匹配到覆盖该年份的支持平台，请查看馆藏原页')
     }
    }
    await delay(500);continue
   }
   const data=await this.exec(row,'inspect',p.db==='ebsco'?stageFlags():{})
   if(!data){
    missingAt ||= Date.now()
    if(Date.now()-missingAt>14000)return report('verify',gate)
    await delay(600);continue
   }
   missingAt=0
   const [c,info,e]=data
   if(e.readerChanged){
    this.pages.delete(row.doi)
    return report('waiting','阅读器已切换文献，请确认原页后继续')
   }
   if(e.reader||e.wileyPreview)p.reader=true
   if(!allowed(p.db,c.host,row.doi))return report('waiting','目标平台与馆藏不符，已暂停')
   const actual=providerFor(c.host)
   if(actual!==p.db){
    p.db=actual
    if(!admit(actual))return
   }
   if(actual==='ebsco'&&e.ebscoError){
    // Only a later submission may reload a previously observed error page.
    if(!p.borrowed&&p.failedPage!=null&&p.failedPage===e.ebscoError.page&&p.failedStatus===e.ebscoError.status&&!e.challenge&&!e.wrong){
     const page=p.failedPage
     if(!await handoff())return
     delete p.failedPage
     const retry=await this.exec(row,'ebscoRetry',{page,status:p.failedStatus,resolver:resolver(row.doi)})
     if(retry==='resolver'){
      p.db=null
      start=Date.now()
      report('busy','按本篇 DOI 重新查询馆藏，等待 EBSCO 认证')
     }
     if(retry){await delay(650);continue}
    }
    return ebscoFailure(e.ebscoError)
   }
   if(e.challenge||blocked(c)){
    attempt.provider=row.provider=p.db=actual
    return report('verify',gate)
   }
   if(paused.has(actual)){
    await this.release(row.doi)
    row.provider=actual
    attempt.provider=null
    return report('waiting',paused.get(actual))
   }
   attempt.provider=row.provider=p.db=actual
   if(e.wrong||e.denied)return report('waiting',e.wrong?'实际 DOI 与清单不符':'未确认本机构访问权限')
   if(actual==='ebsco'){
    // The callback and the intermediate OpenURL form are not evidence
    // of a completed login, even if they echo the requested title.
    if(e.ebscoTransit){
     if(e.login)return report('verify',gate)
     await delay(500);continue
    }
    if(e.ebscoPage||e.reader||e.matches)attempt.endEbscoAuth?.()
   }
   if(p.db==='ebsco'&&e.ebscoPage&&!e.cds){
    if(stage!==e.ebscoPage){
     stage=e.ebscoPage;stageAt=Date.now();navigating=false
     const reset=!!menuAt
     menuAt=withoutArticle=readerAt=0
     if(reset)continue
    }
    if(e.ebscoRecord)row.ebscoRecord=e.ebscoRecord
    const step=e.ebscoStep
    if(!navigating&&step&&Date.now()-stageAt<15000){
     if(!await pace())return
     const notes={options:'展开本篇 EBSCO 的 Access options',detail:'打开匹配的 EBSCO 详情页',
      pdf:'选择本篇 EBSCO PDF 全文',viewer:'打开匹配的 EBSCO PDF 阅读器'}
     report('busy',notes[step])
     // Re-resolve the matching card and action after the request delay.
     if(await this.exec(row,'ebscoStep',{step,from:stage,expected:e.ebscoRecord,...stageFlags()})){
      if(step==='options')menuAt=Date.now()
      else navigating=true
     }
     await delay(450);continue
    }
    if(stage==='search'||navigating||e.ebscoOptions||menuAt){
     if(e.ebscoOptions&&!menuAt&&!step)menuAt=Date.now()
     if(Date.now()-stageAt<15000){await delay(500);continue}
     if(navigating){
      const child=await this.resumePage(row,true)
      if(child&&child!==p){p=child;continue}
      return report('waiting','已选择 EBSCO 全文或详情入口，未确认阅读器，请检查原页')
     }
     if(e.ebscoIssue==='ambiguous')return report('waiting','EBSCO 找到多条匹配结果，无法唯一确定本篇')
     if(e.ebscoIssue==='conflict')return report('waiting','EBSCO 搜索结果的 DOI 与清单不符')
     if(e.ebscoIssue==='missing')return report('waiting','EBSCO 搜索结果中未找到与本篇 DOI 或完整题名匹配的记录')
     return report('waiting','EBSCO 已匹配本篇，未找到可确认的 PDF 全文入口，请检查 Access options')
    }
   }
   if(p.db==='pnas'&&e.pnasIndex&&!p.followed&&/^10\.1073\/pnas\.[0-9a-z.-]+$/i.test(row.doi)){
    signal.throwIfAborted()
    p.followed=true
    report('busy','馆藏指向 PNAS 目录，按 DOI 打开文章')
    await this.exec(row,'pnasArticle')
    await delay(600);continue
   }
   if(!e.matches){
    withoutArticle ||= Date.now()
    if(e.login)return report('verify',gate)
    if(Date.now()-withoutArticle>12000){
     return report('waiting','尚未匹配到该文献，请查看原页')
    }
    await delay(700);continue
   }
   if(!row.title)row.title=clean(await this.exec(row,'title'))
   if(!row.title)return report('waiting','请补充题名后再核验')
   if(!row.author&&e.author)row.author=e.author
   if(!row.year&&e.year)row.year=Number(e.year)
   if(compareLocal&&p.db!=='nature')return report('manual','官网比对只支持 Nature 文章')
   if(p.db==='ebsco'&&!e.cds){
    if(e.login&&!e.viewer&&!e.reader)return report('verify',gate)
    if(!readerAt){
     readerAt=Date.now()
     report('busy','等待 EBSCO 阅读器加载 PDF 资源')
    }
    const elapsed=Date.now()-readerAt
    if(e.viewer&&!openedViewer&&elapsed<30000){
     signal.throwIfAborted()
     if(!await pace())return
     openedViewer=await this.exec(row,'ebscoViewer')
     if(openedViewer){withoutArticle=0;readerAt=0;await delay(650);continue}
    }
    if(elapsed<30000){await delay(650);continue}
    if(e.login)return report('verify',gate)
    return report('waiting','EBSCO 阅读器未加载 PDF 资源，请在原页打开全文后继续')
   }
   const native=p.db==='wiley'||p.db==='sciencedirect'
   if(native){
    const available=p.db==='wiley'?(e.wileyPreview?e.wileyReader:info.fullAccess||e.full&&e.tf):info.viewPdfLinks?.length
    if(!available){
     if(p.db==='wiley'){
      if(e.login)return report('verify','请在 Wiley 原页完成机构登录后继续')
      if(e.wileyViewer&&!openedViewer){
       signal.throwIfAborted()
       openedViewer=await this.exec(row,'wileyViewer',{host:c.host})
       if(openedViewer){wileyAt=0;withoutArticle=0;await delay(500);continue}
      }
      if(!wileyAt){
       wileyAt=Date.now()
       report('busy','等待 Wiley 确认本篇全文权限')
      }
      const elapsed=Date.now()-wileyAt
      if(elapsed<20000){await delay(750);continue}
      if(e.wileyPreview)return report('waiting','Wiley 阅读器尚未显示可用的 Download PDF 按钮，请检查原页后继续')
      return report('waiting',e.institution?'Wiley 仅显示机构入口，未确认本篇全文权限':'Wiley 未确认本篇全文权限或匹配的 PDF 入口')
     }
     withoutArticle ||= Date.now()
     if(!e.login&&Date.now()-withoutArticle<6000){await delay(750);continue}
     return report(e.login?'verify':'manual',e.login?'请在原页确认机构全文权限，再点「继续」':'未找到本篇可用的全文入口，请查看原页')
    }
    if(!await ready())return
    if(this.automatic?.allowed)return this.capture(row,p,c,info,e,signal,attempt)
    if(e.wileyReader){
     const clicked=await this.exec(row,'readerPDF',{host:c.host})
     return report('manual',clicked?'已点击 Wiley 下载按钮，保存后选「核验文件」':'下载按钮已变化，请检查阅读器后继续','manual_save')
    }
    if(await this.native(row,p,c,info,signal))return report('manual','已请求打开出版商 PDF。保存后选「核验文件」','manual_save')
    return report('manual','请从原页打开 PDF，保存后选「核验文件」','manual_save')
   }
   if(compareLocal&&e.natureExcerpt)return {excerpt:e.natureExcerpt}
   if(p.db==='nature'&&(!e.nature||!e.loaded||(/^10\.1038\/d41586-/i.test(row.doi)&&!e.natureExcerpt))){
    natureAt ||= Date.now()
    if(Date.now()-natureAt<9500){await delay(650);continue}
    if(!e.nature&&!compareLocal){
     if(e.login&&!e.full)return report('verify',gate)
     return report('waiting',e.loaded&&!e.naturePrint?'已匹配 Nature 网页，未发现印刷页码或 PDF 入口，未下载':'Nature 页面未显示匹配的 PDF 入口，未下载')
    }
   }
   if(compareLocal)return report('manual','官网未提供与题录匹配的文章正文，文件保留待核验')
   if(p.db==='pnas'&&e.login&&!e.pnas){
    return report('verify','PNAS 尚未确认本篇全文权限，请在原页检查机构登录和 PDF 入口')
   }
   if(e.login&&!e.full&&!e.nature&&!e.springer&&!e.oxford&&!e.pnas&&!(p.db==='ebsco'&&e.cds))return report('verify',gate)
   signal.throwIfAborted()
   if(this.automatic?.allowed&&nativeSites.has(p.db)){
    // Some platforms render the link after the article metadata.
    const available={nature:e.nature,springer:e.springer,proquest:e.anchor,oxford:e.oxford,
     tandfonline:e.tf,jstor:info.pdfUrl}
    if(!available[p.db]){
     withoutArticle ||= Date.now()
     if(Date.now()-withoutArticle<6000){await delay(600);continue}
    }
    if(!await ready())return
    return this.capture(row,p,c,info,e,signal,attempt)
   }
   if(p.db==='ebsco'&&attempt.ebscoRequest){
    if(!await pace(true))return
   }else if(!await ready())return
   report('busy','正在读取正文 PDF')
   const bytes=await this.collect(row,signal)
   signal.throwIfAborted()
   if(p.db==='ebsco'&&bytes?.ebscoError)return ebscoFailure(bytes.ebscoError)
   if(bytes?.access){
    if(p.db==='pnas'){
     p.pnasRejected={document:e.pnasDocument,evidence:e.pnasEvidence}
     return report('verify','PNAS 的 PDF 请求返回网页或访问限制，请在原页确认机构权限')
    }
    return report('verify','出版商返回网页或访问限制，请在原页确认全文权限后继续')
   }
   if(bytes)return {bytes,excerpt:e.natureExcerpt}
   if(p.db==='ebsco')return report('waiting','已检测到 EBSCO 资源，但未读到完整 PDF，请检查原页','incomplete_pdf')
   return report('manual','未取得完整 PDF，请检查原页的全文入口','incomplete_pdf')
  }
  report('waiting','页面超时，请检查原页','timeout')
 }
}
