"""Scorer 1: DTW shape matching on [log-F0 z, loudness z]. Local, no API calls.
Usage: python contour.py [--out runs/scorers]
Reuses measure.py constants/helpers. Scores each clip leave-one-out against the
liked / not-picked clips of the SAME poem; evaluates pairwise agreement with labels.
"""
import argparse, itertools, json
from pathlib import Path
import numpy as np, librosa, parselmouth
import measure as M

HOP_S = 0.05  # DTW resolution (50 ms); features computed at 10 ms then block-averaged
rng = np.random.default_rng(0)
FAVS = ("chooser-85954-Orus", "chooser-85954-Zephyr")


def features(y_full):
    y = y_full[: -int(M.TRIM_END * M.SR)]
    rms = librosa.feature.rms(y=y, frame_length=M.FRAME, hop_length=M.HOP, center=True)[0]
    db = 20 * np.log10(rms + 1e-7)
    snd = parselmouth.Sound(y.astype(np.float64), sampling_frequency=M.SR)
    f0 = snd.to_pitch_ac(time_step=0.01, pitch_floor=70, pitch_ceiling=400).selected_array["frequency"]
    n = min(len(db), len(f0)); db, f0 = db[:n], f0[:n]
    v = f0 > 0
    st = np.full(n, np.nan); st[v] = 12 * np.log2(f0[v] / 100.0)
    idx = np.arange(n)
    st = np.interp(idx, idx[v], st[v])  # interpolate unvoiced frames
    z = lambda a: (a - a.mean()) / (a.std() + 1e-9)
    k = int(HOP_S / 0.01)
    m = n // k * k
    ds = lambda a: a[:m].reshape(-1, k).mean(1)
    F = np.stack([ds(z(st)), ds(z(db))])  # (2, T)
    thr = np.percentile(db, 95) - 30.0
    sp = db > thr
    sr = M.runs(sp); first, last = sr[0][0], sr[-1][1]
    pauses = [(a, b) for a, b in M.runs(~sp) if a > first and b < last and (b - a) * 0.01 >= 0.15]
    return F, pauses, k


def dtw(A, B):
    D, wp = librosa.sequence.dtw(A, B, metric="euclidean")
    return float(D[-1, -1] / len(wp))


def line_segments(F, pauses, k, n_lines):
    """Split at the n_lines-1 longest pauses."""
    top = sorted(sorted(pauses, key=lambda p: p[1] - p[0], reverse=True)[: n_lines - 1])
    cuts = [int((a + b) / 2 / k) for a, b in top]
    edges = [0] + cuts + [F.shape[1]]
    return [F[:, a:b] for a, b in zip(edges[:-1], edges[1:]) if b - a >= 2]


def boot(wins, n=10000):
    wins = np.asarray(wins, float)
    s = rng.choice(wins, (n, len(wins))).mean(1)
    return float(wins.mean()), float(np.percentile(s, 2.5)), float(np.percentile(s, 97.5))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(M.REF_ROOT / "optimizer/runs/scorers"))
    ap.add_argument("--wav", default=str(M.REF_ROOT / "optimizer/runs/calibration/wav"))
    args = ap.parse_args()
    out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
    wavdir = Path(args.wav)
    refs = [c for c in json.loads((M.REF_ROOT / "references.json").read_text())["clips"] if "3.8" in c["model"]]
    poems = M.load_poems()
    feats = {}
    for c in refs:
        y, _ = librosa.load(wavdir / f"{c['id']}.wav", sr=M.SR, mono=True)
        feats[c["id"]] = features(y)
    by_poem = {}
    for c in refs:
        by_poem.setdefault(str(c["poemId"]), []).append(c)

    res = {}
    for variant in ("whole", "perline"):
        pairs, scores, dist_all = [], {}, {}
        n_fallback = 0
        for pid, cl in by_poem.items():
            K = len(poems[pid])
            ids = [c["id"] for c in cl]
            lab = {c["id"]: c["label"] for c in cl}
            Dm = {}
            for a, b in itertools.combinations(ids, 2):
                if variant == "whole":
                    d = dtw(feats[a][0], feats[b][0])
                else:
                    sa = line_segments(*feats[a], K)
                    sb = line_segments(*feats[b], K)
                    n = min(len(sa), len(sb))
                    d = float(np.mean([dtw(sa[i], sb[i]) for i in range(n)]))
                Dm[(a, b)] = Dm[(b, a)] = d
            dist_all[pid] = {"ids": ids, "labels": lab,
                             "matrix": [[0 if a == b else Dm[(a, b)] for b in ids] for a in ids]}
            L = [i for i in ids if lab[i] == "liked"]
            N = [i for i in ids if lab[i] != "liked"]
            for x in ids:
                lo = [Dm[(x, o)] for o in L if o != x]
                no = [Dm[(x, o)] for o in N if o != x]
                scores[(pid, x, "liked_only")] = float(np.mean(lo))
                if no:
                    scores[(pid, x, "contrast")] = float(np.mean(lo) - np.mean(no))
                else:  # lone not-picked clip: no peers to contrast against
                    scores[(pid, x, "contrast")] = float(np.mean(lo)); n_fallback += 1
            pairs += [(pid, l, n_) for l in L for n_ in N]
        rv = {"fallback_clips_in_contrast": n_fallback}
        for mode in ("contrast", "liked_only"):
            wins = [1.0 if scores[(p, l, mode)] < scores[(p, n_, mode)] else 0.0 for p, l, n_ in pairs]
            m, lo, hi = boot(wins)
            ranks = {}
            for p, cl in by_poem.items():
                order = sorted([c["id"] for c in cl], key=lambda x: scores[(p, x, mode)])
                for fav in FAVS:
                    if fav in order:
                        ranks[fav] = f"{order.index(fav)+1}/{len(order)}"
            rv[mode] = {"agreement": m, "ci95": [lo, hi], "n_pairs": len(wins), "favourite_ranks": ranks}
        res[variant] = rv
        (out / f"dtw-{variant}-matrices.json").write_text(json.dumps(dist_all, indent=1))
        (out / f"dtw-{variant}-scores.json").write_text(json.dumps({"|".join(k): v for k, v in scores.items()}, indent=1))
    (out / "contour-results.json").write_text(json.dumps(res, indent=1))
    print(json.dumps(res, indent=1))


if __name__ == "__main__":
    main()
