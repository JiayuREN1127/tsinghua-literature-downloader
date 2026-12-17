import test from 'node:test';
import assert from 'node:assert/strict';
import {schedule} from '../scripts/scheduler.mjs';
import {covered,routes,providerFor,resolver} from '../scripts/route-papers.mjs';
import {access} from '../scripts/browser-queue.mjs';
import {validate} from '../scripts/download-queue.mjs';

function fixture(config={}) {
  const log=[];
  const io={
    resolve:async j=>j.dbs.map(db=>({db,name:db})),
    prepare:async (j,r)=>({tab:r.db+j.id,proof:'access'}),
    acquire:async()=>({verified:true}),
    report:e=>log.push(e),
    ...config
  };
  return {run:dbs=>schedule(dbs.map((dbs,i)=>({id:String(i),dbs})),io,config.options),log};
}

test('coverage gaps, moving walls, unknown periods and non-provider controls',()=>{
  const ranges='Available from 1980 until 1990. Available from 2010. Most recent 3 year(s) not available.';
  assert.equal(covered(ranges,1996,2026),false);
  assert.equal(covered(ranges,2025,2026),false);
  assert.equal(covered(ranges,2023,2026),true);
  assert.equal(covered('',2001),true);
  assert.deepEqual(routes(['Show license','JSTOR Arts','EBSCOhost Business','ProQuest'].map(name=>({name})),2014).map(r=>r.db),['ebsco','proquest','jstor']);
  assert.equal(providerFor('evilproquest.com'),undefined);
  assert.match(resolver('10.1000/x?a#b'),/x%3Fa%23b&svc_dat/);
});

test('one preflight representative per database, verified canary before batch, serial writer',async()=>{
  const events=[];
  let writing=false,preparing=0,peak=0;
  const {run}=fixture({
    async prepare(j,r) {
      events.push('open'+j.id); peak=Math.max(peak,++preparing);
      await new Promise(resolve=>setTimeout(resolve,5)); preparing--;
      return {tab:r.db+j.id,proof:'ok'};
    },
    async acquire(j) {
      assert.equal(writing,false);writing=true;
      await Promise.resolve(); events.push('save'+j.id);writing=false;return {verified:true};
    },
    async complete(p,canary){events.push((canary?'keep':'close')+p.tab);},
    report:e=>events.push(e.event)
  });
  const res=await run([['a'],['a'],['b'],['b']]);
  assert.equal(peak,2);
  assert.ok(events.indexOf('preflight')<events.indexOf('save0'));
  assert.ok(events.indexOf('save2')<events.indexOf('open3'));
  assert.ok(events.indexOf('save0')<events.indexOf('open1'));
  assert.ok(events.includes('keepa0') && events.includes('closea1'));
  assert.ok(res.every(j=>j.status==='success'));
});

test('wrong article, no access and failed canary all fall back, never open ungated batch',async()=>{
  const {run,log}=fixture({
    async prepare(j,r){
      if (r.db==='wrong') throw Error('article_mismatch');
      if (r.db==='none') return {tab:'only'};
      return {tab:r.db,proof:'pass'};
    },
    async acquire(j,r){return {verified:r.db!=='bad'};}
  });
  const [j]=await run([['wrong','none','bad','ok']]);
  assert.equal(j.source_database,'ok');
  assert.equal(j.attempts.length,4);
  assert.deepEqual(log.filter(x=>x.event==='canary passed').map(x=>x.db),['ok']);
});

test('human action is grouped, other papers and authorized alternatives proceed',async()=>{
  const {run,log}=fixture({async prepare(j,r){
    if(r.db==='login')throw Object.assign(Error('login'),{human:true,tab:'keep'});
    return {tab:r.db,proof:'ok'};
  }});
  const rows=await run([['login','other'],['login'],['good']]);
  assert.deepEqual(rows.map(x=>x.status),['success','unresolved','success']);
  assert.equal(rows[1].failure_reason,'awaiting_user');
  assert.equal(log.at(-1).attention.login.tab,'keep');
});

test('queue time is free and an exhausted paper cannot stop another database',async()=>{
  let t=0;
  const {run}=fixture({options:{budget:100,now:()=>t},async acquire(j,r,p,left){
    assert.equal(left,100);t+=j.id==='0'?100:20;
    if(j.id==='0')throw Error('timeout');
    return {verified:true};
  }});
  const rows=await run([['x','y'],['z']]);
  assert.equal(rows[0].failure_reason,'paper_timeout');
  assert.equal(rows[1].spent,20);
  assert.equal(rows[1].status,'success');
});

