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
for p in ('route-papers.mjs','route-history.mjs','scheduler.mjs'):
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
(v/'scripts/browser-queue.mjs').write_text(source)
