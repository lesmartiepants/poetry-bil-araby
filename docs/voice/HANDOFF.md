# Voice optimization: handoff (2026-11-29)

> **Moved 2026-12-09.** These docs now live in `docs/voice/`. The audio, review pages and run data that the paths below refer to (`voice-optimization/optimizer/runs/…`, `tts-lab/`, `alignment-bakeoff/`) were archived outside the repo to `~/github/voice-optimization-archive/`. The lab code is on the pushed `claude/voice-*` branches.

Read this first when resuming. The audio is gitignored and lives under `voice-optimization/optimizer/runs/`. Code lives on the branches listed below; none is merged yet.

## Goal

Pre-generate recitations for the curated poems (about 85: Tonight, journeys and collections) in **one male and one female voice**, with **no human review before shipping**. 2.5 TTS is past its earliest shutdown date, so the target is Gemini **3.8 Flash TTS**.

## Decided (from the user's blind ratings, rounds 1–4)

- **Prompt:** the 25 Nov chooser recipe. The body is `{contents:[{parts:[{text: lines.join('\n'), speech_metadata:{style: RECITATION_PERSONA}}]}], generationConfig:{responseModalities:['AUDIO'], speechConfig:{voiceConfig:{prebuiltVoiceConfig:{voiceName}}}}}` with no systemInstruction and no edits. Added style sentences lost.
- **Model:** 3.8 Flash. Flash-Lite was no better, made a tashkeel error, and dropped lines at 0.1.
- **Temperature:** leave unset. 0.5 was worst; 0.1 was about the same as default.
- **Female voice: Sulafat** (17/19 takes shippable; 1 take per poem is enough). Zephyr and Autonoe are out.
- **Male voice: open.** Enceladus is preferred but ships only about 50–57% of single takes. Round 5 tests Orus and Iapetus reliability.
- **Batch API** accepts the styled body and shipped like normal calls. It is usable at half price.
- **End "spike" root cause:** 3.8 REST returns a WAV with a trailing ~7.7 KB **C2PA** chunk. Keep only the RIFF `data` chunk. This is fixed in the lab (`lib/audio.mjs` `rawPcm`). **`geminiTts` in `server/redesign2.js` must get the same fix before production moves to 3.8.**
- **The STT gate (Gemini 2.5 Flash transcript vs text) has false positives** on "missing line N" (e.g. poem 81731 line 6 across 3 voices). Before pre-generation, re-check it or treat "missing line" with normal duration as suspect.

## In flight when this was written

1. **Round 5** (`runs/A-r5/`, branch `claude/voice-round5`):
   - 8 new poems; Enceladus default / 0.1, Orus, Iapetus; 2 takes each; 62 clips on the review page.
   - **The user is rating it.** Answers auto-save to `runs/A-r5/results-user.json` through the review server.
   - It answers: (a) are Orus or Iapetus reliably shippable as single takes? (b) the held-out test for the selector.
2. **Automatic take selector** (branch `claude/voice-selector`, folder `voice-optimization/optimizer/selector/`):
   - Why it started, plus the full brief: **`voice-optimization/SELECTOR-BRIEF.md`**.
   - **Result:** `voice-optimization/SELECTOR-REPORT.md`. Nothing convincing; v0 ("pick the faster take", 0.69 [0.51, 0.88] on rounds 3–4) is frozen, with predictions saved for round 5.
   - It was asked to freeze its method in `FROZEN.md`, write `REPORT.md`, and save predictions for round 5 in `runs/selector/r5-predictions.json` BEFORE the labels.
   - Ideas covered: tashkeel/i'rab check against a vocalized text, breath and pause patterns, sibling-relative prosody, a Gemini rubric judge, and the user's **storytelling** idea (pace and intensity varying where the meaning turns).

## Next steps

1. When the user says round 5 is rated, score `runs/A-r5/results-user.json`:
   - ship rate per arm (encD, enc01, orusD, iapD) with Wilson CIs;
   - Enceladus within-poem consistency;
   - how the `gateSuspect: true` takes were rated (STT false positives?).
