"""Style families + per-voice comparison + review page, from runs/profile/profiles.json. No API calls.

Usage: python profile_analyze.py [--out runs/profile]
Writes analysis.json, report.md (appends notes.md if present), review.html.
Everything here is descriptive: 31 clips, 5 poems, 6 voices. No significance testing.
"""
import argparse, collections, html, json, os
from pathlib import Path

import numpy as np
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.spatial.distance import squareform
from sklearn.metrics import silhouette_score

REF_ROOT = Path(os.environ.get("VO_ROOT", "/Users/siraj/github/poetry-bil-araby/voice-optimization"))
FAVS = ["chooser-85954-Orus", "chooser-85954-Zephyr"]
VOCAB = {"END": ["FALL", "LEVEL", "RISE", "SUSPEND"], "MADD": ["STRETCH", "-"], "PAUSE": ["SHORT", "MED", "LONG"],
         "BREATH": ["breath", "none"], "CAES": ["tight", "even", "wide"], "TEMPO": ["SLOW", "EVEN", "FAST"],
         "PROMN": ["P0", "P1", "P2", "P3+"], "PROMPOS": ["E", "M", "L"], "BUILD": ["FADE", "STEADY", "BUILD"]}
PHRASE = {
    "END=FALL": "lets line endings fall", "END=LEVEL": "keeps line endings level", "END=RISE": "lifts the pitch at line endings",
    "END=SUSPEND": "leaves line endings hanging high, unresolved", "MADD=STRETCH": "holds the last vowel of the line",
    "MADD=-": "moves off the last vowel without lingering", "PAUSE=LONG": "takes long pauses after lines",
    "PAUSE=SHORT": "moves on quickly after a line", "PAUSE=MED": "uses mid-length pauses after lines",
    "BREATH=breath": "takes an audible breath between lines", "BREATH=none": "has no audible breath between lines",
    "CAES=tight": "barely pauses between half-lines", "CAES=even": "leaves a modest gap between half-lines",
    "CAES=wide": "leaves as big a gap between half-lines as between verses", "TEMPO=FAST": "speeds up on some lines",
    "TEMPO=SLOW": "slows down on some lines", "TEMPO=EVEN": "keeps an even pace", "PROMN=P0": "has lines with no clear accent",
    "PROMN=P1": "puts one accent in a line", "PROMN=P2": "puts two accents in a line", "PROMN=P3+": "packs lines with many accents",
    "PROMPOS=E": "puts its strongest accent early in the line", "PROMPOS=M": "puts its strongest accent mid-line",
    "PROMPOS=L": "puts its strongest accent late in the line", "BUILD=BUILD": "swells in loudness through the line",
    "BUILD=FADE": "trails off in loudness through the line", "BUILD=STEADY": "keeps the loudness steady through the line"}


# ------------------------------------------------------------------ token statistics
def chan_tokens(p, ch):
    L = p["lines"]
    if ch == "END": return [r["END"] for r in L if r["END"] != "NA"]
    if ch == "MADD": return [r["MADD"] for r in L]
    if ch == "PAUSE": return [r["PAUSE"] for r in L if r["PAUSE"] != "END"]
    if ch == "BREATH": return ["breath" if r["breath"] else "none" for r in L if r["PAUSE"] != "END"]
    if ch == "CAES": return [r["CAES"] for r in L if r["CAES"] != "-"]
    if ch == "TEMPO": return [r["TEMPO"] for r in L if r["TEMPO"] != "NA"]
    if ch == "PROMN": return [r["PROMN"] for r in L]
    if ch == "PROMPOS": return [r["PROMPOS"] for r in L if r["PROMPOS"] != "-"]
    if ch == "BUILD": return [r["BUILD"] for r in L if r["BUILD"] != "NA"]


def bigram_tokens(p):
    L = p["lines"]
    b = {"END>PAUSE": [(r["END"], r["PAUSE"]) for r in L if r["END"] != "NA" and r["PAUSE"] != "END"]}
    for ch in ("END", "PAUSE", "TEMPO"):
        b[ch + ">" + ch] = [(a[ch], c[ch]) for a, c in zip(L, L[1:]) if a[ch] not in ("NA", "END") and c[ch] not in ("NA", "END")]
    return b


