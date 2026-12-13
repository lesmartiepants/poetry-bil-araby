#!/usr/bin/env python3
"""Two-engine per-letter vote for the tashkeel candidate (catt_eo + tashkeel_v3).

Offline only. Inputs are a read-only production export (JSONL) and the cached
engine outputs for every distinct stripped line. See docs/tashkeel/VOTE.md.

  python3 scripts/tashkeel-vote.py run   --dir /private/tmp/pba-tashkeel-vote
  python3 scripts/tashkeel-vote.py score --dir /private/tmp/pba-tashkeel-vote

Per letter, after the bake-off canonicalisation (shadda + sorted vowel, sun-letter
shadda / silent lam / sukun-on-long-vowel folded):
  catt == v3                      -> take it                       conf=agree
  differ, source equals one       -> take that one                 conf=source-tiebreak
  differ, source bare / neither   -> take catt (None -> v3)        conf=disputed
  engines bare, source marked     -> keep the source               conf=source-only
Poetry overrides (source wins): a marked line-final letter, a sukun on the ha of
وهو/وهي/فهو/فهي. Rule: bare عن/من before al- get the connecting kasra/fatha.
An engine mark of "" never deletes a source mark.
"""
import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "diacritizer-bakeoff"))
import common as bk  # noqa: E402  (bake-off canonicalisation)
import tashkeel_common as tc  # noqa: E402

SUKUN = "ْ"
KASRA = "ِ"
FATHA = "َ"
SEP = re.compile(r"(\s*\*\s*|\n+)")
AR = bk.AR_LETTER
HA_WORDS = {"وهو", "وهي", "فهو", "فهي"}
CLASSES = ("agree", "source-tiebreak", "disputed", "source-only", "rule")


def fold(ch):
    return "ا" if ch == "ٱ" else ch


def units_of(token):
    """token -> list of [letter, raw_marks, trailing_other]. Non-Arabic chars and
    ignored combining chars ride along as `trailing_other` of the previous unit;
    chars before the first letter go into units[0][3] (lead)."""
    lead = ""
    units = []
    for ch in token:
        if AR.match(ch):
            units.append([ch, "", ""])
        elif ch in bk.MARKS and units:
            units[-1][1] += ch
        elif units:
            units[-1][2] += ch
        else:
            lead += ch
    return lead, units


def canon_marks(units):
    """Normalised canonical marks per letter (bake-off rules); same length as units."""
    word = "".join(u[0] + u[1] for u in units)
    letters = bk.normalise_word(bk.parse_word(word))
    assert len(letters) == len(units), (word, len(letters), len(units))
    return [m for _, m in letters]


def sun_shadda(units):
    """Indexes whose shadda the bake-off canonicalisation folds away (sun letter after al-)."""
    word = "".join(u[0] + u[1] for u in units)
    raw = bk.parse_word(word)
    norm = bk.normalise_word(bk.parse_word(word))
    return {i for i, ((_, a), (_, b)) in enumerate(zip(raw, norm)) if bk.SHADDA in a and bk.SHADDA not in b}


def engine_marks(units_src, token):
    """Canonical marks of an engine token, or None when its letters differ from the source."""
    if token is None:
        return None
    _, eu = units_of(token)
    if [fold(u[0]) for u in eu] != [fold(u[0]) for u in units_src]:
        return None
    return canon_marks(eu)


def vote_word(src, catt, v3, *, final_idx=None, next_bare="", last_in_line=False):
    """src, catt, v3: units-lists / token strings. Returns (marks, confs, reasons).
    marks[i] is the decided canonical mark; confs[i] one of CLASSES or None (nothing
    marked by anyone)."""
    _, su = src
    bare = "".join(u[0] for u in su)
    s_marks = canon_marks(su)
    c_marks = engine_marks(su, catt)
    v_marks = engine_marks(su, v3)
    n = len(su)
    out, confs, reasons = [], [], []
    core = bare[1:] if len(bare) == 3 and bare[0] in "وف" else bare
    for i in range(n):
        s = s_marks[i]
        c = c_marks[i] if c_marks is not None else None
        v = v_marks[i] if v_marks is not None else None
        reason = ""
        if last_in_line and i == n - 1 and s:
            mark = s
            conf = "agree" if (c == v == s) else "source-tiebreak"
            reason = "final-source"
        elif i == n - 1 and core in ("عن", "من"):
            # connecting vowel before al-; a source mark (other than bare) wins
            if next_bare.startswith("ال") and not s:
                mark = KASRA if core == "عن" else FATHA
                conf, reason = "rule", "connecting-vowel"
            elif next_bare.startswith("ال") and s != SUKUN:
                mark, conf, reason = s, "source-tiebreak", "connecting-source"
            else:
                mark, conf = _general(s, c, v)
        elif bare in HA_WORDS and i == 1 and s == SUKUN:
            mark, conf, reason = s, "source-tiebreak", "ha-sukun-source"
        else:
            mark, conf = _general(s, c, v)
        if mark == "" and s:
            mark = s  # never delete a source mark
        if not (s or c or v or mark):
            conf = None
        out.append(mark)
        confs.append(conf)
        reasons.append(reason)
    return out, confs, reasons