2. Score the frozen selector on round 5: within-poem pairwise accuracy, and the pick-from-2 success rate.
3. **Pick the male recipe:**
   - if Orus or Iapetus ships ≥ ~85% of single takes → that voice, 1 take;
   - else if the selector works → Enceladus, 2–3 takes plus the automatic pick;
   - else → ask the user (the options were laid out on 29 Nov).
4. **Ship PR** (Sonnet agent, branch off main):
   - move `geminiTts` to 3.8 Flash with the 25 Nov style and temperature unset;
   - add the C2PA fix plus a fixture test;
   - keep 2.5 as a fallback;
   - store m4a 64k via `ffmpeg-static`;
   - re-check the duration guard;
   - default voices = Sulafat + the chosen male voice.

   CI green, plus test-agent sign-off when tokens allow.

5. **3.8 Live:** the user still has to rate `runs/B-r1/review.html` (6 comparisons). 3.8 Live never sends `turnComplete`, so that protocol issue is still open.
6. **Pre-generation** is a PRODUCTION WRITE and needs the user's explicit yes:
   - batch;
   - transcript/length gates plus automatic regenerate;
   - the selector if it's used;
   - write to the `recitations` bucket plus `poem_audio`;
   - row count and a phone spot-listen.
7. **Wrap-up:** one PR merging the lab/optimizer tooling (branches `claude/redesign2-tts-lab` → `claude/voice-optimizer*`, `voice-round2..5`, `voice-selector`) plus a README with the winning recipe. Clear the untracked `voice-optimization/` folder in the main checkout. Update the WORKLOG.

## How to run things

- **Credentials:** `node --env-file=/Users/siraj/github/poetry-bil-araby/.env` (never print keys). Our own daily caps are in `optimizer/lib/config.mjs`; override them per run with `VOICE_DAILY_CEILING=…`.
- **Loop:** `voice-optimization/optimizer/loop.mjs`. Review pages: `build-review.mjs --mode ship|pairwise`. Ranking: `rank.mjs` and `ship-report.mjs`.
- **Review server:** `node voice-optimization/optimizer/review-server.mjs`. It serves `voice-optimization/` on 0.0.0.0:8766, requires `?t=<token>` (printed at start; it changes on restart), and auto-saves to `runs/A-r<N>/results-user.json`.
- **Labels so far:**
  - `runs/A-r2/results-user-compact.txt` plus `notes-user.txt` (pairwise);
  - `runs/A-r3/results-user.txt`;
  - `runs/A-r4/results-user.json`;
  - `runs/A-r1/results-user.json` (round 1 pairwise).
- **Working tree:** the main checkout has someone else's uncommitted work. Never touch it; use worktrees.

## Round 5 results (scored 2026-11-29, `runs/A-r5/results-user.json`)

| Option             | Ship rate  | 95% CI | Poems with ≥1 shippable of 2 takes | Best-of-poem stars |
| ------------------ | ---------- | ------ | ---------------------------------- | ------------------ |
| Orus               | 7/15 (47%) | 25–70% | 6/8                                | 4 of 6             |
| Enceladus, 0.1     | 7/16 (44%) | 23–67% | 7/8                                | 0                  |
| Iapetus            | 6/16 (38%) | 18–61% | 5/8                                | 2                  |
| Enceladus, default | 5/15 (33%) | 15–58% | 4/8                                | 0                  |

- Ship rates are lower than in rounds 3–4. The user noted for one poem: "I'm not into the poem… not finding the recitations compelling". So the labels mix how much the user likes the poem with the quality of the take.
- **No male voice reaches the ~85% single-take bar.**
- **STT gate false positives confirmed:** 3 of the 4 Enceladus takes of 81731 flagged "missing line 6" were rated YES. The gate must not drop "missing line" takes of normal duration.
- **Selector v0 ("pick the faster take") FAILS the pre-registered bar.** Same-poem/voice pairwise accuracy was 21/34 = 0.62, below 0.65 (CI includes 0.5). Picking the shorter of 2 takes shipped 16/30 against 12.5/30 at random.
- Not yet tried: the tashkeel check, and the Gemini rubric judge (see `SELECTOR-REPORT.md`).

## Round 6 results (full-length curated poems, default temperature; `runs/A-r6/results-user.json`)

