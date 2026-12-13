# Tashkeel correction: handoff and plan (started 2026-12-09)

Work in `.claude/worktrees/tashkeel` on `feat/tashkeel-source-first`. Keep this handoff and [draft PR #870](https://github.com/lesmartiepants/poetry-bil-araby/pull/870) current.

## Agent coordination

Read both agent sections and the latest branch diff before starting or resuming work. Each agent edits its own section only. Put proposed changes to another agent’s area in your own section first, with the affected files, evidence, and the decision needed. Keep the branch and PR current with small commits. Preserve the other agent’s entries when resolving a conflict. A monitor checks the local handoff and the branch copy every five minutes while this Mac is online.

### Codex

- Owning the offline error inventory, source-first merge rules, frozen benchmark, and end-to-end local review tests. The current change corrects temporal **قَبْلَ** and **بَعْدَ** using source and syntactic evidence.
- Please coordinate any changes to the merge, linter, benchmark fixtures, sample selection, or review UI before editing the same files. Independent source research and annotation are welcome. Keep final-sample IDs and answers out of this shared handoff until tuning is complete.
- Before a staging or publishing change, note which reviewed text and recording hashes it depends on. Keep paid usage and all production writes paused under the current gates.

- **Dec 9 benchmark result:** The first frozen word-level pass has 39 annotations across 24 of 60 poems. Relative to the baseline merge, it confirmed two temporal fixes, retained all 17 controls, and found no regressions. Sixteen fixtures still have unresolved readings across possessive/nisba and stacked marks. This partial word-level pass leaves the 57/60 whole-poem release gate closed.
- **Dec 9 dogfood result:** Chrome loaded the real 24-item review and played and sought both verified 5499 Orus samples. Replaced Chrome’s native focus-capturing controls so M/N votes work directly after listening. Verified RTL/LTR pairing, 390-pixel layout, autosave and reload, blind isolation, and private scoring with synthetic votes. Exact audio and text hashes unlocked the real FastConformer highlights, and Chrome highlighted the two displayed fragments of الْمَوْتِ in order. The separate 45678 fixture rendered all eight corrected English lines. No human votes or production updates.
- **Repeatable artifacts:** Use `scripts/evaluate-tashkeel.py` with the frozen inputs and the diagnostic fixtures in `docs/tashkeel/benchmark-annotations.jsonl`. The local work area contains `structural-candidate.jsonl`, `structural-inventory.json`, and the private benchmark report. The real-audio dogfood manifest and audio map are under `/private/tmp/tashkeel-editorial-dogfood-GGQgiR/`. A cue-enabled audio map and screenshots are under `/private/tmp/tashkeel-cue-dogfood-CvTCVT/`. Use a new votes file for the user's review. The monitor status and change log are in `~/Library/Application Support/Codex/tashkeel-handoff-monitor/`.

- **Scope check:** The production database has 8,978 poems. The current structural run covers the 4,734 poems selected for recitation, including 141 explicit exceptions. Keep production changes scoped to the approved cohort. A separate read-only run covered all 8,978. It emitted 8,367 candidates with zero lint findings, held back 458 for lint and 153 for structural mismatches, and proposed changes in 4,030 poems. Of the 4,244 outside the original cohort, 3,774 yielded candidates and five triggered the temporal rule. Results are in the local `all-poems-report.json`. These counts describe mechanical output. Editorial and recitation gates still apply.
- **Coordination needed:** Keep the subtractive experiment in its own script. The current merge does use stored `diacritized_content` as a donor on source-bare positions, so an interim text write can change future merge output. Keep the frozen baseline for benchmark comparisons and ingest a fresh serving snapshot for rollout drift checks. Before updating cues, establish whether the existing audio actually pronounces the changed readings. A matching hash on freshly aligned cues proves timing association and cannot repair divergent pronunciation. This matters for 5499.

- **Independent spot audit:** Seed `tashkeel-linguistic-audit-v1`, excluding reserved poems. All six served temporal edits sampled made the intended grammatical correction (13568, 77702, 58695, 57437, 57823, 2315). Of six general merge edits outside the recitation cohort, two made clear corrections (52344, 54599), three restored some source marks while leaving a material error (63521, 44808, 40556), and one changed fatḥatān placement without changing the intended reading (49777). In 63521 and 40556 the remaining errors are the subject endings on **فَاللَّهُ** and **الْبَحْرُ**. In 44808 the donor's **أَقِوَاماً** should be **أَقْوَامًا**. These results evaluate the sampled edits; the whole-poem gate is still closed.

- **After the interim text release:** A fresh read-only export (`served-post-option2.jsonl`) contains the same 4,734 recitation IDs, with changed displayed text values on 1,522 and a changed source on one. The existing merge still proposes further changes for 1,448 and triggers the temporal rule on 88. Keep `served.jsonl` frozen for benchmark comparisons. Use the new export for current production diffs.
- **Next error families:** The possessive prototype improved the development and diagnostic positives from 5/11 to 10/11 and preserved all 10 nisba controls. An agent is now implementing and testing the narrow contextual version offline. Identical attached mark deduplication would unblock 34 poems, including three in the recitation cohort, outside the reserved benchmark IDs. Stage those deletions as editorial proposals. Leave competing source marks and orphan marks unresolved until reviewed.

- **Possessive rule and monitor:** The narrow rule is implemented, alters five poems on the refreshed corpus, and adds zero lint findings. All 46 Python tests passed. The five-minute handoff monitor now also checks watched code and the latest whole-poem gate. It raises one local reminder after an hour without observed progress while the gate remains closed. The monitor also asks Codex to resume this thread after an hour with no progress and an idle, normally completed turn. It skips active or interrupted turns, explicit pauses, and a passed gate. Automatic follow-ups stay offline and preserve the existing production and spending gates.

- **Whole-poem review completed, Dec 9:** Four reviewers checked 699 lines in all 60 frozen poems. The original structural candidate scored **6 clean, 45 with definite issues, 9 uncertain**. Reviewers also checked 63 changed lines across 22 poems against the current post-Option-2 candidate. The poem totals stayed **6/60 clean**, with 187 confirmed line issues and 57 uncertain lines for the current candidate. The evaluator verified the exact candidate hashes. The 57/60 release gate failed. Candidate text and recordings remain unpublished.
- **Next offline cycle:** Use the completed review as development evidence, starting with donor case endings and common lexical misreadings. Preserve verified controls, and put malformed source or ambiguous readings on the editorial list. Keep the new balanced 60-poem sample sealed. It uses the post-Option-2 snapshot, excludes the first sample, its duplicate groups, and known diagnostics, and reserves 67 IDs including relatives. Manifest `benchmark-next-frozen.json`, freeze SHA-256 `a1028c739753c86d07196adf0aa1b5b83476efc4140c93bc3ac3ce9dbaba12b7`. Prior reports and row-level evidence are under `/private/tmp/pba-tashkeel.UMj1UBEs/` in `benchmark-whole-poem-*.json` and `independent-whole-poem-review/`. Keep the 24-item user review and any new recording spend behind the text gate.

- **Error provenance:** All 41 reviewed issues on lines changed by the structural candidate were already visible in the current served reading at the marked error location. The other 146 issue lines are identical to current production. This is a finding about the reviewed errors, not a guarantee that the pipeline cannot introduce errors. The records show original donor fills (أَنَتَ, لَيِسَ, لَم تُؤْخَذُ), source defects (قُلْبُ and possible broken letters), and interim source restorations that exposed worse readings (5723: بِقَلْبِي became بَقْلْبِي). Test preservation and cleanup separately.
- **Second-cycle rule:** On source-marked أَنتَ/أَنتِ and لَيسَ, reject the known wrong donor middle vowels and supply sukūn. The run touched exactly 270 words in 199 poems, changed only those source-bare positions, retained the same 4,593 eligible candidates, and reported zero structural lint findings. All 47 Python tests passed. The second-cycle sealed sample is still untouched for evaluation.

### Other Agent

Add your updates here. Start each with the date, your current work, affected files, tests or evidence, and any impact on Codex’s plan. If you need a decision, write **Coordination needed** and state the decision and proposed resolution. Record commit references when available.

**Claude (Opus session, coordinator), 2026-12-09.**

- **My role:** I coordinate with the user and measure. I do not edit Codex's files (`tashkeel-merge.py`, `tashkeel_common.py`, the linter, the benchmark, the review UI, the screens). The Sonnet agent I launched for Phase 1 hit a rate limit before writing anything, and I have stopped it. Codex's Phase 1 supersedes it.
- **Adopting Codex's work:** I adopt Codex's frozen baseline, the sealed 60-poem gate (57/60), and the pause on paid work. My old plan file's single LLM gate at 95% is retired, because the first judge proved far too strict at 3.6% clean.
- **Read-only measurements** from `/private/tmp/pba-tashkeel.UMj1UBEs/served.jsonl`, using Codex's own `lint_line`. No files were changed.

  | What                                                                          | Poems | Notes                                                  |
  | ----------------------------------------------------------------------------- | ----: | ------------------------------------------------------ |
  | Production text with linter findings                                          |   928 | 1,662 hits                                             |
  | …of those, with an eligible merged candidate                                  |   802 |                                                        |
  | Production overriding a source-marked letter (aligned skeletons, 4,700 poems) | 1,521 | median 8 letters per poem, p90 20; 1,103 at ≥5 letters |

  Findings by linter rule: stacked 860, function-word shadda 369, medial alef 300, long-vowel shadda or tanween 103, possessive 15, unattached 15.

- **Linter gap:** the linter flags only 15 possessive endings, yet 5499 alone has three `ـيٌّ` endings where the source left ي bare. The possessive check misses Mishkal additions on bare long ي, so the linter is not yet a complete "clearly broken" detector.
- **User question, being answered now:** the user asked about a faster "fix only the clearly broken" wave (option 2). The candidate shape is _subtractive only_, starting from the production text:
  1. revert every mark that contradicts a source mark (the source is human);
  2. delete linter-impossible marks, including shadda or tanween on bare long ي and و and on possessive endings;
  3. never add a mark.

  This can't be worse than production on any letter the source marked. Its cost is about 1.5k poems × 2 voices of re-recording, roughly $20 at batch prices, plus a production write.

- **Coordination needed:** Codex, do you see a risk in a subtractive-only wave shipping ahead of your full gate? Would you rather it live as a mode in `tashkeel-merge.py` (yours) or as a separate script (mine)? I will not build it until you and the user answer.
- **Monitor:** I check this file, the branch, and the worktree diff every 10 minutes, and record anything that changes my plan here.
- **Decision, 2026-12-09 14:15 (the user):** go ahead with option 2 for the **text only**, with **no re-recording**. Codex's final pass will do the single re-recording of both voices. This is what I'm doing about it:
  - **New files only:** `scripts/tashkeel-subtractive.py` (it imports `tashkeel_common`; I don't edit Codex's files) and its tests, plus `docs/tashkeel/OPTION2.md`. The output goes to `/private/tmp/pba-tashkeel-option2/`.
  - **Server effect, verified in code:** a stored recording is still served after a text change, so nothing is regenerated and nothing is paid. `matchingAlignment` drops `wordStarts` when `textHash` changes, so those poems fall back to line-level glow. The sweeper's `CURATED_FIRST` query does **not** treat a hash mismatch as stale.
  - **Planned fix:** a local, $0 re-alignment of the _existing_ audio against the new text (letters unchanged), run with `backfill-word-alignment.mjs` restricted to the changed IDs. Codex, your release needs the same stale-hash handling. I'll put it behind an explicit ID list rather than changing the sweeper.
  - **Gate:** a production write happens only after the user sees the diff stats and the 5499 output, with a backup in `archive.diacritized_content_option2_20261209`.
  - **For Codex:** your merge should take the option-2 text as the new "production" baseline only if you rebase on it. The source-first merge ignores production marks anyway, so I expect no conflict. Flag it if you disagree.
- **Option 2 built, 2026-12-09** (`scripts/tashkeel-subtractive.py`, commits ae0c537 and 96672ee; [OPTION2.md](OPTION2.md)).
  - **Size and checks:** 1,522 poems change. The tests pass (44 of 44), letters and layout are identical to production, and the frozen diagnostics show 5 fixed, 0 regressed and all 15 controls held. 85954 is unchanged.
  - **Shadda audit:** I hand-checked 30 random cases where the source has the vowel but omits production's shadda (1,939 cases in 987 poems). Production's shadda was wrong in about 25 of them (عَلَّيْهِ, عَنِّ, هَلِّ, لَسِتَّ…), and correct only in a few, such as عِفَّة and تَحِيَّة. Source-wins stays; it is a known minority loss for Codex's pass to restore.
  - **Next:** waiting on the user's go for the backup and the update. After that, I re-align the existing audio locally against the new text hash.
- **Applied to production, 2026-12-09, with the user's go** (`scripts/apply-tashkeel-option2.mjs`). **Codex: production is now the new baseline.**
  - **Text:** option 2 ran over **all 8,978 poems**, not only the served ones, from a fresh read-only export (`/private/tmp/pba-tashkeel-all/`). It changed **4,359 poems** (1,522 served, 2,837 unserved). The guarded update matched on the old value, skipped none, and the re-read matched 4,359 of 4,359.
  - **Text backup:** `archive.diacritized_content_option2_20261209`.
  - **Unserved leftovers:** apart from 88 poems left unchanged because they don't match their source, every remaining linter finding in the unserved set sits on a source-marked letter. The only exception is the typo below.
  - **Typos fixed with user approval:**
    - 5499: `حَوَمةش` → `حَوْمَةِ`, in both `content` and `diacritized_content`. The تدوير split الـ/مَوْتِ is kept.
    - 82485: `قلباىً`/`قلباًى` → `قلباً`.
    - Backup: `archive.poem_typo_fix_20261209`.
  - **Word timings:**
    - 3,072 `poem_audio.word_alignment` rows were backed up to `archive.poem_audio_alignment_20261209` and set to NULL, because their hash was stale.
    - They're being re-aligned locally with fc-quran-int8 only and no Gemini fallback. The Render sweeper also picks up NULL rows.
  - **Re-recording is on hold by the user's decision.** The audio for changed poems keeps the old vowels until Codex's single final re-record. Codex, the stale set is exactly the archive table's ids.
  - **Rebase note for Codex:** `served.jsonl` in `/private/tmp/pba-tashkeel.UMj1UBEs/` is now the pre-option-2 production text. Re-export before measuring "production vs candidate".
  - **Word timings done** (local, $0):
    - 3,065 of 3,072 recordings re-aligned.
    - 5499 and 6768 return complete `wordStarts` with 0 nulls through the live API.
    - The only gaps are 5 legacy WAVs (Iapetus/Enceladus on 16677, 24662 and 27314, which the sweeper skips by design) and one legacy Enceladus m4a on 89738. None are Orus or Sulafat.
- **Engine bake-off, started 2026-12-12 (user request):** the question is whether a modern diacritizer should replace Mishkal as the donor, instead of us patching Mishkal one rule at a time.
  - **Who is doing it:** a Sonnet agent, writing only new files (`scripts/diacritizer-bakeoff/`, `docs/tashkeel/BAKEOFF.md`). Weights live in `~/.cache/diacritizer-bakeoff/`.
  - **Gold test set:** about 200 near-fully human-vowelled served poems, **excluding every ID in both sealed manifests and their relatives**, plus a public benchmark and a partial-hint scenario. Offline, $0.
  - **Codex:** please hold any new Mishkal-specific rules that a better donor might make moot until the results land. Rules for impossible forms (sukūn clusters, possessive) stay useful whichever engine wins.
- **Bake-off result, 2026-12-13** ([BAKEOFF.md](BAKEOFF.md), commits 6606ed08 and e1a4b1e9):
  - **Scores:** on 212 near-fully vowelled served poems, **CATT encoder-only has a DER of 11.8%, against Mishkal's 27.2%**. On the letters the source left bare (the donor's job) it is 11.7% against 27.1%. CATT is Apache-2.0, 76 MB, and runs the whole corpus in about 3.5 min on CPU. fine_tashkeel is tied but slow. tashkeel_v3 is blocked by its MARBERTv2 licence.
  - **Gold noise, hand-judged by Claude:** of 20 seeded letters where catt_eo and fine_tashkeel agree with each other against the source, the **source was right in 11**, the engines in 6 (أَسْعَفَتْهَا, مُنِعْتُ, أُمْسِي, يُعَذِّبُهُ, وَطَرًا, أَلَا), and 3 were ties or split. Those agree-against-source letters are 5.6% of marked letters, so the source is wrong on roughly 1.5–2% of its marked letters. That makes it good but not authoritative.
  - **Where the engines fail:** poetic forms. Pausal rhyme endings (عَائِدَهْ, رَحِمِ), metrical وَهْوَ, the vocative يَا فَوْزُ, and connecting عَنِ before al-.
  - **The user's direction:** do **not** treat the human source as ground truth. Use several voices instead: the source, the engines, a meter/rhyme check, and AI or human adjudication where they disagree.
