"""Phase 1 calibration: do the acoustic measures agree with the user's picks?

Reads runs/calibration/measures.csv, writes report.md and review.html next to it.
Primary variant (declared before looking at results): within-voice z-scoring.
Feature selection happens INSIDE each CV fold (top 3 by |AUC-0.5| on the training fold).
"""
import argparse, html, json, os, warnings
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score

warnings.filterwarnings("ignore")
K = 3
SEED = 7
FEATURES = ["duration_s", "articulation_rate_lps", "letters_per_s_overall", "pause_count", "pause_mean_s",
            "pause_std_s", "long_pause_ratio", "pause_time_frac", "long_pause_per_break", "break_mismatch",
            "f0_mean_st", "f0_range_st", "f0_std_st", "line_end_fall_st_per_s", "rms_range_db",
            "rms_slope_db_per_s", "breath_count"]
FAVS = ["chooser-85954-Orus", "chooser-85954-Zephyr"]
REF_ROOT = Path(os.environ.get("VO_ROOT", "/Users/siraj/github/poetry-bil-araby/voice-optimization"))


def auc_signed(x, y):
    m = ~np.isnan(x)
    if y[m].min() == y[m].max():
        return np.nan
    return roc_auc_score(y[m], x[m])


def boot_ci(x, y, n=1000, rng=None):
    rng = rng or np.random.default_rng(SEED)
    pos, neg = np.where(y == 1)[0], np.where(y == 0)[0]
    vals = []
    for _ in range(n):
        idx = np.concatenate([rng.choice(pos, len(pos)), rng.choice(neg, len(neg))])
        a = auc_signed(x[idx], y[idx])
        if not np.isnan(a):
            vals.append(a)
    return np.percentile(vals, [2.5, 97.5])


def zscore_within(df, col, by):
    g = df.groupby(by)[col]
    sd = g.transform("std").replace(0, np.nan)
    return ((df[col] - g.transform("mean")) / sd).fillna(0.0)


def twoway(df, col):
    v = df[col].astype(float).copy()
    for _ in range(20):
        v = v - v.groupby(df["voice"]).transform("mean")
        v = v - v.groupby(df["poemId"]).transform("mean")
    sd = v.std()
    return v / sd if sd > 0 else v * 0


def make_variant(df, name):
    out = pd.DataFrame(index=df.index)
    for f in FEATURES:
        s = df[f].astype(float)
        s = s.fillna(s.mean()) if name != "raw" else s
        d = df.assign(_x=s)
        if name == "raw":
            out[f] = s
        elif name == "voice-z":
            out[f] = zscore_within(d, "_x", "voice")
        elif name == "poem-z":
            out[f] = zscore_within(d, "_x", "poemId")
        elif name == "two-way":
            out[f] = twoway(d.assign(**{f: s}), f)
    return out


def select(X, y, k=K):
    a = np.array([abs(auc_signed(X[:, j], y) - 0.5) if not np.isnan(auc_signed(X[:, j], y)) else -1 for j in range(X.shape[1])])
    return np.argsort(-a)[:k]


def fit_predict(Xtr, ytr, Xte):
    Xtr = np.nan_to_num(Xtr); Xte = np.nan_to_num(Xte)
    sel = select(Xtr, ytr)
    mu, sd = Xtr[:, sel].mean(0), Xtr[:, sel].std(0) + 1e-9
    m = LogisticRegression(C=0.5, class_weight="balanced", max_iter=1000)
    m.fit((Xtr[:, sel] - mu) / sd, ytr)
    return m.decision_function((Xte[:, sel] - mu) / sd), sel


def cv_scores(X, y, groups=None):
    n = len(y); s = np.zeros(n)
    folds = [[i] for i in range(n)] if groups is None else [list(np.where(groups == g)[0]) for g in np.unique(groups)]
    for te in folds:
        tr = np.setdiff1d(np.arange(n), te)
        s[te], _ = fit_predict(X[tr], y[tr], X[te])
    return s


