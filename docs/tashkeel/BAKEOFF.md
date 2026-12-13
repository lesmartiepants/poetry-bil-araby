# Diacritizer bake-off: does anything beat Mishkal on our poetry?

Offline and free only; no production writes. Harness: `scripts/diacritizer-bakeoff/` (run with `run_all.sh`, score with `score.py`, tables with `report.py`; raw numbers in `results.json`). Models, venvs and run caches live in `~/.cache/diacritizer-bakeoff/`. Branch `feat/tashkeel-source-first`.

## Recommendation

**Yes: replace Mishkal as the donor for source-bare letters, with CATT encoder-only (`catt_eo`).** On 3,053 in-domain lines (212 poems) it cuts letter error from 27.2% to 11.8% and whole-word error from 57.0% to 28.4% (hidden-letter WER under the partial-hint merge: 40.4% to 18.9%). It is Apache-2.0, 75 MB, and about 500 lines/s on CPU, so all 8,978 poems take roughly 4 minutes. The possessive-ya failure that Mishkal makes (69% right) is 93% right, and false shadda drops from 23 to 7 per 1,000 letters.

- **Keep source-wins.** Nothing here uses hints natively. Feeding hints to a seq2seq model made it worse (fine_tashkeel: 74% DER on the hidden letters). Overlay source marks on a stripped-input run.
- **Do not trust any engine on the case ending or the rhyme letter.** Rhyme-letter accuracy (last letter of each line) is 61% for catt_eo and 48% for Mishkal, and dropping the word-final letter only lowers catt_eo's DER from 11.8% to 8.7%. Leave final letters to the source or to review.
- **Optional confidence filter:** `catt_eo` and `fine_tashkeel` agree on 89% of marked letters and are right on 93.7% of those (against a noisy source, see Gold noise). Use agreement as a "safe to fill" flag. `fine_tashkeel` is statistically tied on DER (11.9%) but runs about 8.7 lines/s (3.2 h for the corpus on this Mac) and needs a 2.3 GB checkpoint.
- **Licensing blockers:** none for `catt_eo` on its face (Apache-2.0 code and release). Two things to confirm with the authors or counsel before shipping any CATT-derived text: the weights were trained on Tashkeela/Shamela-derived data, and the repo changed from CC-BY-NC to Apache-2.0 mid-life. `tashkeel_v3` is **not** safe: its card says Apache-2.0 but the encoder is MARBERTv2, whose authors say "exclusively for research; commercial use, contact the authors". Mishkal itself is GPL-3.0 (already our situation for the donor text).

## Candidates

