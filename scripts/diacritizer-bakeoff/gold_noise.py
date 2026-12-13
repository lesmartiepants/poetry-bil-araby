#!/usr/bin/env python3
"""Gold-noise probe: letters where two engines agree with each other but both disagree with the source.
  python gold_noise.py catt_eo fine_tashkeel [--examples 20]
"""
import random, sys, json
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from score import *

def main():
    a, b = sys.argv[1], sys.argv[2]
    rows = load_jsonl(CACHE / "sets" / "ingold.jsonl")
    ra, rb = load_run(a, "ingold", "strip")["out"], load_run(b, "ingold", "strip")["out"]
    tot = dis = fin = 0
    ex = []
    for i, r in enumerate(rows):
        if canon_skeleton(ra[i]) != canon_skeleton(r["gold"]) or canon_skeleton(rb[i]) != canon_skeleton(r["gold"]):
            continue
        gw, aw, bw = words_of(r["gold"]), words_of(ra[i]), words_of(rb[i])
        raw_g, raw_a = ARABIC_WORD.findall(r["gold"]), ARABIC_WORD.findall(ra[i])
        for wi, (g, x, y) in enumerate(zip(gw, aw, bw)):
            bad = []
            for li, (ch, gm) in enumerate(g):
                if not gm:
                    continue
                tot += 1
                if x[li][1] == y[li][1] != gm:
                    dis += 1
                    fin += li == len(g) - 1
                    bad.append(li)
            if bad:
                rb_words = ARABIC_WORD.findall(rb_text := rb[i])
                ex.append({"poem": r["poem"], "line": r["i"], "source_word": raw_g[wi], "engine_word": raw_a[wi],
                           "final_letter": (len(g) - 1) in bad, "text": r["gold"]})
    out = {"engines": [a, b], "gold_marked_letters": tot, "agree_disagree_with_source": dis,
           "per_1000_letters": round(1000 * dis / tot, 1), "share_on_final_letter_pct": round(100 * fin / max(dis, 1), 1),
           "words_with_such_letters": len(ex)}
    print(json.dumps(out, ensure_ascii=False))
    random.Random("bakeoff-noise").shuffle(ex)
    for e in ex[:20]:
        print(f"{e['poem']}/{e['line']} {'[final]' if e['final_letter'] else '[inner]'} source: {e['source_word']}  engine: {e['engine_word']}  | {e['text']}")

if __name__ == "__main__":
    main()
