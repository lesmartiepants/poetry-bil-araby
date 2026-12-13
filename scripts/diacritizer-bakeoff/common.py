"""Shared text rules for the diacritizer bake-off (no third-party imports)."""
import hashlib
import json
import os
import re
import unicodedata
from pathlib import Path

CACHE = Path(os.environ.get("BAKEOFF_CACHE", Path.home() / ".cache" / "diacritizer-bakeoff"))
HERE = Path(__file__).resolve().parent

VOWELS = "ًٌٍَُِْ"  # tanween x3, fatha damma kasra, sukun
SHADDA = "ّ"
MARKS = VOWELS + SHADDA
# Marks we ignore everywhere (dagger alif, madda, hamza marks, tatweel).
IGNORED = "ـٰٕٖٜٟٓٔٗ٘ٚٛٝٞۡ"
AR_LETTER = re.compile("[ء-غف-يٱ]")
SUN = set("تثدذرزسشصضطظلن")
LINE_SEPARATOR = re.compile(r"\s*\*\s*|\n+")
PREFIX = set("وفبكل")
# A word = a run of Arabic letters/marks; punctuation, digits and Latin are not scored.
ARABIC_WORD = re.compile("[\u0621-\u063a\u0641-\u064a\u0671\u064b-\u0652\u0640\u0670]+")


def split_lines(text):
    """Same rule as scripts/tashkeel_common.split_lines (copied to stay independent)."""
    return [x.strip() for x in LINE_SEPARATOR.split(text or "") if x.strip()]


def sha256_file(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def sha256_text(text):
    return hashlib.sha256(text.encode()).hexdigest()


def strip_marks(text):
    return "".join(c for c in text if c not in MARKS and c not in IGNORED)


def strip_all(text):
    """Remove every combining mark (used for adapter input)."""
    return "".join(c for c in text if c not in MARKS and c not in IGNORED)


def canon_skeleton(text):
    """Arabic words only (letters, no marks); used to detect altered letters."""
    t = strip_marks(unicodedata.normalize("NFC", text))
    return " ".join(w.replace("\u0671", "\u0627") for w in ARABIC_WORD.findall(t))


def parse_word(word):
    """-> list of [letter, marks-string] with marks canonicalised to (shadda?)+vowel."""
    out = []
    for ch in word:
        if ch in IGNORED:
            continue
        if ch in MARKS:
            if out:
                out[-1][1] += ch
            continue
        out.append([ch, ""])
    for item in out:
        m = item[1]
        sh = SHADDA if SHADDA in m else ""
        v = "".join(sorted({c for c in m if c in VOWELS}))
        item[1] = sh + v
        if item[0] == "ٱ":
            item[0] = "ا"
    # Tanween-fatha on a final alif is written either side of it: move to previous letter.
    if len(out) >= 2 and out[-1][0] == "ا" and "ً" in out[-1][1]:
        out[-1][1] = out[-1][1].replace("ً", "")
        out[-2][1] = out[-2][1].replace("ً", "") + "ً"
    return out


def normalise_word(letters):
    """Treat sun-letter shadda and the silent article lam consistently; fold mark-position conventions."""
    for i, item in enumerate(letters):
        ch, m = item
        if i and ch == "ا" and "\u064e" in m and not (set(letters[i - 1][1]) & set(VOWELS)):
            letters[i - 1][1] += "\u064e"  # fatha written on the alef instead of the consonant
            item[1] = m.replace("\u064e", "")
            m = item[1]
        if i and "\u0652" in m:
            prev = letters[i - 1][1]
            if ch == "ا" or (ch in "ىي" and "\u0650" in prev) or (ch == "ى" and "\u064e" in prev) or (ch == "و" and "\u064f" in prev):
                item[1] = m.replace("\u0652", "")  # sukun on a long-vowel letter
        letters[i][1] = "".join(sorted(letters[i][1], key=lambda c: c != SHADDA))
    s = "".join(c for c, _ in letters)
    i = 0
    while i < len(s) and s[i] in PREFIX and i < 2:
        i += 1
    for start in {0, i}:
        if s[start:start + 2] == "ال" and len(s) > start + 3 and start + 2 < len(letters):
            nxt = letters[start + 2]
            if nxt[0] in SUN:
                letters[start + 1][1] = ""  # silent lam: sukun or bare both fine
                nxt[1] = nxt[1].replace(SHADDA, "")
            break
    return letters


def words_of(line):
    return [normalise_word(parse_word(w)) for w in ARABIC_WORD.findall(line)]


def marked_fraction(line):
    """Share of letters that should carry a mark and do (rough, for gold selection)."""
    need = have = 0
    for w in words_of(line):
        for i, (c, m) in enumerate(w):
            prev = w[i - 1][1] if i else ""
            if c == "ا" and i:
                continue
            if c in "اى" and "َ" in prev:
                continue
            if c == "و" and "ُ" in prev:
                continue
            if c == "ي" and "ِ" in prev:
                continue
            if c not in "ءآأإؤئبتثجحخدذرزسشصضطظعغفقكلمنهوةيى":
                continue
            if c == "ل" and i == 1 and w[0][0] == "ا":
                continue
            need += 1
            have += bool(m)
    return have, need


def load_jsonl(path):
    return [json.loads(l) for l in open(path, encoding="utf-8") if l.strip()]


_LENIENT = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "ئ": "ي", "ؤ": "و", "ء": ""})


def lenient_skeleton(text):
    """Skeleton with hamza/alef, ya/alef-maqsura and ta-marbuta variants merged (CAMeL respells words)."""
    return canon_skeleton(text).translate(_LENIENT)
