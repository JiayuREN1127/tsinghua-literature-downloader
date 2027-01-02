export const intervals=[1,3,5,10,15,30,60]
export const concurrency=value=>[1,2,3,4,5].includes(Number(value))?Number(value):1
export const interval=value=>intervals.includes(Number(value))?Number(value):10

export function describeEbsco({source,status,http}){
 const prefix='EBSCO '+source+' '
 if(status==='Forbidden')return prefix+'显示 Forbidden，访问被拒绝，无法确认 HTTP 状态码或是否限流'
 if(status==='HTML')return prefix+'HTTP '+http+'，返回网页，未取得 PDF'
 return prefix+'HTTP '+status+'，'+({
  401:'需要身份认证，请在原页确认机构登录后继续',
  403:'访问被拒绝，无法据此确认是否限流',
  429:'请求过于频繁，已限流，本轮暂缓 EBSCO'
 })[status]
}

function sleep(ms,signal){
 return new Promise(resolve=>{
  let timer
  function wake(){
   clearTimeout(timer)
   signal.removeEventListener('abort',wake)
   resolve()
  }
  signal.addEventListener('abort',wake,{once:true})
  timer=setTimeout(wake,ms)
 })
}

// Keep timestamps across successive runs, even when storage is unavailable.
// Only the deadlines are shared, never a DOI, URL or authentication material.
const clocks=new WeakMap()
export function ebscoGate(library,options,signal,paused){
 const gap=1000*interval(options.ebscoInterval)
 const clock=clocks.get(library)||{last:0,retry:0}
 clocks.set(library,clock)
 let limited=false
 const stop=new AbortController()
 const interrupted=AbortSignal.any([signal,stop.signal])
 // OpenAthens returns through a shared EBSCO session. Spacing requests
 // alone cannot keep concurrent redirects from replacing the return DOI.
 const waiting=[]
 let authenticating=false
 interrupted.addEventListener('abort',()=>{
  for(const resolve of waiting.splice(0))resolve(false)
 },{once:true})
 function acquireAuth(){
  if(interrupted.aborted)return false
  if(authenticating)return new Promise(resolve=>waiting.push(resolve))
  authenticating=true
  return true
 }
 function releaseAuth(){
  const next=waiting.shift()
  if(next)next(true)
  else authenticating=false
 }
 function read(key){
  try{
   const n=Number(globalThis.window?.localStorage.getItem('tld.ebsco.'+key))
   if(Number.isSafeInteger(n)&&n>clock[key]&&n<=8640000000000000)clock[key]=n
  }catch{}
  return clock[key]
 }
 function write(key,value){
  clock[key]=value
  try{globalThis.window?.localStorage.setItem('tld.ebsco.'+key,String(value))}catch{}
 }
 function pause(retryAt,source=''){
  if(retryAt>read('retry'))write('retry',retryAt)
  const until=clock.retry>Date.now()?'，最早可于 '+new Date(clock.retry).toLocaleString('zh-CN',{hour12:false})+' 重试':''
  const reason='EBSCO HTTP 429 请求过于频繁，本轮暂缓 EBSCO'+until
  limited=true
  paused.set('ebsco',reason)
  stop.abort()
  return source?reason.replace('EBSCO HTTP','EBSCO '+source+' HTTP'):reason
 }
 if(read('retry')>Date.now())pause()
 function remaining(){
  const now=Date.now(),last=read('last')
  return last&&last<=now?Math.max(0,last+gap-now):0
 }
 // A PDF may have to wait for a global transfer slot. Recheck the clock
 // after acquiring it and never hold that slot while sleeping.
 async function request(acquire){
  for(;;){
   signal.throwIfAborted()
   if(read('retry')>Date.now())pause()
   if(limited)return false
   const ms=remaining()
   if(ms){await sleep(ms,interrupted);continue}
   const permit=acquire?await acquire(interrupted):null
   if(interrupted.aborted||remaining()||read('retry')>Date.now()){
    permit?.release()
    continue
   }
   write('last',Date.now())
   return permit||true
  }
 }
 return {pause,request,acquireAuth,releaseAuth,get limited(){return limited}}
}
