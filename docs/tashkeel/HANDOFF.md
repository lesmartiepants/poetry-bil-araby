# Tashkeel correction: handoff and plan (started 2026-12-09)

Read this first. Work in the worktree `.claude/worktrees/tashkeel` (branch `feat/tashkeel-source-first`). Keep the draft PR's checklist up to date as the living status.

## Why

- **The bug:** the user heard poem **5499** recite oddly. The recording and the reader both use `poems.diacritized_content`, served as `COALESCE(diacritized_content, content)` (see `poemContentExpr` in `server.js`). In 5499 that text is wrong where the original `content` was right:

| Original `content`                        | `diacritized_content` (what is recited) |
| ----------------------------------------- | --------------------------------------- |
| مَوتي / ثيابي / ناري (the rhyme ending -ī) | مَوْتُيٌّ / ثِيَابُيٌّ / نَارَيٌّ                     |
| تَحتَ                                       | تَحُتَّ                                     |
| فَوقَها                                     | فَوَّقَهَا                                   |
| مَكاناً                                     | مَكَاِنَا                                   |
| البنَينِ                                    | الْبُنَّيْنِ                                  |

- **The source text has defects too:** line 7 has a stray letter (`حَوَمةش` should be حَوْمَةِ), and the word الموت is split across the line break (`ال` / `مَوتِ`).

## Where the vowelled text came from (investigated 2026-12-09)

