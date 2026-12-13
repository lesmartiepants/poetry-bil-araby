#!/usr/bin/env python3
"""Merge a served snapshot offline and write candidate JSONL and an audit report."""

import argparse
import json
from collections import Counter
from pathlib import Path

from tashkeel_common import (
    SHADDA,
    TOKEN,
    Word,
    is_possessive_ending,
    lint_line,
    mark_key,
    medial_bare_alef,
    rhyme_profile,
    rule_violations,
    split_lines,
    unmarked,
)

TEMPORAL_ADVERB_DONOR_ERRORS = {"بعد": "ُ", "قبل": "َِ"}
DEMONSTRATIVES = frozenset(("هذا", "هذه", "ذاك", "ذلك", "تلك"))
# Vetted possessive readings and the immediately preceding source phrases.
# Marks in the anchor spellings specify required endings of those words.
CONTEXTUAL_POSSESSIVES = {
    "قلبي": ("قَلْبِي", ("سرُّ", "وسرُّ", "حشوَ")),
    "يدي": ("يَدِي", ("في عيني ونشرك في",)),
    "حبيبي": ("حَبِيبِي", ("عقدِ ثغرِ",)),
    "عمري": ("عُمْرِي", ("بقاء أيامِ",)),
}


def temporal_adverb_reading(source, following):
    """Recognize a source-marked adverb in a continuous genitive construction."""
    if source.bare not in TEMPORAL_ADVERB_DONOR_ERRORS or following is None:
        return False
    first, middle, last = source.marks
    return (
        first == "َ"
        and not middle
        and last in ("َ", "ِ")
        and (
            following.bare in DEMONSTRATIVES
            or mark_key(following.marks[-1]).replace(SHADDA, "") in ("ِ", "ٍ")
        )
    )


def contextual_possessive_reading(source, donor, preceding):
    """Restore a possessive only in a vetted, contiguous source phrase."""
    if (
        source.marks[-1]
        or donor.marks[-2] != "ِ"
        or mark_key(donor.marks[-1]) != mark_key("ٌّ")
    ):
        return None
    reading, phrases = CONTEXTUAL_POSSESSIVES[source.bare]
    for phrase in phrases:
        anchor = [Word.parse(token) for token in phrase.split()]
        if len(preceding) >= len(anchor) and all(
            observed.bare == required.bare
            and (
                not required.marks[-1]
                or mark_key(observed.marks[-1]) == mark_key(required.marks[-1])
            )
            for observed, required in zip(preceding[-len(anchor) :], anchor)
        ):
            break
    else:
        return None
    vetted = Word.parse(reading)
    if any(
        existing and mark_key(existing) != mark_key(mark)
        for existing, mark in zip(source.marks, vetted.marks, strict=True)
    ):
        return None
    return Word(
        source.letters,
        [
            existing or mark
            for existing, mark in zip(source.marks, vetted.marks, strict=True)
        ],
    )


def preceding_source_words(line, matches, index):
    words = []
    right = matches[index].start()
    for prior in reversed(matches[:index]):
        if not line[prior.end() : right].isspace():
            break
        words.append(Word.parse(prior.group()))
        right = prior.start()
    return list(reversed(words))


def source_supported_sukun(source, index, candidate):
    # A single conjunction does not change the lexical reading. Require the
    # source to mark both surrounding letters before replacing a donor vowel.
    token = source.bare
    prefix = int(len(token) == 4 and token[0] in "وف")
    if len(token) != prefix + 3 or index != prefix + 1:
        return False
    first, _, last = source.marks[prefix:]
    if first != "َ":
        return False
    return (token[prefix:] == "أنت" and last in ("َ", "ِ") and candidate == "َ") or (
        token[prefix:] == "ليس" and last == "َ" and candidate == "ِ"
    )


