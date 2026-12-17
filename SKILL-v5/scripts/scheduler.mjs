// A worker holds a slot only while doing work. Neither queue wait nor manual work
// is charged to a paper. A publisher gate is local to that publisher.
export async function pool(items, n, fn) {
  const jobs = items.entries();
  const results = [];
  const worker = async () => {
    for (const [i, item] of jobs) results[i] = await fn(item);
  };
  await Promise.all(Array.from({length: Math.min(n, items.length)}, worker));
  return results;
}

export async function schedule(rows, io, {parallel=10, budget=120000, now=Date.now}={}) {
  const passed = new Map(), blocked = new Map(), failures = new Map();
  const jobs = rows.map(row => ({...row, attempts:[], spent:0, status:'pending'}));
  const report = (event, info) => io.report?.({event, ...info});
  const active = async (job, fn) => {
    const left = budget - job.spent;
    if (left <= 0) throw Error('paper_timeout');
    const start = now();
    try { return await fn(left); }
    finally { job.spent += Math.max(0, now()-start); }
  };
  function stop(j, reason) {
    j.status = 'unresolved';
    j.failure_reason = reason;
  }
  function fail(j, route, err, page) {
    const reason = err.code || err.message || 'unknown';
    const tab = err.tab || page?.tab;
    j.attempts.push({db:route.db, service:route.name, reason, tab});
    if (err.human) blocked.set(route.db, {tab,reason});
    if (err.review) {
      j.status = 'review_required';
      j.failure_reason = reason;
      j.source_database = route.db;
      return;
    }
    if (j.spent >= budget) stop(j,'paper_timeout');
    failures.set(route.db, (failures.get(route.db)||0)+1);
  }

  await pool(jobs, parallel, async j => {
    try {
      j.options = await active(j, left => io.resolve(j,left));
      if (!j.options.length) stop(j,'no_supported_holding');
    } catch (e) {
      if (e.human) blocked.set('alma',{tab:e.tab,reason:e.message});
      j.attempts.push({db:'alma',reason:e.message,tab:e.tab});
      stop(j,e.human?'awaiting_user':e.code || e.message);
    }
  });

  while (jobs.some(j => j.status === 'pending')) {
    const wave = [], representatives = new Set();
    for (const j of jobs.filter(j=>j.status==='pending')) {
      const eligible = j.options.filter(r=>!blocked.has(r.db));
      // Deprioritize repeated errors without discarding an eligible holding.
      const tried = new Set(j.attempts.map(a=>a.db));
      const penalty = r => 2*Number(tried.has(r.db)) + Number(failures.get(r.db)>=2);
      eligible.sort((a,b)=>penalty(a)-penalty(b));
      const r = eligible[0];
      if (!r) {
        stop(j,j.options.length || j.attempts.some(a=>blocked.has(a.db))
          ? 'awaiting_user' : 'routes_exhausted');
        continue;
      }
      if (!passed.has(r.db)) {
        if (representatives.has(r.db)) continue;
        representatives.add(r.db);
      } else if (wave.length >= parallel) continue;
      wave.push({j,r,canary:!passed.has(r.db)});
    }
    // All new database representatives are probed before any batch pages open.
    const preflight = wave.filter(w=>w.canary);
    const selected = preflight.length ? preflight : wave.slice(0,parallel);
    const prepared = await pool(selected,parallel,async w=>{
      const {j,r,canary} = w;
      j.options.splice(j.options.indexOf(r),1);
      try {
        w.page = await active(j, left=>io.prepare(j,r,left));
        if (!w.page?.tab || !w.page.proof) throw Error('access_unconfirmed');
        if (canary) report('warmup passed',{db:r.db,tab:w.page.tab,id:j.id,proof:w.page.proof});
        return w;
      } catch (e) {
        fail(j,r,e,w.page);
        if (canary) report('warmup failed',{db:r.db,id:j.id,tab:e.tab,reason:e.message});
      }
    });
    if (preflight.length) report('preflight',{databases:preflight.map(w=>({
      db:w.r.db,tab:w.page?.tab || w.j.attempts.at(-1)?.tab,passed:!!w.page?.proof
    })),attention:Object.fromEntries(blocked)});
    // Single writer for Chrome's download directory. Never infer success from a click.
    for (const w of prepared.filter(Boolean)) {
      const {j,r,canary,page} = w;
      try {
        const result = await active(j,left=>io.acquire(j,r,page,left));
        if (!result?.verified) throw Error('unverified_pdf');
        Object.assign(j,result,{status:'success',source_database:r.db,failure_reason:''});
        j.attempts.push({db:r.db,service:r.name,reason:'verified'});
        failures.delete(r.db);
        if (canary) {
          passed.set(r.db,page.tab);
          report('canary passed',{db:r.db,id:j.id,tab:page.tab,action:r.db});
        }
        try { await io.complete?.(page,canary); }
        catch { report('cleanup deferred',{tab:page.tab}); }
      } catch (e) { fail(j,r,e,page); }
    }
  }
  await io.finish?.(passed);
  const unresolved = jobs.filter(j=>j.status!=='success');
  const needed = [...blocked].filter(([db])=>unresolved.some(j=>
    j.attempts.some(a=>a.db===db) || j.options?.some(r=>r.db===db)));
  report('summary',{attention:Object.fromEntries(needed),unresolved:unresolved.map(j=>j.id)});
  return jobs.map(({options,verified, ...rest})=>rest);
}
