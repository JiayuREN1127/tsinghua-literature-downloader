"""Build a self-contained MV3 directory and a reproducible unpacked ZIP."""
from pathlib import Path
import base64, hashlib, json, os, shutil, tarfile, tempfile, urllib.request, zipfile

root=Path(__file__).resolve().parent
source=root/'src'
desktop=root.parent/'desktop'
skill=root.parent/'SKILL-v5.1'
manifest=json.loads((source/'manifest.json').read_text())
name='TLD-Chrome-'+manifest['version']
dest=root/'dist'
dest.mkdir(exist_ok=True)
url='https://registry.npmjs.org/pdfjs-dist/-/pdfjs-dist-6.5.438.tgz'
digest='vg8Pw1x+AFKy4AMDvhuWl5cOYV8d698UoEANoFFhc79hqXDnZQqnOXoxw3HG907WHOg1JYOvLhP756boddFxpA=='
assert set(manifest['host_permissions'])==set(json.loads((desktop/'chrome/manifest.json').read_text())['host_permissions'])
assert manifest['permissions']==['scripting'] and manifest['optional_permissions']==['downloads']

with tempfile.TemporaryDirectory(prefix='.tmp',dir=root) as td:
    t=Path(td)
    out=t/name
    shutil.copytree(source,out,ignore=shutil.ignore_patterns('.DS_Store'))
    archive=os.getenv('PDFJS_TGZ')
    # Reuse only the three pinned Mozilla files from our checked-in release.
    # No prior extension code is carried forward.
    previous=root/'TLD-Chrome-1.1.0.zip'
    if not archive and previous.is_file():
        expected='86a9fed38849d6d68c3fc5fb314028e196769ca4f5d4f829417122c70a939b5a'
        if hashlib.sha256(previous.read_bytes()).hexdigest()!=expected:
            raise SystemExit('Cached PDF.js bundle checksum mismatch')
        with zipfile.ZipFile(previous) as z:
            for f in ['pdf.min.mjs','pdf.worker.min.mjs','PDFJS-LICENSE.txt']:
                (out/f).write_bytes(z.read(f))
    elif not archive:
        archive=t/'pdfjs.tgz'
        with urllib.request.urlopen(url, timeout=90) as response, archive.open('wb') as target:
            shutil.copyfileobj(response,target)
    if archive:
        if base64.b64encode(hashlib.sha512(Path(archive).read_bytes()).digest()).decode()!=digest:
            raise SystemExit('PDF.js checksum mismatch')
        with tarfile.open(archive,'r:gz') as src:
            for f in ['build/pdf.min.mjs','build/pdf.worker.min.mjs','LICENSE']:
                data=src.extractfile('package/'+f).read()
                (out/('PDFJS-LICENSE.txt' if f=='LICENSE' else Path(f).name)).write_bytes(data)
    shutil.copy(skill/'LICENSE',out/'LICENSE.txt')
    import sys
    sys.path.insert(0,str(desktop))
    from platforms import write_routes
    write_routes(skill/'scripts/route-papers.mjs',out/'routes.js')
    shutil.copy(desktop/'chrome/page.js',out/'page.js')
    # Share the tested, browser-safe subset without bundling filesystem code.
    def part(s,a,b):
        assert s.count(a)==1 and s.count(b)==1,(a,b)
        return s[s.index(a):s.index(b)].strip()+'\n'
    saving=(desktop/'chrome/saving.js').read_text()
    # Keep the publisher guards and filename rules. Standalone tracks both
    # native downloads and local Blob IDs with its own transfer.js.
    (out/'saving.js').write_text(part(saving,'// Only observe','export async function watchDownload(')
        +saving[saving.index('// Runs only in the specific article tab.'):])
    imp=(desktop/'engine/import.mjs').read_text()
    reader=part(imp,'const txt =','function xlsx(')+part(imp,'function parse(','export function readInput(')
    reader+='export function readInput(text,ext=""){\n const rows=parse(text,ext)\n'+part(imp,'if(!rows.length)throw','export async function enrich(')
    ident=part((desktop/'engine/verify.mjs').read_text(),'const norm=','export async function verify(')
    (out/'records.js').write_text(reader+'\n'+ident)
    for f in (root/'icons').glob('*.png'):
        shutil.copy(f,out/f.name)
    for f in manifest['icons'].values():
        assert (out/f).is_file()
    bundle=t/(name+'.zip')
    with zipfile.ZipFile(bundle,'w') as z:
        for f in sorted(out.iterdir()):
            assert f.is_file()
            info=zipfile.ZipInfo(f.name)
            info.external_attr=0o100644 << 16
            z.writestr(info,f.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
    sha=hashlib.sha256(bundle.read_bytes()).hexdigest()
    if (dest/name).exists() or (dest/bundle.name).exists():
        raise SystemExit('Output already exists. Set a new version or move the previous build.')
    shutil.move(out,dest/name)
    shutil.move(bundle,dest/bundle.name)
    (dest/(bundle.name+'.sha256')).write_text(sha+'  '+bundle.name+'\n')
    print(dest/name, sha)
