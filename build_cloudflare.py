#!/usr/bin/env python3
"""Prepare the static client files used by the Cloudflare Worker deployment."""
from pathlib import Path
import shutil

ROOT=Path(__file__).resolve().parent
DIST=ROOT/'dist'
FILES=[
    'index.html',
    'globaltv-app.js',
    'globaltv-preprocess.worker.js',
    'globaltv-inference.worker.js',
    'globaltv-english.worker.js',
    'globaltv-export.worker.js',
    'globaltv-refinement.js',
    'vietnamese-numbers.js',
    'manifest.webmanifest',
    'service-worker.js',
    'assets/vietnamese_g2p.js',
]

shared=(ROOT/'globaltv-refinement.js').read_text(encoding='utf-8')
for runtime in ['globaltv-app.js','globaltv-inference.worker.js']:
    if not (ROOT/runtime).read_text(encoding='utf-8').startswith(shared):
        raise SystemExit('Run node sync-refinement.cjs before building: shared policy differs.')

if DIST.exists():
    shutil.rmtree(DIST)
for relative in FILES:
    source=ROOT/relative
    if not source.is_file():
        raise SystemExit(f'Missing deployment asset: {source}')
    target=DIST/relative
    target.parent.mkdir(parents=True,exist_ok=True)
    shutil.copy2(source,target)

print(f'Prepared {len(FILES)} static files in {DIST}')
