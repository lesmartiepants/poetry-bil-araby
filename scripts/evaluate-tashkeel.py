#!/usr/bin/env python3
"""Freeze a duplicate-aware holdout and compare staged Arabic vowelization offline.

Use a write-once manifest before changing the merge rules. Keep all manifest
holdout IDs out of rule development, including their duplicate-group members.

Annotations are JSONL with id, line, issue, accepted and rejected. The indexes
for line and optional word are one-based. For a word use the Arabic token index.
Use split=holdout for frozen sample IDs or split=diagnostic/development outside
the reserved groups. An optional case=positive/control separates defect cases
from controls. A form absent from both lists is unresolved.

Whole-poem reviews are JSONL with id, text_sha256, and lines. Each line review
uses line (one-based), status (clean, issue, or uncertain), and evidence when
the status is issue or uncertain. Hash the exact candidate line array as compact
UTF-8 JSON. Review every line for grammar, meter and rhyme before marking it clean.
"""

import argparse
import hashlib
import json
import re
import unicodedata
from collections import Counter, defaultdict
from itertools import zip_longest
from pathlib import Path

from tashkeel_common import TOKEN, VOWELS, Word, split_lines, unmarked

SCHEMA_VERSION = 1
SAMPLE_PER_CLASS = 30
DEFAULT_SEED = "tashkeel-benchmark-2026-12-09"
ARABIC_TOKEN = re.compile(r"[\u0621-\u063a\u0641-\u064a\u0671]+")
LETTER_ALIASES = str.maketrans("أإآٱى", "ااااي")


def digest(value):
    content = json.dumps(
        value, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    )
    return hashlib.sha256(content.encode()).hexdigest()


def read_rows(path):
    content = path.read_bytes()
    rows = {}
    for number, line in enumerate(content.decode("utf-8").split("\n"), 1):
        if not line.strip():
            continue
        try:
            row = json.loads(line)
        except ValueError as error:
            raise ValueError(f"{path}:{number}: invalid JSON") from error
        poem_id = row.get("id") if isinstance(row, dict) else None
        if type(poem_id) is not int or poem_id in rows:
            raise ValueError(f"{path}:{number}: missing or duplicate poem ID")
        rows[poem_id] = row
    return rows, hashlib.sha256(content).hexdigest()


def write_json(path, value):
    with path.open("x", encoding="utf-8") as file:
        json.dump(value, file, ensure_ascii=False, indent=2)
        file.write("\n")


def served_lines(snapshots):
    lines = {}
    for poem_id, row in snapshots.items():
        if not isinstance(row.get("content"), str) or (
            row.get("diacritized_content") is not None
            and not isinstance(row["diacritized_content"], str)
        ):
            raise ValueError(f"Invalid snapshot text for poem {poem_id}")
        text = row.get("diacritized_content")
        lines[poem_id] = split_lines(row["content"] if text is None else text)
    return lines


def candidate_lines(rows, served):
    candidates = {}
    for poem_id, row in rows.items():
        lines = row.get("lines")
        if (
            poem_id not in served
            or not isinstance(lines, list)
            or not lines
            or any(not isinstance(line, str) or not line.strip() for line in lines)
        ):
            raise ValueError(f"Invalid candidate for poem {poem_id}")
        candidates[poem_id] = lines
    return candidates


def normalize_excerpt(text):
    letters = "".join(
        char
        for char in unicodedata.normalize("NFKC", text)
        if unicodedata.category(char)[0] != "M" and char != "ـ"
    )
    return tuple(ARABIC_TOKEN.findall(letters.translate(LETTER_ALIASES)))


def duplicate_groups(snapshots):
    """Link identical tokens and excerpts with at least 80% shared 4-grams on the shorter side."""
    parents = {poem_id: poem_id for poem_id in snapshots}

    def root(poem_id):
        while parents[poem_id] != poem_id:
            parents[poem_id] = parents[parents[poem_id]]
            poem_id = parents[poem_id]
        return poem_id

    def link(left, right):
        first, second = sorted((root(left), root(right)))
        parents[second] = first

    token_owners = {}
    shingle_owners = defaultdict(list)
    sizes = {}
    for poem_id, row in sorted(snapshots.items()):
        tokens = normalize_excerpt(row["content"])
        if not tokens:
            continue
        if tokens in token_owners:
            link(poem_id, token_owners[tokens])
            continue
        token_owners[tokens] = poem_id
        shingles = {tokens[index : index + 4] for index in range(len(tokens) - 3)}
        if len(shingles) < 4:
            continue
        overlap = Counter(
            owner for shingle in shingles for owner in shingle_owners[shingle]
        )
        for owner, shared in overlap.items():
            if shared >= 4 and shared * 5 >= min(len(shingles), sizes[owner]) * 4:
                link(poem_id, owner)
        for shingle in shingles:
            shingle_owners[shingle].append(poem_id)
        sizes[poem_id] = len(shingles)
    return {poem_id: root(poem_id) for poem_id in snapshots}


