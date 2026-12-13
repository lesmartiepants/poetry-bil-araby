#!/usr/bin/env python3
"""Seeded example lines: gold vs Mishkal vs the best two systems. Differing words are wrapped in [[ ]]."""
import json, random, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import *
from score import load_run, score_line, add, new

def best_two():
    res = json.load(open(HERE / "results.json"))
    cand = [(s, r["ingold"]["DER"]) for s, r in res.items() if s != "mishkal" and "ingold" in r and r["ingold"]["n_run_lines"] > 1000]
    return [s for s, _ in sorted(cand, key=lambda x: x[1])[:2]]

def mark(gold, pred):
    gw, pw = ARABIC_WORD.findall(gold), ARABIC_WORD.findall(pred)
    if len(gw) != len(pw):
        return pred + "  (letters changed)"
    def differs(g, p):  # only letters the source marks count, as in the scorer
        a, b = words_of(g)[0], words_of(p)[0]
        return len(a) != len(b) or any(x[1] and x[1] != y[1] for x, y in zip(a, b))
    return " ".join(("[[%s]]" % p) if differs(g, p) else p for g, p in zip(gw, pw))

def main():
    systems = ["mishkal"] + (sys.argv[1:] or best_two())
    rows = load_jsonl(CACHE / "sets" / "ingold.jsonl")
    runs = {s: load_run(s, "ingold", "strip") for s in systems}
    pool = [i for i, r in enumerate(rows) if 5 <= len(r["gold"].split()) <= 9 and all(canon_skeleton(r["gold"]) == canon_skeleton(runs[s]["out"][i]) for s in systems)]
    random.Random("bakeoff-examples").shuffle(pool)
    out = []
    for i in pool[:10]:
        out.append(f"{rows[i]['poem']}/{rows[i]['i']} ({rows[i]['era']})")
        out.append(f"- gold: {rows[i]['gold']}")
        for s in systems:
            out.append(f"- {s}: {mark(rows[i]['gold'], runs[s]['out'][i])}")
        out.append("")
    print("\n".join(out))
if __name__ == "__main__":
    main()
