# Voice optimizer loop

One round = every candidate x 2 poems x 2 takes, gated, saved, then reviewed blind by ear.

## Run

```bash
# plan only: writes requests.json and plan.json, makes no calls
node voice-optimization/optimizer/loop.mjs --track A --round 1 \
  --candidates voice-optimization/optimizer/candidates/trackA-seed.json --dry-run

# real round (needs GEMINI_API_KEY; never print it)
node --env-file=/Users/siraj/github/poetry-bil-araby/.env voice-optimization/optimizer/loop.mjs \
  --track A --round 1 --candidates voice-optimization/optimizer/candidates/trackA-seed.json --max-calls 20

# blind review page, then open runs/A-r1/review.html and paste the copied JSON back
node voice-optimization/optimizer/build-review.mjs --track A --round 1
```

Flags: `--track A|B`, `--round N`, `--candidates file`, `--dry-run`, `--max-calls K` (default 20, generation calls only), `--heldout` (use only held-out poem 85954).

- Track A: `gemini-3.8-flash-tts` / `-flash-lite-tts`, REST `generateContent`, delivery in `speech_metadata.style`. The body is exactly the tts-reproduce.mjs recipe (no temperature, no systemInstruction).
- Track B: `gemini-3.8-live` over WebSocket, `systemInstruction` = candidate text, user turn = raw poem. The stream ends on the 25 s idle timeout (no reliable `turnComplete`); that is expected.

Candidate files: an array, or `{candidates:[], variants:[]}` (both lists run). Each entry is `{id, model, style|systemInstruction, notes}`. Seeds hold the baseline only; the reflection step fills `variants`.

## Rotation

Training poems 86021, 85909, 69720, 46151; held-out 85954. Round N uses poems `TRAIN[(2(N-1)) % 4]` and `TRAIN[(2(N-1)+1) % 4]`, and voice `[Orus, Zephyr, Enceladus][(N-1) % 3]` for every candidate that round.

## Budget

- `--max-calls K`: hard cap on generation calls per run (each HTTP retry and each Live session counts). The round stops cleanly and the manifest records `stoppedEarly`.
- `runs/budget.json`: per-day, per-model counter, ceiling 80 per model per day. STT calls (gemini-2.5-flash) count against their own model, not `--max-calls`.
- 429 / 5xx: exponential backoff (5 s, 10 s, 20 s), 3 retries.
- Re-running a round resumes: takes already in the manifest are skipped.

## Gates (every take)

1. STT: no English, no extra text, no missing lines (same method as tts-reproduce.mjs, plus a per-line check).
2. Length: Arabic letters / 3.5 s is the expected duration; the take must be 0.4x to 2.2x of it.
3. No refusal (no audio, a block reason, or a safety finish).
4. No cut-off (finishReason other than STOP, or the last line missing from the transcript).

End burst is recorded as a diagnostic (`endBurst`) and is not a gate. Audio is never trimmed. If `optimizer/score.py` exists it is called as `python3 score.py <take.wav>` and its output stored as `score`; otherwise `score: null`.

## Layout

```
voice-optimization/optimizer/            (tracked)
  loop.mjs  build-review.mjs  LOOP.md
  candidates/trackA-seed.json trackB-seed.json
  lib/  config budget http redact poems requests audio live gates
  runs/                                  (main checkout, gitignored)
    budget.json
    <track>-r<N>/ manifest.json requests.json plan.json review.html <takeId>.wav <takeId>.m4a
```

Audio and manifests are written under the main checkout's `voice-optimization/optimizer/runs/` whichever worktree runs the loop (override with `OPT_RUNS`).

## Round 3 (ship mode)

`bash voice-optimization/optimizer/run-round3.sh` runs the REST arms (`loop.mjs` with per-candidate `voice`, `temperature`, `poems`, `takes`, `--only`), the batch-parity arm (`batch.mjs`, one `batchGenerateContent` job with arm 1's exact body, resumable from `runs/A-r3/batch.json`), then builds `runs/A-r3/review.html` (`build-review.mjs --mode ship`). Paste the copied results into `ship-report.mjs` for ship rates by arm, male vs female, normal vs batch, 0.1 vs default, Lite vs Flash and take consistency.
