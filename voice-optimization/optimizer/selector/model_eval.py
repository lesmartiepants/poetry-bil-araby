"""Leave-one-poem-out evaluation of simple scores and a tiny logistic combiner on within-poem-z features."""
import sys, numpy as np, pandas as pd
from sklearn.linear_model import LogisticRegression
import dataset, evalkit as E

df = pd.read_csv(dataset.R + 'selector/local.csv')
df = df[df.voice == 'Enceladus'].merge(pd.read_csv(dataset.R + 'selector/story_feats.csv'), on='takeId').reset_index(drop=True)
CAND = ['letters_per_s_overall', 'gaps_per_line', 'contrast', 'al_comp', 'pause_cv', 'f0_period_peak']
df = E.zwithin(df, CAND)
Z = [c + '_z' for c in CAND]

# fixed-sign simple scores (signs chosen from priors: faster/fewer gaps/more contrast = better; NOT tuned per fold)
df['s_pace'] = df['letters_per_s_overall_z']
df['s_pace_gaps'] = df['letters_per_s_overall_z'] - df['gaps_per_line_z']
df['s_pace_gaps_contrast'] = df['letters_per_s_overall_z'] - df['gaps_per_line_z'] + df['contrast_z']
df['s_random'] = np.random.default_rng(0).normal(size=len(df))


def lopo(cols, C=0.3):
    out = np.zeros(len(df))
    for p in df.poem.unique():
        tr, te = df.poem != p, df.poem == p
        m = LogisticRegression(C=C, max_iter=1000).fit(df.loc[tr, cols], df.loc[tr, 'ship'])
        out[te.values] = m.decision_function(df.loc[te, cols])
    return out


for name, cols in [('lr pace+gaps', Z[:2]), ('lr pace+gaps+contrast', Z[:3]), ('lr all6', Z)]:
    df['s_' + name.replace(' ', '_').replace('+', '_')] = lopo(cols)
for s in [c for c in df.columns if c.startswith('s_')]:
    print(E.report(df, s, s))
# absolute ship precision of "accept if score > within-poem median" is not meaningful for z-scores; use raw AUC instead
for s in ['s_pace', 's_lr_pace_gaps_contrast']:
    print(s, 'pooled AUC (absolute, ignores poem)', round(E.auc(df, s), 2))
