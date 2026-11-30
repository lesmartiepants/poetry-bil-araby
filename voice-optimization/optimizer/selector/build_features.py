"""Compute local features for all labelled takes -> runs/selector/local.csv"""
import re, json, pandas as pd
import dataset, features

OUT = dataset.R + 'selector/local.csv'
if __name__ == '__main__':
    P = dataset.poems()
    rows = []
    for t in dataset.load():
        lines = P[t['poemId']]['lines']
        nl = len(lines)
        nlet = len(re.findall(r'[ء-ي]', ' '.join(lines)))
        f = features.feats(t['path'], nl, nlet)
        f.update(takeId=t['takeId'], poem=t['poemId'], arm=t['arm'], voice=t['voice'], ship=t['ship'], run=t['run'],
                 stt_cov=t['stt'].get('coverage'), stt_extra=t['stt'].get('extra'), stt_lastcov=t['stt'].get('lastLineCoverage'),
                 stt_nmiss=len(t['stt'].get('missingLines', [])), len_ratio=t['gates']['length']['ratio'],
                 gate_pass=int(t['pass']), end_peak=t['endBurst']['peak'], end_clipped=t['endBurst']['clipped'])
        rows.append(f)
        print(t['takeId'], flush=True)
    pd.DataFrame(rows).to_csv(OUT, index=False)
