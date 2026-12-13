#!/usr/bin/env python3
"""Score cached runs. Rules (see docs/tashkeel/BAKEOFF.md):
 - marks canonicalised (shadda + sorted vowel), sun-letter shadda / silent article lam ignored,
   tanween-fatha on final alif moved onto the previous letter, dagger-alif/tatweel ignored;
 - only letters whose GOLD carries a mark are scored (the `std` DER on public sets counts all letters);
 - a line whose letters differ from the input counts every scored item wrong (skeleton failure).
"""
import argparse, json, random, sys
from collections import defaultdict
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import *

RUNS = CACHE / "runs"
FIELDS = ["der_e", "der_n", "dernoce_e", "dernoce_n", "wer_e", "wer_n", "wernoce_e", "wernoce_n",
          "lf_c", "lf_n", "ya_c", "ya_n", "shr_c", "shr_n", "shp_c", "shp_n",
          "sp_c", "sp_n", "skel_bad", "lines", "std_e", "std_n"]


def new():
    return dict.fromkeys(FIELDS, 0)


def score_line(gold, pred, hinted=None, overlay=False, hidden=False, lenient=False):
    c = new()
    c["lines"] = 1
    gw = words_of(gold)
    sk = lenient_skeleton if lenient else canon_skeleton
    ok = pred is not None and sk(pred) == sk(gold)
    pw = words_of(pred) if ok else None
    if ok and (len(pw) != len(gw) or any(len(a) != len(b) for a, b in zip(pw, gw))):
        ok, pw = False, None
    c["skel_bad"] = 0 if ok else 1
    hw = words_of(hinted) if hinted is not None else None
    if ok and overlay and hw is not None:
        for w, h in zip(pw, hw):
            for lp, lh in zip(w, h):
                if lh[1]:
                    lp[1] = lh[1]
    last_w = len(gw) - 1
    for wi, g in enumerate(gw):
        p = pw[wi] if ok else None
        w_has = w_has_n = w_err = w_err_n = False
        for li, (ch, gm) in enumerate(g):
            final = li == len(g) - 1
            pm = p[li][1] if ok else None
            hinted_letter = bool(hw and hw[wi][li][1])
            # shadda and spurious-mark bookkeeping (all letters, not masked)
            if SHADDA in gm:
                c["shr_n"] += 1
                c["shr_c"] += bool(ok and SHADDA in pm)
            elif ok and SHADDA in pm and not hinted_letter:
                c["shp_c"] += 0
                c["shp_n"] += 1  # false shadda
            if ok and not gm and not hinted_letter:
                c["sp_n"] += 1
                c["sp_c"] += bool(pm)
            elif not ok and not gm:
                c["sp_n"] += 1
            # possessive ya: word-final ya after kasra, no shadda/tanween in gold
            if final and ch == "ي" and li and "ِ" in g[li - 1][1] and SHADDA not in gm and not (set(gm) & set("ًٌٍ")):
                c["ya_n"] += 1
                if ok and SHADDA not in pm and not (set(pm) & set("ًٌٍ")) and "ِ" in p[li - 1][1]:
                    c["ya_c"] += 1
            if hidden and hinted_letter:
                continue
            if ch in "ءآأإؤئابتثجحخدذرزسشصضطظعغفقكلمنهوةيى":
                c["std_n"] += 1
                c["std_e"] += 0 if (ok and pm == gm) else 1
            if not gm:
                continue
            bad = (not ok) or pm != gm
            c["der_n"] += 1
            c["der_e"] += bad
            w_has = True
            w_err |= bad
            if not final:
                c["dernoce_n"] += 1
                c["dernoce_e"] += bad
                w_has_n = True
                w_err_n |= bad
            if final and wi == last_w:
                c["lf_n"] += 1
                c["lf_c"] += not bad
        if w_has:
            c["wer_n"] += 1
            c["wer_e"] += w_err
        if w_has_n:
            c["wernoce_n"] += 1
            c["wernoce_e"] += w_err_n
    return c


def add(a, b):
    for k in FIELDS:
        a[k] += b[k]


def metrics(c):
    pct = lambda e, n: round(100 * e / n, 2) if n else None
    return {
        "DER": pct(c["der_e"], c["der_n"]), "DER_noCE": pct(c["dernoce_e"], c["dernoce_n"]),
        "WER": pct(c["wer_e"], c["wer_n"]), "WER_noCE": pct(c["wernoce_e"], c["wernoce_n"]),
        "std_DER": pct(c["std_e"], c["std_n"]),
        "line_final_acc": pct(c["lf_c"], c["lf_n"]), "possessive_ya_acc": pct(c["ya_c"], c["ya_n"]),
        "shadda_recall": pct(c["shr_c"], c["shr_n"]),
        "shadda_false_adds_per_1k_letters": round(1000 * c["shp_n"] / max(c["der_n"] + c["sp_n"], 1), 2),
        "spurious_marks_pct": pct(c["sp_c"], c["sp_n"]),
        "skeleton_bad_lines_pct": pct(c["skel_bad"], c["lines"]),
        "n_scored_letters": c["der_n"], "n_lines": c["lines"],
    }


