"""Partial tashkeel check on whatever transcripts + vocalized references exist (sanity only; not enough for CIs)."""
import json
import dataset, tashkeel as T

R = dataset.R + 'selector/'
v = json.load(open(R + 'vocalized.json'))
t = json.load(open(R + 'tashkeel_f38.json'))
lab = {r['takeId']: (r['poemId'], r['ship']) for r in dataset.load()}
n = 0
for k, txt in t.items():
    if k not in lab or lab[k][0] not in v:
        continue
    c = T.compare(v[lab[k][0]], txt)
    n += 1
    print(k.replace('Enceladus-', ''), 'ship', lab[k][1], 'wordmis', round(c['tk_wordmis'], 2), 'linefinal_mis', c['tk_linefinal_mis'], 'match', round(c['tk_match'], 2))
print('n', n)