def merge_word(source, old, hits, *, is_line_end, rhyme, next_source=None):
    result = Word(source.letters, source.marks.copy())
    possessive = is_possessive_ending(source, old, is_line_end=is_line_end)
    conflicting_marks = any(
        known and donor and mark_key(known) != mark_key(donor)
        for known, donor in zip(source.marks, old.marks)
    )
    unconfirmed_gemination = any(source.marks) and any(
        SHADDA in donor and SHADDA not in known
        for known, donor in zip(source.marks, old.marks)
    )
    incompatible = conflicting_marks or unconfirmed_gemination
    temporal_adverb = temporal_adverb_reading(source, next_source)
    for index, source_marks in enumerate(source.marks):
        if source_marks:
            continue
        at_end = index == len(source.letters) - 1
        if possessive and at_end:
            # Record the decision even if the old final ya was already bare.
            hits["possessive_ending"] += 1
            continue
        if possessive and index == len(source.letters) - 2:
            result.marks[index] = "ِ"
            continue
        candidate = old.marks[index]
        if incompatible and candidate:
            # Marks elsewhere in a conflicting vocalization may encode another
            # reading of the same word. Preserve the source for review.
            hits["conflicting_word_reading"] += 1
            candidate = ""
        previous = source.marks[index - 1] if index else ""
        following = source.marks[index + 1] if not at_end else ""
        if (
            result.letters[index] == "ا"
            and at_end
            and (candidate == "ً" or "ً" in previous)
        ):
            # Keep tanween in the source's position if it already supplies it.
            continue
        if "ً" in candidate and (result.letters[index] == "ا" or "ً" in following):
            continue
        if (
            candidate == "َ"
            and not at_end
            and result.letters[index + 1] == "ا"
            and "ً" in following
        ):
            continue
        if candidate and medial_bare_alef(result, index):
            hits["medial_alef_mark"] += 1
            continue
        # Preserve explicit pause in the donor. Source pauses have already won.
        if (
            is_line_end
            and at_end
            and rhyme
            and result.letters[index] == rhyme[0]
            and "ْ" not in candidate
        ):
            rhyme_marks = (SHADDA if SHADDA in candidate else "") + rhyme[1]
            if mark_key(rhyme_marks) != mark_key(candidate):
                hits["rhyme_vowel"] += 1
            candidate = rhyme_marks
        if (
            temporal_adverb
            and index == 1
            and candidate
            and candidate in TEMPORAL_ADVERB_DONOR_ERRORS[source.bare]
        ):
            candidate = "ْ"
            hits["temporal_adverb_sukun"] += 1
        if source_supported_sukun(source, index, candidate):
            candidate = "ْ"
            hits["source_supported_sukun"] += 1
        violations = list(rule_violations(result, index, candidate))
        if violations:
            hits.update(violations)
            continue
        result.marks[index] = candidate
    return result


def audit_marks(source, donor, changes):
    for source_marks, old_marks in zip(source.marks, donor.marks):
        if mark_key(source_marks) == mark_key(old_marks):
            continue
        if not source_marks:
            changes["added_on_bare_source"] += 1
        elif not old_marks:
            changes["missing_source_mark"] += 1
        else:
            changes["replaced_source_mark"] += 1


def merge_line(source, old, hits, audit, rhyme):
    """Preserve source separators and punctuation even when storage differs."""
    # Mishkal postprocessing commonly changed only runs of whitespace.
    if unmarked(source).split() != unmarked(old).split():
        raise ValueError("different_line_skeleton")
    source_words = list(TOKEN.finditer(source))
    old_words = list(TOKEN.finditer(old))
    pieces = []
    end = 0
    changed = 0
    for index, (source_match, old_match) in enumerate(
        zip(source_words, old_words, strict=True)
    ):
        source_word = Word.parse(source_match.group())
        old_word = Word.parse(old_match.group())
        if source_word.bare != old_word.bare:
            raise ValueError("different_word_skeleton")
        audit_marks(source_word, old_word, audit)
        is_line_end = index == len(source_words) - 1
        next_source = None
        if source_word.bare in TEMPORAL_ADVERB_DONOR_ERRORS and index + 1 < len(
            source_words
        ):
            next_match = source_words[index + 1]
            if source[source_match.end() : next_match.start()].isspace():
                next_source = Word.parse(next_match.group())
        merged = None
        if is_line_end and source_word.bare in CONTEXTUAL_POSSESSIVES:
            merged = contextual_possessive_reading(
                source_word,
                old_word,
                preceding_source_words(source, source_words, index),
            )
        if merged is None:
            merged = merge_word(
                source_word,
                old_word,
                hits,
                is_line_end=is_line_end,
                rhyme=rhyme,
                next_source=next_source,
            )
        else:
            hits["contextual_possessive_ending"] += 1
        changed += sum(
            mark_key(a) != mark_key(b) for a, b in zip(merged.marks, old_word.marks)
        )
        pieces.extend((source[end : source_match.start()], str(merged)))
        end = source_match.end()
    pieces.append(source[end:])
    return "".join(pieces), changed