def strata(row, lines):
    mark_lists = [
        marks
        for token in TOKEN.findall(row["content"])
        for marks in Word.parse(token).marks
    ]
    vowelled = sum(any(mark in VOWELS for mark in marks) for marks in mark_lists)
    coverage = (
        "over_50_percent" if vowelled * 2 > len(mark_lists) else "up_to_50_percent"
    )
    length = "1-6" if len(lines) <= 6 else "7-12" if len(lines) <= 12 else "13+"
    return row.get("era") or "unknown", coverage, length


def stratified_sample(items, count, seed):
    """Select one representative per duplicate group, then apportion places by stratum."""
    representatives = {}
    for item in sorted(items, key=lambda item: digest([seed, "item", item["id"]])):
        representatives.setdefault(item["duplicate_group"], item)
    if len(representatives) < count:
        raise ValueError(
            f"Need {count} distinct duplicate groups, found {len(representatives)}"
        )
    pools = defaultdict(list)
    for item in representatives.values():
        key = item["era"], item["coverage"], item["length"]
        pools[key].append(item)

    population = len(representatives)
    minimum = int(len(pools) <= count)
    remaining = count - len(pools) * minimum
    eligible = population - len(pools) * minimum
    quotas = {}
    remainders = {}
    for key, pool in pools.items():
        quota, remainder = divmod(remaining * (len(pool) - minimum), eligible or 1)
        quotas[key] = minimum + quota
        remainders[key] = remainder
    leftovers = count - sum(quotas.values())
    for key in sorted(
        pools, key=lambda key: (-remainders[key], digest([seed, "stratum", key]))
    )[:leftovers]:
        quotas[key] += 1
    return [item for key, pool in pools.items() for item in pool[: quotas[key]]]


def freeze(snapshots, baseline, hashes, seed, excluded, count=SAMPLE_PER_CLASS):
    served = served_lines(snapshots)
    candidates = candidate_lines(baseline, served)
    groups = duplicate_groups(snapshots)
    excluded_groups = {groups[poem_id] for poem_id in excluded if poem_id in groups}
    rows = []
    for poem_id, lines in candidates.items():
        group = groups[poem_id]
        if group in excluded_groups:
            continue
        era, coverage, length = strata(snapshots[poem_id], lines)
        rows.append(
            {
                "id": poem_id,
                "duplicate_group": group,
                "changed": lines != served[poem_id],
                "era": era,
                "coverage": coverage,
                "length": length,
            }
        )
    selected = []
    held_groups = set()
    for changed in (True, False):
        pool = [
            item
            for item in rows
            if item["changed"] == changed and item["duplicate_group"] not in held_groups
        ]
        selected.extend(stratified_sample(pool, count, [seed, changed]))
        held_groups.update(item["duplicate_group"] for item in selected)
    manifest = {
        "schema_version": SCHEMA_VERSION,
        "seed": seed,
        "snapshot_sha256": hashes[0],
        "baseline_sha256": hashes[1],
        "sample_per_class": count,
        "excluded_ids": sorted(set(excluded)),
        "excluded_duplicate_ids": sorted(
            poem_id for poem_id, group in groups.items() if group in excluded_groups
        ),
        "duplicate_groups": {
            str(poem_id): group
            for poem_id, group in sorted(groups.items())
            if poem_id != group
        },
        "sample": sorted(
            selected, key=lambda item: digest([seed, "display", item["id"]])
        ),
        "holdout_ids": sorted(
            poem_id for poem_id, group in groups.items() if group in held_groups
        ),
    }
    return {**manifest, "freeze_sha256": digest(manifest)}


def freeze_command(args):
    snapshots, snapshot_hash = read_rows(args.snapshot)
    baseline, baseline_hash = read_rows(args.baseline)
    manifest = freeze(
        snapshots, baseline, (snapshot_hash, baseline_hash), args.seed, args.exclude
    )
    write_json(args.manifest, manifest)
    print(
        f"Froze {len(manifest['sample'])} samples and reserved {len(manifest['holdout_ids'])} holdout poems"
    )
    print(f"Freeze SHA256 {manifest['freeze_sha256']}")