def prop(tokens, vocab):
    n = len(tokens)
    return None if n == 0 else np.array([sum(t == v for t in tokens) / n for v in vocab])


def features(p):
    f = {ch: prop(chan_tokens(p, ch), VOCAB[ch]) for ch in VOCAB}
    bg = {}
    for k, pairs in bigram_tokens(p).items():
        a, c = k.split(">")
        va, vc = VOCAB.get(a, VOCAB["PAUSE"]), VOCAB.get(c, VOCAB["PAUSE"])
        pairs_vocab = [(x, y) for x in va for y in vc]
        n = len(pairs)
        bg[k] = None if n == 0 else np.array([sum(q == pv for q in pairs) / n for pv in pairs_vocab])
    return f, bg


def flat_tokens(p):
    """token -> proportion, e.g. 'END=FALL'."""
    out = {}
    for ch, vocab in VOCAB.items():
        pr = prop(chan_tokens(p, ch), vocab)
        for v, x in zip(vocab, pr if pr is not None else [np.nan] * len(vocab)):
            out[f"{ch}={v}"] = float(x)
    return out


def chan_dist(fa, fb):
    ds = [0.5 * np.abs(fa[k] - fb[k]).sum() for k in fa if fa[k] is not None and fb[k] is not None]
    return float(np.mean(ds)) if ds else np.nan


FIELDS = ["END", "MADD", "PAUSE", "breath", "TEMPO", "BUILD", "PROMN"]


def edit_distance(pa, pb):
    A, B = pa["lines"], pb["lines"]

    def sub(x, y):
        d = [(x[k] != y[k]) for k in FIELDS]
        return float(np.mean(d))
    n, m = len(A), len(B)
    D = np.zeros((n + 1, m + 1)); D[:, 0] = np.arange(n + 1); D[0, :] = np.arange(m + 1)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            D[i, j] = min(D[i - 1, j] + 1, D[i, j - 1] + 1, D[i - 1, j - 1] + sub(A[i - 1], B[j - 1]))
    return D[n, m] / max(n, m)


def distance_matrices(P):
    F = [features(p) for p in P]
    n = len(P)
    Dt, Db, De = (np.zeros((n, n)) for _ in range(3))
    for i in range(n):
        for j in range(i + 1, n):
            Dt[i, j] = Dt[j, i] = chan_dist(F[i][0], F[j][0])
            Db[i, j] = Db[j, i] = chan_dist(F[i][1], F[j][1])
            De[i, j] = De[j, i] = edit_distance(P[i], P[j])
    return Dt, Db, De


def norm(D):
    iu = np.triu_indices_from(D, 1)
    return D / np.nanmedian(D[iu])


# ------------------------------------------------------------------ clustering
MIN_FAMILY = 3  # declared up front: a "family" of 1-2 clips is an outlier, not a style


def cluster(D):
    """Average and complete linkage, k=2..4. Returns {(method,k): {...}}; 'valid' = every family has >= MIN_FAMILY clips."""
    res = {}
    for method in ("average", "complete"):
        Z = linkage(squareform(D, checks=False), method)
        for k in (2, 3, 4):
            lab = fcluster(Z, k, "maxclust")
            sizes = sorted(collections.Counter(lab).values())
            res[(method, k)] = {"labels": lab, "sizes": sizes, "valid": sizes[0] >= MIN_FAMILY and len(sizes) == k,
                                "silhouette": float(silhouette_score(D, lab, metric="precomputed")) if len(set(lab)) > 1 else float("nan")}
    return res


# ------------------------------------------------------------------ plain English
def share(xs, v):
    return sum(x == v for x in xs) / len(xs) if xs else 0.0


