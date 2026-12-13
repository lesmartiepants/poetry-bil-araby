#!/usr/bin/env python3
"""Build Claude-reviewer packets for the 120 benchmark poems (offline, read-only).

Reads only the `sample[*].id` lists of the two frozen benchmark manifests (never the
annotations or answers), the production export, the cached engine outputs and the vote.

  python3 scripts/tashkeel-review-packets.py [--dir /private/tmp/pba-tashkeel-vote]

Writes 12 packet files (6 dev from benchmark-frozen.json, 6 eval from
benchmark-next-frozen.json, 10 poems each), review-instructions.md and manifest.json.
"""
import argparse
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE / "diacritizer-bakeoff"))
import common as bk  # noqa: E402
import tashkeel_common as tc  # noqa: E402

FROZEN = Path("/private/tmp/pba-tashkeel.UMj1UBEs")
SETS = (("dev", "benchmark-frozen.json"), ("eval", "benchmark-next-frozen.json"))

INSTRUCTIONS = """# Reviewer instructions: Arabic poem vowelling (tashkeel)

You are producing a corrected answer key for the vowelling of classical and modern Arabic
poems. Each packet holds 10 poems. For every line you see five renderings of the same
letters:

- `raw`: the bare letters (no marks). This is the fixed skeleton.
- `source`: the vowelling in the original text. Human-made, often partial, sometimes
  wrong, and it may be bare in places.
- `catt`: output of the CATT encoder-only diacritizer.
- `v3`: output of Tashkeel-v3.
- `vote`: the merged candidate. Words wrapped as `[[word]]` are the ones where the two
  engines disagreed and the source did not settle it. Check those first, but read every
  word; agreement between the engines is not proof.

The meter label is from a database and may be wrong (`غير مصنف` means unknown). Treat it
as a hint and verify by scanning when the line is short enough to do so.

## Your task

For each line, write the correct fully vowelled line (`gold`).

Rules:
1. **Keep the exact letters.** Do not add, delete, respell or reorder any letter, space,
   asterisk or line break. Only marks (fatha, damma, kasra, sukun, shadda, tanween) may
   change. Stripping the marks from `gold` must give exactly `raw`.
2. Base each decision on, in order: i'rab (the grammatical case and mood that the
   sentence requires), lexical sense (the word that the context requires, including
   verb voice and root), meter (the vowelling must scan, when the label or your scan
   supports a meter), rhyme (the rawi and its vowel stay consistent across the poem),
   and the conventions of pause (see below).
3. Prefer full vowelling: every consonant that carries a short vowel, tanween, sukun or
   shadda should be marked. Include shadda on sun letters after the article (`النَّاس`).
   Do not mark long-vowel letters (alif after fatha, waw after damma, ya after kasra),
   the silent lam of the article, or the hamzat-wasl alif.
4. Poetic conventions: a line-final letter in a rhyming poem may be a pausal sukun, or a
   long vowel produced by ishba' (`قَصِيدَتِي`), or a pausal `هْ`; keep the reading the
   source and rhyme support. Connecting vowels count: `عَنِ الْ`, `مِنَ الْ`. Metrical
   `وَهْوَ`, `فَهْيَ`, `لَهْوَ` are legitimate when the meter needs them. Possessive ya
   at a line end (`مَوْتِي`, `ثِيَابِي`) takes kasra then a long ya, never shadda or tanween.
5. When the correct reading depends on an edition, variant transmission or a line you
   cannot read confidently, do not guess: answer `uncertain` and say why in `note`.

## Output format (strict)

Output **only** JSONL: one JSON object per line, one object per poem line, no prose, no
code fences, no trailing commas. Schema:

```
{"id": 85688, "line": 3, "gold": "...", "verdict": "ok", "changes": [],
 "meter_scans": "yes", "note": ""}
```

- `id`: poem id (number). `line`: the 0-based line index shown in the packet.
- `gold`: the full corrected line (same letters as `raw`; if `verdict` is `uncertain`, give
  your best reading).
- `verdict`: `ok` if the `vote` line is correct as it stands (then `gold` equals it
  and `changes` is `[]`); `fixed` if you changed it; `uncertain` as in rule 5.
- `changes`: for `fixed`, one entry per changed word:
  `{"from": "<word in vote>", "to": "<word in gold>", "reason": "<short: i'rab / lexical / meter / rhyme / pause / typo in source>"}`.
- `meter_scans`: `yes` if your `gold` scans in the meter (label or the one you
  identified), `no` if it does not scan, `unknown` if you could not tell or the poem is
  free verse or `غير مصنف`.
- `note`: at most one short sentence; empty string if nothing to say.

Every line of every poem in the packet gets exactly one object, in packet order. Validate
your JSON before answering.
"""