def read_frozen(path, snapshot_hash, baseline_hash):
    manifest = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(manifest, dict):
        raise TypeError("Frozen benchmark manifest must be an object")
    checksum = manifest.pop("freeze_sha256", None)
    if manifest.get("schema_version") != SCHEMA_VERSION or digest(manifest) != checksum:
        raise ValueError("Frozen benchmark manifest integrity check failed")
    if (
        manifest.get("snapshot_sha256") != snapshot_hash
        or manifest.get("baseline_sha256") != baseline_hash
    ):
        raise ValueError("Snapshot or baseline differs from the frozen benchmark input")
    return {**manifest, "freeze_sha256": checksum}


def review_key(text):
    return unicodedata.normalize("NFD", text.strip())


def read_annotations(path, manifest, served):
    sample_ids = {item["id"] for item in manifest["sample"]}
    reserved_ids = set(manifest["holdout_ids"])
    seen = set()
    for number, raw in enumerate(path.read_text(encoding="utf-8").split("\n"), 1):
        if not raw.strip():
            continue
        try:
            annotation = json.loads(raw)
        except ValueError as error:
            raise ValueError(f"{path}:{number}: invalid JSON") from error
        if not isinstance(annotation, dict):
            raise TypeError(f"{path}:{number}: annotation must be an object")
        poem_id, line, word, issue = (
            annotation.get(key) for key in ("id", "line", "word", "issue")
        )
        split = annotation.get("split", "holdout")
        case = annotation.get("case", "unspecified")
        if (
            type(poem_id) is not int
            or poem_id not in served
            or type(line) is not int
            or not 1 <= line <= len(served[poem_id])
            or (word is not None and (type(word) is not int or word < 1))
            or not isinstance(issue, str)
            or not issue.strip()
            or split not in ("holdout", "diagnostic", "development")
            or case not in ("positive", "control", "unspecified")
        ):
            raise ValueError(
                f"{path}:{number}: invalid annotation location, issue, split or case"
            )
        if (split == "holdout" and poem_id not in sample_ids) or (
            split != "holdout" and poem_id in reserved_ids
        ):
            raise ValueError(
                f"{path}:{number}: annotation mixes the holdout with other splits"
            )
        identity = poem_id, line, word, issue
        if identity in seen:
            raise ValueError(
                f"{path}:{number}: duplicate annotation location and issue"
            )
        seen.add(identity)

        variants = {}
        for name in ("accepted", "rejected"):
            values = annotation.get(name)
            if not isinstance(values, list) or any(
                not isinstance(value, str) or not value.strip() for value in values
            ):
                raise ValueError(
                    f"{path}:{number}: {name} must be a list of nonempty strings"
                )
            variants[name] = {review_key(value) for value in values}

        accepted, rejected = variants["accepted"], variants["rejected"]
        if not accepted or accepted & rejected:
            raise ValueError(
                f"{path}:{number}: accepted forms are empty or overlap rejected forms"
            )
        yield {**annotation, "split": split, "case": case}, accepted, rejected


def excerpt(lines, line, word):
    if len(lines) < line:
        return None
    text = lines[line - 1]
    if word is None:
        return text
    tokens = TOKEN.findall(text)
    return tokens[word - 1] if len(tokens) >= word else None


def verdict(value, accepted, rejected):
    if value is None:
        return "unresolved"
    key = review_key(value)
    if key in accepted:
        return "accepted"
    if key in rejected:
        return "rejected"
    return "unresolved"


def outcome(before, after):
    return {
        ("accepted", "accepted"): "retained",
        ("accepted", "rejected"): "regressed",
        ("accepted", "unresolved"): "unverified_change",
        ("rejected", "accepted"): "fixed",
        ("unresolved", "accepted"): "accepted_unverified_before",
    }.get((before, after), "unresolved")


def summarize_outcomes(results):
    labels = (
        "fixed",
        "regressed",
        "retained",
        "unresolved",
        "accepted_unverified_before",
        "unverified_change",
    )
    summary = {
        "annotated_poems": len({row["id"] for row in results}),
        "annotations": len(results),
    }
    for name in ("served_to_new", "baseline_to_new"):
        counts = Counter(row[name] for row in results)
        summary[name] = {label: counts[label] for label in labels}
    return summary