def describe(p):
    e, m, pa = chan_tokens(p, "END"), chan_tokens(p, "MADD"), chan_tokens(p, "PAUSE")
    br, ca, te = chan_tokens(p, "BREATH"), chan_tokens(p, "CAES"), chan_tokens(p, "TEMPO")
    bu = chan_tokens(p, "BUILD")
    f, up = share(e, "FALL"), share(e, "SUSPEND") + share(e, "RISE")
    if f >= 0.8: a = "Nearly every line ending falls away"
    elif f >= 0.6: a = "Most line endings fall away"
    elif f >= 0.4: a = "Line endings often fall, but a good number are held level or lifted"
    elif up >= 0.35: a = "Line endings often hang or lift, as if unresolved"
    else: a = "Line endings are mixed, with no single habit"
    st = share(m, "STRETCH")
    b = "the last vowel is held on many lines" if st >= 0.35 else "the last vowel is sometimes held" if st >= 0.15 else "the last sound is rarely lingered on"
    out = f"{a}, and {b}."
    c2 = []
    lo, sh = share(pa, "LONG"), share(pa, "SHORT")
    if lo >= 0.3 and sh >= 0.3: c2.append("gaps between lines are uneven, some long and some quick")
    elif lo >= 0.3: c2.append("long gaps after many lines")
    elif sh >= 0.3: c2.append("it moves on quickly after many lines")
    else: c2.append("gaps after lines are fairly even in length")
    bt = share(br, "breath")
    if bt >= 0.4: c2.append("an audible breath after many lines (automatic guess, unverified)")
    elif bt >= 0.15: c2.append("an occasional audible breath (automatic guess, unverified)")
    if ca:
        w, t = share(ca, "wide"), share(ca, "tight")
        c2.append("a clear gap between half-lines" if w >= 0.4 else "only a brief catch between half-lines" if t >= 0.4 else "a modest gap between half-lines")
    if te and share(te, "FAST") + share(te, "SLOW") >= 0.6: c2.append("the pace shifts from line to line")
    if bu and share(bu, "BUILD") >= 0.35: c2.append("loudness often swells through a line")
    elif bu and share(bu, "FADE") >= 0.35: c2.append("loudness often trails off through a line")
    pn = np.mean([r["prom_n"] for r in p["lines"]])
    if pn >= 2: c2.append("many small pitch-and-volume accents")
    elif pn <= 0.8: c2.append("few accents, so a smooth delivery")
    t2 = "; ".join(c2[:5])
    return out + " " + t2[0].upper() + t2[1:] + "."


def family_summary(F, allmean, members):
    diffs = []
    for k in F:
        if np.isnan(F[k]) or np.isnan(allmean[k]): continue
        diffs.append((F[k] - allmean[k], k))
    diffs.sort(key=lambda x: -abs(x[0]))
    more = [PHRASE[k] for d, k in diffs if d >= 0.12][:4]
    less = [PHRASE[k] for d, k in diffs if d <= -0.12][:3]
    s = f"Compared with the average clip, these {len(members)} readings "
    if more: s += "more often " + "; ".join(more) + "."
    if less: s += (" They less often " if more else "less often ") + "; ".join(less) + "."
    if not more and not less: s += "do not stand out on any single trait."
    return s


