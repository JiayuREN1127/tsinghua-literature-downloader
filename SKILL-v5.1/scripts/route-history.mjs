// Only aggregate journal/prefix + platform metrics. Never cache resolver URLs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function history(file=path.join(os.homedir(),'.local','state','tsinghua-literature-downloader','routes.json')) {
  let values={};
  try {
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    if(data?.version===1 && data.platforms) values=data.platforms;
  } catch {}
  const key=(j,db)=>JSON.stringify([j.doi.split('/')[0],(j.journal||'').trim().toLowerCase(),db]);
  function score(j,db) {
    const item=values[key(j,db)];
    if(!item || Date.now()-item.last>90*86400000) return 0;
    return (item.successes+1)/(item.attempts+2)-0.5-Math.min(0.1,item.ms/item.attempts/1000000);
  }
  return {
    rank(j,options) {
      return options.slice().sort((a,b)=>score(j,b.db)-score(j,a.db));
    },
    record(rows) {
      for(const j of rows) for(const a of j.attempts) {
        if(['alma','login'].includes(a.db) || ['login_or_verification','provider_paused','review_required'].includes(a.reason)) continue;
        const item=values[key(j,a.db)]??={attempts:0,successes:0,ms:0};
        item.attempts++;
        item.ms+=a.ms || 0;
        item.last=Date.now();
        if(a.reason==='verified') { item.successes++; item.lastVerified=item.last; }
      }
      fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
      const tmp=file+'.'+process.pid+'.tmp';
      fs.writeFileSync(tmp,JSON.stringify({version:1,platforms:values}),{mode:0o600,flag:'wx'});
      fs.renameSync(tmp,file);
    }
  };
}
