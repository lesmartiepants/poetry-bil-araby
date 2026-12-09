# Voice and recitation: decisions and findings

How the app's recitations came to be (Nov to Dec 2026). The audio and lab code are not in the repo; see the note in `HANDOFF.md`.

| File                                      | What it holds                                                                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `HANDOFF.md`                              | The full project log: goals, every decision, a dated status log, production state                             |
| `VOICE-MOOD-FINDINGS.md`                  | Six blind rating rounds: why Orus and Sulafat, the voice and mood evidence, the take-length finding           |
| `BATCH-PLAYBOOK.md`                       | How to pre-generate recitations with the Gemini Batch API (the curated run). The all-served run is in PR #866 |
| `ALIGNMENT-PLAN.md`                       | Word-level read-along: in-process FastConformer aligner, background queue, sweeper, Gemini fallback           |
| `ALIGNMENT-BAKEOFF.md`                    | The four-way aligner comparison (Gemini Transcribe, FastConformer, aligner-ar, MMS)                           |
| `SELECTOR-BRIEF.md`, `SELECTOR-REPORT.md` | The automatic take-selector study (no reliable selector; "keep the shorter take" is a weak signal)            |