| system                                                                                                | license (verified from card/repo)                                                        | size                      | hints?                       | last activity                          | reported                                                                   | status                                                                                           |
| ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------- | ---------------------------- | -------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Mishkal (fork `lesmartiepants/mishkal@fix/tashkeel-bugs` 507f9f0; pinned `dc620c30` is not fetchable) | GPL-3.0                                                                                  | ~100 MB with dictionaries | no (strips)                  | fork 2024-25                           | published (CATT repo outputs): WikiNews DER 15.2 (CE) / 8.6 (no CE)        | baseline                                                                                         |
| CATT EO (abjadai/catt, v2 weights)                                                                    | Apache-2.0 (was CC-BY-NC; relicensed)                                                    | 76 MB                     | no (strips)                  | 2025-07                                | WikiNews 5.4 / 3.1 with the repo's own `compute_der.py` on shipped outputs | tested, **best**                                                                                 |
| CATT ED                                                                                               | Apache-2.0                                                                               | 88 MB                     | no                           | 2025-07                                | WikiNews 6.0 / 3.6                                                         | tested                                                                                           |
| Tashkeel-v3 (MARBERTv2 + CRF; gyoom-sa pinned copy of ahmedsamirtarjama)                              | card: Apache-2.0; **base MARBERTv2 is research-only**                                    | 657 MB                    | no                           | 2026-10; upstream replaced its weights | self-reported SadeedDiac-25 2.85 DER / 7.91 WER                            | tested; **licence blocker**                                                                      |
| Fine-Tashkeel (ByT5-base, basharalrfooh)                                                              | MIT card; trained on Tashkeela (corpus licence unclear)                                  | 2.7 GB                    | accepts marks but loses them | 2024-09                                | self-reported 0.95 DER / 2.49 WER on its Tashkeela split                   | tested; slow                                                                                     |
| turath1.0 (8M char transformer)                                                                       | MIT card; Shamela text                                                                   | 56 MB                     | no                           | 2026-06                                | self-reported only                                                         | tested; 256-char cap, shadda never emitted                                                       |
| CAMeL Tools MLE and BERT-unfactored (MSA)                                                             | tools MIT; morphology DB GPL-2.0, BERT MIT                                               | 130 MB / 445 MB           | no                           | active                                 | none for diacritisation                                                    | tested; poor (see note)                                                                          |
| Etherll/Tashkeel-350M-v2 (Granite-4.0-h 350M)                                                         | Apache-2.0 card; trained on Sadeed_Tashkeela ("research only")                           | 660 MB                    | prompt only                  | 2025-10                                | none                                                                       | **partial**: 264 lines only, ~0.01 lines/s on CPU (7.9 h for 264 lines); too slow for the corpus |
| Sadeed (Misraj)                                                                                       | no weights found on HF or GitHub (repo has eval code and SadeedDiac-25 only; no licence) | 1.5B                      | -                            | 2025-04                                | 1.2 DER / 2.4 WER (paper; third party measured 7.3 / 13.7)                 | **not installed: no public weights**                                                             |
| Shakkala                                                                                              | old Keras/TF1 h5                                                                         | small                     | no                           | 2019                                   | in CATT repo outputs only                                                  | **not installed**: imports `tensorflow.compat.v1.keras`, gone in TF 2.22 / Keras 3               |
| Farasa                                                                                                | Java; research-oriented licence (unverified)                                             | -                         | -                            | -                                      | in CATT repo outputs                                                       | **not installed**: no JRE here, and licence unlikely to fit a public app                         |
| Ashaar (poetry-specific, 2023)                                                                        | -                                                                                        | -                         | -                            | 2023                                   | 14.0 DER on poetry                                                         | not tested: HF repos are generation/meter models, no packaged diacritizer found                  |

No 2025-26 poetry-specific open diacritizer turned up. Poetry-trained work is limited to Ashaar (2023).

## Test sets (frozen)

Manifest with SHA-256 of every file: `scripts/diacritizer-bakeoff/manifest.json`. Data sit in `~/.cache/diacritizer-bakeoff/sets/`.

- **2a in-domain gold:** 212 poems, 3053 lines from the served snapshot, source marks on at least 90% of letters that should carry one, 6 to 24 lines, stratified by era and length (seed `bakeoff-v1`). All IDs in the sealed Codex manifests (`benchmark-frozen.json`, `benchmark-next-frozen.json`, including holdouts, duplicate-group relatives and the samples) are excluded; only ID fields were read. 206 poems come from the `diwan` source dataset, 6 are `original`. Lines are scored one at a time (no poem context).
- **2b public sanity:** WikiNews (393 lines, from the CATT repo), a seeded 300-line sample of the arbml Tashkeela test split, and a seeded 200-paragraph sample of SadeedDiac-25. The Tashkeela and SadeedDiac samples are not the exact Fadel split, so absolute numbers are comparable in rank only.
- **2c hints:** 2a with a seeded 50% of marked letters kept as hints.

Scoring rules: marks canonicalised (shadda plus sorted vowel); silent article lam and sun-letter shadda ignored; tanween-fatha on a final alef moved to the previous letter; a fatha written on the alef (`لاَ`) folded onto the consonant; sukun on long-vowel letters ignored; only letters whose **source** carries a mark are scored; a line whose letters change counts every scored letter wrong (reported as "bad-skeleton lines"). `DER noCE`/`WER noCE` exclude the word-final letter. Harness check: scoring the system outputs shipped in the CATT repo gives the same ranking as the repo's own `compute_der.py` (CATT-EO < CATT-ED < Shakkala < Mishkal < Farasa) but our numbers are roughly 1.3-1.5x higher, because we count only marked letters and require exact mark sets (`validate_published.py`).

