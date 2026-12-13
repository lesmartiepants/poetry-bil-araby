# Two-engine vote candidate (catt_eo + tashkeel_v3)

Offline only; no paid calls and no production writes. Code: `scripts/tashkeel-vote.py` (tests: `scripts/tests/test_tashkeel_vote.py`, 24 passing), review packets: `scripts/tashkeel-review-packets.py`. Big outputs are in `/private/tmp/pba-tashkeel-vote/` (`export.jsonl`, `lines.txt`, `catt_eo.out`, `v3.out`, `vote.jsonl`, `stats.json`, `lint.jsonl`, `score.json`, `review/`). Mishkal is dropped. The human source (`content`) is only a tie-breaker and the final-letter authority.

## Inputs

Read-only export of current production on 2026-12-13 (`BEGIN READ ONLY`): 8,978 poems, of which 4,734 are served (`SERVED_SQL` logic). 274,510 lines (267,094 distinct stripped lines) were run through both engines with the bake-off adapters, zero adapter errors. 74 line-outputs (of 534,188) came back unusable (adapter echo or changed letters) and that engine is treated as absent for the line.

## Rules (per letter, bake-off canonicalisation)

| case                                    | take                                                     | `conf`            |
| --------------------------------------- | -------------------------------------------------------- | ----------------- |
| catt == v3                              | that mark                                                | `agree`           |
| differ, source equals one               | that one                                                 | `source-tiebreak` |
| differ, source bare or matches neither  | catt (v3 if catt unavailable), word listed in `disputed` | `disputed`        |
| both engines bare, source marked        | the source                                               | `source-only`     |
| bare `عن`/`من` before `ال`, source bare | kasra / fatha                                            | `rule`            |

Overrides: a marked line-final letter keeps the source (143,655 letters); a source sukun on the ha of وهو/وهي/فهو/فهي is kept (976); a source mark on عن/من before al- is kept unless it is sukun (6,913). An engine's bare answer never deletes a source mark. Letters, spaces, asterisks and line breaks are untouched (checked per poem; 0 failures). Source marks are kept character-for-character wherever the decision equals the source; changed letters are written shadda-first, as in production. Sun-letter shadda after the article is kept from the source, or added when both engines have it. A shadda written on the alef (إلاّ) moves to the consonant when the engines marked it.

## Stats (`stats.json`)

Share of letters that anyone marked, by class:

|          | poems | agree | source-tiebreak | disputed | source-only | rule  | poems with 0 disputed |
| -------- | ----- | ----- | --------------- | -------- | ----------- | ----- | --------------------- |
| served   | 4,734 | 85.5% | 10.8%           | 3.1%     | 0.5%        | 0.02% | 526                   |
| unserved | 4,244 | 84.8% | 8.9%            | 5.6%     | 0.6%        | 0.07% | 269                   |

178,438 disputed words in all. Poems differing from production: 4,727 of 4,734 served (production is mostly Mishkal-filled, so nearly every poem gains marks).

Lint (`tashkeel_common.lint_line`, all hits in `lint.jsonl` with the letter's conf): vote 198 `long_vowel_shadda_or_tanween` (source 76), 159 `unattached_mark` (162), 118 `medial_alef_mark` (266), 62 `stacked_marks` (158), 7 `function_word_shadda` (11), 1 `possessive_ending` (0). Hits sitting on agreed letters: 24 stacked_marks, 4 long_vowel, 1 function_word_shadda; most others are inherited source quirks. The long-vowel increase is the one the vote adds (131 on disputed letters).

## Score on bake-off `ingold` (3,053 lines; noisy source as gold; orientation only)

|                                                   | DER   | DER noCE | WER   | line-final acc |
| ------------------------------------------------- | ----- | -------- | ----- | -------------- |
| catt_eo alone                                     | 11.82 | 8.73     | 28.4  | 60.7           |
| tashkeel_v3 alone                                 | 13.09 | 11.34    | 29.4  | 68.1           |
| vote, source = the gold itself (leaky)            | 5.13  | 4.56     | 12.9  | 99.95          |
| catt_eo overlay, 50% source marks, hidden letters | 11.74 | 8.47     | 18.89 | 59.0           |
| vote, 50% source marks, hidden letters            | 11.57 | 8.47     | 18.57 | 59.0           |

The leaky row measures only how often the source is present, not quality. The fair row (hidden letters only) improves on catt_eo by 0.2 points DER and 0.3 points WER: the second engine adds little as a voter. Its value is the dispute flag, not accuracy. Because the gold is noisy (BAKEOFF.md, Gold noise), none of this is ground truth; the Claude review of the 120 benchmark poems is meant to produce a better key.

## 10 seeded disputed examples (seed 7; id, line, word index; vote takes catt)

| id/line/w  | source    | catt         | v3           |
| ---------- | --------- | ------------ | ------------ |
| 52403/72/1 | لَحظُ     | لَحْظُ       | لِحَظِّ      |
| 27383/25/3 | بِبَأسِهِ | بِبَأْسِهِ   | بِبَأسِهِ    |
| 61322/8/2  | عِرضي     | عَرْضِي      | عِرَضِي      |
| 88030/6/2  | الْعَلِي  | الْعَلِيُّ   | الْعَلِيَّ   |
| 13165/20/4 | ومهجهج    | وَمُهَجْهَجْ | وَمُهَجْهِجِ |
| 20657/10/0 | ومالى     | وَمَالَى     | وَمَالِى     |
| 77797/17/2 | قَد       | قَدْ         | قَدِ         |
| 24881/76/4 | أَجلَلنَ  | أُجَلِّلْنَ  | أجْلَلْنَ    |
| 58563/48/4 | أنَّني    | أَنْنِي      | أنَّنِي      |
| 81612/55/3 | غَبينا    | غَبَيْنَا    | غَبِينًا     |

Visible patterns: catt drops shadda (58563) or picks a pausal sukun where the source has the case vowel; v3 adds case vowels the source lacks; archaic or dialectal words split the engines.

## Review packets

`/private/tmp/pba-tashkeel-vote/review/`: `dev-01..06.md` (the 60 sample poems of `benchmark-frozen.json`), `eval-01..06.md` (the 60 of `benchmark-next-frozen.json`), 10 poems each (1,433 lines, 761 disputed words), plus `review-instructions.md` and `manifest.json`. Only `sample[*].id` was read from the frozen manifests. Each line shows raw, source, catt, v3 and vote with disputed words as `[[word]]`. Reviewers answer in JSONL (`id, line, gold, verdict, changes, meter_scans, note`); the format and rules are in the instructions file.

## Judgment calls

- `dev` is the first frozen sample and `eval` the newer sealed one (HANDOFF calls it sealed).
- "Source" is `content` (original human vowelling), not `diacritized_content`; `changed_vs_production` compares with `COALESCE(diacritized_content, content)`.
- Where the engines agree, they beat a conflicting source mark (per spec), except on the line-final letter and the listed overrides. BAKEOFF.md measured 5.4 to 6.3 per 100 marked letters where two engines agree against the source (gold noise), so review should look at `agree` as well.
- An engine's bare output counts as a different answer when the other engine marks the letter, and the letter is flagged; this inflates disputes slightly on long-vowel carriers.
