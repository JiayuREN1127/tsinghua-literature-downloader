import {customName} from './naming.js'
import {checkPDF,digest,filename,save} from './files.js'

// Direct responses are checked before saving. A byte-for-byte match with
// the file read back from disk keeps us from parsing a second large PDF.
// Browser-native and user-selected PDFs are verified from the file itself.
export async function receipt(row,source,automatic,signal,progress=()=>{}){
 const {bytes,excerpt,local,saved}=source
 const data=saved||bytes
 let path=source.path||''
 const warning=source.warning?' · '+source.warning:''
 const review=note=>({state:'manual',note:note+warning,saved_file:path})
 let proof
 signal.throwIfAborted()
 progress('正在本地核对题名和 DOI')
 try{proof=await checkPDF(row,data,excerpt)}
 catch{return review('PDF 无法解析或已加密，请核对文件')}
 signal.throwIfAborted()
 if(proof.failure_reason==='doi_conflict')return review('PDF 声明的 DOI 与清单冲突，请核对原页')
 if(!local&&!saved){
  if(automatic.allowed){
   progress('正在保存 PDF 并读回核验')
   const res=await automatic.capture({db:row.provider,doi:row.doi,pii:row.pii},null,signal,bytes,undefined,row)
   signal.throwIfAborted()
   if(!res.bytes)return {...review(res.message),fault:res.fault}
   if(res.bytes.length!==bytes.length||await digest(res.bytes)!==proof.sha256)
    return {...review('保存的 PDF 与收到的文件不一致，请检查下载位置中的文件'),fault:'copy_mismatch'}
   signal.throwIfAborted()
   path=res.path
  }else{
   save(new Blob([bytes],{type:'application/pdf'}),(proof.identity?'':'待核验 ')+(customName(row,automatic.naming)||filename(row)))
  }
 }
 if(!proof.identity){
  const note=path?'已保存。':local?'':'已请求另存待核验副本。'
  const hint=!excerpt&&/^10\.1038\/d41586-/i.test(row.doi)?'。印刷版题名不同时可用「对照官网」':''
  return review(note+(proof.reason||'请核对题名与 DOI')+hint)
 }
 const action=path?'自动保存并核验':local?'本地文件匹配':'内容已核验，保存未确认'
 const detail=({nature_highlight_text:' · 官网正文匹配',nature_print_text:' · 官网正文和印刷卷页匹配',nature_interview:' · 跨页访谈署名匹配'})[proof.identity]||''
 return {state:'verified',note:proof.pages+' 页 · '+action+detail+warning,proof,saved_file:path}
}
