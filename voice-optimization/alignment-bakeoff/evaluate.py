"""Compare each option's word starts to the reference. Writes results.json."""
import glob, json, os, sys
import numpy as np
from common import *

def stats(errs, total_words, covered, ref_words):
    e = np.abs(np.array(errs))
    if not len(e): return {}
    return {'n_compared': len(e), 'median_ms': round(float(np.median(e)) * 1000), 'p90_ms': round(float(np.percentile(e, 90)) * 1000),
            'within100_pct': round(100 * float((e <= .1).mean()), 1), 'within200_pct': round(100 * float((e <= .2).mean()), 1),
            'coverage_pct': round(100 * covered / total_words, 1), 'signed_median_ms': None}

its = {i['id']: i for i in items()}
res = {}
for d in sorted(glob.glob(f'{OUT}/opt*')):
    if not os.path.isdir(d) or d.endswith('_raw'): continue
    opt = os.path.basename(d)
    errs, signed, tw, cov = [], [], 0, 0
    per = {}
    for f in sorted(glob.glob(f'{d}/*.json')):
        r = json.load(open(f)); it = its[r['id']]
        ref = flat(it['ref']['wordStarts']); got = flat(r['wordStarts'])
        e, s = [], []
        for a, b in zip(ref, got):
            if a is None: continue
            tw += 1
            if b is not None:
                cov += 1; e.append(b - a)
        errs += e
        per[r['id']] = {'median_ms': round(1000 * float(np.median(np.abs(e)))) if e else None, 'p90_ms': round(1000 * float(np.percentile(np.abs(e), 90))) if e else None,
                        'wall_s': r.get('wall_s'), 'audio_s': r.get('audio_s')}
    st = stats(errs, tw, cov, tw)
    st['signed_median_ms'] = round(1000 * float(np.median(errs))) if errs else None
    st['files'] = len(per); st['per_file'] = per
    res[opt] = st
    print(opt, {k: v for k, v in st.items() if k != 'per_file'})
for s in glob.glob(f'{OUT}/*.summary.json'):
    j = json.load(open(s)); res.setdefault(j['option'], {})['summary'] = j
json.dump(res, open('results.json', 'w'), indent=1)

# ---- pairwise agreement and shared disagreements ----
names = {'ref': None, 'gemini': 'opt1_gemini', 'fastconformer': 'opt2_fastconformer_t1', 'parseh': 'opt3_parseh_t1', 'mms': 'opt4_mms_t1'}
data = {}
for k, o in names.items():
    for iid, it in its.items():
        if k == 'ref': data.setdefault(k, {})[iid] = flat(it['ref']['wordStarts'])
        else:
            f = f'{OUT}/{o}/{iid}.json'
            if os.path.exists(f): data.setdefault(k, {})[iid] = flat(json.load(open(f))['wordStarts'])
pair = {}
ks = list(names)
for i, a in enumerate(ks):
    for b in ks[i + 1:]:
        d = [abs(x - y) for iid in its for x, y in zip(data[a][iid], data[b][iid]) if x is not None and y is not None]
        d = np.array(d)
        pair[f'{a}~{b}'] = {'median_ms': round(1000 * float(np.median(d))), 'p90_ms': round(1000 * float(np.percentile(d, 90))), 'within100_pct': round(100 * float((d <= .1).mean()), 1)}
bad = []
tot = 0
for iid, it in its.items():
    ws = flat(words_of(it))
    for k, w in enumerate(ws):
        r = data['ref'][iid][k]
        if r is None: continue
        tot += 1
        errs = [abs(data[m][iid][k] - r) if data[m][iid][k] is not None else 9 for m in ('gemini', 'fastconformer', 'mms')]
        if all(e > .2 for e in errs): bad.append({'id': iid, 'word_index': k, 'word': w, 'ref': r, 'gemini': data['gemini'][iid][k], 'fastconformer': data['fastconformer'][iid][k], 'mms': data['mms'][iid][k]})
res['_pairwise'] = pair
res['_all_disagree_with_ref_200ms'] = {'count': len(bad), 'of': tot, 'examples': bad[:25]}
json.dump(res, open('results.json', 'w'), indent=1, ensure_ascii=False)
print(json.dumps(pair)); print('all-3-disagree', len(bad), 'of', tot)
