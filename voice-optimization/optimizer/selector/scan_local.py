"""Univariate scan of local features, within-poem-z. Sign is NOT chosen here from data for the headline;
we print both so the reader sees which direction each leans (data-driven sign = optimistic, flagged)."""
import pandas as pd, numpy as np
import dataset, evalkit as E

df = pd.read_csv(dataset.R + 'selector/local.csv')
df = df[df.voice == 'Enceladus'].reset_index(drop=True)
print('n takes', len(df), 'poems', df.poem.nunique(), 'ship rate', df.ship.mean().round(2))
skip = {'ship', 'takeId', 'poem', 'arm', 'voice', 'run'}
cols = [c for c in df.columns if c not in skip and df[c].dtype != object]
df = E.zwithin(df, cols)
rows = []
for c in cols:
    z = c + '_z'
    pa = E.pair_acc(df, z, boot=500)
    rows.append((c, pa['acc'], pa['lo'], pa['hi'], pa['n_pairs']))
rows.sort(key=lambda r: -abs(r[1] - .5))
for c, a, lo, hi, n in rows:
    print(f'{c:26s} pair acc (higher=better) {a:.2f} [{lo:.2f},{hi:.2f}]')
