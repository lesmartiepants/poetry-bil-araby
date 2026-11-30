"""Would each option's output pass the server's validCues (strictly increasing known starts, line starts increasing)?"""
import json, glob, os
from common import *
res = {}
for o in ['opt1_gemini', 'opt2_fastconformer_t1', 'opt3_parseh_t1', 'opt4_mms_t1']:
    ok = 0; n = 0; viol = 0; words = 0
    for it in items():
        r = json.load(open(f'{OUT}/{o}/{it["id"]}.json')); n += 1
        prev = -1; good = True; ls = []
        for k, line in enumerate(r['wordStarts']):
            known = [x for x in line if x is not None]
            ls.append(known[0] if known else None)
            for x in known:
                words += 1
                if x <= prev: good = False; viol += 1
                prev = max(prev, x)
        ok += good
    res[o] = {'files_valid': ok, 'files': n, 'nonincreasing_words': viol}
print(json.dumps(res)); json.dump(res, open('validity.json', 'w'))
