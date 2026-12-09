#!/usr/bin/env python3
"""Option 2: subtractive tashkeel candidate. Offline only; never adds a mark.

Starts from the production text (diacritized_content, else content) and
  1. replaces production marks with the source's marks on every letter the
     source marked (the source is human);
  2. on letters the source left bare, deletes only marks that are impossible
     (see delete_impossible); it never adds a mark there.
Letters, whitespace, asterisks and line breaks are never changed.

Usage: tashkeel-subtractive.py SERVED.jsonl OUTDIR
Writes OUTDIR/option2.jsonl, changed-ids.txt, skeleton-mismatch-ids.txt, stats.json.
"""

import json
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tashkeel_common import (  # noqa: E402
    FUNCTION_WORDS,
    MARKS,
    POSSESSIVE_RHYME,
    SHADDA,
    TOKEN,
    VOWELS,
    medial_bare_alef,
)

EXTRA_FUNCTION_WORDS = frozenset("على قد من عن في ما لا بل أو".split())
# ثم is excluded on purpose: ثُمَّ is a real shadda.
SHADDA_WORDS = (FUNCTION_WORDS | EXTRA_FUNCTION_WORDS) - {"ثم"}
# مَنَّ عَنَّ قَدَّ are real verbs; keep a fatha-initial doubled form.
VERB_HOMOGRAPHS = frozenset(("من", "عن", "قد"))
TANWEEN = "ًٌٍ"
NON_FATHA_TANWEEN = "ٌٍ"
ARABIC_CARRIER = ("ء", "ي")  # inclusive range, plus ٱ and tatweel
SPACE_LIKE = " \t\r\n *"


def is_carrier(char):
    return ARABIC_CARRIER[0] <= char <= ARABIC_CARRIER[1] or char in "ٱـ"


def is_lint_letter(char):
    return bool(TOKEN.fullmatch(char))


class Parsed:
    """Flat letter list with marks, plus the units needed to rebuild the text."""

    def __init__(self, text):
        self.units = []  # ('o', char) | ('l', index)
        self.letters = []
        self.marks = []
        self.unattached = 0
        previous_letter = False
        for char in text:
            if char in MARKS:
                if previous_letter:
                    self.marks[-1] += char
                else:
                    self.unattached += 1
                continue
            if char in SPACE_LIKE:
                self.units.append(("o", char))
                previous_letter = False
            else:
                self.units.append(("l", len(self.letters)))
                self.letters.append(char)
                self.marks.append("")
                previous_letter = True
        self.literal = list(self.marks)
        self.words = self._words()
        self.marks = normalize(self.letters, self.marks, self.words)

    def _words(self):
        """Runs of lint letters with no space/asterisk between them."""
        gap, breaks = False, {}
        for kind, value in self.units:
            if kind == "o":
                gap = True
            else:
                breaks[value] = gap
                gap = False
        spans, start = [], None
        for i, char in enumerate(self.letters):
            if not is_lint_letter(char) or (breaks[i] and start is not None):
                if start is not None:
                    spans.append((start, i))
                start = None
            if is_lint_letter(char) and start is None:
                start = i
        if start is not None:
            spans.append((start, len(self.letters)))
        return spans

    def text(self, marks):
        out = []
        for kind, value in self.units:
            out.append(value if kind == "o" else self.letters[value] + marks[value])
        return "".join(out)


def normalize(letters, marks, words):
    """Move fathatan from a word-final alef onto the preceding letter."""
    marks = list(marks)
    for lo, hi in words:
        last = hi - 1
        if (
            last > lo
            and letters[last] in "اى"
            and "ً" in marks[last]
            and marks[last - 1] in ("", "َ", "ً")
        ):
            marks[last - 1] = "ً"
            marks[last] = marks[last].replace("ً", "")
    return marks


def vowels_of(marks):
    return [char for char in marks if char in VOWELS]


