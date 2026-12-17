"""Reuse the final identity check before advancing a canary or releasing its tab."""
import json
import runpy
import sys
from pathlib import Path

check = runpy.run_path(str(Path(__file__).with_name('reconcile-pdfs.py')))['check']
file, doi, title, *meta = sys.argv[1:]
author, year = (meta + ["",""])[:2]
result = check(dict(path=file, doi=doi, title=title, author=author, year=year), Path.cwd())
print(json.dumps({k: result.get(k) for k in ('status', 'pages', 'sha256', 'identity', 'failure_reason')}))