## Results

**2a In-domain gold (strip input), %**

| system        | DER (95% CI)     | DER noCE | WER  | WER noCE | line-final acc | poss-ya acc | shadda recall | false shadda /1k | spurious marks % | bad-skeleton lines % | lines/s | lines run |
| ------------- | ---------------- | -------- | ---- | -------- | -------------- | ----------- | ------------- | ---------------- | ---------------- | -------------------- | ------- | --------- |
| mishkal       | 27.2 (26.4-27.9) | 19.6     | 57.0 | 34.0     | 47.9           | 69.0        | 77.9          | 23.31            | 16.3             | 0.0                  | 159.04  | 3053      |
| catt_eo       | 11.8 (11.4-12.3) | 8.7      | 28.4 | 17.3     | 60.7           | 93.3        | 85.0          | 7.3              | 12.3             | 0.0                  | 743.08  | 3053      |
| catt_ed       | 13.4 (12.9-13.9) | 10.0     | 31.6 | 19.5     | 62.7           | 94.1        | 85.7          | 7.16             | 12.2             | 0.0                  | 39.24   | 3053      |
| tashkeel_v3   | 13.1 (12.6-13.5) | 11.3     | 29.4 | 21.7     | 68.1           | 96.8        | 76.5          | 6.15             | 12.4             | 0.0                  | 366.57  | 3053      |
| fine_tashkeel | 11.9 (11.5-12.4) | 9.3      | 28.0 | 18.2     | 67.8           | 93.8        | 86.0          | 7.54             | 12.5             | 0.0                  | 8.75    | 3053      |
| turath        | 16.7 (16.2-17.2) | 14.2     | 39.7 | 28.7     | 59.3           | 92.1        | 0.0           | 0.0              | 11.4             | 0.0                  | 532.61  | 3053      |
| camel_bert    | 48.1 (46.7-49.5) | 45.1     | 74.6 | 61.6     | 33.9           | 68.3        | 57.7          | 8.13             | 4.2              | 21.7                 | 65.03   | 3053      |
| camel_mle     | 58.3 (57.0-59.6) | 52.0     | 84.6 | 67.3     | 10.1           | 58.4        | 52.3          | 11.22            | 3.8              | 27.5                 | 937.6   | 3053      |
| etherll_350m  | 25.9 (22.4-29.7) | 23.3     | 41.9 | 32.8     | 49.7           | 84.1        | 71.5          | 9.49             | 12.8             | 12.5                 | 0.01    | 264       |

**2c Partial hints (50% of marked letters kept), DER %, WER where noted**

| system        | stripped-in, all letters | merged, all letters | stripped-in, hidden letters | merged, hidden letters (DER) | merged, hidden (WER) | raw hinted-in, all | raw hinted-in, hidden | hinted-in + overlay, hidden |
| ------------- | ------------------------ | ------------------- | --------------------------- | ---------------------------- | -------------------- | ------------------ | --------------------- | --------------------------- |
| mishkal       | 27.2                     | 13.5                | 27.1                        | 27.1                         | 40.4                 | -                  | -                     | -                           |
| catt_eo       | 11.8                     | 5.9                 | 11.7                        | 11.7                         | 18.9                 | -                  | -                     | -                           |
| catt_ed       | 13.4                     | 6.5                 | 13.1                        | 13.1                         | 21.0                 | -                  | -                     | -                           |
| tashkeel_v3   | 13.1                     | 6.5                 | 13.0                        | 13.0                         | 20.3                 | -                  | -                     | -                           |
| fine_tashkeel | 11.9                     | 5.9                 | 11.9                        | 11.9                         | 18.9                 | 76.3               | 74.2                  | 74.2                        |
| turath        | 16.7                     | 8.2                 | 16.5                        | 16.5                         | 26.5                 | -                  | -                     | -                           |
| camel_bert    | 48.1                     | 35.1                | 48.0                        | 48.0                         | 59.8                 | -                  | -                     | -                           |
| camel_mle     | 58.3                     | 43.1                | 58.4                        | 58.4                         | 70.8                 | -                  | -                     | -                           |
| etherll_350m  | 25.9                     | 19.6                | 25.6                        | 25.6                         | 33.9                 | -                  | -                     | -                           |

