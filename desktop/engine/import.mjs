import fs from 'node:fs'
import path from 'node:path'
import {execFileSync} from 'node:child_process'

const txt = x => String(x ?? '').replace(/[\r\n\t]+/g,' ').trim()
const decode = s => s.replace(/&#(\d+);/g,(_,v)=>String.fromCodePoint(+v)).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&')
const DOI = /10\.\d{4,9}\/[^\s"'<>，。；]+/ig
function clean(s){
  let v=s.replace(/[.,;]+$/,'')
  if(v.endsWith(')') && (v.match(/\)/g)||[]).length>(v.match(/\(/g)||[]).length) v=v.slice(0,-1)
  return v
}
const field = {
 doi:['doi','do','digitalobjectidentifier','doi号','文献doi','doi链接','文章链接','文献链接','articleurl','url','链接'],
 title:['title','ti','t1','articletitle','标题','题名','文献标题','论文标题','篇名'],
 author:['author','authors','au','a1','firstauthor','作者','第一作者','作者(邮件原文)'],
 year:['year','py','y1','date','publicationyear','publicationdate','年份','发表年份','年','发表日期','出版日期'],
 journal:['journal','jo','jf','t2','publicationtitle','source','期刊','期刊名','刊名','期刊简称'],
 pii:['pii']
}
const label = s=>txt(s).normalize('NFKC').toLowerCase().replace(/[\s_\-.]/g,'')
function record(x){
 const pairs=Object.entries(x).map(([k,v])=>[label(k),txt(v)])
 const out={}
 for(const [k,keys] of Object.entries(field)){
  out[k]=''
  for(const key of keys){
   let value=pairs.find(([name])=>name===key)?.[1]
   if(!value)continue
   if(k==='doi')value=clean(value.match(DOI)?.[0]||'')
   if(key==='作者(邮件原文)')value=value.split(',')[0].trim()
   if(value){out[k]=value;break}
  }
 }
 out.year=Number(out.year.match(/(?:18|19|20)\d\d/)?.[0])||undefined
 out.author=out.author.split(/;| and /i)[0].trim().slice(0,300)
 out.journal=out.journal.slice(0,300)
 out.pii=out.pii.match(/^[A-Z0-9_-]{5,50}$/i)?.[0]||undefined
 return out
}
function table(rows){
 const header=rows[0]??[]
 const hasHeader=header.some(v=>[...field.doi,...field.title].includes(label(v)))
 return rows.slice(+hasHeader).filter(r=>r.some(Boolean)).map(r=>{
  if(hasHeader)return record(Object.fromEntries(header.map((h,i)=>[h,r[i]])))
  const ix=r.findIndex(v=>txt(v).match(DOI))
  return record({doi:r[ix],title:r.find((v,i)=>i!==ix&&v) || ''})
 })
}
function csv(s,sep){
 let field='',out=[],row=[],q=false
 for(let i=0;i<s.length;i++){
  const c=s[i]
  if(c==='"' && q && s[i+1]==='"'){field+='"';i++}
  else if(c==='"') q=!q
  else if(!q&&(c===sep||c==='\n')){
   row.push(field);field=''
   if(c==='\n'){out.push(row);row=[]}
  }else field+=c
 }
 if(q)throw Error('表格引号未闭合，请检查 CSV 文件。')
 row.push(field);out.push(row);return table(out)
}
function xlsx(file){
 const part=(name)=>execFileSync('/usr/bin/unzip',['-p',file,'xl/'+name+'.xml'],{encoding:'utf8',maxBuffer:16*1024*1024,timeout:5000,stdio:['ignore','pipe','ignore']})
 const runs=s=>Array.from(s.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g),m=>decode(m[1])).join('')
 let pool=[]
 try {pool=Array.from(part('sharedStrings').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g),m=>runs(m[1]))}catch{}
 const rows=[]
 for(const [,block] of part('worksheets/sheet1').matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)){
  const row=[]
  for(const [,attr,body] of block.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)){
   const col=attr.match(/\br="([A-Z]+)\d+"/)?.[1]
   if(!col||!body)continue
   const n=[...col].reduce((v,c)=>v*26+c.charCodeAt(0)-64,0)-1
   if(n>16383)continue
   const v=body.match(/<v\b[^>]*>(.*?)<\/v>/)?.[1]||''
   row[n]=/\bt="s"/.test(attr)?pool[+v]:runs(body)||decode(v)
  }
  if(row.some(Boolean))rows.push(Array.from(row,v=>v||''))
 }
 return table(rows)
}
function parse(text,ext){
 const raw=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim()
 if(!raw)return []
 if(ext==='.json'||raw.startsWith('[{')||/^\[\s*\{/.test(raw)){
  const data=JSON.parse(raw)
  if(!Array.isArray(data))throw Error('JSON 需要包含文献数组。')
  return data.map(record)
 }
 if(ext==='.ris'||/^TY\s+- /m.test(raw)){
  return raw.split(/^ER\s*-.*/m).filter(x=>x.trim()).map(block=>{
   const r={}
   for(const [,k,v] of block.matchAll(/^([A-Z0-9]{2})\s+-\s*(.*)$/gm)) r[k] ||= v
   return record(r)
  })
 }
 if(ext==='.bib'||/^@\w+\s*[{(]/m.test(raw)){
  return raw.split(/^\s*@(?=\w+\s*[{(])/m).filter(x=>x.trim()&&!/^(comment|string|preamble)\b/i.test(x)).map(block=>{
   const r={}
   for(const [,k,v] of block.matchAll(/(\w+)\s*=\s*(\{(?:[^{}]|\{[^{}]*\})*\}|"(?:[^"\\]|\\.)*"|\d+)/g))
    r[k]=v.replace(/[{}]/g,'').replace(/^"|"$/g,'').replace(/\\&/g,'&')
   return record(r)
  })
 }
 const first=raw.split('\n')[0]
 if(ext==='.tsv'||first.includes('\t'))return csv(raw,'\t')
 if(ext==='.csv'||/(^|[,;"])\s*(doi|title|题名|标题)\s*([,;"]|$)/i.test(first))return csv(raw,first.includes(';')&&!first.includes(',')?';':',')
 return raw.split(/\n+/).filter(x=>x.trim()).flatMap(line=>{
  const hits=line.match(DOI)
  return hits ? hits.map(doi=>record({doi})): [record({title:line})]
 })
}
export function readInput({file,text}){
 let rows
 if(file){
  if(!path.isAbsolute(file)||fs.statSync(file).size>16*1024*1024)throw Error('请选择小于 16 MB 的清单。')
  const ext=path.extname(file).toLowerCase()
  rows=ext==='.xlsx'?xlsx(file):parse(fs.readFileSync(file,'utf8'),ext)
 }else rows=parse(text||'','')
 if(!rows.length)throw Error('没有找到可导入的文献。')
 if(rows.length>1000)throw Error('单次最多导入 1000 条，请分批处理。')
 const seen=new Map();let duplicates=0
 for(const r of rows){
  if(r.doi.length>512||r.title.length>2000)throw Error('文献字段过长，请检查格式。')
  const key=r.doi.toLowerCase()||'missing'+seen.size
  if(seen.has(key)){
   duplicates++
   const old=seen.get(key)
   for(const f of Object.keys(r)) old[f] ||= r[f]
   continue
  }
  seen.set(key,r)
 }
 const papers=Array.from(seen.values(),(r,i)=>{
  const id='P'+String(i+1).padStart(3,'0')
  return {...r,id,title:r.title||'',status:r.doi?'pending':'missing_doi'}
 })
 return {papers,duplicates}
}
export async function enrich(j,signal){
 if(j.title)return
 const response=await fetch('https://api.crossref.org/works/'+encodeURIComponent(j.doi),{
  signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),
  headers:{'user-agent':'TLD-Mac/0.1 (+https://github.com/JiayuREN1127/tsinghua-literature-downloader)'},
  redirect:'error'
 })
 if(!response.ok)throw Error('metadata_missing')
 const m=(await response.json()).message
 if(m?.DOI?.toLowerCase()!==j.doi.toLowerCase()) throw Error('metadata_mismatch')
 const title=decode(txt(m.title?.[0]).replace(/<[^>]+>/g,''))
 if(!title)throw Error('metadata_missing')
 j.title=title.slice(0,2000)
 j.author ||= txt(m.author?.[0]?.family)
 j.year ||= m.published?.['date-parts']?.[0]?.[0]
 j.journal ||= txt(m['container-title']?.[0])
}