def fmt_vote(text, disputed):
    words = text.split()
    for d in disputed:
        i = d["word_index"]
        if i < len(words):
            words[i] = "[[" + words[i] + "]]"
    return " ".join(words)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="/private/tmp/pba-tashkeel-vote")
    a = ap.parse_args()
    d = Path(a.dir)
    out = d / "review"
    out.mkdir(parents=True, exist_ok=True)
    export = {}
    for l in open(d / "export.jsonl", encoding="utf-8"):
        r = json.loads(l)
        export[r["id"]] = r
    vote = {}
    for l in open(d / "vote.jsonl", encoding="utf-8"):
        r = json.loads(l)
        vote[r["id"]] = r
    ins = (d / "lines.txt").read_text(encoding="utf-8").split("\n")[:-1]
    catt = (d / "catt_eo.out").read_text(encoding="utf-8").split("\n")[:-1]
    v3 = (d / "v3.out").read_text(encoding="utf-8").split("\n")[:-1]
    eng = {k: (c, v) for k, c, v in zip(ins, catt, v3)}

    manifest = []
    seen = set()
    for tag, fname in SETS:
        m = json.load(open(FROZEN / fname, encoding="utf-8"))
        ids = [s["id"] for s in m["sample"]]  # ids only; no annotations or answers
        assert len(ids) == 60 and not (set(ids) & seen), (fname, len(ids))
        seen |= set(ids)
        for k in range(6):
            chunk = ids[k * 10 : (k + 1) * 10]
            name = f"{tag}-{k + 1:02d}.md"
            parts = [f"# Packet {name} ({tag}, {len(chunk)} poems)\n", "Read review-instructions.md first. Lines are 0-based.\n"]
            for pid in chunk:
                row = export[pid]
                vrec = vote[pid]
                parts.append(f"\n## Poem {pid}\n")
                parts.append(f"- title: {row['title']}\n- poet: {row['poet']}\n- era: {row['era']}\n")
                parts.append(f"- meter (as labelled; label may be wrong; غير مصنف = unknown): {row['meter'] or 'غير مصنف'}\n- rhyme: {row['rhyme']}\n")
                src_lines = tc.split_lines(row["content"])
                vote_lines = tc.split_lines(vrec["text"])
                assert len(src_lines) == len(vote_lines)
                by_line = {}
                for dd in vrec["disputed"]:
                    by_line.setdefault(dd["line"], []).append(dd)
                for i, (s, vt) in enumerate(zip(src_lines, vote_lines)):
                    stripped = bk.strip_marks(s)
                    c, v = eng.get(stripped, (None, None))
                    parts.append(f"\n### line {i}\n")
                    parts.append(f"raw:    {stripped}\nsource: {s}\ncatt:   {c if c and c != stripped else '(engine failed)'}\nv3:     {v if v and v != stripped else '(engine failed)'}\nvote:   {fmt_vote(vt, by_line.get(i, []))}\n")
                manifest.append({"packet": name, "tag": tag, "id": pid, "lines": len(src_lines), "disputed_words": len(vrec["disputed"])})
            (out / name).write_text("".join(parts), encoding="utf-8")
    (out / "review-instructions.md").write_text(INSTRUCTIONS, encoding="utf-8")
    json.dump(manifest, open(out / "manifest.json", "w"), ensure_ascii=False, indent=1)
    print(len(manifest), "poems,", sum(m["lines"] for m in manifest), "lines,", sum(m["disputed_words"] for m in manifest), "disputed words")


if __name__ == "__main__":
    main()
