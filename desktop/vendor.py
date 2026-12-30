"""Assemble the desktop engine against the sibling, immutable v5.1 source tree."""
from pathlib import Path
import shutil, sys
root=Path(__file__).resolve().parent
src=root.parent/'SKILL-v5.1'
target=Path(sys.argv[1])
target.mkdir(parents=True,exist_ok=True)
for f in (root/'engine').glob('*.mjs'):
    shutil.copy(f,target/f.name)
v=target/'vendor'
for sub in ['actions','probes','scripts']:
    (v/sub).mkdir(parents=True,exist_ok=True)
    if sub!='scripts':
        for p in (src/sub).glob('*.mjs'):
            shutil.copy(p,v/sub/p.name)
shutil.copy(src/'LICENSE',v/'LICENSE')
from platforms import write_routes
write_routes(src/'scripts/route-papers.mjs',v/'scripts/route-papers.mjs')
for p in ('route-history.mjs','scheduler.mjs'):
    shutil.copy(src/'scripts'/p,v/'scripts'/p)
# Keep resolver, publisher rules, polling and handoffs. Supply private transport
# and native verification in place of the standalone CLI's HTTP / Python paths.
source=(src/'scripts/browser-queue.mjs').read_text()
def change(old,new):
    global source
    assert source.count(old)==1,old
    source=source.replace(old,new)
source=source[source.index('import {DEFAULT_PROXY'):]
source=source[:source.index('const exec =')] + source[source.index('const problem ='):]
source="import {transfer} from '../../transfer.mjs';\n"+source
change("'./cdp-client.mjs'","'../../bridge.mjs'")
change("downloadDir,stats,python='python3'","stats")
change("while (Date.now()<end) {","while (Date.now()<end) {\n      if(proxy.stopping)throw problem('cancelled');")
change("async function open(url,end) {","async function open(url,end) {\n    if(proxy.stopping)throw problem('cancelled');")
change('if(e.human) protect(tab,\'alma\');',"""if(e.human){ protect(tab,'alma'); report({event:'attention',id:j.id,db:'alma',tab:protectedTabs.get('alma')}); }""")
change("if(human && tab) protect(tab,r.db);","if(human && tab) {protect(tab,r.db); report({event:'attention',id:j.id,db:r.db,tab:protectedTabs.get(r.db)});}")
# Recheck the retained article before taking back ownership. Never navigate
# or close the verification page on a failed check.
change("const url=directURL(j,r);", """if(r.resumeTab){
        tab=r.resumeTab;
        const page=await poll(tab,Math.min(end,Date.now()+15000),inspect);
        owned.add(tab);
        return page;
      }
      const url=directURL(j,r);""")
# Alma lists Nature journals as SpringerLink. The destination must still pass
# the Nature host, article and entitlement checks before the PDF action.
change("routes(links,j.year).map(({name,db,index})=>({name,db,index}))",
       """routes(links,j.year).map(({name,db,index})=>{
        if(db==='springer' && j.doi.toLowerCase().startsWith('10.1038/'))db='nature';
        return {name,db,index};
      })""")
change("if(db && db!==r.db)", """if(db==='springer' && r.db==='nature' && j.doi.startsWith('10.1038/'))return;
          if(db && db!==r.db)""")
# An authenticated SSO page can redirect on its own. Observe without interacting.
change("let tab,state='loading',humanSince=0;", "let tab,state='loading',humanSince=0,gateReason;")
change("if(c.cas) throw problem('login_or_verification',tab,{human:true});",
       """if(c.cas) {
            humanSince ||= Date.now();
            if(Date.now()-humanSince<8000)return;
            throw problem('institution_login',tab,{human:true});
          }
          humanSince=0;""")
change("if(c.cas || Date.now()-humanSince>8000) throw problem('login_or_verification',tab,{human:true});",
       """gateReason=c.cas?'institution_login':e.login && !e.challenge && !c.cloudflare && !c.captcha?'publisher_login':'publisher_verification';
        if(r.resumeTab || Date.now()-humanSince>8000) throw problem(gateReason,tab,{human:true});""")
change("if(human) throw problem('login_or_verification',protectedTabs.get(r.db),{human:true});",
       """if(human) throw problem(e.human?e.code:gateReason||'login_or_verification',protectedTabs.get(r.db),{human:true});""")
