# Take selector report (2026-11-29)

The code is on branch `claude/voice-selector`, in `voice-optimization/optimizer/selector/`. The brief is in `SELECTOR-BRIEF.md`. The selector agent couldn't write this file itself, so this is its final report, saved by the main session.

**Bottom line:** nothing convincing. A weak pace signal is frozen as v0 and is being tested on round 5.

## Data

- 76 labelled Enceladus takes across 16 poems.
- 15 of those poems have both a yes and a no, giving 75 (yes, no) sibling pairs.
- The ship rate is 0.58.
- Evaluation is leave-one-poem-out, with CIs from a poem-cluster bootstrap of 2000 resamples.
- n is 15 poems, and pairs share takes, so the CIs are optimistic.

## Results (within-poem pairwise accuracy; chance is 0.5)

| Signal                                                       | Accuracy [95% CI]      | Note                                                                                                          |
| ------------------------------------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| Random control                                               | 0.48 [0.34, 0.63]      |                                                                                                               |
| **Pace: the shorter take (higher letters/s) wins**           | **0.69 [0.51, 0.88]**  | Pick-from-2 is 0.68 [0.52, 0.83] against 0.57 random (gain +0.01 to +0.20). Pick-from-3 is 0.69 against 0.57. |
| Pace minus gaps per line                                     | 0.68 [0.47, 0.85]      | Fewer pauses wins, consistent with "breathing too frequent"                                                   |
| Pace + gaps + line contrast                                  | 0.69 [0.54, 0.84]      |                                                                                                               |
| Logistic combiner (pace, gaps), leave-one-poem-out           | 0.69 [0.48, 0.88]      | Adds nothing                                                                                                  |
| Logistic combiner, 6 features                                | 0.69 [0.49, 0.86]      | Adds nothing                                                                                                  |
| Breath detector count                                        | 0.50                   | No signal; the detector is crude                                                                              |
| STT coverage / extra words / last line                       | 0.45 to 0.53           | The gates pass almost everywhere                                                                              |
| F0 sing-song periodicity                                     | 0.59 (lower is better) | Not significant                                                                                               |
| **Storytelling: alignment with text-predicted line weights** | **0.26 [0.11, 0.43]**  | Wrong sign. Possibly confounded with pace, plus noisy segmentation and LLM weights. Not flipped.              |
| Storytelling: contrast between lines                         | 0.60 [0.45, 0.72]      | Right sign, not significant                                                                                   |
| Storytelling: max-weight line rank                           | 0.61 [0.46, 0.76]      | Not significant                                                                                               |

- **Pace was found by scanning about 50 features,** so its true accuracy is probably lower. The lower bound of its CI is barely above 0.5.
- **No accept/reject threshold was validated.** The selector always accepts and leaves rejection to the STT, length and cut-off gates.

## Frozen v0: "fastest sibling"

- **What it does:** among gate-passing takes of the same poem and voice, it picks the shortest.
- **Run:** `python selector/select.py <run_dir> [out.json]` (stdlib only).
- **Round-5 predictions:** saved in advance to `runs/selector/r5-predictions.json`.
- **Pre-registered pass bar on round 5:** the lower CI bound is above 0.5 AND the point estimate is at least 0.65. Otherwise the result is "no selector yet". Score it with `evalkit.py` `pair_acc` / `pick_k`.

## Not completed

- **Tashkeel (idea a):** the vocalizer and diacritized transcriber are built.
  - The API was slow, at 20–40 s per call.
  - Only 13 takes were transcribed and 5 of 16 poems vocalized.
  - On poem 86021, the rejected take had a 0.25 word mismatch rate against 0.15 for the shipped one; on 87421 they tied.
  - Risk: the transcriber may echo the canonical vowels rather than what was said.
- **Gemini audio judge with the user's notes as a rubric** (`judge_sel.mjs`): written but never run.

## Cost

50 calls of the 400 cap, about $1.5 (the pricing is assumed).

## Next steps

1. When the round-5 labels arrive, score `runs/selector/r5-predictions.json` with `evalkit.pair_acc` and `pick_k`. Drop pace if the lower CI bound is ≤ 0.5.
2. **Finish tashkeel:**
   - `VOC_MODEL=gemini-3.8-flash node --env-file=.env selector/vocalize.mjs`
   - `node --env-file=.env selector/transcribe.mjs gemini-3.8-flash tashkeel_f38` (resumable, about 95 calls)
   - `python selector/tashkeel_eval.py`
   - Check first that the user-flagged take `Ar4-encL-88077-Enceladus-t1` (line 2 final vowel) shows more mismatches.
3. **Run the judge:**
   - `python selector/dump_takes.py` writes `runs/selector/takes.json`.
   - Add `poemId` to each entry.
   - `JUDGE_CONC=4 node --env-file=.env selector/judge_sel.mjs abs <file>` (about 76 calls).
   - For storytelling, build a pairs file from the discordant pairs and run `judge_sel.mjs pair pairs.json`.
4. Replace pause-based line segmentation with word timestamps (forced alignment) before re-testing storytelling.
5. Add the round-2 pairwise picks and the round-5 labels as extra pairs. Refit a combiner only once there are more than about 30 poems.
