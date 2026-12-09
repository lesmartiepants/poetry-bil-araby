# Automatic take selector: why it started, and the brief

## Why (2026-11-29)

- The user's blind ratings in rounds 3–4 showed that **Enceladus**, their preferred male voice, ships only about **50–57% of single takes**. That held whatever the model (3.8 Flash or Flash-Lite) or temperature (unset or 0.1). Takes of the same prompt vary more than prompts do.
- With 2 takes per poem, a shippable take existed on 15 of 16 poems, but something has to choose it. The plan "2 takes + the user picks" was **rejected by the user**: _"I don't want to need to review before shipping."_
- Earlier automatic scorers all **failed** to match the user's taste:
  - whole-clip acoustic measures: LOO AUC at chance (`runs/calibration/report.md`);
  - DTW contour matching: ≤0.61;
  - Gemini audio judge: 0.67–0.73, below the 0.75 bar (`runs/scorers/report.md`);
  - the per-line nuance tagger found no style families (`runs/profile/report.md`).
- So the user asked for three things in parallel:
  1. more Enceladus takes at default and 0.1;
  2. a reliability test of the other male voices (Orus, Iapetus); this is round 5;
  3. **an agent to brainstorm and build an automatic take selector** that separates takes the user liked from ones they didn't, so pre-generation into the DB keeps quality with no human review.

## The brief given to the selector agent (Sonnet, branch `claude/voice-selector` off `claude/voice-round4`)

**Goal.** For each poem, generate N takes (3.8 Flash, Enceladus). The selector picks one the user would ship, or says "none good, regenerate". No human review.

**Data (labels).**

- About 70 Enceladus ship yes/no labels across 16 poems:
  - `runs/A-r3/results-user.txt`, arms enc, enc01, batch, lite;
  - `runs/A-r4/results-user.json`, arms encF01, encL, encL01.
- Sulafat takes are mostly yes and can serve as extra positives.
- Round 2 pairwise picks: `runs/A-r2/results-user-compact.txt`.
- Poem texts and English: `candidates/round3-poems.json` and `round4-poems.json`.

**The user's notes on rejects (known failure modes).**

- "breathing is too frequent"
- "something about the breathing"
- "improper tashkeel recitation"
- "Taskkeel on last letter of second line was wrong"
- "theatrical"
- "sing-song"
- dropped lines

**Key metric.**

- **Within-poem pairwise accuracy:** over same-poem pairs where the user said one yes and one no, how often does the selector prefer the yes? Evaluate with **leave-one-poem-out** only, with bootstrap CIs.
- Also report the absolute accept-precision at a threshold.
- Also report "pick the top of 2 or 3 → fraction of poems ending with a take the user shipped".

**Ideas to brainstorm (`selector/IDEAS.md`), then prototype the best 3–5.**

- **(a) Tashkeel/i'rab correctness:** fully diacritized STT compared against a Gemini-vocalized reference text, with emphasis on line-final vowels.
- **(b) Breath and pause pattern** relative to sibling takes and line structure: breaths per line, breaths mid-hemistich, irregular pauses.
- **(c) Prosody relative to siblings:** pitch-range excess, sing-song periodicity, theatricality.
- **(d) A Gemini audio judge** with the user's notes as an explicit defect rubric, in the sibling-pairwise format with both orders and strict JSON.
- **(e) STT confidence and word alignment quality.**
- **(f) A tiny learned combiner** with nested CV.
- **Storytelling (added from the user):** _"this sense of story telling in the poem. some lines slow and some fast, or some with drama and some without, and where it mattered."_
  - Per-line dynamics: tempo, loudness, pitch range, pauses.
  - A text-only Gemini call marks each line's narrative/emotional weight (setup / turn / climax / peak; heavier, lighter or building).
  - Score the rank-correlation of the take's per-line emphasis with those weights, against a uniform baseline.
  - Also try a Gemini judge asked directly: "does it change pace and intensity where the meaning turns; do the dramatic lines land?"

**Rules.**

- At most 400 Gemini calls, with all results cached under `runs/selector/cache/`. Never print keys.
- Use its own counter, not the shared daily caps.

**Pre-registration (clean test).**

- Round 5 (`runs/A-r5/`: 8 new poems; Enceladus default and 0.1, Orus, Iapetus; 2 takes each) is the **held-out test set**.
- Freeze the method in `selector/FROZEN.md` plus a runnable `selector/select.(mjs|py)` BEFORE the round-5 labels exist.
- Save `runs/selector/r5-predictions.json` in advance.

**Deliverables.**

- `selector/IDEAS.md`
- `selector/REPORT.md`
- `selector/FROZEN.md`
- the runnable selector
- `r5-predictions.json`
- code pushed, no PR

## Wrap-up instruction (sent when the token budget ran low)

- Stop at the next good point; don't start new prototypes.
- Freeze the current best, even if weak, or freeze "no selector yet".
- Save the round-5 predictions if it can do so within about 60 more calls; otherwise note how to run them later.
- Write `REPORT.md` with numbered next steps and commands.
- Push.

## How it's used next

See `HANDOFF.md`, steps 2–3. Score the frozen selector on the user's round-5 labels. Then:

- if it works → Enceladus with 2–3 takes plus an automatic pick;
- if Orus or Iapetus ships ≥ ~85% of single takes → that voice, 1 take, no selector needed.
