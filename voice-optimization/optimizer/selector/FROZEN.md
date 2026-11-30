# Frozen selector v0: "fastest sibling" (weak)

Frozen before any A-r5 label exists. Predictions on the A-r5 audio: `runs/selector/r5-predictions.json` (made with `select.py`, zero API calls).

- Method: group gate-passing takes by (poemId, voice); pick the take with the shortest duration (= highest letters/s, same text). Run `python selector/select.py <run_dir> [out.json]` (stdlib only).
- Features and weights: one feature (letters per second, within-poem), weight +1. No threshold.
- Accept/reject: **no validated reject rule.** `accept` is always true; `confidence` is "low" when a poem has a single take. Rejection stays with the existing gates (STT, length, cut-off) until a reject signal is found.
- Evidence: leave-one-poem-out within-poem pairwise accuracy 0.69 [0.51, 0.88] (75 pairs, 15 poems); pick-from-2 0.68 vs 0.57 random. The direction was found after a univariate scan of about 50 features, so it is selected post hoc. Treat it as a hypothesis for the round-5 test, not a result.
- Pre-registered check on round 5: pairwise accuracy over (yes, no) sibling pairs of the same poem and voice, plus pick-from-2 success (use `evalkit.py`). Pass bar: lower CI bound above 0.5 and point estimate >= 0.65. Otherwise the conclusion is "no selector yet".
- Not frozen: the storytelling-alignment score (wrong sign on the labels, see REPORT.md), the LLM judge and the tashkeel scorer (not evaluated).
