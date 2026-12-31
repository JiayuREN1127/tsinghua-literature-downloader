import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import fs from 'node:fs'

const exec=promisify(execFile)
const bin=fileURLToPath(new URL('../../Helpers/ReadPDF',import.meta.url))
const norm=s=>String(s).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'')
const esc=s=>s.replace(/[.*+?^$()|[\]\\]/g,'\\$&')
// Require two distinct, non-overlapping passages on the same printed page.
// A shared issue, similar headline or publisher URL alone is insufficient.
function sharedPassages(article,page){
 const body=norm(article)
 let previous=''
 for(let i=0;i+42<=body.length;i+=6){
  const fragment=body.slice(i,i+42)
  const offset=page.indexOf(fragment)
  if(offset<0)continue
  if(previous&&fragment!==previous.key&&Math.abs(previous.offset-offset)>=42)return true
  previous={key:fragment,offset}
  i+=36
 }
 return false
}
export function identify(row,first,text,extra={}){
 const title=norm(row.title),doi=row.doi.toLowerCase(),whole=norm(text)
 const words=row.title.match(/[\p{L}\p{N}]{4,}/gu)||[]
 const overlap=words.filter(s=>whole.includes(norm(s))).length/Math.max(words.length,1)
 const full=!!title&&norm(first).includes(title)
 // A magazine byline can follow other articles in the page's text order.
 // Later standalone DOI links may be citations from adjacent articles.
 const firstBody=first.split(/\n\s*(?:references|bibliography)\s*\n/i,1)[0]
 const header=firstBody.slice(0,2400)
 const declarations=[...header.matchAll(/^\s*(?:doi\s*:?\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?|https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[^\s<>]+)/gim)].map(m=>m[1].toLowerCase().replace(/[.,;]+$/,''))
 const embedded=String(extra.doi||'').trim().match(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/[^\s<>]+)$/i)?.[1]?.toLowerCase()
 if(embedded&&embedded!==doi||declarations.length&&!declarations.includes(doi))return {failure_reason:'doi_conflict'}
 const hit=new RegExp('(?<![\\w.])'+esc(doi)+'(?=$|[\\s,;)\\]>]|[.](?:\\s|$))','i').test(text.replace(/([/.-])\s*\n\s*/g,'$1'))
 if(hit&&(full||overlap>=0.7))return {identity:'doi_title'}
 if((hit||embedded===doi)&&(full||title.length>=12&&norm(extra.title||'')===title))return {identity:'pdf_metadata_title_doi'}
 const last=(row.author||'').split(',')[0].trim().split(/\s+/).at(-1)
 if(full&&title.length>=12&&norm(last).length>=2&&row.year&&
   new RegExp('(?<![\\p{L}])'+esc(last)+'(?![\\p{L}])','iu').test(firstBody)&&
   new RegExp('\\b'+Number(row.year)+'\\b').test(firstBody))return {identity:'title_author_year'}
 if(extra.pages===1&&extra.excerpt&&/^10\.1038\/d41586-\d{3}-\d{5}-[a-z0-9]$/.test(doi)&&
    whole.includes('researchhighlights')&&whole.includes('nature')&&row.year&&whole.includes(String(row.year))&&
    sharedPassages(extra.excerpt,whole))return {identity:'nature_highlight_text'}
 const reason=whole.length<60?'未读到足够的 PDF 文字，请检查是否为扫描件':
    hit?'已找到 DOI，题名仍需核对':full?'已找到题名，缺少对应 DOI 或作者与年份':'未识别到清单中的题名和 DOI，请核对是否为合刊或其他文章'
 return {failure_reason:'insufficient_identity',reason}
}
export async function verify(row,file,excerpt){
 let doc
 try{
  const {stdout}=await exec(bin,[file],{timeout:20000,maxBuffer:1400000})
  doc=JSON.parse(stdout)
 }catch{return {failure_reason:'invalid_pdf'}}
 const extra={excerpt,pages:doc.pages,title:doc.title,doi:doc.doi}
 let a=identify(row,doc.first,doc.text,extra)
 if(a.failure_reason==='insufficient_identity'&&norm(doc.first).length<250){
  try{
   const {stdout}=await exec(bin,[file,'--ocr'],{timeout:25000,maxBuffer:1400000})
   const ocr=JSON.parse(stdout).ocr
   if(ocr){a=identify(row,ocr,ocr+'\n'+doc.text,extra);if(a.identity)a.identity='ocr_'+a.identity}
  }catch{}
 }
 return {...a,pages:doc.pages,sha256:createHash('sha256').update(fs.readFileSync(file)).digest('hex')}
}