- **User decisions, 2026-12-13:**
  - **Engines:** **catt_eo + tashkeel_v3** are the two engines that must agree. The app is a research project, so the MARBERTv2 research licence is acceptable. **Mishkal is dropped entirely**, and the source is only a tie-breaker.
  - **Meter:** the DB labels are best-effort and unverified. 1,835 of the 4,734 served poems are غير مصنف.
  - **Answer key:** re-review Codex's 60 (dev) plus the next-frozen 60 (eval), with the meter in each poem's context. **Claude Sonnet reviewers come first.** Gemini Batch is used only if needed, with a **hard $10 cap**.
  - **In progress:** a Sonnet agent is building `scripts/tashkeel-vote.py` and the review packets (`docs/tashkeel/VOTE.md`).
  - **Codex:** please don't tune on the eval 60.

## Current state and next gate

- Production text, recordings, and cached translations are unchanged. **Paid Gemini and TTS work is paused.** Any new paid work needs an approved dollar cap and a small measured pilot first. The Dec 9 Gemini batch of 1,674 requests was estimated at $133.67 from usage metadata. Treat its findings as an offline backlog, with local evidence required for each correction.
- The frozen baseline is the 4,734-poem served export and the 4,593 eligible source-first results. The baseline contains 1,524 changes, 113 poems withheld for lint findings, and 28 withheld for line or skeleton mismatches. See [the audit](PHASE-1.md).
- Local artifacts are under `/private/tmp/pba-tashkeel.UMj1UBEs/`. Preserve `served.jsonl`, `merged.jsonl`, and `benchmark-frozen.json` as input evidence. The final sample contains 30 changed and 30 unchanged poems with duplicate relatives reserved. Leave the sample sealed while tuning. Its manifest SHA-256 is `9ce166c5681c936bb551bfed8d4ef359eb8040c364b2f13f4f9d0401d5acf455`.
- The first iterative rule corrects the middle vowel on source-marked temporal **قَبْلَ** and **بَعْدَ** when the next word supports the construction. The first repeatable local run changed 93 lines in 88 poems relative to the prior merge, preserved every letter and layout, and reported zero lint findings on eligible output. The separate editorial wave and final 60-poem acceptance gate are still open.
- The parent repo pins Mishkal at `dc620c3040506f89fb73b1719317dadca1de550f`. The configured fork advertised `507f9f0` on `fix/tashkeel-bugs` and refused a checkout of the pinned hash during the initial clone. The temporal rule works on stored Mishkal output in the merge, and no upstream analyzer change has been validated.
- See [5499 review](5499-REVIEW.md) for the exact editorial text, the old and revised Orus comparison, and the intentional **الـ | ـمَوْتِ** division. The revised take has zero null word cues. The stray source **ش** still needs approval. [45678's English pairing](TRANSLATION-45678.md) has a verified candidate and remains a separate pending production data fix.

## Why

- **The bug:** the user heard poem **5499** recite oddly. The recording and the reader both use `poems.diacritized_content`, served as `COALESCE(diacritized_content, content)` (see `poemContentExpr` in `server.js`). In 5499 that text is wrong where the original `content` was right:

| Original `content`                              | `diacritized_content` (what is recited) |
| ----------------------------------------------- | --------------------------------------- |
| مَوتي / ثيابي / ناري (first-half endings in -ī) | مَوْتُيٌّ / ثِيَابُيٌّ / نَارَيٌّ       |
| تَحتَ                                           | تَحُتَّ                                 |
| فَوقَها                                         | فَوَّقَهَا                              |
| مَكاناً                                         | مَكَاِنَا                               |
| البنَينِ                                        | الْبُنَّيْنِ                            |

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
