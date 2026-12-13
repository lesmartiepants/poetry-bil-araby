# Word alignment in the API with FastConformer (plan, 2026-11-30)

## Goal

- Word-by-word read-along cues for every stored recitation.
- Computed **inside the API**, in the background, so no listener waits.
- Retire the Render worker `poetry-bil-araby-alignment` (Standard, ~$25/mo).
- Keep the API on Starter (0.5 CPU / 512 MB) if it fits. Otherwise move it to Standard (1 CPU / 2 GB, ~$25/mo); the user approved that.

## Why

- **Bake-off:** branch `claude/alignment-bakeoff`, `voice-optimization/alignment-bakeoff/REPORT.md`.
- **Accuracy:** FastConformer Quran int8 scored a median of 53 ms against today's cues, 96% within 200 ms. The user preferred it by ear over Gemini.
- **Speed:** RTF 0.011 on one thread on the Mac. That projects to ~18 s per 60 s poem on Render Starter, against today's 90–110 s.
- **Size:** 175 MB model; 411 MB peak with 5 s chunks.
- **Node:** runs in `onnxruntime-node`, with the same argmax as Python.
- **Licence:** NPL-1.1. It allows a free, non-profit app, including hosting at cost. Profit anywhere in the app (paid features, subscriptions, ads) ends the right to use it. Derivatives stay NPL-1.1, and the LICENSE file is kept next to the model.

## Design

1. **Model artefact**
   - A build step (`pipelines/word_alignment/fetch-aligner-model.mjs`, run by `postinstall` or the Render build) downloads the int8 ONNX, the vocabulary and the LICENSE file from the HF mirror `saif96/itqan-fastconformer-quran-int8`.
   - It checks a pinned sha256 and caches the files outside git.
   - If the download fails, alignment is off and the app still works.
2. **Aligner** (`server/word-alignment-local.js`)
   - Decode m4a to 16 kHz mono with `ffmpeg-static`, then the model's feature front end.
   - Run ONNX in 5–10 s windows with one session, `intraOpNumThreads: 1`, loaded lazily and reused.
   - CTC Viterbi forced alignment of the known diacritized words, mapped onto `splitLines` words.
   - Output has the same shape as today (`{version, textHash, lineStarts, wordStarts}`) with a new version string, e.g. `fc-quran-int8-v1`. `matchingAlignment` and `validCues` stay unchanged.
3. **Background, not blocking**
   - `/api/v2/poems/:id/recitation` returns audio plus `lineStarts` as soon as the m4a is stored.
   - An in-process queue (concurrency 1) aligns the recording afterwards.
   - It writes only `word_alignment`, `WHERE poem_id=$1 AND voice=$2 AND path=$3`.
   - The first play highlights line by line; replays highlight word by word.
4. **Sweeper**
   - A low-rate loop at startup and every N minutes aligns rows where `word_alignment IS NULL` or the version is stale, one at a time, under a CPU and memory guard.
   - This is also the **backfill** for the 170 curated rows and the on-demand misses.
5. **Fallback (the user asked for it, 2026-11-30):** if the local model is missing, fails, times out, or gives cues that fail validation, call **Gemini 3.5 Transcribe word timestamps** (inline m4a, word-sequence DP mapping, +50 ms, strictly increasing, reject coverage below 85%), stored as version `gemini-transcribe-v1` so the sweeper can upgrade it later.
6. **Switch:** `RECITATION_ALIGNER=local|gemini|worker|off`. `local` means local with the Gemini fallback. `worker` is today's path and stays as the rollback until the worker is deleted.
7. **Code comment:** the alternatives with numbers and licences:
   - today's wav2vec2 worker;
   - parseh/aligner-ar int8 (Apache, ~1 GB);
   - MMS-300m (non-commercial);
   - Gemini 3.5 Transcribe word timestamps (no service, ~$0.005/min, 100 ms rounding, ~50 ms early).

## Proving it works for real

- **A. Parity:** the JS aligner on the bake-off's 31 recordings reproduces the Python FastConformer numbers (median ≈53 ms, ≥95% within 200 ms against today's cues). This becomes a unit test with 1–2 small fixtures.
- **B. Production-like box:** run the API in Docker with `--cpus=0.5 --memory=512m` on Node 22 and x86 emulation if needed. Record:
  - peak RSS while the API serves and aligns a 60 s and a 120 s take;
  - alignment time;
  - no OOM and no event-loop stalls (health checks stay under 100 ms).

  Gates: peak at or below about 450 MB, and alignment at or below about 40 s for a 60 s take.

- **C. Tests and PR:** root and web unit tests, plus a journey covering the background write. CI green, then merge.
- **D. Production:**
  - after the deploy, one cache-miss REST play of an uncurated poem returns in Gemini time (no alignment wait);
  - within about 1 min the row has `word_alignment` with the new version;
  - the next play returns `wordStarts`;
  - Render memory metrics during alignment stay under 85% of 512 MB.

  If memory is over that, or the instance restarts, move the API to Standard and re-check.

- **E. Backfill:** the sweeper aligns the 170 curated rows. Verify the count of rows with the new version, and spot-check 3 on the phone by ear.
- **F. Retire:** soak for a week with `RECITATION_ALIGNER=local`, then **the user confirms** deleting the worker service and its env vars.

## Who

- A Sonnet agent does A–C in worktree `feat/inprocess-word-alignment`. It opens the PR and does not merge.
- The main session checks its numbers, merges on green, and does D–E using Render metrics and production SELECTs.
- The user confirms the plan bump (only if needed), does the ear check, and confirms deleting the worker.