# ------------------------------------------------------------------ main analysis
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(REF_ROOT / "optimizer/runs/profile"))
    out = Path(ap.parse_args().out)
    P = json.loads((out / "profiles.json").read_text())
    refs = {c["id"]: c for c in json.loads((REF_ROOT / "references.json").read_text())["clips"]}
    for p in P:
        p["model"] = refs[p["id"]]["model"]
        p["vkey"] = p["voice"] if p["model"].startswith("gemini-3.8") else p["voice"] + " (2.5 lab)"
        p["desc"] = describe(p)
    n = len(P)
    Dt, Db, De = distance_matrices(P)
    D = (norm(Dt) + norm(Db) + norm(De)) / 3
    D = np.nan_to_num(D, nan=float(np.nanmean(D)))
    np.fill_diagonal(D, 0)
    cl = cluster(D)
    valid = [k for k in cl if cl[k]["valid"]]
    best = max(valid or cl, key=lambda k: cl[k]["silhouette"])
    labs = cl[best]["labels"]
    order = sorted(set(labs), key=lambda f: -(labs == f).sum())
    fam_id = {f: i + 1 for i, f in enumerate(order)}
    for p, l in zip(P, labs): p["family"] = fam_id[l]
    flats = [flat_tokens(p) for p in P]
    keys = list(flats[0])
    allmean = {k: float(np.nanmean([f[k] for f in flats])) for k in keys}
    fams = []
    for fid in sorted(fam_id.values()):
        idx = [i for i, p in enumerate(P) if p["family"] == fid]
        F = {k: float(np.nanmean([flats[i][k] for i in idx])) for k in keys}
        defining = sorted(((F[k] - allmean[k], k) for k in keys if not np.isnan(F[k])), key=lambda x: -abs(x[0]))[:6]
        liked = sum(P[i]["label"] == "liked" for i in idx)
        fams.append({"id": fid, "members": [P[i]["id"] for i in idx], "n": len(idx), "liked": liked,
                     "defining": [(k, round(F[k], 2), round(d, 2)) for d, k in defining],
                     "summary": family_summary(F, allmean, idx)})
    total_liked = sum(p["label"] == "liked" for p in P)
    # confounds
    xt_poem = collections.defaultdict(collections.Counter); xt_voice = collections.defaultdict(collections.Counter)
    for p in P:
        xt_poem[p["family"]][p["poemId"]] += 1; xt_voice[p["family"]][p["vkey"]] += 1
    # per-voice
    pervoice = {}
    for v in sorted({p["vkey"] for p in P}):
        ps = [(p, f) for p, f in zip(P, flats) if p["vkey"] == v]
        lk = [f for p, f in ps if p["label"] == "liked"]; npk = [f for p, f in ps if p["label"] != "liked"]
        entry = {"liked": [p["poemId"] for p, _ in ps if p["label"] == "liked"],
                 "not_picked": [p["poemId"] for p, _ in ps if p["label"] != "liked"]}
        if lk and npk:
            diffs = [(float(np.nanmean([f[k] for f in lk]) - np.nanmean([f[k] for f in npk])), k) for k in keys]
            diffs = [d for d in diffs if not np.isnan(d[0])]
            diffs.sort(key=lambda x: -abs(x[0]))
            entry["diffs"] = [(k, round(d, 2)) for d, k in diffs[:6] if abs(d) >= 0.15]
        else:
            entry["diffs"] = None
        pervoice[v] = entry
    (out / "analysis.json").write_text(json.dumps({
        "silhouettes": {f"{k[0]}-{k[1]}": [round(v["silhouette"], 3), v["sizes"], v["valid"]] for k, v in cl.items()}, "chosen": list(best), "families": fams,
        "pervoice": pervoice, "all_mean": allmean}, ensure_ascii=False, indent=1, default=float))
    write_report(out, P, fams, cl, best, total_liked, xt_poem, xt_voice, pervoice)
    write_review(out, P, fams)
    print("families", [(f["id"], f["n"], f["liked"]) for f in fams], "chosen", best, {k: round(v["silhouette"], 2) for k, v in cl.items()})


