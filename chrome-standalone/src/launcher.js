// The queue belongs to a visible extension tab, not the ephemeral service worker.
let starting
async function launch(){
 const url=chrome.runtime.getURL('index.html')
 const [desk]=await chrome.runtime.getContexts({contextTypes:['TAB'],documentUrls:[url]})
 if(desk){
  try{
   await chrome.tabs.update(desk.tabId,{active:true})
   await chrome.windows.update(desk.windowId,{focused:true})
   return
  }catch{/* The tab closed during launch. */}
 }
 await chrome.windows.create({url,type:'normal',incognito:false,focused:true})
}
chrome.action.onClicked.addListener(tab=>{
 if(!tab.incognito&&!starting)starting=launch().finally(()=>{starting=null})
})