change("const file=path.resolve(out,j.path);"+source.split('const file=path.resolve(out,j.path);')[1].split('  return {resolve,prepare,acquire,report,')[0],"""const result=await transfer({proxy,out,j,r,page,end,protect,owned,release});
    sessions.set(r.db,page.host);
    return result;
  }
""")
# The profile extension accepts a fixed set of operations, never JavaScript.
for lhs,op in [
    ("const [a,c]=await ev(tab,", "services"),
    ("const [links,c]=await ev(tab,", "services"),
    ("const c=await ev(tab,", "classify"),
    ("const [c,p,e]=await ev(tab,", "inspect"),
    ("const live=await ev(target,", "live"),
    ("const moved=await ev(tab,", "select")
]:
    tab="target" if op=="live" else "tab"
    args="{index:service.index,name:r.name}" if op=="select" else "{}"
    rpc=f"proxy.inspect?await proxy.inspect({tab},'{op}',j,{args},Math.min(4000,time(end))):"
    change(lhs,lhs.replace('=await ev','='+rpc+'await ev'))
change("const url=directURL(j,r);","const url=proxy.inspect?null:directURL(j,r);")
change("let tab,state='loading',humanSince=0,gateReason;", "let tab,state='loading',humanSince=0,gateReason,unavailable=0;")
change("const c=proxy.inspect?await proxy.inspect(tab,'classify',j,{},Math.min(4000,time(end)))",
       """const c=proxy.inspect?await proxy.inspect(tab,'classify',j,{},Math.min(4000,time(end))).catch(err=>{
            if(err.message!=='page_unavailable')throw err;
            unavailable ||= Date.now();
            if(Date.now()-unavailable>10000)throw problem('login_or_verification',tab,{human:true});
            return {};
          })""")
# A hidden publisher tab may defer the article toolbar or verification.
# Activate the tab inside our window once, without raising the Chrome window.
change("const inspect=async()=>{","""let shown=false,waitingSince=0,matched=false,followed=false;
    const inspect=async()=>{""")
change("state=access(r.db,c,p,e);","""state=access(r.db,c,p,e);
      if(r.db==='pnas' && e.pnasLogin && state==='loading'){state='human';e.login=true;}
      if(r.db==='pnas' && state==='loading' && e.pnasIndex && !followed && /^10\\.1073\\/pnas\\.[0-9a-z.-]+$/i.test(j.doi)){
        followed=true;
        if(proxy.inspect)await proxy.inspect(tab,'pnasArticle',j);
        else await ev(tab,"location.hostname==='www.pnas.org' && location.pathname.startsWith('/toc/pnas/') && location.assign("+JSON.stringify('/doi/'+j.doi)+")",end);
        return;
      }
      if(proxy.inspect && ['wiley','sciencedirect'].includes(r.db)){
        matched=!!e.matches;
        if(!shown && !r.resumeTab && ['human','loading'].includes(state)){
          shown=true;
          await proxy.inspect(tab,'show');
        }
        if(state==='loading'){
          waitingSince ||= Date.now();
          if(Date.now()-waitingSince>12000)throw problem(matched?'manual_pdf':'manual_check',tab,{human:true});
        }else waitingSince=0;
      }""")
change("if(r.resumeTab || Date.now()-humanSince>8000)", "if(r.resumeTab || Date.now()-humanSince>(proxy.inspect?18000:8000))")
change("const human=e.human || state==='human';","""if(proxy.inspect && e.code==='page_timeout' && tab && ['wiley','sciencedirect'].includes(r.db)){
        e=problem(state==='human'?'publisher_verification':matched?'manual_pdf':'manual_check',tab,{human:true});
      }
      const human=e.human || state==='human';""")
change("springer:e.springer, nature:e.nature,", "springer:e.springer, nature:e.nature, pnas:e.pnas,")
page_js=(root/'chrome/page.js').read_text()
excerpt=page_js[page_js.index('function natureExcerpt('):page_js.index(' const p={}')]
change("export function evidence(doi,title) {", "export function evidence(doi,title) {\n"+excerpt)
change("nature:hrefs.some", """natureExcerpt:natureExcerpt(doi,title),
    pnasIndex:location.hostname==='www.pnas.org' && location.pathname.startsWith('/toc/pnas/') && !actual,
    pnas:location.hostname==='www.pnas.org' && actual.toLowerCase()===doi.toLowerCase() && !/get full access to this article|purchase, subscribe, or recommend this article/i.test(text),
    pnasLogin:location.hostname==='www.pnas.org' && /get full access to this article|purchase, subscribe, or recommend this article/i.test(text),
    nature:hrefs.some""")
change("const end=Date.now()+Math.min(45000,left);","const end=Date.now()+Math.min(['wiley','sciencedirect','nature'].includes(r.db)?73000:45000,left);")
change("const probe=get(r.db)?.build", "const probe=(r.db==='pnas'?null:get(r.db))?.build")
change("return {tab,host:c.host,proof:", "return {tab,natureExcerpt:e.natureExcerpt,host:c.host,proof:")
(v/'scripts/browser-queue.mjs').write_text(source)