def _general(s, c, v):
    if c is None and v is None:
        return s, ("source-only" if s else None)
    if c is not None and c == v:
        if c == "" and s:
            return s, "source-only"
        return c, "agree"
    if s and s in (c, v):
        return s, "source-tiebreak"
    pick = c if c is not None else v
    if pick == "" and s:
        pick = s
    return pick, "disputed"


def build_unit(unit, raw_keep, mark):
    letter, raw, tail = unit
    return letter + (raw if raw_keep else mark) + tail


def vote_line(src_line, catt_line, v3_line):
    """-> dict(text, confs[(letter_char_index_in_text, conf)], disputed, reasons).
    catt_line / v3_line may be None (engine unavailable for the line)."""
    s_tok = re.split(r"(\s+)", src_line)
    c_tok = catt_line.split() if catt_line is not None else None
    v_tok = v3_line.split() if v3_line is not None else None
    words = [t for t in s_tok if t and not t.isspace()]
    if c_tok is not None and len(c_tok) != len(words):
        c_tok = None
    if v_tok is not None and len(v_tok) != len(words):
        v_tok = None
    parsed = [units_of(w) for w in words]
    last_word = max((i for i, (_, u) in enumerate(parsed) if u), default=-1)
    out_parts, conf_chars, disputed, reasons = [], [], [], []
    pos = 0
    wi = -1
    for t in s_tok:
        if not t or t.isspace():
            out_parts.append(t)
            pos += len(t)
            continue
        wi += 1
        lead, units = parsed[wi]
        if not units:
            out_parts.append(t)
            pos += len(t)
            continue
        nxt = ""
        for j in range(wi + 1, len(words)):
            if parsed[j][1]:
                nxt = "".join(u[0] for u in parsed[j][1])
                break
        marks, confs, rsn = vote_word(
            (lead, units),
            c_tok[wi] if c_tok else None,
            v_tok[wi] if v_tok else None,
            next_bare=nxt,
            last_in_line=(wi == last_word),
        )
        s_marks = canon_marks(units)
        extra = sun_shadda(units)
        ce = units_of(c_tok[wi])[1] if c_tok else None
        ve = units_of(v_tok[wi])[1] if v_tok else None
        if ce and [fold(u[0]) for u in ce] == [fold(u[0]) for u in units] and ve and [fold(u[0]) for u in ve] == [fold(u[0]) for u in units]:
            extra |= sun_shadda(ce) & sun_shadda(ve)
        force = set()
        for i, u in enumerate(units):  # historical إلاّ: shadda written on the alef moves to the consonant
            if i and u[0] == "\u0627" and bk.SHADDA in u[1] and bk.SHADDA not in marks[i - 1]:
                marks[i - 1] = bk.SHADDA + marks[i - 1]
                force.add(i - 1)
        # fold-back fix: a tanween / fatha written on a final or long alef while the
        # decided mark moved to the previous letter must not stack
        pieces = [lead]
        pos += len(lead)
        for i, u in enumerate(units):
            keep = marks[i] == s_marks[i] and i not in force
            raw = u[1]
            if i and u[0] == "\u0627" and raw:
                prev = marks[i - 1]
                if bk.SHADDA in raw and bk.SHADDA in prev:  # historical إلاّ: shadda written on the alef
                    raw = raw.replace(bk.SHADDA, "")
                    u = [u[0], raw, u[2]]
                    keep = marks[i] == s_marks[i]
                if prev != s_marks[i - 1] and (("\u064b" in raw and "\u064b" not in prev) or (FATHA in raw and FATHA not in prev)):
                    raw = raw.replace("\u064b", "").replace(FATHA, "")
                    u = [u[0], raw, u[2]]
                    keep = marks[i] == s_marks[i]
            piece = build_unit(u, keep, marks[i])
            if i in extra and bk.SHADDA not in (u[1] if keep else marks[i]):
                piece = u[0] + bk.SHADDA + piece[1:]
            for k in range(len(piece)):
                conf_chars.append((pos + k, confs[i]))
            pos += len(piece)
            pieces.append(piece)
            if rsn[i]:
                reasons.append(rsn[i])
        word_out = "".join(pieces)
        out_parts.append(word_out)
        if "disputed" in confs:
            disputed.append(
                {
                    "word_index": wi,
                    "word_catt": c_tok[wi] if c_tok else None,
                    "word_v3": v_tok[wi] if v_tok else None,
                    "word_source": t,
                }
            )
    return {
        "text": "".join(out_parts),
        "confs": conf_chars,
        "disputed": disputed,
        "reasons": reasons,
        "letter_confs": [c for _, c in _letter_confs(conf_chars, "".join(out_parts))],
    }