test('manual review prevents retry, premature cleanup and canary success',async()=>{
  const {run,log}=fixture({
    async acquire(){throw Object.assign(Error('review'),{review:true});},
    async complete(){assert.fail('unexpected close');}
  });
  const [row]=await run([['x','y']]);
  assert.equal(row.status,'review_required');
  assert.equal(row.attempts.length,1);
  assert.ok(!log.some(e=>e.event==='canary passed'));
});

test('generic institutional banner cannot establish article access',()=>{
  const c={host:'www.proquest.com',access:true};
  assert.equal(access('proquest',c,{}, {matches:true}),'loading');
  assert.equal(access('proquest',c,{}, {matches:true,anchor:true}),'ready');
  assert.equal(access('proquest',c,{}, {wrong:true,anchor:true}),'denied');
  assert.equal(access('proquest',c,{}, {challenge:true}),'human');
  assert.equal(access('ebsco',c,{hasRecord:true},{matches:true,cds:true}),'wrong_provider');
});

test('reject unsafe filenames and input collisions before any navigation',()=>{
  const j={title:'Example',doi:'10.1234/test',id:'a'};
  assert.throws(()=>validate([{...j,path:'../x.pdf'}],'.'));
  assert.throws(()=>validate([j,{...j,id:'A'}],'.'));
  assert.throws(()=>validate([j,j],'.'));
});

test('a different platform precedes duplicate collections after denial',async()=>{
  const {run}=fixture({async prepare(j,r){
    if(r.db==='a') throw Error('no_access');
    return {tab:r.db,proof:'live'};
  }});
  const [j]=await run([['a','a','b']]);
  assert.deepEqual(j.attempts.map(x=>x.db),['a','b']);
});

test('failing to close a verified tab never triggers another download',async()=>{
  const {run,log}=fixture({complete(){throw Error('closed externally');}});
  const [j]=await run([['a','b']]);
  assert.equal(j.status,'success');
  assert.equal(j.attempts.length,1);
  assert.ok(log.some(x=>x.event==='cleanup deferred'));
});

test('a failed canary does not release the batch or block another representative', async()=>{
  const opened=[];
  const {run,log}=fixture({
    async prepare(j,r){
      opened.push(j.id);
      return {proof:'live',tab:r.db+j.id};
    },
    async acquire(j){
      if(j.id==='0'){assert.deepEqual(opened,['0']);throw Error('missing_pdf');}
      if(j.id==='1')assert.deepEqual(opened,['0','1']);
      return {verified:true};
    }
  });
  const rows=await run([['a'],['a'],['a']]);
  assert.deepEqual(rows.map(j=>j.status),['unresolved','success','success']);
  assert.deepEqual(log.filter(x=>x.event==='canary passed').map(x=>x.id),['1']);
});

test('a stalled provider cannot delay another canary or its second paper',async()=>{
  let release;
  const slow = new Promise(resolve=>{release=resolve;});
  const events=[];
  const {run}=fixture({
    async prepare(j,r) {
      if(r.db==='slow') await slow;
      return {tab:r.db+j.id,proof:'match'};
    },
    async acquire(j,r) {
      events.push(j.id);
      if(j.id==='1') release();
      return {verified:true};
    }
  });
  await run([['fast'],['fast'],['slow']]);
  assert.deepEqual(events,['0','1','2']);
});

test('two technical failures pause only the broken database',async()=>{
  const {run}=fixture({async prepare(j,r){
    if(r.db==='bad') throw Error('page_timeout');
    return {tab:r.db,proof:'ok'};
  }});
  const rows=await run([['bad'],['bad'],['bad','good'],['bad']]);
  assert.equal(rows[2].status,'success');
  assert.equal(rows[3].failure_reason,'provider_cooldown');
  assert.equal(rows.flatMap(j=>j.attempts).filter(a=>a.db==='bad').length,2);
});

test('stable wrong platforms and search results fail early',()=>{
  assert.equal(access('wiley',{host:'www.proquest.com'},{},{}),'wrong_provider');
  assert.equal(access('proquest',{host:'www.proquest.com'},{},{search:true}),'search_results');
  assert.equal(providerFor('rd.springer.com'),'springer');
});

test('identity review is isolated from a provider outage',async()=>{
  const {run}=fixture({async acquire(j){
    if(j.id!=='2') throw Object.assign(Error('review_required'),{review:true});
    return {verified:true};
  }});
  assert.equal((await run([['a'],['a'],['a']]))[2].status,'success');
});
