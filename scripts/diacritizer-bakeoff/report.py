#!/usr/bin/env python3
"""Print markdown result tables from results.json (paste into docs/tashkeel/BAKEOFF.md)."""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import HERE

R = json.load(open(HERE / "results.json"))
ORDER = ["mishkal", "catt_eo", "catt_ed", "tashkeel_v3", "fine_tashkeel", "turath", "camel_bert", "camel_mle", "etherll_350m"]
S = [s for s in ORDER if s in R] + [s for s in R if s not in ORDER]
f = lambda x: "-" if x is None else f"{x:.1f}"

def table(title, head, rows):
    print(f"\n**{title}**\n\n| " + " | ".join(head) + " |\n|" + "---|" * len(head))
    for r in rows:
        print("| " + " | ".join(r) + " |")

rows = []
for s in S:
    m = R[s].get("ingold")
    if not m:
        continue
    ci = m.get("DER_ci95", [None, None])
    rows.append([s, f(m["DER"]) + f" ({f(ci[0])}-{f(ci[1])})", f(m["DER_noCE"]), f(m["WER"]), f(m["WER_noCE"]), f(m["line_final_acc"]),
                 f(m["possessive_ya_acc"]), f(m["shadda_recall"]), str(m["shadda_false_adds_per_1k_letters"]), f(m["spurious_marks_pct"]),
                 f(m["skeleton_bad_lines_pct"]), str(m["lines_per_sec"]), str(m["n_run_lines"])])
table("2a In-domain gold (strip input), %", ["system", "DER (95% CI)", "DER noCE", "WER", "WER noCE", "line-final acc", "poss-ya acc", "shadda recall", "false shadda /1k", "spurious marks %", "bad-skeleton lines %", "lines/s", "lines run"], rows)

rows = []
for s in S:
    h = R[s].get("hints")
    if not h:
        continue
    g = lambda k, key="DER": f(h[k][key]) if k in h else "-"
    rows.append([s, g("strip_input_all"), g("merged_all"), g("strip_input_hidden"), g("merged_hidden"), g("merged_hidden", "WER"),
                 g("raw_hinted_all"), g("raw_hinted_hidden"), g("hinted_merged_hidden")])
table("2c Partial hints (50% of marked letters kept), DER %, WER where noted",
      ["system", "stripped-in, all letters", "merged, all letters", "stripped-in, hidden letters", "merged, hidden letters (DER)", "merged, hidden (WER)",
       "raw hinted-in, all", "raw hinted-in, hidden", "hinted-in + overlay, hidden"], rows)

for name, title in (("wikinews", "2b WikiNews (393 lines)"), ("tashkeela", "2b Tashkeela test sample (300 lines)"), ("sadeed25", "2b SadeedDiac-25 sample (200 paragraphs)")):
    rows = [[s, f(R[s][name]["DER"]), f(R[s][name]["DER_noCE"]), f(R[s][name]["WER"]), f(R[s][name]["std_DER"]), f(R[s][name]["lenient_DER"]),
             f(R[s][name]["skeleton_bad_lines_pct"]), str(R[s][name]["lines_per_sec"])] for s in S if name in R[s]]
    table(title + ", %", ["system", "DER", "DER noCE", "WER", "std-style DER (all letters)", "DER letter-normalised", "bad-skeleton lines %", "lines/s"], rows)

eras = sorted({e for s in S for e in R[s].get("ingold_by_era", {})})
table("2a DER by era", ["system"] + eras, [[s] + [f(R[s].get("ingold_by_era", {}).get(e)) for e in eras] for s in S if "ingold_by_era" in R[s]])