def _letter_confs(conf_chars, text):
    return [(p, c) for p, c in conf_chars if AR.match(text[p])]


# ---------------------------------------------------------------- corpus run
def read_lines(path):
    return Path(path).read_text(encoding="utf-8").split("\n")[:-1]


def load_engines(d):
    d = Path(d)
    ins = read_lines(d / "lines.txt")
    catt = read_lines(d / "catt_eo.out")
    v3 = read_lines(d / "v3.out")
    assert len(ins) == len(catt) == len(v3), (len(ins), len(catt), len(v3))
    return {k: (c, v) for k, c, v in zip(ins, catt, v3)}


def engine_line(stripped, out):
    """None when the adapter echoed its input (failure) or the letters changed."""
    if out is None or out == stripped or bk.canon_skeleton(out) != bk.canon_skeleton(stripped):
        return None
    return out


def vote_poem(row, engines):
    content = row["content"] or ""
    pieces = SEP.split(content)
    out_pieces, disputed_all = [], []
    counts = Counter()
    reasons = Counter()
    lint = []
    li = -1
    missing = 0
    for k, piece in enumerate(pieces):
        if k % 2:
            out_pieces.append(piece)
            continue
        line = piece.strip()
        if not line:
            out_pieces.append(piece)
            continue
        li += 1
        lead = piece[: len(piece) - len(piece.lstrip())]
        trail = piece[len(piece.rstrip()) :]
        stripped = bk.strip_marks(line)
        c_out, v_out = engines.get(stripped, (None, None))
        c_line = engine_line(stripped, c_out) if c_out is not None else None
        v_line = engine_line(stripped, v_out) if v_out is not None else None
        missing += (c_line is None) + (v_line is None)
        res = vote_line(line, c_line, v_line)
        for c in res["letter_confs"]:
            if c:
                counts[c] += 1
        reasons.update(res["reasons"])
        for d in res["disputed"]:
            disputed_all.append({"line": li, **d})
        for pos, rule in tc.lint_line(res["text"]):
            conf = next((c for p, c in res["confs"] if p == pos - 1), None)
            lint.append({"id": row["id"], "line": li, "pos": pos, "rule": rule, "conf": conf, "text": res["text"]})
        out_pieces.append(lead + res["text"] + trail)
    text = "".join(out_pieces)
    ok = tc.unmarked(text) == tc.unmarked(content) and text.count("*") == content.count("*") and text.count("\n") == content.count("\n")
    prod = row["diacritized_content"] or row["content"]
    if not ok:
        text = content
    return {
        "id": row["id"],
        "text": text,
        "changed_vs_production": text != prod,
        "letters_agree": counts["agree"],
        "letters_tiebreak": counts["source-tiebreak"],
        "letters_disputed": counts["disputed"],
        "letters_source_only": counts["source-only"],
        "letters_rule": counts["rule"],
        "disputed": disputed_all,
        "_invariant_ok": ok,
        "_engine_missing_lines": missing,
        "_reasons": dict(reasons),
        "_lint": lint,
    }


