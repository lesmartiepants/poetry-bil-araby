#!/usr/bin/env python3
"""Build and freeze the bake-off test sets (idempotent; writes a SHA-256 manifest).

  a. ingold  : ~200 near-fully vowelled served poems, stratified by era and length,
               minus every id in Codex's sealed benchmark manifests (ids only are read).
  c. hints   : set (a) with a seeded random 50% of marked letters kept as hints.
  b. public  : WikiNews (from the CATT repo), a seeded Tashkeela-test sample, and a
               seeded SadeedDiac-25 sample. These are sanity checks only.
Data files live in ~/.cache/diacritizer-bakeoff/sets/ (not in git); the manifest
(ids, counts, hashes) is committed at scripts/diacritizer-bakeoff/manifest.json.
"""
import argparse, glob, json, random, sys
from collections import defaultdict
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from common import *

SNAP = "/private/tmp/pba-tashkeel.UMj1UBEs/served.jsonl"
SEALED_GLOB = "/private/tmp/pba-tashkeel.UMj1UBEs/benchmark*frozen*.json"
SEED = "bakeoff-v1"
MIN_COVER = 0.90
TARGET = 200
OUT = CACHE / "sets"


def sealed_ids():
    ids, groups, files = set(), {}, []
    for f in sorted(glob.glob(SEALED_GLOB)):
        if "repeat" in f:
            pass  # still ids only; include
        d = json.load(open(f))
        files.append({"file": Path(f).name, "sha256": sha256_file(f)})
        for k in ("excluded_ids", "excluded_duplicate_ids", "holdout_ids"):
            ids.update(int(i) for i in d.get(k, []))
        ids.update(int(s["id"]) for s in d.get("sample", []))  # id field only
        for k, v in d.get("duplicate_groups", {}).items():
            groups[int(k)] = int(v)
    return ids, groups, files


def hint_split(line, rng):
    """Keep ~50% of marked letters' marks; return hinted line (gold letters/marks kept for kept ones)."""
    out = []
    for ch in line:
        out.append(ch)
    # work word-wise on raw characters: group letter+marks
    res, cur = [], ""
    units = []
    for ch in line:
        if ch in MARKS and units:
            units[-1] += ch
        else:
            units.append(ch)
    for u in units:
        if len(u) > 1 and rng.random() >= 0.5:
            u = u[0]
        res.append(u)
    return "".join(res)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    rows = load_jsonl(SNAP)
    ids, groups, sealed_files = sealed_ids()
    # a poem is reserved if it, or anything in its duplicate group, is sealed
    group_of = lambda i: groups.get(i, i)
    sealed_groups = {group_of(i) for i in ids} | ids
    pool = []
    for r in rows:
        if r["id"] in ids or group_of(r["id"]) in sealed_groups:
            continue
        lines = split_lines(r["content"])
        h = n = 0
        for l in lines:
            a, b = marked_fraction(l); h += a; n += b
        if n and h / n >= MIN_COVER and 6 <= len(lines) <= 24:
            pool.append((r, len(lines), h / n))
    rng = random.Random(SEED)
    by_era = defaultdict(list)
    for item in pool:
        by_era[item[0]["era"]].append(item)
    total = sum(len(v) for v in by_era.values())
    chosen = []
    for era, items in sorted(by_era.items()):
        quota = min(len(items), max(6, round(TARGET * len(items) / total)))
        # length strata: short <=10, medium 11-16, long 17-24
        strata = defaultdict(list)
        for it in items:
            strata["s" if it[1] <= 10 else "m" if it[1] <= 16 else "l"].append(it)
        picks, keys = [], sorted(strata)
        for k in keys:
            rng.shuffle(strata[k])
        while len(picks) < quota and any(strata[k] for k in keys):
            for k in keys:
                if strata[k] and len(picks) < quota:
                    picks.append(strata[k].pop())
        chosen += picks
    chosen.sort(key=lambda x: x[0]["id"])

    ingold, hints = [], []
    hr = random.Random(SEED + "-hints")
    for r, n, cov in chosen:
        for j, line in enumerate(split_lines(r["content"])):
            u = {"set": "ingold", "poem": r["id"], "i": j, "era": r["era"], "gold": line}
            ingold.append(u)
            hints.append({**u, "set": "hints", "hinted": hint_split(line, hr)})
    write(OUT / "ingold.jsonl", ingold)
    write(OUT / "hints.jsonl", hints)

    # public sets
    pub = {}
    wn = Path.home() / ".cache/diacritizer-bakeoff/catt/benchmarking/all_models_WikiNews_data/WikiNews_data_gt.txt"
    wl = [l.strip() for l in open(wn, encoding="utf-8") if l.strip() and not l.startswith("#")]
    pub["wikinews"] = wl
    import pandas as pd
    d = CACHE / "data"
    t = pd.read_parquet(next(d.glob("test-*.parquet")))["diacratized"].tolist()
    r2 = random.Random(SEED + "-tash")
    t = [x for x in t if 8 <= len(x.split()) <= 60]
    pub["tashkeela"] = r2.sample(t, 300)
    s = pd.read_parquet(d / "sadeeddiac25.parquet")["output"].tolist()
    pub["sadeed25"] = random.Random(SEED + "-sad").sample(s, 200)
    for name, lines in pub.items():
        write(OUT / f"{name}.jsonl", [{"set": name, "poem": 0, "i": i, "era": "", "gold": " ".join(g.split())} for i, g in enumerate(lines)])

    manifest = {
        "seed": SEED, "min_cover": MIN_COVER, "snapshot": SNAP, "snapshot_sha256": sha256_file(SNAP),
        "sealed_manifests_read_for_ids_only": sealed_files, "n_sealed_ids": len(ids),
        "ingold": {"poems": len(chosen), "lines": len(ingold), "ids": [c[0]["id"] for c in chosen],
                   "eras": {e: sum(1 for c in chosen if c[0]["era"] == e) for e in sorted(by_era)}},
        "files": {p.name: sha256_file(p) for p in sorted(OUT.glob("*.jsonl"))},
        "line_counts": {p.name: sum(1 for _ in open(p)) for p in sorted(OUT.glob("*.jsonl"))},
    }
    (HERE / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1))
    print(json.dumps({k: manifest[k] for k in ("ingold", "line_counts")}, ensure_ascii=False))


def write(path, rows):
    with open(path, "w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