# ------------------------------------------------------------------ report
def write_report(out, P, fams, cl, best, total_liked, xt_poem, xt_voice, pervoice):
    statuses = collections.Counter(p["seg"]["status"] for p in P)
    breaths = sum(r["breath"] for p in P for r in p["lines"]); npause = sum(1 for p in P for r in p["lines"] if r["PAUSE"] != "END")
    L = ["# Reading profile report", "",
         "Descriptive only. 31 clips (5 poems x 6 voices + 1 lab clip); per-voice groups have 1 to 5 clips. No significance tests are used.", "",
         "## Segmentation", "",
         f"Each stored line (a hemistich for classical poems; poem 85954 is free verse) was matched to the K largest pauses (K = lines - 1). "
         f"{statuses['clean']} of {len(P)} clips aligned cleanly, {statuses['uncertain']} uncertain, {statuses['mismatch']} mismatched. "
         "`clean` = the K-th pause is at least 0.15 s and either 1.2x the next pause or the boundaries sit within 5 percent of where letter counts predict. "
         "Uncertain clips are kept in the clustering but flagged:", ""]
    for p in P:
        if p["seg"]["status"] != "clean": L.append(f"- {p['id']} ({p['label']}): {p['seg']['why']}")
    L += ["", "## Style families (token + bigram + edit distance, hierarchical clustering)", "",
          "Silhouette (linkage, k, family sizes): " + "; ".join(f"{k[0]} k={k[1]} sil={v['silhouette']:.2f} sizes={v['sizes']}{'' if v['valid'] else ' (has a family under 3 clips, not eligible)'}" for k, v in cl.items()) + f". Chosen by best silhouette among eligible partitions: {best[0]} linkage, k={best[1]}. "
          "Silhouette below about 0.25 means weak structure; read the families as loose groupings, not types.", "",
          f"Overall: {total_liked} of {len(P)} clips are liked ({total_liked / len(P):.0%}).", "",
          "Liked / total per family, for every eligible partition:", ""]
    for k, v in cl.items():
        if v["valid"]:
            cells = []
            for f in sorted(set(v["labels"])):
                mem = [p for p, l in zip(P, v["labels"]) if l == f]
                cells.append(f"{sum(p['label'] == 'liked' for p in mem)}/{len(mem)}")
            L.append(f"- {k[0]} k={k[1]} (sil {v['silhouette']:.2f}): " + ", ".join(cells))
    L.append("")
    for f in fams:
        L.append(f"### Family {f['id']}: {f['n']} clips, {f['liked']} liked ({f['liked'] / f['n']:.0%})")
        L.append(f["summary"]); L.append("")
        L.append("Defining tokens (family share, difference from all-clip average): " + "; ".join(f"{k} {v:.2f} ({d:+.2f})" for k, v, d in f["defining"])); L.append("")
        L.append("Members: " + ", ".join(f"{m} [{next(p['label'] for p in P if p['id'] == m)}]" for m in f["members"])); L.append("")
        L.append(f"Poems in family: {dict(xt_poem[f['id']])}. Voices: {dict(xt_voice[f['id']])}"); L.append("")
    L += ["## Per voice: liked vs not-picked (tiny n, descriptive)", "",
          "Entries are differences in mean token share (liked minus not-picked), shown only when 0.15 or larger.", ""]
    for v, e in pervoice.items():
        head = f"- **{v}**: liked on poems {e['liked']}, not picked on {e['not_picked']}. "
        if e["diffs"] is None:
            head += "No comparison possible (" + ("all liked" if not e["not_picked"] else "none liked") + ")."
        elif not e["diffs"]:
            head += "No token differs by 0.15 or more."
        else:
            head += "; ".join(f"{k} {d:+.2f}" for k, d in e["diffs"]) + "."
        L.append(head)
    L += ["", "## The two favourites next to the other voices (poem 85954)", ""]
    for p in P:
        if p["poemId"] == "85954":
            tag = "FAVOURITE " if p["id"] in FAVS else ""
            L.append(f"- **{tag}{p['voice']}** [{p['label']}, family {p['family']}, seg {p['seg']['status']}]: {p['desc']}")
            L.append(f"  `{p['signature']}`")
    L += ["", "## Breath detection", "",
          f"A band-limited noise-burst detector (2-6 kHz energy fraction, spectral flatness, at least 8 dB above that clip's pause floor, 120-900 ms, excluding 80 ms either side of speech) "
          f"flags a breath in {breaths} of {npause} between-line pauses ({breaths / npause:.0%}), spread unevenly across clips (0 to about half the pauses). "
          "I cannot hear audio, so this is NOT validated: the review page lets you check each `+breath` chip by ear. The pauses are not digital silence "
          "(floor roughly -55 to -65 dB below peak), and phase 1's detector only looked at flatness."]
    notes = out / "notes.md"
    if notes.exists(): L += ["", notes.read_text()]
    (out / "report.md").write_text("\n".join(L) + "\n")


# ------------------------------------------------------------------ review page
def chips_for(r):
    c = []
    def add(tag, label, seek):
        c.append({"tag": tag, "label": label, "seek": round(max(0.0, seek), 2)})
    s, e = r["start"], r["end"]
    add("END", "END " + r["END"], max(s, e - 1.2))
    if r["MADD"] == "STRETCH": add("MADD", "STRETCH", max(s, e - 1.2))
    if r["PAUSE"] != "END": add("PAUSE", "pause " + r["PAUSE"] + (f" {r['pause_s']:.1f}s" if r["pause_s"] else ""), e - 0.3)
    if r["breath"]: add("BREATH", "breath", e + 0.1)
    if r["CAES"] != "-": add("CAES", "caesura " + r["CAES"], e - 0.3)
    if r["TEMPO"] != "NA": add("TEMPO", r["TEMPO"], s)
    add("PROM", r["PROMN"] + ("@" + r["PROMPOS"] if r["PROMPOS"] != "-" else ""), s)
    if r["BUILD"] != "NA": add("BUILD", r["BUILD"], s)
    return c


