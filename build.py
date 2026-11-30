#!/usr/bin/env python3
"""Build the single-file Global TV Voice Studio from its modular sources.

Embed the original nine model files from either:
  1. --embedded-html <an existing standalone release>, no re-encoding; or
  2. --model-dir <folder containing the nine model files>.

The large JSON model block is streamed, so --embedded-html requires little RAM.
"""
from pathlib import Path
import argparse,base64,gzip,hashlib,json,mmap,re

root=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument('--output',type=Path,default=Path('GlobalTV_Voice_Studio_V5_38_0_Offline_Voice_Over.html'))
parser.add_argument('--model-dir',type=Path,default=None,help='Directory with the nine original model files')
parser.add_argument('--embedded-html',type=Path,default=None,help='Previous standalone release with embedded model assets')
args=parser.parse_args()
if bool(args.model_dir) == bool(args.embedded_html):
    parser.error('Pass exactly one of --model-dir or --embedded-html')

html=(root/'index.html').read_text(encoding='utf8')
shared=(root/'globaltv-refinement.js').read_text(encoding='utf8')
for runtime in ['globaltv-app.js','globaltv-inference.worker.js']:
    if not (root/runtime).read_text(encoding='utf8').startswith(shared):
        raise SystemExit('Run node sync-refinement.cjs before building: shared policy differs')
def inline(name):
    return re.sub(r'</script',r'<\\/script',(root/name).read_text(encoding='utf8'),flags=re.I)
for tag,filename in [('globaltv-prep-worker-code','globaltv-preprocess.worker.js'),
                     ('globaltv-worker-code','globaltv-inference.worker.js'),
                     ('globaltv-export-worker-code','globaltv-export.worker.js')]:
    code=inline(filename)
    if tag=='globaltv-prep-worker-code':code=inline('vietnamese-numbers.js')+'\n'+code
    marker=f'<script id="{tag}" type="text/plain"></script>'
    assert html.count(marker)==1,tag
    html=html.replace(marker,f'<script id="{tag}" type="text/plain">\n{code}\n</script>')
html=html.replace('<link rel="manifest" href="manifest.webmanifest">','')
html=html.replace('<script src="./vietnamese-numbers.js" defer></script>','')
html=html.replace('<script src="./globaltv-app.js" defer></script>',
                  '<script>\n'+inline('vietnamese-numbers.js')+'\n'+inline('globaltv-app.js')+'\n</script>')
marker='<script id="globaltv-embedded-model" type="application/json"></script>'
assert html.count(marker)==1
args.output.parent.mkdir(parents=True,exist_ok=True)

MODEL_FILES=['ort.min.js','ort-wasm-simd.wasm','ort-wasm.wasm','vietnamese_g2p.js',
             'text_encoder.onnx','duration_predictor.onnx','flow.onnx','decoder.onnx','tts_config.json']
if args.model_dir:
    files={}
    for name in MODEL_FILES:
        path=args.model_dir/name
        if not path.is_file():raise SystemExit(f'Missing original model file: {path}')
        raw=path.read_bytes();packed=gzip.compress(raw,compresslevel=9,mtime=0)
        files[name]={'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),
                     'data':base64.b64encode(packed).decode('ascii')}
    payload=json.dumps({'version':1,'encoding':'gzip+base64','files':files},
                       ensure_ascii=False,separators=(',',':'))
    html=html.replace(marker,'<script id="globaltv-embedded-model" type="application/json">\n'+payload+'\n</script>')
    args.output.write_text(html,encoding='utf8')
else:
    before,after=html.split(marker)
    start_tag=b'<script id="globaltv-embedded-model" type="application/json">'
    end_tag=b'</script>'
    with args.embedded_html.open('rb') as old, args.output.open('wb') as dest:
        mm=mmap.mmap(old.fileno(),0,access=mmap.ACCESS_READ)
        begin=mm.find(start_tag)
        if begin<0:raise SystemExit('Source HTML contains no embedded model block')
        end=mm.find(end_tag,begin+len(start_tag))
        if end<0:raise SystemExit('Source HTML embedded model is unterminated')
        end+=len(end_tag)
        # Source is v5.36.4 or another valid embedded release; verify all 9 entries
        # before copying bytes unchanged. No large JSON parse in memory.
        model=mm[begin:end]
        for name in MODEL_FILES:
            if ('"'+name+'"').encode() not in model:
                raise SystemExit(f'Model source missing: {name}')
        dest.write(before.encode('utf8'))
        chunk=4*1024*1024
        for off in range(begin,end,chunk):dest.write(mm[off:min(end,off+chunk)])
        dest.write(after.encode('utf8'))
        mm.close()
print(f'{args.output.resolve()} ({args.output.stat().st_size:,} bytes)')
