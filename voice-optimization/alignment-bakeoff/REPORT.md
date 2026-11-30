# Word-start alignment bake-off

Research and measurement only. No production writes, no PR. Reference set: 31 stored m4a recitations (39 rows have `word_alignment`; the 8 `.wav` 2.5-era rows were skipped), 1,529 words with a reference cue, 19.7 minutes of audio, all rows hash-matched (`textHash(splitLines(...)) === word_alignment.textHash`). Words are tokenized as `line.trim().split(/\s+/)`, same as `validCues`.

**The reference is the current worker's own output** (jonatasgrosman XLSR-53 Arabic CTC, fp32, with an evidence threshold), so it is not ground truth. Any wav2vec2-CTC option shares its frame grid and conventions and will "agree" with it almost by construction. Gemini and FastConformer are independent methods, so their 50 ms median gap is not necessarily error. Use `compare.html` to judge by ear.

## Results (single thread, M-series Mac, `intra_op_num_threads=1`)

|                                              | 1. Gemini 3.5 Transcribe                                                                | 2. FastConformer-Quran int8                                        | 3. parseh/aligner-ar int8           | 4. MMS-300m aligner               |
| -------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------- | --------------------------------- |
| Median / p90 error vs reference              | 52 / 113 ms                                                                             | 53 / 167 ms                                                        | 0 / 1 ms                            | 1 / 21 ms                         |
| Within 100 ms / 200 ms                       | 84.2% / 97.1%                                                                           | 72.7% / 95.8%                                                      | 98.6% / 98.6%                       | 95.8% / 96.5%                     |
| Coverage (reference words that got a cue)    | 98.8%                                                                                   | 100%                                                               | 100%                                | 100%                              |
| Bias (signed median vs ref)                  | -52 ms (early)                                                                          | -13 ms                                                             | 0                                   | 0                                 |
| Time grid                                    | 100 ms quantized                                                                        | 80 ms frames                                                       | 20 ms                               | 20 ms                             |
| Real-time factor, 1 thread, this Mac         | n/a, 2.6 s per call (max 3.9 s), flat in length                                         | 0.011 (62 s take in 0.66 s)                                        | 0.23                                | 0.073                             |
| Projected on Render 0.5 CPU (x27, see below) | still about 3 s                                                                         | about 0.3x, 60 s poem in about 18 s                                | about 6x on ARM int8 (x86 untested) | about 2x, same as today           |
| Peak RSS, fresh process, 62 s take           | none (HTTP call)                                                                        | 812 MB whole take, 509 MB with 10 s chunks, 411 MB with 5 s chunks | 1.25 GB (898 MB with 4 s windows)   | 2.7 GB (torch)                    |
| Model file                                   | none                                                                                    | 175 MB (int8 mirror)                                               | 356 MB                              | 1.26 GB fp32                      |
| Cost per audio minute                        | about $0.0049 ($2/M audio tokens at 25 tok/s, $12/M output). Measured: 31 calls, $0.096 | CPU only                                                           | CPU only                            | CPU only                          |
| Licence                                      | n/a (Gemini API terms)                                                                  | **NPL-1.1 no-profit, no hosted service for profit**                | Apache-2.0                          | **CC-BY-NC-4.0**                  |
| In-process in Node (`onnxruntime-node`)      | not needed                                                                              | **Yes, verified** (argmax identical to Python, 0.61 s for 62 s)    | Possible (ONNX), too big for 512 MB | No (torch model, no ONNX shipped) |
| Output passes `validCues` monotonic check    | 30/31 files (1 word not increasing)                                                     | 31/31                                                              | 31/31                               | 31/31                             |

Notes on each:

1. **Gemini** (`models/gemini-3.5-transcribe`, `POST /v1beta/interactions`, inline `audio/m4a`, `generation_config.transcription_config.mode = {type:'verbatim', timestamp_granularities:['word']}`; cues come back in `steps[].content[].annotations[]` as `word_info` with `"0.100s"` offsets). Transcript has no tashkeel and its own punctuation, so cues are mapped to our words with a normalized (no tashkeel, alef/ya/ta-marbuta folded) word-sequence DP, accept threshold 0.5 normalized Levenshtein (`opt1_map.py`). Failure modes seen: it merges or drops a word now and then ("المرء" for "المِرْآةَ", 1.2% of words unmapped); the docs warn word timestamps "may degrade overall transcription accuracy"; times are rounded to 100 ms so adjacent words can tie; it starts about 50 ms earlier than the CTC grid. 31 of the 60 allowed calls were used (one per recording, the first doubling as the probe).
2. **FastConformer-Quran**. The official repo is manually gated, so I used the byte-identical int8 mirror `saif96/itqan-fastconformer-quran-int8` (README says unmodified; `model_int8.onnx` + `tokens.txt`). The fp16 file was not reachable. It is 1,025-way BPE CTC and it outputs diacritized text; greedy decode of a recitation read almost exactly our displayed text. I wrote the NeMo log-mel front end in numpy (`opt2_fastconformer.py`: preemph 0.97, n_fft 512, 25/10 ms Hann, slaney 80 mels, per-feature norm) and a fewest-pieces BPE segmentation, since `tokenizer.model` is gated too. The 80 ms frame size limits resolution, which shows up as the worst within-100 ms rate. **Licence is the blocker**: NPL-1.1 forbids profit and hosted-service use; fine for a research comparison, not for the production API unless the licence is cleared or the app is non-profit.
3. **parseh/aligner-ar** is the same model as today's worker (jonatasgrosman XLSR-53 Arabic, same revision) exported to int8 ONNX. Hence 0 ms median and the 1.4% outliers are only window-edge and evidence-threshold differences. It is a drop-in replacement but not lighter: 356 MB of weights, 0.9-1.25 GB peak, and int8 dynamic quantization on Apple ARM ran 3.5x slower than torch fp32 (0.23 vs 0.066). x86 with VNNI may be better; I could not test that.
4. **MMS-300m**: needs uroman romanization (works well on diacritized Arabic: "جَلَا الْمِرْآةَ" becomes "jalaa almiraaa"). Fast on this Mac in torch, but it is the same 300M wav2vec2 size as today's worker with 2.7 GB peak and no ONNX. It is non-commercial. No gain over the current worker, so I did not pursue int8.

