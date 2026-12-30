import {resolver} from './vendor/scripts/route-papers.mjs'

const supported=db=>['wiley','sciencedirect','pnas','nature'].includes(db)
const key=doi=>doi.toLowerCase()

// In memory only. No cookies, authentication links or page content.
export function keepVerificationPages(io,b){
 if(!b.gates)return io
 const {resolve,prepare,acquire}=io
 const alive=async db=>{
  const g=b.gates.get(db)
  if(!g)return
  if(await b.tabExists(g.tab))return g
  b.gates.delete(db)
 }
 io.resolve=async(j,...args)=>{
  for(const [db,saved] of b.gates){
   if(saved.doi!==key(j.doi))continue
   const g=await alive(db)
   if(!g)break
   j.source_url=resolver(j.doi)
   return [{...g.route,resumeTab:g.tab}]
  }
  return resolve(j,...args)
 }
 const remember=(j,r,e,download=false)=>{
  if(!supported(r.db)||!e.human||!e.tab)return
  const {db,name,index}=r
  b.gates.set(db,{doi:key(j.doi),route:{db,name,index},tab:e.tab,download})
  b.attention=e.tab
 }
 io.prepare=async(j,r,...args)=>{
  if(!supported(r.db))return prepare(j,r,...args)
  const g=await alive(r.db)
  if(g && (g.doi!==key(j.doi)||g.download)){
   const code=g.download&&g.doi===key(j.doi)?'manual_pdf':'awaiting_user'
   throw Object.assign(Error(code),{code,human:true,tab:g.tab})
  }
  if(g)r={...r,resumeTab:g.tab}
  else if(r.resumeTab)throw Object.assign(Error('verification_closed'),{code:'verification_closed'})
  try{
   const page=await prepare(j,r,...args)
   b.gates.delete(r.db)
   if(g && b.attention===g.tab)b.attention=null
   return page
  }catch(e){
   remember(j,r,e)
   if(g && !e.human && !['page_timeout','cancelled','stage_timeout'].includes(e.code))b.gates.delete(r.db)
   throw e
  }
 }
 io.acquire=async(j,r,...args)=>{
  try{return await acquire(j,r,...args)}
  catch(e){
   remember(j,r,e,e.code==='manual_pdf'||e.tab!==args[0]?.tab)
   if(e.human && e.tab!==args[0]?.tab && supported(r.db) && e.code!=='inline_pdf')e.code='manual_pdf'
   throw e
  }
 }
 return io
}
