# Reviewer instructions: Arabic poem vowelling (tashkeel)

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