def ranks(scores, ids):
    order = np.argsort(-scores)
    r = {ids[i]: k + 1 for k, i in enumerate(order)}
    return r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=str(Path(__file__).parent / "runs/calibration"))
    d = Path(ap.parse_args().dir)
    df = pd.read_csv(d / "measures.csv")
    df["f0_mean_st"] = 12 * np.log2(df["f0_mean_hz"] / 100.0)
    df["break_mismatch"] = df["long_pauses_vs_breaks"].abs()
    lab = df[df.model.str.contains("3.8")].reset_index(drop=True)  # clips with peers
    lab_extra = df[~df.model.str.contains("3.8")].reset_index(drop=True)
    y = (lab.label == "liked").astype(int).values
    ids = lab.id.tolist()
    n_l, n_n = int(y.sum()), int((1 - y).sum())

    variants = ["raw", "voice-z", "poem-z", "two-way"]
    V = {v: make_variant(pd.concat([lab, lab_extra], ignore_index=True), v) for v in variants}
    nfit = len(lab)
    rng = np.random.default_rng(SEED)
    feat_rows = []
    for f in FEATURES:
        row = {"feature": f}
        for v in variants:
            x = V[v][f].values[:nfit]
            a = auc_signed(x, y); row[v] = a
            if v in ("raw", "voice-z", "poem-z"):
                lo, hi = boot_ci(x, y, rng=rng); row[v + "_lo"], row[v + "_hi"] = lo, hi
        feat_rows.append(row)
    ft = pd.DataFrame(feat_rows)

    res = {}
    for v in variants:
        X = V[v].values[:nfit]
        loo = cv_scores(X, y)
        lopo = cv_scores(X, y, lab.poemId.values)
        per_poem = {int(p): auc_signed(lopo[lab.poemId.values == p], y[lab.poemId.values == p]) for p in np.unique(lab.poemId)}
        per_poem_mean = float(np.nanmean(list(per_poem.values())))
        # bootstrap CI for LOO AUC (resample out-of-fold scores)
        bs = []
        pos, neg = np.where(y == 1)[0], np.where(y == 0)[0]
        for _ in range(1000):
            idx = np.concatenate([rng.choice(pos, len(pos)), rng.choice(neg, len(neg))])
            bs.append(roc_auc_score(y[idx], loo[idx]))
        r = ranks(loo, ids)
        fr = {f: r[f] for f in FAVS}
        top_q = all(fr[f] <= int(np.ceil(0.25 * len(ids))) for f in FAVS)
        _, sel = fit_predict(X, y, X[:1])
        res[v] = dict(loo=loo, lopo=lopo, loo_auc=roc_auc_score(y, loo), loo_ci=np.percentile(bs, [2.5, 97.5]),
                      lopo_auc=roc_auc_score(y, lopo), lopo_per_poem=per_poem, lopo_per_poem_mean=per_poem_mean,
                      fav_ranks=fr, top_q=top_q, sel=[FEATURES[i] for i in sel],
                      go=(roc_auc_score(y, loo) >= 0.75 and top_q))
    P = "voice-z"
    # permutation check of primary LOO AUC (full nested pipeline, 200 perms)
    perm = []
    Xp = V[P].values[:nfit]
    for _ in range(200):
        yp = rng.permutation(y)
        perm.append(roc_auc_score(yp, cv_scores(Xp, yp)))
    p_perm = float((np.sum(np.array(perm) >= res[P]["loo_auc"]) + 1) / 201)

    # final primary model on all data; score the 2.5 clip afterwards (voice-z using Enceladus stats)
    Xall = np.nan_to_num(V[P].values)
    s_all, _ = fit_predict(Xall[:nfit], y, Xall)
    extra_score = float(s_all[nfit]) if len(lab_extra) else None
    loo = res[P]["loo"]
    lab["score"] = loo
    order = np.argsort(-loo)
    rank_of = {ids[i]: k + 1 for k, i in enumerate(order)}
    lab["rank"] = lab.id.map(rank_of)
    liked_low = lab[lab.label == "liked"].sort_values("score").head(5)
    np_high = lab[lab.label == "not-picked"].sort_values("score", ascending=False).head(5)
    dis = pd.concat([liked_low, np_high]).sort_values("score")  # ordering irrelevant; both groups kept
    lab.to_csv(d / "loo_scores.csv", index=False)

    # within-voice embedding distance: liked vs not-picked centroid distance per voice
    emb_note = ""
    try:
        E = {i: np.load(d / "emb" / f"{i}.npy") for i in lab.id}
        diffs = []
        for vname, g in lab.groupby("voice"):
            L = [E[i] for i in g[g.label == "liked"].id]; N = [E[i] for i in g[g.label == "not-picked"].id]
            if L and N:
                mean_l = np.mean(L, 0); mean_n = np.mean(N, 0)
                within = np.mean([1 - np.dot(a, b) for a in E_vals(g, E) for b in E_vals(g, E) if a is not b])
                diffs.append((vname, float(1 - np.dot(mean_l, mean_n) / (np.linalg.norm(mean_l) * np.linalg.norm(mean_n))), float(within)))
        emb_note = "Embedding cosine distance between the liked and not-picked centroid per voice (vs mean within-voice pairwise distance): " + \
            "; ".join(f"{n} {a:.3f} (within {b:.3f})" for n, a, b in diffs) + ". Large centroid distance relative to within-voice spread would mean the picks track a speaker-identity or delivery shift; here this is descriptive only."
    except Exception as e:
        emb_note = f"Embedding analysis skipped: {e}"

    # ---------- report.md ----------
    def f2(x): return "n/a" if x is None or (isinstance(x, float) and np.isnan(x)) else f"{x:.2f}"
    R = res[P]
    verdict = "GO" if R["go"] else "NO-GO"
    ft["_best"] = ft["voice-z"].sub(0.5).abs()
    ftS = ft.sort_values("_best", ascending=False)
    L = []
    L.append("# Phase 1 calibration report\n")
    L.append(f"{len(lab)} clips with peers ({n_l} liked, {n_n} not-picked); the 2.5 Flash clip is excluded from fits and scored afterwards. Last 0.4 s of every clip ignored. No API calls.\n")
    L.append(f"## Verdict: {verdict}\n")
    L.append(f"Bar: LOO AUC >= 0.75 and both favourites in the top quartile (rank <= {int(np.ceil(0.25*len(ids)))} of {len(ids)}). Primary variant, declared in advance: within-voice z-score, top {K} features chosen inside each fold, L2 logistic regression.\n")
    L.append(f"- Leave-one-out AUC: **{R['loo_auc']:.2f}** (bootstrap 95% CI {R['loo_ci'][0]:.2f} to {R['loo_ci'][1]:.2f}); permutation p = {p_perm:.3f} (200 shuffles of the full pipeline)")
    L.append(f"- Leave-one-poem-out AUC: **{R['lopo_auc']:.2f}** (mean of per-poem AUCs {R['lopo_per_poem_mean']:.2f})")
    L.append(f"- Favourites: 85954 Orus rank {R['fav_ranks'][FAVS[0]]}, 85954 Zephyr rank {R['fav_ranks'][FAVS[1]]} of {len(ids)} (1 = highest LOO score)")
    L.append(f"- Features chosen by the final all-data model: {', '.join(R['sel'])}\n")
    L.append("### All variants\n")
    L.append("| variant | LOO AUC | LOPO AUC | fav ranks (Orus, Zephyr) | top-quartile favs | verdict |\n|---|---|---|---|---|---|")
    for v in variants:
        r = res[v]
        L.append(f"| {v} | {r['loo_auc']:.2f} | {r['lopo_auc']:.2f} | {r['fav_ranks'][FAVS[0]]}, {r['fav_ranks'][FAVS[1]]} | {'yes' if r['top_q'] else 'no'} | {'GO' if r['go'] else 'NO-GO'} |")
    L.append("\n### Features (AUC, liked = positive; 0.5 = no signal; sorted by within-voice distance from 0.5)\n")
    L.append("| feature | raw AUC [95% CI] | voice-z AUC [95% CI] | poem-z AUC [95% CI] | two-way AUC |\n|---|---|---|---|---|")
    for _, r in ftS.iterrows():
        L.append(f"| {r.feature} | {f2(r['raw'])} [{f2(r.raw_lo)}, {f2(r.raw_hi)}] | {f2(r['voice-z'])} [{f2(r['voice-z_lo'])}, {f2(r['voice-z_hi'])}] | {f2(r['poem-z'])} [{f2(r['poem-z_lo'])}, {f2(r['poem-z_hi'])}] | {f2(r['two-way'])} |")
    L.append("\n### Five biggest disagreements (primary variant, out-of-fold LOO score; higher = more 'liked-like')\n")
    L.append("Liked clips scored lowest:\n")
    for _, r in liked_low.iterrows():
        L.append(f"- `{r.id}` score {r.score:.2f} (rank {r['rank']}/{len(lab)}) - {r.audio}")
    L.append("\nNot-picked clips scored highest:\n")
    for _, r in np_high.iterrows():
        L.append(f"- `{r.id}` score {r.score:.2f} (rank {r['rank']}/{len(lab)}) - {r.audio}")
    if extra_score is not None:
        pct = float((s_all[:nfit] < extra_score).mean() * 100)
        L.append(f"\n### The 2.5 Flash clip (`{lab_extra.id[0]}`, liked)\n\nScored after fitting: {extra_score:.2f}, above {pct:.0f}% of the 30 in-sample scores (voice-z uses Enceladus statistics from the other 5 Enceladus clips; the model has seen those clips, so this is a rough check only).")
    L.append("\n### Within-voice speaker embeddings\n\n" + emb_note)
    L.append("\n### End-of-clip burst (diagnostic, excluded from scoring)\n")
    bd = df["end_burst_db_vs_body"]
    L.append(f"Last 0.4 s level relative to the body: median {bd.median():.1f} dB, max {bd.max():.1f} dB; clipped samples in last 100 ms: {int(df.end100_clipped.sum())} total, in last 0.4 s: {int(df.end400_clipped.sum())} total; max peak in last 100 ms {df.end100_peak.max():.2f}. Per-clip values are in measures.csv.\n")
    L.append("## Caveats\n")
    L.append(f"- n = {len(lab)} ({n_l} vs {n_n}); AUC CIs are wide (often +-0.2). A single feature near 0.65 is indistinguishable from noise. Clips are not independent: 5 poems x 6 voices, and voice is a strong confounder, since some voices were picked far more often (Zephyr 5/5 and Sulafat 4/5 liked; Enceladus only 2/5).")
    L.append("- Each voice has only 5 clips, so within-voice z-scores rest on 5 points. A LOO AUC below 0.5 (as seen here) is the known artefact of leave-one-out on tiny data (the held-out point shifts the training mean away from its own class) on top of no real signal; read it as 'about chance', not as an inverted signal.")
    L.append("- Normalisation statistics use all 30 clips (unlabelled), so they leak slightly; feature selection and model fitting are nested properly inside each fold.")
    L.append("- Pause threshold is relative (95th percentile level minus 30 dB), F0 uses Praat autocorrelation 70-400 Hz, breath detection is heuristic and found almost none (these are synthetic voices, so a near-zero count is expected). Line-end fall needs >= 8 voiced frames in the 0.5 s before a long pause and is missing for some clips (mean-imputed).")
    L.append("- The 2.5 Flash clip is a different model and poem; it has no peers, so it is only scored after the fact.")
    L.append("- The user picked on perceived quality in a particular session; the labels are one person's taste, not ground truth.")
    (d / "report.md").write_text("\n".join(L) + "\n")

    # ---------- review.html ----------
    def card(r, tag):
        src = "../../../" + r.audio
        return (f'<div class="card"><div class="tag">{html.escape(tag)}</div><b>{html.escape(r.id)}</b>'
                f'<div class="meta">label: {html.escape(r.label)} &middot; LOO score {r.score:.2f} &middot; rank {int(r["rank"])}/{len(lab)}</div>'
                f'<audio controls preload="none" src="{html.escape(src)}"></audio></div>')
    favs = lab[lab.id.isin(FAVS)]
    trs = "".join(
        f"<tr><td>{r.feature}</td><td>{f2(r['raw'])}</td><td>{f2(r['voice-z'])} [{f2(r['voice-z_lo'])}, {f2(r['voice-z_hi'])}]</td><td>{f2(r['poem-z'])}</td></tr>"
        for _, r in ftS.iterrows())
    page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Voice calibration review</title><style>
