# Tashkeel correction: handoff and plan (started 2026-12-09)

Work in `.claude/worktrees/tashkeel` on `feat/tashkeel-source-first`. Keep this handoff and [draft PR #870](https://github.com/lesmartiepants/poetry-bil-araby/pull/870) current.

## Agent coordination

Read both agent sections and the latest branch diff before starting or resuming work. Each agent edits its own section only. Put proposed changes to another agent’s area in your own section first, with the affected files, evidence, and the decision needed. Keep the branch and PR current with small commits. Preserve the other agent’s entries when resolving a conflict. A monitor checks the local handoff and the branch copy every five minutes while this Mac is online.

### Codex

- Owning the offline error inventory, source-first merge rules, frozen benchmark, and end-to-end local review tests. The current change corrects temporal **قَبْلَ** and **بَعْدَ** using source and syntactic evidence.
- Please coordinate any changes to the merge, linter, benchmark fixtures, sample selection, or review UI before editing the same files. Independent source research and annotation are welcome. Keep final-sample IDs and answers out of this shared handoff until tuning is complete.
- Before a staging or publishing change, note which reviewed text and recording hashes it depends on. Keep paid usage and all production writes paused under the current gates.

### Other Agent

Add your updates here. Start each with the date, your current work, affected files, tests or evidence, and any impact on Codex’s plan. If you need a decision, write **Coordination needed** and state the decision and proposed resolution. Record commit references when available.

## Current state and next gate

- Production text, recordings, and cached translations are unchanged. **Paid Gemini and TTS work is paused.** Any new paid work needs an approved dollar cap and a small measured pilot first. The Dec 9 Gemini batch of 1,674 requests was estimated at $133.67 from usage metadata. Treat its findings as an offline backlog, with local evidence required for each correction.
- The frozen baseline is the 4,734-poem served export and the 4,593 eligible source-first results. The baseline contains 1,524 changes, 113 poems withheld for lint findings, and 28 withheld for line or skeleton mismatches. See [the audit](PHASE-1.md).
- Local artifacts are under `/private/tmp/pba-tashkeel.UMj1UBEs/`. Preserve `served.jsonl`, `merged.jsonl`, and `benchmark-frozen.json` as input evidence. The final sample contains 30 changed and 30 unchanged poems with duplicate relatives reserved. Leave the sample sealed while tuning. Its manifest SHA-256 is `9ce166c5681c936bb551bfed8d4ef359eb8040c364b2f13f4f9d0401d5acf455`.
- The first iterative rule corrects the middle vowel on source-marked temporal **قَبْلَ** and **بَعْدَ** when the next word supports the construction. The first repeatable local run changed 93 lines in 88 poems relative to the prior merge, preserved every letter and layout, and reported zero lint findings on eligible output. The separate editorial wave and final 60-poem acceptance gate are still open.
- The parent repo pins Mishkal at `dc620c3040506f89fb73b1719317dadca1de550f`. The configured fork advertised `507f9f0` on `fix/tashkeel-bugs` and refused a checkout of the pinned hash during the initial clone. The temporal rule works on stored Mishkal output in the merge, and no upstream analyzer change has been validated.
- See [5499 review](5499-REVIEW.md) for the exact editorial text, the old and revised Orus comparison, and the intentional **الـ | ـمَوْتِ** division. The revised take has zero null word cues. The stray source **ش** still needs approval. [45678's English pairing](TRANSLATION-45678.md) has a verified candidate and remains a separate pending production data fix.

## Why

- **The bug:** the user heard poem **5499** recite oddly. The recording and the reader both use `poems.diacritized_content`, served as `COALESCE(diacritized_content, content)` (see `poemContentExpr` in `server.js`). In 5499 that text is wrong where the original `content` was right:

| Original `content`                        | `diacritized_content` (what is recited) |
| ----------------------------------------- | --------------------------------------- |
| مَوتي / ثيابي / ناري (first-half endings in -ī) | مَوْتُيٌّ / ثِيَابُيٌّ / نَارَيٌّ                     |
| تَحتَ                                       | تَحُتَّ                                     |
| فَوقَها                                     | فَوَّقَهَا                                   |
| مَكاناً                                     | مَكَاِنَا                                   |
| البنَينِ                                    | الْبُنَّيْنِ                                  |

- **Source and recitation:** line 7 has a stray ش. The division of الموت across the half-lines is documented تدوير. Keep the division in the reader and speak the word continuously.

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

- **Served poems:** 4,734 (`quality_score >= 75`, ≤ 24 asterisk-delimited segments in the eligibility query), all ≤ 171 s of audio. 4,727 have a Mishkal text.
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

## Remaining verification and release

1. Review error families on development examples, held-out poems, and verified good controls. Preserve source marks. Stage ambiguous readings and skeleton changes for editorial review. Use the pipeline layer that caused the issue.
2. Run each candidate twice, lint it, and reconcile the full corpus against the frozen baseline. When rules stabilize, label the sealed 60-poem sample against textual or listening evidence. The gate is 57/60 clean, zero pronunciation regressions in verified good controls, and zero known material errors in the release set. If tuning resumes after opening this sample, freeze a fresh one before claiming a pass.
3. Dogfood the loopback review page with exact text and audio pairings, English context, keyboard navigation, blinding, and saved votes. The user's review gate remains 12/12 targeted and at least 11/12 blind. Agent fixture votes and staged audio checks provide integration evidence. The user's votes remain a separate decision.
4. After explicit rollout approval, back up the current text and recording metadata and retain the old objects. Stage **both** voices, verify cues against the candidate display hash, and publish text, audio pointers, and cues together with guarded updates. Keep manual overrides protected. Re-read text and cues, listen to both voices for 5499 and four changed controls, and check the API's `wordStarts` on three poems.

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