def load_run(system, set_name, variant):
    f = RUNS / system / f"{set_name}.{variant}.json"
    return json.load(open(f)) if f.exists() else None


def evaluate(rows, preds, hinted=None, overlay=False, hidden=False, ci=False, lenient=False):
    tot = new()
    per_poem = defaultdict(new)
    for i, r in enumerate(rows):
        if i >= len(preds):
            break
        c = score_line(r["gold"], preds[i], hinted[i] if hinted else None, overlay, hidden, lenient)
        add(tot, c)
        add(per_poem[r["poem"]], c)
    m = metrics(tot)
    if ci and len(per_poem) > 1:
        keys = list(per_poem)
        rng = random.Random(7)
        ders, wers = [], []
        for _ in range(300):
            s = new()
            for k in (rng.choice(keys) for _ in keys):
                add(s, per_poem[k])
            ders.append(100 * s["der_e"] / max(s["der_n"], 1)); wers.append(100 * s["wer_e"] / max(s["wer_n"], 1))
        ders.sort(); wers.sort()
        m["DER_ci95"] = [round(ders[7], 2), round(ders[292], 2)]
        m["WER_ci95"] = [round(wers[7], 2), round(wers[292], 2)]
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(HERE / "results.json"))
    a = ap.parse_args()
    systems = sorted(p.name for p in RUNS.iterdir() if p.is_dir())
    res = {}
    ing = load_jsonl(CACHE / "sets" / "ingold.jsonl")
    hint_rows = load_jsonl(CACHE / "sets" / "hints.jsonl")
    hinted = [r["hinted"] for r in hint_rows]
    for s in systems:
        res[s] = {}
        for set_name in ("ingold", "wikinews", "tashkeela", "sadeed25"):
            run = load_run(s, set_name, "strip")
            if not run:
                continue
            rows = load_jsonl(CACHE / "sets" / f"{set_name}.jsonl")
            rows = [rows[i] for i in run.get("idx", range(len(rows)))]
            m = evaluate(rows, run["out"], ci=(set_name == "ingold"))
            m["lines_per_sec"] = round(run["lines_per_sec"], 2)
            m["n_run_lines"] = run["n"]
            res[s][set_name] = m
            ml = evaluate(rows, run["out"], lenient=True)
            m["lenient_DER"], m["lenient_WER"], m["lenient_skeleton_bad_pct"] = ml["DER"], ml["WER"], ml["skeleton_bad_lines_pct"]
            if set_name == "ingold":
                by_era = defaultdict(list)
                for r, p in zip(rows, run["out"]):
                    by_era[r["era"]].append((r, p))
                res[s]["ingold_by_era"] = {e: evaluate([x[0] for x in v], [x[1] for x in v])["DER"] for e, v in sorted(by_era.items())}
        strip = load_run(s, "ingold", "strip")
        if strip:
            hr = [hint_rows[i] for i in strip["idx"]]
            hh = [hinted[i] for i in strip["idx"]]
            res[s]["hints"] = {
                "strip_input_all": evaluate(hr, strip["out"]),
                "strip_input_hidden": evaluate(hr, strip["out"], hh, hidden=True),
                "merged_all": evaluate(hr, strip["out"], hh, overlay=True),
                "merged_hidden": evaluate(hr, strip["out"], hh, overlay=True, hidden=True),
            }
            hrun = load_run(s, "hints", "hint")
            if hrun:
                hr = [hint_rows[i] for i in hrun["idx"]]
                hh = [hinted[i] for i in hrun["idx"]]
                res[s]["hints"]["raw_hinted_all"] = evaluate(hr, hrun["out"])
                res[s]["hints"]["raw_hinted_hidden"] = evaluate(hr, hrun["out"], hh, hidden=True)
                res[s]["hints"]["hinted_merged_hidden"] = evaluate(hr, hrun["out"], hh, overlay=True, hidden=True)
    json.dump(res, open(a.out, "w"), ensure_ascii=False, indent=1)
    print(f"wrote {a.out}")
    for s, r in res.items():
        for k in ("ingold", "wikinews", "tashkeela", "sadeed25"):
            if k in r:
                m = r[k]
                print(f"{s:14s} {k:9s} DER {m['DER']:>6} noCE {m['DER_noCE']:>6} WER {m['WER']:>6} noCE {m['WER_noCE']:>6} std {m['std_DER']:>6} skelbad% {m['skeleton_bad_lines_pct']}")


if __name__ == "__main__":
    main()
