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