def write_review(out, P, fams):
    data = {"families": [{"id": f["id"], "summary": f["summary"], "n": f["n"], "liked": f["liked"]} for f in fams],
            "clips": [{"id": p["id"], "voice": p["voice"], "poem": p["poemId"], "label": p["label"], "family": p["family"],
                       "src": "../../../" + p["audio"], "seg": p["seg"]["status"], "why": p["seg"]["why"], "desc": p["desc"],
                       "sig": p["signature"],
                       "lines": [{"i": r["i"], "role": r["role"], "start": r["start"], "end": r["end"], "text": r["text"],
                                  "chips": chips_for(r)} for r in p["lines"]]} for p in P]}
    (out / "review.html").write_text(PAGE.replace("__DATA__", json.dumps(data, ensure_ascii=False)))


PAGE = r"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Reading profile review</title>
<style>
:root{--bg:#0f1115;--card:#181b22;--fg:#e8e6df;--mut:#9aa0ab;--acc:#d9b36a;--ok:#5fbf8a;--bad:#e0675f;--line:#262a33}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,sans-serif;padding:0 16px 90px}
h1{font-size:20px;margin:18px 0 4px}h2{font-size:17px;margin:28px 0 6px;color:var(--acc)}p.help{color:var(--mut);margin:4px 0 10px;font-size:13px}
.fam{background:#14171d;border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin-bottom:12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;margin:12px 0}
.hd{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.hd b{font-size:14px}
.badge{font-size:11px;padding:1px 8px;border-radius:99px;border:1px solid var(--line);color:var(--mut)}
.liked{color:var(--ok);border-color:var(--ok)}.np{color:var(--bad);border-color:var(--bad)}.warn{color:var(--acc);border-color:var(--acc)}
audio{width:100%;margin:8px 0}.desc{margin:6px 0}.tog{display:inline-flex;gap:6px;margin:4px 0}
button{font:inherit;background:#222733;color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:5px 10px;cursor:pointer}
button.on{background:var(--acc);color:#111;border-color:var(--acc)}button.on.no{background:#555;color:#fff;border-color:#777}
.row{border-top:1px solid var(--line);padding:6px 0}.rh{font-size:12px;color:var(--mut);display:flex;justify-content:space-between;gap:8px}
.ar{direction:rtl;font-family:'Amiri','Noto Naskh Arabic',serif;font-size:18px;color:var(--fg)}
.chip{display:inline-flex;margin:3px 4px 3px 0;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:#20242e}
.chip .m{border:0;border-radius:0;padding:4px 8px;font-size:13px;background:none}.chip .s{border:0;border-left:1px solid var(--line);border-radius:0;padding:4px 7px;font-size:13px;color:var(--mut);background:#191c24}
.chip.hear{border-color:var(--ok)}.chip.hear .s{color:var(--ok)}.chip.absent{border-color:var(--bad);opacity:.7}.chip.absent .s{color:var(--bad)}
textarea{width:100%;background:#12151b;color:var(--fg);border:1px solid var(--line);border-radius:8px;padding:6px;margin-top:6px;font:inherit;min-height:44px}
#bar{position:fixed;left:0;right:0;bottom:0;background:#0b0d11;border-top:1px solid var(--line);padding:10px 16px;display:flex;gap:10px;align-items:center}
#bar span{color:var(--mut);font-size:12px}
</style></head><body>
<h1>Reading profile review</h1>
<p class="help">Tap a chip to jump to the moment it describes. The small circle beside it cycles: unrated, tick (I hear it), cross (not there). Rate each clip description and each family summary as "resonates" or "doesn't matter to me". "Copy feedback" copies JSON to send back.</p>
<div id="root"></div>
<div id="bar"><button id="copy">Copy feedback</button><span id="stat"></span></div>
<script>
const DATA=__DATA__;
let S={chips:{},desc:{},fam:{},wrong:{},notes:{}};
try{const x=localStorage.getItem('profile-review-v1');if(x)S=Object.assign(S,JSON.parse(x))}catch(e){}
const save=()=>{try{localStorage.setItem('profile-review-v1',JSON.stringify(S))}catch(e){};stat()};
const $=(t,c,h)=>{const e=document.createElement(t);if(c)e.className=c;if(h!==undefined)e.textContent=h;return e};
function toggles(store,key){const w=$('span','tog');const mk=(v,t)=>{const b=$('button',S[store][key]===v?'on'+(v==='dismiss'?' no':''):'',t);
 b.onclick=()=>{S[store][key]=S[store][key]===v?undefined:v;save();[...w.children].forEach(c=>c.remove());build(w)};return b};
 const build=w=>{w.append(mk('resonates','resonates'),mk('dismiss',"doesn't matter to me"))};build(w);return w}
const fams={};DATA.families.forEach(f=>fams[f.id]=f);
const root=document.getElementById('root');
DATA.families.forEach(f=>{
 root.append($('h2','',`Family ${f.id}: ${f.n} clips, ${f.liked} liked`));
 const fb=$('div','fam');fb.append($('div','',f.summary),toggles('fam','F'+f.id));root.append(fb);
 DATA.clips.filter(c=>c.family===f.id).forEach(c=>{
  const card=$('div','card');const hd=$('div','hd');hd.append($('b','',`${c.voice} · poem ${c.poem}`));
  hd.append($('span','badge '+(c.label==='liked'?'liked':'np'),c.label));
  hd.append($('span','badge'+(c.seg==='clean'?'':' warn'),'segmentation '+c.seg));
  card.append(hd);if(c.why)card.append($('p','help','Alignment note: '+c.why));
  const au=$('audio');au.controls=true;au.preload='none';au.src=c.src;card.append(au);
  card.append($('div','desc',c.desc),toggles('desc',c.id));
  const wl=$('label','help');const cb=$('input');cb.type='checkbox';cb.checked=!!S.wrong[c.id];cb.onchange=()=>{S.wrong[c.id]=cb.checked;save()};
  wl.append(cb,' tags look wrong for this clip');card.append($('div'),wl);
  c.lines.forEach(L=>{
   const r=$('div','row');const rh=$('div','rh');rh.append($('span','',`L${L.i+1} ${L.role} · ${L.start}-${L.end}s`));r.append(rh);
   if(L.text)r.append($('div','ar',L.text));
   L.chips.forEach(ch=>{const k=`${c.id}|${L.i}|${ch.tag}`;const w=$('span','chip');
    const m=$('button','m',ch.label);m.onclick=()=>{au.currentTime=ch.seek;au.play().catch(()=>{})};
    const s=$('button','s');const paint=()=>{const v=S.chips[k]||0;s.textContent=v===1?'✓':v===2?'✗':'○';w.className='chip'+(v===1?' hear':v===2?' absent':'')};
    s.onclick=()=>{S.chips[k]=((S.chips[k]||0)+1)%3;paint();save()};paint();w.append(m,s);r.append(w)});
   card.append(r)});
  const ta=$('textarea');ta.placeholder='note on this clip';ta.value=S.notes[c.id]||'';ta.oninput=()=>{S.notes[c.id]=ta.value;save()};card.append(ta);
  root.append(card)})});
function stat(){const v=Object.values(S.chips).filter(x=>x).length;document.getElementById('stat').textContent=`${v} chips rated`}
document.getElementById('copy').onclick=async()=>{
 const byId={};DATA.clips.forEach(c=>byId[c.id]=c);const chips=[];
 Object.entries(S.chips).forEach(([k,v])=>{if(!v)return;const [id,li,tag]=k.split('|');const c=byId[id],L=c.lines[+li],ch=L.chips.find(x=>x.tag===tag);
  chips.push({clip:id,line:L.i+1,role:L.role,tag,chip:ch.label,state:v===1?'hear':'absent',t_line_start:L.start,t_line_end:L.end,t_seek:ch.seek})});
 const out={chips,
  clip_descriptions:DATA.clips.map(c=>({clip:c.id,description:c.desc,rating:S.desc[c.id]||null,tags_look_wrong:!!S.wrong[c.id],note:S.notes[c.id]||''})),
  families:DATA.families.map(f=>({family:f.id,summary:f.summary,rating:S.fam['F'+f.id]||null}))};
 const t=JSON.stringify(out,null,1);
 try{await navigator.clipboard.writeText(t)}catch(e){const a=$('textarea');a.value=t;document.body.append(a);a.select();document.execCommand('copy');a.remove()}
 document.getElementById('stat').textContent='copied '+chips.length+' chip ratings'};
stat();
</script></body></html>"""

if __name__ == "__main__":
    main()