def find_source_notes(lines):
    notes = []
    for index, line in enumerate(lines, 1):
        bare = unmarked(line)
        if bare.endswith((" ال", " الـ")) and index < len(lines):
            notes.append({"line": index, "issue": "check_connected_hemistich"})
        for word in TOKEN.findall(line):
            if unmarked(word) == "حومةش":
                notes.append(
                    {"line": index, "issue": "suspected_stray_letter", "token": word}
                )
    return notes


def merge_poem(row):
    source = split_lines(row["content"])
    previous = split_lines(
        row["content"]
        if row["diacritized_content"] is None
        else row["diacritized_content"]
    )
    notes = find_source_notes(source)
    if not source or len(source) != len(previous):
        raise ValueError("different_line_counts")
    # A single line layout can contain asterisk-separated half-lines or full
    # verses. Automatic rhyme requires evidence only at full-bayt positions.
    if "*" in row["content"] and len(source) % 2 == 0:
        rhyme = rhyme_profile(source[1::2])
        rhyme_indices = range(1, len(source), 2)
    else:
        rhyme = rhyme_profile(source)
        rhyme_indices = range(len(source))
    hits, audit = Counter(), Counter()
    merged = []
    changed = 0
    if previous == source:
        return (
            {"id": row["id"], "lines": source, "changed_chars": 0, "rule_hits": {}},
            previous,
            audit,
            notes,
        )
    for index, (source_line, old_line) in enumerate(zip(source, previous)):
        line, count = merge_line(
            source_line,
            old_line,
            hits,
            audit,
            rhyme if index in rhyme_indices else None,
        )
        merged.append(line)
        changed += count
    return (
        {"id": row["id"], "lines": merged, "changed_chars": changed, "rule_hits": hits},
        previous,
        audit,
        notes,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    paths = {path.resolve() for path in (args.snapshot, args.output, args.report)}
    if len(paths) != 3:
        parser.error("snapshot, output and report must have distinct paths")
    audits, sizes = Counter(), Counter()
    exceptions, diffs = [], []
    withheld = 0
    seen = set()
    with (
        args.snapshot.open(encoding="utf-8") as snapshot,
        args.output.open("w", encoding="utf-8") as output,
    ):
        for line in snapshot:
            if not line.strip():
                continue
            row = json.loads(line)
            if row["id"] in seen:
                parser.error(f"duplicate poem ID: {row['id']}")
            seen.add(row["id"])
            try:
                merged, previous, audit, notes = merge_poem(row)
            except ValueError as error:
                exceptions.append({"id": row["id"], "issue": str(error)})
                continue
            audits.update(audit)
            exceptions.extend({"id": row["id"], **note} for note in notes)
            findings = [
                {"id": row["id"], "line": number, "position": position, "issue": rule}
                for number, candidate in enumerate(merged["lines"], 1)
                for position, rule in lint_line(candidate)
            ]
            if findings:
                withheld += 1
                exceptions.extend(findings)
                continue
            sizes[merged["changed_chars"]] += 1
            if merged["lines"] != previous:
                diffs.append(
                    {
                        "id": row["id"],
                        "changed_chars": merged["changed_chars"],
                        "before": previous,
                        "after": merged["lines"],
                    }
                )
            output.write(json.dumps(merged, ensure_ascii=False) + "\n")
    ordered = sorted(diffs, key=lambda diff: (-diff["changed_chars"], diff["id"]))
    report = {
        "rows": len(seen),
        "eligible": sum(sizes.values()),
        "withheld_by_lint": withheld,
        "changed": len(diffs),
        "marks_audit": audits,
        "change_sizes": sizes,
        "top_20": [diff["id"] for diff in ordered[:20]],
        "diffs": ordered,
        "exceptions": exceptions,
    }
    args.report.write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    main()