**2b WikiNews (393 lines), %**

| system        | DER  | DER noCE | WER  | std-style DER (all letters) | DER letter-normalised | bad-skeleton lines % | lines/s |
| ------------- | ---- | -------- | ---- | --------------------------- | --------------------- | -------------------- | ------- |
| mishkal       | 20.5 | 12.6     | 52.1 | 17.3                        | 20.5                  | 0.8                  | 23.04   |
| catt_eo       | 7.1  | 4.7      | 19.9 | 5.7                         | 7.1                   | 0.0                  | 44.47   |
| tashkeel_v3   | 8.1  | 7.7      | 17.8 | 7.0                         | 8.1                   | 0.0                  | 41.52   |
| fine_tashkeel | 9.6  | 8.4      | 19.8 | 8.6                         | 9.6                   | 2.0                  | 0.31    |
| turath        | 71.7 | 70.8     | 81.0 | 70.5                        | 71.7                  | 37.1                 | 174.02  |
| camel_bert    | 89.3 | 89.3     | 95.2 | 88.2                        | 33.2                  | 67.4                 | 39.28   |
| camel_mle     | 89.9 | 89.1     | 95.7 | 88.5                        | 38.7                  | 67.4                 | 109.26  |

**2b Tashkeela test sample (300 lines), %**

| system        | DER   | DER noCE | WER   | std-style DER (all letters) | DER letter-normalised | bad-skeleton lines % | lines/s |
| ------------- | ----- | -------- | ----- | --------------------------- | --------------------- | -------------------- | ------- |
| mishkal       | 35.5  | 28.1     | 66.5  | 32.0                        | 35.5                  | 10.7                 | 17.39   |
| catt_eo       | 14.5  | 13.4     | 25.6  | 13.5                        | 14.5                  | 9.0                  | 86.6    |
| catt_ed       | 14.6  | 13.5     | 25.9  | 13.7                        | 14.6                  | 9.0                  | 0.62    |
| tashkeel_v3   | 15.1  | 13.6     | 27.4  | 14.8                        | 15.1                  | 9.0                  | 43.65   |
| fine_tashkeel | 14.5  | 13.3     | 25.6  | 13.7                        | 14.5                  | 9.0                  | 0.31    |
| turath        | 100.0 | 100.0    | 100.0 | 100.0                       | 100.0                 | 100.0                | 135.38  |
| camel_bert    | 90.4  | 90.1     | 96.1  | 89.5                        | 40.5                  | 85.7                 | 33.09   |
| camel_mle     | 91.6  | 90.5     | 97.5  | 90.4                        | 48.5                  | 85.3                 | 76.52   |

**2b SadeedDiac-25 sample (200 paragraphs), %**

| system        | DER  | DER noCE | WER  | std-style DER (all letters) | DER letter-normalised | bad-skeleton lines % | lines/s |
| ------------- | ---- | -------- | ---- | --------------------------- | --------------------- | -------------------- | ------- |
| mishkal       | 22.8 | 14.3     | 55.1 | 19.5                        | 22.8                  | 0.5                  | 19.58   |
| catt_eo       | 6.4  | 5.7      | 12.2 | 6.0                         | 6.4                   | 2.5                  | 48.45   |
| tashkeel_v3   | 6.2  | 5.9      | 10.7 | 6.0                         | 6.2                   | 2.5                  | 41.45   |
| fine_tashkeel | 5.6  | 4.9      | 11.3 | 5.2                         | 5.6                   | 2.0                  | 0.08    |
| turath        | 71.9 | 71.9     | 77.4 | 71.9                        | 71.9                  | 48.5                 | 165.79  |
| camel_bert    | 96.6 | 96.6     | 98.3 | 96.3                        | 37.8                  | 88.0                 | 37.57   |
| camel_mle     | 96.0 | 95.7     | 98.2 | 95.4                        | 44.8                  | 87.0                 | 111.1   |