- **Engine:** **Mishkal**, rule-based, no LLM. Our fork is `lesmartiepants/mishkal`, branch `fix/tashkeel-bugs`, the submodule at `poetry_quality_and_curation/tashkeel-fixer-for-recitation` (added in 6c6280d; 5 bug fixes, upstream PR #74).
- **Run:** in March 2026, by `scripts/batch-diacritize.py`, about 83k poems. It calls `TashkeelClass().tashkeel(araby.strip_tashkeel(content))`, so **it strips the source's own, mostly human, marks and re-vocalizes from scratch.** That is the root cause.
- **Post-processing:** `scripts/postprocess-tashkeel.py` applies 8 regex rules. Rule 5 handles possessive vs nisba ya, and rule 4 shadda on function words.
- **Other scripts:** `upload-diacritized.py`, `audit-tashkeel.py`, `tashkeel-pipeline.py` and `generate-tashkeel-report.py`.
- **Migrations:** `supabase/migrations/20260306000000_add_diacritics_column.sql` adds the column; `…000001_add_raw_content_remove_long.sql` adds `raw_content`.
- **Known errors,** from `docs/tashkeel-report.html` (204-poem review):
  - the possessive ي wrongly gets nisba shadda in **55%** of poems (قلبي → قلبيّ);
  - spurious shadda on على, لم and قد;
  - line endings are unmarked in 85% of poems.
- **Exception:** Diwan-imported poems (`prepare_diwan_import.py`) carry `diacritized_content = content`, so they are probably fine.

## Measured on production (2026-12-09, read-only)

- **Served poems:** 4,734 (`quality_score >= 75`, ≤ 24 lines by `splitLines`), all ≤ 171 s of audio. 4,727 have a Mishkal text.
- **Same letters:** the letter skeleton (letters without marks) of `content` and `diacritized_content` is identical in all but 7 poems, so the two can be aligned character by character.
- **Source already vowelled:** 3,904 served poems carry vowel marks on more than 50% of letters in `content`.
- **Disagreement where both versions mark the same letter:** median 0%, p90 4.9%. 745 poems disagree on more than 5% of letters, 219 on more than 10%, and 116 on more than 20%.
- **That measure undercounts:** it misses Mishkal's _additions_ on letters the source left unmarked. 5499 scores only 3% but is clearly broken.
- **Naive regex counts are unreliable:** shadda with tanween is valid (عَدُوٌّ, حَيٌّ), and so is the nisba ending ـِيٌّ. Rules must be context-aware: possessive vs nisba, rhyme position.

## Production state you inherit

- **Recordings:** every served poem has Orus and Sulafat recordings (`poem_audio`, bucket `recitations`), made from the current, partly wrong, `diacritized_content`. They have `fc-quran-int8-v1` word cues tied to `textHash(lines)`.
- **Pipelines to reuse:**
  - `scripts/pregenerate-recitations.mjs`: `--set served`, multi-batch, `--shard`, `--responses`, and replacement rules (#866).
  - `scripts/backfill-word-alignment.mjs`: local FastConformer, with `FETCH_ALIGNER_MODEL=1 node scripts/fetch-aligner-model.mjs`.
  - The review server and ship-page tooling are on branch `claude/voice-round6` (`voice-optimization/optimizer/`).
- **Hand-picked recordings:** 85954 (_To My Mother_) uses `manual-override` rows (Iapetus in the Orus slot). If its text changes, ask the user rather than overwriting.
- **Background:** `docs/voice/` (PR #869) has the voice decisions and alignment design.

## Goal

Every served poem's tashkeel is **grammatically, sonically and poetically** correct (i'rab, meter, rhyme). Prove it with automated checks, an LLM review and the user's own targeted and random checks. **Re-record in Orus and Sulafat every poem whose text changes.**

## Approach

Don't re-vocalize from scratch. Keep the human source marks, let Mishkal fill only the gaps under hard rules, then verify three ways before writing anything.

## Plan (tick in the draft PR as you go)

### Phase 1: Build the corrected text (no production writes)

1. **`scripts/tashkeel-merge.py`,** per poem, character-aligned on the shared skeleton:
   - **Source marks always win.** Mishkal fills only letters the source left unmarked.
   - **Where Mishkal fills,** apply hard rules:
     - no shadda or tanween on a possessive or rhyme-final ي/و/ا, or on a bare long vowel;
     - no shadda on function words (على, لم, قد, من, عن, في, …);
     - no vowel on a bare mid-word alef;
     - no stacked short vowels.
   - **Rhyme (qāfiya) consistency:** find the rawī vowel from the source's marked line endings, by majority, and make every line ending agree. Leave the ending bare where a pause silences it.
   - **Output:** `merged.jsonl` (`{id, lines, changed_chars, rule_hits}`) plus a diff report.
2. **`scripts/tashkeel-lint.py`:** the impossible-pattern linter. It must report 0 on the merged output. Unit tests seed the known bad cases: the 5499 lines, and possessive vs nisba pairs.
3. **Source-text anomalies:** flag, don't auto-fix, stray letters that make non-words (`حَوَمةش`) and words split across line breaks. Produce a short list; fixes are applied only after the user approves each one.
4. **Measure:** how many poems change, the size distribution of the changes, and the top 20 most-changed poems.

### Phase 2: Verify the text

5. **LLM review** (Gemini 3.x Pro, structured JSON per line: i'rab, meter/bahr, rhyme, a suggested fix):
   - **Coverage:** all changed poems, plus a **stratified random 150** unchanged ones (by era, source-vowelled or not, and length).
   - **Auto-apply rule:** a fix is applied only if it keeps the skeleton, passes the linter, and **a second independent judge call agrees**. Everything else is logged for review.
   - **Cost control:** use the Batch API where possible, and cache by text hash.
   - **Gate:** at least 95% of the sampled poems clean at the line level.
6. **Sound check:** recite 20 poems from the merged text (Orus, the production recipe) and run diacritized STT on them. Compare line-final vowels and i'rab with the text, old against new.

### Phase 3: The user's review (decision gate)

7. **Ship-format review page:** keyboard M/N, sticky Arabic and English, auto-save through the review server.
   - **Targeted (12):** 5499, the 6 most-changed poems, 3 with rhyme-consistency changes, and 2 flagged for source typos.
   - **Random (12):** seeded and blind, from the changed and unchanged served poems.
   - **Each item shows** the old and new text with the changes highlighted, plus the step-6 audio where it exists.
   - **Pass bar:** new is better or equal on 11 of 12 random and 12 of 12 targeted. A failure leads to a rule fix, then that category re-runs.

### Phase 4: Write the text (production write; ask the user for a go after Phase 3)

8. **Back up and update:**
   - Back up `diacritized_content` for every changed poem, to `archive.diacritized_content_20261209` or JSON.
   - UPDATE only the changed rows through `PROD_DATABASE_URL` (a transaction pooler, so no bare `SET`), one transaction per batch.
   - Re-read the rows and run the linter on the DB values: 0 hits.

### Phase 5: Re-record the changed poems (approved together with Phase 4)

9. **Re-record:** `pregenerate-recitations.mjs` with a new `--ids-file changed.txt --replace`. Orus is 2 takes, keep the shorter; Sulafat is 1. Keep the `manual-override` rows.
   - **Cost:** about $1.35 per 100 poems at batch prices (all 4,734 cost about $63.50 on 8 Dec).
10. **Word cues:** run `backfill-word-alignment.mjs` locally. The text hash changes, so make sure the backfill treats a hash mismatch as needing re-alignment.
11. **Verify:**
    - every changed poem has both voices, with `created_at` after the text update;
    - the cues match the new `textHash`, with 0 null words;
    - 5 random files are m4a with quiet ends;
    - 3 API spot checks return `wordStarts`.
12. **The user's phone listen:** 5499 plus 4 random changed poems, both voices.

## How to work

- **Agents:** Sonnet agents in worktrees do the work. The main session checks their numbers and their prompt and request bodies.
- **Draft PR:** the plan lives as a checklist in the PR body.
- **Merging:** merge on green CI. The mock-journey failures already on main (2.2–2.3, 3.4, 6.3–6.6) may be bypassed, as the user approved.
- **Credentials:** `set -a; . /Users/siraj/github/poetry-bil-araby/.env; set +a`, and NEVER print keys. Production is read-only until Phase 4 is approved.
- **Render:** the Render connector works for env vars, but the `.env` `RENDER_API_KEY` is read-only.
- **The main checkout:** `/Users/siraj/github/poetry-bil-araby` is on a stale `main`, 232 commits behind, with someone else's uncommitted work. **Do not touch it.**

## Other open items (not this task)

- **The user:** delete the Render worker `poetry-bil-araby-alignment` (`srv-dc6isuc9v7es73e22c60`) and the API env vars `RECITATION_ALIGNER_URL` and `RECITATION_ALIGNER_TOKEN`. Then verify a fresh recitation still gets word cues.
- **Poem 83956:** 7 of 92 null word cues from 30 Nov. The client fills them in; re-align it if exact timings are wanted.
- **PR #869** (docs/voice) needs merging.
