#!/usr/bin/env python3
"""Screen first-judge edits before sending them to an independent judge."""

import argparse
import json
from collections import Counter
from pathlib import Path

from tashkeel_common import TOKEN, Word, lint_line, mark_key, split_lines, unmarked


def check_edit(source, current, proposed):
    if not proposed or proposed == current:
        return "no_edit"
    if unmarked(proposed) != unmarked(current):
        return "letter_or_layout_change"
    if list(lint_line(proposed)):
        return "lint"
    source_words = [Word.parse(word) for word in TOKEN.findall(source)]
    proposed_words = [Word.parse(word) for word in TOKEN.findall(proposed)]
    if [word.bare for word in source_words] != [word.bare for word in proposed_words]:
        return "source_skeleton"
    for source_word, proposed_word in zip(source_words, proposed_words, strict=True):
        for original, suggested in zip(
            source_word.marks, proposed_word.marks, strict=True
        ):
            if original and mark_key(original) != mark_key(suggested):
                return "source_mark_conflict"
    return "independent_judge"


def error_families(current, proposed, outcome):
    """Group comparable suggestions. Membership is evidence to investigate."""
    if outcome in ("source_issue", "no_edit", "optional_vocalization"):
        return (outcome,)
    if not proposed or unmarked(proposed) != unmarked(current):
        return ("letter_or_layout_change",)
    families = {rule for _, rule in lint_line(current)}
    current_words = [Word.parse(word) for word in TOKEN.findall(current)]
    proposed_words = [Word.parse(word) for word in TOKEN.findall(proposed)]
    for before, after in zip(current_words, proposed_words, strict=True):
        if str(before) == str(after):
            continue
        if before.bare in ("قبل", "بعد") and after.marks[1] == "ْ":
            families.add("temporal_adverb_sukun")
        elif (
            before.bare.endswith("ي")
            and len(before.letters) > 1
            and (
                "ّ" in before.marks[-1]
                or "ّ" in after.marks[-1]
                or before.marks[-2] != after.marks[-2]
            )
        ):
            families.add("final_ya")
        else:
            families.add(f"word:{before.bare}")
    return tuple(sorted(families)) or ("unclassified",)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("review_report", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--inventory", type=Path)
    args = parser.parse_args()
    paths = [args.snapshot, args.review_report, args.output]
    if args.inventory:
        paths.append(args.inventory)
    if len({path.resolve() for path in paths}) != len(paths):
        parser.error("paths must be distinct")
    with args.snapshot.open(encoding="utf-8") as snapshot:
        source = {
            row["id"]: split_lines(row["content"])
            for row in (json.loads(line) for line in snapshot if line.strip())
        }
    report = json.loads(args.review_report.read_text(encoding="utf-8"))
    counts = Counter()
    inventory = {}
    with args.output.open("w", encoding="utf-8") as output:
        for poem in report["adjudication"]:
            for line in poem["lines"]:
                try:
                    witness = source[poem["id"]][line["line"] - 1]
                except (KeyError, IndexError):
                    parser.error(
                        f"no witness for poem {poem['id']}, line {line['line']}"
                    )
                if line["source_issue"]:
                    outcome = "source_issue"
                elif not any(
                    line[field] in ("issue", "uncertain")
                    for field in ("irab", "meter", "rhyme")
                ):
                    outcome = "optional_vocalization"
                else:
                    outcome = check_edit(
                        witness, line["current_line"], line["suggested_line"]
                    )
                counts[outcome] += 1
                if args.inventory:
                    for family in error_families(
                        line["current_line"], line["suggested_line"], outcome
                    ):
                        group = inventory.setdefault(
                            family, {"poems": set(), "outcomes": Counter()}
                        )
                        group["poems"].add(poem["id"])
                        group["outcomes"][outcome] += 1
                output.write(
                    json.dumps(
                        {
                            "id": poem["id"],
                            "key": poem["key"],
                            "witness": witness,
                            "outcome": outcome,
                            **line,
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )
    if args.inventory:
        summary = {
            family: {"poems": len(group["poems"]), "outcomes": group["outcomes"]}
            for family, group in sorted(inventory.items())
        }
        args.inventory.write_text(
            json.dumps(summary, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
    print(json.dumps(dict(sorted(counts.items())), ensure_ascii=False))


if __name__ == "__main__":
    main()