def evaluate_annotations(annotations, served, baseline, new, sample):
    results = []
    splits = defaultdict(list)
    for annotation, accepted, rejected in annotations:
        poem_id, line, word = (annotation.get(key) for key in ("id", "line", "word"))
        values = {
            "served": excerpt(served[poem_id], line, word),
            "baseline": excerpt(baseline.get(poem_id, served[poem_id]), line, word),
            "new": excerpt(new.get(poem_id, served[poem_id]), line, word),
        }
        statuses = {
            arm: verdict(value, accepted, rejected) for arm, value in values.items()
        }
        row = {**annotation, "observed": values, "verdicts": statuses}
        for before in ("served", "baseline"):
            name = f"{before}_to_new"
            row[name] = outcome(statuses[before], statuses["new"])
        results.append(row)
        splits[annotation["split"]].append(row)
    summary = {}
    for split in ("holdout", "diagnostic", "development"):
        rows = splits[split]
        by_family_and_case = defaultdict(list)
        for row in rows:
            by_family_and_case[row["issue"], row["case"]].append(row)
        summary[split] = {
            **summarize_outcomes(rows),
            "by_issue_and_case": [
                {
                    "issue": issue,
                    "case": case,
                    **summarize_outcomes(by_family_and_case[issue, case]),
                }
                for issue, case in sorted(by_family_and_case)
            ],
        }
    summary["holdout"]["sample_poems"] = len(sample)
    summary["holdout"]["unannotated_sample_poems"] = (
        len(sample) - summary["holdout"]["annotated_poems"]
    )
    return {"summary": summary, "results": results}


def corpus_diff(before, after):
    changed = []
    layout_changes = []
    skeleton_changes = []
    for poem_id, old_lines in sorted(before.items()):
        new_lines = after[poem_id]
        if new_lines == old_lines:
            continue
        diffs = [
            {"line": line, "before": old, "after": new}
            for line, (old, new) in enumerate(zip_longest(old_lines, new_lines), 1)
            if old != new
        ]
        changed.append(
            {"id": poem_id, "changed_lines": len(diffs), "line_diffs": diffs}
        )
        if len(old_lines) != len(new_lines):
            layout_changes.append(poem_id)
        if [unmarked(line) for line in old_lines] != [
            unmarked(line) for line in new_lines
        ]:
            skeleton_changes.append(poem_id)
    return {
        "poems": len(before),
        "poems_changed": len(changed),
        "changed_lines": sum(item["changed_lines"] for item in changed),
        "change_size_histogram": dict(
            sorted(Counter(item["changed_lines"] for item in changed).items())
        ),
        "layout_changed_ids": layout_changes,
        "skeleton_changed_ids": skeleton_changes,
        "poem_diffs": changed,
        "top_20": [
            item["id"]
            for item in sorted(
                changed, key=lambda item: (-item["changed_lines"], item["id"])
            )[:20]
        ],
    }


def evaluate_whole_poems(reviews, sample, candidates, annotations):
    sample_ids = {item["id"] for item in sample}
    statuses = {}
    for poem_id, review in reviews.items():
        if poem_id not in sample_ids:
            raise ValueError(
                f"Whole-poem review for {poem_id} is outside the frozen sample"
            )
        candidate = candidates.get(poem_id)
        if candidate is None or review.get("text_sha256") != digest(candidate):
            raise ValueError(
                f"Whole-poem review for {poem_id} does not match the exact candidate text"
            )
        lines = review.get("lines")
        if not isinstance(lines, list) or len(lines) != len(candidate):
            raise ValueError(
                f"Whole-poem review for {poem_id} needs one verdict for every candidate line"
            )
        line_outcomes = []
        for expected, item in enumerate(lines, 1):
            if (
                not isinstance(item, dict)
                or type(item.get("line")) is not int
                or item["line"] != expected
            ):
                raise ValueError(
                    f"Whole-poem review for {poem_id} must number each line in order"
                )
            status, evidence = item.get("status"), item.get("evidence")
            if status not in ("clean", "issue", "uncertain"):
                raise ValueError(
                    f"Whole-poem review for {poem_id} line {expected} has an invalid verdict"
                )
            if status != "clean" and (
                not isinstance(evidence, str) or not evidence.strip()
            ):
                raise ValueError(
                    f"Whole-poem review for {poem_id} line {expected} requires evidence"
                )
            line_outcomes.append(status)
        statuses[poem_id] = (
            "issue"
            if "issue" in line_outcomes
            else "uncertain"
            if "uncertain" in line_outcomes
            else "clean"
        )

    counts = Counter(statuses.values())
    controls = [row for row in annotations if row["case"] == "control"]
    regression_count = sum(
        row["served_to_new"] == "regressed" or row["baseline_to_new"] == "regressed"
        for row in controls
    )
    unverified_controls = sum(
        row["served_to_new"] == "unverified_change"
        or row["baseline_to_new"] == "unverified_change"
        for row in controls
    )
    missing_reviews = sorted(sample_ids - reviews.keys())
    minimum_clean = (95 * len(sample) + 99) // 100
    return {
        "sample_poems": len(sample),
        "reviewed_poems": len(statuses),
        "clean_poems": counts["clean"],
        "issue_poems": counts["issue"],
        "uncertain_poems": counts["uncertain"],
        "minimum_clean_poems": minimum_clean,
        "missing_review_ids": missing_reviews,
        "missing_candidate_ids": sorted(sample_ids - candidates.keys()),
        "control_annotations": len(controls),
        "verified_control_regressions": regression_count,
        "unverified_control_changes": unverified_controls,
        "complete": not missing_reviews,
        "gate_passed": not missing_reviews
        and counts["clean"] >= minimum_clean
        and regression_count == 0
        and unverified_controls == 0,
    }


