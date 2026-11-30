"""Idea (a): compare diacritics of an audio-model diacritized transcript to a fully vocalized reference."""
import re, difflib
import numpy as np

DIA = re.compile(r'[ً-ْٰ]')
SUK, SHD = 'ْ', 'ّ'
CASE = set('ًٌٍَُِ')  # fatha damma kasra + tanwin


def skel(w):
    w = DIA.sub('', w)
    w = re.sub('[إأآٱ]', 'ا', w).replace('ى', 'ي').replace('ة', 'ه')
    return re.sub(r'[^ء-ي]', '', w)


def letters(w):
    """[(base, frozenset(diacritics))] ; tatweel dropped."""
    out = []
    for ch in w:
        if DIA.match(ch):
            if out:
                out[-1][1].add(ch)
        elif 'ء' <= ch <= 'ي':
            out.append((ch, set()))
    return out


def norm_d(ds):
    d = set(ds)
    d.discard('ـ')
    return frozenset(d)


def words(text):
    return [w for w in re.split(r'\s+', re.sub(r'[^ء-ْٰ\s]', ' ', text)) if skel(w)]


def final_vowel(w):
    ls = letters(w)
    for b, d in reversed(ls):
        v = d & CASE
        if v:
            return next(iter(v))
        if SUK in d:
            return SUK
    return None


def compare(ref_lines, hyp_text):
    ref = [(i, w) for i, l in enumerate(ref_lines) for w in words(l)]
    hyp = words(hyp_text)
    rs = [skel(w) for _, w in ref]
    hs = [skel(w) for w in hyp]
    sm = difflib.SequenceMatcher(None, rs, hs, autojunk=False)
    last_idx = {}
    for k, (i, _) in enumerate(ref):
        last_idx[i] = k
    line_final = set(last_idx.values())
    n = len(ref)
    matched = vmis = fmis = lfmis = lfn = 0
    mism_words = 0
    for tag, a0, a1, b0, b1 in sm.get_opcodes():
        if tag == 'equal':
            for k in range(a1 - a0):
                ra, hb = ref[a0 + k][1], hyp[b0 + k]
                la, lb = letters(ra), letters(hb)
                matched += 1
                if len(la) != len(lb):
                    continue
                diff = sum(1 for (x, dx), (y, dy) in zip(la, lb) if norm_d(dx) != norm_d(dy))
                vmis += diff
                mism_words += diff > 0
                fa, fb = final_vowel(ra), final_vowel(hb)
                if fa != fb:
                    fmis += 1
                    if a0 + k in line_final:
                        lfmis += 1
                if a0 + k in line_final:
                    lfn += 1
    nl = len(set(i for i, _ in ref))
    # case-ending mismatches excluding ones where hyp has no vowel on last letter (pausal sukun)
    return dict(tk_words=n, tk_match=matched / max(n, 1), tk_vmis_per_word=vmis / max(matched, 1), tk_wordmis=mism_words / max(matched, 1),
                tk_final_mis=fmis / max(matched, 1), tk_linefinal_mis=lfmis, tk_linefinal_rate=lfmis / max(lfn, 1), tk_unmatched=1 - matched / max(n, 1))