- 8 curated poems: 86021, 48981, 89739, 89740, 84469, 62403, 88077 and 85954 (_To My Mother_, 28 lines).
- **Ship rates:**
  - **Orus 14/16 (88%, CI 64–97%)**, with at least 1 shippable take on all 8 poems and best stars on al-Baroudi and Wallada;
  - Sulafat 8/8 (25/27 across rounds 3, 4 and 6);
  - Iapetus 12/16, with the best star on _To My Mother_;
  - Autonoe 6/8;
  - **Enceladus 6/16**: out, and it lost even on the bold poems.
- **"Keep the shorter take":** the shorter take was the yes in 9 of 10 split pairs. The exception was Orus on _To My Mother_ (74 s yes, 62 s no). For Orus, keeping the shorter of 2 takes shipped 7/8.
- **The STT "missing line" flag is unreliable:** 7 of 8 flagged takes were shipped. Gate only on length, cut-off and refusal.
- **Proposed recipe:**
  - **Male:** Orus, 3.8 Flash, 25 Nov style, temperature unset, 2 takes, keep the shorter one.
  - **Female:** Sulafat, 1 take.
  - **Gates:** length, cut-off and refusal, with the C2PA fix.
  - Awaiting the user's yes.

## Current plan (2026-11-29, end of session)

1. **Ship PR** (Sonnet agent, branch `feat/redesign2-tts-38`, in progress): 3.8 Flash recitation, C2PA fix, gates without STT, m4a 64k, Orus/Sulafat defaults, NO 2.5 fallback, the pre-generation script plus overrides (85954 → Iapetus `Ar6-iapD-85954-Iapetus-t2`, Sulafat `Ar6-sulD-85954-Sulafat-t1`). No production writes.
2. **After merge:** dogfood and QA in production (an on-demand recitation of an uncurated poem: m4a, no spike, Orus default).
3. **Batch pre-generation of the curated ~80**, with a Sonnet agent following `BATCH-PLAYBOOK.md`: dry run → 2-poem trial (needs the user's yes) → full run (needs the user's yes) → verify. The main session checks its work.
4. Everything else is on demand. Findings: `VOICE-MOOD-FINDINGS.md`.

## Status log

- **2026-11-29:** PR #796 merged (d1d4866): 3.8 Flash, C2PA fix, gates (refusal, cut-off, length at 5.2 letters/s, 0.6–1.8), m4a 64k via ffmpeg-static, Orus/Sulafat defaults, no 2.5 fallback, `PREFERRED_RECORDING` 85954 Orus→Iapetus, `pipelines/recitation/pregenerate-recitations.mjs` (dry run found 90 curated poems). The deploy was pending.
- The **voice ship monitor** reminder (cron, every :23/:53) drives the remaining steps: deploy live → on-demand QA in production → batch pre-generation (back up the old rows first; the user said "go for it") → voice previews PR → WORKLOG docs PR → phone spot-listen. It deletes itself when everything is proven. **Update this log at each step.**
- **2026-11-29:** Deploy live (d1d4866). On-demand QA in production passed: poem 87421 in Orus → m4a (audio/mp4), 29.5 s, last-100 ms peak 21/32767, so ffmpeg-static works on Render. The batch pre-generation agent started (backup → dry run → 2-poem trial + QA → full run).

## Word timing handoff for batch and backfill

