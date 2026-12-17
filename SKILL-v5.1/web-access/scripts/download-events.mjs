// Passive, bounded correlation for explicitly watched tabs. No URLs or file paths.
export function downloadEvents() {
  const watching=new Map();
  function watch(target,session,frame) {
    if (watching.size>=32) watching.delete(watching.keys().next().value);
    watching.set(target,{session,frame});
  }
  function observe({method,sessionId,params:p}) {
    if(!p?.guid || !/^(Browser|Page)\.download(WillBegin|Progress)$/.test(method)) return;
    for(const entry of watching.values()) {
      if(method.endsWith('WillBegin')) {
        if(!(sessionId && sessionId===entry.session) && !(p.frameId && p.frameId===entry.frame)) continue;
        if(entry.guid && entry.guid!==p.guid) {entry.state='ambiguous';continue;}
        entry.guid=p.guid;
        entry.name=String(p.suggestedFilename||'').split(/[\\/]/).pop().slice(0,255);
        entry.state='inProgress';
      } else if(entry.guid===p.guid && entry.state!=='ambiguous') entry.state=p.state;
    }
  }
  return {watch,observe,forget:t=>watching.delete(t),clear:()=>watching.clear(),
    read(t) {
      const {state,guid,name}=watching.get(t)||{};
      return {state,guid,name};
    }};
}
