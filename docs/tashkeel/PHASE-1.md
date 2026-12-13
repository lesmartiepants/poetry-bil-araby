# Served-corpus audit

The read-only snapshot taken on 2026-12-09 contained 4,734 poems. The export uses the server’s recitation population, which counts asterisk-delimited segments for eligibility. Candidate lines follow the reader’s split on asterisks and newlines.

| Result                                         | Poems |
| ---------------------------------------------- | ----: |
| Served                                         | 4,734 |
| Eligible for candidate review                  | 4,593 |
| Candidate lines changed                        | 1,524 |
| Candidate lines unchanged                      | 3,069 |
| Withheld for source or candidate lint findings |   113 |
| Withheld for a line or skeleton mismatch       |    28 |

The linter reported zero findings in the eligible output. Withheld poems are still open and appear in the exception report. The source-to-served comparison counted 116,023 additions on originally bare letters, 14,948 replacements of source marks, and 7,503 missing source marks. It also flagged 66 possible connected half-lines. A split may be intentional, as in poem 5499.

The top 20 changes by character positions, with ties ordered by poem ID, were 23027, 44743, 56885, 64550, 56536, 68848, 75058, 49053, 26523, 57324, 79382, 43012, 46373, 2836, 42917, 56643, 65154, 25290, 43275, and 48985. The generated report contains the per-poem diffs and change-size distribution.

## Repeat the offline checks

```sh
node --env-file=/path/to/.env scripts/export-tashkeel-snapshot.mjs > served.jsonl
python3 scripts/tashkeel-merge.py served.jsonl --output merged.jsonl --report report.json
python3 scripts/tashkeel-lint.py merged.jsonl
python3 -m unittest discover -s scripts/tests
```

See [the 5499 review](5499-REVIEW.md) for the editorial candidate and independent model judgments. [Poem 45678’s English pairing](TRANSLATION-45678.md) is a separate cached translation issue. Production text, audio, and translation remain unchanged.

## First-pass language review

```sh
node scripts/prepare-tashkeel-review.mjs served.jsonl merged.jsonl requests.jsonl review-manifest.json
node scripts/summarize-tashkeel-review.mjs review-manifest.json merged.jsonl responses.jsonl review-report.json
```

The first batch covers 1,524 changed candidates plus 150 unchanged candidates sampled across 47 populated strata. Review requests are bound to the candidate lines and prompt version. The summary treats missing responses, invalid responses, and adjudication as distinct outcomes. Suggested edits still require independent agreement and source-mark and lint checks.

The repeatable sound and reader tools stage files locally. The staging runner requires explicit IDs and candidate text and preserves manual overrides. `scripts/align-staged-tashkeel.mjs` verifies the file hash before running the local aligner and requires complete cues. The human review selector builds a 24-item manifest; the loopback review runner serves the display items and keeps the blind scoring key server-side.

## First-pass result

All 1,674 responses matched the submitted candidates and contained a complete structured verdict. The model marked 60 poems clean on all lines (55 of 1,524 changed and 5 of 150 sampled unchanged). The 3.6% result excludes 1,170 optional vocalization suggestions on otherwise clean lines. It falls short of the 95% gate. These are first-judge findings, not independently established error rates.

The edit screen found 4,501 proposed line edits eligible for a second judge. It rejected 2,319 because they would change a mark in the source, and 346 because they would change a letter or layout. Another 1,076 were reported as possible source issues and 115 have no concrete edit. None were applied. There are 1,313 blinded second-judge requests ready. The API returned HTTP 429 on both direct requests and a small follow-up batch upload, so independent corpus adjudication and further audio generation are pending.

```sh
python3 scripts/screen-tashkeel-edits.py served.jsonl review-report.json screened-edits.jsonl
node scripts/prepare-tashkeel-adjudication.mjs merged.jsonl screened-edits.jsonl judge-2-requests.jsonl judge-2-manifest.json
```