**2a DER by era**

| system        | abbasid | andalusian | ayyubi | islamic | jahili | late | mamluki | modern | mukhadram | ottoman | umayyad |
| ------------- | ------- | ---------- | ------ | ------- | ------ | ---- | ------- | ------ | --------- | ------- | ------- |
| mishkal       | 27.8    | 26.4       | 28.1   | 26.4    | 28.7   | 26.6 | 27.1    | 21.3   | 26.7      | 24.6    | 29.5    |
| catt_eo       | 11.6    | 13.2       | 11.8   | 13.2    | 10.2   | 11.7 | 12.2    | 10.7   | 12.6      | 10.9    | 11.5    |
| catt_ed       | 13.1    | 16.3       | 13.2   | 14.4    | 12.4   | 13.0 | 13.4    | 9.5    | 14.8      | 12.6    | 13.6    |
| tashkeel_v3   | 13.5    | 13.7       | 12.3   | 15.1    | 14.3   | 13.0 | 12.9    | 12.5   | 12.2      | 11.3    | 11.5    |
| fine_tashkeel | 11.7    | 12.7       | 11.7   | 12.5    | 13.0   | 11.8 | 11.9    | 11.8   | 10.3      | 12.1    | 11.9    |
| turath        | 16.1    | 18.3       | 16.7   | 18.2    | 17.2   | 16.8 | 16.1    | 16.3   | 15.5      | 17.6    | 17.3    |
| camel_bert    | 47.0    | 47.9       | 46.0   | 53.4    | 53.1   | 43.7 | 52.7    | 49.4   | 49.7      | 47.6    | 56.5    |
| camel_mle     | 57.0    | 61.4       | 54.8   | 55.6    | 61.3   | 54.5 | 63.1    | 61.7   | 58.2      | 57.4    | 66.3    |
| etherll_350m  | 25.2    | 28.0       | 21.1   | 25.6    | -      | 30.2 | -       | -      | -         | -       | -       |

Notes:

- 2c "merged" overlays the source hints on the stripped-input run. Mishkal merged on all letters is 13.5%; catt_eo is 5.9%. "Hidden letters" are the letters the source left bare, which is what the donor actually fills: catt_eo 11.7% DER / 18.9% WER against Mishkal 27.1% / 40.4%.
- CAMeL: checked for adapter bugs (mark order, alef forms, tokenisation). Not a harness bug. CAMeL's `diac` field omits sukun, writes no tanween on final alef, respells words (`إني` to `أني`, `ى` to `ي`, 27% of lines change letters), and its MSA unigram/BERT models do not fit classical poetry. Even forgiving sukun and orthography it scores 32% (BERT) and 42% (MLE) DER. The WikiNews/Tashkeela/Sadeed rows show strict skeleton failures; the "letter-normalised" column is the fair one.
- turath: truncates at 256 characters (100% bad lines on Tashkeela paragraphs) and never emits shadda.
- catt_ed: slow on long inputs (0.6 lines/s on Tashkeela paragraphs); its WikiNews and SadeedDiac runs were killed and are absent. etherll_350m is partial (264 lines, every 12th poem) and does not support the corpus.
- fine_tashkeel handles hints badly: output with hints in the input scores 76% DER.

## Examples (10 seeded lines from 2a; `[[ ]]` marks a word with a wrong source-marked letter)

