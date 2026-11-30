"""Storytelling signal: per-line dynamics, contrast between lines, and alignment with text-predicted line weights.
Writes runs/selector/story_feats.csv (one row per take) and prints within-poem pairwise accuracy."""
import json, numpy as np, pandas as pd
from scipy.stats import spearmanr
import dataset, perline, evalkit as E

W = json.load(open(dataset.R + 'selector/story.json'))


def zs(x):
    x = np.asarray(x, float)
    m = np.isnan(x)
    if m.all():
        return np.zeros_like(x)
    x = np.where(m, np.nanmean(x), x)
    s = x.std()
    return (x - x.mean()) / s if s > 1e-9 else np.zeros_like(x)


def rho(a, b):
    if np.std(a) < 1e-9 or np.std(b) < 1e-9:
        return 0.0
    r = spearmanr(a, b).correlation
    return 0.0 if np.isnan(r) else float(r)


def story_feats(path, lines, weights):
    d = perline(path, lines) if False else perline_mod(path, lines)
    if d is None:
        return {}
    w = np.array(weights, float)
    slow = -zs(np.log(d['tempo']))
    loud = zs(d['loud'])
    rng = zs(d['rng'])
    pb = zs(d['pb'])
    comp = (slow + loud + rng + pb) / 4
    f = {}
    for k, v in dict(slow=slow, loud=loud, rng=rng, pb=pb, comp=comp).items():
        f['al_' + k] = rho(v, w)
    # contrast: how much each channel varies across lines (relative to its mean)
    f['cv_tempo'] = float(np.std(np.log(d['tempo'])))
    f['sd_loud'] = float(np.nanstd(d['loud']))
    f['sd_rng'] = float(np.nanstd(d['rng']))
    f['cv_pb'] = float(np.std(d['pb'][1:]) / (np.mean(d['pb'][1:]) + 1e-6)) if len(d['pb']) > 2 else 0.0
    f['contrast'] = float(np.mean([zs(np.log(d['tempo'])).std() * 0 + np.std(np.log(d['tempo'])), np.nanstd(d['loud']) / 6, np.nanstd(d['rng']) / 4]))
    # alignment weighted by how much the poem's weights vary (uniform poems carry no alignment info)
    f['w_sd'] = float(w.std())
    # peak-line hit: is the max-weight line the (a) slowest (b) loudest-composite
    top = np.flatnonzero(w == w.max())
    f['peak_comp_rank'] = float(np.mean([(comp > comp[i]).sum() for i in top]) / max(len(w) - 1, 1))  # 0 = top
    return f


perline_mod = perline.perline

if __name__ == '__main__':
    P = dataset.poems()
    df = pd.read_csv(dataset.R + 'selector/local.csv')
    rows = []
    for t in dataset.load():
        if t['voice'] != 'Enceladus':
            continue
        lines = P[t['poemId']]['lines']
        w = [x['weight'] for x in W[t['poemId']]]
        f = story_feats(t['path'], lines, w)
        f['takeId'] = t['takeId']
        rows.append(f)
    sf = pd.DataFrame(rows)
    sf.to_csv(dataset.R + 'selector/story_feats.csv', index=False)
    d = df.merge(sf, on='takeId')
    d = E.zwithin(d, [c for c in sf.columns if c != 'takeId'])
    print('n', len(d))
    for c in [c for c in sf.columns if c not in ('takeId', 'w_sd')]:
        for s in ('', '_z'):
            pa = E.pair_acc(d, c + s, boot=500)
            print(f'{c + s:22s} pair {pa["acc"]:.2f} [{pa["lo"]:.2f},{pa["hi"]:.2f}]')
