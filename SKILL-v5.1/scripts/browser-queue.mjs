import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import {DEFAULT_PROXY, proxyEval, proxyGet, proxyPost, sleep} from './cdp-client.mjs';
import {resolver, routes, readServices, providerFor} from './route-papers.mjs';
import {semaphore} from './scheduler.mjs';
import {get} from '../probes/index.mjs';

const exec = promisify(execFile);
const script = name => fileURLToPath(new URL(name,import.meta.url));
const problem = (code,tab,extra={})=>Object.assign(Error(code),{code,tab,...extra});

// Executed in the article, returns evidence only. Ignore unrelated PDF references.
export function evidence(doi,title) {
  const text = document.body?.innerText || '';
  const meta = name=>document.querySelector('meta[name="'+name+'"]')?.content || '';
  const actual = meta('citation_doi').replace(/^https?:\/\/doi.org\//i,'').trim();
  const norm = s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const heading = meta('citation_title') || document.querySelector('h1')?.innerText || document.title;
  const key = norm(title).slice(0,36);
  const matches = actual ? actual.toLowerCase() === doi.toLowerCase() :
    [heading,document.title,text.slice(0,1800)].some(s=>norm(s).includes(key)) ||
    text.slice(0,1800).toLowerCase().includes(doi.toLowerCase());
  const hrefs = [...document.links].map(a=>a.href);
  const has = re=>hrefs.some(h=>re.test(h));
  return {
    author:meta('citation_author').slice(0,120),
    year:meta('citation_publication_date').match(/\b(?:19|20)\d\d\b/)?.[0],
    search:/^(search results|results\s*[-|])/i.test(document.title) && !/openurl\.ebsco/i.test(location.hostname),
    matches, wrong:!!actual && !matches,
    challenge:/just a moment|client challenge/i.test(document.title) ||
      /performing security verification|verify you are human|人机验证/.test(text.slice(0,800).toLowerCase()),
    login:/log in via an institution|sign in through your institution|登录您的机构/i.test(text.slice(0,3500)),
    denied:/content is not available within|no full text available|no results found|access denied/i.test(text.slice(0,3000)),
    cds:performance.getEntriesByType('resource').some(r=>/content\.ebscohost\.com\/cds|\/cds\/retrieve\?/.test(r.name)),
    anchor:has(/^https:\/\/media\.proquest\.com\/media\/hms\/(PFT|OBJ)\//i),
    springer:hrefs.some(h=>h.toLowerCase().includes('/content/pdf/'+doi.toLowerCase()+'.pdf')),
    nature:hrefs.some(h=>h.includes('/articles/'+doi.split('/')[1]+'.pdf')),
    oxford:has(/\/article-pdf\//), tf:has(/\/doi\/(e?pdf|pdfdirect)\//),
    full:/full access|open access|access provided by\s*tsinghua|清华大学/i.test(text.slice(0,3000)),
    terms:!!document.querySelector('terms-and-conditions-pharos-button')?.shadowRoot?.querySelector('button')
  };
}

export function access(db,c,p,e) {
  if (c.cas || e.challenge || c.cloudflare || (c.captcha && !e.matches)) return 'human';
  if (e.wrong || e.denied) return 'denied';
  if (providerFor(c.host) && providerFor(c.host)!==db) return 'wrong_provider';
  if (e.search) return 'search_results';
  if (providerFor(c.host)!==db || !e.matches) return 'loading';
  const ok = {
    ebsco:e.cds && p.hasRecord, proquest:e.anchor && (c.access || p.accessProvided || e.full),
    sage:p.isChinaMirror && p.pdfPath, wiley:p.fullAccess || (e.full && e.tf),
    jstor:p.pdfUrl && (c.access || p.accessProvided || e.full),
    springer:e.springer, nature:e.nature, oxford:e.oxford,
    tandfonline:e.tf && (c.access || e.full),
    sciencedirect:p.viewPdfLinks?.some(a=>a.matchesPii!==false)
  };
  return ok[db] ? 'ready' : e.login ? 'human' : 'loading';
}

export function browserQueue({out,proxy=DEFAULT_PROXY,report,downloadDir,stats,python='python3'}) {
  const owned=new Set(), protectedTabs=new Map(), sessions=new Map();
  const handoff=semaphore();
  let pending=0;
  function protect(tab,db) {
    if (!protectedTabs.has(db)) protectedTabs.set(db,tab);
    return protectedTabs.get(db)===tab;
  }
  async function close(tab) {
    if (!owned.has(tab)) return;
    await proxyGet(proxy,'/close',{target:tab},2500);
    owned.delete(tab);
  }
  const time = end=> {
    const ms = end-Date.now();
    if (ms<=0) throw problem('stage_timeout');
    return ms;
  };
  async function open(url,end) {
    while(owned.size+pending>=14) {
      if(protectedTabs.size>=14) throw problem('protected_tab_limit');
      await sleep(Math.min(time(end),100));
    }
    pending++;
    try {
      const {targetId} = await proxyPost(proxy,'/new?wait=0',url,Math.min(10000,time(end)));
      if (!targetId) throw problem('missing_target');
      owned.add(targetId);
      return targetId;
    } finally { pending--; }
  }
  const ev = async (tab,js,end)=>(await proxyEval(proxy,tab,js,Math.min(4000,time(end)))).value;
  async function poll(tab,end,check) {
    while (Date.now()<end) {
      try {
        const result = await check();
        if (result) return result;
      } catch(e) {
        if (e.code && !(e instanceof DOMException)) throw e;
        // Redirects may briefly detach the execution context.
      }
      await sleep(Math.min(600,Math.max(0,end-Date.now())));
    }
    throw problem('page_timeout',tab);
  }
  async function release(tab) {
    if(!tab || [...protectedTabs.values()].includes(tab)) return;
    try { await close(tab); } catch { report({event:'cleanup deferred',tab}); }
  }
  async function resolve(j,left) {
    const end=Date.now()+Math.min(20000,left);
    j.source_url=resolver(j.doi);
    const tab=await open(j.source_url,end);
    try {
      const links=await poll(tab,end,async()=>{
        const [a,c]=await ev(tab,'[('+readServices+')(),'+get('classifyPage').build()+']',end);
        if(c.cas || c.cloudflare || c.captcha) throw problem('resolver_login',tab,{human:true});
        return a?.length ? a : null;
      });
      const options=routes(links,j.year).map(({name,db,index})=>({name,db,index}));
      return stats?.rank(j,options) ?? options;
    } catch(e) {
      if(e.human) protect(tab,'alma');
      throw e;
    } finally { await release(tab); }
  }

  // Only reuse a stable DOI address on the host of an already verified article.
  function directURL(j,r) {
    const host=sessions.get(r.db);
    if(!host || providerFor(host)!==r.db) return;
    const prefix={wiley:'/doi/',sage:'/doi/',springer:'/article/',tandfonline:'/doi/full/'}[r.db];
    if(prefix) return 'https://'+host+prefix+j.doi.split('/').map(encodeURIComponent).join('/');
  }
  async function prepare(j,r,left,exclude=()=>{}) {
    let end=Date.now()+Math.min(left,60000);
    let tab,state='loading',humanSince=0;
    const classify=get('classifyPage').build();
    const probe=get(r.db)?.build({doi:j.doi,pii:j.pii}) || '{}';
    const js='(()=>{const c='+classify+';return [c,('+probe+'),('+evidence+')('+
      JSON.stringify(j.doi)+','+JSON.stringify(j.title)+')]})()';
    const inspect=async()=>{
      const [c,p,e]=await ev(tab,js,end);
      state=access(r.db,c,p,e);
      if(state==='human') {
        humanSince ||= Date.now();
        if(c.cas || Date.now()-humanSince>8000) throw problem('login_or_verification',tab,{human:true});
      } else humanSince=0;
      if(state==='denied') throw problem(e.wrong?'article_mismatch':'no_access',tab);
      if(state==='search_results'||state==='wrong_provider') throw problem(state,tab);
      if(state!=='ready') return;
      if(!j.author && e.author) j.author=e.author;
      if(!j.year && e.year) j.year=Number(e.year);
      return {tab,host:c.host,proof:c.host+' article + '+r.db+' access',pdfUrl:p.pdfUrl,pii:p.pii};
    };
    try {
      const url=directURL(j,r);
      if(url) {
        tab=await open(url,end);
        try { return await poll(tab,Math.min(end,Date.now()+12000),inspect); }
        catch(e) {
          if(e.human || state==='human') throw e;
          sessions.delete(r.db);
          await release(tab);
          tab=null;
        }
      }
      tab=await open(j.source_url,end);
      const service=await poll(tab,Math.min(end,Date.now()+16000),async()=>{
        const [links,c]=await ev(tab,'[('+readServices+')(),'+classify+']',end);
        if(c.cas||c.cloudflare||c.captcha) throw problem('resolver_login',tab,{human:true});
        return links?.find(l=>l.name===r.name && l.index===r.index) || links?.find(l=>l.name===r.name);
      });
      const queued=Date.now();
      await handoff(async()=>{
        const waited=Date.now()-queued;
        exclude(waited);
        end+=waited;
        const moved=await ev(tab,'(()=>{const a=document.links['+service.index+'];'+
          'if(!a||a.innerText.trim().slice(0,140)!=='+JSON.stringify(r.name)+
          '||new URL(a.href).origin!==location.origin)return false;location.assign(a.href);return true})()',end);
        if(!moved) throw problem('holding_changed',tab);
        // Serialize only resolver/SSO transitions, not article rendering.
        await poll(tab,Math.min(end,Date.now()+25000),async()=>{
          const c=await ev(tab,classify,end);
          if(c.cas) throw problem('login_or_verification',tab,{human:true});
          const db=providerFor(c.host);
          if(db && db!==r.db) throw problem('wrong_provider',tab);
          if(db===r.db) return true;
          if(c.cloudflare || c.captcha) throw problem('login_or_verification',tab,{human:true});
        });
      });
      return await poll(tab,end,inspect);
    } catch(e) {
      const human=e.human || state==='human';
      if(human && tab) protect(tab,r.db);
      await release(tab);
      if(human) throw problem('login_or_verification',protectedTabs.get(r.db),{human:true});
      if(!e.code || e instanceof DOMException) throw problem('navigation_failed',tab);
      e.tab ||= tab;
      throw e;
    }
  }

  async function acquire(j,r,page,left) {
    const end=Date.now()+Math.min(45000,left);
    const target=page.tab;
    const live=await ev(target,'[location.hostname,('+evidence+')('+JSON.stringify(j.doi)+','+
      JSON.stringify(j.title)+')]',end);
    if(live?.[1]?.challenge) throw problem('login_or_verification',target,{human:true});
    if(!live || providerFor(live[0])!==r.db || !live[1].matches || live[1].wrong ||
        live[1].denied) throw problem('article_changed',target);
    const file=path.resolve(out,j.path);
    const args=[script('get-pdf.mjs'),'--proxy',proxy,'--target',target,'--keep-target','--publisher',r.db,
      '--out',file,'--arg','doi='+j.doi,'--timeout',String(time(end)/1000)];
    if(r.db==='jstor') args.push('--arg','pdfUrl='+page.pdfUrl);
    if(page.pii || j.pii) args.push('--arg','pii='+(page.pii || j.pii));
    if(downloadDir) args.push('--download-dir',downloadDir);
    try {
      await exec(process.execPath,args,{timeout:time(end)+2500});
      const {stdout}=await exec(python,[script('verify-one.py'),file,j.doi,j.title,
        j.author||'',String(j.year||'')],{timeout:20000});
      const result=JSON.parse(stdout);
      if(result.status!=='success') {
        if(result.failure_reason==='doi_conflict' || result.failure_reason==='invalid_pdf') {
          const review=path.join(out,'review');
          fs.mkdirSync(review,{recursive:true});
          fs.renameSync(file,path.join(review,String(j.attempts.length)+'-'+j.path));
          throw problem(result.failure_reason,target);
        }
        throw problem('review_required',target,{review:true});
      }
      sessions.set(r.db,page.host);
      return {verified:true,pages:result.pages,sha256:result.sha256,action:r.db,
        identity:result.identity,trigger:'automatic'};
    } catch(e) {
      if(e.message==='doi_conflict'||e.message==='invalid_pdf') throw e;
      if(fs.existsSync(file)) throw problem('review_required',target,{review:true});
      const reason=e.stderr?.match(/get-pdf: ([a-z_]+)/)?.[1] || 'download_failed';
      if(reason==='verification_required') {
        const id=e.stderr.match(/verification_required:([A-Fa-f0-9]+)/)?.[1];
        if(id) {
          owned.add(id);
          if(!protect(id,r.db)) await release(id);
        }
        throw problem(reason,protectedTabs.get(r.db)||target,{human:true});
      }
      throw problem(reason,target);
    }
  }
  return {resolve,prepare,acquire,report,
    direct:r=>['sage','ebsco'].includes(r.db),
    async complete(page,canary,status,db) {
      if(page.protected) protect(page.tab,db);
      await release(page.tab);
    },
    async finish() {
      for(const tab of owned) await release(tab);
      report({event:'tabs retained',count:owned.size});
    }
  };
}