```
89002/5 (islamic)
- gold: أَنْ تَخْلِّفُونِي بِسُوءٍ فِي ذَوِي رَحِمِي
- mishkal: [[أَن]] [[تُخَلِّفُونِي]] بِسُوءٍ فِي ذَوِي [[رَحْمِيٍّ]]
- catt_eo: أَنْ [[تُخْلِفُونِي]] بِسُوءٍ فِي ذَوِي رَحِمِي
- tashkeel_v3: [[أِنْ]] [[تُخْلُفُونِي]] بِسُوءٍ فِي ذَوِي رَحِمِي
- fine_tashkeel: أَنْ [[تُخْلِفُونِي]] بِسُوءٍ فِي ذَوِي رَحِمِي

86303/9 (abbasid)
- gold: بِكَ فِي مَضْحَكِ الرِّيَاضِ غَمَامُ
- mishkal: [[بِك]] فِي [[مُضْحِكُ]] الرِّيَاضِ [[غَمَامٍ]]
- catt_eo: بِكَ فِي مَضْحَكِ الرِّيَاضِ [[غَمَامٌ]]
- tashkeel_v3: بِكَ فِي [[مُضْحِكِ]] الرِّيَاضِ غَمَامُ
- fine_tashkeel: بِكَ فِي [[مُضْحِكِ]] [[الرّيَاضِ]] غَمَامُ

87836/7 (ayyubi)
- gold: وَلَوْ أَنَّهَا قَامَتْ لأَدْرَكَنِي الْعَجَبُ
- mishkal: [[ولَو]] [[أَنّهَا]] قَامَتْ لِأَدْرَكَنِي الْعَجَبُ
- catt_eo: وَلَوْ أَنَّهَا قَامَتْ لَأَدْرَكَنِي [[الْعَجْبُ]]
- tashkeel_v3: وَلَوْ أَنَّهَا قَامَتْ لَأَدْرَكَنِي الْعَجَبُ
- fine_tashkeel: وَلَوْ أَنَّهَا قَامَتْ لَأَدْرَكَنِي [[الْعُجْبُ]]

85874/18 (abbasid)
- gold: فَمَا كُنْتُ إِلاَّ السَّيْفَ لاَقَى ضَرِيبَة
- mishkal: [[فمَا]] [[كَنَّتْ]] [[إِلَّا]] [[السَّيْفِ]] لَاقَى ضَرِيبَةٌ
- catt_eo: فَمَا كُنْتُ إِلاَّ السَّيْفَ [[لاقَى]] ضَرِيبَةً
- tashkeel_v3: فَمَا [[كُنْتَ]] [[إلَّا]] السَّيْفَ لَاقَى ضَرِيبَةً
- fine_tashkeel: فَمَا كُنْتُ [[إِلَّا]] السَّيْفَ لَاقَى ضَرِيبَةً

89359/4 (abbasid)
- gold: فِيهِ الإِمَامُ الَّذِيْ عَمَّتْ مُصِيبَتُهُ
- mishkal: فِيهِ [[الْإمَامَ]] الَّذِي عَمَّتْ مُصِيبَتُهُ
- catt_eo: فِيهِ الْإِمَامُ الَّذِي عَمَّتْ مُصِيبَتُهُ
- tashkeel_v3: فِيهِ الْإِمَامُ الَّذِي عَمَّتْ مُصِيبَتُهُ
- fine_tashkeel: فِيهِ الْإِمَامُ الَّذِي عَمَّتْ مُصِيبَتُهُ

88082/3 (andalusian)
- gold: شَيْخ غَدَا شَيْب عَلَيْهِ وَرَاحَا
- mishkal: شَيْخٌ غَدَا شَيْبٍ عَلَيْهِ [[وَرَاحًا]]
- catt_eo: شَيْخٌ [[غَدًا]] [[شِيبٌ]] عَلَيْهِ وَرَاحَا
- tashkeel_v3: شَيْخٌ غَدَا شَيْبٌ عَلَيْهِ وَرَاحَا
- fine_tashkeel: شَيْخٌ [[غَدًا]] [[شِيبَ]] عَلَيْهِ وَرَاحَا

86274/12 (abbasid)
- gold: وَلَو خَيَّرُونِي بَينَ كَفّي وَبَينَها
- mishkal: [[ولَو]] [[خِيرُونِي]] [[بَيْن]] [[كَفِّيٍّ]] [[وَبَيْنِهَا]]
- catt_eo: وَلَوْ خَيَّرُونِي بَيْنَ [[كَفِّيّ]] وَبَيْنَهَا
- tashkeel_v3: وَلَوْ خَيَّرُونِي بَيْنَ [[كَفِّي]] وَبَيْنَهَا
- fine_tashkeel: وَلَوْ خَيَّرُونِي بَيْنَ [[كَفَّيَّ]] وَبَيْنَهَا

87879/13 (abbasid)
- gold: مَهَا تَكْشِفُ عَنْ سَنَاهُ جِهَامَهُ
- mishkal: مَهَا [[تَكَشُّفٍ]] [[عَن]] [[سَنَّاهُ]] [[جَهَامُهُ]]
- catt_eo: مَهَا تَكْشِفُ عَنْ [[سِنَاهُ]] جِهَامَهُ
- tashkeel_v3: مَهَا تَكْشِفُ عَنْ [[سِنَاهُ]] [[جِهَامَهْ]]
- fine_tashkeel: مَهَا تَكْشِفُ عَنْ سَنَاهُ [[جِهَامَهْ]]

88249/3 (abbasid)
- gold: بِكَ هِمَّةً لَجَأْتْ إِلَى سَنَدِكْ
- mishkal: [[بِك]] [[هَمَّةٍ]] [[لَجَّأَتْ]] إِلَى [[سَنَدِكَ]]
- catt_eo: بِكَ هِمَّةً [[لَجَأْتُ]] إِلَى [[سَنْدِكَ]]
- tashkeel_v3: بِكَ [[هِمَّةٌ]] [[لَجَأتٍ]] [[إلَى]] [[سَنَدِكَ]]
- fine_tashkeel: بِكَ [[هِمَّةٌ]] [[لَجَأَتْ]] إِلَى [[سَنَدِكَ]]

89432/0 (abbasid)
- gold: وَلَقَدْ مَنَعْتُ مِنَ المَرَافِقِ كُلِّهَا
- mishkal: [[وَلَقَدَّ]] [[مُنْعِتٌ]] [[مِن]] [[الْمُرَافِقِ]] [[كُلّهَا]]
- catt_eo: وَلَقَدْ [[مُنِعْت]] [[مِنْ]] الْمَرَافِقِ كُلِّهَا
- tashkeel_v3: وَلَقَدْ [[مُنِعَتْ]] مِنَ الْمَرَافِقِ كُلِّهَا
- fine_tashkeel: وَلَقَدْ [[مُنِعْتُ]] [[مِنْ]] الْمَرَافِقِ كُلِّهَا

```