body{{background:#14110f;color:#ece4d6;font:16px/1.5 system-ui,sans-serif;margin:0;padding:24px;max-width:960px;margin-inline:auto}}
h1,h2{{font-weight:600}} .v{{display:inline-block;padding:6px 14px;border-radius:6px;font-weight:700;background:{'#2d5a3a' if R['go'] else '#6a2a2a'}}}
table{{border-collapse:collapse;width:100%;font-size:14px}} td,th{{border-bottom:1px solid #3a342d;padding:6px 8px;text-align:left}}
.grid{{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}} .card{{background:#1f1b17;border:1px solid #3a342d;border-radius:8px;padding:12px}}
.tag{{font-size:12px;color:#c9a96a;text-transform:uppercase;letter-spacing:.05em}} .meta{{color:#b9ae9c;font-size:13px;margin:4px 0 8px}} audio{{width:100%}}
</style></head><body>
<h1>Voice calibration review</h1>
<p><span class="v">{verdict}</span> LOO AUC {R['loo_auc']:.2f} (95% CI {R['loo_ci'][0]:.2f} to {R['loo_ci'][1]:.2f}), leave-one-poem-out AUC {R['lopo_auc']:.2f}. Favourite ranks: Orus {R['fav_ranks'][FAVS[0]]}, Zephyr {R['fav_ranks'][FAVS[1]]} of {len(ids)}. Bar: LOO AUC &ge; 0.75 and both favourites in the top quartile.</p>
<h2>Favourites (85954)</h2><div class="grid">{''.join(card(r, 'favourite') for _, r in favs.iterrows())}</div>
<h2>Liked, but scored lowest</h2><div class="grid">{''.join(card(r, 'liked, low score') for _, r in liked_low.iterrows())}</div>
<h2>Not picked, but scored highest</h2><div class="grid">{''.join(card(r, 'not-picked, high score') for _, r in np_high.iterrows())}</div>
<h2>Features (AUC, liked = positive)</h2>
<table><tr><th>feature</th><th>raw</th><th>within-voice z [95% CI]</th><th>within-poem z</th></tr>{trs}</table>
<p style="color:#b9ae9c">n=30 (20 liked / 10 not-picked): treat every number as noisy. See report.md for caveats.</p>
</body></html>"""
    (d / "review.html").write_text(page)
    print(verdict, f"LOO {R['loo_auc']:.3f} LOPO {R['lopo_auc']:.3f} p={p_perm:.3f}")
    json.dump({v: dict(loo_auc=res[v]["loo_auc"], lopo_auc=res[v]["lopo_auc"], fav=res[v]["fav_ranks"], go=bool(res[v]["go"])) for v in variants}, open(d / "summary.json", "w"), indent=1)


def E_vals(g, E):
    return [E[i] for i in g.id]


if __name__ == "__main__":
    main()
