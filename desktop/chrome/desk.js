const button=document.querySelector('#toggle')
let active=false
function paint(s){
 if(!s)return
 active=s.connected
 document.querySelector('#state').textContent=s.status
 document.querySelector('#detail').textContent=active?
  '回到 Mac 应用开始下载。新文献会在这个窗口里打开。请保留窗口，直到任务结束。':
  '在需要使用的 Chrome 个人资料中点击扩展图标连接。'
 button.textContent=active?'断开连接':'重新连接'
 button.disabled=false
}
function send(action){
 chrome.runtime.sendMessage({action}).then(s=>paint(s||{status:'请在工具栏重新点击扩展图标。'}))
}
chrome.runtime.onMessage.addListener(m=>{if(m.event==='state')paint(m)})
button.addEventListener('click',()=>send(active?'disconnect':'connect'))
send('status')

const downloadButton=document.querySelector('#download')
const downloadLabel=document.querySelector('#permission')
const grant={permissions:['downloads']}
async function paintDownload(){
 const allowed=await chrome.permissions.contains(grant)
 downloadButton.textContent=allowed?'关闭自动下载':'启用自动下载'
 downloadButton.dataset.enabled=String(allowed)
 downloadLabel.textContent=allowed?'只匹配当前文献的新下载。Chrome 保存到下载目录的 TLD 文件夹，Mac 应用自动核验。':'自动模式需要 Chrome 下载管理权限。仅在默认下载目录为「下载」时可由 Mac 应用自动核验。'
}
downloadButton.addEventListener('click',async()=>{
 if(downloadButton.dataset.enabled==='true')await chrome.permissions.remove(grant)
 else await chrome.permissions.request(grant)
 await paintDownload()
})
paintDownload()