def run(a):
    d = Path(a.dir)
    engines = load_engines(d)
    rows = [json.loads(l) for l in open(d / "export.jsonl", encoding="utf-8")]
    classes = {True: Counter(), False: Counter()}
    zero = {True: 0, False: 0}
    tot = {True: 0, False: 0}
    changed = {True: 0, False: 0}
    bad = []
    reasons = Counter()
    lint_rules = Counter()
    lint_agree = Counter()
    missing = 0
    src_lint = Counter(
        rule for row in rows for ln in tc.split_lines(row["content"]) for _, rule in tc.lint_line(ln)
    )
    with open(d / "vote.jsonl", "w", encoding="utf-8") as fv, open(d / "lint.jsonl", "w", encoding="utf-8") as fl:
        for row in rows:
            r = vote_poem(row, engines)
            sv = bool(row["served"])
            lint = r.pop("_lint")
            reasons.update(r.pop("_reasons"))
            missing += r.pop("_engine_missing_lines")
            if not r.pop("_invariant_ok"):
                bad.append(r["id"])
            for h in lint:
                lint_rules[h["rule"]] += 1
                if h["conf"] == "agree":
                    lint_agree[h["rule"]] += 1
                fl.write(json.dumps(h, ensure_ascii=False) + "\n")
            tot[sv] += 1
            changed[sv] += r["changed_vs_production"]
            zero[sv] += r["letters_disputed"] == 0
            for name, key in (("agree", "letters_agree"), ("source-tiebreak", "letters_tiebreak"), ("disputed", "letters_disputed"), ("source-only", "letters_source_only"), ("rule", "letters_rule")):
                classes[sv][name] += r[key]
            fv.write(json.dumps(r, ensure_ascii=False) + "\n")

    def block(sv):
        n = sum(classes[sv].values()) or 1
        return {
            "poems": tot[sv],
            "poems_changed_vs_production": changed[sv],
            "poems_zero_disputed": zero[sv],
            "letters_considered": sum(classes[sv].values()),
            "letters": dict(classes[sv]),
            "share": {k: round(classes[sv][k] / n, 4) for k in CLASSES},
        }

    stats = {
        "served": block(True),
        "unserved": block(False),
        "all_poems": len(rows),
        "invariant_failures": bad,
        "engine_missing_lines": missing,
        "override_reasons": dict(reasons),
        "lint_hits_source_content": dict(src_lint),
        "lint_hits": dict(lint_rules),
        "lint_hits_on_agreed_letters": dict(lint_agree),
    }
    json.dump(stats, open(d / "stats.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    print(json.dumps(stats, ensure_ascii=False, indent=2))


# ------------------------------------------------------------------- scoring
def score(a):
    """Orientation only. The source is the noisy gold itself, so (1) is leaky; (2) keeps
    a seeded 50% of marked letters as the 'source' and scores the hidden letters."""
    import score as sc  # bake-off scorer

    d = Path(a.dir)
    rows = bk.load_jsonl(bk.CACHE / "sets" / "ingold.jsonl")
    hrows = bk.load_jsonl(bk.CACHE / "sets" / "hints.jsonl")
    assert [r["gold"] for r in rows] == [r["gold"] for r in hrows]
    cr = sc.load_run("catt_eo", "ingold", "strip")
    vr = sc.load_run("tashkeel_v3", "ingold", "strip")
    assert cr["idx"] == vr["idx"] == list(range(len(rows)))
    stripped = [bk.strip_marks(r["gold"]) for r in rows]
    cl = [engine_line(s, o) for s, o in zip(stripped, cr["out"])]
    vl = [engine_line(s, o) for s, o in zip(stripped, vr["out"])]
    full = [vote_line(r["gold"], c, v)["text"] for r, c, v in zip(rows, cl, vl)]
    hinted = [r["hinted"] for r in hrows]
    hv = [vote_line(h, c, v)["text"] for h, c, v in zip(hinted, cl, vl)]
    res = {
        "full_source_vote (leaky)": sc.evaluate(rows, full),
        "full_source_catt_eo": sc.evaluate(rows, cr["out"]),
        "full_source_tashkeel_v3": sc.evaluate(rows, vr["out"]),
        "hints50_vote_hidden": sc.evaluate(rows, hv, hinted, overlay=True, hidden=True),
        "hints50_catt_eo_overlay_hidden": sc.evaluate(rows, cr["out"], hinted, overlay=True, hidden=True),
        "hints50_tashkeel_v3_overlay_hidden": sc.evaluate(rows, vr["out"], hinted, overlay=True, hidden=True),
        "hints50_vote_all": sc.evaluate(rows, hv, hinted, overlay=True),
        "hints50_catt_eo_overlay_all": sc.evaluate(rows, cr["out"], hinted, overlay=True),
    }
    json.dump(res, open(d / "score.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    for k, m in res.items():
        print(f"{k:38s} DER {m['DER']:>6} noCE {m['DER_noCE']:>6} WER {m['WER']:>6} line-final {m['line_final_acc']:>6} poss-ya {m['possessive_ya_acc']} skel-bad {m['skeleton_bad_lines_pct']}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["run", "score"])
    ap.add_argument("--dir", default="/private/tmp/pba-tashkeel-vote")
    a = ap.parse_args()
    {"run": run, "score": score}[a.cmd](a)


if __name__ == "__main__":
    main()
