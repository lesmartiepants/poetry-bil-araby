"""Build compare.html (+ audio/) for listening validation. Usage: python build_compare.py <out_dir>"""
import json, os, shutil, sys
from common import *
PICK = ['6818_Zephyr', '88842_Iapetus', '87421_Orus']
SRC = [('0', 'Reference (stored, current worker)', None), ('1', 'Gemini 3.5 Transcribe', 'opt1_gemini'), ('2', 'FastConformer int8', 'opt2_fastconformer_t1'),
       ('3', 'parseh int8', 'opt3_parseh_t1'), ('4', 'MMS-300m', 'opt4_mms_t1')]
out = sys.argv[1] if len(sys.argv) > 1 else 'compare_out'
os.makedirs(f'{out}/audio', exist_ok=True)
recs = []
for it in items():
    if it['id'] not in PICK: continue
    shutil.copy(it['file'], f'{out}/audio/{it["id"]}.m4a')
    srcs = []
    for k, name, o in SRC:
        ws = it['ref']['wordStarts'] if o is None else json.load(open(f'{OUT}/{o}/{it["id"]}.json'))['wordStarts']
        srcs.append({'key': k, 'name': name, 'starts': ws})
    recs.append({'id': it['id'], 'voice': it['voice'], 'duration': it['duration'], 'lines': it['lines'], 'sources': srcs})
html = open('compare.template.html', encoding='utf-8').read().replace('/*DATA*/[]', json.dumps(recs, ensure_ascii=False))
open(f'{out}/compare.html', 'w', encoding='utf-8').write(html)
print('wrote', out, [r['id'] for r in recs])
