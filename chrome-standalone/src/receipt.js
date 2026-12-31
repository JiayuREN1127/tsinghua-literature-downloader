import {checkPDF,digest,filename,save} from './files.js'

// Direct responses are checked before saving. A byte-for-byte match with
// the file read back from TLD keeps us from parsing a second large PDF.
// Browser-native and user-selected PDFs are verified from the file itself.
export async function receipt(row,source,automatic,signal,progress=()=>{}){
 const {bytes,excerpt,local,saved}=source
 const data=saved||bytes
 const review=note=>({state:'manual',note})
 let file=source.name
 let proof
 signal.throwIfAborted()
 progress('正在本地核对题名和 DOI')
 try{proof=await checkPDF(row,data,excerpt)}
 catch{return review('PDF 无法解析或已加密，请核对文件')}
 signal.throwIfAborted()
 if(proof.failure_reason==='doi_conflict')return review('PDF 声明的 DOI 与清单冲突，请核对原页')
 if(!local&&!saved){
  if(automatic.allowed){
   progress('正在保存到 TLD 并读回核验')
   const res=await automatic.capture({db:row.provider,doi:row.doi,pii:row.pii},null,signal,bytes)
   signal.throwIfAborted()
   if(!res.bytes)return review(res.message)
   if(res.bytes.length!==bytes.length||await digest(res.bytes)!==proof.sha256)
    return review('保存的 PDF 与收到的文件不一致，请核对 TLD 中的文件')
   signal.throwIfAborted()
   file=res.name
  }else{
   save(new Blob([bytes],{type:'application/pdf'}),(proof.identity?'':'待核验 ')+filename(row))
  }
 }
 const path=file?'TLD/'+file:''
 if(!proof.identity){
  const note=path?'已保存至 TLD。':local?'':'已请求另存待核验副本。'
  return {...review(note+(proof.reason||'请核对题名与 DOI')),saved_file:path}
 }
 const action=path?'自动保存并核验':local?'本地文件匹配':'内容已核验，保存未确认'
 const detail=proof.identity==='nature_highlight_text'?' · 官网正文匹配':''
 return {state:'verified',note:proof.pages+' 页 · '+action+detail,proof,saved_file:path}
}
