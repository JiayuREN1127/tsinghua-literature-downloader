import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import {DEFAULT_PROXY, proxyEval, proxyGet, proxyPost, sleep} from './cdp-client.mjs';
import {resolver, routes, readServices, providerFor} from './route-papers.mjs';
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

export function browserQueue({out,proxy=DEFAULT_PROXY,report,downloadDir,parallel=10,python='python3'}) {
  const owned = new Set(), auth = new Set(), resolved = new Map();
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
    const {targetId} = await proxyPost(proxy,'/new?wait=0',url,Math.min(10000,time(end)));
    if (!targetId) throw problem('missing_target');
    owned.add(targetId);
    return targetId;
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
  async function resolve(j,left) {
    const end = Date.now()+Math.min(20000,left);
    j.source_url = resolver(j.doi);
    const tab = await open(j.source_url,end);
    try {
      const links = await poll(tab,end,async()=>{
        const [a,c] = await ev(tab,'[('+readServices+')(),'+get('classifyPage').build()+']',end);
        if (c.cas || c.cloudflare || c.captcha) throw problem('resolver_login',tab,{human:true});
        return a?.length ? a : null;
      });
      const candidates = routes(links,j.year).map(({name,db,index})=>({name,db,index}));
      if (!candidates.length) throw problem('no_supported_holding',tab);
      if (resolved.size < parallel) resolved.set(j.id,tab);
      else await close(tab).catch(()=>{});
      return candidates;
    } catch(e) {
      e.tab ||= tab;
      throw e;
    }
  }

  async function prepare(j,r,left) {
    const end = Date.now()+Math.min(left,60000);
    const tab = resolved.get(j.id) || await open(j.source_url,end);
    resolved.delete(j.id);
    let state = 'loading';
    try {
      // Resolve again inside this tab. A stale index must never select another service.
      const index = await poll(tab,Math.min(end,Date.now()+16000),async()=>{
        const links = await ev(tab,'('+readServices+')()',end);
        const service = links?.find(l=>l.name===r.name && l.index===r.index) ||
          links?.find(l=>l.name===r.name);
        return service && {index:service.index};
      });
      const moved = await ev(tab,'(()=>{const a=document.links['+index.index+'];'+
        'if(!a||a.innerText.trim().slice(0,140)!=='+JSON.stringify(r.name)+
        '||new URL(a.href).origin!==location.origin)return false;location.assign(a.href);return true})()',end);
      if (!moved) throw problem('holding_changed',tab);
      let humanSince = 0;
      return await poll(tab,end,async()=>{
        const classify = get('classifyPage').build();
        const probe = get(r.db)?.build({doi:j.doi,pii:j.pii}) || '{}';
        const js = '(()=>{const c='+classify+';return [c,('+probe+'),('+evidence+')('+
          JSON.stringify(j.doi)+','+JSON.stringify(j.title)+')]})()';
        const [c,p,e] = await ev(tab,js,end);
        state = access(r.db,c,p,e);
        if (state==='human') {
          humanSince ||= Date.now();
          if (c.cas || Date.now()-humanSince>8000) throw problem('login_or_verification',tab,{human:true});
        } else humanSince=0;
        if (state==='denied') throw problem(e.wrong?'article_mismatch':'no_access',tab);
        if (state!=='ready') return;
        return {tab,proof:c.host+' article + '+r.db+' access',pdfUrl:p.pdfUrl,pii:p.pii};
      });
    } catch(e) {
      if (e.human || state==='human') throw problem('login_or_verification',tab,{human:true});
      if (!e.code || e instanceof DOMException) throw problem('navigation_failed',tab);
      e.tab ||= tab;
      throw e;
    }
  }

  async function acquire(j,r,page,left) {
    const end=Date.now()+Math.min(45000,left);
    let target=page.tab;
    // Queued pages can be redirected or edited while another download runs.
    const live = await ev(target,'[location.hostname,('+evidence+')('+JSON.stringify(j.doi)+','+
      JSON.stringify(j.title)+')]',end);
    if (!live || providerFor(live[0])!==r.db || !live[1].matches || live[1].wrong ||
        live[1].denied || live[1].challenge) throw problem('article_changed',target);
    if (r.db==='jstor') {
      target=await open(page.pdfUrl,end);
      await poll(target,end,async()=>ev(target,
        '!!document.querySelector("terms-and-conditions-pharos-button")?.shadowRoot?.querySelector("button")',end));
    }
    const file=path.resolve(out,j.path);
    const args=[script('get-pdf.mjs'),'--target',target,'--keep-target','--publisher',r.db,
      '--out',file,'--arg','doi='+j.doi,'--timeout',String(time(end)/1000)];
    if (page.pii || j.pii) args.push('--arg','pii='+(page.pii || j.pii));
    if (downloadDir) args.push('--download-dir',downloadDir);
    try {
      await exec(process.execPath,args,{timeout:time(end)+2500});
      const {stdout}=await exec(python,[script('verify-one.py'),file,j.doi,j.title],{timeout:15000});
      const result=JSON.parse(stdout);
      if (result.status!=='success') throw problem('review_required',target,{review:true});
      if (target!==page.tab) await close(target).catch(()=>report({event:'cleanup deferred',tab:target}));
      return {verified:true,pages:result.pages,sha256:result.sha256,action:r.db,trigger:'automatic'};
    } catch(e) {
      if (fs.existsSync(file)) throw problem('review_required',target,{review:true});
      const reason = e.stderr?.match(/get-pdf: ([a-z_]+)/)?.[1] || 'download_failed';
      throw problem(reason,target);
    }
  }
  return {resolve,prepare,acquire,report,
    async complete(page,canary) {
      if (canary) auth.add(page.tab);
      else await close(page.tab);
    },
    async finish() {
      // Only successful, task-owned article tabs. Login and failure tabs never enter this set.
      for (const tab of [...auth,...resolved.values()]) await close(tab).catch(()=>report({event:'cleanup deferred',tab}));
    }
  };
}
