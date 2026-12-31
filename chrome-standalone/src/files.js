import {identify} from './records.js'

export async function checkPDF(row,bytes,excerpt){
 if(bytes.length<10||bytes.length>300000000||String.fromCharCode(...bytes.subarray(0,5))!=='%PDF-')
  throw Error('无效的 PDF 文件')
 const pdf=await import('./pdf.min.mjs')
 pdf.GlobalWorkerOptions.workerSrc=new URL('./pdf.worker.min.mjs',import.meta.url).href
 const task=pdf.getDocument({data:bytes.slice(),isEvalSupported:false,useWasm:false,
  enableXfa:false,disableFontFace:true,useSystemFonts:false,verbosity:0})
 const timer=setTimeout(()=>task.destroy().catch(()=>{}),30000)
 try{
  const doc=await task.promise
  if(!doc.numPages)throw Error('空文件')
  const pages=[]
  for(let page=1;page<=Math.min(3,doc.numPages);page++){
   const p=await doc.getPage(page)
   const t=await p.getTextContent()
   const text=t.items.map(v=>(v.str||'')+(v.hasEOL?'\n':' ')).join('')
   pages.push(page===1?text:text.slice(0,80000))
   p.cleanup()
  }
  let info,metadata
  try{({info,metadata}=await doc.getMetadata())}catch{ /* Optional PDF metadata. */ }
  const proof=identify(row,pages[0],pages.join('\n'),{
   title:info?.Title,doi:info?.DOI||metadata?.get('prism:doi')||metadata?.get('dc:identifier'),
   pages:doc.numPages,second:pages[1],excerpt
  })
  return {...proof,pages:doc.numPages,sha256:await digest(bytes)}
 }finally{
  clearTimeout(timer)
  await task.destroy().catch(()=>{})
 }
}
export async function digest(bytes){
 const hash=await crypto.subtle.digest('SHA-256',bytes)
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')
}
export function filename(row){
 const name=(row.title||row.doi).normalize('NFKC').replace(/[\\/:*?"<>|\u0000-\u001f]/g,' ').replace(/\s+/g,' ').trim()
 return row.id+' '+[...name].slice(0,68).join('').trim()+'.pdf'
}
export function save(blob,name){
 const a=document.createElement('a')
 const url=URL.createObjectURL(blob)
 a.download=name;a.href=url;document.body.append(a)
 try{a.click()}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),90000)}
}
export function csvReport(rows){
 const columns=['id','doi','title','author','year','journal','provider','state','note','pages','identity','sha256','previous_sha256','saved_file']
 const quote=x=>'"'+String(x??'').replace(/"/g,'""').replace(/^[\s]*[=+\-@]/,s=>"'"+s)+'"'
 return '\ufeff'+[columns.join(','),...rows.map(row=>columns.map(k=>quote(k==='previous_sha256'?row.previous?.sha256:row[k])).join(','))].join('\r\n')
}