def evaluate_command(args):
    snapshots, snapshot_hash = read_rows(args.snapshot)
    baseline_rows, baseline_hash = read_rows(args.baseline)
    manifest = read_frozen(args.manifest, snapshot_hash, baseline_hash)
    new_rows, new_hash = read_rows(args.new)
    served = served_lines(snapshots)
    baseline = candidate_lines(baseline_rows, served)
    new = candidate_lines(new_rows, served)
    annotations = read_annotations(args.annotations, manifest, served)
    annotation_results = evaluate_annotations(
        annotations, served, baseline, new, manifest["sample"]
    )
    reviews, reviews_hash = (
        read_rows(args.whole_poem_reviews) if args.whole_poem_reviews else ({}, None)
    )
    whole_poems = evaluate_whole_poems(
        reviews, manifest["sample"], new, annotation_results["results"]
    )
    full_baseline, full_new = {**served, **baseline}, {**served, **new}
    output = {
        "schema_version": SCHEMA_VERSION,
        "freeze_sha256": manifest["freeze_sha256"],
        "new_sha256": new_hash,
        "annotations": annotation_results,
        "whole_poem_review": {**whole_poems, "reviews_sha256": reviews_hash},
        "corpus": {
            "baseline_candidates": len(baseline),
            "new_candidates": len(new),
            "newly_covered_ids": sorted(new.keys() - baseline.keys()),
            "newly_withheld_ids": sorted(baseline.keys() - new.keys()),
            "served_to_baseline": corpus_diff(served, full_baseline),
            "served_to_new": corpus_diff(served, full_new),
            "baseline_to_new": corpus_diff(full_baseline, full_new),
        },
    }
    write_json(args.output, output)
    summary = annotation_results["summary"]["holdout"]
    print(
        f"Evaluated {summary['annotations']} annotations across {summary['annotated_poems']}/{summary['sample_poems']} holdout poems"
    )
    print(
        f"Full corpus: {output['corpus']['baseline_to_new']['poems_changed']} poems differ from baseline"
    )
    print(
        f"Whole-poem gate: {'passed' if whole_poems['gate_passed'] else 'closed'} "
        f"({whole_poems['clean_poems']} clean, {whole_poems['reviewed_poems']}/{whole_poems['sample_poems']} reviewed)"
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    command = commands.add_parser(
        "freeze", help="select and lock the holdout before tuning"
    )
    for name in ("snapshot", "baseline", "manifest"):
        command.add_argument(name, type=Path)
    command.add_argument("--seed", default=DEFAULT_SEED)
    command.add_argument("--exclude", type=int, action="append", default=[])
    command.set_defaults(run=freeze_command)
    command = commands.add_parser(
        "evaluate", help="report annotated outcomes and a full corpus diff"
    )
    for name in ("snapshot", "baseline", "manifest", "new", "annotations", "output"):
        command.add_argument(name, type=Path)
    command.add_argument("--whole-poem-reviews", type=Path)
    command.set_defaults(run=evaluate_command)
    args = parser.parse_args()
    try:
        args.run(args)
    except (OSError, TypeError, ValueError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
