// A permit is charged only while the operation runs, never in the waiting list.
export function semaphore(limit=1) {
  let free=limit;
  const waiting=[];
  return async fn=>{
    if (free) free--;
    else await new Promise(resolve=>waiting.push(resolve));
    try { return await fn(); }
    finally { if (waiting.length) waiting.shift()(); else free++; }
  };
}

export async function pool(items,n,fn) {
  const run=semaphore(n);
  return Promise.all(items.map((item,i)=>run(()=>fn(item,i))));
}

export async function schedule(rows,io,{parallel=10,budget=120000,now=Date.now}={}) {
  const jobs=rows.map(row=>({...row,attempts:[],spent:0,status:'pending'}));
  const gates=new Map(), blocked=new Map(), running=new Set();
  const native=semaphore(), direct=semaphore(3);
  const report=(event,fields)=>io.report?.({event,...fields});
  const gate=db=>{
    if (!gates.has(db)) gates.set(db,{ready:false,busy:false,failures:0});
    return gates.get(db);
  };
  function stop(j,reason) {
    j.status='unresolved';
    j.failure_reason=reason;
  }
  async function active(j,fn) {
    const left=budget-j.spent;
    if(left<=0) throw Error('paper_timeout');
    const start=now();
    let excluded=0;
    try { return await fn(left,ms=>{excluded+=ms;}); }
    finally { j.spent+=Math.max(0,now()-start-excluded); }
  }
  function fail(j,r,e,page) {
    const reason=e.code || e.message || 'unknown', tab=e.tab || page?.tab;
    const g=gate(r.db);
    j.attempts.push({db:r.db,service:r.name,reason,tab});
    if(e.human) blocked.set(r.db,{reason,tab});
    if(e.review) {
      j.status='review_required';
      j.source_database=r.db;
      j.failure_reason=reason;
      return;
    }
    if(j.spent>=budget) stop(j,'paper_timeout');
    if(e.human || ['paper_timeout','no_access','article_mismatch','doi_conflict'].includes(reason)) return;
    g.failures=g.last===reason ? g.failures+1 : 1;
    g.last=reason;
    if(g.failures===2) {
      g.cooldown=true;
      report('cooldown',{db:r.db,reason});
    }
  }
  async function attempt(j,r,g,canary) {
    let page;
    const started=j.spent;
    try {
      page=await active(j,(left,exclude)=>io.prepare(j,r,left,exclude));
      if(!page?.tab || !page.proof) throw Error('access_unconfirmed');
      if(canary) {
        report('warmup passed',{db:r.db,id:j.id,tab:page.tab,proof:page.proof});
        report('preflight',{databases:[{db:r.db,tab:page.tab,passed:true}],attention:Object.fromEntries(blocked)});
      }
      const transfer=io.direct?.(r) ? direct : native;
      const result=await transfer(()=>{
        if(blocked.has(r.db) || g.cooldown) throw Error('provider_paused');
        return active(j,left=>io.acquire(j,r,page,left));
      });
      if(!result?.verified) throw Error('unverified_pdf');
      Object.assign(j,result,{status:'success',source_database:r.db,failure_reason:''});
      j.attempts.push({db:r.db,service:r.name,reason:'verified'});
      g.ready=true;
      g.failures=0;
      if(canary) report('canary passed',{db:r.db,id:j.id,tab:page.tab,action:r.db});
      report('saved',{id:j.id,db:r.db,spent:j.spent});
    } catch(e) {
      fail(j,r,e,page);
      if(canary && !page?.proof) {
        report('warmup failed',{db:r.db,id:j.id,tab:e.tab,reason:e.message});
        report('preflight',{databases:[{db:r.db,tab:e.tab,passed:false}],attention:Object.fromEntries(blocked)});
      }
      if(e.human && page && (!e.tab || e.tab===page.tab)) page.protected=true;
    } finally {
      if(j.attempts.length) j.attempts.at(-1).ms=j.spent-started;
      if(page) {
        try { await io.complete?.(page,canary,j.status,r.db); }
        catch { report('cleanup deferred',{tab:page.tab}); }
      }
      if(canary) g.busy=false;
    }
  }

  // Jobs enter the dispatcher as soon as Alma resolves. Never await a whole wave.
  const resolving=semaphore(parallel);
  const tasks=new Set();
  function track(p) {
    tasks.add(p);
    p.then(()=>tasks.delete(p),()=>tasks.delete(p));
  }
  for(const j of jobs) track(resolving(async()=>{
    try {
      j.options=await active(j,left=>io.resolve(j,left));
      if(!j.options.length) stop(j,'no_supported_holding');
    } catch(e) {
      if(e.human) blocked.set('alma',{tab:e.tab,reason:e.message});
      j.attempts.push({db:'alma',reason:e.message,tab:e.tab});
      stop(j,e.human?'awaiting_user':e.code || e.message);
    }
  }));
  do {
    const choices=[];
    for(const j of jobs) {
      if(j.status!=='pending' || running.has(j) || !j.options) continue;
      const tried=new Set(j.attempts.map(a=>a.db));
      const allowed=j.options.filter(r=>!blocked.has(r.db) && !gate(r.db).cooldown);
      const r=allowed.find(x=>!tried.has(x.db)) || allowed[0];
      if(!r) {
        const human=[...j.options,...j.attempts].some(x=>blocked.has(x.db));
        stop(j,human?'awaiting_user':j.options.length?'provider_cooldown':'routes_exhausted');
        continue;
      }
      choices.push({j,r,g:gate(r.db)});
    }
    choices.sort((a,b)=>Number(a.g.ready)-Number(b.g.ready));
    for(const {j,r,g} of choices) {
      if(running.size>=parallel) break;
      if(g.busy) continue;
      const canary=!g.ready;
      if(canary) g.busy=true;
      j.options.splice(j.options.indexOf(r),1);
      running.add(j);
      track(attempt(j,r,g,canary).finally(()=>running.delete(j)));
    }
    if(tasks.size) await Promise.race(tasks);
  } while(tasks.size || jobs.some(j=>j.status==='pending'));
  await io.finish?.();
  const unresolved=jobs.filter(j=>j.status!=='success');
  const needed=[...blocked].filter(([db])=>unresolved.some(j=>
    j.attempts.some(a=>a.db===db) || j.options?.some(r=>r.db===db)));
  report('summary',{attention:Object.fromEntries(needed),unresolved:unresolved.map(j=>j.id)});
  return jobs.map(({options,verified,...rest})=>rest);
}
