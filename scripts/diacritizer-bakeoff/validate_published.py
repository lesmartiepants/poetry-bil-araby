#!/usr/bin/env python3
"""Harness check: score the system outputs shipped in abjadai/catt (WikiNews) with our scorer,
and with the reference compute_der.py from the same repo. Compares ranking and rough magnitude."""
import subprocess, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from score import evaluate
from common import CACHE

D = CACHE / "catt/benchmarking/all_models_WikiNews_data"
gt = [l.rstrip("\n") for l in open(D / "WikiNews_data_gt.txt", encoding="utf-8")]
rows = [{"gold": g, "poem": i, "era": ""} for i, g in enumerate(gt)]
systems = {"CATT-ED": "ed_mlm_ns_epoch_178", "CATT-EO": "eo_mlm_ns_epoch_193", "Mishkal": "Mishkal_output",
           "Shakkala": "Shakkala_output", "Farasa": "Farasa_output", "GPT-4": "GPT4_output"}
print(f"{'system':10s} | ours DER(CE) DER(noCE) std-DER(CE) | reference compute_der DER(CE) DER(noCE)")
for name, f in systems.items():
    hyp = [l.rstrip("\n") for l in open(D / f"WikiNews_data_{f}.txt", encoding="utf-8")]
    m = evaluate(rows, hyp)
    ref = []
    for ce in ("yes", "no"):
        p = subprocess.run([str(CACHE / "venv-nn/bin/python"), "-W", "ignore", "compute_der.py", str(D / "WikiNews_data_gt.txt"),
                            str(D / f"WikiNews_data_{f}.txt"), ce], cwd=CACHE / "catt", capture_output=True, text=True)
        ref.append(p.stdout.split("Total DER:")[1].split()[0] if "Total DER" in p.stdout else "n/a")
    print(f"{name:10s} | {m['DER']:6} {m['DER_noCE']:6} {m['std_DER']:6} | {ref[0]} {ref[1]}")
