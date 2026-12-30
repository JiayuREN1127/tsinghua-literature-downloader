import {inPage} from './page.js'

const host='io.github.jiayuren1127.tld'
const desk=chrome.runtime.getURL('desk.html')
const manual={
 library:'https://tsinghua-primo.hosted.exlibrisgroup.com.cn/primo-explore/search?vid=86THU&lang=zh_CN',
 vpn:'https://webvpn.tsinghua.edu.cn/'
}
let channel=null,connected=false,win=null,starting=null
let status='未连接'
const owned=new Set()
const fail=code=>{throw Error(code)}
const state=()=>({connected,status})
function update(message){
 status=message
 chrome.action.setBadgeText({text:connected?'ON':''})
 chrome.action.setBadgeBackgroundColor({color:'#446699'})
 chrome.runtime.sendMessage({event:'state',...state()}).catch(()=>{})
}
async function ensureWindow(){
 if(win!==null)return win
 if(!starting)starting=chrome.windows.create({url:desk,type:'normal',incognito:false,focused:true})
  .then(w=>{if(!w||w.incognito||!Number.isInteger(w.id))fail('invalid_target');win=w.id;return win})
  .finally(()=>{starting=null})
 return starting
}
function stop(message){
 const p=channel
 channel=null;connected=false;owned.clear()
 if(p)p.disconnect()
 update(message)
}
async function connectedTab(id){
 if(!owned.has(id))return false
 const tab=await chrome.tabs.get(id).catch(()=>null)
 if(!tab||tab.windowId!==win||tab.incognito||!owned.has(id)){owned.delete(id);return false}
 return true
}
async function dispatch(m,p){
 if(!connected||p!==channel||win===null)fail('chrome_closed')
 const id=m.tab
 if(m.op==='open'){
  if(m.page==='window'){await chrome.windows.update(win,{focused:true});return true}
  if(!Object.hasOwn(manual,m.page))fail('invalid_target')
  await chrome.tabs.create({windowId:win,url:manual[m.page],active:true})
  return true
 }
 if(m.op==='create'){
  const u=new URL(m.url)
  if(u.origin!=='https://tsinghua.alma.exlibrisgroup.com.cn'||u.username||u.password||
     u.pathname!=='/view/uresolver/86THU_INST/openurl'||!u.searchParams.get('rft_id')?.startsWith('info:doi/10.'))fail('invalid_target')
  const t=await chrome.tabs.create({windowId:win,url:u.href,active:false})
  if(t.windowId!==win||t.incognito||p!==channel)fail('not_owned')
  owned.add(t.id)
  return t.id
 }
 const present=await connectedTab(id)
 if(m.op==='exists')return present
 if(!present||p!==channel)fail('not_owned')
 if(m.op==='close'){owned.delete(id);await chrome.tabs.remove(id);return true}
 if(m.op==='focus'||m.op==='show'){
  await chrome.tabs.update(id,{active:true})
  if(m.op==='focus')await chrome.windows.update(win,{focused:true})
  return true
 }
 if(!['services','select','classify','inspect','live','pdf','chunk','clear','openPaper'].includes(m.op))fail('invalid_target')
 const [frame]=await chrome.scripting.executeScript({target:{tabId:id},world:'ISOLATED',func:inPage,args:[m]})
 if(!owned.has(id)||p!==channel)fail('not_owned')
 if(m.op==='openPaper'){
  if(!frame?.result||!(await connectedTab(id))||p!==channel)return false
  const u=new URL(frame.result)
  if(u.protocol!=='https:'||u.username||u.password||u.port||
    !(m.db==='sciencedirect'&&/(^|\.)sciencedirect\.com$/.test(u.hostname)||
      m.db==='wiley'&&/(^|\.)onlinelibrary\.wiley\.com$/.test(u.hostname)))return false
  // This new tab belongs to the reader and never enters the task set.
  const opened=await chrome.tabs.create({windowId:win,url:u.href,active:true,openerTabId:id})
  if(opened.windowId===win&&p===channel)await chrome.windows.update(win,{focused:true})
  return true
 }
 return frame?.result??null
}
async function connect(){
 if(channel)return
 const p=chrome.runtime.connectNative(host)
 channel=p
 update('正在连接 Mac 应用…')
 p.onDisconnect.addListener(()=>{
  void chrome.runtime.lastError
  if(channel!==p)return
  channel=null;connected=false;owned.clear()
  update('连接已断开。请先打开 Mac 下载器，检查「连接与设置」里的扩展注册，然后重新连接。')
 })
 p.onMessage.addListener(async m=>{
  if(p!==channel)return
  if(!connected){
   if(m.ready!==true){stop(m.error==='busy'?'另一个 Chrome 个人资料或任务正在使用下载器。':'请在 Mac 应用里重新准备扩展。');return}
   connected=true;update('当前 Chrome 个人资料已连接')
   return
  }
  if(!Number.isSafeInteger(m.id))return
  let response
  try{response={id:m.id,value:await dispatch(m,p)}}
  catch(e){response={id:m.id,error:['not_owned','invalid_target','chrome_closed'].includes(e.message)?e.message:'page_unavailable'}}
  if(channel===p)p.postMessage(response)
 })
 p.postMessage({hello:chrome.runtime.getURL(''),version:chrome.runtime.getManifest().version})
}
chrome.action.onClicked.addListener(async tab=>{
 if(tab.incognito)return
 const id=await ensureWindow()
 await chrome.windows.update(id,{focused:true})
 await connect()
})
chrome.windows.onRemoved.addListener(id=>{
 if(win===id){win=null;stop('文献窗口已关闭')}
})
chrome.tabs.onRemoved.addListener(id=>owned.delete(id))
chrome.tabs.onDetached.addListener(id=>owned.delete(id))
chrome.runtime.onMessage.addListener((m,sender,respond)=>{
 if(sender.id!==chrome.runtime.id||sender.url!==desk||sender.tab?.windowId!==win)return
 if(m.action==='disconnect')stop('已断开。原有浏览器标签页保持不变。')
 if(m.action==='connect')connect()
 respond(state())
})