def delete_impossible(
    letters, marks, source, lo, hi, rules, touched, original, exempt=frozenset()
):
    """Delete impossible marks inside one word, only on source-bare letters."""
    word = "".join(letters[lo:hi])
    last = hi - 1

    def drop(i, chars, rule):
        kept = "".join(c for c in marks[i] if c not in chars)
        if kept != marks[i]:
            marks[i] = kept
            rules[rule] += 1
            touched.add(i)

    # Possessive ya: damma/fatha before a final ya that carries tanween, or a
    # bare shadda. A kasra before it is a real nisba and is left alone, as is
    # shadda with a vowel (إِلَيَّ) and short roots (حَيٌّ).
    if (
        (len(word) >= 4 or word in POSSESSIVE_RHYME)
        and letters[last] == "ي"
        and not source[last]
        and not source[last - 1]
        and (
            any(c in marks[last] for c in NON_FATHA_TANWEEN)
            or (SHADDA in marks[last] and not vowels_of(marks[last]))
        )
        and any(c in marks[last - 1] for c in "َُ")
    ):
        drop(last - 1, "َُ", "possessive_vowel")
        drop(last, MARKS, "possessive_ya_mark")
    # Contradicted gemination. If production geminates a letter that the source
    # marks without shadda, or leaves bare between two letters it did mark (a
    # plain consonant there), production analysed a different word (تَحُتَّ for
    # تَحتَ, فَوَّقَهَا for فَوقَها). Its other vowels on source-bare letters of
    # this word are then untrusted: delete them, keeping sukun and shadda
    # that nothing contradicts. Never adds a mark.
    contradicted = False
    for i in range(lo, hi):
        if SHADDA not in original[i] or SHADDA in source[i] or i in exempt:
            continue
        flanked = (
            0 < i - lo
            and i < last
            and not source[i]
            and any(c in VOWELS and c != "ْ" for c in source[i - 1])
            and any(c in VOWELS and c != "ْ" for c in source[i + 1])
        )
        if source[i] or flanked:
            contradicted = True
            if flanked:
                drop(i, MARKS, "contradicted_shadda_bare_letter")
    if contradicted:
        for i in range(lo, hi):
            if not source[i] and i not in exempt:
                drop(i, "ًٌٍَُِ", "untrusted_vowel_in_contradicted_word")
    for i in range(lo, hi):
        if source[i]:
            continue
        char = letters[i]
        if marks[i] and len(set(marks[i])) != len(marks[i]) or len(vowels_of(marks[i])) > 1:
            drop(i, VOWELS, "stacked_marks")
            if marks[i].count(SHADDA) > 1:
                marks[i] = SHADDA
        if char in "اى":
            drop(i, NON_FATHA_TANWEEN + SHADDA, "long_vowel_shadda_or_tanween")
        probe = type("W", (), {"letters": letters[lo:hi]})
        if medial_bare_alef(probe, i - lo):
            drop(i, MARKS, "medial_alef_mark")
        if i != last:
            allowed_fatha = (
                letters[last] in "اى" and i == last - 1 and marks[i] == "ً"
            )
            if not allowed_fatha:
                drop(i, TANWEEN, "nonfinal_tanween")
        if (
            word in SHADDA_WORDS
            and SHADDA in marks[i]
            and not (
                word in VERB_HOMOGRAPHS
                and "َ" in marks[lo]
                and not any(source[lo:hi])
            )
        ):
            # Delete every production mark on the letter (لَمَّ -> لَم, not لَمَ).
            drop(i, MARKS, "function_word_shadda")


SUN_LETTERS = frozenset("تثدذرزسشصضطظلن")
SUN_LETTER_EXEMPTION = True
# Prefix before the sun letter: optional و/ف, then optional ب/ك/ل and ال, or لل.
ARTICLE_PREFIX = re.compile(r"[وف]?(?:[بكل]?ال|لل)")


def sun_letter_exempt(prod, src):
    """Flat indexes of sun letters after the definite article whose shadda the
    source omits by convention (النِّسَاءِ vs source النِساءِ). Production's
    shadda stands when the source gives the same vowel without it, or none."""
    keep = set()
    for lo, hi in prod.words:
        for i in range(lo + 2, hi):
            if (
                prod.letters[i] in SUN_LETTERS
                and SHADDA in prod.marks[i]
                and SHADDA not in src.marks[i]
                and ARTICLE_PREFIX.fullmatch("".join(prod.letters[lo:i]))
                and set(src.marks[i]) <= set(prod.marks[i])
            ):
                keep.add(i)
    return keep