## Gold noise (source disagrees with two engines)

Letters the source marks where `catt_eo` and `fine_tashkeel` produce the same marks and both differ from the source: **2692 of 47763 marked letters = 56.4 per 1,000; 39.3% sit on the word-final (case) letter** (2221 words). Other pairs: catt_eo with tashkeel_v3 53.5 per 1,000 (36.2% final); tashkeel_v3 with fine_tashkeel 63.2 per 1,000 (40.8% final). That is about half of catt_eo's total error, so a large part of the headline DER may be source error or defensible variants, but the engines share training corpora and typical biases, so agreement is not proof. Twenty seeded examples to judge by hand (`python3 gold_noise.py catt_eo fine_tashkeel`):

```
85967/7 [inner] source: أَسْعَفَتِهَا  engine: أَسْعَفَتْهَا  | يَدًا مَا إِلَهِيَّةَ أَسْعَفَتِهَا فَنَادَتْ أَبِي
86335/12 [final] source: طُلْتَ  engine: طِلْتْ  | وَيَا لَيْلُ طُلْتَ وَطَالَ الأَسَى
88363/4 [inner] source: صَوْتِي  engine: صَوْتَيِ  | أَصْرُخُ كَيْ تَتَوَالَدَ فِي صَوْتِي الرِّيَاحْ
89537/9 [inner] source: حَبَبَا  engine: حَبَبًا  | حَبَبًا تُغْرِيْ بِهِ حَبَبَا
85970/6 [final] source: عَائِدَهْ  engine: عَائِدِهِ  | وَأَبْكِي لِتَعْرِفَنِي غَيْمَة عَائِدَهْ
86184/4 [final] source: صَحْنَ  engine: صَحْنُ  | وَارْضَهَا صَحْنَ خَدِّي وَهْيَ مُمْحِلَةٌ
89432/0 [inner] source: مَنَعْتُ  engine: مُنِعْت  | وَلَقَدْ مَنَعْتُ مِنَ المَرَافِقِ كُلِّهَا
87842/19 [inner] source: وَهْوَ  engine: وَهُوَ  | وَقَابَلَكَ النَّيْرُوزَ وَهْوَ بَشِيرُهَا
88319/5 [final] source: وَالأَمْوَاجُ  engine: وَالْأَمْوَاجِ  | كَاللُّجِّ يَزْخَرُ وَالأَمْوَاجُ تَلْتَطِمُ
89168/2 [final] source: رَحِمِ  engine: رَحِمٍ  | وَاسْتَغْنِ عَنْ كُلِّ ذِي قُرْبَى وَذِي رَحِمِ
88409/3 [inner] source: أَمْسِي  engine: أُمْسِي  | فُؤَادِي إِلَيْكُمْ حِينَ أَمْسِي وَأَصْبَحُ
88091/2 [final] source: مَطْمَعٍ  engine: مَطْمَعِ  | مَا فِي التَّلاَقِي أَبَدًا مِنْ مَطْمَعٍ
88120/2 [final] source: فَوْزُ  engine: فَوْزَ  | حَتَّى سَعَتْ بَيْنَنَا يَا فَوْزُ سَاعِيَة
85801/6 [inner] source: مُحَيَّا  engine: مَحْيَا  | فَلا صُبْحَ إِلاَّ مِنْ مُحَيَّا خَرِيدَةٍ
85313/9 [final] source: الكَمَنْجَاتِ  engine: الْكَمِنَجَاتُ  | الكَمَنْجَاتِ حَقْل مِنَ اللَّيْلِكِ المُتَوَحِّشِ يَنْأَى وَيَدْنُو
88345/1 [final] source: عَنِ  engine: عَنْ  | عَنِ الْعِرَاقِ وَنَارُ الْحَرْبِ تَلْتَهِبُ
89665/9 [inner] source: يُعَذُبُهْ  engine: يُعَذِّبُهُ  | مِنْ ذِكْرِهِ وَلِقَلْبِي مَا يُعَذُبُهْ
85810/6 [inner] source: وَطْرًا  engine: وَطَرًا  | فَلَمَّا أَن قَضَتْ وَطْرًا وَهِمَتْ
89474/13 [final] source: أَلاّ  engine: أَلَا  | جَمِيعًا أَلاّ يَا لَيْتَ دَامَ التَّجَاوُرُ
85927/15 [inner] source: جَلَّ  engine: جُلَّ  | أَقْصَرْ شَكَاتُكَ جَلَّ الْهَمُّ أَمْ هَانَا
```

## Runtime for the full corpus

About 101,000 lines (8,978 poems at 11.26 lines per poem, per the served snapshot), one line per call, CPU only, measured on this Mac including model load:

| system        | lines/s | full corpus |
| ------------- | ------- | ----------- |
| catt_eo       | ~500    | ~3.5 min    |
| tashkeel_v3   | ~290    | ~6 min      |
| mishkal       | ~160    | ~11 min     |
| catt_ed       | ~38     | ~45 min     |
| fine_tashkeel | ~8.7    | ~3.2 h      |
| etherll_350m  | ~0.01   | months: no  |

## Limits

One poem set from one source site (`diwan`); the source has errors (see Gold noise); lines are scored without poem context; Tashkeela and SadeedDiac are samples, not the canonical splits; Etherll is a 264-line subset; Sadeed, Shakkala and Farasa were not run. Whatever engine is chosen, text edits still need the Codex lint and benchmark gates, and any change in pronunciation needs the audio check from HANDOFF.
