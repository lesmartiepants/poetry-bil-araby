"""Shared character-level rules for the offline tashkeel audit."""

import re
import unicodedata
from collections import Counter
from dataclasses import dataclass, field

VOWELS = "ًٌٍَُِْ"
SHADDA = "ّ"
MARKS = VOWELS + SHADDA
LONG_VOWEL = {"ا": "َ", "ى": "َ", "و": "ُ", "ي": "ِ"}
# These forms supply evidence only at an unmarked word-final ya. Source marks
# and explicit nisba spellings take precedence.
POSSESSIVE_RHYME = frozenset(
    ("موتي", "ثيابي", "ناري", "قلبي", "يدي", "حبيبي", "عمري", "روحي")
)
FUNCTION_WORDS = frozenset(("لم", "هل", "سوف", "إلى"))
LINE_SEPARATOR = re.compile(r"\s*\*\s*|\n+")
TOKEN = re.compile(
    r"[\u0621-\u063a\u0641-\u064a][\u0621-\u063a\u0641-\u064a\u064b-\u0652]*"
)


@dataclass
class Word:
    letters: list[str] = field(default_factory=list)
    marks: list[str] = field(default_factory=list)

    @classmethod
    def parse(cls, text):
        word = cls()
        for char in text:
            if char in MARKS:
                word.marks[-1] += char
            else:
                word.letters.append(char)
                word.marks.append("")
        return word

    @property
    def bare(self):
        return "".join(self.letters)

    def __str__(self):
        return "".join(
            letter + marks for letter, marks in zip(self.letters, self.marks)
        )


def split_lines(text):
    return [line.strip() for line in LINE_SEPARATOR.split(text or "") if line.strip()]


def unmarked(text):
    return "".join(char for char in text if char not in MARKS)


def mark_key(marks):
    return unicodedata.normalize("NFD", marks)


def medial_bare_alef(word, index):
    return (
        word.letters[index] == "ا"
        and 0 < index < len(word.letters) - 1
        and not all(char in "وفبكل" for char in word.letters[:index])
    )


def rule_violations(word, index, marks, *, long_ending=False):
    """Identify structural errors with positive evidence from the local context."""
    letter = word.letters[index]
    previous = word.marks[index - 1] if index else ""
    if len(marks) != len(set(marks)) or sum(mark in VOWELS for mark in marks) > 1:
        yield "stacked_marks"
    if SHADDA in marks and word.bare in FUNCTION_WORDS:
        yield "function_word_shadda"
    # Historical spelling can mark long alef with fatha or sukun.
    if medial_bare_alef(word, index) and marks and marks not in ("َ", "ْ"):
        yield "medial_alef_mark"
    if letter in LONG_VOWEL and index:
        # The matching short vowel by itself does not prove a waw/ya is long.
        # A consonantal waw/ya here can legitimately carry its own marks.
        dotless_ya = letter == "ى" and "ِ" in marks
        definite_long = (
            letter in "اى" and LONG_VOWEL[letter] in previous and not dotless_ya
        )
        # Fathatan over the support alef (including alef maqsura) is
        # an orthographic variant. Nominative/genitive tanween is different.
        if (long_ending or definite_long) and any(mark in "ٌٍّ" for mark in marks):
            yield "long_vowel_shadda_or_tanween"


def lint_line(line):
    """Yield one-based character positions and violations."""
    end = 0
    matches = list(TOKEN.finditer(line))
    for match in matches:
        for offset, char in enumerate(line[end : match.start()], end):
            if char in MARKS:
                yield offset + 1, "unattached_mark"
        word = Word.parse(match.group())
        offset = match.start() + 1
        for index, marks in enumerate(word.marks):
            if (
                match is matches[-1]
                and index == len(word.letters) - 1
                and suspicious_possessive(word)
            ):
                yield offset, "possessive_ending"
            for rule in rule_violations(word, index, marks):
                yield offset, rule
            offset += len(marks) + 1
        end = match.end()
    for offset, char in enumerate(line[end:], end):
        if char in MARKS:
            yield offset + 1, "unattached_mark"


def suspicious_possessive(word):
    # A context-free nisba can resemble a possessive. Require both a known
    # possessive form and an incompatible vowel immediately before its ya.
    return (
        word.bare in POSSESSIVE_RHYME
        and "ِ" not in word.marks[-2]
        and any(mark in word.marks[-2] for mark in "َُ")
        and any(mark in word.marks[-1] for mark in "ٌٍّ")
    )


def is_possessive_ending(source, donor, *, is_line_end):
    return is_line_end and suspicious_possessive(donor) and not source.marks[-1]


def rhyme_profile(lines):
    """Infer a repeating rawi and its marked vowel from source line endings."""
    if len(lines) < 3:
        return None
    endings = []
    for line in lines:
        matches = list(TOKEN.finditer(line))
        if not matches:
            continue
        last = Word.parse(matches[-1].group())
        endings.append((last.letters[-1], last.marks[-1]))
    letters = Counter(letter for letter, _ in endings)
    if not letters:
        return None
    letter, count = letters.most_common(1)[0]
    # Weak or mixed ending letters provide no evidence for automatic changes.
    if count * 2 <= len(endings) or letter in LONG_VOWEL:
        return None
    vowels = Counter(
        mark
        for ending, marks in endings
        if ending == letter
        for mark in marks
        if mark in VOWELS
    )
    if not vowels:
        return None
    vowel, votes = vowels.most_common(1)[0]
    if votes < 2 or votes * 2 <= vowels.total():
        return None
    return letter, vowel