## Current worker, for scale

Running the actual `service.word_cues` (torch fp32, 1 thread) here reproduces the stored cues exactly (max difference 0.0 ms, same nulls) at RTF 0.066-0.087 (`current_worker_local.json`). Production logs show about 78 s for 42.5 s and about 92 s for 60 s (RTF about 1.8 and 1.5), so Render at 0.5 CPU is roughly 25-30x slower than this machine. I used x27 for the projected row above; it is a rough scaling and ignores x86 vs ARM differences.

## Where methods disagree with the reference

Pairwise median gaps: gemini vs fastconformer 80 ms, gemini vs mms 53 ms, fastconformer vs mms 53 ms, parseh vs mms 0 ms (`results.json`, `_pairwise`). In 22 of 1,529 words all three independent-ish methods (Gemini, FastConformer, MMS) are more than 200 ms away from the reference; they are mostly the first words of `27314_Orus`, where the reference starts about 0.3-0.6 s late and the three others agree with each other. So the stored reference itself has some errors at take starts. Examples are in `results.json`.

## Recommendation

**Use one Gemini 3.5 Transcribe call per recording, run after the response, and keep the worker only as an optional fallback.**

Why: it is the only option with no model to host (no memory, no CPU, no 512 MB squeeze), latency is flat (about 2.6 s for 13-80 s takes, vs 80-160 s today), it is commercially usable, and it is cheap ($0.0049/min, about $0.003 for a 35 s poem; the 170-row backfill is about 100 minutes of audio, roughly $0.50). It matches the reference within 100 ms for 84% of words and within 200 ms for 97%, and it is independent of the reference's own errors. Its weaknesses (100 ms rounding, about 50 ms early, an occasional merged word, 98.8% coverage) are fixable in the mapping layer and are exactly what the listening page should judge. If the ear test says Gemini is not tight enough, the fallback ranking is:

1. FastConformer in-process (best speed and footprint, verified in Node) if the NPL-1.1 licence can be cleared. It fits 512 MB with 5-10 s chunking and would take about 18 s for a 60 s poem on Render, but its 80 ms grid is coarse.
2. parseh int8 only with a larger Render plan (about 1 GB) and no latency win guaranteed. It is the zero-risk accuracy option because it reproduces today's cues.

### Wiring

- **Not blocking the request.** Return the audio and `line_starts` immediately, as when no aligner is configured. After the m4a is stored and the `poem_audio` row exists, start `alignInBackground({poemId, voice, path, lines, duration})` (fire and forget, with a per-process queue of 1-2 and a timeout of 20 s). The client already falls back to verse highlighting when `word_alignment` is null, and can refetch or receive it on the next load.
- **One Gemini call.** Send the stored m4a bytes inline as `audio/m4a` (poem m4a files are under 1 MB; I did not test the inline size limit). Request word timestamps, read `word_info` annotations, run the DP mapping from `opt1_map.py` (port to JS, about 40 lines, same normalization), then build `{version, textHash, lineStarts, wordStarts}` through the existing `validCues` check. Before validating, nudge ties so known starts are strictly increasing (this fixes the 1/31 case), and subtract about 0.05 s if the ear test says Gemini is early. Reject and leave null when mapped coverage is below about 85%.
- **Version.** Use a new `version` string (for example `gemini-transcribe-v1`) so `matchingAlignment` keeps working and old CTC cues are not confused with new ones.
- **Backfill of the 170 unaligned curated rows.** A script that selects rows `WHERE word_alignment IS NULL AND <curated>`, fetches each m4a by `path`, aligns it, and updates only the `word_alignment` column with `WHERE poem_id = $1 AND voice = $2 AND path = $3` so a take that changed mid-run is not overwritten. Sequential, 1-2 s pacing, dry-run first, `PROD_DATABASE_URL` only for these conditional UPDATEs. About 170 calls, under $1, a few minutes.
- **Retire** `RECITATION_ALIGNER_URL`, the Render worker and its 1 CPU after the backfill and one soak week. Keep `matchingAlignment` unchanged.

## Method and reproducibility

All scripts are in this folder; models and venv live under `/Users/siraj/.claude/jobs/0510d406/tmp/bakeoff/` (not in the repo).

- `fetch-data.mjs` reads the rows (SELECT only), builds lines with `splitLines`, checks `textHash`, downloads m4a files.
- `opt1_gemini.mjs` and `opt1_map.py`, `opt2_fastconformer.py`, `opt3_parseh.py`, `opt4_mms.py`, `common.py` (CTC Viterbi, helpers), `evaluate.py` -> `results.json`, `validity.py`, `footprint.py` (fresh-process RSS), `calibrate_current_worker.py`, `build_compare.py` + `compare.template.html` -> `compare.html`.
- Word start for CTC options is the first frame at the word's first token (frame centre offset 12.5 ms, as in the current worker). No evidence threshold was applied to options 2-4, which is why they report 100% coverage.
- Overall error numbers pool all words; per-file numbers are in `results.json`. The RSS figures during the full-set runs are cumulative maxima and are higher than the fresh-process numbers in the table.
- Caveats: single machine, Apple Silicon, so int8 speed on Render's x86 CPU is not measured; Render projections are scaled from the production log ratio; the listening test has not been done yet.
