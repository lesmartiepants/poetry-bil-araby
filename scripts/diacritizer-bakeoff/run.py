#!/usr/bin/env python3
"""Run systems over frozen sets; cache outputs under ~/.cache/diacritizer-bakeoff/runs.

  python run.py --systems mishkal,catt_eo --sets ingold,wikinews [--limit N] [--force]
Variants: strip (all marks removed) and hint (hints set only; hint-capable systems only).
"""
import argparse, json, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import *
from systems import SYSTEMS

RUNS = CACHE / "runs"


def inputs(set_name, variant, stride=0):
    rows = load_jsonl(CACHE / "sets" / f"{set_name}.jsonl")
    idx = list(range(len(rows)))
    if stride and set_name in ("ingold", "hints"):
        poems = sorted({r["poem"] for r in rows})
        keep = set(poems[::stride])
        idx = [i for i, r in enumerate(rows) if r["poem"] in keep]
    if variant == "hint":
        return idx, [rows[i]["hinted"] for i in idx]
    return idx, [strip_marks(rows[i]["gold"]) for i in idx]


def exec_adapter(cmd, lines):
    t = time.time()
    p = subprocess.run(cmd, input="\n".join(lines) + "\n", capture_output=True, text=True)
    dt = time.time() - t
    if p.returncode:
        raise RuntimeError(p.stderr[-800:])
    out = p.stdout.rstrip("\n").split("\n")
    return out, dt, p.stderr


def startup(name, cmd):
    f = RUNS / name / "_startup.json"
    if f.exists():
        return json.load(open(f))["s"]
    _, dt, _ = exec_adapter(cmd, ["بسم الله"])
    f.parent.mkdir(parents=True, exist_ok=True)
    json.dump({"s": dt}, open(f, "w"))
    return dt


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--systems", default=",".join(SYSTEMS))
    ap.add_argument("--sets", default="ingold,wikinews,tashkeela,sadeed25")
    ap.add_argument("--variants", default="strip,hint")
    ap.add_argument("--limit", type=int, default=0, help="only first N lines (smoke test; not cached)")
    ap.add_argument("--poem-stride", type=int, default=0, help="slow systems: only every Nth poem of ingold/hints")
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    for name in a.systems.split(","):
        s = SYSTEMS[name]
        su = None
        for set_name in a.sets.split(","):
            for variant in a.variants.split(","):
                if variant == "hint" and (not s["hints"] or set_name != "hints"):
                    continue
                if set_name == "hints" and variant == "strip":
                    continue  # identical to ingold/strip
                idx, lines = inputs(set_name, variant, a.poem_stride)
                if a.limit:
                    lines = lines[: a.limit]
                dest = RUNS / name / f"{set_name}.{variant}.json"
                if dest.exists() and not a.force and not a.limit:
                    continue
                su = su if su is not None else startup(name, s["cmd"])
                try:
                    out, dt, err = exec_adapter(s["cmd"], lines)
                except Exception as e:
                    print(f"FAIL {name} {set_name}.{variant}: {e}", file=sys.stderr)
                    continue
                if len(out) != len(lines):
                    print(f"FAIL {name}: {len(out)} outputs for {len(lines)} inputs", file=sys.stderr)
                    continue
                rec = {"system": name, "set": set_name, "variant": variant, "n": len(lines), "idx": idx,
                       "input_sha256": sha256_text("\n".join(lines)), "seconds": dt, "startup_seconds": su,
                       "lines_per_sec": len(lines) / max(dt - su, 1e-6), "adapter_errors": err.count("adapter error"), "out": out}
                print(f"{name:14s} {set_name}.{variant} n={len(lines)} {dt:.0f}s ({rec['lines_per_sec']:.1f} lines/s)", flush=True)
                if not a.limit:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    json.dump(rec, open(dest, "w"), ensure_ascii=False)


if __name__ == "__main__":
    main()