On-demand REST alignment is implemented in [PR #801](https://github.com/lesmartiepants/poetry-bil-araby/pull/801), branch `feature/rest-word-cues`. The PR includes the shared helper, worker setup and additive `poem_audio.word_alignment` migration. The batch run can generate audio independently of this rollout.

- For future batches, align the accepted take once it has been encoded to its final delivery m4a, including manual overrides. Call `alignRecitation({ audio, lines, duration })` from `server/word-alignment.js` and pass its result as `alignment` to `store.put`. Use `splitLines` on the same Arabic expression the reader uses. Keep the existing take gates and selection. Missing cues affect highlighting and can be retried separately.
- For recordings already made, fetch the current m4a and align it as-is. Preserve `line_starts` as the verse fallback. Update only `word_alignment`, with a predicate on `poem_id`, stored voice and the exact object `path` that was aligned. Wait for writers to switch to revisioned audio paths before backfilling legacy paths. This protects against writing timings for a take that was replaced mid-run.
- The reader uses the returned word matrix and audio clock. Null means a weak word match, the previous reliable cue stays active until the next cue, and verses without a usable cue keep verse highlighting. The text hash prevents serving timings after the displayed text changes.
- Pilot parity check on six finished recordings: 437/440 cue slots matched within 40 ms or were skipped in both runs. This checks parity with the pilot. Spot-listen to both production voices, long takes and overrides before enabling batch timings broadly. Use a separate worker for bulk alignment so it does not compete with on-demand requests.
- **Production rollout, 2026-11-30:** PR #801 merged after the timing migration and a successful 147-second private-network alignment test. The on-demand worker is the private Render service `poetry-bil-araby-alignment` in Oregon on the 1 CPU / 2 GB plan, tracking `main`. Its windowed inference matched 435 of 440 pilot cue slots within 40 ms or skipped them in both runs. Production QA generated and persisted both Orus and Sulafat for poem 69720, each with 72 of 73 usable cues, and verified exact replay. Reserve this worker for on-demand requests and use a separate worker for bulk backfill.
- **Production timing backfill, 2026-11-30:** Added cues to all 19 existing recordings that lacked them, including WAV files and hand-picked takes. Verified the production API served cues for all 24 recordings after the backfill. PR #809 then passed production concurrency QA on poem 89749. Orus and Sulafat both returned and cached cues despite 10 busy responses from the worker.
- **2026-11-30:** Batch pre-generation DONE. Batch `fxhqa638…` returned 261/261 takes, but the finished result is a single ~1.7 GB JSON that the script's 2-min fetch timed out on (the Sonnet agent also hit its usage limit). Fix: downloaded it once with curl, split it to JSONL, added `--responses <jsonl>` to the script (worktree `.claude/worktrees/pregen`, needs a PR), and imported. 89758 (added to the curated set after submission) went through a round-2 batch. Production now has all **91 curated poems × Orus + Sulafat** (90 + 90 at 3.8, plus the 85954 overrides). QA: 5 random files plus 85954 via the prod API are all `audio/mp4` with quiet ends (last-100 ms peak 19–48); 85954 Orus serves `85954/Iapetus.m4a` (65 s). Backup: `optimizer/runs/pregen/poem_audio-backup-2026-11-30T07-08-11-417Z.json`. Next: voice previews PR, script/WORKLOG PR, phone spot-listen.
- **2026-11-30:** PR #816 merged (33e1ca8) with CI green: 3.8 voice previews (quiet ends), pregen `--responses`, WORKLOG item 7 marked done. Monitor steps 1–5 are DONE. Only the user's phone spot-listen is left, then delete the monitor cron.
- **2026-11-30:** All monitor steps proven (the deployed bundle's default voice is Orus). The monitor cron 7400a8c7 is deleted. Open: the user's phone spot-listen; the 3.8 Live `turnComplete` issue (Phase 5); the B-r1 Live review page; the optimizer-tooling wrap-up PR; the credential cleanup.

## State at compaction (2026-11-30, later)

- **Read-along (#801) came after our import:** 170 curated rows have no `word_alignment`. The aligner worker blocks requests (60 s poem ≈ 160 s wait) and misses when two voices queue (165 s deadline). Repro on 87856 (Orus aligned, Sulafat not); first seen on 16677 Sulafat.
- **Gemini TTS REST returns no timings** (verified: response fields, WAV chunks, config flags).
- **Alignment bake-off:** branch `claude/alignment-bakeoff` 739d580, `alignment-bakeoff/REPORT.md`; listening page at `voice-optimization/alignment-bakeoff/compare.html` (:8765). By ear the user preferred FastConformer, parseh and MMS over Gemini. **Chosen: FastConformer Quran int8, in-process.** Its NPL-1.1 licence allows a free non-profit app (no profit or ads anywhere).
- **Plan:** `voice-optimization/ALIGNMENT-PLAN.md`. A Sonnet agent is building steps A–C plus the sweeper/backfill in worktree `.claude/worktrees/inproc-align` (branch `feat/inprocess-word-alignment`), opening a PR without merging. The main session checks the numbers, merges on green, then runs the prod check (D), the backfill (E), and Render memory checks; move the API to **Standard only if needed** (the user approved). The worker gets deleted only after the user confirms (F).
- **B-r1** (3.1 Live vs 3.8 Live, production request, no temperature; branch `claude/voice-live-compare` b178ba6), as rated by the user: 3.1 won 6, 3.8 won 5, both bad 1. 3.1 failed 3 of 12 takes (a cut-off, skipped lines, a spoken refusal); 3.8 failed 0. 3.8 sends `generationComplete`, and `turnComplete` about 10 s later. **The user chose to switch Live to 3.8:** a Sonnet agent is on it in worktree `.claude/worktrees/live-38` (branch `feat/live-tts-38`), opening a PR without merging; the main session reviews and merges on green.
- **Correction:** the official deprecations page gives 2.5 TTS an earliest shutdown of 18 Dec 2026; 3.1 Live and 3.8 have none.
- **Render:** the API is on Starter (0.5 CPU, 512 MB, ~$7); the aligner worker `poetry-bil-araby-alignment` is on Standard (1 CPU, 2 GB, ~$25). Workspace `tea-d6jdomfkijhs73c53gug`, API `srv-d6jdt05m5p6s73dmrsq0`, worker `srv-dc6isuc9v7es73e22c60`.
- **Unrelated, seen in logs:** `/api/v2/poems/87856/doors` returned a 500 (query read timeout).
- **2026-11-30 late:** PR #824 merged (6d5652c): Live is on `gemini-3.8-live` and ends on `generationComplete` plus a 1.5 s grace. Prod smoke on deploy 6d5652c: HTTP 200 in 4.2 s for a 2-line poem, about 10 s of audio, log "Ending: generationComplete (+3792ms)". In flight: line-glow PR (`feat/line-glow-readalong`) and in-process FastConformer with the Gemini fallback (`feat/inprocess-word-alignment`).

## State 2026-12-01 ~09:00 (tokens low)

- **Merged and live:**
  - #824: Live on gemini-3.8-live, ending on generationComplete.
  - #834: the active Arabic line glows when there are no word cues.
  - #836: in-process FastConformer alignment, background queue, sweeper, Gemini fallback.
  - #838: default voice Orus in `settings_defaults`; verified that a fresh browser asks for Orus.
- **Render API env:** `RECITATION_SWEEP=on`, `RECITATION_SWEEP_BATCH=5`, `MALLOC_ARENA_MAX=2`, `MALLOC_MMAP_THRESHOLD_=65536`. It stays on Starter; alignment peaked at about 158 MB.
- **Backfill done:** all 210 stored m4a rows have `fc-quran-int8-v1` cues, with 0 null words. The 3 long poems (41998, 89738, 89744) were aligned locally with the cap raised; one peaked at 820 MB.
- **Issue #841** (random words not glowing): caused by the old worker's null cues, now all replaced. Verified 86330 Autonoe glows every word. Leave the issue open until the safety-net PR merges, then comment and close it.
- **In flight:** an agent in worktree `.claude/worktrees/align-v2` (branch `feat/alignment-no-cap-safety-net`) is replacing the 180 s cap with a memory-budget guard (local → Gemini → line-only) and adding the client gap-fill safety net, with edge-case tests and a not-worse table. It keeps a DRAFT PR whose body is the living plan and checklist; pick up from the PR. Review its numbers before merging.
- **Pending for the user:**
  - phone spot-listen of word-by-word glow on curated poems;
  - after a week of soak, confirm deleting the Render worker `poetry-bil-araby-alignment` (`srv-dc6isuc9v7es73e22c60`, about $25/mo) and the `RECITATION_ALIGNER_URL`/`TOKEN` env vars.
- **Main is red** on mock journeys 2.2–2.3 (fan), 3.4 (read-along) and 6.3–6.6, likely from #832 (not ours). The user OK'd bypassing it. Needs an owner.
- **Note:** `.env` `RENDER_API_KEY` is read-only (PUT returns 401); use the Render connector for env changes.
