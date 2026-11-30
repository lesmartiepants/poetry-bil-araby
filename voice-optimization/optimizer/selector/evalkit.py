"""Evaluation helpers: within-poem pairwise accuracy, pick-from-k, cluster (poem) bootstrap."""
import itertools
import numpy as np
import pandas as pd


def pair_stats(df, score):
    """per poem: (wins, n_pairs) over (yes,no) pairs; ties count 0.5."""
    out = {}
    for p, g in df.groupby('poem'):
        y = g[g.ship == 1][score].values
        n = g[g.ship == 0][score].values
        if len(y) == 0 or len(n) == 0:
            continue
        w = 0.0
        for a in y:
            for b in n:
                w += 1.0 if a > b else 0.5 if a == b else 0.0
        out[p] = (w, len(y) * len(n))
    return out


def pair_acc(df, score, boot=2000, seed=0):
    st = pair_stats(df, score)
    ps = list(st)
    W = np.array([st[p][0] for p in ps]); N = np.array([st[p][1] for p in ps])
    acc = W.sum() / N.sum()
    rng = np.random.default_rng(seed)
    bs = []
    for _ in range(boot):
        i = rng.integers(0, len(ps), len(ps))
        bs.append(W[i].sum() / N[i].sum())
    lo, hi = np.percentile(bs, [2.5, 97.5])
    macro = np.mean(W / N)
    return dict(acc=acc, lo=lo, hi=hi, macro=macro, n_pairs=int(N.sum()), n_poems=len(ps))


def pick_k(df, score, k, boot=2000, seed=0):
    """P(picked take is shipped) when k takes are drawn at random per poem and the top-scored is chosen.
    Exact: enumerate all k-subsets. Returns also random-pick baseline."""
    per = {}
    for p, g in df.groupby('poem'):
        s = g[score].values; y = g.ship.values
        if len(g) < k:
            continue
        tot = 0.0; base = 0.0; c = 0
        for sub in itertools.combinations(range(len(g)), k):
            ss = s[list(sub)]; yy = y[list(sub)]
            m = ss.max(); idx = np.where(ss == m)[0]
            tot += yy[idx].mean(); base += yy.mean(); c += 1
        per[p] = (tot / c, base / c)
    ps = list(per)
    A = np.array([per[p][0] for p in ps]); B = np.array([per[p][1] for p in ps])
    rng = np.random.default_rng(seed)
    bs = [A[rng.integers(0, len(ps), len(ps))].mean() for _ in range(boot)]
    d = [(A - B)[i].mean() for i in (rng.integers(0, len(ps), len(ps)) for _ in range(boot))]
    return dict(sel=A.mean(), rand=B.mean(), lo=np.percentile(bs, 2.5), hi=np.percentile(bs, 97.5),
                dlo=np.percentile(d, 2.5), dhi=np.percentile(d, 97.5), n=len(ps))


def auc(df, score):
    y = df.ship.values; s = df[score].values
    pos = s[y == 1]; neg = s[y == 0]
    return np.mean([(a > b) + 0.5 * (a == b) for a in pos for b in neg])


def zwithin(df, cols):
    out = df.copy()
    for c in cols:
        g = out.groupby('poem')[c]
        out[c + '_z'] = (out[c] - g.transform('mean')) / (g.transform('std').replace(0, np.nan))
        out[c + '_z'] = out[c + '_z'].fillna(0)
    return out


def report(df, score, name=''):
    pa = pair_acc(df, score)
    p2 = pick_k(df, score, 2); p3 = pick_k(df, score, 3)
    return (f"{name:28s} pair {pa['acc']:.2f} [{pa['lo']:.2f},{pa['hi']:.2f}] n={pa['n_pairs']} | "
            f"pick2 {p2['sel']:.2f} [{p2['lo']:.2f},{p2['hi']:.2f}] vs rand {p2['rand']:.2f} d=[{p2['dlo']:+.2f},{p2['dhi']:+.2f}] | "
            f"pick3 {p3['sel']:.2f} vs {p3['rand']:.2f}")
