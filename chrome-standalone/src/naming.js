// Keep all naming preferences local. Only the final basename goes to Chrome.
export const fields={author:'作者',year:'年份',title:'题名',journal:'期刊',doi:'DOI',id:'清单编号',provider:'数据库'}
export const separators=[' - ','_',' ',' · ']
export function preferences(input){
 const order=Array.isArray(input?.order)?[...new Set(input.order.filter(k=>typeof k==='string'&&Object.hasOwn(fields,k)))]:[]
 const separator=separators.includes(input?.separator)?input.separator:separators[0]
 return order.length?{order,separator}:null
}
const safe=value=>String(value??'').normalize('NFC')
 .replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,'_')
 .replace(/\s+/gu,' ').replace(/^[. ]+|[. ]+$/gu,'')
const encoder=new TextEncoder()
const bytes=s=>encoder.encode(s).length
function shorten(value,budget){
 if(bytes(value)<=budget)return value
 let out=''
 for(const char of value){
  if(bytes(out+char)>budget-3)break
  out+=char
 }
 return out.trimEnd()+'…'
}
export function customName(row,config){
 const prefs=preferences(config)
 if(!prefs)return ''
 const parts=prefs.order.map(k=>safe(row[k])).filter(Boolean)
 if(!parts.length)parts.push(safe(row.doi)||safe(row.id)||'TLD')
 // Share the byte budget across long fields, preserving short suffixes.
 let budget=212-bytes(prefs.separator)*(parts.length-1)
 const order=parts.map((s,i)=>({i,n:bytes(s)})).sort((a,b)=>a.n-b.n)
 for(const [pos,{i}] of order.entries()){
  parts[i]=shorten(parts[i],Math.floor(budget/(parts.length-pos)))
  budget-=bytes(parts[i])
 }
 const stem=parts.join(prefs.separator)
 return (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(stem)?'_':'')+stem+'.pdf'
}

export function setupNaming(root,automatic,example,notify){
 const get=id=>root.getElementById(id)
 const key='tld.naming.1'
 const dialog=get('naming')
 let order,selected
 try{automatic.naming=preferences(JSON.parse(localStorage.getItem(key)))}catch{}
 function preview(){
  const name=customName(example(),{order:order.filter(k=>selected.has(k)),separator:get('separator').value})
  get('namePreview').textContent=name||'请至少勾选一个字段，或恢复默认命名。'
  get('saveNaming').disabled=!name
 }
 function render(){
  const list=get('nameFields')
  list.replaceChildren()
  for(const [i,k] of order.entries()){
   const row=root.createElement('div')
   const label=root.createElement('label')
   const box=root.createElement('input')
   box.type='checkbox'
   box.checked=selected.has(k)
   box.onchange=()=>{if(box.checked)selected.add(k);else selected.delete(k);preview()}
   label.append(box,fields[k])
   row.append(label)
   for(const step of [-1,1]){
    const button=root.createElement('button')
    button.textContent=step<0?'上移':'下移'
    button.setAttribute('aria-label',button.textContent+fields[k])
    button.disabled=!order[i+step]
    button.onclick=()=>{
     order.splice(i,1)
     order.splice(i+step,0,k)
     render()
     list.children[i+step].querySelector('input').focus()
    }
    row.append(button)
   }
   list.append(row)
  }
  preview()
 }
 function apply(config){
  automatic.naming=config
  try{localStorage.setItem(key,JSON.stringify(config))}
  catch{notify('文件命名本次有效，未能保存到浏览器。')}
  dialog.close()
 }
 get('editNaming').onclick=()=>{
  const config=automatic.naming
  selected=new Set(config?.order||['author','year','title'])
  order=[...selected,...Object.keys(fields).filter(k=>!selected.has(k))]
  get('separator').value=config?.separator||separators[0]
  render()
  dialog.showModal()
 }
 get('separator').onchange=preview
 get('saveNaming').onclick=()=>apply(preferences({order:order.filter(k=>selected.has(k)),separator:get('separator').value}))
 get('resetNaming').onclick=()=>apply(null)
 get('cancelNaming').onclick=()=>dialog.close()
}
