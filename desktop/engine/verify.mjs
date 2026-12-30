import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import fs from 'node:fs'

const exec=promisify(execFile)
const bin=fileURLToPath(new URL('../../Helpers/ReadPDF',import.meta.url))
const norm=s=>String(s).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]/gu,'')
const esc=s=>s.replace(/[.*+?^$()|[\]\\]/g,'\\$&')
export function identify(row,first,text){
 const title=norm(row.title),doi=row.doi.toLowerCase(),whole=norm(text)
 const words=row.title.match(/[\p{L}\p{N}]{4,}/gu)||[]
 const overlap=words.filter(s=>whole.includes(norm(s))).length/Math.max(words.length,1)
 const full=!!title&&norm(first).includes(title)
 const header=first.slice(0,2400).split(/\n\s*(references|bibliography)\s*\n/i)[0]
 const declarations=[...header.matchAll(/^\s*(?:doi\s*:?\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?|https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[^\s<>]+)/gim)].map(m=>m[1].toLowerCase().replace(/[.,;]+$/,''))
 if(declarations.length&&!declarations.includes(doi))return {failure_reason:'doi_conflict'}
 const hit=new RegExp('(?<![\\w.])'+esc(doi)+'(?=$|[\\s,;)\\]>]|[.](?:\\s|$))','i').test(text.replace(/([/.-])\s*\n\s*/g,'$1'))
 if(hit&&(full||overlap>=0.7))return {identity:'doi_title'}
 const last=(row.author||'').split(',')[0].trim().split(/\s+/).at(-1)
 if(full&&title.length>=12&&norm(last).length>=2&&row.year&&
   new RegExp('(?<![\\p{L}])'+esc(last)+'(?![\\p{L}])','iu').test(header)&&
   new RegExp('\\b'+Number(row.year)+'\\b').test(header))return {identity:'title_author_year'}
 return {failure_reason:'insufficient_identity'}
}
export async function verify(row,file){
 let doc
 try{
  const {stdout}=await exec(bin,[file],{timeout:20000,maxBuffer:1400000})
  doc=JSON.parse(stdout)
 }catch{return {failure_reason:'invalid_pdf'}}
 let a=identify(row,doc.first,doc.text)
 if(a.failure_reason==='insufficient_identity'&&norm(doc.first).length<250){
  try{
   const {stdout}=await exec(bin,[file,'--ocr'],{timeout:25000,maxBuffer:1400000})
   const ocr=JSON.parse(stdout).ocr
   if(ocr){a=identify(row,ocr,ocr+'\n'+doc.text);if(a.identity)a.identity='ocr_'+a.identity}
  }catch{}
 }
 return {...a,pages:doc.pages,sha256:createHash('sha256').update(fs.readFileSync(file)).digest('hex')}
}
