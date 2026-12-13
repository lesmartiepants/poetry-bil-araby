# Answer key (gold) and first honest score, 2026-12-13

## How the key was built

- **Poems:** 120 in all. Codex's 60 (`benchmark-frozen.json`) are the dev set, and the next-frozen 60 are the eval set.
- **Packets:** each poem's packet held the meter label (flagged as possibly wrong), the rhyme, and every line in five versions: source, catt, v3, the vote output, and the disputed words.
- **Review:** two independent Claude Sonnet passes per packet, using `scripts/tashkeel-gold/review-instructions.md`. Every gold line keeps the raw letters exactly.
- **Disagreements:** the passes disagree on 4.1% of words after canonicalisation. A third Sonnet pass broke those ties blind, with the readings labelled X and Y in random order.
- **Spot check:** Claude Opus checked 16 seeded tie-breaks and judged 15 of them right. The 16th, 86205 كُنْتَ/كُنْتُ, depends on the edition.
- **Uncertain lines:** 135 of 1,433 lines were marked uncertain. They are excluded from scoring and listed for editorial review.
- **Quality checks:**
  - On dev-01 and dev-02, the Sonnet consensus plus tie-breaks contained about 45 of 47 fixes that Codex's four reviewers had confirmed.
  - 20 of 20 agreed corrections were hand-verified.
- **Storage:** the data lives in `/private/tmp/pba-tashkeel-vote/gold/` and is not committed, so eval answers stay out of git.

## Score (eval 60, uncertain lines excluded)

| Candidate                                   |       WER | Lines with an error | Poems fully clean |
| ------------------------------------------- | --------: | ------------------: | ----------------: |
| production (Mishkal plus option 2)          |     27.7% |                 75% |                 0 |
| catt_eo                                     |     26.1% |                 74% |                 1 |
| tashkeel_v3                                 |     25.9% |                 73% |                 0 |
| **vote (catt + v3, source as tie-breaker)** | **13.4%** |             **47%** |             **6** |

The dev set is close: production 27.5% and vote 13.8%.

**Caveat:** the reviewers started from the vote text. Anchoring therefore favours the vote, and its real error rate is somewhat higher.

## What remains

The remaining errors are real errors, mostly i'rab, lexical sense (voice and person), and pausal or rhyme endings. Engines alone won't reach a clean corpus. The review step (two Sonnet passes plus a tie-break) is what moves the needle, so the plan is to scale it across the served corpus, with the meter check done in code.

Rerun the scoring with `python3 scripts/tashkeel-gold/merge_passes.py && python3 scripts/tashkeel-gold/score_gold.py`; the paths are inside the scripts.