def process(production, source):
    """Return (new_text, info). info has restored, deleted, rules, skeleton_ok."""
    prod = Parsed(production)
    src = Parsed(source)
    info = {"restored": 0, "deleted": 0, "rules": Counter(), "skeleton_ok": True}
    if prod.letters != src.letters:
        info["skeleton_ok"] = False
        return production, info
    final = list(prod.marks)
    touched, restored = set(), set()
    exempt = sun_letter_exempt(prod, src) if SUN_LETTER_EXEMPTION else set()
    info["rules"]["sun_letter_shadda_kept"] = len(exempt)
    for i, mark in enumerate(src.marks):
        if i in exempt:
            continue
        if mark and set(mark) != set(final[i]):
            final[i] = mark
            restored.add(i)
    info["rules"]["restored_from_source"] = len(restored)
    # Non-carrier letters (punctuation, digits, Latin) cannot hold marks.
    for i, char in enumerate(prod.letters):
        if final[i] and not src.marks[i] and not is_carrier(char):
            final[i] = ""
            info["rules"]["non_carrier_mark"] += 1
            touched.add(i)
    for lo, hi in prod.words:
        delete_impossible(
            prod.letters,
            final,
            src.marks,
            lo,
            hi,
            info["rules"],
            touched,
            prod.marks,
            exempt,
        )
    touched -= restored
    info["restored"] = len(restored)
    info["deleted"] = len(touched)
    info["deleted"] += prod.unattached
    info["rules"]["unattached_mark"] = prod.unattached
    # Rebuild: keep production's literal marks wherever the set is unchanged.
    out_marks = []
    changed_words = set()
    for lo, hi in prod.words:
        if final[lo:hi] != prod.marks[lo:hi]:
            changed_words.add((lo, hi))
    in_changed = set()
    for lo, hi in changed_words:
        in_changed.update(range(lo, hi))
    for i, mark in enumerate(final):
        literal = prod.literal[i]
        if i not in in_changed and mark == prod.marks[i]:
            out_marks.append(literal)
        elif set(mark) == set(literal):
            out_marks.append(literal)
        elif set(mark) <= set(literal):
            out_marks.append("".join(c for c in literal if c in mark))
        else:
            ordered = (SHADDA if SHADDA in mark else "") + "".join(
                c for c in mark if c != SHADDA
            )
            out_marks.append(ordered)
    text = prod.text(out_marks)
    return text, info


def skeleton(text):
    return "".join(c for c in text if c not in MARKS)


def run(served_path, out_dir):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    totals = Counter()
    per_poem = Counter()
    mismatches, changed_ids = [], []
    with open(served_path, encoding="utf-8") as fh, open(
        out_dir / "option2.jsonl", "w", encoding="utf-8"
    ) as out:
        for line in fh:
            if not line.strip():
                continue
            row = json.loads(line)
            production = row.get("diacritized_content") or row["content"]
            text, info = process(production, row["content"])
            if not info["skeleton_ok"]:
                mismatches.append(row["id"])
            assert skeleton(text) == skeleton(production), row["id"]
            changed = text != production
            if changed:
                changed_ids.append(row["id"])
                totals["changed"] += 1
                per_poem[info["restored"] + info["deleted"]] += 1
            totals["restored"] += info["restored"]
            totals["deleted"] += info["deleted"]
            totals.update(
                {k: v for k, v in info["rules"].items() if v}
            )
            totals["poems"] += 1
            out.write(
                json.dumps(
                    {
                        "id": row["id"],
                        "text": text,
                        "changed": changed,
                        "restored": info["restored"],
                        "deleted": info["deleted"],
                        "rules": {k: v for k, v in info["rules"].items() if v},
                    },
                    ensure_ascii=False,
                )
                + "\n"
            )
    (out_dir / "changed-ids.txt").write_text(
        "".join(f"{i}\n" for i in changed_ids)
    )
    (out_dir / "skeleton-mismatch-ids.txt").write_text(
        "".join(f"{i}\n" for i in mismatches)
    )
    stats = {"totals": dict(totals), "per_poem_changes": dict(sorted(per_poem.items()))}
    (out_dir / "stats.json").write_text(json.dumps(stats, indent=1, ensure_ascii=False))
    return stats


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    print(json.dumps(run(sys.argv[1], sys.argv[2])["totals"], ensure_ascii=False, indent=1))
