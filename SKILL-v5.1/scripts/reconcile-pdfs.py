#!/usr/bin/env python3
"""Batch-final DOI/title check; write one log, never rename/delete PDFs."""
import argparse
import csv
import hashlib
import json
import re
from pathlib import Path


import shutil
import subprocess
import unicodedata


def norm(value):
    return re.sub(r'[\W_]', '', unicodedata.normalize('NFKC', value).casefold())


def ocr_first(page):
    binary = shutil.which('tesseract')
    if not binary:
        return ''
    try:
        scale = min(2.5, 2600 / max(page.rect.width, page.rect.height, 1))
        import fitz
        png = page.get_pixmap(matrix=fitz.Matrix(scale, scale), colorspace=fitz.csGRAY).tobytes('png')
        return subprocess.run([binary, 'stdin', 'stdout'], input=png, capture_output=True,
                              check=True, timeout=12).stdout.decode('utf8', 'replace')
    except (OSError, subprocess.SubprocessError, ValueError):
        return ''


def identify(row, first, text):
    title = row.get('title', '')
    doi = row.get('doi', '').strip().casefold()
    words = [w for w in re.findall(r'\w+', title.casefold()) if len(w) > 3]
    clean = norm(text)
    full = bool(norm(title)) and norm(title) in norm(first)
    overlap = round(sum(norm(w) in clean for w in words) / max(1, len(words)), 3)
    # Preserve DOI punctuation. A reference or another article's suffix cannot match a prefix.
    doi_text = re.sub(r'(?<=[/.-])\s*\n\s*', '', text.casefold())
    hit = bool(doi and re.search(r'(?<![\w.])'+re.escape(doi)+r'(?=$|[\s,;)\]>]|[.](?:\s|$))', doi_text))
    header = re.split(r'\n\s*(?:references|bibliography)\s*\n', first[:2200], flags=re.I)[0]
    declared = {v.rstrip('.,;').casefold() for v in re.findall(
        r'(?im)^\s*(?:doi\s*:?\s*(?:https?://(?:dx\.)?doi\.org/)?|https?://(?:dx\.)?doi\.org/)(10\.\d{4,9}/[^\s<>]+)', header)}
    conflict = bool(doi and len(declared)==1 and doi not in declared and
                    not any(doi.startswith(d) for d in declared))
    author = (row.get('author') or '').strip()
    surname = author.split(',')[0] if ',' in author else (author.split() or [''])[-1]
    year = str(row.get('year') or '')
    metadata = (len(norm(surname))>=2 and
                re.search(r'(?<!\w)'+re.escape(surname.strip())+r'(?!\w)',header,re.I)
                and re.fullmatch(r'\d{4}',year) and re.search(r'\b'+year+r'\b',header))
    identity = ''
    if not conflict:
        if hit and (full or overlap >= .7):
            identity = 'doi_title'
        elif full and metadata and len(norm(title))>=12:
            identity = 'title_author_year'
    return dict(doi_match=hit, title_overlap=overlap, identity=identity,
                status='success' if identity else 'review_required',
                failure_reason='doi_conflict' if conflict else '' if identity else 'insufficient_identity')


def check(row, root):
    result = dict(row)
    if row.get('status') in ('skipped', 'unresolved', 'failed'):
        return result
    p = Path(row.get('path', ''))
    if not p.is_absolute():
        p = root / p
    try:
        import fitz
        if not p.is_file() or p.read_bytes()[:4] != b'%PDF':
            raise ValueError('missing_or_not_pdf')
        with fitz.open(p) as doc:
            if not len(doc):
                raise ValueError('zero_pages')
            pages = [doc[i].get_text() for i in range(min(3, len(doc)))]
            result['pages'] = len(doc)
            evidence = identify(row, pages[0], '\n'.join(pages))
            if not evidence['identity'] and evidence['failure_reason']!='doi_conflict' and (
                    len(norm(pages[0]))<180 or (doc[0].get_images() and evidence['title_overlap']<.4)):
                scan = ocr_first(doc[0])
                if scan:
                    evidence = identify(row, scan, scan+'\n'+'\n'.join(pages))
                    if evidence['identity']:
                        evidence['identity'] = 'ocr_'+evidence['identity']
            result.update(evidence)
        result['bytes'] = p.stat().st_size
        result['sha256'] = hashlib.sha256(p.read_bytes()).hexdigest()
    except Exception as e:
        result.update(status='review_required', failure_reason='invalid_pdf', detail=type(e).__name__)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', type=Path, required=True)
    parser.add_argument('--log', type=Path, required=True)
    args = parser.parse_args()
    if args.log.exists():
        parser.error('log already exists; choose a new path')
    rows = json.loads(args.manifest.read_text())
    if len({r['id'] for r in rows}) != len(rows):
        parser.error('duplicate paper IDs in manifest')
    results = [check(r, args.manifest.parent) for r in rows]
    fields = ['id', 'title', 'doi', 'source_database', 'source_url', 'action', 'trigger', 'attempts', 'path', 'status', 'failure_reason', 'pages', 'identity', 'doi_match', 'title_overlap', 'bytes', 'sha256']
    args.log.parent.mkdir(parents=True, exist_ok=True)
    with args.log.open('x', newline='') as f:
        writer = csv.DictWriter(f, fields, delimiter='\t', extrasaction='ignore')
        writer.writeheader()
        for row in results:
            if isinstance(row.get('attempts'), (list, dict)):
                row['attempts'] = json.dumps(row['attempts'], ensure_ascii=False)
            writer.writerow(row)
    counts = {s: sum(r.get('status') == s for r in results) for s in sorted({r.get('status', 'unknown') for r in results})}
    print(json.dumps({'counts': counts, 'log': str(args.log)}, ensure_ascii=False))


if __name__ == '__main__':
    main()
